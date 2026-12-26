const { chromium, expect } = require("@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    const errors = [];
    const p = await browser.newPage({ viewport: { width: 1360, height: 920 } });
    p.setDefaultTimeout(4300);
    p.on("pageerror", (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    p.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    const L = (s) => p.locator(s);
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).click();
    const tab = (name) => L(".dx-tabs a").filter({ hasText: name }).click();
    const capture = async (name) => {
      await p.mouse.move(2, 2);
      if (process.env.CAPTURE)
        await p.screenshot({ path: "/reviews/" + name + ".png" });
    };
    const stats = (txt) => expect(L(".dx-stats")).toContainText(txt);
    const goto = (path) =>
      p.goto((process.env.BASE_URL || "http://web") + "/#" + path);
    const result = await (await p.request.post((process.env.BASE_URL || "http://web") + "/api/data-explorer/search", {
      data: {scope:{type:"catalog"}, entities:{}, hasRelationship:[]}
    })).json();
    for (const [verb,match,field] of [
      ["INCLUDES",e=>e.from.endsWith("#p3") && e.to.startsWith("Contract/"),"states[].includes"],
      ["DERIVED_FROM",e=>e.from.endsWith("#p3"),"states[].basedOn"],
      ["CONSUMES",e=>e.properties?.scope && e.to.includes("/order-created/"),"states[].direct"],
      ["CONNECTS_TO",e=>e.properties?.connectivityOrigin==="derived","Derived from specification.states[].bindings"],
    ]) {
      const edge = result.edges.find(e=>e.relationship===verb && match(e));
      expect(edge).toBeTruthy();
      const key = JSON.stringify([edge.from,edge.relationship,edge.to,edge.properties]);
      await goto("data/records?edge="+encodeURIComponent(key));
      await expect(L(".dx-inspector")).toContainText(field);
    }
    await goto("data/graph");
    await expect(L(".dg-browser")).toContainText("nodes by type");
    await click("Show full graph");
    const names = await L('.dg-expand[aria-label^="Expand neighbors of Private API · Blueprint/private-api/"]').evaluateAll(
      buttons => buttons.map(b => b.getAttribute("aria-label")),
    );
    expect(new Set(names).size).toBe(3);
    await click("By type");
    await p.getByLabel("Find a graph node").fill("Contract/banking/1.0.0");
    await L(".dg-browser button").filter({has:p.getByText("Contract/banking/1.0.0",{exact:true})}).click();
    await expect(p.getByLabel("Neighborhood grouping")).toHaveValue("Agreement");
    await expect(L('.dg-node[data-key="Contract/transaction/1.0.0#S3"]')).toHaveCount(1);
    await expect(L('.dg-node[data-key="Contract/transaction/2.0.0#S3"]')).toHaveCount(0);
    await p.getByLabel("Neighborhood grouping").selectOption("All relationships");
    const neighbors=new Set(["Contract/banking/1.0.0"]);
    const checkHop=async()=>{
      const previous=new Set(neighbors);
      for(const e of result.edges){
        if (["REVISION_OF","DERIVED_FROM"].includes(e.relationship)) continue;
        if(previous.has(e.from)) neighbors.add(e.to);
        if(previous.has(e.to)) neighbors.add(e.from);
      }
      await stats("1 center · "+(neighbors.size-1)+" neighbors");
    };
    await checkHop();
    await click("Fit selection");
    await expect(L(".dg-node[aria-pressed=true]")).toBeInViewport();
    await p.getByLabel("Neighborhood grouping").selectOption("Connectivity");
    await expect(L(".dx-main")).toContainText("No direct connections at this depth");
    await click("Explore all relationships at 2 hops");
    await checkHop();
    await expect(L(".dg-node[aria-pressed=true]")).toHaveAttribute("data-key","Contract/banking/1.0.0");
    const bank = "Contract/banking/2.0.0";
    await goto("data/records?kinds=Contract&q=banking&select="+encodeURIComponent(bank));
    await click("Explore neighborhood");
    const pins=L(".dx-agreement");
    const p3=pins.locator("details").filter({has:p.locator("summary").filter({hasText:/^p3/})});
    await p3.locator("summary").click();
    for(const key of [bank+"#p2","Contract/enterprise-messaging/1.0.0#p1","Contract/transaction/2.0.0#S3"]) {
      await expect(p3).toContainText(key);
      await expect(L('.dg-node[data-key="'+key+'"]')).toHaveCount(1);
    }
    await expect(p3).not.toContainText("Contract/transaction/2.0.0#S2");
    await p3.locator("button").filter({hasText:"Contract/enterprise-messaging/1.0.0#p1"}).click();
    await expect(L(".dg-node[aria-pressed=true]")).toHaveAttribute("data-key","Contract/enterprise-messaging/1.0.0#p1");
    await p.goBack();
    for(const view of ["Schema","Records","Graph"]) {
      await tab(view);
      await expect(L(".dx-chips")).toContainText("banking");
      await expect(L(".dx-chips")).toContainText("Contract");
      await expect(pins).toBeVisible();
    }
    await p.reload();
    await expect(p.getByLabel("Neighborhood grouping")).toHaveValue("Agreement");
    await expect(L(".dg-node[aria-pressed=true]")).toHaveAttribute("data-key",bank);
    await goto("data/records?select=Contract%2Fsettlement-subscription%2F0.1.0");
    await expect(pins).toContainText("Application/settlement#worker");
    await goto("entities/Services");
    await L(".rail a").filter({ hasText: "Data Explorer" }).click();
    await expect(L(".dx-record").first()).toBeVisible();
    await p.getByLabel("Search Data Explorer").fill("network");
    await L(".dx-options button").filter({ hasText: "Networking" }).click();
    await expect(
      L(".dx-record").filter({ hasText: "Elastic Load Balancing" }),
    ).toHaveCount(1);
    await capture("records");
    await L(".dx-record").filter({ hasText: "Elastic Load Balancing" }).click();
    await expect(L(".dx-inspector")).toContainText(
      "Capability · Load Balancing",
    );
    await tab("Graph");
    await stats(
      /[1-9]\d* matches · [1-9]\d* contextual nodes · [1-9]\d* relationships/,
    );
    await expect(L(".dg-node[aria-pressed=true]")).toContainText(
      "Elastic Load Balancing",
    );
    await click("Close inspector");
    await capture("graph");
    await p.getByLabel("Graph context").selectOption("matches");
    await stats(
      /[1-9]\d* matches · 0 contextual nodes · [1-9]\d* relationships/,
    );
    await p.getByLabel("Graph context").selectOption("neighbors");
    await click("Display");
    await p.getByLabel("PROVIDES", { exact: true }).check();
    await click("Apply display");
    await stats(
      /[1-9]\d* matches · 1 contextual node · [1-9]\d* relationships/,
    );
    await click("Show all relationships");
    await click("Filters");
    await click("Add condition");
    await p
      .getByLabel("Relationship", { exact: true })
      .selectOption("IMPLEMENTS");
    await p.getByLabel("Connected kind").selectOption("Capability");
    await click("Apply filters");
    await expect(L(".dx-tabs small")).toHaveText(/[1-9]\d*/);
    await click("Filters");
    await p.getByRole("checkbox", { name: /^Capability\b/ }).check();
    await click("Apply filters");
    await expect(L(".dx-empty")).toContainText("No matching records");
    await click("Trace through Blueprints");
    await stats(/3 matches .*[1-9]\d* paths/);
    await capture("trace");
    await L(
      '.dg-node[data-key="Product/elastic-load-balancing/1.0.0"]',
    ).click();
    await expect(L(".dx-inspector")).toContainText("Outside current results");
    await tab("Schema");
    await expect(L(".ds-view")).toContainText("IMPLEMENTS");
    await capture("schema");
    await L(".ds-wire")
      .filter({ hasText: /IMPLEMENTS/ })
      .first()
      .click();
    await expect(L(".ds-view")).toContainText("Product");
    await tab("Records");
    await expect(L(".dx-record")).toHaveCount(3);
    await p.reload();
    await expect(L(".dx-inspector")).toContainText("Outside current results");
    await tab("Graph");
    await click("Close inspector");
    await goto("data/graph?capability=Networking&kinds=Product");
    await click("Trace paths");
    await click("Private API consumers");
    await L("dialog footer .dx-primary").click();
    await click("Scope");
    await L("dialog select").first().selectOption("platform");
    await p
      .getByRole("combobox", { name: "Ecommerce", exact: true })
      .selectOption("p5");
    await click("Apply scope");
    await stats(/[1-9]\d* paths/);
    await L(
      '.dg-node[data-key="Product/elastic-load-balancing/1.0.0"]',
    ).click();
    await L(".dx-paths summary").click();
    await expect(L(".dx-paths")).toContainText("Private API 1.1.0");
    await expect(L(".dx-paths")).toContainText("Orders API");
    await expect(L(".dx-paths")).toContainText(/banking\/.*p3/i);
    await p.goBack();
    await p.goBack();
    await expect(L(".dx-head")).toContainText("Entire catalog");
    await goto("data/graph?capability=Networking&kinds=Capability");
    await click("Trace paths");
    await L("dialog footer .dx-primary").click();
    await stats(/[1-9]\d* paths/);
    for (const width of [1024, 390]) {
      await p.setViewportSize({ width, height: 844 });
      for (const v of ["Records", "Schema", "Graph"]) {
        await tab(v);
        await L(
          v === "Records"
            ? ".dx-record"
            : v === "Graph"
              ? ".dg-node"
              : ".ds-rule",
        )
          .first()
          .waitFor();
        await capture(v + width);
        expect(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBeTruthy();
      }
    }
    await goto("data/records?kinds=Contract");
    await L(".dx-record").filter({hasText:"Transaction Completed Topic Scaling"}).filter({hasText:"2.0.0"}).click();
    await click("Explore neighborhood");
    await expect(L(".dx-summary")).toBeVisible();
    await expect(L(".dx-inspector")).toBeHidden();
    await expect(L(".dg-node[aria-pressed=true]")).toBeInViewport();
    const zoom = await L(".dg-zoom").innerText();
    await L(".dx-summary").click();
    await expect(L(".dx-inspector")).toBeVisible();
    await L(".dx-inspector").getByLabel("Close inspector").click();
    await expect(L(".dx-summary")).toBeFocused();
    expect(await L(".dg-zoom").innerText()).toBe(zoom);
    await goto("data/records?kinds=Blueprint");
    await L(".dx-record").filter({hasText:"Private API"}).filter({hasText:"0.9.1"}).click();
    await expect(L(".dx-fixed .ex-ins-tabs")).toBeInViewport();
    await expect(L(".dx-inspector summary").first()).toContainText("capabilities");
    await goto("entities/Applications/orders/p3/api/information");
    await p.getByLabel("Jump to information object").selectOption("5");
    await expect(L(".info-mid .mx-info").nth(5)).toBeFocused();
    await expect(L(".info-mid .mx-info").nth(5)).toBeInViewport();
    await p.getByLabel("More perspectives").click();
    await expect(L(".perspectives a").last()).toBeInViewport();
    expect(errors).toEqual([]);
    console.log(
      "Networking records, filters, neighbors, implementation and reverse paths, schema, scope, refresh and responsive navigation passed.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
