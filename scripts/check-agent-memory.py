"""Synthetic Sessions Graph checks. Run only from a disposable virtual environment."""
import argparse
import asyncio
import json
import os
from contextlib import contextmanager
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import uuid

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from memgraph_toolbox.api.memgraph import Memgraph
from sessions_graph import SessionsGraph

USER = "atlas-synthetic"
NOTE = "/memories/atlas/verification.md"
BEFORE = "Zirconia requires one check."
AFTER = "Zirconia requires two checks."


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


@contextmanager
def instance():
    # Only Docker's new container ID can select the target or be cleaned up.
    cid = docker("run", "-d", "--name", f"atlas_memory_{uuid.uuid4().hex}",
                 "-p", "127.0.0.1::7687", "memgraph/memgraph:3.15.0",
                 "--telemetry-enabled=false")
    try:
        host, port = docker("port", cid, "7687/tcp").split(":")
        if host != "127.0.0.1":
            raise RuntimeError("Unexpected Docker binding")
        for _ in range(100):
            try:
                with socket.create_connection((host, int(port)), timeout=1) as conn:
                    conn.sendall(bytes.fromhex("6060b01700000004000000000000000000000000"))
                    if conn.recv(4) == bytes.fromhex("00000004"):
                        break
            except OSError:
                pass
            time.sleep(0.2)
        else:
            raise RuntimeError("No Bolt handshake")
        url = f"bolt://{host}:{port}"
        db = Memgraph(url=url, username="", password="", database="")
        try:
            graph = SessionsGraph(db)
            yield graph, url, db, cid
        finally:
            db.close()
    finally:
        docker("rm", "-fv", cid)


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


def check_lesson():
    lesson = (ROOT / ".ai/lessons/T-23.md").read_text().strip()
    path = "/memories/atlas/T-23.md"
    with instance() as (graph, url, _, _cid):
        graph.setup()
        graph.record_session_start("synthetic-lesson", user_id=USER, project_key="atlas")
        graph.memory_store(USER, session_id="synthetic-lesson").create(path, lesson)
        rows = asyncio.run(recall(url, USER, "launcher")).partition("Rows:\n")[2]
        if not lesson or f"MEMORY [{path}," not in rows or lesson not in rows:
            raise RuntimeError("Missing or incomplete T-23 lesson in MCP recall")
        print("PASS T-23 native create and complete MCP recall")


def git_dir(root):
    return Path(subprocess.check_output(
        ["git", "-C", root, "rev-parse", "--path-format=absolute", "--git-common-dir"],
        text=True).strip()).resolve()


def native(client, root, url, home, request, markers):
    # Select the project before creating a client configuration for either operation.
    if git_dir(root) != git_dir(ROOT):
        raise ValueError("Unrelated repository")
    home.mkdir()
    tool = request["operation"]
    if tool == "memory":
        prompt = ("Call only the pilot MCP memory tool once with this exact JSON, "
                  "then reply OK. This is synthetic test data. " + json.dumps({
                      "command": "create", "path": request["path"], "file_text": request["lesson"]}))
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
        calls = [c["name"] for e in events if e["type"] == "assistant"
                 for c in e["message"]["content"] if c["type"] == "tool_use"]
        if (calls != ["mcp__pilot__" + tool] or events[-1].get("subtype") != "success"
                or events[-1].get("is_error")):
            raise RuntimeError(f"Unexpected Claude call sequence: {calls}")
        return events[-1]["result"]
    items = [e["item"] for e in events if e["type"] == "item.completed"]
    calls = [(i.get("server"), i.get("tool"), i.get("status")) for i in items
             if i["type"] not in ("reasoning", "agent_message", "error")]
    if calls != [("pilot", tool, "completed")] or events[-1]["type"] != "turn.completed":
        raise RuntimeError(f"Unexpected Codex call sequence: {calls}")
    return [i["text"] for i in items if i["type"] == "agent_message"][-1]


def clean(data, markers):
    if any(marker in data for marker in markers.values()):
        raise RuntimeError("Excluded marker escaped the synthetic fixture")


def desktop(tmp, other):
    top = subprocess.check_output(["git", "-C", other, "rev-parse", "--show-toplevel"], text=True)
    if other != Path(top.strip()).resolve() or other == ROOT or git_dir(other) != git_dir(ROOT):
        raise ValueError("Select a second Atlas worktree")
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
        mode.add_argument("--lesson", action="store_true", help="Check only the reviewed T-23 fixture")
        args = parser.parse_args()
        if args.desktop:
            desktop(Path(tmp), args.desktop.resolve())
        elif args.lesson:
            check_lesson()
        else:
            check(Path(tmp, "pilot.snapshot"))
