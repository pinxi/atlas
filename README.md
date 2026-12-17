# Atlas Enterprise Explorer

Run `just up` with Docker Compose and just. Open [Explorer](http://localhost:18081) when using this workspace's PORT setting. Compose defaults to 8080 without a local override. Only nginx publishes a loopback port. This is a local development app with synthetic data and no authentication.

See the [design decisions and before-and-after screens](design/DESIGN_DECISIONS.md). Use **Find entity** or press **Command K** or **Ctrl K** to search across directories in the selected snapshots.

## Contract workbench

Start at [Contracts](http://localhost:18081/#records/Contract/) or use [Orders → Contracts](http://localhost:18081/#ecommerce/p2/orders/api/application/contracts). Select a component in the application diagram and follow **Linked contracts** to narrow the results. A dependency can participate without transferring its hosting to the agreement.

[Orders Architecture](http://localhost:18081/#records/Contract/orders/1.1.0) opens a comparison of current production and a named plan. The Contract connects the application or platform to the selected Blueprints and Products. In the sample data, production is Hybrid S2 from Orders v1.0.0. The v1.1.0 agreement retains S1 as its baseline. Switch to **Diagram** for connectivity or **Review changes** for the same comparison grouped by change type. Select Reporting to follow the writer-to-reader binding through M04 to acceptance criteria. **Technical details** opens the implementation inventory and production history. [Agreement](http://localhost:18081/#records/Contract/orders/1.1.0/Agreement) groups the summary, editable draft specification, and dependencies. [Impact](http://localhost:18081/#records/Contract/orders/1.1.0/Impact) traces exposure to changes in the selected plan. Expand Acceptance, Governance or History under Future features to preview sample data.

The [Banking Roadmap](http://localhost:18081/#banking/p4/transaction/publisher/platform/roadmap) groups linked revisions by Contract or Application. P4 is an alternative. The [Private API 1.1.0 graph](http://localhost:18081/#ecommerce/p5/orders/api/blueprint/consumers/next/blueprint) distinguishes the two proposal paths from production. The [review notes](design/reviews/contracts/README.md) cover the screens.

### Commercial Banking impact

Open [Transaction Processing S2 → S3](http://localhost:18081/#records/Contract/transaction/1.0.0/Impact) and select Settlement Worker. Its inspector follows Transaction Ledger → Transaction Record → Event Publisher → Transaction Completed → Settlement Worker. The shared transport uses the transactions topic. Downstream exposure is enabled by default. Supporting infrastructure and optional upstream producers are excluded from impact totals. The [P3 → P4 alternative](http://localhost:18081/#records/Contract/banking/1.0.0/Impact/Definition/p4/from:p3) changes the settlement consumer group alone.

Run `docker compose run --rm -T browser node banking-impact-check.cjs` against a running prototype. The partition increase and production precedence checks use browser-only response overrides. They leave the saved contracts and production selections unchanged.

## Walkthrough

1. Open [Orders and Place Order](http://localhost:18081/#ecommerce/p3/orders/api/application/workflows/place-order/validate). Follow the validation branches and inspect [Order Record](http://localhost:18081/#ecommerce/p3/orders/api/application/information/info:record). Persist order produces it. Reporting and Export Orders consume it. Its logical home is Order Ledger.
2. [Compare Orders S2 and S3](http://localhost:18081/#records/Contract/orders/1.0.0/Compare/Definition/S3/S2). The ledger moves from Oracle to Aurora. The API keeps the writer and Reporting moves to the reader. Select S1 for the on-premises baseline. In [the proposal](http://localhost:18081/#records/Contract/orders/1.1.0/Realizations/Definition/S5), expand orders-api and follow Private API 1.1.0 to Compute. S3 still selects Private API 1.0.0.
3. [Review the target by responsibility](http://localhost:18081/#records/Contract/orders-data-modernization/1.0.0/Changes/Definition). Expand Reporting, compare the writer and reader, then follow M04 to the acceptance criteria. [Inspect the partial agreement](http://localhost:18081/#records/Contract/orders-data-modernization/1.0.0/Realizations/Definition/target). Compare its boundary with the complete contract. [Preview production](http://localhost:18081/#records/Contract/orders-data-modernization/0.9.0/Production/Definition/target) on the accepted revision. Promoting it changes only ledger and reporting responsibilities.
4. [Open Ecommerce](http://localhost:18081/#records/Contract/ecommerce/1.0.0/Realizations/Definition/p3). Inspect the two API configurations, the shared broker and the Place Order workflow that crosses into Billing.
5. [Compare Commercial Banking](http://localhost:18081/#records/Contract/banking/1.0.0/Compare/Definition/p4/p3). Only the settlement consumer group changes. Use [the platform map](http://localhost:18081/#banking/p3/transaction/publisher/platform/architecture/info:transaction-completed) to follow Transaction Completed through MSK.

## Model and operations

Read [records and API](RECORDS.md), [contract boundaries and production](ARCHITECTURE_CONTRACTS.md), [governance](GOVERNANCE.md) and [test evidence](design/reviews/eight/README.md). The [delivery plan](EIGHT_ENTITY_PLAN.md) describes the eight kinds. Earlier design proposals are historical.

Run `just test` for Go vet and TypeScript, `just e2e` for isolated API and Playwright journeys and `just test-blueprints` for isolated persistence and projection checks. Use `just check` for health. `just down` preserves volumes.

The Contract prototype uses contractdata and contractgraph. The previous eightdata and eightgraph volumes are retained. To restore the previous local build use `just down`, then `docker compose -p aws-graph --project-directory . -f archive/catalog/compose.before-contracts.yaml up -d --wait` with the local before-contracts tags. Return with `just up`. Keep both sets of volumes. This is a fresh synthetic catalog and does not migrate development edits.
