# Atlas agent implementation plan

**Status — Proposed.** Build one conversational agent inside Atlas Explorer. Use the [agent baseline](ATLAS_AGENT_BASELINE.md) as the behavior specification and its 26 walkthroughs as acceptance cases. Start with the synthetic local catalog.

## First demonstration

An application architect opens Transaction Processing and asks **“Who relies on Transaction Completed?”** The agent shows the known consumers, explains how the information reaches them and links each claim to Explorer. The architect follows a link to Enterprise Messaging and asks **“Who would lose access if we stopped supporting subscriptions?”** The agent uses the existing proposal to explain the impact from the provider's perspective.

Deliver the first question and its reverse lookup in milestone 1. Add the proposed change in milestone 3. By milestone 4 the architect can ask **“Draft the increase to 24 partitions instead. Keep the existing version and access.”** The Agreement editor opens with a preview of only that change. Nothing has been saved.

This sequence tests the essential handoff. Can the agent follow a question across application and provider boundaries, distinguish two proposals and carry only the chosen scope into a Contract?

## Architecture decision

Add an **Ask Atlas** panel to the existing React Explorer and a single proposed `POST /api/agent` route to the Go service. Let the model interpret the question, select from a small set of operations and explain the returned facts. Let Atlas resolve identities, versions, paths, policy terms and impact. Reuse the same computations as the screens users open to check the answer.

| Existing implementation | Planned use |
|---|---|
| [Explorer.tsx](../web/src/enterprise/Explorer.tsx) and [start.ts](../web/src/enterprise/start.ts) | Mount the panel above individual views. Pass the current record, component, route and available sequence. Keep Back navigation working. |
| [main.go](../api/explorer/main.go) and [decision_store.go](../api/explorer/decision_store.go) | Register the route and read a consistent catalog snapshot from decision history. |
| [decision_catalog.go](../api/explorer/decision_catalog.go) and [decision_impact.go](../api/explorer/decision_impact.go) | Resolve names and identifiers, follow relationships in either direction and explain affected paths. |
| [decision_http.go](../api/explorer/decision_http.go), [decision_contract.go](../api/explorer/decision_contract.go) and [decision_types.go](../api/explorer/decision_types.go) | Reuse revision replay, proposal preparation, comparison and enrichment. Keep persistence outside the agent. |
| [EmbeddedRoadmap.tsx](../web/src/enterprise/EmbeddedRoadmap.tsx) and [ContractDetail.tsx](../web/src/enterprise/ContractDetail.tsx) | Open existing comparisons and transfer a proposed agreement into the editor for preview and review. |

Use one server-side model with structured tool calls. Choose the provider available to this project before the first live run. Keep credentials on the server and use a scripted model in tests. No second catalog, direct model access to SQL or Cypher, vector index, new service or persistent chat store is needed for the first version.

### One turn through the application

1. Explorer sends the question, visible selection, last known catalog sequence and a bounded set of recent turns with selected record IDs. Show the active scope next to the question. An explicit name in the question takes precedence over the open page.
2. Go validates IDs and resolves the view. Distinguish current desired production, a specific historical revision and a proposed target. Never silently substitute the latest selection for a requested revision. The [knowledge model](ATLAS_KNOWLEDGE_MODEL.md) proposes an Understood view. Do not simulate that view with agreed data.
3. Read a consistent history snapshot under the existing synchronization rules. Release the shared lock before calling the model. Use private copies for any mutable preview input. Bound the number of operations, returned paths and response time. Mark truncated results.
4. Return a concise answer with evidence references, material unknowns and an optional next action. Each reference identifies a record or relationship, its source view and revision where applicable. Resolve links in Explorer using known routes. Reject references absent from tool results and omit unsupported claims or return a factual fallback.
5. Keep the conversation in memory for the open session. Switching pages updates the visible scope without discarding explicitly selected records. A new conversation clears it. On sequence changes, refresh affected facts and rerun stale comparisons before offering a draft.

## Delivery milestones

### 1. Explore a dependency from either end

**Walkthroughs A01–A04 and B01.** Start with a small end-to-end feature that works in Explorer.

- In the Go explorer package, add focused tests against the [seed](../api/explorer/decision_seed.yaml) before adding model calls. Establish the expected producer, information, stream, subscribers and evidence for Transaction Completed.
- Implement `find_records`, `inspect_record` and `trace_relationships` as typed, bounded Go operations. Preserve direction and relationship type. Distinguish production and consumption of information from binding to a provider and having an access mode.
- Add the route, a short instruction set derived from the baseline and a minimal panel with submit, cancel, clear, evidence links and error handling. Ask a disambiguating question only when the choice changes the answer.
- Run the same questions through scripted tool calls and one configured live model. Compare the result with Explorer.

**Exit test.** Starting at Transaction Processing and Enterprise Messaging identifies Settlement Worker and Fraud Monitor through the same stream. The answer distinguishes the direct checkout call. Clicking a source and returning preserves context. An absent transport for Order Created remains unknown. No journal entry is added.

### 2. Discover a capability and explain setup

**Walkthroughs A05–A08, B02, B04, B06 and B07.** Extend the existing operations to follow capability, product, version, Blueprint, provider and consumer relationships.

- Support discovery by need, capability or product. Search relevant terms and compare the returned candidates against the user's criteria. Explain overlap without merging similarly named records.
- Answer “How do I use Kafka?” by identifying whether the user needs publish access, subscribe access or a provider change. Show selected and available versions separately, relevant configuration, ownership, prerequisites and comparable uses.
- For a provider introducing an offering, describe proposed responsibilities, constraints and unresolved approvals. Keep the suggestion in conversation.

**Exit test.** On the seed, distinguish Managed MSK 2.0.0 with 12 partitions from available 2.1.0. Explain what the application team must confirm with Enterprise Messaging. Invent no onboarding instructions, eligibility or capacity. Include a second case using Market Risk to check that comparison works beyond Kafka.

### 3. Explain impact using Atlas previews

**Walkthroughs A09, B03, B05 and C06.** Add `compare_change` for existing Contracts and roadmap proposals. Start with a single proposal. Use the existing combined roadmap comparison when multiple proposals are explicitly selected.

- Share read-only comparison logic with the current decision handler. Extract only the calculation needed by both callers. Preserve baseline, current selection, proposed target, affected paths, policy findings and unresolved issues as separate fields.
- Explain why each material consumer appears, what remains intact and which effects require validation. Distinguish missing consumer information from confirmed absence. Link to Impact or Roadmap.
- For retirement, trace remaining consumers and commitments. If no retirement proposal exists, present known dependencies and identify the missing comparison.

**Exit test.** Increasing partitions preserves declared access. Removing subscriptions blocks Settlement Worker and Fraud Monitor and affects Fraud Alert consumers. Direct checkout assessment remains available. The Orders Secrets Rotation case reports the policy limit and leaves actual lifetime unknown. Preview leaves the catalog sequence unchanged.

### 4. Prepare and revise a Contract

**Walkthroughs C01–C05 and C07–C10.** Add `preview_draft` for a narrowly scoped change to an existing binding. Expand supported edits only as walkthroughs require them.

- Convert the selected intent into a validated Atlas proposal. Include objective, baseline, target, pinned Blueprint, inclusions, exclusions, assumptions, obligations and verification criteria. Map fields to the existing agreement schema. Display any unsupported material as review notes and make clear what will transfer.
- Use the same validation and proposal calculation as `POST /api/decisions/preview`. Present the computed difference alongside the draft. Show missing evidence and decisions explicitly.
- Add **Open in Agreement** to transfer the unsaved proposal in memory. Respect unsaved editor changes. Recheck sequence and baseline on entry. If stale, refresh and show the revised comparison before proceeding.
- Keep Save, Build, Validate and Release in the existing UI. Explain that Assess captures the baseline on save, Build freezes terms, Validate checks current selections and Released updates desired production. Amend frozen terms through a new revision. Trace historical decisions through revision replay.
- Compare verification criteria with supplied evidence. Identify external approvals and checks still outstanding. Jira and release tooling continue to manage delivery.

**Exit test.** Explore both a version upgrade and a partition increase. Draft only the increase. Expand scope to include the upgrade, then remove it. Assert that each preview matches the selected scope, the original agreement is preserved and reopening the released revision never implies runtime verification.

## Evaluation and rollout

For each milestone, add a row per walkthrough ID to a small test fixture with the starting selection, user question, required facts and links, forbidden claims and expected write count. Use the baseline's eight evaluation checks as cross-cutting acceptance criteria. Compare facts and paths instead of matching whole paragraphs.

| Check | How to run during implementation |
|---|---|
| Catalog and agent behavior | Add focused Go tests named `TestAgent…`. Run `go -C api test ./explorer -run '^TestAgent' -count=1` with scripted tool calls. |
| Explorer interaction | Add `web/agent-check.cjs` using the existing browser checks as examples. Exercise selection, evidence navigation, cancellation, stale context and draft transfer against disposable data. |
| Model quality | Run the four baseline walkthroughs with the chosen model on synthetic data. Review factual support, missing caveats, useful next actions and response time. Keep this separate from deterministic checks. |
| Failure handling | Exercise ambiguous IDs, unavailable history, provider timeout, malformed tool calls, misleading instructions in catalog text, missing evidence and concurrent changes. Verify no writes and no stuck Explorer requests. |

Keep the first release local and opt-in. The current Explorer has no authentication. Leave the panel unavailable when the model is unconfigured. Send only the relevant catalog fields to the model, treat record content as data and keep prompts and credentials out of routine logs. The agent can call only the named read and preview operations. Disabling its route and panel restores the existing experience without a data migration.

Before using enterprise data, decide which model endpoint may receive it and enforce the same access boundaries as the catalog. Defer autonomous writes, external delivery integrations, persistent investigations and rollout management. None is required to demonstrate the 26 walkthroughs.

## First implementation task

Write a failing Go test for “Who relies on Transaction Completed?” using the current decision seed. Assert the exact evidence paths from both entry points. Implement the smallest read operation that makes it pass, then expose that operation through Ask Atlas. This establishes the answer the model must be able to explain before adding broader discovery or authoring.
