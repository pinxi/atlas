const { chromium, expect } = require("@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const base = "http://web/";
    let checked = 0;
    for (const id of ["banking","ecommerce","risk","erp"]) {
      const response = await page.request.get(base+"api/entities/Platform/"+id+"/1.0.0/roadmap");
      expect(response.ok()).toBeTruthy();
      for (const row of await response.json()) {
        const url = base+"#entities/Contracts/"+row.contract+"/Architecture/Difference/"+row.to+"/from:"+row.from;
        await page.goto(url+"/review");
        const fields = page.locator(".ca-change[data-field]");
        const paths = Object.keys(row.differences).sort();
        await expect(fields).toHaveCount(paths.length,{timeout:10000});
        const got = await fields.evaluateAll(nodes => nodes.map(n=>[n.dataset.field,n.dataset.contract]));
        expect(got.sort()).toEqual(row.changes.flatMap(part=>part.fields.map(f=>[f,part.contract])).sort());
        if (id==="banking" && row.group!=="Application") {
          await page.goto(url);
          await expect(page.locator(".dr")).toBeVisible();
          await expect(page.locator(".dr-local").filter({hasText:/\b0 differences/})).toHaveCount(0);
          if(row.from==="p2") {
            expect(paths.length).toBe(13);
            expect(row.changes.length).toBe(4);
            await expect(page.locator(".dr")).not.toContainText("Removed");
          }
        }
        const impact = url.replace("/Architecture/Difference/", "/Impact/Definition/");
        await page.goto(impact+"/List");
        const summary = page.locator(".pi .decision-summary");
        await expect(summary).toBeVisible({timeout:10000});
        await expect(summary.locator("[data-field]")).toHaveCount(paths.length);
        expect((await summary.locator("[data-field]").evaluateAll(nodes=>nodes.map(n=>[n.dataset.field,n.dataset.contract]))).sort()).toEqual(got);
        if (row.id==="banking:2.0.0:p2:p3") {
          await summary.locator(":scope > summary").press("Enter");
          await expect(summary.locator("[data-decision]")).toHaveCount(4);
          await summary.locator("[data-decision] > summary").first().press("Enter");
          await expect(summary.locator("[data-field] > summary").first()).toBeVisible();
          await page.goto(impact+"/Graph");
          await expect(page.locator(".pi-map")).toBeVisible();
          await expect(summary.locator("[data-field]")).toHaveCount(13);
        }
        checked++;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(23);
    console.log(checked,"Contract comparisons matched Roadmap field paths and authors");
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
