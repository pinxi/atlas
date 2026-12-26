const { chromium, expect } = require("@playwright/test");
const base = (process.env.BASE_URL || "http://web") + "/#entities/";
async function check(browser, width) {
  const p = await browser.newPage({viewport:{ width, height:960 }});
  const errors=[];
  p.setDefaultTimeout(6000);
  p.on("pageerror",e=>errors.push(e.message));
  p.on("response",r=>{if(r.status()>=400) errors.push(r.url())});
  const l = s=>p.locator(s);
  const go = path=>p.goto(base+path);
  await go("Platforms/banking/p2/architecture");
  const layer = name => l(".mx-tools").getByRole("button",{name,exact:true});
  const network = l(".mx-rel:visible").filter({hasText:/Connects to/i});
  if(width===1440){
    for(const [path,endpoint] of [["ecommerce/p3","billing-api.endpoint"],["risk/p2","store.bucket"],["erp/p2","bucket"]]){
      await go("Platforms/"+path+"/architecture");
      await expect(l(".mx-bindings")).toContainText(endpoint);
      await expect(network).toHaveCount(0);
      await layer("Information flows").click();
      await expect(l(".mx-bindings")).toContainText(endpoint);
      await layer("Bindings").click();
      await expect(l(".mx-bindings")).toHaveCount(0);
      await layer("Connectivity").click();
      await expect(network.first()).toBeVisible();
      await layer("Connectivity").click();
      await expect(network).toHaveCount(0);
    }
    await go("Platforms/banking/p2/architecture");
  }
  await expect(layer("Shared resources")).toHaveAttribute("aria-pressed","true");
  await expect(network).toHaveCount(0);
  await layer("Connectivity").click();
  await expect(network.first()).toBeVisible();
  await layer("Bindings").click();
  await expect(l(".mx-rel:visible").filter({hasText:/Binds to/i})).toHaveCount(0);
  await layer("Connectivity").click();
  await expect(network).toHaveCount(0);
  await go("Applications/transaction/p2/api/architecture");
  const req=l(".mx-requirements");
  await expect(req).toContainText("Transaction API");
  await expect(req).toContainText("Event Publisher");
  await layer("Information flows").click();
  await expect(req).toContainText("Transaction Ledger");
  await layer("Requirements").click();
  await expect(req).toHaveCount(0);
  await go("Contracts/banking/2.0.0/Production/Definition/p2");
  const prerequisites = l(".provider-prerequisites");
  await expect(prerequisites).toContainText("No current selection");
  await expect(prerequisites.locator("a")).toHaveCount(2);
  await prerequisites.locator('a[href*="enterprise-messaging"]').click();
  await expect(p).toHaveURL(/enterprise-messaging\/1.0.0\/Production\/Definition\/p1/);
  await expect(l(".desk h1")).toHaveText("Managed Event Streaming Baseline");
  await p.goBack();
  await expect(prerequisites).toBeVisible();
  const pin="banking:2.0.0:p2:p3";
  await go("Platforms/banking/p2/roadmap?view=Changes&selected="+pin);
  const card = l('article[data-scenario="'+pin+'"]');
  await expect(card).toContainText("Transaction Processing");
  await l(".rm>header").getByText("Map",{exact:true}).click();
  for(const lens of ["All changes","Functional","Bindings","Connectivity"]){
    await l(".ag-lenses").getByText(lens,{exact:true}).click();
    await expect(l(".pp-transport")).toContainText("Transaction Completed");
    await expect(l(".pp-transport")).toContainText("Settlement Worker");
    if(lens==="Bindings")await expect(l(".pp-broker")).toContainText("Transactions Topic");
    if(lens==="Connectivity"){
      await expect(l(".pp-broker")).toContainText("Managed Event Streaming");
      const edge=l(".pp-broker button").filter({hasText:"Settlement Worker"});
      await edge.click();
      await expect(l(".rm-side")).toContainText("Contract/enterprise-messaging/1.0.0#p1");
      if(width<=980)await p.getByLabel("Close inspector").click();
      else await edge.click();
    }
  }
  await p.reload();
  await expect(l(".ag-lenses [aria-pressed=true]")).toHaveText("Connectivity");
  await go("Contracts/banking/2.0.0/Architecture/Difference/p3/from:p2/map");
  await l(".am-pair > summary").click();
  const providers=l(".provider-checks");
  await providers.locator("summary").click();
  await expect(providers).toContainText("No current selection");
  await providers.locator("select").selectOption("Contract/enterprise-messaging/1.0.0#p1");
  await expect(providers).toContainText("Proposed · Compatible");
  await providers.locator("summary").click();
  await l(".am-pair > summary").click();
  const event=l(".am-edge").filter({hasText:"Transaction Completed"});
  await event.click();
  await expect(l(".ca-side")).toContainText("Transactions Topic");
  await l(".ca-side").getByText(/Explore impact/).click();
  await expect(l(".pi-map")).toContainText("Settlement Worker");
  await p.goBack();
  await expect(event).toHaveAttribute("aria-pressed","true");
  await go("Contracts/banking/2.0.0/Implementations/Definition/p3");
  await l('a[href*="enterprise-messaging/1.0.0/Implementations/Definition/p1"]').first().click();
  await expect(l(".desk h1")).toHaveText("Managed Event Streaming Baseline");
  await p.goBack();
  await expect(l(".ag-term")).toHaveCount(14);
  const row = encodeURIComponent("Application/transaction#publisher");
  await go("Contracts/banking/2.0.0/Architecture/Difference/p3/from:p2/comparison/"+row+"/all");
  const toggle = p.getByLabel("Toggle inspector");
  if (await toggle.getAttribute("aria-expanded")==="false") await toggle.click();
  const inspector = l(".ca-side");
  await inspector.getByRole("button",{name:"Effective",exact:true}).click();
  for (const fact of ["publishEvents:", "output: events", "operation: publish", "output: reader",
    "Contract/banking/2.0.0#p2", "Contract/transaction/2.0.0#S2"]) await expect(inspector).toContainText(fact);
  await inspector.getByRole("button",{name:"Definition",exact:true}).click();
  await expect(inspector).toContainText("specifies:");
  await expect(inspector).not.toContainText("responsibility:");
  await p.goBack();
  await expect(inspector).toContainText("publishEvents:");
  expect(errors).toEqual([]);
  await p.close();
  console.log(width,"Banking provider, map and impact passed");
}
// Run separately from the route suite, which needs the original production pins.
async function providerBaselines() {
  const api = "http://web/api/entities/Contract/";
  async function preview(key, state) {
    const response = await fetch(api+key+"/production?state="+state);
    expect(response.status).toBe(200);
    return response.json();
  }
  const bank = "banking/2.0.0";
  const blocked = await preview(bank,"p2");
  expect(blocked.issues.join(" ")).toContain("unresolved production endpoint");
  for (const id of ["enterprise-integration","enterprise-messaging"]) {
    const key = id+"/1.0.0";
    const record = await (await fetch(api+key)).json();
    const p = await preview(key,"p1");
    expect(p.issues).toEqual([]);
    const saved = await fetch(api+key+"/production",{
      method:"PUT", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({expected:record.audit.sequence,state:"p1",sequence:p.sequence,previous:p.previous}),
    });
    expect(saved.status).toBe(200);
  }
  const resolved = await preview(bank,"p2");
  expect(resolved.issues).toEqual([]);
  expect(resolved.providerComparisons.map(c=>c.status)).toEqual(["Aligned","Aligned"]);
  expect(resolved.active.some(row=>row.contract==="Contract/"+bank)).toBe(false);
  expect((await preview(bank,"p3")).issues.join(" ")).toContain("accept");
  console.log("Banking provider baselines resolve P2 without promoting Banking or bypassing P3 acceptance");
}
(async()=>{
  const browser=await chromium.launch();
  try {for(const width of [1440,1024,390])await check(browser,width)}
  finally{await browser.close()}
  if(process.env.ISOLATED_PROVIDER_TEST==="1") await providerBaselines();
})().catch(e=>{console.error(e);process.exitCode=1});
