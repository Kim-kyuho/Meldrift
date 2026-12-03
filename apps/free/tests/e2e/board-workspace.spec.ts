import { expect, test } from "@playwright/test";
import {
    boardDatabaseContainsText,
    getBoardMenuButton,
    getBoardToolButton,
    openTestBoard,
} from "./helpers";

test.describe("보드 작업 화면", () => {
    test.beforeEach(async ({ page }) => {
        const boardExists = await openTestBoard(page);

        // 개발 DB에 보드가 하나도 없고 E2E_BOARD_ID도 없으면 데이터 의존 테스트만 skip한다.
        test.skip(!boardExists, "E2E 검증에 사용할 보드가 없습니다.");
    });

    test("보드 좌표 레이어를 렌더링한다", async ({ page }) => {
        await expect(page.locator(".board-scroll-layer")).toBeVisible();
        await expect(page.locator(".board-size-layer")).toBeVisible();
        await expect(page.locator(".meldrift-board")).toBeVisible();
        await expect(page.locator("#card-tool-portal")).toBeAttached();
    });

    test("줌 버튼으로 확대 비율을 변경한다", async ({ page }) => {
        const zoomText = page.locator(".board-toolbar").filter({
            has: page.getByRole("button", { name: "Zoom in" }),
        }).locator("span");
        const initialZoom = await zoomText.textContent();

        await page.getByRole("button", { name: "Zoom in" }).click();

        await expect(zoomText).not.toHaveText(initialZoom ?? "");
        await expect(zoomText).toContainText("%");
    });

    test("메모 검색 패널을 열고 검색어를 입력한다", async ({ page }) => {
        await getBoardToolButton(page, "lucide-search").click();

        const searchInput = page.getByPlaceholder("Search memos");
        await expect(searchInput).toBeVisible();
        await searchInput.fill("__playwright_no_matching_memo__");
        await expect(searchInput).toHaveValue("__playwright_no_matching_memo__");
    });

    test("메모 네비게이터와 검색 패널을 번갈아 연다", async ({ page }) => {
        await page.getByRole("button", { name: "Open memo navigator" }).click();
        await expect(page.getByRole("textbox", { name: "Memo number" })).toBeVisible();

        await page.getByRole("button", { name: "Search memos" }).click();
        await expect(page.getByRole("textbox", { name: "Memo number" })).toBeHidden();
        await expect(page.getByPlaceholder("Search memos")).toBeVisible();
    });

    test("Markdown 컴파일 모달을 열고 닫는다", async ({ page }) => {
        await getBoardMenuButton(page).click();
        await page.getByRole("button", { name: "Markdown Editor" }).click();

        const markdownView = page.getByLabel("Markdown Editor");
        await expect(markdownView).toBeVisible();
        await expect(page.getByRole("heading", { name: "Markdown Editor" })).toBeVisible();

        await page.getByRole("button", { name: "Close Markdown view" }).click();
        await expect(markdownView).toBeHidden();
    });

    test("Markdown 편집기에서 이미지 캡션을 편집하고 적용한 뒤 새로고침해도 유지한다", async ({ page }) => {
        await getBoardMenuButton(page).click();
        await page.getByRole("button", { name: "Markdown Editor" }).click();
        const editor = page.getByLabel("Markdown Editor");
        await editor.getByRole("button", { name: "Add first section" }).click();

        const chooserPromise = page.waitForEvent("filechooser");
        await editor.getByRole("button", { name: "Add image to section 1" }).click();
        const chooser = await chooserPromise;
        await chooser.setFiles({
            name: "local.png",
            mimeType: "image/png",
            buffer: Buffer.from(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
                "base64",
            ),
        });

        const caption = editor.getByRole("textbox", { name: /Image caption/ });
        const preview = editor.locator("[data-linear-image] img");
        await expect(preview).toHaveAttribute("src", /^blob:/);
        const previewUrl = await preview.getAttribute("src");
        await caption.fill("");
        await caption.pressSequentially("Project sketch");
        await expect(caption).toHaveValue("Project sketch");
        await expect(caption).toBeFocused();
        await expect(preview).toHaveAttribute("src", previewUrl!);

        await editor.getByRole("button", { name: "Apply Markdown changes" }).click();
        await expect(editor.getByRole("button", { name: "Apply Markdown changes" })).toBeDisabled();
        await expect(preview).toHaveAttribute("src", previewUrl!);
        await editor.getByRole("button", { name: "Close Markdown view" }).click();

        const canvasImage = page.locator(".meldrift-board").getByAltText("Project sketch");
        await expect(canvasImage).toHaveJSProperty("naturalWidth", 1);
        await expect.poll(() => boardDatabaseContainsText(page, "Project sketch")).toBe(true);
        await page.reload();
        await expect(canvasImage).toHaveJSProperty("naturalWidth", 1);
    });

    test("Markdown 편집기에서 적용한 카드는 새로고침 전후 같은 위치에 그린다", async ({ page }) => {
        const cardPositions = () => page.locator('[class*="memo-rnd-"], [class*="table-rnd-"]').evaluateAll(
            (cards) => cards.map((card) => `${card.className.match(/\w+-rnd-\d+/)?.[0]} ${(card as HTMLElement).style.transform}`).sort(),
        );

        await getBoardMenuButton(page).click();
        await page.getByRole("button", { name: "Markdown Editor" }).click();
        const editor = page.getByLabel("Markdown Editor");
        await editor.getByRole("button", { name: "Add first section" }).click();
        await page.keyboard.type("First section");
        await editor.getByRole("button", { name: "Add table to section 1" }).click();
        await editor.getByRole("button", { name: "Apply Markdown changes" }).click();
        await expect(editor.getByRole("button", { name: "Apply Markdown changes" })).toBeDisabled();
        await editor.getByRole("button", { name: "Close Markdown view" }).click();

        // 스마트폰에서는 편집기가 캔버스를 가린 채 카드가 다시 마운트되므로 저장된 위치와 화면 위치가 같은지 본다.
        await expect(page.locator('[class*="table-rnd-"]')).toHaveCount(1);
        const appliedPositions = await cardPositions();
        await expect.poll(() => boardDatabaseContainsText(page, "First section")).toBe(true);
        await page.reload();
        await expect(page.locator('[class*="table-rnd-"]')).toHaveCount(1);
        expect(await cardPositions()).toEqual(appliedPositions);
    });

    test("Mermaid 소스 변경을 새로고침 없이 렌더링한다", async ({ page }) => {
        await getBoardToolButton(page, "lucide-workflow").click();
        await page.locator('[class*="mermaid-rnd-"][data-card-mode="selected"]').dblclick();

        const sourceEditor = page.getByLabel("Mermaid source");
        await expect(sourceEditor).toBeVisible();
        await sourceEditor.fill("flowchart TD\nA[Live preview] --> B[Without reload]");

        const renderedDiagram = page.locator(".mermaid-card-diagram .meldrift-diagram-svg");
        await expect(renderedDiagram).toContainText("Live preview");
        await expect(renderedDiagram).toContainText("Without reload");
    });

    test("Mermaid 에디터를 데스크톱은 왼쪽에, 모바일은 화면 하단에 띄운다", async ({ page }, testInfo) => {
        await getBoardToolButton(page, "lucide-workflow").click();
        await page.locator('[class*="mermaid-rnd-"][data-card-mode="selected"]').dblclick();

        const card = page.locator('[class*="mermaid-rnd-"][data-editing="true"]');
        const panel = page.getByRole("region", { name: "Mermaid editor" });
        const palette = page.locator(".meldrift-diagram-palette");
        const isMobile = (page.viewportSize()?.width ?? 0) < 768;
        await expect(card.locator(".meldrift-diagram-svg g.node")).toHaveCount(2);
        await expect(card).toHaveCSS("height", "180px");

        if (isMobile) {
            await expect(panel.getByLabel("Mermaid source")).toBeVisible();
            const panelBox = (await panel.boundingBox())!;
            const viewport = page.viewportSize()!;
            expect(panelBox.height).toBeLessThanOrEqual(viewport.height * 0.45 + 1);
            expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(viewport.height - 80);
            expect(panelBox.x).toBe(16);
            await expect(card.getByRole("region", { name: "Mermaid editor" })).toHaveCount(0);
            await expect(card.locator(".mermaid-card-diagram").getByLabel("Mermaid source")).toHaveCount(0);
            await expect(palette).toHaveCount(0);
            const checkTools = async () => {
                const editorBox = (await panel.boundingBox())!;
                for (const label of ["Bring Mermaid to front", "Send Mermaid to back", "Delete Mermaid", "Zoom in", "Zoom out"]) {
                    const button = page.getByRole("button", { name: label, exact: true });
                    const box = (await button.boundingBox())!;
                    expect(editorBox.x + editorBox.width <= box.x || editorBox.y + editorBox.height <= box.y).toBe(true);
                    await button.click({ trial: true });
                }
            };
            await checkTools();
            await page.screenshot({ path: testInfo.outputPath("mermaid-editor-mobile.png") });
            const source = panel.getByLabel("Mermaid source");
            const sourceBefore = await source.innerText();
            await panel.getByRole("button", { name: "Minimize mermaid editor" }).click();
            await expect(panel.getByRole("heading", { name: "Mermaid Editor" })).toBeVisible();
            await expect(source).toBeHidden();
            await expect(card).toHaveAttribute("data-editing", "true");
            const minimized = (await panel.boundingBox())!;
            expect(minimized.y).toBeGreaterThan(panelBox.y);
            expect(minimized.y + minimized.height).toBeCloseTo(panelBox.y + panelBox.height, 0);
            await checkTools();
            await panel.getByRole("button", { name: "Expand mermaid editor" }).click();
            await expect(source).toBeVisible();
            await expect(source).toHaveText(sourceBefore);
            await page.setViewportSize({ width: 320, height: 568 });
            await checkTools();
            await page.screenshot({ path: testInfo.outputPath("mermaid-editor-narrow-mobile.png") });

            await source.fill("flowchart TD\n%% First note\n%% Second note\nA[Start] --> B[End]");
            await source.press("Control+Space");
            const suggestions = page.locator(".meldrift-diagram-tooltips").getByRole("listbox");
            await expect(suggestions).toBeInViewport();
            const header = (await panel.locator("header").boundingBox())!;
            await expect.poll(async () => (await suggestions.boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height);
            await panel.getByRole("button", { name: "Minimize mermaid editor" }).click({ trial: true });
            await panel.getByRole("button", { name: "Close mermaid editor" }).click();
            await expect(panel).toBeHidden();
            return;
        }

        await expect(panel.getByLabel("Mermaid source")).toBeVisible();
        await expect(card.getByLabel("Mermaid source")).toHaveCount(0);
        await expect(panel.locator(".meldrift-diagram-palette")).toBeVisible();

        const shapes = card.locator(".meldrift-diagram-svg g.node");
        await expect(shapes).not.toHaveCount(0);
        const shapeCount = await shapes.count();
        await panel.locator(".meldrift-diagram-shape:not(:disabled)").first().click();
        await expect(shapes).toHaveCount(shapeCount + 1);
        const sourceBefore = await panel.getByLabel("Mermaid source").innerText();
        await panel.getByRole("button", { name: "Minimize mermaid editor" }).click();
        await expect(panel.getByRole("heading", { name: "Mermaid Editor" })).toBeVisible();
        await expect(panel.getByLabel("Mermaid source")).toBeHidden();
        await expect(panel.locator(".meldrift-diagram-palette")).toBeHidden();
        await expect(card).toHaveAttribute("data-editing", "true");
        const minimized = (await panel.boundingBox())!;
        const titleBar = (await panel.locator("header").boundingBox())!;
        expect(Math.abs(minimized.height - titleBar.height)).toBeLessThan(1);
        await page.screenshot({ path: testInfo.outputPath("mermaid-editor-minimized.png") });
        await panel.getByRole("button", { name: "Expand mermaid editor" }).click();
        await expect(panel.getByLabel("Mermaid source")).toBeVisible();
        await expect(panel.locator(".meldrift-diagram-palette")).toBeVisible();
        await expect(panel.getByLabel("Mermaid source")).toHaveText(sourceBefore);
        await expect(shapes).toHaveCount(shapeCount + 1);
        await page.screenshot({ path: testInfo.outputPath("mermaid-editor-expanded.png") });
    });

    test("Mermaid 노드를 놓으면 카드가 그림에 맞춰 커지고 줄어든다", async ({ page }) => {
        await getBoardToolButton(page, "lucide-workflow").click();
        await page.locator('[class*="mermaid-rnd-"][data-card-mode="selected"]').dblclick();

        const card = page.locator('[class*="mermaid-rnd-"][data-editing="true"]');
        const nodes = card.locator(".mermaid-card-diagram g.node");
        await expect(nodes).toHaveCount(2);
        await expect.poll(async () => (await card.boundingBox())!.height).toBeLessThan(220);
        const nodeBox = (index: number) => nodes.nth(index).evaluate((node) => {
            const rect = node.getBoundingClientRect();
            return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        });

        const cardBefore = (await card.boundingBox())!;
        const start = await nodeBox(0);
        const end = await nodeBox(1);
        await nodes.nth(1).click();
        const from = { x: end.x + end.width / 2, y: end.y + end.height / 2 };
        const to = { x: cardBefore.x + cardBefore.width + 80, y: from.y };
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 10 });
        await page.mouse.up();

        await expect.poll(async () => (await card.boundingBox())!.width).toBeGreaterThan(cardBefore.width + 60);
        const cardAfter = (await card.boundingBox())!;
        expect(cardAfter.x).toBeCloseTo(cardBefore.x, 0);
        expect(cardAfter.width).toBeGreaterThan(cardBefore.width + 60);
        const startAfter = await nodeBox(0);
        expect(Math.abs(startAfter.x - start.x)).toBeLessThan(2);
        expect(Math.abs(startAfter.width - start.width)).toBeLessThan(2);
        const endAfter = await nodeBox(1);
        expect(Math.abs(endAfter.x + endAfter.width / 2 - to.x)).toBeLessThan(2);
        await expect(page.getByLabel("Mermaid source")).toContainText("meldrift-layout");
        const backFrom = { x: endAfter.x + endAfter.width / 2, y: endAfter.y + endAfter.height / 2 };
        await page.mouse.move(backFrom.x, backFrom.y);
        await page.mouse.down();
        await page.mouse.move(from.x, from.y, { steps: 10 });
        await page.mouse.up();
        await expect.poll(async () => (await card.boundingBox())!.width).toBeLessThan(cardAfter.width - 40);
        const startRestored = await nodeBox(0);
        expect(Math.abs(startRestored.width - start.width)).toBeLessThan(2);
    });

    test("Mermaid 선택 영역과 핸들은 보드 줌 변경을 따른다", async ({ page }) => {
        await getBoardToolButton(page, "lucide-workflow").click();
        await page.locator('[class*="mermaid-rnd-"][data-card-mode="selected"]').dblclick();
        const card = page.locator('[class*="mermaid-rnd-"][data-editing="true"]');
        const nodes = card.locator(".mermaid-card-diagram g.node");
        await expect(nodes).toHaveCount(2);
        await nodes.nth(1).click();

        const checkAlignment = async () => {
            await expect.poll(() => card.evaluate((element) => {
                const node = element.querySelectorAll(".mermaid-card-diagram g.node")[1].getBoundingClientRect();
                const selection = element.querySelector<HTMLElement>(".meldrift-diagram-selection:not([hidden])")?.getBoundingClientRect();
                const handle = element.querySelector<HTMLElement>('.meldrift-diagram-handle:not(.meldrift-diagram-target-handle)[data-side="right"]')?.getBoundingClientRect();
                if (!selection || !handle) {
                    return Infinity;
                }
                return Math.max(
                    Math.abs(selection.x + selection.width / 2 - node.x - node.width / 2),
                    Math.abs(selection.y + selection.height / 2 - node.y - node.height / 2),
                    Math.abs(handle.x + handle.width / 2 - node.right),
                    Math.abs(handle.y + handle.height / 2 - node.y - node.height / 2),
                );
            })).toBeLessThan(2);
        };
        await checkAlignment();
        for (const [name, steps] of [["Zoom out", 5], ["Zoom in", 15]] as const) {
            for (let step = 0; step < steps; step++) {
                await page.getByRole("button", { name, exact: true }).click();
            }
            await checkAlignment();
        }
    });

    test("Mermaid 카드는 메모처럼 편집 중 Esc로 선택 모드, 다시 Esc로 저장 후 선택 해제한다", async ({ page }) => {
        const cards = page.locator('[class*="mermaid-rnd-"]');
        const count = await cards.count();
        await page.keyboard.press("d");
        const selected = page.locator('[class*="mermaid-rnd-"][data-card-mode="selected"]');
        await expect(selected).toHaveCount(1);
        await page.keyboard.press("Enter");
        const editing = page.locator('[class*="mermaid-rnd-"][data-editing="true"]');
        await expect(editing).toHaveCount(1);

        await page.keyboard.press("Escape");
        await expect(editing).toHaveCount(0);
        await expect(selected).toHaveCount(1);

        await page.keyboard.press("Escape");
        await expect(page.locator('[class*="mermaid-rnd-"][data-card-active="true"]')).toHaveCount(0);
        await expect(cards).toHaveCount(count + 1);
    });

    test("Mermaid 소스는 카드 크기를 맞추고 Rnd 리사이즈는 노드 배율만 바꾼다", async ({ page }) => {
        await getBoardToolButton(page, "lucide-workflow").click();
        await page.locator('[class*="mermaid-rnd-"][data-card-mode="selected"]').dblclick();
        const card = page.locator('[class*="mermaid-rnd-"][data-editing="true"]');
        const editor = page.getByLabel("Mermaid source");
        await expect(card.locator("g.node")).toHaveCount(2);
        await expect.poll(async () => (await card.boundingBox())!.height).toBeLessThan(220);
        const initial = (await card.boundingBox())!;
        await editor.fill('flowchart TD\nA[Start] --> B[Second]\nB --> C[Third]\nC --> D[Fourth]');
        await expect(card.locator("g.node")).toHaveCount(4);
        await expect.poll(async () => (await card.boundingBox())!.height).toBeGreaterThan(initial.height + 50);
        await editor.fill('flowchart LR\nA[Start] --> B[End]');
        await expect(card.locator("g.node")).toHaveCount(2);
        await expect.poll(async () => (await card.boundingBox())!.height).toBeLessThan(initial.height + 10);
        await editor.press("Escape");
        await editor.blur();

        if ((page.viewportSize()?.width ?? 0) < 768) {
            const panel = (await page.getByRole("region", { name: "Mermaid editor" }).boundingBox())!;
            const bounds = (await card.boundingBox())!;
            const scrollBy = Math.max(0, bounds.y + bounds.height + 60 - panel.y);
            await page.locator(".board-scroll-layer").evaluate((element, distance) => {
                element.scrollTop += distance;
            }, scrollBy);
        }

        const resizeHandle = card.locator('div[style*="cursor: se-resize"]').last();
        await resizeHandle.hover();
        const before = (await card.boundingBox())!;
        const node = card.locator("g.node").first();
        const nodeBefore = (await node.boundingBox())!;
        const resize = (await resizeHandle.boundingBox())!;
        await page.mouse.move(resize.x + resize.width / 2, resize.y + resize.height / 2);
        await page.mouse.down();
        await page.mouse.move(resize.x + resize.width / 2 + 40, resize.y + resize.height / 2 + 40, { steps: 10 });
        await page.mouse.up();
        await expect.poll(async () => (await node.boundingBox())!.width).toBeGreaterThan(nodeBefore.width + 5);
        const resized = (await card.boundingBox())!;
        expect(resized.width).toBeGreaterThan(before.width + 20);
        const savedWidth = await card.evaluate((element: HTMLElement) => element.style.width);
        await page.getByRole("button", { name: "Close mermaid editor" }).click();
        await expect(page.locator('[data-card-active="true"]')).toHaveCount(0);
        await getBoardMenuButton(page).click();
        const downloaded = page.waitForEvent("download");
        await page.getByRole("button", { name: "Export", exact: true }).click();
        await downloaded;
        await page.reload();
        const restored = page.locator('[class*="mermaid-rnd-"]');
        await expect(restored.locator("g.node")).toHaveCount(2);
        await expect(restored).toHaveCSS("width", savedWidth);
    });
});
