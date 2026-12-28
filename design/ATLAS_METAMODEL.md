# Atlas architecture model

The Explorer answers three questions. What changes under a Contract? Who needs to review it? Which path led to that conclusion? The [seed](../api/explorer/decision_seed.yaml) and [validation registry](../api/explorer/decision_catalog.go) provide executable examples.

## Records

| Kind | Identity | What the architect defines |
|---|---|---|
| Platform | Stable | Membership and optional Components offering shared services |
| Application | Stable | Components, logical responsibilities, Information and dependencies |
| Information | Stable | A business concept exchanged or stored, such as Order Record |
| Capability | Stable | A technical or business ability. Named operations describe its use |
| Product | Stable | A technology and the Capabilities it supports |
| Blueprint | Versioned | A reusable architectural choice, included definitions, inputs, selected features, configuration limits and terms |
| Policy | Versioned | A reusable prerequisite, optionally composed from other pinned Policies or scoped to a subject |
| Contract | Versioned | An agreement to change selected logical definitions, technical selections or both |

An Application or Platform owns each Component and named binding. `Application/orders#reporting` and `Application/orders#hosting` share a local namespace. Only the former is a logical responsibility. The latter is a named choice because more than one Component refers to it. Neither has a separate revision history. A business operation such as cancelling an order belongs to Order Management.

## Relationships

| Relationship | Projection | Example |
|---|---|---|
| `INCLUDES` | Independently defined members or composition | Ecommerce → Orders, Workload Security v2 → Dynamic Secrets v2 |
| `DEFINES` | Local identity under the owning record | Orders → Order Ledger |
| `REQUIRES` | Need for Information, a Capability, another Component or a Policy | Orders API → Payment Processing |
| `PROVIDES` | Offering with any declared visibility and operations | Billing API → Payment Processing |
| `BINDS_TO` | Selected connection or uniquely resolved delivery path | Orders API → Order Ledger → Enterprise Database → Managed Aurora v2 |
| `SPECIALIZES` | Pinned parent definition | Kubernetes Worker v1 → Kubernetes Workload v1 |
| `SCOPES` | Contract change boundary or Policy applicability | Restricted PII v1 → Employee Record |

The registry supplies the allowed endpoint types, fields and derivations for validation, projection and Data Explorer Schema. Component `performs`, `produces` and `manages` declarations project as `PROVIDES`. A `consumes` declaration projects as `REQUIRES`. Application and Platform summaries keep the contributing Components. Provider visibility is part of the offering. For example, Billing shares Payment Processing and Payment Decision across the enterprise and keeps Invoice private. Access, origins and paths explain the connections. No second relationship vocabulary is needed for the diagrams.

### Atlas and the Architecture Catalog

The [Atlas Foundation Contract](http://localhost:18081/#entities/Contracts/atlas-foundation/1/Architecture) adds Atlas to Enterprise Architecture. Its four Components share one private `Information/architecture-catalog`. The API publishes the catalog to Enterprise Explorer. The journal and graph represent the same information in different ways, so their responsibilities belong on the `manages` relationships.

| Component | Information declaration | Blueprint | Product |
|---|---|---|---|
| Enterprise Explorer | `consumes` | Web Gateway | NGINX on Docker |
| Atlas API | `produces` | Container Service | Docker |
| Catalog Journal | `manages` with role `authoritative` | Decision Journal | PostgreSQL on Docker |
| Relationship Graph | `manages` with role `projection` | Graph Projection | Memgraph on Docker |

Only the API satisfies the Explorer's Information dependency. The Contract pins the four Blueprints. Atlas derives the Explorer's invocation of the API and the API's read-write access to each store from the Components' requirements. The API can rebuild the graph from the journal without changing the selected architecture.

### Fraud assessment and alert delivery

Commercial Banking includes Fraud Detection. Ecommerce reaches it through Orders. A Contract grants neither ownership nor implicit access to every offering of the provider.

| Responsibility | Declared on the Component | Derived connection |
|---|---|---|
| Orders API | Requires Fraud Assessment from the Fraud Decision API and consumes Fraud Decision | Invoke the API. The separate Billing call remains in place. |
| Fraud Decision API | Performs Fraud Assessment, publishes Fraud Decision and writes to Fraud Ledger | Store the assessment in the application's schema. Managing decisions does not make the ledger an assessment provider. |
| Fraud Monitor | Consumes Order Created and Transaction Completed, publishes Fraud Alert | Subscribe and publish on the Transaction Stream through separate bindings. The Order Created transport remains unspecified. |
| Order Review and Operations Fraud Review | Each consumes Fraud Alert via the Transaction Stream | Two independent subscriptions. Neither consumer invokes Fraud Assessment. |

Each adoption has its own Contract and origin. The screening agreement defines when Orders can proceed to Billing. The graph captures dependencies and the agreement captures the timing and failure criteria. Comparing complete states keeps an existing provider marked as retained when a new consumer first brings it into view.

## Authoring a change

This is the specification edited on **Agreement** for Orders Secrets Rotation. The enclosing record supplies the Contract ID and version.

```yaml
baseline: {source: current}
scope:
  objective: Adopt the one-hour workload secrets policy without changing hosting.
scopes: [Application/orders#api]
target:
  bindings:
    - from: Application/orders#api
      to: Blueprint/kubernetes-workload/1.0.1
```

- Use `scopes` to limit the change. A Component can be addressed directly. A provider dependency does not grant authority over that provider.
- Write only the delta in `target.logical` and `target.bindings`. Omission retains the existing selection. Use `remove: true` on the item to retire it. A new version of the same Blueprint retains compatible settings. Replacing the pattern starts from the replacement's configuration.
- Use `from` and `to` for a connection. Add a local `id` for an independently referenced selection such as the primary and recovery ledgers. A boundary like a namespace or schema can be a property on a shared choice. A consumer cannot set another provider's configuration.
- Declare the need on the logical subject or Blueprint. An existing path can satisfy it. Use `requirement` to disambiguate roles such as the archive transfer's source and destination. The binding does not repeat Information or Capability lists.
- Put `inputs.requirements` on the party responsible for satisfying them. `outputs.requirements` apply to consumers of the matching offering. A pinned Policy or an inline condition can specify criteria, evidence types and approver roles. Keep actual decisions and artifacts in external systems.

## Resolution

Resolve the baseline, live selection and proposal separately. A proposed path can never include an edge removed from that proposal. A component can satisfy an input directly through a selected Blueprint, or through a compatible provider. A provider's private implementation does not extend its advertised Capabilities. Composition can satisfy an internal prerequisite when one included part is compatible. A specialization can narrow valid options, retain fixed values and add requirements.

**Impact** separates changed responsibilities from exposure to shared technology. **Dependencies** shows the supporting paths and changes to applicable conditions. Conditions have origins and can be unknown or conflicting. An absent credential lifetime is unknown. An explicit 24-hour lifetime conflicts with a one-hour rule. Neither result records an external assessment or blocks a release. The release confirmation names any conflict. Reassess the criteria of a Released Contract only when their subjects and dependencies are affected.

For Information, follow a Component's `REQUIRES` to matching `PROVIDES` publications in each state. A private publication is visible inside the owning Application or Platform. A consumer in another owner needs an enterprise or external publication. Storage stewardship and membership summaries cannot satisfy that need. When a consumer names a delivery channel, check that channel too.

| Change | Architectural impact |
|---|---|
| The last visible publisher withdraws or makes the offering inaccessible | Block each affected consumer, including new consumers in the same proposal |
| A publisher leaves and another remains available | Reassess delivery and any relevant released criteria. Keep the original and proposed publishers visible |
| A requested channel cannot be confirmed, or a new input has no documented source in either state | Mark the dependency unknown |
| An additional publisher appears, or a consumer retires its input | Leave retained delivery paths alone |

Resolve a combined preview against its final state. A handoff can span two Contracts. An Information match alone creates no technical binding.

Conditions apply directly unless marked for propagation. Restricted PII follows Employee Record through the Workforce API and Employee Directory. An explicitly permitted aggregate can stop propagation when its producer also declares the anonymization requirement. Missing transformation information remains unknown. A shared cluster does not spread obligations to unrelated tenants.

## Release and storage

The synthetic production baseline is version `0` and lists known gaps. Assess captures the baseline on first save. Build freezes the authored terms, version pins and comparison date. Assess can preview an editable draft. Build needs a stable definition, including any referenced Policy group members. Validate checks the agreement against the current state. Released applies the delta to production atomically. An independent change that landed after assessment remains in place and is visible in the pre-release comparison. Conflicts require a fresh revision. Correct a release by rolling forward.

PostgreSQL stores the journal and Memgraph projects the current architecture. A preview has no production write. The API rebuilds the projection from the journal and checks the projection fingerprint, including pinned endpoints and edge properties. See [verification by phase](POLICY_IMPLEMENTATION_PLAN.md) for the tested cases and limits.

<details>
<summary>Earlier design discussion, superseded by the implementation above</summary>

# Atlas metamodel decision record

This document records the seven entity kinds, Contract change rules and relationship vocabulary. Part II illustrates the decisions and lists open questions. The [running prototype guide](reviews/production-changes/README.md) describes the earlier implementation, including Function records, named Implementations and the save, accept and adopt lifecycle. The examples here are design examples and have no effect on the API.

## Part I — Decisions

### Seven independent record kinds

| Kind | Identity | Responsibility |
|---|---|---|
| Platform | Stable | Groups Applications, offers shared services or both. |
| Application | Stable | Describes a system and its logical responsibilities. |
| Information | Stable | Identifies meaningful information at a business boundary. |
| Capability | Stable | Names a business or technical ability that can be required or offered. Includes the former Function vocabulary. |
| Product | Stable | Describes supported technology features. |
| Blueprint | Versioned | Defines a reusable, opinionated pattern, its dependencies, supported choices and guarantees. |
| Contract | Versioned | Records an agreement about architecture and the conditions for accepting the change. |

Identity uses `kind`, `id`, `name` and, for versioned kinds, a string `version`. Ownership, description and classification belong in metadata. PostgreSQL holds authoritative records and history. The graph is a rebuildable projection. Keep one catalog and one Explorer.

### Common language

The following optional sections describe architectural subjects. Contract authoring has its own structure below. Use only the sections that carry meaning for a particular subject.

```yaml
metadata: {}
includes: []
requirements: []
inputs:
  information: []
  capabilities: []
  configuration: {}
  requirements: []
  acceptance: []
  approvals: []
components: []
outputs:
  information: []
  capabilities: []
  requirements: []
  acceptance: []
  approvals: []
```

- **Inputs** describe what a subject needs, receives or accepts. A named group of required Capabilities can express a need that must be fulfilled together.
- **Components** identify independently meaningful logical responsibilities inside an Application or Platform. A Component can have its own inputs, outputs and requirements. Describe its work in metadata. Subsystems are optional groupings.
- **Outputs** describe Information and Capabilities the subject makes available. An inline composite Capability can name a distinct offering such as shared Kubernetes hosting. Add a Component when there is a separate responsibility such as keeping customer information fresh.
- **Composition** uses `includes` for independently defined members. A pattern can include Products and reusable pinned Blueprints. A variant may `specialize` one pinned parent using `specializes`. Author only its differences.
- **Requirements** use one vocabulary. Attach them at the narrowest meaningful scope. Use `appliesTo` for subsets, and clarify who is responsible when placement is ambiguous. Ongoing requirements survive release. Agreement-specific acceptance ends with that agreement. Both use `criteria` and expected evidence.

There is no separate functions, interfaces, allocations, obligations or technical dependencies collection in this design. Describe meaningful differences in the offerings, selected configuration and requirements. Leave physical names, data fields, deployment steps and workflow execution downstream.

### Requirements and external decisions

- Placement expresses responsibility. Root `requirements` apply to the subject itself, including an embedded Component. `inputs.requirements` state conditions a supplier must meet. `outputs.requirements` state conditions for consumers of the offering. For example, Order Record retention belongs on Information, database recovery belongs on the ledger's storage input, and authorized consumption belongs on published Information outputs. Placement alone does not confer edit authority.
- `metadata.lifecycle` is optional on every kind. Omission conveys no phase or approval. Contract phases and Blueprint support positions keep their own meanings.
- `inputs.acceptance` and `inputs.approvals` define conditions for the subject itself. `outputs.acceptance` and `outputs.approvals` define what adopting an offering requires of a consumer. Scope feature-specific conditions to that offering.
- Declare approval requirements at the narrowest applicable level. Section-level `approvals` cover the subject or its consumers, approval roles on a Capability offering apply when selected, and `requirements[].approvals` apply to that individual requirement. Combine applicable requirements and preserve their origins. A shared role does not imply a single sign-off covers different conditions.
- Derive effective acceptance from applicable criteria and selected offerings. Author acceptance only for extra conditions. Preserve the source of each condition and avoid double counting. An unselected optional feature contributes no adoption requirements. Do not forward internal provider checks to every consumer.
- Approval entries describe required roles or domains and, where applicable, the gate. Evidence entries name required artifact types. Certification and exception requirements can be described as conditions. Actual decisions, artifacts, external record identifiers, attestations, exceptions and their histories belong in Jira, ServiceNow or the applicable external system. No governance block, external record entities or graph edges for their results.
- Atlas can identify what needs validation. It cannot infer that checks passed. A requirement for an exception never establishes that an exception was granted.

### Optional Contract phase summary

```yaml
metadata:
  lifecycle:
    phase: validate
    satisfied:
      approvals: true
      acceptance: false
```

Only Contracts may report aggregate satisfaction for the current phase and revision. Each of `approvals`, `acceptance` and `exceptions` is optional. True means all applicable conditions in that category are reported met, false means at least one is outstanding, and omission means unreported. Show “Not applicable” only when Atlas can determine that no conditions apply. For exceptions, true means required exceptions have been addressed, without indicating which exceptions exist. Clear the summary when the phase, revision or applicable conditions materially change. Never infer an individual decision, transition a phase or release a Contract from the summary.

### Definition, offering and selection

| Declaration | Meaning |
|---|---|
| `Capability/disaster-recovery` | Refer to the enterprise definition. |
| `{ref: Capability/disaster-recovery, optional: true}` | Qualify this offering locally. Other providers are unaffected. |
| `{id: regional-recovery, name: Regional Recovery}` | Define an element owned by its parent. A matching name elsewhere conveys no equivalence. |
| `{id: hosting, includes: [Capability/kubernetes-hosting, Capability/namespace-isolation]}` | Group a need or an offering according to its location. |

References to embedded elements may be local or qualified by their owning record. Keep local identities unambiguous. Do not promote embedded elements to independent records merely to traverse them. A shared need fulfilled once differs from two consumers independently selecting the same provider. The exact syntax for shared selections is open.

Information is private by default. Explicitly expose enterprise or external Information with its own identity when sharing across boundaries. The producer owns publication. Consumers declare consumption. Shared infrastructure conveys no authorization to share Information. Derive parent summaries from Components without automatically exposing internal exchanges.

### Relationship rules

```mermaid
flowchart LR
  Consumer -->|REQUIRES| Capability
  Provider -->|PROVIDES| Capability
  Consumer -->|BINDS_TO| Provider
```

#### Seven declared relationships

| Relationship | Architectural fact | Source → target |
|---|---|---|
| `INCLUDES` | Membership of an independently defined constituent. | Ecommerce → Orders |
| `DEFINES` | Identity and characteristics of an embedded element. | Orders → Order Ledger |
| `REQUIRES` | An Information or Capability input. Preserve optionality and applicable conditions. | Reporting → Order Record |
| `PROVIDES` | An Information or Capability output. Availability alone does not establish original authorship. | Orders API → Order Record |
| `BINDS_TO` | Selection of a provider or a pinned architectural pattern for fulfillment. | Order Ledger → Enterprise Database |
| `SPECIALIZES` | A Blueprint refines a pinned parent Blueprint for a specific purpose. | Private Compute → Compute |
| `SCOPES` | Architectural elements within a Contract's change boundary. | Database Replacement → Order Ledger |

Declare Information and Capability relationships through `inputs` and `outputs` once. Both edges point from the declaring subject to the referenced Information or Capability. A matching offering alone never selects a provider. Keep the origin and qualifications of each binding. A Contract may leave its scope implicit when its edits identify the affected subjects unambiguously.

#### Two derived relationships

| Relationship | Derivation | Source → target |
|---|---|---|
| `EXPOSES` | A Platform or Application explicitly offers an output fulfilled by an identifiable Component. Preserve which offerings cross the boundary. | Orders → Orders API for Order Management |
| `CONNECTS_TO` | The selected architecture establishes a technical interaction and its direction. | Reporting → Order Ledger when Reporting initiates a direct database connection |

Neither relationship needs its own YAML collection. Component membership alone never establishes exposure. Shared Information, a hosting selection or a matching Capability alone cannot establish a traffic path. Leave uncertain paths unresolved.

Contract and Blueprint versions remain part of record identity. The graph vocabulary excludes historical relationships for now.

Consumption and implementation are interpretations of BINDS_TO. No separate IMPLEMENTS edge or mandatory Implementation intermediary. A Product included in a Blueprint is static composition. There is no need to invent demand for a Capability to complete a triangle.

| Orders path | Interpretation |
|---|---|
| Orders API → Order Ledger | Consumption. Order Record qualifies the write when supported by the selected offering. |
| Order Ledger → Enterprise Database | Consumption of the managed PostgreSQL offering. |
| Enterprise Database → Managed Aurora | Implementation of a Platform promise through a pinned Blueprint. |
| Managed Aurora → Amazon Aurora | Product composition through INCLUDES. |

An offering's optional feature must be supported and selected before use. A provider upgrade cannot silently expand a public promise. Separate lost architectural commitments from technical exposure. Flag affected criteria for external reassessment when a dependency or requirement changes.

### Change and history

- Edit Information, Capability and Product definitions directly. Preserve their history, compare current expectations with agreed commitments and flag affected architecture for review. A catalog edit cannot change a production binding or rewrite a prior agreement.
- Use Contract `entities` for incremental changes to Platform, Application and embedded Component architecture, including membership and requirements. Use `bindings` for technical selections. Descriptive metadata can be maintained directly. Use a new Blueprint revision for a published pattern change.
- A Contract records only changes. Omitted Components, properties and bindings are retained. Retirements require explicit intent. For a new Application or Platform, the initial definition is entirely new and can be introduced in the first Contract. A draft may reference that proposed identity without publishing it to production.
- Contract `"0"` documents existing architecture. `"0.1"` and later baseline corrections resolve knowledge gaps without undoing intervening changes. A new system can start with a proposal. Use explicit gaps and reserved unknown Blueprint version `0.0.0` when needed. Unknown is not a successful evaluation.
- Independent agreements can affect the same Application. Inferred scope follows changed logical subjects, binding sources and retirements. Explicit `specifies` defines an authoritative boundary. Validate all writes against it and any exclusions. Platform membership alone does not authorize changes to Application internals. Providers, affected consumers and test subjects do not automatically enter change scope.
- Assess → Build → Validate → Released describes externally managed phases. Preserve the agreed baseline and resolved agreement. Only a confirmed release changes desired production. Recheck overlap against intervening decisions. Roll forward through a new Contract. A Released agreement may contribute fully, partly or only historically.
- Blueprint versions are pinned. Current, future and previous positions are separate from support. Early adoption, soft deprecation, hard deprecation and requirements for scoped exceptions do not rewrite existing selections. Check inherited and included definitions.

### Release rebuilds the affected architecture

During Assess, Build and Validate, Atlas previews the complete proposed result without changing the current Application or Platform. Preserve the agreed baseline separately from the authored changes. On release, compare the changes with intervening releases, retain unrelated changes and resolve conflicts before publication. Rebuild each affected record and its relationships from the Released decisions. Keep each decision's source, including retirements. The complete record belongs to the resulting architecture. The Contract stays incremental after release.

For example, if Reporting changes while the archive proposal is open, releasing the archive must retain the newer Reporting definition. If another Contract has already introduced a different `archive` under Orders, flag the collision for review.

### Contract authoring

Atlas resolves **Inputs** from the agreed baseline and applicable prerequisites and **Outputs** from the resulting architecture. Neither is an authored Contract collection. A nested Component can still declare its own needs and offerings.

| Contract field | Meaning |
|---|---|
| `specifies` | Optional explicit change boundary projected as `SCOPES`. Infer it from changes by default. |
| `entities` | Incremental changes to logical architecture, including ongoing requirements on the affected subjects. |
| `bindings` | Changes to selections. Redirect a single provider by updating the same source and need. |
| `requirements`, `acceptance`, `approvals` | Agreement conditions, additional acceptance criteria and sign-off roles by gate. |

Use `remove: true` inline on the identified item in a Contract change. Omission preserves the item. Reject unknown or ambiguous targets and edits combined with removal of the same item. Resolve the whole proposal before checking dependencies. Show affected consumers and unresolved obligations. Preserve removal intent in Contract history and omit removal markers from rebuilt records. Retirement of an independent system needs explicit intent and preserves historical identity.

## Part II — Worked examples and open questions

### Worked example — Orders Historical Archive

The existing Application has API, Ledger and Reporting Components. Only the new Component and its storage selection appear below. The archive delivery path must be resolved separately if it cannot be derived from an existing authorized route.

```yaml
kind: Contract
id: orders-archive
name: Orders Historical Archive
version: "1"
bindings:
  - from: Application/orders#archive
    to: Blueprint/regulated-storage/1.3.1
    configuration: {retentionYears: 10}
entities:
  - ref: Application/orders
    components:
      - id: archive
        name: Order Archive
        inputs:
          information: [Information/order-record]
          capabilities: [Capability/immutable-retention]
```

Resolve the new Component and its binding together. After release, Orders contains all four Components. Only Archive and its new binding originate from this Contract.

### Worked example — Orders Database Replacement

Assume the Released Orders baseline already declares the ledger's database need and both consumers. Enterprise Database already exposes a compatible managed PostgreSQL offering. This example deliberately introduces an ongoing recovery objective alongside the provider change.

```yaml
kind: Contract
id: orders-database-replacement
name: Orders Database Replacement
version: "1"
metadata:
  lifecycle:
    phase: assess
scope:
  objective: Move Order Ledger to Enterprise Database.
assumptions:
  - Existing database drivers support PostgreSQL.
acceptance:
  - id: migration-integrity
    appliesTo: [Information/order-record]
    criteria:
      - id: reconciliation
        description: All in-scope orders reconcile with no unexplained differences.
        evidence: [reconciliation-report]
approvals:
  agreement: [architecture, engineering]
  release: [operations, business]
bindings:
  - from: {ref: Application/orders#ledger, input: database}
    to: {ref: Platform/enterprise-database, output: managed-postgresql}
    capabilities:
      - ref: Capability/disaster-recovery
        configuration: {recovery-time: 30m}
entities:
  - ref: Application/orders#ledger
    inputs:
      requirements:
        - id: database-recovery
          appliesTo: [database]
          description: Restore database service within 60 minutes.
```

Only the reconciliation report type is requested. Its contents and the approval decisions remain external. The nested inputs belong to Order Ledger. A 60-minute need, a selected 30-minute option and a measured recovery result are three independent facts. Validate provider support against the actual selected configuration.

The Contract scopes Order Ledger because it changes the ledger's need and binding. Enterprise Database is the selected provider. Reporting may need reassessment as a downstream consumer. Neither enters the change boundary through those relationships alone.

### Four Contract cases

| Contract | Inputs Atlas resolves | Authored decisions | Scope |
|---|---|---|---|
| Orders Foundation v0 | Known production facts, sources and gaps. No fictitious predecessor. | Record API, ledger, Reporting, existing Oracle selection and exchanges. No deployment implied. | Explicit Orders |
| Database Replacement v1 | Current ledger binding, provider promises and retained consumer paths | Replace the ledger database binding and establish the recovery requirement | Inferred ledger |
| Reporting Isolation v1 | Existing Reporting read path. Ledger already offers enabled scaled reads. | Change only the selected read feature. Same endpoints. If unavailable, flag the unsatisfied need. | Inferred Reporting |
| Ecommerce Payment Modernization v1 | Existing direct payment dependency, participating applications and permitted messaging offering | Introduce payment exchanges, align producers and consumers, retire obsolete invocation and any direct-only need | Explicit Ecommerce, Orders and Billing. Enterprise Messaging stays a supplier. |

### Create, modify and retire rules

| Case | Logical change | Boundary |
|---|---|---|
| Order Archive | Add an inline Component under `Application/orders`. Later update it by `Application/orders#archive`. | Bind the new Component in the same agreement. Retirement must account for remaining consumers, data and retention commitments. |
| Order Record retention | Change the enterprise requirement on `Information/order-record` directly. Change the archive binding if more retention is needed. | Avoid a second copy of the policy. If already satisfied, no architecture change is necessary. |
| Returns | Add `Application/returns` to `Platform/ecommerce.includes`. | Removing that reference ends membership only. The Application retains its independent identity. |
| Market Risk | Introduce the Application and its initial architecture through a version 1 Contract. | Publish the new Application on release. A draft can refer to its own new Components. |

These independent change fragments illustrate three removal scopes. A full archive retirement must also resolve its storage binding and remaining retention commitments.

```yaml
entities:
  - ref: Application/orders#archive
    remove: true
```

```yaml
entities:
  - ref: Platform/ecommerce
    includes:
      - ref: Application/returns
        remove: true
```

```yaml
bindings:
  - from: {ref: Application/orders#reporting, input: Information/order-record}
    remove: true
```

The last example assumes a unique selection for this input. It leaves the logical Information need intact. Check whether another permitted binding satisfies it before release.

### Open decisions

1. Settle binding identity and edits when both endpoints stay unchanged, including explicitly shared fulfillment and independently addressable recovery selections.
2. Confirm the authoring location for an enduring requirement spanning several subjects, and the default responsibility for provider and consumer conditions.
3. Confirm how to reference an exposed nested input or output without ambiguous local identifiers. The examples use qualified endpoints pending that decision.

</details>
