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

The [Go API](../api/explorer/telemetry.go) exports OTLP over HTTP with protobuf when `OTEL_EXPORTER_OTLP_ENDPOINT` is set to a collector base URL reachable from the API container. For example, with a collector listening on the Docker Desktop host, set `OTEL_EXPORTER_OTLP_ENDPOINT=http://host.docker.internal:4318` in the Compose environment and recreate the API with the same project and overrides. The SDK appends `/v1/traces`, `/v1/metrics` and `/v1/logs`. Leave the endpoint empty or set `OTEL_SDK_DISABLED=true` to disable export. The [development stack](DEVELOPMENT_STACK.md) supplies a local collector. Atlas has no dashboard.

Filter on `service.name=atlas-api`. Compare `atlas.http.requests`, `atlas.http.errors` (400 and above) and `http.server.request.duration` (seconds) by method, route template and status. Follow a request log's trace ID to see lock wait, journal read, projection check or rebuild, catalog assembly, proposal, append, encoding and Tasks transactions where applicable. A projection warning with `committed=true` means PostgreSQL accepted the write. The next read retries projection.

Requests do not wait for export. Trace and log batches each have a 2,048-item queue and export attempts have a two-second timeout. On termination the server allows five seconds to drain requests and four more to flush telemetry. Outages and queue saturation can drop signals. Request telemetry excludes raw paths, query values, bodies, authorization headers and driver error text.

Run `go -C api test ./explorer -run '^TestTelemetry(OTLP|Disabled)$'` for the local OTLP receiver and configuration checks. The pre-API stage of `just e2e` checks a journal commit and read during an outage. See the [benchmark comparison](GO_API_REFACTOR.md#step-2-telemetry).

## Atlas DB and Atlas Build DB

Service `db` (volume `aws-graph_architecture_data`) is the Atlas DB: it owns `atlas_decisions`, the catalog journal. Its `sequence` is a generated column the application computes as max plus one, with no backing Postgres sequence, so a recovery must carry that position from data and never `setval` it. Service `build_db` (volume `aws-graph_build_db_data`) is the Atlas Build DB: it owns `atlas_work`, `atlas_work_activity`, `atlas_runs`, `atlas_run_activity` and the sequences `atlas_work_number` and `atlas_run_number`, plus the identity sequences behind each activity table's `event_id`. [`api/explorer/main.go`](../api/explorer/main.go) opens `ATLAS_DB_DSN` and `ATLAS_BUILD_DB_DSN` as separate pools, applies [`catalog_schema.sql`](../api/explorer/catalog_schema.sql) only to the catalog pool and [`build_schema.sql`](../api/explorer/build_schema.sql) only to the build pool, and exits naming whichever store failed, with no fallback between them.

Each store restores independently: because the pools and their schema are separate, recovering one volume needs no copy of the other present. A recovery must reuse the exact live set to land on the same endpoints: Compose project `aws-graph`, config files `compose.yaml` plus the untracked, gitignored `web/test-results/atlas-local-ports.yaml`, `PORT=18081` with that override adding 18082 and 18085, and the telemetry settings. `.env` supplies `PORT` and `OTEL_EXPORTER_OTLP_ENDPOINT`; `OTEL_SDK_DISABLED` and `ATLAS_DEV_GRAPH` are unset there and take their `compose.yaml` defaults of `false` and empty, which is what the live API reports. Omitting the override moves the live endpoints. [`web/nginx.conf`](../web/nginx.conf)'s variable upstream (`resolver 127.0.0.11 valid=5s`) lets `api` be stopped and replaced without recreating `web`: once `api` is healthy the proxy re-resolves it and 18081, 18082 and 18085 serve again.

Stop a cutover or recovery rather than pressing on when a database client backend is still attached to the store being copied, when counts, content digests or sequence positions do not reconcile after copying, or when a step would need `setval` on `atlas_decisions.sequence` instead of carrying its data-derived position. Pause Tasks and chat-helper writes for the freeze. A drained `api` stop leaves `db`, `build_db`, `graph` and `web` running, but Atlas reads and writes are both unavailable until `api` returns and the proxy re-resolves it, because `web` proxies every `/api/` request to the single `api` backend. Plan for that gap: it was about three and a half minutes in the OBJ-114 cutover.

The OBJ-114 cutover kept the following for the operator, not for disposable-stack cleanup, until an explicit decision removes them:

- `aws-graph_architecture_data`, the original volume, retained in place as a frozen pre-cutover copy of the work and run tables. Treat it as a backup, not as empty space to prune. Atlas DB therefore still holds `atlas_work`, `atlas_work_activity`, `atlas_runs` and `atlas_run_activity` beside `atlas_decisions`. They are a read-only cutover artifact, never a live source: the API writes work and runs only to Atlas Build DB, so a client reading those tables directly sees data frozen at the cutover and drifting further out of date. Dropping them needs its own decision and a current backup; nothing in OBJ-114 does it.
- Dated logical backups outside Git at `~/atlas-backups/obj114/` (directory mode 700, file mode 600): `t109_obj114_20261229T234813Z.dump`, `atlas_live_20261230T004036Z.dump` and `final_precutover_20261230T004813Z.dump`.
- Rollback images built before the cutover: `atlas-recovery/api:pre-obj114-20261230` and `atlas-recovery/web:pre-obj114-20261230`.

None of the above is ever a [disposable-stack](#who-cleans-up) target; [its guard](../scripts/disposable_stack.sh) already refuses to tear down any project without its own run-id suffix, so it cannot reach them. Both named volumes belong to the same Compose project, so never run `docker compose down -v` against the persistent `aws-graph` project: a single command would destroy the catalog and the Build store together.

## Select the smallest check

Preview `just verify --base REV [planned paths...]` before editing. Use the commit before work began. Planned paths add to the Git diff, including local edits and untracked files. Check the [scope](TASKS_API.md#verification-scope) against graph callers and source. Add missing behavior checks from the table. Use `--run` to execute. A pass covers the listed commands only. Review manual gaps. Unmapped paths and failures return nonzero.

Selection starts from file names. API files that use a database add `just test-storage`, which takes under a minute on a throwaway stack. Git adds tests that import a changed file or usually change with it. `reasons` explains each selected check and `deferred` each skipped one.

After changing a selection rule, run `python3 -B scripts/check_selection.py`. It plants each [saved fault](../.ai/evaluations/selection.toml) in its own clone and reports what the selected checks caught. The full set takes a few minutes because one fault runs `just e2e`. Narrow it with `--only ID`, or use `--selector REV` to compare an earlier selector. Save new faults before changing the rules.

Run broader checks when risk increases, callers change, an assumption fails or the user asks. Investigate failures before rerunning. `--full` samples all offline Python suites, role inventory and evaluation, plus isolated integration for application edits. CI samples offline coverage weekly. If a sample catches a miss, fix the selection rule and repeat the failing case.

To share a successful offline result, agree on the same behavior and dependencies and pass `--run --evidence /absolute/temp/path.json` to both runs. Use a new path per scope outside the checkout. The owner removes the report after handoff. Changes to HEAD, base, local files, commands or runtime invalidate reuse. Use fresh evidence after a merge, environment or intent change, for independent acceptance and for full runs. Docker, browser and Go checks always run fresh.

| Change | Check |
|---|---|
| Native roles and [routing](../.ai/policies/ATLAS_ROUTING.md) | Run `just agent-check ROLE` or `just agents-check` with Python 3.11+. Both run the offline checks. Use [agent management](../.ai/skills/agent-management/SKILL.md) for lifecycle changes. |
| [Development graph](DEVELOPMENT_GRAPH.md) | Trace a changed file to affected work, check role access or reproduce a projection fault on a disposable graph. |
| [Development stack](DEVELOPMENT_STACK.md) | Run `just verify`. Set `ATLAS_GRAPH_TEST=1` and use the `~/.atlas-dev/venv` Python to refresh, wipe and rebuild a real graph. |
| [Chat helper](CHAT_HELPER.md) | Run `just test-chat`. It uses a fake CLI and a small catalog. Set `ATLAS_CHAT_REAL_CLI=1` to also check key handling with the installed Claude Code, still without a model call. |
| Chat panel | Run `BASE_URL=http://127.0.0.1:PORT node chat-check.cjs` in `web/` on the machine serving that Atlas. It scripts the helper, uses no model and only reads Atlas. |
| [Tasks](TASKS_API.md) | Run `go -C api test ./explorer -run TestWorkValidation` for input rules. `just e2e` includes isolated PostgreSQL and [browser checks](../web/tasks-check.cjs). |
| Information paths | Run `go -C api test ./explorer -run TestDecisionFraudDetection -count=1` and relevant [Information impact cases](../api/explorer/decision_information_impact_test.go). Check preserved paths too. |
| Record validation or lifecycle | Run matching Go tests. Check invalid metadata, stale changes and frozen terms. |
| Go or TypeScript | Use `just test` for vet and type checking. |
| Blueprint edits | Use `just test-blueprints` for persistence after restart and projection parity. |
| Cross-layer changes | Use `just e2e` for isolated storage, [navigation](../web/decision-catalog-check.cjs), [graph geometry](../web/relationship-check.cjs), [Contract release](../web/decision-check.cjs) and competing changes. |

The [recipes](../justfile) create disposable projects for integration tests. Run storage checks before starting the API so two projections cannot race. Run competing releases after checks that depend on the initial selection.

## Who cleans up

- The creating command owns cleanup. `just e2e`, `just benchmark-api` and `just test-blueprints` use [one project per run](../scripts/disposable_stack.sh). Orders and recovery checks own separate projects. Disposable graph probes remove their container and anonymous volumes. Check teardown on success, failure and handled interruption with `ATLAS_GRAPH_TEST=1 python3 -B scripts/test_disposable.py`.
- The development project keeps `architecture_data` and `architecture_graph` across `just down`. Shared tool runs use temporary containers and retain named dependency caches (`modules`, `build`, `packages`). Keep these and other projects intact.
- After a hard kill or Docker outage, the runner reports the run ID and any leftovers. Inspect `docker compose ls -a` and `docker volume ls --filter label=com.docker.compose.project=PROJECT`. Confirm ownership against the printed disposable ID before retrying teardown for that project only. Never prune globally.
