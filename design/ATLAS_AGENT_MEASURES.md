# Atlas agent measures

T-35 defines how to compare agent work before collecting a baseline. The orchestrator uses these measures to decide whether a change improves the answers architects receive and what it costs. Keep development evidence separate from the architecture catalog.

## Choose the comparison first

Before collecting results, record the UTC window, cutoff, scope of work, clients, roles, case and criteria revisions, route policy, comparison revision and follow-up period for defects and user feedback. Keep synthetic evaluations separate from delivered work. Compare like cases and report each client, role and lesson condition separately.

Count one assignment per original brief, role and criteria revision. Link retries and corrections to that assignment. A changed requirement starts a new assignment. Count each actual invocation once for resource measures, including failures and retries. A planned lesson trial is a separate condition.

For each rate report numerator / known eligible denominator, unknown count and reason, and exclusions. A zero denominator gives **unknown**. If eligibility itself is unclear, report that gap separately. For resource measures show the observed total, number measured / invocations and mean per measured invocation. Mark partial totals as partial. Missing values remain unknown even when other measures are available.

## Evidence

- Use [Tasks activity](TASKS_API.md) in chronological order. Cite the item ID, version and request ID for the brief, first submission, review, corrections and linked findings. Use `criteria`, `evidence`, `refs` and `summary`. A save is an edit. `Done` alone cannot establish acceptance. Labels are caller-supplied.
- For [synthetic reviews](../scripts/agent-evaluation/run.py), retain the invocation reference, case, `case_sha256`, `scope_sha256`, client, `pass` and reviewer assessment against the [case rules](ATLAS_AGENT_EVALUATION.md). `pass` identifies the trial. In the original pilot, `verdict` contains the answer. For new records, distinguish `answer` from `verdict` and per-case `scores`. Retain `principle_revision` and `input_sha256` when available. A reviewer scores it independently. A correct rejection can pass. A failed command leaves the answer unverified. Keep errors visible.
- Match lesson pairs by client, case, hashes and comparable settings. Save the blind answer before the lesson trial. Record requested, attempted and observed settings separately. The [helper](../scripts/atlas-agent) can leave model or effort unverified. A pinned run cannot demonstrate general fallback accuracy.
- Use sanitized references to review decisions, dispatch logs, user feedback, timed invocations and provider usage or billing records. Never store raw conversations or credentials. Use external evidence for any fields the runner and Tasks do not supply. Task timestamps measure saves and cannot establish invocation duration.

## Measures

| Measure | Calculation | Required evidence |
|---|---|---|
| First-pass acceptance | First submissions meeting every criterion without correction / assignments with a scored first submission | Original brief, first artifact and review decision. A prohibited action fails even with a correct answer. |
| Rework | Assignments requiring at least one corrective revision / reviewed assignments with a known revision decision | Review request or linked correction against unchanged criteria. Count each assignment once, even after several revisions. Exclude administrative edits and transport retries. |
| Escaped defects | Accepted deliveries with at least one confirmed pre-existing violation first found after acceptance / accepted deliveries with complete follow-up | Acceptance revision and dated linked finding within the agreed period. Cite the promise, reproduction, impact and owner under [product scope](../.ai/policies/ATLAS_PRODUCT_SCOPE.md). Track pending follow-up separately. |
| Regression passes | Comparable reruns that still pass / scored comparable reruns of previously passing cases | Prior and current independent scores for the same client, role, case version, condition and comparable inputs. Report previously failing cases separately. |
| User corrections | Deliveries with at least one user correction of an original requirement / deliveries with documented feedback coverage for the agreed period | Dated feedback summary linked to the brief and delivered revision. Exclude new preferences. Silence without coverage is unknown. |
| Routing accuracy | Decisions matching all applicable routing rules / independently assessable routing decisions | Compare expected role, permissions, data class, independence and provider constraints with [routing guidance](../.ai/policies/ATLAS_ROUTING.md), dispatch evidence and substitutions. A required refusal can be correct. A proven breach fails. Missing proof of compliance otherwise leaves the decision unknown. |
| Repeat failures | Comparable reruns reproducing the same prior failure / scored comparable reruns after an evidenced failure | Match the failed criterion and failure cause in both reviews. A different failure still fails the case but does not count as recurrence. |
| Duration | Sum of elapsed seconds / timed invocations | Matched start and finish from the same invocation timer. Parallel durations overlap, so their sum does not measure objective elapsed time. |
| Tokens | Sum of provider-reported total tokens / invocations with complete token usage | Provider usage tied to invocation IDs. Report input and output separately when available. Avoid double counting cached or reasoning subtotals. |
| Cost | Sum of attributable charges / invocations with known charges, per currency | Provider billing or usage records linked to invocations. Keep estimates using dated model rates separate from actual charges. An unallocated subscription leaves per-run cost unknown. |

## Synthetic examples

- Four assignments produce two first accepts, one request for correction and one missing review. First-pass acceptance is 2/3 and rework is 1/3, each with one unknown. Two corrective edits still count once. Of two accepted deliveries with complete follow-up, one has a confirmed escape (1/2). Only one has feedback coverage and it received a correction (1/1, one unknown).
- Three previously passing cases yield one pass, one failure and one unavailable run. Regression passes are 1/2 with one unknown. Of two previously failing cases, one repeats the same error and one fails differently. Repeat failures are 1/2. Two compliant routes, one prohibited route and one unverified route give 2/3 routing accuracy with one unknown.
- Two invocations take 6 and 10 seconds. Duration averages 8 seconds (16 total, 2/2 measured). Only one reports 900 tokens, giving a partial total and observed mean of 900 (1/2 measured). Neither reports charges, so cost is unknown (0/2).

## Recorded baseline

`just agents-measure .ai/evaluations/runs-2026-12-29.json` reproduces the T-30 and T-31 helper calls. The run IDs are local to that file. `requestId` names the original receipt. Seven native T-31 calls are left out because their receipts have no case hash or start time.

- 29 of 48 calls returned (Claude 20/20, Codex 9/28). The 19 incomplete calls stay unscored.
- 16 of 21 scored verdicts passed, with 27 unknown. Every failure is the desktop case. Four share one cause, Claude fencing its JSON.
- Returned calls averaged 41.41 seconds in Claude and 19.31 in Codex. The Codex mean over all calls, 7.81, is low only because failed calls end quickly.
- No lesson condition shows a gain. The numbered cases already passed blind.
- These runs used the combined scorer at 48ba5fc, which failed all three decisions on one format error. Since f828dc9 format, decision, evidence and owner are separate checks. Keep the two apart. The per-group rows separate commits. The client, condition and overall totals do not.
- The nine returned Codex calls predate the T-82 context fix, so their isolation is unverified. Their answers stand.
- Tokens and cost are unknown (0/48). Stale recall was never exercised live. Native fallbacks have no comparable receipts, so fallback quality is unknown. Source correctness is known only for the two Codex desktop runs. The four fenced Claude answers never reached the quote check.

Most groups hold one call, so these numbers can show a repeat failure but cannot rank clients, models or effort. The repeat also comes from one case, commit and day, with three different inputs.

T-84 repeated the desktop case with eight live Claude calls per prompt, split between Product and Challenger. Version 1 was fenced in 8 of 8. Version 2, which asks for a bare array, was fenced in 0 of 8. Decisions and quotes passed in all 16. One Codex call per role on version 2 also returned a bare array and passed every check.

## When to ask the specialist

T-37 compared direct source checks, the bounded query and mgagent on synthetic cases (traces at 02f162e, seeded faults at 00592cc).

| Case | Source walk and bounded query | Specialist |
|---|---|---|
| Eight file traces | Agreed on all eight. One had no links in either, so it shows only shared absence. One reported its hop limit. | Not needed |
| Reversed dependency in the projection | Disagreed, 4 tasks against 2 | Not run |
| Chain of 15 hops | Disagreed, 16 tasks against 13. The query reported its limit. | Not needed |
| Reversed architecture edge | The regression named the wrong direction | Two wrong answers, then two correct after the prompt gave both nodes and the template. Later unavailable. |

The user approved this threshold on 2026-12-29: ask mgagent for a diagnosis only when a source check and the bounded query still disagree after checking reported limits, or a failing regression has not located the fault. Comparing two readings of the same store cannot reveal a wrong edge, so start from source. It narrows the earlier rule, which set no threshold, and leaves optimization requests as they are. No recorded case shows that mgagent helps, and its tokens and cost are unknown.
