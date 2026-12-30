"""Persistent development graph: refresh it from Tasks, Git, lessons and agent telemetry."""
import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import sys
import urllib.error
import urllib.request
from urllib.parse import urlsplit

from atlas_status import ROOT, TASK_ID, git
import client_limits
import dev_graph
import local_sessions

HOME = Path(os.getenv("ATLAS_DEV_HOME") or Path.home() / ".atlas-dev")
OTLP = f"http://127.0.0.1:{os.getenv('ATLAS_DEV_OTLP') or 4318}"
BOLT = f"bolt://127.0.0.1:{os.getenv('ATLAS_DEV_BOLT') or 17687}"
PIN = re.compile(r"T-[1-9][0-9]*@[1-9][0-9]*")
SESSION = re.compile(r"[A-Za-z0-9_-]{1,200}")
SESSION_KEYS = {"claude": "CLAUDE_CODE_SESSION_ID", "codex": "CODEX_THREAD_ID"}


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def atlas(path):
    url = os.getenv("ATLAS_URL", "http://127.0.0.1:18081").rstrip("/")
    if urlsplit(url).scheme != "http" or urlsplit(url).hostname not in ("localhost", "127.0.0.1", "::1"):
        raise ValueError("Use a local Atlas URL")
    with urllib.request.urlopen(url + path, timeout=8) as response:
        return json.load(response)


def tasks():
    return atlas("/api/work")


def chats():
    """Saved runs from the chat helper that name their client session."""
    found, number, missing = [], 0, 0
    while missing < 20:  # A failed write can skip a number.
        number += 1
        try:
            run = atlas(f"/api/runs?id=RUN-{number}")["run"]
            missing = 0
        except urllib.error.HTTPError:
            missing += 1
            continue
        except (OSError, ValueError, KeyError):
            break  # Tasks is down. Chats stay unknown.
        if run["recorder"] == "helper" and SESSION.fullmatch(run["sessionRef"]):
            found.append(run)
    return found


# Telemetry from agents that Atlas starts.

def collecting():
    try:
        with socket.create_connection((urlsplit(OTLP).hostname, urlsplit(OTLP).port), timeout=0.3):
            return True
    except OSError:
        return False


def telemetry(client, role, work=""):
    """Settings for one client process: environment and extra Codex arguments."""
    if not re.fullmatch(r"atlas_[a-z_]+", role) or work and not PIN.fullmatch(work):
        raise ValueError("Expected a role and a pinned task such as T-1@2")
    env = {"OTEL_RESOURCE_ATTRIBUTES": f"atlas.role={role}" + (f",atlas.work={work}" if work else "")}
    if client == "claude":
        env.update(CLAUDE_CODE_ENABLE_TELEMETRY="1", OTEL_LOGS_EXPORTER="otlp", OTEL_METRICS_EXPORTER="none",
                   OTEL_TRACES_EXPORTER="none", OTEL_EXPORTER_OTLP_PROTOCOL="http/json",
                   OTEL_EXPORTER_OTLP_ENDPOINT=OTLP, OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=OTLP + "/v1/logs",
                   OTEL_LOG_USER_PROMPTS="0", OTEL_LOG_ASSISTANT_RESPONSES="0", OTEL_LOG_TOOL_DETAILS="0",
                   OTEL_LOG_TOOL_CONTENT="0", OTEL_LOG_RAW_API_BODIES="0")
        return env, []
    exporter = '{otlp-http={endpoint=%s,protocol="json"}}' % json.dumps(OTLP + "/v1/logs")
    return env, ["-c", "otel.exporter=" + exporter, "-c", "otel.log_user_prompt=false"]


def optional(client, role, work=""):
    """Telemetry for an evidence review when the collector runs. Reviews never depend on it."""
    return telemetry(client, "atlas_" + role, work) if collecting() else ({}, [])


def record(kind, **fields):
    """Note a declared task or a graph query for the current client session."""
    found = [(c, os.environ[k]) for c, k in SESSION_KEYS.items() if SESSION.fullmatch(os.getenv(k, ""))]
    if len(found) != 1:
        return False  # One client started inside the other. Do not guess which is asking.
    (client, session), = found
    try:
        HOME.mkdir(exist_ok=True)
        with (HOME / "activity.jsonl").open("a") as out:
            out.write(json.dumps(dict(at=now(), client=client, session=session, kind=kind, **fields)) + "\n")
    except OSError:
        return False  # A read-only sandbox can still query.
    return True


def collected():
    # Keep the original desktop files readable even when the collector is offline.
    import subprocess
    from dev_runtime import K, STATE, NS
    if HOME != Path.home() / ".atlas-dev" or not (STATE / "local.atlas.dev.collector.plist").exists():
        return
    try:
        events = subprocess.check_output([*K, "-n", NS, "exec", "deployment/collector", "--",
            "sh", "-c", "cat /telemetry/agents*.jsonl"], timeout=5, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        return
    for line in events.splitlines():
        try:
            yield json.loads(line)
        except ValueError:
            continue


def lines(pattern):
    if pattern == "telemetry/agents*.jsonl":
        yield from collected()
    for path in sorted(HOME.glob(pattern)):
        for line in path.read_text().splitlines():
            try:
                yield json.loads(line)
            except ValueError:
                continue  # A crash can leave one partial line.


def attributes(rows):
    return {a["key"]: next(iter(a["value"].values()), None) for a in rows or []}


def number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0


def sessions():
    """One row per client session. Keep only the fields named here."""
    found, seen = {}, set()

    def row(client, sid):
        return found.setdefault(f"{client}/{sid}", dict(
            client=client, role=None, model=None, effort=None, startedAt=None, endedAt=None,
            requests=0, inputTokens=0, cachedTokens=0, outputTokens=0, costUsd=None,
            toolCalls=0, toolFailures=0, errors=0, graphQueries=0, work=set(), paths=set(), reported=False))

    def span(entry, end, milliseconds=0):
        start = (datetime.fromisoformat(end) - timedelta(milliseconds=milliseconds)).isoformat()
        entry["startedAt"] = min(filter(None, (entry["startedAt"], start)))
        entry["endedAt"] = max(filter(None, (entry["endedAt"], datetime.fromisoformat(end).isoformat())))

    for batch in lines("telemetry/agents*.jsonl"):
        for group in batch.get("resourceLogs", []):
            source = attributes(group["resource"].get("attributes"))
            for scope in group["scopeLogs"]:
                for log in scope["logRecords"]:
                    record = json.dumps(log, sort_keys=True)
                    if record in seen:  # An exporter that retries can deliver a batch twice.
                        continue
                    seen.add(record)
                    a = attributes(log.get("attributes"))
                    client = "claude" if "session.id" in a else "codex"
                    sid, event = a.get("session.id") or a.get("conversation.id"), a.get("event.name")
                    if not sid or not SESSION.fullmatch(sid) or not a.get("event.timestamp"):
                        continue
                    entry = row(client, sid)
                    entry.update(role=source.get("atlas.role"), reported=True)
                    if PIN.fullmatch(source.get("atlas.work") or ""):
                        entry["work"].add(source["atlas.work"])
                    span(entry, a["event.timestamp"], number(a.get("duration_ms")))
                    entry["model"] = a.get("model") or entry["model"]
                    entry["effort"] = a.get("effort") or a.get("reasoning_effort") or entry["effort"]
                    if event == "api_request":
                        if a.get("retry_count") is not None:
                            entry["retries"] = entry.get("retries", 0) + max(0, int(number(a["retry_count"])))
                        cached = number(a.get("cache_read_tokens"))
                        entry["requests"] += 1
                        entry["inputTokens"] += int(number(a.get("input_tokens")) + cached + number(a.get("cache_creation_tokens")))
                        entry["cachedTokens"] += int(cached)
                        entry["outputTokens"] += int(number(a.get("output_tokens")))
                        if a.get("cost_usd") is not None:
                            entry["costUsd"] = round((entry["costUsd"] or 0) + number(a["cost_usd"]), 6)
                    elif event == "codex.sse_event" and number(a.get("output_token_count")):
                        # Connection warm-up reports a response with no output. The CLI excludes it from usage.
                        entry["requests"] += 1
                        entry["inputTokens"] += int(number(a.get("input_token_count")))
                        entry["cachedTokens"] += int(number(a.get("cached_token_count")))
                        entry["outputTokens"] += int(number(a.get("output_token_count")))
                    elif event in ("tool_result", "codex.tool_result"):
                        entry["toolCalls"] += 1
                        entry["toolFailures"] += str(a.get("success")).lower() == "false"
                    elif event == "api_error":
                        entry["errors"] += 1
    if HOME == Path.home() / ".atlas-dev":  # A disposable home must not read real sessions.
        runs = chats()
        for name, counts in local_sessions.load(ROOT, HOME / "sessions.json", {run["sessionRef"] for run in runs}).items():
            if name not in found:  # Telemetry also has the cost, so it wins.
                row(*name.split("/", 1)).update(counts, reported=True)
        for run in runs:
            entry = found.get(f"{run['client']}/{run['sessionRef']}")
            if entry:
                entry["role"] = entry["role"] or run["agent"] or None
                entry["work"].update(f"{item['id']}@{item['version']}" for item in run["workedOn"])
    for note in lines("activity.jsonl"):
        entry = row(note["client"], note["session"])
        span(entry, note["at"])
        if note["kind"] == "work":
            entry["work"].add(note["work"])
            entry["role"] = entry["role"] or note.get("role")
        elif note["kind"] == "query":
            entry["graphQueries"] += 1
            entry["paths"].add(note["path"])
    for entry in found.values():
        if not entry.pop("reported"):
            entry.update(requests=None, inputTokens=None, cachedTokens=None, outputTokens=None,
                         toolCalls=None, toolFailures=None, errors=None)
        entry["seconds"] = round((datetime.fromisoformat(entry["endedAt"])
                                  - datetime.fromisoformat(entry["startedAt"])).total_seconds(), 1)
    return found


# Sources for the whole repository. Git and Tasks stay authoritative.

def commits():
    changes, files = {}, {}
    log = git(ROOT, "-c", "core.quotepath=false", "log", "--branches", "--name-only", "--format=%x01%H%x1f%s")
    for block in log.split("\x01")[1:]:
        head, *names = block.splitlines()
        sha, _, subject = head.partition("\x1f")
        changes[sha] = sorted(set(TASK_ID.findall(subject)))
        files[sha] = [n for n in names if n]
    return changes, files


def lessons():
    """Only lessons committed to local main count as reviewed."""
    found = {}
    for path in git(ROOT, "ls-tree", "-r", "--name-only", "main", ".ai/lessons/").splitlines():
        if path.endswith(".md"):
            history = git(ROOT, "log", "main", "--format=%H", "--", path).splitlines()
            found[Path(path).stem] = dict(path=path, text=git(ROOT, "show", "main:" + path).strip(),
                                          commit=history[0], revisions=len(history))
    return found


def evidence(work):
    changes, files = commits()
    runs = [r for p in sorted((ROOT / ".ai/evaluations").glob("runs-*.json")) for r in json.loads(p.read_text())]
    nodes, links, _ = dev_graph.sources(None, changes, work, runs)

    def node(kind, name, **fields):
        nodes.setdefault(f"{kind}:{name}", dict(id=f"{kind}:{name}", name=name, **fields))
        return f"{kind}:{name}"

    versions = {(a["item"]["id"], a["item"]["version"]) for a in work["activity"]}

    def pin(source, rel, task, version):
        if (task, version) in versions and "Task:" + task in nodes:
            revision = node("Revision", f"{task}@{version}", version=version)
            links.update({(source, rel, revision), (revision, "REVISION_OF", "Task:" + task)})

    for sha, names in files.items():
        for name in names:
            links.add(("Commit:" + sha, "CHANGED", node("File", name)))
    for task in work["tasks"]:
        nodes["Task:" + task["id"]]["title"] = task["title"]
    for item in work["objectives"]:
        key = node("Objective", item["id"], title=item["title"], version=item["version"], status=item["status"])
        for link in item["links"]:
            pin(key, "INCLUDES", link["taskId"], link["version"])
    for name, lesson in lessons().items():
        key = node("Lesson", name, **lesson)
        for task in set(TASK_ID.findall(name + " " + lesson["text"])):
            if "Task:" + task in nodes:
                links.add((key, "LEARNED_FROM", "Task:" + task))
        for path in re.findall(r"[\w./-]+\.\w+", lesson["text"]):
            target = "File:" + os.path.normpath(os.path.join(".ai/lessons", path) if path.startswith("..") else path)
            if target in nodes:
                links.add((key, "ABOUT", target))
    for name, row in sessions().items():
        pins, paths = row.pop("work"), row.pop("paths")
        key = node("Session", name, **row)
        for value in pins:
            item, _, version = value.partition("@")
            if "Objective:" + item in nodes:
                links.add((key, "WORKED_ON", "Objective:" + item))
            pin(key, "WORKED_ON", item, int(version))
        for path in paths:
            if "File:" + path in nodes:
                links.add((key, "QUERIED", "File:" + path))
    for client, reading in client_limits.load(HOME / "limits.json").items():
        for order, row in enumerate(reading["windows"]):
            node("Limit", f"{client}/{row['name']}", client=client, window=row["name"], order=order,
                 usedPercent=row["usedPercent"], resetsAt=row["resetsAt"], readAt=reading["readAt"])
    return nodes, links, []


def digest(nodes, links):
    return hashlib.sha256(json.dumps([nodes, sorted(links)], sort_keys=True).encode()).hexdigest()


class Graph:
    """The small query interface dev_graph uses, over one session or transaction."""

    def __init__(self, runner):
        self.runner = runner

    def query(self, text, params=None):
        return [r.data() for r in self.runner.run(text, params or {})]


def refresh(session, work):
    """Replace the projection in one transaction, only when a source changed."""
    home = git(ROOT, "rev-parse", "--path-format=absolute", "--git-common-dir")
    state = Graph(session).query("MATCH (s:Dev:Sync) RETURN s.digest AS digest, s.repository AS repository")
    if state and state[0]["repository"] not in (None, home):
        raise PermissionError("This graph belongs to another repository. Set ATLAS_DEV_BOLT to use a different one")
    nodes, links, gaps = evidence(work)
    current = digest(nodes, links)
    if state != [dict(digest=current, repository=home)]:
        session.run("CREATE INDEX ON :Dev(id)").consume()

        def replace(tx):
            tx.run("MATCH (n:Dev) DETACH DELETE n").consume()
            dev_graph.project(Graph(tx), (nodes, links, gaps))
            tx.run("CREATE (:Dev:Sync {id:'Sync:last', digest:$digest, at:$at, repository:$home})",
                   digest=current, at=now(), home=home).consume()
        session.execute_write(replace)
    else:
        session.run("MATCH (s:Dev:Sync) SET s.at=$at", at=now()).consume()
    return current


def use(read):
    """Refresh from the sources, then read. Fall back to the stored graph with its age."""
    from neo4j import GraphDatabase
    with GraphDatabase.driver(BOLT, auth=None, connection_timeout=3) as driver, driver.session() as session:
        gaps = []
        try:
            refresh(session, tasks())
        except PermissionError:
            raise
        except (OSError, ValueError, KeyError) as error:
            state = Graph(session).query("MATCH (s:Dev:Sync) RETURN s.at AS at")
            if not state:
                raise RuntimeError("Development graph is empty and Tasks is unavailable") from error
            gaps.append(f"Sources unavailable ({type(error).__name__}). Graph last refreshed {state[0]['at']}")
        return read(Graph(session)), gaps


def recall(db, topic):
    """Lessons about a file, the tasks that changed it, or a topic."""
    if db.query("MATCH (f:File {name:$n}) RETURN f.name", {"n": topic}):
        return db.query("""
            MATCH (f:File {name:$n})
            OPTIONAL MATCH (f)<-[:ABOUT]-(a:Lesson)
            OPTIONAL MATCH (f)<-[:CHANGED]-(:Commit)-[:MENTIONS]->(:Task)<-[:LEARNED_FROM]-(b:Lesson)
            WITH collect(DISTINCT a) + collect(DISTINCT b) AS found UNWIND found AS l
            RETURN DISTINCT l.name AS lesson, l.path AS path, l.commit AS commit, l.revisions AS revisions, l.text AS text
            ORDER BY lesson""", {"n": topic})
    words = re.findall(r"[a-z0-9-]{3,}", topic.lower())
    rows = db.query("MATCH (l:Lesson) RETURN l.name AS lesson, l.path AS path, l.commit AS commit, "
                    "l.revisions AS revisions, l.text AS text ORDER BY lesson")
    ranked = [(sum(w in (r["lesson"] + " " + r["text"]).lower() for w in words), r) for r in rows]
    return [r for score, r in sorted(ranked, key=lambda x: -x[0]) if score]


def report():
    """Recorded sessions, newest first. Read from the files, so the graph can be off."""
    rows = sorted(sessions().items(), key=lambda item: item[1]["startedAt"], reverse=True)[:100]
    fields = ("role", "model", "effort", "work", "seconds", "requests", "inputTokens", "cachedTokens", "outputTokens",
              "costUsd", "toolCalls", "toolFailures", "errors", "graphQueries")
    return [dict(session=name, **{f: sorted(row[f]) if f == "work" else row[f] for f in fields}) for name, row in rows]


def pinned(task):
    version = next((t["version"] for t in tasks()["tasks"] if t["id"] == task), None)
    if not version:
        raise ValueError(f"Unknown task {task}")
    return f"{task}@{version}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("refresh", help="update the graph and show its counts")
    sub.add_parser("sessions", help="show recorded agent sessions")
    sub.add_parser("limits", help="read the Claude and Codex account limits now")
    sub.add_parser("recall", help="find reviewed lessons").add_argument("topic", help="a file path or words")
    work = sub.add_parser("work", help="link this client session to a task")
    work.add_argument("task")
    work.add_argument("--role", default="atlas_orchestrator")
    agent = sub.add_parser("agent", help="start a client with telemetry linked to a task")
    agent.add_argument("client", choices=("claude", "codex"))
    agent.add_argument("task")
    agent.add_argument("--role", default="atlas_orchestrator")
    argv, rest = sys.argv[1:], []  # Everything after -- belongs to the client.
    if "--" in argv:
        split = argv.index("--")
        argv, rest = argv[:split], argv[split + 1:]
    args = parser.parse_args(argv)
    try:
        if args.command == "work":
            pin = pinned(args.task)
            if not record("work", work=pin, role=args.role):
                raise ValueError("No client session ID in this shell")
            print(f"Linked this session to {pin}")
            return
        if args.command == "agent":
            if collecting():
                env, extra = telemetry(args.client, args.role, pinned(args.task))
            else:
                print("Collector offline. Starting without Atlas telemetry.", file=sys.stderr)
                env, extra = {}, []
            inherited = {k: v for k, v in os.environ.items() if k not in SESSION_KEYS.values()}
            if rest[:1] == ["exec"]:  # Codex ignores these options before the subcommand.
                extra, rest = ["exec", *extra], rest[1:]
            return os.execvpe(args.client, [args.client, *extra, *rest], {**inherited, **env})
        if args.command == "sessions":
            print(json.dumps(dict(result=report(), gaps=[]), indent=2))
            return
        if args.command == "limits":
            path = HOME / "limits.json"
            gaps = client_limits.capture(path)
            try:
                gaps += use(lambda db: None)[1]
            except Exception as error:
                gaps.append(f"Development graph not refreshed: {type(error).__name__}")
            print(json.dumps(dict(result=client_limits.load(path), gaps=gaps), indent=2))
            return
        read = {"refresh": lambda db: dict(
                    nodes={r["kind"]: r["n"] for r in db.query(
                        "MATCH (n:Dev) UNWIND labels(n) AS kind WITH kind, count(*) AS n WHERE kind <> 'Dev' "
                        "RETURN kind, n ORDER BY kind")},
                    links=db.query("MATCH (:Dev)-[r]->(:Dev) RETURN count(r) AS n")[0]["n"],
                    **db.query("MATCH (s:Dev:Sync) RETURN s.digest AS digest, s.at AS at")[0]),
                "recall": lambda db: recall(db, args.topic)}[args.command]
        result, gaps = use(read)
        if args.command == "refresh" and os.getenv("ATLAS_OBSERVE") == "1":
            import build_signals
            try:
                result["trace"] = build_signals.snapshot(result["nodes"])
            except Exception as exc:
                gaps.append("Optional Build signals unavailable: " + type(exc).__name__)
        if args.command == "recall":
            record("query", path=args.topic[:200])
    except Exception as error:
        if type(error).__module__.split(".")[0] not in ("neo4j", "builtins", "urllib", "subprocess"):
            raise
        sys.exit(f"Development graph: {type(error).__name__}: {error}")
    print(json.dumps(dict(result=result, gaps=gaps), indent=2))


if __name__ == "__main__":
    main()
