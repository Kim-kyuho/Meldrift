import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { getBoardMenuButton, getBoardToolButton, openTestBoard, waitForMermaidFit } from "./helpers";

const history = (page: Page) => page.getByRole("toolbar", { name: "Board history" });
const undo = (page: Page) => history(page).getByRole("button", { name: "Undo board change" });
const redo = (page: Page) => history(page).getByRole("button", { name: "Redo board change" });

async function finishEditing(page: Page) {
    const card = page.locator('[data-card-active="true"]');
    const closeMermaidEditor = page.getByRole("button", { name: "Close mermaid editor" });
    if (await closeMermaidEditor.isVisible()) {
        await closeMermaidEditor.click();
        await expect(card).toHaveCount(0);
        return;
    }
    const box = (await card.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, Math.max(5, box.y - 40));
    await expect(card).toHaveCount(0);
}

async function addMemo(page: Page, content: string) {
    await getBoardToolButton(page, "lucide-square-pen").click();
    await page.locator('[class*="memo-rnd-"][data-card-mode="selected"]').dblclick();
    await page.locator('[data-editing="true"] [contenteditable="true"]').fill(content);
    await expect(undo(page)).toBeDisabled();
    await finishEditing(page);
    await expect(undo(page)).toBeEnabled();
}

test.beforeEach(async ({ page }) => {
    await openTestBoard(page);
});

for (const [key, type] of [["m", "memo"], ["t", "table"], ["d", "mermaid"]]) {
    test(`복원 자체는 기록하지 않고 ${type} 카드 생성을 실행 취소하고 다시 실행한다`, async ({ page }) => {
        await page.keyboard.press(key);
        await expect(page.locator(`[class*="${type}-rnd-"][data-card-mode="selected"]`)).toBeVisible();
        await finishEditing(page);
        await expect(undo(page)).toBeEnabled();
        await undo(page).click();
        await expect(page.locator(`[class*="${type}-rnd-"]`)).toHaveCount(0);
        await expect(undo(page)).toBeDisabled();
        await redo(page).click();
        await expect(page.locator(`[class*="${type}-rnd-"]`)).toHaveCount(1);
        await expect(redo(page)).toBeDisabled();
    });
}

test("메모 이동과 크기 변경을 따로 기록하고 화면의 위치와 크기를 복원한다", async ({ page }) => {
    await addMemo(page, "Geometry history");
    const card = page.locator('[class*="memo-rnd-"]');
    const geometry = () => card.evaluate((element: HTMLElement) => {
        const position = new DOMMatrixReadOnly(element.style.transform);
        return {
            x: Math.round(position.m41),
            y: Math.round(position.m42),
            width: Math.round(Number.parseFloat(element.style.width)),
            height: Math.round(Number.parseFloat(element.style.height)),
        };
    });
    const originalGeometry = await geometry();
    await card.locator(".memo-editor-content").click();
    await expect(card).toHaveAttribute("data-card-mode", "selected");
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 30, box.y + box.height / 2 + 20, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await geometry()).x).toBeLessThan(originalGeometry.x - 10);
    await expect.poll(async () => (await geometry()).y).toBeGreaterThan(originalGeometry.y + 10);
    const movedGeometry = await geometry();
    const corner = card.locator('div[style*="cursor: se-resize"]').last();
    const cornerBox = (await corner.boundingBox())!;
    await page.mouse.move(cornerBox.x + cornerBox.width / 2, cornerBox.y + cornerBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(cornerBox.x + cornerBox.width / 2 + 30, cornerBox.y + cornerBox.height / 2 + 20, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await geometry()).width).toBeGreaterThan(movedGeometry.width + 10);
    await expect.poll(async () => (await geometry()).height).toBeGreaterThan(movedGeometry.height + 10);
    await finishEditing(page);
    await undo(page).click();
    await expect.poll(geometry).toEqual(movedGeometry);
    await undo(page).click();
    await expect.poll(geometry).toEqual(originalGeometry);
    await undo(page).click();
    await expect(card).toHaveCount(0);
});

for (const [key, type] of [["m", "memo"], ["t", "table"], ["d", "mermaid"]]) {
    test(`카드 렌더러에서 ${type} 내용을 복원한다`, async ({ page }) => {
        await page.keyboard.press(key);
        const card = page.locator(`[class*="${type}-rnd-"]`);
        if (type === "mermaid") {
            await waitForMermaidFit(card);
        }
        await card.dblclick();
        await expect(card).toHaveAttribute("data-editing", "true");
        const fill = async (text: string) => {
            if (type === "memo") {
                await card.locator('[contenteditable="true"]').fill(text);
            } else if (type === "table") {
                await card.locator(".meldrift-table-column-name").first().dblclick();
                await card.getByRole("textbox", { name: "Column name" }).fill(text);
            } else {
                await page.getByLabel("Mermaid source").fill(`flowchart TD\nA[${text}] --> B[End]`);
            }
        };
        await fill("Original content");
        await finishEditing(page);
        await card.dblclick();
        await expect(card).toHaveAttribute("data-editing", "true");
        await fill("Changed content");
        await finishEditing(page);
        await expect(card).toContainText("Changed content");
        await undo(page).click();
        await expect(card).toContainText("Original content");
        await expect(card).not.toContainText("Changed content");
        await redo(page).click();
        await expect(card).toContainText("Changed content");
    });
}

test("메모 순서를 하나의 작업으로 복원한다", async ({ page }) => {
    await addMemo(page, "Alpha order");
    await addMemo(page, "Beta order");
    await getBoardMenuButton(page).click();
    await page.getByRole("button", { name: "Reorder Memos" }).click();
    const rows = page.locator(".memo-order-row");
    const handle = (await rows.nth(1).getByRole("button", { name: /^Move memo/ }).boundingBox())!;
    const destination = (await rows.nth(0).boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, destination.y + destination.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(rows).toHaveText([/Beta order/, /Alpha order/]);
    await undo(page).click();
    await expect(rows).toHaveText([/Alpha order/, /Beta order/]);
    await redo(page).click();
    await expect(rows).toHaveText([/Beta order/, /Alpha order/]);
});

test("여러 카드의 일괄 이동을 하나의 작업으로 복원한다", async ({ page }) => {
    await addMemo(page, "Alpha move");
    await addMemo(page, "Beta move");
    const cards = page.locator('[class*="memo-rnd-"]');
    const original = (await cards.first().boundingBox())!;
    await page.keyboard.press("1");
    await page.mouse.move(original.x - 10, original.y - 10);
    await page.mouse.down();
    await page.mouse.move(original.x + original.width + 10, original.y + original.height + 10, { steps: 8 });
    await page.mouse.up();
    await expect(page.locator('[data-selection-box="true"]')).toBeVisible();
    await page.mouse.move(original.x + original.width / 2, original.y + original.height / 2);
    await page.mouse.down();
    await page.mouse.move(original.x + original.width / 2 + 30, original.y + original.height / 2 + 20, { steps: 8 });
    await page.mouse.up();
    expect((await cards.first().boundingBox())!.x).toBeGreaterThan(original.x);
    await undo(page).click();
    expect((await cards.first().boundingBox())!.x).toBeCloseTo(original.x, 0);
    expect((await cards.last().boundingBox())!.x).toBeCloseTo(original.x, 0);
    await expect(page.locator('[data-selection-box="true"]')).toHaveCount(0);
    await redo(page).click();
    expect((await cards.first().boundingBox())!.x).toBeGreaterThan(original.x);
    expect((await cards.last().boundingBox())!.x).toBeGreaterThan(original.x);
});

test("삭제한 이미지를 바이너리 데이터로 복원한다", async ({ page }) => {
    await page.getByLabel("Upload image").setInputFiles({ name: "history.png", mimeType: "image/png",
        buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1kAAAAASUVORK5CYII=", "base64") });
    const image = page.getByRole("img", { name: "history.png" });
    await expect(image).toBeVisible();
    await finishEditing(page);
    await image.click();
    await page.getByRole("button", { name: "Delete image" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Yes", exact: true }).click();
    await expect(image).toHaveCount(0);
    await undo(page).click();
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
    await redo(page).click();
    await expect(image).toHaveCount(0);
});

test("지우개 조작을 하나의 작업으로 묶고 드로잉 툴바에서 공통 이력을 사용한다", async ({ page }) => {
    await page.keyboard.press("2");
    const drawing = page.locator('[data-drawing-capture="true"]');
    const drawLine = async (y: number) => {
        await page.mouse.move(120, y);
        await page.mouse.down();
        await expect(undo(page)).toBeDisabled();
        await page.mouse.move(250, y, { steps: 20 });
        await page.mouse.up();
    };
    await drawLine(200);
    await drawLine(300);
    const paths = drawing.locator("svg path");
    const before = await paths.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("d")));
    await page.locator("#card-tool-portal button").filter({ has: page.locator("svg.lucide-eraser") }).click();
    await page.mouse.move(150, 190);
    await page.mouse.down();
    await page.mouse.move(220, 210, { steps: 12 });
    await page.mouse.up();
    const erased = await paths.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("d")));
    expect(erased).not.toEqual(before);
    await undo(page).click();
    expect(await paths.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("d")))).toEqual(before);
    await redo(page).click();
    expect(await paths.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("d")))).toEqual(erased);
    await page.locator("#card-tool-portal").getByRole("button", { name: "Undo board change" }).click();
    expect(await paths.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("d")))).toEqual(before);
    await undo(page).click();
    await expect(paths).toHaveCount(1);
});

test("전체 보드 교체 작업인 초기화와 가져오기를 실행 취소한다", async ({ page }) => {
    await addMemo(page, "Before import");
    await getBoardMenuButton(page).click();
    const downloaded = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const file = await downloaded;
    const bytes = await readFile((await file.path())!);
    await addMemo(page, "After export");
    await getBoardMenuButton(page).click();
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Yes", exact: true }).click();
    await expect(page.locator('[class*="memo-rnd-"]')).toHaveCount(0);
    await undo(page).click();
    await expect(page.locator('[class*="memo-rnd-"]')).toHaveCount(2);
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByLabel("Import board database").setInputFiles({ name: "history.sqlite", mimeType: "application/vnd.sqlite3", buffer: bytes });
    await expect(page.locator('[class*="memo-rnd-"]')).toHaveCount(1);
    await undo(page).click();
    await expect(page.locator('[class*="memo-rnd-"]')).toHaveCount(2);
    await redo(page).click();
    await expect(page.locator('[class*="memo-rnd-"]')).toHaveCount(1);
});

test("새 편집 후 이후 이력을 제거하고 복원된 상태를 로컬에 저장한다", async ({ page }) => {
    await addMemo(page, "Alpha history");
    await addMemo(page, "Beta history");
    await undo(page).click();
    await addMemo(page, "Gamma history");
    await expect(redo(page)).toBeDisabled();
    await expect(page.locator('[class*="memo-rnd-"]')).toHaveCount(2);
    await undo(page).click();
    await page.waitForTimeout(400);
    await page.reload();
    await expect(page.locator('[class*="memo-rnd-"]')).toHaveCount(1);
    await expect(page.locator(".memo-editor-content")).toContainText("Alpha history");
    await expect(undo(page)).toBeDisabled();
    await expect(redo(page)).toBeDisabled();
});
