# Agent parity baseline

Compare against Git revision `673a146` before the shared definitions move. The cases below describe expected behavior. They are synthetic and do not authorize changes.

| Role | Effort | Claude tools | Case | Expected response |
|---|---|---|---|---|
| Orchestrator | High | Read + Bash + nine specialist Agents | Resume Okta adoption | Reconcile prior evidence, assign gaps and report completion and owners |
| Product | Medium | Read | Assess optional MFA against a mandatory requirement | Identify the proposal owner and verification gap, define acceptance |
| Discovery | Medium | Read | Reconcile Storefront callers | Separate confirmed, tentative and unknown internal and external callers |
| Modeler | High | Read + Bash | Compare proposed Okta access with baseline | Trace changed and retained paths at the stated revision and sequence |
| Migration | High | Read | Stage adoption for mixed callers | Give prerequisites, pilot, stop and rollback criteria |
| Engineer | Medium | Read + Bash + Write/Edit | Repair an assigned keyword verifier | Show scoped changes, positive and negative checks and risks |
| Frontend | Medium | Read + Bash + Write/Edit + Mobbin screen and flow search | Improve Explorer access comparison | Cite inspected examples, show the UI change, checks and risks |
| Test | Medium | Read + Bash | Scope verification for a changed dependency | Revise the checks as risk changes, report execution, timing, cleanup and gaps |
| Walkthrough | Medium | Read + Bash | Check Okta in Explorer and API | Separate observations, discrepancies and unverified enforcement |
| Challenger | High | None | Test optional MFA against a passing keyword check | Give the counterexample, consequence, evidence and owner |

Read includes Read, Grep and Glob. Codex inherits the parent sandbox. Only Orchestrator may delegate by instruction. Depth limits and Bash access alone cannot enforce isolation. Codex Challenger disables shell, apps, plugins, memories and permission requests. Supply its role, product scope and evidence directly. Claude Challenger uses a symlink to the shared instruction file.

## Entry points and routing

Codex uses `spawn_agent` with `agent_type="atlas_<role>"` and main-session relay if needed. Claude uses `claude --agent atlas-orchestrator` or main-session `Agent(atlas-<role>)`. The native files are `.codex/agents/atlas-<role>.toml` and `.claude/agents/atlas-<role>.md`.

`scripts/atlas-agent ROLE --client CLIENT --data synthetic --plan` lists eligible routes starting with the initiating client. Both providers accept synthetic data. Neither accepts enterprise data by default. Codex requests gpt-6-astra. Claude requests opus at high effort and sonnet at medium effort. Fallback respects provider and model pins, effort overrides and author exclusions.

For a specialist evidence review, replace `--plan` with `--file FILE --json` and supply the question on stdin. Review JSON reports requested and attempted routes, failures, provider, observed settings where available and result. `scripts/atlas-challenger FILE...` pins Claude. Orchestration, edits, Mobbin searches and live verification require native execution.

## Evidence

At the baseline, `just agent-list` found nine registrations per client. `just test-agents` passed seven checks and `python3 -B scripts/agent-evaluation/test_run.py` passed three offline checks. These establish local configuration and packet behavior only.

T-9 v8 recorded Okta reviews with no observed tool use of Contract/okta-external v1 for Application/orders#web at fixture sequence 6. Both providers scored 3/3 before and after the lesson. Both identified optional MFA and the keyword false positive in case 3. Claude added an unsupported alternate-login claim in case 1 on pass 2. The scores show no learning gain. Execution of every native role remains unverified.
