# Atlas records and projection

## Record identity

PostgreSQL stores a single JSONB document for each revision. Generated columns index kind, ID and version directly from the document. The API loads all records into one catalog in this small, single-process prototype. Read [Private API](http://localhost:18081/api/entities/Blueprint/private-api/1.0.0?format=yaml) for the full envelope. Identity, lifecycle, audit and provenance come from the fixture or the server. Editable descriptive metadata and append-only governance belong to that revision. Only the owner reference creates a graph link from metadata.

[model.go](api/explorer/model.go) renders deterministic YAML and parses one JSON-compatible mapping. Mapping keys must be strings. Aliases, merge keys and custom tags are unsupported. The [typed projection validator](api/explorer/projection.go) checks the kind-specific fields, exact pins, embedded identities, specialization and binding constraints before any technical change reaches the store. Open configuration and architecture maps allow the definition to evolve.

References use `Kind/id/version`. For example, `Subsystem/orders-application/1.0.0#api` names the embedded Orders API. Each technical revision can point back to this same logical component. Embedded nodes are addressable in relationships and edited within the parent specification. Only independently managed revisions have rows. The graph also derives one identity node per kind and ID.

## Bounded Orders agreement

The [contract YAML](api/explorer/orders-data-modernization.yaml) initializes one JSONB record. Startup adds missing revisions transactionally and validates the resulting catalog. Existing edited records and legacy snapshot routes are preserved.

A contract includes exact Architecture Snapshot revisions. Each inclusion has a local ID and role. Subjects come from each snapshot's specifies list. Full and partial snapshots share the same kind. An external binding may cross a partial boundary without including the connected implementation. A historical revision may document only a baseline. See the [contract walkthrough](ARCHITECTURE_CONTRACTS.md).

The agreement scope allows objective, capabilities and exclusions. Mappings select logical subjects, scoped interactions or split and merge endpoints. Requirements own acceptance criteria. Shared tests link to criteria, evidence obligations link to tests or criteria, and sign-offs distinguish agreement approval from outcome acceptance. Drafts permit incomplete coverage. Submitted terms require evidence and acceptance coverage for each criterion. Clause references stay local to the revision. The walkthrough resolves the baseline and primary target. Independent mapping sets for alternatives are outside this slice.

## Relation rules

| Source | Relation | Target and cardinality per source | Evidence |
| --- | --- | --- | --- |
| Team or business unit | OWNS | Any managed record, zero or one owner per record | metadata.owner |
| Platform | INCLUDES | One or more applications | includes |
| Blueprint | SPECIALIZES | At most one compatible Blueprint, no cycles | specializes |
| Blueprint | INCLUDES | Core or Product revisions, one or more after inheritance | includes |
| Core | IMPLEMENTS | One Product | implements |
| Application, Subsystem, Core, Product | PROVIDES | Capabilities, business for applications and subsystems, technical for Cores and Products | provides |
| Application | COMPRISES | One or more Subsystems | comprises |
| Subsystem, Subsystem Specification, Workflow | COMPRISES | One or more local Components, Component Specifications, or Steps respectively | components or steps with position |
| Application, Workflow Step | REQUIRES | Zero or more capabilities | requires |
| Component Specification | REQUIRES | One concrete Blueprint revision | requires |
| Architecture Snapshot | SPECIFIES | One or more matching Applications, Platforms or Shared Resources for the unified model | specifies |
| Architecture Snapshot | INCLUDES | Exact Subsystem or Component Specifications, Workflows, Shared Resources or compatible child snapshots | includes |
| Subsystem or Component Specification | SPECIFIES | One matching logical Subsystem or Component | specifies |
| Architecture Contract | INCLUDES | One pin per local role entry | baseline, optional intermediate stages, target and then options. Historical baseline-only records are supported |
| Information Object | INCLUDES | Zero or more Information Objects | includes |
| Component | PERFORMS | Workflow Steps with exactly one performer each | step.performer, projected in reverse |
| Workflow Step | TRANSITIONS_TO | Zero or more local steps | transitions with optional condition |
| Workflow Step or logical Component | PRODUCES or CONSUMES | Zero or more Information Objects | step declaration or scoped direct exchange |
| Technical Component or Information Object | BINDS_TO | Zero or more local technical endpoints or platform resources | bindings with scope, input/output or topic, value and consumer group where applicable |
| Technical Component or Shared Resource | CONNECTS_TO | Zero or more selected technical endpoints or resources | connectivity with protocol and scope |
| Record | DERIVED_FROM | At most one same-kind predecessor | provenance.derivedFrom |
| Record | REVISION_OF | One derived identity | kind and ID |

Logical exchanges roll up to the performer, subsystem, application and platform at read time. The graph keeps the step assertions and scoped direct declarations. The compatibility view groups evidence per direction and object. The record view exposes each origin. A platform binding belongs to its exact platform snapshot even when the pinned application and resource stay the same.

## HTTP

`GET /api/entities` accepts optional `kind`, `status` and `q`. Use `/api/entities/{kind}/{id}/{version}` as the base for one record. The base and `/specification` support `?format=yaml`. Other reads return JSON.

| Method | Suffix | Response or request |
| --- | --- | --- |
| GET | /effective | Merged specification, YAML and origins. Configuration overrides must be allowed by the parent. Inherited outputs and implementation pins are combined. |
| GET | /relationships | Incoming, outgoing, embedded and scoped facts. Optional scope selects a snapshot key while keeping unscoped facts. |
| GET | /impact | Reverse consumer paths |
| GET | /eligibility | Approval status, findings, evidence and supporting paths |
| POST | /validate | Send expected and yaml to preview effective values without persistence |
| PUT | /specification | Same payload as validation, drafts only |
| PATCH | /metadata | Send expected and metadata with purpose, description, guidance, stable owner or Technical Capability classification |
| PUT | /current | Send expected and previous (the prior current version or an empty string) to select a published revision |
| POST | /reviews | Send expected with the [evidence fields](GOVERNANCE.md) |

Read `audit.sequence` into the numeric `expected` field. Successful writes return the full record with an incremented sequence. Stale writes return 409. Invalid candidates return 400. The compatibility review endpoint checks the version and existing review count. The Banking form sends its original group as `expectedGroup` to detect concurrent edits.

Restart the API with `docker compose restart api` to rebuild the projection on the next health read. PostgreSQL remains authoritative. Graph replacement runs in a transaction and failed rebuilds retry on the next graph read. The single-process API serializes changes, which is appropriate for the synthetic catalog. No legacy data is migrated.

## Data Explorer queries

`POST /api/data-explorer/search` reads the record catalog and graph. This example starts at Networking Cores and follows their direct implementation links.

```json
{
  "scope": {"type": "catalog"},
  "entities": {"kinds": ["Core"], "capability": "Networking"},
  "trace": {
    "steps": [
      {"direction": "out", "relationship": "IMPLEMENTS", "kind": "Product"}
    ],
    "allowNonMatchingIntermediates": true,
    "requirePath": false
  }
}
```

Each `hasRelationship` condition checks a direct edge on the candidate revision. Traces retain the original matches unless `requirePath` is enabled. Graph display filters operate locally. Use `scope.type` of `platform` with `pins` such as `{"ecommerce":"p5","banking":"p3"}`, or `contract` with a revision key in `contract` and optional `states`. Each scoped path must exist within one snapshot boundary.

Read `matches` as revision keys, `paths` as arrays of indices into `edges`, and `pathScopes` as evidence by path index. Check `truncated` before interpreting totals. Limits include a 64 KiB request, 16 direct conditions, six trace steps and 1,000 returned paths.

`GET /api/data-explorer/schema` serializes the [relationship registry](api/explorer/data_schema.go) used by projection validation and search. Rules define endpoint kinds, verb, cardinality, field and explanatory condition. Counts apply to the source except for OWNS and PERFORMS, which constrain the target. Projection code also checks record-specific constraints such as valid pins and local step references. Descriptive property types are maintained separately. Observed counts come from the scoped result, including embedded-to-embedded edges in the unfiltered Schema.

Default matches are stored revisions. Explicit `entities.kinds` or `entities.key` can also match Component, ComponentSpecification, WorkflowStep and Identity. Embedded nodes inherit the parent revision's metadata. Identities have no version or approval. For scoped queries, `edgeScopes[i]` lists the boundaries supporting `edges[i]`. Neighborhood traversal runs independently within each boundary before combining results.


## Current selection and capabilities

Versions use major.minor.patch. At most one published revision per kind and ID is current for desired production. The History action verifies the target audit sequence and prior selection in one transaction. Support status and contract roles remain independent. Team and Business Unit owner references use Kind/id. Architectural dependencies stay pinned, including direct Product selections. Terraform module versions have their own lifecycle.

Technical Capability metadata defines the stream and bucket from [streams.json](api/explorer/streams.json). Each Core explicitly declares exposed capabilities. Its Product declares vendor functionality independently. Auto Scaling Core omits predictive scaling even though its Product lists it. A Blueprint inherits composition from its pinned parent and collects capabilities from the selected implementations, retaining origins. Load balancer Core appears under both Networking and Security.
