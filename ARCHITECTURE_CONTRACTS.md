# Contracts

An agreement can span several applications or address a subset of one. Each revision captures its own baseline, intended outcome and any intermediate or alternative states. Scope states the objective, capability intent and exclusions. Each state's boundary and explicit selections determine coverage. An omission in a partial contract leaves the existing responsibility intact.

## Defining a change

Open the [Orders modernization draft](http://localhost:18081/#records/Contract/orders-data-modernization/1.0.0/Specification/Definition). In Overview → Definition, edit the authored YAML and validate before saving. The [example source](api/explorer/orders-data-modernization.yaml) pins Orders S2. The API stores both the source declaration and the two resolved states under specification. The digest covers both. GET /specification returns only the editable form. GET on the record includes the resolved states. The graph and review screens use those states.

| Baseline source | Required selection |
|---|---|
| contract | Exact published, accepted Contract revision and state. Alternatives cannot serve as baselines |
| production | Production sequence and exact Application pin |
| inline | Complete existing state under baseline.inline and an Application pin |

An unchanged source keeps its frozen baseline. The optional boundary.components list restricts responsibility to the selected components. The resolver retains cross-boundary endpoints. For example, api remains an external consumer of db.writer. The target declares a new Blueprint for db and selects db.reader for batch. Omitted implementations carry forward. Configuration keys can be reset with null. A different Blueprint identity resets configuration. Explicit network changes and exceptional information representations remain authored.

The concise form currently edits existing responsibilities in one Application. Use explicit states for cross-application agreements, split or merged implementations, introductions, retirements and alternatives. Production history is a separate designation. Reference an older sequence to reproduce its selections.

## Orders

The [fixture](api/explorer/atlas.json) contains published Orders 1.0.0 and the 1.1.0 proposal. Compare S2 to S3. The logical Order Record binds to Order Ledger. In S3 the ledger's Realization selects Regional HA with Amazon Aurora. Orders API uses the writer and Reporting uses the reader. Each configured selection has its own identity and named bindings. S4 and S5 describe alternatives.

The [partial draft](api/explorer/orders-data-modernization.yaml) pins the data and reporting changes separately. Inspect M04, REQ-03, AC-04 and AC-05, TEST-03, ER-03 and AP-04. The thresholds are zero Reporting writer queries and at most 60 seconds reader lag under a representative one-hour load. External results and approvals live in governance. Testing and deployment run outside Atlas.

## Desired production

Selecting a catalog revision as current does not repin an agreement. The fresh production history starts with Orders S2. Preview the accepted partial agreement 0.9.0 and check the retained API, export storage and Storefront before promotion. External endpoints must resolve against the combined selections. History retains prior pin sets. Use [the walkthrough](README.md#walkthrough) for complete, bounded and cross-application examples.

Under /api/entities/Contract/{id}/{version} use the following operations.

| Request | Meaning |
|---|---|
| GET compare?from=S2&to=S3 | Compare by logical responsibility and inspect mappings |
| GET production?state=target | Read active pins, proposed union, links, previous pins, affected responsibilities and issues |
| GET production?asOf=... | Read history through an RFC3339 timestamp |
| PUT progress | Send expected and implementationStatus. Progress through InProgress, Validating and Accepted. Acceptance requires matching obligations |
| PUT production | Send expected from audit.sequence, state, sequence and previous from the latest preview. Refresh after a 409 |

The [concurrency test](api/explorer/production_test.go) issues two competing writes. Only one can append the promotion. The application stores no task schedule, environment progression or deployment inventory.
