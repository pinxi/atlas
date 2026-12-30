# Desktop backup

Run `python3 -B scripts/atlas_backup.py` on the trusted desktop with the local Docker context. It reads `atlas-desktop` through the dedicated pilot kubeconfig when `~/.atlas-dev/k8s/desktop.enabled` exists. Otherwise it reads Compose project `aws-graph`. It prints the private directory under `~/.atlas-dev/backups/` only after both restores pass. Keep these unencrypted files outside Git. Each run retains a new pair.

- `db.dump` holds the catalog, including any frozen pre-split work tables. `build_db.dump` holds authoritative Tasks, activity and runs. Keep them with `manifest.json`.
- Each archive restores into its own disposable PostgreSQL server with networking disabled and temporary storage. Check a saved pair again with `python3 -B scripts/atlas_backup.py --verify DIRECTORY`. This never restores into a running Atlas.
- The manifest compares counts and ordered row digests for all public tables, including task pins and run bodies, plus each sequence's value and called flag. If source content changes across the dumps or verification fails, retry in a quiet window. An interrupted run can leave a hidden `.pending-` directory. Never use it for recovery.

This online check detects drift without pausing writers. It cannot guarantee a distributed snapshot or include later writes. Before switching writers, drain and freeze them, take a fresh verified pair and compare again on the destination. Follow the [rehearsal](persistent.md) for recovery sequencing.
