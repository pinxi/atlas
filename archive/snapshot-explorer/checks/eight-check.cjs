const { chromium, expect } = require("@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 1024, 390]) {
      const errors = [];
      const p = await browser.newPage({ viewport: { width, height: 900 } });
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.url());
      });
      p.setDefaultTimeout(5000);
      const open = async (path) => {
        await p.goto("http://web/#records/Contract/" + path);
        await p.waitForURL("http://web/#entities/Contracts/" + path);
      };
      const view = p.locator(".state-view");
      const pick = view.locator("select");
      const capture = async (name) => {
        expect(
          await view.evaluate(
            (el) =>
              el.scrollWidth <= el.clientWidth + 2 &&
              document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBeTruthy();
        if (process.env.CAPTURE)
          await p.screenshot({ path: "/reviews/" + name + width + ".png" });
      };
      await open("orders/1.0.0/Compare/Definition/S3/S2");
      await expect(view).toContainText("writer");
      await expect(view).toContainText("reader");
      await capture("orders-compare");
      await open("orders/1.1.0/Implementations/Definition/S3");
      await expect(view.locator(".ag-term")).toHaveCount(5);
      const api = view.locator(".ag-term").filter({ hasText: "orders-api" });
      await api.locator("summary").click();
      await expect(api.locator("a")).toHaveAttribute(
        "href",
        /#records\/Blueprint\/private-api\/1.0.0/,
      );
      await pick.selectOption("S5");
      await expect(api.locator("a")).toHaveAttribute(
        "href",
        /#records\/Blueprint\/private-api\/1.1.0/,
      );
      await p.reload();
      await expect(pick).toHaveValue("S5");
      await p.goBack();
      await expect(pick).toHaveValue("S3");
      await open(
        "orders-data-modernization/1.0.0/Implementations/Definition/target",
      );
      await expect(view.locator(".ag-term")).toHaveCount(2);
      await expect(view).toContainText("Application/orders#api");
      await expect(view).toContainText("partial");
      await capture("orders-partial");
      await open(
        "orders-data-modernization/0.9.0/Production/Definition/target",
      );
      await expect(view).toContainText("Current responsibilities");
      await capture("orders-production");
      await open("ecommerce/1.0.0/Implementations/Definition/p3");
      await expect(
        view.locator("a[href*='Workflow/place-order/2.1.0']"),
      ).toHaveCount(1);
      for (const id of ["orders-api", "billing-api", "msk", "orders.created"])
        await expect(view).toContainText(id);
      await capture("ecommerce-implementations");
      await open("banking/1.0.0/Implementations/Definition/p3");
      await expect(view).toContainText("transaction-api-recovery");
      await expect(view).toContainText("settlement-v1");
      await pick.selectOption("p4");
      await expect(view).toContainText("settlement-v2");
      await expect(view).not.toContainText("settlement-v1");
      await open("banking/1.0.0/Compare/Definition/p4/p3");
      await expect(view).toContainText("1 change · p3 → p4");
      await expect(view).toContainText("settlement-v1");
      await expect(view).toContainText("settlement-v2");
      await capture("banking-compare");
      expect(errors).toEqual([]);
      await p.close();
      console.log(
        width,
        "Orders complete and partial, Ecommerce, Banking state journeys passed",
      );
    }
  } finally {
    await browser.close();
  }
})();
