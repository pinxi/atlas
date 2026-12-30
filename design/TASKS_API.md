# Tasks and objectives

Use the Tasks workspace or `/api/work` on the same Atlas instance. A person starts or resumes an objective in Codex or Claude Code. The orchestrator coordinates the work in that session. Saving a task does not launch an agent, approve a deployment or change the catalog.

PostgreSQL stores current items and append-only activity separately from the architecture journal. They share the database's backup and reset lifecycle. The API keeps work records out of the architecture graph. The optional [development graph](DEVELOPMENT_GRAPH.md) projects selected task identifiers, versions, owners, statuses and dependencies into a disposable instance. This workspace is for one operator and their agents. Identity and model details are caller-supplied. Use sanitized summaries and references. Never store credentials, raw imports or transcripts. Check [routing](../.ai/policies/ATLAS_ROUTING.md) before sharing context.

## Start and resume

1. Read `GET /api/work` to find existing tasks before creating work. The response has `objectives`, `tasks` and `activity` arrays. Activity is newest first. Each entry contains the request labels, UTC `at` and a complete saved `item` snapshot.
2. Create the requested objective with its acceptance criteria. Reuse or add tasks. A task without an objective is a backlog item. Record a confirmed product gap as a Development task. A gap does not authorize implementation.
3. At handoffs save the owner, findings, evidence references, blockers and next action. Record review outcomes and any provider substitutions. Leave unknown settings blank.
   When work cannot continue until the user decides, approves or does something, add the reference `needs:user` and state one question in the blocker, or in the next action if other work continues. Remove the reference once the user answers. Do not use it for other blockers, later approvals or ideas.
4. On resume, `GET /api/work?id=OBJ-2` returns that objective, its current linked tasks, their transitive prerequisites and all corresponding activity. `?id=T-1` starts from a task. Neither query follows links back to other objectives. This filter does not enforce access control.
5. For counts, progress and items marked `needs:user`, read `GET /api/work/summary`. The [measures](DASHBOARD_MEASURES.md#read-the-summary) define each value.
6. Compare each linked snapshot with current evidence. Recheck changed sources, revisions or environments. Before closing, the orchestrator verifies each criterion and records the appropriate independent review. The API checks that criteria and evidence are present. It cannot judge their adequacy.

## Verify task coverage

Before editing, run `python3 scripts/task_coverage.py T-116` with the assigned ID and check the title. Reuse that ID on retries and handoffs. Include it in the commit subject. After committing, run `python3 scripts/task_coverage.py T-116 HEAD` and record the revision and checks on that task. For chat, use the change's task and commit. The check only reads Git and Tasks. It compares task activity with commit time to the second. Only the preflight establishes coverage before editing. Skip both for read-only questions.

## Verification scope

Before work, put a short plan in the task's `nextAction` or in the working plan for an untracked edit. For example, “Engineer checks client permission mapping with test_graph_clients.py. Defer the role suite while registrations stay unchanged. Run it if routing changes.” Include affected callers, the criterion at risk and who cleans up any fixtures.

Find callers and prior runs in Git, Tasks, source and tests. Treat missing links as unknown. Revise the plan when intent, diff or risk changes, a check fails or branches integrate. Record material changes at handoff. A routing edit in this example replaces the narrow check with one full agent check.

Before closure, compare the actual final diff with the plan. In `evidence`, identify the tested revision and any local edits, owner, commands, outcomes, elapsed time, reused or deferred checks and reasons, cleanup and residual risk. Recheck on the merged revision. [Test selection and cleanup](ENGINEERING.md#select-the-smallest-check) cover runner responsibilities.

## Classify a task

Classify the work by its intended outcome. Team and owner still describe who is responsible. A task can have several classes or none. An unclassified task stays usable. Never infer a class from the title, role or linked objective.

| Reference | Use when the task concerns | Example |
|---|---|---|
| `class:Product` | Scope, priority, acceptance or measurement definitions | Define first-pass acceptance |
| `class:Architecture` | A modeled dependency, design decision or Contract | Compare caller paths before migration |
| `class:Engineering` | Implementation, tests or tooling | Build the local helper |
| `class:Defect` | A demonstrated violation of a promised rule | Fix a retry that creates duplicate tasks |
| `class:Agent` | Role behavior, permissions or registrations | Register a new specialist |
| `class:Skill` | A reusable workflow for an agent | Add the retrospective skill |
| `class:Orchestration` | Scheduling, delegation, handoffs or recovery | Reconcile an interrupted assignment |
| `class:Evaluation` | Cases, coverage, verdicts or comparisons | Compare two Challenger passes |
| `class:Memory` | Retention, recall, corrections or isolation of lessons | Verify recall across worktrees |

In Tasks, add or remove classes when editing a task. Search the backlog for a reference such as `class:Evaluation`. For exact API matching, filter `GET /api/work` tasks by membership in `refs`. An agent updating a task reads its current version and sends the complete reference list, preserving catalog links, branch names and unrelated references. For example, a task with `["branch:eval-runner","class:Engineering","class:Evaluation"]` is retrievable under either class. Removing a class affects the current version only. Earlier activity and pinned evidence keep their original references.

`just status --json` exposes `tasks[].classes` as names without the prefix, or `[]` when unclassified. Classification changes neither prerequisites nor authority to start work.

## Save one item

Send JSON to `POST /api/work` with a unique `requestId` (up to 150 bytes), `actor`, `kind` (`task` or `objective`), numeric `expected` version and `item`. The request limit is 128 KiB. Create with `expected: 0` and no ID. The server assigns a stable ID and version 1. Success returns the current workspace. Find the saved revision in `activity` by `requestId`.

```json
{
  "requestId": "inventory-first-pass",
  "actor": "atlas_orchestrator",
  "kind": "task",
  "expected": 0,
  "summary": "Assigned the first inventory pass",
  "requestedProvider": "codex",
  "item": {
    "title": "Inventory callers",
    "owner": "atlas_discovery",
    "status": "Ready",
    "criteria": "List confirmed callers and unknowns",
    "nextAction": "Compare the import with declared routes"
  }
}
```

Update with `item.id`, the version just read in `expected` and changed fields only. Omitted fields are preserved. Arrays replace the whole list. Clear with `[]` or an empty string. Avoid `null`. Substitute the returned IDs and versions in these examples.

```json
{
  "requestId": "inventory-estimate",
  "actor": "atlas_discovery",
  "kind": "task",
  "expected": 1,
  "item": {
    "id": "T-1",
    "status": "In progress",
    "evidence": "Import A identified 14 callers and 6 unmatched records",
    "nextAction": "Confirm the unmatched records with the owner"
  }
}
```

```json
{
  "requestId": "estimate-objective",
  "actor": "atlas_orchestrator",
  "kind": "objective",
  "expected": 0,
  "item": {
    "title": "Estimate migration scope",
    "criteria": "State provisional caller counts and uncertainty",
    "links": [{"taskId": "T-1", "version": 2}]
  }
}
```

The estimate keeps revision 2 even when another objective uses a later correction. Read pinned evidence from the activity entry with that `item.id` and `item.version`. Link version `0` selects the latest revision at save time. Prefer an explicit revision for reviewed evidence. Owner, priority and status on the live task are shared. Updating an objective's links changes only that objective. A completed estimate may reference ongoing discovery.

## Fields and conflicts

| Field | Accepted values |
|---|---|
| `title` | Required nonblank text |
| `team` | `Architecture` (default) or `Development` |
| `priority` | `Low`, `Normal` (default), `High` |
| `status` | `Backlog` (default), `Ready`, `In progress`, `Blocked`, `Verification`, `Done`, `Cancelled` |
| `owner`, `description`, `nextAction`, `blocker`, `criteria`, `evidence` | Text. Blocked requires a blocker. Done requires criteria and evidence. |
| `refs` | Array of text references, such as a catalog subject, revision and sequence or a test artifact |
| `dependsOn` | Tasks only. Distinct existing task IDs without cycles. Direct prerequisites must be Done when saving a Done task. |
| `links` | Objectives only. One entry per linked task with `taskId` and numeric `version`. |
| Optional request labels outside `item` | `summary`, `requestedProvider`, `requestedModel`, `requestedEffort`, observed `provider`, `model`, `effort`, and `runId` naming an existing [run](#agent-runs) |

In `evidence`, start a line with `Decision:` or `Open question:` (an optional `- ` before it) to share it with [chats on the same objective](CHAT_HELPER.md#shared-notes). Only that line counts, so keep a decision on one line. Quoted lines starting with `>`, such as saved chat answers, are never shared as decisions. Chats read each task at the version its objective pins, so a correction reaches them once the objective links the new version. Replace a wrong decision line instead of adding a second one.

Each accepted edit atomically saves a new version and one activity entry. On an uncertain response, look up the request ID in activity or replay the identical request. A replay returns the latest workspace without another edit. Errors have an `error` string. HTTP 400 indicates invalid input, 404 an unknown item, 409 a stale version or a request ID reused for a different change, and 503 unavailable storage. On conflict, reread the item, reconcile edits and use a new request ID. Never overwrite fresh work by blindly advancing `expected`.

## Agent runs

`/api/runs` keeps one record for each agent run, with an append-only entry for every accepted write. The [run record](AGENT_RUN_RECORD.md) defines the fields, status rules and what must never be stored. Runs share the tasks' PostgreSQL backup and reset and never enter the catalog journal or graph.

- **Created from** is the run whose `runId` is on the item's version 1 activity entry. It is empty when a person created the item or it predates runs. `runId` on later entries shows which run saved that version.
- **Worked on in** lists the runs whose `workedOn` names the item, each with the version it started from. Creating an item does not count as working on it.

| Request | Answer |
|---|---|
| `POST /api/runs` `{requestId, expected, run}` | `{run}` |
| `GET /api/runs?id=RUN-1` | `{run}` |
| `GET /api/runs?item=T-1` | `{createdFrom, runs}`. `createdFrom` is a run or `null`. `runs` is newest first: up to 50 top-level matches, plus the specialists they dispatched even if those name no item |

Create with `expected: 0`, a `recorder` and a `client`. Atlas assigns the ID, version and times. Update with `run.id`, the version just read and changed fields only. `workedOn` replaces the whole list, so send its existing entries with any new ones. Set `status` to `Finished`, `Failed` or `Stopped` once to end the run, with any `result` in the same request. Until then `endedAt` is `""`.

Replay and conflicts work as they do for items. A replay returns the current run. HTTP 400 indicates invalid input, including a change to a fixed, already filled or ended value, and 404 an unknown run or `item`.
