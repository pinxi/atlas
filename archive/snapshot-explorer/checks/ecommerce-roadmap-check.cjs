const { chromium, expect } = require("@playwright/test");

const url = "http://web/#ecommerce/p3/orders/api/platform/roadmap?view=Changes";

async function verify(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 950 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const l = (s) => page.locator(s);
  const scenario = (from, to) =>
    l('[data-scenario="ecommerce:1.0.0:' + from + ":" + to + '"]');
  const capture = async (view) => {
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (process.env.CAPTURE)
      await page.screenshot({
        path: "/reviews/ecommerce-" + view + "-" + width + ".png",
      });
  };
  const map = l(".pi-map");
  const source = l(".pm-source select");
  const node = (title) =>
    l(".rm-node").filter({ has: page.getByText(title, { exact: true }) });
  const side = l(".rm-side");
  const tab = (title) =>
    l(".rm>header").getByText(title, { exact: true }).click();
  const dismiss = async (title) => {
    if (width <= 980) await page.getByLabel("Close inspector").click();
    else await node(title).click();
    await expect(node(title)).toHaveAttribute("aria-pressed", "false");
  };
  if (width === 1440) {
    const base = "http://web/api/entities/Contract/ecommerce/1.0.0/states/";
    for (const id of ["p2", "p3", "p4", "p5"]) {
      const { state, selections } = await (
        await page.request.get(base + id + "/effective")
      ).json();
      expect(selections.billing).toBe("Contract/billing/1.0.0#S1");
      expect(
        (state.direct || []).some(
          (d) =>
            d.from === "Application/billing#api" &&
            d.relationship === "CONSUMES" &&
            d.to === "InformationObject/order-created/1.0.0",
        ),
      ).toBe(id !== "p2");
      if (id === "p2") continue;
      const payment = state.bindings.find((b) => b.input === "payment");
      expect(payment.to).toBe("billing-api");
      expect(JSON.stringify(payment)).not.toContain("orders.created");
    }
  }
  await page.goto(url);
  await expect(l('article[data-scenario^="ecommerce:"]')).toHaveCount(4);
  await expect(l('article[data-scenario^="billing:"]')).toHaveCount(0);
  await expect(l('article[data-scenario^="orders:"]')).toHaveCount(0);
  await expect(l('article[data-scenario^="orders-rds:"]')).toHaveCount(1);
  await expect(l('article[data-scenario^="orders-database:0.1.0:S2:"]')).toHaveCount(2);
  await expect(scenario("p2", "p3")).toHaveAttribute("data-selected", "true");
  await page
    .getByLabel("Filter applications")
    .selectOption({ label: "Billing" });
  const card = scenario("p2", "p3");
  await expect(card.locator(".rm-section")).toHaveCount(3);
  await expect(
    card.locator(".rm-section").first().locator(".rm-node"),
  ).toHaveCount(3);
  await expect(node("Billing")).toContainText("S1 retained");
  await expect(node("Billing API")).toContainText("Direct");
  await expect(node("Invoice")).toContainText("Potential");
  await expect(node("Orders")).toContainText("S2 → S3");
  await expect(node("Reporting")).toContainText("writer → reader");
  await expect(card.locator(".rm-conflict")).toHaveCount(2);
  for (const option of ["aurora","rds"])
    await expect(card.locator('.rm-conflict[href*="/orders-database/0.1.0/Impact/Definition/'+option+'/from:S2"]')).toHaveCount(1);
  await capture("integration");
  await page.getByLabel("Expand Order Created integration").click();
  await expect(node("Billing API → Shared MSK")).toBeVisible();
  await page.getByLabel("Collapse Order Created integration").click();
  await expect(node("Billing API → Shared MSK")).toHaveCount(0);
  for (const [title, facts] of [
    ["Payment integration", ["Payment Request", "Payment Decision", "HTTPS"]],
    ["Place Order", ["Authorize payment", "Billing API"]],
    ["Orders", ["Open defining Contract", "Order Ledger"]],
    ["Order Ledger", ["Oracle Database", "Amazon Aurora"]],
    ["Billing API", ["Private API v1.0.0", "Consumes", "Order Created Event"]],
    ["Invoice", ["Potential", "Produced by Billing API"]],
  ]) {
    await node(title).click();
    for (const fact of facts) await expect(side).toContainText(fact);
    if (title === "Payment integration")
      await expect(side).not.toContainText("orders.created");
    await dismiss(title);
  }
  if (width === 1440) {
    await node("Invoice").click();
    await expect(side).toContainText("Billing API → Invoice");
    await side.getByText("Explore impact", { exact: true }).click();
    await expect(l(".ca-side")).toContainText("Potential downstream");
    await page.goBack();
    await expect(side.locator("h2")).toHaveText("Invoice");
    await expect(page.getByLabel("Filter applications")).toHaveValue(
      "Application/billing/1.0.0",
    );
    await node("Payment integration").click();
    await side.getByText("Explore impact", { exact: true }).click();
    await expect(source).toHaveValue(/^part:interface-/);
    await expect(map).toContainText("Billing API");
    await expect(map).not.toContainText("Shared MSK");
    await page.goBack();
    await expect(side.locator("h2")).toHaveText("Payment integration");
    await dismiss("Payment integration");
  }
  await tab("Map");
  await expect(l(".rm-boundaries section")).toHaveCount(2);
  await expect(l(".rm-grid .rm-node")).toHaveCount(3);
  const lens = name => l(".ag-lenses").getByText(name,{exact:true}).click();
  const path = label => l(".pp-link button").filter({hasText:label});
  const orders = l(".rm-boundaries").getByRole("button",{name:/Incorporated Contract Orders/});
  const close = async button => width <= 980 ? page.getByLabel("Close inspector").click() : button.click();
  await expect(orders).toContainText("S2 → S3");
  await expect(l(".rm-boundaries")).toContainText("Regional HA");
  await expect(l(".rm-boundaries")).toContainText("Private Worker");
  await expect(l(".rm-boundaries")).toContainText("S1 retained");
  await expect(l(".rm-boundaries")).toContainText("Potential downstream");
  await expect(l(".ag-canvas")).toContainText("writer → reader");
  const invoice = l(".pp-effect button").filter({hasText:"Invoice"});
  await invoice.click();
  await expect(side).toContainText("Billing API → Invoice");
  await close(invoice);
  const reader = l(".ag-edge").filter({hasText:"writer → reader"});
  await reader.click();
  await expect(l(".ag-compare")).toContainText("reader");
  await close(reader);
  await orders.click();
  await side.getByText("Open Orders roadmap").click();
  await expect(l(".ar-map")).toHaveAttribute("data-scenario","orders:1.0.0:S2:S3");
  await page.goBack();
  await expect(orders).toBeVisible();
  if(await side.isVisible()) await close(orders);
  await lens("Functional");
  await expect(l(".pp-link")).toHaveCount(3);
  await expect(path("Payment Request")).toHaveAttribute("aria-label",/^Orders API → Billing API/);
  await expect(path("Payment Decision")).toHaveAttribute("aria-label",/^Billing API → Orders API/);
  await path("Order Created Event").click();
  await expect(side).toContainText("ProducerOrders API");
  await expect(side).toContainText("ConsumerBilling API");
  await close(path("Order Created Event"));
  await capture("functional");
  await lens("Bindings");
  await expect(path("broker")).toHaveCount(2);
  await expect(path("payment")).toHaveCount(1);
  await path("payment").click();
  for (const value of ["https","Unspecified","TLS"]) await expect(l(".ag-compare")).toContainText(value);
  if(width<=980) await close(path("payment"));
  await lens("Connectivity");
  await expect(path("HTTPS")).toHaveCount(1);
  if(width>980) await expect(path("HTTPS")).toHaveAttribute("aria-pressed","true");
  await page.reload();
  await expect(l(".ag-lenses [aria-pressed=true]")).toHaveText("Connectivity");
  await capture("connectivity");
  await lens("All changes");
  await capture("map");
  await node("Order Created integration").click();
  for (const fact of [
    "Producer",
    "Orders API",
    "Consumer",
    "Billing API",
    "orders.created",
    "12",
  ])
    await expect(side).toContainText(fact);
  await side.getByText("Explore impact", { exact: true }).click();
  await expect(source).toHaveValue("part:representations-order-created");
  for (const name of ["Order Created Event", "Orders API", "Billing API"])
    await expect(map).toContainText(name);
  await expect(map).not.toContainText("Order Ledger");
  await capture("event");
  if (await l(".pi-filter-toggle").isVisible()) await l(".pi-filter-toggle").click();
  await source.selectOption("part:incorporated-orders");
  await expect(map).toContainText("Order Ledger");
  await expect(map).toContainText("Reporting");
  await expect(map).not.toContainText("Shared MSK");
  await page.reload();
  await expect(source).toHaveValue("part:incorporated-orders");
  await page.getByText(/Open defining Contract/).click();
  await expect(page).toHaveURL(
    "http://web/#entities/Contracts/orders/1.0.0/Impact/Definition/S3/from:S2",
  );
  await expect(map).toContainText("Regional HA");
  await page.goBack();
  await expect(source).toHaveValue("part:incorporated-orders");
  await page.goto(url.replace("/p3/", "/p5/"));
  await expect(scenario("p3", "p5")).toHaveAttribute("data-selected", "true");
  await tab("Map");
  await l(".rm-boundaries").getByRole("button",{name:/Incorporated Contract Orders/}).click();
  await side.getByText("Explore impact", { exact: true }).click();
  await expect(source).toHaveValue("part:incorporated-orders");
  await expect(map).toContainText("Private API v1.1.0");
  await page.getByText(/Open defining Contract/).click();
  await expect(page).toHaveURL(
    "http://web/#entities/Contracts/orders/1.1.0/Impact/Definition/S5/from:S3",
  );
  await expect(map).toContainText("Private API v1.1.0");
  expect(errors).toEqual([]);
  await page.close();
  console.log(
    width,
    "Ecommerce composition and Orders/Billing navigation passed",
  );
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 1024, 390]) await verify(browser, width);
  } finally {
    await browser.close();
  }
})();
