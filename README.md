# Atlas Enterprise Explorer

Atlas is a local architecture catalog with synthetic data and no authentication. Use the existing Explorer to inspect desired production, compare a proposed Contract with its baseline and follow the graph to the supporting providers and terms.

Run `just up` with Docker Compose and just. Open [Explorer](http://localhost:18081) for this checkout. The default loopback port is 8080 if `PORT` is unset. `just down` preserves the development volumes.

## Start with Orders

1. Open [Orders Secrets Rotation](http://localhost:18081/#entities/Contracts/orders-secrets/1/Dependencies). The API proposes Kubernetes Workload v1.0.1. Its Workload Security group pins [Dynamic Secrets v2](http://localhost:18081/#entities/Policies/dynamic-secrets/2/overview). The maximum lifetime changes from 24 hours to one hour. The actual lifetime is unknown.
2. On **Architecture**, select the change and open **Effective** in the Inspector. Follow the Blueprint link and use Back to return to the selection. Click the change again to clear it.
3. On **Agreement**, try adding `configuration: {secretLifetimeHours: 24}` on the binding alongside `from` and `to`. Preview the proposal. **Impact** explains the conflict. Try a value of 1. Preview leaves production unchanged.
4. Open [Orders Roadmap](http://localhost:18081/#entities/Applications/orders/current/api/roadmap?view=Contracts). Compare Reporting Isolation and [Enterprise Database RDS Adoption](http://localhost:18081/#entities/Contracts/enterprise-database-rds/1/Impact). Reporting needs read scaling. Billing shares the database and has a separate schema.

## Other journeys

| Start | What to inspect |
|---|---|
| [Commercial Banking](http://localhost:18081/#entities/Platforms/banking/current/roadmap?view=Contracts) | Add Transaction Ledger recovery beside the primary. Compare a partition increase, a compatible messaging upgrade and the loss of subscription access for Settlement. |
| [Market Risk](http://localhost:18081/#entities/Contracts/market-risk-gpu/1/Dependencies) | Compare GPU and high-memory alternatives. Both workloads need a container image. Only Simulation needs GPU compatibility on the GPU path. |
| [Corporate ERP](http://localhost:18081/#entities/Platforms/erp/current/architecture) | Follow Employee Record to Employee Directory and inspect the [Restricted PII Policy](http://localhost:18081/#entities/Policies/restricted-pii/1/overview). |
| [Data Explorer](http://localhost:18081/#data/records) | Use Records, Graph and Schema with the same search, filters and selection. Inspect the origin of a relationship. |

## Follow Fraud Detection across Commercial Banking and Ecommerce

[Fraud Detection](http://localhost:18081/#entities/Applications/fraud/current/api/architecture) belongs to Commercial Banking. Its [Foundation Contract](http://localhost:18081/#entities/Contracts/fraud-detection-foundation/1/Architecture) puts the Fraud Decision API and Fraud Monitor in a shared application namespace on Enterprise Compute. The Fraud Ledger has its own schema on Enterprise Database.

1. **Before payment**, open [Orders Fraud Screening](http://localhost:18081/#entities/Contracts/orders-fraud-screening/1/Architecture) and select **Graph → Functional**. Orders invokes Fraud Assessment and consumes the Fraud Decision. The retained Billing call requires a separate Payment Decision. **Agreement** covers approval, decline, review and timeout.
2. **After completion**, follow [Order Created and Transaction Completed](http://localhost:18081/#entities/Applications/fraud/current/api/information) into Fraud Monitor. The Transaction Stream carries Transaction Completed and [Fraud Alert](http://localhost:18081/#entities/Information/fraud-alert/information). Order Created has no declared transport. Select each alert consumer to inspect [Order Review](http://localhost:18081/#entities/Contracts/orders-fraud-alerts/1/Agreement) and [Operations Fraud Review](http://localhost:18081/#entities/Contracts/operations-fraud-alerts/1/Agreement).
3. **Check failure isolation** in [Transaction Stream Ingestion Only](http://localhost:18081/#entities/Contracts/messaging-subscription-loss/1/Impact). Removing subscriptions blocks Fraud Monitor, both alert subscribers and Settlement Worker. Checkout still has its direct assessment path.

Run `go -C api test ./explorer -run '^TestDecisionFraudDetection$' -count=1` to check the architecture, including provider visibility and independent adoption. Atlas records checkout and replay criteria. External systems execute the payment, monitoring and review processes.

## Explore Atlas itself

Open [Enterprise Architecture](http://localhost:18081/#entities/Platforms/enterprise-architecture/current/architecture) and select [Atlas](http://localhost:18081/#entities/Applications/atlas/current/api/architecture). This example describes the local Docker Compose deployment.

1. [Information flow](http://localhost:18081/#entities/Information/architecture-catalog/information) shows one Architecture Catalog. The API publishes it to Enterprise Explorer. Catalog Journal manages the authoritative copy and Relationship Graph holds a rebuildable projection.
2. [Connectivity](http://localhost:18081/#entities/Applications/atlas/current/api/connectivity) shows the Explorer invoking the API. Only the API accesses both stores. [Bindings](http://localhost:18081/#entities/Applications/atlas/current/api/bindings) traces the four Components to their pinned Blueprints.
3. [Atlas Foundation](http://localhost:18081/#entities/Contracts/atlas-foundation/1/Agreement) defines when a Contract can change the current architecture and how to verify a rebuilt graph.

## Model and storage

[The metamodel](design/ATLAS_METAMODEL.md) documents eight record kinds, seven relationships and the binding format. [The implementation and verification notes](design/POLICY_IMPLEMENTATION_PLAN.md) cover the four phases and remaining gaps.

The PostgreSQL JSONB journal `atlas_decisions` holds the authoritative catalog. The API initializes it once from the bundled definitions and [synthetic seed](api/explorer/decision_seed.yaml). The baseline is `Contract/initial-architecture/0`. Assess captures a baseline when saved, Build freezes the agreement, Validate checks the proposed state against current selections and Released updates desired production. Further changes use a new Contract revision. Atlas describes required approvals and evidence. Teams execute and record them externally. A policy conflict is advisory. Release names it in the confirmation and leaves the decision to the team.

Memgraph projects the current architecture. If it is unavailable, the API answers from the journal and rebuilds the graph on a later read. Contract previews resolve independently. A fresh journal includes the baseline, four released fraud agreements and Atlas Foundation, each with a replayable comparison. This POC starts on fresh `architecture_data` and `architecture_graph` volumes. Previous development volumes remain intact. No old records are imported.

## Checks

- `just check` checks the running API and catalog.
- `just test` runs Go vet and TypeScript.
- `just e2e` runs Go integration tests and browser journeys on a disposable Compose project.
- `just test-blueprints` runs isolated record edits, restarts the API and checks persistence and graph parity.
- `docker compose run --rm -T browser npm run test:screens` checks all seeded directories and perspectives without writes. Run it against a running stack with browser dependencies installed.

## License

Atlas source code is available under the [Zero-Clause BSD license (0BSD)](LICENSE).
Third-party dependencies and assets, including the [AWS architecture icons](web/public/icons/ATTRIBUTION.md), retain their own terms.
