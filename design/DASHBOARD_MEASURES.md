# Dashboard measures

The user agreed these on 2026-12-29 under T-99. OBJ-107 builds the page in Tasks. It covers Atlas development only, apart from account-wide client limits. `GET /api/work/summary` supplies the Tasks, session and limit measures. The Tasks **Overview** tab at `#tasks` shows them.

## Questions, in page order

1. What needs me?
2. How much Claude and Codex capacity is left?
3. What is moving, and what is stuck?
4. Which agents are running?
5. What did the work use?

## What needs the user

An open task or objective needs the user when work cannot continue until they decide, approve or do something. It carries the reference `needs:user`, and its blocker or next action states one question. Remove the reference once the user answers.

Work blocked by something else, approvals needed later and backlog ideas do not count. Order items by how many open tasks wait on them, then oldest first. Nothing can wait on an objective, so it counts none.

The [Tasks guide](TASKS_API.md#start-and-resume) gives agents this rule. The user approved its wording on 2026-12-29.

## Measures

| Measure | Calculation | Source | Limits |
|---|---|---|---|
| Capacity left | 100% minus percent used, per client and window, with reset time | [Client limits](DEVELOPMENT_STACK.md#account-limits) | Whole account. Stale 30 minutes after it was read. Unknown once the window resets |
| Objective progress | Linked tasks Done / linked tasks not Cancelled, by live status | Tasks | Done does not prove quality |
| Moving or stuck | Open tasks by status. Waiting means an unfinished prerequisite | Tasks | Depends on agents updating Tasks |
| Completed | Tasks that reached Done in the period | Tasks activity | A count, not effort. Includes tasks reopened since |
| Running agents | Run records with status Running. Those ended in the period are counted by outcome | [Run records](AGENT_RUN_RECORD.md) | Status unknown for a helper run while this page has no helper. Nothing confirms a run that its own session reported. Agents that record no run are missing |
| Tokens | Input plus output, with cached tokens shown separately. Codex warm-up responses without output are left out | [Recorded sessions](DEVELOPMENT_STACK.md) | Recorded sessions only |
| Time | Start of the first recorded event to the end of the last | Recorded sessions | Elapsed time, not working time. Parallel sessions overlap |

- Show the source, period, age and measured / recorded sessions with each number. The default period is 7 days. Missing data is unknown, never zero.
- Count a session on several tasks once in totals. Show it as shared on each task and never split it. Show a session without a task as unlinked.
- Keep account limits apart from Atlas usage.

## Read the summary

`GET /api/work/summary?days=7` returns `work`, `runs`, `sessions` and `limits` with the time each was read. `days` accepts 1 to 90. It stores nothing.

- `work` comes from Tasks. `states` splits open tasks once each. Backlog and Ready become Waiting or Not started. `completed` counts a reopened task once.
- `runs` lists every `running` record, counts those `ended` in the period by status and gives the latest five as `recent`. It leaves out results and session references.
- `sessions` comes from the [development graph](DEVELOPMENT_STACK.md) when `ATLAS_DEV_GRAPH` is set. Otherwise it and `limits` are null and `sessionsGap` says `off` or `unavailable`. Tasks still answer.
- `readAt` for sessions is the graph's last refresh. `just dev refresh` or `just trace` updates it. Atlas and `just dev sessions` do not.
- A session that reported no request has unknown tokens. One known only from a task link or a graph query also has unknown time. `withTokens` and `withTime` count the measured sessions.
- A session belongs to the period it started in.
- `limits` always lists both clients. `readAt` is null for one never read. `windows` holds only what the client reported. `usedPercent` is null when unknown or once the window resets.

## Left out

The user removed cost. Acceptance, rework, rankings and trends wait for enough evidence under the [agent measures](ATLAS_AGENT_MEASURES.md).
