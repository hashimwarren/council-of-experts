import { expect, test } from "@playwright/test";

const baseUrl = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:5173/";
const promptText = "Write a 5-line welcome for a Council of Experts stage show.";

test("capture Council of Experts screenshots", async ({ page }) => {
    test.setTimeout(240000);

    const response = await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    expect(response?.ok()).toBeTruthy();
    await expect(page.getByRole("heading", { name: "Council of Experts" })).toBeVisible();

    await page.fill("#prompt", promptText);
    await page.screenshot({ path: "screenshots/prompt-ready.png", fullPage: true });

    await page.click("#send");

    await page.waitForFunction(
        () => {
            const status = document.getElementById("status");
            return status?.textContent?.includes("Curtain call");
        },
        null,
        { timeout: 180000 }
    );

    await page.waitForFunction(
        () => {
            const output = document.getElementById("output-gpt-5-2");
            return (output?.textContent ?? "").trim().length > 0;
        },
        null,
        { timeout: 180000 }
    );

    await page.screenshot({ path: "screenshots/final-output.png", fullPage: true });
});
