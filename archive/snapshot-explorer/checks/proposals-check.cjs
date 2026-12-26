const { chromium, expect } = require("@playwright/test");
const base = (process.env.BASE_URL || "http://web") + "/#entities/";
const cases = [
  ["ecommerce/p3", "orders-rds", "S3", "PostgreSQL Multi-AZ Cluster"],
  ["banking/p3", "banking-gateway", "p3", "Private REST API"],
  ["risk/p2", "risk-batch", "S2", "Memory-optimized Batch Job"],
  ["erp/p2", "erp-fargate", "S2", "Private Fargate Service"],
];

async function compareDatabase(browser, width) {
  const p = await browser.newPage({viewport:{width,height:960}});
  p.setDefaultTimeout(5000);
  const errors = [];
  p.on("pageerror",e=>errors.push(e.message));
  p.on("response",r=>{if(r.status()>=400) errors.push(r.url())});
  const root = base + "Contracts/orders-database/0.1.0/";
  const source = p.getByLabel("Comparison source");
  const plan = p.getByLabel("Plan", {exact:true});
  const row = name => p.locator(".ca-row").filter({hasText:name});
  const tab = name => p.locator(".perspectives").getByText(name,{exact:true}).first().click();
  const side = p.locator(".ca-side");
  const dismiss = async () => {
    if (width<=980) await p.getByLabel("Close inspector").click();
  };
  await p.goto(root+"Architecture");
  await expect(plan).toHaveValue("aurora");
  const pin = p.locator('.ca-notice a[href*="/orders/"][href$="/Implementations/Definition/S2"]');
  await pin.click();
  await expect(p.locator(".ag-term").first()).toBeVisible();
  await p.goBack();
  for(const [id,pattern] of [["aurora","Managed Aurora"],["rds","Managed RDS"]]) {
    await plan.selectOption(id);
    await expect(source).toHaveValue("S2");
    await expect(row("Order Ledger")).toContainText("Oracle");
    await expect(row("Order Ledger")).toContainText(pattern);
    await row("Order Ledger").click();
    await expect(side.locator('a[href*="Blueprint/managed-'+id+'/"]').first()).toContainText(pattern);
    await dismiss();
    await row("Reporting").click();
    await expect(side).toContainText(/writer.*reader/);
    await dismiss();
    await tab("Impact");
    await expect(p.locator(".pi")).toContainText("Order Ledger");
    await expect(plan).toHaveValue(id);
    await expect(source).toHaveValue("S2");
    await p.reload();
    await expect(plan).toHaveValue(id);
    await p.goBack();
    await expect(row("Order Ledger")).toContainText(pattern);
    await expect(source).toHaveValue("S2");
    await tab("Agreement");
    await p.locator(".agreement-preview>details>summary").filter({hasText:"Acceptance"}).click();
    await expect(p.getByLabel("Acceptance state")).toHaveValue(id);
    await p.goBack();
    await expect(plan).toHaveValue(id);
  }
  expect(errors).toEqual([]);
  await p.close();
  console.log(width,"Orders S2 → Aurora / RDS choices, impact and acceptance passed");
}

(async () => {
  const browser = await chromium.launch();
  try {
    for(const width of [1440,1024,390]) await compareDatabase(browser,width);
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    for (const [platform, id, from, pattern] of cases) {
      await page.goto(base + "Platforms/" + platform + "/roadmap");
      await page.locator(".rm>header").getByText("Changes", {exact:true}).click();
      const key = [id, "1.0.0", from, "target"].join(":");
      const card = page.locator('article[data-scenario="' + key + '"]');
      if (await card.getAttribute("data-selected") !== "true")
        await card.locator(".rm-head .rm-toggle").click();
      await card.getByRole("link", {name:"Impact", exact:true}).click();
      await expect(page).toHaveURL(base + "Contracts/" + id + "/1.0.0/Impact/Definition/target/from:" + from);
      await expect(page.locator(".pi-map")).toContainText(pattern);
      await expect(page.getByLabel("Scenario", {exact:true})).toHaveValue(key);
      await page.locator(".perspectives").getByText("Architecture", {exact:true}).first().click();
      await expect(page.getByLabel("Comparison source")).toHaveValue(from);
      await expect(page.getByLabel("Plan", {exact:true})).toHaveValue("target");
      await page.goBack();
      await expect(page.locator(".pi-map")).toContainText(pattern);
      await page.goBack();
      await expect(card).toHaveAttribute("data-selected","true");
      console.log(platform, pattern, "draft comparison passed");
    }
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
})();
