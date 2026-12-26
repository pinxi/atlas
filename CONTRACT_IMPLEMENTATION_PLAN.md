# Atlas Contract implementation plan

**Status — All four phases verified.** Start with [Commercial Banking P2 → P3](http://localhost:18081/#entities/Platforms/banking/p2/roadmap). Finish this journey through records, graph, API and Explorer before converting the other examples. Record the result of each gate before starting the next phase.

An architect should be able to select a change, identify the agreement that owns it, follow its dependencies to a pinned implementation and explain who might be affected. A reviewer should be able to reproduce the same answer after a provider changes.

## 1. Commercial Banking P2 → P3

### 1A. Establish the comparison before refactoring

Use [the published Banking agreement](http://localhost:18081/#entities/Contracts/banking/1.0.0/Architecture) and [Transaction Processing S2 → S3](http://localhost:18081/#entities/Contracts/transaction/1.0.0/Impact) as fixtures. Preserve their revision identities and evidence. Model the revised Banking Platform and agreement as new 2.0.0 examples, pinning compatible Application, provider, Blueprint and incorporated Contract revisions. Introduce the new provider boundaries in **both** P2 and P3. Keep model changes out of the business comparison.

| Responsibility | P2 agreed baseline | P3 target | Decision owner |
|---|---|---|---|
| Transaction Processing | S2, on-premises PostgreSQL | S3, Regional HA 1.1.2, one reader | Transaction Ledger Modernization |
| Primary API and publisher | Writer and reader respectively | Same selections on the replacement ledger | Transaction Processing |
| Recovery API and ledger | Absent | Additional implementations of the existing API and ledger | Commercial Banking |
| Recovery paths | Absent | Recovery writer after promotion and asynchronous replication from primary | Commercial Banking |
| Settlement, Operations and Reporting | S1 each | Retained | Incorporated agreements |
| Event transport | transactions, 12 partitions, settlement-v1 | Retained | Banking topic and settlement binding |
| API proxy and shared cache | transaction-v1 and 120-second Valkey cache | Retained | Commercial Banking |

Keep Public API pinned for the primary and recovery example. Flag whether direct public ingress is intended behind Apigee for a separate decision. Exclude automatic failover, topic scaling, consumer group changes and gateway redesign from P3.

**Gate 1A.** Capture baseline comparison, existing links and expected origins in tests. P3 selects exactly one Transaction Processing state. Preserve four review items — incorporated ledger modernization, recovery implementations, recovery writer binding and replication. The implementation diff has one modification and two additions.

### 1B. Change the record and graph vocabulary

- Keep [eight managed kinds](EIGHT_ENTITY_PLAN.md), PostgreSQL JSONB, deterministic YAML, exact revision references and a rebuildable Memgraph projection. Extend the existing relationship registry in `api/explorer/data_schema.go` for validation, Schema and traversal together.
- Rename embedded Realization to Implementation and authored `realizations` to `implementations` across Go, TypeScript, API, graph labels, queries, fixtures, editors, filters, inspectors and docs. Keep the existing `IMPLEMENTS` verb for patterns and capabilities. Preserve state-local IDs and qualified references through composition.
- Allow Platforms to include Applications, comprise logical Components and provide technical Capabilities without a placeholder Application. Derive available business capabilities from member Applications. Allow mixed Platforms. Derive consumer dependencies from bindings separately from membership.
- Each Implementation requires one concrete Blueprint revision and zero or more valid logical subjects. Use role for primary or recovery. A subjectless Implementation supports other architecture through bindings, connectivity or published interfaces. Warn on disconnected drafts and reject unexplained orphans at acceptance. Leave private resources inside a Blueprint.
- Use a read adapter for historical records and old links. Preserve signed bodies, digests, frozen states and production history. Normalize old representations for reads without inventing missing topic or provider identities. Emit only the new vocabulary for new drafts. Never accept two conflicting spellings in one draft. Test both fresh and populated stores using isolated data.

**Gate 1B.** Round-trip both binding shapes and new records. Reject dangling subjects, abstract Blueprints and invalid references. Old Banking links and accepted evidence still resolve. Schema and graph agree on Implementation identity. Keep the workbench operational during the transition.

### 1C. Author the minimum Banking architecture

| Authored responsibility | Where it belongs |
|---|---|
| Transaction Record | Transaction API produces it, Event Publisher consumes it, Transaction Ledger maintains it authoritatively |
| Transaction Completed | Publisher produces it, Settlement Worker consumes it, Banking's Transaction Event Stream transports it |
| Position | Settlement Worker produces it. Complete the logical alignment to Settlement Ledger |
| Managed Event Streaming | Enterprise Messaging Platform Component with broker output, implemented by its own Contract through a managed Kafka cluster Blueprint and Amazon MSK |
| API Management | Enterprise Integration Platform Component with environment output, implemented through its provider Contract and Apigee |
| Transaction topic | Banking Implementation specifying Transaction Event Stream. Keep topic name, partitions and replication factor here once |
| Transaction proxy | Supporting Banking Implementation bound to the gateway environment and Transaction API backend over mTLS |
| Shared cache | Supporting Banking Implementation bound by Operations API and Regulatory Reporting. Infer no information exchange from cache access |

Add compatible worker inputs, typed outputs and provider selectors in pinned revisions. Preserve producer and subscriber semantics and the consumer group on the subscriber binding. Keep internal resources such as listeners and security groups inside Blueprints. Move no provider infrastructure into the consumer's implementation count.

P2 includes four complete Application states. P3 derives from P2, replaces Transaction S2 with S3 as a whole, adds two recovery Implementations and two bindings. Revalidate retained references after replacement and reject removed endpoints or incompatible interfaces. Keep the same logical Components and Information Objects. Pin provider definitions in external references. Use INCLUDES for incorporated states and BINDS_TO for external providers.

**Gate 1C.** Resolve four Applications, nine Application Components and one Banking Component. P2 has 12 local and incorporated Implementations, P3 has 14. Both contain two supporting Implementations. Eleven are unchanged. No duplicated provider cluster, event stream, logical ledger or recovery Application.

### 1D. Resolve bindings and derive relationships

Reuse `composition.go`, `snapshot.go`, `connectivity.go`, `projection.go` and `production.go`. Apply one resolution path for preview, save, comparison, graph, impact and production checks.

1. Resolve pinned state inheritance and whole-state incorporation. Qualify local identifiers and preserve authorship at each step. Resolve effective Blueprint configuration, fixed values, overrides and interfaces.
2. Validate the two binding forms below by endpoint type. Remove the authored `representations` collection from new records. Keep physical information locations available as a derived view.
3. Resolve external logical interfaces to a provider state and Implementation. Match a unique compatible name and type or require an explicit output mapping. Reject ambiguity, missing outputs, incompatible types and cycles. Do not select a provider by capability alone.
4. Derive information alignment from the logical responsibility and role. Derive recovery coverage only with a valid replication source and an explicit Blueprint guarantee of complete coverage, or a declared subset. Reject conflicting authority, invalid subsets and unsupported overrides. Unknown coverage stays unresolved. Keep intended copies distinct from successful replication evidence.
5. Derive network paths only from declared interface rules. Trace the topic's events interface through its broker input to the MSK endpoint. Do not infer reachability from arbitrary graph paths, ARNs or replication dependencies. Retain explicit connectivity for exceptions and reject contradictions. Show recovery writer activation after promotion. Distinguish dependency direction from replication data movement.
6. Attach scope, origin, exact record and state references, contributing fields and binding path to derived edges. Deduplicate direct and workflow-derived exchanges while retaining all evidence. Keep graph projections out of editable definitions.

**Technical binding** — key by qualified source and named input for single-valued inputs. A property-only patch retains the selected target and output.

```yaml
bindings:
  - from: settlement/settlement-worker
    input: events
    to: transaction-topic
    output: events
    properties:
      consumerGroup: settlement-v1
```

**Information exception** — key by exact Information Object, qualified target and role. Multiple copies must coexist without overwriting each other. Use this only when the physical alignment needs an explicit decision. The example illustrates the syntax and should be absent when full recovery coverage is derivable.

```yaml
bindings:
  - from: InformationObject/transaction-record/1.0.0
    to: transaction-db-recovery
    properties:
      role: recovery
```

An explicit exception takes precedence for its scoped alignment only. It cannot override a conflicting source guarantee silently. Editing, removing or replacing either binding form must leave its baseline and sibling states unchanged.

**Gate 1D.** Test both valid and invalid bindings, complete and selective replication, conflicting connectivity, stale writes and deterministic projection rebuild. Prove the API and graph agree on topic transport, primary authority, recovery coverage and the broker connection. No unsubstantiated recovery traffic or failover claim.

### 1E. Deliver the review journey

- Use the same resolved change set in Platform and Application Roadmap, Contract Architecture, Impact and Data Explorer. Retain Contracts, Changes and Map, the four lenses, application boundaries and the primary, recovery and shared sections.
- Show logical responsibilities by default. Reveal selected Implementations, external providers and connection evidence on demand. Let a second click clear a selection. Preserve state, lens and selection through deep links, refresh and Back. Show authored versus inherited and derived facts in the inspector.
- Follow the changed primary ledger to the API and publisher, then Transaction Completed and Settlement Worker. Distinguish potential downstream exposure from unchanged supporting providers. Exclude unrelated cache consumers and avoid double-counting incorporated S3.
- Preserve the agreement's exclusions, technical dependencies, risk of unproven failover, testing, evidence and approvals. Keep criteria nested under requirements. Trace composition, recovery writer, replication, topic clients and settlement continuity to review items. External reports establish reconciliation and operational readiness. Keep governance evidence on records.

**Gate 1E — first end-to-end release.** Open Banking P2 → Roadmap → Changes → Map → Contract → incorporated S3 → Regional HA → Back → Impact. Inspect both ledgers and the event path through Enterprise Messaging. Verify all four lenses at 1440, 1024 and 390 pixels, including keyboard navigation, refresh and deselection. Save a draft, reload, rebuild the graph and reproduce the same answers. Stop expansion until this passes.

## 2. Prove independent change and provider evolution

- **P3 → P4 alternative.** Change only the settlement binding property from settlement-v1 to settlement-v2. Keep endpoints, 12 partitions, infrastructure and connectivity unchanged. Verify preview, save, refresh and historical isolation.
- **Topic scaling proposal.** Pin the revised P3 baseline and change only the topic Implementation from 12 to 24 partitions. Preserve settlement-v1. Identify publisher and worker as consumers and MSK as supporting infrastructure. Keep alternatives and proposals out of the ordered transition.
- **Provider lifecycle.** Preserve the exact provider Contract revision, state, Implementation, Blueprint and output with the accepted resolution. Include frozen selections in the agreement digest before sign-off. Distinguish as-agreed, current desired production and proposed resolutions. Old agreements never follow a new current pin silently. Compatible replacement requires no consumer revision. Show removed interfaces and incompatible constraints as findings with affected paths. Keep production designation separate from exploration.

**Gate 2.** All three Banking scenarios agree across Roadmap, Architecture and Impact. Exercise a compatible broker replacement, an incompatible interface removal and a missing current provider selection. No leaked properties, duplicate scenarios or historical rewrites.

## 3. Apply the pattern to Market Risk and Corporate ERP

Introduce Enterprise Compute with Container Hosting, Batch Compute and Application Compute Components. Use one provider Contract for the cluster and separately selectable node pools. Split cluster, node pool, Job and Deployment Blueprints. Workloads require hosting and placement through compatible inputs. The provider selects EKS and EC2. Avoid duplicate infrastructure and duplicate capability declarations.

- **Market Risk.** Bind Risk Calculator to cluster and batch placement. Clarify memory per worker, concurrency, overhead and provider capacity. Model portfolio positions and their producer, validated snapshot lineage, rejection of incomplete inputs, the file trigger and authorized job submission. Identify a profile consumer only when defined. Avoid duplicating identical Platform and Application obligations.
- **ERP.** Bind Workforce ERP to cluster and application placement. Preserve restricted HR handling, retention and session changes. Require evidence of isolation and permit a separate restricted cluster and matching placement. A dedicated pool alone does not prove isolation.
- **Impact.** Batch capacity changes reach Risk directly. Cluster changes reach both consumers. Restricted placement changes reach ERP. Validate that selected capacity belongs to the selected cluster and distinguish four 512 GiB worker requests from total schedulable capacity.

**Gate 3.** Follow each workload to a shared provider and back. Reproduce accepted selections after a provider upgrade. Demonstrate a removed batch interface affecting only Risk and an incompatible ERP placement. Preserve both existing workflow journeys.

## 4. Complete catalog adoption and release

Apply the same rules to Ecommerce, Orders and Billing. Verify Oracle → Aurora, Reporting writer → reader, Order Record lineage, partial agreements and unchanged Billing pins. Finish the remaining active fixtures, search, Schema, graph neighborhoods, filters, export, documentation and user-facing terminology. Keep old vocabulary only where needed for historical reads and compatibility tests.

**Gate 4.** Run focused Go and Playwright checks throughout, extending the existing composition, representation, connectivity, production, Roadmap, Banking map, Impact, topic, catalog and platform checks. Finish with `just test`, `just e2e` and `just test-blueprints` on isolated datasets. Record actual route totals, before-and-after captures, API and graph parity and any unresolved findings. Preserve development volumes and user edits. Update [Contract documentation](ARCHITECTURE_CONTRACTS.md), [record documentation](RECORDS.md) and [design decisions](design/DESIGN_DECISIONS.md) as each gate lands.

No new managed entity kinds, relationship verbs, orchestration engine, infrastructure provisioning or assessment execution are needed.

## Verification log

**Phase 1 passed.** Go tests verified the four review items, 12 → 14 Implementations, scoped dependencies, legacy reads and information exceptions. Isolated HTTP and draft save tests passed. The Banking map, provider inspection, Impact and Back passed at 1440, 1024 and 390 px. After rebuilding the API to match the evidence change, restart and graph rebuild matched 166 records, 765 nodes and 2,686 edges.

**Phase 2 passed.** Verified Banking P2 → P3, settlement group and partition scenarios across Roadmap, Architecture and Impact. Provider preview, missing production selection, proposed selection and Back passed at 1440, 1024 and 390 px. Go tests cover provider evolution and tamper detection. Draft tests verified stale writes and reload.

**Phase 3 passed.** Risk and ERP workflow and provider journeys passed at 1440, 1024 and 390 px. Reverse paths matched both applications for hosting and only the intended consumer per pool. Go tests verified upgrades, removed batch placement, wrong cluster, restricted class, capacity and overhead. ERP isolation remains an external evidence requirement.

**Phase 4 passed.** Verified active information bindings and derived locations across Orders, Billing and Ecommerce, including the partial Orders agreement and Oracle → Aurora writer/reader change. An initial browser run used an older API image and split the Order Created integration. A fresh full run passed after rebuilding with the transport resolver. `just test`, `just e2e`, `just test-blueprints` and the Go suite passed. Playwright covered 887 routes at three widths (2,661 checks, zero layout issues). Restart, rollback and projection rebuild verified 178 records, 826 nodes and 2,977 edges. [Review captures and decisions](design/DESIGN_DECISIONS.md#shared-providers-and-contract-changes).

**Operational boundaries.** Preserved the prior development volumes. The new synthetic store starts separately. Provider previews leave production unchanged. External evidence is still required for actual failover, schedulable capacity and isolation. The historical public-api ID selects the Gateway-backed API with a private listener. No direct public ingress was added.
