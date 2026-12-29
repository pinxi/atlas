# Atlas assignment routing

Start an objective in Codex with `atlas_orchestrator` or in Claude Code with `claude --agent atlas-orchestrator`. Keep the initiating session responsible for the result. A specialist returns evidence to that session. On an explicit resume the new session takes responsibility after checking saved progress.

## Choose before sharing

1. Identify the role, allowed actions and data class before sharing the assignment. Include the question, task history, source material and anything reachable through tools. Use `synthetic` for this demo. [routing.toml](../routing.toml) denies enterprise data by default. A trusted operator sets provider lists outside the imported data. Unknown classes are blocked. Never send credentials or raw personal data.
2. Check the eligible routes with `scripts/atlas-agent modeler --client codex --data synthetic --plan` (Python 3.11+). Use the starting client first. Honor a required `--provider`, or pin it with `--model`. Override `--effort` for a specific assignment. Use medium for routine work and high for ambiguous dependencies. Keep changeable preferences outside native role files. For a cross-provider review pass `--author codex` or `--author claude` to exclude the author.
3. For native work use the client’s actual role, model and tool controls. Check effective access before sharing. Only use native project sessions with providers allowed to read all reachable project context. A role prompt cannot restrict a writable shell. If the required boundary cannot be enforced, use a restricted evidence review or report a blocker. Never turn a review into permission to implement.
4. Dispatch specialists as native agents by default so the user can follow each one in the client. In Claude Code use the Agent tool with the role name, one call per assignment and a short description naming the role and question.
5. Use the helper below only when an assignment must have no tools, needs the other provider or must see only a fixed packet. Challenger reviews always qualify, because a native session can list tools its definition omits. The app shows a helper call as a command, not an agent. Run each one as its own command and name the role and question in its description. The helper uses an empty working directory and selected inputs. It cannot perform edits or live checks. Use native Engineer for authorized edits and native Walkthrough for isolated runs. When a workspace operation is blocked, continue independent work. Never count an analysis as that operation.

```sh
printf '%s\n' 'Compare required external MFA with the supplied Storefront terms.' |
  scripts/atlas-agent modeler --client claude --data synthetic --file web/okta.cjs --json
printf '%s\n' 'Could this verifier pass a weaker proposal?' |
  scripts/atlas-agent challenger --client codex --author codex --data synthetic --file web/okta.cjs
```

Supply reviewed repository files, one `--file` each, within 128 KiB including question and product scope. For synthetic reviews the existing `scripts/atlas-challenger FILE...` command pins Claude. Restrict evidence before launch. File checks do not redact secrets in allowed files or stdin.

## UI work

Route how a workflow looks and behaves to Frontend. Route API, data and already-defined repairs to Engineer. When both are needed, Engineer finishes the API part first and only one of them edits a given file at a time. Test verifies correctness and Walkthrough verifies the user's task.

Use the starting client for reference-backed UI work. In Codex, dispatch the native `atlas_frontend` role with the Mobbin plugin connected. Check for screen and flow search in the specialist's own tool inventory. If a session predates the role, start a fresh project session. The evidence runner cannot search Mobbin. In Claude Code, use the operator's own sign-in.

Send only generic UI patterns to Mobbin. Tool discovery confirms availability in that session. Cite only results the specialist has retrieved and inspected. Report access errors to the caller and follow the [Frontend role](../agents/atlas_frontend.md) for query and citation rules.

## Delegation limits

Only the orchestrator delegates. Claude specialists omit the Agent tool. In a native Codex session treat the no-delegation rule as an instruction. A local probe could spawn a third level with `max_depth = 2`. [Codex custom roles](https://learn.chatgpt.com/docs/agent-configuration/subagents#custom-agent-file-schema) inherit the parent sandbox.

`scripts/atlas-agent` disables Claude tools. For Codex it uses a temporary `CODEX_HOME` with only a link to the existing sign-in file when present. It disables delegation and shell access, requests read-only execution and rejects reported tool activity. Codex can still offer built-in tools including `apply_patch`. Report the observed limits. When an assignment requires zero tools offered, pin Claude if eligible or report the check as incomplete. See the [local probe](../../scripts/agent-evaluation/README.md#codex-context-check).

## Report and recover

Record the requested and observed settings, attempted substitutions, evidence references, remaining unknowns and next action with the [task API](../../design/TASKS_API.md). Missing settings are unverified. For live edits, inspect the result of an interrupted write before retrying. A substitute must meet the original data, action and independence constraints. Never claim a required provider ran when that cannot be established.
