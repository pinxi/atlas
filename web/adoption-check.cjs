const { chromium, expect } = require("@playwright/test");
const base = process.env.BASE_URL || "http://web";
(async () => {
  if (process.env.ISOLATED_RECORD_TEST !== "1") return;
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 1380, height: 920 } });
    p.setDefaultTimeout(6000);
    await p.goto(base + "/#entities/Platforms/ecommerce/current/architecture");
    await expect(p.locator(".mx-stage")).toContainText("Returns");
    await p.locator(".rail").getByText("Applications", { exact: true }).click();
    await expect(
      p.locator(".directory-list a").filter({ hasText: "Returns" }),
    ).toContainText("Ecommerce");
    await p.goto(
      base + "/#entities/Applications/orders/current/api/connectivity",
    );
    const read = p.locator(
      '.rg-edge[data-kind="BINDS_TO"][data-from="Application/orders#reporting"][data-to="Application/orders#ledger"]',
    );
    await expect(read).toHaveCount(1);
    await read.click();
    await expect(p.locator(".ex-side pre")).toContainText(
      "Contract/orders-reporting-isolation/1",
    );
    await expect(p.locator(".ex-side pre")).not.toContainText("Capability/read-scaling");
    await p.locator('.rg-node[data-id="Application/orders#reporting"] .mx-card').click();
    await expect(p.locator(".ex-side pre")).toContainText("Capability/read-scaling");
    await p.getByRole("button", { name: "List", exact: true }).click();
    await expect(p
      .locator(".mx-row")
      .filter({ hasText: "Reporting" })
      .filter({ hasText: "Order Ledger" }),
    ).toHaveCount(1);
    await p.goto(base + "/#entities/Applications/orders/current/api/roadmap?view=Changes");
    for (const id of ["orders-reporting-isolation","enterprise-database-rds"]) {
      const release = p.locator(".dr-body article").filter({
        has: p.locator('a[href*="Contracts/' + id + '/1/"]'),
      });
      await expect(release.locator(".dr-line small")).toContainText("Released");
      await expect(release.getByRole("checkbox")).toHaveCount(0);
      await expect(release.locator(".dr-change")).toContainText("Before release");
    }
    await p.goto(
      base +
        "/#data/records?key=Platform%2Fecommerce&select=Platform%2Fecommerce",
    );
    await expect(p.locator(".dx-inspector")).toContainText(
      "Application/returns",
    );
    await p.goto(
      base + "/#entities/Platforms/enterprise-messaging/current/architecture",
    );
    await p.locator(".ex-side").getByText("Effective").click();
    await expect(p.locator(".ex-side pre")).toContainText("partitions: 24");
    console.log(
      "Released membership, read scaling, RDS and partition changes visible across existing views",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
