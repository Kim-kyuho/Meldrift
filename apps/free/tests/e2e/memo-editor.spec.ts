import { expect, test, type Page } from "@playwright/test";
import { getBoardToolButton, openTestBoard } from "./helpers";

const editor = (page: Page) => page.locator('[data-editing="true"] [contenteditable="true"]');
const memoContent = (page: Page) => page.locator('[class*="memo-rnd-"] .memo-editor-content');
const memoTools = (page: Page) => page.locator("#card-tool-portal");

async function finishEditing(page: Page) {
    const card = page.locator('[data-card-active="true"]');
    const box = (await card.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, Math.max(5, box.y - 40));
    await expect(card).toHaveCount(0);
}

async function openNewMemo(page: Page, text: string) {
    await getBoardToolButton(page, "lucide-square-pen").click();
    await page.locator('[class*="memo-rnd-"][data-card-mode="selected"]').dblclick();
    await expect(editor(page)).toBeFocused();
    // 더블클릭이 끝나면 react-draggable이 다음 프레임에 문서의 글자 선택을 지운다. 그 전에 고른 글자는 선택이 풀리므로
    // 그 프레임이 지날 때까지 기다린다.
    await page.evaluate(() => new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
    }));
    await page.keyboard.type(text);
}

async function selectPreviousCharacters(page: Page, count: number) {
    for (let index = 0; index < count; index++) {
        await page.keyboard.press("Shift+ArrowLeft");
    }
}

test.beforeEach(async ({ page }) => {
    await openTestBoard(page);
});

test("메모를 저장하고 다시 열어도 마크다운 서식을 유지한다", async ({ page }) => {
    await openNewMemo(page, "## Title");
    await page.keyboard.press("Enter");
    await page.keyboard.type("**bold** and ==mark== ");
    await finishEditing(page);

    await expect(memoContent(page).locator("h2")).toHaveText("Title");
    await expect(memoContent(page).locator("strong")).toHaveText("bold");
    await expect(memoContent(page).locator("mark")).toHaveText("mark");
    const savedHtml = await memoContent(page).innerHTML();

    // 저장된 HTML을 편집기로 다시 불러와도 태그가 글자로 보이지 않아야 한다.
    await memoContent(page).dblclick();
    await expect(editor(page).locator("h2")).toHaveText("Title");
    await expect(editor(page).locator("strong")).toHaveText("bold");
    await expect(editor(page)).not.toContainText("<h2>");
    await finishEditing(page);

    expect(await memoContent(page).innerHTML()).toBe(savedHtml);
});

test("메모 툴바에서 인라인 서식을 켜고 끈다", async ({ page }) => {
    await openNewMemo(page, "abc def");
    await selectPreviousCharacters(page, 3);
    await memoTools(page).getByRole("button", { name: "Text formatting" }).click();

    for (const [name, selector] of [
        ["Bold", "b, strong"],
        ["Italic", "i, em"],
        ["Highlight", "mark"],
        ["Strike", "strike, del, s"],
    ]) {
        await memoTools(page).getByRole("button", { name }).click();
        await expect(editor(page).locator(selector)).toHaveText("def");

        await memoTools(page).getByRole("button", { name }).click();
        await expect(editor(page).locator(selector)).toHaveCount(0);
    }
});

test("메모 툴바에서 제목 서식을 켜고 끈다", async ({ page }) => {
    await openNewMemo(page, "abc");
    await memoTools(page).getByRole("button", { name: "Text formatting" }).click();

    // H1~H3는 엔진 exec, H4~H6는 브라우저 명령으로 처리한다.
    for (const level of [2, 4]) {
        await memoTools(page).getByRole("button", { name: "Heading" }).click();
        await memoTools(page).getByRole("button", { name: `H${level}` }).click();
        await expect(editor(page).locator(`h${level}`)).toHaveText("abc");

        await memoTools(page).getByRole("button", { name: "Heading" }).click();
        await memoTools(page).getByRole("button", { name: `H${level}` }).click();
        await expect(editor(page).locator(`h${level}`)).toHaveCount(0);
    }
});

test("메모 툴바에서 인용문과 코드 블록을 켜고 끈다", async ({ page }) => {
    await openNewMemo(page, "abc");
    await memoTools(page).getByRole("button", { name: "Block formatting" }).click();

    for (const [name, selector] of [
        ["Block quote", "blockquote"],
        ["Code block", "pre"],
    ]) {
        await memoTools(page).getByRole("button", { name }).click();
        await expect(editor(page).locator(selector)).toHaveText("abc");

        await memoTools(page).getByRole("button", { name }).click();
        await expect(editor(page).locator(selector)).toHaveCount(0);
    }

    await expect(editor(page).locator("p")).toHaveText("abc");
});

test("문서 끝의 구분선 뒤에서 새 문단 입력을 이어간다", async ({ page }) => {
    await openNewMemo(page, "abc");
    await memoTools(page).getByRole("button", { name: "Block formatting" }).click();
    await memoTools(page).getByRole("button", { name: "Divider" }).click();
    await page.keyboard.type("def");
    await expect(editor(page).locator("hr + p")).toHaveText("def");

    await finishEditing(page);
    await expect(memoContent(page).locator("hr + p")).toHaveText("def");
});
