# Compare two Atlas builds locally

Use a trusted Mac with Docker Desktop (`desktop-linux`), kind, kubectl, Git, curl, Python 3 and just. The pilot ran on Apple silicon with 5 Docker CPUs and about 16 GB of Docker memory. These are observations, not minimums. First startup needs registry and GitHub access.

kind lets us load local builds directly and delete the entire disposable cluster. Argo CD Core reconciles workloads without a separate UI. Each preview has its own PostgreSQL and Memgraph pods. Their data disappears on pod replacement. Keep real Tasks and catalog data in the existing stack.

```sh
just k8s up
just k8s status
just k8s check                         # change a probe ConfigMap and wait for repair

# Run from worktree A. Set B to the other checkout.
B=../other-checkout
just k8s preview up --api "$B"         # A UI with B API
just k8s preview up --worktree "$B" --api "$PWD"  # B UI with A API
just k8s preview status --worktree "$B"
just k8s preview open --port 18091     # keep this terminal open
```

In another terminal run `just k8s preview open --worktree "$B" --port 18092` with the same B path. Open localhost on each port. Omit the port to print a free loopback address. Stop forwarding with Ctrl-C. Use `just k8s preview up` to return A to its own builds. Use `--ui PATH` to override just the UI. An API replacement briefly interrupts that preview so only one process writes its graph.

The canonical worktree path selects the namespace. Components default to that worktree. The invoking checkout supplies the preview templates. Each up builds current files, including uncommitted edits, and pins image tags to Docker image IDs. It snapshots the top-level YAML in `preview/` into a local bare Git repository. Argo reads that commit through a cluster-only, read-only Git service. No push is needed. Keep secrets out of templates. Use `just k8s snapshot` to print the template revision without deploying it.

## Preview telemetry

Keep Grafana and Alloy in their independent Compose projects. Run `just obs-up` and `just dev-up` on the host. A preview uses Docker Desktop's host gateway and the collector port selected at `preview up` (default 4318). Older builds ignore the preview settings. A collector outage leaves preview health independent.

Use `just k8s preview status` for the namespace and pinned images. In Grafana Explore, query Loki with `{service_name="atlas-preview-api"} | service_instance_id="NAMESPACE"`. Check `atlas_api_image` and `atlas_web_image` on the same event and follow its trace ID. These are the selected image tags, including uncommitted changes. Changing either rebuilds the API pod's telemetry context. Prometheus uses `atlas_http_requests_total{service_name="atlas-preview-api",instance="NAMESPACE"}` without the image tags. Main API charts exclude these requests.

## Check or discard one preview

Each command accepts `--worktree PATH` and defaults to the current checkout. Only one operation can change or check a given preview at a time.

| Command | Effect |
| --- | --- |
| `just k8s preview check` | Verify the catalog and Build schemas, seeded journal, then Health, Tasks and Explorer through the web proxy. |
| `just k8s preview reset` | **Discard all data in this preview.** Recreate the same pinned builds and template revision, then check them. Reopen the port forward afterward. |
| `just k8s preview down` | Remove this preview's Argo Application, namespace and project. Safe to repeat after interruption. |

The API applies its embedded schemas to separate PostgreSQL pods at startup. Its first health read seeds an empty catalog. The check verifies those results without introducing a second writer. Use API builds with the separate Build database for these checks.

One [Kubernetes Job](https://kubernetes.io/docs/concepts/workloads/controllers/job/) runs the store checks before starting the smoke container. Its deadline is 90 seconds with no automatic retries. Consider [Argo Workflows](https://argo-workflows.readthedocs.io/en/latest/walk-through/retrying-failed-or-errored-steps/) if steps need independent retry policies. The Job and reset are explicit commands outside Argo CD sync, so reconciliation cannot replay them.

Use Ctrl-C to cancel a check. The runner saves the pins, output and result in `~/.atlas-dev/k8s/runs/`, then removes its Job. Fix the first failed step and rerun `preview check` to retry without resetting data. If the runner is killed, the Job expires ten minutes after finishing. An unfinished Job, unexpected resources or a volume claim blocks reset and removal. Inspect the namespace before retrying.

## Rehearse a switch

Keep the live catalog and Tasks on Compose. Use two worktrees with the split database API. From A, run the two crossed builds above. Check each with `just k8s preview check` and `just k8s preview check --worktree "$B"`. Record the selected image tags, template revision and namespace for each.

1. Run [the isolated reference rehearsal](persistent.md) with `just k8s reference check` while both previews are active. Check the Tasks endpoint and Grafana throughout. The rehearsal freezes both writers, restores each store separately and compares rows, sequence positions, task pins and runs before enabling a writer. Stop on any mismatch. Returning to Compose after new writes requires another freeze and a fresh copy back.
2. Replace B's API with a previous compatible build using `just k8s preview up --worktree "$B" --api "$OLD"`. Check B again and confirm A's pins and service remain unchanged. Return B to its selected API. This switches disposable images only. Catalog changes still roll forward through Contracts.
3. Run `just k8s preview down --worktree "$B"`, then recheck A. Remove A with `just k8s preview down` when finished. Keep Compose for Tests and [walkthroughs](../../walkthroughs/README.md) until equivalent checks pass on the new path. Retire each old launcher only after its callers move.

## Recovery

Rerun `just k8s up` to reapply the pinned installation and probe. Inspect applications with `just k8s status`. For details use `kubectl --kubeconfig "$HOME/.atlas-dev/k8s/kubeconfig" -n argocd describe application NAME`. The launcher checks the Docker socket, kind node identity and dedicated kubeconfig. It ignores the current Kubernetes context.

**`just k8s down` removes the entire atlas-pilot cluster and every preview across worktrees.** Coordinate with other sessions first. The launcher refuses teardown with reference stores, active restore checks or volume claims. Rebuild a disposable pilot with `just k8s up` and rerun each preview command. Local image caches and template snapshots under `~/.atlas-dev/k8s/repos` are reusable.

For a task worktree, run `just preview up --worktree PATH`, then `just preview check --worktree PATH`. Check the printed Git revision and image IDs. Use `just preview down --worktree PATH` before removing the worktree. The same path still works for cleanup after a worktree disappears.

`just verify` selects offline tests for preview code. Template changes and full preview checks add `just preview smoke`, which creates a temporary environment, checks it and removes it even after a failed check.
