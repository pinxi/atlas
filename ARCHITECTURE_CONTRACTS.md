# Contracts

## Commercial Banking revision 2

[Open the P2 to P3 comparison](http://localhost:18081/#entities/Contracts/banking/2.0.0/Architecture/Difference/p3/from:p2/map). P2 incorporates Transaction S2, Settlement S1, Operations S1 and Regulatory S1. The topic specifies a Banking Component. Both API selections pin `Blueprint/public-api/1.0.0`. Despite that historical ID, the record is Gateway-backed API with a private mTLS listener. Direct public ingress would need a separate decision. The gateway proxy and cache are supporting Implementations. P3 replaces Transaction S2 with S3 and adds the recovery API and ledger. The recovery writer is intended for use after promotion. A replication dependency does not establish failover readiness.

Declare one pinned `blueprint` per Implementation. Use `specifies` for each logical Component it fulfills. Each entry has a `target` and an optional `role` that defaults to primary. A single Implementation can be primary for one Component and recovery for another. The graph stores role on each SPECIFIES edge. Supporting Implementations such as Shared Cache can omit this list. Their identity comes from the owning Contract and local ID.

Keep bindings on the state that makes the decision. The effective inspector groups them by source Implementation. Read `/specification` for authoring and `/effective` for resolved locations, provider exports and connectivity. Earlier revisions retain their original declarations. The effective API still supplies compatibility fields for existing consumers.

An external dependency names a Platform Component. Pin each provider Contract state once in `requires`. For example, P2 requires `Contract/enterprise-messaging/1.0.0#p1` and `Contract/enterprise-integration/1.0.0#p1`. Atlas resolves the Platform pins from those states. Reserve `externalReferences` for independent participants outside the provider selection. Match outputs by name and type or specify an explicit export on the provider Implementation. Follow the topic's declared `via` input to locate its broker. Kafka clients connect to the broker, while the topic itself carries partition settings.

An agreement can span several applications or address a subset of one. Each revision captures its own baseline, intended outcome and any intermediate or alternative states. Scope states the objective, capability intent and exclusions. Each state's boundary and explicit selections determine coverage. An omission in a partial contract leaves the existing responsibility intact.

## Shared compute

[Enterprise Compute](http://localhost:18081/#entities/Contracts/enterprise-compute/1.0.0/Implementations/Definition/p1) publishes Container Hosting, Batch Compute and Application Compute. The provider owns the EKS cluster and both EC2 pools. Job and Deployment patterns take typed cluster and placement inputs. A pool must belong to the selected cluster. A proposed provider can replace the implementation behind an interface while the agreed selection remains reproducible.

Market Risk pairs a validated market snapshot with portfolio positions before authorized simulation. Four workers at 512 GiB each request 2,048 GiB. Each batch node has 752 GiB available after 16 GiB overhead. Only one such worker fits per node. Eight nodes is the configured maximum, with no guarantee of instantaneous availability. Corporate ERP requires restricted placement plus independent isolation evidence. A hosting change reaches both consumers. A batch-only change reaches Risk. An application pool change reaches ERP.

## Contract identity and discovery

The directory uses `#entities/Contracts/{id}/{version}`. Legacy record links resolve to the same revision. The Contract name stays stable across revisions. The Roadmap API reads the destination state's label from `metadata.scenarioTitles` and falls back to the state name. Impact and Roadmap share the resulting scenario. Purpose is derived at display time.

The Orders S2 → S3 transition covers the earlier partial ledger and reporting example. Commercial Banking P4 is the settlement alternative in v2.0.0. The partition proposal is a separate Contract. Superseded fixtures retain their original state definitions, governance and pins. Their `lifecycle.supersededBy` references identify replacements.

## Defining a change

For a historical partial-scope example, open the superseded [Orders modernization draft](http://localhost:18081/#entities/Contracts/orders-data-modernization/1.0.0/Specification/Definition). In Overview → Definition, edit the authored YAML and validate before saving. The [example source](api/explorer/orders-data-modernization.yaml) pins Orders S2. The API stores both the source declaration and the two resolved states under specification. The digest covers both. GET /specification returns only the editable form. GET on the record includes the resolved states. The graph and review screens use those states.

| Baseline source | Required selection |
|---|---|
| contract | Exact published, accepted Contract revision and state. Alternatives cannot serve as baselines |
| production | Production sequence and exact Application pin |
| inline | Complete existing state under baseline.inline and an Application pin |

An unchanged source keeps its frozen baseline. The optional boundary.components list restricts responsibility to the selected components. The resolver retains cross-boundary endpoints. For example, api remains an external consumer of db.writer. The target declares a new Blueprint for db and selects db.reader for batch. Omitted implementations carry forward. Configuration keys can be reset with null. A different Blueprint identity resets configuration. Explicit network changes and exceptional information representations remain authored.

The concise form currently edits existing responsibilities in one Application. Use explicit states for cross-application agreements, split or merged implementations, introductions, retirements and alternatives. Production history is a separate designation. Reference an older sequence to reproduce its selections.

## Orders

The [fixture](api/explorer/atlas.json) contains published Orders 1.0.0 and the 1.1.0 proposal. Compare S2 to S3. The logical Order Record binds to Order Ledger. In S3 the ledger's Implementation selects Regional HA with Amazon Aurora. Orders API uses the writer and Reporting uses the reader. Each configured selection has its own identity and named bindings. S4 and S5 describe alternatives.

The superseded [partial draft](api/explorer/orders-data-modernization.yaml) pins the data and reporting changes separately. Inspect M04, REQ-03, AC-04 and AC-05, TEST-03, ER-03 and AP-04. The thresholds are zero Reporting writer queries and at most 60 seconds reader lag under a representative one-hour load. External results and approvals live in governance. Testing and deployment run outside Atlas.

## Transition readiness

The active transition examples in the fresh catalog include business intent, scope, mappings and measurable outcomes. Baseline registrations need only their initial state. Draft validation reports missing submission requirements. Advancing an implementation requires a complete agreement. The Contract stores external evidence references separately from the agreed criteria. Existing stored records keep their original content.

## Desired production

Selecting a catalog revision as current does not repin an agreement. The fresh production history starts with Orders S2. The superseded partial agreement 0.9.0 remains available for historical preview. It cannot be promoted. The isolated concurrency test exercises an independent active copy. External endpoints resolve against the combined selections. The preview derives network paths from configured interfaces after merging the pins. A binding alone establishes no network path. Managed replication remains a binding. The preview carries the source pin in `origin` and the network derivation in `connectivityOrigin`. History retains prior pin sets. Use [the walkthrough](README.md#walkthrough) for complete, bounded and cross-application examples.

Under /api/entities/Contract/{id}/{version} use the following operations.

| Request | Meaning |
|---|---|
| GET compare?from=S2&to=S3 | Compare by logical responsibility and inspect mappings |
| GET production?state=target | Read active pins, proposed union, links, previous pins, affected responsibilities and issues |
| GET production?state=p3&providerState=Contract/enterprise-messaging/1.0.0%23p1 | Compare a candidate with the agreed selection and the current production pin. Escape the state separator as %23. This request changes no pins. |
| GET production?asOf=... | Read history through an RFC3339 timestamp |
| PUT progress | Send expected and implementationStatus. Progress through InProgress, Validating and Accepted. Acceptance requires matching obligations |
| PUT production | Send expected from audit.sequence, state, sequence and previous from the latest preview. Refresh after a 409 |

The [concurrency test](api/explorer/production_test.go) issues two competing writes. Only one can append the promotion. The application stores no task schedule, environment progression or deployment inventory.

## Contract composition

On the [Commercial Banking Roadmap](http://localhost:18081/#entities/Platforms/banking/p3/roadmap), P2 → P3 represents one platform change. The following excerpt shows the authored lineage. It omits the platform boundary, shared infrastructure, local recovery definitions and bindings.

```yaml
states:
  - id: p2
    role: baseline
    includes:
      - Contract/transaction/2.0.0#S2
      - Contract/settlement/2.0.0#S1
      - Contract/operations/1.0.0#S1
      - Contract/regulatory/1.0.0#S1
  - id: p3
    role: target
    basedOn: p2
    includes:
      - Contract/transaction/2.0.0#S3
  - id: p4
    role: alternative
    basedOn: p3
```

1. Resolve `basedOn` recursively. The graph records this as `DERIVED_FROM`. An external pin such as `Contract/banking/2.0.0#p3` freezes a starting point for another Contract, as in the partition proposal.
2. Inherit local rows and selections. Replace the entire selection for each named Contract. P3 has four effective `INCLUDES` state edges. The Transaction Processing edge selects S3 alone. A removed S2 implementation disappears unless S3 declares or inherits it.
3. Apply local removals and overrides. Technical bindings match on source and input. Information exceptions match on Information Object, target and role. An authored endpoint such as `transaction/transaction-db` must belong to that selected Contract. Implementation IDs must be unique within the combined state. Resolve collisions at the source. Validation rejects cycles, conflicting selections, missing endpoints and incompatible interfaces before saving.
4. Compare effective states. P3 adds recovery implementations, a database binding and recovery representation with replication. The fourth group comes from S2 → S3, which moves the primary ledger from PostgreSQL to Regional HA with one reader. Both the platform and application comparisons link to this change. Select Transaction Processing under Incorporated Contracts to isolate its impact or open its defining Contract.

The Roadmap discovers local lineage transitions in current, draft and proposed Contracts. Earlier full-state records fall back to ordered roles and sequence. Unchanged transitions are omitted. Matching changes in the same Contract across revisions share a card. Separate Contracts can have equivalent, conflicting or related changes. Only explicit selection lineage establishes incorporation. P3 → P4 changes the settlement group. The separate partition proposal changes the shared topic. These are related through the transport and remain independently inspectable.

| Endpoint under /api/entities/ | Result |
| --- | --- |
| GET Platform/banking/2.0.0/roadmap | Scenarios with constituent changes, overlaps and revision references |
| GET Contract/banking/2.0.0/specification?format=yaml | Authored states with local changes |
| GET Contract/banking/2.0.0/states/p3/effective | Resolved state, selections, row origins and findings |
| GET Contract/banking/2.0.0/changes?from=p2&to=p3 | Field differences grouped by local and incorporated changes |

## Ecommerce composition

Open the [Ecommerce Roadmap](http://localhost:18081/#entities/Platforms/ecommerce/p3/roadmap) and filter by Billing. Select **Integrate Orders and Billing** to inspect the local changes and the incorporated Orders change. The Roadmap spans Platform revisions. Each comparison resolves the exact pins on both sides.

| Ecommerce state | Based on | Orders Contract and state | Billing Contract and state | Change |
| --- | --- | --- | --- | --- |
| P1 | Baseline | 1.0.0 S1 | 1.0.0 S1 | On-premises Orders and existing Billing |
| P2 | P1 | 1.0.0 S2 | 1.0.0 S1 | Platform v1.1.0, hybrid Orders and exports |
| P3 | P2 | 1.0.0 S3 | 1.0.0 S1 | Reporting reads from Aurora, Orders integrates with Billing |
| P4 | P3 | 1.0.0 S4 | 1.0.0 S1 | Read scaling alternative |
| P5 | P3 | 1.1.0 S5 | 1.0.0 S1 | Private API v1.1.0 proposal for Orders alone |

The [authored platform YAML](http://localhost:18081/api/entities/Contract/ecommerce/1.0.0/specification?format=yaml) includes Billing once at P1. Each later state replaces the Orders selection. [Changes](http://localhost:18081/#entities/Platforms/ecommerce/p3/roadmap) opens the transition into the selected state. [Map](http://localhost:18081/#entities/Platforms/ecommerce/p3/roadmap?view=Map) shows that transition across application boundaries. Contracts retains the revision inventory. Selecting a row opens its evidence and links. Selecting it again returns to the comparison overview.

The P2 → P3 platform groups derive from the Contract and workflow definitions.

| Group | Functional evidence | Technical alignment |
| --- | --- | --- |
| Place Order | v2.1.0 adds an Orders step to receive Billing's decision before branching. Invalid orders skip Billing. Only approved orders persist. | Ecommerce P3–P5 select v2.1.0. Standalone Orders retains v1.0.0 and the catalog preserves v2.0.0. |
| Payment integration | Orders API produces Payment Request and consumes Payment Decision. Billing API performs Authorize payment. | The Orders payment input binds to the Billing API endpoint over HTTPS. |
| Order Created integration | Persist order produces Order Created Event. Billing API explicitly consumes the event through a P3 state declaration. | Both broker inputs reference the same representation on Shared MSK, topic `orders.created`, 12 partitions. |

The topic belongs to the event transport only. A broker binding alone cannot establish a consumer. The scoped `CONSUMES` edge originates at P3 and carries into P4 and P5. Billing retains S1 and Private API v1.0.0. Billing API is directly affected by the new integration. Invoice is a potential downstream effect because Billing API produces it. The Contract does not claim that every event creates an invoice.

The incorporated S2 → S3 change includes the ledger, Reporting and Generate Order Summary. The earlier direct Reporting consumption is removed as the workflow supplies its evidence. Follow **Open defining Contract** to inspect the application comparison without platform integration changes. For P5 the baseline comes from Orders 1.0.0 S3. The link opens Orders 1.1.0 S3 → S5 because that revision preserves the same effective S3 architecture. P4 and P5 are siblings. Neither changes Billing's Private API v1.0.0 pin.

## Information alignment

Transaction Ledger maintains Transaction Record. P2 has one primary location. P3 adds a recovery ledger. The resolver derives the recovery location from its source and the Blueprint’s complete coverage guarantee. It leaves unknown coverage unresolved. Supply a subset only when the selection is intentional. These locations describe intended architecture. Reconciliation and successful failover require external evidence.

The topic Implementation specifies Transaction Event Stream and owns the topic name, partitions and replication factor. The event's transport follows that logical responsibility. No second topic configuration is needed. The following P2 bindings survive incorporation into P3.

```yaml
bindings:
  - from: transaction-topic
    input: broker
    to: Platform/enterprise-messaging#streaming
  - from: transaction/transaction-publisher
    input: publishEvents
    to: transaction-topic
  - from: settlement/settlement-worker
    input: subscribeEvents
    to: transaction-topic
    properties: {consumerGroup: settlement-v1}
```

Always specify the source, input and destination of a new technical binding. Atlas accepts an omitted output only when exactly one compatible interface matches. It preserves the resolved output during inheritance and flags incompatible replacements. Private Worker 2.1.0 fixes the operation on its directional inputs. The Contract selects the consumer group.

P3 resolves 14 technical bindings. Nine select an output by compatibility. Five explicitly select the Transaction API writer, Event Publisher reader, Settlement Worker writer, recovery API writer and recovery ledger replication endpoint. The recovery Contract choices include `activation: afterPromotion` and `mode: asynchronous`.

For P4, the worker binding overrides only `properties.consumerGroup`. Its inherited target, output and operation stay intact. The effective view returns `representations` with derivation evidence. Author an Information Object binding only for an explicit location exception. The original signed agreements retain their authored locations.

[Transaction Completed](http://localhost:18081/#banking/p3/information/transaction-completed/flow) stays on the transactions topic for P3 and P4. P4 changes only the worker group. The independent [topic proposal](http://localhost:18081/#entities/Contracts/banking-msk/2.0.0/Impact/Definition/target/from:p3) starts at P3 and changes only the partition count. Impact follows matching client references. The two-topic test checks isolation even when both topics carry the same event.

## Contract Impact for composed transitions

[Open Ecommerce P2 → P3](http://localhost:18081/#entities/Contracts/ecommerce/1.0.0/Impact/Definition/p3/from:p2). Opening the platform plan in Impact defaults to its declared predecessor. An explicit comparison takes priority. Graph, Summary and List share the selected source and filters in the URL.

Impact uses the Roadmap's local and incorporated groups. A payment binding is selectable as an integration and paired workflow revisions appear as one transition. These are display groups over the original field differences. Review changes still opens the underlying comparison. Selecting a single field traces only that difference.

Orders S2 → S3 incorporates the ledger replacement and the Reporting reader binding. Billing stays at S1. Its API participates in payment authorization and consumes Order Created Event on Shared MSK. Invoice is a potential downstream output. Selecting only the Orders transition separates that migration from the platform integration. The inspector links to the defining Contract and supporting changes.

## Reviewing composed platform architecture

[Architecture](http://localhost:18081/#entities/Contracts/ecommerce/1.0.0/Architecture/Difference/p3/from:p2/changes) and Impact follow the declared predecessor when opening a platform plan. Explicit source selections win. A pair without a matching platform scenario uses the general comparison. The current map state denotes the selected source, which may differ from deployed production.

Changes and Impact share the Roadmap change groups. Application headings compare resolved Contract selections. Implementation origins identify the state that authored each implementation, which can precede the selected application state. A retained implementation can participate in a new binding or workflow. Map separates functional exchanges from technical bindings and connectivity. Comparison provides field evidence and links back to the decision review.

### Map relationship lenses

The [Ecommerce Map](http://localhost:18081/#entities/Contracts/ecommerce/1.0.0/Architecture/Difference/p3/from:p2/map) defaults to functional changes. Solid arrows follow information from producer to consumer. Dashed bindings point from the client to the implementation providing an interface. Dotted connections describe intended network access. Select a label to inspect the endpoints, compare values and open related Impact. The implementation overlay is independent of the lens. Unchanged details adds retained relationships to Changes.

The functional projection joins exact Information Object pins from component declarations, direct exchanges and pinned workflow steps within each resolved state. It omits self-loops. Workflow focus lists the selected workflow's step transitions and conditions separately. It does not infer execution order from the map.

### Commercial Banking Map

Start on Transaction Processing 1.1.0. The API requires a Ledger write and Event Publisher requires a Ledger read. Inspect the logical requirements separately from Transaction Record, whose authoritative location is the Ledger. Follow the incorporated S2 → S3 change to see the writer and dedicated reader selections. The impact graph traces both clients directly and keeps Settlement downstream. Selecting only the replication decision does not expose every primary client.

On the Banking Roadmap open Changes, then review the four P2 → P3 decisions. Expand a field in the Contract review to see the exact path, values and declaring Contract. There are 13 fields across one incorporated decision and three local decisions. In Production, inspect the required Integration and Messaging selections separately from the design. Previewing a provider leaves its production pin unchanged.


[Open P2 → P3](http://localhost:18081/#entities/Contracts/banking/2.0.0/Architecture/Difference/p3/from:p2/map). The platform incorporates Transaction Processing S2 → S3 and adds recovery infrastructure. A recovery ledger binds to the primary ledger for asynchronous replication. Transaction Completed remains the same logical exchange through Shared MSK.

The topic proposal changes the transactions partition count from 12 to 24 while retaining settlement-v1. The independent P3 → P4 comparison retains 12 partitions and changes the Settlement Worker binding to settlement-v2. Both applications remain visible as context in the functional map. Impact evaluates exposure separately and excludes Event Publisher from the consumer-only change.

Functional groups the primary and recovery implementations by their logical Component references. Select Transaction Ledger to inspect the two representations of Transaction Record and open the paired bindings. The dashed replication arrow points from recovery to its source. Data moves from primary to recovery.

Bindings and Connectivity separate the application roles from shared platform infrastructure. Changes keeps retained edges between visible endpoints. Unchanged details restores the other applications and shared cache. Review flags identify undeclared recovery ingress and alternate reader bindings in the selected state. They provide no assurance of operational failover.

### Resolving connectivity

Product characteristics describe native interfaces and supported engines. Regional HA selects an included Product interface through `source`, fixes the engine and defines reader limits. An output can reference a whole value such as `${product.engine.defaultPort}` or `${configuration.port}`. The Contract pins the Blueprint, supplies permitted configuration values and binds a specific input to an output. The resolved implementation exposes `configurationOrigins`.

P2 on-premises PostgreSQL and P3 Aurora both model PostgreSQL over TCP with TLS on 5432. The primary writer connection is retained across the database change. The recovery writer connection is new. The recovery Blueprint binds to a Product-managed replication endpoint. Atlas preserves the binding without inventing a client network path.

A connection can be declared directly, derived from a typed binding or augmented when a declaration agrees with the binding. Binding properties can constrain `connectivity.network` and `connectivity.tlsMinimumVersion`. Conflicting values and multiple typed bindings for the same directed implementation pair fail validation. A required connection without a provider profile or explicit declaration produces a finding when both implementations are present.

Inspect [resolved P3](http://localhost:18081/api/entities/Contract/banking/2.0.0/states/p3/effective) for connectivity and evidence. The specification endpoint returns the authored Contract. Use `GET /api/entities?effective=false` for the authored catalog.

### Concise agreements

[Settlement Subscription Cutover](http://localhost:18081/#entities/Contracts/settlement-subscription/0.1.0) is an independent draft. Its only technical change is the consumer group. The historical P4 selection remains available as an equivalent comparison.

```yaml
specifies: [Application/settlement#worker]
baseline:
  id: p3
  basedOn: Contract/banking/2.0.0#p3
target:
  id: cutover
  bindings:
    settlement/settlement-worker.subscribeEvents:
      properties:
        consumerGroup: settlement-v2
```

The baseline can also contain pinned owners and keyed implementations, or declare `empty: true`. A draft update preserves its agreed baseline. A keyed implementation accepts one stable subject or a list of targets with explicit roles. An empty list denotes supporting infrastructure. A simple binding supplies the destination. An expanded binding can select an output or change properties independently. Explicit removals use the inherited state removal list.

Shared choices live in target. When options exist, target.id names the preferred child. Every sibling starts from the same baseline and shared target values. A consumer pins the exact named state. Includes selects contributions and requires selects external providers. Only a compatible successor may replace a selected contribution. Coverage follows owned constituents and explicit subjects. Membership alone grants no change authority.

Requirements can specify option IDs. The effective view returns included requirement references and open acceptance obligations per state. A recoveryFor subject needs an explicit recovery alignment or a managed recovery selection. Evidence stays external and is assessed against a pinned state and specification digest.

### Managed database requests

[Order Ledger Database Selection](http://localhost:18081/#entities/Contracts/orders-database/0.1.0/Architecture/Difference/aurora/from:S2) pins the Oracle S2 baseline for both candidates. The shared request specifies PostgreSQL, Multi-AZ placement, a dedicated reader and both client bindings. Encryption is fixed by the abstract Managed Relational Database pattern. The two named options choose Managed Aurora or Managed RDS and inherit their Product-backed interfaces. A disabled reader removes the output and invalidates the Reporting binding. The earlier S3 → RDS proposal still represents a later replacement.

Use a managed disasterRecovery request when only the recovery outcome matters. Keep the explicit Banking recovery pair when independent promotion, replication or traffic decisions must be inspectable. Neither selection substitutes for a recovery test.
