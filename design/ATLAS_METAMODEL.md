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

### Read selection evidence

Use `GET /api/decisions/evidence?subject=Product/amazon-aurora` with an exact Product, Blueprint revision, Application, Platform or Component key. Encode `#` as `%23`. Pass `sequence` from Explorer to reject a stale question with HTTP 409.

- `current.paths` gives one shortest implementation path per selection and Product. For example, Orders Ledger reaches Managed Aurora through Enterprise Database. `connections` lists direct dependencies separately. A call to another service does not establish use of its underlying Product.
- Add `&contract=Contract/enterprise-database-rds/1` for a separate `comparison`. A proposal applies the pinned baseline to the current selection. A Released Contract shows the catalog at release. Check the origin on each step before attributing a selection to that Contract.
- `sources` maps record keys to Explorer links. Record links open current definitions. Follow the comparison Contract to inspect its intent. Keep `issues` and `gaps` visible. Missing paths leave actual usage unknown.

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

PostgreSQL stores the journal and Memgraph projects the current architecture. A preview has no production write. The API rebuilds the projection from the journal and checks the projection fingerprint, including pinned endpoints and edge properties. See [engineering checks](ENGINEERING.md).
