# Atlas records and projection

PostgreSQL stores eight versioned kinds in atlas_records. Platforms can include Applications, declare technical capabilities and expose logical Components with typed outputs. Application embeds Components and optional Subsystems. Workflow embeds Steps. InformationObject describes exchanged information. Capability distinguishes business outcomes and technical functions. Products provide technical capabilities and Blueprints implement an explicit subset through reusable patterns. Contract embeds ArchitectureStates and their Implementations.

Use exact kind/id/version pins. A stable performer such as Application/orders#api resolves against the application's revision selected in the state. Contract, state and local ID distinguish two selections of the same Blueprint. A stable identity node groups revisions for history. Team ownership lives in metadata. A provider state pin resolves each shared Component interface to its Implementation. Legacy selections may carry an external system and ID. Selecting the same Product alone cannot identify the same deployed service.

See [relationship vocabulary](EIGHT_ENTITY_PLAN.md#relationship-registry), [validation registry](api/explorer/data_schema.go) and [projection](api/explorer/projection.go). Data Explorer's Schema includes eight managed kinds, five embedded kinds and a history identity. Scope and evidence accompany traversal. PostgreSQL also holds governance and production events. Memgraph rebuilds transactionally from the records. The original diagram payload is derived by [the compatibility adapter](api/explorer/compat.go). The former seed.json is regression input.

## HTTP

`GET /api/entities` accepts optional `kind`, `status` and `q`. Use `/api/entities/{kind}/{id}/{version}` as the base for one record. The base and `/specification` support `?format=yaml`. Other reads return JSON.

| Method | Suffix | Response or request |
| --- | --- | --- |
| GET | /effective | Merged specification, YAML and origins. Configuration overrides must be allowed by the parent. Inherited outputs and implementation pins are combined. |
| GET | /relationships | Incoming, outgoing, embedded and scoped facts. Optional scope selects a state key while keeping unscoped facts. |
| GET | /impact | Reverse consumer paths. For a specific Contract selection use `?state=p1&implementation=memory-pool`. Invalid or missing state and Implementation pairs return 400 when an Implementation is requested. |
| GET | /eligibility | Approval status, findings, evidence and supporting paths |
| POST | /validate | Send expected and yaml to preview effective values without persistence |
| PUT | /specification | Same payload as validation, drafts only |
| PATCH | /metadata | Send expected and metadata with purpose, description, guidance, owner label or Technical Capability classification |
| PUT | /current | Send expected and previous (the prior current version or an empty string) to select a published revision |
| POST | /reviews | Send expected with the [evidence fields](GOVERNANCE.md) |

Read `audit.sequence` into the numeric `expected` field. Successful writes return the full record with an incremented sequence. Stale writes return 409. Invalid candidates return 400. The compatibility review endpoint checks the version and existing review count. The Banking form sends its original group as `expectedGroup` to detect concurrent edits.

Restart the API with `docker compose restart api` to rebuild the projection on the next health read. PostgreSQL remains authoritative. Graph replacement runs in a transaction and failed rebuilds retry on the next graph read. The single-process API serializes changes, which is appropriate for the synthetic catalog. No legacy data is migrated.

## Data Explorer

Read GET /api/data-explorer/schema and POST /api/data-explorer/search. For instance, send the following JSON to find selections of the same external service across revisions.

```json
{"scope":{"type":"catalog"},"entities":{"externalRef":"enterprise-catalog/banking-msk-01"}}
```

Refer to [search tests](api/explorer/data_search_test.go) for scoped path and property queries. The [contract API](ARCHITECTURE_CONTRACTS.md) explains comparison, preview and promotion.
