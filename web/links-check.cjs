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
      await go("banking/p4/transaction/publisher/platform/roadmap");
      await expect(l(".lc-summary").first()).toContainText(
        "Commercial Banking",
      );
      await expect(l(".lc-summary").first()).toContainText("P4 alternative");
      await l(".lc-summary").first().click();
      await snap("linked-roadmap");
      await l(".lc-states a").last().click();
      await expect(p).toHaveURL(
        /Contract\/banking\/1.1.0\/Architecture\/Definition\/p4$/,
      );
      await p.goBack();
      await p.getByText("By application", { exact: true }).click();
      await expect(l(".lc h3")).toHaveCount(4);
      await l(".lc select")
        .first()
        .selectOption({ label: "Settlement Processing" });
      await expect(l(".lc h3")).toHaveCount(1);
      await go("ecommerce/p2/orders/api/application/architecture");
      await expect(l(".ex-title h1")).toHaveText("Orders");
      await l(".perspectives").getByText("Contracts", { exact: true }).click();
      await expect(
        l(".lc-summary").filter({ hasText: "Ecommerce Architecture" }).first(),
      ).toBeVisible();
      const modern = l(".lc-summary").filter({ hasText: "Draft" }).first();
      await modern.click();
      await expect(l(".lc")).toHaveCount(1);
      await expect(l(".lc-info")).toContainText("Regional HA");
      await snap("linked-orders");
      await go("ecommerce/p2/orders/api/application/contracts/component:api");
      await expect(
        l(".lc-summary").filter({ hasText: "Database and Reporting" }).first(),
      ).toContainText("Dependency");
      await go("ecommerce/p5/orders/api/blueprint/consumers/next/blueprint");
      await expect(l(".ci-node")).toHaveCount(2);
      await l(".ci-node").first().click();
      await snap("linked-impact");
      await go("ecommerce/p2/billing/api/contract");
      await expect(p).toHaveURL(
        /records\/Contract\/billing\/1.0.0\/Architecture\/Definition\/S1/,
      );
      await expect(l(".cw-node[aria-pressed=true]").first()).toContainText(
        "Billing API",
      );
      await go("records/ArchitectureContract/orders/1.0.0/Overview");
      await expect(p).toHaveURL(/records\/Contract\/orders\/1.0.0\/Overview/);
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
