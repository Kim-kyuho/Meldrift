import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const folderMime = "application/vnd.google-apps.folder";
const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
type File = { id: string; name: string; mimeType: string; parents?: string[]; appProperties?: Record<string, string>; trashed?: boolean; data?: Buffer; headRevisionId?: string };

async function mockDrive(page: Page) {
    let serial = 0;
    const files = new Map<string, File>();
    const uploads: string[] = [];
    await page.addInitScript(() => {
        Object.defineProperty(window, "google", { value: {
            accounts: { oauth2: { initTokenClient: (options: { callback: (token: object) => void; scope: string }) => ({
                requestAccessToken: () => options.callback({ access_token: "fake-token", scope: options.scope }),
            }) } },
        } });
    });
    await page.route("https://www.googleapis.com/**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const method = request.method();
        const headers = {
            "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type",
            "access-control-allow-methods": "GET,POST,PATCH,OPTIONS",
        };
        const send = (body: object, status = 200) => route.fulfill({ status, headers, json: body });
        const meta = (file: File) => {
            const { data, ...properties } = file;
            return { ...properties, size: String(data?.byteLength ?? 0),
                sha256Checksum: data ? createHash("sha256").update(data).digest("hex") : undefined,
                capabilities: { canModifyContent: true, canRename: true, canTrash: true, canAddChildren: true },
            };
        };
        if (method === "OPTIONS") { return route.fulfill({ status: 204, headers }); }
        if (url.pathname.endsWith("/about")) { return send({ user: { permissionId: "fixture-account", displayName: "Drive Test" } }); }
        if (url.pathname.endsWith("/generateIds")) { return send({ ids: [`id-${++serial}`] }); }
        const id = url.pathname.match(/\/files\/([^/]+)$/)?.[1];
        const existing = id ? files.get(id) : undefined;
        if (method === "GET") {
            if (id) {
                if (!existing) { return send({}, 404); }
                if (url.searchParams.get("alt") === "media") {
                    return route.fulfill({ headers, contentType: existing.mimeType, body: existing.data ?? Buffer.alloc(0) });
                }
                return send(meta(existing));
            }
            const q = url.searchParams.get("q") ?? "";
            const parent = q.match(/'([^']+)' in parents/)?.[1];
            const property = q.match(/key='([^']+)' and value='([^']+)'/);
            const items = [...files.values()].filter((file) => !file.trashed
                && (!parent || file.parents?.includes(parent))
                && (!property || file.appProperties?.[property[1]] === property[2]));
            return send({ files: items.map(meta) });
        }
        if (method !== "PATCH" && method !== "POST") { return send({}, 405); }
        const contentType = request.headers()["content-type"];
        let details = {};
        let data: Buffer | undefined;
        let mimeType = existing?.mimeType;
        const body = request.postDataBuffer() ?? Buffer.alloc(0);
        if (url.searchParams.get("uploadType") === "multipart") {
            const boundary = contentType.split("boundary=")[1];
            const parts = body.toString("latin1").split(`--${boundary}`);
            details = JSON.parse(Buffer.from(parts[1].split("\r\n\r\n")[1].slice(0, -2), "latin1").toString("utf8"));
            const start = parts[2].indexOf("\r\n\r\n");
            mimeType = parts[2].slice(0, start).match(/Content-Type: ([^\r\n]+)/)?.[1];
            data = Buffer.from(parts[2].slice(start + 4, -2), "latin1");
        } else if (url.searchParams.get("uploadType") === "media") {
            data = body;
        } else {
            details = request.postDataJSON();
        }
        const next = { ...existing, ...details } as File;
        if (data) {
            next.data = data;
            next.mimeType = mimeType ?? next.mimeType;
            next.headRevisionId = `revision-${++serial}`;
            uploads.push(next.mimeType);
        }
        files.set(next.id, next);
        return send(meta(next));
    });
    return { files, uploads };
}

test("Drive 문서에서 명시적 저장 시에만 이미지 파일을 올리고 삭제는 휴지통으로 보낸다", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile-safari", "Drive 파일 전환과 복원은 데스크톱 및 iPad에서 검증한다");
    const drive = await mockDrive(page);
    await page.goto("/explorer");
    test.skip(await page.getByText("Google Drive is not configured.").isVisible(), "외부 서버에 Google Drive Client ID가 설정되지 않았다");
    await page.getByRole("button", { name: "Connect Google Drive", exact: true }).click();
    await page.getByRole("button", { name: "New folder", exact: true }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("Project");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("treeitem", { name: "Project" }).click();
    await page.getByRole("button", { name: "New Markdown" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("notes");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("treeitem", { name: "notes.md" })).toHaveAttribute("aria-current", "page");
    const markdown = [...drive.files.values()].find((file) => file.name === "notes.md")!;
    const project = [...drive.files.values()].find((file) => file.name === "Project")!;
    expect(markdown.parents).toEqual([project.id]);

    await page.getByRole("button", { name: "Hide files" }).click();
    await page.getByLabel("Upload image").setInputFiles({ name: "fixture.png", mimeType: "image/png", buffer: pixel });
    const image = page.locator(".meldrift-board img").first();
    await expect(image).toBeVisible();
    expect(drive.uploads).toEqual(["text/markdown"]);
    const area = (await page.locator(".board-scroll-layer").boundingBox())!;
    await page.mouse.click(area.x + area.width - 95, area.y + area.height - 115);
    await page.getByRole("button", { name: "Open board menu" }).click();
    await page.getByRole("button", { name: "Save to Google Drive" }).click();
    await expect(page.getByText("Saved to Google Drive", { exact: true })).toBeVisible();
    const imageFolder = [...drive.files.values()].find((file) => file.mimeType === folderMime && file.name === "image")!;
    const asset = [...drive.files.values()].find((file) => file.mimeType.startsWith("image/"))!;
    expect(imageFolder.parents).toEqual([project.id]);
    expect(asset.parents).toEqual([imageFolder.id]);

    await page.getByRole("button", { name: "Show Explorer" }).click();
    await page.getByRole("button", { name: "Reload Drive version" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Reload Drive version" }).click();
    await expect(image).toBeVisible();
    await page.getByRole("button", { name: "Move to Trash", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Move to Trash" }).click();
    await expect(page.getByText("Moved to Google Drive Trash")).toBeVisible();
    expect(drive.files.get(markdown.id)?.trashed).toBe(true);
    expect(drive.files.get(asset.id)?.trashed).not.toBe(true);
});
