# Walkthroughs

From the repository root with Docker Compose and just, ask Codex to “Use atlas_walkthrough to verify Banking.” Run the named recipe directly for repeatable observations. Inspect the route and API paths first. Compare with the linked test only after collecting observations. Synthetic data describes desired production.

## Banking

Run `just walkthrough banking` against a running Atlas (`just up`). Start at Commercial Banking → Information flow and reverse the lookup from Enterprise Messaging. Compare the partition and subscription previews at the same catalog sequence. Allow reads and previews only.

Expect Transaction Completed to reach Settlement Worker and Fraud Monitor through Transaction Stream. Increasing partitions from 12 to 24 retains subscription access. Losing it also blocks Order Review and Operations Fraud Review. Confirm that checkout still invokes the Fraud Decision API. Check the [impact assertions](../api/explorer/decision_information_impact_test.go#L269). Report drift from the synthetic baseline explicitly.

## Orders

Run `just walkthrough orders` with Python 3 and Docker Compose. The [runner](orders.py) creates a fresh stack, checks network identity and both data volumes, then opens Orders Secrets Rotation → Agreement. Never point the editor at the development stack. Stop on any isolation failure. Check guards with `python3 -B -m unittest discover -s walkthroughs`.

Expect an unknown initial lifetime, a conflict at 24 hours and a one-hour setting without that conflict. Compare the selection after Save draft, Build, Validate and Release. Only release should select Kubernetes Workload v1.0.1. Check namespace hosting, reopen the revision and verify teardown. Compare [editor behavior](../web/decision-check.cjs) and [stage checks](../api/explorer/decision_contract.go). A release records intent and cannot establish actual rotation.

## Market Risk

Run `just walkthrough risk` on the running catalog. In Dependencies compare the GPU and high-memory simulation proposals against the same selection. Inspect both sets of conditions, then challenge the claim that enabling GPU proves performance parity. Both paths require a signed container image. GPU adds accelerator compatibility. Both need an external Monte Carlo comparison on a fixed snapshot within 20 minutes and 0.1% of baseline results. Check [the proposed criteria](../api/explorer/decision_seed.yaml#L1057). Use read-only previews.

## Report in chat

Give a verdict (pass, partial, failed or inconclusive), case and sequence, observed facts with Explorer routes and API paths, and any missing evidence. Classify gaps as data, model, application, documentation or agent behavior. Recommend the smallest correction. Missing access or an unsupported assumption is inconclusive for that claim. Never claim deployment, complete coverage or successful measurement from a proposal. Keep results in the session.
