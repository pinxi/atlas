const { chromium } = require("playwright");
const root = "ecommerce/p3/orders/api/";
const views = {
  workbench: root + "application/architecture/component:api",
  directory: "entities/Components",
  platform: "banking/p4/transaction/api/platform",
  application: root + "application/dependencies",
  workflow: root + "application/workflows/place-order/validate",
  information: "ecommerce/p3/information/record/overview",
  contract: root + "contract/roadmap/snapshot",
  implementation: root + "contract/implementation/api",
  infrastructure: root + "contract/architecture/net-web-api/security",
  blueprint: root + "blueprint/architecture/private/blueprint",
  impact: root + "blueprint/consumers/private/blueprint",
  journey: "banking/p4/information/transaction-completed/flow",
};
(async () => {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    for (const [name, path] of Object.entries(views)) {
      await p.goto("http://web/#" + path);
      await p.waitForTimeout(350);
      await p.locator(".desk").waitFor();
      await p.screenshot({
        path: "/reviews/" + name + "/" + process.argv[2] + ".png",
        animations: "disabled",
      });
    }
  } finally {
    await browser.close();
  }
})();
