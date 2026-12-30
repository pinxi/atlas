"""Read only. Compare the same historical window through a staged or live Grafana."""
import argparse
import json
import time
from urllib.parse import urlencode
from urllib.request import urlopen


def check(port, task, end):
    def get(path, **params):
        url = f"http://127.0.0.1:{port}/api/" + path + "?" + urlencode(params)
        with urlopen(url, timeout=20) as r:
            return json.load(r)
    proxy = "datasources/proxy/uid/"
    dashboards = sorted(row["uid"] for row in get("search"))
    assert {"atlas-agents", "atlas-graph", "atlas-health", "atlas-verification"} <= set(dashboards)
    for uid in dashboards:
        assert get("dashboards/uid/" + uid)["dashboard"]["panels"]
    start = end - 3600
    rows = get(proxy+"loki/loki/api/v1/query_range", query='{service_name="atlas-build"} | atlas_work="'+task+'"',
               start=start, end=end)["data"]["result"]
    traces = sorted({r["stream"]["trace_id"] for r in rows if r["values"][0][1] == "atlas.verify"})
    assert traces, "No verification logs for " + task
    for trace_id in traces:
        trace = get(proxy+"tempo/api/traces/" + trace_id)
        assert "atlas.verify" in json.dumps(trace), "Verification span missing"
    samples = get(proxy+"prometheus/api/v1/query_range", query="atlas_build_verify_checks",
                  start=start, end=end, step=30)["data"]["result"]
    assert samples, "No verification metrics"
    profile = get(proxy+"pyroscope/pyroscope/render", query='process_cpu:cpu:nanoseconds:cpu:nanoseconds{service_name="atlas-api"}',
                  **{"from": start, "until": end, "format": "json"})
    ticks = profile["flamebearer"]["numTicks"]
    assert ticks > 0, "No desktop CPU samples"
    return dict(end=end, dashboards=dashboards, task=task, traces=traces, ticks=ticks,
                samples=sum(len(s["values"]) for s in samples))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("task")
    p.add_argument("--port", type=int, default=13000)
    p.add_argument("--end", type=int, default=int(time.time()))
    args = p.parse_args()
    print(json.dumps(check(args.port, args.task, args.end)))
