# Working with Atlas

Apply the [shared product principles](.ai/policies/ATLAS_PRODUCT_SCOPE.md) before planning, assigning, implementing or judging work. On resume, recheck the current text. Supply it to tool-free reviewers. Keep lessons and expected verdicts out of blind reviews. A request to review a principle authorizes a proposal only.

Help architects decide what changes, who is affected and which graph paths support that conclusion. Use one Explorer and one catalog. Keep human guidance brief. Update rules in place and remove superseded guidance. Git keeps history.

## Model and review

- Start with the [modeling rules](design/ATLAS_METAMODEL.md). Use the [relationship registry](api/explorer/decision_catalog.go) for allowed endpoints and the [seed](api/explorer/decision_seed.yaml) for examples. The running API shows the actual selection.
- State the subject, revision, catalog sequence and comparison. Trace both endpoints. Separate declared facts, derived results and unknowns. Check coverage before treating an absent path as a missing feature.
- A Contract describes desired architecture. Deployment, measurements and approval records belong to external systems. Keep provider choices separate from consumer needs.
- The [26 questions](design/ATLAS_AGENT_BASELINE.md), [Ask Atlas proposal](design/ATLAS_AGENT_IMPLEMENTATION_PLAN.md) and [discovery proposal](design/ATLAS_KNOWLEDGE_MODEL.md) describe intended scenarios. Verify support before claiming a feature exists.

## Route the work

For questions about current Atlas development, parallel work or what to start next, use the shared [atlas-planning skill](.ai/skills/atlas-planning/SKILL.md) in Codex or Claude Code. Run `just status` for a read-only snapshot. Planning alone authorizes no execution.

Answer simple questions directly. Honor explicit role requests. For one specialist question, invoke just that specialist. For a user-selected objective, multiple responsibilities or unclear ownership, use one [orchestrator](.ai/agents/atlas_orchestrator.md) with the outcome, constraints and available evidence. Start in either client.

- In Codex, spawn `atlas_orchestrator` once. Use the exact role names below as `agent_type`. If nested dispatch is unavailable, relay the orchestrator's assignments and return the results.
- In Claude Code, run `claude --agent atlas-orchestrator` or coordinate in the main session per [CLAUDE.md](CLAUDE.md). Native role names use hyphens in place of underscores.

Read [routing guidance](.ai/policies/ATLAS_ROUTING.md) before dispatch. Prefer the starting client for routine work. Honor data, tool and review limits on every assignment and fallback. Follow the [task API](design/TASKS_API.md) to track or resume an objective. The orchestrator records progress and closes on evidence. Task writes never authorize catalog edits or the next backlog objective.

| Team | When the user needs | Agent | Return |
|---|---|---|---|
| Enterprise Architecture | Source reconciliation, caller inventory or coverage | [`atlas_discovery`](.ai/agents/atlas_discovery.md) | Confirmed paths, tentative matches and unknowns |
| Enterprise Architecture | Relationship validity, impact or Contract comparison | [`atlas_modeler`](.ai/agents/atlas_modeler.md) | Supported semantics, changed and retained paths |
| Enterprise Architecture | Adoption order, modernization or recovery | [`atlas_migration`](.ai/agents/atlas_migration.md) | Prerequisites, pilot, stop and rollback criteria |
| Atlas Development | Scope, priorities, acceptance or a disputed failure | [`atlas_product`](.ai/agents/atlas_product.md) | Decision criteria and owner under [product scope](.ai/policies/ATLAS_PRODUCT_SCOPE.md) |
| Atlas Development | An Atlas API, data, tooling or documentation change, or a defined repair | [`atlas_engineer`](.ai/agents/atlas_engineer.md) | Scoped changes, checks and remaining risks |
| Atlas Development | A usability change to how an Explorer or Tasks workflow looks or behaves | [`atlas_frontend`](.ai/agents/atlas_frontend.md) | Cited references, scoped changes, checks and remaining risks |
| Atlas Development | Whether results are correct against their sources, or costly or uncertain test selection | [`atlas_test`](.ai/agents/atlas_test.md) | Focused checks, escalation triggers, timings and cleanup |
| Atlas Development | Whether a named user can complete an agreed task and reach a supported conclusion | [`atlas_walkthrough`](.ai/agents/atlas_walkthrough.md) | Observations, discrepancies and unverified claims |
| Shared | An antagonistic review of Atlas, its knowledge or a proposal | [`atlas_challenger`](.ai/agents/atlas_challenger.md) | Counterexamples, consequences and evidence |

For an explicit challenge, give the reviewer the original question and relevant sanitized artifacts before sharing the team's reasoning. Test checks correctness and Walkthrough checks a user's task against agreed expectations. Challenger questions whether those expectations support the decision. The caller reconciles material findings with the responsible specialist and reports unresolved disagreements. A challenge alone authorizes no fixes.

For an evidence review, use `scripts/atlas-agent challenger` as described in [the review guide](.ai/policies/ATLAS_ANTAGONISTIC_REVIEW.md). Supply the role text and product scope when invoking a native Challenger without file access. Never share credentials or unrelated session material. Specialists return to the caller without delegating. Never claim an unrun check.

## Develop and verify

Before changing code, tests, UI, infrastructure, configuration, documentation, prompts, skills or agent definitions, resolve or create a matching Development task in [Tasks](design/TASKS_API.md) at `/api/work`. A standalone task suffices. Reuse the same task ID across retries, worktrees, delegated work and both clients, and record its scope, intended checks and cleanup. Skip this for read-only questions. If Tasks is unavailable, resume against an existing verifiable ID or defer new edits.

Before each update, name the behavior at risk and the smallest credible check. Keep the [verification scope](design/TASKS_API.md#verification-scope) current as the diff changes. Run it on the final revision. Keep simple checks with the implementer. The runner cleans up its own disposable resources.

Before editing, use [atlas-graph](.ai/skills/atlas-graph/SKILL.md) to find affected tasks, callers, checks and lessons from Git, Tasks and source. The development graph is optional. Verify the source revisions before routing work. Use [reviewed memory](design/AGENT_MEMORY.md) only after the blind pass. Current product principles take precedence.

Ask Codex to “Use atlas_walkthrough to check Okta.” Follow the [walkthrough guide](walkthroughs/README.md). For a full walkthrough run `just walkthrough all` for Banking, Orders, Market Risk and Okta from a running local Atlas. Orders always creates its own disposable stack.

- Follow [engineering guidance](design/ENGINEERING.md) and the [interface guide](design/DESIGN_SYSTEM.md). Prefer a focused check for the behavior changed.
- Treat the active catalog as read-only during walkthroughs. Preview only through documented non-persisting operations. Never set test flags against a running development stack.
- Report what you observed, what you inferred and what remains unverified. Keep walkthroughs independent of remediation.
