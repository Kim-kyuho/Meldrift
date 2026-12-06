import { expect, test } from "@playwright/test";
import { createMemo, getBoardToolButton, openTestBoard, waitForMermaidFit } from "./helpers";

test.beforeEach(async ({ page }) => {
    await openTestBoard(page);
});

test("선택·드로잉에서 패닝으로 전환하고 두 모드가 동시에 활성화되지 않게 한다", async ({ page }) => {
    const board = page.locator(".board-scroll-layer");
    const drawing = page.locator('[data-drawing-capture="true"]');

    await page.keyboard.press("1");
    await expect(board).toHaveAttribute("data-selection-active", "true");
    await page.keyboard.press("1");
    await expect(board).not.toHaveAttribute("data-selection-active", "true");

    await page.keyboard.press("2");
    await expect(drawing).toBeAttached();
    await page.keyboard.press("2");
    await expect(drawing).not.toBeAttached();

    await page.keyboard.press("1");
    await expect(board).toHaveAttribute("data-selection-active", "true");
    await page.keyboard.press("2");
    await expect(drawing).toBeAttached();
    await expect(board).not.toHaveAttribute("data-selection-active", "true");
    await page.keyboard.press("1");
    await expect(drawing).not.toBeAttached();
    await expect(board).toHaveAttribute("data-selection-active", "true");
});

for (const [key, cardType] of [["m", "memo"], ["t", "table"], ["d", "mermaid"]]) {
    test(`${key} 키로 ${cardType} 카드를 생성한다`, async ({ page }) => {
        const cards = page.locator(`[class*="${cardType}-rnd-"]`);
        const count = await cards.count();
        await page.keyboard.press(key);
        await expect(cards).toHaveCount(count + 1);
        const selected = page.locator(`[class*="${cardType}-rnd-"][data-card-mode="selected"]`);
        await expect(selected).toHaveCount(1);
        if (cardType === "memo") {
            await expect(selected).toContainText("Double-tap to edit text");
        }
        if (cardType === "mermaid") {
            await waitForMermaidFit(selected);
        }
        await selected.dblclick();
        if (cardType === "mermaid") {
            // 데스크톱은 에디터가 카드 밖 편집 패널에, 모바일은 카드 안에 뜬다.
            await expect(page.getByLabel("Mermaid source")).toBeVisible();
        } else {
            await expect(cards.filter({ has: page.locator('[contenteditable="true"], textarea, input') })).not.toHaveCount(0);
        }
        await expect(page.locator(`[class*="${cardType}-rnd-"][data-editing="true"]`)).toHaveCount(1);
    });
}

test("i 키로 이미지 선택창을 연다", async ({ page }) => {
    const chooserPromise = page.waitForEvent("filechooser");
    await page.keyboard.press("i");
    const chooser = await chooserPromise;
    expect(await chooser.element().getAttribute("aria-label")).toBe("Upload image");
});

test("메모 편집이나 검색어 입력 중에는 단축키를 실행하지 않는다", async ({ page }) => {
    await getBoardToolButton(page, "lucide-search").click();
    const search = page.getByPlaceholder("Search memos");
    await search.pressSequentially("m12itd");
    await expect(search).toHaveValue("m12itd");
    await expect(page.locator('[data-drawing-capture="true"]')).not.toBeAttached();
    await expect(page.locator('[data-card-active="true"]')).toHaveCount(0);

    await page.locator(".board-scroll-layer").click({ position: { x: 10, y: 200 } });
    await page.keyboard.press("m");
    const selectedMemo = page.locator('[class*="memo-rnd-"][data-card-mode="selected"]');
    await expect(selectedMemo).toHaveCount(1);
    await selectedMemo.dblclick();
    const memo = page.locator('[class*="memo-rnd-"][data-editing="true"]');
    await expect(memo).toHaveCount(1);
    const editor = memo.locator('[contenteditable="true"]');
    await editor.pressSequentially("m12itd");
    await expect(editor).toContainText("m12itd");
    await expect(page.locator('[data-editing="true"]')).toHaveCount(1);
    await expect(page.locator('[data-drawing-capture="true"]')).not.toBeAttached();
});

test("Shift + , / . 로 선택한 메모 기준 이전·다음 메모를 선택하고, 선택이 없으면 첫·마지막 메모로 간다", async ({ page }) => {
    await createMemo(page, "Alpha");
    await createMemo(page, "Beta");
    await createMemo(page, "Gamma");
    const selectedMemo = page.locator('[class*="memo-rnd-"][data-card-mode="selected"]');

    await page.keyboard.press("Shift+Period");
    await expect(selectedMemo).toHaveCount(1);
    await expect(selectedMemo).toContainText("Gamma");

    await page.keyboard.press("Shift+Comma");
    await expect(selectedMemo).toContainText("Beta");
    await page.keyboard.press("Shift+Comma");
    await expect(selectedMemo).toContainText("Alpha");
    await expect(selectedMemo).toBeInViewport();

    // 첫 메모에서는 알리기만 하고 선택을 유지한다.
    await page.keyboard.press("Shift+Comma");
    await expect(page.getByText("Prev memo does not exist.")).toBeVisible();
    await expect(selectedMemo).toContainText("Alpha");

    await page.keyboard.press("Escape");
    await expect(selectedMemo).toHaveCount(0);
    await page.keyboard.press("Shift+Comma");
    await expect(selectedMemo).toContainText("Alpha");
});

test("메모 편집 중에는 Shift + , / . 를 글자로 입력하고, 다른 카드가 선택돼 있으면 저장 후 메모로 넘어간다", async ({ page }) => {
    await createMemo(page, "Alpha");
    await createMemo(page, "Beta");
    const selectedMemo = page.locator('[class*="memo-rnd-"][data-card-mode="selected"]');

    await page.keyboard.press("Shift+Comma");
    await expect(selectedMemo).toContainText("Alpha");
    await page.keyboard.press("Enter");
    const editingMemo = page.locator('[class*="memo-rnd-"][data-editing="true"]');
    await expect(editingMemo).toHaveCount(1);
    // 편집기가 스스로 포커스를 잡으며 커서를 옮기므로 글자 위치는 보지 않는다.
    await editingMemo.locator('[contenteditable="true"]').click();
    await page.keyboard.press("Shift+Period");
    await expect(editingMemo).toContainText(">");
    await expect(editingMemo).toContainText("Alpha");
    await expect(editingMemo).toHaveCount(1);

    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-card-active="true"]')).toHaveCount(0);

    const tables = page.locator('[class*="table-rnd-"]');
    await page.keyboard.press("t");
    await expect(page.locator('[class*="table-rnd-"][data-card-mode="selected"]')).toHaveCount(1);
    await page.keyboard.press("Shift+Period");
    await expect(selectedMemo).toContainText("Beta");
    await expect(page.locator('[class*="table-rnd-"][data-card-active="true"]')).toHaveCount(0);
    await expect(tables).toHaveCount(1);
});
