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
    await goto("banking/p4/information/transaction-completed/flow");
    await expect(el(".io-flow")).toContainText("Settlement Worker");
    await expect(el(".io-bound")).toContainText("transactions");
    await el(".io-bound a").click();
    await expect(p).toHaveURL(/platform\/resources\/msk/);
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
