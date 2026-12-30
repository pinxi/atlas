# Development stack

A local telemetry collector and an optional graph for work on Atlas itself. Agents need neither. In a [comparison](../.ai/evaluations/graph-comparison-result.json) they scored no better with the graph available. The stack runs in the `atlas-dev` namespace of the local kind cluster (`just k8s up`) and never touches the architecture graph or catalog. Data stays on this desktop.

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

To use other ports, set `ATLAS_DEV_BOLT` or `ATLAS_DEV_OTLP` before the first start. Changing one while the stack runs is refused, to avoid interrupting active sessions.

## Local observability

See [dashboard investigation, local MCP and disposable checks](OBSERVABILITY.md).

Run `just obs-up`, then `just obs-open` to browse Grafana OSS as a local Viewer. `just obs-down` stops the five stores and preserves their claims. Atlas, Build and the collector run independently. Rerun the corresponding up command after login to restore loopback forwarding.

| Service | Loopback port and override | Kubernetes claim |
|---|---|---|
| Grafana | 13000 `ATLAS_GRAFANA_PORT` | grafana |
| Prometheus | 19090 `ATLAS_PROMETHEUS_PORT` | prometheus |
| Loki | 13100 `ATLAS_LOKI_PORT` | loki |
| Tempo OTLP | 14318 `ATLAS_TEMPO_OTLP` | tempo |
| Pyroscope | 14040 `ATLAS_PYROSCOPE_PORT` | pyroscope |

The four signal stores retain seven days, with a 1 GB limit on Prometheus blocks. Retention is asynchronous. The runtime provisions data sources and reads dashboard JSON from `dev/dashboards`. The observer runs on a trusted desktop. Do not expose its unauthenticated ports beyond loopback.

## What is in the graph

Every query first compares the graph with its sources and replaces it in one transaction if they changed. If Tasks is down, the answer comes from the last refresh and says when that was. A wiped graph rebuilds to the same digest.

| Nodes | Source of truth |
|---|---|
| Objective, Task, Revision | Tasks in PostgreSQL |
| Commit, File | Git, all local branches |
| Run, Check, Evaluation | Reviewed records in `.ai/evaluations/` |
| Lesson | `.ai/lessons/*.md` committed to local main |
| Session | Collector files, local client session files, chat run records, `just dev work` and graph queries |
| Limit | The last `just dev limits` reading of each client |

A Lesson links to the tasks it names and the files it mentions. To correct one, change the file in Git. The graph keeps the current text and the number of revisions. A draft never enters the graph. Lessons are context only. [Product scope](../.ai/policies/ATLAS_PRODUCT_SCOPE.md) wins any conflict and blind reviews receive no lessons.

A Session is a client's own session ID, not a second run record. Saved [run records](AGENT_RUN_RECORD.md) can name it in `sessionRef`. Missing values stay null. Codex reports no cost. A query from a client started inside another client is not attributed.

## What is collected

[Grafana Alloy](../dev/collector.alloy) receives OTLP HTTP on 127.0.0.1:4318. It forwards Atlas API and Build metrics to Prometheus, traces to Tempo and logs to Loki. Atlas-launched clients send only logs. Alloy restricts event names and attributes, replaces client bodies with event names and discards unknown fields. Keep prompts, command output, raw tool arguments and credentials out of the allowed fields. The API supplies route templates and phase names.

Alloy sends directly to Kubernetes Services. Backend delivery is best effort. Build combines retained `~/.atlas-dev/telemetry/agents*.jsonl` with sanitized events on the collector claim while available. Files rotate at 50 MB with five API and 20 agent backups. The desktop API reaches the graph and collector via Docker Desktop’s host gateway. Run `just dev refresh` for current numbers.

## Offline backups

Stop the relevant services before copying their claims. Use a new private directory outside the checkout and cluster. Keep Git, Tasks and the original desktop files separately.

```sh
just dev-down
just obs-down
backup="$HOME/.atlas-dev/backups/development-$(date +%Y%m%d-%H%M%S)"
mkdir -m 700 -p "$backup"
python3 scripts/dev_runtime.py backup graph collector grafana prometheus loki tempo pyroscope --directory "$backup"
just obs-up
just dev-graph-up
```

For recovery on a fresh cluster, run the same command with `restore` before starting services. Restore checks SHA-256 and refuses nonempty claims. Use only trusted local archives. Run `just dev recall launcher` and `python3 scripts/check_dev_history.py T-N@V --end UNIX_SECONDS` with a known verification task and its original window. Check the dashboard, sample and trace results against the saved pre-stop output. Keep old volumes until separately reviewed.

## Desktop and chat sessions

These send no telemetry. Current Claude Code and Codex ignore telemetry settings in a project, and account settings would cover every project. Instead, [local_sessions.py](../scripts/local_sessions.py) reads the session files both clients already keep on this desktop. It needs no settings change.

- It reads a session only if it started in a checkout of this repository, or a saved chat run names it. For any other Codex session it reads the first line, which holds the folder. Sessions from a removed worktree drop out.
- It keeps counts, model, effort and times, with file paths and session IDs, in `~/.atlas-dev/sessions.json`. Prompts, answers, commands and output are read past and never kept.
- Subagents count toward the session that started them. Elapsed time includes idle time. Cost is unknown.
- If telemetry exists for a session, it is used instead. A disposable `ATLAS_DEV_HOME` never reads these files.

The file formats are not documented and can change. A file that no longer parses leaves its session unknown.

## Account limits

`just dev limits` asks the installed clients, using their existing sign-in. Claude answers `/usage` and Codex answers its app-server's rate limits request. Neither starts a model request or changes client settings. Only the window name, percent used, reset time and read time are kept, in `~/.atlas-dev/limits.json`. The figures cover the whole account, including work outside Atlas.

Nothing reads them on a schedule. If a client fails, its last reading stays and goes stale. Claude rounds the percentage down. Older versions send text only, so a changed wording fails the read until [the parser](../scripts/client_limits.py) is updated.

## Limits

- A sandboxed Codex session has no network and must ask for approval to reach Tasks or the graph.
- A desktop session has no task until it runs `just dev work`. A chat takes its tasks and objective from its saved run.
- Codex telemetry reports tool calls without their failures. Local session files record both.
- Replays with `--runs`, `--work` or `--observation` use a [disposable graph](DEVELOPMENT_GRAPH.md), so test evidence never enters this one.
