"""Session-only stdio MCP adapter to the anonymous Grafana Viewer, no arbitrary queries."""
import argparse
import json
import math
from pathlib import Path
import re
import sys
import time
import urllib.parse
import urllib.request

BASE = "http://127.0.0.1:13000"
ROLES = ("atlas_engineer", "atlas_test", "atlas_orchestrator", "atlas_walkthrough", "atlas_frontend")
VIEWS = {"health", "agents", "verification", "graph"}
TOOL = {"name": "atlas_signals", "description": "Read bounded Atlas development dashboard summaries. Empty means unknown.",
        "inputSchema": {"type": "object", "properties": {
            "view": {"type": "string", "enum": sorted(VIEWS)},
            "minutes": {"type": "integer", "minimum": 1, "maximum": 60}},
            "required": ["view"], "additionalProperties": False}}


class LocalOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def get(path, **params):
    url = BASE + "/api/datasources/proxy/uid/" + path + "?" + urllib.parse.urlencode(params)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), LocalOnly)
    with opener.open(url, timeout=3) as response:
        data = json.loads(response.read(512000))
        if data["status"] != "success":
            raise ValueError("query failed")
        return data["data"]["result"]


def summary(view, minutes=15):
    if view not in VIEWS or type(minutes) != int or not 1 <= minutes <= 60:
        raise ValueError("unsupported request")
    board = json.loads((Path(__file__).resolve().parents[1] / "dev/dashboards" / (view + ".json")).read_text())
    end = int(time.time())
    start = end - minutes * 60
    source = BASE + "/d/atlas-" + view + "?from=" + str(start*1000) + "&to=" + str(end*1000)
    result = {"source": source, "panels": {}, "unknown": []}
    for panel in board["panels"]:
        query = panel["targets"][0]["expr"]
        rows = []
        try:
            if panel["type"] == "logs":
                # Never return a log line, user-entered text or arbitrary attributes.
                if view == "health":
                    query += ' | atlas_work != "" | duration_seconds >= 0.05'
                streams = get("loki/loki/api/v1/query_range", query=query, start=start, end=end, limit=10)
                for stream in streams:
                    labels = stream["stream"]
                    clean = {key: labels[key] for key, pattern in {
                        "trace_id": "[a-f0-9]{32}", "atlas_commit": "[a-f0-9]{40}",
                        "atlas_work": "T-[0-9]+@[0-9]+", "atlas_run": "RUN-[0-9]+",
                        "duration_seconds": "[0-9.]{1,25}", "status": "[0-9]{3}",
                        "atlas_check": "passed|failed|unmapped",
                        "event_name": r"(?:codex\.)?(?:tool_result|api_request|api_error|sse_event|subagent_completed)",
                    }.items() if re.fullmatch(pattern, labels.get(key, ""))}
                    if clean:
                        rows.append(clean)
            else:
                series = get("prometheus/api/v1/query_range", query=query, start=start, end=end,
                             step=max(10, minutes*2))
                for row in series[:40]:
                    values = [(stamp, float(value)) for stamp, value in row["values"] if math.isfinite(float(value))]
                    if not values:
                        continue
                    tags = {k: v for k, v in row["metric"].items() if k in
                            ("client", "signal", "component", "outcome", "http_route")
                            and re.fullmatch(r"[A-Za-z0-9_./{}-]{1,64}", v)}
                    rows.append(dict(tags, last=values[-1][1], timestamp=values[-1][0]))
        except (OSError, ValueError, KeyError, TypeError):
            result["unknown"].append(panel["id"])
            if not result["panels"]:
                result["unavailable"] = "Grafana unavailable. Use Tasks and Build sources."
                break
            continue
        if not rows:
            result["unknown"].append(panel["id"])
        result["panels"][panel["id"]] = {"title": panel["title"], "samples": rows}
    return result


def handle(msg):
    method = msg.get("method")
    if method == "initialize":
        return {"protocolVersion": msg["params"]["protocolVersion"], "capabilities": {"tools": {}},
                "serverInfo": {"name": "atlas-grafana", "version": "1.0"}}
    if method == "tools/list":
        return {"tools": [TOOL]}
    if method == "ping":
        return {}
    if method == "tools/call" and msg["params"]["name"] == TOOL["name"]:
        data = summary(**msg["params"]["arguments"])
        return {"content": [{"type": "text", "text": json.dumps(data)}]}
    raise ValueError("unsupported method")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", choices=ROLES)
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--view", choices=sorted(VIEWS), help="Run the same tool directly from a development shell")
    options.add_argument("--config", choices=["codex", "claude"], help="Print session-only configuration")
    parser.add_argument("--minutes", type=int, choices=range(1,61), default=15)
    args = parser.parse_args()
    if args.config:
        command = {"command": sys.executable, "args": ["-I", "-B", str(Path(__file__).resolve()), args.role]}
        if args.config == "codex":
            print("mcp_servers.atlas_grafana={command=" + json.dumps(command["command"]) +
                  ",args=" + json.dumps(command["args"]) + ',enabled_tools=["atlas_signals"]}')
        else:
            print(json.dumps({"mcpServers": {"atlas_grafana": command}}))
        sys.exit()
    if args.view:
        print(json.dumps(summary(args.view, args.minutes)))
        sys.exit()
    for line in sys.stdin:
        reply = {"jsonrpc": "2.0", "id": None}
        try:
            msg = json.loads(line)
            if "id" not in msg:
                continue
            reply["id"] = msg["id"]
            reply["result"] = handle(msg)
        except (ValueError, TypeError, KeyError):
            reply["error"] = {"code": -32602, "message": "Unsupported request"}
        print(json.dumps(reply), flush=True)
