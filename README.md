# Atlas Enterprise Explorer

Atlas helps architects trace dependencies and review proposed changes against agreed production architecture. This local prototype uses synthetic data and has no authentication.

On a [migrated Kubernetes desktop](dev/k8s/persistent.md), run `just check` and open [Explorer](http://127.0.0.1:18081).

On a new Mac with Docker Desktop, kind, kubectl and just, run `just k8s up`, `just preview up` and `just preview open`. Follow the printed loopback URL. This [worktree preview](dev/k8s/README.md) is disposable. Run `just preview down` when finished.

For checks, install Go, Node and the browser tools with `cd web && npm ci && npx playwright install chromium`.

## Try one change

Open **Contracts → Orders Secrets Rotation → Dependencies**. Follow the proposed Kubernetes Workload Blueprint to Dynamic Secrets v2. It reduces the maximum secret lifetime from 24 hours to one hour. The configured lifetime may still be unknown. Open **Impact** to see what needs review. Preview leaves the current selection unchanged.

## Work with the agent team

Read the [shared product principles](.ai/policies/ATLAS_PRODUCT_SCOPE.md) or run `just principles`. Ask Codex or Claude, “Review Trusted desktop for a shared pilot and propose an adjustment.” Review the proposed wording and consequences before approving a change.

In Codex ask `atlas_orchestrator` to assess Okta adoption, or start `claude --agent atlas-orchestrator` and give it the same objective. Resume by objective ID in either client. Saving work never starts a background run.

Use **Task manager** on the right of any directory to create or edit tasks and objectives. On a record or small screen, select **Tasks** in the top bar. Open the full [Tasks workspace](http://localhost:8080/#tasks) for evidence, activity and the backlog.

See the [architecture model](design/ATLAS_METAMODEL.md), [agent instructions](AGENTS.md), [routing requirements](.ai/policies/ATLAS_ROUTING.md) and [task API](design/TASKS_API.md).

## License

Atlas source code is available under the [Zero-Clause BSD license (0BSD)](LICENSE).
Third-party dependencies and assets, including the [AWS architecture icons](web/public/icons/ATTRIBUTION.md), retain their own terms.
