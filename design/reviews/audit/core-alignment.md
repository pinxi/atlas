# Atlas core model review

17 December 2026 · Commercial Banking and Ecommerce · Local prototype

The [three-phase implementation plan](core-alignment-plan.md) maps these findings to changes and acceptance checks.

**Keep the eight managed kinds.** The biggest gap is that different screens answer the same architectural question from different data. Fix the points where the answers diverge before adding perspectives or relationship types.

## What each layer should answer

| Layer | Question | Source of truth |
|---|---|---|
| Platform and Application | Who participates and what are they responsible for? | Application pins, business capabilities, embedded components and optional subsystems |
| Workflow and Information Object | Who does the work and what do they exchange? | Steps, performers, transitions, direct exchanges, logical information responsibilities |
| Product and Blueprint | What does the technology support and which pattern do we offer? | Product characteristics and capabilities, Blueprint composition, interfaces, constraints and defaults |
| Contract | What changes, what stays, and how will we know the change succeeded? | Scope, baseline, selected states, realizations, bindings, representations and acceptance conditions |

One **Capability** kind supports both business and technical classifications. A **Realization** is the selected implementation inside a Contract state. A consumer group belongs to a binding, partitions belong to the topic representation and an external service ID identifies the shared deployment. Keep these distinctions.

## Fix first

### 1. Use the same connectivity facts for every view

In [Operations Portal P2](http://localhost:18081/#entities/Applications/operations/p2/api/architecture?hide=Technology), Connectivity shows Staff Console → Customer Lookup as “Connects to”. The [S1 state](http://localhost:18081/api/entities/Contract/operations/1.0.0/states/S1/effective) has an API binding and zero connections. The diagram promotes a binding to a network claim.

The inverse happens in Banking. [P2](http://localhost:18081/api/entities/Contract/banking/1.0.0/states/p2/effective) resolves eight connections. Its [production preview](http://localhost:18081/api/entities/Contract/banking/1.0.0/production?state=p2) contains five Banking connections after excluding existing Orders pins. It drops both Transaction Ledger connections and the Settlement Ledger connection. The two MSK connections lose port 9098. The platform diagram prints that port as a constant.

**Smallest fix.** Pass resolved bindings and connections separately through the existing adapter. Resolve production links after combining the selected responsibilities, including partial overlays. Use the returned properties for labels. Show “Binding only” when a network path is unknown. Keep managed replication exclusively in Bindings.

Check [compat.go](../../../api/explorer/compat.go#L259), [production.go](../../../api/explorer/production.go#L59), [Maps.tsx](../../../web/src/enterprise/Maps.tsx#L830) and [BankingPreview.tsx](../../../web/src/enterprise/BankingPreview.tsx#L433). Compare endpoint pairs and properties across API, graph, preview and screen.

### 2. Give every difference one source

In [Banking P2 → P3](http://localhost:18081/#entities/Contracts/banking/1.0.0/Architecture/Difference/p3/from:p2/changes), the four groups account for **23 of 24** differences. The new recovery API → recovery writer connection appears in Review changes and has no group. The API groups composed declarations while the UI counts effective values. Seventeen of the 24 are configuration fields, including defaults.

In [Impact](http://localhost:18081/#entities/Contracts/banking/1.0.0/Impact/Definition/p3/from:p2), Transaction API · Recovery is “Incorporated” under All changes and “Platform change” under Recovery implementations. Both recovery realizations originate in Banking P3. Transaction Processing S3 supplies the primary ledger change. Application membership and change ownership answer different questions.

**Smallest fix.** Compare effective states by stable responsibility. Use the existing origin pins for ownership. Group the derived connection with its binding and put inherited defaults behind the implementation detail. Keep the four decisions visible. Verify every difference belongs to a decision exactly once and filtering never changes its author.

For recovery alone, Impact also marks Event Publisher directly affected through Transaction Record. Its reader still points to the primary ledger. Show a potential dependency unless a changed binding or an explicit failover path supports direct exposure.

Check [Roadmap](../../../api/explorer/roadmap.go#L133), [group matching](../../../web/src/enterprise/banking-scenarios.ts#L90), [Impact attribution](../../../web/src/enterprise/impact-groups.ts#L117) and [propagation](../../../web/src/enterprise/plan-impact.ts#L194).

### 3. Include direct information exchanges in change review

[Ecommerce P3](http://localhost:18081/api/entities/Contract/ecommerce/1.0.0/states/p3/effective) adds Billing API → CONSUMES → Order Created. The graph records it. The [comparison](http://localhost:18081/api/entities/Contract/ecommerce/1.0.0/compare?from=p2&to=p3) omits it. Other changes make the integration visible today. A change to this exchange alone could disappear. The scoped Application relationship response contains the edge while the Contract response misses it.

**Smallest fix.** Compare direct exchanges by performer, verb and exact object pin. Include facts owned by the requested Contract state even when both endpoints live elsewhere. Preserve evidence if a workflow takes over an existing direct exchange, as Reporting does in Orders S3. Test an exchange-only change with unchanged Blueprints and network paths.

Check [comparison](../../../api/explorer/production_compare.go#L41), [UI differences](../../../web/src/enterprise/contract-delta.ts#L330) and [scoped facts](../../../api/explorer/graph.go#L65).

### 4. Preserve the selection from page to evidence

| Reproduced behavior | Minimal correction |
|---|---|
| [Orders P1 Roadmap](http://localhost:18081/#entities/Applications/orders/p1/api/roadmap) → Open contract requests S1 but displays production S2 → S3. Open agreement opens Architecture. | Honor S1 as the source. If opening a comparison, label the actual pair. Link Agreement explicitly. |
| [Banking P2](http://localhost:18081/#entities/Platforms/banking/p2/architecture) → Transaction Processing or Transaction Completed → Record opens Platform. | Resolve the selected revision first. For embedded nodes, identify the owning record and local path. |
| Data Explorer labels state inclusion as workflows, lineage as applications and scoped exchanges as `specification.exchanges`. | Use target kind and actual source fields `includes`, `basedOn` and `direct`. Show derivation evidence for inferred connections. |

Check [Contract selection](../../../web/src/enterprise/contract-pair.ts#L149), [Application links](../../../web/src/enterprise/application-roadmap.ts#L74), [Inspector](../../../web/src/enterprise/Explorer.tsx#L345) and [Data Explorer](../../../web/src/enterprise/DataInspector.tsx#L10).

## Clarify the records

**Make transition Contracts explain the decision.** Of six non-archived, non-superseded transition revisions, only the two Orders revisions have structured scope. Banking, Transaction Processing, Ecommerce and the topic draft have states without objectives or acceptance criteria. [Agreement validation](../../../api/explorer/agreement.go#L240) takes a separate path when scope is absent. Keep baseline registrations light. Start each transition with one objective, affected capability, exclusions where relevant and one measurable outcome. For the partition proposal, verify 12 → 24 partitions, the same topic and consumer group, and successful publishing and consumption. Leave assessment execution and sign-off outside Atlas.

**Keep technology choices out of logical roles.** Use “Accept transactions” and “Publish committed transactions” in the [Application](../../../api/explorer/atlas.json#L3798). Pin Apigee, MSK and the transaction proxy in the Contract. Name the private listener pattern “Gateway-backed API”. Give Transaction Record the same explicit logical ledger responsibility as Order Record. Keep primary and recovery representations in the Contract.

**Check capability evidence.** A validation-only request accepted Regional HA implementing Auto Scaling through the Aurora cluster. [Validation](../../../api/explorer/projection.go#L348) checks the contribution ID. Check its declared support too. Flag unknown coverage separately from a contradiction. No seeded direct Product contribution failed this check.

**Clarify the declined-payment branch.** [Place Order v2](../../../api/explorer/atlas.json#L8289) emits Payment Decision on approval and decline. Only Persist order consumes it. If Orders owns the decision, consume it once before branching. An invalid order can still be rejected without invoking Billing.

**Separate history from operational choices.** The [superseded partial Orders revision](http://localhost:18081/api/entities/Contract/orders-data-modernization/0.9.0/production?state=target) returns no promotion issues. The [concurrency test](../../../api/explorer/production_test.go#L106) depends on promoting it. Keep the historical preview, block new promotions from superseded revisions and exercise concurrent writes on an active fixture. Preserve existing production pins.

## Reduce duplication

- **Blueprint coverage.** The directory shows 20 of 23 revisions. The [adapter](../../../api/explorer/compat.go#L114) skips Shared MSK, Shared cache and Shared Apigee. Link those entries to their existing record pages. In [Regional HA with Recovery](http://localhost:18081/#entities/Blueprints/regional-ha-recovery/1.0.0/catalog/configuration), show inherited settings from Regional HA 1.1.2 using the returned origins. Replace the [Compute-specific attribution](../../../web/src/enterprise/Orders.tsx#L1124) and [Orders shortcut](../../../web/src/enterprise/Orders.tsx#L990) with the selected parent and actual consumers.
- **Navigation.** Keep Roadmap for composition and transitions, Architecture for the two selected states, Impact for affected parties and Agreement for scope and outcomes. Use “Catalog current”, “Selected state” and “Desired production” consistently. At 390 px the Banking Impact graph starts about 645 px down. Keep the scenario and change groups visible and put secondary filters behind one Filters control.
- **Requests.** A fresh Banking Contract load issued ten API requests and decoded 1.34 MB locally. The same 389 KB entity list loaded twice. Reuse [startup data](../../../web/src/enterprise/start.ts#L10) in [record detail](../../../web/src/enterprise/Entity.tsx#L200), refresh after edits and fetch YAML on demand. No new cache service is needed.
- **Identity.** [Platform composition](../../../web/src/enterprise/ContractComposition.tsx#L40) assumes Contract IDs equal Application IDs. Resolve the included state's application pins, as the Application Roadmap already does. Test one differently named Contract before adding more examples.

## Verification

The current checkout passed `just test`, `just e2e` and `just test-blueprints`. The responsive sweep covered 658 routes at each of 1440, 1024 and 390 px. The persistence check verified 114 records, 518 graph nodes and 1,824 edges after restart. The seven platform journeys passed. These checks establish that the exercised routes and operations work. They do not assert every cross-view claim above.

Additional checks used local Chromium, read-only API queries, a non-saving validation request and source inspection. Database writes ran only in disposable test projects. The prototype models intended architecture. No deployed infrastructure, actual recovery behavior or external approvals were assessed.
