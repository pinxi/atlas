# Agent run record

Proposal for T-47. None of this is implemented. It gives chat, memory and evaluation one way to identify agent work.

## What a run is

A run is one agent carrying out one request, from accepting it until it returns a result, fails or is stopped.

- A follow-up, retry or resume is a new run that names the earlier one in `continuesRunId`. An Atlas chat is that chain.
- A session is the provider's saved conversation and may serve many runs. A process is how the helper executes runs and may contain several agents. Neither is a run.
- Each specialist has its own run with `parentRunId` set to the orchestrator's run.
- Atlas assigns the ID when the record is created. The helper creates a top-level run before starting the process and does not start one without an ID.
- The helper creates a specialist run when the stream shows the dispatch. Claude Code marks subagent messages with [`parent_tool_use_id`](https://code.claude.com/docs/en/headless.md). Whether Codex attributes subagents is unverified (T-48). Without attribution, only declared specialist runs exist. What the client's stream supports, not a field, decides when the chat says "Specialist activity not reported". A missing specialist run alone does not mean none was used.

A session started outside Atlas records its own run, with only `client` if that is all it knows. It records one per request it links to work, not one per message.

## Fields

Write calls also carry `requestId` and the expected record version, as [work writes](TASKS_API.md) do. `recorder` says how far to trust the rest: `helper` values come from what it launched and saw, and `session` values are declared by the caller. Neither is authenticated. Unknown stays empty, never inferred.

| Field | Meaning | Source | Empty |
|---|---|---|---|
| `id` | Stable ID such as `RUN-101` | Generated | No |
| `recorder` | `helper` or `session` | Declared by the writer | No |
| `client` | `codex` or `claude`, whichever ran the work. It is also the `provider` label on the run's work activity | Observed by helper, else declared | No |
| `agent` | Role, such as `atlas_engineer`. Claude's hyphenated names are saved with underscores | Declared | Yes |
| `parentRunId` | Run that dispatched this one | Declared, or observed in the stream | Yes |
| `continuesRunId` | Run this one follows | Declared | Yes |
| `sessionRef` | Provider session or thread ID | Observed or declared | Yes |
| `workedOn` | Task or objective IDs, each with the version the run started from | Declared | Yes, as `[]` |
| `status` | `Running`, `Finished`, `Failed` or `Stopped` | Observed or declared | No |
| `startedAt`, `endedAt` | UTC time Atlas saved the start and the end | Generated | `endedAt` while Running |
| `requestedModel`, `requestedEffort` | What was asked for | Declared | Yes |
| `model`, `effort` | What the client reported. Neither client is known to report effort, so `effort` is normally empty | Observed, or declared by a session | Yes |
| `result` | Short summary of the outcome, or the reason for a failure | Declared by the writer | Yes |

A specialist that shares its parent's session leaves `sessionRef` empty. Times are not measured durations, and a replayed end can be late.

## Status

`Running` moves once to `Finished`, `Failed` or `Stopped`. An ended run never changes.

- `Finished` means a successful end was reported. It does not meet a criterion or change a task. Evidence on the task and the orchestrator's check still decide that.
- `Failed` covers an error, an incomplete stream or a lost end.
- `Stopped` means someone asked and the end was confirmed. Running specialists under a `Stopped` run become `Stopped` without their own confirmation. This overrides the lost-end rule, so the helper does not mark them `Failed` while the stop is pending.
- The helper holds an end report while Atlas is down and replays it. On clean shutdown and on start, it first replays what it holds, then ends any surviving process and marks its remaining runs `Failed` with the result `End not observed`.
- While no helper is connected, the chat shows its `Running` runs as "Status unknown", never as working. This is not a saved status.
- A session-recorded run has no helper watching it and may stay `Running` until that session or the operator closes it. If the operator closes it without a reported end, it is `Failed` with `End not observed`. The chat labels it as reported by the session.

## Links

| Link | Stored once as | Shown as |
|---|---|---|
| Created from | A new `runId` request label on work writes. The version 1 activity entry holds it, so it names the run that first created the item | On the task or objective |
| Worked on in | `workedOn` on the run | Runs that name the task or objective |

Activity is append-only, so Created from cannot be edited later. The same label on later entries shows which run saved each version. Creating an item does not by itself count as working on it.

A question has `workedOn: []` and creates nothing. One task can appear in many runs, and one run can name many items. Entries can be added while Running but not removed or repinned. The version stays the one the run first read, even after the run saves a newer one. A person creating work by hand leaves Created from empty.

## What is never stored

No prompts, messages, model output copied from the stream, reasoning, tool input or output, error dumps, raw imports or credentials. `result` is a sanitized summary of at most 2,000 bytes. Longer evidence stays with its owner and is referenced from the task. Atlas can enforce size and field names but cannot judge whether text is sanitized.

Accepted: after the session ends, Atlas keeps only a question's short `result`, unless the user asks to save the answer as task evidence. Page scope is not on the run, so there is no per-page chat history.

`sessionRef` is an opaque ID of at most 200 bytes. It is not a file path, transcript path, URL or token, because those expose local or secret data or imply access from elsewhere. It only helps on the machine that holds the session. Claude [documents this](https://code.claude.com/docs/en/agent-sdk/sessions.md). A missing or unusable reference disables resume and nothing else.

## Retries and history

Follow the work API for `requestId` replay and conflicts. Keep one current record and an append-only entry per accepted write. `sessionRef` and the observed settings can be filled once. The identity, links to earlier runs, requested settings and start time never change.

A retried write reuses its `requestId`. A substituted provider is a new run, with its own `client` and requested settings, and it must set `continuesRunId` to the failed run.

Creating a task or objective takes its `requestId` from the user's request, not the run. An Atlas chat supplies a request ID and resends it on retry. A session outside Atlas picks one for each request and reuses it. A request that creates several items numbers them, such as `REQ-7/1` and `REQ-7/2`.

- Before creating, look in activity for that request's IDs. Use any item there, even if you would now word it differently. Give a missing item the next unused number.
- A 409 for a creating `requestId` means the same: the item exists. The [compared request](../api/explorer/work.go) includes `runId` and wording, so read activity and use it.

## Storage

Runs belong in PostgreSQL beside work items and their activity, with the same backup and reset. They never enter the catalog journal or Memgraph. A reset removes the records and their links but not the sessions saved by the clients.

Consumers add fields, or appended rows keyed by the run ID. None defines a second run identity, and run facts do not go into a task's `refs`. Anything learned after a run ends is an appended row.

## How a session learns its reference

| Client | Status |
|---|---|
| Claude Code | Documented: [`CLAUDE_CODE_SESSION_ID`](https://code.claude.com/docs/en/env-vars.md) in shell, hook and local MCP subprocesses, and `session_id` in [hook input](https://code.claude.com/docs/en/hooks.md). Observed once: a subagent's shell held its parent's ID |
| Codex | Documented: `session_id` in [hook input](https://learn.chatgpt.com/docs/hooks.md), with subagents reporting the parent's. `codex exec --json` reports [`thread_id`](https://learn.chatgpt.com/docs/non-interactive-mode.md) |
| Codex, unverified | The installed 0.153.4 binary contains `CODEX_THREAD_ID`. The pages checked do not document it and it was not exercised. It is also unverified that hook `session_id` equals `thread_id` |

A session that cannot read an ID leaves it empty. Whether desktop and command-line sessions can resume each other is for T-50 to test.

## Example

Synthetic values. Empty strings mean unknown or not applicable.

```json
[
  {
    "id": "RUN-101", "recorder": "helper", "client": "claude", "agent": "atlas_orchestrator",
    "parentRunId": "", "continuesRunId": "", "sessionRef": "synthetic-session-0001",
    "workedOn": [{"id": "T-900", "version": 2}], "status": "Finished",
    "startedAt": "2030-01-01T10:00:00Z", "endedAt": "2030-01-01T10:04:00Z",
    "requestedModel": "synthetic-model", "requestedEffort": "medium",
    "model": "synthetic-model", "effort": "",
    "result": "Listed two synthetic callers. One remains unconfirmed."
  },
  {
    "id": "RUN-102", "recorder": "helper", "client": "claude", "agent": "atlas_discovery",
    "parentRunId": "RUN-101", "continuesRunId": "", "sessionRef": "",
    "workedOn": [{"id": "T-900", "version": 2}], "status": "Finished",
    "startedAt": "2030-01-01T10:01:00Z", "endedAt": "2030-01-01T10:03:00Z",
    "requestedModel": "", "requestedEffort": "",
    "model": "", "effort": "",
    "result": "Matched one synthetic caller."
  }
]
```

## Against T-25

| T-25 needs | Here | T-25 still adds |
|---|---|---|
| Run ID | Covered | Nothing |
| Agent and revision | `agent` | Role file revision, as a field |
| Task and evidence version | `workedOn` for input, `runId` on activity for saved versions | Evaluation case, pass and case hash, as fields |
| Git commit | No | Starting commit, as a field |
| Available provider settings | `client`, requested and observed model and effort | Nothing |
| Outcome | `status` and `result` | Verdict or score as appended rows, apart from `status` |
| Sanitized observations or corrections | Only `result` | Appended rows |
| Rejection of unapproved fields | Fixed field list, unknown fields rejected | Enforcement and tests, including for its own additions |
| Deduplicated retries | `requestId` rule | Enforcement and tests |
| No raw session content | Covered | Tests |

In [`atlas-agent`](../scripts/atlas-agent) output, `client` is the caller, so a run's `client` comes from the route's `provider`. Only a summary of a T-9 verdict fits `result`.

## Where later tasks strain it

- T-26: a lesson can cite a run ID. Its scope, correction history and pass-two restriction belong to the lesson.
- T-27: there is no pending run status. An interrupted second pass is a `Failed` run, the evaluation stays pending, and resuming creates a run. A session outside Atlas continues without links.
- T-46 and T-49: a reopened chat has no messages to redraw, and live "doing what" text is discarded.
- T-48: one process may hold several agents, so stopping a single specialist may be impossible. Evidence runs through `atlas-agent` disable session persistence, so their sessions cannot be resumed.
- T-50: keep the page in the task's `refs`.
- T-51: `result` is not the objective's shared notes. Build briefs from pinned task versions.
- T-52: add worktree name, branch, resulting commit and approval as appended rows, never machine paths.

## Challenge findings

| Finding | Resolution |
|---|---|
| Retries duplicate tasks | Accepted, remedy changed to a request-based `requestId`. Comparing without `runId` was declined: a new run rewords the task |
| No extension rule | Accepted |
| Specialist stop is ambiguous | Accepted: `Stopped` |
| Runs may never end | Accepted |
| Observed `effort` is never reported | Removal declined: T-25 asks for available settings |
| `client` duplicates `provider` | Changed: `requestedProvider` also removed |
| Substitution hides the failed route | Accepted |
| Answers are not kept | Accepted consequence |
| Times are not durations | Accepted |
