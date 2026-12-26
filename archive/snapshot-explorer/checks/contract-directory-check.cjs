const { chromium, expect } = require("@playwright/test");

const base = "http://web/#";
const contracts = {
  messaging: "Managed Event Streaming Baseline",
  integration: "API Management Baseline",
  banking: "Commercial Banking Modernization and Recovery",
  transaction: "Transaction Ledger Modernization",
  "banking-msk": "Transaction Completed Topic Scaling",
  settlement: "Settlement Processing Baseline",
  operations: "Operations Portal Baseline",
  regulatory: "Regulatory Reporting Baseline",
  ecommerce: "Ecommerce Platform Modernization",
  orders: "Orders AWS Migration",
  billing: "Billing Baseline",
};
const platforms = {
  Ecommerce: {
    id: "ecommerce",
    proposals: 3,
    legacy: "ecommerce/p3/orders/api/platform/roadmap",
    apps: ["Orders", "Billing"],
    scenarios: [
      [
        "p1",
        "p2",
        "Migrate storefront and introduce Order Exports",
        "Public Web",
      ],
      ["p2", "p3", "Integrate Orders and Billing", "Billing API"],
      ["p3", "p4", "Scale Order Ledger reads", "Order Ledger"],
      ["p3", "p5", "Increase Orders API capacity", "Private API v1.1.0"],
    ],
  },
  "Commercial Banking": {
    id: "banking",
    proposals: 2,
    legacy: "banking/p3/transaction/publisher/platform/roadmap",
    apps: [
      "Transaction Processing",
      "Settlement Processing",
      "Operations Portal",
      "Regulatory Reporting",
    ],
    scenarios: [
      [
        "p2",
        "p3",
        "Modernize Transaction Ledger and introduce recovery",
        "Transaction Ledger · Recovery",
      ],
      [
        "p3",
        "p4",
        "Change Settlement consumer group",
        "settlement-v1 → settlement-v2",
      ],
      [
        "p3",
        "target",
        "Increase Transaction Completed partitions from 12 to 24",
        "12 → 24",
        "banking-msk",
      ],
    ],
  },
};

async function directories(page) {
  const list = page.locator(".directory-list");
  const named = (name) =>
    list.locator("a").filter({ has: page.getByText(name, { exact: true }) });
  await page.goto(base + "entities/Platforms");
  await expect(list.locator("a")).toHaveCount(7);
  for(const name of ["Enterprise Messaging","Enterprise Integration"])
    await expect(named(name)).toContainText("Provider");
  for (const [name, { scenarios, proposals }] of Object.entries(platforms)) {
    await expect(named(name).locator(".scenario-count")).toContainText(
      String(scenarios.length + proposals),
    );
  }
  await page.goto(base + "entities/Applications");
  await expect(list.locator("a")).toHaveCount(8);
  for (const [platform, { apps }] of Object.entries(platforms)) {
    for (const app of apps) {
      await expect(named(app)).toContainText(platform);
      await expect(named(app).locator(".contract-count")).toContainText(app==="Orders" ? "3 direct" : "1 direct");
    }
  }
  await named("Orders").click();
  await expect(page).toHaveURL(/#entities\/Applications\/orders\//);

  await page.goto(base + "records/Contract/");
  await expect(page).toHaveURL(base + "entities/Contracts");
  const rows = list.locator(".contract-row > a");
  await expect(rows).toHaveCount(22);
  for (const name of Object.values(contracts)) {
    const row = rows.filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await expect(
      row.getByText(name.endsWith("Baseline") ? "Baseline" : "Transition", {
        exact: true,
      }),
    ).toHaveCount(1);
  }
  const purpose = page.getByLabel("Filter by purpose");
  await purpose.selectOption({ label: "Baseline" });
  await expect(rows).toHaveCount(7);
  await purpose.selectOption({ label: "Transition" });
  await expect(rows).toHaveCount(15);
  await purpose.selectOption({ index: 0 });
  const platform = page.getByLabel("Filter by platform");
  await platform.selectOption({ label: "Ecommerce" });
  await expect(rows).toHaveCount(5);
  await page.getByLabel("Filter by status").selectOption({ label: "Proposed" });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("v1.1.0");
  await page.locator(".contract-search").getByText("Clear").click();
  await expect(rows).toHaveCount(22);
  const toggle = page.getByLabel("Orders AWS Migration revisions");
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
  const revisions = list.locator(".contract-revisions a");
  await expect(revisions).toHaveCount(3);
  for (const [version, status] of [
    ["1.1.0", "Proposed"],
    ["1.0.0", "Published"],
    ["0.9.0", "Archived"],
  ]) {
    const revision = revisions.filter({ hasText: version });
    await expect(revision).toContainText(status);
    await revision.click();
    await expect(page).toHaveURL(base + "entities/Contracts/orders/" + version);
    await expect(page.locator(".desk h1")).toHaveText(contracts.orders);
    await page.goBack();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  }
  await page.goto(base + "records/ArchitectureContract/billing/1.0.0");
  await expect(page).toHaveURL(base + "entities/Contracts/billing/1.0.0");
  await expect(page.locator(".desk h1")).toHaveText(contracts.billing);
}

async function roadmap(page, { id, legacy, scenarios, proposals }) {
  await page.goto(base + legacy);
  await expect(page).toHaveURL(
    base + "entities/Platforms/" + id + "/p3/roadmap",
  );
  await page.locator(".rm>header").getByText("Changes",{exact:true}).click();
  await expect(page.locator("article[data-scenario]")).toHaveCount(
    scenarios.length + proposals,
  );
  for (const [from, to, title, impact, contract = id] of scenarios) {
    const version = id === "banking" ? "2.0.0" : "1.0.0";
    const key = [contract, version, from, to].join(":");
    const card = page.locator('article[data-scenario="' + key + '"]');
    await expect(card.locator(".rm-head b")).toHaveText(title);
    if ((await card.getAttribute("data-selected")) !== "true")
      await card.locator(".rm-head .rm-toggle").click();
    await card.getByRole("link", { name: "Impact", exact: true }).click();
    await expect(page).toHaveURL(
      base +
        "entities/Contracts/" +
        contract +
        "/" + version + "/Impact/Definition/" +
        to +
        "/from:" +
        from,
    );
    await expect(page.locator(".desk h1")).toHaveText(contracts[contract]);
    await expect(
      page.locator(".pi select[aria-label=Scenario] option:checked"),
    ).toContainText(title + " · " + from.toUpperCase() + " → " + to.toUpperCase());
    if (id === "ecommerce" && to === "p4") {
      const options = page.locator(".pi select[aria-label=Scenario] option").filter({ hasText: "Scale Order Ledger reads" });
      await expect(options).toHaveCount(2);
      await expect(options.nth(1)).toContainText("S3 → S4");
    }
    await expect(page.locator(".pi-map")).toContainText(impact);
    if (to === "p3") {
      await page.reload();
      await expect(page.locator(".pi-map")).toContainText(impact);
    }
    await page.goBack();
    await expect(card).toHaveAttribute("data-selected", "true");
    console.log(key, title, "passed");
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: Number(process.env.WIDTH || 1440), height: 1024 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(6000);
    await page.goto(base + "entities/Contracts/banking/2.0.0");
    await page.waitForLoadState("networkidle");
    const requests = await page.evaluate(() => performance.getEntriesByType("resource")
      .filter(r => r.name.includes("/api/")).map(r => ({url:r.name, bytes:r.decodedBodySize})));
    expect(requests.filter(r => r.url.endsWith("/api/entities"))).toHaveLength(1);
    expect(requests.some(r => r.url.includes("format=yaml"))).toBe(false);
    console.log("Banking cold load", requests.length, "requests,", requests.reduce((total,r)=>total+r.bytes,0), "decoded API bytes");
    await page.goto(base + "entities/Contracts/banking/2.0.0/Architecture/Record/p3/from:p2");
    await expect(page.locator(".ca-side pre")).toContainText("Commercial Banking Modernization and Recovery");
    await directories(page);
    for (const platform of Object.values(platforms))
      await roadmap(page, platform);
    const records = await (await page.request.get("http://web/api/entities")).json();
    for (const { id, scenarios } of Object.values(platforms)) {
      for (const [from, to, , , contract = id] of scenarios) {
        const pin = contract + (id === "banking" ? "/2.0.0" : "/1.0.0");
        const states = records.find(e => e.kind === "Contract" && e.id + "/" + e.version === pin).specification.selections[to];
        await page.goto(base + "entities/Contracts/" + pin + "/Dependencies/Definition/" + to + "/from:" + from);
        await page.locator(".cr-panel").getByRole("button", { name: "Graph", exact: true }).click();
        for (const key of Object.values(states)) {
          const card = page.locator('.dg-node[data-key="' + key + '"]');
          const [, owner, revision] = key.split("/");
          const [version, state] = revision.split("#");
          await expect(card).toContainText(owner + " · v" + version + " · " + state);
          await expect(card).toContainText(key.split("#")[1] + " · ");
        }
      }
    }
    await page.goto(base + "entities/Contracts/banking/2.0.0/Agreement/Definition/p4/from:p3");
    await expect(page.locator(".ag-diagram")).toHaveAttribute("href", /Architecture\/Difference\/p4\/from:p3\/map/);
    await page.locator(".ag-diagram").click();
    await expect(page).toHaveURL(/Architecture\/Difference\/p4\/from:p3\/map/);
    await page.goto(base + "entities/Contracts/orders/1.1.0/Impact/Definition/S5/from:S3");
    await page.getByLabel("Record version").selectOption("Contract/orders/1.0.0");
    await page.getByText("Return to v1.1.0", { exact: true }).click();
    await expect(page).toHaveURL(/orders\/1.1.0\/Impact\/Definition\/S5\/from:S3/);
    await page.goto(base + "entities/Contracts/ecommerce/1.0.0/Dependencies/Definition/p5/from:p3");
    await page.locator(".cr-panel").getByRole("button", {name:"Graph", exact:true}).click();
    const orderState = page.locator('.dg-node[data-key="Contract/orders/1.1.0#S5"]');
    await orderState.evaluate(el => el.click());
    await expect(orderState).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(orderState).toHaveAttribute("aria-pressed", "true");
    await page.goto(base + "records/Capability/payment-processing/1.0.0/Consumers");
    await page.locator(".ci-view").getByRole("button", {name:"List",exact:true}).click();
    await page.locator(".ci-view").getByLabel("Usage",{exact:true}).selectOption("target");
    await page.reload();
    await expect(page.locator(".ci-list")).toBeVisible();
    await expect(page.locator(".ci-view").getByLabel("Usage",{exact:true})).toHaveValue("target");
    expect(errors).toEqual([]);
    console.log("Contract directory, legacy links, Roadmap and Impact passed");
  } finally {
    await browser.close();
  }
})();
