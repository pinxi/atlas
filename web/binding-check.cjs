const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.BASE_URL || "http://web";

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(5000);
  const url = base + "/api/banking/p4/consumer-group";
  const read = async () => {
    const res = await page.request.get(base + "/api/explorer");
    assert.ok(res.ok());
    const data = await res.json();
    return Object.fromEntries(
      data.scopes
        .filter((s) => s.Platform === "banking")
        .map((s) => [s.Pin, s.Bindings.find((b) => b[0] === "settlement")[4]]),
    );
  };
  const before = await read();
  try {
    assert.equal(
      (await page.request.put(url, { data: { group: "bad group" } })).status(),
      400,
    );
    assert.equal(
      (
        await page.request.put(url.replace("p4", "p1"), {
          data: { group: "missing" },
        })
      ).status(),
      404,
    );
    await page.goto(
      base + "/#banking/p4/settlement/worker/platform!flow/p4/event",
    );
    const input = page.getByLabel("Consumer group", { exact: true });
    assert.equal(await input.inputValue(), before.p4);
    const group = "test-" + Date.now();
    await input.fill(group);
    await Promise.all([
      page.waitForEvent("load"),
      page.getByRole("button", { name: "Save to P4" }).click(),
    ]);
    assert.equal(await input.inputValue(), group);
    assert.deepEqual(await read(), { ...before, p4: group });
    await page.goto(base + "/#banking/p4/settlement/worker/contract/overview");
    await page.locator(".ex-links").filter({ hasText: group }).waitFor();
    console.log("Scoped edit, validation, reload and contract binding passed.");
  } finally {
    const restored = await page.request.put(url, {
      data: { group: before.p4 },
    });
    await browser.close();
    assert.ok(restored.ok());
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
