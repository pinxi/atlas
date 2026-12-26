const { chromium, expect } = require("@playwright/test");
(async () => {
  const b = await chromium.launch();
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    const base = (process.env.BASE_URL || "http://web") + "/#";
    p.setDefaultTimeout(4500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const el = (s) => p.locator(s);
    const jump = async (term) => {
      await p.keyboard.press("Control+k");
      const search = p.getByRole("combobox", { name: "Search all entities" });
      await search.fill(term);
      await expect(el(".entity-find [aria-selected=true]")).toContainText(term);
      await search.press("Enter");
    };
    const billing = base + "entities/Applications/billing/p3/api/architecture/component:api";
    await p.goto(billing);
    await el(".ex-ins-tabs").getByText("Record").click();
    await expect(el(".ins-record pre")).toContainText("kind: Application");
    await expect(el(".ins-record pre")).toContainText("id: billing");
    await jump("Order Created");
    await expect(el(".ex-side h2")).toContainText("Order Created");
    await p.goBack();
    for(const all of [false,true]){
      await p.keyboard.press("Control+k");
      const input = p.getByLabel("Search all entities");
      await input.fill("private-api");
      if (all) await p.getByText("Search entire catalog").click();
      await input.press("Enter");
      await expect(p).toHaveURL(/Blueprints?\/private-api\/1.0.0/);
      await p.goBack();
      await expect(p).toHaveURL(billing);
    }
    await p.goto(base + "entities/Components");
    const filter = p.getByLabel("Filter by context");
    await filter.selectOption({ label: "Orders" });
    await p.getByRole("searchbox").fill("API");
    await expect(el(".directory-list a")).toHaveCount(1);
    await el(".directory-list a").click();
    await expect(el(".ex-side h2")).toHaveText("Orders API");
    await p.goBack();
    await expect(filter).toHaveValue("Orders");
    await expect(p.getByRole("searchbox")).toHaveValue("API");
    await el(".directory-search button").click();
    await jump("Order Record");
    await expect(el(".io-columns")).toBeVisible();
    await p.getByLabel("Platform snapshot").selectOption("p2");
    await expect(el(".io-facts")).toContainText("Oracle");
    await jump("Orders API");
    await expect(p).toHaveURL(/Applications\/orders\/p2\/api/);
    await el(".perspectives a").filter({ hasText: "Dependencies" }).click();
    await el(".requirements summary").click();
    await el(".requirements details a")
      .filter({ hasText: "Validate order" })
      .click();
    await expect(el(".wf-inspector pre")).toContainText("Validate order");
    await p.goBack();
    const row = el(".dep")
      .filter({ hasText: "Reporting" })
      .filter({ hasText: "Order Ledger" });
    await expect(row).toContainText("writer");
    await p.getByLabel("Platform snapshot").selectOption("p3");
    await expect(row).toContainText("reader");
    await row.click();
    await expect(el(".oc-inspector pre")).toContainText("reader");
    await p.goBack();
    await el(".dep")
      .filter({ hasText: "Reporting" })
      .filter({ hasText: "Order Record" })
      .click();
    await expect(el(".io-flow")).toContainText("Reporting");
    await p.setViewportSize({ width: 390, height: 844 });
    await p.getByLabel("Find an entity").click();
    await p.getByLabel("Search all entities").fill("nomatchzzz");
    await expect(el("dialog.entity-find")).toContainText("No matches");
    await p.keyboard.press("Escape");
    await expect(el("dialog.entity-find")).toHaveCount(0);
    await jump("Transaction Completed");
    await expect(el(".io-view")).toContainText("Settlement Worker");
    expect(errors).toEqual([]);
    console.log(
      "Context filters, keyboard search, snapshot scope, prerequisites and mobile search passed.",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
