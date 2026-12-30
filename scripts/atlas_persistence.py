"""Reference stores live outside Argo. Only check creates and deletes disposable copies."""
import argparse
import json
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import time

from atlas_preview import build, load_images

REFERENCE = "atlas-reference"
LABEL = "atlas.local/persistent"
PG = "postgres:16.6-bookworm"
GRAPH = "memgraph/memgraph:3.15.0"
STORES = {"db": "ATLAS_DB_DSN", "build-db": "ATLAS_BUILD_DB_DSN"}


def resource(kind, name, **fields):
    api = "apps/v1" if kind == "Deployment" else "v1"
    return dict(apiVersion=api, kind=kind, metadata={"name": name}, **fields)


def workloads(image, passwords):
    """Only the reference API gets both DSNs. The optional Build graph stays external."""
    env = []
    for name, port in (("db", 5432), ("build-db", 5432), ("graph", 7687), ("api", 8000)):
        labels = {"app": name}
        yield resource("Service", name, spec=dict(selector=labels, ports=[{"port": port}]))
        container = dict(name=name)
        pod = dict(automountServiceAccountToken=False, containers=[container])
        if name != "api":
            yield resource("PersistentVolumeClaim", name, spec={
                "accessModes": ["ReadWriteOnce"], "resources": {"requests": {"storage": "2Gi"}}})
            pod["volumes"] = [dict(name="data", persistentVolumeClaim={"claimName": name})]
            mount = "/var/lib/postgresql/data" if name in STORES else "/var/lib/memgraph"
            container["volumeMounts"] = [dict(name="data", mountPath=mount)]
        probe = {"periodSeconds": 2, "timeoutSeconds": 5}
        if name in STORES:
            password = passwords[name]
            yield resource("Secret", name, stringData={"password": password,
                "dsn": f"postgres://postgres:{password}@{name}/postgres?sslmode=disable"})
            container.update(image=PG, env=[
                dict(name="PGDATA", value="/var/lib/postgresql/data/atlas"),
                dict(name="POSTGRES_PASSWORD", valueFrom={"secretKeyRef": dict(name=name, key="password")})])
            env.append(dict(name=STORES[name], valueFrom={"secretKeyRef": dict(name=name, key="dsn")}))
            probe["exec"] = {"command": ["pg_isready", "-h", "127.0.0.1", "-U", "postgres"]}
        elif name == "graph":
            pod["securityContext"] = {"fsGroup": 2000}
            container.update(image=GRAPH, args=["--data-directory=/var/lib/memgraph/data", "--telemetry-enabled=false"])
            probe["tcpSocket"] = {"port": port}
        else:
            container.update(image=image, imagePullPolicy="Never", env=env)
            probe["httpGet"] = {"path": "/api/health", "port": port}
        container["readinessProbe"] = probe
        yield resource("Deployment", name, spec=dict(strategy={"type": "Recreate"},
            selector={"matchLabels": labels}, template=dict(metadata={"labels": labels}, spec=pod)))


def command(args, data=None):
    return subprocess.check_output(args, input=data)


def ready(k, *names):
    for name in names:
        command([*k, "rollout", "status", "deploy/" + name, "--timeout=120s"])


def create(k, image):
    passwords = {key: secrets.token_hex(24) for key in STORES}
    items = list(workloads(image, passwords))
    for objects, names in ((items[:-2], (*STORES, "graph")), (items[-2:], ("api",))):
        command([*k, "create", "-f", "-"], json.dumps(dict(apiVersion="v1", kind="List", items=objects)).encode())
        ready(k, *names)


def desktop_web(image):
    # Resolve the namespace-local API Service as in the worktree previews.
    labels = {"app": "web"}
    container = dict(name="web", image=image, imagePullPolicy="Never", command=["/bin/sh", "-ec"],
        args=[r"""sed -i '/resolver 127\.0\.0\.11/d; /set \$backend api/d; s/\$backend:8000/api:8000/' /etc/nginx/conf.d/default.conf
exec nginx -g 'daemon off;'
"""],
        readinessProbe=dict(httpGet={"path": "/", "port": 80}, periodSeconds=2))
    return [
        resource("Service", "web", spec=dict(selector=labels, ports=[{"port": 80}])),
        resource("Deployment", "web", spec=dict(selector={"matchLabels": labels},
            template=dict(metadata={"labels": labels},
                          spec=dict(automountServiceAccountToken=False, containers=[container])))),
    ]


def desktop(k, ports):
    if len(set(ports)) != 3 or any(port < 1024 or port > 65535 for port in ports):
        raise SystemExit("Choose three distinct loopback ports between 1024 and 65535")
    ready(k, "web", "api")
    while True:
        # kubectl accepts partial success. Never silently split the desktop between stacks.
        for port in ports:
            try:
                with socket.socket() as probe:
                    probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    probe.bind(("127.0.0.1", port))
            except OSError as exc:
                raise SystemExit(f"Cannot use 127.0.0.1:{port}. Choose free --ports. {exc}") from exc
        subprocess.run([*k, "port-forward", "--address", "127.0.0.1", "service/web",
                        *(f"{port}:80" for port in ports)])
        # A port-forward ends when its chosen pod is replaced.
        time.sleep(2)


def main(args):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["up", "open", "check", "desktop"])
    parser.add_argument("--ports", nargs=3, type=int)
    options = parser.parse_args(args)
    action = options.action
    if options.ports and action != "desktop":
        parser.error("--ports applies only to desktop")
    check = action == "check"
    ns = "atlas-restore-" + secrets.token_hex(6) if check else REFERENCE
    k = ["kubectl", "-n", ns]
    if action == "desktop":
        if (Path.home() / ".atlas-dev/k8s/desktop.enabled").exists() and (
                not options.ports or set(options.ports) & {18081, 18082, 18085}):
            parser.error("Desktop ports belong to atlas-desktop. Use --ports 18181 18182 18185")
        try:
            desktop(k, options.ports or [18081, 18082, 18085])
        except KeyboardInterrupt:
            pass
        return
    if action == "open":
        subprocess.run([*k, "port-forward", "--address", "127.0.0.1", "service/api", "18093:8000"], check=True)
        return
    image = build("api", Path(__file__).resolve().parents[1])
    if check:
        load_images([image])
    else:
        web = build("web", Path(__file__).resolve().parents[1])
        load_images([image, web])
    namespace = resource("Namespace", ns)
    namespace["metadata"]["labels"] = {LABEL: ns}
    # Never adopt a pre-existing namespace, even on a retry.
    command(["kubectl", "create", "-f", "-"], json.dumps(namespace).encode())
    try:
        create(k, image)
        if check:
            with tempfile.TemporaryDirectory() as directory:
                exercise(k, ns, image, Path(directory))
        else:
            command([*k, "create", "-f", "-"], json.dumps(dict(
                apiVersion="v1", kind="List", items=desktop_web(web))).encode())
            ready(k, "web")
            print("Reference ready. Run just k8s reference desktop --ports 18181 18182 18185")
    finally:
        if check:
            subprocess.run(["kubectl", "delete", "namespace", "-l", LABEL+"="+ns,
                            "--field-selector", "metadata.name="+ns, "--timeout=120s"], check=True)


def exercise(k, ns, image, directory):
    """Simulate a writer switch and recovery after new writes, never against the desktop stores."""
    if ns == REFERENCE or not ns.startswith("atlas-restore-") or k != ["kubectl", "-n", ns]:
        raise SystemExit("Recovery exercise requires a disposable namespace")
    project = directory / "compose.json"
    services = {name: dict(image=PG, environment={"POSTGRES_PASSWORD": "localdemo"},
                           healthcheck=dict(test=["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "postgres"],
                                            interval="2s", retries=30)) for name in STORES}
    services["graph"] = dict(image=GRAPH)
    services["api"] = dict(image=image, environment={
        env: f"postgres://postgres:localdemo@{name}/postgres?sslmode=disable" for name, env in STORES.items()},
        depends_on={name: {"condition": "service_healthy"} for name in STORES},
        healthcheck=dict(test=["CMD", "wget", "-qO-", "http://127.0.0.1:8000/api/health"],
                                             interval="2s", retries=30))
    project.write_text(json.dumps({"services": services}))
    c = ["docker", "compose", "-f", str(project), "-p", ns]

    def run(side, name, *args, data=None):
        prefix = [*k, "exec", "-i", "deploy/"+name, "--"] if side == k else [*c, "exec", "-T", name]
        return command([*prefix, *args], data)

    def request(side, path, **body):
        host = "api" if side == k else "127.0.0.1"
        post = ["--header=Content-Type: application/json", "--post-data="+json.dumps(body)] if body else []
        return json.loads(run(side, "api", "wget", "-qO-", *post, f"http://{host}:8000/api/{path}"))

    def compare(side):
        if (request(side, "explorer")["sequence"] != sequence or request(side, "work") != work
                or request(side, "runs?id="+run_id)["run"] != latest):
            raise SystemExit("API state changed after restart or transfer")

    def contents(side, name):
        tables = ["atlas_decisions"] if name == "db" else [
            "atlas_work", "atlas_work_activity", "atlas_runs", "atlas_run_activity"]
        sql = "".join(f"select row_to_json(t) from {table} t order by row_to_json(t)::text;"
                      for table in tables)
        if name == "build-db":
            # PostgreSQL's WAL reservation counter is not part of the logical sequence.
            sql += "".join(f"select last_value,is_called from {seq};" for seq in (
                "atlas_work_number", "atlas_run_number", "atlas_work_activity_event_id_seq",
                "atlas_run_activity_event_id_seq"))
        return run(side, name, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-c", sql)

    def transfer(source, target):
        # Writers on both sides are stopped. Compare each store AND untouched sibling.
        for name in STORES:
            other = "db" if name == "build-db" else "build-db"
            before = contents(target, other)
            dump = run(source, name, "pg_dump", "-U", "postgres", "-Fc", "postgres")
            run(target, name, "pg_restore", "--single-transaction", "--clean", "--if-exists",
                "-U", "postgres", "-d", "postgres", data=dump)
            if contents(target, name) != contents(source, name) or contents(target, other) != before:
                raise SystemExit(f"{name} mismatch. Refusing to resume writers")
            print(name, "restored and compared, other store unchanged", flush=True)

    try:
        command([*c, "up", "-d", "--wait", "--wait-timeout", "90"])
        sequence = request(c, "explorer")["sequence"]
        work = request(c, "work", actor="atlas_engineer", requestId="first", kind="task",
                       expected=0, item={"title": "Reference check"})
        task = work["tasks"][0]["id"]
        work = request(c, "work", actor="atlas_engineer", requestId="pin", kind="objective",
                       expected=0, item={"title": "Restore check", "links": [dict(taskId=task, version=1)]})
        latest = request(c, "runs", requestId="start", expected=0, run=dict(recorder="session",
                         client="codex", agent="atlas_test", workedOn=[dict(id=task, version=1)]))["run"]
        run_id = latest["id"]
        for name in STORES:
            denied = run(k, name, "sh", "-ec", f"""
              if PGPASSWORD=localdemo psql -Xw -h {name} -U postgres -c 'select 1' 2>&1; then exit 1; fi""")
            if b"password authentication failed" not in denied:
                raise SystemExit("Could not verify rejection of preview credentials")
        command([*c, "stop", "api"])
        command([*k, "scale", "deploy/api", "--replicas=0"])
        command([*k, "wait", "--for=delete", "pod", "-l", "app=api", "--timeout=60s"])
        transfer(c, k)
        command([*k, "rollout", "restart", "deploy/db", "deploy/build-db", "deploy/graph"])
        ready(k, *STORES, "graph")
        command([*k, "scale", "deploy/api", "--replicas=1"])
        ready(k, "api")
        compare(k)
        print("Restart matched catalog sequence", sequence, "and task pin", task+"@1", flush=True)
        work = request(k, "work", actor="atlas_engineer", requestId="new", kind="task",
                       expected=1, item={"id": task, "title": "Updated after switch"})
        latest = request(k, "runs", requestId="finish", expected=1,
                         run={"id": run_id, "status": "Finished"})["run"]
        command([*k, "scale", "deploy/api", "--replicas=0"])
        command([*k, "wait", "--for=delete", "pod", "-l", "app=api", "--timeout=60s"])
        transfer(k, c)
        command([*c, "up", "-d", "--wait", "--wait-timeout", "90", "api"])
        compare(c)
        print("Returned to Compose with newer task and run revisions intact", flush=True)
    finally:
        subprocess.run([*c, "down", "--volumes"], check=True)
