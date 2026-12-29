# OBJ-114 / T-109: Live storage inventory, writer map, backup and restore rehearsal

Evidence gathered 2026-12-29, 18:41-18:50 America local time (23:41-23:50 UTC), read-only against
the live stack. All timestamps below are UTC. Observations are things directly checked in this
session; inferences are marked as such. Facts asserted by the orchestrator are marked "orchestrator
claim" where this session could not independently verify them.

## 1. Authoritative live stack

- **Observed.** Compose project `aws-graph` (`docker compose ls`), config files
  `/Users/caseyoshea/Sites/aws/aws-graph/compose.yaml` and
  `/Users/caseyoshea/Sites/aws/aws-graph/web/test-results/atlas-local-ports.yaml`, status
  `running(4)`. Containers: `aws-graph-api-1`, `aws-graph-web-1` (healthy, publishes
  `127.0.0.1:18081/18082/18085->80`), `aws-graph-graph-1` (memgraph, no host port), `aws-graph-db-1`
  (`postgres:16.6-bookworm`, no host port, volume `aws-graph_architecture_data` mounted at
  `/var/lib/postgresql/data`, on network `aws-graph_default` with no other containers attached).
  `aws-graph-db-1` `StartedAt` was `2026-12-27T17:23:30Z` at both the start and end of this session,
  `RestartCount: 0` both times. `GET http://127.0.0.1:18081/api/health` returned `{"ready":true}`
  before and after the backup/restore.
- **Observed.** `aws-graph-api-1` has no published host port; it and `aws-graph-db-1` are reachable
  only through `aws-graph-web-1`'s proxy on 18081/18082/18085 or via `docker exec` inside the
  `aws-graph_default` network. No other container shares that network. This is the only path by
  which Postgres data could be written, besides a direct `docker exec` against `aws-graph-db-1`.

This confirms the orchestrator's stated authoritative stack and read-only access path.

## 2. Writers and previews enumerated

| Actor | Writes to | Basis |
|---|---|---|
| `aws-graph-api-1` (live API behind 18081) | Live store (`aws-graph_architecture_data`) | Observed: only container on `aws-graph_default` besides db/web/graph. Normal application writes. |
| `scripts/atlas-chat` process, PID 66874, cwd `/Users/caseyoshea/Sites/aws/aws-graph` (main checkout), listening on `127.0.0.1:18099`, started 5:49pm, no `ATLAS_URL` env set | **Live store**, via `POST /api/runs` and `POST /api/work` to its hardcoded default `ATLAS = http://127.0.0.1:18081` (confirmed in `scripts/atlas-chat` source and by `ps eww` showing no `ATLAS_URL` override) | Observed. This is a real, currently-listening writer capable of creating `atlas_runs`/`atlas_work` rows on the live catalog at any time an operator drives it from the browser. It is not a docker container and would not show up in `docker ps`. |
| `scripts/atlas-chat` process, PID 72382, cwd `/Users/caseyoshea/Sites/worktrees/aws-graph/agent-chat-notes`, listening on `127.0.0.1:18199`, started 6:40pm | Its own isolated preview (`ATLAS_URL=http://127.0.0.1:18190`, the T-51 preview's own web proxy), **not** the live store | Observed via `ps eww -p 72382`. Correctly isolated. **This process exited during the session** (confirmed gone by the time of the T-51 preview check in section 3) — the owning session tore its stack down cleanly. |
| `atlas-t51-preview` compose project (web/api/db/graph), config at `/Users/caseyoshea/Sites/worktrees/aws-graph/agent-chat-notes/compose.yaml` | Its own store only (`atlas-t51-preview_architecture_data`, `atlas-t51-preview_architecture_graph`), isolated network `atlas-t51-preview_default`, separate from `aws-graph_default` | Observed at session start (containers `atlas-t51-preview-web-1/api-1/graph-1/db-1` running, healthy, db/graph not host-exposed). **Torn down by its owning session before this agent could run a read-only inventory of it** — confirmed gone (no containers, no compose project, no volumes) a few minutes later. See section 3. |
| `chat-regress-2b4210dd...` disposable stack (named in orchestrator brief) | Unknown | **Not observed.** No container or volume matching `chat-regress` was present at any point this session checked (`docker ps -a`, `docker volume ls`). Either it had not started, had already been cleaned up, or uses a name this session did not match. Flag as unverified, not as absent-therefore-safe. |
| `atlas-dev-graph-1`, `atlas-dev-collector-1` (compose project `atlas-dev`) | Memgraph dev graph + OTel collector, not Postgres | Observed running throughout, untouched. Not a writer to `atlas_work`/`atlas_runs` tables. |
| `atlas-alignment-preview`, `atlas-decisions-preview` (compose project, same `compose.yaml` as live, different project names) | Unknown — currently `exited(4)` | Observed via `docker compose ls --all`; not running, so not currently active writers. Not investigated further (out of scope while exited; flag if reactivated). |
| Other worktrees: `agent-chat-design`, `agent-chat-mvp`, `agent-chat-tasks`, `agent-evaluation`, `agent-events`, `agent-management`, `agent-memory`, `agent-retrospective`, `dashboard`, `dev-graph` (`graph-optional` branch), this `db-separation` worktree | No running containers for any of them (`docker ps`, `docker compose ls` show no project named after these directories) | Observed: no active docker writer today. **Inference, not tested:** each has its own `compose.yaml` with no committed `.env` project-name override, so a plain `docker compose up` from inside one would default to an isolated project/volume set keyed to the directory name, not the live `aws-graph` volume — by the same pattern already confirmed for `atlas-t51-preview`. The real risk path observed in this session is not Compose isolation but a bare `scripts/atlas-chat` process started without `ATLAS_URL`, which always targets the live 18081 endpoint by default regardless of which worktree it runs from. |
| `guidedline-*`, `gl-*`, `cymo-devos` operator server (port 18093) | Unrelated projects | Observed, excluded as out of scope and untouched. |
| `git worktree list` (run from this worktree) | — | Observed: 12 worktrees including this one (`db-separation`, branch `obj114-db-separation`) and the main checkout; matches the set enumerated above. No worktree not already accounted for. |

**Net writer conclusion:** the only entities that can currently write to the live store are
(a) the live `aws-graph-api-1` container via normal application use, and (b) any `scripts/atlas-chat`
process started without an `ATLAS_URL` override (observed: one such process, PID 66874, running from
the main checkout for the whole session). Both must be accounted for in any T-112 freeze plan.

## 3. T-51 preview comparison

At session start (~18:43 local) the T-51 preview stack was fully up: `atlas-t51-preview-web-1`
(healthy, `127.0.0.1:18190->80`), `atlas-t51-preview-api-1` (healthy), `atlas-t51-preview-graph-1`
(memgraph 3.5.0, no host port), `atlas-t51-preview-db-1` (`postgres:16.6-bookworm`, no host port),
with its own volumes `atlas-t51-preview_architecture_data` / `atlas-t51-preview_architecture_graph`.

Before this session attempted any read of that database (the plan was a read-only `psql` SELECT via
`docker exec`, never executed), a re-check (~18:49-18:50 local) found **no** `atlas-t51-preview*`
containers, compose project, or volumes remaining, and the matching `scripts/atlas-chat` process
(PID 72382, which had pointed at `ATLAS_URL=http://127.0.0.1:18190`) had also exited.

**Observation, not caused by this session:** the T-51 preview was torn down by its own owning
session during this window. This agent never issued any command against
`atlas-t51-preview-*` containers or volumes (confirmed: no `docker exec`, `docker stop`, `docker rm`,
or `docker volume rm` targeting those names appears in this session's command history).

**Consequence for T-109 criteria:** the instruction to compare ID ranges and flag unique/colliding
records between the live store and the T-51 preview **cannot be completed** — the preview source no
longer exists to read. This is reported as an unknown/gap, not as "no conflicts found." T-112 should
not assume the T-51 preview data was reconciled; if that data still exists only in the now-removed
volume, it may be unrecoverable unless the owning session captured its own backup.

## 4. Live store inventory (read-only)

Schema: a single `public` schema in the `postgres` database on `aws-graph-db-1`. Tables:
`atlas_work`, `atlas_work_activity`, `atlas_runs`, `atlas_run_activity`, `atlas_decisions`.

All figures below were captured together inside one `BEGIN ISOLATION LEVEL REPEATABLE READ; ...
COMMIT;` block at **2026-12-29 23:48:00 UTC**, immediately followed by the `pg_dump` at 23:48:13 UTC,
so the dump and this snapshot describe the same point in time (within ~13 seconds, during which no
further writes to `atlas_work` were observed — see drift check in section 6).

| Table | Row count | ID column | Min ID | Max ID | Content digest (md5 of ordered row hashes) |
|---|---|---|---|---|---|
| `atlas_work` | 139 (23 objective, 116 task) | `id` (text) | `OBJ-107` | `T-99` (lexical; numeric range `OBJ-4..OBJ-132`, `T-1..T-131`) | `0fcbf3ccad133c7a3f266a2f9baaa63a` |
| `atlas_runs` | 2 | `id` (text) | `RUN-1` | `RUN-2` | `353d7a554d85c0750614c4d964a11176` |
| `atlas_run_activity` | 5 | `event_id` (bigint) | 1 | 5 | `617caace1d01711f5d25aefc2ac2a09b` |
| `atlas_work_activity` | 494 | `event_id` (bigint) | 1 | 494 | `fa8b70e8b1cfe579f1a4bb1bec0901d8` |
| `atlas_decisions` | 17 | `sequence` (bigint) | 1 | 17 | `f7a875a546a3d53c547df05c15814b03` |

Sequences (`pg_sequences.last_value`, i.e. the last value issued; next issuance is `last_value + 1`
given `increment_by = 1` on all four):

| Sequence | last_value (next = +1) |
|---|---|
| `atlas_work_number` | 139 |
| `atlas_run_number` | 2 |
| `atlas_work_activity_event_id_seq` | 494 |
| `atlas_run_activity_event_id_seq` | 5 |

**Observed gap:** `atlas_decisions.sequence` is **not** backed by any Postgres sequence object
(`pg_class` with `relkind='S'` lists only the four sequences above). Its next value is presumably
computed in application code as `max(sequence) + 1`. Flag for T-112: this is not guaranteed atomic
at the database level the way the other four IDs are; reconciling two sources' `atlas_decisions` rows
needs explicit max-based renumbering, not a sequence `setval`.

Objective/task link and dependency counts (from JSON structure only, no row text reported):

| `kind` | rows with `links[]` populated | total `links[]` entries | rows with `dependsOn[]` populated | total `dependsOn[]` entries |
|---|---|---|---|---|
| objective (23 rows) | 23 | 110 | 0 | 0 |
| task (116 rows) | 0 | 0 | 93 | 137 |

(`links` on objective rows references child task IDs; `dependsOn` on task rows references
prerequisite task IDs — inferred from field names and the fact only objectives populate `links` and
only tasks populate `dependsOn`, not independently confirmed against application code in this
session.)

Status breakdown (`atlas_work.body->>'status'`, aggregate counts only):

| kind | status | count |
|---|---|---|
| objective | Backlog | 6 |
| objective | Done | 12 |
| objective | In progress | 5 |
| task | Backlog | 42 |
| task | Blocked | 1 |
| task | Cancelled | 1 |
| task | Done | 69 |
| task | In progress | 2 |
| task | Verification | 1 |

## 5. Backup

- Command: `docker exec -u postgres aws-graph-db-1 pg_dump -U postgres -Fc -f
  /tmp/t109_obj114_20261229T234813Z.dump postgres`, then `docker cp` out to the host and removed from
  the container's `/tmp` (ephemeral container filesystem, not the persistent volume; no DDL, no
  writes to `architecture_data`).
- Dump taken at **2026-12-29T23:48:13Z**. Live `GET /api/health` immediately before: `{"ready":true}`.
  Live journal/sequence position at dump time = the snapshot in section 4
  (`atlas_work_number=139`, `atlas_run_number=2`, `atlas_work_activity_event_id_seq=494`,
  `atlas_run_activity_event_id_seq=5`).
- Path: `~/atlas-backups/obj114/t109_obj114_20261229T234813Z.dump` (outside the git repo; directory
  mode `700`, file mode `600`; verified not tracked by git — this path is not inside any worktree).
- Size: **736142 bytes**.
- SHA-256: **994491e9e83901786179f0ee45899d1319bebea4a6d46f1cb926d72a32e64900**.
- `pg_dump` is a read-only logical export (MVCC snapshot); no DDL, no sequence changes, no lock
  escalation beyond pg_dump's normal `ACCESS SHARE` locks.

## 6. Restore rehearsal and verification

- Created disposable resources, both prefixed `t109-restore-`, no host ports published:
  - Volume `t109-restore-data` (`docker volume create`).
  - Container `t109-restore-db` (`docker run -d --name t109-restore-db -e
    POSTGRES_PASSWORD=restorelocal -v t109-restore-data:/var/lib/postgresql/data
    postgres:16.6-bookworm`), confirmed `pg_isready` and confirmed via `docker ps` that no `-p`
    mapping exists (`5432/tcp` only, no host binding).
- Restored with `pg_restore -U postgres -d postgres --no-owner --no-privileges` from the exact dump
  file above (copied in via `docker cp`, permissions fixed with `chmod 644` inside the disposable
  container only, then removed from its `/tmp` after restore). Exit code 0, no errors.
- **Verification outcome: exact match on every metric checked**, restored copy vs. the section-4
  live snapshot:

  | Table | Live snapshot (23:48:00Z) | Restored copy | Match |
  |---|---|---|---|
  | `atlas_work` count/min/max/digest | 139 / OBJ-107 / T-99 / `0fcbf3cc...` | identical | yes |
  | `atlas_runs` count/min/max/digest | 2 / RUN-1 / RUN-2 / `353d7a55...` | identical | yes |
  | `atlas_run_activity` count/min/max/digest | 5 / 1 / 5 / `617caace...` | identical | yes |
  | `atlas_work_activity` count/min/max/digest | 494 / 1 / 494 / `fa8b70e8...` | identical | yes |
  | `atlas_decisions` count/min/max/digest | 17 / 1 / 17 / `f7a875a5...` | identical | yes |
  | `atlas_work_number` | 139 | 139 | yes |
  | `atlas_run_number` | 2 | 2 | yes |
  | `atlas_work_activity_event_id_seq` | 494 | 494 | yes |
  | `atlas_run_activity_event_id_seq` | 5 | 5 | yes |

  No mismatches of any kind were found.

## 7. Original volume / live stack integrity

- `aws-graph-db-1` `StartedAt` and `RestartCount` unchanged across the whole session (checked at
  start and end: `2026-12-27T17:23:30Z`, `RestartCount: 0` both times) — the live container was never
  restarted or recreated.
- `GET http://127.0.0.1:18081/api/health` returned `{"ready":true}` at the end of the session.
- Volume `aws-graph_architecture_data` still exists and is still the mount for `aws-graph-db-1`
  (`docker volume ls`, `docker inspect`).
- **Expected drift observed, not a defect:** between the 23:48:00Z snapshot and a 23:49:28Z recheck,
  live counts changed: `atlas_work` unchanged at 139, but `atlas_work_activity` rose 494→495 (+1),
  `atlas_run_number` rose 2→4 (+2, i.e. two new runs created), `atlas_run_activity_event_id_seq` rose
  5→8 (+3 events). This is consistent with the orchestrator and/or the parallel T-115 session actively
  using the live Tasks API (`/api/runs`, `/api/work`) on `127.0.0.1:18081` to track this very OBJ-114
  work while this inventory ran. No destructive or out-of-band write pattern was observed; this is
  coordination evidence for T-112 (the live store is in active self-tracking use, not idle, and any
  freeze will need to pause or account for this).

## 8. Cleanup confirmation

- `docker rm -f t109-restore-db` and `docker volume rm t109-restore-data` both ran successfully.
- Confirmed empty: `docker ps -a --filter name=t109-restore` and `docker volume ls --filter
  name=t109-restore` both returned no rows after cleanup.
- The backup dump itself was kept, as instructed, at `~/atlas-backups/obj114/`.
- A stray `/tmp/t109_snapshot.sql` and the raw dump file briefly resided in `aws-graph-db-1`'s
  ephemeral container filesystem (needed to run `pg_dump`/`psql -f` via `docker exec`/`docker cp`);
  both were removed with `docker exec aws-graph-db-1 rm -f ...` before this session ended. Neither
  touched the persistent volume, schema, data or sequences.

## 9. Freeze plan for T-112 (proposal only — not executed here)

1. **Identify and pause writers**, not just containers: stop any `scripts/atlas-chat` process bound
   without an `ATLAS_URL` override (there was exactly one, PID 66874, in this session) before
   freezing, since it can POST new `atlas_runs`/`atlas_work` rows outside of docker. Confirm no
   second instance has been started meanwhile (`ps aux | grep atlas-chat`, check each for
   `ATLAS_URL` via `ps eww`).
2. **Quiesce the live API** only through documented means (no restart): stop issuing new requests at
   the operator level; Atlas itself has no documented "maintenance mode" observed in this session, so
   quiescing is procedural (pause chat/task usage) rather than a flag flip.
3. **Re-dump** `aws-graph-db-1` with `pg_dump -Fc` exactly as in section 5, immediately after
   quiescing, and recompute the same five-table count/digest/min-max/sequence snapshot used here so
   T-112 can diff against this T-109 baseline and attribute every changed row to a specific
   known writer.
4. **Compare** the new dump's per-table digests and sequence values against this report's section-4
   baseline. Any table whose digest changed should have its row-level diff reviewed (via `pg_dump`
   plain-SQL restore into another disposable `t112-*`-prefixed, no-host-port container) before any
   cutover proceeds.
5. **T-51 preview reconciliation remains open**: since the preview was torn down before it could be
   read, T-112 cannot diff live vs. preview IDs from this evidence. If the owning session has its own
   backup of `atlas-t51-preview_architecture_data`, that should be the reconciliation input instead;
   otherwise this must be logged as an unrecoverable gap, not silently skipped.
6. **`chat-regress-2b4210dd...`** was never observed as running in this session; T-112 should re-check
   for it immediately before any freeze, since it was named explicitly in this session's brief as
   protected, disposable, another session's test.
7. Never `setval` any sequence or import any `atlas-t51-preview*` / `chat-regress*` / `guidedline*`
   rows into the live or restored copies; any reconciliation of unique/colliding IDs is a T-112
   decision with explicit human/architect sign-off, not an automatic merge.

## 10. Backup location

`~/atlas-backups/obj114/t109_obj114_20261229T234813Z.dump` (path only; outside this git repository;
directory `700`, file `600`). Not committed, not referenced by content in this repo.
