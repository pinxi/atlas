const { chromium, expect } = require("@playwright/test");
const base = (process.env.BASE_URL || "http://web") + "/#entities/";
const platforms = [
  { id: "risk", title: "Market Risk", app: "risk-engine", agreement: "Risk Engine Memory Upgrade",
    info: "Market Snapshot", classification: "Confidential", before: "256 GiB", after: "512 GiB" },
  { id: "erp", title: "Corporate ERP", app: "workforce", agreement: "Workforce Access Hardening",
    info: "Employee Record", classification: "Restricted PII", before: "480 min", after: "60 min" },
];

async function journey(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 960 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => { if (r.status() >= 400) errors.push(r.url()) });
  const l = selector => page.locator(selector);
  const perspective = name => l(".perspectives").getByText(name, { exact: true }).first().click();
  for (const { id, title, app, agreement, info, classification, before, after } of platforms) {
    await page.goto(base + "Platforms");
    await l(".organization-list a").filter({ hasText: title }).click();
    await expect(l("h1")).toHaveText(title);
    const state = page.getByLabel("Platform snapshot");
    await expect(state).toHaveValue("p2");
    await expect(l(".mx-boundary")).toContainText(classification);
    await expect(l(".mx-boundary")).toContainText(after);
    if (id === "risk") await expect(l(".mx-boundary")).toContainText("512 GiB × 4 workers");
    await l(".mx-boundary").getByText(/Enterprise Kubernetes Hosting/).click();
    await expect(l("h1")).toHaveText("Enterprise Kubernetes Hosting");
    for (const [selection,expected] of [["primary-cluster",["Risk Engine","Workforce"]],["memory-pool",["Risk Engine"]],["application-pool",["Workforce"]]]) {
      const panel = l(".ag-term").filter({has: l("summary").filter({hasText: selection})});
      await panel.locator(":scope > summary").click();
      await panel.locator(".provider-consumers summary").click();
      const apps = panel.locator('.provider-consumers strong a[href*="Application"]');
      await expect(apps).toHaveCount(expected.length);
      for (const name of expected) await expect(apps.filter({hasText:name})).toHaveCount(1);
    }
    await page.goBack();
    await expect(state).toHaveValue("p2");
    await state.selectOption("p1");
    await expect(l(".mx-boundary")).toContainText(before);
    await state.selectOption("p2");
    await expect(page).toHaveURL(base + "Platforms/" + id + "/p2/architecture");
    await perspective("Information");
    await expect(l(".mx-lanes")).toContainText(info);
    await perspective("Roadmap");
    await l(".cc-tree .lc-summary").filter({ hasText: agreement }).click();
    await l(".lc-info").getByText("Application roadmap").click();
    await expect(page).toHaveURL(base + "Applications/" + app + "/p2/intake/roadmap");
    await page.reload();
    await expect(l(".ar-composition")).toContainText("S2");
    await l(".ar-card .rm-actions").getByText("Open contract", { exact: true }).click();
    await expect(page.getByLabel("Plan", { exact: true })).toHaveValue("S2");
    const provider = l(".provider-checks");
    await provider.locator("summary").click();
    await expect(provider).toContainText(id === "risk"
      ? "4 workers × 512 GiB = 2048 GiB requested"
      : "Restricted placement requires separate isolation evidence.");
    if (id === "risk") await expect(provider).toContainText("8 nodes with 752 GiB allocatable per node");
    await expect(page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).resolves.toBeTruthy();
    await page.goBack();
    await perspective("Workflows");
    await expect(l(".wf-step").first()).toBeVisible();
    await expect(page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).resolves.toBeTruthy();
  }
  expect(errors).toEqual([]);
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 1024, 390]) await journey(browser, width);
    console.log("Market Risk and Corporate ERP journeys passed.");
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1 });
