# Atlas end-to-end review

18 December 2026 · Local prototype · Review only

These findings describe the original prototype. See the [phased implementation plan](PLAN.md) and [verification log](VERIFICATION.md) for the changes, regression results and remaining external evidence.

**Keep the eight managed kinds. Start with Transaction Processing S2 → S3.** Atlas can show a sophisticated migration, but it can validate an architecture that loses its write path and then exclude the writer from direct impact. The same missing distinction affects both decisions. Creating a Transaction Record is a business action. Depending on a writable Ledger is an architectural obligation. Selecting a particular endpoint is a Contract decision.

The acceptance test for Atlas is whether an architect can answer five questions with evidence.

| Question | Assessment |
|---|---|
| What does the business need to keep working? | Capabilities, workflows and information exchanges are available. The Transaction API's write dependency is only evident in the agreement text and technical binding. |
| What does this particular agreement cover? | State pins and implementation alignments exist. They do not reliably distinguish what the agreement changes, incorporates, consumes or merely affects. |
| Can the proposed offering meet those needs? | Typed interfaces, placement checks and some defaults work. An accepted connection can still contradict the stated business operation. |
| What changes and who needs to review it? | Banking correctly isolates the group change. Some affected clients, provider changes and topic changes are misclassified. |
| How do we know it succeeded? | Requirements, criteria, approvals and external evidence are already represented. Conditions need to follow the selected option and composed obligations. A compatible request is still awaiting external proof. |

The findings below distinguish **observed behavior** from **agreed design still to implement**. Proposed YAML illustrates the intended model and does not parse in the current application.

## 1. Observed behavior to correct first

### F1. A validated Ledger plan can lose the writer

The [Transaction agreement](../../../../api/explorer/atlas.json#L13812) says to keep writes on the primary writer and committed reads on the reader. Starting from the authored specification for `Contract/transaction/2.0.0`, I tested one change at a time using `POST …/validate`. I sent the existing audit sequence and changed specification without saving it.

| Validation probe | Observed | Required behavior |
|---|---|---|
| Unchanged S2 → S3 | Accepted | Accept |
| Override S3 `transaction-api.database` to select `reader` | Accepted | Reject an explicit selection incompatible with write access |
| Remove that binding only in S3 | Accepted | Report unsatisfied write access unless one valid path is automatically resolved and visible |
| Add `consumerGroup` to a database binding | Accepted | Reject properties outside the selected interface |
| Give the only API implementation the recovery role in S2 | Accepted | Flag missing primary coverage for an active API |
| Select a nonexistent output or product-managed replication endpoint for the API | Both rejected | Keep these checks |
| Remove the Banking subscriber group in P2 | Accepted | Require a group when the selected subscription offering mandates one |
| Misspell the consumer group property in P4 | Rejected | Keep this check |

These are definition checks. No modified Contract was approved, saved or deployed. The current requirements are primarily prose. Atlas should validate a structured obligation rather than attempt to interpret prose.

**Smallest correction.** Declare the Application dependency once. Give the consuming input and offering outputs compatible operations. Test explicit and inferred bindings with the same rules. Keep explicit choices for read consistency, dedicated readers and promotion behavior. Check property schemas after inheritance and require primary coverage where appropriate.

See [component fields](../../../../api/explorer/projection.go#L406), [output inference](../../../../api/explorer/binding_resolution.go#L10), [coverage](../../../../api/explorer/snapshot.go#L332), [properties](../../../../api/explorer/snapshot.go#L460) and [port checks](../../../../api/explorer/snapshot.go#L555).

### F2. Ledger Impact misses the API that writes to it

Open [Transaction S2 → S3 Impact](http://localhost:18081/#entities/Contracts/transaction/2.0.0/Impact/Definition/S3/from:S2). Six entities appear by default. Enabling upstream dependencies reveals Transaction API as **Supporting**, excluded from impact totals. Both the API and Event Publisher are [bound to the primary Ledger](../../../../api/explorer/atlas.json#L13715). The implementation behind those bindings is changing even though the output names stay stable.

![Transaction API appears under supporting dependencies](txWriter-1440.png)

**Expected.** Reverse-traverse the resolved bindings of the changed implementation in both states. Show API → writer and Publisher → reader as directly exposed clients. Also retain the publisher's information evidence. Deduplicate the client and show both paths. Keep Settlement potential through Transaction Completed. For a recovery-only change, do not promote primary-only clients to direct exposure. The recovery API's writer activation after promotion is distinct from replication.

The [current traversal](../../../../web/src/enterprise/plan-impact.ts#L298) concentrates on shared endpoints and then treats [upstream producers](../../../../web/src/enterprise/plan-impact.ts#L422) as context. Explicit technical evidence should take precedence over that fallback.

### F3. Topic scaling is assigned to the wrong object

The [changes API](http://localhost:18081/api/entities/Contract/banking-msk/2.0.0/changes?from=p3&to=target) returns one field on the Transaction Stream implementation, `configuration.partitions`, changing from 12 to 24. [Architecture](mskArch-1440.png) calls it “Added” with zero differences under a header showing one difference. [Impact](msk-1440.png) marks Transaction Completed changed and lists Transactions Topic as unchanged support.

**Expected.** Show one modified topic. The event revision and broker remain unchanged. Both Event Publisher and Settlement Worker are direct clients. Another topic carrying the same event must stay out of scope. Keep transaction information as path evidence.

The [comparison](../../../../web/src/enterprise/contract-delta.ts#L282) skips the implementation field, then [recreates the change on the information representation](../../../../web/src/enterprise/contract-delta.ts#L372). The [browser test](../../../../web/banking-impact-check.cjs#L79) currently expects this attribution. Update that expectation alongside the fix.

### F4. Provider retention and removal can be reversed

In [P2 → P3](architecture-1440.png) and P3 → P4, Managed Event Streaming and API Management each display **Removed** and **Unchanged** together. Both exact provider pins are retained. In the [gateway draft](gateway-1440.png), the API removes `Contract/enterprise-integration/1.0.0#p1`. The UI says **Added, 0 differences**.

An external provider has no local Implementation row. [Decision Review](../../../../web/src/enterprise/DecisionReview.tsx#L163) uses a missing local target as evidence of removal. The [UI scope comparison](../../../../web/src/enterprise/contract-delta.ts#L429) omits provider selections.

**Expected.** Compare provider pins directly. Banking keeps Messaging and Integration in P3 and P4. The gateway draft drops Integration only. The Risk Batch and ERP Fargate drafts drop their respective Compute bindings without retiring Enterprise Compute.

### F5. One selection has two definitions of a difference

I followed all 20 pairs returned by the four business Platform Roadmap endpoints, including incorporated comparisons. Seven showed different counts between the API's `differences` fields and the Contract Architecture review total. Counts alone do not prove a missing change. For example, the UI can group port and protocol as one network change. F3 and F4 demonstrate actual attribution errors.

| Comparison | API fields | UI total |
|---|---:|---:|
| Banking gateway proposal, P3 → target | 6 | 5 |
| Ecommerce P1 → P2 | 18 | 20 |
| Orders 1.0.0 S1 → S2 | 18 | 20 |
| Orders 1.0.0 S2 → S3 | 19 | 17 |
| Orders RDS proposal, S3 → target | 10 | 8 |
| Market Risk Batch proposal, S2 → target | 12 | 10 |
| ERP Fargate proposal, S2 → target | 12 | 11 |

The other 13 totals matched, including Banking P2 → P3 (13 fields under four decisions), P3 → P4 (one) and Ecommerce P2 → P3 (29). Matching totals alone also do not prove correct attribution.

**Expected.** Give each changed field a stable path and defining Contract. Group those paths into decisions once. Show “4 decisions · 13 fields” where useful. Selecting a decision in Roadmap, Architecture or Impact must recover the same paths. A group with zero assigned fields needs an explanation or a correction. Reuse [the existing comparison](../../../../api/explorer/production_compare.go#L41) and [scenario grouping](../../../../api/explorer/roadmap.go#L157).

### F6. Provider prerequisites are hard to distinguish from broken plans

The running prototype has desired production selections for Orders S2 only. Banking P2 resolves eight connections and two pinned provider Contracts. Its production preview reports an unresolved Integration endpoint and broker path, with no preview links. Risk and ERP P1 report unresolved Enterprise Compute hosting. Each of the three provider baseline previews separately returned no issues. This is a different question from whether the saved architecture resolves.

**Expected.** Leave promotions protected. Explain the prerequisite using the exact required and currently selected provider states, link to their previews, and keep the resolved design available for inspection. Label agreed baseline, selected state, catalog current and desired production separately. Never present a blocked preview or unchanged production pins as the proposed architecture. See [production checks](../../../../api/explorer/production.go#L245) and [preview response](../../../../api/explorer/production_http.go#L196).

## 2. Trace the agreement from business need to evidence

### Commercial Banking as the reference

| Step | Explicit record decision | What Atlas should derive |
|---|---|---|
| Business outcome | Transaction Processing and Settlement Processing each provide their own business capability. Banking includes both Applications. | Platform capabilities and participating Applications. A consumer does not acquire its producer's capability. |
| Logical behavior | Transaction API produces Transaction Record. Publisher consumes it and produces Transaction Completed. Settlement Worker consumes the event and produces Settlement Position. | Participation and possible downstream exposure, with evidence for each exchange. Banking currently uses direct exchanges and zero pinned Workflows. |
| Logical responsibility | Transaction Record belongs to Transaction Ledger. Transaction Completed is transported via the Banking stream. | Resolved primary and recovery locations and the selected topic. Keep each Information Object's identity independent of storage technology. |
| Logical prerequisite | Proposed explicit API write and Publisher read dependencies on Ledger. | Validate selected interfaces. Producing a record alone cannot prove that its producer connects directly to a database. |
| Application agreement | Transaction Processing S3 replaces the primary Ledger implementation from S2. | One logical Ledger, same selected Application, different database offering. Keep unaffected hosting and bindings. |
| Platform agreement | Banking P3 replaces the incorporated Transaction S2 with S3, retains Settlement S1 and adds recovery. | Attribute the primary decision to Transaction Processing and the three recovery decisions to Banking. Preserve Management and Messaging provider pins. |
| Technical association | Select writer, reader, broker and subscription choices where ambiguous or specifically required. | Derive compatible outputs, operation, provider implementation, protocol and transport when supported by the selected interfaces. Leave unknown paths unknown. |
| Validation | Preserve transaction integrity, event delivery and settlement. Identify acceptance criteria, evidence and approving parties. | Explain compatibility and missing evidence. A replication binding establishes neither successful failover nor achieved RTO/RPO. |

**Keep the approved direction.** A Component should reference a specific logical dependency when its identity matters, a Capability for an interchangeable business function, and an Information Object for an exchange. Do not require all three for every interaction. Keep `operation` explicit when it changes compatibility. A reader-only endpoint is an architectural choice even when a writer can serve reads.

For example, these are the proposed additions to the existing Application Components, shown without the unchanged information fields.

```yaml
components:
  - id: api
    requires:
      - target: db
        operation: write
  - id: publisher
    requires:
      - target: db
        operation: read
```

This is the **proposed** Ledger-only Contract excerpt. The baseline supplies the exact logical revision and existing consumers. An explicit cross-boundary binding picks a dedicated reader. The API writer may be inferred only when the dependency, source input, active role and compatible output are all unique.

```yaml
specifies:
  - Application/transaction#db
scope:
  objective: Preserve transaction writes and committed reads while moving the Ledger.
baseline:
  basedOn: Contract/transaction/2.0.0#S2
requirements:
  - id: persistence
    architecture:
      engine: postgresql
      multiAZ: true
target:
  implementations:
    ledger:
      specifies: Application/transaction#db
      blueprint: Blueprint/managed-aurora/1.0.0
  bindings:
    Application/transaction#publisher:
      database:
        to: Application/transaction#db
        output: reader
```

Keep the publisher's hosting outside the partial agreement. Validate that the boundary permits changing this incoming Ledger binding and surface the dependency in review. If the publisher needs a new hosting choice or different logical behavior, expand the declared scope or incorporate a second agreement. The proposed Managed Aurora offering is not an existing catalog ID.

### Where the current model needs to catch up

| ID | Observed implementation | Recommended decision and proof |
|---|---|---|
| M1 · Subject | The validator rejects both Contract-level `specifies` and Component-level `requires` as unknown fields. [States select Applications and Platforms](../../../../api/explorer/snapshot.go#L213). | Contract specifies stable logical subjects. States pin revisions. Implementations specify fulfilled responsibilities with a role per relationship. Register those paths in the shared [schema](../../../../api/explorer/data_schema.go#L43). Prove that a Ledger-only agreement appears under Transaction Processing without covering the entire Application. |
| M2 · Coverage | [Complete state validation](../../../../api/explorer/snapshot.go#L235) collects all selected members for implementation coverage. This can describe the whole picture but cannot express change authority by itself. | Expand Application-owned Components and optional Subsystem groups. Platform membership grants visibility. Incorporation supplies member architecture. Specify a Workflow or Information Object directly only when changing its definition. Capability intent stays in scope. Exclusions describe non-goals. Requirements enforce preservation. |
| M3 · Authoring | The main [state list](../../../../api/explorer/agreement.go#L189) and the [partial Application form](../../../../api/explorer/desired.go#L54) have different rules. Implementations and bindings in composed states are lists. | Use one authored baseline and shared target with optional named choices. Generate scoped graph states from it. Use keyed Implementations and bindings. Preserve explicit empty subjects for technical details. Omission in an inherited patch means keep the original value. Require explicit removal to retire it. |
| M4 · Composition | [Selections use Contract ID](../../../../api/explorer/composition.go#L121). [Qualified references lose their owner prefix](../../../../api/explorer/composition.go#L315) during composition. Two independent Applications can both have a local `db`. | Preserve the defining Contract, revision, option and local ID. Replace a complete contribution only by an unambiguous match on logical subject and compatible predecessor. A partial agreement contributes its scoped decisions and obligations. Test two local `db` IDs, one renamed successor Contract, a removed port and a shared responsibility split. |
| M5 · Overlap | [Roadmap](../../../../api/explorer/roadmap.go#L290) detects relationships between changed fields. The [composition groups](../../../../api/explorer/composition.go#L26) import architecture rows but omit agreement requirements. | Discover overlap automatically. Compose explicitly. A requirements-only recovery agreement contributes obligations even if it changes no implementation. Preserve origins. Flag incompatible primary selections or stale baselines. A new recovery requirement must not silently replace the chosen primary. |
| M6 · Offerings | The [Private API diagram](blueprint-1440.png) foregrounds scaling groups and launch templates. The database family encodes engine, topology and replica choices in distinct catalog entries. | Use abstract Managed Relational Database with concrete Managed Aurora and Managed RDS offerings. Keep standalone existing technology. Specify required outcomes once and put genuine option choices in configuration. Expose separate variants only for meaningful differences in interfaces, policy or responsibility. Keep Product links and defaults inspectable. |
| M7 · Evidence | The [agreement validator](../../../../api/explorer/agreement.go#L418) checks linked mappings, criteria and authority. The [external evidence ledger](../../../../api/explorer/contract_governance.go#L49) attaches a specification digest. Banking P3 requires `settlement-v1`, while P4 changes it to `settlement-v2`. | State which obligations apply to all candidates and which apply to a particular choice. If P4 can ship independently, make it a separate agreement based on P3. A P3 replay cannot prove P4 acceptance. Reuse external evidence references and explicitly record covered option and obligations. Keep external execution out of Atlas. |

### Four business journeys and their counterexamples

| Journey | Verified strength | Next acceptance case |
|---|---|---|
| [Commercial Banking](http://localhost:18081/#entities/Platforms/banking/p3/roadmap?view=Changes) | P2 → P3 has 12 → 14 implementations, 12 → 14 technical bindings, 8 → 9 connections and 5 → 6 information locations. P4 changes only the subscription. Topic scaling independently changes 12 → 24 partitions. | Verify F1–F4. Use the existing direct exchanges until the business needs explicit sequencing, branching or acceptance of a cross-application Workflow. Keep distinct recovery endpoints only when the request needs them. |
| [Ecommerce and Orders](http://localhost:18081/#entities/Platforms/ecommerce/p3/roadmap?view=Map) | Billing stays on S1. Place Order spans Applications. Orders S2 → S3 preserves the API writer and moves Reporting to a reader. | The [RDS draft](rds-1440.png) starts from S3 today. Compare Aurora and RDS from the same Hybrid S2 when evaluating alternatives to Oracle. Share Reporting requirements and evidence thresholds. Preserve an S3-based proposal only for a subsequent Aurora replacement. Normalize TCP transport and PostgreSQL protocol before reporting a protocol change. |
| [Market Risk](risk-1440.png) | File transfer → snapshot → high-memory job → profile has workflow evidence. Four 512 GiB workers require 2,048 GiB. The [placement validator](../../../../api/explorer/provider_placement.go#L35) checks whole workers per node. | Reject a pool that has enough total memory but cannot fit each worker. Keep input checksum, snapshot, model and seed traceable through Batch evaluation. Test rejected data never creates a usable snapshot. Capacity fit alone cannot prove an actual run succeeded. |
| [Corporate ERP](erpImpact-1440.png) | Workforce reduces raw file retention from 30 days to one and privileged sessions from 480 to 60 minutes. It shares Enterprise Compute with Risk through a separate placement. | The Fargate draft removes Kubernetes placement. Carry the same privacy, isolation, restricted access, log handling and revocation requirements into the comparison. Flag any unmatched control for external evidence. Show Workforce obligations alongside the Platform's hosting checks. |

## 3. Interface and delivery priorities

1. **Make the active question visible.** [Transaction Processing](application-1440.png) currently shows “Connects to” even with Connectivity off. With Information flows and Bindings also off, shared resources can still draw these lines. [Map logic](../../../../web/src/enterprise/Maps.tsx#L215) ties them to the shared layer. Show logical dependencies on Application Architecture, exchanges on Information, selected endpoints on Bindings and network claims on Connectivity. Keep selections stable across lenses.
2. **Put the agreement before the inventory.** Lead with the baseline, named target, changed responsibilities and unresolved obligations. The [mobile Roadmap](bank-390.png) spends most of the first screen on context and filters. Collapse inactive filters and let a reviewer reach the first changed decision immediately. Keep technical defaults in the inspector.
3. **Preserve the source of each answer.** Use Definition, Effective, Record and Relationships consistently. The [Private API screen](blueprint-1440.png) has three tabs and an abbreviated YAML view. Expose the full authored definition and the exact origin of each effective value. The [provider page](provider-1440.png) currently opens under Records with Data Explorer selected. Preserve the Platform breadcrumb and distinguish the defining agreement from consumers.
4. **Make the graph explain the selected agreement.** The [Orders neighborhood](neighborhood-1440.png) shows five states and a capability. Add the logical subject once M1 exists, with baseline, selected option and other candidates clearly distinguished. Start from the chosen revision. Expand to providers, contributors and affected participants on demand. Keep the full catalog available in Data Explorer.
5. **Remove example-specific assumptions as the model changes.** The [compatibility adapter](../../../../api/explorer/compat.go#L468) sources shared item details from Banking P3 and uses historical aliases. The [compute diagram](../../../../web/src/enterprise/Orders.tsx#L1217) encodes a particular physical layout. Prove a changed topic, renamed local ID or alternative offering renders from its own selection without a new UI special case.

### Recommended sequence

| Order | Deliverable | Gate before progressing |
|---|---|---|
| 1 | Commercial Banking truth checks | Reject the invalid writer, invalid property and missing primary. Trace both primary clients. Correct topic ownership, provider removal and review totals. Keep P4 isolated. |
| 2 | Minimum authored agreement | Resolve a complete Transaction Application, partial Ledger change and requirements-only recovery request. Rebuild relationships from the records. Show why each selection was made and what remains unverified. |
| 3 | Shared offers and alternatives | Compare Orders from one baseline. Demonstrate a shared implementation, shared consumers, an offering with no local logical subject and an external provider. Recheck Risk and ERP before simplifying other Blueprint families. |
| 4 | Workbench consistency | Follow each finding from Roadmap to Architecture, Impact, source and back. Verify the same pins, origins and differences after refresh and at all three widths. |

Keep the existing inspector, entity directories, AWS icons, comparison lenses and PostgreSQL/Memgraph split. No extra entity types, migration scheduler, provisioning engine, assessment runner or approval workflow are needed for this work.

## Verification record

- The running API returned **235 revisions across 211 identities**. These were 9 Platform, 10 Application, 7 Workflow, 23 Information Object, 47 Capability, 29 Contract, 76 Blueprint and 34 Product revisions. The [seed loader](../../../../api/explorer/store.go#L21) adds a separate YAML agreement to the JSON dataset.
- `just test`, `just e2e` and `just test-blueprints` passed. The isolated route sweep reported zero issues for 1,102 routes at each of 1440, 1024 and 390 pixels. The browser journeys, isolated promotion checks and Blueprint restart/persistence check passed.
- Independently compared live effective states, scoped relationships, provider previews, Roadmap and Architecture decisions. Scoped Banking edges showed consumer groups v1, v1, v2 in P2, P3 and P4 respectively. All five active draft proposals passed unchanged validation. The specific negative probes above used the non-saving validation endpoint.
- Screenshots are from the running workbench. The responsive sweep checks navigation and rendering. It does not certify architectural meaning. No infrastructure, recovery, privacy or business outcome was tested against deployed systems. No development record or production designation was changed.
