const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const url = (process.env.BASE_URL || "http://web") + "/";
(async () => {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 1360, height: 850 } });
    p.setDefaultTimeout(3000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const see = (sel, text) =>
      p.locator(sel).filter({ hasText: text }).first().waitFor();
    const title = (t) => see(".ex-title h1", t);
    const click = (sel) => p.locator(sel).first().click();
    await p.goto(url);
    for (const [platform, pin, app, key, expected, bp] of [
      ["ecommerce", "p3", "orders", "api", "Orders", "Private API"],
      ["ecommerce", "p2", "billing", "bucket", "Billing", "Regulated Storage"],
      [
        "banking",
        "p2",
        "transaction",
        "db",
        "Transaction Processing",
        "On-premises PostgreSQL",
      ],
      [
        "banking",
        "p4",
        "settlement",
        "worker",
        "Settlement Processing",
        "Private Worker",
      ],
      [
        "banking",
        "p3",
        "operations",
        "api",
        "Operations Portal",
        "Private API",
      ],
      [
        "banking",
        "p3",
        "regulatory",
        "bucket",
        "Regulatory Reporting",
        "Regulated Storage",
      ],
    ]) {
      await p.goto(url + "#" + [platform, pin, app, key, "platform"].join("/"));
      await see(".mx-app:visible", expected);
      await click(".ex-guide");
      for (const [i, step] of [
        "platform",
        "application",
        "contract",
        "blueprint",
        "contract",
        "application",
        "platform",
      ].entries()) {
        await see(".ex-tour b", i + 1 + " / 7");
        assert(
          p.url().includes([platform, pin, app, key, step].join("/")),
          p.url(),
        );
        if (step === "blueprint") await title(bp);
        if (step === "contract" && app === "settlement")
          await see(".ex-links", "settlement-v2");
        await click(".ex-next");
      }
      await p.locator(".ex-tour").waitFor({ state: "hidden" });
    }
    await p.goto(url + "#banking/p4/settlement/worker/blueprint");
    await title("Private Worker");
    await p.locator(".perspectives a").filter({ hasText: "Consumers" }).click();
    await p.locator(".ci-node").filter({hasText:"Settlement Processing Architecture"}).click();
    await see(".ci-path", "Settlement Worker");
    // The contract graph spans all pinned states, regardless of the selected platform pin.
    await p.locator(".ci-node").filter({hasText:"Ecommerce Architecture"}).click();
    await see(".ci-path", "p3 · Reporting");
    assert.equal(await p.locator('.ci-path a[href$="/p2/orders-batch"]').count(), 0);
    await p.goto(url + "#ecommerce/p3/orders/batch/platform");
    await title("Ecommerce");
    await p.goto(url + "#banking/p4/settlement/worker/blueprint");
    await p.locator(".perspectives a").filter({ hasText: "Consumers" }).click();
    await p.locator(".ci-node").filter({hasText:"Orders Architecture · 1.0.0"}).click();
    await click('.ci-path a[href$="/S3/orders-batch"]');
    await see(".cw-node[aria-pressed=true]", "Reporting");
    await p.goBack();
    await title("Private Worker");
    await p.reload();
    await title("Private Worker");
    await p.goto(url + "#banking/p4/settlement/worker/contract/overview");
    await see(".ex-links", "settlement-v2");
    await p
      .locator(".trail a")
      .filter({ hasText: "Commercial Banking" })
      .click();
    await p.getByText("Information flow", { exact: true }).click();
    await see(".bk-board", "Transaction Completed");
    await p
      .locator(".bk-node")
      .filter({ hasText: "Settlement Worker" })
      .first()
      .click();
    await p.getByText("Open Settlement Processing").click();
    await title("Settlement Processing");
    assert(p.url().includes("banking/p4/settlement/worker/application"));
    await p.goto(url + "#ecommerce/p3/orders/api/application");
    await p.locator(".perspectives a").filter({ hasText: "Workflows" }).click();
    await see(".wf-main", "Place Order");
    await p
      .locator(".perspectives a")
      .filter({ hasText: "Architecture" })
      .click();
    await title("Orders");
    for (const width of [390, 1050, 1440]) {
      await p.setViewportSize({ width, height: 844 });
      for (const path of [
        "banking/p3/transaction/publisher",
        "ecommerce/p3/orders/api",
      ]) {
        for (const level of [
          "platform",
          "application",
          "contract",
          "blueprint",
        ]) {
          await p.goto(url + "#" + path + "/" + level);
          await p.reload();
          await p.waitForSelector(".ex-canvas");
          assert(
            !(await p.evaluate(() =>
              [
                document.documentElement,
                ...document.querySelectorAll(".ex-canvas,.ex-side"),
              ].some((el) => el.scrollWidth > el.clientWidth + 1),
            )),
            width + " " + p.url(),
          );
        }
      }
    }
    assert.deepEqual(errors, []);
    console.log(
      "All six round trips, shared consumer jump, nested diagrams, Back, reload and responsive checks passed.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
