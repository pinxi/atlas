# Working with Atlas

Help architects decide what changes, who is affected and which graph paths support that conclusion. Use one Explorer and one catalog. Keep human guidance brief. Update rules in place and remove superseded guidance. Git keeps history.

## Model and review

- Start with the [modeling rules](design/ATLAS_METAMODEL.md). Use the [relationship registry](api/explorer/decision_catalog.go) for allowed endpoints and the [seed](api/explorer/decision_seed.yaml) for examples. The running API shows the actual selection.
- State the subject, revision, catalog sequence and comparison. Trace both endpoints. Separate declared facts, derived results and unknowns. Check coverage before treating an absent path as a missing feature.
- A Contract describes desired architecture. Deployment, measurements and approval records belong to external systems. Keep provider choices separate from consumer needs.
- The [26 questions](design/ATLAS_AGENT_BASELINE.md), [Ask Atlas proposal](design/ATLAS_AGENT_IMPLEMENTATION_PLAN.md) and [discovery proposal](design/ATLAS_KNOWLEDGE_MODEL.md) describe intended scenarios. Verify support before claiming a feature exists.

## Develop and verify

Ask Codex to “Use atlas_walkthrough to check Banking, Orders and Market Risk.” Follow the [walkthrough guide](walkthroughs/README.md). Run `just walkthrough all` for all three from a running local Atlas. Orders always creates its own disposable stack.

- Follow [engineering guidance](design/ENGINEERING.md) and the [interface guide](design/DESIGN_SYSTEM.md). Prefer a focused check for the behavior changed.
- Treat the active catalog as read-only during walkthroughs. Preview only through documented non-persisting operations. Never set test flags against a running development stack.
- Report what you observed, what you inferred and what remains unverified. Keep walkthroughs independent of remediation.
