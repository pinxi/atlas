# Graph-assisted development

Use the shared [atlas-graph skill](../.ai/skills/atlas-graph/SKILL.md) to investigate a change. Tasks, Git and original check results remain authoritative. For live work use the running [development stack](DEVELOPMENT_STACK.md). This page covers the shared projection and its disposable replays. Keep both separate from the architecture catalog.

## Inspect either graph in Memgraph Lab

| Command | Quick Connect target | Read-only check |
| --- | --- | --- |
| `just lab atlas` | Atlas Graph on [13001](http://127.0.0.1:13001), the main checkout's catalog | `MATCH (a:AtlasDecision {id:"Application/orders"})-[:DEFINES]->(c) RETURN c.id` |
| `just lab build` | Atlas Build Graph on [13002](http://127.0.0.1:13002), the development stack | `MATCH (l:Dev:Lesson)-[:LEARNED_FROM]->(t:Task) RETURN t.name` |

Choose **Connect now** and confirm the printed host in Lab before querying. Append `--no-open` to print the URL without opening a browser. Each client has a separate loopback port, browser history and network. On a migrated desktop, Atlas Lab runs in atlas-desktop and only its UI is forwarded. The launcher starts only Lab, stores no credentials and sends no Cypher. Lab can write, so use read-only queries. A missing, unhealthy or unrelated graph stops launch. Run `just lab stop` before recreating either graph or bringing down its stack. This removes both Lab clients and keeps the databases.

Both graphs use Memgraph 3.15.0. Atlas Graph projects the PostgreSQL journal into `architecture_graph`. Atlas Build Graph uses the separate `atlas-dev` Kubernetes namespace and `graph` claim. Atlas Memory consists of reviewed `:Dev:Lesson` nodes linked to Build tasks. Keep the source files in `.ai/lessons/`.

## Trace a file

Use Git, Docker, Go and the Python 3.14 [pilot environment](AGENT_MEMORY.md#reproduce). Graph queries alone need only `memgraph-toolbox==0.2.4`. From the Atlas root run

```sh
py="$pilot/venv/bin/python"
python3 -B scripts/graph_clients.py
env -u GIT_CONFIG_COUNT "$py" -B scripts/dev_graph.py scripts/atlas_status.py
ATLAS_GRAPH_TEST=1 env -u GIT_CONFIG_COUNT "$py" -B -m unittest discover -s scripts -p 'test_*graph*.py'
ATLAS_GRAPH_TEST=1 env -u GIT_CONFIG_COUNT "$py" -B -m unittest discover -s scripts -p 'test_dev_events.py'
just test-agents
```

The [query](../scripts/dev_graph.py) reads local `GET /api/work` on port 18081 or a loopback `ATLAS_URL`. Pass `--work work.json` to replay a saved snapshot at the same Git HEAD. Use reviewed synthetic data. The optional `--runs runs.json` accepts a JSON array of reviewed [T-47 run extracts](../scripts/dev_events.py) from a fixture or an export.

```json
[{"id":"RUN-8","agent":"atlas_engineer","client":"codex","status":"Finished",
  "workedOn":[{"id":"T-1","version":1}],"commit":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "checks":[{"id":"test_access","outcome":"Failed"}]}]
```

Use one snapshot per run. Identical deliveries merge. A changed payload with the same `requestId` or `id` fails. A fresh attempt gets its own ID and `continuesRunId`. Use `agentRevision` for the Git revision of the role. The `workedOn` input stays pinned even if Tasks activity later credits that run with saving another version. Missing attribution stays null.

Use `dev_events.evaluated_run(run, result)` at the evaluation boundary to keep the case, pass, hash, provider settings, verdict and checks. It skips the answer. A failed check can carry a reviewed `cause`, and an observation can name the `principle` it puts in question. The [agent-retrospective skill](../.ai/skills/agent-retrospective/SKILL.md) groups repeat failures from these links. Never save raw evaluator output to a fixture. Review each observation before supplying `observations` with `id`, short `summary` and optional `corrects` referencing an earlier ID. Only the IDs enter Memgraph. Run summaries and session references stay out. Check [test fixtures](../scripts/test_dev_events.py) for examples.

- **Impact.** Follow file → commit → task mentions or pinned run → dependent tasks. Check the diff. The same commit can cover unrelated work. Uncommitted edits and earlier names of renamed files are outside this trace.
- **Routing.** Read dependent paths from prerequisite to dependent. Confirm current owners and blockers in Tasks. Breadth-first search returns shortest routes up to 12 hops and 200 paths. Check reported limits before claiming coverage.
- **Retrospective.** Compare the run's input revision with the current task version. A finished run can contain a failed check. Check the original evidence before deciding acceptance. Record the HEAD and projection input digest when comparing rebuilds.

For a comparison, check `reviewPass`, `reviewContext`, `scopeHash`, `principleRevision` and `inputHash` on the returned evidence. Each [lesson condition](../scripts/agent-evaluation/README.md#reading-the-output) has a distinct review history. A retry must preserve the original role, client, policy, case and task pins and the interrupted pass's context and input. Older evidence may lack hashes. Verify its sources before comparing.

## Change shared behavior

A repeat failure or a passing check approves nothing. Show the user the current wording, the exact proposed wording, the evidence, who is affected and a case whose verdict changes. An acceptance covers that wording only. Any edit needs a new decision. Commit an accepted change by itself so `git revert` restores the earlier behavior without losing the decision.

Run `python3 -B scripts/check_improvement.py` to prove this on a disposable clone. It covers a role regression, a graph skill change, a corrected T-23 lesson and a principle revision. Record a person's trial decision with `--decision`, `--reviewer` and `--note`, or inspect the clone with `--keep NEW_DIR`. The checkout is only read. The reviewer is a caller-supplied label, so keep the person's decision in Tasks.

## Dispatch

Check the [native tool limits](ATLAS_AGENT_PARITY.md) in the actual session. The client script checks declarations only. Codex inherits its parent sandbox. Claude Product, Discovery and Migration receive reviewed extracts. Use extracts for any other role without authorized shell and Docker access. Challenger always receives a tool-free packet.

| Role | Question to answer |
|---|---|
| Orchestrator | Which prerequisites are open and who should investigate? |
| Discovery | Which commit and run links can the sources confirm? |
| Modeler | Do the source and target agree with the projected direction? |
| Migration | What must change first and what could prevent recovery? |
| Product | Which acceptance criterion actually applies? |
| Engineer | Which failing check reproduces the suspected fault? |
| Frontend | Which UI behavior and regression check share the change? |
| Test | Does an independent source trace reproduce the paths and gaps, and which check should run now? |
| Walkthrough | Which user tasks does the change affect? |
| Challenger | What counterexample would invalidate the supplied conclusion? |

Withhold lessons, expected results and earlier conclusions from blind review. For pass two, check the lesson against current [product scope](../.ai/policies/ATLAS_PRODUCT_SCOPE.md). Run `"$py" scripts/check-agent-memory.py --lesson-desktop SECOND_WORKTREE` with signed-in clients for the reviewed T-23 case. Keep transcripts, credentials and native memory out of the graph.

## Check effective access

Run `"$py" -B scripts/graph_workflows.py` to exercise all 20 combinations with signed-in clients. Narrow a retry with `--client codex --role engineer`. Each session receives the shared role and current principles. The check validates the registrations, then limits the CLI session to one read of a fresh synthetic graph extract or a supplied packet without tools. It checks actual tool events and citations. It does not grade the recommendation or test unrelated permissions.

For an existing native session, give the role its question above and have an authorized reader run `"$py" -B scripts/graph_workflows.py --fixture`. For packet roles the caller runs it and supplies the output. Require the first eight commit characters, both task IDs and the run ID. Record the client, role, revision, observed access, citations and gaps in Tasks. A rate limit leaves that client unverified until a successful retry or a witnessed native check.

## Diagnosis and recovery

- For public documentation run `python3 -B scripts/graph_clients.py docs codex` or replace `codex` with `claude`. These use temporary MCP settings and a fixed public query. If unavailable, use the [Memgraph manual](https://memgraph.com/docs/).
- Run `python3 -B scripts/graph_diagnosis.py` for the deterministic regression. A temporary Go overlay reverses one synthetic INCLUDES edge. Check the physical endpoints against the Go edge even when serialized details match. The unmodified projection must pass on a fresh graph.
- Only Orchestrator requests specialist advice. Add `--orchestrator diagnosis --llama-model qwen3-local` for a keyless local model via Docker Desktop. For the tested setup use `llama-server -m MODEL.gguf --host 127.0.0.1 --port 18097 --alias qwen3-local -c 16384 -np 1 --reasoning off --no-webui --jinja --temp 0.1` with Qwen3-0.6B Q8_0. Stop that process afterward. Use `--orchestrator optimization` for advice on the clean fixture. Never execute generated fixes. Exit 2 indicates incomplete or rejected specialist output even if the regression passed.
- Each graph command creates fresh Memgraph 3.15.0 containers on loopback and removes them and their volumes on exit. After interruption, check the exact `atlas_pilot_` container ID against the interrupted run before removing it. Never redirect to a development service. Recover by replaying the same inputs. If Docker or Tasks is unavailable, compare Git and the last verified task snapshot directly and flag stale or unknown results.
