import { createCipheriv, createDecipheriv, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

const scope = "https://www.googleapis.com/auth/drive.file";
const stateCookie = "__Host-meldrift-drive-state";
const sessionCookie = "__Host-meldrift-drive";
const cookieAge = 365 * 24 * 60 * 60;
const cookieOptions = { httpOnly: true, secure: true, path: "/" } as const;
const noStore = { "Cache-Control": "no-store" } as const;

function getConfig() {
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET;
    const hexKey = process.env.GOOGLE_DRIVE_SESSION_KEY;
    const origin = process.env.GOOGLE_DRIVE_OAUTH_ORIGIN;
    if (!clientId || !clientSecret || !hexKey || !/^[0-9a-f]{64}$/i.test(hexKey) || !origin) { return null; }
    try {
        const url = new URL(origin);
        if (url.protocol === "https:" && url.origin === origin) {
            return { clientId, clientSecret, origin, key: Buffer.from(hexKey, "hex") };
        }
    } catch { /* An invalid origin leaves persistent OAuth disabled. */ }
    return null;
}

export function persistentDriveEnabled() {
    return getConfig() !== null;
}

type Config = NonNullable<ReturnType<typeof getConfig>>;
type Connection = { id: string; refreshToken: string; expiresAt: number };
type GoogleToken = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };

function seal(connection: Connection, { key, clientId, origin }: Config) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(`${sessionCookie}:${clientId}:${origin}`));
    const data = Buffer.concat([cipher.update(JSON.stringify(connection), "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

function unseal(value: string | undefined, { key, clientId, origin }: Config): Connection | null {
    if (!value || value.length > 4096 || !/^[a-zA-Z0-9_-]+$/.test(value)) { return null; }
    try {
        const bytes = Buffer.from(value, "base64url");
        const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
        decipher.setAAD(Buffer.from(`${sessionCookie}:${clientId}:${origin}`));
        decipher.setAuthTag(bytes.subarray(12, 28));
        const data = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8")) as Connection;
        return data.expiresAt > Date.now() && data.refreshToken && data.id ? data : null;
    } catch { return null; }
}

function clearSession(response: NextResponse) {
    response.cookies.set(sessionCookie, "", { ...cookieOptions, sameSite: "strict", maxAge: 0 });
    return response;
}

function json(body: object, status = 200) {
    return NextResponse.json(body, { status, headers: noStore });
}

function empty() {
    return new NextResponse(null, { status: 204, headers: noStore });
}

async function exchange(config: Config, grant: Record<string, string>) {
    const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
        body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...grant }),
    });
    const token = await response.json() as GoogleToken;
    if (!response.ok && token.error !== "invalid_grant") { throw new Error("Drive token exchange failed."); }
    return token;
}

function accessGranted(token: GoogleToken): token is GoogleToken & { access_token: string; expires_in: number } {
    return typeof token.access_token === "string" && Boolean(token.access_token)
        && typeof token.expires_in === "number" && Number.isFinite(token.expires_in) && token.expires_in > 0
        && (!token.scope || token.scope.split(/\s+/).includes(scope));
}

export function driveSessionHandlers(basePath: string) {
    const callbackPath = `${basePath}/api/drive/session`;

    async function GET(request: NextRequest) {
        const config = getConfig();
        if (!config) { return json({ message: "Persistent Google Drive is not configured." }, 503); }
        const target = new URL(`${basePath}/explorer`, config.origin);
        const finish = (error?: string) => {
            if (error) { target.searchParams.set("drive", error); }
            const response = NextResponse.redirect(target, { status: 303, headers: noStore });
            response.cookies.set(stateCookie, "", { ...cookieOptions, sameSite: "lax", maxAge: 0 });
            return response;
        };
        const sent = request.nextUrl.searchParams.get("state");
        const expected = request.cookies.get(stateCookie)?.value;
        const code = request.nextUrl.searchParams.get("code");
        if (!sent || !expected || !/^[a-f0-9]{64}$/.test(sent) || !/^[a-f0-9]{64}$/.test(expected)
            || !timingSafeEqual(Buffer.from(sent, "hex"), Buffer.from(expected, "hex"))) {
            return finish("invalid-state");
        }
        if (!code || request.nextUrl.searchParams.has("error")) { return finish("denied"); }
        try {
            const token = await exchange(config, { code, grant_type: "authorization_code", redirect_uri: `${config.origin}${callbackPath}` });
            if (!accessGranted(token) || !token.scope || !token.refresh_token) { return finish("no-access"); }
            const response = finish();
            response.cookies.set(sessionCookie, seal({
                id: randomUUID(), refreshToken: token.refresh_token, expiresAt: Date.now() + cookieAge * 1000,
            }, config), { ...cookieOptions, sameSite: "strict", maxAge: cookieAge });
            return response;
        } catch { return finish("failed"); }
    }

    async function POST(request: NextRequest) {
        const config = getConfig();
        if (!config) { return json({ message: "Persistent Google Drive is not configured." }, 503); }
        if (request.headers.get("Origin") !== config.origin || request.headers.get("X-Requested-With") !== "Meldrift") {
            return json({ message: "Invalid request origin." }, 403);
        }
        const body = await request.json().catch(() => null);
        switch (body?.action) {
            case "start": {
                const state = randomBytes(32).toString("hex");
                const authorization = new URL("https://accounts.google.com/o/oauth2/v2/auth");
                authorization.search = new URLSearchParams({
                    client_id: config.clientId, redirect_uri: `${config.origin}${callbackPath}`,
                    response_type: "code", access_type: "offline", prompt: "consent", scope, state,
                }).toString();
                const response = json({ authorizationUrl: authorization.href });
                response.cookies.set(stateCookie, state, { ...cookieOptions, sameSite: "lax", maxAge: 600 });
                return response;
            }
            case "disconnect": {
                const response = clearSession(empty());
                response.cookies.set(stateCookie, "", { ...cookieOptions, sameSite: "lax", maxAge: 0 });
                return response;
            }
            case "resume": {
                const cookie = request.cookies.get(sessionCookie)?.value;
                const connection = unseal(cookie, config);
                if (!connection) { return cookie ? clearSession(empty()) : empty(); }
                if (body.connectionId && body.connectionId !== connection.id) { return empty(); }
                try {
                    const token = await exchange(config, { refresh_token: connection.refreshToken, grant_type: "refresh_token" });
                    if (token.error === "invalid_grant") { return clearSession(empty()); }
                    if (!accessGranted(token)) { throw new Error("Drive access was not granted."); }
                    return json({ accessToken: token.access_token, expiresIn: token.expires_in, connectionId: connection.id });
                } catch {
                    return json({ message: "Google Drive could not be reconnected. Try again shortly." }, 502);
                }
            }
            default: return json({ message: "Invalid Google Drive request." }, 400);
        }
    }
    return { GET, POST };
}
