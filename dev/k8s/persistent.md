# Migrated desktop

On the cutover Mac, `~/.atlas-dev/k8s/desktop.enabled` routes `just up`, `down`, `check`, `logs` and [backups](backup.md) to `atlas-desktop` in kind-atlas-pilot. Start Docker Desktop first. The local.atlas.desktop login agent forwards 127.0.0.1 ports 18081, 18082 and 18085 to service/web and reconnects after replacement. Up resumes pinned images. Down stops the forward, web and API and retains stores.

Keep the marker, cluster, claims and original Compose volumes. Never restart the old writer against stale volumes. For recovery, drain clients, stop web and API, verify a new paired backup, restore both databases to fresh isolated stores and compare before routing to one writer. Local claims cannot survive cluster deletion. The independent development graph and observability stack remain on Compose.

# Reference stores and rehearsal

Leave the active desktop untouched. Run `just k8s reference check` after `just k8s up` to rehearse a switch with synthetic records. It creates a unique Compose project and a matching isolated Kubernetes namespace. Neither uses desktop data or ports.

The check pins a task revision, starts a run, freezes both API writers and copies each PostgreSQL database independently with a custom-format dump and transactional restore. Each restore compares every journal, work, run and activity row and sequence, including the untouched sibling. Mismatch stops the rehearsal. After a pod restart the API must return the same catalog sequence, task pin and run. The check then updates both task and run, freezes the writer and restores **the newer state** to Compose before reopening it. The runner removes its own project and namespace on success or failure. After a hard kill inspect only the reported `atlas-restore-…` project and matching namespace with the same `atlas.local/persistent` label.

## Persistent desktop

Provision once with `just k8s reference up`. This creates an isolated synthetic reference and pins the web and API images outside Argo. It refuses an existing namespace. After restarting the desktop, wait for Docker and the pilot cluster, then run only the second command below.

```sh
just k8s reference up
just k8s reference desktop --ports 18181 18182 18185
```

Keep the second command running. Open [Explorer](http://127.0.0.1:18181) or check `/api/health`, `/api/work` and `/api/explorer` on any of the three loopback ports. The web proxy resolves the API within `atlas-reference`. After a pod replacement, allow a few seconds for reconnection and retry interrupted reads. Ctrl-C closes the forwards and leaves all workloads and claims running.

Use only alternate ports for this synthetic reference. For API-only diagnostics, `just k8s reference open` still forwards 18093 until API pod replacement. Set `ATLAS_URL` only in a shell targeting the synthetic reference.

- Kubernetes owns `atlas-reference` outside Argo. Each PostgreSQL store and the product graph has a separate 2 GiB claim. Local-path requests do not enforce disk quotas. Build graph and Memory remain in the independent development stack. Preview passwords cannot open the reference databases. This trusted desktop arrangement provides no hostile tenant isolation.
- The API initializes both schemas and rebuilds the product graph from the catalog. For an independent backup, use the dedicated pilot kubeconfig and run `kubectl -n atlas-reference exec deploy/db -- pg_dump -U postgres -Fc postgres` with output redirected to a private file outside the checkout. Use `deploy/build-db` and a separate file for Tasks and runs. Freeze API writes before taking paired backups. Verify restores on isolated copies before any writer change.
- Claims survive pod restart, not cluster deletion. The launcher refuses cluster teardown during a rehearsal or while the reference or any volume claims exist. No automatic reference reset, migration or deletion is provided. Keep backups outside kind before retiring any reference.
