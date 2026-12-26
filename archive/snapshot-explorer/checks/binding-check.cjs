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
    for (const version of ["1.0.0", "1.1.0"]) {
      const path = base + "/api/entities/Contract/banking/" + version;
      const record = await (await page.request.get(path)).json();
      const data = { version, sequence: record.audit.sequence, from: "settlement/settlement-worker", input: "broker", group: "blocked", expectedGroup: before.p4 };
      assert.equal((await page.request.put(url, { data })).status(), 409);
      assert.equal((await page.request.put(url, { data: {...data, input:"other"} })).status(), 400);
      assert.deepEqual(await (await page.request.get(path)).json(), record);
    }
    await page.goto(
      base + "/#banking/p4/settlement/worker/platform!flow/p4/event",
    );
    await page.getByText("Consumer group · " + before.p4 + " · Published (read-only)").waitFor();
    assert.equal(await page.getByRole("button", {name:"Save to P4 draft"}).count(), 0);
    assert.deepEqual(await read(), before);
    console.log("Published and superseded Banking revisions protected.");
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
