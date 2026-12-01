import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { closeFirstEntryHelp, getBoardToolButton } from "./helpers";
import { ownerSession } from "./owner-session";

test.describe.configure({ timeout: 60000 });
test.use({ storageState: async ({}, setStorageState) => setStorageState(ownerSession()) });

// 실제 세션으로 보드를 열고 스냅샷 저장 응답만 모킹한다.
async function mockSnapshotServer(context: BrowserContext, initialLoadDelayMs = 0) {
    let bytes: Buffer | null = null;
    let revision = 0;
    let mutation = "";
    let failUploads = false;
    const uploads: Buffer[] = [];
    const legacyWrites: string[] = [];
    await context.route("**/api/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname.replace(/^\/plus/, "");
        if (path === "/api/me") {
            return route.fallback();
        }
        const match = path.match(/^\/api\/boards\/(\d+)\/snapshot$/);
        if (match) {
            if (request.method() === "PUT") {
                if (failUploads) {
                    return route.fulfill({ status: 503, json: { message: "Simulated offline storage" } });
                }
                expect(Number(request.headers()["x-snapshot-revision"])).toBe(revision);
                bytes = request.postDataBuffer()!;
                expect(bytes.subarray(0, 16).toString()).toBe("SQLite format 3\0");
                mutation = request.headers()["x-snapshot-mutation"];
                revision += 1;
                uploads.push(bytes);
                return route.fulfill({ json: { ok: true, revision } });
            }
            if (bytes) {
                return route.fulfill({ body: bytes, headers: {
                    "Content-Type": "application/vnd.sqlite3", "X-Snapshot-Revision": String(revision), "X-Snapshot-Mutation": mutation,
                } });
            }
            if (initialLoadDelayMs > 0) {
                await new Promise((resolve) => setTimeout(resolve, initialLoadDelayMs));
                initialLoadDelayMs = 0;
            }
            return route.fulfill({ json: { revision: 0, legacy: {
                board: { boardId: Number(match[1]), title: "Snapshot test", width: 7680, height: 4320 },
                memos: [], images: [], mermaids: [], tables: [], strokes: [],
            } } });
        }
        if (path.endsWith("/preview")) {
            return route.fulfill({ json: { ok: true } });
        }
        if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method())) {
            legacyWrites.push(path);
        }
        return route.fulfill({ json: { ok: true, unlocked: false } });
    });
    return {
        uploads,
        legacyWrites,
        setOffline: (value: boolean) => {
            failUploads = value;
        },
    };
}

async function openBoard(page: Page) {
    if (process.env.E2E_BOARD_ID) {
        await page.goto(`/plus/boards/${process.env.E2E_BOARD_ID}`);
    } else {
        await page.goto("/plus");
        const link = page.locator('a[href^="/plus/boards/"]').first();
        await expect(link, "보드 메타데이터 픽스처가 필요하다").toBeVisible();
        await link.click();
    }
    // 클라이언트 화면 이동에는 개발 서버의 최초 컴파일과 SQLite 워커 초기화가 포함된다.
    await expect(page.locator(".board-scroll-layer")).toBeVisible({ timeout: 20000 });
    await closeFirstEntryHelp(page);
    await expect(page.getByRole("status", { name: "" }).filter({ hasText: /^Saved$/ })).toBeVisible({ timeout: 10000 });
}

async function saveEditingCard(page: Page) {
    const card = page.locator('[data-card-active="true"]');
    await expect(card).toHaveCount(1);
    // 가운데에 겹쳐 생성된 다른 카드(예: 메모 위의 이미지)를 클릭해 다시 선택하지 않도록 빈 보드 좌표를 찾는다.
    const point = await page.evaluate(() => {
        const scrollLayer = document.querySelector(".board-scroll-layer");
        const rect = scrollLayer?.getBoundingClientRect();
        if (!rect) {
            return { x: 20, y: 80 };
        }
        const candidates = [
            { x: rect.left + rect.width / 2, y: rect.top + 80 },
            { x: rect.left + 80, y: rect.top + 80 },
            { x: rect.right - 80, y: rect.top + 80 },
            { x: rect.left + 80, y: rect.bottom - 80 },
            { x: rect.right - 80, y: rect.bottom - 80 },
        ];
        for (const candidate of candidates) {
            const target = document.elementFromPoint(candidate.x, candidate.y);
            if (target?.closest(".board-scroll-layer") && !target.closest('[class*="-rnd-"], .board-toolbar, button')) {
                return candidate;
            }
        }
        return { x: rect.left + 20, y: rect.top + 80 };
    });
    await page.mouse.click(point.x, point.y);
    await expect(card).toHaveCount(0);
}

async function createMemo(page: Page, text: string) {
    await getBoardToolButton(page, "lucide-square-pen").click();
    await page.locator('[data-card-mode="selected"]').dblclick();
    await page.locator('[data-editing="true"] [contenteditable="true"]').fill(text);
    await saveEditingCard(page);
}

test("로컬 저장 후 디바운스로 SQLite를 업로드하고 새로고침 후 메모·이미지를 복원한다", async ({ page, context }) => {
    const server = await mockSnapshotServer(context);
    await openBoard(page);
    const baseline = server.uploads.length;
    await createMemo(page, "Snapshot persisted memo");
    await expect(page.getByRole("status").filter({ hasText: /^Saved locally$/ })).toBeVisible();
    expect(server.uploads).toHaveLength(baseline);
    await expect.poll(() => server.uploads.length, { timeout: 10000 }).toBe(baseline + 1);
    expect(server.uploads.at(-1)!.includes(Buffer.from("Snapshot persisted memo"))).toBe(true);

    await page.getByLabel("Upload image").setInputFiles({
        name: "snapshot.png", mimeType: "image/png",
        buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1kAAAAASUVORK5CYII=", "base64"),
    });
    await expect(page.locator(".card-selected img")).toBeVisible();
    await saveEditingCard(page);
    await expect.poll(() => server.uploads.length, { timeout: 10000 }).toBe(baseline + 2);
    await page.reload();
    await expect(page.getByText("Snapshot persisted memo", { exact: true })).toBeVisible();
    const image = page.getByRole("img", { name: "snapshot.png" });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
    expect(server.legacyWrites).toEqual([]);
});

test("서버 리비전을 초기화하지 않고 현재 보드를 내보내고 초기화하고 가져온다", async ({ page, context }) => {
    const server = await mockSnapshotServer(context);
    await openBoard(page);
    await createMemo(page, "Original imported memo");
    await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: "Open board menu" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const download = await downloadPromise;
    const filePath = (await download.path())!;

    await page.getByRole("button", { name: "Open board menu" }).click();
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await page.getByRole("button", { name: "Yes", exact: true }).click();
    await expect(page.getByText("Original imported memo", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: /^Saved locally$/ })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible({ timeout: 10000 });

    await createMemo(page, "Replacement with the same ID");
    await page.getByRole("button", { name: "Open board menu" }).click();
    const chooserPromise = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Import", exact: true }).click();
    const chooser = await chooserPromise;
    page.once("dialog", (dialog) => dialog.accept());
    await chooser.setFiles(filePath);
    await expect(page.getByText("Original imported memo", { exact: true })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Replacement with the same ID", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: /^Saved locally$/ })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible({ timeout: 10000 });
    await page.reload();
    await expect(page.getByText("Original imported memo", { exact: true })).toBeVisible();
    expect(server.legacyWrites).toEqual([]);
});

test("기본 검증 제한 시간을 넘는 보드 초기화도 기다린다", async ({ page, context }) => {
    const server = await mockSnapshotServer(context, 6000);
    await openBoard(page);
    expect(server.uploads).toHaveLength(1);
    expect(server.legacyWrites).toEqual([]);
});

test("새로고침 후 미동기화 편집을 유지하고 두 번째 탭에서 보드를 연다", async ({ page, context }) => {
    const server = await mockSnapshotServer(context);
    await openBoard(page);
    server.setOffline(true);
    await createMemo(page, "Recover this local memo");
    await expect(page.getByRole("status").filter({ hasText: "Simulated offline storage" })).toBeVisible({ timeout: 10000 });
    await page.reload();
    await expect(page.getByText("Recover this local memo", { exact: true })).toBeVisible();
    const second = await context.newPage();
    await second.goto(page.url());
    await expect(second.getByText("Recover this local memo", { exact: true })).toBeVisible({ timeout: 20000 });
    await second.close();
    server.setOffline(false);
    await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible({ timeout: 15000 });
    expect(server.legacyWrites).toEqual([]);
});
