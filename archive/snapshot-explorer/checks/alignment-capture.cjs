// Run inside the isolated Playwright service with /reviews mounted.
const { chromium, expect } = require("@playwright/test");
(async () => {
 const browser=await chromium.launch();
 try {
  for (const width of [1440,1024,390]) {
   const page=await browser.newPage({viewport:{width,height:960}});
   for(const [name,path,selector] of [
     ["decisions","Contracts/banking/2.0.0/Architecture/Difference/p3/from:p2",".dr-local"],
     ["impact","Contracts/banking-msk/2.0.0/Impact/Definition/target/from:p3/Graph",".pi-node"],
     ["production","Contracts/banking/2.0.0/Production/Definition/p2",".provider-prerequisites"],
     ["logical","Platforms/banking/p2/architecture",".mx-tools:visible"],
   ]) {
    await page.goto("http://web/#entities/"+path);
    await expect(page.locator(selector).first()).toBeVisible({timeout:15000});
    await page.screenshot({path:"/reviews/"+name+"-"+width+".png"});
   }
   await page.close();
  }
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
