const { chromium, expect } = require("@playwright/test");
(async () => {
  const b = await chromium.launch();
  try {
    const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on("pageerror", (e) => {
      console.error(e);
      errors.push(e.message);
    });
    p.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    const base = process.env.BASE_URL || "http://web";
    const goto = (path) => p.goto(base + "/#data/" + path);
    const l = (s) => p.locator(s);
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).click();
    const tab = (name) => l(".dx-tabs a").filter({ hasText: name }).click();
    const select = (name, v) =>
      p.getByLabel(name, { exact: true }).selectOption(v);
    const snap = async (name) => {
      if (process.env.CAPTURE) {
        await p.mouse.move(2, 2);
        await p.screenshot({ path: "/reviews/" + name + ".png" });
      }
    };
    const schema = await (
      await p.request.get(base + "/api/data-explorer/schema")
    ).json();
    const all = await (
      await p.request.post(base + "/api/data-explorer/search", { data: {} })
    ).json();
    const kinds = [...new Set(Object.values(all.nodes).map((n) => n.kind))];
    console.log(
      all.matches.length,
      "records",
      kinds.length,
      "kinds",
      schema.rules.length,
      "rules",
    );
    await goto("records");
    await expect(l(".dx-record")).toHaveCount(all.matches.length);
    await select("Group results by", "kind");
    await expect(l(".dx-section")).toHaveCount(
      new Set(all.matches.map((k) => all.nodes[k].kind)).size,
    );
    await l(".dx-section summary").first().click();
    await expect(l(".dx-record").first()).toBeHidden();
    await tab("Schema");
    await select("Schema scope", "full");
    await expect(l(".ds-rule")).toHaveCount(schema.rules.length);
    await click("Properties");
    await expect(l(".ds-controls select").last().locator("option")).toHaveCount(
      kinds.length,
    );
    await l(".ds-controls select").last().selectOption("Contract");
    await expect(l(".ds-properties")).toContainText("metadata.scenarioTitles");
    await expect(l(".ds-properties")).toContainText("lifecycle.supersededBy");
    await expect(l(".ds-note")).toContainText("Curated properties");
    await goto("records?key=Application/orders/1.1.0");
    await expect(l(".dx-record")).toHaveCount(1);
    await l(".dx-record").click();
    await click("Explore neighborhood");
    await select("Neighborhood grouping", "Composition");
    await select("Graph direction", "out");
    await select("Depth", "2");
    await expect(
      l(".dg-node").filter({ hasText: "Orders API" }).first(),
    ).toBeVisible();
    await click("Close inspector");
    await snap("neighborhood");
    await p.reload();
    await expect(p.getByLabel("Neighborhood grouping")).toHaveValue(
      "Composition",
    );
    await tab("Records");
    await expect(l(".dx-record")).toHaveCount(1);
    await tab("Graph");
    await click("Exit neighborhood");
    await expect(l(".dx-stats")).toContainText("1 match");
    await click("Trace paths");
    await select("Catalog trace", "Application structure");
    await l("dialog footer .dx-primary").click();
    await expect(l(".dx-stats")).toContainText(/[1-9]\d* paths?/);
    for (const k of [
      "Component",
      "WorkflowStep",
      "Subsystem","ArchitectureState","Implementation",
      "Identity",
    ]) {
      await goto("records?kinds=" + k);
      await expect(l(".dx-record")).toHaveCount(
        Object.values(all.nodes).filter((n) => n.kind === k).length,
      );
      await l(".dx-record").first().click();
      if (k !== "Identity")
        await expect(l(".dx-inspector")).toContainText("Open parent record");
      await click("Explore neighborhood");
      await expect(l(".dx-stats")).toContainText(/[1-9]\d* neighbors?/);
    }
    // A shared Product can connect two platforms in the catalog. Starting at
    // an Ecommerce-only revision must yield the same neighborhood with Banking pinned too.
    const walk = async (pins) => {
      const params = new URLSearchParams({
        key: "Blueprint/private-api/1.1.0",
        scope: JSON.stringify({ type: "platform", pins }),
      });
      await goto("records?" + params);
      await expect(l(".dx-record")).toHaveCount(1);
      await l(".dx-record").click();
      await click("Explore neighborhood");
      await select("Neighborhood grouping", "Dependencies");
      await select("Depth", "2");
      await expect(l(".dx-stats")).toContainText(/[1-9]\d* neighbors?/);
      return l(".dx-stats").innerText();
    };
    const one = await walk({ ecommerce: "p5" });
    expect(await walk({ ecommerce: "p5", banking: "p3" })).toBe(one);
    await goto("records?kinds=Implementation&q=MSK");
    await l(".dx-record").first().click();
    await click("Explore neighborhood");
    await select("Neighborhood grouping", "Connectivity");
    await expect(l(".dx-stats")).toContainText(/[1-9]\d* neighbors?/);
    await click("Close inspector");
    for (const width of [1024, 390]) {
      await p.setViewportSize({ width, height: 844 });
      await snap("shared" + width);
      expect(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
    }
    expect(errors).toEqual([]);
    console.log(
      "Catalog, grouping, full Schema, embedded nodes, neighborhoods and scoped navigation passed",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
