"""T-142. Back up the active desktop pair and verify on disposable PostgreSQL."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time


ROOT = Path.home() / ".atlas-dev" / "backups"
STORES = ("db", "build_db")
BUILD = {"atlas_work", "atlas_work_activity", "atlas_runs", "atlas_run_activity",
         "atlas_work_number", "atlas_run_number", "atlas_work_activity_event_id_seq",
         "atlas_run_activity_event_id_seq"}

# Include the entire public schema, even the frozen work tables in older catalogs.
# Hash each row, including JSON task pins, before sorting. Never print row data.
SQL = rb"""
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SELECT format('SELECT %L, count(*), encode(sha256(convert_to(coalesce(string_agg(h, '''' ORDER BY h), ''''), ''UTF8'')), ''hex'')
  FROM (SELECT encode(sha256(convert_to(row_to_json(t)::text, ''UTF8'')), ''hex'') AS h FROM public.%I t) rows',
  tablename, tablename) FROM pg_tables WHERE schemaname='public'
\gexec
SELECT format('SELECT %L, last_value, is_called FROM public.%I', sequencename, sequencename)
  FROM pg_sequences WHERE schemaname='public'
\gexec
COMMIT;
"""


def docker(*args, data=None):
    # Restore errors can include entire failing records.
    return subprocess.run(["docker", *args], input=data, capture_output=True,
                          timeout=120, check=True).stdout


def desktop(store):
    state = Path.home() / ".atlas-dev" / "k8s"
    if (state / "desktop.enabled").exists():
        args = ("kubectl", "--kubeconfig", str(state / "kubeconfig"), "--context", "kind-atlas-pilot",
                "-n", "atlas-desktop")
        pod = subprocess.check_output([*args, "get", "pods", "-l", "app=" + store.replace("_", "-"),
                                       "-o", "name"], text=True, timeout=15).split()
        if len(pod) != 1:
            raise SystemExit(f"Expected one desktop pod for {store}")
        return (*args, "exec", "-i", pod[0], "--")
    ids = docker("ps", "-q", "--no-trunc", "--filter", "label=com.docker.compose.project=aws-graph",
                 "--filter", f"label=com.docker.compose.service={store}").decode().split()
    if len(ids) != 1:
        raise SystemExit(f"Expected one running aws-graph/{store} container")
    return ids[0]


def execute(container, *args, data=None):
    if isinstance(container, tuple):
        return subprocess.run([*container, *args], input=data, capture_output=True,
                              timeout=120, check=True).stdout
    return docker("exec", "-i", container, *args, data=data)


def fingerprint(container, store):
    out = execute(container, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                 "-U", "postgres", "-d", "postgres", data=SQL)
    values = {}
    for line in out.decode().splitlines():
        name, count, digest = line.split("|")
        values[name] = [int(count), digest]
    if store == "db":
        if not values.get("atlas_decisions", [0])[0]:
            raise SystemExit("Missing or empty catalog")
    elif not BUILD <= values.keys() or "atlas_decisions" in values or not values["atlas_work"][0]:
        raise SystemExit("Expected a separate populated Atlas Build database")
    return values


def check_copy(store, dump, expected):
    # A fresh server per dump. No published ports, host mounts or persistent data.
    cid = docker("run", "-d", "--network=none", "--rm", "--log-driver=none",
                 "--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_HOST_AUTH_METHOD=trust",
                 "postgres:16.6-bookworm").decode().strip()
    try:
        for _ in range(60):
            try:
                docker("exec", cid, "pg_isready", "-h", "127.0.0.1", "-U", "postgres")
                break
            except subprocess.CalledProcessError:
                time.sleep(0.5)
        else:
            raise SystemExit("Disposable PostgreSQL did not start")
        docker("exec", "-i", cid, "pg_restore", "--single-transaction", "-U", "postgres",
               "-d", "postgres", data=dump)
        if fingerprint(cid, store) != expected:
            raise SystemExit(f"{store} restored rows or sequences differ")
    finally:
        docker("rm", "-f", cid)


def verify(folder, manifest):
    for store in STORES:
        record = manifest[store]
        dump = (folder / f"{store}.dump").read_bytes()
        if hashlib.sha256(dump).hexdigest() != record["sha256"]:
            raise SystemExit(f"{store} archive checksum mismatch")
        check_copy(store, dump, record["values"])
        print(f"{store} restored and verified", flush=True)


def backup():
    ROOT.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT, prefix=".pending-") as temp:
        folder = Path(temp)
        sources = {store: desktop(store) for store in STORES}
        manifest = {s: {"values": fingerprint(sources[s], s)} for s in STORES}
        for store in STORES:
            dump = execute(sources[store], "env", "PGOPTIONS=-c default_transaction_read_only=on",
                           "pg_dump", "-U", "postgres", "-Fc", "postgres")
            (folder / f"{store}.dump").write_bytes(dump)
            manifest[store]["sha256"] = hashlib.sha256(dump).hexdigest()
        for store in STORES:
            if desktop(store) != sources[store] or fingerprint(sources[store], store) != manifest[store]["values"]:
                raise SystemExit(f"{store} changed during backup. Retry in a quiet window")
        verify(folder, manifest)
        (folder / "manifest.json").write_text(json.dumps(manifest, sort_keys=True, indent=2))
        target = ROOT / (time.strftime("%Y%m%dT%H%M%SZ-", time.gmtime()) + folder.name.removeprefix(".pending-"))
        folder.rename(target)
        print(target)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", type=Path, help="Recheck a trusted local backup in disposable containers")
    args = parser.parse_args()
    try:
        if args.verify:
            verify(args.verify, json.loads((args.verify / "manifest.json").read_text()))
        else:
            backup()
    except subprocess.SubprocessError as error:
        raise SystemExit(f"Backup command failed ({error.cmd[1]}). No verified pair published.") from None
