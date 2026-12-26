const { chromium, expect } = require("@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    page.setDefaultTimeout(4000);
    const root = (process.env.BASE_URL || "http://web") + "/#";
    const go = (path) => page.goto(root + "ecommerce/p3/orders/api/" + path);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const loc = (sel) => page.locator(sel);
    await page.goto(root + "ecommerce/p1/orders/api/contract/roadmap/plan/baseline");
    await expect(loc(".ex-title p")).toContainText("r1 · S1");
    await page.goto(root + "ecommerce/p5/orders/web/contract/configuration/web");
    await expect(loc(".ex-title p")).toContainText("r3 · S5");
    await expect(loc(".oc-main h1, .oc-main > .oc-caption")).toHaveCount(0);
    await expect(loc(".oc-main")).toContainText("Storefront · Effective inputs");
    await expect(loc(".oc-main")).not.toContainText("Maximum capacity");
    await loc(".oc-cards button").filter({ hasText: "Orders API" }).click();
    const proposal = await (await page.request.get(root.slice(0,-1) + "api/entities/Blueprint/private-api/1.1.0/specification")).json();
    expect(proposal.configuration.max).toBeGreaterThan(6);
    await expect(loc(".oc-steps")).toContainText("Effective max" + proposal.configuration.max);
    await go("contract/roadmap/snapshot");
    await expect(loc(".oc-delta")).toHaveText([
      "Changed from r1",
      "Changed from r1",
      "Changed from r1",
      "Added",
    ]);
    await loc(".oc-gridline a").filter({ hasText: "Aurora" }).first().click();
    await expect(loc(".oc-inspector pre")).toContainText(
      "specifies: orders/data",
    );
    const ledger = loc(".oc-map").filter({ hasText: "Order Ledger" });
    await expect(ledger).toContainText("Spec r2");
    await ledger.locator("a").click();
    await expect(page).toHaveURL(
      /Blueprints\/regional-ha\/.*orders\/db\/architecture/,
    );
    await go("contract/architecture/net-batch-database/network");
    await expect(loc(".oc-connection")).toContainText("5432");
    await loc(".oc-switch a").filter({ hasText: "Security" }).click();
    await expect(page).toHaveURL(/net-batch-database\/security/);
    await expect(loc(".oc-list [aria-pressed=true]")).toContainText(
      "Reporting",
    );
    await expect(loc(".oc-connection")).toContainText("sslmode=verify-full");
    await go("blueprint/architecture/private/blueprint");
    await expect(loc(".oc-main > :first-child")).toHaveClass("oc-infra");
    await expect(
      loc(".oc-main h1, .oc-family, .oc-specializations"),
    ).toHaveCount(0);
    await expect(loc(".ex-title p")).toContainText("Compute · Consumable");
    const variant = page.getByLabel("Variant", { exact: true });
    await variant.selectOption("compute");
    await expect(loc(".oc-inspector pre")).toContainText("abstract: true");
    await expect(loc(".ex-title p")).toContainText("Compute · Abstract");
    await variant.selectOption("private-worker");
    await expect(loc(".ex-title h1")).toHaveText("Private Worker");
    await expect(loc(".oc-main")).toContainText(
      "No inbound application traffic",
    );
    await loc(".perspectives a").filter({ hasText: "Consumers" }).click();
    await loc(".ci-node").filter({ hasText: "Orders AWS Migration · 1.0.0" }).click();
    await expect(loc(".ci-detail")).toContainText("Reporting");
    await loc(".ci-node").filter({ hasText: "Commercial Banking Modernization and Recovery · 2.0.0" }).click();
    await loc('.ci-path a[href$="/p3/regulatory-reports"]').click();
    await expect(page).toHaveURL(/Contracts\/banking\/2.0.0\/Architecture\/Definition\/p3\/regulatory-reports/);
    await expect(loc(".cw-node[aria-pressed=true]").first()).toContainText("Report Generator");
    await go("blueprint/consumers/private/core-asg");
    await expect(loc(".oc-enterprise")).toContainText("Transaction API");
    await expect(loc(".oc-enterprise")).toContainText("Orders API");
    expect(errors).toEqual([]);
    console.log(
      "Roadmap changes, component pins, security, abstract Compute and enterprise impact passed",
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
