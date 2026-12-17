const { chromium, expect } = require("@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 1024, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 970 } });
      p.setDefaultTimeout(4000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      const open = (path) => p.goto("http://web/#records/Contract/" + path);
      const target = p.locator(".tg");
      const toggle = (name) =>
        target.locator(".tg-toggle").filter({ hasText: name }).first().click();
      const details = target.locator(".tg-details");
      await open("orders/1.1.0/Architecture/Definition/S1//bindings");
      const source = p.getByLabel("Comparison source"),
        plan = p.getByLabel("Plan", { exact: true });
      const row = (text) => p.locator(".ca-row").filter({ hasText: text });
      const mode = (text) =>
        p.locator(".ca-toolbar a").filter({ hasText: text }).click();
      const capture = async (name) => {
        expect(
          await p
            .locator(".ca")
            .evaluate(
              (el) =>
                el.scrollWidth <= el.clientWidth + 1 &&
                document.documentElement.scrollWidth <= innerWidth,
            ),
        ).toBeTruthy();
        if (process.env.CAPTURE)
          await p.screenshot({ path: "/reviews/" + name + width + ".png" });
      };
      await expect(source).toHaveValue("production");
      await expect(source.locator("option:checked")).toContainText(
        "Hybrid · S2",
      );
      await expect(plan).toHaveValue("S3");
      await expect(p.locator(".ca-row")).toHaveCount(5);
      await expect(row("Order Ledger")).toContainText(/Oracle.*Aurora/);
      await expect(row("Orders API")).toContainText("Affected");
      await capture("comparison");
      await row("Reporting").click();
      const side = p.locator(".ca-side");
      await expect(side).toContainText(/writer.*reader/);
      await expect(side).toContainText("M04");
      await capture("reporting");
      if (width <= 980) await p.getByLabel("Close inspector").click();
      await mode("Diagram");
      const node = p.locator(".ct-node").filter({ hasText: "Reporting" });
      await expect(node).toHaveAttribute("aria-pressed", "true");
      await expect(p.locator(".ca")).toContainText("5432");
      await capture("diagram");
      await node.click();
      if (width <= 980) await p.getByLabel("Close inspector").click();
      await mode("Review changes");
      const review = p.locator(".ca-review");
      await expect(review).toContainText("Generate Order Summary");
      await expect(review).toContainText("Connectivity · 3");
      await capture("review");
      await source.selectOption("S1");
      await p.reload();
      await expect(source).toHaveValue("S1");
      await expect(plan).toHaveValue("S3");
      await p.goBack();
      await expect(source).toHaveValue("production");
      await plan.selectOption("S5");
      await mode("Comparison");
      await expect(row("Orders API")).toContainText("v1.1.0");
      await p.getByText("Changed only").click();
      await expect(row("Storefront")).toHaveCount(0);
      await open("orders-data-modernization/1.0.0");
      await p.locator(".perspectives a").getByText("Agreement").click();
      await p.locator(".target-open").click();
      await expect(review).toContainText("Order Ledger");
      await review.getByText(/M04/).first().click();
      await expect(p.locator(".ag-requirement").first()).toContainText(
        "REQ-03",
      );
      await open("orders/1.0.0/Target/Definition/S3/S2");
      await expect(target).toContainText("Storefront");
      await target.getByText("Changed only").click();
      await expect(target).not.toContainText("Storefront");
      await toggle("Orders API");
      await expect(details).toContainText("5432");
      await open("banking/1.0.0/Target/Definition/p4/p3/changed");
      await expect(target.locator(".tg-toggle")).toHaveCount(1);
      await target.locator(".tg-toggle").click();
      await expect(details).toContainText("settlement-v2");
      await expect(details).toContainText("settlement-v1");
      expect(errors).toEqual([]);
      console.log(width, "target checks passed");
      await p.close();
    }
  } finally {
    await browser.close();
  }
})();
