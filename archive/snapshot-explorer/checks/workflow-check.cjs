const { chromium, expect } = require("@playwright/test");
const base = (process.env.BASE_URL || "http://web") + "/#ecommerce/";
async function check() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    page.setDefaultTimeout(5000);
    const problems = [];
    page.on("pageerror", (e) => problems.push(e.message));
    const enter = (pin, id = "place-order") =>
      page.goto(base + pin + "/orders/api/application/workflows/" + id);
    const view = page.locator(".wf-view");
    const click = (sel, txt) =>
      view.locator(sel).filter({ hasText: txt }).first().click();
    const inspect = (text) =>
      expect(view.locator(".wf-inspector pre")).toContainText(text);
    const workflow = view.getByLabel("Workflow", { exact: true });
    await enter("p3");
    await expect(view.locator(".wf-step")).toHaveCount(6);
    await expect(view.locator(".wf-transition")).toHaveCount(5);
    await expect(view.locator(".wf-outcome")).toHaveText([
      "Order accepted",
      "Order rejected",
    ]);
    await click(".wf-step", "Submit order");
    await click(".wf-step", "Submit order");
    await expect(page).toHaveURL(/orders\/p3\/api\/workflows\/place-order$/);
    await click(".wf-step", "Validate order");
    await inspect("performer: Orders API");
    await click(".wf-step", "Validate order");
    await expect(view.locator(".wf-inspector h2")).toHaveText("Place Order");
    await click(".wf-step", "Validate order");
    await click(".wf-tabs button", "Relationships");
    await expect(view.locator(".wf-links").first()).toContainText(
      "ConsumesSubmit Order",
    );
    await expect(view.locator(".wf-links").first()).not.toContainText(
      "ProducesOrder Record",
    );
    await click(".wf-transition", "invalid");
    await inspect("condition: invalid");
    await inspect("TRANSITIONS_TO");
    await page.reload();
    await inspect("condition: invalid");
    await click(".wf-exchange button", "Order Record");
    await click(".wf-tabs button", "Effective");
    await inspect("bindsTo: Order Ledger");
    await inspect("place-order/persist");
    await click(".wf-label button", "Orders API");
    await click(".wf-tabs button", "Effective");
    await inspect("export/retrieve");
    const layer = (name) => view.getByRole("checkbox", { name });
    await layer("Technology").check();
    await layer("Bindings").check();
    await expect(view.locator(".wf-track").nth(1)).toContainText("Private API");
    await expect(view.locator(".wf-board")).toContainText(
      "Binds to Order Ledger",
    );
    await layer("Decisions").uncheck();
    await expect(view.locator(".wf-transition span")).toHaveCount(0);
    await layer("Information").uncheck();
    await expect(view.locator(".wf-exchange button")).toHaveCount(0);
    for (const [mode, label] of [
      ["Application", "Orders"],
      ["Subsystem", "Application"],
      ["Team", "Order Engineering"],
      ["Component", "Storefront"],
    ]) {
      await view.getByLabel("Group by").selectOption(mode);
      await expect(view.locator(".wf-label").first()).toContainText(label);
    }
    await view.getByLabel("Group by").selectOption("Team");
    await click(".wf-step", "Persist order");
    await page.reload();
    await expect(view.getByLabel("Group by")).toHaveValue("Team");
    await expect(layer("Bindings")).toBeChecked();
    await expect(layer("Information")).not.toBeChecked();
    await expect(view.locator(".wf-inspector h2")).toHaveText("Persist order");
    await workflow.selectOption("summary");
    await expect(view.locator(".wf-step")).toHaveCount(2);
    await expect(view.locator(".wf-outcome")).toHaveText("Summary generated");
    await workflow.selectOption("export");
    await expect(view.locator(".wf-outcome")).toHaveText("Orders exported");
    await enter("p1");
    await expect(workflow.locator("option")).toHaveCount(1);
    await enter("p2");
    await expect(workflow.locator("option")).toHaveCount(2);
    await enter("p3");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(view.locator(".wf-board")).toBeVisible();
    expect(
      await view
        .locator(".wf-main")
        .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    ).toBeTruthy();
    await click(".wf-step", "Reject order");
    await inspect("rejection");
    expect(problems).toEqual([]);
    console.log(
      "Workflow swimlanes, valid/invalid branches, provenance, grouping, layers, state isolation and mobile passed.",
    );
  } finally {
    await browser.close();
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
