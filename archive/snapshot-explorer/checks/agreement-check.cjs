const { chromium, expect } = require("@playwright/test");
(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 1024, 390]) {
      const errors = [];
      const p = await browser.newPage({ viewport: { width, height: 900 } });
      p.on("pageerror", (e) => {
        errors.push(e.message);
        console.error(e.message);
      });
      p.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.url());
      });
      p.setDefaultTimeout(5000);
      const l = (s) => p.locator(s);
      const tab = (t) =>
        l(".perspectives a").getByText(t, { exact: true }).click();
      const snap = async (name) => {
        await p.mouse.move(0, 0);
        if (process.env.CAPTURE)
          await p.screenshot({ path: "/reviews/" + name + width + ".png" });
        expect(
          await p.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              document.querySelector(".bp-record").scrollWidth <=
                document.querySelector(".bp-record").clientWidth + 1,
          ),
        ).toBeTruthy();
      };
      await p.goto("http://web/#entities/Contracts");
      const directory = "http://web/#entities/Contracts/";
      await expect(p).toHaveURL(directory.slice(0,-1));
      const contracts = await (
        await p.request.get("http://web/api/entities?kind=Contract")
      ).json();
      const hrefs = contracts.filter(e=>!e.lifecycle.supersededBy)
        .map((e) => "#entities/Contracts/" + e.id + "/" + e.version)
        .sort();
      await expect(l(".contract-row > a")).toHaveCount(new Set(contracts.filter(e=>!e.lifecycle.supersededBy).map(e=>e.id)).size);
      for (const toggle of await l(".contract-row button").all()) await toggle.click();
      const rows = l(".contract-revisions a, .contract-row:not(:has(button)) > a");
      await expect(rows).toHaveCount(hrefs.length);
      expect(
        await rows.evaluateAll((items) => items.map((a) => a.hash).sort()),
      ).toEqual(hrefs);
      const record = "http://web/#records/";
      for (const e of contracts) {
        if(e.id==="settlement-subscription")
          expect(e.specification.specifies).toEqual(["Application/settlement#worker"]);
        for(const subject of e.specification.specifies || [])
          expect(subject).toMatch(/^(Application|Platform|Workflow|InformationObject)\/[^/]+$/);
        expect(e.specification.states[0].role).toBe("baseline");
        await p.goto(directory + e.id + "/" + e.version);
        await tab("Agreement");
        await expect(l(".ag-state")).toHaveCount(e.specification.states.length);

        if (e.id !== "orders-data-modernization") {
          await expect(l(".ag-diagram")).toHaveCount(1);
        } else {
          await tab("Architecture");
          await l(".ca-more summary").click();
          await l(".cw-views a")
            .getByText("Blueprints", { exact: true })
            .click();
          await expect(l(".contract-links")).not.toContainText("Private API");
        }
      }
      await p.goto(directory + "orders/1.1.0");
      await tab("Agreement");
      await expect(l(".ag-state")).toHaveCount(5);
      await tab("Impact");
      const pi = l(".pi");
      await expect(pi.locator(".pi-map")).toBeVisible();
      await pi.getByText("Summary", { exact: true }).click();
      await expect(pi.locator(".pi-item")).toHaveCount(12);
      for (const label of [
        "Order Ledger",
        "Generate Order Summary",
        "Order Record",
        "Order Processing",
        "Ecommerce",
      ])
        await expect(pi).toContainText(label);
      await expect(pi).not.toContainText("Billing");
      await snap("plan-impact");
      await pi.getByText("List", { exact: true }).click();
      if (await pi.locator(".pi-filter-toggle").isVisible()) await pi.locator(".pi-filter-toggle").click();
      await pi.getByLabel("Entity type").selectOption("Workflow");
      await expect(pi.locator(".pi-item")).toHaveCount(3);
      await pi.getByText("Graph", { exact: true }).click();
      await expect(
        pi.locator(".pi-node b").filter({ hasText: /^Order Ledger$/ }),
      ).toHaveCount(1);
      await snap("plan-impact-graph");
      await pi
        .locator(".pi-node b")
        .filter({ hasText: /^Generate Order Summary$/ })
        .click();
      await expect(l(".ca-side")).toContainText("REQ-03");
      if (width <= 980) await p.getByLabel("Close inspector").click();
      await pi.getByLabel("Plan", { exact: true }).selectOption("S5");
      await expect(pi.getByLabel("Plan", { exact: true })).toHaveValue("S5");
      await pi.getByLabel("Comparison source").selectOption("S1");
      await tab("Architecture");
      await expect(
        l(".ca-row").filter({ hasText: "Orders API" }),
      ).toContainText("1.1.0");
      await tab("Agreement");
      await tab("Impact");
      await expect(pi.getByLabel("Comparison source")).toHaveValue("S1");
      await expect(pi.getByLabel("Plan", { exact: true })).toHaveValue("S5");
      await tab("Agreement");
      await snap("merged");
      {
        const name = "Dependencies";
        await l(".cw-views a").getByText(name, { exact: true }).click();
        const panel = l(".cr-panel");
        await panel.getByText("Graph", { exact: true }).click();
        {
          await expect(panel.getByLabel("Architecture state")).toHaveValue("S5");
          const node = panel.locator(".dg-node").first();
          await node.click();
          await expect(node).toHaveAttribute("aria-pressed", "true");
          await node.click();
          await expect(node).toHaveAttribute("aria-pressed", "false");
          await snap("dependencies");
        }
        await panel.getByText("List", { exact: true }).click();
        await expect(panel.locator(".edge").first()).toBeVisible();
      }
      await tab("Architecture");
      await l(".ca-more summary").click();
      await l(".cw-views a").getByText("Blueprints", { exact: true }).click();
      await expect(l(".contract-links details")).toHaveCount(5);
      const selected = l(".contract-links details").last();
      await expect(selected).toContainText("Private API · 1.1.0");
      await expect(l(".contract-links details").nth(2)).toContainText(
        "Private API · 1.0.0",
      );
      await selected.locator("summary").click();
      await snap("pins");
      await selected.locator('a[href*="Blueprint/private-api/"]').click();
      await tab("Contracts");
      await expect(l(".contract-links")).toContainText(
        "Orders AWS Migration · 1.1.0",
      );
      await expect(l(".contract-links")).not.toContainText(
        "Orders AWS Migration · 1.0.0",
      );
      await l('.contract-links a[href$="/orders/1.1.0"]').click();
      await tab("Agreement");
      await l(".ag-diagram").click();
      await expect(p).toHaveURL(/Contracts\/orders\/1.1.0\/Architecture\/Difference\//);
      await tab("Agreement");
      await l(".ag-graph").last().click();
      await expect(l(".dg-node").first()).toBeVisible();
      expect(
        JSON.parse(
          new URL(p.url().split("#")[1], "http://web").searchParams.get(
            "scope",
          ),
        ),
      ).toEqual({
        type: "contract",
        contract: "Contract/orders/1.1.0",
        states: ["S5"],
      });
      for (const [url, name] of [
        [
          "ecommerce/p3/orders/api/application",
          "Orders AWS Migration",
        ],
        [
          "banking/p3/transaction/publisher/platform",
          "Commercial Banking Modernization and Recovery",
        ],
      ]) {
        await p.goto("http://web/#" + url);
        if (url.endsWith("/platform")) {
          await tab("Roadmap");
          await l(".rm>header").getByText("Contracts", {exact:true}).click();
        } else await tab("Roadmap");
        await expect(l(".rm")).toContainText(name);
      }
      await p.goto(record + "Application/orders/1.1.0/Contracts");
      await expect(l(".contract-links")).toContainText("Orders AWS Migration");
      await expect(l(".contract-links")).not.toContainText("Database and Reporting");
      await p.goto(directory + "orders-data-modernization/1.0.0");
      await expect(l(".page-title")).toContainText("Superseded");
      await l('.trail a[href="#entities/Contracts"]').click();
      await p.getByRole("searchbox").fill("Orders Data");
      await expect(l(".contract-row")).toHaveCount(0);
      await p.goto(directory + "orders-data-modernization/1.0.0/Agreement");
      await expect(l(".ag-map")).toHaveCount(5);
      await expect(l(".ag-map").nth(3)).toContainText(/writer.*reader/i);
      await expect(l(".ag-map").first()).toContainText("Regional HA");
      await snap("agreement");
      await l(".ag-state > a:not(.ag-graph)").last().click();
      await expect(l(".perspectives a")).toHaveCount(3);
      await expect(l(".ca-row")).toContainText([/Order Ledger/, /Reporting/]);
      await l(".ca-toolbar").getByText("Diagram").click();
      await expect(l(".ct-node").filter({ hasText: "Reporting" })).toHaveCount(
        1,
      );
      await expect(l(".ca")).toContainText("5432");
      await snap("contract-topology");
      await tab("Agreement");
      const preview = (title) =>
        l(".agreement-preview>details>summary").filter({ hasText: title });
      await preview("Acceptance").click();
      await expect(l(".ag-requirement")).toHaveCount(5);
      await expect(l(".ag-requirement details")).toHaveCount(7);
      await l(".bp-record select").first().selectOption("M04");
      await expect(l(".ag-requirement")).toHaveCount(2);
      for (const value of ["AC-04", "TEST-03", "ER-03", "AP-04"])
        await expect(l(".ag-requirement").first()).toContainText(value);
      await snap("traceability");
      await p.goto(directory + "orders/1.0.0/Traceability");
      const state = p.getByLabel("Acceptance state");
      await expect(state).toHaveValue("S3");
      await expect(l(".ag-requirement").first()).toContainText("Passed · DEMO-orders-");
      await state.selectOption("S4");
      await expect(l(".ag-requirement").first()).toContainText("Awaiting evidence");
      await expect(l(".ag-requirement").first()).not.toContainText("Passed · DEMO-orders-");
      await tab("Agreement");
      await p.goto(directory + "orders-data-modernization/1.0.0/YAML");
      await p.reload();
      for (const value of [
        "kind: Contract",
        "acceptanceCriteria:",
        "evidenceRequirements:",
        process.env.ISOLATED_RECORD_TEST
          ? "reference: TEST-ONLY"
          : "approvals:",
      ])
        await expect(l(".bp-record pre")).toContainText(value);
      await snap("yaml");
      await tab("Agreement");
      await preview("Governance").click();
      await expect(l(".bp-record")).toContainText("Required sign-offs");
      await expect(l(".bp-record")).toContainText("Evidence · 0");
      await tab("Agreement");
      await l(".cw-views a")
        .getByText("Specification", { exact: true })
        .click();
      await expect(p.getByText("Edit draft", { exact: true })).toHaveCount(0);
      await p.goto(directory + "banking-msk/2.0.0/Specification");
      await p.getByText("Edit draft", { exact: true }).click();
      await p.getByText("Validate and preview", { exact: true }).click();
      await expect(p.getByText("Save draft", { exact: true })).toBeVisible();
      expect(errors).toEqual([]);
      await p.close();
      console.log(
        width,
        "Orders contract, snapshot, transition, acceptance trace, YAML, external governance and validation passed",
      );
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
