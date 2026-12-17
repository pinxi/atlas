const { chromium, expect } = require("@playwright/test");
async function run() {
  if (!process.env.ISOLATED_BLUEPRINT_TEST)
    throw Error("Use just test-blueprints with a disposable database");
  const b = await chromium.launch();
  try {
    const p = await b.newPage({ viewport: { width: 1360, height: 850 } });
    p.setDefaultTimeout(5000);
    const base = "http://web";
    const workspace = async () =>
      (await p.request.get(base + "/api/explorer")).json();
    const before = await workspace();
    for (const bp of Object.values(before.catalog))
      expect(bp.metadata.owner).toBeTruthy();
    const version = p.getByLabel("Blueprint version");
    const variant = p.getByLabel("Variant", { exact: true });
    await p.goto(base + "/#ecommerce/p2/orders/api/blueprint/overview/lookup");
    await expect(version).toHaveValue("0.9.1");
    await expect(variant).toHaveValue("private-api");
    await expect(variant.locator("option")).toHaveText([
      "Compute",
      "Private API",
      "Private Worker",
      "Public API",
      "Public Web",
    ]);
    await expect(version.locator("option")).toHaveText([
      "v1.1.0",
      "v1.0.0",
      "v0.9.1",
    ]);
    await variant.selectOption("private-worker");
    await expect(p.locator("h1")).toHaveText("Private Worker");
    await expect(version).toHaveValue("1.0.0");
    await expect(p.locator(".ex-services button")).toHaveCount(6);
    await expect(p.locator(".ex-side pre")).toContainText("Private Worker");
    await variant.selectOption("private-api");
    await expect(p.locator(".ex-services button")).toHaveCount(9);
    await version.selectOption("0.9.1");
    await expect(p).toHaveURL(/p2\/orders\/api\/blueprint\/overview\/lookup$/);
    await expect(p.locator(".ex-side pre")).toContainText("0.9.1");
    await p.reload();
    await expect(version).toHaveValue("0.9.1");
    await p.goto(base + "/#ecommerce/p3/orders/api/blueprint");
    await p.locator(".bp-overview").click();
    const record = p.locator(".bp-record");
    await expect(record).toContainText("Approved (example)");
    await p.getByLabel("Blueprint version").selectOption("1.1.0");
    await expect(record).toContainText("In review");
    const submit = async (data) =>
      p.request.post(base + "/api/blueprints/next/reviews", { data });
    const sample = {
      version: "1.1.0",
      expectedCount: 1,
      actor: "Example Reviewer",
      effectiveOn: new Date().toISOString().slice(0, 10),
      reference: "EXAMPLE-234",
      notes: "Testing only",
      status: "Approved",
    };
    expect((await submit({ ...sample, actor: " " })).status()).toBe(400);
    expect((await submit({ ...sample, recordedAt: "spoof" })).status()).toBe(
      400,
    );
    expect((await submit({ ...sample, reviewBy: "2000-01-01" })).status()).toBe(
      400,
    );
    expect((await submit({ ...sample, version: "1.0.0" })).status()).toBe(409);
    await p.setViewportSize({ width: 390, height: 844 });
    await p.getByText("Record review", { exact: true }).click();
    await p.getByLabel("Review status").selectOption("Approved");
    await p.getByLabel("Reviewer or board").fill(sample.actor);
    await p.getByLabel("Decision reference").fill(sample.reference);
    await p.getByLabel("Decision notes").fill(sample.notes);
    expect(
      await record.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBeTruthy();
    await p.getByText("Save review", { exact: true }).click();
    await expect(record).toContainText("Review recorded.");
    await p.reload();
    await expect(record.locator("article")).toHaveCount(2);
    await expect(record.locator("article").first()).toContainText(
      sample.reference,
    );
    expect((await submit(sample)).status()).toBe(409);
    const after = await workspace();
    const last = after.catalog.next.metadata.reviews.pop();
    expect(last.recordedAt).toBeTruthy();
    expect(last.actor).toBe(sample.actor);
    expect(after.catalog).toEqual(before.catalog);
    expect(after.consumers).toEqual(before.consumers);
    console.log(
      "Metadata records, validation, append, stale writes, version isolation, mobile and reload passed",
    );
  } finally {
    await b.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
