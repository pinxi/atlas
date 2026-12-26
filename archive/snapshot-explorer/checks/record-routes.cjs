// Read-only coverage of every applicable perspective for one revision per kind.
const { chromium, expect } = require("@playwright/test");
const base = process.env.BASE_URL || "http://web";

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const response = await page.request.get(base + "/api/entities");
    expect(response.ok()).toBeTruthy();
    const all = await response.json();
    const examples = new Map(all.map((e) => [e.kind, e]));
    expect(examples.size).toBeGreaterThan(0);
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 900 });
      let count = 0;
      for (const e of examples.values()) {
        const url = base + "/#records/" + [e.kind,e.id,e.version].join("/") + "/";
        await page.goto(url + "Overview");
        await expect(page.locator("h1")).toHaveText(e.name);
        const tabs = await page.locator(".perspectives a").allTextContents();
        expect(tabs).toContain("Governance");
        for (const tab of tabs) {
          await page.goto(url + tab + "/Relationships");
          await expect(page.locator(".perspectives [aria-current=page]")).toHaveText(tab);
          await expect(page.locator(".bp-record section").first()).toBeVisible();
          const overflow = await page.evaluate(() =>
            [document.documentElement,document.querySelector(".ex-canvas")].some(
              (node) => node.scrollWidth > node.clientWidth + 1
            )
          );
          if (overflow) errors.push([width,url,tab]);
          count++;
        }
      }
      console.log(width + "px", examples.size, "record kinds,", count, "perspectives");
    }
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
})();
