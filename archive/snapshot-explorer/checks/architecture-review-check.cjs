const { chromium, expect } = require("@playwright/test");
const root = "http://web/#entities/Contracts/ecommerce/1.0.0/Architecture";
async function run(browser, width) {
  const p = await browser.newPage({ viewport: { width, height: 1000 } });
  p.setDefaultTimeout(5000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const l = (s) => p.locator(s),
    side = l(".ca-side"),
    changes = l(".dr"),
    map = l(".am-frame");
  const tab = (name) =>
    l(".ca-toolbar").getByText(name, { exact: true }).click();
  const item = (selector, text) =>
    l(selector).filter({ has: p.getByText(text, { exact: true }) });
  const close = async () => {
    if (await side.isVisible())
      await side.getByLabel("Close inspector").click();
  };
  const capture = async (view) => {
    expect(
      await l(".ex-canvas").evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(1);
    if (process.env.CAPTURE)
      await p.screenshot({
        path: "/reviews/architecture-" + view + "-" + width + ".png",
      });
  };
  await p.goto(root);
  await expect(changes).toBeVisible();
  await expect(p.getByLabel("Comparison source")).toHaveValue("p2");
  await expect(p.getByLabel("Plan", { exact: true })).toHaveValue("p3");
  await expect(l(".dr-local")).toHaveCount(3);
  for (const text of [
    "Orders · S2 → S3",
    "Billing · S1 retained",
    "Enterprise Oracle",
    "Regional HA",
    "writer → reader",
  ])
    await expect(changes).toContainText(text);
  await capture("changes");
  const billing = item(".dr-row", "Billing API");
  await billing.click();
  for (const text of [
    "Implementation retained",
    "Billing · S1 retained",
    "Consumes · Payment Request",
    "Produces · Payment Decision",
    "Consumes · Order Created Event",
  ])
    await expect(side).toContainText(text);
  await capture("billing");
  if (width > 980) {
    await billing.click();
    await expect(side).toContainText("Change summary");
  } else await close();
  await item(".dr-row", "Order Created integration").click();
  await expect(side).toContainText("Partitions · 12");
  async function reviewChanges(container) {
    const link = container.getByText(/Review [0-9]+ differences/);
    const total = Number((await link.innerText()).match(/[0-9]+/)[0]);
    await link.click();
    await expect(l(".ca-change")).toHaveCount(total);
    await expect(l(".ca-change").filter({hasText: /Billing API consumes Order Created/i})).toHaveCount(1);
    return total;
  }
  const eventCount = await reviewChanges(side);
  await expect(l(".ca-review")).not.toContainText("Reporting");
  await tab("Changes");
  await close();
  await item(".dr-row", "Payment integration").click();
  await side.getByText(/Explore impact/).click();
  await expect(l(".pi-map")).toContainText("Payment integration");
  await expect(l(".pi-map")).not.toContainText("Shared MSK");
  await p
    .getByRole("link", { name: "Architecture", exact: true })
    .first()
    .click();
  await expect(item(".dr-row", "Payment integration")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await p.reload();
  await expect(item(".dr-row", "Payment integration")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await close();
  await tab("Map");
  await expect(map).toContainText("Payment Decision");
  const edges = l(".am-edge");
  const event = edges.filter({ hasText: "Order Created Event" });
  const lens = async (name) => {
    const b = l(".am-controls").getByText(name, { exact: true });
    await b.click();
    await expect(b).toHaveAttribute("aria-pressed", "true");
  };
  const checkLayout = async () => {
    const collisions = await map
      .locator(".am-edge,.am-card")
      .evaluateAll((items) =>
        items.flatMap((e, i) =>
          items
            .slice(i + 1)
            .filter((o) => {
              const a = e.getBoundingClientRect(),
                b = o.getBoundingClientRect();
              return (
                a.right > b.left &&
                a.left < b.right &&
                a.top < b.bottom &&
                a.bottom > b.top
              );
            })
            .map((o) => [e.innerText, o.innerText]),
        ),
      );
    expect(collisions).toEqual([]);
  };
  await expect(edges).toHaveCount(3);
  await expect(event).toHaveAttribute("title", "Orders API → Billing API");
  await expect(edges.filter({ hasText: "Payment Decision" })).toHaveAttribute(
    "title",
    "Billing API → Orders API",
  );
  await expect(map).not.toContainText("Shared MSK");
  await p.getByLabel("Implementations", { exact: true }).click();
  await expect(map).not.toContainText("Private API");
  await p.getByLabel("Implementations", { exact: true }).click();
  await checkLayout();
  await event.click();
  for (const text of [
    "Producer · Orders API",
    "Consumer · Billing API",
    "orders.created",
    "Partitions · 12",
    "Contract/ecommerce/1.0.0 · P3",
    "KAFKA 9098 TLS",
  ])
    await expect(side).toContainText(text);
  await expect(map).toContainText("orders.created");
  await expect(edges.filter({ hasText: "KAFKA 9098 TLS" })).toHaveCount(2);
  await checkLayout();
  await capture("event");
  await side.getByText(/Explore impact/).click();
  await expect(l(".pi-map")).toContainText("Billing API");
  await expect(l(".pi-map")).not.toContainText("Order Ledger");
  await p.goBack();
  await expect(event).toHaveAttribute("aria-pressed", "true");
  if (width > 980 && (await side.isVisible())) await event.click();
  else {
    await close();
    await lens("Functional");
  }
  await expect(map).not.toContainText("Shared MSK");
  await close();
  await expect(map).not.toContainText("Place Order v1.0.0 removed");
  await capture("map");
  const state = (name) =>
    l(".am-controls button").filter({ hasText: name }).click();
  await state("Current");
  await expect(map).toContainText("Enterprise Oracle");
  await expect(map).not.toContainText("Regional HA");
  await state("Plan");
  await expect(map).toContainText("Regional HA");
  await expect(map).not.toContainText("Enterprise Oracle");
  await state("Changes");
  await lens("Connectivity");
  await expect(edges).toHaveCount(6);
  await expect(map).toContainText("KAFKA 9098 TLS");
  await expect(map).not.toContainText("broker → endpoint");
  await checkLayout();
  await capture("connectivity");
  await lens("Bindings");
  await expect(edges).toHaveCount(5);
  await expect(map).not.toContainText("KAFKA 9098 TLS");
  await checkLayout();
  await p.getByLabel("Unchanged details").click();
  await expect(edges).toHaveCount(9);
  await checkLayout();
  const report = edges.filter({ hasText: "writer → reader" });
  await report.click();
  for (const t of [
    "Reporting → Order Ledger",
    "P2 · database → writer",
    "P3 · database → reader",
    "ORACLE TLS → TCP 5432 TLS",
    "Incorporated from Orders",
    "Contract/orders/1.0.0 · S3",
  ])
    await expect(side).toContainText(t);
  await capture("binding");
  await p.reload();
  await expect(report).toHaveAttribute("aria-pressed", "true");
  await close();
  await lens("Functional");
  await expect(edges).toHaveCount(7);
  await checkLayout();
  await p.getByLabel("Workflow focus").selectOption("place-order");
  for (const t of [
    "approved",
    "declined",
    "Persist order",
    "Display rejection",
  ])
    await expect(l(".mw-focus")).toContainText(t);
  await lens("Bindings");
  await item(".am-card", "Order Ledger").click();
  await expect(side).toContainText("Amazon Aurora");
  await close();
  await tab("Comparison");
  await expect(l(".ca-row")).toHaveCount(8);
  const allCount = await reviewChanges(l(".ca-toolbar"));
  expect(allCount).toBeGreaterThan(eventCount);
  console.log("Event and full review counts", eventCount, allCount);
  await tab("Changes");
  await changes.getByText("Open Orders Contract").click();
  await expect(p).toHaveURL(
    /orders\/1.0.0\/Architecture\/Difference\/S3\/from:S2/,
  );
  await p.goBack();
  await changes.getByText("Open Billing Contract").click();
  await expect(l(".ca-row")).toHaveCount(2);
  await p.goBack();
  await expect(changes).toBeVisible();
  await p.getByLabel("Comparison source").selectOption("p1");
  await expect(p.getByLabel("Comparison source")).toHaveValue("p1");
  await expect(changes).toHaveCount(0);
  expect(errors).toEqual([]);
  await p.close();
  console.log(width, "P2 → P3 Architecture passed");
}
(async () => {
  const browser = await chromium.launch();
  try {
    for (const w of [1440, 1024, 390]) await run(browser, w);
  } finally {
    await browser.close();
  }
})();
