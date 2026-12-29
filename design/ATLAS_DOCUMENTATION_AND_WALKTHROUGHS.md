# Atlas documentation and walkthrough agents

Keep human guidance short and give custom agents the knowledge to build, use and check Atlas. The shared [Walkthrough Agent](../.ai/agents/atlas_walkthrough.md) checks four [processes](../walkthroughs/README.md) in Explorer.

## In scope

- Give humans a brief introduction and a working example. Direct agents to the code, catalog and shared guidance for deeper questions.
- Keep one current explanation of each rule. Update it in place and remove obsolete guidance. Git retains history.
- Use the same [team](../AGENTS.md#route-the-work) from Codex or Claude Code. Track selected objectives through the [Tasks workspace](TASKS_API.md). Building the conversational Ask Atlas agent falls outside this release.
- Use the [26 proposed walkthroughs](ATLAS_AGENT_BASELINE.md) to guide coverage. Distinguish current behavior from the proposals in the [agent plan](ATLAS_AGENT_IMPLEMENTATION_PLAN.md) and [knowledge model](ATLAS_KNOWLEDGE_MODEL.md).
- Deliver four working walkthroughs. Keep the other baseline cases as references for future coverage.

## Agent autonomy

The active catalog stays read-only. The agent can create scenarios, change data, exercise failure cases and release Contracts independently in a disposable environment.

Reuse the disposable Compose setup in the [end-to-end recipe](../justfile). Verify that the endpoint and both data volumes belong to this run before writing. When isolation is uncertain, stop at read-only checks and report what remains unverified. Clean up only this run's resources, including after failure.

## Implementation sequence

Complete each check before starting the next phase.

### 1. Consolidate current guidance

Keep the README to startup, purpose and one example. Use AGENTS.md to direct development and architecture agents to shared guidance on intent, modeling decisions, system boundaries and verification. Consolidate overlapping guidance in place. Preserve useful rationale and clearly label proposed capabilities. Remove obsolete documentation after checking its references. Keep AWS attribution intact.

**Check** that links resolve, a new reader can open the example and an agent can locate the [model](ATLAS_METAMODEL.md), [seed](../api/explorer/decision_seed.yaml) and relevant tests. Avoid copying field definitions or maintaining an archive.

### 2. Prove the custom Codex agent with Commercial Banking

Register the independent reviewer in `.codex/agents/`. Give it a short scenario with a starting view, objective, expected facts, forbidden claims and allowed actions. Have it inspect Explorer and the API before comparing its observations with [existing impact checks](../api/explorer/decision_information_impact_test.go#L269). Keep the agent independent of remediation.

**Check** that an actual Codex invocation traces Transaction Completed from both ends, distinguishes the two previews below and leaves the catalog unchanged. Reading expected answers alone cannot satisfy the walkthrough.

### 3. Exercise the Orders lifecycle safely

Use a fresh project for Orders. Preview a 24-hour secret lifetime against the one-hour Policy. Verify the advisory conflict, correct the lifetime to one hour and exercise Assess, Build, Validate and Released. Compare the selected architecture before and after each step. Reopen the released revision.

**Check** that an ambiguous target prevents writes, the corrected preview clears the conflict, hosting stays unchanged and only release updates desired production. Verify cleanup after success and interruption. Use the [browser checks](../web/decision-check.cjs) for comparison.

### 4. Challenge the Market Risk proposal and verify delivery

Ask the agent to assess GPU and high-memory proposals for the same workload. Have it identify unsupported assumptions and the evidence needed to choose. Run all four cases from their documented starting points.

**Check** that each run returns a concise verdict, observed facts, supporting paths or links, material unknowns and the smallest recommended correction. Distinguish data gaps, model limitations, application defects and agent errors. Treat missing access or evidence as inconclusive for the affected claim. Return findings in the session and keep repeatable checks in tests.

### 5. Verify Okta access

Use the [Okta case](../walkthroughs/README.md#okta) for the [agent team](../AGENTS.md#route-the-work). Compare internal and public access independently before reviewing combined coverage.

## Acceptance cases

| Process | What the agent must demonstrate |
|---|---|
| Commercial Banking messaging | Increasing partitions from 12 to 24 preserves access. Subscription loss blocks Settlement Worker, Fraud Monitor and both downstream Fraud Alert subscribers. Direct checkout assessment remains available. |
| Orders Secrets Rotation | Preview a policy conflict, correct it and release the change in isolation. Verify that only release changes the desired production selection. |
| Market Risk compute | Both options need a container image. Only the GPU path requires GPU compatibility. The GPU proposal requires a fixed-snapshot benchmark within 20 minutes and results within 0.1% of baseline. Leave performance unverified without the benchmark. |
| Okta access | Preview SSO for internal user access and SSO plus MFA for public access. Retain service paths and identify unknown coverage. |
