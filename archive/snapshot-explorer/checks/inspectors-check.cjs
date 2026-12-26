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
    await go("records/Platform/enterprise-compute/1.0.0/Contracts");
    await expect(loc(".rail a[aria-current=true]").filter({hasText:"Platforms"})).toBeVisible();
    await contains(".crumbs .trail", "Enterprise Compute");
    await contains(".contract-links","Defining Contract");
    await contains(".contract-links","Consuming Contract");
    await p.reload();
    await expect(loc('.trail a[href="#entities/Platforms"]')).toBeVisible();
    await go("entities/Blueprints/managed-aurora/1.0.0/catalog/architecture");
    await contains(".oc-main","Amazon Aurora");
    await expect(loc(".oc-main")).not.toContainText("Auto Scaling");
    await expect(loc(".oc-inspector .oc-tabs button")).toHaveText(["Definition","Effective","Record","Relationships"]);
    await contains(".oc-inspector pre","specializes: Blueprint/managed-relational-database/1.0.0");
    await click(".oc-tabs button","Effective");
    await contains(".oc-inspector pre","configuration.engine");
    await click(".oc-tabs button","Relationships");
    await contains(".oc-inspector .ins-record","SPECIALIZES");
    await click(".oc-tabs button","Record");
    await contains(".oc-inspector .ins-record pre","kind: Blueprint");
    await go("entities/Platforms/banking/p2/architecture");
    for (const [selector,text,ref] of [
      [".mx-app:visible","Transaction Processing","Application/transaction/1.1.0"],
      [".mx-info:visible","Transaction Completed","InformationObject/transaction-completed/2.0.0"],
      [".mx-info:visible","Transaction Completed","Platform/banking/2.0.0"],
    ]) {
      await click(selector,text);
      await click(".ex-ins-tabs button","Record");
      await expect(loc(".ins-record a")).toHaveAttribute("href","#records/"+ref);
      await contains(".ins-record pre","kind: "+ref.split("/")[0]);
    }
    await go("entities/Applications/orders/p3/api/architecture/component:db");
    await click(".ex-ins-tabs button","Record");
    await contains(".ins-record code","specification.components[db]");
    await go("entities/Blueprints");
    const catalog = (await (await p.request.get("http://web/api/entities")).json()).filter(e => e.kind==="Blueprint" && e.lifecycle.status!=="Archived");
    await expect(loc(".bp-list a")).toHaveCount(new Set(Object.values(catalog).map(e=>e.id)).size);
    for (const id of ["managed-msk","managed-apigee","managed-cache"])
      await expect(loc('.bp-list a[href^="#entities/Blueprints/'+id+'/"]')).toBeVisible();
    await go("entities/Blueprints/regional-ha-recovery/1.0.0/catalog/configuration");
    await contains(".oc-main","Regional HA v1.1.2");
    await click(".perspectives a","Composition");
    await contains(".oc-parent a","Regional HA v1.1.2");
    await contains(".oc-main","View consuming Contracts");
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
    await go("entities/Applications/orders/p3/api/architecture");
    await click(".mx-tools button", "Technology");
    await click(".mx-tools button", "Connectivity");
    await click(".mx-component:visible", "Order Ledger");
    const bookmark = p.url();
    await p.reload();
    await contains(".ex-side h2", "Order Ledger");
    for (const name of ["Technology", "Connectivity"])
      await expect(loc(".mx-tools button").filter({hasText:name})).toHaveAttribute("aria-pressed", "true");
    await click(".mx-component:visible", "Order Ledger");
    await contains(".ex-side h2", "Orders");
    await expect(p).toHaveURL(/orders\/p3\/api\/architecture\?/);
    await p.goBack();
    await expect(p).toHaveURL(bookmark);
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
      ["contract/roadmap", "Contract r2", "type: Contract"],
      ["contract/implementation", "Orders API", "type: Implementation"],
      ["contract/configuration", "Reporting", "private-worker"],
      ["blueprint/architecture", "Launch template", "Launch template"],
      ["blueprint/composition", "Auto Scaling", "Amazon EC2 Auto Scaling"],
    ]) {
      await go(orders + path + "/target/private/");
      await click(".oc-main button", label);
      await contains(".oc-inspector pre", yaml);
      await click(".oc-main button", label);
      await contains(".oc-inspector pre", path.startsWith("contract") ? "type: ArchitectureState" : "specializes: Blueprint/compute/");
    }
    await go(orders + "blueprint/history/target/private/");
    await click(".oc-main a", "v0.9.1");
    await contains(".oc-inspector pre", "specializes: Blueprint/compute/");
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
    await contains(".oc-inspector pre", "configuration:");
    await go(orders + "blueprint/composition/target/oracle/blueprint");
    await click(".oc-main button", "Backups");
    await click(".oc-main a", "Trace resource consumers");
    await contains(".oc-main > .oc-caption", "Backups");
    await go(banking + "roadmap/p4/settlement");
    await click(".rm>header button", "Contracts");
    await click(".lc-summary", "Transaction Ledger Modernization");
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
    await click(".bk-node", "Shared Cache");
    await click(".bk-modes button", "Effective");
    await contains(".bk-inspect pre", "ttlSeconds: 120");
    await click(".perspectives a", "Shared resources");
    await contains(".bk-inspect h3", "Shared Cache");
    await contains(".bk-grid", "Customer Lookup");
    await click(".bk-node", "Shared Cache");
    await contains(".ex-side h2", "Commercial Banking");
    for (const [resource, consumer] of [
      ["Shared Cache", "Customer Lookup"],
      ["Transaction API Proxy", "Transaction API"],
      ["Transactions Topic", "Settlement Worker"],
    ]) {
      await click(".bk-node", resource);
      await click(".bk-modes button", "Relationships");
      if (resource === "Transactions Topic") {
        await contains(".bk-grid", "Direct connections");
        await contains(".bk-related", "P3 → P4");
        await contains(".bk-related", "P3 → TARGET");
      }
      await loc(".bk-related a").filter({ hasText: new RegExp("^" + consumer + "$") }).click();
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
    await expect(p).toHaveURL(/Blueprints\/private-api\/1.0.0\/ecommerce\/p2\/orders\/api\/overview$/);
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
