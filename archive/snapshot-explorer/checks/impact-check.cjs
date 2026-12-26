const { chromium, expect } = require("@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 1024, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 940 } });
      p.setDefaultTimeout(5000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.url());
      });
      const panel = p.locator(".ci-view");
      const nodes = panel.locator(".ci-node");
      const open = (key) =>
        p.goto("http://web/#records/" + key + "/Consumers/Definition");
      await open("Blueprint/private-api/1.1.0");
      await expect(nodes).toHaveCount(2);
      await expect(panel).toContainText("1 application · 0 in production");
      const orders = nodes.filter({ hasText: "Orders AWS Migration" });
      await orders.click();
      const paths = panel.locator(".ci-path");
      await expect(paths).toHaveCount(1);
      await expect(paths).toContainText("S5");
      await expect(paths.locator("a").first()).toHaveAttribute(
        "href",
        /#entities\/Contracts\/orders\/1.1.0\/Architecture\/Definition\/S5\/orders-api/,
      );
      expect(
        await panel.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBeTruthy();
      if (process.env.CAPTURE)
        await p.screenshot({ path: "/reviews/impact" + width + ".png" });
      await orders.click();
      await expect(paths).toHaveCount(0);
      await panel.getByText("List", { exact: true }).click();
      await panel.getByLabel("Usage").selectOption("Production");
      await expect(nodes).toHaveCount(0);
      await panel.getByLabel("Version").selectOption("All versions");
      await panel.getByLabel("Usage").selectOption("Production");
      await expect(nodes.first()).toContainText("Production");
      await open("Product/amazon-ec2/1.0.0");
      await panel.getByLabel("Path").selectOption("Inherited");
      await nodes.first().click();
      await expect(paths.first()).toContainText("Compute");
      await open("Capability/predictive-scaling/1.0.0");
      await expect(panel).toContainText("No matching contract references");
      await open("Capability/auto-scaling/1.0.0");
      await expect(nodes.first()).toBeVisible();
      expect(errors).toEqual([]);
      console.log(
        width,
        "Contract impact graph and list, selectors, state links and capability isolation passed",
      );
      await p.close();
    }
  } finally {
    await browser.close();
  }
})();
