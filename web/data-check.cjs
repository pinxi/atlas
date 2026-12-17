const { chromium, expect } = require("@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const errors = [];
    const p = await browser.newPage({ viewport: { width: 1360, height: 920 } });
    p.setDefaultTimeout(4300);
    p.on("pageerror", (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    p.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    const L = (s) => p.locator(s);
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).click();
    const tab = (name) => L(".dx-tabs a").filter({ hasText: name }).click();
    const capture = async (name) => {
      await p.mouse.move(2, 2);
      if (process.env.CAPTURE)
        await p.screenshot({ path: "/reviews/" + name + ".png" });
    };
    const stats = (txt) => expect(L(".dx-stats")).toContainText(txt);
    const goto = (path) =>
      p.goto((process.env.BASE_URL || "http://web") + "/#" + path);
    await goto("entities/Services");
    await L(".rail a").filter({ hasText: "Data Explorer" }).click();
    await expect(L(".dx-record").first()).toBeVisible();
    await p.getByLabel("Search Data Explorer").fill("network");
    await L(".dx-options button").filter({ hasText: "Networking" }).click();
    await expect(
      L(".dx-record").filter({ hasText: "Elastic Load Balancing" }),
    ).toHaveCount(1);
    await capture("records");
    await L(".dx-record").filter({ hasText: "Elastic Load Balancing" }).click();
    await expect(L(".dx-inspector")).toContainText(
      "Capability · Load Balancing",
    );
    await tab("Graph");
    await stats(
      /[1-9]\d* matches · [1-9]\d* contextual nodes · [1-9]\d* relationships/,
    );
    await expect(L(".dg-node[aria-pressed=true]")).toContainText(
      "Elastic Load Balancing",
    );
    await click("Close inspector");
    await capture("graph");
    await p.getByLabel("Graph context").selectOption("matches");
    await stats(
      /[1-9]\d* matches · 0 contextual nodes · [1-9]\d* relationships/,
    );
    await p.getByLabel("Graph context").selectOption("neighbors");
    await click("Display");
    await p.getByLabel("PROVIDES", { exact: true }).check();
    await click("Apply display");
    await stats(
      /[1-9]\d* matches · 1 contextual node · [1-9]\d* relationships/,
    );
    await click("Show all relationships");
    await click("Filters");
    await click("Add condition");
    await p
      .getByLabel("Relationship", { exact: true })
      .selectOption("IMPLEMENTS");
    await p.getByLabel("Connected kind").selectOption("Capability");
    await click("Apply filters");
    await expect(L(".dx-tabs small")).toHaveText(/[1-9]\d*/);
    await click("Filters");
    await p.getByRole("checkbox", { name: /^Capability\b/ }).check();
    await click("Apply filters");
    await expect(L(".dx-empty")).toContainText("No matching records");
    await click("Trace through Blueprints");
    await stats(/3 matches .*[1-9]\d* paths/);
    await capture("trace");
    await L(
      '.dg-node[data-key="Product/elastic-load-balancing/1.0.0"]',
    ).click();
    await expect(L(".dx-inspector")).toContainText("Outside current results");
    await tab("Schema");
    await expect(L(".ds-view")).toContainText("IMPLEMENTS");
    await capture("schema");
    await L(".ds-wire")
      .filter({ hasText: /IMPLEMENTS/ })
      .first()
      .click();
    await expect(L(".ds-view")).toContainText("Product");
    await tab("Records");
    await expect(L(".dx-record")).toHaveCount(3);
    await p.reload();
    await expect(L(".dx-inspector")).toContainText("Outside current results");
    await tab("Graph");
    await click("Close inspector");
    await goto("data/graph?capability=Networking&kinds=Product");
    await click("Trace paths");
    await click("Private API consumers");
    await L("dialog footer .dx-primary").click();
    await click("Scope");
    await L("dialog select").first().selectOption("platform");
    await p
      .getByRole("combobox", { name: "Ecommerce", exact: true })
      .selectOption("p5");
    await click("Apply scope");
    await stats(/[1-9]\d* paths/);
    await L(
      '.dg-node[data-key="Product/elastic-load-balancing/1.0.0"]',
    ).click();
    await L(".dx-paths summary").click();
    await expect(L(".dx-paths")).toContainText("Private API 1.1.0");
    await expect(L(".dx-paths")).toContainText("Orders API");
    await expect(L(".dx-paths")).toContainText(/banking\/.*p3/i);
    await p.goBack();
    await p.goBack();
    await expect(L(".dx-head")).toContainText("Entire catalog");
    await goto("data/graph?capability=Networking&kinds=Capability");
    await click("Trace paths");
    await L("dialog footer .dx-primary").click();
    await stats(/[1-9]\d* paths/);
    for (const width of [1024, 390]) {
      await p.setViewportSize({ width, height: 844 });
      for (const v of ["Records", "Schema", "Graph"]) {
        await tab(v);
        await L(
          v === "Records"
            ? ".dx-record"
            : v === "Graph"
              ? ".dg-node"
              : ".ds-rule",
        )
          .first()
          .waitFor();
        await capture(v + width);
        expect(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBeTruthy();
      }
    }
    expect(errors).toEqual([]);
    console.log(
      "Networking records, filters, neighbors, implementation and reverse paths, schema, scope, refresh and responsive navigation passed.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
