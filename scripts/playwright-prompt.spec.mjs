import { test } from "@playwright/test";

test("multi-model prompt", async ({ page }) => {
    test.setTimeout(120000);

    const prompt =
        "write a 300 word personal essay on moving from Jamaica to NYC and seeing snow for the first time";

    await page.goto("http://localhost:5173/multi.html", { waitUntil: "domcontentloaded" });
    await page.fill("#prompt", prompt);
    await page.click("#send");

    const statusIds = ["status-gpt-4-1", "status-grok", "status-gpt-5-mini", "status-gpt-5-2"];

    await page.waitForFunction(
        (ids) =>
            ids.every((id) => {
                const el = document.getElementById(id);
                if (!el) {
                    return false;
                }
                const text = (el.textContent || "").trim();
                return text === "Done" || text === "Error";
            }),
        statusIds,
        { timeout: 120000 }
    );

    const outputs = [
        { label: "GPT-4.1", selector: "#output-gpt-4-1" },
        { label: "Grok", selector: "#output-grok" },
        { label: "GPT-5 Mini", selector: "#output-gpt-5-mini" },
        { label: "GPT-5.2", selector: "#output-gpt-5-2" },
    ];

    for (const output of outputs) {
        const text = (await page.textContent(output.selector))?.trim() ?? "";
        console.log(`\n=== ${output.label} ===\n${text || "(no content)"}`);
    }
});
