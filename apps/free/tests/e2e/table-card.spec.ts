import { expect, test, type Page } from "@playwright/test";
import { openTestBoard } from "./helpers";

const tableCard = (page: Page) => page.locator('[class*="table-rnd-"]');

async function finishEditing(page: Page) {
    const card = page.locator('[data-editing="true"]');
    const box = (await card.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, Math.max(5, box.y - 40));
    await expect(card).toHaveCount(0);
}

async function openNewTable(page: Page) {
    await page.keyboard.press("t");
    const card = tableCard(page);
    await expect(card).toHaveAttribute("data-card-mode", "selected");
    await card.dblclick();
    await expect(card).toHaveAttribute("data-editing", "true");
}

test.beforeEach(async ({ page }) => {
    await openTestBoard(page);
});

test("선택한 셀에 입력한 텍스트를 저장한다", async ({ page }) => {
    await openNewTable(page);
    await tableCard(page).locator("td.meldrift-table-cell").first().click();
    await page.keyboard.type("Hello");
    await page.keyboard.press("Enter");
    await finishEditing(page);

    await expect(tableCard(page).locator("td.meldrift-table-cell").first()).toHaveText("Hello");

    await tableCard(page).dblclick();
    await expect(tableCard(page)).toHaveAttribute("data-editing", "true");
    await expect(tableCard(page).locator("td.meldrift-table-cell").first()).toHaveText("Hello");
});

test("최소 카드 크기에서도 스크롤바 없이 모든 행을 표시한다", async ({ page }) => {
    await openNewTable(page);
    for (let index = 0; index < 3; index++) {
        await tableCard(page).getByRole("button", { name: /Row$/ }).click();
    }
    await expect(tableCard(page).locator(".meldrift-table-row")).toHaveCount(5);

    const overflow = await tableCard(page).locator(".meldrift-table-scroll").evaluate((scroller) => ({
        vertical: scroller.scrollHeight - scroller.clientHeight,
        horizontal: getComputedStyle(scroller).overflowX,
    }));
    expect(overflow.vertical).toBeLessThanOrEqual(0);
    expect(overflow.horizontal).toBe("hidden");
});

test("새로고침 후에도 변경한 행 높이를 유지한다", async ({ page }) => {
    await openNewTable(page);
    const firstRow = tableCard(page).locator(".meldrift-table-row").first();
    // 표가 카드 높이를 채우도록 행이 늘어나므로, 엔진이 저장된 높이로 지정한 style.height를 비교한다.
    const savedHeight = () => firstRow.evaluate((row) => Number.parseFloat((row as HTMLElement).style.height));
    const handle = (await firstRow.locator(".meldrift-table-row-resize").boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 40, { steps: 6 });
    await page.mouse.up();

    const resizedHeight = await savedHeight();
    expect(resizedHeight).toBeGreaterThan(37);
    await finishEditing(page);

    await page.waitForTimeout(400);
    await page.reload();
    await expect.poll(savedHeight).toBe(resizedHeight);
});

test("터치 드래그 시 보드 패닝 없이 여러 셀을 범위 선택한다", async ({ page }) => {
    await openNewTable(page);
    const cells = tableCard(page).locator("td.meldrift-table-cell");
    const firstBox = (await cells.first().boundingBox())!;
    const lastBox = (await cells.last().boundingBox())!;
    const scrollBefore = await page.locator(".board-scroll-layer").evaluate((element) => ({
        left: element.scrollLeft,
        top: element.scrollTop,
    }));

    await tableCard(page).locator(".meldrift-table-scroll").evaluate((scroller, coords) => {
        const start = document.elementFromPoint(coords.startX, coords.startY) ?? scroller;
        start.dispatchEvent(new PointerEvent("pointerdown", {
            bubbles: true,
            cancelable: true,
            pointerId: 11,
            pointerType: "touch",
            clientX: coords.startX,
            clientY: coords.startY,
        }));
        const steps = 6;
        for (let step = 1; step <= steps; step++) {
            const clientX = coords.startX + ((coords.endX - coords.startX) * step) / steps;
            const clientY = coords.startY + ((coords.endY - coords.startY) * step) / steps;
            document.dispatchEvent(new PointerEvent("pointermove", {
                bubbles: true,
                cancelable: true,
                pointerId: 11,
                pointerType: "touch",
                clientX,
                clientY,
            }));
        }
        document.dispatchEvent(new PointerEvent("pointerup", {
            bubbles: true,
            cancelable: true,
            pointerId: 11,
            pointerType: "touch",
            clientX: coords.endX,
            clientY: coords.endY,
        }));
    }, {
        startX: firstBox.x + firstBox.width / 2,
        startY: firstBox.y + firstBox.height / 2,
        endX: lastBox.x + lastBox.width / 2,
        endY: lastBox.y + lastBox.height / 2,
    });

    await expect(tableCard(page).locator(".meldrift-table")).toHaveClass(/has-range/);
    expect(await tableCard(page).locator("td.meldrift-table-cell.is-selected").count()).toBeGreaterThan(1);
    const scrollAfter = await page.locator(".board-scroll-layer").evaluate((element) => ({
        left: element.scrollLeft,
        top: element.scrollTop,
    }));
    expect(scrollAfter).toEqual(scrollBefore);
});
