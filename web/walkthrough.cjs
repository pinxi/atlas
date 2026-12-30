const assert = require("node:assert/strict");
const { chromium, expect } = require("@playwright/test");

const isolated = process.argv[2] === "orders";
const base = isolated
  ? "http://" + process.env.ATLAS_ISOLATED_WEB
  : process.env.ATLAS_DESKTOP === "1" ? "http://127.0.0.1:18081" : "http://web";
const endpoint = base + "/api/decisions";

async function read() {
  const response = await fetch(endpoint);
  assert(response.ok, "Cannot read catalog");
  return response.json();
}

async function banking({ page, open, initial, preview }) {
  const stream = "Platform/enterprise-messaging#stream";
  const event = "Information/transaction-completed";
  const publisher = "Application/transaction#publisher";
  const settlement = "Application/settlement#processor";
  const monitor = "Application/fraud#monitor";
  const subscribers = [
    "Application/operations#triage",
    "Application/orders#review",
  ];
  await open("Platforms/banking/current/information");
  const edge = (a, b) =>
    page.locator(`.rg-edge[data-from="${a}"][data-to="${b}"]`);
  await expect(edge(event, settlement)).toContainText("via Transaction Stream");
  await open("Platforms/enterprise-messaging/current/architecture");
  await expect(page.locator(".page-title h1")).toHaveText(
    "Enterprise Messaging",
  );
  await expect(edge(publisher, stream)).toContainText("Publish");
  for (const consumer of [monitor, settlement, ...subscribers]) {
    await expect(
      edge(consumer, stream).filter({ hasText: "Subscribe" }),
    ).toBeVisible();
  }

  const access = (edges) =>
    edges
      .filter((e) => e.type === "BINDS_TO" && e.to === stream)
      .map((e) => e.from + " " + e.properties.access)
      .sort();
  const paths = initial.edges
    .filter(
      (e) =>
        e.properties?.via === stream &&
        [event, "Information/fraud-alert"].includes(e.to),
    )
    .map((e) => [e.from, e.properties.field, e.to]);
  console.log(
    "Information via",
    stream,
    paths,
    "Reverse lookup",
    access(initial.edges),
  );
  for (const [source, field, info] of [
    [publisher, "produces", event],
    [settlement, "consumes", event],
    [monitor, "consumes", event],
    [monitor, "produces", "Information/fraud-alert"],
    ...subscribers.map((id) => [id, "consumes", "Information/fraud-alert"]),
  ]) {
    assert(
      paths.some(([a, b, c]) => a === source && b === field && c === info),
      source,
    );
    assert(
      access(initial.edges).includes(
        source + (field === "produces" ? " publish" : " subscribe"),
      ),
      source,
    );
  }
  const increase = await preview("messaging-partitions");
  const change = increase.changes.find((c) => c.key === stream);
  console.log(
    "Partition change",
    change,
    "target access",
    access(increase.edges),
  );
  assert.equal(change.before.configuration.partitions, 12);
  assert.equal(change.after.configuration.partitions, 24);
  assert.equal(change.before.blueprint, change.after.blueprint);
  assert.deepEqual(access(increase.edges), access(initial.edges));
  assert.deepEqual(increase.issues, []);
  const loss = await preview("messaging-subscription-loss");
  const blocked = loss.impact
    .filter((i) => i.status === "Blocked")
    .map((i) => i.subject)
    .sort();
  const checkout = loss.edges.find(
    (e) =>
      e.type === "BINDS_TO" &&
      e.from === "Application/orders#api" &&
      e.to === "Application/fraud#api",
  );
  console.log("Blocked", blocked, "retained", checkout);
  assert.deepEqual(blocked, [...subscribers, settlement, monitor].sort());
  assert.equal(checkout?.properties.access, "invoke");
  await expect(page.locator(".dc-main")).toContainText("Settlement");
  await expect(
    page.locator(".dc-finding").filter({ hasText: "Blocked" }).first(),
  ).toBeVisible();
}

async function orders({ page, preview, initial }) {
  const yaml = require("yaml");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const editor = page.getByLabel("Contract specification");
  const id = "orders-secrets";
  const api = "Application/orders#api";
  const before = initial.current;
  assert(
    !initial.history.some((h) => h.contract.id === id),
    "Expected a fresh Orders example",
  );
  const original = await preview(id, "Agreement");
  const draft = yaml.parse(await editor.inputValue());
  assert.equal(draft.target.bindings.length, 1);
  assert.equal(draft.target.bindings[0].from, api);
  assert(
    original.impact.some((i) => i.subject === api && i.status === "Unknown"),
  );
  let proposal;
  for (const hours of [24, 1]) {
    draft.target.bindings[0].configuration = { secretLifetimeHours: hours };
    await editor.fill(yaml.stringify(draft));
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url() === endpoint + "/preview" &&
          r.request().postDataJSON().contract.specification.target.bindings[0]
            .configuration?.secretLifetimeHours === hours,
      ),
      button("Preview").click(),
    ]);
    proposal = await response.json();
    await expect(page.getByRole("status")).toHaveText("Preview updated");
    const term = proposal.conditions.find(
      (c) => c.subject === api && c.id === "secret-lifetime",
    );
    assert.equal(term.maximumHours, 1);
    assert.equal(term.status, hours === 24 ? "Conflict" : "Required");
    assert.equal(
      proposal.impact.some((i) => i.status === "Conflict"),
      hours === 24,
    );
    console.log(
      "Preview",
      hours,
      hours === 1 ? "hour" : "hours",
      term.status,
      term.path,
    );
    const unchanged = await read();
    assert.equal(unchanged.sequence, initial.sequence);
    assert.deepEqual(unchanged.current, before);
  }
  assert.equal(
    proposal.target.implementations[api].configuration.secretLifetimeHours,
    1,
  );
  assert(
    before.implementations["Application/orders#hosting"] &&
      before.bindings[api + "|hosting"],
  );
  assert.deepEqual(
    proposal.target.implementations["Application/orders#hosting"],
    before.implementations["Application/orders#hosting"],
  );
  assert.deepEqual(
    proposal.target.bindings[api + "|hosting"],
    before.bindings[api + "|hosting"],
  );
  let sequence = initial.sequence;
  for (const [label, action, phase] of [
    ["Save draft", "save", "Assess"],
    ["Build", "build", "Build"],
    ["Validate", "validate", "Validate"],
    ["Release", "release", "Released"],
  ]) {
    if (action === "release") page.once("dialog", (d) => d.accept());
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url() === endpoint + "/" + action),
      button(label).click(),
    ]);
    assert(response.ok(), action + " failed " + response.status());
    await expect(page.locator(".page-title")).toContainText(phase);
    const state = await read();
    assert.equal(state.sequence, ++sequence);
    assert.equal(state.history.at(-1).contract.lifecycle.status, phase);
    const selected = state.current.implementations[api];
    if (phase === "Released") {
      assert.deepEqual(selected, proposal.target.implementations[api]);
      assert.deepEqual(state.current.bindings, before.bindings);
      assert.deepEqual(state.current.implementations, {
        ...before.implementations,
        [api]: selected,
      });
    } else assert.deepEqual(state.current, before);
    console.log(phase, sequence, selected);
  }
  await page.reload();
  await expect(page.locator(".page-title")).toContainText("Released");
  const replay = await (await fetch(endpoint + "/" + sequence)).json();
  assert.deepEqual(replay.contract.specification, draft);
  console.log(
    "Reopened",
    page.url(),
    "hosting retained",
    before.implementations["Application/orders#hosting"],
  );
}

async function risk({ page, preview }) {
  const simulation = "Application/risk#simulation";
  let common;
  for (const [id, feature] of [
    ["market-risk-gpu", "gpu"],
    ["market-risk-memory", "highMemory"],
  ]) {
    const result = await preview(id, "Dependencies");
    const cluster = result.target.implementations["Application/risk#cluster"];
    const terms = result.conditions.filter((c) => c.subject === simulation);
    const spec = result.contract.specification;
    const parity = spec.inputs.requirements.find(
      (r) => r.id === "simulation-parity",
    );
    console.log(
      id,
      cluster,
      terms.map((c) => [c.id, c.status]),
      parity,
    );
    assert.equal(spec.alternativeGroup, "market-risk-compute");
    assert.deepEqual(cluster.configuration, { [feature]: true });
    assert(
      terms.some((c) => c.id === "container-image" && c.status === "Required"),
    );
    assert.equal(
      terms.some((c) => c.id === "gpu-runtime"),
      feature === "gpu",
    );
    await expect(page.locator(".dc-main")).toContainText(
      "signed container image",
    );
    if (feature === "gpu")
      await expect(page.locator(".dc-main")).toContainText(
        "accelerator runtime",
      );
    else
      await expect(page.locator(".dc-main")).not.toContainText(
        "accelerator runtime",
      );
    assert(parity.appliesTo.includes(simulation));
    assert.match(parity.description, /fixed market snapshot/);
    assert.match(parity.criteria[0].description, /20 minutes.*0\.1 percent/);
    assert(
      parity.criteria[0].evidence.includes("Monte Carlo benchmark comparison"),
    );
    if (common) assert.deepEqual(parity, common);
    common = parity;
  }
  console.log(
    "Performance unverified. Request a Monte Carlo benchmark for each option.",
  );
}

async function main() {
  const run = new Map([
    ["banking", banking],
    ["orders", orders],
    ["risk", risk],
    ["okta", require("./okta.cjs").okta],
  ]).get(process.argv[2]);
  assert(run, "Unknown walkthrough");
  if (isolated) {
    const ip = process.env.ATLAS_ISOLATED_WEB;
    assert(
      require("node:net").isIPv4(ip || ""),
      "Missing verified endpoint. Use just walkthrough orders",
    );
    const project = process.env.ATLAS_RUN || "";
    assert.match(project, /^atlas-walk-[a-f0-9]{32}$/);
    for (const host of ["web", project + "-web-1"]) {
      const addresses = await require("node:dns/promises").lookup(host, {
        all: true,
        family: 4,
      });
      assert.deepEqual(
        addresses.map((a) => a.address),
        [ip],
        "Ambiguous isolated endpoint",
      );
    }
  }
  const initial = await read();
  console.log("Catalog sequence", initial.sequence);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 960 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(9000);
    await page.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const allowedWrite =
        isolated &&
        /^\/api\/decisions\/(save|build|validate|release)$/.test(
          url.pathname,
        ) &&
        request.method() === "POST" &&
        request.postDataJSON().contract.id === "orders-secrets";
      if (
        url.origin === base &&
        (request.method() === "GET" ||
          allowedWrite ||
          (request.method() === "POST" &&
            url.pathname === "/api/decisions/preview"))
      )
        return route.continue();
      errors.push("Refused " + request.method() + " " + url.pathname);
      return route.abort();
    });
    async function open(path) {
      console.log("#entities/" + path);
      await page.goto(base + "/#entities/" + path);
    }
    async function preview(id, view = "Impact") {
      const response = page.waitForResponse(
        (r) =>
          r.url() === endpoint + "/preview" &&
          r.request().postDataJSON().contract.id === id,
      );
      await open("Contracts/" + id + "/1/" + view);
      const result = await (await response).json();
      assert.equal(result.contract.id, id);
      assert.equal(
        result.sequence,
        initial.sequence,
        "Catalog changed during preview",
      );
      await expect(page.locator(".page-title h1")).toHaveText(
        result.contract.name,
      );
      return result;
    }
    await run({ page, open, initial, preview, endpoint });
    if (!isolated) {
      const after = await read();
      assert.equal(after.sequence, initial.sequence);
      assert.deepEqual(after.current, initial.current);
      assert.deepEqual(after.history, initial.history);
      console.log("Verified unchanged catalog at", after.sequence);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error.message.slice(0, 1200));
  process.exitCode = 1;
});
