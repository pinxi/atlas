# Atlas product scope

Product defines what Atlas owes the architect. A Contract records desired architecture at a point in time. Distinguish recording intent, checking supported model rules and enforcing enterprise policy. Require policy enforcement only where Atlas explicitly promises it.

Before reporting a failure, identify the expected behavior and who owns it. A single case can have different results in each row.

| Owner | What to check | Example |
|---|---|---|
| Atlas | Compare observed behavior with the [modeling rules](../../design/ATLAS_METAMODEL.md), including integrity checks, impact analysis, documented blockers and advisory findings. | Reporting a credential lifetime conflict while allowing release is correct. Silently omitting a supported conflict is a defect. |
| Architect or proposal author | Compare the proposed terms and resolved target paths with the request. Flag omissions, contradictions and possible exceptions for review. | Optional MFA misses a mandatory MFA request. Atlas can faithfully record that proposal. A removed call matters if the request required preserving it. |
| Walkthrough or agent | Check whether the evidence actually supports the verdict. | A keyword check that accepts “MFA optional” as mandatory has a test gap. Check the full criterion and the target graph. |
| External owner | Identify the evidence needed from the responsible system or team. | Terraform Enterprise applies changes, ServiceNow records approvals, Okta enforces sign-in and Wiz supplies observations. Missing results leave those claims unverified. |

Require an Atlas defect report to cite the specific rule Atlas violated. Keep a reported architectural blocker separate from a failure of the tool reporting it. If responsibility is unclear, name the open question before recommending a change.
