const { chromium, expect } = require("@playwright/test");

const scenarios = [
  ["ledger", "banking", "p2", "p3"],
  ["partitions", "banking-msk", "p3", "target"],
  ["group", "banking", "p3", "p4"],
];

async function verify(browser, width, [scenario, contract, from, to]) {
  const page = await browser.newPage({ viewport: { width, height: 1000 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const map = page.locator(".am-frame");
  const side = page.locator(".ca-side");
  const edges = map.locator(".am-edge");
  const event = edges.filter({ hasText: "Transaction Completed" });
  const close = async () => {
    if (await side.isVisible())
      await side.getByLabel("Close inspector").click();
  };
  const lens = async (name) => {
    const button = page
      .locator(".am-controls")
      .getByText(name, { exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  };
  const check = async (view) => {
    await expect(map).toBeVisible();
    expect(
      await page
        .locator(".ex-canvas")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
    const collisions = await map
      .locator(".am-edge,.am-card")
      .evaluateAll((items) =>
        items.flatMap((el, i) => {
          const a = el.getBoundingClientRect();
          return items.slice(i + 1).flatMap((other) => {
            const b = other.getBoundingClientRect();
            return a.left < b.right &&
              a.right > b.left &&
              a.top < b.bottom &&
              a.bottom > b.top
              ? [[el.innerText, other.innerText]]
              : [];
          });
        }),
      );
    expect(collisions, `${scenario} ${view} at ${width}px`).toEqual([]);
    if (process.env.CAPTURE)
      await page.screenshot({
        path: `/reviews/banking-map-${scenario}-${view}-${width}.png`,
      });
  };

  const root = `http://web/#records/Contracts/${contract}/2.0.0/`;
  await page.goto(root + `Architecture/Difference/${to}/from:${from}/map`);
  await expect(event).toHaveAttribute(
    "title",
    "Event Publisher → Settlement Worker",
  );
  await expect(page.getByLabel("Comparison source")).toHaveValue(from);
  await expect(page.getByLabel("Plan", { exact: true })).toHaveValue(to);
  await expect(map).not.toContainText("KAFKA 9098 TLS");
  if (scenario === "ledger") {
    await expect(map).toContainText(/PostgreSQL.*Regional HA/s);
    await expect(map).not.toContainText("· Recovery");
    await expect(map.getByText("2 implementations")).toHaveCount(2);
    await expect(map.locator(".am-card")).toHaveCount(5);
    await expect(map).toContainText("S2 → S3");
  }
  const picker = page.getByLabel("Map scenario");
  await expect(picker.locator("option")).toHaveCount(5);
  await expect(picker.locator('option[value="settlement-subscription:0.1.0:p3:cutover"]')).toHaveCount(1);
  await check("functional");
  await lens("Current · " + from.toUpperCase());
  if (scenario === "ledger") await expect(map).not.toContainText("Recovery");
  if (scenario === "group") await expect(event).toContainText("settlement-v1");
  if (scenario === "partitions")
    await expect(event).toContainText("12 partitions");
  await lens("Plan · " + to.toUpperCase());
  if (scenario === "ledger") {
    await expect(edges.filter({ hasText: "Transaction Record" })).toHaveCount(
      1,
    );
    await expect(map).not.toContainText("PostgreSQL");
  }
  if (scenario === "partitions")
    await expect(event).toContainText("24 partitions");
  if (scenario === "group") await expect(event).toContainText("settlement-v2");
  await lens("Changes");
  await close();
  await event.click();
  for (const value of [
    "Event Publisher",
    "Settlement Worker",
    "Transactions Topic",
    "transactions",
    /partitions.*12/i,
    "settlement-v1",
  ])
    await expect(side).toContainText(value);
  if (scenario === "partitions") await expect(side).toContainText(/12.*24/);
  else await expect(side).not.toContainText(/12.*24/);
  if (scenario === "group")
    await expect(side).toContainText(/settlement-v1.*settlement-v2/s);
  else await expect(side).not.toContainText("settlement-v2");
  await check("event");
  await side.getByText(/Explore impact/).click();
  await expect(page).toHaveURL(
    new RegExp(
      `/Contracts/${contract}/2.0.0/Impact/Definition/${to}/from:${from}`,
    ),
  );
  const impact = page.locator(".pi-map");
  await expect(impact).toContainText("Settlement Worker");
  if (scenario === "group")
    await expect(impact).not.toContainText("Event Publisher");
  else await expect(impact).toContainText("Event Publisher");
  await page.goBack();
  await expect(event).toHaveAttribute("aria-pressed", "true");
  if (width > 980 && (await side.isVisible())) {
    await event.click();
    await expect(event).toHaveAttribute("aria-pressed", "false");
  }
  await close();
  if (scenario === "ledger") {
    await map.getByText("Transaction Ledger", { exact: true }).click();
    await expect(side).toContainText("Primary → Recovery");
    if (width <= 980) await close();
    if (await page.locator(".am-expand").isVisible()) {
      await page.locator(".am-expand").click();
      await expect(map.locator(".am-card[aria-pressed=true]")).toContainText(
        "Transaction Ledger",
      );
      await close();
    }
  }
  await lens("Bindings");
  if (scenario === "ledger") {
    await expect(map.locator(".am-role")).toHaveText(["Recovery", "Primary"]);
    await expect(map.locator(".am-shared")).toHaveText("Shared platform");
    await expect(map).toContainText("Transactions Topic");
    await expect(map).not.toContainText("Shared Cache");
    await expect(edges.filter({ hasText: /reader/i })).toHaveCount(1);
    await expect(edges.filter({ hasText: /writer/i })).toHaveCount(3);
    await expect(edges.filter({ hasText: /replication/i })).toHaveCount(1);
    await expect(edges.filter({ hasText: /writer/i }).first()).toBeVisible();
  }
  if (scenario === "group") await expect(map).toContainText("settlement-v2");
  await check("bindings");
  if (scenario === "ledger") {
    await edges.filter({ hasText: /replication/i }).click();
    await expect(side).toContainText("asynchronous");
    await expect(side).toContainText("Contract/banking/2.0.0 · P3");
    await close();
    await map.getByText("Transaction Ledger", { exact: true }).click();
    await expect(side).toContainText("Amazon Aurora");
    await expect(side).toContainText("Primary → Recovery");
    await expect(side).toContainText("Transaction Record");
    await expect(side).not.toContainText("Replication connectivity undeclared");
    await expect(side).toContainText("Product-managed replication");
    await expect(side.locator(".source-facts a").first()).toHaveAttribute("href",/^#(records|entities)\//);
    await expect(side).toContainText("No alternate reader binding declared");
    await expect(side).toContainText("Contract/transaction/2.0.0#S3");
    await close();
    await map
      .getByText("Transaction Ledger · Recovery", { exact: true })
      .click();
    await expect(side).toContainText("Platform recovery implementation");
    await expect(side).not.toContainText(
      "Open Transaction Processing Contract",
    );
    await close();
  }
  await lens("Current · " + from.toUpperCase());
  if (scenario === "ledger")
    await expect(map.locator(".am-role")).toHaveCount(0);
  await check("current-bindings");
  await lens("Plan · " + to.toUpperCase());
  await check("plan-bindings");
  await lens("Changes");
  await page.getByLabel("Unchanged details").click();
  await check("all-bindings");
  await page.getByLabel("Unchanged details").click();
  await lens("Connectivity");
  if (scenario === "ledger") {
    await expect(map).toContainText("Transaction API Proxy");
    await expect(map).not.toContainText("Shared Cache");
    await expect(page.locator(".am-review")).toContainText(
      "Recovery ingress undeclared",
    );
    // Three Transaction clients and the retained Settlement writer.
    await expect(edges.filter({hasText:/5432/})).toHaveCount(4);
    await edges.filter({hasText:/5432/}).first().click();
    await expect(side.locator(".source-facts").last()).toContainText("derived");
    await expect(side.locator(".source-facts").last()).toContainText("Product/amazon-aurora/1.0.0");
    await close();
    await expect(edges.filter({ hasText: /replication/i })).toHaveCount(0);
    await check("focused-connectivity");
  }
  await page.getByLabel("Unchanged details").click();
  await expect(edges.filter({ hasText: /KAFKA 9098 TLS/i })).toHaveCount(2);
  await expect(map).not.toContainText("broker → endpoint");
  await check("connectivity");
  await page.reload();
  await expect(edges.filter({ hasText: /KAFKA 9098 TLS/i })).toHaveCount(2);
  await expect(map).toContainText("Transaction API Proxy");
  await expect(map).toContainText("Shared Cache");
  if (scenario === "ledger") {
    await lens("Functional");
    for (const [kind, id, start, end] of [
      scenarios[1],
      scenarios[2],
      scenarios[0],
    ]) {
      await picker.selectOption([id, "2.0.0", start, end].join(":"));
      await expect(page).toHaveURL(
        new RegExp(
          id +
            "/2.0.0/Architecture/Difference/" +
            end +
            "/from:" +
            start +
            "/map",
        ),
      );
      await expect(event).toContainText(
        kind === "partitions"
          ? "12 → 24"
          : kind === "group"
            ? "settlement-v2"
            : "Retained exchange",
      );
    }
  }
  expect(errors).toEqual([]);
  await page.close();
  console.log(width, scenario, "Commercial Banking Map passed");
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 1024, 390])
      for (const scenario of scenarios) await verify(browser, width, scenario);
  } finally {
    await browser.close();
  }
})();
