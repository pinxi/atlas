const assert = require("node:assert/strict");
const { expect } = require("@playwright/test");

const staff = "Application/operations#web";
const store = "Application/orders#web";
const orders = "Application/orders#api";
const billing = "Application/billing#api";
const marketing = "Application/marketing#site";
const access = {
  [staff]: "Internal",
  [store]: "Internet-facing",
  "Application/operations#api": "Internal",
  "Application/returns#api": "Internal",
  "Application/transaction#api": "Internal",
};

function contract(id, subjects) {
  const logical = {};
  for (const subject of subjects) {
    const external = access[subject] === "Internet-facing";
    const criterion = external
      ? "Deny access until the Okta session satisfies MFA, including after internal SSO."
      : subject === staff
        ? "Require Okta SSO and preserve stronger controls."
        : "Verify delegated Okta identity for user access. Test service calls separately without a browser prompt.";
    logical[subject] = {
      inputs: {
        requirements: [
          {
            id: external ? "okta-external" : "okta-internal",
            description: external
              ? "Require Okta SSO and MFA for external user access."
              : "Require Okta SSO for internal user access.",
            criteria: [
              { description: criterion, evidence: ["Sign-in test results"] },
            ],
          },
        ],
      },
    };
  }
  return {
    kind: "Contract",
    id,
    name: id,
    version: "1",
    specification: {
      baseline: { source: "current" },
      scopes: subjects,
      target: { logical },
    },
  };
}

function assertBinding(edges, from, to, access) {
  assert(
    edges.some(
      (e) =>
        e.from === from &&
        e.to === to &&
        e.type === "BINDS_TO" &&
        e.properties?.access === access,
    ),
    `Missing ${access} binding from ${from} to ${to}`,
  );
}

function verify(initial, subjects, result) {
  assert.equal(result.sequence, initial.sequence);
  assert.equal(result.baseline, initial.sequence);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(
    result.changes.map((c) => c.key).sort(),
    [...subjects].sort(),
  );
  assert.deepEqual(
    result.target.bindings,
    initial.current.bindings,
    "Binding drift",
  );
  assert.deepEqual(
    result.target.implementations,
    initial.current.implementations,
  );
  for (const subject of subjects) {
    const external = subject === store;
    const id = external ? "okta-external" : "okta-internal";
    const terms = result.controls.filter((c) => c.subject === subject);
    assert.equal(terms.length, 1, `Expected one term for ${subject}`);
    const [term] = terms;
    assert.equal(term.id, id, `Expected ${id} for ${subject}`);
    assert.equal(term.status, "Required", subject);
    if (external) {
      // Pin the expected obligation independently of contract()'s wording.
      assert.equal(
        term.description,
        "Require Okta SSO and MFA for external user access.",
        "Storefront MFA requirement",
      );
      assert.deepEqual(
        term.criteria?.map((c) => c.description),
        [
          "Deny access until the Okta session satisfies MFA, including after internal SSO.",
        ],
        "Storefront MFA denial criterion",
      );
    } else {
      assert.match(term.description, /Okta SSO/);
    }
  }
  assert.equal(result.controls.length, subjects.length, "Control outside the requested scope");
  assertBinding(result.edges, store, orders, "invoke");
  assertBinding(result.edges, orders, billing, "invoke");
}

async function okta({ page, open, initial, endpoint }) {
  const { records, implementations } = initial.current;
  const found = {};
  const anonymous = {};
  const unknown = [];
  for (const [key, record] of Object.entries(records)) {
    if (!["Application", "Platform"].includes(record.kind)) continue;
    for (const id of Object.keys(record.specification?.components ?? {})) {
      const subject = key + "#" + id;
      const bp = implementations[subject]?.blueprint;
      const { ingress, viewerAccess } = records[bp]?.specification?.architecture ?? {};
      if (["Internal", "Internet-facing"].includes(ingress))
        (viewerAccess === "Anonymous" ? anonymous : found)[subject] = ingress;
      else if (ingress !== "Disabled") unknown.push(subject);
    }
  }
  console.log(
    "Sign-in scope",
    found,
    "Anonymous access outside sign-in scope",
    anonymous,
    "Unclassified by direct Blueprint",
    unknown,
  );
  assert.deepEqual(found, access, "Review changed ingress coverage");
  assert.deepEqual(
    anonymous,
    implementations[marketing] ? { [marketing]: "Internet-facing" } : {},
    "Review changed anonymous access",
  );
  for (const [path, from, to, mode] of [
    [
      "Applications/operations/current/api",
      staff,
      "Application/operations#api",
      "invoke",
    ],
    ["Applications/orders/current/api", store, orders, "invoke"],
    [null, orders, billing, "invoke"],
    [
      "Platforms/banking/current",
      "Platform/enterprise-integration#gateway",
      "Application/transaction#api",
      "ingress",
    ],
  ]) {
    if (path) await open(path + "/connectivity");
    await expect(
      page.locator(`.rg-edge[data-from="${from}"][data-to="${to}"]`),
    ).toBeVisible();
    // Ingress traffic flows from the gateway to its consumer.
    const [consumer, provider] = mode === "ingress" ? [to, from] : [from, to];
    assertBinding(initial.edges, consumer, provider, mode);
    console.log(from, mode === "ingress" ? "routes to" : "invokes", to);
  }
  for (const [id, subjects] of [
    ["okta-internal", [staff]],
    ["okta-external", [store]],
    ["okta-access", Object.keys(found)],
  ]) {
    const response = await fetch(endpoint + "/preview", {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sequence: initial.sequence,
        baseline: initial.sequence,
        contract: contract(id, subjects),
      }),
    });
    assert(response.ok, id + " preview failed " + response.status);
    const result = await response.json();
    console.log(
      id,
      "v1",
      result.controls.map((c) => [c.subject, c.description, c.status]),
    );
    verify(initial, subjects, result);
  }
  console.log(
    "Sign-in, MFA enforcement and service authentication need external evidence.",
  );
}

module.exports = { okta, contract, verify };
