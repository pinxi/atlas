"""Local development services. Never select the catalog namespace or the user's current context."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import shutil
import socket
import time
import subprocess as sp

ROOT = Path(__file__).resolve().parents[1]
STATE = Path.home() / ".atlas-dev/k8s"
NS = "atlas-dev"
BOX = "busybox:1.37.0-uclibc"
STORES = ["prometheus", "loki", "tempo", "pyroscope", "grafana"]
SERVICES = {
    "prometheus": ("prom/prometheus:v3.10.0", "/prometheus", "65534:65534", 9090, "ATLAS_PROMETHEUS_PORT", 19090),
    "loki": ("grafana/loki:3.6.7", "/loki", "10001:10001", 3100, "ATLAS_LOKI_PORT", 13100),
    "tempo": ("grafana/tempo:2.10.3", "/traces", "10001:10001", 4318, "ATLAS_TEMPO_OTLP", 14318),
    "pyroscope": ("grafana/pyroscope:1.18.1", "/profiles", "10001:10001", 4040, "ATLAS_PYROSCOPE_PORT", 14040),
    "grafana": ("grafana/grafana:12.4.2", "/var/lib/grafana", "472:0", 3000, "ATLAS_GRAFANA_PORT", 13000),
    "collector": ("grafana/alloy:v1.14.0", "/telemetry", "0:0", 4318, "ATLAS_DEV_OTLP", 4318),
    "graph": ("memgraph/memgraph:3.15.0", "/var/lib/memgraph", "101:103", 7687, "ATLAS_DEV_BOLT", 17687),
}
ARGS = {"graph": ["--telemetry-enabled=false"]}
ARGS["collector"] = ["run", "--disable-reporting", "--stability.level=public-preview", "/etc/alloy/collector.alloy"]
ENV = {"collector": {
    "LOKI": "http://loki:3100/otlp",
    "TEMPO": "http://tempo:4318",
    "PROMETHEUS": "http://prometheus:9090/api/v1/otlp",
}}
FILES = {"collector": [("dev/collector.alloy", "/etc/alloy/collector.alloy")]}
ARGS.update(
    prometheus=["--config.file=/etc/atlas.yaml", "--storage.tsdb.path=/prometheus",
                "--storage.tsdb.retention.time=7d", "--storage.tsdb.retention.size=1GB", "--web.enable-otlp-receiver"],
    loki=["-config.file=/etc/atlas.yaml"], tempo=["-config.file=/etc/atlas.yaml"],
    pyroscope=["-storage.backend=filesystem", "-storage.filesystem.dir=/profiles/storage",
               "-pyroscopedb.data-path=/profiles/ingest", "-compactor.blocks-retention-period=168h",
               "-usage-stats.enabled=false"], grafana=[])
ENV["grafana"] = dict(GF_AUTH_ANONYMOUS_ENABLED="true", GF_AUTH_ANONYMOUS_ORG_ROLE="Viewer",
    GF_SECURITY_DISABLE_INITIAL_ADMIN_CREATION="true", GF_ANALYTICS_REPORTING_ENABLED="false",
    GF_ANALYTICS_CHECK_FOR_UPDATES="false", GF_ANALYTICS_CHECK_FOR_PLUGIN_UPDATES="false",
    GF_PLUGINS_PREINSTALL_DISABLED="true")
for store in ("loki", "tempo", "prometheus"):
    FILES[store] = [(f"dev/observability/{store}.yaml", "/etc/atlas.yaml")]
FILES["grafana"] = [(f"dev/observability/{key}.yaml", f"/etc/grafana/provisioning/{key}/atlas.yaml")
                    for key in ("datasources", "dashboards")]
FILES["grafana"] += [(str(path.relative_to(ROOT)), "/etc/atlas/dashboards/"+path.name)
                     for path in sorted((ROOT / "dev/dashboards").glob("*.json"))]
HEALTH = {name: dict(path="/ready", port=port) for name, port in (("loki", 3100), ("tempo", 3200), ("pyroscope", 4040))}
HEALTH.update(prometheus=dict(path="/-/ready", port=9090), grafana=dict(path="/api/health", port=3000))
K = ["kubectl", "--kubeconfig", str(STATE / "kubeconfig"), "--context", "kind-atlas-pilot"]


def k(*args, **kw):
    sp.run([*K, "-n", NS, *args], check=True, **kw)


def apply(kind, name, **fields):
    api = "apps/v1" if kind == "Deployment" else "v1"
    doc = dict(apiVersion=api, kind=kind, metadata=dict(name=name, labels={"app": name}), **fields)
    k("apply", "-f", "-", input=json.dumps(doc).encode())


def claim(name):
    apply("PersistentVolumeClaim", name, spec=dict(accessModes=["ReadWriteOnce"],
          resources={"requests": {"storage": "5Gi"}}))


def volume(name):
    return dict(name="data", persistentVolumeClaim={"claimName": name})


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def transfer(name, path, restore):
    """Offline only. Require an empty destination and a matching external checksum."""
    path = Path(path).resolve()
    checksum = path.with_suffix(".sha256")
    if restore:
        if digest(path) != checksum.read_text().split()[0]:
            raise SystemExit("Backup checksum mismatch")
    elif path.exists() or checksum.exists():
        raise SystemExit("Choose a new backup path")
    for kind in ("deployment", "pod"):
        if sp.check_output([*K, "-n", NS, "get", kind, "-l", "app="+name, "-o", "name"]):
            raise SystemExit("Stop " + name + " before offline transfer")
    if restore:
        claim(name)
    else:
        k("get", "pvc", name)
    pod = "transfer-" + name
    container = dict(name="copy", image=BOX, command=["sleep", "1800"],
                     volumeMounts=[dict(name="data", mountPath="/data", readOnly=not restore)])
    k("create", "-f", "-", input=json.dumps(dict(apiVersion="v1", kind="Pod", metadata=dict(name=pod),
      spec=dict(restartPolicy="Never", automountServiceAccountToken=False, terminationGracePeriodSeconds=1,
                containers=[container], volumes=[volume(name)]))).encode())
    try:
        k("wait", "--for=condition=Ready", "pod/"+pod, "--timeout=90s")
        if restore:
            with path.open("rb") as f:
                k("exec", "-i", pod, "--", "sh", "-ec",
                  'cd /data && test -z "$(ls -A)" && tar xpf -', stdin=f)
        else:
            with path.open("xb") as f:
                k("exec", pod, "--", "tar", "-C", "/data", "-cf", "-", ".", stdout=f)
            checksum.write_text(digest(path)+"  "+path.name+"\n")
    finally:
        k("delete", "pod", pod)


def start(name):
    image, directory, owner, port, _, _ = SERVICES[name]
    if sp.check_output([*K, "-n", NS, "get", "pod", "transfer-"+name, "--ignore-not-found", "-o", "name"]):
        raise SystemExit("Offline transfer in progress for " + name)
    claim(name)
    labels = {"app": name}
    volumes = [volume(name)]
    mounts = [dict(name="data", mountPath=directory)]
    data = {}
    for i, (source, dest) in enumerate(FILES.get(name, [])):
        key = f"config{i}"
        data[key] = (ROOT / source).read_text()
        mounts.append(dict(name="config", subPath=key, mountPath=dest, readOnly=True))
    if data:
        apply("ConfigMap", name, data=data)
        volumes.append(dict(name="config", configMap=dict(name=name)))
    annotations = {"atlas.local/config": hashlib.sha256(json.dumps(data).encode()).hexdigest()}
    probe = dict(httpGet=HEALTH[name]) if name in HEALTH else dict(tcpSocket=dict(port=port))
    app = dict(name=name, image=image, args=ARGS[name], volumeMounts=mounts,
               env=[dict(name=a, value=b) for a, b in ENV.get(name, {}).items()],
               readinessProbe=dict(**probe, periodSeconds=3))
    setup = dict(name="prepare", image=BOX, command=["chown", owner, "/data"],
                 volumeMounts=[dict(name="data", mountPath="/data")])
    if name in ("loki", "tempo", "pyroscope"):
        app["securityContext"] = dict(runAsUser=10001, runAsGroup=10001)
    if name == "pyroscope":
        dirs = ["profiles", "data", "data-compactor", "data-metastore"]
        mounts[:1] = [dict(name="data", mountPath="/"+d, subPath=d) for d in dirs]
        setup["command"] = ["sh", "-ec", 'cd /data; mkdir -p "$@"; chown 10001:10001 "$@"', "setup", *dirs]
    spec = dict(automountServiceAccountToken=False, enableServiceLinks=False, terminationGracePeriodSeconds=90,
                volumes=volumes, initContainers=[setup], containers=[app])
    ports = [dict(name="main", port=port)]
    if name == "tempo":
        ports.append(dict(name="query", port=3200))
    apply("Service", name, spec=dict(selector=labels, ports=ports))
    apply("Deployment", name, spec=dict(strategy={"type": "Recreate"},
          selector=dict(matchLabels=labels), template=dict(metadata=dict(labels=labels, annotations=annotations), spec=spec)))
    k("rollout", "status", "deployment/"+name, "--timeout=180s")


def wait_port(port):
    for _ in range(50):
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=1):
                return
        except OSError:
            time.sleep(.25)
    raise SystemExit(f"Local port {port} unavailable")


def forward(name, stop=False):
    _, _, _, port, var, default = SERVICES[name]
    label = "local.atlas.dev." + name
    domain = "gui/" + str(os.getuid())
    job = domain + "/" + label
    plist = STATE / (label + ".plist")
    local = int(os.getenv(var) or default)
    args = [shutil.which("kubectl"), *K[1:], "-n", NS, "port-forward", "--address", "127.0.0.1",
            "service/"+name, f"{local}:{port}"]
    if sp.run(["launchctl", "print", job], capture_output=True).returncode == 0:
        if not stop:
            if plistlib.loads(plist.read_bytes())["ProgramArguments"] != args:
                raise SystemExit("Stop the existing forward before changing ports")
            # Existing forwards survive idempotent starts. launchd reconnects after replacement.
            wait_port(local)
            return
        sp.run(["launchctl", "bootout", job], check=True)
    if not stop:
        with socket.socket() as probe:
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            probe.bind(("127.0.0.1", local))
        plist.write_bytes(plistlib.dumps(dict(Label=label, ProgramArguments=args, KeepAlive=True,
                          StandardErrorPath=str(STATE / (label + ".err")))))
        sp.run(["launchctl", "bootstrap", domain, str(plist)], check=True)
        wait_port(local)


def main():
    os.umask(0o077)
    p = argparse.ArgumentParser()
    p.add_argument("action", choices=["start", "up", "forward", "down", "backup", "restore"])
    p.add_argument("services", nargs="+", choices=SERVICES)
    p.add_argument("--directory", type=Path)
    args = p.parse_args()
    if args.action in ("up", "start", "restore"):
        apply("Namespace", NS)
    for name in args.services:
        if args.action in ("backup", "restore"):
            if not args.directory:
                p.error("Specify --directory")
            transfer(name, args.directory / (name+".tar"), args.action == "restore")
        if args.action == "down":
            forward(name, True)
            k("delete", "deployment", name, "--ignore-not-found")
            k("wait", "--for=delete", "pod", "-l", "app="+name, "--timeout=120s")
        if args.action in ("start", "up"):
            start(name)
        if args.action in ("forward", "up"):
            forward(name)


if __name__ == "__main__":
    main()
