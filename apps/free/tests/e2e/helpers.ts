import { expect, Locator, Page } from "@playwright/test";

// playwright.config.ts가 개발 서버에 넣어 주는 어시스턴트 비밀번호.
// 잠금 해제 흐름을 검사하려면 서버와 테스트가 같은 값을 알아야 한다.
export const aiTestPassword = "e2e-assistant-password";

// 처음 방문한 브라우저의 빈 보드는 소개 화면으로 보낸다. 보드 자체를 검사할 때는 이미 들어와 본 브라우저로 시작한다.
async function markBoardEntered(page: Page) {
    await page.addInitScript(() => window.localStorage.setItem("meldrift:board-entered:free:1", "1"));
}

export async function gotoHydratedPage(page: Page, path: string) {
    await markBoardEntered(page);
    await page.goto(path);
    await expect(page.locator(".board-scroll-layer")).toBeVisible();

    const closeHelpButton = page.getByRole("button", { name: "Close Help" });
    if (await closeHelpButton.isVisible()) {
        await closeHelpButton.click();
    }
}

export async function openTestBoard(page: Page) {
    await gotoHydratedPage(page, "/");
    return true;
}

export function getBoardMenuButton(page: Page) {
    return page.getByRole("button", { name: "Open board menu" });
}

export function getBoardToolButton(page: Page, iconClassName: string) {
    return page.locator(".board-toolbar button").filter({
        has: page.locator(`svg.${iconClassName}`),
    }).first();
}

// 새 Mermaid 카드는 다이어그램을 그린 다음 프레임에 카드 크기를 그림에 맞춘다. 크기가 바뀌기 전 위치로 더블클릭하면
// 줄어든 카드를 빗나가므로, 다이어그램이 그려지고 카드 크기가 멈출 때까지 기다린다.
export async function waitForMermaidFit(card: Locator) {
    await expect(card.locator(".meldrift-diagram-svg > svg")).toBeVisible();
    let previous: string | null = null;
    await expect.poll(async () => {
        const current = JSON.stringify(await card.boundingBox());
        const settled = current === previous;
        previous = current;
        return settled;
    }, { intervals: [100] }).toBe(true);
}

export async function openNewMermaidEditor(page: Page) {
    await getBoardToolButton(page, "lucide-workflow").click();
    const card = page.locator('[class*="mermaid-rnd-"][data-card-mode="selected"]');
    await waitForMermaidFit(card);
    await card.dblclick();
}

export async function createMemo(page: Page, text: string) {
    await getBoardToolButton(page, "lucide-square-pen").click();

    const selectedCard = page.locator('[data-card-mode="selected"]');
    await expect(selectedCard).toBeVisible();
    await selectedCard.dblclick();
    const editingCard = page.locator('[data-editing="true"]');
    await expect(editingCard).toBeVisible();
    await editingCard.locator('[contenteditable="true"]').click();
    await page.keyboard.type(text);

    // 보드 빈 곳에서 시작하고 끝난 포인터 입력만 저장으로 인정한다. 카드는 화면 중앙에 생기므로
    // 바로 위쪽이 어느 화면 크기에서나 비어 있다.
    const cardBox = (await editingCard.boundingBox())!;
    await page.mouse.click(cardBox.x + cardBox.width / 2, cardBox.y - 40);
    await expect(page.locator('[data-card-active="true"]')).toHaveCount(0);
}

export function boardDatabaseContainsText(page: Page, text: string) {
    return page.evaluate(async (expectedText) => {
        const databaseBytes = await new Promise<Uint8Array>((resolve, reject) => {
            const openRequest = indexedDB.open("meldrift-free");
            openRequest.onerror = () => reject(openRequest.error ?? new Error("IndexedDB could not be opened."));
            openRequest.onsuccess = () => {
                const storage = openRequest.result;
                try {
                    const getRequest = storage.transaction("files", "readonly").objectStore("files").get("database");
                    getRequest.onerror = () => {
                        storage.close();
                        reject(getRequest.error ?? new Error("The browser SQLite file could not be read."));
                    };
                    getRequest.onsuccess = () => {
                        storage.close();
                        const value = getRequest.result;
                        if (value instanceof ArrayBuffer) {
                            resolve(new Uint8Array(value));
                            return;
                        }
                        if (value instanceof Uint8Array) {
                            resolve(value);
                            return;
                        }
                        reject(new Error("The browser SQLite file is missing."));
                    };
                } catch (error) {
                    storage.close();
                    reject(error);
                }
            };
        });
        const expectedBytes = new TextEncoder().encode(expectedText);

        for (let offset = 0; offset <= databaseBytes.length - expectedBytes.length; offset += 1) {
            let matches = true;
            for (let index = 0; index < expectedBytes.length; index += 1) {
                if (databaseBytes[offset + index] !== expectedBytes[index]) {
                    matches = false;
                    break;
                }
            }
            if (matches) {
                return true;
            }
        }
        return false;
    }, text);
}
