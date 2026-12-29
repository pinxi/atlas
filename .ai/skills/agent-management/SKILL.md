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
