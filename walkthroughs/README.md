# Walkthroughs

From the repository root with Docker Desktop, kind, kubectl, just, Node and Playwright, ask Codex to “Use atlas_walkthrough to verify Banking.” Run the named recipe directly for repeatable observations. Inspect the route and API paths first. Compare with the linked test only after collecting observations. Synthetic data describes desired production.

Run cases in sequence with `just walkthrough all`. Install browser dependencies with `cd web && npm ci && npx playwright install chromium`.

For [two Kubernetes previews](../dev/k8s/README.md#rehearse-a-switch), open each on its own loopback port. Record both image tags and catalog sequences before comparing the same read-only journey. Use `just k8s preview check` for preview health. Orders creates its own disposable stores.

## Banking

Run `just walkthrough banking` against a running Atlas (`just up`). Start at Commercial Banking → Information flow and reverse the lookup from Enterprise Messaging. Compare the partition and subscription previews at the same catalog sequence. Allow reads and previews only.

Expect Transaction Completed to reach Settlement Worker and Fraud Monitor through Transaction Stream. Increasing partitions from 12 to 24 retains subscription access. Losing it also blocks Order Review and Operations Fraud Review. Confirm that checkout still invokes the Fraud Decision API. Check the [impact assertions](../api/explorer/decision_information_impact_test.go#L269). Report drift from the synthetic baseline explicitly.

## Orders

Run `just walkthrough orders` after `just k8s up`. The [runner](../scripts/atlas_integration.py) creates a fresh namespace with temporary stores, checks the web response against the random namespace identifier, then opens Orders Secrets Rotation → Agreement. Never point the editor at the development stack. Stop on any isolation failure. Check guards with `python3 -B -m unittest discover -s walkthroughs`.

Expect an unknown initial lifetime, a conflict at 24 hours and a one-hour setting without that conflict. Compare the selection after Save draft, Build, Validate and Release. Only release should select Kubernetes Workload v1.0.1. Check namespace hosting, reopen the revision and verify teardown. Compare [editor behavior](../web/decision-check.cjs) and [stage checks](../api/explorer/decision_contract.go). A release records intent and cannot establish actual rotation.

## Market Risk

Run `just walkthrough risk` on the running catalog. In Dependencies compare the GPU and high-memory simulation proposals against the same selection. Inspect both sets of conditions, then challenge the claim that enabling GPU proves performance parity. Both paths require a signed container image. GPU adds accelerator compatibility. Both need an external Monte Carlo comparison on a fixed snapshot within 20 minutes and 0.1% of baseline results. Check [the proposed criteria](../api/explorer/decision_seed.yaml#L1057). Use read-only previews.

## Okta

Run `just walkthrough okta` against a running Atlas. Compare Explorer Connectivity with `GET /api/decisions` at one sequence. Trace Staff Console → Customer Lookup, Storefront → Orders API → Billing API and Shared Apigee → Transaction API. The Transaction API selects the gateway, so incoming requests travel opposite the binding.

The [fixture](../web/okta.cjs) sends three unsaved revision 1 Contracts to `POST /api/decisions/preview`. Check the internal console and external Storefront independently, then combine them with Customer Lookup, Returns API and Transaction API. Expect four internal user SSO requirements and external SSO plus MFA, even for staff on Storefront. Check both resolved Storefront → Orders API → Billing API calls in every preview, plus unchanged implementations, bindings, history and sequence.

Run `node --test web/okta.test.cjs` with browser dependencies installed. This fixture expects one control per selected subject and exact external wording, including denial until MFA after internal SSO. Review intentional wording or scope changes against the request. An optional MFA proposal can be valid Atlas input while failing this walkthrough. External enforcement still requires separate evidence.

Use direct Blueprint ingress labels for this example. The Corporate Marketing Site declares anonymous viewing on CloudFront. Report it separately and leave it outside the sign-in previews. Storefront still requires MFA. Investigate unclassified paths such as Enterprise Explorer with owners. A Component count cannot prove route coverage. Ask for external evidence of internal sign-in, external denial or challenge until MFA succeeds, successful external access and uninterrupted service calls without browser prompts. The fixture adds inline requirements only. No Okta tenant is contacted.

## Report in chat

Compare observations with the agreed criteria and [product scope](../.ai/policies/ATLAS_PRODUCT_SCOPE.md). Return unresolved scope questions to Product through the caller. Give the case, sequence and a verdict (pass, partial, failed or inconclusive) for each relevant responsibility. Cite observed Explorer routes and API paths. Name the smallest follow-up for the right owner. Missing external evidence alone leaves the Atlas verdict unchanged. Keep results in the session.
