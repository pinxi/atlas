const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const url =
  (process.env.BASE_URL || "http://web") +
  "/#ecommerce/p3/orders/api/application!";
async function run() {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 1360, height: 850 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(2800);
    const click = async (text) =>
      p.getByText(text, { exact: true }).first().click();
    const check = async (selector, text) =>
      p.locator(selector).filter({ hasText: text }).first().waitFor();
    await p.goto(url + "application/structure/target/private/api");
    await click("Walk through Orders");
    for (const [i, expected] of [
      "Orders API",
      "Validate order",
      "Order Record",
      "Enterprise Oracle",
      "Regional HA",
      "reader",
      "sslmode=verify-full",
      "Private API",
      "Private API",
      "Auto Scaling",
      "Auto Scaling",
      "10",
      "6",
    ].entries()) {
      await check(".ex-tour b", i + 1 + " / 13");
      await check(
        i === 1
          ? ".wf-inspector"
          : i < 3
            ? ".ex-side"
            : i < 11
              ? ".oc-inspector"
              : ".oc-steps",
        expected,
      );
      if (i === 10)
        assert.equal(
          await p.locator(".oc-consumers").first().locator("a").count(),
          0,
        );
      await click(i === 12 ? "Finish" : "Next");
    }
    await p.reload();
    await check(".oc-steps", "Effective max6");
    await p.goBack();
    await check(".oc-steps", "Effective max10");
    await p.goto(url + "contract/bindings/hybrid/private/batch-database");
    await check(".oc-inspector pre", "writer");
    await p.getByLabel("Platform snapshot").selectOption("p3");
    await check(".oc-inspector pre", "reader");
    await p.goto(url + "application/structure/target/private/api");
    await click("Open specification");
    await click("Open Private API");
    await click("Composition");
    await p.getByRole("button", { name: /^Auto Scaling/ }).first().click();
    await click("Trace impact to Orders");
    await p
      .locator(".oc-consumers")
      .nth(2)
      .getByText("Orders API", { exact: true })
      .click();
    await check(".perspectives [aria-current=page]", "Realization");
    await check(".oc-main", "Orders API");
    await p.getByRole("link", { name: "Logical component", exact: true }).click();
    await check(".ex-side", "Orders API");
    for (const w of [1440, 1024, 390]) {
      await p.setViewportSize({ width: w, height: 844 });
      await p.reload();
      for (const section of ["application", "contract", "blueprint"]) {
        await p.goto(url.split("!")[0].replace(/application$/, section==="contract"?"contract/overview":section));
        await p
          .locator(".ex-title h1")
          .filter({
            hasText:
              section === "application"
                ? /^Orders$/
                : section === "contract"
                  ? "Orders architecture"
                  : "Private API",
          })
          .waitFor();
        const links = await p.locator(".perspectives a").allTextContents();
        for (const link of links) {
          await p
            .locator(".perspectives a")
            .getByText(link, { exact: true })
            .click();
          await p
            .locator(".perspectives a[aria-current=page]")
            .filter({ hasText: link })
            .waitFor();
          const overflow = await p.evaluate(() =>
            [
              document.documentElement,
              ...document.querySelectorAll(
                ".oc-main,.oc-inspector,.wf-main,.ex-side,.ex-canvas",
              ),
            ].some((el) => el.scrollWidth > el.clientWidth + 2),
          );
          assert(!overflow, w + " " + section + " " + link);
        }
      }
    }
    assert.deepEqual(errors, []);
    console.log(
      "Orders walkthrough, state isolation, navigation, reverse impact, Banking links and responsive views passed",
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
