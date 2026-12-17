# Atlas Enterprise Explorer

Run `just up` with Docker Compose and just. Open [Explorer](http://localhost:18081) when using this workspace's PORT setting. Compose defaults to 8080 without a local override. Only nginx publishes a loopback port. This is a local development app with synthetic data and no authentication.

See the [design decisions and before-and-after screens](design/DESIGN_DECISIONS.md). Use **Find entity** or press **Command K** or **Ctrl K** to search across directories in the selected snapshots.

## Walkthrough

The left rail opens searchable entity lists. Breadcrumbs return to parent entities. Use the tabs to switch perspectives within an entity and the snapshot selector to change architecture state.

1. Open [Ecommerce](http://localhost:18081/#ecommerce/p3/orders/api/platform), select Orders and choose **Open Orders**. Capabilities and Inventory are separate tabs. The dotted payment integration is a proposal and contributes no graph facts.
2. Select [Orders API](http://localhost:18081/#ecommerce/p3/orders/api/application/architecture/component:api). YAML shows the declaration. Relationships links to individual steps. Effective shows the evidence for each information exchange.
3. In [Place Order](http://localhost:18081/#ecommerce/p3/orders/api/application/workflows/place-order/validate), trace both outcomes of Validate order. Group lanes by component, subsystem, application or team. Toggle Information, Decisions, Bindings and Technology independently.
4. Open [Order Record](http://localhost:18081/#ecommerce/p3/orders/api/application/information/info:record). Follow Persist order to see the producer. Both Export Orders and Generate Order Summary have a Retrieve orders step. The former runs in Orders API and the latter in Reporting. Select Order Ledger to open the Architecture Contract and follow the selected specification into its Blueprint.
5. Switch snapshots. S1 has Place Order, S2 adds Export Orders and S3 through S5 also have Generate Order Summary. In S1 and S2 Reporting directly declares consumption. From S3 its workflow supplies that evidence.
6. Open [Transaction Processing](http://localhost:18081/#banking/p4/transaction/publisher/application/information/info:transaction-completed) and follow Transaction Completed to Settlement Processing. Open Shared MSK to inspect the consumer group. P3 and P4 pin the same Settlement snapshot but can save different groups.

The Orders walkthrough also links application behavior to technical bindings, configuration and Core impact. See the [diagram checks](DIAGRAM_REVIEW.md).

## Information objects

Open [Information objects](http://localhost:18081/#entities/Information%20objects) or select an object in a diagram and choose **Explore** in its inspector. A shared event appears once per platform snapshot, even when two applications participate.

- [Overview](http://localhost:18081/#ecommerce/p3/information/record/overview) groups components by direction. Expand a participant to see its workflow evidence, or follow the binding to the contract.
- [Flow](http://localhost:18081/#ecommerce/p3/information/record/flow) displays both sides of the exchange. The arrows show reading order. The consumer still points to the object in the graph.
- [Lineage](http://localhost:18081/#ecommerce/p3/information/record/lineage) traces each consuming step through workflow transitions to the first output on each branch. Select a neighboring object to continue or a step to inspect its definition. These paths show modeled order of execution. They cannot establish field-level data derivation.
- [Transaction Completed](http://localhost:18081/#banking/p4/information/transaction-completed/flow) shows the shared topic and the selected consumer group. Its two direct declarations supply no workflow lineage.

## Orders architecture agreement

Open **Contracts → Orders Database and Reporting Modernization** or [read the complete YAML](http://localhost:18081/#records/ArchitectureContract/orders-data-modernization/1.0.0/YAML). The [single seed definition](api/explorer/orders-data-modernization.yaml) is an editable draft. The database retains subsequent edits. This agreement coexists with the original Orders architecture roadmap.

1. On [Overview](http://localhost:18081/#records/ArchitectureContract/orders-data-modernization/1.0.0), open the baseline and target. The two [bounded snapshots](api/explorer/orders-snapshots.json) capture the database and reporting portions of Orders S2 and S3. Orders API and the bucket participate through external bindings.
2. In [Traceability](http://localhost:18081/#records/ArchitectureContract/orders-data-modernization/1.0.0/Traceability) select M04. Reporting moves from the writer to the reader. REQ-03 owns AC-04 and AC-05. Both share the one-hour TEST-03 assessment, ER-03 report and AP-04 Operations acceptance. REQ-05 also covers transport security.
3. **Specification** edits the draft terms with validation and preview. **YAML** downloads the whole current record. **Governance** separates required sign-offs from externally reported decisions. No synthetic approvals or test results are claimed for this agreement.

The thresholds, authorities and exclusions are illustrative. [Browser captures and reproduction steps](design/reviews/agreement/README.md) cover the new journey.

## Data Explorer

Browse the [catalog](http://localhost:18081/#data/records) and group results by kind, owner, lifecycle or stream and capability. Pick an embedded kind or Identity in Filters to include graph nodes. [Schema](http://localhost:18081/#data/schema) shows validated relationship rules and observed counts. Full schema includes rules even when no scoped examples match.

Select [Orders](http://localhost:18081/#data/records?kinds=Application&q=Orders) and choose **Explore neighborhood**. Set **Composition**, **Outgoing** and **2 hops** to follow Orders through its Subsystems to its Components. Select another node to inspect it or choose **Explore neighborhood** again to move the center. **Exit neighborhood** returns to the query. The graph focus travels in the URL and leaves the Records and Schema filters intact.

Try **Connectivity** on [Shared MSK](http://localhost:18081/#data/records?kinds=SharedResource&q=MSK) or **Lineage** on [Private API](http://localhost:18081/#data/records?kinds=Blueprint&q=Private%20API). Use **Scope** to restrict the walk to pinned snapshots. Run `docker compose run --rm -T browser node catalog-check.cjs` for the cross-catalog journey.

### Networking walkthrough

Open **Explore → Data Explorer** and choose the Networking suggestion, or start with [Networking records](http://localhost:18081/#data/records?capability=Networking). The demo has 12 matches. Select Load balancer Core to inspect its declared capabilities.

1. Switch to **Graph**. Set **Display** to `IMPLEMENTS`. Twelve records still match and three links lead to Elastic Load Balancing.
2. Restore all relationships. In **Filters**, add an outgoing `IMPLEMENTS` condition to Product. Three Cores qualify. Restrict the kind to Capability and the direct result is empty.
3. Choose **Trace through Cores**. Each capability reaches a Product through its implementing Core. Inspect a Core outside the filtered results and switch to **Schema** to check the endpoint rules.
4. Compare [Auto Scaling Core](http://localhost:18081/#records/Core/auto-scaling/1.0.0) with [Amazon EC2 Auto Scaling](http://localhost:18081/#records/Product/amazon-ec2-auto-scaling/1.0.0). Only the Product declares Predictive Scaling.

Run `docker compose run --rm -T browser node data-check.cjs` against the running demo. See the [design review](design/reviews/data/README.md).

## Revision workbench

Open [Records](http://localhost:18081/#records) or follow **Record** from a diagram. Search by name, version or status. Select a revision and use **Definition**, **Effective**, **Record** and **Relationships** to inspect its authored YAML, inheritance, complete record and graph evidence. Diagram routes retain their contextual inspectors.

1. Start with [Private API governance](http://localhost:18081/#records/Blueprint/private-api/1.0.0/Governance). Follow the advisory path through Compute to Auto Scaling Core. Its expired example certification leaves the Blueprint's Architecture approval intact. Open **Consumers** and trace the impact across both platforms.
2. Open the [proposal](http://localhost:18081/#records/Blueprint/private-api/1.1.0/Specification). Edit the maximum, validate and inspect the preview. Cancel to keep the demo at 10. Saving updates the draft wherever it is pinned. The published 1.0.0 stays at 6.
3. Compare the [Orders published plan](http://localhost:18081/#records/ArchitectureContract/orders/1.0.0/Composition) with the proposed revision via the version selector. Open S3 and follow the Application Subsystem Specification to the Orders API. Each state pins a snapshot. S4 and S5 are alternatives. S5 carries a proposed decision.
4. Open [Shared MSK](http://localhost:18081/#records/SharedResource/msk/1.0.0/Architecture) and expand each binding’s details to see its scope and group. Change the group from the Banking diagram in P4 and check P3 independently.

See the [record model and API](RECORDS.md), [governance rules](GOVERNANCE.md) and [design review](design/reviews/entity/README.md). Run `just test-blueprints` to exercise the original Approvals form on a disposable database, restart the API and check persistence and graph isolation.

## Runtime

The React entry is `web/src/enterprise/start.ts`. Nginx forwards API traffic to `api/explorer`. PostgreSQL holds entity documents, platform membership and scoped resource bindings. The API imports `atlas.json` into an empty `atlas_records` table. It projects the workspace to Memgraph on the first graph read after startup or a technical edit. `seed.json` is a test fixture for compatibility. The cross-platform consumers list traverses the graph.

| Method | Path | Result |
| --- | --- | --- |
| GET | `/api/explorer` | Both platforms, applications, specifications, bindings, blueprint consumers, snapshot activities and scoped exchange rollups |
| POST | `/api/blueprints/{id}/reviews` | Appends a decision to one catalog record and returns its metadata. Supply `version`, `expectedCount` (current review count), `status`, `actor`, `effectiveOn`, `reference`, `notes` and optionally `reviewBy`. Stale writes return 409. |
| PUT | `/api/banking/{pin}/consumer-group` | Saves a JSON body such as `{"group":"settlement-v2"}` for one snapshot and returns the workspace |
| GET | `/api/health` | Confirms database reads and graph traversal |

The API returns `activities` keyed by application and snapshot, for example `orders/S3`. A component exchange groups evidence by performer, direction and Information Object. Direct declarations and workflow evidence can coexist. The `exchangeRollups` keys identify platform, application and subsystem scopes such as `ecommerce/p3/orders/Batch`. Each origin preserves the component, direct flag and workflow/step references.

The app runs one API process. Resource binding edits persist to PostgreSQL before graph refresh. If graph refresh fails, the API retries on the next read. Snapshot and version labels illustrate the examples. There is no revision publishing or migration process. The workbench allows descriptive metadata edits, append-only evidence and validated draft changes. The Banking diagram edits the settlement group in the selected platform snapshot.

Run `just check` for service health, `just test` for Go and TypeScript checks and `just e2e` for the browser journeys in an isolated Compose project. `just down` stops the app and retains its volumes.

The previous catalog sources and standalone preview files are archived under `archive/catalog` outside both builds. The new volumes are `catalogdata` and `cataloggraph`. Earlier volumes remain untouched.
