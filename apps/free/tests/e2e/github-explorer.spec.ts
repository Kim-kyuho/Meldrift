import { createHash, randomFillSync } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { getBoardMenuButton, gotoHydratedPage } from "./helpers";

const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const readme = "# Notes\n\nHello world.\n\n![](screenshot/image-readme.png)\n";
const guide = "# Guide\n\nStep one.\n\n![](../screenshot/image-guide.png)\n";
const repository = { id: 1, name: "notes", full_name: "octo/notes", default_branch: "main", owner: { login: "octo" } };
const storeSource = "export function createTodo(title: string) {\n    return { title, done: false };\n}\n";
const appSource = "import { createTodo } from \"./store\";\n\nexport function addTodo(title: string) {\n    return createTodo(title);\n}\n";
const toolSource = "def greet(name):\n    return f\"Hello {name}\"\n";

type FileChange = { path: string; contents?: string };
type CommitInput = {
    expectedHeadOid: string;
    message: { headline: string; body?: string };
    fileChanges: { additions: FileChange[]; deletions: FileChange[] };
};

// 압축되지 않는 잡음 PNG. 크기가 보드 이미지 상한을 넘게 만든다.
function noisePng(width: number, height: number) {
    const rowBytes = width * 3 + 1;
    const raw = randomFillSync(Buffer.alloc(rowBytes * height));
    for (let row = 0; row < height; row += 1) {
        raw[row * rowBytes] = 0;
    }
    const chunk = (type: string, data: Buffer) => {
        const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
        const length = Buffer.alloc(4);
        length.writeUInt32BE(data.byteLength);
        const checksum = Buffer.alloc(4);
        checksum.writeUInt32BE(crc32(body));
        return Buffer.concat([length, body, checksum]);
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    header[9] = 2;
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", header),
        chunk("IDAT", deflateSync(raw)),
        chunk("IEND", Buffer.alloc(0)),
    ]);
}

function blobSha(bytes: Buffer) {
    return createHash("sha1").update(`blob ${bytes.byteLength}\0`).update(bytes).digest("hex");
}

async function mockGithub(page: Page, extraFiles: Record<string, string> = {}) {
    const blobs = new Map<string, Buffer>();
    const files = new Map<string, string>();
    const commits: CommitInput[] = [];
    const state = { connected: false, serial: 1, head: "commit-1", tree: "tree-1" };
    const store = (path: string, bytes: Buffer) => {
        const sha = blobSha(bytes);
        blobs.set(sha, bytes);
        files.set(path, sha);
    };
    store("README.md", Buffer.from(readme));
    store("docs/guide.md", Buffer.from(guide));
    store("package.json", Buffer.from("{}\n"));
    store("screenshot/image-readme.png", pixel);
    store("screenshot/image-guide.png", pixel);
    for (const [path, text] of Object.entries(extraFiles)) {
        store(path, Buffer.from(text));
    }

    const treeEntries = () => {
        const folders = new Set<string>();
        for (const path of files.keys()) {
            const parts = path.split("/");
            for (let index = 1; index < parts.length; index += 1) {
                folders.add(parts.slice(0, index).join("/"));
            }
        }
        return [
            ...[...folders].map((path) => ({ path, type: "tree", mode: "040000", sha: `folder-${path}` })),
            ...[...files].map(([path, sha]) => ({ path, type: "blob", mode: "100644", sha, size: blobs.get(sha)!.byteLength })),
        ];
    };

    await page.route("**/api/github/session", async (route) => {
        const { action } = route.request().postDataJSON() as { action: string };
        if (action === "start") {
            state.connected = true;
            return route.fulfill({ json: { authorizationUrl: "https://github.com/login/oauth/authorize?client_id=e2e" } });
        }
        if (action === "disconnect") {
            state.connected = false;
            return route.fulfill({ status: 204 });
        }
        if (!state.connected) {
            return route.fulfill({ status: 204 });
        }
        return route.fulfill({ json: { accessToken: "fake-github-token", expiresIn: 28_800, connectionId: "e2e" } });
    });
    await page.route("https://github.com/login/oauth/authorize**", async (route) => {
        const back = new URL("/github", page.url()).href;
        return route.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(back)})</script>` });
    });
    await page.route("https://api.github.com/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        const headers = {
            "access-control-allow-origin": "*",
            "access-control-allow-headers": "authorization,accept,content-type,x-github-api-version",
            "access-control-allow-methods": "GET,POST,OPTIONS",
        };
        const send = (body: unknown, status = 200) => route.fulfill({ status, headers, json: body });
        if (request.method() === "OPTIONS") {
            return route.fulfill({ status: 204, headers });
        }
        if (request.headers().authorization !== "Bearer fake-github-token") {
            return send({ message: "Bad credentials" }, 401);
        }
        if (path === "/user") {
            return send({ id: 7, login: "octocat" });
        }
        if (path === "/user/installations") {
            return send({ installations: [{ id: 11 }] });
        }
        if (path === "/user/installations/11/repositories") {
            return send({ repositories: [repository] });
        }
        if (path === "/repos/octo/notes/branches") {
            return send([{ name: "main", commit: { sha: state.head }, protected: false }]);
        }
        if (path === "/repos/octo/notes/branches/main") {
            return send({ commit: { sha: state.head, commit: { tree: { sha: state.tree } } } });
        }
        if (path === `/repos/octo/notes/git/trees/${state.tree}`) {
            return send({ tree: treeEntries(), truncated: false });
        }
        const blob = blobs.get(path.match(/^\/repos\/octo\/notes\/git\/blobs\/([0-9a-f]+)$/)?.[1] ?? "");
        if (blob) {
            return route.fulfill({ headers, contentType: "application/octet-stream", body: blob });
        }
        if (path === "/graphql" && request.method() === "POST") {
            const input = (request.postDataJSON() as { variables: { input: CommitInput } }).variables.input;
            commits.push(input);
            if (input.expectedHeadOid !== state.head) {
                return send({ data: { createCommitOnBranch: null }, errors: [{ type: "STALE_DATA", message: "Expected branch to point to another commit" }] });
            }
            for (const file of input.fileChanges.deletions) {
                files.delete(file.path);
            }
            for (const file of input.fileChanges.additions) {
                store(file.path, Buffer.from(file.contents ?? "", "base64"));
            }
            state.serial += 1;
            state.head = `commit-${state.serial}`;
            state.tree = `tree-${state.serial}`;
            return send({ data: { createCommitOnBranch: { commit: { oid: state.head } } } });
        }
        return send({ message: "Not Found" }, 404);
    });
    return { blobs, files, commits };
}

test("GitHub 문서의 이름 바꾸기·생성·삭제를 새로고침 후에도 유지하고 diff 확인 뒤 한 번에 커밋한다", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile-safari", "GitHub 파일 전환과 커밋은 데스크톱 및 iPad에서 검증한다");
    const github = await mockGithub(page);
    page.on("dialog", (dialog) => {
        void dialog.accept();
    });
    await page.goto("/github");
    test.skip(await page.getByText("GitHub is not configured.").isVisible(), "외부 서버에 GitHub App이 설정되지 않았다");
    await page.getByRole("button", { name: "Connect GitHub", exact: true }).click();

    const explorer = page.getByRole("complementary", { name: "GitHub Explorer" });
    await expect(explorer.getByText("@octocat")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Repository" })).toHaveValue("1");
    await expect(page.getByRole("combobox", { name: "Branch" })).toHaveValue("main");

    await page.getByRole("treeitem", { name: "README.md" }).click();
    await expect(page.getByRole("treeitem", { name: "README.md" })).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".meldrift-board")).toContainText("Hello world.");
    await expect(page.locator(".meldrift-board img").first()).toBeVisible();

    await explorer.getByRole("button", { name: "Rename", exact: true }).click();
    const renameDialog = page.getByRole("dialog", { name: "Rename" });
    await renameDialog.getByRole("textbox", { name: "Name" }).fill("intro.md");
    await renameDialog.getByRole("button", { name: "Rename", exact: true }).click();
    await expect(renameDialog).toHaveCount(0);
    await expect(page.getByRole("treeitem", { name: "README.md" })).toHaveCount(0);
    await expect(page.getByRole("treeitem", { name: "intro.md" }).getByText("R", { exact: true })).toBeVisible();

    await explorer.getByRole("button", { name: "New file" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("todo.md");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("treeitem", { name: "todo.md" })).toHaveAttribute("aria-current", "page");

    await page.getByRole("treeitem", { name: "docs" }).click();
    await page.getByRole("treeitem", { name: "guide.md" }).click();
    await expect(page.getByRole("treeitem", { name: "guide.md" })).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".meldrift-board")).toContainText("Step one.");
    await explorer.getByRole("button", { name: "Delete", exact: true }).click();
    const deleteDialog = page.getByRole("dialog", { name: "Delete" });
    await deleteDialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(deleteDialog).toHaveCount(0);
    await expect(explorer.getByRole("status")).toHaveText("3 uncommitted changes");

    await page.reload();
    await expect(explorer.getByRole("status")).toHaveText("3 uncommitted changes");
    await expect(page.getByRole("treeitem", { name: "README.md" })).toHaveCount(0);
    await expect(page.getByRole("treeitem", { name: "todo.md" }).getByText("A", { exact: true })).toBeVisible();
    await page.getByRole("treeitem", { name: "docs" }).click();
    await expect(page.getByRole("treeitem", { name: "guide.md" }).getByText("D", { exact: true })).toBeVisible();
    expect(github.commits).toHaveLength(0);

    await explorer.getByRole("button", { name: "Commit (3)" }).click();
    const commitDialog = page.getByRole("dialog", { name: "Commit to main" });
    const documents = commitDialog.getByRole("list", { name: "Changed documents" });
    await documents.getByRole("button", { name: "intro.md", exact: true }).click();
    await expect(commitDialog.getByText("No content changes")).toHaveCount(2);
    await documents.getByRole("button", { name: "docs/guide.md", exact: true }).click();
    await expect(commitDialog.getByRole("table", { name: "Markdown diff" })).toContainText("- Step one.");
    await expect(commitDialog.getByRole("checkbox", { name: "Delete screenshot/image-guide.png" })).toBeChecked();
    await expect(commitDialog.getByRole("checkbox", { name: "Delete screenshot/image-readme.png" })).toHaveCount(0);
    await commitDialog.getByRole("textbox", { name: "Message" }).fill("Organize notes");
    await commitDialog.getByRole("button", { name: "Commit 3 files" }).click();
    await expect(commitDialog).toHaveCount(0);
    await expect(explorer.getByRole("status")).toHaveText("Committed to main");

    expect(github.commits).toHaveLength(1);
    const [commit] = github.commits;
    expect(commit.expectedHeadOid).toBe("commit-1");
    expect(commit.message.headline).toBe("Organize notes");
    expect(commit.fileChanges.additions.map((file) => file.path).sort()).toEqual([
        "intro.md",
        "meldrift/canvases/intro.md.json",
        "meldrift/canvases/todo.md.json",
        "todo.md",
    ]);
    expect(commit.fileChanges.deletions.map((file) => file.path).sort()).toEqual([
        "README.md",
        "docs/guide.md",
        "screenshot/image-guide.png",
    ]);
    const added = new Map(commit.fileChanges.additions.map((file) => [file.path, Buffer.from(file.contents ?? "", "base64").toString("utf8")]));
    expect(added.get("intro.md")).toBe(readme);
    const canvas = JSON.parse(added.get("meldrift/canvases/intro.md.json")!) as { format: string; markdownSha: string; imageLinks: Record<string, string> };
    expect(canvas.format).toBe("meldrift-canvas");
    expect(canvas.markdownSha).toBe(blobSha(Buffer.from(readme)));
    expect(Object.values(canvas.imageLinks)).toEqual(["screenshot/image-readme.png"]);

    await expect(page.getByRole("treeitem", { name: "intro.md" }).getByText("R", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("treeitem", { name: "README.md" })).toHaveCount(0);
    await expect(explorer.getByRole("button", { name: "Commit (0)" })).toBeDisabled();
    expect(github.files.has("screenshot/image-readme.png")).toBe(true);
});

test("GitHub 코드 파일을 캔버스로 열고 import를 따라가며, 분석하지 못하는 파일도 편집기로 고쳐 diff 확인 뒤 커밋한다", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "코드 캔버스의 GitHub 연동은 데스크톱에서 검증한다");
    const github = await mockGithub(page, {
        "src/app.ts": appSource,
        "src/store.ts": storeSource,
        "scripts/tool.py": toolSource,
        "fonts/inter.woff2": "wOF2",
    });
    await page.goto("/github");
    test.skip(await page.getByText("GitHub is not configured.").isVisible(), "외부 서버에 GitHub App이 설정되지 않았다");
    await page.getByRole("button", { name: "Connect GitHub", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "GitHub Explorer" });
    await expect(explorer.getByText("@octocat")).toBeVisible();

    await page.getByRole("treeitem", { name: "src" }).click();
    await page.getByRole("treeitem", { name: "app.ts" }).click();
    await expect(page.getByRole("treeitem", { name: "app.ts" })).toHaveAttribute("aria-current", "page");
    const canvas = page.locator(".meldrift-code-canvas");
    await expect(canvas.locator("[data-card-key='addTodo']")).toBeVisible({ timeout: 20_000 });
    const source = page.locator(".meldrift-code-source");
    expect((await canvas.boundingBox())!.x).toBeLessThan((await source.boundingBox())!.x);
    const panels = page.getByRole("group", { name: "Panels" });
    await panels.getByRole("button", { name: "Source" }).click();
    await expect(source).toBeHidden();
    await expect(panels.getByRole("button", { name: "Canvas" })).toBeDisabled();
    await panels.getByRole("button", { name: "Source" }).click();
    await expect(source).toBeVisible();
    await expect(panels.getByRole("button", { name: "Canvas" })).toBeEnabled();

    await canvas.locator("[data-card-key='import:./store']").dblclick();
    await expect(page.getByRole("treeitem", { name: "store.ts" })).toHaveAttribute("aria-current", "page");
    await expect(canvas.locator("[data-card-key='createTodo']")).toHaveClass(/is-selected/);
    await expect(canvas.locator("[data-card-key^='importer:']")).toContainText("app.ts");

    await page.locator(".meldrift-code-source .cm-content").click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("export const limit = 10;\n");
    await expect(canvas.locator("[data-card-key='limit']")).toBeVisible();
    await expect(page.getByRole("treeitem", { name: "store.ts" }).getByText("M", { exact: true })).toBeVisible();

    await page.reload();
    await expect(explorer.getByRole("status")).toHaveText("1 uncommitted change");
    await page.getByRole("treeitem", { name: "scripts" }).click();
    await page.getByRole("treeitem", { name: "tool.py" }).click();
    await expect(canvas.locator("[data-card-key='greet']")).toBeVisible({ timeout: 20_000 });

    await page.getByRole("treeitem", { name: "fonts" }).click();
    await expect(page.getByRole("treeitem", { name: "inter.woff2" })).toHaveAttribute("aria-disabled", "true");
    await page.getByRole("treeitem", { name: "package.json" }).click();
    await expect(page.getByRole("treeitem", { name: "package.json" })).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".meldrift-code-notice")).toHaveText("This language is not supported yet. Edit it in the source editor.");
    await expect(source.locator(".cm-content")).toHaveText("{}");
    await source.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("{ \"private\": true }\n");
    await expect(page.getByRole("treeitem", { name: "package.json" }).getByText("M", { exact: true })).toBeVisible();

    await explorer.getByRole("button", { name: "Commit (2)" }).click();
    const commitDialog = page.getByRole("dialog", { name: "Commit to main" });
    const documents = commitDialog.getByRole("list", { name: "Changed documents" });
    await documents.getByRole("button", { name: "src/store.ts", exact: true }).click();
    await expect(commitDialog.getByRole("table", { name: "Code diff" })).toContainText("+ export const limit = 10;");
    await documents.getByRole("button", { name: "package.json", exact: true }).click();
    await expect(commitDialog.getByRole("table", { name: "Code diff" })).toContainText("+ { \"private\": true }");
    await commitDialog.getByRole("textbox", { name: "Message" }).fill("Add limit");
    await commitDialog.getByRole("button", { name: "Commit 2 files" }).click();
    await expect(commitDialog).toHaveCount(0);

    expect(github.commits).toHaveLength(1);
    const [commit] = github.commits;
    expect(commit.fileChanges.additions.map((file) => file.path).sort()).toEqual(["package.json", "src/store.ts"]);
    expect(commit.fileChanges.deletions).toEqual([]);
    const added = new Map(commit.fileChanges.additions.map((file) => [file.path, Buffer.from(file.contents ?? "", "base64").toString("utf8")]));
    expect(added.get("src/store.ts")).toBe(`${storeSource}export const limit = 10;\n`);
    expect(added.get("package.json")).toBe("{ \"private\": true }\n");
});

test("GitHub 이미지를 보고, 텍스트·md·이미지 파일을 올려 원본 그대로 커밋한다", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile-safari", "GitHub 파일 전환과 커밋은 데스크톱 및 iPad에서 검증한다");
    const github = await mockGithub(page);
    await page.goto("/github");
    test.skip(await page.getByText("GitHub is not configured.").isVisible(), "외부 서버에 GitHub App이 설정되지 않았다");
    await page.getByRole("button", { name: "Connect GitHub", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "GitHub Explorer" });
    await expect(explorer.getByText("@octocat")).toBeVisible();

    await page.getByRole("treeitem", { name: "screenshot" }).click();
    await page.getByRole("treeitem", { name: "image-readme.png" }).click();
    const viewer = page.getByRole("img", { name: "image-readme.png" });
    await expect(viewer).toBeVisible();
    await expect.poll(() => viewer.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);
    await expect(explorer.getByRole("button", { name: "Rename", exact: true })).toHaveCount(0);
    await expect(explorer.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);

    await explorer.getByRole("button", { name: "Select notes folder" }).click();
    const upload = page.getByLabel("Files to upload");
    await upload.setInputFiles([{ name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") }]);
    await expect(explorer.getByRole("alert")).toHaveText("report.pdf: Only text files and JPEG, PNG, or WebP images can be uploaded.");

    const notes = "line one\r\nline two\r\n";
    const plan = "# Plan\n\n* first\n* second\n\n![shot](screenshot/image-readme.png)\n";
    await upload.setInputFiles([
        { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from(notes) },
        { name: "plan.md", mimeType: "text/markdown", buffer: Buffer.from(plan) },
        { name: "logo.png", mimeType: "image/png", buffer: pixel },
    ]);
    await expect(explorer.getByRole("status")).toHaveText("Uploaded 3 files");
    for (const name of ["notes.txt", "plan.md", "logo.png"]) {
        await expect(page.getByRole("treeitem", { name }).getByText("A", { exact: true })).toBeVisible();
    }
    await upload.setInputFiles([{ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("again") }]);
    await expect(explorer.getByRole("alert")).toHaveText("notes.txt: A file with this name already exists.");

    // 보드 이미지 상한을 넘는 이미지는 줄여서 올리고, 형식이 바뀌면 확장자도 바꾼다.
    const photo = noisePng(1400, 1400);
    expect(photo.byteLength).toBeGreaterThan(5 * 1024 * 1024);
    await upload.setInputFiles([{ name: "photo.png", mimeType: "image/png", buffer: photo }]);
    const photoItem = page.getByRole("treeitem", { name: /^photo\.(webp|jpg)/ });
    await expect(photoItem).toHaveAttribute("aria-current", "page", { timeout: 20_000 });
    const photoName = (await photoItem.getAttribute("title"))!.replace(" (Added)", "");
    await expect(page.getByRole("img", { name: photoName })).toBeVisible();

    await page.getByRole("treeitem", { name: "plan.md" }).click();
    await expect(page.locator(".meldrift-board")).toContainText("second");
    await expect(page.locator(".meldrift-board img").first()).toBeVisible();

    await explorer.getByRole("button", { name: "Commit (4)" }).click();
    const commitDialog = page.getByRole("dialog", { name: "Commit to main" });
    const documents = commitDialog.getByRole("list", { name: "Changed documents" });
    await documents.getByRole("button", { name: "logo.png", exact: true }).click();
    await expect(commitDialog.getByRole("region", { name: "Changes" }).getByRole("img", { name: "logo.png" })).toBeVisible();
    await commitDialog.getByRole("textbox", { name: "Message" }).fill("Upload files");
    await commitDialog.getByRole("button", { name: "Commit 4 files" }).click();
    await expect(commitDialog).toHaveCount(0);

    expect(github.commits).toHaveLength(1);
    const [commit] = github.commits;
    expect(commit.fileChanges.additions.map((file) => file.path).sort()).toEqual([
        "logo.png", "meldrift/canvases/plan.md.json", "notes.txt", photoName, "plan.md",
    ].sort());
    expect(commit.fileChanges.deletions).toEqual([]);
    const added = new Map(commit.fileChanges.additions.map((file) => [file.path, Buffer.from(file.contents ?? "", "base64")]));
    expect(added.get("notes.txt")!.toString("utf8")).toBe(notes);
    expect(added.get("plan.md")!.toString("utf8")).toBe(plan);
    expect(added.get("logo.png")!.equals(pixel)).toBe(true);
    const compressed = added.get(photoName)!;
    expect(compressed.byteLength).toBeLessThanOrEqual(5 * 1024 * 1024);
    expect(photoName.endsWith(".webp")
        ? compressed.subarray(8, 12).toString("ascii") === "WEBP"
        : compressed[0] === 0xff && compressed[1] === 0xd8).toBe(true);
});

test("보드 메뉴에서 GitHub 탐색기로 이동한다", async ({ page }) => {
    await gotoHydratedPage(page, "/");
    await getBoardMenuButton(page).click();
    await page.getByRole("button", { name: "Connections" }).click();
    await expect(page.getByRole("link", { name: "Google Drive" })).toBeVisible();
    const link = page.getByRole("link", { name: "GitHub", exact: true });
    test.skip(!await link.isVisible(), "외부 서버에 GitHub App이 설정되지 않았다");
    await expect(link).toHaveAttribute("href", "/github");
});
