import { createHash } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({ ignoreHTTPSErrors: true });

const folderMime = "application/vnd.google-apps.folder";
const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
type File = { id: string; name: string; mimeType: string; parents?: string[]; appProperties?: Record<string, string>; trashed?: boolean; data?: Buffer; headRevisionId?: string };

async function touchDrag(page: Page, source: Locator, target: Locator) {
    const point = async (locator: Locator) => {
        const box = (await locator.boundingBox())!;
        return [{ identifier: 0, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }];
    };
    const from = await point(source);
    const to = await point(target);
    await source.dispatchEvent("touchstart", { touches: from, changedTouches: from, targetTouches: from });
    await page.waitForTimeout(500);
    await source.dispatchEvent("touchmove", { touches: to, changedTouches: to, targetTouches: to });
    await source.dispatchEvent("touchend", { touches: [], changedTouches: to, targetTouches: [] });
}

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
                capabilities: { canModifyContent: true, canRename: true, canTrash: true, canAddChildren: true, canMoveItemWithinDrive: true },
            };
        };
        if (method === "OPTIONS") {
            return route.fulfill({ status: 204, headers });
        }
        if (url.pathname.endsWith("/about")) {
            return send({ user: { permissionId: "fixture-account", displayName: "Drive Test" } });
        }
        if (url.pathname.endsWith("/generateIds")) {
            return send({ ids: [`id-${++serial}`] });
        }
        const id = url.pathname.match(/\/files\/([^/]+)$/)?.[1];
        const existing = id ? files.get(id) : undefined;
        if (method === "GET") {
            if (id) {
                if (!existing) {
                    return send({}, 404);
                }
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
        if (method !== "PATCH" && method !== "POST") {
            return send({}, 405);
        }
        const copyId = url.pathname.match(/\/files\/([^/]+)\/copy$/)?.[1];
        if (copyId) {
            const source = files.get(copyId);
            if (!source) {
                return send({}, 404);
            }
            const copy = { ...source, ...request.postDataJSON(), id: `id-${++serial}` } as File;
            files.set(copy.id, copy);
            return send(meta(copy));
        }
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
        const parent = url.searchParams.get("addParents");
        if (parent) {
            next.parents = [parent];
        }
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

test("Drive 제목에 공식 로고를 표시하고 로컬 Explorer는 제공하지 않는다", async ({ page, request }) => {
    await page.goto("/explorer");
    const heading = page.getByRole("heading", { name: "Google Drive" });
    await expect(heading).toHaveCSS("color", "rgb(0, 0, 0)");
    const logo = heading.locator(".google-drive-mark");
    await expect(logo).toBeVisible();
    await expect(logo).toHaveCSS("background-image", /^url\(/);
    expect(await logo.evaluate(async (element) => {
        const url = getComputedStyle(element).backgroundImage.match(/^url\("?(.*?)"?\)$/)?.[1];
        if (!url) {
            return false;
        }
        const image = new Image();
        image.src = url;
        await image.decode();
        return image.naturalWidth > 0;
    })).toBe(true);
    await expect(page.getByRole("link", { name: "Local Explorer" })).toHaveCount(0);
    expect((await request.get("/explorer/local", { maxRedirects: 0 })).status()).toBe(404);
});

test("Drive 문서에서 명시적 저장 시에만 이미지 파일을 올리고 삭제는 휴지통으로 보낸다", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile-safari", "Drive 파일 전환과 복원은 데스크톱 및 iPad에서 검증한다");
    const drive = await mockDrive(page);
    await page.goto("/explorer");
    test.skip(await page.getByText("Google Drive is not configured.").isVisible(), "외부 서버에 Google Drive Client ID가 설정되지 않았다");
    await page.getByRole("button", { name: "Connect Google Drive", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Google Drive Explorer" });
    const trash = explorer.getByRole("button", { name: "Move to Trash", exact: true });
    const trashDialog = page.getByRole("dialog", { name: "Move to Trash" });
    await expect(trash).toHaveCount(0);
    await page.getByRole("button", { name: "New folder", exact: true }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("Project");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    const folder = page.getByRole("treeitem", { name: "Project" });
    await expect(folder).toHaveCSS("color", "rgb(0, 0, 0)");
    await folder.click();
    await page.getByRole("button", { name: "New Markdown" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("notes");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    const document = page.getByRole("treeitem", { name: "notes.md" });
    await expect(document).toHaveAttribute("aria-current", "page");
    await expect(document).toHaveCSS("color", "rgb(0, 0, 0)");
    const markdown = [...drive.files.values()].find((file) => file.name === "notes.md")!;
    const project = [...drive.files.values()].find((file) => file.name === "Project")!;
    expect(markdown.parents).toEqual([project.id]);

    const fileName = page.getByText("notes.md", { exact: true });
    const hideFiles = page.getByRole("button", { name: "Hide files" });
    const showExplorer = page.getByRole("button", { name: "Show Explorer" });
    await expect(fileName).toHaveCount(1);
    await expect(showExplorer).toHaveCount(0);
    const iconColor = await hideFiles.locator("svg").evaluate((icon) => getComputedStyle(icon).color);
    await hideFiles.click();
    await expect(showExplorer.getByText("notes.md", { exact: true })).toBeVisible();
    await expect(showExplorer.locator("svg")).toHaveCSS("color", iconColor);
    await page.getByLabel("Upload image").setInputFiles({ name: "fixture.png", mimeType: "image/png", buffer: pixel });
    const image = page.locator(".meldrift-board img").first();
    await expect(image).toBeVisible();
    expect(drive.uploads).toEqual(["text/markdown"]);
    const area = (await page.locator(".board-scroll-layer").boundingBox())!;
    await page.mouse.click(area.x + area.width - 95, area.y + area.height - 115);
    await page.getByRole("button", { name: "Open board menu" }).click();
    await page.getByRole("button", { name: "Save to Google Drive" }).click();
    const savedMessage = page.getByText("Saved to Google Drive", { exact: true });
    await expect(savedMessage).toBeVisible();
    await expect(savedMessage).toHaveCount(0);
    const imageFolder = [...drive.files.values()].find((file) => file.mimeType === folderMime && file.name === "screenshot")!;
    const asset = [...drive.files.values()].find((file) => file.mimeType.startsWith("image/"))!;
    expect(imageFolder.parents).toEqual([project.id]);
    expect(asset.parents).toEqual([imageFolder.id]);

    await showExplorer.click();
    await expect(hideFiles).toBeVisible();
    await expect(showExplorer).toHaveCount(0);
    const reloadDriveVersion = async () => {
        const dialog = page.getByRole("dialog", { name: "Reload Drive version" });
        await explorer.getByRole("button", { name: "Reload Drive version" }).click();
        await dialog.getByRole("button", { name: "Reload Drive version" }).click();
        await expect(dialog).toHaveCount(0);
    };
    await reloadDriveVersion();
    await expect(image).toBeVisible();

    const editedMarkdown = drive.files.get(markdown.id)!;
    editedMarkdown.data = Buffer.from("# Edited in Drive\n");
    editedMarkdown.headRevisionId = "external-edit";
    await reloadDriveVersion();
    const restoreCanvas = explorer.getByRole("button", { name: "Restore previous canvas" });
    await expect(restoreCanvas).toHaveCSS("color", "rgb(0, 0, 0)");
    await expect(restoreCanvas).toHaveCSS("border-top-color", "rgb(0, 0, 0)");
    await restoreCanvas.click();
    const restoreDialog = page.getByRole("dialog", { name: "Restore previous canvas" });
    await restoreDialog.getByRole("button", { name: "Restore previous canvas" }).click();
    await expect(restoreDialog).toHaveCount(0);
    await expect(image).toBeVisible();
    await explorer.getByRole("button", { name: "Save canvas", exact: true }).click();
    await expect(page.getByText("Canvas saved to Google Drive", { exact: true })).toBeVisible();
    await page.getByLabel("Upload image").setInputFiles({ name: "fixture.png", mimeType: "image/png", buffer: pixel });
    await expect(explorer.getByText("Local changes", { exact: true })).toBeVisible();
    await page.mouse.click(area.x + area.width - 95, area.y + area.height - 115);
    await reloadDriveVersion();

    await page.getByRole("button", { name: "New folder", exact: true }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("Subfolder");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("treeitem")).toHaveText(["Project", "notes.md", "Subfolder"]);

    const rename = explorer.getByRole("button", { name: "Rename", exact: true });
    const renameDialog = page.getByRole("dialog", { name: "Rename" });
    const subfolder = page.getByRole("treeitem", { name: "Subfolder" });
    await subfolder.click();
    await expect(explorer.getByRole("button", { name: "Reload Drive version" })).toHaveCount(0);
    await expect(explorer.getByRole("button", { name: "Download canvas copy" })).toHaveCount(0);
    await expect(document).toHaveAttribute("aria-current", "page");
    await rename.click();
    await expect(renameDialog.getByRole("textbox", { name: "Name" })).toHaveValue("Subfolder");
    await renameDialog.getByRole("textbox", { name: "Name" }).fill("Work");
    await renameDialog.getByRole("button", { name: "Rename" }).click();
    const workFolder = page.getByRole("treeitem", { name: "Work" });
    await expect(workFolder).toHaveAttribute("aria-selected", "true");
    await expect(document).toHaveAttribute("aria-current", "page");
    const work = [...drive.files.values()].find((file) => file.name === "Work")!;
    expect(work.parents).toEqual([project.id]);

    if (testInfo.project.name === "desktop-chromium") {
        await document.click();
        await document.dragTo(workFolder);
        await expect.poll(() => drive.files.get(markdown.id)?.parents).toEqual([work.id]);
        await expect(document).toBeVisible();
        await reloadDriveVersion();
        await expect(image).toBeVisible();
        await document.dragTo(folder);
        await expect.poll(() => drive.files.get(markdown.id)?.parents).toEqual([project.id]);
        const rootFolder = [...drive.files.values()].find((file) => file.appProperties?.meldriftRole === "workspace")!;
        await workFolder.dragTo(explorer.getByRole("button", { name: "Select Meldrift folder" }));
        await expect.poll(() => drive.files.get(work.id)?.parents).toEqual([rootFolder.id]);
        await workFolder.dragTo(folder);
        await expect.poll(() => drive.files.get(work.id)?.parents).toEqual([project.id]);
    } else {
        await touchDrag(page, document, workFolder);
        await expect.poll(() => drive.files.get(markdown.id)?.parents).toEqual([work.id]);
        await touchDrag(page, document, folder);
        await expect.poll(() => drive.files.get(markdown.id)?.parents).toEqual([project.id]);
    }

    await explorer.getByRole("button", { name: "Select Meldrift folder" }).click();
    await expect(trash).toHaveCount(0);
    await expect(rename).toHaveCount(0);
    await expect(document).toHaveAttribute("aria-current", "page");
    await expect(document).toHaveAttribute("aria-selected", "false");
    await document.click();
    await expect(document).toHaveAttribute("aria-selected", "true");
    await expect(explorer.getByRole("button", { name: "Reload Drive version" })).toBeVisible();
    await rename.click();
    await renameDialog.getByRole("textbox", { name: "Name" }).fill("renamed-notes");
    await renameDialog.getByRole("button", { name: "Rename" }).click();
    await expect(page.getByRole("treeitem", { name: "renamed-notes.md" })).toHaveAttribute("aria-current", "page");
    await expect(trash).toHaveCount(1);
    await trash.click();
    await expect(trashDialog.getByText("Move renamed-notes.md to Google Drive Trash?")).toBeVisible();
    await trashDialog.getByRole("button", { name: "Move to Trash" }).click();
    await expect(page.getByText("Moved to Google Drive Trash")).toBeVisible();
    await expect(trashDialog).toHaveCount(0);
    expect(drive.files.get(markdown.id)?.trashed).toBe(true);
    expect(drive.files.get(asset.id)?.trashed).not.toBe(true);

    await workFolder.click();
    if (await workFolder.getAttribute("aria-expanded") !== "true") {
        await workFolder.press("ArrowRight");
    }
    await page.getByRole("button", { name: "New Markdown" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("nested-notes");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("treeitem", { name: "nested-notes.md" })).toHaveAttribute("aria-current", "page");

    await folder.click();
    await expect(folder).toHaveAttribute("aria-selected", "true");
    await expect(trash).toHaveCount(1);
    await trash.click();
    await expect(trashDialog.getByText("Move the folder Project and its contents to Google Drive Trash?")).toBeVisible();
    await trashDialog.getByRole("button", { name: "Move to Trash" }).click();
    await expect(folder).toHaveCount(0);
    await expect(workFolder).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open board menu" })).toHaveCount(0);
    await expect(trash).toHaveCount(0);
    expect(drive.files.get(project.id)?.trashed).toBe(true);
    expect([...drive.files.values()].find((file) => file.name === "nested-notes.md")?.trashed).not.toBe(true);
});
