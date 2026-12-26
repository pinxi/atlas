# Adversarial review of the Atlas policy plan

**Verdict** · Proceed with a narrow end-to-end implementation once the publication, adoption and applicability rules in the [revised plan](../../POLICY_IMPLEMENTATION_PLAN.md) are agreed. The first draft could miss a policy-only change, give false assurance about adoption, and apply a client requirement to a whole platform. These are the tests that should prevent those failures.

This review used the repository's synthetic fixture and source paths. The cases below are design tests for implementation. No running policy engine or live production data was used.

## What the seed actually says

Following the `blueprint` selections and `specializes` references in [decision_seed.yaml](../../../api/explorer/decision_seed.yaml) gives these results.

| Check | Result | Consequence |
|---|---|---|
| Direct selections of Kubernetes Workload 1.0.0 | Orders API, Billing API, Trading API, Sales API | Four direct paths to review |
| Through Kubernetes Worker 1.0.0 | Orders Reporting | One additional path |
| Through Private Kubernetes Service 1.0.0 | Risk API and Workforce API | Two additional paths |
| Direct invocations of Billing API | Orders API | One known client in the fixture |
| Returns API | Consumes Order Created | Negative control for Billing's client rule |
| Explicit credential lifetimes on the selected implementations | Zero | No defensible count of applications that exceed the new TTL |

**Seven paths to the original pattern are candidates for review.** The enterprise expectation can reach further. After only Orders API upgrades, six paths still lead to the original pattern, including one inside Orders. An Application-wide “adopted” badge would be misleading.

## Release blockers found in the first pass

| Attack | How the first pass could fail | Required correction and test |
|---|---|---|
| Shorten a policy without moving a single binding | [scopedControls](../../../api/explorer/decision_reviews.go) returns early on unchanged implementations. Impact could be empty. | Resolve terms for both comparison sides independently. Change only the issued edition or evaluation date. Find affected terms even when the architectural diff is empty. Keep scope and technical exposure separate. |
| Release across midnight with no intervening write | A sequence check sees no change when an adoption date passes. Replaying with today's clock rewrites an agreement. | Capture the UTC evaluation instant and resolved terms at agreement. Refresh expectations before release and show changed terms for review. Replay the earlier instant deterministically. Test June 30 → July 1 without a journal write. |
| Let an old group hide Security v2 | An exact v1 pin could be mistaken for an exemption. Conversely, floating references could silently change past commitments. | Keep both the agreed pin and independently issued expectation. A known 24h choice against 1h is a conflict. An absent choice is unknown. A stricter 30m choice remains compatible with the maximum. Never infer a waiver or live compliance. |
| Make new guidance masquerade as an exception grant | A transition window or eligible category could produce a green check. | Show who must approve, the deadline and the external process. Test existing versus new selections and the last day of the exception window. Never show an exception as granted. |
| Add Billing's client policy to the generic workload Blueprint | Sales, Trading and unrelated tenants appear to consume Billing. A shared hosting path is insufficient proof. | Resolve the exact payment output and selected client. A provider Contract changes Billing's terms. Orders is affected but outside its write scope. Exclude Returns, event-only paths and unrelated workloads. Ambiguous client mapping stays unresolved. |
| Let a specialized Blueprint override the parent's requirements | [blueprintSpec](../../../api/explorer/decision_logical.go) replaces fields outside its known merge cases. A child could erase inherited conditions. | Merge by origin and stable ID. A local requirement never cancels an inherited mandate. Test two paths to the same rule, distinct rules with identical local IDs, conflicting constraints, missing pins and cycles. |
| Paste the proposed YAML into the current API | [proposal and bindingSlot](../../../api/explorer/decisions.go) expect existing implementation and binding structures. A syntactically valid change could be ignored or assigned to the wrong slot. | Require a nonempty, precise preview before release. The sample pin change must alter exactly one implementation. The hosting and payment bindings must remain byte-for-byte equivalent. Unsupported fields produce actionable errors. |

## Additional design traps

- **False isolation of a policy-only revision.** The existing 1.1.0 adds both a launch template capability and an EC2 Product reference. Compare exact before/after sets. A newer version is no evidence of policy adoption.
- **The API team changes terms twice.** Issuing Payment Client v2 as a library entry alone leaves Billing v1 intact. Releasing a Billing Contract updates the output. A Blueprint that explicitly pins v1 still has its old commitment. Show both origins and the changed terms to Orders without declaring all policy edition differences incompatible.
- **One-use rule becomes reusable.** Move retry safety from the embedded declaration to a shared Policy in a single Contract edit. Preserve the earlier agreement. Confirm only one active condition remains and that removing the local term cannot delete the shared record.
- **Circular propagation.** A policy group containing itself is invalid. Two Applications calling each other can be valid. Deduplicate by applicable subject, boundary, qualified offering, condition and parameters. Retain origins. Never walk through unrelated service calls to spread obligations.
- **A stale or empty graph.** The [projection](../../../api/explorer/decision_store.go) checks the relationship allowlist, sequence, count and projection version. Test a same-count policy pin change, restart and graph outage. Rebuild from the journal, compare sorted edges with qualifiers, and compare effective findings at the same instant.
- **Catalog expansion by accident.** [Current seed conversion](../../../api/explorer/decision_seed.go) still creates Function records. Preserve old navigation and business operations while introducing the target Capability view. Check previous links and kind filters. Do not maintain two authoritative definitions of Payment Processing.

## Keep the first release small

Ship the Vault and Billing journeys together. Both must work before generalizing. Defer policy specialization, executable selectors, broad classification matching, exception tracking, automatic Blueprint creation and dashboards that estimate compliance. No secrets, exception tickets or approval decisions belong in the seed.
