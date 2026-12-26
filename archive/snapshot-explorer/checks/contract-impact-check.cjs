const { chromium, expect } = require("@playwright/test");
async function verify(browser, width) {
  const p = await browser.newPage({ viewport: { width, height: 1050 } });
  p.setDefaultTimeout(4500);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const l = (s) => p.locator(s),
    map = l(".pi-map"),
    side = l(".ca-side");
  const chip = (name) => l(".pi-sources button").filter({ hasText: name });
  const node = (name) =>
    map
      .locator(".pi-node")
      .filter({
        has: p.locator("b").filter({ hasText: new RegExp("^" + name + "$") }),
      });
  const capture = async (name) => {
    expect(
      await l(".ex-canvas").evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(1);
    if (process.env.CAPTURE)
      await p.screenshot({
        path: "/reviews/contract-" + name + "-" + width + ".png",
      });
  };
  const root = "http://web/#entities/Contracts/";
  if (width === 1440) {
    for (const pin of ["billing/1.0.0", "settlement/1.0.0", "operations/1.0.0", "regulatory/1.0.0", "orders/0.9.0"]) {
      await p.goto(root + pin + "/Impact");
      await expect(l(".pi")).toContainText("baseline only");
      await expect(side).toHaveCount(0);
    }
    await p.goto(root + "banking-msk/1.0.0/Dependencies");
    await expect(l(".cr-panel option:checked").first()).toContainText("Transaction Completed topic partition increase");
    await p.goto(root + "orders/1.1.0/Agreement");
    const subject = l(".bp-record dt").filter({hasText: /^Subject$/}).locator("xpath=following-sibling::dd[1]");
    await expect(subject.locator("strong")).toHaveText("Orders");
    await expect(subject).toContainText("v1.0.0");
    await expect(subject).toContainText("v1.1.0");
    await p.goto(root + "billing/1.0.0/Architecture");
    await expect(side).toContainText("Open agreement");
    await expect(side).not.toContainText("Review acceptance criteria");
    await p.goto(root + "billing/1.0.0/Impact");
    await l(".pi a").filter({hasText:"P2 → P3"}).click();
    await expect(p.getByLabel("Affected application")).toHaveValue("Application%2Fbilling%2F1.0.0");
    await expect(l(".pi-list").first()).toContainText("Billing API");
  }
  await p.goto("http://web/#records/Contract/ecommerce/1.0.0/Impact");
  await expect(l(".pi-pair summary")).toHaveText("P2 → P3");
  await expect(node("Place Order")).toContainText("v1.0.0 → v2.1.0");
  await expect(node("Payment integration")).toHaveAttribute(
    "data-origin",
    "local",
  );
  await expect(node("Order Ledger")).toHaveAttribute(
    "data-origin",
    "incorporated",
  );
  await expect(node("Reporting")).toContainText("writer → reader");
  await expect(node("Billing API")).toHaveAttribute("data-role", "Direct");
  await expect(node("Invoice")).toHaveAttribute("data-role", "Potential");
  await expect(map).toContainText("Billing · S1 retained");
  await capture("impact");
  await node("Billing API").click();
  for (const s of [
    "Private API v1.0.0 retained",
    "Consumes · Order Created Event",
    "Authorize payment",
    "Payment integration",
  ])
    await expect(side).toContainText(s);
  await capture("billing");
  if (width > 980) {
    await node("Billing API").click();
    await expect(side).toContainText("Exposure to change");
  } else await side.getByLabel("Close inspector").click();
  const filters = l(".pi-filter-toggle");
  if (await filters.isVisible()) await filters.click();
  await p.getByLabel("Potential downstream").click();
  await expect(node("Invoice")).toHaveCount(0);
  await p.getByLabel("Potential downstream").click();
  if (await filters.isVisible()) await filters.click();
  await expect(node("Invoice")).toHaveCount(1);
  await chip("Payment").click();
  await expect(map).not.toContainText("Shared MSK");
  await expect(map).toContainText("Orders API → Billing API");
  await chip("Place Order").click();
  await expect(node("Billing API")).toContainText("Authorize payment");
  await chip("Order Created").click();
  await expect(node("Billing API")).toContainText(
    "Consumes Order Created Event",
  );
  await expect(node("Orders API")).toContainText(
    "Produces Order Created Event",
  );
  await expect(map).not.toContainText("Order Ledger");
  await p.reload();
  await expect(chip("Order Created")).toHaveAttribute("aria-pressed", "true");
  for (const view of ["Summary", "List", "Graph"]) {
    await l(".ca-toolbar").getByText(view, { exact: true }).click();
    await expect(l(".pi")).toContainText("Billing · S1 retained");
    await expect(chip("Order Created")).toHaveAttribute("aria-pressed", "true");
    await capture(view);
  }
  await chip("Orders ·").click();
  await expect(map).toContainText("Oracle");
  await expect(map).not.toContainText("Billing API");
  await l(".pi")
    .getByText(/Open defining Contract/)
    .click();
  await expect(p).toHaveURL(/orders\/1.0.0\/Impact\/Definition\/S3\/from:S2$/);
  await p.goBack();
  await expect(chip("Orders ·")).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
  await p.close();
  console.log(width, "Ecommerce P2 → P3 Contract Impact passed");
}
(async () => {
  const browser = await chromium.launch();
  try {
    for (const w of [1440, 1024, 390]) await verify(browser, w);
  } finally {
    await browser.close();
  }
})();
