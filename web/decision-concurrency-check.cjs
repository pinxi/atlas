// This test releases competing agreements. Run in the disposable stack only.
const assert = require("node:assert/strict");
const base = (process.env.BASE_URL || "http://web") + "/api/decisions";

async function verify() {
  if (process.env.ISOLATED_RECORD_TEST !== "1") return;
  const index = await (await fetch(base)).json();
  let sequence = index.sequence;
  const example = (id) => index.examples.find((c) => c.id === id);

  async function submit(action, contract, expected = 200, at = sequence) {
    const res = await fetch(base + "/" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contract,
        sequence: at,
        baseline: contract.baselineSequence || at,
      }),
    });
    const result = await res.json();
    assert.equal(
      res.status,
      expected,
      action + " " + contract.id + ": " + result.error,
    );
    if (res.ok) {
      assert.equal(
        result.sequence,
        action === "preview" ? sequence : sequence + 1,
      );
      sequence = result.sequence;
    }
    return result;
  }

  async function prepare(id) {
    const baseline = sequence;
    const build = await submit("build", example(id));
    assert.equal(build.contract.lifecycle.status, "Build");
    assert.equal(build.contract.baselineSequence, baseline);
    assert.match(build.contract.comparisonDate, /^\d{4}-\d{2}-\d{2}$/);
    const validation = await submit("validate", build.contract);
    assert.equal(validation.contract.lifecycle.status, "Validate");
    assert.equal(validation.contract.baselineSequence, baseline);
    assert.equal(
      validation.contract.comparisonDate,
      build.contract.comparisonDate,
    );
    assert.deepEqual(validation.current, build.current);
    return validation;
  }

  // Validate all three against the same production state. Once the partition
  // increase ships, the other MSK proposal conflicts. Returns is independent.
  const partitions = await prepare("messaging-partitions");
  const upgrade = await prepare("messaging-compatible-provider");
  const membership = await prepare("ecommerce-returns-onboarding");
  assert.deepEqual(membership.current, index.current);
  const edited = { ...partitions.contract, name: "Changed after validation" };
  const frozen = await submit("release", edited, 400);
  assert.match(frozen.error, /frozen agreement/);
  const first = await submit("release", partitions.contract);
  assert.equal(first.contract.lifecycle.status, "Released");
  await submit("release", upgrade.contract, 409, membership.sequence);
  const conflict = await submit("release", upgrade.contract, 422);
  assert.match(conflict.error, /concurrent change/);
  const merged = await submit("release", membership.contract);
  assert.equal(merged.sequence, first.sequence + 1);
  assert.deepEqual(merged.beforeRelease, first.current);
  assert.deepEqual(merged.agreed, index.current);
  const prior = await (await fetch(base + "/" + merged.sequence)).json();
  assert.deepEqual(prior.beforeRelease, first.current);
  assert.deepEqual(
    merged.current.implementations,
    first.current.implementations,
  );
  assert.deepEqual(merged.current.bindings, first.current.bindings);
  assert.ok(
    merged.current.records[
      "Platform/ecommerce"
    ].specification.includes.includes("Application/returns"),
  );
  const replay = await (await fetch(base + "/" + partitions.sequence)).json();
  assert.deepEqual(replay.current, index.current);

  // Reporting was released in the preceding Orders journey. Its logical
  // requirement reuses the existing path. Billing only shares the provider.
  const report = "Application/orders#reporting";
  const provider = "Platform/enterprise-database#relational";
  const lost = await submit("preview", example("enterprise-database-change"));
  assert.ok(
    lost.impact.some(
      (r) =>
        r.path.join(" > ") ===
        [report, "Application/orders#ledger", provider].join(" > "),
    ),
  );
  assert.ok(
    lost.exposure.some((r) => r.subject === "Application/billing#ledger"),
  );
  assert.ok(
    !lost.impact.some((r) => r.subject.startsWith("Application/billing")),
  );

  const rds = await prepare("enterprise-database-rds");
  // Fraud Ledger also depends on the shared database. Alert subscribers
  // rely on the message stream and do not inherit its database assessment.
  assert.deepEqual(rds.reviews.flatMap((r) => r.subjects).sort(), [
    "Application/fraud#api",
    "Application/fraud#monitor",
    "Application/orders#api",
    report,
  ]);
  assert.ok(rds.reviews.every((r) => r.status === "Reassess"));
  const released = await submit("release", rds.contract);
  assert.equal(
    released.current.implementations[provider].blueprint,
    "Blueprint/managed-rds/2.0.0",
  );
  assert.deepEqual(released.current.bindings, merged.current.bindings);
  const reporting =
    released.current.records["Application/orders"].specification.components
      .reporting;
  assert.ok(
    reporting.requires.some(
      (need) =>
        need.target === "Application/orders#ledger" &&
        need.capabilities?.includes("Capability/read-scaling"),
    ),
  );
  console.log(
    "Verified competing releases, historical replay and RDS support for Reporting",
  );
}
verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
