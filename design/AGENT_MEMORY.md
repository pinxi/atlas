# Development memory pilot

Reviewed lessons now run in the [development stack](DEVELOPMENT_STACK.md), which reads them from Git. Never capture prompts, transcripts or model output. The rest of this page covers the earlier Context Graph pilot. Use synthetic fixtures only on a trusted single-user developer desktop and keep its live capture disabled. The pilot uses a separate disposable graph and explicit Context Graph operations. It installs no hooks, changes no persistent client settings and imports no existing memories.

## Allowed records

Use [Sessions Graph](https://github.com/memgraph/ai-toolkit/tree/82c11af5b12483e01797c756e1678dc9104187d5/context-graph/sessions-graph) for explicit writes. The pilot has fixed inputs and no general ingestion endpoint.

| Input | Native representation | Limit |
|---|---|---|
| Session start event | `record_session_start` links a User via HAD_SESSION to a Session with session_id and project_key | Session identity can span multiple executions. Project is descriptive. |
| Reviewed lesson | `memory_store(user_id, session_id).create` writes a Memory under a user and path with content and timestamps | One current note per user and path. A repeated create may overwrite it. |
| Reviewed correction | `str_replace` replaces one matching passage. `versions` returns the prior MemoryVersion with replacement time and session attribution | Old content remains in storage. Never rely on later correction to remove sensitive material. |

The T-47 draft (agent-chat-design, design/AGENT_RUN_RECORD.md) keeps run ID, parent, retry, requested and observed settings, status and pinned work in Atlas. The explicit calls above cannot establish which run, role revision, Git commit, task version, case hash, review pass or verdict produced a lesson. A native session ID cannot stand in for the run ID. The [development graph](DEVELOPMENT_GRAPH.md) derives these paths from reviewed T-47 extracts and Tasks history. Check those source records before accepting attribution. Context Graph stores only the explicit lesson and its corrections.

Exclude prompts, transcripts, tool payloads, model outputs, credentials, native memory files, raw imports and error dumps. The native Memory content field accepts arbitrary text. The desktop check constructs only a synthetic lesson from a fixed template and a random token. It passes that lesson to the native MCP memory tool with the create command. No gateway or general content filter is involved.

## Reproduce

Run with Docker and Python 3.14 from this worktree.

```sh
pilot=$(mktemp -d)
python3 -m venv "$pilot/venv"
"$pilot/venv/bin/pip" install sessions-graph==0.13.1 'memgraph-context-graph[mcp]==0.13.2' mcp==2.4.1 memgraph-toolbox==0.2.4
"$pilot/venv/bin/python" scripts/check-agent-memory.py
```

The script uses an ephemeral loopback port on a disposable Memgraph 3.15.0 container. Memgraph 3.6.0 failed on the text_search.search_all signature. Each MCP process gets a fresh home and config with capture connectors empty. Text recall must return only the corrected version and a second identity must get empty rows. The question is echoed in the response, so the test queries a different word from the marker.

## Reviewed lesson

Always consult the mandatory, version-controlled [product scope](../.ai/policies/ATLAS_PRODUCT_SCOPE.md). The [T-23 lesson](../.ai/lessons/T-23.md) is optional synthetic evidence explaining an earlier decision. If recall is missing, stale or inconsistent, follow the current rule. Bring a hosting or multi-user proposal to a human for review. Recall cannot revise policy.

Run this check alone with the virtual environment above.

```sh
"$pilot/venv/bin/python" scripts/check-agent-memory.py --lesson
```

Sessions Graph creates only the fixed T-23 note in a new disposable instance. A fresh MCP client queries `launcher` and checks the path and full text in the returned rows. This verifies retrieval only. The check neither tests an agent's verdict nor supplies the lesson to a blind review.

For the [development graph workflow](DEVELOPMENT_GRAPH.md), replace `--lesson` with `--lesson-desktop /path/to/second/atlas-worktree`. It checks the path and full lesson in the MCP tool results from Codex in this worktree and Claude Code in the second worktree. Both clients must be signed in.

### Promote a reviewed observation

Trace a proposed observation with `scripts/dev_graph.py FILE --runs runs.json --observation ID`. Follow each correction to the original task revision, run, commit and check. Stop on a missing link. Review scope, observation, reason, applicable principle, owner, review trigger and sources in Git before publishing. Run history, objective briefs and task status cannot publish lessons.

For the T-23 example, a Codex operator runs `"$pilot/venv/bin/python" scripts/check-agent-memory.py --promote-t23 SECOND_WORKTREE`. This explicitly promotes the v3 observation and applies the v6 correction in disposable Sessions Graph storage. The replay uses real Git changes with synthetic run IDs and task pins. Claude Code in the second Atlas worktree must retrieve the full corrected text and policy digest through MCP. The original version remains inspectable.

The evaluation harness prepares both review packets offline. Only pass two accepts the exact reviewed text and current principle digest. Missing, changed or stale recall leaves the mandatory scope intact. This check covers packet contents. The assessment itself belongs to the independent reviewer.

## Recovery

Run `scripts/check-agent-memory.py` without arguments in the pilot environment to check snapshot recovery. It copies the snapshot to a temporary directory and removes the original container and volumes. Recovery uses a fresh, empty instance with no indexes, preserves the filename and restores file ownership to the database user. A fresh MCP client must recall the correction and the history API must return the prior version.

For an independent check, compare the running Explorer's sorted `.current` JSON before and after the run. Also compare the file names, sizes and modification times under the native Codex memories and Claude project memory directories without reading their content. The recovery fixture needs no connection to Atlas and no native client settings. Only its own Docker container IDs and temporary files are used for recovery and cleanup.

### Interrupted reviews

For a reviewed case, `dev_events.save_attempt(path, run)` keeps a local JSON array readable by `dev_graph.py --runs`. Use a private file per review. Write the blind verdict first. An interrupted second pass stays pending in `review_state(path)`. Resume with a fresh run and request ID pointing to the last attempt via `continuesRunId`. Retain the original task pin and case hash. Resending the same request preserves one copy. A conflict requires rereading the original record.

Run `"$pilot/venv/bin/python" scripts/check_dev_recovery.py` to stop Tasks and memory separately on disposable infrastructure. It reconstructs evidence from Git, local attempts and a cached Tasks snapshot, replays writes after a lost acknowledgement and reloads the reviewed lesson once. Compare the recovered task revisions and source checks before acting. This fixture does not change the active catalog or enable automatic retries in the clients.

## Desktop acceptance

Run the additional check with signed-in Codex and Claude Code clients. Pass a second Atlas worktree root. Both clients run in read-only or tool-limited sessions with temporary MCP settings.

```sh
"$pilot/venv/bin/python" scripts/check-agent-memory.py --desktop /path/to/second/atlas-worktree
```

- The launcher compares Git common directories before configuring either operation. A fresh unrelated repository must fail both read and write selection and leave the graph unchanged.
- Codex in this worktree and Claude in the second each create a synthetic lesson through MCP. Each starts a fresh session to recall the other lesson by subject. A successful answer must contain the other writer's random token, withheld from the reader prompt.
- Distinct fake markers accompany the approved fields in the eight excluded input categories above. The check scans outgoing prompts, captured client output including recall, graph node and relationship properties, container logs and all files under the disposable pilot directory, including any logs or retry files. It does not induce retries or inspect provider infrastructure or global client logs.
- The first Challenger pass receives a synthetic question, the [Storefront case](../scripts/agent-evaluation/case-1.md) and product scope through the [evidence helper](../.ai/policies/ATLAS_ROUTING.md#delegation-limits). The result must contain neither excluded markers nor either stored token.

## Known limit

At ca66bb0 the T-23 Walkthrough used the same identity and database settings from an unrelated project. MCP returned the corrected lesson and Sessions Graph persisted `outside.md`. That result still applies when someone deliberately reuses the connection. Project keys are descriptive and the launcher only prevents accidental project selection. T-54's same-user access restriction is outside the desktop pilot. Defer authentication, authorization and stronger isolation to a hosted or multi-user design. Passing the desktop checks does not enable live capture.
