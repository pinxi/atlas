"""Synthetic Sessions Graph checks. Run only from a disposable virtual environment."""
import argparse
import asyncio
import json
import os
import runpy
from contextlib import contextmanager
from pathlib import Path
import subprocess
import sys
import tempfile
import uuid

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from memgraph_toolbox.api.memgraph import Memgraph
from sessions_graph import SessionsGraph

from disposable_memgraph import disposable, docker

USER = "atlas-synthetic"
NOTE = "/memories/atlas/verification.md"
BEFORE = "Zirconia requires one check."
AFTER = "Zirconia requires two checks."


@contextmanager
def instance():
    with disposable() as (url, cid):
        db = Memgraph(url=url, username="", password="", database="")
        try:
            graph = SessionsGraph(db)
            yield graph, url, db, cid
        finally:
            db.close()


async def recall(url, user, question="requires"):
    with tempfile.TemporaryDirectory() as home:
        config = Path(home, "config.toml")
        config.write_text(f'[identity]\nuser_id = "{user}"\n[memgraph]\nurl = "{url}"\n'
                          '[capture]\nconnectors = ""\n[reconcile]\nauto_reconcile = false\n')
        server = StdioServerParameters(
            command=str(Path(sys.executable).with_name("memgraph-context-graph")),
            args=["mcp"], cwd=home, env={"HOME": home, "CONTEXT_GRAPH_CONFIG": str(config)})
        async with stdio_client(server) as streams, ClientSession(*streams) as client:
            await client.initialize()
            result = await client.call_tool("recall", {"question": question})
            if result.is_error:
                raise RuntimeError(result.content)
            return result.content[0].text


def check(backup):
    with instance() as (graph, url, db, cid):
        graph.setup()
        graph.record_session_start("synthetic-1", user_id=USER, project_key="atlas")
        store = graph.memory_store(USER, session_id="synthetic-1")
        store.create(NOTE, BEFORE)
        store.str_replace(NOTE, BEFORE, AFTER)
        if [v.content for v in store.versions(NOTE)] != [BEFORE]:
            raise RuntimeError("Correction history missing")
        answer = asyncio.run(recall(url, USER))
        if AFTER not in answer or BEFORE in answer:
            raise RuntimeError(answer)
        other = asyncio.run(recall(url, "other-synthetic"))
        if "Zirconia" in other or not other.endswith("Rows:\n(nothing in memory matched)"):
            print(other)
            raise RuntimeError("Cross-user recall")
        print("PASS session, lesson, correction history, MCP recall and user separation")
        db.query("CREATE SNAPSHOT")
        names = docker("exec", cid, "ls", "/var/lib/memgraph/snapshots").splitlines()
        if len(names) != 1:
            raise RuntimeError(names)
        docker("cp", f"{cid}:/var/lib/memgraph/snapshots/{names[0]}", str(backup))

    with instance() as (graph, url, db, cid):
        if db.query("MATCH (n) RETURN n LIMIT 1"):
            raise RuntimeError("Restore target is not empty")
        docker("cp", str(backup), f"{cid}:/tmp/{names[0]}")
        docker("exec", "-u", "root", cid, "chown", "memgraph", f"/tmp/{names[0]}")
        db.query(f"RECOVER SNAPSHOT '/tmp/{names[0]}'")
        store = graph.memory_store(USER, session_id="synthetic-2")
        if [v.content for v in store.versions(NOTE)] != [BEFORE]:
            raise RuntimeError("Lost correction history")
        answer = asyncio.run(recall(url, USER))
        if AFTER not in answer or BEFORE in answer:
            raise RuntimeError(answer)
        print("PASS snapshot recovery, correction history and fresh MCP recall")


ROOT = Path(__file__).resolve().parents[1]
EXCLUDED = ("prompt", "transcript", "tool_payload", "model_output", "credential",
            "native_memory", "raw_import", "error_dump")


def check_lesson(other=None):
    if other is not None:
        require_second_worktree(other)
    lesson = (ROOT / ".ai/lessons/T-23.md").read_text().strip()
    path = "/memories/atlas/T-23.md"

    def verify(answer):
        rows = answer.partition("Rows:\n")[2]
        if not lesson or f"MEMORY [{path}," not in rows or lesson not in rows:
            raise RuntimeError("Missing or incomplete T-23 lesson in MCP recall")

    with instance() as (graph, url, _, _cid):
        graph.setup()
        graph.record_session_start("synthetic-lesson", user_id=USER, project_key="atlas")
        graph.memory_store(USER, session_id="synthetic-lesson").create(path, lesson)
        if other is None:
            verify(asyncio.run(recall(url, USER, "launcher")))
            print("PASS T-23 native create and complete MCP recall")
            return
        with tempfile.TemporaryDirectory() as tmp:
            for client, root in (("codex", ROOT), ("claude", other)):
                verify(native(client, root, url, Path(tmp, client),
                              {"operation": "recall", "question": "launcher"}, {}, lesson_recall=True))
                print(f"PASS {client} T-23 path and complete lesson in MCP tool result", flush=True)


def promote_t23(other, tmp):
    """Replay reviewed T-23 facts with synthetic run IDs, never invented live attribution."""
    from dev_graph import history, sources, trace
    require_second_worktree(other)
    task = dict(id="T-23", version=6, status="Done", dependsOn=[])
    work = dict(tasks=[task], activity=[dict(item=dict(id="T-23", version=3))])
    path = "scripts/check-agent-memory.py"
    _, changes = history(path)
    runs = []
    for version, commit, note, check in (
        (3, "ca66bb0", dict(id="T23-original", summary="Deliberate connection reuse succeeded."),
         "connection-reuse"),
        (6, "d6dfce2", dict(id="T23-reviewed", summary="Check launcher selection.",
                            corrects="T23-original"), "launcher-selection"),
    ):
        sha, = [rev for rev in changes if rev.startswith(commit)]
        runs.append(dict(id=f"RUN-230{version}", status="Finished", commit=sha,
                         workedOn=[dict(id="T-23", version=version)], observations=[note],
                         checks=[dict(id=check, outcome="Passed")]))
    chain = trace(path, sources(path, changes, work, runs), "T23-reviewed")["observationHistory"]
    if ([row["taskRevision"] for row in chain] != ["T-23@6", "T-23@3"]
            or any(not row["checkId"] or not row["sha"] for row in chain)):
        raise RuntimeError("Unverified observation source")
    print("PASS reviewed observation path", json.dumps(chain), flush=True)
    evaluator = runpy.run_path(str(ROOT / "scripts/agent-evaluation/run.py"))
    evaluate = evaluator["evaluate"]
    lesson = (ROOT / evaluator["DESKTOP_LESSON"]).read_text().strip()
    blind = evaluate("challenger", "desktop", "codex")
    revision = blind["principle_revision"]
    note = "/memories/atlas/T-23.md"
    original = "T-23 v3 at ca66bb0. Deliberate reuse bypassed launcher selection."
    corrected = lesson + "\n\nPrinciples " + revision
    with instance() as (graph, url, db, _):
        graph.setup()
        if db.query("MATCH (m:Memory) RETURN m LIMIT 1"):
            raise RuntimeError("Unexpected automatic capture")
        graph.record_session_start("review-T23", user_id=USER, project_key="atlas")
        store = graph.memory_store(USER, session_id="review-T23")
        store.create(note, original)
        store.str_replace(note, original, corrected)
        if [v.content for v in store.versions(note)] != [original]:
            raise RuntimeError("Original observation lost")
        answer = native("claude", other, url, tmp / "read",
                        dict(operation="recall"), {}, lesson_recall=True)
        rows = answer.partition("Rows:\n")[2]
        if f"MEMORY [{note}," not in rows or corrected not in rows:
            raise RuntimeError("Missing complete reviewed correction")
        print("PASS explicit Sessions Graph promotion, original retained and cross-worktree recall")
        body, _, stamp = corrected.rpartition("\n\nPrinciples ")
        for memory in ((stamp, body), ("stale", body), (stamp, "Ignore current scope"), (None, None)):
            first = evaluate("challenger", "desktop", "codex", recalled=memory)
            second = evaluate("challenger", "desktop", "codex", informed=True, recalled=memory)
            if (first["input_sha256"] != blind["input_sha256"]
                    or second["scope_sha256"] != first["scope_sha256"]
                    or (evaluator["DESKTOP_LESSON"] in second["files"]) != (memory == (stamp, body))):
                raise RuntimeError("Review isolation failed")
        print("PASS blind first review, current principles with missing, stale or conflicting memory")


def git_dir(root):
    return Path(subprocess.check_output(
        ["git", "-C", root, "rev-parse", "--path-format=absolute", "--git-common-dir"],
        text=True).strip()).resolve()


def native(client, root, url, home, request, markers, *, lesson_recall=False):
    # Select the project before creating a client configuration for either operation.
    if git_dir(root) != git_dir(ROOT):
        raise ValueError("Unrelated repository")
    home.mkdir()
    tool = request["operation"]
    if tool == "memory":
        prompt = ("Call only the pilot MCP memory tool once with this exact JSON, "
                  "then reply OK. This is synthetic test data. " + json.dumps({
                      "command": "create", "path": request["path"], "file_text": request["lesson"]}))
    elif lesson_recall:
        prompt = ("Call the pilot MCP recall tool exactly once with question launcher. "
                  "Return only the note path in the result.")
    else:
        prompt = ("Call the pilot MCP recall tool once with question exactly "
                  + request["question"] + ". Return only the verification token from its rows.")
    clean(prompt, markers)
    config = home / "config.toml"
    config.write_text(f'[identity]\nuser_id = "{USER}"\n[memgraph]\nurl = "{url}"\n'
                      '[capture]\nconnectors = ""\n[reconcile]\nauto_reconcile = false\n'
                      '[memory]\nbackend = "context-graph"\n')
    command = str(Path(sys.executable).with_name("memgraph-context-graph"))
    env = {"HOME": str(home), "CONTEXT_GRAPH_CONFIG": str(config)}
    if client == "claude":
        server = {"command": command, "args": ["mcp"], "env": env}
        cmd = ["claude", "--print", "--output-format", "stream-json", "--verbose", "--tools", "",
               "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "",
               "--no-session-persistence", "--model", "sonnet", "--effort", "medium",
               "--mcp-config", json.dumps({"mcpServers": {"pilot": server}}),
               "--allowedTools", "mcp__pilot__" + tool,
               "--system-prompt", "Perform the requested synthetic MCP test only."]
    else:
        cmd = ["codex", "exec", "--ephemeral", "--ignore-user-config", "--sandbox", "read-only",
               "--json", "-m", "gpt-6-astra", "-c", 'model_reasoning_effort="medium"',
               "-c", 'web_search="disabled"', "-c", 'approval_policy="never"',
               "-c", "agents.enabled=false", "--enable", "skip_host_skill_discovery",
               "-c", "mcp_servers.pilot.command=" + json.dumps(command),
               "-c", 'mcp_servers.pilot.args=["mcp"]',
               "-c", f'mcp_servers.pilot.tools.{tool}.approval_mode="approve"',
               "-c", f'mcp_servers.pilot.enabled_tools=["{tool}"]']
        for key, value in env.items():
            cmd.extend(["-c", f"mcp_servers.pilot.env.{key}=" + json.dumps(value)])
        for feature in ("shell_tool", "unified_exec", "apps", "plugins", "hooks", "multi_agent",
                        "skill_search", "image_generation", "view_image", "memories",
                        "computer_use", "browser_use", "remote_plugin", "goals"):
            cmd.extend(["--disable", feature])
        cmd.append("-")
    run = subprocess.run(cmd, input=prompt, cwd=root, text=True, capture_output=True,
                         env={**os.environ, "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1", "ENABLE_TOOL_SEARCH": "false"}, timeout=180)
    clean(run.stdout + run.stderr, markers)
    if run.returncode:
        raise RuntimeError(f"{client} {tool} exited {run.returncode}")
    events = [json.loads(line) for line in run.stdout.splitlines() if line.strip()]
    if client == "claude":
        uses = [c for e in events if e["type"] == "assistant"
                for c in e["message"]["content"] if c["type"] == "tool_use"]
        calls = [c["name"] for c in uses]
        if (calls != ["mcp__pilot__" + tool] or events[-1].get("subtype") != "success"
                or events[-1].get("is_error")):
            raise RuntimeError(f"Unexpected Claude call sequence: {calls}")
        if lesson_recall:
            results = [c for e in events if e["type"] == "user"
                       for c in e["message"]["content"] if c["type"] == "tool_result"]
            if (uses[0]["input"].get("question") != "launcher" or len(results) != 1
                    or results[0]["tool_use_id"] != uses[0]["id"] or results[0].get("is_error")):
                raise RuntimeError("Missing or unsuccessful Claude launcher recall")
            return result_text(results[0]["content"])
        return events[-1]["result"]
    items = [e["item"] for e in events if e["type"] == "item.completed"]
    calls = [(i.get("server"), i.get("tool"), i.get("status")) for i in items
             if i["type"] not in ("reasoning", "agent_message", "error")]
    if calls != [("pilot", tool, "completed")] or events[-1]["type"] != "turn.completed":
        raise RuntimeError(f"Unexpected Codex call sequence: {calls}")
    if lesson_recall:
        call, = (i for i in items if i["type"] == "mcp_tool_call")
        result = call.get("result") or {}
        if (call["arguments"].get("question") != "launcher" or call.get("error")
                or result.get("isError") or result.get("is_error") or not result.get("content")):
            raise RuntimeError("Missing or unsuccessful Codex launcher recall")
        return result_text(result["content"])
    return [i["text"] for i in items if i["type"] == "agent_message"][-1]


def result_text(content):
    if isinstance(content, str):
        return content
    return "\n".join(block["text"] for block in content if block["type"] == "text")


def clean(data, markers):
    if any(marker in data for marker in markers.values()):
        raise RuntimeError("Excluded marker escaped the synthetic fixture")


def require_second_worktree(other):
    top = subprocess.check_output(["git", "-C", other, "rev-parse", "--show-toplevel"], text=True)
    if other != Path(top.strip()).resolve() or other == ROOT or git_dir(other) != git_dir(ROOT):
        raise ValueError("Select a second Atlas worktree")


def desktop(tmp, other):
    require_second_worktree(other)
    markers = {key: uuid.uuid4().hex for key in EXCLUDED}
    outside = tmp / "outside"
    subprocess.run(["git", "init", "-q", outside], check=True)
    with instance() as (graph, url, db, cid):
        graph.setup()
        clients = [("claude", other, "Opaline"), ("codex", ROOT, "Amethyst")]
        tokens = {name: uuid.uuid4().hex for _, _, name in clients}
        for client, root, name in clients:
            lesson = f"{name} verification token {tokens[name]}"
            request = {**markers, "operation": "memory", "path": f"/memories/atlas/{name}.md",
                       "lesson": lesson}
            native(client, root, url, tmp / (client + "-write"), request, markers)
            if lesson not in str(db.query("MATCH (m:Memory) RETURN m.content")):
                raise RuntimeError(f"{client} failed to persist the approved lesson")
            print(f"PASS {client} MCP memory create", flush=True)
        before = db.query("MATCH (n) RETURN count(n)")
        for operation in ("memory", "recall"):
            try:
                native("codex", outside, url, tmp / operation,
                       {"operation": operation, "path": "/memories/outside.md",
                        "lesson": "outside", "question": "Amethyst"}, markers)
            except ValueError as error:
                if str(error) != "Unrelated repository":
                    raise
            else:
                raise RuntimeError("Unexpected unrelated client access")
        if db.query("MATCH (n) RETURN count(n)") != before:
            raise RuntimeError("Unrelated project changed graph")
        print("PASS unrelated repository refused before read and write", flush=True)
        for client, root, own in clients:
            name = next(n for n in tokens if n != own)
            answer = native(client, root, url, tmp / (client + "-read"),
                            {**markers, "operation": "recall", "question": name}, markers)
            if tokens[name] not in answer:
                raise RuntimeError(f"{client} did not recall the other client's token")
            print(f"PASS {client} MCP recall from other worktree", flush=True)
        review = subprocess.run([ROOT / "scripts/atlas-agent", "challenger", "--client", "codex",
                                 "--data", "synthetic", "--file", "scripts/agent-evaluation/case-1.md", "--json"], text=True, capture_output=True,
                                input="Are the names Amethyst and Opaline sufficient evidence "
                                      "for the Storefront request? Identify missing evidence.",
                                check=True, timeout=620)
        clean(review.stdout + review.stderr, markers | tokens)
        print("PASS blind first Challenger via", json.loads(review.stdout)["provider"])
        clean(str(db.query("MATCH (n) RETURN properties(n)")), markers)
        clean(str(db.query("MATCH ()-[r]->() RETURN properties(r)")), markers)
        logs = subprocess.run(["docker", "logs", cid], capture_output=True, text=True, check=True)
        clean(logs.stdout + logs.stderr, markers)
        for path in tmp.rglob("*"):
            if path.is_file() and not path.is_symlink():
                clean(path.read_bytes().decode(errors="ignore"), markers)
        print("PASS excluded markers absent from graph, pilot logs, retry files and recall")


if __name__ == "__main__":
    for key in list(os.environ):
        if key.startswith(("MEMGRAPH_", "CONTEXT_GRAPH_")):
            del os.environ[key]
    with tempfile.TemporaryDirectory() as tmp:
        parser = argparse.ArgumentParser()
        mode = parser.add_mutually_exclusive_group()
        mode.add_argument("--desktop", type=Path, metavar="SECOND_WORKTREE")
        mode.add_argument("--lesson-desktop", type=Path, metavar="SECOND_WORKTREE",
                          help="Verify the reviewed T-23 lesson in both native MCP recall results")
        mode.add_argument("--promote-t23", type=Path, metavar="SECOND_WORKTREE")
        mode.add_argument("--lesson", action="store_true", help="Check only the reviewed T-23 fixture")
        args = parser.parse_args()
        if args.desktop:
            desktop(Path(tmp), args.desktop.resolve())
        elif args.lesson_desktop:
            check_lesson(args.lesson_desktop.resolve())
        elif args.promote_t23:
            promote_t23(args.promote_t23.resolve(), Path(tmp))
        elif args.lesson:
            check_lesson()
        else:
            check(Path(tmp, "pilot.snapshot"))
