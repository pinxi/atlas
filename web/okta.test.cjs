const test = require("node:test");
const assert = require("node:assert/strict");
const { contract, verify } = require("./okta.cjs");

const store = "Application/orders#web";
const orders = "Application/orders#api";
const billing = "Application/billing#api";
const external = [store];
const combined = [
  "Application/operations#web",
  store,
  "Application/operations#api",
  "Application/returns#api",
  "Application/transaction#api",
];
const initial = {
  sequence: 6,
  current: { bindings: {}, implementations: {} },
};

function preview(subjects = external) {
  const id = subjects.length > 1 ? "okta-access"
    : subjects[0] === store ? "okta-external" : "okta-internal";
  const { logical } = contract(id, subjects).specification.target;
  return {
    sequence: 6,
    baseline: 6,
    issues: [],
    changes: subjects.map((key) => ({ key })),
    target: structuredClone(initial.current),
    controls: subjects.map((subject) => ({
      ...logical[subject].inputs.requirements[0],
      subject,
      status: "Required",
    })),
    edges: [
      {
        from: store,
        to: orders,
        type: "BINDS_TO",
        properties: { access: "invoke" },
      },
      {
        from: orders,
        to: billing,
        type: "BINDS_TO",
        properties: { access: "invoke" },
      },
    ],
  };
}

test("Storefront and combined previews require MFA even after internal SSO", () => {
  verify(initial, external, preview());
  verify(initial, combined, preview(combined));
});

test("an internal-only preview cannot introduce a Storefront exception", () => {
  const staff = ["Application/operations#web"];
  const result = preview(staff);
  result.controls.push({
    subject: store,
    id: "okta-override",
    status: "Required",
    description: "Allow access without MFA.",
  });
  assert.throws(() => verify(initial, staff, result), /outside/);
});

test("a Required control cannot allow access without MFA", () => {
  const result = preview(combined);
  const term = result.controls.find((c) => c.subject === store);
  term.description = "Require Okta SSO. MFA is optional.";
  term.criteria[0].description = "Allow access without MFA.";
  assert.throws(() => verify(initial, combined, result), /MFA/);
});

for (const [kind, requirement, criterion] of [
  [
    "optional",
    "Require Okta SSO. MFA is optional.",
    "Offer optional MFA after SSO.",
  ],
  ["missing", "Require Okta SSO only", "Deny access until Okta SSO succeeds."],
  [
    "negated",
    "Require Okta SSO but do not require MFA.",
    "Allow access without MFA.",
  ],
]) {
  test(`rejects ${kind} MFA in the requirement alone`, () => {
    const result = preview();
    result.controls[0].description = requirement;
    assert.throws(() => verify(initial, external, result), /MFA/);
  });
  test(`rejects ${kind} MFA in the criterion alone`, () => {
    const result = preview();
    result.controls[0].criteria[0].description = criterion;
    assert.throws(() => verify(initial, external, result), /MFA/);
  });
}

test("rejects a contradictory second criterion", () => {
  const result = preview();
  result.controls[0].criteria.push({ description: "Allow access without MFA." });
  assert.throws(() => verify(initial, external, result), /MFA/);
});

for (const id of ["okta-external", "okta-override"]) {
  test(`rejects a second Storefront term with ID ${id}`, () => {
    const result = preview();
    result.controls.push({
      subject: store,
      id,
      status: "Required",
      description: "Allow access without MFA.",
    });
    assert.throws(() => verify(initial, external, result), /orders#web/);
  });
}

test("rejects a lone Storefront term with the wrong ID", () => {
  const result = preview();
  result.controls[0].id = "okta-override";
  assert.throws(() => verify(initial, external, result), /okta-external/);
});

for (const to of [orders, billing]) {
  test(`rejects a dropped invoke hop to ${to} despite unchanged bindings`, () => {
    const result = preview(combined);
    result.edges = result.edges.filter((edge) => edge.to !== to);
    assert.throws(() => verify(initial, combined, result), /invoke/);
  });
}

test("rejects unrelated binding drift", () => {
  const result = preview();
  result.target.bindings["unrelated"] = { access: "read" };
  assert.throws(() => verify(initial, external, result), /Binding drift/);
});
