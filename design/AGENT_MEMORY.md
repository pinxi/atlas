# Development memory pilot

Synthetic fixtures only. Keep live capture disabled. The pilot never installs hooks, registers an MCP server with a native client or imports existing memories.

## Allowed records

Use [Sessions Graph](https://github.com/memgraph/ai-toolkit/tree/82c11af5b12483e01797c756e1678dc9104187d5/context-graph/sessions-graph) for explicit writes. The pilot has fixed inputs and no general ingestion endpoint.

| Input | Native representation | Limit |
|---|---|---|
| Session start event | `record_session_start` links a User via HAD_SESSION to a Session with session_id and project_key | Session identity can span multiple executions. Project is descriptive. |
| Reviewed lesson | `memory_store(user_id, session_id).create` writes a Memory under a user and path with content and timestamps | One current note per user and path. A repeated create may overwrite it. |
| Reviewed correction | `str_replace` replaces one matching passage. `versions` returns the prior MemoryVersion with replacement time and session attribution | Old content remains in storage. Never rely on later correction to remove sensitive material. |

The T-47 draft (agent-chat-design, design/AGENT_RUN_RECORD.md) keeps run ID, parent, retry, requested and observed settings, status and pinned work in Atlas. The explicit calls above cannot establish which run, role revision, Git commit, task version, case hash, review pass or verdict produced a lesson. A native session ID cannot stand in for the run ID. Keep the execution record and evidence outside the graph. No schema extensions in this pilot.

Exclude prompts, transcripts, tool payloads, model outputs, credentials, native memory files, raw imports and error dumps. The native Memory content field accepts arbitrary text. Only the fixed synthetic lesson and its correction are exercised. An approved input boundary and a check before recall remain necessary.

## Reproduce

Run with Docker and Python 3.14 from this worktree.

```sh
pilot=$(mktemp -d)
python3 -m venv "$pilot/venv"
"$pilot/venv/bin/pip" install sessions-graph==0.13.1 'memgraph-context-graph[mcp]==0.13.2' mcp==2.4.1 memgraph-toolbox==0.2.4
"$pilot/venv/bin/python" scripts/check-agent-memory.py
```

The script uses an ephemeral loopback port on a disposable Memgraph 3.15.0 container. Memgraph 3.6.0 failed on the text_search.search_all signature. Each MCP process gets a fresh home and config with capture connectors empty. Text recall must return only the corrected version and a second identity must get empty rows. The question is echoed in the response, so the test queries a different word from the marker.

## Recovery

The same check creates a native snapshot of the disposable atlas_memory instance and copies it to a temporary directory. It removes that instance and its anonymous volumes before starting a second container. The target must have no nodes. Leave its schema empty too, because creating indexes first makes Memgraph reject recovery. Copy the original snapshot filename, give the container's database user ownership of that copy and recover without FORCE. A fresh MCP client must recall the correction and the prior version must remain available through the history API.

For an independent check, compare the running Explorer's sorted `.current` JSON before and after the run. Also compare the file names, sizes and modification times under the native Codex memories and Claude project memory directories without reading their content. The fixture needs no connection to Atlas and no native client settings. Only its own Docker container IDs and temporary files are used for recovery and cleanup.

## Isolation still to verify

The MCP recall tool takes a question and uses the configured user across projects. Anyone with the same connection and identity can attempt the same operations. Loopback binding does not restrict local worktrees. Test an unrelated working directory with that identity and attempt both operations before accepting T-23. A successful unrelated read or write blocks live capture. A passing different-user check alone cannot establish project isolation, Codex and Claude interoperability, excluded marker containment or a blind first Challenger pass.
