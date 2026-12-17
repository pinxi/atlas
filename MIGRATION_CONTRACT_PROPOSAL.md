# Migration agreements in Atlas

**Historical proposal.** The [implemented Orders agreement](api/explorer/orders-data-modernization.yaml) and [current record conventions](RECORDS.md) supersede the single-subject and nested agreement proposals below. Contracts now accept a list of subjects. Scope contains the objective, capabilities and exclusions. Requirements own their criteria, and shared tests, evidence obligations and approvals use local references. Example thresholds, approvals and risk statements are illustrative.

## Decision

Keep `ArchitectureContract` as the revisioned record and use **Migration Contract** as the business name when its specification contains an `agreement`. The existing states describe architectures. The agreement identifies the permitted change between those architectures, the promises that survive it and the evidence needed for acceptance. One revision contains the whole agreement. An intermediate state is an architectural checkpoint. There are no tasks or dates for carrying out the migration.

Use **one subject per agreement**, an Application or Platform. Allow multiple independently identified agreements on the same subject. Use the platform as the subject for a coordinated change across applications, with one platform snapshot pinning their exact revisions. A subject supplies context. It does not put every asset in scope. A current-only historical description remains readable as an Architecture Contract and cannot be signed as a migration.

### What exists today

| Repository evidence | Reuse or gap |
|---|---|
| [Records](RECORDS.md), [projection](api/explorer/projection.go), [relationship registry](api/explorer/data_schema.go) | Contract SPECIFIES a subject, COMPRISES embedded Architecture States, each state INCLUDES one exact snapshot. Follow the validator over older planning prose that says state SPECIFIES snapshot. |
| [Catalog](api/explorer/atlas.json) | Orders 0.9.0 has only S1. Published 1.0.0 has S1–S4. Proposed 1.1.0 adds S5. Banking 1.0.0 has p2, p3 and p4. No state name alone confers approval. |
| [Architecture notes](ARCHITECTURE_CONTRACTS.md), [compatibility view](api/explorer/compat.go) | Earlier design assumes one durable contract per subject. Some views select Orders by ID and index states by display name. Joining by exact contract key and local state ID is necessary for concurrent agreements. |
| [Governance](api/explorer/governance.go), [writes](api/explorer/reviews.go) | Approval history is append-only and signed against a specification digest. Present domain-level decisions cannot distinguish two parties in one domain. The Banking group editor can mutate published pins. A digest of the contract alone cannot detect changed dependencies. |

## Minimum model

**Zero new managed kinds, graph node types or verbs.** Add one typed agreement object inside the specification. Use local IDs for its clauses, unique inside a revision, stable across revisions when the meaning persists. Resolve references with the contract key and local ID. Allow exact link-back from an affected record via a derived API index. The trade-off is that an individual risk or criterion cannot be traversed as its own graph node. Revisit only if independent lifecycle or graph queries require it.

| Location | Cardinality and semantics for an agreement ready for sign-off |
|---|---|
| Envelope | One kind, ID, name, version, description in metadata, lifecycle status, owner, governance, audit and provenance. Put binding terms in the specification. |
| `specifies`, `states` | One subject, exactly one current, zero or more ordered intermediates, one primary target, zero or more alternatives and proposals. One compatible snapshot per state. Proposals are outside the agreement until promoted in a new revision. |
| `agreement.scope` | One or more named selectors. Each identifies a state, exact reachable record or embedded reference, and extent of self or contained parts. Whole subject selection includes its solution components and scoped interactions. Shared dependencies are context unless explicitly included. Capabilities identify promises, without pulling every provider into scope. |
| `exclusions` | Zero or more asset selectors, functions or responsibilities with rationale and boundary conditions. Explicit exclusions override broad containment. Reject direct contradictions. An excluded system can still have a required interface. |
| `baseline` | One as-of date, source reference and relevant operational facts with scope, units and observation window. Use exact snapshot pins for technology and configuration. Unknown material facts require a recorded assumption and verification condition. |
| `outcomes` | One or more complete permitted solutions. Each references a distinct target or alternative state, applicable intermediate IDs and a unique outcome ID. Include the primary target exactly once. Unlisted alternatives are informational. |
| `mappings` | One or more rows with ID, applicable outcome IDs, disposition, current selectors, target selectors and changed or preserved properties. Resolve each endpoint within its state. Include relationship occurrences where material. |
| `dependencies`, `risks`, `assumptions`, `constraints` | Four explicit lists, possibly empty. Give each item ID, applicability and affected selectors or mapping IDs. Record dependency category and prerequisite, risk impact, mitigation and blocking condition, assumption and consequence if false, constraint and limit. Use a pinned catalog reference where available, otherwise an external reference. |
| `requirements` | One or more functional or non-functional outcomes. Each names affected selectors or mappings and indicates change or preserve. A shared clause can apply to all outcomes explicitly. |
| `criteria` | One or more per requirement. Each has one or more requirement IDs, applicable outcomes, a measurable predicate with units, population, tolerance and window as appropriate, and required evidence IDs. Include pass conditions for preserved behavior. |
| `tests`, `evidence` | Test obligations link to criteria and define category, population and environment. Address functional, integration, regression, performance, security, resilience and data validation or give applicability reasons. Each criterion needs at least one evidence obligation. Inspection-only criteria may omit tests with rationale. Each evidence item defines artifact type, issuer, freshness and required coverage. |
| `signoffs` | One or more obligations with party or role, domain, purpose (agreement approval or outcome acceptance), covered outcomes and clauses, and conditions. Require coverage of all binding clauses at approval and each possible outcome at acceptance. |
| `governance` | Actual review events retain reviewer, decision, reference, timestamps and digest. Add obligation ID and outcome ID where applicable. External assessment results remain external. Record only immutable references and attestations tied to the exact revision, digest, selected outcome and criterion IDs. |

### Outcomes, composition and scope

The primary target is the default solution. If several outcomes are authorized, **exactly one** must be identified in the final acceptance attestation by the designated decision authority. Require a named authority and selection conditions whenever there is a choice. Never mix criteria, pins or evidence across alternatives. If the parties want a single fixed choice before signing, authorize only one outcome. An unapproved choice requires a new revision.

Within one outcome **all** constituent parts are required together. Compose them in one Application Snapshot or Platform Snapshot. Two Blueprints for different components are not competing outcomes. Two incompatible versions of a single component require distinct snapshots. For multiple simultaneous improvements, author the combined snapshot explicitly. This avoids ambiguous combinations at the cost of more snapshots.

The current validator requires the exact same logical subject revision on every state. For the first examples this holds. To support changed logical decomposition across revisions, compare the subject's stable kind and ID while pinning each actual revision via its snapshot. Keep `specifies` anchored to the baseline. Guard this relaxation behind the agreement model and test cross-subject rejection. Cross-platform work without a common platform boundary remains unsupported in this first design. Do not create a fictitious platform solely to bypass that limit.

### Mapping and validation

| Disposition | Current → target | Meaning |
|---|---|---|
| retain | 1 → 1 | Preserve named identity and explicitly listed properties or behavior. A changed pin needs an explanation of what remains invariant. |
| migrate | 1 → 1, 1 → many, many → 1 | Move responsibility or data while preserving the stated functional contract. |
| modernize | Same as migrate | Change implementation or behavior with explicit new outcomes. |
| replace | Same as migrate | Transfer responsibility to a successor with a different identity. |
| retire | 1 → 0 | Remove responsibility with explicit decommissioning and data handling criteria. |
| introduce | 0 → 1 | Add a genuinely new capability or asset with no predecessor. |

Use `introduce` as the only additional disposition, motivated by Order Exports appearing in S2. It is a property. Decompose many-to-many changes into explicit responsibility mappings. For splits and merges specify allocation, reconciliation and ownership of each responsibility. Reject empty pairs, overlaps without disjoint property or responsibility boundaries, unexplained removals, uncovered additions and contradictory dispositions. Compare effective configurations and scoped edges as well as revision IDs. Every scoped change must have a mapping. Preserve unmentioned scoped properties by default and require explicit invariants for critical behavior. Reject changes to excluded assets, flag unrelated snapshot differences for boundary review, and do not demand mappings for every transitive Service or Core.

Use state ID plus the authoring snapshot key, collection, exact endpoints and distinguishing input, topic or equivalent selector for a relationship occurrence. Resolve exactly one occurrence and retain its canonical properties digest. Compare properties separately across states. A list position or a matching pair of endpoint IDs is insufficient. A change in a binding does not imply replacement of either endpoint.

Every criterion must trace back to at least one in-scope requirement and forward to evidence. Validate both directions for orphan clauses, missing owners, external references, outcome applicability and cycles in local prerequisite references. An unresolved blocker must state what it prevents and what would clear it. Distinguish conditions preventing agreement approval from those preventing acceptance. Do not infer a successful result from an empty risk list or an approved design.

### Example of a traceable clause

Illustrative excerpt from a future Banking agreement. The current state is p2. The complete p4 outcome also includes the ledger change described below. Matching the binding by input keeps the group value available for comparison.

```yaml
outcomes:
  - {id: isolated, state: p4, intermediates: []}
scope:
  - id: prior-broker
    state: p2
    snapshot: PlatformSnapshot/banking/p2
    collection: bindings
    from: SubsystemSpecification/settlement-application/1#worker
    to: SharedResource/msk/1.0.0
    input: broker
  - id: new-broker
    state: p4
    snapshot: PlatformSnapshot/banking/p4
    collection: bindings
    from: SubsystemSpecification/settlement-application/1#worker
    to: SharedResource/msk/1.0.0
    input: broker
mappings:
  - id: group-change
    outcomes: [isolated]
    disposition: modernize
    from: [prior-broker]
    to: [new-broker]
    changes: [consumerGroup, value]
    preserves: [input, from, to]
requirements:
  - {id: once, affected: [group-change], intent: preserve, outcome: One settlement per eligible transaction}
criteria:
  - id: replay
    requirements: [once]
    outcomes: [isolated]
    predicate: Exactly one posted settlement per ID for 10000 distinct eligible IDs after replaying the set twice
    evidence: [reconciliation]
tests:
  - {id: duplicate-delivery, category: integration, environment: staging, criteria: [replay], population: 10000 distinct eligible IDs delivered twice}
evidence:
  - {id: reconciliation, artifact: Signed ID-level reconciliation, issuer: Settlement QA, freshness: Against the selected snapshot after the last binding change, coverage: All input IDs and posted settlements}
signoffs:
  - {id: settlement-acceptance, domain: Business, party: Settlement owner, purpose: acceptance, outcomes: [isolated], clauses: [replay], condition: Signed reconciliation demonstrates zero missing or duplicate postings}
```

## Three review cases

The pins below come from the [seed records](api/explorer/atlas.json). Proposed agreements and acceptance measures are examples. Existing published records remain unchanged.

### 1. Orders, on-premises to AWS

Use the architecture in `ArchitectureContract/orders/1.0.0`. Scope the whole application. S1 is the baseline, S2 is hybrid, S3 is required. S4 is outside this agreement. Migrate Storefront from On-premises Web 2.4.0 to Public Web 1.0.0 and Orders API from On-premises API 2.1.0 to Private API 1.0.0. Introduce Order Exports on Standard Storage 1.0.0. At S2 preserve Oracle and the Reporting writer binding. At S3 modernize Order Ledger from Enterprise Oracle 4.3.0 to Regional HA 1.0.0 on Aurora, migrate Reporting to Private Worker 1.0.0 and move its database binding to the reader. Preserve the logical Ledger, Order Record 3.1.0 and Place Order contract. Billing internals are excluded.

Assume a consistent baseline extract. Reader availability is a dependency. Replication lag risks stale summaries. Require a signed reconciliation of all agreed order IDs and totals at the same cutoff with zero differences, and 100% pass of the approved Place Order regression set. Require summary freshness within 60 seconds across a one-hour representative load run. Data QA supplies reconciliation and performance reports. Architecture and Security approve the design. Operations and the Orders owner accept the evidence. A reader binding alone proves no performance outcome.

### 2. Partial Orders modernization across multiple Blueprints

Use S1 → S2 as a bounded outcome in a **separate proposed agreement**. Scope the customer-facing application tier and export interface. The one-to-many mapping allocates the application tier to Storefront on Public Web and Orders API on Private API. Preserve per-component IDs in the allocation. Introduce the bucket and export workflow explicitly. Exclude database replacement and Reporting runtime changes. Require the Oracle writer interface to remain compatible. Hybrid connectivity is a prerequisite. Assume existing clients can use the preserved request schema. Public exposure of the internal API is a blocker until independent reachability evidence is provided.

Require all frozen client contract tests to pass, zero successful direct public API connections across the approved probe matrix, and one valid export per eligible order in a 1,000-order sample. Engineering and Security review the API and exposure obligations. Business accepts export coverage. Both compute variants and storage are required together. A true fork of one executable into two would need a new logical decomposition and target snapshot. The fixture demonstrates allocation at tier level.

### 3. Commercial Banking, coordinated cross-application change

Use `ArchitectureContract/banking/1.0.0` as the source. p2 contains Transaction Processing S2 and Settlement Processing S1. Both p3 and p4 move Transaction Processing to S3, replacing the on-premises PostgreSQL implementation with Regional HA 1.1.2 while retaining the logical ledger. Both keep Settlement S1 and Shared MSK 1.0.0. Preserve the Transaction Completed 2.0.0 format, transactions topic, Kafka TLS and Apigee interface. Operations Portal, Regulatory Reporting and cache changes are excluded.

Authorize p3 with settlement-v1 or p4 with settlement-v2. The designated Banking owner may choose p4 only with approved independent offset evidence. Require p3 otherwise. The p4 binding changes both consumerGroup and value while endpoints remain fixed. Do not merge observations between p3 and p4. Assume replayable event IDs. Broker access and the settlement team's agreement are dependencies. Replaying offsets risks double posting. For both outcomes require zero missing or duplicate settlements in the replay population above and zero ledger balance differences at cutoff. For p4 also require documented starting offsets. Operations supplies broker evidence and both application owners accept reconciliation. A many-to-one variant would map two legacy feeds to one topic with explicit routing and deduplication criteria. It is not present in the seed.

## Revision and evidence policy

1. Keep `(kind, id, version)`, exact references, audit sequence checks, `REVISION_OF` and same-agreement `DERIVED_FROM`. Use Draft → Proposed → Published → Archived. Drafts can be incomplete with diagnostics. Reject dangling pins even in drafts. Freeze proposed terms. Amend a submitted agreement by creating a successor. Preserve earlier decisions and never move the current pin when a target is accepted.
2. Before publication validate the complete agreement and all reachable normative pins. Require frozen dependency revisions and store a deterministic manifest digest of referenced specifications, scoped relationships and binding approval terms. Protect published revisions on every write path, including direct snapshot edits. Retain referenced revisions and fail closed on changed or missing pins. Keep mutable descriptions and subsequent governance reviews outside the frozen architecture digest.
3. Keep signed obligations under the specification and derive governance domain summaries from them. Check party, purpose, coverage, digest and outcome on each attestation. A domain-only approval cannot stand for two affected owners. Preserve append-only history, including superseding decisions. Report agreement approval separately from outcome acceptance and current advisory eligibility.
4. Completion means the selected authorized outcome satisfies its common and outcome-specific obligations, all acceptance blockers have documented dispositions, and named parties attest to the required evidence. Atlas can display missing references and reported decisions. It cannot infer technical success or execution from supplied references. External systems own testing, assessment, orchestration, reconciliation and approval workflow.

## Implementation plan after design approval

| Slice | Deliverable | Exit check |
|---|---|---|
| 1. Baseline and history | Verify current-only, draft and proposed cases. Guard all writes, introduce successor creation and resolve contracts by exact key. | Banking edits create new pins. Old digests, URLs, scopes and evidence replay unchanged. Two agreements on Orders coexist. |
| 2. Agreement and outcomes | Add typed Go and TypeScript agreement sections, local reference resolution, state validation and JSON/YAML round trips. Keep existing graph vocabulary. | All three examples resolve. Reject proposal-as-target, incompatible snapshots and ambiguous alternatives. |
| 3. Change coverage | Compute scoped differences from pinned definitions and relationship occurrences. Validate allocation, exclusions and invariants. | Cover 1:1, 1:N, N:1, introduction and retirement. Reject uncovered or cross-outcome changes. Detect the p4 property-only difference. |
| 4. Assurance | Add traceability checks, frozen manifest, party-scoped governance references and read-only evidence summaries. | Missing evidence, a stale digest, a blocked condition and the wrong outcome each prevent a complete attestation summary. No assessment is executed. |
| 5. Workbench | Reuse Contracts, Roadmap and Data Explorer. Add agreement summary, outcome selector, current/target mapping, constraints and risk panel, and requirement → criterion → evidence drill-down. | Navigate from a clause to its exact state and back. Compare alternatives without mixing evidence. Verify keyboard, mobile, refresh, Back and legacy links. |
| 6. Release checks | Run focused model, graph, API and browser checks and isolated persistence/rebuild tests. Update canonical docs only after approval. | Rebuilding reproduces architecture edges. Agreement edits add no duplicate architecture facts. No scheduling, project tracking, execution or workflow services. |

**Review decisions** — confirm independent agreements per subject, selection of an authorized outcome at acceptance, and use of a common platform boundary for coordinated work. If agreements must span unrelated platforms, design a multi-root state separately before changing the one-snapshot rule.
