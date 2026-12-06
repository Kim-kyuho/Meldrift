import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
    createOAuthState, emptyResponse as empty, isAppRequest, jsonResponse as json, oauthStateMatches, readOAuthOrigin,
    readSessionKey, redirectResponse, sealCookie, sessionCookieOptions as cookieOptions, unsealCookie,
} from "@meldrift/session-cookie/server";

const scope = "https://www.googleapis.com/auth/drive.file";
const stateCookie = "__Host-meldrift-drive-state";
const sessionCookie = "__Host-meldrift-drive";
const cookieAge = 365 * 24 * 60 * 60;

function getConfig() {
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET;
    const key = readSessionKey(process.env.GOOGLE_DRIVE_SESSION_KEY);
    const origin = readOAuthOrigin(process.env.GOOGLE_DRIVE_OAUTH_ORIGIN);
    if (!clientId || !clientSecret || !key || !origin) {
        return null;
    }
    return { clientId, clientSecret, origin, key };
}

export function persistentDriveEnabled() {
    return getConfig() !== null;
}

type Config = NonNullable<ReturnType<typeof getConfig>>;
type Connection = { id: string; refreshToken: string; expiresAt: number };
type GoogleToken = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };

function sessionAad({ clientId, origin }: Config) {
    return `${sessionCookie}:${clientId}:${origin}`;
}

function seal(connection: Connection, config: Config) {
    return sealCookie(connection, config.key, sessionAad(config));
}

function unseal(value: string | undefined, config: Config): Connection | null {
    const data = unsealCookie(value, config.key, sessionAad(config)) as Connection | null;
    return data && data.expiresAt > Date.now() && data.refreshToken && data.id ? data : null;
}

function clearSession(response: NextResponse) {
    response.cookies.set(sessionCookie, "", { ...cookieOptions, sameSite: "strict", maxAge: 0 });
    return response;
}

function clearState(response: NextResponse) {
    response.cookies.set(stateCookie, "", { ...cookieOptions, sameSite: "lax", maxAge: 0 });
    return response;
}

async function exchange(config: Config, grant: Record<string, string>) {
    const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...grant }),
    });
    const token = await response.json() as GoogleToken;
    if (!response.ok && token.error !== "invalid_grant") {
        throw new Error("Drive token exchange failed.");
    }
    return token;
}

function accessGranted(token: GoogleToken): token is GoogleToken & { access_token: string; expires_in: number } {
    return typeof token.access_token === "string" && Boolean(token.access_token)
        && typeof token.expires_in === "number" && Number.isFinite(token.expires_in) && token.expires_in > 0
        && (!token.scope || token.scope.split(/\s+/).includes(scope));
}

export function driveSessionHandlers(basePath: string) {
    const callbackPath = `${basePath}/api/drive/session`;
    const redirectUri = (config: Config) => `${config.origin}${callbackPath}`;

    async function GET(request: NextRequest) {
        const config = getConfig();
        if (!config) {
            return json({ message: "Persistent Google Drive is not configured." }, 503);
        }

        const target = new URL(`${basePath}/explorer`, config.origin);
        const finish = (error?: string) => {
            if (error) {
                target.searchParams.set("drive", error);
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
            const token = await exchange(config, {
                code,
                grant_type: "authorization_code",
                redirect_uri: redirectUri(config),
            });
            if (!accessGranted(token) || !token.scope || !token.refresh_token) {
                return finish("no-access");
            }

            const connection = {
                id: randomUUID(),
                refreshToken: token.refresh_token,
                expiresAt: Date.now() + cookieAge * 1000,
            };
            const response = finish();
            response.cookies.set(sessionCookie, seal(connection, config), {
                ...cookieOptions,
                sameSite: "strict",
                maxAge: cookieAge,
            });
            return response;
        } catch {
            return finish("failed");
        }
    }

    function startSession(config: Config) {
        const state = createOAuthState();
        const authorization = new URL("https://accounts.google.com/o/oauth2/v2/auth");
        authorization.search = new URLSearchParams({
            client_id: config.clientId,
            redirect_uri: redirectUri(config),
            response_type: "code",
            access_type: "offline",
            prompt: "consent",
            scope,
            state,
        }).toString();

        const response = json({ authorizationUrl: authorization.href });
        response.cookies.set(stateCookie, state, { ...cookieOptions, sameSite: "lax", maxAge: 600 });
        return response;
    }

    async function resumeSession(request: NextRequest, config: Config, connectionId: unknown) {
        const cookie = request.cookies.get(sessionCookie)?.value;
        const connection = unseal(cookie, config);
        if (!connection) {
            return cookie ? clearSession(empty()) : empty();
        }
        if (connectionId && connectionId !== connection.id) {
            return empty();
        }

        try {
            const token = await exchange(config, { refresh_token: connection.refreshToken, grant_type: "refresh_token" });
            if (token.error === "invalid_grant") {
                return clearSession(empty());
            }
            if (!accessGranted(token)) {
                throw new Error("Drive access was not granted.");
            }
            return json({ accessToken: token.access_token, expiresIn: token.expires_in, connectionId: connection.id });
        } catch {
            return json({ message: "Google Drive could not be reconnected. Try again shortly." }, 502);
        }
    }

    async function POST(request: NextRequest) {
        const config = getConfig();
        if (!config) {
            return json({ message: "Persistent Google Drive is not configured." }, 503);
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
                return resumeSession(request, config, body.connectionId);
            default:
                return json({ message: "Invalid Google Drive request." }, 400);
        }
    }

    return { GET, POST };
}
