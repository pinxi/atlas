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

## Recovery

Rerun `just k8s up` to reapply the pinned installation and probe. Inspect applications with `just k8s status`. For details use `kubectl --kubeconfig "$HOME/.atlas-dev/k8s/kubeconfig" -n argocd describe application NAME`. The launcher checks the Docker socket, kind node identity and dedicated kubeconfig. It ignores the current Kubernetes context.

**`just k8s down` removes the entire atlas-pilot cluster and every preview across worktrees.** Coordinate with other sessions first. Rebuild with `just k8s up` and rerun each preview command. Local image caches and template snapshots under `~/.atlas-dev/k8s/repos` are reusable. This pilot has no durable stores or per-preview teardown.
