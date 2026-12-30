"""Isolated performance and signal checks. OATs compose mode prunes unrelated Docker networks."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import uuid

HERE = Path(__file__).resolve().parents[1] / "dev/oats"


def check(faults):
    project = "atlas-oats-" + uuid.uuid4().hex[:12]
    def compose(*args, **kw):
        return subprocess.run(["docker", "compose", "-p", project, *args], cwd=HERE, **kw)

    def port(service, internal):
        return compose("port", service, internal, capture_output=True, text=True,
                       check=True).stdout.strip().split(":")[-1]

    oats = shutil.which("oats") or Path.home() / ".atlas-dev/oats-0.11.0/oats"
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        try:
            compose("up", "--build", "--wait", "--wait-timeout", "120", check=True)
            cfg = root / "gcx.yaml"
            cfg.write_text(f"""current-context: local
contexts:
  local:
    grafana:
      server: http://127.0.0.1:{port('lgtm','3000')}
      user: admin
      password: admin
      auth-method: basic
      org-id: 1
    datasources:
      prometheus: prometheus
      tempo: tempo
      loki: loki
""")
            shutil.copy(HERE / "oats-config.yaml", root)
            case = (HERE / "oats-case.yaml").read_text().replace("OTLP_PORT", port("lgtm", "4318"))
            def signals(content, timeout):
                (root / "oats-case.yaml").write_text(content)
                return subprocess.run([oats, "--gcx-context", "local", "--app-host", "127.0.0.1",
                    "--app-port", port("api", "8000"), "--timeout", timeout], cwd=root,
                    env={**os.environ, "GCX_CONFIG": str(cfg)}, capture_output=True, text=True)

            result = signals(case, "100s")
            print(result.stdout, result.stderr)
            result.check_returncode()
            bench = ["run", "--rm", "--no-deps", "k6", "run", "--no-usage-report", "--quiet"]
            compose(*bench, "/bench.js", check=True)
            if faults:
                slow = compose(*bench, "-e", "BUDGET_MS=0.001", "/bench.js")
                if slow.returncode != 99:
                    raise RuntimeError("Expected k6 threshold breach")
                missing = signals(case.replace("atlas_http_errors_total", "atlas_deliberately_absent"), "10s")
                if not missing.returncode or "atlas_deliberately_absent" not in missing.stdout + missing.stderr:
                    raise RuntimeError("Missing signal check inconclusive: " + missing.stderr)
                print("Detected latency threshold breach and missing metric")
        finally:
            compose("down", "--volumes", "--rmi", "local", check=True)


if __name__ == "__main__":
    check("--faults" in sys.argv)
