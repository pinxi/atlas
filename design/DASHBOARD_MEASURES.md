# Dashboard measures

The user agreed these on 2026-12-29 under T-99. OBJ-107 builds the page in Tasks. It covers Atlas development only, apart from account-wide client limits. None of it is implemented yet.

## Questions, in page order

1. What needs me?
2. How much Claude and Codex capacity is left?
3. What is moving, and what is stuck?
4. Which agents are running?
5. What did the work use?

## What needs the user

An open task or objective needs the user when work cannot continue until they decide, approve or do something. It carries the reference `needs:user`, and its blocker or next action states one question. Remove the reference once the user answers.

Work blocked by something else, approvals needed later and backlog ideas do not count. Order items by how many open tasks wait on them, then oldest first.

Agents do not set this reference yet. Their instructions need wording the user has approved.

## Measures

| Measure | Calculation | Source | Limits |
|---|---|---|---|
| Capacity left | 100% minus percent used, per client and window, with reset time | Client limits (T-103) | Whole account. Stale 30 minutes after it was read. Unknown once the window resets |
| Objective progress | Linked tasks Done / linked tasks not Cancelled, by live status | Tasks | Done does not prove quality |
| Moving or stuck | Open tasks by status. Waiting means an unfinished prerequisite | Tasks | Depends on agents updating Tasks |
| Completed | Tasks that reached Done in the period | Tasks activity | A count, not effort |
| Running agents | Run records with status Running | [Run records](AGENT_RUN_RECORD.md) | Status unknown while the helper is disconnected. Desktop sessions are missing until T-91 |
| Tokens | Input plus output, with cached tokens shown separately | [Recorded sessions](DEVELOPMENT_STACK.md) | Recorded sessions only |
| Time | First to last recorded event in a session | Recorded sessions | Elapsed time, not working time. Parallel sessions overlap |

- Show the source, period, age and measured / recorded sessions with each number. The default period is 7 days. Missing data is unknown, never zero.
- Count a session on several tasks once in totals. Show it as shared on each task and never split it. Show a session without a task as unlinked.
- Keep account limits apart from Atlas usage.

## Left out

The user removed cost. Acceptance, rework, rankings and trends wait for enough evidence under the [agent measures](ATLAS_AGENT_MEASURES.md).

`GET /api/runs` needs an ID or an item, so listing every running agent needs an API addition in T-105.
