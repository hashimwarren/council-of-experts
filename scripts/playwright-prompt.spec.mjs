import { expect, test } from "@playwright/test";

test("multi-model page loads", async ({ page }) => {
    const response = await page.goto("http://localhost:5173/", { waitUntil: "domcontentloaded" });
    expect(response?.ok()).toBeTruthy();
    await expect(page.getByRole("heading", { name: "Council of Experts" })).toBeVisible();
});
