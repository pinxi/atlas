// Run with the browser checks via node topic-impact-check.cjs.
const assert = require("node:assert/strict");
const { buildSync } = require("esbuild");
const bundle = buildSync({
  stdin: {
    contents: `
      export { contractDelta } from "./src/enterprise/contract-delta";
      export { planImpact } from "./src/enterprise/plan-impact";
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
});
const compiled = { exports: {} };
new Function("module", bundle.outputFiles[0].text)(compiled);
const { contractDelta, planImpact } = compiled.exports;
const event = {
  kind: "InformationObject",
  id: "completed",
  version: "1.0.0",
  name: "Transaction Completed",
};
const pin = "InformationObject/completed/1.0.0";
const state = {
  id: "base",
  role: "baseline",
  applications: ["Application/test/1.0.0"],
  implementations: [
    {
      id: "cluster",
      name: "Shared MSK",
      externalRef: { id: "cluster" },
      blueprint: "msk",
    },
    ...["publisher", "worker", "other"].map((id) => ({
      id,
      name: id,
      subjects: ["Application/test#" + id],
      blueprint: "worker",
    })),
  ],
  representations: ["transactions", "archive"].map((id) => ({
    id,
    role: "transport",
    object: pin,
    implementation: "cluster",
    configuration: { topic: id, partitions: 12 },
  })),
  bindings: ["publisher", "worker", "other"].map((from) => ({
    from,
    to: "cluster",
    input: "broker",
    output: "endpoint",
    representation: from === "other" ? "archive" : "transactions",
  })),
};
const app = {
  kind: "Application",
  id: "test",
  version: "1.0.0",
  specification: {
    components: [
      { id: "publisher", produces: [pin] },
      { id: "worker", consumes: [pin] },
      { id: "other", consumes: [pin] },
    ],
  },
};
const target = structuredClone(state);
target.id = "target";
target.role = "target";
target.representations[0].configuration.partitions = 24;
const contract = {
  kind: "Contract",
  id: "plan",
  version: "1.0.0",
  specification: { states: [state, target] },
};
const all = [app, event, contract];
const { rows, changes } = contractDelta(
  state,
  target,
  contract.specification,
  all,
);
assert.equal(changes.length, 1);
assert.equal(changes[0].representation, "transactions");
const hits = planImpact(all, state, target, rows, changes, contract);
const role = (name) => hits.find((h) => h.name === name)?.classification;
assert.equal(role("Transaction Completed"), undefined);
assert.equal(role("transactions"), "Changed");
assert.equal(role("Shared MSK"), "Supporting");
assert.equal(role("publisher"), "Direct");
assert.equal(role("worker"), "Direct");
assert.equal(role("other"), undefined);
console.log(
  "Topic partition impact isolated from another topic carrying the same event",
);

// A derived transport must not duplicate an implementation change or widen its scope.
const first = structuredClone(state);
first.implementations.push(...first.representations.map(r => ({
  name: r.id, id: r.id, blueprint: "topic", configuration: r.configuration,
  subjects: ["Platform/test#" + r.id],
})));
for (const r of first.representations) r.implementation = r.id;
for (const b of first.bindings) b.to = b.representation;
first.bindings.push({ from: "transactions", to: "cluster", input: "broker" });
const second = structuredClone(first);
second.representations[0].configuration.partitions = 24;
const delta = contractDelta(first, second, contract.specification, all);
assert.deepEqual(delta.changes.map(c=>c.category), ["Configuration"]);
assert.equal(delta.rows.find(r=>r.name==="transactions").status, "Changed");
const impacts = planImpact(all, first, second, delta.rows, delta.changes, contract);
const status = name => impacts.find(h => h.name === name)?.classification;
assert.equal(status("transactions"), "Changed");
assert.equal(status("Transaction Completed"), undefined);
assert.equal(status("Shared MSK"), "Supporting");
assert.equal(status("publisher"), "Direct");
assert.equal(status("worker"), "Direct");
assert.equal(status("other"), undefined);

// A logical exchange alone does not prove a write. Count both directions
// of the comparison, preserve the publisher's two paths and isolate recovery.
const ledger = {
  ...state, representations: [{ object: pin, implementation:"db", role:"primary" }],
  implementations: [
    ...state.implementations.slice(1),
    { id:"db", name:"Ledger", blueprint:"legacy" },
    { id:"standby", name:"Recovery", blueprint:"replica" },
  ],
  bindings: [
    { from:"publisher", to:"db", input:"database", output:"writer" },
    { from:"worker", to:"db", input:"database", output:"reader" },
    { from:"standby", to:"db", input:"replicationSource", output:"replicationEndpoint",
      properties:{ mode:"asynchronous" } },
  ]
};
const migrated = structuredClone(ledger);
migrated.implementations.find(r=>r.id==="db").blueprint="new";
migrated.bindings.shift();
const differences = contractDelta(ledger,migrated,contract.specification,all);
const direct = planImpact(all,ledger,migrated,differences.rows,
  differences.changes.filter(c=>c.category==="Implementation"),contract);
const writer = direct.filter(h=>h.name==="publisher");
assert.equal(direct.find(h=>h.name==="Recovery"), undefined);
assert.equal(writer.length,1);
assert.equal(writer[0].classification,"Direct");
assert.match([...writer[0].reasons].join(" "),/writer/);
const reader = direct.find(h=>h.name==="worker");
assert.equal(reader.classification,"Direct");
assert.deepEqual(reader.parents, new Set(["db",pin]));
assert.match([...reader.reasons].join(" "),/reader/);
console.log("Direct binding evidence survives removed endpoints and parallel functional paths");
