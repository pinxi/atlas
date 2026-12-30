# Development stack

A local telemetry collector and an optional graph for work on Atlas itself. Agents need neither. In a [comparison](../.ai/evaluations/graph-comparison-result.json) they scored no better with the graph available. The stack runs beside Atlas as the Compose project `atlas-dev` and never touches the architecture graph or catalog. Data stays on this desktop.

```sh
just dev-up                  # start the collector
just dev-graph-up            # also start the graph and refresh it
just dev work T-1            # link this Claude Code or Codex session to a task
just trace justfile          # tasks, open dependents, failed runs, lessons and sessions for a file
just dev recall launcher     # reviewed lessons by topic or file
just dev agent codex T-1 --role atlas_test -- exec "..."   # start a client with telemetry
just dev sessions            # duration, tokens, cost and tool failures per session, no graph needed
just dev limits              # read the Claude and Codex account limits now, no graph needed
just dev-down                # stop both and keep the data
```

To use other ports, set `ATLAS_DEV_BOLT` or `ATLAS_DEV_OTLP` before the first start. Changing one while the stack runs is refused, because it would replace the running container.

## Local observability

Run `just obs-up`, then `just obs-open` to browse Grafana OSS as a local Viewer. `just obs-down` stops only the separate `atlas-observability` project and preserves its volumes. Atlas, Build and the collector run independently. Keep one stack per desktop unless you override the Compose project name and every port in a disposable test.

| Service | Loopback port and override | Project volume |
|---|---|---|
| Grafana | 13000 `ATLAS_GRAFANA_PORT` | grafana |
| Prometheus | 19090 `ATLAS_PROMETHEUS_PORT` | metrics |
| Loki | 13100 `ATLAS_LOKI_PORT` | logs |
| Tempo OTLP | 14318 `ATLAS_TEMPO_OTLP` | traces |
| Pyroscope | 14040 `ATLAS_PYROSCOPE_PORT` | profiles |

The four signal stores retain seven days, with a 1 GB limit on Prometheus blocks. Retention is asynchronous. The `probe` volume contains only the static health check program. Compose provisions data sources and reads dashboard JSON from `dev/dashboards`. The observer runs on a trusted desktop. Do not expose its unauthenticated ports beyond loopback.

## What is in the graph

Every query first compares the graph with its sources and replaces it in one transaction if they changed. If Tasks is down, the answer comes from the last refresh and says when that was. A wiped graph rebuilds to the same digest.

| Nodes | Source of truth |
|---|---|
| Objective, Task, Revision | Tasks in PostgreSQL |
| Commit, File | Git, all local branches |
| Run, Check, Evaluation | Reviewed records in `.ai/evaluations/` |
| Lesson | `.ai/lessons/*.md` committed to local main |
| Session | Collector files, `just dev work` and graph queries |
| Limit | The last `just dev limits` reading of each client |

A Lesson links to the tasks it names and the files it mentions. To correct one, change the file in Git. The graph keeps the current text and the number of revisions. A draft never enters the graph. Lessons are context only. [Product scope](../.ai/policies/ATLAS_PRODUCT_SCOPE.md) wins any conflict and blind reviews receive no lessons.

A Session is a client's own session ID, not a second run record. Saved [run records](AGENT_RUN_RECORD.md) can name it in `sessionRef`. Missing values stay null. Codex reports no cost. A query from a client started inside another client is not attributed.

## What is collected

The collector listens on 127.0.0.1:4318. It keeps signals from `atlas-api` and from clients started with an Atlas role, and drops everything else. Agent records are limited to requests, errors, tool results and completed subagents.

Codex sends tool arguments and output even when prompts are redacted. The [collector](../dev/collector.yaml) removes these along with prompts, responses, error text, account details and host names. Check that list again when either client is upgraded. A new content field under an unlisted name would reach the local file, though never the graph.

Files are in `~/.atlas-dev/telemetry` and rotate at 50 MB. API files keep five backups and agent files keep 20, so the oldest sessions eventually leave the graph.

To let Atlas read session usage for the [dashboard](DASHBOARD_MEASURES.md), set `ATLAS_DEV_GRAPH=bolt://host.docker.internal:17687` in its `.env`, recreate the API and run `just dev-graph-up`. It only reads. Run `just dev refresh` for current numbers.

To export from the running Atlas, set `OTEL_EXPORTER_OTLP_ENDPOINT=http://host.docker.internal:4318` in its `.env` and recreate the API. Disposable test stacks do not export.

## Account limits

`just dev limits` asks the installed clients, using their existing sign-in. Claude answers `/usage` and Codex answers its app-server's rate limits request. Neither starts a model request or changes client settings. Only the window name, percent used, reset time and read time are kept, in `~/.atlas-dev/limits.json`. The figures cover the whole account, including work outside Atlas.

Nothing reads them on a schedule. If a client fails, its last reading stays and goes stale. Claude rounds the percentage down. Older versions send text only, so a changed wording fails the read until [the parser](../scripts/client_limits.py) is updated.

## Limits

- A sandboxed Codex session has no network and must ask for approval to reach Tasks or the graph.
- Interactive desktop sessions and the chat helper send no telemetry. `just dev work` still links a desktop session to its task.
- Replays with `--runs`, `--work` or `--observation` use a [disposable graph](DEVELOPMENT_GRAPH.md), so test evidence never enters this one.
