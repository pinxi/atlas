const { chromium, expect } = require("@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 1024, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 980 } });
      p.setDefaultTimeout(5500);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      const go = (hash) => p.goto("http://web/#" + hash);
      const l = (s) => p.locator(s);
      const snap = async (name) => {
        expect(
          await p.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              document.querySelector(".ex-canvas").scrollWidth <=
                document.querySelector(".ex-canvas").clientWidth + 2,
          ),
        ).toBeTruthy();
        if (process.env.CAPTURE)
          await p.screenshot({ path: "/reviews/" + name + width + ".png" });
      };
      await go("ecommerce/p3/orders/api/platform/roadmap");
      const contracts = l(".rm>header button").filter({hasText:"Contracts"});
      await contracts.click();
      await expect(l(".cc-tree .lc-summary")).toHaveCount(2);
      const orders = l(".cc-tree .lc-summary").filter({hasText:"Orders AWS Migration"});
      await expect(orders).toContainText("v1.0.0");
      await expect(orders).toContainText("S3");
      await expect(l(".cc-proposals")).toContainText("v1.1.0");
      await expect(l(".cc-proposals")).toContainText("S5");
      await go("entities/Platforms/banking/p2/contracts");
      await expect(p).toHaveURL(/Platforms\/banking\/p2\/roadmap$/);
      await expect(l(".perspectives [aria-current=page]")).toHaveText("Roadmap");
      await expect(l(".rm>header button")).toHaveText(["Contracts", "Changes", "Map"]);
      await expect(l(".cc-tree .lc-summary")).toHaveCount(4);
      await expect(l(".cc-tree .cc-pin")).toHaveText(["S1","S1","S1","S2"]);
      await expect(l(".cc-proposals")).toContainText("12 to 24");
      await expect(l(".cc-alternatives")).toContainText("P3 → P4");
      await l(".cc-tree .lc-summary").filter({hasText:"Transaction Processing"}).click();
      await expect(l(".lc-info")).toContainText("Transaction API");
      await l(".lc-info").getByText("Open contract",{exact:true}).click();
      await expect(p).toHaveURL(/Contracts\/transaction\/2.0.0\/Architecture\/Definition\/S2$/);
      await p.goBack();
      await p.reload();
      await expect(l(".cc-tree .lc-summary[aria-expanded=true]")).toContainText("Transaction Processing");
      await p.getByLabel("Platform snapshot").selectOption("p4");
      await expect(l(".cc h3").first()).toContainText("P4 · alternative");
      await expect(l(".cc-alternatives")).toHaveCount(0);
      await l(".lc-summary").first().click();
      await snap("linked-roadmap");
      await l(".lc-info").getByText("Open contract",{exact:true}).click();
      await expect(p).toHaveURL(/Contracts\/banking\/2.0.0\/Architecture\/Definition\/p4$/);
      await p.goBack();
      await l(".rm-filters select").first().selectOption({label:"Settlement Processing"});
      await expect(l(".cc-tree .lc-summary")).toHaveCount(1);
      await go("ecommerce/p2/orders/api/application/architecture");
      await expect(l(".ex-title h1")).toHaveText("Orders");
      await l(".perspectives").getByText("Roadmap",{exact:true}).click();
      await expect(l(".ar-composition")).toContainText("Ecommerce Platform Modernization");
      await expect(l(".ar-composition")).toContainText("Orders AWS Migration");
      await snap("linked-orders");
      await go("ecommerce/p2/orders/api/application/contracts/component:api");
      await expect(l(".rm-filters select").first()).toHaveValue("api");
      await expect(l(".ar-card .rm-children .rm-node")).toHaveCount(1);
      await expect(l(".ar-card .rm-children .rm-node")).toContainText("Orders API");
      await expect(l(".ar-composition")).not.toContainText("Database and Reporting");
      await go("ecommerce/p5/orders/api/blueprint/consumers/next/blueprint");
      await expect(l(".ci-node")).toHaveCount(2);
      await l(".ci-node").first().click();
      await snap("linked-impact");
      await go("ecommerce/p2/billing/api/contract");
      await expect(p).toHaveURL(
        /entities\/Contracts\/billing\/1.0.0\/Architecture\/Definition\/S1/,
      );
      await expect(l(".cw-node[aria-pressed=true]").first()).toContainText(
        "Billing API",
      );
      await go("records/ArchitectureContract/orders/1.0.0/Overview");
      await expect(p).toHaveURL(/entities\/Contracts\/orders\/1.0.0\/Overview/);
      await go("entities/Shared%20resources");
      await expect(p).toHaveURL(/entities\/Products/);
      expect(errors).toEqual([]);
      console.log(
        width,
        "linked roadmap, application contracts, impact graph and legacy links passed",
      );
      await p.close();
    }
  } finally {
    await browser.close();
  }
})();
