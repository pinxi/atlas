# Chat helper

The Atlas web chat needs Claude Code's sign-in, which lives on the operator's machine and not in
Docker. [`scripts/atlas-chat`](../scripts/atlas-chat) is a small local program that starts read-only
runs for the page. It is for one operator on a trusted desktop.

## Start and stop

```sh
just chat                                            # Atlas at http://127.0.0.1:18081
ATLAS_URL=http://127.0.0.1:18085 just chat --no-open # another Atlas, print the link only
```

It needs Python 3.11+ and a Claude Code claude.ai sign-in. It listens on 127.0.0.1:18099 (`--port`),
prints `{atlas}/#chat=PORT.TOKEN`, and stops with Ctrl-C. On macOS it also opens that link in the
default browser, ignoring `$BROWSER`. Elsewhere, open the printed link yourself. `--data` is required and names
the catalog's class in [routing](../.ai/routing.toml); `just chat` passes `synthetic`. `--origin URL`
allows one more loopback Atlas. Without the helper, Atlas works as before.

## What the page relies on

Every request sends `Authorization: Bearer TOKEN`. POST bodies are `application/json`.

| Request | Answer |
|---|---|
| `GET /status` | `{dataClass, clients: {claude, codex: {available, version, reportsSpecialists, reason}}}` |
| `POST /runs` `{chatId, scope, question, client}` | NDJSON events. Closing the connection stops the run |
| `POST /runs/{id}/stop` `{}` | `{id, status, result}`, returned after the processes are gone |

The page must abort its request on `pagehide`. Otherwise the browser's back/forward cache keeps the
run alive for about a minute.

`chatId` is 8 to 64 letters, digits, `-` or `_`. `scope` is a record key in the current catalog.
`question` is at most 4 KiB. A refusal is `{error}` with 400, 401, 403, 404, 409 (chat busy or client
unavailable), 411, 413, 415, 429 (two runs active), 500 (end not confirmed), 502 (Atlas unavailable)
or 503.

| Event `type` | Fields |
|---|---|
| `run` | `id, parentRunId, continuesRunId, client, agent, status, startedAt, endedAt, model, requestedModel, requestedEffort, result`. Sent again on each change. Replace by `id` |
| `activity` | `runId, text`. Written by the helper from the tool and record names |
| `answer` | `runId, sequence, summary, known: [{text, refs, supported}], unknown: [string]`. Only for a Finished run |
| `heartbeat` | none. Ignore |
| `end` | `runId, status, result`. Always last |

Names and status follow the [run record](AGENT_RUN_RECORD.md). A run with a `parentRunId` is a
specialist. An empty `agent` means the client did not identify it: show attribution as unknown.
`result` is a short helper-written reason. Render every string as text, including record names and
keys, and build links from `refs` with the page's own routes. `supported: false` means no ref
survived: each must be a catalog record that a tool returned during that run.

A follow-up in the same `chatId` resumes the Claude session if the previous run Finished. After a
Stopped run it resumes the last Finished one. After a Failed run it starts fresh, even though
`continuesRunId` still names the earlier run.

Every role runs at medium effort, to keep answers quick, although routing lists high for some.

**Interim until T-50:** the helper assigns run IDs and keeps chats and runs in memory. They are lost
when it restarts, IDs start again at RUN-1, and the token changes.

## Protections

- **Web pages:** loopback only; exact `Host`, configured `Origin` and a new 256-bit token are checked
  before any body is read. Only configured origins pass a preflight.
- **No write path:** the session has the Agent tool and three catalog tools that only GET
  `/api/explorer`. Specialists have only the three tools. Command lines are fixed; the question
  travels on stdin as data and there is no shell.
- **First event:** the run is killed unless its tools, agents, MCP server, permission mode and key
  source (`none`) are the expected ones, and on any other tool call later.
- **Keys and settings:** the CLI gets only `HOME, USER, LOGNAME, PATH, LANG, TMPDIR` plus constants
  that turn off built-in agents, background tasks, memory, CLAUDE.md and claude.ai connectors. User,
  project and local settings are not loaded. `claude auth status` must report a claude.ai sign-in.
- **Cleanup:** stop, disconnect, 5 minutes, 8 MiB of output (1 MiB per line), shutdown and a killed
  helper all end the process group and tracked descendants (SIGTERM, 3 s, SIGKILL). `Stopped` is
  reported only after that is confirmed.
- **Logs:** start, run ID, client, status and duration only.

## Codex is off

Probed with codex-cli 0.153.4 against a local stand-in: with shell, apps, web, hooks and memories
disabled it still offers `apply_patch` (blocked by the read-only sandbox, but offered), a script tool,
MCP resource tools and others, and it sends `~/.codex/AGENTS.md`. Its MCP tools did run without any
approval setting. `codex exec --json` does not report specialists. The experimental `codex app-server`
does separate their threads and has not been evaluated. Codex is off because its tool set cannot be
reduced to the allowed one. Probe again before turning it on.

## Known limits

- Script running on the Atlas origin, or another program running as the operator, can use the helper
  to start bounded read-only runs.
- Other local accounts can see prompts, models and session IDs in the process list, but never the
  token or question.
- Questions and catalog facts go to Anthropic. Claude Code keeps each chat's session under
  `~/.claude/` after the helper exits.
- A process that leaves the group and loses its parent within a second of starting could be missed.
  Killing the helper and its guard with SIGKILL at the same instant leaves the CLI running. Killing
  the helper alone can leave an empty directory in `$TMPDIR`.
- Refs are checked against the catalog as it was when the run started.
- Wording in an answer is the model's. The helper checks refs, not whether the text is correct.
