# Engineering and verification

## Desktop scope

Apply [Trusted desktop](../.ai/policies/ATLAS_PRODUCT_SCOPE.md#shared-principles) to the [development memory pilot](AGENT_MEMORY.md). Check accidental project mixing and preserve the deliberate reuse observation when reporting results.

## Follow an Explorer request

1. [Explorer startup](../web/src/enterprise/start.ts) calls GET /api/explorer. [atlasAPI.routes](../api/explorer/main.go) binds handlers to one API instance with a PostgreSQL pool and graph driver. [decisionAPI](../api/explorer/decision_http.go) owns parsing, status codes, headers and encoding. [HTTP regression tests](../api/explorer/decision_http_regression_test.go) check these responses and isolate a failed journal from a healthy instance.
2. [atlasStore.decisionHistory](../api/explorer/decision_store.go) loads the ordered journal and then checks the [Memgraph projection](../api/explorer/decision_projection.go). GET /api/explorer and GET /api/decisions use `explorerSummary` to read the head, initial examples and Contract summaries in one PostgreSQL snapshot. Only the head has a complete architecture. Use `fullJournal` for replay, comparisons and writes. [TestDecisionStorage](../api/explorer/decision_store_test.go) covers response equivalence, replay, competing versions and recovery.
3. [explorerResponse](../api/explorer/decision_response.go) combines the journal snapshot and UTC date into the response shared by GET /api/explorer and GET /api/decisions. Treat the shared records as read-only. Run `go -C api test ./explorer -run '^TestExplorerResponse' -count=1` to check [response fields and policy dates](../api/explorer/decision_response_test.go) without storage.

The store holds its mutex across journal loading, initial seeding and projection repair. Each request owns its decoded snapshot. Release the mutex before comparisons, response construction or network writes. On commit, `appendDecision` takes the same mutex and PostgreSQL checks the original sequence before insertion. Only a successful insert proceeds to projection. A stale writer receives 409. [TestDecisionConcurrentRelease](../api/explorer/decision_concurrency_test.go) checks the paused response, competing releases and graph contents before any repair read.

Seed changes affect empty journals only. Preserve development volumes. A projection failure leaves journal reads and committed writes valid. The next read retries projection. Projection ordering relies on one API process per graph. The mutex cannot coordinate separate processes.

[Tasks](../api/explorer/work.go) uses the same pool independently of the decision mutex. A successful POST commits before the repeatable-read snapshot starts. [TestWorkStorage](../api/explorer/work_test.go) covers replay, conflicts and transaction rollback.

Follow a change from the [Agreement editor](../web/src/enterprise/ContractDetail.tsx) through [Contract preparation and comparison](../api/explorer/decision_contract.go) and [impact analysis](../api/explorer/decision_impact.go). Resolve each comparison independently so removed edges cannot leak into the target. The [model](ATLAS_METAMODEL.md) explains the rules.

## Export API telemetry

The [Go API](../api/explorer/telemetry.go) exports OTLP over HTTP with protobuf when `OTEL_EXPORTER_OTLP_ENDPOINT` is set to a collector base URL reachable from the API container. For example, with a collector listening on the Docker Desktop host, set `OTEL_EXPORTER_OTLP_ENDPOINT=http://host.docker.internal:4318` in the Compose environment and recreate the API with the same project and overrides. The SDK appends `/v1/traces`, `/v1/metrics` and `/v1/logs`. Leave the endpoint empty or set `OTEL_SDK_DISABLED=true` to disable export. Atlas supplies no collector or dashboard.

Filter on `service.name=atlas-api`. Compare `atlas.http.requests`, `atlas.http.errors` (400 and above) and `http.server.request.duration` (seconds) by method, route template and status. Follow a request log's trace ID to see lock wait, journal read, projection check or rebuild, catalog assembly, proposal, append, encoding and Tasks transactions where applicable. A projection warning with `committed=true` means PostgreSQL accepted the write. The next read retries projection.

Requests do not wait for export. Trace and log batches each have a 2,048-item queue and export attempts have a two-second timeout. On termination the server allows five seconds to drain requests and four more to flush telemetry. Outages and queue saturation can drop signals. Request telemetry excludes raw paths, query values, bodies, authorization headers and driver error text.

Run `go -C api test ./explorer -run '^TestTelemetry(OTLP|Disabled)$'` for the local OTLP receiver and configuration checks. The pre-API stage of `just e2e` checks a journal commit and read during an outage. See the [benchmark comparison](GO_API_REFACTOR.md#step-2-telemetry).

## Select the smallest check

| Change | Check |
|---|---|
| Native roles and [routing](../.ai/policies/ATLAS_ROUTING.md) | Run `just test-agents` with Python 3.11+. This checks configuration and simulated outages without invoking either provider. |
| [Development graph](DEVELOPMENT_GRAPH.md) | Trace a changed file to affected work, check role access or reproduce a projection fault on a disposable graph. |
| [Chat helper](CHAT_HELPER.md) | Run `just test-chat`. It uses a fake CLI and a small catalog. Set `ATLAS_CHAT_REAL_CLI=1` to also check key handling with the installed Claude Code, still without a model call. |
| [Tasks](TASKS_API.md) | Run `go -C api test ./explorer -run TestWorkValidation` for input rules. `just e2e` includes isolated PostgreSQL and [browser checks](../web/tasks-check.cjs). |
| Information paths | Run `go -C api test ./explorer -run TestDecisionFraudDetection -count=1` and relevant [Information impact cases](../api/explorer/decision_information_impact_test.go). Check preserved paths too. |
| Record validation or lifecycle | Run matching Go tests. Check invalid metadata, stale changes and frozen terms. |
| Go or TypeScript | Use `just test` for vet and type checking. |
| Blueprint edits | Use `just test-blueprints` for persistence after restart and projection parity. |
| Cross-layer changes | Use `just e2e` for isolated storage, [navigation](../web/decision-catalog-check.cjs), [graph geometry](../web/relationship-check.cjs), [Contract release](../web/decision-check.cjs) and competing changes. |

The [recipes](../justfile) create disposable projects for integration tests. Run storage checks before starting the API so two projections cannot race. Run competing releases after checks that depend on the initial selection.
