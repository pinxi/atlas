const { chromium, expect } = require("@playwright/test");
const url =
  (process.env.BASE_URL || "http://web") +
  "/#entities/Applications/orders/current/api/roadmap?view=Contracts";

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1380, height: 910 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(10000);
    const body = page.locator(".dr-body");
    const platform = (id) => page.goto((process.env.BASE_URL || "http://web") + "/#entities/Platforms/"+id+"/current/roadmap?view=Contracts");
    const choice = (name) =>
      page.getByRole("checkbox", { name: "Preview " + name, exact: true });
    const view = (tab) =>
      page.locator(".dr-tabs").getByText(tab, { exact: true }).click();
    const ready = () => expect(body).toHaveAttribute("aria-busy", "false");
    await page.goto(url);
    await ready();
    const reporting = body
      .locator("article")
      .filter({ has: choice("Orders Reporting Isolation") });
    await expect(reporting.locator(".dr-line small")).toContainText("Assess");
    await choice("Orders Reporting Isolation").click();
    await ready();
    await choice("Orders Historical Archive").click();
    await ready();
    await choice("Enterprise Database RDS Adoption").click();
    await ready();
    await expect(body.getByRole("status")).toContainText("Compatible");
    await view("Changes");
    await page.reload();
    await ready();
    await expect(body).toContainText("retentionYears");
    await expect(reporting.locator(".dr-change")).toHaveCount(1);
    await expect(reporting.locator(".dr-change")).toContainText("Capability/read-scaling");
    await expect(choice("Orders Reporting Isolation")).toBeChecked();
    await expect(choice("Orders Historical Archive")).toBeChecked();
    await view("Map");
    const provider = body
      .locator("article")
      .filter({ hasText: "Enterprise Database RDS Adoption" });
    await expect(provider.locator(".dr-path")).toContainText("Order Ledger");
    await expect(provider.locator(".dr-path")).toContainText(
      "Managed Relational Database",
    );
    if(!await provider.locator(".dr-scenario").evaluate(el=>el.open))
      await provider.locator("summary").filter({hasText:"Architecture map"}).click();
    await expect(provider.locator(".cg-board")).toContainText("Managed Relational Database");
    await provider
      .getByRole("link", { name: "Enterprise Database RDS Adoption" })
      .click();
    await expect(page.locator(".page-title h1")).toHaveText(
      "Enterprise Database RDS Adoption",
    );
    await page.goBack();
    await ready();
    await expect(choice("Enterprise Database RDS Adoption")).toBeChecked();
    await expect(choice("Orders Reporting Isolation")).toBeChecked();
    await platform("risk");
    await ready();
    await expect(body.getByText("Combined preview")).toHaveCount(0);
    const gpu = choice("Market Risk GPU Simulation"),
      memory = choice("Market Risk High Memory Simulation");
    await gpu.click();
    await ready();
    await memory.click();
    await ready();
    await expect(gpu).not.toBeChecked();
    await expect(memory).toBeChecked();
    await platform("banking");
    await ready();
    await choice("Shared MSK Partition Increase").click();
    await ready();
    await choice("Shared MSK Pattern Upgrade").click();
    await ready();
    await expect(body.getByRole("status")).toContainText("Conflicts found");
    await body.getByText("Clear selection").click();
    await ready();
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 910 });
      for (const tab of ["Contracts", "Changes", "Map"]) {
        await view(tab);
        await expect(body).toContainText("Shared MSK Partition Increase");
        if(tab==="Map") await expect(body.locator(".cg-board .pi-node").first()).toBeVisible();
        expect(
          await body.evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBeLessThanOrEqual(1);
        expect(
          await body
            .locator("article")
            .first()
            .evaluate((el) => el.clientWidth),
        ).toBeGreaterThan(width * 0.45);
      }
      if (process.env.CAPTURE_DECISIONS)
        await page.screenshot({
          path: "test-results/decision-roadmap-" + width + ".png",
        });
    }
    expect(errors).toEqual([]);
    console.log(
      "Production roadmap verified across Orders, Market Risk and Commercial Banking",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
