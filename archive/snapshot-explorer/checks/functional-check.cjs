const { chromium, expect } = require("@playwright/test");
const base = (process.env.BASE_URL || "http://web") + "/#";
async function run() {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    p.setDefaultTimeout(4500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const el = (selector) => p.locator(selector);
    const goto = (hash) => p.goto(base + hash);
    for (const pin of ["p1","p2","p3","p4","p5"]) {
      await goto("entities/Platforms/ecommerce/"+pin+"/architecture");
      await expect(el(".mx-app:visible")).toHaveCount(2);
      const integrated = !["p1","p2"].includes(pin);
      await expect(el(".mx-info:visible")).toHaveCount(integrated ? 3 : 0);
      if (integrated) {
        await el(".mx-info:visible").filter({hasText:/Order Created/i}).click();
        await el(".ex-ins-tabs button").filter({hasText:"Effective"}).click();
        await expect(el(".ex-side")).toContainText("orders.created");
      }
    }
    await goto("entities/Applications/orders/p3/api/workflows/place-order");
    await expect(el(".wf-step")).toHaveCount(6);
    await el(".wf-tabs").getByText("Record").click();
    await expect(el(".ins-record a")).toHaveAttribute("href",/place-order\/1\.0\.0/);
    await expect(el(".page-title")).toContainText("Desired production S2");
    await el(".wf-toolbar select").first().selectOption("platform-place-order");
    await expect(el(".wf-step")).toHaveCount(9);
    await el(".wf-tabs").getByText("Record").click();
    await expect(el(".ins-record a")).toHaveAttribute("href",/place-order\/2\.1\.0/);
    await el(".wf-step").filter({hasText:"Authorize payment"}).click();
    await expect(el(".wf-inspector")).toContainText("Billing API");
    await expect(el(".wf-inspector")).toContainText("receive-decision");
    await el(".wf-step").filter({hasText:"Receive payment decision"}).click();
    await expect(el(".wf-inspector")).toContainText("Orders API");
    await expect(el(".wf-inspector")).toContainText("declined");
    await expect(el(".wf-inspector")).toContainText("persist");
    await goto("records/Capability/payment-processing/1.0.0/Consumers");
    await el(".ci-filters select[aria-label=Path]").selectOption("Required by");
    await el(".ci-filters select[aria-label=State]").selectOption("p3");
    await el(".ci-node").first().click();
    await expect(el(".ci-detail")).toContainText("Authorize payment");
    await el(".ci-filters select[aria-label=State]").selectOption("p2");
    await expect(el(".ci-node")).toHaveCount(0);
    await goto("entities/Platforms/banking/p3/flow");
    await expect(el(".bk-board .bk-node")).toHaveCount(5);
    const bindings = p.getByLabel("Technical bindings", {exact: true});
    await bindings.check();
    await expect(el(".bk-technical")).toContainText("Transactions Topic");
    await expect(el(".bk-technical")).toContainText("Settlement Ledger");
    await bindings.uncheck();
    await expect(el(".bk-technical")).toHaveCount(0);
    await goto("entities/Applications/billing/p3/api/architecture");
    await expect(el('.mx-map[data-sparse="true"]')).toBeVisible();
    expect(await el(".mx-map").evaluate(e=>e.getBoundingClientRect().top-e.parentElement.getBoundingClientRect().top)).toBeLessThan(50);
    await p.setViewportSize({width:390,height:844});
    await expect(el(".mx-invoice .mx-card:visible")).toHaveCount(3);
    await expect(el(".mx-invoice .mx-info:visible")).toHaveCount(1);
    await el(".mx-invoice button[aria-expanded]").first().click();
    await expect(el(".mx-invoice .mx-card:visible")).toHaveCount(2);
    await p.setViewportSize({width:1440,height:900});
    await goto("banking/p4/transaction/api/platform");
    await expect(el(".mx-context")).toHaveCount(0);
    await el(".mx-info:visible").first().click();
    await expect(el(".mx-context")).toContainText("Transaction Completed");
    await expect(el(".mx-app[data-related=true]:visible")).toHaveCount(2);
    await el(".mx-info:visible").first().click();
    await expect(el(".ex-side h2")).toHaveText("Commercial Banking");
    await expect(el(".mx-app[data-related=true]:visible")).toHaveCount(0);
    await el(".mx-info:visible").first().click();
    await el(".mx-context button").click();
    await expect(el(".mx-context")).toHaveCount(0);
    await goto(
      "ecommerce/p3/orders/api/application/architecture/component:api",
    );
    await expect(el(".mx-context")).toContainText("Orders API");
    await expect(
      el(".mx-info[data-related=true]:visible")
        .filter({ hasText: "Order Record" })
        .first(),
    ).toBeVisible();
    await goto(
      "ecommerce/p3/orders/web/application/workflows/place-order/display-rejection",
    );
    await expect(el(".wf-trace")).toContainText("invalid");
    await expect(el(".wf-trace")).not.toContainText("Persist order");
    await expect(el(".wf-column[data-traced=true]")).toHaveCount(4);
    await el(".wf-trace button").filter({ hasText: "Validate order" }).click();
    await expect(el(".wf-trace button")).toHaveCount(2);
    await goto("ecommerce/p3/information/record/overview");
    await expect(el(".io-facts")).toContainText("Amazon Aurora");
    await el(".io-facts a").filter({ hasText: "Orders" }).click();
    await expect(el(".exchange-selected")).toContainText("Order Record");
    await p.setViewportSize({ width: 390, height: 844 });
    await goto("banking/p2/information/transaction-record/flow");
    await expect(el(".io-bound a")).toHaveCount(1);
    await expect(el(".io-bound")).toContainText("authoritative");
    await goto("banking/p3/information/transaction-record/flow");
    await expect(el(".io-bound a")).toHaveCount(2);
    await expect(el(".io-bound")).toContainText("asynchronous");
    await expect(el(".io-bound")).toContainText("recovery");
    await goto("banking/p4/information/transaction-completed/flow");
    await expect(el(".io-bound")).toContainText("12 partitions");
    await expect(el(".io-flow")).toContainText("Settlement Worker");
    await expect(el(".io-bound")).toContainText("transactions");
    await el(".io-bound a").click();
    await expect(p).toHaveURL(/Platforms\/banking\/p\d\/resources\/msk/);
    expect(errors).toEqual([]);
    console.log(
      "Map focus, rejection branch trace, object context and mobile MSK binding passed.",
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
