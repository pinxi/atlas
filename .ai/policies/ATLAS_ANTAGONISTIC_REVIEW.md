# Atlas antagonistic review

Use the shared [Challenger instructions](../agents/atlas_challenger.md) and [product scope](ATLAS_PRODUCT_SCOPE.md). Provide the original question and only the approved evidence. Exclude credentials, private data and the author's reasoning. Follow the [routing rules](ATLAS_ROUTING.md) before dispatch.

For an independent challenge of a Codex-authored synthetic proposal, send selected evidence to the other provider. For the reverse case use `--client claude --author claude` when the [Codex tool limits](ATLAS_ROUTING.md#delegation-limits) are appropriate. If zero tools may be offered, an independent Codex review is unavailable.

```sh
printf '%s\n' 'Can this verifier prove that MFA is mandatory?' | scripts/atlas-agent challenger --client codex --data synthetic --author codex --file web/okta.cjs
```

For a Claude-only review, pipe the question to `scripts/atlas-challenger FILE...`. If a required independent reviewer is unavailable, report the check as incomplete. Return findings to the orchestrator for reconciliation.
