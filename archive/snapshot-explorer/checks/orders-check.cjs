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
    const catalog = (await (await p.request.get((process.env.BASE_URL || "http://web")+"/api/explorer")).json()).catalog;
    const max = String(catalog.next.effective.configuration.max);
    const target = String(catalog.private.effective.configuration.max);
    assert.notEqual(max, target);
    await p.goto(url + "contract/configuration/proposal/next/api");
    await check(".oc-steps", "Effective max"+max);
    await p.goto(url + "contract/configuration/target/private/api");
    await p.reload();
    await check(".oc-steps", "Effective max"+target);
    await p.goBack();
    await check(".oc-steps", "Effective max"+max);
    await p.goto(url + "contract/bindings/hybrid/private/batch-database");
    await check(".oc-inspector pre", "writer");
    await p.getByLabel("Platform snapshot").selectOption("p3");
    await check(".oc-inspector pre", "reader");
    await p.goto(url + "application/structure/target/private/api");
    await click("Open Orders API in S3");
    await p.waitForURL(/Contracts\/orders\/1.0.0\/Architecture\/Definition\/S3\/orders-api/);
    await p.goto(url.split("!")[0].replace(/application$/, "contract/overview"));
    await click("Open Private API");
    await click("Composition");
    await p.getByRole("button", { name: /^Auto Scaling/ }).first().click();
    await click("Trace resource consumers");
    await p
      .locator(".oc-consumers")
      .nth(2)
      .getByText("Orders API", { exact: true })
      .click();
    await check(".perspectives [aria-current=page]", "Implementation");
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
      "Orders state isolation, navigation, reverse impact, Banking links and responsive views passed",
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
