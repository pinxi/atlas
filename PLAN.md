# Enterprise architecture catalog implementation plan

The [eight-entity model](EIGHT_ENTITY_PLAN.md) supersedes these historical notes. See the [walkthrough](README.md) and [verification notes](design/reviews/eight/README.md).

## Approved vocabulary

Use these 14 architectural relationships and keep the two version relationships in a separate history perspective.

| Category | Relationship | Meaning | Example |
|---|---|---|---|
| Accountability | `OWNS` | Organizational accountability | Team → Orders |
| Structure | `INCLUDES` | Membership of independently managed entities | Ecommerce → Orders |
| Structure | `COMPRISES` | Parent-scoped structural decomposition | Application → Subsystem |
| Capability | `PROVIDES` | Makes functionality available | Compute → Elasticity |
| Dependency | `REQUIRES` | Declares a prerequisite | Orders API → Private API revision |
| Behavior | `PERFORMS` | Executes a unit of work | Orders API → Validate order step |
| Behavior | `TRANSITIONS_TO` | Moves to another step in the same workflow, optionally under a condition | Validate order → Persist order when valid |
| Definition | `SPECIFIES` | Defines intended architecture | Architecture Contract → Orders |
| Definition | `SPECIALIZES` | Refines an existing definition | Private API → Compute |
| Implementation | `IMPLEMENTS` | Realizes a technical definition | Auto Scaling service → Elasticity |
| Implementation | `BINDS_TO` | Establishes a technical association | Order Record → Order Ledger |
| Information | `PRODUCES` | Creates or emits information | Persist order → Order Record |
| Information | `CONSUMES` | Receives or uses information | Retrieve orders → Order Record |
| Connectivity | `CONNECTS_TO` | Declares intended technical connectivity | API fleet → Aurora writer |
| Version management | `REVISION_OF` | Links an immutable revision to its stable identity | Subsystem r2 → Subsystem |
| Version management | `DERIVED_FROM` | Records historical lineage | Target snapshot → Hybrid snapshot |

Store each fact in one canonical direction. Define allowed endpoints, reverse display labels and impact traversal rules once for validation, graph projection and Explorer. Derive aggregate dependencies by traversal. Require evidence of a distinct fact or query before adding a verb.

- Allow overlapping membership through `INCLUDES`. Enforce acyclic `COMPRISES` with one immediate structural parent per hierarchy and state. Versioning remains independent of parentage.
- Keep operation names, routing and distribution mechanisms, ports and protocols as properties. Represent security controls through capabilities and bindings. Intended connectivity establishes neither effective access nor observed traffic.
- Keep workflow order, conditions, triggers and migration progression in their definitions. Historical derivation does not determine migration order.

## Orders normalization

Each workflow step has one component performer. Store `PRODUCES` and `CONSUMES` on that step when the workflow defines the exchange. Derive the component's role through `PERFORMS`. Only store a component declaration for an independently known fact. Preserve both sources of evidence when they coincide.

Within one application snapshot, group by component, direction and Information Object. Preserve workflow and step identifiers together, since separate workflows can reuse a step name or identifier. Resolve `BINDS_TO` in the selected state. Aggregate within that platform snapshot and retain each contributing component. A component may both produce and consume the same object.

## Original delivery sequence (historical)

1. **Review entities and identity.** Document which concepts need independent identities, immutable revisions, classifications or properties. Map existing records and relationships to the approved model, including cases where the old label alone is insufficient.
2. **Implement the model.** Keep PostgreSQL authoritative and project the vocabulary into Memgraph. Preserve existing IDs, pins, routes and historical exports. Populate existing catalogs as well as fresh seeds without mutating prior revisions. Verify a repeatable projection rebuild and relationship parity.
3. **Build the Orders example below.** Deliver a working path through the catalog, API, graph and workbench. Use it as the acceptance gate before expanding the catalog.
4. **Add Commercial Banking as a separate platform.** Model Transaction Processing, Settlement Processing, Operations Portal and Regulatory Reporting with their own contracts. Trace MC-001 through shared Apigee, transaction processing, Aurora, event publication and shared MSK to settlement. Preserve Ecommerce and Data Transfer Hub as distinct examples.
5. **Explore two All entities designs side by side.** Use the same Orders and Banking questions for a layered architecture view and a selected-entity view grouped by relationship. Evaluate forward navigation, reverse impact, state isolation and readability before choosing the implementation. Retain the AWS icons, compact workbench and inspector. Keep history optional and Compare hidden.

## Required working example — Ecommerce / Orders

Build a synthetic **Submit order → persist order → generate report** journey. A user must be able to follow it in both directions from real catalog records. The example is complete when the interactions below work in the running app and pass automated checks.

### Business and contract

- Open Ecommerce, find Orders and its accountable team, then follow Order Processing to the Place Order workflow and its Validate order step. Show which component performs it.
- Open the Orders Migration Contract. One immutable contract revision captures current, intermediate (existing hybrid) and target states together. Preserve alternative as a separate scenario. Each state selects an exact application snapshot. Each platform snapshot includes exact application snapshots and shared resource revisions.
- Organize selections by subsystem. Reuse the existing Orders application, data, batch and storage revisions. Components reference versioned Blueprints directly within the contract. Keep configuration and overrides in the selected subsystem revisions. Do not add a Blueprint Instance entity.

### Two paths through the same architecture

1. **Information.** Use a single Information Object type. Order includes Submit Order (request), Order Record (record) and Order Summary (report). Storefront produces Submit Order. Orders API consumes it and produces Order Record. Reporting consumes Order Record and produces Order Summary. Bind each exchange to its interface or store in the selected state. Infer the delivery mechanism only when the binding is unambiguous.
2. **Implementation.** From Orders API follow Private API v1.0.0 → Compute v1.0.0 → Auto Scaling service → Auto Scaling Core → Amazon EC2 Auto Scaling. Show that Compute provides Elasticity, the service implements it, and Core is the certified Terraform module. Trace back from Core to the effective consumers, their applications and business capabilities within the chosen snapshot.

### Acceptance checks

| Action | Expected result |
|---|---|
| Switch from hybrid to target | Both reuse `orders/app@2`. The data revision changes from `orders/data@1` to `orders/data@2`. Order Record retains its identity and version while its binding moves from Oracle to Aurora. |
| Inspect configuration and connectivity separately | Hybrid API and Batch bind to the Oracle writer. Target API binds to the Aurora writer and Reporting to the reader. Component bindings retain input/output properties. The target API fleet connection shows TCP 5432 and TLS separately from the information binding. |
| Inspect Order Record in Explorer | Show its producer, consumer and selected store. Exclude bindings from other states. Show the data flow in reading order without persisting inverse edges. |
| Derive Private API v1.1.0 with default max 10 and adopt it in a new Orders plan revision | The adopting Orders API changes from 6 to 10. Billing retains its old pin and explicit 8. Previous plan revisions and unmodified subsystem pins remain reproducible. |
| Trace reverse impact | Show the exact path for each affected application. Distinguish effective usage from lineage, platform membership and traffic. Sharing a Blueprint does not imply shared deployed infrastructure. |
| Reload, restart and rebuild the projection | Preserve selected revisions, exports and both traversal paths. Verify all 15 relationship types against the dictionary, including invalid endpoint and structural-cycle tests. |

Extend the existing browser journey and focused domain/projection tests. Run `just e2e` for the integrated journey. Recheck the large graph with `just verify-scale` after Explorer or traversal changes. Use synthetic fixtures only. Deployment, governance, reconciliation and effective policy assessment remain external.

## Next phase

See [Architecture Contracts and platform integration](ARCHITECTURE_CONTRACTS.md) for the approved model refinements and delivery sequence.
