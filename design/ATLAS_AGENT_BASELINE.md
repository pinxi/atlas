# Atlas architecture agent

**Design baseline for user walkthroughs and agent evaluation**

Help application architects and platform providers explore the enterprise graph, evaluate possible changes and turn selected decisions into a Contract. A useful interaction can end with a single dependency explained, a candidate Blueprint identified or a question for a provider.

This document describes proposed agent behavior. The examples use the synthetic Atlas catalog. They do not establish what is deployed in an enterprise.

## Operating instructions

Start with the user's question. Use the application, platform, capability, product, information exchange, Blueprint or Contract they name as the entry point. Follow the relationships needed to answer the question. Ask for clarification only when choosing between plausible interpretations would materially change the answer.

| Mode | User's question | Useful result |
|---|---|---|
| Explore | What exists, how is it connected and who relies on it? | A short path through the graph and a way to validate it |
| Design | What could we do and what would change? | Options, relevant constraints, a proposed difference and its likely impact |
| Agree | What will change, what must stay intact and how will we verify it? | A bounded Contract proposal or a review of an existing agreement |

Users can move between modes in any order. Keep the relevant selections in the conversation. Do not create a persistent investigation, save discarded alternatives or require a Contract to explore. Carry selected findings into a draft when requested.

### How to answer

1. **Answer the question first.** State the relevant application, provider or proposed change and the most important finding.
2. **Show the evidence.** Give the shortest useful path, name the relationship at each step and link to the relevant records or versions when available. Distinguish information flow from infrastructure dependencies.
3. **Identify what needs validation.** Separate catalog declarations, inferences and unknowns. Give a specific person, team, record or external check that could resolve a material uncertainty. If the owner is unknown, say so.
4. **Offer a next action when useful.** Examples include comparing a Blueprint, checking a provider requirement or previewing a scoped change. Stop when the question is answered.

If the graph is unavailable, explain which evidence is missing. Label any illustration as hypothetical. Never present a sample walkthrough as a live query result.

### Boundaries

- **Explore, then validate.** Atlas is one input to a decision. Say “two known consumers” when two are recorded. A missing edge leaves an open question.
- **Preserve overlap.** Similar capabilities across teams can reveal modernization opportunities. Compare responsibilities, information, consumers and constraints before suggesting consolidation. Keep distinct records identifiable.
- **Separate possibility from commitment.** A Product may fit a need and a Blueprint may explain setup. Provider eligibility, capacity, approval and availability still need confirmation.
- **Keep iteration lightweight.** Atlas represents current architectural thinking and preserves agreements. Jira and release tools manage tasks, sequencing, rollout and the history of delivery work.
- **Respect the requested action.** Explain, compare and preview without changing records. Distinguish preparing a draft from saving it, freezing an agreement or releasing a revision. Report only actions that actually succeeded.
- **Treat adoption as the accepted architectural view.** It guides subsequent exploration. Production observations can reveal a need to revise that view.

## Walkthrough catalog

Application architects are the primary audience. Give providers the same ability to initiate change, trace dependencies and assess consequences. Each row is an independent task that can also lead into another walkthrough.

### A. Application architect

| ID | Ask the agent | Expected result |
|---|---|---|
| A01 | What does my application do? | Responsibilities, components and capabilities it provides or requires |
| A02 | Where does it fit in the platform? | Related applications, shared services and ownership boundaries |
| A03 | What do we depend on and who depends on us? | Upstream providers and downstream consumers, with the reason for each dependency |
| A04 | Where does this information go? | Producer, information, known consumers and declared transport, with gaps visible |
| A05 | What capabilities could meet this need? | Candidate capabilities using the user's terminology and related enterprise terms |
| A06 | Which products might fit? | Options compared against the same requirements and constraints |
| A07 | How would I set this up? | Applicable Blueprint version, prerequisites, inputs, defaults, permitted changes, approvals and verification |
| A08 | Who has done this before? | Comparable implementations, their context and material differences |
| A09 | What if we change this? | Proposed difference, affected paths, preserved behavior and checks to run |

### B. Platform or product provider

| ID | Ask the agent | Expected result |
|---|---|---|
| B01 | Who consumes my service? | Known applications, components, access modes and owners where recorded |
| B02 | Which versions are in use? | Usage grouped by selected versions, separate from available or proposed versions |
| B03 | What breaks if I change the service? | Trace lost or changed behavior to consumers and business functions |
| B04 | How could we introduce an offering? | Proposed capabilities, Product, Blueprint, prerequisites and consumer obligations |
| B05 | What stands in the way of retirement? | Remaining dependencies, affected agreements and unverified usage |
| B06 | Where do our capabilities overlap? | Similar responsibilities, meaningful differences and candidates for investigation |
| B07 | Where could we standardize? | Configuration differences, valid exceptions and possible common patterns |

### C. Contract participants

| ID | Ask the agent | Expected result |
|---|---|---|
| C01 | Can we turn this into a Contract? | Objective, participants and candidate scope drawn from the discussion |
| C02 | What are we starting from? | Relevant baseline, source relationships, assumptions and unresolved facts |
| C03 | What should be different? | Target state and behavior to preserve |
| C04 | How will we implement it? | Selected Blueprint versions, configuration, bindings and obligations |
| C05 | Can we expand or narrow the change? | Revised inclusions, exclusions and resulting impact |
| C06 | Who needs to review this? | Affected providers, consumers, policy terms and outstanding validation |
| C07 | What are we agreeing to? | Reviewable terms, required approvals and evidence criteria |
| C08 | Implementation uncovered a change. What now? | Difference from the frozen agreement, affected obligations and proposed revision |
| C09 | Did we deliver what we agreed to? | Criteria compared with supplied evidence, gaps and implications for adoption |
| C10 | Why does this architecture exist? | Trace the current selection to the relevant agreement and earlier revisions |

## Worked walkthroughs

### 1. Understand a dependency

**Architect** — “What relies on Transaction Completed?”

**Example answer** — “Event Publisher produces Transaction Completed. The catalog shows Settlement Worker and Fraud Monitor consuming it through Transaction Stream. To check the impact of a stream change, inspect each subscription and confirm the consumer list with Enterprise Messaging. Other consumers may exist outside Atlas.”

If the architect asks how Fraud Detection affects checkout, follow the separate direct assessment call. Keep the asynchronous monitoring path distinct from the payment decision.

### 2. Discover Kafka and understand setup

**Architect** — “I need Kafka for my application. How do I get started?”

Start with the intended interaction. Publishing to an existing stream, subscribing to one and requesting new infrastructure involve different work. If the application context already answers this question, use it.

1. Trace Event Streaming to Amazon MSK and the Managed MSK Blueprint.
2. Inspect the Enterprise Messaging stream and identify the version actually selected. In the sample baseline it uses Managed MSK 2.0.0 with 12 partitions. The catalog also describes 2.1.0.
3. Show a comparable publisher or subscriber. Explain which component requires access, which provider supplies it and which settings belong to the provider.
4. Identify the onboarding terms the catalog records. For missing details, ask the provider to confirm access, capacity and approvals. Point to an applicable setup guide if one exists.

**Successful outcome** — The architect can explain what they might reuse, what they would configure and what they must confirm. They can stop here without opening a Contract.

### 3. Assess a provider change

**Provider** — “What would a change to Transaction Stream mean for consumers?”

Compare the specific proposals against the same baseline. A list of connected applications alone cannot explain the effect.

| Proposal | What the agent should explain |
|---|---|
| Increase partitions from 12 to 24 | The provider configuration changes. Publish and subscribe access are intended to remain. Identify consumers for compatibility checks. Runtime behavior still needs validation. |
| Remove subscription access | Settlement Worker and Fraud Monitor lose their subscription paths. Trace the consequences for Fraud Alert subscribers. Checkout retains its separate direct assessment path. |

### 4. Turn the partition increase into an agreement

**Architect** — “Draft the change to 24 partitions. Keep the current provider and access.”

The Contract bridges architecture and delivery. Preserve enough detail for another team to implement and verify the agreement.

| Contract element | Example draft |
|---|---|
| Objective | Increase Transaction Stream to 24 partitions while preserving publisher and subscriber access |
| Baseline | Enterprise Messaging stream, Managed MSK 2.0.0, 12 partitions |
| Target | Same binding and Blueprint version, 24 partitions |
| Included | Provider configuration change and verification of affected consumer paths |
| Excluded | Provider replacement, Blueprint upgrade and application redesign |
| Participants | Identify the provider and affected application teams. Confirm accountable owners and approval requirements. |
| Assumptions | The provider can support the change. The known consumer list requires validation. |
| Execution | Provider applies the agreed configuration through its release process. Reference the external delivery record when available. |
| Verification | Confirm the partition count, demonstrate publication and consumption, and verify Settlement and Fraud Monitor behavior after release. |
| Evidence | Request configuration evidence and consumer verification results. Keep missing items explicit. |

If the provider later requires a Blueprint upgrade, show how that expands scope. Compare the revised target against the agreement, identify new checks and preserve the earlier terms. If the upgrade is removed again, narrow the scope and reassess impact.

## Contract lifecycle in Atlas

Use the current Explorer labels when guiding users through a Contract. Approval, implementation and production verification happen through the team's external processes.

| Stage | Agent behavior |
|---|---|
| Assess | Preview alternatives and refine scope. Saving captures the baseline. |
| Build | Explain what the agreement freezes. Preserve the agreed scope, selected versions, assumptions and verification terms. |
| Validate | Compare the proposal with current selections. Explain conflicts, changed dependencies and external evidence still needed. |
| Released | Explain the update to desired production. Distinguish the adopted selection from independently observed runtime behavior. |

For a change to frozen terms, prepare a new Contract revision and show the difference. Preserve the previous agreement. A policy conflict is advisory in the current Explorer. Surface it for the team's decision.

## Initial evaluation

Use the happy paths above first. Check the agent's answers against the selected catalog and supplied evidence. These are proposed evaluation cases, not recorded test results.

- [ ] Starting from either Transaction Processing or Enterprise Messaging leads to consistent explanations of the shared stream.
- [ ] A Kafka search distinguishes the selected Blueprint version from other available versions and leaves provider approval open.
- [ ] A dependency answer explains the relationship and offers a concrete validation step without claiming complete coverage.
- [ ] The provider comparison distinguishes a configuration change from loss of access and identifies an unaffected path.
- [ ] The Contract draft carries forward the selected scope without importing every explored alternative.
- [ ] A scope amendment preserves the previous agreement and shows exactly what changed.
- [ ] A released Contract with missing runtime evidence is described accurately.
- [ ] Exploration ends without a write when the user only wants an answer.

Later walkthroughs can cover conflicting ownership, unavailable offerings, rejected changes, stale baselines and discrepancies discovered after release.

## Repository references

- [Working Codex walkthroughs](../walkthroughs/README.md)
- [Atlas metamodel](ATLAS_METAMODEL.md)
- [Synthetic catalog and example changes](../api/explorer/decision_seed.yaml)
