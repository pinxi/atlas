const { chromium, expect } = require("@playwright/test");
const base = process.env.BASE_URL || "http://web";
(async () => {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 1380, height: 960 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.status() + " " + r.url());
    });
    p.setDefaultTimeout(6000);
    const go = (hash) => p.goto(base + "/#" + hash);
    const button = (name) => p.getByRole("button", { name, exact: true });
    const body = p.locator(".desk");
    const title = p.locator(".page-title h1");
    const rail = p.locator(".rail");
    const panel = p.locator(".ex-side");
    await p.goto(base);
    await expect(title).toHaveText("Platforms");
    await expect(rail).not.toContainText(
      /Scenario library|Production changes|Production catalog/,
    );
    for (const dir of [
      "Applications",
      "Platforms",
      "Information",
      "Policies",
      "Contracts",
      "Blueprints",
      "Capabilities",
      "Products",
    ]) {
      await rail.getByRole("link", { name: dir, exact: true }).click();
      await expect(title).toHaveText(dir);
      if (dir === "Blueprints") continue;
      await expect(p.locator(".directory-list a").first()).toBeVisible();
    }
    await go("entities/Policies/dynamic-secrets/2/overview");
    await expect(title).toHaveText("Dynamic Secrets");
    await expect(body).toContainText("within one hour");
    const policyVersion = p.getByLabel("Policy version");
    await policyVersion.selectOption("1");
    await expect(body).toContainText("within 24 hours");
    await policyVersion.selectOption("3");
    await p.locator(".perspectives").getByText("Specification").click();
    const policyYaml = p.getByLabel("Policy specification");
    await expect(policyYaml).toBeEditable();
    await button("Validate & preview").click();
    await expect(body).toContainText("Effective preview");
    await policyVersion.selectOption("2");
    await expect(policyYaml).toHaveCount(0);
    await go("entities/Platforms/banking/current/architecture");
    await expect(title).toHaveText("Commercial Banking");
    const event = p
      .locator(".mx-map .mx-card")
      .filter({ hasText: "Transaction Completed" });
    await event.click();
    await expect(panel.locator("h2")).toHaveText("Transaction Completed");
    await p.reload();
    await expect(event).toHaveAttribute("aria-pressed", "true");
    await event.click();
    await expect(panel.locator("h2")).toHaveText("Commercial Banking");
    await button("Shared resources").click();
    await expect(body.locator(".mx-map")).not.toContainText(
      "Transaction Stream",
    );
    await button("Shared resources").click();
    await panel.getByText("Open Transaction Processing").click();
    await expect(title).toHaveText("Transaction Processing");
    await p.goBack();
    await expect(title).toHaveText("Commercial Banking");
    await go("entities/Blueprints/aurora-postgresql/1.0.0/architecture");
    await expect(title).toHaveText("Aurora PostgreSQL");
    await expect(p).toHaveURL(
      /#entities\/Blueprints\/aurora-postgresql\/1.0.0\/architecture/,
    );
    await button("Find an entity").click();
    await p.getByLabel("Search all entities").fill("Orders");
    await p.getByLabel("Search all entities").press("Enter");
    await expect(title).toHaveText("Orders");
    await p
      .locator(".mx-map .mx-card")
      .filter({ hasText: "Reporting" })
      .click();
    await panel.getByText("Effective", { exact: true }).click();
    await expect(panel.locator("pre")).toContainText(
      "Blueprint/kubernetes-worker",
    );
    await panel.getByText("Record", { exact: true }).click();
    await expect(panel).toContainText("Application/orders#reporting");
    await rail.getByText("Data Explorer").click();
    await button("Filters").click();
    await p
      .getByRole("combobox", { name: "Bucket" })
      .selectOption("Networking");
    await p
      .locator(".dx-kinds label")
      .filter({ hasText: "Capability" })
      .locator("input")
      .check();
    await button("Apply filters").click();
    const first = p.locator(".dx-record").first();
    await first.click();
    const name = await p.locator(".dx-inspector h2").innerText();
    for (const label of ["Graph", "Schema", "Records"]) {
      await p.locator(".dx-tabs a").filter({ hasText: label }).click();
      await expect(p.locator(".dx-chips")).toContainText("Networking");
      await expect(p.locator(".dx-inspector h2")).toHaveText(name);
      if (label === "Graph")
        await expect(p.locator(".dg-node").first()).toBeVisible();
      if (label === "Schema") {
        await button("Properties").click();
        await expect(p.locator(".ds-properties")).toBeVisible();
        await p
          .locator(".ds-view")
          .getByRole("button", { name: "Relationships" })
          .click();
        await expect(body).toContainText("PROVIDES");
      }
    }
    await p.reload();
    await expect(p.locator(".dx-inspector h2")).toHaveText(name);
    await go("entities/Contracts/orders-reporting-isolation/1/Architecture");
    await expect(title).toHaveText("Orders Reporting Isolation");
    const catalog = await (await p.request.get(base + "/api/explorer")).json();
    const entities = await (await p.request.get(base + "/api/entities")).json();
    expect(catalog.records).toEqual(entities);
    const kinds = new Set(
      catalog.records.filter((r) => !r.parent).map((r) => r.kind),
    );
    expect([...kinds].sort()).toEqual([
      "Application",
      "Blueprint",
      "Capability",
      "Contract",
      "Information",
      "Platform",
      "Policy",
      "Product",
    ]);
    expect(
      [...new Set(catalog.schema.map((rule) => rule.type))].sort(),
    ).toEqual([
      "BINDS_TO",
      "DEFINES",
      "INCLUDES",
      "PROVIDES",
      "REQUIRES",
      "SCOPES",
      "SPECIALIZES",
    ]);
    expect(
      catalog.records.find((r) => r.key === "Application/orders#hosting"),
    ).toMatchObject({ kind: "Binding", parent: "Application/orders" });
    expect(
      catalog.records.find((r) => r.key === "Capability/order-management")
        .metadata.domain,
    ).toBe("business");
    let checked = 0;
    for (const width of [1440, 1024, 390]) {
      await p.setViewportSize({ width, height: 910 });
      for (const r of catalog.records.filter((r) =>
        ["Platform", "Application"].includes(r.kind),
      )) {
        const root =
          "entities/" +
          r.kind +
          "s/" +
          r.id +
          "/current/" +
          (r.kind === "Application"
            ? Object.keys(r.specification.components)[0] + "/"
            : "");
        for (const tab of [
          "architecture",
          "information",
          "connectivity",
          "bindings",
          "capabilities",
          "inventory",
          ...(r.kind === "Platform" ? ["shared"] : []),
          "roadmap",
        ]) {
          await go(root + tab);
          await expect(title).toHaveText(r.name);
          if (tab === "roadmap")
            await expect(p.locator(".dr-body")).toHaveAttribute(
              "aria-busy",
              "false",
            );
          else await expect(p.locator(".ex-canvas")).toBeVisible();
          expect(
            await p.evaluate(() => document.documentElement.scrollWidth),
            root + tab,
          ).toBeLessThanOrEqual(width);
          checked++;
        }
      }
    }
    expect(errors).toEqual([]);
    console.log(
      checked +
        " responsive Platform/Application perspectives, directory navigation, deep links, Data Explorer, node selection and record parity passed",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
