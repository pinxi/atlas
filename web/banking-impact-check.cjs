const { chromium, expect } = require("@playwright/test");

const root = "http://web/#records/Contract/";
const banking = root + "banking/1.0.0/Impact/Definition/p4/from:p3";

// Replace only the browser's P4 response. The catalog keeps the real alternative.
async function partitionPlan(route) {
  const response = await route.fetch();
  const catalog = await response.json();
  const { states } = catalog.find(
    (e) => e.kind === "Contract" && e.id === "banking" && e.version === "1.0.0",
  ).specification;
  const plan = structuredClone(states.find((s) => s.id === "p3"));
  const msk = plan.realizations.find((r) => r.id === "msk");
  expect(msk.configuration.partitions).toBe(12);
  msk.configuration.partitions = 24;
  states[states.findIndex((s) => s.id === "p4")] = {
    ...plan,
    id: "p4",
    role: "alternative",
  };
  await route.fulfill({ response, json: catalog });
}

async function check(browser, width, scenario) {
  const page = await browser.newPage({ viewport: { width, height: 950 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  const panel = page.locator(".pi");
  const row = (name) =>
    panel.locator(".pi-item").filter({
      has: page.locator("b").filter({ hasText: new RegExp("^" + name + "$") }),
    });
  const classified = (name, group) =>
    expect(row(name).locator(".pi-tag")).toHaveAttribute("data-group", group);
  const inspector = page.locator(".ca-side");
  const inspect = async (name, evidence) => {
    await row(name).click();
    for (const text of evidence) await expect(inspector).toContainText(text);
    if (width <= 980) await page.getByLabel("Close inspector").click();
  };

  if (scenario === "partitions")
    await page.route("**/api/entities", partitionPlan);
  await page.goto(
    scenario === "ledger" ? root + "transaction/1.0.0/Impact" : banking,
  );
  await panel.getByText("List", { exact: true }).click();
  const downstream = panel.getByRole("checkbox", {
    name: /Potential downstream/i,
  });
  await expect(downstream).toBeChecked();
  await expect(row("Settlement Processing")).toHaveCount(1);
  await expect(row("Shared cache")).toHaveCount(0);
  if (scenario === "ledger") {
    await classified("Transaction Ledger", "Changed");
    await expect(row("Transaction API")).toHaveCount(0);
    await panel.getByText("Upstream dependencies").click();
    await classified("Transaction API", "Supporting");
    await panel.getByText("Upstream dependencies").click();
    await expect(row("Transaction API")).toHaveCount(0);
    await classified("Event Publisher", "Direct");
    await classified("Settlement Worker", "Potential");
    await classified("Settlement Position", "Potential");
    await classified("Shared MSK", "Supporting");
    await inspect("Settlement Worker", [
      "Transaction Completed",
      "Shared MSK",
      "settlement-v1",
    ]);
    await expect(panel).not.toContainText("settlement-v2");
    await downstream.click();
    await expect(downstream).not.toBeChecked();
    await expect(row("Settlement Worker")).toHaveCount(0);
    await expect(row("Settlement Processing")).toHaveCount(0);
    await classified("Event Publisher", "Direct");
    await downstream.click();
    await expect(downstream).toBeChecked();
  } else if (scenario === "partitions") {
    await classified("Shared MSK", "Changed");
    await classified("Event Publisher", "Direct");
    await classified("Settlement Worker", "Direct");
    await expect(row("Transaction Processing")).toHaveCount(1);
    await inspect("Shared MSK", [/partitions/i, /12.*24/]);
  } else {
    await classified("Settlement Worker", "Changed");
    await classified("Shared MSK", "Supporting");
    await expect(row("Event Publisher")).toHaveCount(0);
    await expect(row("Transaction Processing")).toHaveCount(0);
    await inspect("Settlement Worker", ["settlement-v1", "settlement-v2"]);
  }

  await panel.getByText("Graph", { exact: true }).click();
  const node = (name) => panel.locator(".dg-node").filter({ hasText: name });
  await expect(node("Settlement Worker")).toHaveCount(1);
  await expect(node("Shared MSK")).toHaveCount(1);
  await expect(node("Event Publisher")).toHaveCount(
    scenario === "group" ? 0 : 1,
  );
  expect(errors).toEqual([]);
  await page.close();
  console.log(width, "Banking impact passed", scenario);
}

async function productionPreference(browser) {
  const page = await browser.newPage();
  await page.route("**/transaction/1.0.0/production?state=*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const contract = "Contract/banking/1.0.0";
    const pins = [
      ["settlement-worker", "Application/settlement#worker"],
      ["msk", "banking-msk"],
    ].map(([realization, responsibility]) => ({
      pin: contract + "#p3/" + realization,
      contract,
      state: "p3",
      realization,
      responsibility,
    }));
    data.active.push(...pins);
    data.links.push({
      type: "bindings",
      from: pins[0].pin,
      to: pins[1].pin,
      input: "broker",
      output: "endpoint",
      properties: { consumerGroup: "production-group" },
    });
    await route.fulfill({ response, json: data });
  });
  await page.goto(root + "transaction/1.0.0/Impact");
  await page
    .locator(".pi-item b")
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
    await productionPreference(browser);
    for (const width of [1440, 390])
      for (const scenario of ["ledger", "partitions", "group"])
        await check(browser, width, scenario);
  } finally {
    await browser.close();
  }
})();
