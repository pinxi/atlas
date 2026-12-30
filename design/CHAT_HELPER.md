# Chat helper

The Atlas web chat needs Claude Code's sign-in, which lives on the operator's machine and not in
Docker. [`scripts/atlas-chat`](../scripts/atlas-chat) is a small local program that starts read-only
runs for the page and records them in Atlas. When the operator asks for work, it can also save new
Backlog tasks and objectives. When the operator chooses it on a saved Development task, an agent can
[change code](#code-changes) in a separate copy. It is for one operator on a trusted desktop.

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

The chat heading shows what the question is about. Selecting an application component or a
Data Explorer record scopes chat to that selection. A Blueprint link without a version uses the
preferred version. In Tasks, open a task or objective to ask about it. Backlog filtering runs
locally and needs no helper.

New work waits in Backlog by default. Use **Start** on a saved task, or select **Start after creation**
before sending a request. Typing `Create and start a task: <description>` selects that checkbox.
You can clear it before sending. Immediate start requires one confirmed new task at version 1,
with its creation run verified, no blocker and all prerequisites done. A retry never starts work
automatically. Development starts a code change in a separate copy when available. Architecture
starts an analysis. Neither approves a merge. If the original request mentions “Architecture” but
the new task is Development, the creation card refuses to start code. Review the task and choose
**Change code** there if that was your intent.

## What the page relies on

Every request sends `Authorization: Bearer TOKEN`. POST bodies are `application/json`.

| Request | Answer |
|---|---|
| `GET /status` | `{dataClass, clients: {claude, codex: {available, version, reportsSpecialists, reason}}, canCreateWork, workReason, sharesNotes, changesCode, changesReason}` |
| `POST /runs` `{chatId, requestId, mode, scope, question, client}`, optional `continuesRunId`, `objective` and `createdTeam` | NDJSON events. Closing the connection stops the run |
| `POST /runs/{id}/stop` `{}` | `{id, status, result}`, returned after the processes are gone |
| `GET /changes/T-n` | `{change, canStart, reason}`. See [Code changes](#code-changes) |
| `POST /changes/T-n/{approve, reject, update, preview, preview-stop}` `{commit}` | `{change}` at once. Read it again until `busy` is empty |

For a fresh start from a creation result, send `createdTeam` in a new chat with a new request ID.
Use `Development` with `mode: "change"` or `Architecture` with `mode: "developer"` for analysis only.
A fresh analysis has no catalog tools and cannot propose or save additional work.
The helper rechecks the team, version, status, blocker and prerequisites against Tasks at admission.
It refuses a stale start with HTTP 409. Ordinary questions and code changes omit this field.

`sharesNotes` is true when this helper and Atlas support [shared notes](#shared-notes). Send `objective`
only then, because an older helper refuses unknown fields.

The page must abort its request on `pagehide`. Otherwise the browser's back/forward cache keeps the
run alive for about a minute.

`chatId` and `requestId` are 8 to 64 letters, digits, `-` or `_`. `requestId` is new for each question
and the same on Retry. It cannot start with `evidence-`. `scope` is a record key in the current
catalog, `developer` for new work or a saved `T-n` or `OBJ-n`. `objective` goes with a `T-n` and must link it. `question` is at most 4 KiB. A refusal is `{error}` with 400, 401,
403, 404, 409 (chat busy or client unavailable), 411, 413, 415, 429 (two runs active), 500 (end not
confirmed), 502 (Atlas unavailable or did not record the run) or 503.

Every request requires a mode that matches its scope (400 on mismatch). Start a new `chatId`
when switching modes, tasks or objectives (409 on reuse). Reload older pages after updating the helper.

| Mode | Scope | Access |
|---|---|---|
| `atlas` | Catalog record key | Catalog questions and architecture specialists. No work proposals or task notes. |
| `developer` | `developer`, `T-n` or `OBJ-n` | Find work and propose Backlog items. A saved scope adds shared notes. No catalog retrieval. Answer sequence is 0. |
| `change` | Development `T-n` | [Code changes](#code-changes) on a separate copy. The task controls continuation. |

| Event `type` | Fields |
|---|---|
| `run` | `id, version, parentRunId, continuesRunId, client, agent, workedOn, status, startedAt, endedAt, model, requestedModel, requestedEffort, result`, `resumed` once known, and on the chat's own run `recorded` (saved in Atlas) and `canCreateWork` (Developer only). Sent again on each change. Replace by `id` |
| `notes` | `runId, open, objective, tasks, truncated, reason`, once after the first `run`. See [Shared notes](#shared-notes). Not sent for a catalog record |
| `activity` | `runId, text`. Written by the helper from the tool and record names |
| `answer` | `runId, sequence, summary, known: [{text, refs, supported, basis}], unknown: [string], traces`. Only for a Finished run. See [Changed and retained paths](#changed-and-retained-paths) |
| `work` | `runId, items: [{id, kind, title, status, version, created}], error, unconfirmed`. After `answer`, when there are items or an error to show. `created: false` means an earlier attempt at this request saved it. `unconfirmed: true` means Atlas may hold items not listed |
| `heartbeat` | none. Ignore |
| `end` | `runId, status, result`. Always last |

Names and status follow the [run record](AGENT_RUN_RECORD.md). A run with a `parentRunId` is a
specialist. An empty `agent` means the client did not identify it: show attribution as unknown.
`result` is a short helper-written reason. Render every string as text, including record names and
keys, and build links from `refs` with the page's own routes. `supported: false` means no ref
survived: each must be a catalog record, task or objective that a tool returned during that run, or
one in `scope` or the notes. `basis` is `catalog`, or `work` when only tasks or objectives support the
entry: that comes from saved work and was not checked in the catalog. It is empty without refs.
`summary` is the whole direct answer. The page shows it first and keeps `known` and `unknown` in closed
panels with their counts and any unsupported facts.

A follow-up in the same `chatId` resumes the Claude session if the previous run Finished. After a
Stopped run it resumes the last Finished one. After a Failed run it starts fresh, or from the
request's `continuesRunId`. That names a Finished top-level chat question in the same mode and work
context. A chat's own finished session comes first. A different context is refused (409). Missing
sessions and older sessions without a mode marker start fresh with `resumed: false`.

Every role runs at medium effort, to keep answers quick, although routing lists high for some.

### Changed and retained paths

`trace_use` answers which Products a record uses, who shares it and who a change affects. It reads
`GET /api/decisions/evidence` at the run's catalog sequence. A Platform also covers its parts, because
consumers bind to those. `traces` holds what it returned, up to four, copied by the helper and never
written by the model:

`{subject, comparison, connections: [{from, to, access, selectedBy, basis, change}], uses: [{from, through, product, selectedBy, basis, change, before}], gaps, issues, proposals: [{key, status}], truncated}`

`basis` is `declared` or `derived`. `proposals` lists each unreleased Contract that names the record, its
parts, a Blueprint that includes it, a record or service on its paths or a service it connects to, so an answer cannot miss one. Records the facts cite come first.

| `comparison` | `change` says |
|---|---|
| `{}` | Nothing. These are today's selections |
| `{contract, status, baseline}` | What a proposal would do: `kept`, `lost`, `added` or `changed`. A binding the API reports as unsupported is `lost` |
| the same with `status: Released` | How today differs from the release |
| `{without}` | What happens if that access went away. An assumption, not a proposal |

A follow-up goes to the same session, so "it" can mean the last subject. The model must ask when two
readings would differ. Each record has its own chat, so another page starts from its own scope. When the
catalog changed since the last answer, the packet has `previousSequence` and the page says so.

## Code changes

`mode: "change"` on `POST /runs` starts one agent on one saved Development task that is not Done or
Cancelled. Only the page's explicit control sends it. A question, a chip or the model cannot.

- **Agent:** `atlas_frontend` when it owns the task, else `atlas_engineer`, with the routing model. It has no
  specialists and no Mobbin access. It can run for 30 minutes. Closing the page does not stop it.
- **Separate copy:** a Git worktree on branch `chat-T-n` (then `chat-T-n-2`), from local `main`, under
  `~/.local/state/atlas-chat/changes/HOST-PORT/T-n/`. A task has one open change. Later requests continue it,
  in the last finished session.
- **Saving:** the helper commits after every run, also a stopped or failed one. Edits left by a killed helper
  show as `unsaved` and are committed when the change continues. Files Git ignores are listed, never committed.
- **Checks:** web type-check and build, and Go vet and tests, in containers. The agent can start the same ones.
  The helper runs them again on the commit. `unchecked` lists other changed files. Browser tests, database
  tests and Python tests are not run.
- **Preview:** a disposable Atlas with sample data, in the change’s own Kubernetes namespace. The main checkout runs the preview launcher and forwards only its web service to loopback. A new commit, approve,
  reject or closing the helper removes it.
- **Approve:** takes `.git/atlas-integrate.lock` and fast-forwards local `main` to exactly the commit the page
  showed. It refuses when `main` has newer work, edits are unsaved or local edits in the main checkout are in the
  way. It never replaces an ignored file of yours. The task moves to Verification with the commit, run and checks as evidence. Failed checks do not
  block it, but the page says so. A Done or Cancelled task only gets the evidence.
- **Update:** merges newer `main` into the change and checks again. On a conflict nothing changes, and the next
  request gives the conflict to the agent.
- **Reject:** removes the copy and keeps the branch. Delete it with `git branch -D chat-T-n`. A copy that is not
  safe to read stays where it is, and the page says where.
- **Clean-up** that was cut short is finished when the helper restarts. A change merged by hand is also tidied.
- **One helper** per Atlas can change code. A second one says so and leaves the first one's work alone.
- **Push:** there is no request for it. Pushing `main` is a separate decision outside the chat.

`change` is `{task, state, branch, path, runId, base, commit, running, busy, error, files, hidden, checks, unchecked,
behind, conflicts, unsaved, preview, canApprove, why, mergedAs, ignored, more, ended, outcome}`. `more` names the
`hidden` files. `ended` is how the last run ended. `state` is `open`, `merged` or `rejected`.
A code change run also sends `{type: "change", runId, change}` as it moves on, and
`{type: "outcome", runId, summary, done, unfinished}` in place of `answer`. The model writes the
outcome. The files and checks come from Git and the containers.

What limits the agent:

- Claude Code's sandbox, required to start, keeps commands to writing in the copy and its own temporary
  folder, with no network, local ports, Docker or keychain, and no reading of the home folder or main checkout.
  Permission rules hold the file tools to the same two folders. Approval prompts are refused.
- The copy's `.git` file is away during a run. Claude Code would otherwise add rules for every worktree, and
  with about 15 no command can start. Read-only Git works with an explicit folder.
- The helper names the Git folder itself, turns off hooks and file monitors, and refuses a copy that holds
  another repository, in any folder, or a link that leaves it. The next run is told to remove it. It takes the Compose file from `main`.

Checked on 2026-12-29 with claude 2.1.220 on macOS. Repeat the self-test after a Claude Code update.

## Saved runs and work

The helper creates a run in Atlas before it starts the CLI and does not start without one. It records
specialists as the stream names them, and `sessionRef` once the CLI confirms it. `result` is written
by the helper. No question or answer is saved. If Atlas misses a specialist, the page still shows it
with an ID such as `RUN-5.2`.

If Atlas is down when a run ends, the helper holds the end and resends it. Open runs and held writes
are in `~/.local/state/atlas-chat/runs-HOST-PORT-HELPERPORT.json` (0600), without questions or answers.
The next helper with the same Atlas and port sends what is held, then marks what is left `Failed`
with `End not observed` and any items the run created. It first checks that Atlas still has the
same run, by recorder, status and start time, so a reset never makes it end another run.

Only a Developer answer can include a work proposal, which the helper saves: one task, or one objective with up
to six tasks. After a successful run has ended and its processes are gone, the helper keeps the
allowed fields, sets the rest and saves to Backlog. A stop before then saves nothing. The activity
"Saving to the backlog" marks that point, and a stop after it is ignored. Request IDs are
`chat-{requestId}/1` and so on, and each item's activity summary says "Created from chat, 1 of 4".
Retry completes the first proposal, whatever the model says the second time. For an interrupted save,
the tab can remember one pending request ID per scope in session storage. It saves no question.
After reloading, return to that scope and select **Retry** to send a generic status question with
the same request ID. Reloading alone sends nothing. A successful retry or a helper change clears
the marker. After a helper restart
that proposal is gone, so Retry creates nothing if the request already has items. It shows them and
says how many are missing. Only a confirmed partial save from an earlier helper sends
`retryable: false` on the `work` event. Hide Retry in that case.

With an Atlas that has no `/api/runs`, chat answers questions with runs in memory, as before, and
`canCreateWork` is false. The helper asks once, so restart it after updating Atlas.

### Manual closure

Only the orchestrator can recommend closure after a status assessment or review of a completed
work cycle. It must ask the operator to close the item in the answer and explicitly return
`closeReview` with `after` (`status` or `cycle`), `id` and `version`. The helper forwards only
`answer.closeReview: {id, version}` matching the open Development item the run reviewed. The page
checks that revision again before offering manual actions. A fresh chat, an ordinary answer, a
finished code run and merge approval do not request closure. The recommendation writes nothing.

## Shared notes

A chat on a task or objective starts with what the objective's other tasks have saved. Fixed code
takes it from one `GET /api/work` response. No model writes it. Each linked task is
read from activity at the version the objective pins, so the objective's ID and version reproduce the
notes. If the live task is newer, `latest` gives its version and status only.

- **Objective:** the one in `scope`, the request's `objective`, or the only one that links the task.
  With none or several, `objective` is `null` and `reason` says why. The run's `workedOn` pins it.
- **Objective fields:** `id, version, title, status, description, criteria, decisions, results, questions`.
- **Open item:** `open` is `{id, version, pinned, cut}`. `scope` holds this item as it is now, with its own
  `decisions` and `questions`. `pinned` is the version the objective uses, or `null`. Long fields in
  `scope` keep their end and start with `[earlier text cut]`, and then `cut` is true.
- **Task fields:** `id, version, title, status, decisions, results, questions`, and `latest: {version, status}`
  when there is one. The task in `scope` is left out. If activity lacks the pinned version, `results` says so.
- **Lines:** evidence starting `Decision:` or `Open question:` goes to `decisions` or `questions`, and
  the rest to `results`. A blocker, and the next action unless Done or Cancelled, are questions
  starting `Blocker:` and `Next action:`. A quoted line starting `>` always goes to `results`, and the
  page quotes every answer it saves, so an answer cannot become a decision.
- **Limit:** 12 KiB. Cuts keep the newest text. Results are cut first and start with
  `[earlier text cut]`. Then long lines end in `[cut]` and lists start with `[3 earlier not shown]`. If
  the first tasks are left out, `reason` counts them. `truncated` is true for any of these.

The notes go with every question about a saved work item, and the model is told that the newest replace earlier ones and any
answer based on them. A resumed chat still holds its earlier messages, so start a new chat to leave
them behind. Neither Atlas nor the helper stores the notes, but Claude Code keeps each chat's session,
including them, under `~/.claude/`.

The helper keeps the mode and, for Developer, the scope and objective ID in `sessions/ID.objective`
to ensure that a saved run can only resume in the same context after a restart.

## Protections

- **Web pages:** loopback only; exact `Host`, configured `Origin` and a new 256-bit token are checked
  before any body is read. Only configured origins pass a preflight.
- **No write path for the model:** Atlas has the Agent tool and four catalog tools that only GET
  `/api/explorer` or `/api/decisions/evidence`. Specialists have only those four. Developer has only `find_work`, which GETs `/api/work`.
  Command lines are fixed apart from the session ID; the question travels on stdin as data and there
  is no shell.
- **One write function:** it can only POST a run to `/api/runs`, a new Backlog item to `/api/work`, or the
  progress of a task whose code change the operator started or approved, with fixed fields, on the configured
  loopback Atlas. It cannot close an item.
- **Own sessions only:** a saved reference must be a UUID with a directory the helper left under
  `~/.local/state/atlas-chat/sessions`. The CLI must then report that same session.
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

Chat refuses Codex requests before launch. Run `python3 -B scripts/agent-evaluation/probe_codex.py`
to inspect the review launcher's synthetic request against a local stand-in. With codex-cli 0.153.4,
an isolated home excluded the global instruction but still offered `apply_patch` and `exec` outside
the chat allowlist. The probe ends before inference and does not demonstrate a successful write.
The earlier `codex exec --json` trial did not identify specialists. Before enabling Codex, verify
the allowed tools and check that a request to edit a file and create a task leaves both unchanged.
Show specialist names only when the client reports them.

## Resuming sessions elsewhere

Checked with claude 2.1.220 and codex-cli 0.153.4 on throwaway sessions. "Opened" means the CLI
accepted the session without a model call.

| From | To | Result |
|---|---|---|
| Claude CLI (`-p`) | Helper's kind of session | Resumed from the same directory. Recall was not shown: the model declined to repeat a code word. The helper allows only sessions it started |
| Helper | Claude CLI (`-p --resume ID`) | Opened. A CLI-started session the helper had continued also resumed and recalled the helper's turn |
| Claude CLI, another directory | Claude CLI | Refused by 2.1.220. [Newer versions](https://code.claude.com/docs/en/sessions.md) document searching all projects |
| Claude CLI | Claude desktop | [Documented](https://code.claude.com/docs/en/desktop.md): `/resume`, or `claude --desktop --resume ID` from 2.1.285. Not tried. Unknown for `-p` sessions |
| Claude desktop | Claude CLI | Documented for a session that began in the CLI. Unknown for one started in the desktop app |
| Codex CLI (`exec`) | `codex exec resume ID` | Works, also from another directory |
| Codex and ChatGPT desktop | Codex CLI, or the reverse | Unknown. The [documented](https://learn.chatgpt.com/docs/reference/commands.md) `codex://threads/ID` opens a local chat, but the pages checked do not say whether that covers CLI sessions |

To open a chat in a terminal, run `claude --resume ID` in
`~/.local/state/atlas-chat/sessions/ID`, where ID is the run's `sessionRef`. That session has the
terminal's own tools and permissions, not the limits above. The interactive terminal was not tried.

## Remove a saved chat

Stop all helpers, including older versions, and close any terminal using the session.
Run `scripts/atlas-chat sessions` to list chat IDs (the run's `sessionRef`) and local modification times.
Use `scripts/atlas-chat sessions --remove ID` and type the full ID again to confirm permanent removal.
This removes the local Claude transcript, its specialist files and the helper's resume state.
Other sessions, Atlas runs and saved work remain. Atlas never expires chats automatically.
The command checks the recorded directory and session ID. It skips unverified transcripts and
separate code-change sessions that run in worktrees. Only updated helpers hold the cleanup lock.

## Known limits

- Containers that build or check a change run its code with network access, so that code can reach local ports,
  including Atlas. Read an unexpected change before starting a preview.
- During a code change, commands can write to Claude Code's shared folder `/tmp/claude-UID`, though not read it.
- The agent cannot edit files Claude Code protects, such as those in `.claude/`.
- Script running on the Atlas origin, or another program running as the operator, can use the helper
  to start bounded runs, including ones that create Backlog items.
- Other local accounts can see prompts, models and session IDs in the process list, but never the
  token or question.
- Questions and catalog facts go to Anthropic. Claude Code keeps each chat's session under
  `~/.claude/` after the helper exits.
- A process that leaves the group and loses its parent within a second of starting could be missed.
  Killing the helper and its guard with SIGKILL at the same instant leaves the CLI running. Killing
  the helper alone can leave an empty session directory.
- Linux process cleanup remains unverified. Check for surviving processes after an abrupt shutdown.
- Chat IDs that differ only by case use separate UUID directories even on case-insensitive disks.
- Activity names can refer to several records. Use the record links to tell them apart.
- Unknown HTTP methods can return a plain error page. A client expecting JSON must handle that error.
  Idle reads time out after ten seconds, but many simultaneous connections can still consume threads.
- If session storage is unavailable or the tab was closed, check the backlog before asking again.
  A new request can create the same work twice.
- Task text may influence a proposed task. The default leaves it in Backlog for review.
  Only the operator can choose to start a new task immediately. The proposal cannot authorize a start.
- Whether a request asked for work is the model's judgment. The helper limits what is saved, not why.
- Refs are checked against the starting catalog. Tools fetch their own snapshot on first use.
  A concurrent edit can mix sequences in one answer. Repeat the question on a stable catalog
  before relying on it.
- Wording in an answer is the model's. The helper checks refs, not whether the text is correct.
