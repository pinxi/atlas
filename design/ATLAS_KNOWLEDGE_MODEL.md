# Atlas knowledge and architectural agreements

**Proposed design baseline after implementation review** · Reviewed against `741083f`

Atlas should let teams plan a migration with incomplete information, explain which assumptions shaped a decision and correct those assumptions without rewriting the agreement.

**Working direction.** Start with one enterprise catalog. Let teams progressively describe what they believe exists and make explicit, versioned architectural commitments where needed. Keep evidence and released selections distinguishable even when they describe the same relationship.

**Next design decision.** Can annotations and source mappings support an incomplete portfolio alongside the current released architecture, or does discovery need a separate representation? Use the [acceptance scenarios](#acceptance-scenarios) to decide. The storage design and API remain open.

## What the user should see

An architect inspecting Fraud Monitor should be able to answer three questions in one place.

| Question | Example during migration planning |
|---|---|
| What do we believe exists, and why? | An owner and a job schedule support delivery by file every 15 minutes. |
| What have we committed to? | Fraud Monitor consumes Order Created. The released agreement leaves the channel unspecified. |
| What would this Contract change? | Revision 2 proposes an adapter that forwards the file contents through Kafka. |

Keep the existing Contract comparison terminology. **Baseline** is the selection captured for a revision, **Current** is the latest desired production selection and **Target** is the proposed result. Show supporting or contradictory knowledge beside the relevant statement. An import can update our understanding without changing any of those selections.

Release changes desired production. Teams execute deployments, grant approvals and retain verification results externally. An observation may show that production differs from a released agreement. Atlas should make the difference visible without assuming its cause.

## What to reuse and what to add

The [Atlas metamodel](ATLAS_METAMODEL.md) already defines eight record kinds and seven relationships. Preserve that vocabulary and the existing Contract lifecycle. The discovery behaviors below are proposals. The YAML fragments illustrate intent and are not executable API requests.

| Responsibility | Existing behavior | Proposed addition |
|---|---|---|
| Identity | [Logical changes](../api/explorer/decision_logical.go#L55) require a registered Platform or Application. | Retain an unresolved source record until its identity and kind are known. Support partial catalog entries before a Contract exists. |
| Relationships | The graph derives paths from declared needs and offerings. | Qualify the precise statement or field that depends on an assumption. Show the effect of excluding it from analysis. |
| Agreement | [Assess captures a baseline and Build freezes the terms](../api/explorer/decision_contract.go). | Freeze material assumptions, their consequences and relevant source revisions in those terms. |
| Verification | [Agreement](../web/src/enterprise/ContractDetail.tsx#L567) displays gaps, requirements and criteria. | Link assumptions to the question or check that could resolve them. Distinguish required evidence from evidence received externally. |
| Impact | [Reassessment](../api/explorer/decision_reviews.go#L58) identifies released requirements affected by proposed architectural changes. | Flag affected drafts and frozen revisions when their premises change, even when the architecture stays identical. |

Defer a universal Claim entity, a second full architecture snapshot per Contract, numerical confidence scores and a separate approval workflow for knowledge. Preserve enough source history to revisit those choices if the examples below require more structure.

## Imports and identity

Start with file exports. A ServiceNow record containing only `APP001` and “Commercial Lending” is useful even if its owner, technology and classification are unknown. Keep it searchable as an unresolved source record. Avoid inventing a Platform, Component, Blueprint or implementation to satisfy [production validation](../api/explorer/decisions.go#L636).

Keep the source system, external ID, original hierarchy and export reference. Track the mapping to stable Atlas identities separately. One budget record might describe a Platform and five Applications. Several records might describe the same Application. Revising a mapping should preserve previous interpretations and flag decisions that relied on them.

| Import condition | Expected behavior |
|---|---|
| Identical export or repeated source record | Reuse the existing mapping and evidence. Repetition adds no independent corroboration. |
| New or changed record | Preview the candidate identity, changed fields and relationships with their sources. |
| Record missing from a partial export | Preserve previous knowledge. |
| Record missing from a complete export covering that subject | Flag possible retirement for investigation. |
| Sources disagree | Retain both accounts. Compare scope, environment and effective dates before choosing a working interpretation. |
| A rule repeats a rejected inference | Preserve the rejection and its reason. Reopen the question only when relevant evidence or the rule changes. |

## Architectural knowledge and Contract assumptions

**Architectural knowledge** qualifies an identity, property or relationship. Use a small set of labels for the basis of a statement.

| Basis | Meaning |
|---|---|
| Assumed | A pattern, rule or working hypothesis suggests it. |
| Reported | A person or record describes it. |
| Observed | Direct technical evidence supports it within a specific scope. |
| Confirmed | An accountable party has validated the interpretation. Retain the supporting evidence. |

These labels describe how we know something. An observed connection can still be attributed to the wrong Application. Retain the source reference, scope, date recorded, effective period when known and any reason for an inference or correction. Leave missing information unknown. A path derived from an assumed premise still depends on that premise.

**Discovery coverage** answers a different question. Two applications can each have zero known consumers. One team examined integrations with the owner and reviewed production traffic for a month. The other imported only a CMDB record. Show which areas were examined, when and within what scope. Only the first team can report “no consumers found in the examined period.” Neither can rule out a year-end batch job.

**Contract assumptions** explain what a decision depends on. An architect may rely on an inferred delivery channel, a four-hour cutover window or the availability of another team. Only the first necessarily maps to an architectural relationship. Record the consequence of being wrong and when the team needs an answer. Prioritize discovery where a wrong assumption could change the migration strategy.

Use existing gaps for open questions, requirements for obligations and criteria for how to test them. A source reference alone cannot establish that an assumption has been verified.

## Worked example — migrating Fraud Monitor

The imports, dates, Contracts and estimates below are illustrative. The [seeded example](ATLAS_METAMODEL.md#fraud-assessment-and-alert-delivery) supplies the logical exchange and deliberately leaves the Order Created channel unspecified.

### January 10 — Import a partial inventory

A ServiceNow export lists Ecommerce, Orders, Fraud Detection and Enterprise Messaging. A dependency spreadsheet says Orders supplies order events to Fraud Detection and both applications use Kafka.

Map the source IDs to candidate Atlas identities. Treat Ecommerce as a likely Platform and Orders as an Application. Record the reported exchange. The idea that Kafka carries this particular exchange is an inference from shared technology.

At this point the portfolio team has enough information to investigate a possible messaging dependency. No Contract, delivery Feature or migration sequence follows automatically from the import.

### January 20 — Discover the logical dependency

A Confluence document distinguishes two responsibilities. Orders invokes Fraud Assessment before payment. Fraud Monitor consumes Order Created and Transaction Completed after the transaction. A cluster inventory confirms the shared messaging infrastructure exists.

The document identifies the Transaction Stream for Transaction Completed. It gives no channel for Order Created. Preserve the earlier guess against the specific consumer once the source identities are resolved.

```yaml
# Proposed discovery annotation on Application/fraud#monitor
consumes:
  - information: Information/order-created
    knowledge:
      exchange:
        basis: reported
        source: fraud-design-2027-01-20
      via:
        candidate: Platform/enterprise-messaging#stream
        basis: assumed
        source: dependency-export-2027-01-10
        reason: Orders and Fraud Detection both use Kafka.
        recordedAt: "2027-01-20"
```

The candidate stays outside the selected delivery path. Planners can include it in a scenario or exclude it while retaining the reported exchange.

### February 1 — Identify the commitment

For this example, the released Fraud Detection Foundation already covers the logical dependency. The team can use it without establishing agreements for every imported application.

| Statement | Available knowledge | Released selection |
|---|---|---|
| Fraud Monitor consumes Order Created | Reported | Yes |
| Transaction Completed arrives through the Transaction Stream | Reported | Yes |
| Order Created arrives through the Transaction Stream | Assumed | Unspecified |

### February 15 to March 1 — Assess and freeze revision 1

The team proposes moving Fraud Monitor to AWS while keeping checkout independent. The estimate of **40 engineering days** assumes the team can reuse an existing Kafka subscription for Order Created.

During Assess, the team records the assumptions that affect scope, effort or acceptance. Build freezes their wording and the source references alongside the selected Blueprint and Policy revisions. The planning application retains the estimate against the relevant Contract revision.

```yaml
# Proposed excerpt from the Contract specification
assumptions:
  - id: reuse-order-subscription
    subject: Application/fraud#monitor
    description: An existing Kafka subscription delivers Order Created to Fraud Monitor.
    source: dependency-export-2027-01-10
    consequence: Without it we need another integration and a revised estimate.
    verifyBefore: Validate
gaps:
  - subject: Application/fraud#monitor
    description: Can the team replay Order Created without duplicate alerts?
```

| Contract terms | Revision 1 |
|---|---|
| Target | Run Fraud Monitor on an AWS workload using the selected messaging and database services. |
| Execution | Provision the workload, configure subscriptions, migrate state, run in parallel, reconcile and cut over. Retain a rollback path. |
| Verification | Reconcile event counts, test replay and confirm checkout continues while monitoring is unavailable. |
| Approvals | Identify the required Architecture, Security, Operations and application owner decisions. External systems hold the decisions and evidence. |
| Production checks | Compare live volumes and latency, check for duplicate alerts and verify recovery. |

### March 10 — Correct the assumption

An application owner explains that Fraud Monitor actually receives Order Created through a scheduled file transfer every 15 minutes. A review of the job schedule supports the account. The team records the correction and preserves the original inference.

The team rejects the Kafka inference for this consumer and records the interview and schedule references. The file transfer provider can remain unresolved. March 10 is when the team learned about the transfer. Its actual start date remains unknown. Billing and Returns may receive the same Information differently.

| Current understanding | Captured baseline | Frozen proposal, revision 1 |
|---|---|---|
| Scheduled file transfer | Channel unspecified | Kafka subscription |

Atlas should flag revision 1 for reassessment. It should explain that the premise for reusing a subscription failed, identify the new file transfer dependency and reopen the replay question. The target can still be valid even though the execution plan and estimate need to change.

The correction also exposes a gap in the business requirement. The [existing monitoring criterion](../api/explorer/decision_seed.yaml#L731) allows 60 seconds **after both events arrive**. A 15-minute file delay could satisfy that test while making alerts too late. Ask the business owner to define the acceptable time from order creation to alert delivery.

### March 15 — Compare alternatives and revise the Contract

| Alternative | Illustrative effort | Consequence |
|---|---:|---|
| Retain file delivery | 50 days | Preserve the existing delivery interval. |
| Have Orders publish directly to Kafka | 90 days | Coordinate a producer change with the Orders team. |
| Introduce a file-to-Kafka adapter | 65 days | Keep the existing producer and take on temporary adapter ownership. |

The team selects the adapter to meet the migration deadline, subject to agreement on end-to-end latency. The adapter alone cannot shorten the upstream file interval.

```mermaid
flowchart LR
    O[Orders] --> F[Scheduled file transfer]
    F --> A[File adapter]
    A -->|Order Created| K[Transaction Stream]
    T[Transaction Processing] -->|Transaction Completed| K
    K --> M[Fraud Monitor]
    M --> L[Fraud Ledger]
```

Revision 2 captures the corrected premise, adapter ownership, replay behavior and revised acceptance criteria. The planning application can retain one Feature, **Migrate Fraud Monitor**, and explain the change from 40 to 65 days. It counts only the chosen alternative. Revision 1 remains available for comparison.

### May 1 — Release and reconcile

After Validate and release, the current selection includes the adapter. The team compares fresh operational evidence with the released terms.

| Check | Released terms | Latest evidence | Follow-up |
|---|---|---|---|
| Fraud Monitor runs in AWS | Required | Workload observed | Confirm the deployed configuration. |
| Adapter supplies Order Created through Kafka | Required | Delivery observed | Reconcile source and destination counts. |
| Replay produces no duplicate alerts | Required | Result outstanding | Obtain the external replay result. |
| End-to-end latency meets the agreed limit | Required | Measurements outstanding | Measure from order creation through alert delivery. |

The March correction changed what the team believed about the existing system. The May cutover changed the actual delivery path. Preserve both histories so the team can explain the estimate change and the production outcome independently.

## Reconciliation

When evidence disagrees with a commitment, identify the affected subject, environment, period and source mapping first. An Oracle observation against a PostgreSQL agreement could indicate an incorrect match, a reporting database retained by design, a failed migration or an unapproved production change.

Record the explanation and choose the appropriate action. Correct knowledge, revise the identity mapping, document a legitimate difference, investigate further or propose an architectural change through a Contract. Only the last action changes desired production after release.

## Implementation findings from the review

Focused experiments against the synthetic catalog exposed four constraints. These findings describe the current resolver and in-memory Contract checks. They do not establish support for the proposed import workflow.

| Finding | Design implication |
|---|---|
| [Relationship identity](../api/explorer/decision_logical.go#L13) includes Information and `via`. Adding Kafka retained both the unspecified and Kafka deliveries. Explicit removal and addition replaced the original. | Distinguish learning the channel, correcting a guess, adding a parallel delivery and replacing a selected delivery. Only an intentional architectural edit should generate a Contract delta. |
| Fraud Monitor already subscribes to the stream for Transaction Completed. Adding Order Created left [resolved needs](../api/explorer/decisions.go#L55) at three. The [publisher check](../api/explorer/decision_information_impact.go#L39) still reported Unknown. | Attach knowledge to the individual exchange. A shared subscription cannot establish which events arrive through it. |
| Selecting the hypothetical file transfer failed because the [delivery Component](../api/explorer/decision_catalog.go#L370) and its implementation were missing. | Allow discovery to record the transfer before resolving its provider. Preserve existing validation for selected paths. |
| A nonexistent claim reference produced no additional issues during Build, Validate or release checks. | Freezing text preserves it. Explicit checks are needed to resolve references, surface corrections and enforce any future verification rules. |

## Acceptance scenarios

Start with two file imports, a manual correction and the Fraud Monitor walkthrough. Use these cases to evaluate the design before expanding the model.

| Scenario | Expected result |
|---|---|
| Import an ID and name twice | One searchable source identity, no fabricated architecture, no duplicate evidence. |
| Split one CMDB mapping across five Applications | Preserve source history and identify decisions affected by the old mapping. |
| Include and exclude inferred Kafka delivery | Only the tentative channel changes. The logical exchange and independent stream subscription remain. |
| Reject the inference and repeat the export | The rejected interpretation stays rejected. A missing row in a partial export leaves existing knowledge intact. |
| Confirm an assumption without changing topology | Evidence improves without a release or delivery Feature. |
| Correct a premise after Build | Revision 1 remains reproducible. Flag the affected estimate and checks. Leave unrelated consumers alone. |
| Retract the only suspected publisher | Discovery records the gap while [release protections](../api/explorer/decision_information_impact_test.go#L36) remain intact. |
| Discover a consumer after release | Show the discrepancy and affected commitments without rewriting the release. |
| Compare two applications with zero known dependencies | Distinguish examined scope from unexamined integrations. |
| Release revision 2 before verification results arrive | Show the new selection and outstanding checks separately. |

## Decisions still open

1. Can the existing catalog expose partial identities and competing interpretations without letting them satisfy production requirements? Compare annotations plus source mappings with a separate discovery representation.
2. How should a source mapping or Contract reference identify the same exchange across corrections, parallel channels and identity splits?
3. Who selects the working interpretation when sources disagree, and how does an architecture owner establish the first commitment for an imported subject?
4. Which unresolved or contradicted assumptions should block Build, Validate or release? Which should trigger advisory reassessment only?
