import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { githubSessionHandlers, persistentGithubEnabled } from "../src/server";

const origin = "https://meldrift.test";
const callback = `${origin}/api/github/session`;
const stateName = "__Host-meldrift-github-state";
const sessionName = "__Host-meldrift-github";
const { GET, POST } = githubSessionHandlers("");
const fetchGithub = vi.fn<typeof fetch>();

function token(access: string, refresh: string, expiresIn = 28800) {
    return Response.json({
        access_token: access,
        expires_in: expiresIn,
        refresh_token: refresh,
        refresh_token_expires_in: 15897600,
        token_type: "bearer",
    });
}

function post(body: object, cookie?: string) {
    return POST(new NextRequest(callback, {
        method: "POST",
        headers: { Origin: origin, "X-Requested-With": "Meldrift", ...(cookie ? { Cookie: cookie } : {}) },
        body: JSON.stringify(body),
    }));
}

async function connect(expiresIn?: number) {
    fetchGithub.mockResolvedValueOnce(token("initial-access", "secret-refresh-token", expiresIn));
    const start = await post({ action: "start" });
    const url = new URL((await start.json()).authorizationUrl);
    const state = start.cookies.get(stateName);
    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(url.searchParams.get("redirect_uri")).toBe(callback);
    expect(state).toMatchObject({ httpOnly: true, secure: true, maxAge: 600, sameSite: "lax" });

    const complete = await GET(new NextRequest(`${callback}?state=${url.searchParams.get("state")}&code=test-code`, {
        headers: { Cookie: `${stateName}=${state!.value}` },
    }));
    expect(complete.headers.get("Location")).toBe(`${origin}/github`);
    expect((fetchGithub.mock.calls[0][1]?.body as URLSearchParams).get("code")).toBe("test-code");
    const cookie = complete.cookies.get(sessionName);
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, path: "/", sameSite: "strict" });
    expect(cookie!.value).not.toContain("secret-refresh-token");
    return `${sessionName}=${cookie!.value}`;
}

beforeEach(() => {
    vi.stubEnv("GITHUB_APP_CLIENT_ID", "client-id");
    vi.stubEnv("GITHUB_APP_CLIENT_SECRET", "client-secret");
    vi.stubEnv("GITHUB_SESSION_KEY", "d3".repeat(32));
    vi.stubEnv("GITHUB_OAUTH_ORIGIN", origin);
    fetchGithub.mockReset();
    vi.stubGlobal("fetch", fetchGithub);
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe("GitHub 연결 세션", () => {
    it("설정이 모두 있어야 켜진다", () => {
        expect(persistentGithubEnabled()).toBe(true);
        vi.stubEnv("GITHUB_OAUTH_ORIGIN", "http://meldrift.test");
        expect(persistentGithubEnabled()).toBe(false);
    });

    it("access token이 남아 있으면 GitHub에 묻지 않고 쿠키의 토큰을 돌려준다", async () => {
        const cookie = await connect();
        const resumed = await post({ action: "resume" }, cookie);
        expect(resumed.headers.get("Cache-Control")).toBe("no-store");
        expect(await resumed.json()).toEqual({ accessToken: "initial-access", expiresIn: expect.any(Number), connectionId: expect.any(String) });
        expect(fetchGithub).toHaveBeenCalledTimes(1);

        expect((await post({ action: "resume", connectionId: "other" }, cookie)).status).toBe(204);
        const logout = await post({ action: "disconnect" }, cookie);
        expect(logout.status).toBe(204);
        expect(logout.cookies.get(sessionName)?.maxAge).toBe(0);
    });

    it("만료가 가까우면 refresh하고 새 쿠키를 심는다", async () => {
        const cookie = await connect(30);
        fetchGithub.mockResolvedValueOnce(token("new-access", "new-refresh"));
        const resumed = await post({ action: "resume" }, cookie);
        expect((await resumed.json()).accessToken).toBe("new-access");
        const body = fetchGithub.mock.calls[1][1]?.body as URLSearchParams;
        expect(body.get("grant_type")).toBe("refresh_token");
        expect(body.get("refresh_token")).toBe("secret-refresh-token");

        const renewed = resumed.cookies.get(sessionName)!;
        expect(renewed.value).not.toBe(cookie.split("=")[1]);
        const again = await post({ action: "resume" }, `${sessionName}=${renewed.value}`);
        expect((await again.json()).accessToken).toBe("new-access");
        expect(fetchGithub).toHaveBeenCalledTimes(2);
    });

    it("refresh token이 이미 교체됐으면 한 번은 다시 시도하게 하고 두 번째에 쿠키를 지운다", async () => {
        const cookie = await connect(30);
        fetchGithub
            .mockResolvedValueOnce(Response.json({ error: "bad_refresh_token" }))
            .mockResolvedValueOnce(Response.json({ error: "bad_refresh_token" }));
        const first = await post({ action: "resume" }, cookie);
        expect(first.status).toBe(409);
        expect(first.cookies.get(sessionName)).toBeUndefined();

        const second = await post({ action: "resume", retry: true }, cookie);
        expect(second.status).toBe(204);
        expect(second.cookies.get(sessionName)?.maxAge).toBe(0);
    });

    it("일시적 장애에는 쿠키를 보존한다", async () => {
        const cookie = await connect(30);
        fetchGithub.mockRejectedValueOnce(new Error("Unavailable"));
        const unavailable = await post({ action: "resume" }, cookie);
        expect(unavailable.status).toBe(502);
        expect(unavailable.cookies.get(sessionName)).toBeUndefined();
    });

    it("만료되지 않는 토큰이면 연결하지 않는다", async () => {
        fetchGithub.mockResolvedValueOnce(Response.json({ access_token: "forever", token_type: "bearer" }));
        const start = await post({ action: "start" });
        const url = new URL((await start.json()).authorizationUrl);
        const complete = await GET(new NextRequest(`${callback}?state=${url.searchParams.get("state")}&code=c`, {
            headers: { Cookie: `${stateName}=${start.cookies.get(stateName)!.value}` },
        }));
        expect(complete.headers.get("Location")).toBe(`${origin}/github?github=no-access`);
        expect(complete.cookies.get(sessionName)).toBeUndefined();
    });

    it("승인 상태가 다르거나 요청 출처가 다르면 GitHub에 요청하지 않는다", async () => {
        const complete = await GET(new NextRequest(`${callback}?state=${"d3".repeat(32)}&code=c`, {
            headers: { Cookie: `${stateName}=${"0e".repeat(32)}` },
        }));
        expect(complete.headers.get("Location")).toBe(`${origin}/github?github=invalid-state`);
        const foreign = await POST(new NextRequest(callback, {
            method: "POST",
            headers: { Origin: "https://other.test", "X-Requested-With": "Meldrift" },
            body: JSON.stringify({ action: "start" }),
        }));
        expect(foreign.status).toBe(403);
        expect(fetchGithub).not.toHaveBeenCalled();
    });
});
