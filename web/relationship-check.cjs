const { chromium, expect } = require("@playwright/test");
const base = process.env.BASE_URL || "http://web";
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1390, height: 950 },
    });
    const errors = [];
    page.setDefaultTimeout(6500);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    const go = (route) => page.goto(base + "/#entities/" + route);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const node = (id) => page.locator('.rg-node[data-id="' + id + '"] button');
    const wires = page.locator(".rg-edge");
    const edge = (from, to) =>
      page.locator('.rg-edge[data-from="' + from + '"][data-to="' + to + '"]');
    const panel = page.locator(".ex-side");
    const orders = "Applications/orders/current/api/";
    const banking = "Platforms/banking/current/";
    async function checkGraph() {
      await expect(wires.first()).toBeVisible();
      const problems = await page.locator(".rg").evaluateAll((graphs) => {
        const errors = [];
        for (const g of graphs) {
          const nodes = [...g.querySelectorAll(".rg-node")];
          const ids = new Set(nodes.map((n) => n.dataset.id));
          if (ids.size !== nodes.length) errors.push("duplicate nodes");
          const lines = [...g.querySelectorAll(".rg-scene > svg > polyline")];
          const labels = [...g.querySelectorAll(".rg-edge")];
          if (lines.length !== labels.length) errors.push("missing wire");
          for (const e of labels) {
            const path = lines.find((l) => l.dataset.key === e.dataset.key);
            if (
              !ids.has(e.dataset.from) ||
              !ids.has(e.dataset.to) ||
              !path?.getTotalLength() ||
              !path.getAttribute("marker-end")
            )
              errors.push(e.dataset.key);
          }
          const boxes = [...nodes, ...labels].map((n) =>
            n.getBoundingClientRect(),
          );
          for (let i = 0; i < boxes.length; i++)
            for (const b of boxes.slice(i + 1)) {
              const a = boxes[i];
              if (
                Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2
              )
                errors.push("overlapping labels or nodes");
            }
        }
        return errors;
      });
      expect(problems, page.url()).toEqual([]);
    }
    await go(orders + "information");
    await checkGraph();
    const record = "Information/order-record",
      api = "Application/orders#api";
    await expect(node(record)).toHaveCount(1);
    await expect(edge(api, record)).toHaveText("Provides");
    await expect(edge(record, api)).toHaveText("Required by");
    await expect(edge("Application/orders#ledger", record)).toHaveText(
      "Manages",
    );
    const consumes = edge(record, "Application/orders#reporting");
    await expect(consumes).toHaveAccessibleName(
      /Order Record.*Required by.*Reporting/,
    );
    await consumes.focus();
    const highlighted = page.locator(
      '.rg-scene > svg > polyline[data-hot="true"]',
    );
    await expect(highlighted).toHaveCount(1);
    await expect(highlighted).toHaveAttribute(
      "data-key",
      await consumes.getAttribute("data-key"),
    );
    await expect(panel.locator("h2")).toHaveText("Orders");
    await consumes.press("Enter");
    await expect(panel.locator("h2")).toHaveText("REQUIRES");
    await expect(panel.locator("pre")).toContainText(
      "from: Application/orders#reporting",
    );
    await page.reload();
    await expect(consumes).toHaveAttribute("aria-pressed", "true");
    await consumes.click();
    await expect(panel.locator("h2")).toHaveText("Orders");
    await node(record).click();
    await panel.getByText("Open Order Record", { exact: true }).click();
    await page.locator(".perspectives").getByText("Information flow").click();
    await checkGraph();
    await expect(wires).toHaveCount(4);
    await go(orders + "bindings");
    await checkGraph();
    await expect(wires).toHaveCount(15);
    const hosting = node("Application/orders#hosting");
    await expect(hosting).toHaveCount(1);
    await hosting.click();
    await expect(panel.locator("pre")).toContainText("namespace");
    await hosting.click();
    await expect(panel.locator("h2")).toHaveText("Orders");
    const schema = edge(
      "Application/orders#ledger",
      "Platform/enterprise-database#relational",
    );
    await schema.click();
    await expect(panel.locator("pre")).toContainText("allocation: schema");
    await expect(panel.locator("pre")).toContainText(
      "origin: Contract/initial-architecture/0",
    );
    await button("List").click();
    await expect(page.locator(".mx-row")).toHaveCount(15);
    await button("Graph").click();
    await expect(schema).toHaveAttribute("aria-pressed", "true");
    await go(orders + "connectivity");
    await checkGraph();
    await expect(wires).toHaveCount(6);
    await expect(edge("Application/orders#web", api)).toHaveText("Invoke");
    await expect(edge(api, "Application/billing#api")).toHaveText("Invoke");
    await expect(hosting).toHaveCount(0);
    await go("Platforms/enterprise-compute/current/bindings");
    await checkGraph();
    await expect(hosting).toHaveCount(1);
    await expect(node("Application/orders#reporting")).toHaveCount(1);
    await expect(node("Application/risk#cluster")).toHaveCount(0);
    await go(banking + "information");
    await checkGraph();
    await expect(
      edge(
        "Information/transaction-completed",
        "Application/settlement#processor",
      ),
    ).toContainText("via Transaction Stream");
    await go(banking + "connectivity");
    await checkGraph();
    await expect(page.locator('.rg-edge[data-kind="BINDS_TO"]')).toHaveCount(
      14,
    );
    await expect(
      edge(
        "Application/transaction#publisher",
        "Platform/enterprise-messaging#stream",
      ),
    ).toHaveText("Publish");
    await expect(
      edge(
        "Application/settlement#processor",
        "Platform/enterprise-messaging#stream",
      ),
    ).toHaveText("Subscribe");
    await expect(
      page.locator('.rg-edge:not([data-kind="BINDS_TO"])'),
    ).toHaveCount(0);
    const gateway = "Platform/enterprise-integration#gateway";
    const transaction = "Application/transaction#api";
    await expect(edge(gateway, transaction)).toHaveText("Routes to");
    await expect(edge(transaction, gateway)).toHaveCount(0);
    await edge(gateway, transaction).click();
    await expect(panel).toContainText("Requests enter from the gateway");
    await go(banking + "bindings");
    await expect(edge(transaction, gateway)).toContainText("Ingress");
    await expect(edge(gateway, transaction)).toHaveCount(0);
    await go(banking + "architecture");
    await expect(page.locator(".mx-map")).toContainText("Routes to");
    const fraud = "Applications/fraud/current/api/";
    const fraudAPI = "Application/fraud#api";
    const monitor = "Application/fraud#monitor";
    const stream = "Platform/enterprise-messaging#stream";
    const decision = "Information/fraud-decision";
    const alert = "Information/fraud-alert";
    const review = "Application/orders#review";
    const triage = "Application/operations#triage";
    const tab = (name) =>
      page.locator(".perspectives").getByText(name, { exact: true }).click();
    const map = page.locator(".mx-map");
    await expect(map).toContainText("Fraud Alert");
    await expect(edge(decision, api)).toBeVisible();
    await expect(edge(alert, review)).toBeVisible();
    await button("Shared resources").click();
    await expect(map).not.toContainText("Transaction Stream");
    await expect(map).toContainText("Fraud Detection");
    await map
      .locator(".mx-card")
      .filter({ hasText: "Fraud Detection" })
      .click();
    await panel.getByText("Open Fraud Detection", { exact: true }).click();
    await expect(page.locator(".page-title h1")).toHaveText("Fraud Detection");
    await expect(
      panel.locator("a[href*='Contracts/fraud-detection-foundation/1/']"),
    ).toBeVisible();
    await expect(map).toContainText("Fraud Ledger");
    await tab("Connectivity");
    await checkGraph();
    await expect(edge(api, fraudAPI)).toHaveText("Invoke");
    await expect(edge(monitor, stream)).toHaveText(["Publish", "Subscribe"]);
    await expect(edge(fraudAPI, stream)).toHaveCount(0);
    await edge(api, fraudAPI).click();
    await expect(panel).toContainText("Contract/orders-fraud-screening/1");
    await panel
      .locator('a[href*="Contracts/orders-fraud-screening/1/"]')
      .click();
    await expect(page.locator(".dc-main")).toContainText(
      "before requesting payment from Billing",
    );
    await button("Graph").click();
    await checkGraph();
    await expect(edge(api, fraudAPI)).toHaveAttribute("data-status", "Added");
    await expect(edge(api, "Application/billing#api")).toHaveAttribute(
      "data-status",
      "Retained",
    );
    await expect(edge(fraudAPI, decision)).toHaveAttribute(
      "data-status",
      "Retained",
    );
    await expect(edge(decision, api)).toHaveAttribute("data-status", "Added");
    await expect(node(alert)).toHaveCount(0);
    await button("Current").click();
    await expect(edge(api, fraudAPI)).toHaveCount(0);
    await button("Target").click();
    await expect(edge(api, fraudAPI)).toContainText("Fraud Assessment");
    await tab("Agreement");
    const terms = page.locator(".dc-main .ex-panel").first();
    await expect(terms).toContainText(
      "only after a successful Payment Decision",
    );
    await expect(terms).toContainText("without contacting Billing");
    await expect(terms).toContainText("no decision within two seconds");
    await go(fraud + "information");
    await checkGraph();
    await expect(edge("Information/order-created", monitor)).toHaveText(
      "Required by",
    );
    await expect(
      edge("Information/transaction-completed", monitor),
    ).toContainText("via Transaction Stream");
    await node(alert).click();
    await panel.getByText("Open Fraud Alert", { exact: true }).click();
    await tab("Information flow");
    await checkGraph();
    await expect(wires).toHaveCount(3);
    await expect(edge(monitor, alert)).toContainText("via Transaction Stream");
    for (const [consumer, id] of [
      [review, "orders-fraud-alerts"],
      [triage, "operations-fraud-alerts"],
    ]) {
      await expect(edge(alert, consumer)).toContainText(
        "via Transaction Stream",
      );
      await edge(alert, consumer).click();
      await panel.locator('a[href*="Contracts/' + id + '/1/"]').click();
      await expect(page.locator(".page-title")).toContainText("Released");
      await button("Graph").click();
      await button("Functional").click();
      await checkGraph();
      await expect(edge(alert, consumer)).toHaveAttribute(
        "data-status",
        "Added",
      );
      await expect(edge(monitor, alert)).toHaveAttribute(
        "data-status",
        "Retained",
      );
      await expect(node(fraudAPI)).toHaveCount(0);
      await page.goBack();
      await expect(edge(alert, consumer)).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    }
    await go("Platforms/ecommerce/current/architecture");
    await expect(edge(alert, review)).toBeVisible();
    await expect(edge(decision, api)).toBeVisible();
    await expect(page.locator(".mx-map")).not.toContainText("Fraud Detection");
    const atlas = "Applications/atlas/current/api/";
    const catalog = "Information/architecture-catalog";
    const atlasAPI = "Application/atlas#api";
    const journal = "Application/atlas#journal";
    const projection = "Application/atlas#graph";
    const explorer = "Application/atlas#web";
    await go("Platforms/enterprise-architecture/current/architecture");
    await panel.getByText("Open Atlas", { exact: true }).click();
    await expect(page.locator(".page-title h1")).toHaveText("Atlas");
    await checkGraph();
    await expect(edge(explorer, atlasAPI)).toContainText(
      "Architecture Management",
    );
    await expect(edge(atlasAPI, journal)).toContainText("Relational Database");
    await expect(edge(atlasAPI, projection)).toContainText("Graph Database");
    await tab("Information flow");
    await checkGraph();
    await expect(wires).toHaveCount(4);
    await expect(edge(atlasAPI, catalog)).toHaveText("Provides");
    await expect(edge(catalog, explorer)).toHaveText("Required by");
    await expect(edge(journal, catalog)).toHaveText("Manages · authoritative");
    await expect(edge(projection, catalog)).toHaveText("Manages · projection");
    await edge(projection, catalog).click();
    await panel.locator('a[href*="Contracts/atlas-foundation/1/"]').click();
    await tab("Agreement");
    await expect(page.locator(".dc-main")).toContainText(
      "Rebuilding an empty projection",
    );
    await go(atlas + "connectivity");
    await checkGraph();
    await expect(wires).toHaveCount(3);
    await expect(edge(explorer, atlasAPI)).toHaveText("Invoke");
    await expect(edge(atlasAPI, journal)).toHaveText("Read-write");
    await expect(edge(atlasAPI, projection)).toHaveText("Read-write");
    await go("Platforms/risk/current/information");
    await checkGraph();
    await expect(
      edge("Information/trades", "Application/risk#snapshot"),
    ).toBeVisible();
    await expect(
      edge("Information/risk-profile", "Application/sales#api"),
    ).toBeVisible();
    await go("Platforms/risk/current/connectivity");
    await expect(page.locator('.rg-edge[data-kind="BINDS_TO"]')).toHaveCount(6);
    await expect(wires).toHaveCount(6);
    await expect(
      edge("Application/risk#simulation", "Application/risk#profiles"),
    ).toHaveText("Write");
    await expect(
      edge("Application/risk#api", "Application/risk#profiles"),
    ).toHaveText("Read");
    await go("Platforms/erp/current/information");
    await checkGraph();
    await expect(
      edge("Information/employee-change", "Application/workforce#api"),
    ).toBeVisible();
    await expect(
      edge("Information/access-decision", "Application/workforce#identity"),
    ).toBeVisible();
    await go("Contracts/orders-reporting-isolation/1/Architecture");
    await button("Graph").click();
    await button("Bindings").click();
    await checkGraph();
    const read = edge(
      "Application/orders#reporting",
      "Application/orders#ledger",
    );
    await expect(read).toHaveAttribute("data-kind", "BINDS_TO");
    await expect(read).not.toContainText("Read Scaling");
    await button("Functional").click();
    await checkGraph();
    await expect(read).toHaveAttribute("data-kind", "REQUIRES");
    await expect(read).toContainText("Read Scaling");
    await expect(read).toHaveAttribute("data-status", "Changed");
    await expect(
      edge("Application/orders#reporting", "Capability/read-scaling"),
    ).toHaveAttribute("data-status", "Added");
    await expect(node("Application/billing#ledger")).toHaveCount(0);
    await button("Current").click();
    await read.click();
    await expect(panel.locator("pre")).not.toContainText(
      "Capability/read-scaling",
    );
    await button("Target").click();
    await read.click();
    await expect(panel.locator("pre")).toContainText("Capability/read-scaling");
    await read.click();
    await expect(read).toHaveAttribute("aria-pressed", "false");
    await go("Contracts/banking-recovery/1/Architecture");
    if ((await button("Graph").getAttribute("aria-pressed")) === "false")
      await button("Graph").click();
    await button("Implementations").click();
    const ledger = "Application/transaction#ledger";
    const primary = ledger + "-primary",
      recovery = ledger + "-recovery";
    await checkGraph();
    await expect(edge(ledger, primary)).toHaveAttribute(
      "data-status",
      "Retained",
    );
    await expect(edge(ledger, recovery)).toHaveAttribute(
      "data-status",
      "Added",
    );
    await expect(node(recovery)).toContainText("Ledger recovery");
    await expect(
      edge(recovery, "Blueprint/regional-ha-recovery/2.0.0"),
    ).toBeVisible();
    await button("Bindings").click();
    await expect(edge(recovery, primary)).toHaveAttribute(
      "data-status",
      "Added",
    );
    await button("Current").click();
    await expect(node(recovery)).toHaveCount(0);
    await expect(node(primary)).toBeVisible();
    // The same stable record must be legible when inspected from each host.
    await go("Contracts/initial-architecture/0/Architecture");
    await expect(page.locator(".page-title h1")).toHaveText(
      "Initial production architecture",
    );
    if ((await button("Graph").getAttribute("aria-pressed")) === "false")
      await button("Graph").click();
    await button("Functional").click();
    await button("Target").click();
    await node("Information/order-record").click();
    await panel
      .getByRole("button", { name: "Definition", exact: true })
      .click();
    await expect(panel.locator("pre").last()).toContainText(
      "name: Order Record",
    );
    await go("Blueprints/managed-apigee/2.0.0/composition");
    await page
      .locator(".oc-card")
      .filter({ hasText: "API Management" })
      .click();
    await expect(panel.locator("pre")).toContainText("name: API Management");
    await page.goto(
      base +
        "/#data/records?select=Capability%2Fapigee&key=Capability%2Fapigee",
    );
    await expect(page.locator(".dx-inspector pre").first()).toContainText(
      "name: API Management",
    );
    await go("Information/employee-change/specification");
    await expect(page.locator(".ex-canvas pre")).toContainText(
      "Restricted PII",
    );
    await expect(panel.locator("pre")).toContainText("Restricted PII");
    for (const width of [1024, 390]) {
      await page.setViewportSize({ width, height: 850 });
      for (const route of [
        atlas + "information",
        atlas + "connectivity",
        fraud + "information",
        fraud + "connectivity",
        "Information/fraud-alert/information",
        orders + "bindings",
        orders + "connectivity",
        banking + "information",
        banking + "connectivity",
        "Platforms/risk/current/information",
        "Platforms/erp/current/bindings",
      ]) {
        await go(route);
        await checkGraph();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
      }
    }
    expect(errors).toEqual([]);
    console.log(
      "Graph geometry, edge identity, scope, navigation, access evidence, provider paths and Contract comparisons passed",
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
