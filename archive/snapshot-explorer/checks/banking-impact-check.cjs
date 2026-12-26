const { chromium, expect } = require("@playwright/test");

const root = "http://web/#entities/Contracts/";
const scenarios = {
  ledger: ["transaction", "S2", "S3"],
  partitions: ["banking-msk", "p3", "target"],
  group: ["banking", "p3", "p4"],
};

async function check(browser, width, scenario) {
  const page = await browser.newPage({ viewport: { width, height: 950 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  const panel = page.locator(".pi");
  const map = panel.locator(".pi-map");
  const node = (name) =>
    panel.locator(".pi-node").filter({
      has: page.locator("b").filter({ hasText: new RegExp("^" + name + "$") }),
    });
  const role = async (name, value) => {
    await expect(node(name)).toBeVisible();
    await expect(node(name)).toHaveAttribute("data-role", value);
  };
  const inspector = page.locator(".ca-side");
  const downstream = panel.getByRole("checkbox", {
    name: /Potential downstream/i,
  });
  const supporting = panel.getByRole("checkbox", {
    name: /Supporting dependencies/i,
  });

  const [contract, from, to] = scenarios[scenario];
  const path = contract + "/2.0.0/Impact/Definition/" + to + "/from:" + from;
  await page.goto(
    "http://web/#banking/p3/transaction/publisher/platform/roadmap?view=Changes",
  );
  if (scenario === "ledger") {
    await page
      .locator(".rm-node strong")
      .filter({ hasText: /^Transaction Processing$/ })
      .click();
    await page.locator(".rm-side").getByText("Open defining Contract").click();
  } else {
    const card = page.locator(
      'article[data-scenario="' +
        [contract, "2.0.0", from, to].join(":") +
        '"]',
    );
    await card.locator(".rm-head .rm-toggle").click();
    await card.locator(".rm-actions a").last().click();
  }
  await expect(page).toHaveURL(root + path);
  await expect(map).toBeVisible();
  if (await inspector.isVisible())
    await page.getByLabel("Close inspector").click();
  await expect(inspector).not.toBeVisible();
  const filters = panel.locator(".pi-filter-toggle");
  if (await filters.isVisible()) await filters.click();
  await expect(downstream).toBeChecked();
  await expect(supporting).not.toBeChecked();
  await expect(
    panel.getByRole("checkbox", { name: /Business rollups/i }),
  ).not.toBeChecked();
  const boundary = (name) =>
    panel.locator(".pi-boundary").filter({ hasText: name });
  await expect(boundary("Settlement Processing").first()).toBeVisible();
  await expect(node("Shared Cache")).toHaveCount(0);

  // The graph itself must answer what changed, even with its inspector closed.
  if (scenario === "ledger") {
    await role("Transaction Ledger", "Changed");
    await expect(map).toContainText(/PostgreSQL.*Regional HA/s);
    await role("Transaction Record", "Direct");
    await role("Transaction API", "Direct");
    await role("Event Publisher", "Direct");
    await role("Transaction Completed", "Potential");
    await role("Settlement Worker", "Potential");
    await role("Settlement Position", "Potential");
  } else if (scenario === "partitions") {
    await role("Transactions Topic", "Changed");
    await expect(node("Transaction Completed")).toHaveCount(0);
    await expect(map).toContainText(/partitions/i);
    await expect(map).toContainText(/12.*24/s);
    await role("Event Publisher", "Direct");
    await role("Settlement Worker", "Direct");
  } else {
    await role("Settlement Worker", "Changed");
    await expect(map).toContainText(/settlement-v1.*settlement-v2/s);
    await role("Settlement Position", "Potential");
    await expect(node("Event Publisher")).toHaveCount(0);
    await expect(boundary("Transaction Processing")).toHaveCount(0);
  }
  if (scenario !== "group")
    await expect(boundary("Transaction Processing").first()).toBeVisible();
  if (scenario !== "partitions") await expect(node("Transactions Topic")).toHaveCount(0);
  if (process.env.CAPTURE)
    await page.screenshot({
      path: "/reviews/impact-" + scenario + "-" + width + ".png",
    });

  {
    const total = await map.locator(".pm-totals").innerText();
    await supporting.click();
    await role("Transactions Topic", scenario === "partitions" ? "Changed" : "Supporting");
    await expect(map.locator(".pm-totals")).toHaveText(total);
    if (scenario === "group")
      await expect(node("Event Publisher")).toHaveCount(0);
    await supporting.click();
    if (scenario !== "partitions") await expect(node("Transactions Topic")).toHaveCount(0);
  }
  if (scenario === "ledger") {
    await downstream.click();
    await expect(downstream).not.toBeChecked();
    await expect(node("Settlement Worker")).toHaveCount(0);
    await role("Event Publisher", "Direct");
    await downstream.click();
    await expect(downstream).toBeChecked();
    const source = panel.getByLabel("Source of change", { exact: true });
    await source.selectOption("1");
    await expect(source).toHaveValue("1");
    await role("Transaction Ledger", "Changed");
    await expect(map).not.toContainText("PostgreSQL");
    await source.selectOption("");
    await expect(map).toContainText("PostgreSQL");
  }

  const focus = node(
    scenario === "partitions" ? "Transactions Topic" : "Settlement Worker",
  );
  await focus.click();
  await expect(focus).toHaveAttribute("aria-pressed", "true");
  await expect(inspector).toBeVisible();
  const evidence =
    scenario === "ledger"
      ? [
          "Transaction Ledger",
          "Event Publisher",
          "Transaction Completed",
          "Transactions Topic",
          "settlement-v1",
        ]
      : scenario === "partitions"
        ? [/partitions/i, /12.*24/s]
        : ["settlement-v1", "settlement-v2"];
  for (const text of evidence) await expect(inspector).toContainText(text);
  if (width <= 980) await page.getByLabel("Close inspector").click();
  else {
    await focus.click();
    await expect(focus).toHaveAttribute("aria-pressed", "false");
  }
  await panel.getByText("List", { exact: true }).click();
  await expect(
    panel.locator(".pi-item b").filter({ hasText: /^Settlement Processing$/ }),
  ).toHaveCount(1);
  if (scenario === "ledger") {
    await expect(panel.locator('.pi-item[data-class="Direct"]').filter({
      has: page.getByText("Transaction API", { exact: true }),
    })).toHaveCount(1);
    await expect(
      panel.locator(".pi-item b").filter({ hasText: /^Transaction API$/ }),
    ).toHaveCount(1);
  }
  expect(errors).toEqual([]);
  await page.close();
  console.log(width, "Banking impact passed", scenario);
}

async function navigation(browser, width) {
  const p = await browser.newPage({ viewport: { width, height: 890 } });
  p.setDefaultTimeout(5500);
  const l = (s) => p.locator(s);
  const tab = (name) =>
    l(".rm>header").getByRole("button", { name, exact: true }).click();
  const snap = async (name) => {
    expect(
      await l(".ex-canvas")
        .first()
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 2),
    ).toBeTruthy();
    if (process.env.CAPTURE)
      await p.screenshot({
        path: "/reviews/roadmap-" + name + "-" + width + ".png",
      });
  };
  await p.goto("http://web/#banking/p3/transaction/publisher/platform/roadmap?view=Changes");
  await expect(l(".rm article")).toHaveCount(5);
  await expect(l('.rm article[data-scenario^="settlement-subscription:"]')).toHaveCount(1);
  await snap("changes");
  const app = p.getByLabel("Filter applications");
  await app.selectOption({ label: "Operations Portal" });
  await expect(l(".rm")).toContainText("No changes");
  await app.selectOption({ label: "Transaction Processing" });
  await expect(l(".rm article")).toHaveCount(2);
  await app.selectOption("");
  await p.getByLabel("Search roadmap").fill("12 → 24");
  await p.getByLabel("Filter contract status").selectOption("Draft");
  await expect(l(".rm article")).toHaveCount(1);
  await tab("Map");
  await expect(l(".rm-picker option")).toHaveCount(1);
  await tab("Contracts");
  await expect(l(".lc-summary")).toHaveCount(1);
  await l(".lc-summary").click();
  const scroll = () => l(".rm").evaluate((el) => el.parentElement.scrollTop);
  await l(".lc-info a")
    .first()
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await p.waitForFunction(
    () =>
      document.querySelector(".rm").parentElement.scrollTop ===
      (history.state?.roadScroll || 0),
  );
  const previous = await scroll();
  await l(".lc-info a").first().click();
  await expect(p).toHaveURL(/banking-msk\/2.0.0$/);
  await p.goBack();
  await expect(l(".lc-summary")).toHaveAttribute("aria-expanded", "true");
  await expect.poll(scroll).toBe(previous);
  await expect(p.getByLabel("Search contracts")).toHaveValue("12 → 24");
  await expect(p.getByLabel("Filter contract status")).toHaveValue("Draft");
  await tab("Changes");
  await p.getByLabel("Search roadmap").fill("");
  await p.getByLabel("Filter contract status").selectOption("");
  await tab("Map");
  const picker = l(".rm-picker select");
  await expect(l(".rm-picker option")).toHaveCount(5);
  await snap("map");
  for (const key of [
    "banking-msk:2.0.0:p3:target",
    "banking:2.0.0:p3:p4",
    "banking:2.0.0:p2:p3",
  ]) {
    await picker.selectOption(key);
    await expect(l(".rm-map")).toHaveAttribute("data-scenario", key);
    const group = key.endsWith("p4");
    const ledger = key.endsWith(":p2:p3");
    const map = l(".pp-map");
    const transport = l(".pp-transport");
    const broker = l(".pp-broker");
    for(const lens of ["All changes","Functional","Bindings","Connectivity"]) {
      await l(".ag-lenses").getByText(lens,{exact:true}).click();
      await expect(l(".ag-lenses [aria-pressed=true]")).toHaveText(lens);
      await expect(picker).toHaveValue(key);
      await expect(map).not.toContainText("Shared Cache");
      await expect(map).not.toContainText("No all changes");
      await expect(transport).toContainText("Transaction Completed");
      await expect(transport).toContainText("Settlement Worker");
      await expect(l(".rm-boundaries")).toContainText("S1 retained");
      await expect(l(".rm-boundaries")).toContainText("Settlement Position");
      if(group) {
        await expect(map).not.toContainText("Event Publisher");
        await expect(map).not.toContainText("Transaction Processing");
        await expect(transport).toContainText("settlement-v1 → settlement-v2");
        await expect(map).toContainText("Binding changed");
      } else {
        await expect(transport).toContainText("Event Publisher");
        await expect(map).not.toContainText("settlement-v2");
        if(ledger){
          await expect(map).toContainText("S2 → S3");
          await expect(l(".ag-canvas")).toContainText("Primary");
          await expect(l(".ag-canvas")).toContainText("Recovery");
          if(lens==="Bindings"||lens==="All changes"){
            await expect(l(".ag-canvas")).toContainText("asynchronous");
            await expect(l(".ag-canvas")).toContainText("database → reader");
          } else if(lens==="Functional"){
            await expect(l(".ag-canvas")).toContainText("Transaction Record");
            await expect(l(".ag-canvas")).toContainText("Authoritative");
            await expect(l(".ag-canvas")).toContainText("Recovery copy");
          } else {
            await expect(l(".pp-review")).not.toContainText("Replication connectivity undeclared");
            await expect(l(".pp-review")).toContainText("Recovery ingress undeclared");
            await expect(l(".pp-review")).toContainText("No alternate reader binding declared");
            await expect(map).toContainText("Transaction API Proxy");
          }
        } else {
          await expect(transport).toContainText("12 → 24");
          await expect(map).not.toContainText("Recovery");
          await expect(l(".pp-effect").filter({hasText:"Directly affected"})).toHaveCount(2);
        }
      }
      if(lens==="Functional") await expect(broker).toHaveCount(0);
      else {
        await expect(broker).toContainText(lens==="Connectivity"?"Managed Event Streaming":"Transactions Topic");
        await expect(broker.locator(".pp-link")).toHaveCount(group?1:2);
        if(lens==="Connectivity") await expect(broker).toContainText("Retained · KAFKA 9098 TLS");
      }
      const target = lens==="Functional" ? transport.locator(".pp-route button").filter({hasText:"Transaction Completed"})
        : broker.locator(".pp-link button").filter({hasText:"Settlement Worker"});
      await target.click();
      await expect(l(".rm-side")).toContainText("Settlement Worker");
      if (lens==="Connectivity") {
        await expect(l(".ag-compare")).toContainText("9098");
        await expect(l(".ag-compare")).toContainText("IAM");
        await expect(l(".rm-side")).toContainText("Contract/enterprise-messaging/1.0.0#p1");
      }
      if (group) {
        await expect(transport).toContainText("settlement-v2");
        if (lens==="Connectivity") await expect(l(".rm-side")).toContainText("Unchanged connection");
        else await expect(l(".rm-side")).toContainText("settlement-v2");
      }
      if(width>980 && lens==="Bindings"){
        await l(".ag-lenses").getByText("Connectivity").click();
        await expect(target).toHaveAttribute("aria-pressed","true");
        await expect(target).toContainText("KAFKA 9098 TLS");
        await expect(l(".ag-compare")).toContainText("TLS");
        await l(".ag-lenses").getByText("Bindings").click();
      }
      if(width<=980)await p.getByLabel("Close inspector").click();
      else await target.click();
      await expect(target).toHaveAttribute("aria-pressed","false");
      await snap(key.replaceAll(":","-")+"-"+lens);
    }
    await l(".ag-lenses").getByText("All changes").click();
    const node = l(".rm-grid .rm-node").first();
    await node.click();
    await expect(l(".rm-side h2")).toBeVisible();
    if (width <= 980) await p.getByLabel("Close inspector").click();
    else await node.click();
    await expect(node).toHaveAttribute("aria-pressed", "false");
  }
  await tab("Changes");
  const transaction = l(".rm-node strong").filter({
    hasText: /^Transaction Processing$/,
  });
  await transaction.click();
  if (width <= 980) await p.getByLabel("Close inspector").click();
  await tab("Map");
  if (width <= 980) await transaction.click();
  await expect(l(".rm-node[aria-pressed=true]")).toContainText(
    "Transaction Processing",
  );
  await l(".rm-side").getByText("Open defining Contract").click();
  await expect(l(".pi-map")).toContainText("Transaction Ledger");
  await l(".pi").getByText("List", { exact: true }).click();
  await expect(l(".pi-item").first()).toBeVisible();
  const scenario = p.getByLabel("Scenario", { exact: true });
  for (const [id, needle] of [
    ["partitions", "Transactions Topic"],
    ["group", "settlement-v2"],
    ["ledger", "Transaction Ledger"],
  ]) {
    const [contract, from, to] = scenarios[id];
    const key = [contract, "2.0.0", from, to].join(":");
    await scenario.selectOption(key);
    await expect(scenario).toHaveValue(key);
    expect(p.url()).toContain(
      root +
        contract +
        "/2.0.0/Impact/Definition/" +
        to +
        "/from:" +
        from +
        "/List",
    );
    await expect(l(".pi")).toContainText(needle);
  }
  await p.getByText("Commercial Banking Roadmap", { exact: true }).click();
  await expect(picker).toHaveValue("banking:2.0.0:p2:p3");
  await p.reload();
  await expect(picker).toHaveValue("banking:2.0.0:p2:p3");
  await p.close();
  console.log(width, "Roadmap navigation passed");
}

async function composition(browser, width) {
  const p = await browser.newPage({ viewport: { width, height: 950 } });
  p.setDefaultTimeout(5000);
  if (width === 1440) {
    const url = "http://web/api/entities/Contract/banking/";
    const get = async (path) => {
      const r = await p.request.get(url + path);
      expect(r.status()).toBe(200);
      return r.json();
    };
    const state = (id) => get("2.0.0/states/" + id + "/effective");
    const before = await state("p2");
    const after = await state("p3");
    expect(before.selections.transaction).toBe("Contract/transaction/2.0.0#S2");
    expect(after.selections.transaction).toBe("Contract/transaction/2.0.0#S3");
    expect(after.origins.implementations["transaction-db"]).toBe(
      after.selections.transaction,
    );
    expect(after.findings).toEqual([]);
    const delta = await get("2.0.0/changes?from=p2&to=p3");
    expect(delta.changes).toHaveLength(4);
    expect(
      delta.changes.filter((x) => x.origin === "incorporated"),
    ).toHaveLength(1);
    const draft = await get("1.1.0");
    const text = await (
      await p.request.get(url + "1.1.0/specification?format=yaml")
    ).text();
    expect(text).toContain("basedOn: p2");
    expect(text).not.toContain("origins:");
    const validate = (yaml) =>
      p.request.post(url + "1.1.0/validate", {
        data: { yaml, expected: draft.audit.sequence },
      });
    const valid = await validate(text);
    expect(valid.status(), await valid.text()).toBe(200);
    const cycle = await validate(text.replace("basedOn: p2", "basedOn: p3"));
    expect(cycle.status()).toBe(400);
    expect(await cycle.text()).toContain("cyclic");
  }
  await p.goto("http://web/#banking/p3/transaction/publisher/platform/roadmap?view=Changes");
  const platform = p.locator(
    '.rm article[data-scenario="banking:2.0.0:p2:p3"]',
  );
  await expect(
    platform.locator(".rm-section").first().locator(".rm-node"),
  ).toHaveCount(3);
  await expect(
    platform.locator('[data-kind="incorporated"] .rm-children'),
  ).not.toContainText("Recovery");
  await platform
    .locator(".rm-node strong")
    .filter({ hasText: /^Transaction Processing$/ })
    .click();
  await p.locator(".rm-side").getByText("Explore impact").click();
  const source = p.locator(".pm-source select");
  await expect(source).toHaveValue("part:incorporated-transaction");
  const map = p.locator(".pi-map");
  await expect(map).toContainText("PostgreSQL");
  await expect(map).not.toContainText("Recovery");
  await expect(map).toContainText("Settlement Worker");
  await p.getByText(/Open defining Contract/).click();
  await expect(p).toHaveURL(
    /transaction\/2.0.0\/Impact\/Definition\/S3\/from:S2/,
  );
  await p.goBack();
  await expect(source).toHaveValue("part:incorporated-transaction");
  const filters = p.locator(".pi-filter-toggle");
  if (await filters.isVisible()) await filters.click();
  const impactNode = (name) => map.locator(".pi-node").filter({
    has: p.getByText(name, { exact: true }),
  });
  await source.selectOption("");
  for (const name of ["Transaction API · Recovery", "Transaction Ledger · Recovery"])
    await expect(impactNode(name)).toHaveAttribute("data-origin", "local");
  await expect(impactNode("Transaction Ledger")).toHaveAttribute("data-origin", "incorporated");
  await expect(impactNode("Event Publisher")).toHaveAttribute("data-role", "Direct");
  for (const [part, label] of [
    ["bindings", "Transaction API · Recovery → Transaction Ledger · Recovery"],
    ["replication", "Bound to Transaction Ledger · Recovery"],
    ["implementations", "Added → Regional HA"],
  ]) {
    await source.selectOption("part:recovery-" + part);
    await expect(map).toContainText(label);
    await expect(map).not.toContainText("PostgreSQL");
    if (part === "implementations") {
      await expect(impactNode("Transaction API · Recovery")).toHaveAttribute("data-origin", "local");
      await expect(impactNode("Event Publisher")).toHaveAttribute("data-role", "Potential");
      await p.locator(".ca-toolbar").getByText("List", { exact: true }).click();
      await expect(p.locator(".pi-item").filter({
        has: p.getByText("Event Publisher", { exact: true }),
      })).toHaveAttribute("data-class", "Potential");
      await p.locator(".ca-toolbar").getByText("Graph", { exact: true }).click();
    }
  }
  await p.reload();
  await expect(source).toHaveValue("part:recovery-implementations");
  if (width === 390) {
    await p.goto(root + "banking/2.0.0/Impact/Definition/p3/from:p2");
    await expect(filters).toHaveAttribute("aria-expanded", "false");
    await expect(p.getByLabel("Scenario", { exact: true })).toBeVisible();
    await expect(p.getByRole("group", { name: "Change groups" })).toBeVisible();
    await expect(impactNode("Transaction API · Recovery")).toBeInViewport({ ratio: 1 });
    await filters.click();
    await p.getByLabel("Entity type").selectOption("Component");
    await filters.click();
    await expect(filters).toContainText("Component");
    for (const mode of ["List", "Graph"]) {
      await p.locator(".ca-toolbar").getByText(mode, { exact: true }).click();
      await expect(filters).toContainText("Component");
      await expect(p.getByLabel("Entity type")).toHaveValue("Component");
    }
  }
  await p.close();
  console.log(width, "P2 → P3 and incorporated S2 → S3 passed");
}

async function productionPreference(browser) {
  const page = await browser.newPage();
  await page.route("**/transaction/2.0.0/production?state=*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const contract = "Contract/banking/2.0.0";
    const pins = [
      ["settlement-worker", "Application/settlement#worker"],
      ["transaction-topic", "Platform/banking#transaction-stream"],
    ].map(([implementation, responsibility]) => ({
      pin: contract + "#p3/" + implementation,
      contract,
      state: "p3",
      implementation,
      responsibility,
    }));
    data.active.push(...pins);
    data.links.push({
      type: "bindings",
      from: pins[0].pin,
      to: pins[1].pin,
      input: "subscribeEvents",
      output: "events",
      properties: { consumerGroup: "production-group" },
    });
    await route.fulfill({ response, json: data });
  });
  await page.goto(root + "transaction/2.0.0/Impact");
  await page
    .locator(".pi-node b")
    .filter({ hasText: /^Settlement Worker$/ })
    .click({ timeout: 5000 });
  const side = page.locator(".ca-side");
  await expect(side).toContainText("production-group");
  await expect(side).toContainText("Production p3");
  await expect(side).not.toContainText("settlement-v1");
  await page.close();
  console.log("Active cross-contract pins supersede the baseline");
}
(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 1024, 390]) await composition(browser, width);
    await productionPreference(browser);
    for (const width of [1440, 1024, 390]) await navigation(browser, width);
    for (const width of [1440, 390])
      for (const scenario of ["ledger", "partitions", "group"])
        await check(browser, width, scenario);
  } finally {
    await browser.close();
  }
})();
