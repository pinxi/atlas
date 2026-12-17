# Verification paths

Run `just e2e` from the project root to build an isolated dataset and run the graph and browser checks. Only the test project edits a shared binding.

1. Start at [Components](http://localhost:18081/#entities/Components). Filter to Orders, find API, open the result, go Back and clear both filters. Search across directories with Ctrl K or Command K. Confirm the new entity opens under the selected snapshot.
2. Open [Dependencies](http://localhost:18081/#ecommerce/p3/orders/api/application/dependencies). Expand Order Processing and follow Validate order. Select Display rejection. The traced branch includes invalid and excludes Persist order.
3. Open Order Record. Follow Reporting to its workflow. Return to the application and inspect Reporting’s database input. P2 selects the writer and P3 selects the reader.
4. In the Orders roadmap inspect the changed Data revision. Follow Order Ledger to Regional HA. Switch Network to Security on Reporting’s connection and confirm the same endpoints and verification.
5. Follow Private API to abstract Compute and choose Private Worker. In Consumers distinguish the two selected platform snapshots from the five Orders scenarios. Follow Settlement Worker into its contract.
6. In [Transaction Completed](http://localhost:18081/#banking/p4/information/transaction-completed/flow) inspect Event Publisher and Settlement Worker, then follow Shared MSK. P3 and P4 share the Settlement snapshot while the group belongs to the platform snapshot.

The [browser scripts](../web/package.json) cover the interactions and route sweep. [Capture script](../web/design-capture.cjs) records the desktop examples. To capture a fresh set after starting the local app, run `docker compose run --rm -T -v "$PWD/design/reviews:/reviews" browser node design-capture.cjs candidate`. Review candidate images before updating the baseline.
