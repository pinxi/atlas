---
name: agent-management
description: Inspect, scaffold and revise shared Atlas roles in Git for Codex and Claude Code.
---

Apply `.ai/policies/ATLAS_PRODUCT_SCOPE.md`. Run from the Atlas root. Use a lowercase role such as `reviewer`.

1. Run `just agent-list` to compare native registrations with routing. Run `just agent-show ROLE` for the shared instructions.
2. Use `just agent-create ROLE "Purpose"` to scaffold an unregistered definition. Existing definitions are protected. Review its scope and access needs before registration.
3. For an existing role, save the output of `just agent-show ROLE` to a separate Markdown file. Edit that file and run `just agent-update ROLE FILE`. Preserve product principles and the role's tool limits.
4. Inspect the diff and run `just test-agents`. Keep unrelated edits and secrets out of commits. Use disposable copies for lifecycle tests.

Use `just agent-register ROLE CLIENT` and `just agent-unregister ROLE CLIENT` for one native client (`claude` or `codex`). The first registration of a new role copies the Product routing defaults. Unregistering disables only that wrapper and preserves settings. Both registrations must be active for parity. Review changes before committing.

Use `just agent-skill register CLIENT NAME` to expose a shared skill. Use `unregister` only after removing references. The [graph workflow](../atlas-graph/SKILL.md) routes public documentation searches through the initiating session. Restricted roles receive reviewed packets. Challenger stays tool-free.

Preview `just agent-rename ROLE NEW --dry-run` or `just agent-retire ROLE --dry-run`. Commit the current definition first so older run and lesson references can use `git show REVISION:.ai/agents/atlas_ROLE.md`. Check references outside the active role files, policies and client instructions separately. Resolve flagged references before running without the flag.

Retirement preserves the definition as `.md.retired` and disables both registrations. Use `just agent-delete ROLE --dry-run` before requesting explicit human approval. After approval replace `--dry-run` with `--approve-delete`. On an interrupted write, compare the reported paths with Git. Restore only affected paths from the reviewed commit, preserving unrelated edits.

Run `just agent-check ROLE` to check access with the named role highlighted or `just agents-check` for the full inventory. Both commands run the shared offline tests and need no provider credentials. CI runs the full inventory once. Confirm actual native access separately.
