const { chromium, expect } = require("@playwright/test");

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 1024, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 960 } });
      const errors = [];
      p.on("pageerror", e=>errors.push(e.message));
      p.on("response", r=>{ if (r.status() >= 400) errors.push(r.url()); });
      p.setDefaultTimeout(5000);
      await p.goto("http://web/#entities/Blueprints");
      const directory = p.locator(".bp-directory");
      const filter = key=>p.getByLabel("Filter by " + key);
      const link = id=>directory.locator('a[href^="#entities/Blueprints/'+id+'/"]');
      const variant = p.getByLabel("Variant",{exact:true});
      await expect(link("read-scaled")).toHaveCount(0);
      await expect(link("private-api")).toHaveCount(1);
      await expect(link("managed-cache")).toBeVisible();
      await expect(directory).not.toContainText("POSING");
      await expect(directory).not.toContainText("Other");
      expect(await directory.evaluate(d=>d.scrollWidth<=d.clientWidth+1)).toBeTruthy();
      await filter("bucket").selectOption("Databases");
      await filter("capability").selectOption("Relational Database");
      await expect(link("enterprise-oracle")).toBeVisible();
      await expect(link("on-premises-postgresql")).toBeVisible();
      await filter("provider").selectOption("AWS");
      await expect(link("enterprise-oracle")).toHaveCount(0);
      await expect(link("rds-postgresql")).toBeVisible();
      const fold = p.getByLabel("Aurora PostgreSQL variants",{exact:true});
      await fold.click();
      await expect(link("regional-ha")).toHaveCount(0);
      await fold.click();
      await link("regional-ha").click();
      await expect(p.getByLabel("Blueprint version")).toHaveValue("1.1.2");
      await expect(variant.locator("option")).toHaveText(["Aurora PostgreSQL","Regional HA","Regional HA with Recovery"]);
      await variant.selectOption("aurora-postgresql");
      await expect(p.locator("h1")).toHaveText("Aurora PostgreSQL");
      await expect(p.locator(".ex-title")).toContainText("Abstract");
      await p.goBack();
      await p.goBack();
      await expect(filter("provider")).toHaveValue("AWS");
      await filter("provider").selectOption("");
      await filter("hosting").selectOption("On-premises");
      await link("enterprise-oracle").click();
      await expect(p.locator("h1")).toHaveText("Enterprise Oracle");
      await expect(variant).toBeHidden();
      await p.goBack();
      await directory.getByText("Clear",{exact:true}).click();
      await link("managed-msk").click();
      await p.getByLabel("Blueprint version").selectOption("2.0.0");
      await expect(p.locator("h1")).toHaveText("Managed Kafka cluster");
      await expect(p.locator(".oc-main")).toContainText("Amazon MSK");
      if (width === 1440) {
        await p.locator(".perspectives").getByText("Overview").click();
        await p.locator(".ex-ins-tabs").getByText("Relationships").click();
        await expect(p.locator(".ex-side")).toContainText("Includes · Amazon MSK");
      }
      expect(errors).toEqual([]);
      await p.close();
      console.log(width, "Blueprint catalog, versions and inheritance passed");
    }
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });