const { chromium, expect } = require("@playwright/test");
const url = (process.env.BASE_URL || "http://web") + "/#";
const orders = "ecommerce/p3/orders/api/application!";
const banking = "banking/p4/settlement/worker/platform!";
async function check() {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 1360, height: 880 } });
    p.setDefaultTimeout(3500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const go = (path) => p.goto(url + path);
    const loc = (s) => p.locator(s);
    const contains = (s, t) => expect(loc(s)).toContainText(t);
    const click = (s, t) => loc(s).filter({ hasText: t }).first().click();
    await go("banking/p3/transaction/publisher/platform/architecture/info:transaction-completed");
    await contains(".ex-side h2", "Transaction Completed");
    await click(".mx-info:visible", "Transaction Completed");
    await contains(".ex-side h2", "Commercial Banking");
    await expect(loc(".mx-context")).toHaveCount(0);
    await go("banking/p3/transaction/publisher/contract/overview");
    await click(".ex-rows button", "Event Publisher");
    await contains(".ex-side h2", "Transaction Processing architecture");
    await expect(loc(".ex-rows [aria-pressed=true]")).toHaveCount(0);
    await click(".ex-rows button", "Event Publisher");
    await contains(".ex-side h2", "Event Publisher");
    await go(orders + "application/structure/target/private/api");
    await click(".mx-component:visible", "Reporting");
    await contains(".ex-side pre", "Generate reports");
    await click(".perspectives a", "Information");
    await click(".mx-info:visible", "Order Record");
    await contains(".ex-side pre", "classification: Record");
    await click(".perspectives a", "Capabilities");
    await click(".cap-row button", "Order Processing");
    await contains(".ex-side pre", "providedBy: Orders");
    for (const [path, label, yaml] of [
      ["contract/roadmap", "Contract r2", "label: S3"],
      ["contract/realization", "Orders API", "type: Realization"],
      ["contract/configuration", "Reporting", "private-worker"],
      ["blueprint/architecture", "Availability zone B", "Launch template"],
      ["blueprint/composition", "Auto Scaling", "Amazon EC2 Auto Scaling"],
      ["blueprint/configuration", "Auto Scaling", "aws_autoscaling_group"],
    ]) {
      await go(orders + path + "/target/private/");
      await click(".oc-main button", label);
      await contains(".oc-inspector pre", yaml);
      await click(".oc-main button", label);
      await contains(".oc-inspector pre", path.startsWith("contract") ? "type: ArchitectureState" : "name: Private API");
    }
    await go(orders + "blueprint/history/target/private/");
    await click(".oc-main a", "v0.9.1");
    await contains(".oc-inspector pre", "specializes: Compute");
    await contains(".oc-identity", "v0.9.1");
    await go(orders + "contract/bindings/target/private/");
    await click(".oc-list button", "Storefront");
    await click(".oc-main a", "Trace network paths");
    await contains(".oc-inspector pre", "CONNECTS_TO");
    await contains(".oc-identity", "Storefront");
    await click(".oc-switch a", "Security");
    await contains(".oc-inspector pre", "Server certificate");
    await click(".oc-main a", "Inspect bindings");
    await contains(".oc-inspector pre", "BINDS_TO");
    await contains(".oc-identity", "Storefront");
    await click(".oc-switch a", "Information");
    await click(".oc-list button", "Order Export");
    await click(".oc-inspector button", "Effective");
    await contains(".oc-inspector pre", "storage.order-exports");
    await go(orders + "blueprint/configuration/target/regional/blueprint");
    await contains(".oc-inspector pre", "type: number");
    await go(orders + "blueprint/composition/target/oracle/blueprint");
    await click(".oc-main button", "Backups");
    await click(".oc-main a", "Trace impact to Orders");
    await contains(".oc-main > .oc-caption", "Backups");
    await go(banking + "roadmap/p4/settlement");
    await click(".lc-summary", "Transaction Processing");
    await contains(".lc-info", "Transaction API");
    await click(".perspectives a", "Information flow");
    for (const node of await loc(".bk-node").all()) {
      const text = (await node.innerText()).split("\n")[0];
      await node.click();
      await contains(".bk-inspect h3", text);
    }
    await click(".bk-node", "Transaction Completed");
    await click(".bk-modes button", "Relationships");
    await click(".bk-related a", "Settlement Worker");
    await contains(".bk-inspect h3", "Settlement Worker");
    await click(".perspectives a", "Connectivity");
    await click(".bk-node", "Shared cache");
    await click(".bk-modes button", "Effective");
    await contains(".bk-inspect pre", "6379");
    await click(".perspectives a", "Shared resources");
    await contains(".bk-inspect h3", "Shared cache");
    await contains(".bk-grid", "Customer Lookup");
    await click(".bk-node", "Shared cache");
    await contains(".ex-side h2", "Commercial Banking");
    for (const [resource, consumer] of [
      ["Shared cache", "Customer Lookup"],
      ["Shared Apigee", "Transaction API"],
      ["Shared MSK", "Settlement Worker"],
    ]) {
      await click(".bk-node", resource);
      await click(".bk-modes button", "Impact");
      await click(".bk-related a", consumer);
      await contains(".bk-inspect h3", consumer);
      await click(".perspectives a", "Shared resources");
    }
    await go("ecommerce/p2/orders/api/blueprint/service/private/asg");
    const active = loc('.ex-services [aria-pressed="true"]');
    await expect(active).toHaveText("Auto Scaling");
    await click(".ex-services button", "Auto Scaling");
    await expect(active).toHaveCount(0);
    await expect(loc(".ex-side h2")).toHaveText("Private API");
    await expect(loc(".ex-flow")).toHaveCount(0);
    await expect(p).toHaveURL(/p2\/orders\/api\/blueprint\/overview\/private$/);
    await click(".ex-services button", "Auto Scaling");
    await expect(loc(".ex-side h2")).toHaveText("Auto Scaling");
    await contains(".ex-flow", "Amazon EC2 Auto Scaling");
    await click(".ex-services button", "Launch template");
    await expect(active).toHaveText("Launch template");
    await expect(loc(".ex-side h2")).toHaveText("Launch template");
    await p.setViewportSize({ width: 390, height: 844 });
    await go("ecommerce/p3/orders/api/blueprint");
    await p.reload();
    await click(".ex-services button", "Launch template");
    await contains(".ex-side pre", "aws_launch_template");
    expect(errors).toEqual([]);
    console.log(
      "Diagram controls, inspectors, binding navigation, implementation impact and mobile selection passed.",
    );
  } finally {
    await browser.close();
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
