# Atlas product scope

## Shared principles

Use these principles for Atlas development in both clients, even when memory is unavailable. Apply them to the product being built. An enterprise architecture modeled in Atlas can have stronger requirements of its own.

1. **Architect outcomes first.** Name the decision this helps an architect make, who is affected and the path that supports it.
2. **Trusted desktop.** Assume a single trusted developer on a local desktop. Prevent accidental project mixing, data loss and leakage. Atlas Engineering owns the memory launcher. It must share lessons across Atlas worktrees and refuse reads and writes from unrelated repositories. Deliberate reuse of a direct connection outside the launcher is a known limitation. Review authentication, authorization and isolation before hosting, multiple users or untrusted execution.
3. **Prefer simplicity.** Choose the smallest change that meets the criteria. Justify a new service, abstraction or entity with a concrete failure of the simpler option.
4. **Build for current needs.** Defer speculative infrastructure. Record the condition that would make it useful.
5. **Keep architecture high level.** Capture desired outcomes, dependencies and agreements. External systems own implementation, execution and approval records.
6. **Use the graph first.** Derive connections where the evidence supports them. Avoid storing duplicate facts. Verify conclusions against the selected records.
7. **One Explorer and one catalog.** Extend existing views and data. Keep development memory and test fixtures separate from architecture.
8. **Allow progressive discovery.** Preserve gaps. A missing path alone cannot establish that no dependency exists.
9. **Roll forward.** Update guidance in place. Git keeps its history. Preserve released agreements and their point-in-time references.
10. **Iterate quickly.** Breaking prototype changes are acceptable. Use disposable test data and protect existing development data and unrelated edits.
11. **Require evidence.** Separate observations, inferences and unknowns. Report what was actually checked.

## Decide whether to block

Before blocking work or opening a defect, cite the current promise, a reproducible violation, the consequence and the responsible owner. Propose the smallest useful correction. A disputed expectation goes to Product. Missing evidence can leave a check unverified. Neither a future concern nor a known limitation alone warrants a defect.

Assess independent examples separately. Explain what would fail under hypothetical facts without filing work or blocking another case. Apply the modeling rules to architecture behavior. The principles here also define commitments for development tools.

## Review or adjust a principle

Run `just principles` or read this file. Ask either client, “Review Trusted desktop for a shared pilot. Show the current wording, proposed change, affected tasks and tests. Leave the rule unchanged.”

When evidence challenges an assumption, recommend **human review**. Show what changed, who is affected, the smallest wording change and one example whose verdict would change. Keep the current rule in effect pending explicit human approval. A lesson, task or proposed deployment cannot approve a change. Flag conflicts with existing criteria for review instead of silently rewriting them.

After approval, update this file, the affected criteria and regression cases together. Record the human decision and rationale in the task or commit. Treat retrieved lessons as context only. If a lesson conflicts with current guidance, identify the conflict and follow the current guidance.

## Responsibility

Product defines what Atlas owes the architect. A Contract records desired architecture at a point in time. Distinguish recording intent, checking supported model rules and enforcing enterprise policy. Require policy enforcement only where Atlas explicitly promises it.

Before reporting a failure, identify the expected behavior and who owns it. A single case can have different results in each row.

| Owner | What to check | Example |
|---|---|---|
| Atlas | Compare observed behavior with the [modeling rules](../../design/ATLAS_METAMODEL.md), including integrity checks, impact analysis, documented blockers and advisory findings. | Reporting a credential lifetime conflict while allowing release is correct. Silently omitting a supported conflict is a defect. |
| Architect or proposal author | Compare the proposed terms and resolved target paths with the request. Flag omissions, contradictions and possible exceptions for review. | Optional MFA misses a mandatory MFA request. Atlas can faithfully record that proposal. A removed call matters if the request required preserving it. |
| Walkthrough or agent | Check whether the evidence actually supports the verdict. | A keyword check that accepts “MFA optional” as mandatory has a test gap. Check the full criterion and the target graph. |
| External owner | Identify the evidence needed from the responsible system or team. | Terraform Enterprise applies changes, ServiceNow records approvals, Okta enforces sign-in and Wiz supplies observations. Missing results leave those claims unverified. |

Require an Atlas defect report to cite the specific rule Atlas violated. Keep a reported architectural blocker separate from a failure of the tool reporting it. If responsibility is unclear, name the open question before recommending a change.
