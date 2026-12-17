# Architecture Contracts and platform integration

## How to trace a contract

Open [Architecture Contracts](http://localhost:18081/#records/ArchitectureContract/) and choose a revision. **Overview** links each state to its exact Architecture Snapshot. **View graph** scopes Data Explorer to that contract revision and state. **Blueprints** resolves the implementation chain for each state. Expand a state and follow the links to the subsystem specification, Blueprint or its parent. On a Blueprint, Application, Platform, Subsystem or Subsystem Specification record, **Contracts** shows the reverse lookup. The result includes platform contracts where the application participates through a pinned application snapshot.

### Orders API

[Orders Architecture 1.1.0](http://localhost:18081/#records/ArchitectureContract/orders/1.1.0/Blueprints) contains several options. S3 is the primary target. S4 and S5 are separate choices, with no implied rollout order.

| State | Application specification | Orders API Blueprint |
| --- | --- | --- |
| S1 baseline | orders-application/1.0.0 | On-premises API 2.1.0 |
| S2 intermediate | orders-application/2.0.0 | Private API 1.0.0 |
| S3 target | orders-application/2.0.0 | Private API 1.0.0 |
| S4 alternative | orders-application/2.0.0 | Private API 1.0.0 |
| S5 proposal | orders-application/2.1.0 | Private API 1.1.0 |

```mermaid
flowchart TD
  C[Orders Architecture 1.1.0] -->|INCLUDES S5 alternative| P[Architecture Snapshot orders 2.2.0]
  P -->|SPECIFIES| A[Orders 1.1.0]
  P -->|INCLUDES| SS[Subsystem Specification orders-application/2.1.0]
  SS -->|COMPRISES| CS[Orders API specification]
  CS -->|SPECIFIES| L[Logical Orders API]
  CS -->|REQUIRES| B[Private API 1.1.0]
  B -->|SPECIALIZES| D[Compute 1.0.0]
  D -->|INCLUDES| K[Auto Scaling Core]
  K -->|IMPLEMENTS| AWS[Amazon EC2 Auto Scaling]
```

The Blueprint link is derived from the selected component specification. A new Blueprint revision leaves all existing pins intact. [Private API 1.1.0](http://localhost:18081/#records/Blueprint/private-api/1.1.0/Contracts) shows proposal usage. [Private API 1.0.0](http://localhost:18081/#records/Blueprint/private-api/1.0.0/Contracts) retains Billing and earlier Orders selections. A parent Blueprint can appear through specialization. Follow the Blueprint record’s Composition and Dependencies to inspect the underlying Cores and Products.

### Boundaries and history

- Orders S1 through S5 are display labels for 1.0.0, 1.1.0, 2.0.0, 2.1.0 and 2.2.0. S4 and S5 branch from S3. Inclusion properties carry role, sequence and decision. Each snapshot specifies its own subjects. Platform boundaries include application snapshots of the same kind. Bindings and connectivity remain local to the selecting revision.
- The independent [Orders database and reporting agreement](http://localhost:18081/#records/ArchitectureContract/orders-data-modernization/1.0.0/Blueprints) pins only selected definitions. Its API connection crosses the boundary. The connection does not bring the API implementation or its Blueprint into scope.
- Only agreements with authored terms expose Traceability. Complete examples link to architecture diagrams. Partial agreements use their scoped graphs.

## Earlier design notes

The following roadmap records the earlier single-contract approach. The walkthrough above and [record conventions](RECORDS.md) describe the implemented model.

## 1. Preserve identities and historical definitions

- Store immutable definition revisions separately from stable identities. Append approval, publication, lifecycle and verification events with actor, recorded time and effective time. Resolve history using both times. Changed content requires its own approval.
- Pin logical Application, Subsystem, Workflow and Information Object revisions. Embed Components and Workflow Steps with stable local identifiers in parent revisions. A technical Subsystem Specification directly SPECIFIES the stable Subsystem. Project embedded Component Specifications as graph nodes scoped to that specification, with direct SPECIFIES links to logical Components. Validate compatibility with each snapshot's selected logical revision.
- Rename Migration Contract to Architecture Contract. Retain existing identity keys and allow Platform as a subject. Enforce unique subject, at least one state per revision, at most one Current and Target each, ordered Intermediates and separate Alternatives. Each state SPECIFIES an exact matching snapshot. Promoting Target creates a new contract revision reusing that snapshot. Keep migration progression separate from DERIVED_FROM.
- Assign role-independent IDs to new snapshots. Preserve old IDs, exports, links and branches. Map Oracle and Order Ledger onto one logical component. Flag ambiguous legacy mappings for review.

## 2. Resolve technology and resources

- Model existing and cloud patterns through technology-specific Blueprints connected by shared capabilities. Compute is abstract. Resolve inherited placement, optional ingress, fixed controls and interfaces. Reject incompatible overrides and abstract selections. Services without a certified Terraform Core may directly IMPLEMENT a Product.
- Promote Banking dependencies to independently versioned Shared Resources with owner, exact Blueprint pin, overrides and exposed interfaces. Seed managed Kafka, gateway and cache definitions for MSK, Apigee and Valkey. Validate input types, required fields and fixed constraints. Return effective values with their origins.
- Keep internal bindings in Application Snapshots. Let them expose integration inputs. A Platform Snapshot pins its Platform revision, participating Application Snapshots and Shared Resource revisions. It owns cross-application information bindings, interface bindings and connectivity. Validate references, compatible event revisions, exposed interfaces and supported resource policies before publication. Never overwrite a child binding.

## 3. Project and query exact membership

- Replace implicit peer selection in the plan projection with explicit stored pins. Identify immutable edges by exact source, type, target and canonical semantic properties. Exclude labels, coordinates and snapshot membership. Persist snapshot-to-edge membership. Union child memberships with platform facts and constrain every impact traversal step to the selected context. Keep the 15 verbs and extend endpoint validation.
- Extend catalog, detail and export schemas for both subjects. Support Platform Snapshot IDs in /api/plan and /api/impact. Return edge properties and originating definition. Preserve application-only calls. Show unresolved pins as errors without falling back to latest. Preview and validate before transactional save.
- Migrate additively, rebuild Memgraph from the entity store, check graph and export parity, then switch reads. Retain the legacy projection until restart and replay checks pass.

## 4. Deliver the interface

- Iterate on a read-only Commercial Banking preview in Explorer. Review roadmap, event flow, resource configuration and context switching in four passes. Keep the curated maps available. Replace illustrative selections with resolved API data when phases 1–3 land.
- Link Contracts and Blueprint consumers into one Explorer canvas. Persist subject, revision, snapshot, view and selection in navigation. Default the inspector to YAML and offer effective values, applicability and impact. Retain AWS icons and keep Compare hidden.
- Carry the reviewed interaction through Orders and Commercial Banking. Keep Data Transfer Hub available as a curated design until it has explicit definitions.

## Acceptance gates

1. Banking P2 to P3 changes Transaction Processing from Hybrid to Target. Reuse the other three pins. Follow Event Publisher → Transaction Completed v2 → Settlement Worker. Verify both clients connect to MSK and only Operations and Reporting depend on the cache.
2. Reject unsupported consumer groups. With both groups supported, change only the settlement group, preserve unchanged edge IDs and isolate different properties despite identical endpoints and labels. Upgrade MSK separately and verify historical pins. Promote a state without changing the earlier revision.
3. Verify Orders Hybrid and Target share one Order Ledger identity. Check writer and reader bindings, TLS and historical information flows. Adopting Private API 1.1.0 changes only the selected branch.
4. Run focused domain and browser tests for each phase. Before rollout run just test, just e2e and the isolated scale checks. Verify keyboard access, Back, reload, narrow layouts and collapsed inspector.
