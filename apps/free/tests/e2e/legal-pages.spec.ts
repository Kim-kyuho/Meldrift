import { expect, test } from "@playwright/test";
import { getBoardMenuButton, gotoHydratedPage } from "./helpers";

test.use({ ignoreHTTPSErrors: true });

test("보드 메뉴에서 About 페이지를 열고 하단 오른쪽에 정책 링크를 표시한다", async ({ page, context }) => {
    await gotoHydratedPage(page, "/");
    await getBoardMenuButton(page).click();
    const opened = context.waitForEvent("page");
    await page.getByRole("link", { name: "About", exact: true }).click();
    const about = await opened;
    await expect(about).toHaveURL(/\/about$/);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("dialog", { name: "About" })).toHaveCount(0);
    const legal = about.getByRole("navigation", { name: "Legal" });
    const privacy = legal.getByRole("link", { name: "Privacy Policy" });
    const terms = legal.getByRole("link", { name: "Terms of Service" });
    await expect(privacy).toBeVisible();
    await expect(terms).toBeVisible();
    await expect(privacy).toHaveAttribute("href", "/privacy");
    await expect(terms).toHaveAttribute("href", "/terms");
    await expect(privacy).toHaveCSS("font-size", "12px");
    await expect(terms).toHaveCSS("font-size", "12px");

    const nav = (await legal.boundingBox())!;
    const left = (await privacy.boundingBox())!;
    const right = (await terms.boundingBox())!;
    const blog = (await about.getByRole("link", { name: /Blog:/ }).boundingBox())!;
    expect(left.x).toBeGreaterThan(nav.x + 12);
    expect(right.x - (left.x + left.width)).toBeGreaterThanOrEqual(8);
    expect(right.x + right.width).toBeCloseTo(nav.x + nav.width, 0);
    expect(left.y).toBeCloseTo(right.y, 0);
    expect(left.y).toBeGreaterThan(blog.y + blog.height);
});

test("로그인 없이 두 정책 페이지를 열고 페이지 사이를 이동할 수 있다", async ({ page }) => {
    const response = await page.goto("/privacy");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Privacy Policy", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Google Drive", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Google API Services User Data Policy" })).toBeVisible();

    await page.getByRole("navigation", { name: "Legal" }).getByRole("link", { name: "Terms of Service" }).click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByRole("heading", { name: "Terms of Service", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Meldrift home" })).toHaveAttribute("href", "/");
});
