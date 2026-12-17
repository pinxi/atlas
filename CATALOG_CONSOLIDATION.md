# Atlas implementation plan — catalog and architecture consolidation

**Status** Implemented in the prototype. The fresh catalog contains 15 managed kinds, 21 Architecture Snapshot revisions and 11 Architecture Contract revisions. Use [Orders](ARCHITECTURE_CONTRACTS.md) to trace the pins and [Records](RECORDS.md) for the API. Diagram compatibility keys remain in the Explorer response. They have no separate record or graph identity.

**Verification** The integrated build passed `just test`, `just e2e` (653 routes at each of three widths) and `just test-blueprints`. The final diagram shortcut correction also passed the focused compatibility projection test, static checks and live Orders agreement checks. New development volumes use catalogdata and cataloggraph. The old atlasdata and atlasgraph volumes retain prior edits. Reverting requires the prior application build with its original volume configuration.

## 1. Decisions and boundaries

| Authoritative source | Responsibility |
|---|---|
| Capability | Business or Technical classification. Technical records carry stream and bucket from `streams.json`. |
| Product | Explicit `provides` lists vendor functionality known to the catalog. |
| Core revision | Explicit `provides` lists functionality exposed by that implementation. `implements` identifies one Product. Certification remains separate. |
| Blueprint revision | Directly includes Core revisions or direct Products. Inherits composition from its pinned parent through `specializes`. |
| Subsystem Specification | Embeds Component Specifications with stable local IDs, logical component references, configuration and one concrete Blueprint pin each. |
| Architecture Snapshot | Specifies exact logical subjects, optionally narrows the boundary, and pins implementations, workflows, nested snapshots and scoped relationships. |
| Architecture Contract | Includes snapshots with local IDs and role properties. Owns the agreement terms and external evidence references. |

Remove Service, Application Snapshot and Platform Snapshot as independent kinds and Architecture State as an embedded node. Keep Component, Component Specification and Workflow Step as embedded nodes. Keep all 16 relationship verbs. Preserve approvals, evidence, certifications and exceptions as record JSON. Keep execution, external coordination, deployed-state reconciliation and non-production environments outside Atlas.

### Capability resolution rules

1. Read Product and Core declarations separately. Never traverse `IMPLEMENTS` to infer a Core's `PROVIDES`. Reject duplicate, missing and wrong-kind references. A Core-only capability produces an advisory finding with both references. A Product-only capability is valid. Missing declarations mean unknown support.
2. Resolve the effective Blueprint composition first. For each Core use only its declared capabilities. For a directly included Product use its own declarations. Deduplicate results by capability while retaining every source, parent Blueprint and implementation revision. Keep derived results out of authored YAML.
3. Derive technical classifications from all exposed capabilities. A Core providing Load Balancing and TLS Termination appears under Networking and Security. Count it once in unfiltered results. Preserve business classifications separately.
4. Treat supported, configured and externally verified outcomes separately. A reader binding is configuration evidence. It cannot satisfy a measured replication-lag criterion. Never infer an approval or a test result from a capability.
5. Stable Product edits must not silently change historical direct-Product selections. Keep an immutable resolved reference to the Product declaration used by that selection at publication. Use current Product metadata for discovery. Show the distinction when they diverge.

### Prototype defaults

- Start with a flat Capability catalog. Retain exact Capability revision pins initially, including for Business Capabilities. Do not introduce a hierarchy, primary capability flag or automatic enablement rules in the first release.
- Use stable Team, Business Unit and Product references for discovery and ownership. Retain audited storage revisions. Use numeric `major.minor.patch` for architectural revisions, with change semantics documented per kind. Keep vendor, engine and Terraform module versions separate. Defer ranges and floating published dependencies.
- Resolve the S1 coverage conflict by checking when Storage was introduced. If absent from the original logical architecture, seed Orders 1.0.0 with three subsystems and Orders 1.1.0 with Storage added. Otherwise supply the missing implementation or explicitly declare a partial boundary. Never silently infer complete coverage.

## 2. Delivery sequence

### M1 — Prove explicit capability declarations

Start with the existing JSONB envelope and version keys. The base fixture in `api/explorer/atlas.json` contains 19 Service records, 19 Blueprint revisions, 14 Cores, 15 Products and 20 Capabilities. The Cores already have explicit `provides` arrays. Reuse them after reviewing the meaning of each entry.

- In `api/explorer/data_schema.go`, `projection.go`, `classification.go` and `model.go`, make Product and Core independent sources of technical `PROVIDES`. Update Schema, YAML validation and graph projection together. Permit existing unclassified Products during the conversion and surface missing data.
- Curate three synthetic fixtures. Auto Scaling exposes a subset of the Product. Load Balancing spans two buckets. Oracle and Aurora share Relational Database, while the Aurora Core omits a vendor capability. Explicitly label these as example implementation choices.
- Extend effective and eligibility responses with source references and advisory differences. Keep the original Service navigation operational until M2. Add a small capability section to Product and Core record overviews with reverse navigation.
- **Exit test** Add a Product-only capability. Verify the existing Core YAML, digest, approvals, effective capabilities and Orders Core path remain unchanged. Publish a separate example Core revision exposing the capability and prove the previous revision is still isolated. Verify an extension beyond the Product is advisory.

### M2 — Move composition to Blueprints and retire Service

- Inventory every Service reference in the fixtures and map it to a pinned Core or a direct Product. Preserve the exact selected implementation, AWS icon, specialization origin and configuration. Reject ambiguous selections. Keep listeners and target groups separate only where independently certified modules exist.
- Start with Compute → Auto Scaling Core and Private API → Load Balancer Core. Prove Oracle as the direct-Product path. Apply the same conversion to all 19 Blueprint revisions. Validate abstract selection, inheritance cycles, fixed values and overrides.
- Update `compat.go`, `data_search.go`, `graph.go`, governance traversal and the Explorer models. Remove Service rules, storage seeds, inherited Service classification and positional references together. Preserve current diagram navigation using a small legacy URL mapping. Never choose an arbitrary implementation for an ambiguous old link.
- Replace Services with Technical Capabilities and add Products. Business and Technical Capabilities are filtered views of one kind. Blueprint Composition distinguishes included Cores, direct Products and available functionality. Preserve AWS icons, breadcrumbs, inspector selection toggles, history and mobile navigation.
- **Exit test** Search Networking → Load Balancing in Records, Graph and Schema. Trace the ALB Core through Private API to Orders. Reverse the path and verify explicit versus derived evidence. A change to Product metadata must not trigger a new Blueprint revision. An expired Core certification must remain visible through the new shorter path.

### M3 — Normalize identity and revision selection

- Keep `(kind,id,version)` unique in PostgreSQL. Distinguish stable references from exact pins with typed field rules. Keep derived identity nodes and `REVISION_OF` separate from explicit `DERIVED_FROM` lineage. Sort versions numerically. Keep embedded IDs scoped to the parent revision.
- Create a checked reference map for the synthetic dataset. Rewrite references in records, fragments, scope keys, route aliases, walkthroughs and fixtures together. Preserve readable S1–S5 and P2–P4 labels as aliases. Never derive lineage or state role from version order.
- Separate publication, desired production selection, support and approval. Enforce at most one current published revision per stable identity transactionally. Audit changes and reject stale writes. A new current revision never repins a published consumer. Keep agreement-local role independent from production selection.
- **Exit test** Adopt a new Auto Scaling Core through a new Compute → Private API → Orders specification → snapshot chain. Change the contract only when the agreement changes. Confirm Billing and earlier Orders revisions resolve identically. Test current selection conflicts, old links and independent branches.

### M4 — Consolidate snapshots

- Replace the complete-snapshot wrappers produced by `store.go` with native Architecture Snapshots. Move implementation pins, bindings, connectivity and exchanges to the owning snapshot. Preserve relationship properties and exact component fragments. A platform snapshot includes child Architecture Snapshots and shared resources.
- In `snapshot.go`, require exact `specifies`. Omitted boundary requires complete subject coverage. An explicit boundary requires exact partial coverage. Reject empty boundaries, cycles, duplicate implementations, conflicting child selections and parent overrides. External port references must not import an excluded implementation.
- Update activities, scoped graph search, compatibility diagrams and `ContractLinks.tsx` to traverse the unified model. Resolve application participation through the nested snapshot path. Retain one logical Order Ledger through Oracle and Aurora.
- **Exit test** Verify S1 coverage, S2 writer versus S3 reader, S4 and S5 branch isolation, the partial Orders database agreement, Ecommerce Orders plus Billing, and Commercial Banking P2–P4. Identical endpoints with different consumer groups must remain isolated.

### M5 — Flatten contract state and derive subjects

- Replace contract `states` and `specifies` with `includes` entries containing local `id`, snapshot `ref`, `role`, optional `sequence`, `decision` and description. Project a single direct `INCLUDES` edge per entry. Preserve local IDs in mapping references and Data Explorer scope. Convert the capacity proposal to an alternative with a proposed decision.
- Require one baseline and one primary target for complete agreements. Validate intermediate ordering and local reference uniqueness. Preserve baseline-only historical definitions. Permit objective-only drafts. Keep alternatives outside the ordered path.
- Derive direct subjects by role from the selected snapshots. Distinguish nested participants from entities changed by mappings. Allow logical version and participant changes with explicit transition coverage. Keep scope limited to objective, capabilities and exclusions.
- Update `agreement.go`, `data_search.go`, Schema, contract directory, Overview, Traceability, Blueprints, reverse Contracts tabs and scoped graph links. Remove all dependency on state nodes. Do not duplicate subject edges.
- **Exit test** Trace Orders S3 versus S5 to Private API 1.0.0 versus 1.1.0 and back. Verify Billing retains 1.0.0. Confirm an independent partial agreement excludes the Orders API. Check one cross-application transition and one baseline reused as another contract's target.

## 3. Verification and cutover

For each milestone ship the record, API, projection, UI, fixtures, tests and documentation together. Update `RECORDS.md`, `ARCHITECTURE_CONTRACTS.md` and the walkthrough only when the corresponding behavior ships. Capture changed journeys at 1440, 1024 and 390 pixels. Verify Back, refresh, filters, deep links and inspector selection.

Use an isolated Compose project with fresh PostgreSQL and Memgraph volumes for the new synthetic dataset. Preserve existing development volumes and edited records. Avoid a production migration or destructive in-place reseed. Do not transfer historical sign-offs to a changed specification digest. Compare graph nodes, scoped edges, evidence, impact and eligibility before and after a deterministic rebuild. Switch the prototype only after parity checks pass. Keep the previous stack available for rollback.

Run focused Go and browser tests at each milestone. Before integrated cutover run `just test`, `just e2e` and `just test-blueprints`. Include the existing diagram, data catalog, workflow, agreement and responsive navigation checks. Update assertions to the new identities and paths while preserving coverage of the original journeys.
