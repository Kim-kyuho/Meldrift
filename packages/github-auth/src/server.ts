import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
    createOAuthState, emptyResponse as empty, isAppRequest, jsonResponse as json, oauthStateMatches, readOAuthOrigin,
    readSessionKey, redirectResponse, sealCookie, sessionCookieOptions as cookieOptions, unsealCookie,
} from "@meldrift/session-cookie/server";

const authorizeUrl = "https://github.com/login/oauth/authorize";
const tokenUrl = "https://github.com/login/oauth/access_token";
const stateCookie = "__Host-meldrift-github-state";
const sessionCookie = "__Host-meldrift-github";
const accessMarginMs = 60_000;

function getConfig() {
    const clientId = process.env.GITHUB_APP_CLIENT_ID;
    const clientSecret = process.env.GITHUB_APP_CLIENT_SECRET;
    const key = readSessionKey(process.env.GITHUB_SESSION_KEY);
    const origin = readOAuthOrigin(process.env.GITHUB_OAUTH_ORIGIN);
    if (!clientId || !clientSecret || !key || !origin) {
        return null;
    }
    return { clientId, clientSecret, origin, key };
}

export function persistentGithubEnabled() {
    return getConfig() !== null;
}

type Config = NonNullable<ReturnType<typeof getConfig>>;
type Connection = {
    id: string;
    accessToken: string;
    accessExpiresAt: number;
    refreshToken: string;
    refreshExpiresAt: number;
};
type GithubToken = {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
    refresh_token_expires_in?: number;
    error?: string;
};

const positiveSeconds = (value: unknown): value is number => {
    return typeof value === "number" && Number.isFinite(value) && value > 0;
};

// 만료되는 user token만 받는다. GitHub App 설정에서 "Expire user authorization tokens"가 켜져 있어야 한다.
function connectionFrom(token: GithubToken, id: string): Connection | null {
    if (!token.access_token || !token.refresh_token
        || !positiveSeconds(token.expires_in) || !positiveSeconds(token.refresh_token_expires_in)) {
        return null;
    }

    const now = Date.now();
    return {
        id,
        accessToken: token.access_token,
        accessExpiresAt: now + token.expires_in * 1000,
        refreshToken: token.refresh_token,
        refreshExpiresAt: now + token.refresh_token_expires_in * 1000,
    };
}

function sessionAad({ clientId, origin }: Config) {
    return `${sessionCookie}:${clientId}:${origin}`;
}

function unseal(value: string | undefined, config: Config): Connection | null {
    const data = unsealCookie(value, config.key, sessionAad(config)) as Connection | null;
    const valid = data
        && data.id
        && data.accessToken
        && data.refreshToken
        && data.refreshExpiresAt > Date.now();
    return valid ? data : null;
}

function writeSession(response: NextResponse, connection: Connection, config: Config) {
    response.cookies.set(sessionCookie, sealCookie(connection, config.key, sessionAad(config)), {
        ...cookieOptions,
        sameSite: "strict",
        maxAge: Math.floor((connection.refreshExpiresAt - Date.now()) / 1000),
    });
    return response;
}

function clearSession(response: NextResponse) {
    response.cookies.set(sessionCookie, "", { ...cookieOptions, sameSite: "strict", maxAge: 0 });
    return response;
}

function clearState(response: NextResponse) {
    response.cookies.set(stateCookie, "", { ...cookieOptions, sameSite: "lax", maxAge: 0 });
    return response;
}

function credentials(connection: Connection) {
    return {
        accessToken: connection.accessToken,
        expiresIn: Math.floor((connection.accessExpiresAt - Date.now()) / 1000),
        connectionId: connection.id,
    };
}

// GitHub은 토큰 오류도 200으로 돌려주므로 error 필드로 판단한다.
async function exchange(config: Config, grant: Record<string, string>) {
    const response = await fetch(tokenUrl, {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        headers: { Accept: "application/json" },
        body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...grant }),
    });
    if (!response.ok) {
        throw new Error("GitHub token exchange failed.");
    }
    return await response.json() as GithubToken;
}

export function githubSessionHandlers(basePath: string) {
    const callbackPath = `${basePath}/api/github/session`;
    const redirectUri = (config: Config) => `${config.origin}${callbackPath}`;

    async function GET(request: NextRequest) {
        const config = getConfig();
        if (!config) {
            return json({ message: "GitHub is not configured." }, 503);
        }

        const target = new URL(`${basePath}/github`, config.origin);
        const finish = (error?: string) => {
            if (error) {
                target.searchParams.set("github", error);
            }
            return clearState(redirectResponse(target));
        };

        const sent = request.nextUrl.searchParams.get("state");
        const expected = request.cookies.get(stateCookie)?.value;
        const code = request.nextUrl.searchParams.get("code");
        if (!oauthStateMatches(sent, expected)) {
            return finish("invalid-state");
        }
        if (!code || request.nextUrl.searchParams.has("error")) {
            return finish("denied");
        }

        try {
            const token = await exchange(config, { code, redirect_uri: redirectUri(config) });
            const connection = connectionFrom(token, randomUUID());
            if (!connection) {
                return finish("no-access");
            }
            return writeSession(finish(), connection, config);
        } catch {
            return finish("failed");
        }
    }

    function startSession(config: Config) {
        const state = createOAuthState();
        const authorization = new URL(authorizeUrl);
        authorization.search = new URLSearchParams({
            client_id: config.clientId,
            redirect_uri: redirectUri(config),
            state,
        }).toString();

        const response = json({ authorizationUrl: authorization.href });
        response.cookies.set(stateCookie, state, { ...cookieOptions, sameSite: "lax", maxAge: 600 });
        return response;
    }

    // refresh token은 한 번 쓰면 무효가 된다. 다른 탭이 먼저 교체했을 수 있으므로 첫 실패에는 쿠키를 두고 다시 시도하게 한다.
    async function resumeSession(request: NextRequest, config: Config, connectionId: unknown, retry: boolean) {
        const cookie = request.cookies.get(sessionCookie)?.value;
        const connection = unseal(cookie, config);
        if (!connection) {
            return cookie ? clearSession(empty()) : empty();
        }
        if (connectionId && connectionId !== connection.id) {
            return empty();
        }
        if (connection.accessExpiresAt - Date.now() > accessMarginMs) {
            return json(credentials(connection));
        }

        try {
            const token = await exchange(config, { grant_type: "refresh_token", refresh_token: connection.refreshToken });
            if (token.error === "bad_refresh_token") {
                return retry ? clearSession(empty()) : json({ message: "Retry the GitHub connection.", retry: true }, 409);
            }

            const next = connectionFrom(token, connection.id);
            if (!next) {
                throw new Error("GitHub access was not granted.");
            }
            return writeSession(json(credentials(next)), next, config);
        } catch {
            return json({ message: "GitHub could not be reconnected. Try again shortly." }, 502);
        }
    }

    async function POST(request: NextRequest) {
        const config = getConfig();
        if (!config) {
            return json({ message: "GitHub is not configured." }, 503);
        }
        if (!isAppRequest(request, config.origin)) {
            return json({ message: "Invalid request origin." }, 403);
        }

        const body = await request.json().catch(() => null);
        switch (body?.action) {
            case "start":
                return startSession(config);
            case "disconnect":
                return clearState(clearSession(empty()));
            case "resume":
                return resumeSession(request, config, body.connectionId, body.retry === true);
            default:
                return json({ message: "Invalid GitHub request." }, 400);
        }
    }

    return { GET, POST };
}
