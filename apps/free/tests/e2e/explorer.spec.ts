import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

test.use({ ignoreHTTPSErrors: true });

async function seedDirectory(root: string) {
    await mkdir(root, { recursive: true });
    await Promise.all([
        writeFile(path.join(root, "a.md"), "# A\nOriginal A."),
        writeFile(path.join(root, "b.md"), "# B\nOriginal B."),
    ]);
}

async function installDirectoryFixture(page: Page, root: string) {
    await page.exposeBinding("explorerReadDisk", async (_source, relative: string) => {
        try {
            return [...await readFile(path.join(root, relative))];
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
                throw error;
            }
            return null;
        }
    });
    await page.exposeBinding("explorerWriteDisk", async (_source, relative: string, bytes: number[]) => {
        const file = path.join(root, relative);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, Uint8Array.from(bytes));
    });
    await page.addInitScript(() => {
        const host = window as unknown as {
            denyExplorerWrites?: boolean;
            explorerReadDisk: (relative: string) => Promise<number[] | null>;
            explorerWriteDisk: (relative: string, bytes: number[]) => Promise<void>;
        };
        function directory(parts: string[]) {
            function fileHandle(name: string) {
                const relative = [...parts, name].join("/");
                return {
                    kind: "file",
                    name,
                    getFile: async () => new File([Uint8Array.from((await host.explorerReadDisk(relative)) ?? [])], name),
                    createWritable: async () => {
                        let staged: number[] = [];
                        return {
                            write: async (bytes: ArrayBuffer) => { staged = [...new Uint8Array(bytes)]; },
                            close: async () => host.explorerWriteDisk(relative, staged),
                            abort: async () => {},
                        };
                    },
                };
            }
            return {
                name: parts.at(-1) ?? "Local project",
                requestPermission: async () => host.denyExplorerWrites ? "denied" : "granted",
                async *values() {
                    yield fileHandle("a.md");
                    yield fileHandle("b.md");
                },
                getDirectoryHandle: async (name: string) => directory([...parts, name]),
                getFileHandle: async (name: string, options?: { create?: boolean }) => {
                    const relative = [...parts, name].join("/");
                    if (!options?.create && !await host.explorerReadDisk(relative)) {
                        throw new DOMException("Missing", "NotFoundError");
                    }
                    return fileHandle(name);
                },
            };
        }
        Object.defineProperty(window, "showDirectoryPicker", { value: async () => directory([]), configurable: true });
    });
}

const file = (page: Page, name: string) => page.getByRole("treeitem", { name, exact: true });
const canvas = (page: Page) => page.locator(".meldrift-board");

async function editMemo(page: Page, text: string) {
    await page.getByRole("button", { name: "Hide files" }).click();
    await canvas(page).locator(".memo-editor-content").dblclick();
    await canvas(page).locator('.card-editing [contenteditable="true"]').fill(text);
    const scroll = (await page.locator(".board-scroll-layer").boundingBox())!;
    await page.mouse.click(scroll.x + scroll.width - 92, scroll.y + scroll.height - 115);
    await expect(canvas(page).locator(".card-editing")).toHaveCount(0);
    await page.getByRole("button", { name: "Show Explorer" }).click();
}

test("문서 전환 전에 해당 캔버스만 저장하고 새 세션에서도 문서별로 복원한다", async ({ page, browser }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "직접 폴더 저장 시나리오는 데스크톱 Chromium에서 검증한다");
    const root = testInfo.outputPath("project");
    const legacy = path.join(root, ".meldrift", "canvas.sqlite");
    const canvasA = path.join(root, ".meldrift", "canvases", "a.md.sqlite");
    const canvasB = path.join(root, ".meldrift", "canvases", "b.md.sqlite");
    await seedDirectory(root);
    await mkdir(path.dirname(legacy), { recursive: true });
    await writeFile(legacy, "Old folder canvas");
    await installDirectoryFixture(page, root);
    await page.goto("/explorer/local");
    await page.getByRole("button", { name: "Open folder" }).click();
    await expect(file(page, "a.md")).toBeVisible();
    await expect(canvas(page)).toHaveCount(0);

    await file(page, "a.md").click();
    await expect(canvas(page).getByText("Original A.")).toBeVisible();
    await expect(readFile(canvasA)).rejects.toMatchObject({ code: "ENOENT" });
    await editMemo(page, "Edited A");
    await page.evaluate(() => { Reflect.set(window, "denyExplorerWrites", true); });
    await file(page, "b.md").click();
    await expect(page.getByRole("complementary", { name: "Meldrift Explorer" }).getByRole("alert"))
        .toHaveText(/Write access was not granted/);
    await expect(file(page, "a.md")).toHaveAttribute("aria-current", "page");
    await expect(canvas(page).getByText("Edited A")).toBeVisible();
    await expect(readFile(canvasA)).rejects.toMatchObject({ code: "ENOENT" });
    await page.getByRole("button", { name: "Open without saving" }).click();
    await page.getByRole("dialog", { name: "Unsaved canvas changes" }).getByRole("button", { name: "Cancel" }).click();
    await expect(file(page, "a.md")).toHaveAttribute("aria-current", "page");

    await page.evaluate(() => { Reflect.set(window, "denyExplorerWrites", false); });
    await file(page, "b.md").click();
    await expect(canvas(page).getByText("Original B.")).toBeVisible();
    await expect(canvas(page).getByText("Edited A")).toHaveCount(0);
    expect((await readFile(canvasA)).subarray(0, 15).toString()).toBe("SQLite format 3");
    await expect(readFile(canvasB)).rejects.toMatchObject({ code: "ENOENT" });
    await editMemo(page, "Edited B");
    await file(page, "a.md").click();
    await expect(canvas(page).getByText("Edited A")).toBeVisible();
    await expect(canvas(page).getByText("Edited B")).toHaveCount(0);
    expect((await readFile(canvasB)).subarray(0, 15).toString()).toBe("SQLite format 3");
    await expect(page.getByText("Saved to folder", { exact: true })).toBeVisible();
    expect(await readFile(legacy, "utf8")).toBe("Old folder canvas");
    expect(await readFile(path.join(root, "a.md"), "utf8")).toBe("# A\nOriginal A.");
    expect(await readFile(path.join(root, "b.md"), "utf8")).toBe("# B\nOriginal B.");
    await page.getByRole("button", { name: "Open board menu" }).click();
    await expect(page.getByRole("button", { name: "Compile to Markdown" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save to original Markdown" })).toHaveCount(0);

    const fresh = await browser.newPage({ ignoreHTTPSErrors: true });
    try {
        await installDirectoryFixture(fresh, root);
        await fresh.goto(page.url());
        await fresh.getByRole("button", { name: "Open folder" }).click();
        await file(fresh, "a.md").click();
        await expect(canvas(fresh).getByText("Edited A")).toBeVisible();
        await expect(canvas(fresh).getByText("Original A.")).toHaveCount(0);
    } finally {
        await fresh.close();
    }
});

test("직접 저장이 없으면 문서별 변경을 유지하고 사본을 명시적으로 복원한다", async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(window, "showDirectoryPicker", { value: undefined, configurable: true });
    });
    await page.goto("/explorer/local");
    const files = [
        { name: "a.md", mimeType: "text/markdown", buffer: Buffer.from("# A\nOriginal A.") },
        { name: "empty.md", mimeType: "text/markdown", buffer: Buffer.from("  \n") },
    ];
    await page.getByLabel("Choose Markdown files").setInputFiles(files);
    await file(page, "a.md").focus();
    await file(page, "a.md").press("Enter");
    await expect(canvas(page).getByText("Original A.")).toBeVisible();
    await editMemo(page, "Session A");
    await file(page, "empty.md").click();
    await expect(file(page, "empty.md")).toHaveAttribute("aria-current", "page");
    await expect(canvas(page).locator(".memo-editor-content")).toHaveCount(0);
    await file(page, "a.md").click();
    await expect(canvas(page).getByText("Session A")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save canvas" })).toHaveCount(0);
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download canvas copy" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("a.md.sqlite");
    await expect(page.getByText("Copy downloaded", { exact: true })).toBeVisible();
    await page.reload();
    await page.getByLabel("Choose Markdown files").setInputFiles(files);
    await file(page, "a.md").click();
    await expect(canvas(page).getByText("Original A.")).toBeVisible();
    await page.getByLabel("Choose canvas SQLite file").setInputFiles((await download.path())!);
    await expect(canvas(page).getByText("Session A")).toBeVisible();
    await expect(file(page, "a.md")).toHaveAttribute("aria-current", "page");
});
