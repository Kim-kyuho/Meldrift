import { expect, test } from "@playwright/test";

test.use({ javaScriptEnabled: false, ignoreHTTPSErrors: true });

test("공개 소개 페이지에서 로그인과 JavaScript 없이 앱 설명과 정책 링크를 볼 수 있다", async ({ page }) => {
    const response = await page.goto("/about");

    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole("heading", { name: "Meldrift", level: 1 })).toBeVisible();
    await expect(page.getByText(/spatial Markdown compiler/)).toBeVisible();
    await expect(page.getByRole("img", { name: /A Meldrift board/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "From canvas to Markdown" })).toBeVisible();
    const code = page.getByRole("region", { name: "Meldrift-code beta" });
    await expect(code.getByRole("heading", { name: "Meldrift-code beta" })).toBeVisible();
    await expect(code.getByText(/still under development/)).toBeVisible();
    const screenshot = code.getByRole("img", { name: /Meldrift-code showing/ });
    await screenshot.scrollIntoViewIfNeeded();
    await expect(screenshot).toHaveJSProperty("complete", true);
    await expect.poll(() => screenshot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(code.getByRole("row", { name: /TypeScript \/ JavaScript/ })).toContainText("TypeScript compiler");
    await expect(code.getByRole("row", { name: /^Python/ })).toContainText("Tree-sitter");
    await expect(page.getByRole("heading", { name: "Why Meldrift?" })).toBeVisible();
    const legal = page.getByRole("navigation", { name: "Legal" });
    const privacy = legal.getByRole("link", { name: "Privacy Policy" });
    const terms = legal.getByRole("link", { name: "Terms of Service" });
    await expect(privacy).toBeVisible();
    await expect(terms).toBeVisible();
    await expect(privacy).toHaveAttribute("href", "/privacy");
    await expect(terms).toHaveAttribute("href", "/terms");
    await expect(page.getByRole("link", { name: /Email:/ })).toHaveAttribute("href", "mailto:kgh9002@icloud.com");
    await expect(page.getByRole("link", { name: /GitHub:/ })).toHaveAttribute("href", "https://github.com/Kim-kyuho/");
    await expect(page.getByRole("link", { name: /Blog:/ })).toHaveAttribute("href", "https://kyulog.vercel.app");
    await expect(page.getByRole("link", { name: "Open Meldrift" })).toHaveAttribute("href", "/?start=tutorial");
});
