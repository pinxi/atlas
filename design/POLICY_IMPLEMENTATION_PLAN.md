# Atlas implementation and verification

The [architecture model](ATLAS_METAMODEL.md) is the guide to the working catalog. The prototype uses one Explorer and a fresh PostgreSQL journal. It starts with a Released version `0`, four released [Fraud Detection agreements](../README.md#follow-fraud-detection-across-commercial-banking-and-ecommerce), [Atlas Foundation](../README.md#explore-atlas-itself) and 13 example proposals. Older volumes remain separate. The examples are selectable Contracts in the existing views.

## 1. Graph resolution and architectural correctness

**Implemented.** The shared registry maps seven relationship types to record fields and embedded nodes. A flat binding has a source and target, with a local ID only when the choice needs a name. The resolver checks capability support at the selected boundary. Inheritance protects mandatory inputs, fixed values and constraints. Blueprint advisories keep distinct subjects and paths.

**Verified.** `TestDecisionSeparateExposurePaths` removes Reporting's old dependency while moving Order Ledger to Enterprise Database. Reporting never reaches that provider. `TestDecisionBlueprintSharedWarnings` and `TestDecisionBlueprintMultipleOrigins` check shared pins and path retention. `TestDecisionStorage` changes a pin without changing relationship counts and checks recovery from PostgreSQL.

**Limit.** Missing definitions or ambiguous offerings need clarification. Atlas has no confidence score. The graph describes architectural intent. Observed network traffic falls outside the model.

## 2. Policy and requirements

**Implemented.** Reusable Policies compose with `INCLUDES`. `REQUIRES` records input and output conditions and `SCOPES` limits their applicability. Providers declare visibility. The graph identifies who must satisfy each condition through their selected connection. A direct selection can carry both provider and consumer duties. The API compares changed, replaced and removed conditions and retains the original path. The Inspector shows effective requirements and capability coverage.

**First journey.** Open [Orders Secrets Rotation](http://localhost:18081/#entities/Contracts/orders-secrets/1/Dependencies). Workload v1.0.1 requires Workload Security v2, which includes Dynamic Secrets v2. The proposed maximum drops from 24 hours to one hour. No other team is repinned. Follow the source links, review the required Security sign-off and preview a lifetime in the Contract's binding configuration.

| Declared lifetime | Review |
|---|---|
| Omitted | Unknown. The production baseline explicitly records the gap. |
| 24 hours | Conflict with the one-hour limit |
| 1 hour | Required. External validation still applies. |

**Verified.** `TestDecisionSecrets` covers publication, adoption and an independently effective rule. `TestDecisionScopedContractPolicy` checks provider and consumer placement and scope. `TestDecisionOfferingConditions` limits Billing's idempotency requirement to the relevant consumer. `TestDecisionDirectSelectionRoles` keeps a direct need off the shared hosting path. `TestDecisionInformationStorage` and `TestDecisionInformationPublication` trace employee data and exercise permitted transformation, redistribution and missing lineage.

**Limit.** Atlas describes required checks and approver roles. Actual authorizations, tests and artifacts remain external. A declared requirement or an allowed transformation is not proof of compliance.

## 3. Contract changes and release

**Implemented.** An architect authors a delta against a captured baseline. Inline removal, configuration patches and replacement have distinct semantics. The journal preserves the agreement at Build and rechecks it at Validate and release. A frozen agreement cannot point to an editable draft. Stale writes and incompatible concurrent changes leave production untouched. The review distinguishes its original baseline from the state immediately before release.

**Verified.** `TestDecisionIndependentReleaseOrder` compares final selections and graph edges after both release orders for Reporting Isolation and Enterprise Database RDS Adoption. Only Reporting needs lag reassessment. Billing has technical exposure. `TestDecisionFlatBindings` adds and removes the recovery ledger without changing callers. `TestDecisionCombinedRoadmap` keeps GPU and high-memory alternatives separate. `TestDecisionLifecycle` and `TestDecisionImmutablePins` cover the freeze, revisions and mutable pins.

**Limit.** Only a new agreement can change Released production. A metadata edit that would invalidate it is rejected. Performance parity, workload compatibility and settlement reconciliation require external assessment. Production is the sole environment modeled.

## 4. Existing Explorer

**Implemented.** Roadmap uses Contracts, Changes and Map. Contract Architecture compares the selected states. Impact separates architectural impact and technical exposure, while Dependencies explains applicable conditions and supporting paths. Agreement shows criteria, gaps and the YAML editor. Preview and saving keep the architect on the selected perspective. Data Explorer shares its selection and filters across Records, Graph and Schema.

The same catalog supports Orders, Commercial Banking, Market Risk and Corporate ERP. The browser checks exercise deep links, refresh, Back, node toggles, the Inspector, Blueprint variants, provider navigation, combined previews and isolated releases. The [startup guide](../README.md) links to the examples.

## Verification record

| Check | Result |
|---|---|
| Focused Go tests in `api/explorer` | Passed after each resolver change. The database tests ran separately on disposable volumes. |
| `just test` | Go vet and TypeScript passed. |
| `just e2e` | Go suite and browser checks passed, including 447 responsive routes, graph paths, concurrent releases, replay and adoption. |
| `just test-blueprints` | Passed. After the API restart, `TestPersistedGraph` checked 240 stored records and 656 edges at sequence 3, including a graph rebuild. |
| `npm run test:screens` in the isolated browser | 1,412 screen checks passed across eight directories, Data Explorer and the entity perspectives. |
| Refreshed development stack | Health and catalog checks passed. Orders Policy links and previews worked at widths 1440, 1024 and 390. The journal stayed at sequence 1 with 13 proposals and 655 edges. |

The persistence test makes isolated edits. The development stack retains the unedited seed. Data Explorer also lists embedded nodes and proposed Contracts, so its row count differs from the stored production record count.

<details>
<summary>Earlier design discussion, superseded by the implementation above</summary>

# Atlas policy implementation plan

**Status** · Design for review, revised after the [adversarial review](reviews/policy/README.md). Policy is the agreed eighth kind in the target model. Versioning, dates, association syntax and the graph projection below are proposals. This plan extends the [metamodel discussion](ATLAS_METAMODEL.md) and the [existing Explorer](reviews/production-changes/README.md). It changes no running behavior.

## The decision an architect should be able to make

Security reduces the maximum lifetime of a dynamic application credential from 24 hours to one hour. Can we release the Orders change independently of Billing? Which Blueprint should Orders select, what must each team review, and what happens if Billing needs more time?

**Yes, if the API agreement remains compatible.** Security issues a rule. Engineering publishes a pattern that incorporates it. Each application team releases its own selection. Billing can also change its client requirements independently. The three decisions have different owners and different effects.

| Decision | Authority | What it changes |
|---|---|---|
| Issue a Policy revision | Security or an Application team | The reusable expectation, adoption terms and exception route |
| Publish a Blueprint revision | Pattern owner | What a new selection guarantees or requires, even if the technology stays identical |
| Change an Application offering | Provider team via a Contract | The terms attached to an exposed output |
| Release a consumer Contract | Consumer team | Its desired production selection and the agreement captured at release |

Atlas describes these expectations and traces their reach. External systems manage issuance of credentials, deployment, assessments, approvals and exceptions. All names, dates and thresholds in the worked example are synthetic.

## 1 · Security issues a change

Use Blueprint-style immutable revisions and composition for shared Policies. Use the existing inline requirement shape for a local rule. Only introduce a catalog identity when a condition is reused, owned independently, or needs its own adoption schedule. Contracts, Blueprints and shared Policies carry explicit versions. A Policy has no runtime inputs, service outputs or implementation bindings.

Example of the **issued** revision, including the transition from the previous edition.

```yaml
kind: Policy
id: dynamic-secrets
name: Dynamic Application Secrets
version: "2.0.0"
metadata:
  owner: Information Security
scope:
  enterprise: true
adoption:
  newFrom: "2027-04-01"
  existingBy: "2027-07-01"
  guidance: Verify credential renewal and loss-of-access handling before cutover.
  exceptions:
    eligibility: Existing workloads that cannot yet renew short-lived credentials.
    approvals: [information-security]
    criteria:
      - id: remediation
        description: Supply compensating controls and a dated migration plan.
    until: "2027-09-30"
requirements:
  - id: vault
    description: Store application secrets in HashiCorp Vault.
  - id: lifetime
    description: Limit the lifetime of each dynamic credential from first issue, including renewals.
    configuration:
      credentialLifetime: {max: 1h}
```

The Vault condition and the lifetime condition have different reach. Show the enterprise rule even for incomplete records. Compare the lifetime only for a known dynamic credential with the same defined characteristic. Missing information means **unknown**. A configured lifetime expresses intent and cannot prove the runtime value.

- Drafts can change. Publication freezes content, dates and pinned references. Explicit issuance selects an edition for enterprise guidance. Record the issuer's decision in the journal and retain the previous edition for the transition. Reject competing schedules for the same population. An unissued draft or higher version number cannot change expectations. A library Policy with no scope applies only through a reference.
- Use UTC calendar days. At 00:00 on April 1, v2 becomes due for newly selected or replaced credential arrangements. A change to an unrelated feature or hosting version does not reset the clock. Arrangements already in place remain under v1 until 00:00 on July 1. At that instant v2 becomes due for both populations, even without a journal write. Missing adoption history is unknown. Early selection of a v2 pattern carries its own stricter commitment immediately.
- Show exception eligibility, required roles, criteria and the last permitted day. No waiver record, approval state or assumption that anyone qualifies. From October 1 the example's exception route is closed. No automatic production changes or compliance claims.
- A stricter organization-wide condition remains visible alongside any older pin. Publishing v2 does not rewrite an agreement. Atlas shows both **Agreed at release** and **Expected today**, with the reason for each.

## 2 · Engineering composes and adopts the Policy

Group reusable conditions using exact references. Publish a new edition of a group when a member changes. Preserve the original path to each leaf.

```yaml
kind: Policy
id: workload-security
name: Workload Security
version: "2.0.0"
metadata:
  owner: Platform Security
includes:
  - Policy/dynamic-secrets/2.0.0
  - Policy/image-integrity/1.0.0
```

The group is a library definition. Including a Policy never expands or cancels the issuer's enterprise mandate. No Policy inheritance, separate assignment entity or executable expression language is needed for this iteration.

In an isolated fixture, start with Kubernetes Workload 1.0.0 referencing Workload Security 1.0.0. The repository currently has no such policy pins. Create a **sibling revision** 1.0.1 from that definition, replacing only the group reference. Keep its Kubernetes Product, hosting prerequisite and container deployment offering unchanged. Preserve the existing 1.1.0 launch-template and EC2 example as a separate capability and composition change with the older security pin.

```yaml
kind: Blueprint
id: kubernetes-workload
name: Kubernetes Workload
version: "1.0.1"
includes: [Product/kubernetes]
inputs:
  capabilities: [Capability/kubernetes-hosting]
outputs:
  capabilities: [Capability/container-deployment]
requirements:
  - Policy/workload-security/2.0.0
```

**Review the effective change.** Show the path through the group, the 24h → 1h difference, unchanged Capabilities, and the source of the deadline. A higher Blueprint version can still reference an older policy. Preserve pinned parents of specialized Blueprints until the owner publishes a revision.

## 3 · Orders selects the new revision

The [actual seed](../api/explorer/decision_seed.yaml) places Orders API and Billing API on Kubernetes Workload 1.0.0. Their hosting bindings are separate. Orders API invokes Billing API. Orders Reporting uses a worker specializing the older parent.

```yaml
kind: Contract
id: orders-credential-adoption
name: Orders Short-Lived Credentials
version: "1"
bindings:
  - from: Application/orders#api
    to: Blueprint/kubernetes-workload/1.0.1
acceptance:
  - id: continuity
    description: Verify Orders can renew credentials without interrupting checkout.
    criteria:
      - id: renewal
        evidence: [renewal-assessment]
```

The target flat binding syntax above describes a proposed edit to one existing selection. Atlas keeps hosting, data and payment bindings. Freeze the baseline on save. At acceptance preserve the exact selected definitions, applicable conditions, UTC evaluation instant and origins. At release recompute today's guidance and show any differences from the agreed terms without mutating them. Store the release instant and resulting selections. Where an architectural change is required after acceptance, author a new agreement revision. A one-hour Policy pin alone does not demonstrate that Orders can renew secrets. If an existing explicit 24h selection conflicts, the preview must surface it and the architect must change it separately.

| Moment | Orders | Billing |
|---|---|---|
| Security publishes guidance | 1.0.0 remains selected | 1.0.0 remains selected |
| Engineering publishes 1.0.1 | Available upgrade | Available upgrade |
| Orders previews the Contract | Proposed terms and renewal criterion | Retained, outside the write boundary |
| Orders releases | 1.0.1 selected | Still 1.0.0 with its own transition notice |
| July 1 | Compare against v2 | Show older commitment and the v2 expectation, with the external exception route |

Test the example with a May release. The earlier Blueprint has four direct and three inherited paths. After release six remain on the old pattern, including Orders Reporting. The seed has no explicit credential lifetimes. Test 24h, 1h, 30m and missing values in isolated cases. A 24h **maximum** in an older policy does not establish that a workload selected 24h.

## 4 · Billing publishes consumer terms

An Application team may own a reusable Policy independently of Security. For a condition used only once, embed it on the relevant output. The following is the **resulting Billing API Component excerpt** after a provider Contract is released. The implementation plan must support both forms in one list.

```yaml
id: api
name: Billing API
outputs:
  capabilities:
    - ref: Capability/payment-processing
      requirements:
        - Policy/payment-client/1.0.0
        - id: retry-safety
          description: A retry must not create a second charge.
```

Billing can require client onboarding approval in the shared Policy. The retry rule stays local, inherits the enclosing revision's history and needs no catalog entry. If reused later, deliberately extract it into a pinned Policy through another agreement.

The rule reaches Orders through its payment selection. A subscriber that only receives an event does not inherit API usage terms. Publish Payment Client 2.0.0 with a new client review requirement. First confirm that library publication alone changes no caller. Then preview and release a Billing Contract changing only the payment output reference. Show Orders in Impact even though the hosting, endpoints and caller binding stay unchanged. Returns remains outside this change. Only Billing is in the provider Contract's change boundary.

An application team can feed a reusable **payment integration** Blueprint by publishing the Capability and client Policy. A pattern owner can consume them as follows.

```yaml
inputs:
  capabilities:
    - ref: Capability/payment-processing
      requirements:
        - id: stable-provider
          description: The payment provider must support safe retries.
requirements:
  - Policy/payment-client/1.0.0
```

Here the pattern commits the integrating workload to the client obligations. Its input condition falls on the payment provider. A Contract selects Billing. The shared hosting Blueprint stays independent of Billing. Add the integration pattern only where it represents a reusable architectural choice. An existing Billing consumer already receives the applicable terms without that pattern.

## 5 · Resolution rules

| Declaration | Who sees a condition |
|---|---|
| Root `requirements` | Subject or implementation |
| `inputs.requirements` | Providers of the subject's inputs |
| `outputs.requirements` | Consumers of the subject's offerings |
| Requirement on one input or output | Only the provider or consumer of that selection |
| Binding requirement | Specific fulfillment |
| Contract acceptance | That agreement only |

Honor explicit enterprise issuance independently of these placements. Use exact shared references, qualified references for allowed parameters and inline IDs for local requirements. Keep criteria and required approval roles with their condition. Omitted collections are empty on a definition and unchanged in a Contract patch. Inline removal withdraws a local declaration only.

Expand pinned Policy groups and Blueprint composition without cycles. Resolve each selected boundary, including defaults and mandatory features. Stop at the accountable provider unless a consumer condition is explicitly exported. For the same subject, boundary, offering, condition and arguments, show one finding with all source paths. Identify shared conditions by Policy revision and rule ID, local ones by owner, declaration path and local ID. Compare inherited constraints together. Surface conflicts rather than allowing a local value to erase a stronger constraint. Preserve incomplete baselines with visible gaps.

Separate **invalid records** (reject missing publication pins, cycles, malformed edits and unauthorized scope changes) from **advisory findings** (changed expectation, incompatible declared value, pending adoption, missing information or exception route). Existing architecture validation still applies. Policy findings alone trigger no automation. Never infer authority from an owner label.

**Graph proposal.** Keep `INCLUDES` for Policy composition. Project explicit associations as `GOVERNS` from Policy revision to declaring element with placement and offering qualifiers. This one additional edge would separate governance from service dependencies. Decide it before changing the schema. Derive effective parties by following selected bindings. Do not add a global edge per enterprise subject, turn a Policy into a provider, or expand Contract `SCOPES` to include consumers.

## 6 · Implementation sequence

Use the existing Go API, journal, graph, Explorer and routes throughout. Validate each phase before proceeding. Treat all YAML above as design examples pending the authoring changes.

### Integration constraints identified in review

1. **One catalog.** The current prototype still maps business Capabilities to Functions. Expose Payment Processing as a business Capability, preserving operation descriptions and legacy navigation. Use a single canonical identity per concept. The eight target kinds are Platform, Application, Information, Capability, Product, Blueprint, Contract and Policy. Support existing journal reads. Use the same catalog for API, graph and Explorer.
2. **One write path.** Extend the existing entity API to create a new Policy or Blueprint revision, validate drafts, publish, and issue enterprise Policy guidance. Reject stale sequence numbers and preserve published content even through metadata edits. For Contracts, translate the flat example into the existing component selection at the API boundary. Keep the current save, accept and adopt actions. A Policy or Blueprint publication cannot invoke adoption.
3. **One comparison.** Resolve policy terms independently for the agreed, current and proposed selections using an explicit instant. The existing review code skips unchanged implementations. Compare the terms even if no binding changed. Group results as changed obligations, technical exposure and unknowns. Show the exact origin path through the Policy group, Blueprint or offering, binding and subject. Reuse these results in API previews, Agreement, Impact and Roadmap. No external assessment identifiers or approvals are needed for this calculation.
4. **One graph.** Update the validator, projection allowlist and Data Explorer Schema together. Bump the projection version and keep dated guidance in the resolver, so midnight changes require no graph rewrite. Preserve proposed versus released scope and avoid manufacturing a Roadmap Contract for a Policy publication.

### Delivery gates

| Phase | Work | Exit check |
|---|---|---|
| 1. Catalog and identity | Extend [record intake](../api/explorer/decision_seed.go), [entity edits](../api/explorer/decision_entity.go), [journal](../api/explorer/decision_store.go) and [catalog](../api/explorer/decision_catalog.go). Add draft creation, validation, publication and explicit issuance with optimistic concurrency. Normalize the target YAML once at the API boundary. | Round-trip references and local requirements. Reject stale writes, missing publication pins, mutable published content, cycles and invalid dates. Restart without changing prior selections. |
| 2. Blueprint composition | Extend [Blueprint resolution](../api/explorer/decision_logical.go), the shared projection rules and graph rebuild. Support parent and group expansion, placements and qualified configuration with provenance. Add the 1.0.1 revision and compare against 1.0.0 and 1.1.0 in the existing Blueprint view. | Policy-only diff, capability and Product changes, and inherited terms resolve independently. Verify repeated inclusion through two groups, conflicting constraints, exact versions and graph rebuild parity. |
| 3. Contract and adoption | Extend [proposal resolution](../api/explorer/decisions.go), [decision replay](../api/explorer/decision_http.go), [review](../api/explorer/decision_reviews.go) and [impact](../api/explorer/decision_impact.go). Capture agreed paths and separately resolve dated expectations. Run the Orders and Billing journeys. | Preview is side-effect free. Only adoption changes desired production. Test before, on and after both deadlines, external exception guidance, intervening changes and frozen replay. |
| 4. Existing Explorer and regression | Add Policies to [entity navigation](../web/src/enterprise/entity-path.ts), directory, search and Data Explorer. Show revision, contents and impact. Surface paths in [Blueprints](../web/src/enterprise/BlueprintPerspectives.tsx), [Contract Agreement](../web/src/enterprise/ContractDetail.tsx), Impact and Roadmap. Keep the Inspector and diagrams. | Navigate Policy → group → Blueprint → Orders → Billing terms and back. Verify direct links, refresh, keyboard, narrow layouts and agreement versus today. Check Commercial Banking, Risk and ERP for unrelated findings. |

Run focused Go tests and browser scenarios at each gate. End with `just test`, `just e2e`, `just test-blueprints` and the existing screen sweep in disposable Compose projects. Preserve development volumes. A fresh synthetic seed is acceptable. Never reseed a populated journal to introduce examples.

**Out of scope** · Policy execution, credential management, assessment results, exception case files, approval workflows, production authorization and automatic changes to consumers.

</details>
