# Atlas implementation plan

Status — Four phases implemented and tested. See the [verification log](VERIFICATION.md) for gate results, fixture changes and remaining external evidence. The [review](README.md) records the starting evidence.

**First deliverable — Commercial Banking P2 → P3.** An architect can start at the business capability, trace the transaction write and settlement dependency, compare the incorporated and local decisions, inspect their Blueprint and Product origins, and identify outstanding acceptance evidence. Complete this journey on the existing records before changing the authoring format.

| Phase | Deliverable | Review coverage |
|---|---|---|
| 1 | Correct the Banking journey from record to screen | F1–F6, Component portion of M1, interface item 1 |
| 2 | Express the same agreement in one concise Contract format | M1–M5, M7, overlap and partial coverage |
| 3 | Resolve request-level offerings and compare alternatives | M6, M7, Orders, Risk and ERP |
| 4 | Apply the verified behavior throughout the workbench | Interface items 1–5, catalog-wide F1–F6 regression |

Keep the eight managed kinds, PostgreSQL JSONB authority, generated YAML and rebuildable Memgraph projection. Reuse existing relationship names, scoped embedded nodes and the validation registry. Keep approvals and assessment results external with references on the record. Provisioning, execution, project coordination and deployed-state reconciliation remain outside Atlas.

Each phase includes API, projection, UI, tests and documentation for the behavior it touches. Record observed results against its gate before starting the next phase. Run destructive tests only in disposable Compose projects. Preserve development volumes. Use new synthetic revisions for changed published definitions. Keep old pins and deep links readable. No bulk migration of development data is required.

## Phase 1 — Commercial Banking correctness

Begin with [P2 → P3](http://localhost:18081/#entities/Contracts/banking/2.0.0/Architecture/Difference/p3/from:p2). Freeze the original comparison as a fixture. Reproduce the review defects with failing tests before changing the implementation. Use the existing state syntax in this phase.

### 1.1 Prove the Ledger obligation (F1, M1)

1. Add Component → REQUIRES → Component to the shared schema, typed Application definitions and projection. Resolve local IDs against the pinned owner revision. Declare Transaction API → Ledger with operation write and Event Publisher → Ledger with operation read. Preserve PRODUCES, CONSUMES and the authoritative Transaction Record → Ledger binding. Never infer a direct database dependency from an exchange alone.
2. Describe permitted operations on Blueprint interfaces. Resolve the active implementation role, compatible input and output. Infer only a unique valid choice. Validate explicit and inferred selections identically. Require an explicit dedicated reader when both writer and reader can serve reads. Preserve inherited selections unless explicitly changed. Show the reason for unresolved or conflicting choices in validation preview.
3. Check interface-specific properties after inheritance, including subscription groups, promotion activation and managed replication. Require primary coverage for active logical responsibilities. Keep subjectless supporting implementations valid. Preserve any explicit recovery endpoint with independent bindings.
4. Extend the review probes. Reject a reader for a write, a Kafka group on a database binding, a missing mandatory subscriber group, a managed replication output for application traffic and a recovery-only API. Removing the writer binding must yield either a visible unique derived writer or an unsatisfied obligation. Reject ambiguous paths. Confirm a valid draft round-trip, stale-write protection and unchanged authored YAML after resolution.

Start in [projection](../../../../api/explorer/projection.go), [binding resolution](../../../../api/explorer/binding_resolution.go), [state validation](../../../../api/explorer/snapshot.go) and [connectivity](../../../../api/explorer/connectivity.go).

### 1.2 Make the same decision visible everywhere (F2–F5)

Use the existing [comparison](../../../../api/explorer/production_compare.go) and [Roadmap](../../../../api/explorer/roadmap.go) as the source of changed field paths, before and after values and defining Contract pins. Supply stable decision membership to Architecture and Impact. Retain presentation grouping. Label decision and field counts separately. Remove duplicate classification in [Contract differences](../../../../web/src/enterprise/contract-delta.ts) and [Decision Review](../../../../web/src/enterprise/DecisionReview.tsx).

Trace direct exposure from bindings on both sides of the comparison. Add functional evidence, deduplicate clients and preserve distinct paths. Keep supporting infrastructure and potential downstream exposure separate. Correct [Impact traversal](../../../../web/src/enterprise/plan-impact.ts) and the [test that currently expects the event to change](../../../../web/banking-impact-check.cjs).

| Comparison | Required result |
|---|---|
| Transaction S2 → S3 | One primary Ledger modernization. Transaction API writer and Event Publisher reader are directly exposed. Trace Transaction Record → Publisher → Transaction Completed → Settlement Worker → Settlement Position. Settlement remains potential. |
| Banking P2 → P3 | Incorporate S3 once in place of S2. Settlement, Operations and Regulatory stay on S1. Separate the primary change from three Banking decisions covering recovery implementations, writer binding and replication with recovery information location. |
| Recovery filter | The recovery API selects its writer after promotion. Recovery Ledger references the primary for asynchronous replication. Show missing recovery ingress and reader paths. Never claim proven failover or direct primary-client exposure from replication alone. |
| P3 → P4 | Only the subscription group changes from settlement-v1 to settlement-v2. Publisher unchanged. Both external providers retained. Reopening P3 still shows v1. |
| Topic proposal from P3 | One topic configuration change from 12 to 24 partitions. Both clients directly exposed. Event revision and broker unchanged. Another topic carrying the same event stays outside impact. |
| Gateway proposal from P3 | Remove Enterprise Integration and its gateway binding. Retain Enterprise Messaging. No provider simultaneously marked removed and unchanged. |

### 1.3 Complete the user journey (F6, interface 1)

Start at Platform → Transaction Processing → logical dependency → Transaction Record → Ledger. Follow Roadmap → defining Contract → selected implementation → Blueprint → Product and back. Inspect the agreement's endpoint and replay criteria. Keep logical requirements, exchanges, bindings and connectivity independently switchable. Turning Connectivity off must suppress network claims even with shared resources visible.

Show the difference between an effective design and missing desired-production prerequisites. List required and selected provider pins with links to previews. In isolation verify the missing-provider case, then select the provider baselines and repeat. Preserve separate acceptance checks for target promotion. Never silently promote a dependency.

**Gate 1.** On the original fixture reconcile 13 fields across four P2 → P3 decisions, 12 → 14 implementations, 12 → 14 technical bindings, 8 → 9 network connections and 5 → 6 information locations. Account separately for any new revision-pin changes. Verify the table through API, scoped graph, Architecture, Roadmap and Impact List/Graph. Exercise all four map lenses, selection toggles, Back and refresh. Run focused Go tests and the Banking impact, map and provider browser checks. Save before/after evidence and update the Banking walkthrough.

## Phase 2 — One Contract model

Use the verified Banking scenario as the equivalence test. Introduce the following rules in order.

1. **Subjects and coverage (M1–M2).** Contract SPECIFIES stable Platform, Application, Subsystem, Component, Workflow or Information Object subjects. States select exact revisions. Implementations specify the responsibilities they fulfill with roles on the relationship. Expand embedded constituents and selected Subsystem members. Platform membership alone grants no authority to change member Applications. Derive participation and potential impact separately. Put capability intent, objective and descriptive exclusions in scope. Put mandatory preservation in requirements.
2. **Authoring (M3).** Use one frozen baseline, inline, explicitly empty for greenfield or based on an exact prior selection. Apply shared target decisions and optional sibling candidates. Require a named option pin when multiple choices exist. Keep independently deliverable changes in separate agreements. Treat historical intermediates as readable history. Generate embedded states for traversal. Reuse the [existing authoring adapter](../../../../api/explorer/desired.go) to avoid a third resolver.
3. **Implementations and bindings (M3–M4).** Key implementations by local ID. Allow one simple subject or expanded references with roles. Infer only an unambiguous sole primary. An explicit empty subject list means supporting detail. Key bindings by source and input, with a simple destination or expanded output and validated properties. Prefer stable logical endpoints. Use implementation references for role-specific or subjectless endpoints. Preserve property-only inherited patches and explicit removals.
4. **Composition (M4–M5).** Keep baseline lineage, incorporated architecture and external providers distinct through basedOn, includes and requires. Preserve exact Contract, revision, option and local ID through composition. Match a complete replacement by logical subject and compatible predecessor. Remove stale inherited contributions and revalidate retained cross-boundary bindings. Import only covered decisions and obligations from partial agreements. Discover overlaps automatically and compose only selected pins. Surface incompatible choices without last-write-wins behavior.
5. **Acceptance (M7).** Trace common and option-specific requirements to affected subjects, decisions, tests, criteria, authority and external artifacts. Distinguish assessed results, unresolved obligations and advisory eligibility. Retain digest and selection context. Prevent a P3 settlement-v1 result from silently satisfying P4. Keep the historical P4 example and exercise an independent group-change agreement against P3.

**Gate 2.** Round-trip authored definitions and reproduce Phase 1 decisions after a graph rebuild. Demonstrate complete Application modernization, partial Ledger modernization and requirements-only disaster recovery together. Confirm API hosting survives a partial Ledger change. Test conflicting primaries, stale baselines, two local IDs named db, a renamed successor, a removed interface, shared implementation split/merge and two clients of one cache. A recovery obligation without a compatible offering must remain visibly unresolved. Update the record, relationship and agreement documentation.

## Phase 3 — Request-level Blueprints and shared providers

Start with Orders and rerun Banking after every offering change. Preserve standalone concrete Blueprints, abstract definitions, pinned specialization, Product capability evidence and existing production references.

| Journey | Work and proof |
|---|---|
| Orders | Compare Managed Aurora and Managed RDS as concrete choices under abstract Managed Relational Database from the same Hybrid S2 Oracle baseline. Share PostgreSQL, availability, encryption, writer and dedicated Reporting reader obligations. Hold freshness and reconciliation criteria constant. Reject an option with no compatible reader. Retain the existing S3-based RDS draft as a later replacement scenario. Normalize transport and protocol before comparison. |
| Ecommerce | Verify Billing S1 retains hosting. Recheck payment approval, decline, invalid order and Order Created consumption. Verify separate Orders and Billing Private API pins and configurations, including the 1.1.0 proposal. |
| Banking | Use standard recovery requirements by default. Preserve the explicit recovery variant of the journey where promotion and replication endpoints are independently selected. Prove that a proxy can remain separately replaceable and that consuming a cache does not give it the clients' responsibilities. |
| Market Risk | Trace SFTP → snapshot function → Kubernetes job → profile. Test rejection of incomplete input, snapshot and model provenance, four 512 GiB workers and a pool with sufficient aggregate memory but insufficient per-node capacity. Carry reproducibility criteria into Batch. |
| Corporate ERP | Verify restricted placement, separate access from Risk, one-day raw-file retention, no payload logging, 60-minute privileged sessions and revocation criteria. Carry the obligations into Fargate review. Flag controls awaiting evidence. |

**Gate 3.** Batch and Fargate remove only their own selected Compute dependencies. Inspect provider impact in both directions. Do not infer sharing from Product identity. Confirm independent alternative selection, production pin stability and origin evidence. Run patterns, placement, proposal, workflow and relevant browser journeys. Document the new offerings and remaining historical examples.

## Phase 4 — Consistent workbench and final verification

| Interface finding | Delivery check |
|---|---|
| 1. Perspective boundaries | Apply Banking's logical, information, binding and connectivity separation across all platforms. Retain selectable nodes and visible evidence for unknown connections. |
| 2. Decision before inventory | Lead with baseline, named plan, decisions and unresolved obligations. Put inherited technical defaults in the inspector. Collapse inactive mobile filters so the first change is visible. |
| 3. Inspector and navigation | Standardize Definition, Effective, Record and Relationships. Show authored YAML, resolved origins and evidence. Keep provider navigation under Platforms and distinguish defining agreements from consumers. |
| 4. Data Explorer | Center the pinned revision and expose its subject, baseline, options, contributors and providers. Preserve search, filters and selection across Records, Graph and Schema. Verify new rules originate in backend validation. |
| 5. Example-specific assumptions | Replace Banking P3 aliases and fixed Compute layout assumptions with selected record data. Test renamed IDs, changed provider pins and an offering without an Auto Scaling group. Keep AWS icons, variant and version selectors. |

**Gate 4.** Replay every returned transition, including the [seven earlier discrepancies](README.md#f5-one-selection-has-two-definitions-of-a-difference). Compare field membership and authorship as well as totals. Ensure every decision drills down to evidence. Check versions, alternatives, breadcrumbs, Back, refresh, keyboard access and mobile selection. Capture changed views at 1440, 1024 and 390 pixels. Update design decisions and user journeys.

Run `just test`, `just e2e` and `just test-blueprints`. Retain the existing 1,102-route baseline at all three widths and add new paths. Verify projection rebuild parity, validation without saving, draft persistence, stale writes and guarded production selection. Publish a verification log beside this plan listing actual results, intentional fixture changes, unresolved findings and external evidence still required.
