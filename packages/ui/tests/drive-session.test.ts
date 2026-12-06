import { afterEach, expect, it, vi } from "vitest";
import { disconnectDriveSession, resumeDriveClient } from "../src/features/google-drive/drive-session";

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it("접근 토큰 만료 전에는 캐시를 사용하고 만료 이후의 갱신은 한 번만 요청한다", async () => {
    const endpoint = "/api/drive/session";
    const now = vi.spyOn(Date, "now").mockReturnValue(0);
    const responses = vi.fn<typeof fetch>().mockImplementation(async (url, options) => {
        if (url === endpoint) {
            const request = JSON.parse(String(options?.body));
            const accessToken = request.connectionId === "connection" ? "renewed" : "initial";
            return Response.json({ connectionId: "connection", accessToken, expiresIn: 3600 });
        }
        return Response.json({ user: { permissionId: "account" } });
    });
    vi.stubGlobal("fetch", responses);
    const client = await resumeDriveClient(endpoint);
    await client!.account();
    expect(new Headers(responses.mock.calls[1][1]?.headers).get("authorization")).toBe("Bearer initial");
    now.mockReturnValue(3_600_000);
    await Promise.all([client!.account(), client!.account()]);
    const apiCalls = responses.mock.calls.filter(([url]) => url === endpoint);
    expect(apiCalls.map(([, opts]) => JSON.parse(String(opts?.body)))).toEqual([
        { action: "resume" }, { action: "resume", connectionId: "connection" },
    ]);
    expect(new Headers(responses.mock.calls.at(-1)?.[1]?.headers).get("authorization")).toBe("Bearer renewed");
});

it("연결 해제 이후 새 화면에서는 Drive 클라이언트를 복원하지 않는다", async () => {
    const responses = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", responses);
    await disconnectDriveSession("/api/drive/session");
    expect(await resumeDriveClient("/api/drive/session")).toBeNull();
    expect(responses.mock.calls.map(([, opts]) => JSON.parse(String(opts?.body)).action)).toEqual(["disconnect", "resume"]);
});
