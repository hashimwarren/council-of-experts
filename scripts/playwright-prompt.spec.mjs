import { expect, test } from "@playwright/test";

test("multi-model page loads", async ({ page }) => {
    const response = await page.goto("http://localhost:5173/multi.html", { waitUntil: "domcontentloaded" });
    expect(response?.ok()).toBeTruthy();
});
