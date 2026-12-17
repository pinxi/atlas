# Architecture catalog

See the [architecture implementation plan](PLAN.md) for the approved relationship model and the required end-to-end Orders example.

Run `just up` with Docker Compose v2+ and just. Open [the workbench](http://localhost:8080). An optional local `.env` setting such as `PORT=18081` selects another loopback port if 8080 is occupied. Only nginx publishes a port. The first build downloads container images and locked Go and npm dependencies. No host SDK, AWS identity or Terraform installation is needed.

The catalog describes intended architecture using synthetic data. It has no authentication and is meant for local use. References are opaque. The catalog makes no decision about the suitability of a change. See [AWS sources and modeling notes](AWS.md).

## Walkthrough

1. Start on Compute. Switch between Public Web, Private Worker and Private API. In Mapping open the max input to see its service and Terraform setting. Select a service on the canvas to inspect its Core. Expand landing-zone references in the inspector.
2. In Private API 1.0.0 choose Consumers. Follow Orders · hybrid. Inspect app.api and follow its database binding to data.oracle. The app.web instance pins Public Web. Return to Private API via the inspector or browser history.
3. Choose Derive variant. Keep 1.1.0 and the exact parent, set Default max to 10, preview and save. Consumers starts empty. Select 1.0.0 to see Orders and Billing again.
4. Open Orders hybrid and Branch. Enter proposal for Version, select the 1.1.0 pin for api only and preview. The effective max changes from 6 to 10. Save and reload. The new application subsystem references the same Web pin and the snapshot reuses the database, batch and storage revisions. Billing still has an explicit 8.
5. Switch among proposal, current, hybrid, target and alternative. Export downloads the expanded snapshot. From Private API 1.1.0 choose Consumers → Explore impact. Select a transitive path and open the Orders proposal. Browser Back restores the explorer. Roles can move independently of immutable snapshots.

## Walk the Orders plan

Open **Contracts → Orders → Plan**. In Intermediate · Hybrid, trace Submit Order from Storefront to Orders API and inspect the Order Record bound to Oracle. Switch to Target. The same record binds to Order Ledger, Reporting reads through the reader connection and produces Order Summary. Select the Auto Scaling module to trace effective impact back to Order Processing. Each state is an exact snapshot. New branches keep their source plan's pins alongside the proposal.

## Enterprise Explorer

Select Ecommerce, Commercial Banking or Data Transfer Hub. Choose a numbered arrow or a row in the inspector to trace a step. Selecting an icon narrows the list to its incoming and outgoing connections. Open a linked snapshot from the inspector to inspect exact instance pins. All entities opens the searchable Sigma graph with typed outgoing relationships and reverse impact paths.

* **Ecommerce** includes Orders and Billing by application identity. Its functional view combines Orders target and Billing hybrid with a proposed payment request. The network view focuses on the Orders target VPC. Shared ingress, private instances in two zones and DB access are shown separately.
* **Commercial Banking** includes Transaction Processing (MC-001), Settlement Processing, Operations Portal and Regulatory Reporting. Trace Transaction Completed through the shared MSK topic to the settlement worker. Open a contract's Plan to follow the service pins and shared dependencies.
* **Data Transfer Hub** models the transfer console, sign-in, GraphQL requests and replication workflow across two accounts. Network & security shows the identity, transport, permissions and encryption relationships. This example is an independent platform design without a deployment or application snapshot.

Under **All entities**, Graph shows the entire projection. Relationships groups direct neighbors by verb with forward and reverse labels. Layers arranges the same context by domain. Use Relationships to follow one exchange and Layers to discover adjacent offerings or owners. Switch between the two while keeping the selected entity and architecture state. Select History and All states to cross revision boundaries.

[Platform records](api/platforms.json) declare the resources, layers and directed flows. Coordinates live in [PlatformMap](web/src/PlatformMap.tsx). These are curated views of the seeded designs. Branching a snapshot does not rewrite the diagrams. The [AWS SVGs](web/public/icons/ATTRIBUTION.md) are served locally. [Additional revisions](api/versions.json) illustrate independent versioning. Existing pins remain unchanged. The Compare tab is hidden and the editor retains preview diffs.

For an existing catalog choose unused revisions. Startup inserts missing fixture IDs, including the [banking contracts](api/banking.json) and [banking map](api/bankplatform.json), and upgrades the projection without overwriting saved definitions. To try edited [fixtures](api/demo.json) without changing existing records use a new Compose project and port, e.g. `COMPOSE_PROJECT_NAME=another-catalog PORT=18082 just up`.

## Operations

| Command | Behavior |
| --- | --- |
| `just --list` | List recipes |
| `just up`, `just check` | Build and wait, or check the running site, catalog and projection |
| `just logs`, `just down` | Follow logs until interrupted, or stop and retain volumes |
| `just test` | Go validation, isolated PostgreSQL transaction, rollback-only Bolt traversal, frontend tests and TypeScript |
| `just e2e` | Fresh temporary Compose project, Chromium journey, replay, restart and rebuild comparisons. Removes only that test project's volumes |
| `just rebuild-graph` | Reset the projection checkpoint. Recreate Revision nodes and incident edges in the dedicated Memgraph service |
| `just seed-scale`, `just verify-scale` | Create or reuse the independent catalog-scale project, compare database counts and measure headless Chromium. Use `docker compose -p catalog-scale port web 80` to find its allocated port and `docker compose -p catalog-scale down` to stop it |

## Persistence and directions

```mermaid
erDiagram
  revisions ||--o{ relationships : source
  revisions ||--o{ relationships : target
  revisions ||--o{ roles : revision
  outbox }o--o{ revisions : ids
  projection ||--o{ outbox : checkpoint
  revisions { text id PK
              jsonb body
              boolean scale }
  relationships { text id PK
                  text source FK
                  text target FK
                  text kind
                  text label }
  roles { text contract PK
          text role PK
          text revision FK }
  outbox { bigint seq PK
           text_array ids }
  projection { boolean singleton PK
               bigint checkpoint }
```

[001.sql](api/001.sql) runs idempotently. Identity is logical@version. A Snapshot's logical key is its durable application contract, and derivedFrom points to its predecessor. Branches record the new exact pins and bindings. Optional external work links belong in references. Compare by logical instance keys. Inputs resolve in blueprint, variant, instance order, with symbolic output bindings for provisioning values. The [export schema](export.schema.json) and [hybrid example](export.example.json) describe the read-only exchange format.

| Kind | Direction |
| --- | --- |
| contains | Snapshot → subsystem |
| pinsVariant | Subsystem → exact variant per logical instance |
| specializes | Variant → exact blueprint |
| configures | Definition → service |
| provisions | Service → implementation Core |
| requires | Definition → existing dependency |
| provides | Declaring definition → service supplying the output |
| consumes | Snapshot → provider subsystem, labeled with consumer input and provider output |
| groupsApplication | Platform → member application snapshot |
| includesResource | Platform → named resource within its revision |
| derivedFrom | Revision → prior revision |
| requestsPayment, pullsImage, allowsPostgres and other platform verbs | Initiating resource or control → destination resource |

PostgreSQL owns the records. Writes take a transaction advisory lock, compare the catalog sequence, validate the entire batch and append an outbox row atomically. A single worker reads committed changes in sequence ranges, merges nodes by ID and replaces each changed source's outgoing edges. Retries repeat the replacement. Counts and a graph marker precede checkpoint advancement. The API withholds impact while behind or disconnected. Graph edges carry kind on LINK. Reverse BFS follows only the first six kinds above, up to seven hops and 200 distinct consumers, with one shortest path each. This is definition usage. A parent can still be referenced by a specialization that removes one of its components. Traffic, lineage and roles do not propagate usage.

## HTTP under /api

All responses are JSON. Encode IDs as query parameters. Write conflicts return 409, structural errors 400, unavailable projection reads 503, with an error string. Use Content-Type application/json for writes.

| Method and path | Contract |
| --- | --- |
| GET catalog?q=term or contracts | seq, roles and matching records including contract snapshots and definitions. Omit q for all demo records |
| GET detail?id=ID | Exact raw record including scale records |
| GET expand?id=ID | Effective fields, sources, service keys and raw record |
| GET diff?from=ID&to=ID | Expanded before and after for the workbench diff |
| GET export?id=ID | Deterministic schemaVersion 1 dependency closure with effective values and diagnostics |
| POST preview or save | Send `{"seq":1,"records":[...]}` using the current seq and new records shaped like the fixture. Place the edited root last. Preview rolls back. Save commits all revisions together |
| POST assign?id=ID&role=current | Send `{"seq":1}` to move a contract role |
| GET model | Dictionary, sequence and selectable contexts with exact node and edge IDs |
| GET plan?id=orders@target | Whole contract revision and selected platform state records |
| GET impact?id=ID | Definition paths and truncation flag. Add &context=orders@target for effective paths in one architecture state. |
| GET topology?id=nodes or edges&offset=0 | Up to 5000 items per gzip-capable page and a sequence to detect edits between pages |
| GET health or counts | Projection readiness and lag, or database node and edge counts |
| POST rebuild or scale | Queue rebuild or insert the deterministic scale batch. Use the recipes for isolation |

## Measured runs

The architecture model demo held 394 nodes and 998 edges. Both stores reported 30,394 nodes and 75,998 edges in the isolated scale project. One Chromium run took 7.150 s to render, 1.645 s to open filters and search, and 21 ms to query impact.

### Earlier platform baseline

With the platform update both stores reported 136 nodes and 337 edges in the demo and 30,136 nodes and 75,337 edges in the scale project. Updating the scale projection took 1.822 s. Chromium took 6.133 s from opening Explorer through selecting All entities and rendering the complete graph, 1.510 s to search, and 30 ms to query impact.

### Original baseline

On an Apple M1 Max running Docker Desktop (Linux arm64 containers, Docker Engine 29.4.3) and headless Playwright Chromium 140.0.7339.16, the default demo held 83 nodes and 155 edges. PostgreSQL and Memgraph both reported 30,083 nodes and 75,155 edges after the scale seed.

| Measurement | Single observed run |
| --- | ---: |
| Generate records and insert into PostgreSQL before commit | 1.421 s |
| Incremental projection of the scale batch | 1.599 s |
| Click Explorer through first Sigma render with full counts | 6.526 s |
| Fill scale/00001 through one matching list result | 1.840 s |
| Private API impact HTTP request with JSON decode, first 200 paths, truncated | 32 ms |

Reseeding found all 30,000 existing subsystem records and preserved both counts. A full rebuild with count verification took 1.721 s. Repeating the browser test against that rebuilt projection took 6.065 s to render, 1.414 s to search and 30 ms to query impact.

The initial projection measurement preceded the addition of a final cross-store count check. Browser times include Playwright overhead. The first render measurement uses the Sigma afterRender event, not a GPU fence. These are individual observations with other builds running. Hardware acceleration, sustained frame rate, GPU memory, browser portability and concurrent-user throughput were not measured.

## Boundaries

One API replica, one writer and one dedicated graph are assumed. Catalog reads load the small non-scale corpus. Scale adds 30,000 synthetic subsystem revisions across six business units using two or three shared Compute variants. This stresses high fan-in and rendering, not a representative enterprise distribution. Scale records support topology and detail inspection. The editable catalog stays small. The full graph resides in browser memory. Sigma requires WebGL for the canvas and falls back to list inspection when unavailable. Positions and filters are local browser state. Drafts stay in the open editor. Advanced fields use JSON. No live AWS resources, policy engines or runtime observations are involved.
