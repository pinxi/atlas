# From the business need to the selected architecture

Atlas describes desired production. A line on a diagram is a catalog claim, with its source available in the inspector. It cannot establish observed network reachability.

## Walkthrough

1. Open [Orders functions](http://localhost:18081/#entities/Applications/orders/current/api/functions). Order Management groups the business operations. In Relationships, the contributing Components and operations explain how the Application performs that Function.
2. Open [Order Record](http://localhost:18081/#entities/Information/order-record/information). Orders API produces and consumes the same Information. Order Ledger manages it and Reporting consumes it. One node has all four relationships. Follow the arrow from Order Record to Reporting. The inspector shows the stored direction, Reporting `CONSUMES` Order Record. A steward can manage Information without producing it.
3. Open [Orders bindings](http://localhost:18081/#entities/Applications/orders/current/api/bindings). The API and Reporting select one namespace. Order Ledger selects a separate schema on Enterprise Database. Follow each provider to its owning Platform or open the source Contract. On [Enterprise Compute](http://localhost:18081/#entities/Platforms/enterprise-compute/current/bindings), follow the same namespace back to its two workloads. The dedicated Risk cluster stays outside that shared provider.
4. Open [Orders connectivity](http://localhost:18081/#entities/Applications/orders/current/api/connectivity). The API reads and writes the ledger. Reporting reads it. Schema and namespace allocations carry no traffic claims.
5. Open [Orders Reporting Isolation](http://localhost:18081/#entities/Contracts/orders-reporting-isolation/1/Architecture). Choose Graph, then Bindings. The endpoints stay the same while the target adds Read Scaling. Compare Current and Target, then inspect the changed edge. The comparison keeps the shared database in context. Billing's independent schema belongs in the provider's own review. Use Impact for affected responsibilities and Technical exposure for compatible consumers.
6. Open [Compute consumers](http://localhost:18081/#entities/Blueprints/compute/1.0.0/consumers). Follow the adopted Contract through Transaction API to Private API and its abstract parent. Each Implementation label stands for the Contract's own selection. Follow Private API to Composition to inspect Products and Capabilities. A draft selection can appear here without becoming current.

## Cross-application checks

- [Commercial Banking](http://localhost:18081/#entities/Platforms/banking/current/information) connects Event Publisher through Transaction Completed to Settlement Worker. Both exchanges declare delivery via Transaction Stream. [Connectivity](http://localhost:18081/#entities/Platforms/banking/current/connectivity) shows publish and subscribe access to the stream. [Bindings](http://localhost:18081/#entities/Platforms/banking/current/bindings) shows Transaction API selecting Shared Apigee for ingress. Connectivity shows the reverse traffic direction, Shared Apigee → Transaction API. The requirement carries API Management. Its access mode supplies the arrow and its Contract supplies the evidence. Removing the mode leaves the dependency visible and traffic unspecified. Staff Console sends Customer Inquiry to Customer Lookup. Customer Lookup and Report Generator read Shared Cache.
- [Ecommerce](http://localhost:18081/#entities/Platforms/ecommerce/current/architecture) shows Orders sending Payment Request to Billing and receiving Payment Decision. Storefront submits orders and receives confirmation or rejection. A response does not introduce another invocation. Order Created is a separate event. Returns can consume it independently before joining Ecommerce.
- [Market Risk](http://localhost:18081/#entities/Platforms/risk/current/information) brings the market close file, portfolio positions, trade data and sales data into Market Snapshot. Monte Carlo Simulation reads the snapshot and positions, then writes Risk Profile. Risk API reads the stored profile. Trading and Sales invoke Risk API, while Market Snapshot calls their APIs for input. The consumers have no direct binding to the profile store. External participants show their owner. The high-memory and GPU alternatives remain in Contract review until adoption.
- [Workforce Administration](http://localhost:18081/#entities/Applications/workforce/current/intake/information) traces the employee roster through HR Import to Employee Change. Workforce API reads and writes Employee Record via Employee Directory and sends an Access Decision to Workforce Identity for provisioning. The four Information records retain their Restricted PII classification. The graph contains high-level information only.

## Review findings and corrections

| Finding | Behavior now |
| --- | --- |
| Paired rows repeated nodes and obscured branching and cycles | Shared, labelled, directed graphs with a list option on relationship perspectives |
| A connection could hide a binding with identical endpoints | Separate Bindings and Connectivity, each with its own scope and counts |
| Provider views stopped at allocations | Provider graphs include the workloads selecting a namespace or schema |
| Aggregate exchanges hid individual participants | Trace Component statements, including external participants, without repeating Application and Platform summaries |
| A later Component edit could change delivery attribution | Inferred access retains relationship-level origin. Provider allocations identify their selecting agreement |
| A Contract graph could silently omit a connector or show target evidence for the current state | The layout routes every displayed edge. State selection also controls the inspector |
| Blueprint consumer rows repeated the same Contract and pattern | One node per revision and separate labelled selections for its consumers |

## Coverage and decisions

The existing prototype journal advanced through four synthetic Contracts. They cover banking ingress and lookup, order and payment exchanges, market inputs and profile delivery, and workforce import and access. A fresh catalog starts with the same selections in the initial agreement. Earlier journal entries keep their original definitions and evidence. Draft alternatives stay separate.

All 25 Information records have a classification and at least one Component producer. All 31 logical Components have an Implementation. Each current logical dependency that resolves to a binding has an explicit or inferred access mode. Hosting, namespaces and schema allocations alone establish no traffic. The catalog retains the ability to show an unresolved future dependency.

Stable records without a separate specification display their identity and authored metadata in the existing definition views. The raw specification stays empty. The catalog contains no field schemas or example employee data.

### Decisions for architecture owners

- **Consumers outside the catalog.** Daily Report, Settlement Position, Invoice, Order Summary and Order Export end at their producers. Keep those boundaries unless an actual application consumes the output. Billing Ledger already manages Invoice.
- **Shared Cache.** Customer Lookup and Report Generator have read access. Who populates the cache, and does either consumer require a particular freshness guarantee?
- **Delivery.** Order Created and Employee Change have logical participants. Their transport is unassigned. Is either a shared delivery service that needs an explicit provider? The other file and snapshot exchanges also stay logical until a storage or delivery choice is material.
- **Markets.** Trading and Sales provide data and consume Risk Profile. Their business Function names, accountable owners and sensitivity designations for Trade Data and Sales Data need confirmation. Dataset describes the form of the information.
- **Pattern choices.** The synthetic selections use Public Web for Storefront, supported Private API 1.0.0 for Customer Lookup, Event-driven function for HR Import and Protected Storage for Risk Profiles. Confirm exposure for Storefront and the retention policy for Risk Profiles before treating them as production requirements.

## Validation

The read-only sweep of the updated development journal covered 1,401 directory, perspective and Roadmap states across 249 independent records, including 91 Blueprint revisions and 17 Contracts. It checks titles, active tabs, rendering, horizontal overflow, console errors and broken resources. A separate pass inspected 380 graph states for connector counts, endpoints, duplicate nodes, geometry and explained empty states. The responsive integration suite exercises fresh data at desktop, tablet and mobile widths. These checks establish catalog consistency and browser behavior. They cannot verify deployed network access or external controls.

Run `npm run test:screens` in the browser container against a running app. The API tests cover agreement attribution. The browser checks in `web/relationship-check.cjs` verify endpoint and connector identity, label geometry, direction, scope, selection, inspector definitions, navigation and state comparisons. `web/adoption-check.cjs` checks that adopting Reporting Isolation changes the current graph and its evidence.

[Banking architecture](screens/live-banking-architecture.png) · [Banking connectivity](screens/live-banking-connectivity.png) · [Ecommerce](screens/live-ecommerce-architecture.png) · [Orders bindings](screens/live-orders-bindings.png) · [Market Risk](screens/live-risk-connectivity.png) · [Workforce](screens/live-erp-information.png) · [Employee Change](screens/live-employee-definition.png) · [Compute consumers](screens/live-compute-consumers.png)
