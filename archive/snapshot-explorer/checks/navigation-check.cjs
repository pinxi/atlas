const { chromium, expect } = require("@playwright/test");
const base = (process.env.BASE_URL || "http://web") + "/#";
async function verify() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    const find = (selector, hasText) =>
      page.locator(selector).filter({ hasText }).first();
    const tab = (name) => find(".perspectives a", name).click();
    const inspector = (name) => find(".ex-ins-tabs button", name).click();
    const pin = page.getByLabel("Platform snapshot");
    const yaml = page.locator(".ex-side pre");
    await page.goto(base + "entities/Platforms/banking/p2/network");
    const arrows = page.locator(".bk-lane .bk-arrow");
    await expect(arrows.filter({hasText:/KAFKA.*9098.*TLS.*IAM/})).toHaveCount(2);
    await expect(arrows.first()).toContainText(/MTLS.*443.*TLS/);
    await page.goto(base + "entities/Applications/operations/p2/api/architecture?hide=Technology");
    const local = page.locator(".mx-connections").filter({has: page.getByRole("heading",{name:"Connectivity", exact:true})});
    await expect(local).toContainText("Binding only");
    await expect(local).not.toContainText("Connects to");
    const platform = base + "ecommerce/p3/orders/api/platform";
    await page.goto(platform);
    const lists = page.locator(
      '.rail > div > a[href^="#entities/"]',
    );
    await expect(lists).toHaveCount(9);
    for (const link of await lists.all()) {
      const name = await link.innerText();
      await link.click();
      await expect(page.getByRole("searchbox")).toHaveAccessibleName(
        "Search " + name.trim(),
      );
      await expect(page.locator(".directory-list a").first()).toBeVisible();
    }
    await find(".rail a", "Technical capabilities").click();
    const stream = page.getByLabel("Filter by stream");
    const capability = page.getByLabel("Filter by bucket");
    const services = page.locator(".stream-list a");
    const allRecords = await (await page.request.get("http://web/api/entities")).json();
    const tech = allRecords.filter(e=>e.kind==="Capability" && e.metadata.classification==="Technical");
    await expect(services).toHaveCount(tech.length);
    await expect(page.locator(".stream-list")).not.toContainText(
      "Unclassified",
    );
    await expect(capability.locator("optgroup option")).toHaveCount(16);
    await stream.selectOption("Core · POSING");
    await expect(services).toHaveCount(tech.filter(e=>e.metadata.stream==="Core · POSING").length);
    await capability.selectOption("Networking");
    await expect(services).toHaveCount(3);
    await find(".stream-list a", "Load Balancing").click();
    await expect(page).toHaveURL(/Capability\/load-balancer\/1.0.0$/);
    await expect(find(".rail a", "Technical capabilities")).toHaveAttribute("aria-current", "true");
    await page.reload();
    await find(".trail a", "Technical capabilities").click();
    await expect(services).toHaveCount(3);
    await find(".stream-list a", "Load Balancing").click();
    await page.goBack();
    await expect(stream).toHaveValue("Core · POSING");
    await expect(capability).toHaveValue("Networking");
    await stream.selectOption("Engineering");
    await expect(services).toHaveCount(tech.filter(e=>e.metadata.stream==="Engineering").length);
    await capability.selectOption("Databases");
    await expect(services).toHaveCount(tech.filter(e=>e.metadata.bucket==="Databases").length);
    await page.getByRole("searchbox").fill("Relational");
    await expect(services).toHaveCount(1);
    await expect(services).toContainText("Relational Database");
    await page.locator(".directory-search button").click();
    await expect(services).toHaveCount(tech.length);
    await find(".rail a", "Products").click();
    await expect(services).toHaveCount(allRecords.filter(e=>e.kind==="Product").length);
    for (const bucket of ["Networking", "Security"]) {
      await capability.selectOption(bucket);
      await expect(
        services.filter({ hasText: "Elastic Load Balancing" }),
      ).toHaveCount(1);
    }
    await capability.selectOption("Governance");
    await expect(services).toHaveCount(1);
    await expect(services).toContainText("Amazon S3");
    await find(".rail a", "Blueprints").click();
    const compute = page.getByRole("button", { name: "Compute variants", exact: true });
    const revisions = page
      .locator(".bp-list a")
      .filter({ hasText: "Private API" });
    await expect(revisions).toHaveCount(1);
    await expect(revisions).toContainText("v1.0.0");
    await revisions.click();
    await page.getByLabel("Blueprint version").selectOption("1.1.0");
    await expect(page).toHaveURL(/Blueprints\/private-api\/1.1.0\/catalog/);
    await page.reload();
    await expect(page.getByLabel("Blueprint version")).toHaveValue("1.1.0");
    await page.getByLabel("Variant", {exact:true}).selectOption({label:"Private Worker"});
    await expect(page.locator(".ex-title h1")).toHaveText("Private Worker");
    await page.goBack();
    await page.goBack();
    await page.goBack();
    await expect(page.locator(".page-title")).toContainText("Ecommerce P3");
    await compute.click();
    await expect(revisions).toHaveCount(0);
    await expect(page.locator('.bp-list a[href*="/compute/"]')).toBeVisible();
    await page.getByRole("searchbox").fill("0.9.1");
    await expect(revisions).toHaveCount(1);
    await revisions.click();
    await expect(page.getByLabel("Blueprint version")).toHaveValue("0.9.1");
    await page.goBack();
    await page.getByRole("searchbox").fill("");
    await compute.click();
    await compute.click();
    await expect(revisions).toHaveCount(1);
    await page.locator('.bp-list a[href*="/compute/"]').click();
    await expect(page.locator(".ex-title h1")).toHaveText("Compute");
    await find(".rail a", "Workflows").click();
    await page
      .getByRole("searchbox", { name: "Search Workflows" })
      .fill("Place Order");
    await expect(page.locator(".directory-list a")).toHaveCount(1);
    await page.locator(".directory-list a").click();
    await expect(page.locator(".wf-step")).toHaveCount(6);
    await page.goto(platform);
    await find(".mx-app:visible", "Orders").click();
    await find(".ins-actions a", "Open Orders").click();
    await find(".mx-component:visible", "Orders API").click();
    await expect(yaml).toContainText("Orders API");
    await expect(yaml).not.toContainText("produces:");
    await inspector("Relationships");
    for (const fact of [
      "Performs · Persist order",
      "Produces · Order Record",
      "Consumes · Order Record",
    ])
      await expect(page.locator(".ins-rel")).toContainText(fact);
    await inspector("Effective");
    await expect(yaml).toContainText("Place Order / Persist order");
    await expect(yaml).toContainText("Export Orders / Retrieve orders");
    await tab("Information");
    const record = page
      .locator(".exchange")
      .filter({ has: find(".mx-info", "Order Record") });
    await expect(record).toHaveCount(1);
    await expect(record.locator(".participants a")).toHaveCount(3);
    await record.locator(".info-mid a").click();
    await expect(page).toHaveURL(/\/Contracts\/orders\//);
    await page.goBack();
    await record
      .locator(".participants a")
      .filter({ hasText: "Export Orders" })
      .click();
    await expect(page).toHaveURL(/workflows\/export\/retrieve/);
    await expect(page.locator(".wf-inspector pre")).toContainText(
      "Retrieve orders",
    );
    await tab("Information");
    await record
      .locator(".mx-component")
      .filter({ hasText: "Reporting" })
      .click();
    await tab("Workflows");
    await expect(page).toHaveURL(/workflows\/summary\/component:batch/);
    await tab("Information");
    await expect(record).toBeVisible();
    await pin.selectOption("p1");
    await expect(record).toContainText("Direct declaration");
    await expect(record.locator(".participants a")).toHaveCount(1);
    await pin.selectOption("p2");
    await expect(record.locator(".participants a")).toHaveCount(2);
    await pin.selectOption("p3");
    await expect(record).not.toContainText("Direct declaration");
    await page.goto(
      base + "banking/p4/transaction/publisher/application/information",
    );
    await find(".participants a", "Settlement Processing").click();
    await expect(page).toHaveURL(
      /Applications\/settlement\/p4\/worker\/information\/info:transaction-completed/,
    );
    await find(".participants a", "Transaction Processing").click();
    await expect(page).toHaveURL(/Applications\/transaction\/p4\/publisher/);
    await find(".rail a", "Information objects").click();
    await expect(find(".directory-list a", "Order Record")).toBeVisible();
    await expect(
      page
        .locator(".directory-list a")
        .filter({ hasText: "Transaction Completed" }),
    ).toHaveCount(1);
    await find(".directory-list a", "Transaction Completed").click();
    await expect(page.locator(".io-columns")).toContainText(
      "Settlement Worker",
    );
    await tab("Flow");
    await expect(page.locator(".io-bound")).toContainText("transactions");
    const data = await (
      await page.request.get(base.split("#")[0] + "api/explorer")
    ).json();
    for (const p of ["p4", "p3"]) {
      await pin.selectOption(p);
      await expect(page).toHaveURL(
        new RegExp("banking/" + p + "/information/transaction-completed/flow"),
      );
      const group = data.scopes
        .find((s) => s.Platform === "banking" && s.Pin === p)
        .Bindings.find((b) => b[0] === "settlement")[4];
      await expect(page.locator(".io-bound")).toContainText(group);
    }
    await tab("Lineage");
    await expect(page.locator(".io-view")).toContainText("directly consumes");
    await expect(page.locator(".io-path")).toHaveCount(0);
    await page.goto(
      base + "ecommerce/p3/orders/api/application/information/info:record",
    );
    await find(".ins-actions a", "Explore Order Record").click();
    await expect(page.locator(".io-person")).toHaveCount(3);
    await page.locator(".io-person summary").first().click();
    await expect(page.locator(".io-step").first()).toContainText(
      "Persist order",
    );
    await tab("Flow");
    await expect(page.locator(".io-bound")).toContainText("Amazon Aurora");
    await expect(page.locator(".io-step:visible")).toHaveCount(3);
    await pin.selectOption("p2");
    await expect(page.locator(".io-bound")).toContainText("Oracle Database");
    await tab("Lineage");
    const paths = page.locator(".io-path");
    await expect(paths).toHaveCount(2);
    await pin.selectOption("p3");
    await expect(paths).toHaveCount(3);
    await expect(paths.first()).toContainText("valid");
    await expect(page.locator(".io-view")).not.toContainText("Reject order");
    await find(".io-path a", "Submit Order").click();
    await expect(page.locator(".io-view")).toContainText("invalid");
    await find(".io-path a", "Reject order").click();
    await expect(page.locator(".wf-inspector pre")).toContainText(
      "Reject order",
    );
    await page.goBack();
    await page.reload();
    await expect(page.locator(".io-view")).toContainText("Order Rejection");
    await page.goto(base + "ecommerce/p3/information/summary/overview");
    await expect(page.locator(".io-view")).toContainText(
      "No consumer declared",
    );
    await pin.selectOption("p1");
    await expect(page.locator(".io-view")).toContainText("absent");
    await expect(page.locator(".ex-side")).toHaveCount(0);
    await pin.selectOption("p3");
    await expect(page.locator(".io-view")).toContainText("Amazon S3");
    expect(errors).toEqual([]);
    console.log(
      "9 directories, Orders exchange provenance, snapshot changes and Banking handoffs passed",
    );
  } finally {
    await browser.close();
  }
}
verify().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
