# Atlas — Eight-entity metamodel implementation plan

**Status** Implemented prototype. See the [verification notes](design/reviews/eight/README.md) for coverage and limitations. The following is the original delivery specification.

**Release outcome** An architect can trace a business outcome to its supporting technology, compare a baseline with a proposed architecture, inspect acceptance obligations and determine the desired production architecture across overlapping agreements. Each answer identifies the exact revisions, state and evidence used.

## 1. Model to deliver

PostgreSQL JSONB remains authoritative. Keep the common envelope, generated identity columns, unique (kind, id, version), semantic versions, audit sequence, deterministic YAML and validated draft editing. Memgraph is a rebuildable projection. Use the same typed relationship registry for validation, Schema and traversal.

| Managed record | Authored facts | Derived views |
|---|---|---|
| Platform | Exact Application membership, optional Components and technical capabilities | Available capabilities, participating Workflows and technology |
| Application | Business capabilities, embedded Components, optional Subsystems, information responsibilities | Participation, exchange inventory and selected technology |
| Capability | Business or Technical classification, hierarchy, domain or stream and bucket | Providers, implementations and coverage |
| Workflow | Implemented outcomes, embedded Steps, performers, transitions, prerequisites and exchanges | Participants and supporting capabilities |
| InformationObject | Meaning, logical classification, schema and sensitivity | Producers, consumers and representations |
| Product | Technology identity, vendor, delivery model and available Technical Capabilities | Adoption and Blueprint consumers |
| Blueprint | Patterns, Products, specialization, interfaces, constraints, configuration schema and exposed capabilities | Effective composition, origins and consumers |
| Contract | Scope, embedded States and Implementations, transitions, obligations, selections and governance | Comparison, eligibility, acceptance coverage and production alignment |

Five embedded node kinds inherit their container revision. Component belongs to Application or Platform, Subsystem to Application, WorkflowStep to Workflow, ArchitectureState to Contract and Implementation to ArchitectureState. Stable identity nodes support history only. Ownership, resource definitions, interfaces, terms and governance remain record fields. Treat Terraform artifact pins affecting reproducibility as specification content covered by the digest.

### Relationship registry

| Verb | Authoritative source → target |
|---|---|
| INCLUDES | Platform → Application, Subsystem → local Component, Capability → same-class Capability, InformationObject → InformationObject, Blueprint → Product or Blueprint, State → incorporated State or Workflow, Contract → scoped Business Capability with intent |
| COMPRISES | Platform → Component, Application → Component or Subsystem, Workflow → Step, Contract → State, State → Implementation, generated from containment |
| PROVIDES | Application or explicitly justified Component → Business Capability, Product or Platform → Technical Capability |
| IMPLEMENTS | Workflow → Business Capability, Blueprint → Technical Capability |
| REQUIRES | Step → Business Capability, Blueprint → Technical Capability including conditional interface needs, State → external Application or Platform, Application or Platform → provider Platform through bindings, Implementation → concrete Blueprint |
| PERFORMS | Component → Step, projected from the Step's single performer |
| TRANSITIONS_TO | Step → same-Workflow Step with optional condition |
| SPECIFIES | State → Platform or Application, Implementation → selected Component or Subsystem |
| SPECIALIZES | Blueprint → at most one pinned parent Blueprint |
| BINDS_TO | InformationObject → responsible Component or physical Implementation, Implementation → Implementation or provider Component with named ports and properties |
| PRODUCES, CONSUMES | Step → InformationObject, or direct Component assertion for an exchange outside modeled Workflows |
| CONNECTS_TO | Implementation → Implementation with protocol, port where applicable and encryption |
| REVISION_OF, DERIVED_FROM | Revision → stable identity, revision → same-kind predecessor or State → baseline State respectively |

Retire OWNS. Define endpoint kinds, direction, cardinality, conditions and property schemas for every row. Project authored references and containment once. Resolve reverse lookups, rollups, inherited functionality and Component-to-Product paths with evidence. When several paths support a result, deduplicate the result and preserve every origin. Keep contract, revision, state and implementation identity on contextual paths. A shared Product or Blueprint is never sufficient evidence of shared infrastructure.

## 2. Delivery sequence

Build against a fresh isolated Compose project with a separate port and named PostgreSQL and Memgraph volumes. Keep the existing app available until cutover. Each milestone includes fixtures, validation, projection, API, UI, tests and updated walkthroughs for its slice. Start with one small Orders path before converting every example.

### M1 — Establish the record and graph foundation

- Inventory [existing fixtures](api/explorer/atlas.json), [bounded snapshots](archive/catalog/orders-snapshots-before-eight.json) and the [partial agreement](api/explorer/orders-data-modernization.yaml). Capture existing routes, record aliases, diagram screenshots and expected journey outcomes.
- In api/explorer update model.go, schema.sql, store.go, data_schema.go, projection.go and graph.go. Match the record and embedded reference types in web/src/enterprise. Validate the full candidate catalog before saving or rebuilding.
- Replace Team and BusinessUnit with ownership metadata. Embed Subsystem and its Components under Application. Replace SubsystemSpecification and ArchitectureSnapshot with Contract content. Replace Core with Product composition and artifact references, SharedResource with configured selections and external references. Generate new synthetic definitions directly. Preserve historical URLs with a tested mapping where unambiguous.
- Implement canonical keys such as Application/orders/2.0.0#api, Application/orders/2.0.0#subsystem/processing, Workflow/place-order/2.0.0#authorize and Contract/orders/1.0.0#target/api. Reject duplicate local IDs and dangling references. Distinguish reference namespaces.

**Exit** Round-trip all eight kinds through JSONB and YAML. Rebuild twice with identical node, relationship, scope and evidence sets. Schema lists exactly 15 verbs and five embedded architectural kinds. No retired record kinds appear in search or storage.

### M2 — Prove logical and technical definitions

- Build Ecommerce, Orders, Billing and Place Order. Derive participation from performers. Resolve stable Component IDs against exact Application revisions in each State, including external participants. Catalog discovery can show stable identities. Historical traversal cannot substitute today's preferred revision.
- Keep groupings optional, flat and non-overlapping initially. Reject incompatible performers, missing ports, invalid transition targets, hierarchy cycles and mixed capability classifications. Distinguish missing catalog coverage from contradictory data.
- Rebuild Compute, Private API, Private Worker, Regional HA and their Products first. Validate combined inclusion and specialization cycles. Inherit parent definitions with origins. Expose composed capabilities and interfaces explicitly. Validate optional through mappings and keep vendor-only functionality separate. Keep AWS resources inside patterns and selected values inside Implementations.
- Update classification.go, activities.go, governance.go, BlueprintRecord.tsx, Workflow.tsx and Information.tsx. Present authored, effective and configured views. A configured view always names its source Contract and State.

**Exit** Predictive Scaling on a Product alone never appears as supported by Private API. A shared Blueprint accepts distinct Orders and Billing configurations. Reject fixed overrides, abstract selections and invalid capability or endpoint bindings. A Workflow revision can add a performer without rewriting unchanged Applications.

### M3 — Deliver complete Orders comparison and agreement (Journey A)

- Replace snapshot.go resolution and update agreement.go, contract_governance.go, revisions.go and compat.go. Use one independently resolvable states collection. An established change agreement has one baseline, ordered intermediates, one target and unordered alternatives. Allow incomplete drafts and a baseline-only registration for existing architecture.
- Resolve Platform pins into exact member revisions. Reject conflicting direct pins. Resolve complete or partial boundaries before computing coverage. Keep subjects, external references and exclusions distinct.
- Give each Implementation one concrete Blueprint pin, local ID, optional external service identity and validated configuration. Support multiple subjects and repeated selections. Require a demonstrated purpose for subjectless supporting selections. Bind local Implementation IDs within one State. Validate effective ports, types, capability requirements, constraints, representations and independent network paths.
- Compare by stable subject and explicit transition mappings. Support retain, migrate, modernize, replace and retire with split and merge endpoints. Compare property changes even when both endpoints match. Require explicit handling of additions, removals and ambiguous matches. Keep proposals outside the ordered path.
- Keep scope to objective, capabilities with intent and exclusions. Link mappings, dependencies, assumptions, constraints, risks, requirements, criteria, tests, evidence requirements and approval requirements by validated local IDs. Keep each clause authored once. Cover every required criterion before submission.

**Exit** Journey A works from the Contract comparison to configured technology, evidence and reverse impact. Saving a proposal leaves accepted revisions and previous selections intact.

### M4 — Resolve production architecture and partial changes (Journey B)

- Preserve lifecycle.current for preferred published definitions. Introduce a separate audited production designation for exact Contract revision, State and responsibility. Store operational selections outside immutable specification content. Enforce exclusive active responsibility keys transactionally in PostgreSQL, including concurrent writes. A responsibility key must survive a local Implementation rename and distinguish simultaneous roles such as primary and recovery.
- Preview the effective production composition and affected consumers before changing a selection. Require an explicit prior selection, expected sequence, effective time and supersession for overlaps. Reject stale writes, gaps, conflicting pins and broken cross-boundary bindings. Keep the previous designation history and approved digest intact.
- Register an initial approved baseline or promote an accepted State. Proposals remain ineligible for production selection. Resolve cross-boundary dependencies against an exact external pin and interface. Omitted architecture remains outside the comparison. Validate the combined result before committing the entire selection change.

**Exit** Journey B changes only the selected responsibilities. Two concurrent conflicting promotions cannot both succeed. An as-of read reproduces the previous architecture. No change to a catalog current flag rewrites a Contract.

### M5 — Exercise shared and repeated Implementations (Journeys C and D)

- Add cross-application, multi-region and external-service fixtures. Resolve shared selections by common State-local Implementation or matching external system and ID. Track endpoint, topic and consumer-group differences separately. Preserve distinct selections across Contracts.
- Update data_search.go, graph.go, contract links, impact and neighborhood traversal. Evaluate each path within its State before unioning results. Allow explicit external identity lookups across Contracts without joining unrelated internal paths. Keep technical connectivity separate from functional exchanges.
- Replace the Banking group edit shortcut with validated edits to a draft State or a new proposal. Don't mutate accepted history.

**Exit** Journeys C and D pass positive and negative path checks, including repeated identical Blueprint pins, shared-service discovery and state-specific properties.

### M6 — Integrate the workbench and cut over

- Retain /api/entities, /api/explorer and Data Explorer search and schema routes. Extend entity actions in main.go for State resolution, comparison, validation, production preview, guarded selection and history. Return exact keys, origins, unresolved references and advisory findings. Preserve draft validation without saving, stale-write protection and graph recovery after a committed record change.
- Update Explorer.tsx, Entity.tsx, Agreement.tsx, ContractLinks.tsx, Directory.tsx, Maps.tsx, Orders.tsx, Data Explorer and shared models. Use a single Contract experience with baseline and target comparison, optional intermediates and alternatives, implementation drill-down, traceability, governance and production history. Distinguish functional, technical and network perspectives. Collapse Implementations only when detail and shared identity remain discoverable.
- Preserve entity-first navigation, breadcrumbs, AWS icons, Blueprint version and variant controls, inspector toggles, search and filters, Back, refresh and scoped deep links. Keep Definition, Effective, Record and Relationships inspectors. Mark authored versus derived results and link to evidence. Map retired routes to exact replacements or an explained choice when several Contracts apply.
- Capture before and after at 1440, 1024 and 390 pixels. For changed screens record the usability review, Mobbin references, alternatives considered, selected direction, navigation checks and refinements in design/DESIGN_DECISIONS.md.
- Refresh README.md, RECORDS.md, ARCHITECTURE_CONTRACTS.md and GOVERNANCE.md. Document fixture IDs, external references, aliases, API examples, limitations and rollback steps.

**Exit** All gates below pass on the integrated build. Switch the normal local port only after verification. Preserve original volumes and matching build/configuration for rollback. Smoke-test health and all four entry routes after switching.

## 3. End-to-end acceptance journeys

### A — Orders from on-premises to AWS

1. Open Ecommerce → Orders → Place Order. Trace Storefront and Orders API through validation, approval or rejection and persistence. Follow Order Record through summary and export consumers to the authoritative Order Ledger. Preserve Workflow Step evidence.
2. Open the complete Orders agreement. Compare S1 on-premises and Oracle, S2 hybrid with Oracle writer, S3 Regional HA Aurora with API writer and Reporting reader. Verify one logical ledger and distinct physical representations.
3. Inspect S4 read scaling and S5 capacity as sibling alternatives. Follow S5 API → Private API 1.1.0 → Compute → EC2 and Auto Scaling, then reverse to matching consumers. S3 and Billing retain 1.0.0. Verify configured values, inherited constraints and Product-only capability isolation.
4. Trace preservation of the order outcome to measurable criteria, tests, external evidence and acceptance authority. Simulate expired external artifact certification without a Core node. Approval remains separate from advisory eligibility. No missing assessment may appear passed.

### B — Independent Orders database and reporting agreement

1. Start a separate test scenario with the complete hybrid architecture designated current. Select only Ledger, Reporting and the affected bindings. The API writer connection crosses the boundary. API hosting and Billing remain excluded.
2. Compare the bounded Oracle baseline and Aurora target. Trace M04 → REQ-03 → AC-04 and AC-05 → TEST-03 → ER-03 and AP-04. Require zero Reporting writer queries and maximum reader lag of 60 seconds during a one-hour representative load assessment. Distinguish required thresholds from observed results.
3. Preview and explicitly supersede the affected responsibilities after acceptance. Verify the original API hosting, Storefront and export storage remain current, external writer still resolves, Reporting uses the reader and the previous agreement still renders unchanged.
4. Reject a competing stale promotion, an unresolved external endpoint and an attempt to interpret an omitted Component as retired. Show both Contracts from Orders with distinct coverage.

### C — Ecommerce across Orders and Billing

1. Resolve Ecommerce membership once. Trace Place Order → Authorize Payment → Billing API → Payment Processing. Follow Payment Request and Payment Decision across Applications and check approved and declined paths. Billing participates without gaining Order Processing as a provided capability.
2. Compare two independent Private API Implementations with distinct instance sizes and scaling limits. Verify their exact endpoint bindings and HTTPS connectivity. Add a single shared messaging Implementation with publisher and consumer bindings for Order Created Event.
3. Verify two hosting selections, one messaging selection and explicit physical representation evidence. Change one hosting configuration without modifying the other. Test a split from shared hosting and reverse merge using explicit transition mappings.
4. Open the Orders-only agreement. Resolve Billing as an external participant with integration obligations and no Billing migration selection.

### D — Commercial Banking and shared technology impact

1. Open Commercial Banking → Transaction Processing → Settlement Processing. Trace Transaction Completed through the shared Kafka/MSK selection. Inspect Apigee and cache dependencies alongside the logical information flow.
2. Compare P2–P4. Hold the logical endpoints and selected Blueprint revisions constant across P3 and P4 while changing only the settlement consumer group in the test case. Assert the diff, inspector and scoped graph agree. P3 retains its original value.
3. Select the same API Blueprint twice for primary and recovery. Bind each to its own database. Assert traversal cannot cross regions without an explicit connection.
4. Use two independent agreements referencing one external service plus a control with the same Product and a different external ID. Shared-service impact includes only matching identities. Blueprint impact can span both Platforms. Repeat after rebuilding Memgraph.

## 4. Release gates and evidence

| Gate | Evidence required |
|---|---|
| Record integrity | Positive and negative schema tests for every kind and embedded reference, deterministic YAML round trips, revision isolation and draft immutability |
| Graph integrity | Compare sorted identities, edge properties, scope, paths, evidence, impact and eligibility before and after rebuild and restart. Exercise an interrupted projection and retry |
| Contract integrity | All four journeys through Go API tests and Playwright, including invalid configurations, overlap races, stale writes, read-only history and no selection leakage |
| Governance | Separate agreement and implementation status. Verify append-only reviews, certifications, exceptions and evidence against exact digests. Changing approved terms requires a new revision |
| UX | Account for the existing 653 routes at each of three widths, documenting replacements for retired URLs. Add journey-specific checks and captures. Require zero unexplained failures |
| Integration | Run `just test` for vet and TypeScript, `just e2e` for isolated Go and browser checks, `just test-blueprints` for isolated persistence and restart, then `just check` after cutover |

Wire new journey scripts into web/package.json. Update the justfile's old review-array offset, fixed graph property count and hard-coded Blueprint total to check the actual evidence reference, exact projected fixture inventory, allowed properties and relationship paths. Keep destructive cleanup confined to disposable test projects. Record command output, fixture versions, route counts, screenshots and known limitations in a release checklist.

**Outside delivery** Legacy data migration, production authentication and approval authority, project scheduling, orchestration, assessment execution, infrastructure deployment and reconciliation, and non-production environments remain external or deferred.
