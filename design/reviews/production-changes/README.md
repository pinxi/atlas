# Reviewing changes to desired production

Start at **Contracts → Orders Reporting Isolation**. Atlas compares the selected read path with current production. The API and Reporting share a Kubernetes namespace. Orders and Billing each hold a separate schema on Enterprise Database. Selecting read scaling for Reporting leaves those choices intact.

## Four delivery phases

1. **Binding adoption.** A change is identified by source and requirement. A provider cannot edit its consumer's binding. Save a draft, accept it and adopt the accepted version as three separate actions. The first save freezes the baseline. Acceptance alone leaves production untouched. Adoption checks the current sequence and merges only compatible changes. A new Contract can remove an override and restore ordinary read access. History preserves both agreements.
2. **Catalog and logical changes.** Platform, Application, Function, Information, Capability and Product have stable keys. Only Blueprint and Contract carry selected versions. A Component belongs to a Platform or Application. An Implementation belongs to a Contract. Both are addressable in Graph. Operations stay inside a Function. Order Archive adds a second management role to the same Order Record. Returns changes only Ecommerce membership. Search for Launch Template in Capabilities and switch among Records, Graph and Schema to see its Product and Blueprint references.
3. **Provider effects.** Impact identifies changed responsibilities, lost promises and evidence to reassess. Technical exposure enumerates affected selections including compatible tenants. Dependencies follows outgoing paths. A compatible database replacement triggers review of Reporting’s 60-second evidence once Reporting Isolation is adopted. A template change on Orders API does not. The prior reference remains in history. A confirmation matches one fingerprint of the assessed, current and proposed paths. Assessments are external and the examples are synthetic.
4. **Roadmap and navigation.** Choose an Application, Platform or Component. Direct, member and provider entries show why the agreement appears. The Map shows one supporting path for each entry. Open the agreement to inspect all affected consumers. Combined previews report conflicts without creating a parent Contract or writing to production. Alternatives are mutually exclusive. Open a selected Implementation’s Blueprint, then use Back to return to the review.

## Authoring guide

The smallest Reporting proposal can omit the requirement name because exactly one database need matches the ledger.

```yaml
specifies: [Application/orders#reporting]
baseline: {source: current}
target:
  bindings:
    - from: Application/orders#reporting
      to: Application/orders#ledger
      capabilities: [Capability/read-scaling]
```

- A Platform can change membership. Application internals require separate coverage. An Application covers its embedded Components except those listed in `scope.exclusions`. Address a Component with `Application/orders#archive` in `target.logical`. Omission preserves existing decisions. Use `target.remove` for explicit removals.
- For a local Implementation select one exact Blueprint. For an existing service select a logical provider. Keep allocation intent such as schema or namespace on that selection. Reusing a named allocation shares it. A named recovery Implementation explicitly specifies its subject and role. Changes to shared local infrastructure require coverage of all served responsibilities.
- `requires` records an enduring need. `produces` and `consumes` can identify a delivery Component with `via`. `manages` distinguishes stewardship from distribution. The resolver derives ordinary access, retains supporting evidence and checks that explicit selections preserve requirements. Use a requirement name when multiple matches are possible.
- To depend on a future selection, add `providerContract: Contract/enterprise-database-rds/1` to the consuming provider selection or binding. The proposal can be previewed with the supplying Contract. Adopt the supplying agreement first. This condition applies to the new selection. Later compatible provider changes follow normal impact review.
- Product support, Blueprint guarantees, logical promises and consumer needs are separate. Configuration enables conditional features. A Blueprint may require specific hosting or impose controls on providers, allocations or consumers. Unmet mandatory requirements block acceptance and adoption. Review and eligibility findings are advisory.
- A Contract revision can advance from an accepted or adopted agreement. Use **New from this** for an independent Contract or a later revision. New drafts start against current production and omit old evidence and confirmations. A corrective change always moves forward.

## Working examples and route mapping

| Previous entry | Production journey | Expected result |
| --- | --- | --- |
| Orders application snapshot | `#entities/Applications/orders/current/api/roadmap` | Combine Reporting Isolation with Orders Historical Archive. Compare the unchanged writer and independent Billing allocation. |
| Ecommerce platform | `#entities/Platforms/ecommerce/current/roadmap` | Inspect Returns onboarding separately from Orders changes and shared provider changes. |
| Market Risk plan | `#entities/Platforms/risk/current/roadmap` | Choose GPU or high memory against one bare metal benchmark. Only the GPU choice requires accelerator compatibility. |
| Commercial Banking P2 and P3 | `#entities/Platforms/banking/current/roadmap` | Compare recovery, partition increase, pattern upgrade and loss of subscription. The publish-only proposal blocks Settlement. |
| ERP workforce | `#data/graph?key=Application%2Fworkforce%23api` | Inspect Workforce API, Employee Directory and tenant isolation. |
| Workflows and business capabilities | `#data/records?kinds=Function` | Inspect operations and performers. |
| Information objects and technical capabilities | `#data/records?kinds=Information` and `#data/records?kinds=Capability` | Trace high-level exchanges and separately filter technical features. |

The original entity directories, architecture maps, Roadmaps, Contract perspectives, Blueprint diagrams and Data Explorer share the same PostgreSQL JSONB journal. Existing snapshot bookmarks open the corresponding current architecture. The old snapshot database stays offline and its edits are not imported.

## API and verification

`GET /api/explorer` supplies the shared catalog and graph. `GET /api/entities` returns its records. `GET /api/decisions` returns the current sequence, current selection, revision history and example proposals. `GET /api/decisions/{sequence}` replays the frozen comparison. Send `{sequence, baseline, contract}` to `POST /api/decisions/preview`, `save`, `accept` or `adopt`. A stale sequence returns 409. Invalid architecture can be reviewed in a draft and fails acceptance or adoption with 422. PostgreSQL retains the authoritative selection and evidence. Memgraph projects the current architecture under the AtlasDecision label. Historical views reconstruct earlier edges from the journal.

`GET /api/decisions/catalog` supplies searchable records, projected edges, facets and the same rules used to validate graph relationships. `GET /api/decisions/roadmap` takes a subject and repeated `include` parameters naming proposals to combine.

Run `just test`, `just test-blueprints` and `just e2e`. The latter two use isolated Compose projects. The focused browser command is `npm run test:decisions` inside the browser service. Only set `ISOLATED_RECORD_TEST=1` against an expendable test database. Use `CAPTURE_DECISIONS=1` to regenerate screenshots in `web/test-results`.

## Checking the unified views

The browser checks visit every Platform and Application perspective at desktop, tablet and phone widths. They exercise node selection, search, Data Explorer filters, navigation, Blueprint editing and Contract adoption. After adoption they verify that Ecommerce includes Returns, Reporting uses read scaling and Enterprise Messaging shows 24 partitions. The restart check verifies that the saved review survives and the graph can be rebuilt.

[Commercial Banking](screens/final-bank.png) · [Orders Roadmap](screens/final-orders.png) · [Private API](screens/final-private.png) · [Impact](screens/final-impact.png) · [Data Explorer](screens/final-data.png)
