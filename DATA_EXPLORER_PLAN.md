# Unified Data Explorer implementation plan

Status — Catalog-wide search, validation-backed relationship rules and scoped neighborhoods delivered. See the [Networking](web/data-check.cjs) and [catalog](web/catalog-check.cjs) browser journeys and [captures](design/reviews/data/README.md) for verified behavior. The remaining design details below are acceptance targets.

## 1. Workspace

Move Records from Quick Access into **Explore → Data Explorer**. Keep the platform shortcuts. Open on Records with the entire catalog, all revisions and all lifecycle statuses. Preserve existing record links, editing, governance actions and architecture routes.

Use a shared header with search, scope, a collapsible Filters drawer and removable chips above Records, Graph and Schema. Give the drawer two sections, **Entities** and **Has relationship**. Put **Trace paths** and **Display** on the graph toolbar. Show a plain-language summary for each active condition.

Selecting Networking from search suggestions sets the Core · POSING stream and Networking capability together. A plain text search remains text until the user picks a suggestion. Clearing a parent stream clears an incompatible capability. Keep filters, selection and scroll or canvas position on perspective changes. Restore state on Back and refresh. Copy links with the query, exact scope, perspective, selection and graph settings. Keep camera position and scroll in history state.

## 2. Networking walkthrough and test oracle

Use the entire catalog, all statuses, all revisions, authored relationships, and hidden identity and lineage layers. Count distinct record revisions. Count graph context separately before visual grouping.

| Action | Record matches | Expected evidence |
|---|---:|---|
| Select Networking | 6 | Load balancer, HTTPS listener and Target group, each with its Core at v1.0.0 |
| Graph → Matches only | 6 | Three Service → Core INCLUDES edges |
| Graph → Matches + neighbors, one hop, both directions | 6 | Ten additional nodes and 30 edges touching matches. Do not add edges solely between contextual nodes |
| Restrict display to IMPLEMENTS | 6 | Three Core → Elastic Load Balancing edges. Keep isolated matching Services visible |
| Clear the display restriction. Add Has relationship → outgoing IMPLEMENTS → Product | 3 | Only the Cores directly implement a Product |
| Also require Kind = Service | 0 | Explain the direct condition and offer Trace paths, preserving the prior search in browser history |
| Replace the direct condition with an outgoing two-step path through Core to Elastic Load Balancing | 3 | Three matching Services, three contextual Cores, one contextual Product, six edges |
| Select Load balancer Core on that path | 3 | Mark it Outside current results. Show its exact Service source and implementation. Return to Records without adding a fourth row |
| Switch to Schema | 3 | Highlight Service as the matching type, Core and Product as context. Show three observed links at each step, zero direct Service → Product implementations |

The ten one-hop neighbors are five Blueprint revisions (Public API, Public Web and three Private API revisions), one Product, three Capability records and Platform Engineering. The 30 edges comprise 15 Blueprint inclusions, three Service inclusions, three implementations, three capability provisions and six ownership edges. The shared Product counts once. These fixture assertions belong in tests, never in UI code.

## 3. Matching and traversal rules

1. **Scope** establishes the allowed revisions, embedded nodes and relationship occurrences. Apply it before searching or traversing.
2. **Entity filters** choose candidate revisions. Combine values within one field with OR and fields with AND. Support kind, owner, lifecycle, stream, capability, version, approval and eligibility. Match stream and capability on the same Service source when a Core has several. Restrict inherited classifications to eligible sources in scope. Keep classification distinct from PROVIDES.
3. **Has relationship** refines a candidate with an existence test. Each condition specifies incoming or outgoing, relationship type, optional opposite kind or exact revision, and optional property predicates. All predicates in one condition must match the same edge occurrence. Combine separate conditions with AND. A candidate counts once regardless of evidence count. The opposite endpoint need not pass candidate filters.
4. **Trace paths** expands from matches. Default to showing context only. An explicit **Keep only matches with a path** option adds the path as a persistent result condition visible on all perspectives. A path condition always tests the original candidate, never substitutes the reached endpoint. Clearing the trace removes any associated condition explicitly. Use direction, permitted edge types, hop limit, and destination kind or revision. Support ordered steps for exact traces. Allow non-matching intermediates by default and offer Matches only for intermediates. Evaluate the destination independently.
5. **Display** affects the canvas only. Edge visibility, layout, grouping, focus and manual expansion do not change search membership. Report hidden evidence when a layer hides part of a path. Never invent a direct link across an intermediate node. Preserve isolated matches and separate visible totals from matching totals.

Example request for the Services-only trace. The optional path condition is off.

```json
{
  "scope": {"type": "catalog"},
  "text": "",
  "entities": {"kinds": ["Service"], "stream": "Core · POSING", "capability": "Networking"},
  "hasRelationship": [],
  "trace": {
    "steps": [
      {"direction": "out", "relationship": "INCLUDES", "kind": "Core"},
      {"direction": "out", "relationship": "IMPLEMENTS", "key": "Product/elastic-load-balancing/1.0.0"}
    ],
    "allowNonMatchingIntermediates": true,
    "requirePath": false
  }
}
```

Use a second trace to test when requiring a path actually narrows results. From all six Networking matches follow incoming INCLUDES from Blueprint revisions, then incoming REQUIRES from Component Specifications. Only the three Services qualify. In Ecommerce P5 verify that the paths through Private API v1.1.0 reach Orders API and those through v1.0.0 reach Billing API. Restrict the intermediate Blueprint to Private API for that assertion.

## 4. Version and scope rules

- Entire catalog includes previous definitions, alternatives and drafts. A platform scope permits one independent pin per selected platform. Contract scope takes one contract revision and any subset of its states. Initialize scope from architecture deep links without writing back to Enterprise Explorer session pins.
- Build each snapshot's reachable definitions from pinned membership, embedded specifications and dependencies. Resolve shared resources and relationship properties in the owning snapshot. Apply reverse traversal only within the allowed revision set. A shared node cannot connect incompatible states into a false path. Carry the supporting platform and application snapshot chain with each path, and combine results only after each scope has been evaluated.
- Apply version and lifecycle filters to candidates after scope resolution. Latest means latest within scope for that identity, using kind-appropriate revision ordering. Never substitute another revision for a pinned dependency.
- Default to adaptive groups. Expand when relevant revisions differ. Offer Logical and Revisions. Hide REVISION_OF and DERIVED_FROM by default. Keep individual occurrence properties, source record and field path available under collapsed relationships. Historical consumers appear in a separately labeled, collapsed inspector section.
- Verify Private API counts of three in the catalog, one in Ecommerce P3, two in Ecommerce P5, two in Ecommerce P3 plus Banking P3 and three in Ecommerce P5 plus Banking P3. Orders contract r3 reuses Application Specification r2 across S2–S4. Retain all supporting paths.
- Banking P3 and P4 pin the same Settlement Worker and Shared MSK. Test consumerGroup on BINDS_TO and protocol on CONNECTS_TO. Never combine the two properties into a fictitious occurrence or let settlement-v2 satisfy a P3 filter.

## 5. Delivery sequence

| Phase | Implementation | Exit check |
|---|---|---|
| 1. Query foundation | Add typed Go and TypeScript query models, validated read-only POST /api/data-explorer/search, deterministic sorting, URL encoding and a shared results model. Reuse catalog loading, Core classification resolution and Memgraph edge reads. | API returns six Networking revisions with classification provenance. Existing record URLs still work. |
| 2. Records and scope | Add the navigation entry and shared header. Reuse EntityDesk detail views. Implement chips, contextual facet counts, scope controls, version rules and record inspector. | Search, scope, selection, edit return, refresh and Back preserve the intended state. Verify the Private API matrix. |
| 3. Relationships and graph | Build incoming and outgoing indexes per scope. Add direct predicates, bounded traversal, ordered traces, evidence and progressive expansion. Render matches, context and selection distinctly with AWS icons. Start with hierarchical layout, then add network and layered layouts. | Pass every Networking row above, including the zero-result case, and test cycle handling, hidden edges and shared endpoints. |
| 4. Schema | Expose declared kinds, field sources, allowed endpoints, cardinalities and conditional rules from the Go validator. Aggregate observations from the same scoped result and evidence. Provide relevant and full schema views. | Display the Service implementation alternatives accurately. Show stored and inherited classifications separately. Display observed counts independently of graph layout and manual expansion. |
| 5. Integration and refinement | Add deep links in both directions, accessible node and edge toggles, graph fit and keyboard controls. Review Records, Graph and Schema at desktop, tablet and mobile widths. Document the routes and screenshots. | Run focused Go and Playwright checks, the responsive route matrix and isolated projection rebuild parity. Verify no writes from search or traversal. |

Keep PostgreSQL authoritative for metadata and governance. Use the existing Memgraph projection for structural evidence. Do not copy metadata into graph nodes. Keep embedded nodes individually selectable with a link to their owning revision. Report them separately from stored record totals. Preserve source evidence for derived exchanges. Distinguish a graph read failure from an empty result.

Default to one hop in both directions. Bound interactive expansion and path length server-side. Deduplicate by exact revision and relationship occurrence, detect cycles per path and return explicit truncation indicators. Never infer a negative path result from an incomplete traversal. Keep matches independent of result pagination. Use the same selection toggle as Enterprise Explorer. Preserve a contextual selection in the inspector without changing the filters, and offer an explicit action to start a new search from it.

The first usable slice is the Networking search across all three perspectives with the two-step implementation trace. Saved views, export and a free-form query editor can follow after the shared filter behavior is verified.
