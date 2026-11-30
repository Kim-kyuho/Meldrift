import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { driveSessionHandlers } from "../src/server";

const origin = "https://meldrift.test";
const callback = `${origin}/api/drive/session`;
const scope = "https://www.googleapis.com/auth/drive.file";
const stateName = "__Host-meldrift-drive-state";
const sessionName = "__Host-meldrift-drive";
const { GET, POST } = driveSessionHandlers("");
const fetchGoogle = vi.fn<typeof fetch>();

function post(action: string, cookie?: string, connectionId?: string) {
    return POST(new NextRequest(callback, {
        method: "POST",
        headers: { Origin: origin, "X-Requested-With": "Meldrift", ...(cookie ? { Cookie: cookie } : {}) },
        body: JSON.stringify({ action, connectionId }),
    }));
}

function finish(state: string, cookie: string) {
    return GET(new NextRequest(`${callback}?state=${state}&code=test-code`, { headers: { Cookie: cookie } }));
}

async function connect() {
    const start = await post("start");
    const url = new URL((await start.json()).authorizationUrl);
    const state = start.cookies.get(stateName);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("scope")).toBe(scope);
    expect(url.searchParams.get("redirect_uri")).toBe(callback);
    expect(state).toMatchObject({ httpOnly: true, secure: true, maxAge: 600, sameSite: "lax" });
    const complete = await finish(url.searchParams.get("state")!, `${stateName}=${state!.value}`);
    expect(complete.headers.get("Location")).toBe(`${origin}/explorer`);
    expect(complete.cookies.get(stateName)?.maxAge).toBe(0);
    const cookie = complete.cookies.get(sessionName);
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, path: "/", sameSite: "strict" });
    expect(cookie!.maxAge).toBeGreaterThan(0);
    expect(cookie!.value).not.toContain("secret-refresh-token");
    return `${sessionName}=${cookie!.value}`;
}

beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID", "client-id");
    vi.stubEnv("GOOGLE_DRIVE_CLIENT_SECRET", "client-secret");
    vi.stubEnv("GOOGLE_DRIVE_SESSION_KEY", "d3".repeat(32));
    vi.stubEnv("GOOGLE_DRIVE_OAUTH_ORIGIN", origin);
    fetchGoogle.mockReset();
    vi.stubGlobal("fetch", fetchGoogle);
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("Google Drive 연결 세션", () => {
    it("새 요청에서 연결을 갱신하고 해제 시 쿠키를 지운다", async () => {
        fetchGoogle.mockResolvedValueOnce(Response.json({
            scope, access_token: "initial-access", refresh_token: "secret-refresh-token", expires_in: 3600,
        })).mockResolvedValueOnce(Response.json({ access_token: "new-access", expires_in: 3600 }));
        const cookie = await connect();
        const resumed = await post("resume", cookie);
        const result = await resumed.json();
        expect(resumed.headers.get("Cache-Control")).toBe("no-store");
        expect(result).toEqual({ accessToken: "new-access", expiresIn: 3600, connectionId: expect.any(String) });
        expect((fetchGoogle.mock.calls[1][1]?.body as URLSearchParams).get("refresh_token")).toBe("secret-refresh-token");
        expect((await post("resume", cookie, "different-connection")).status).toBe(204);
        expect(fetchGoogle).toHaveBeenCalledTimes(2);
        const logout = await post("disconnect", cookie);
        expect(logout.status).toBe(204);
        expect(logout.cookies.get(sessionName)?.maxAge).toBe(0);
        expect((await post("resume")).status).toBe(204);
    });

    it("승인 상태가 일치하지 않거나 요청 출처가 다르면 구글 토큰을 요청하지 않는다", async () => {
        const complete = await finish("d3".repeat(32), `${stateName}=${"0e".repeat(32)}`);
        expect(complete.headers.get("Location")).toBe(`${origin}/explorer?drive=invalid-state`);
        const foreign = await POST(new NextRequest(callback, {
            method: "POST", headers: { Origin: "https://other.test", "X-Requested-With": "Meldrift" },
            body: JSON.stringify({ action: "start" }),
        }));
        expect(foreign.status).toBe(403);
        expect(fetchGoogle).not.toHaveBeenCalled();
    });

    it("일시적 장애에는 연결 쿠키를 보존하고 권한이 취소되면 지운다", async () => {
        fetchGoogle.mockResolvedValueOnce(Response.json({
            scope, access_token: "initial-access", refresh_token: "secret-refresh-token", expires_in: 3600,
        })).mockRejectedValueOnce(new Error("Unavailable"))
            .mockResolvedValueOnce(Response.json({ error: "invalid_grant" }, { status: 400 }));
        const cookie = await connect();
        const unavailable = await post("resume", cookie);
        expect(unavailable.status).toBe(502);
        expect(unavailable.cookies.get(sessionName)).toBeUndefined();
        const revoked = await post("resume", cookie);
        expect(revoked.status).toBe(204);
        expect(revoked.cookies.get(sessionName)?.maxAge).toBe(0);
    });
});
