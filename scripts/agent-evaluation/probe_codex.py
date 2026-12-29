"""Inspect a synthetic Codex request locally. No sign-in, model calls or stored payloads."""

from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import tempfile
from threading import Thread
from unittest.mock import patch


def tool_names(tools):
    for tool in tools:
        yield tool.get("name", tool["type"])
        yield from tool_names(tool.get("tools", []))
        # Codex also advertises nested functions in the exec tool description.
        yield from re.findall(r"^### `([a-z_]+)`", tool.get("description", ""), re.M)


def capture():
    observed = []

    class Receiver(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            body = json.dumps(request)
            tools = list(request.get("tools", []))
            for item in request["input"]:
                tools.extend(item.get("tools", []))
            observed.append(dict(
                packet="ATLAS_PACKET_MARKER" in body,
                global_instruction="ATLAS_GLOBAL_MARKER" in body,
                tools=sorted(set(tool_names(tools))),
            ))
            self.send_error(400, "End of local probe")

    invoke = runpy.run_path(str(Path(__file__).parents[1] / "atlas-agent"))["invoke"]
    run = subprocess.run
    with tempfile.TemporaryDirectory() as home, HTTPServer(("127.0.0.1", 0), Receiver) as server:
        config = Path(home) / ".codex"
        config.mkdir()
        (config / "AGENTS.md").write_text("ATLAS_GLOBAL_MARKER")
        env = dict(HOME=home, CODEX_HOME=str(config), PATH=os.environ["PATH"], TMPDIR=home)
        url = f"http://127.0.0.1:{server.server_port}/v1"

        def local(cmd, **kwargs):
            # Replace only the transport. Keep the helper's actual model and tool flags.
            args = ["-c", 'model_provider="local_probe"', "-c", 'model_providers.local_probe='
                    f'{{name="probe",base_url="{url}",wire_api="responses",request_max_retries=0,stream_max_retries=0}}']
            kwargs["timeout"] = 15
            if control:
                kwargs["env"] = env
            return run([*cmd[:-1], *args, cmd[-1]], **kwargs)

        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with patch.dict(os.environ, env, clear=True), patch("subprocess.run", local):
                for control in (True, False):
                    try:
                        invoke(dict(provider="codex", model="gpt-6-astra", effort="high"),
                               "Use only the supplied packet.", "ATLAS_PACKET_MARKER")
                    except subprocess.CalledProcessError:
                        pass  # The receiver deliberately ends the request before inference.
        finally:
            server.shutdown()
            thread.join()
    if len(observed) != 2 or not all(row["packet"] for row in observed):
        raise RuntimeError("Expected two marked synthetic requests")
    return dict(control=observed[0], helper=observed[1])


if __name__ == "__main__":
    result = capture()
    print(json.dumps(result))
    if not result["control"]["global_instruction"]:
        raise SystemExit("Inconclusive control. Recheck CLI instruction discovery.")
    if result["helper"]["global_instruction"]:
        raise SystemExit("Global instructions entered the review")
