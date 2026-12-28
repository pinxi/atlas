# Engineering and verification

The [Go API](../api/explorer/main.go) initializes an empty PostgreSQL journal once. Seed changes affect fresh datasets. Preserve development volumes. The [store](../api/explorer/decision_store.go) serves journal data during a graph outage and retries projection on later reads. Memgraph can be rebuilt because decisions live in PostgreSQL.

Follow a change from the [Agreement editor](../web/src/enterprise/ContractDetail.tsx) through [Contract preparation](../api/explorer/decision_http.go) and [impact analysis](../api/explorer/decision_impact.go). Check the live sequence before writing. Resolve each comparison independently so removed edges cannot leak into the target. The [model](ATLAS_METAMODEL.md) explains the rules.

## Select the smallest check

| Change | Check |
|---|---|
| Information paths | Run `go -C api test ./explorer -run TestDecisionFraudDetection -count=1` and relevant [Information impact cases](../api/explorer/decision_information_impact_test.go). Check preserved paths too. |
| Record validation or lifecycle | Run matching Go tests. Check invalid metadata, stale changes and frozen terms. |
| Go or TypeScript | Use `just test` for vet and type checking. |
| Blueprint edits | Use `just test-blueprints` for persistence after restart and projection parity. |
| Cross-layer changes | Use `just e2e` for isolated storage, [navigation](../web/decision-catalog-check.cjs), [graph geometry](../web/relationship-check.cjs), [Contract release](../web/decision-check.cjs) and competing changes. |

The [recipes](../justfile) create disposable projects for integration tests. Run storage checks before starting the API so two projections cannot race. Run competing releases after checks that depend on the initial selection.
