"""Synthetic Sessions Graph checks. Run only from a disposable virtual environment."""
import asyncio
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
            graph.setup()
            yield graph, url, db
        finally:
            db.close()
    finally:
        docker("rm", "-fv", cid)


async def recall(url, user):
    with tempfile.TemporaryDirectory() as home:
        config = Path(home, "config.toml")
        config.write_text(f'[identity]\nuser_id = "{user}"\n[memgraph]\nurl = "{url}"\n'
                          '[capture]\nconnectors = ""\n[reconcile]\nauto_reconcile = false\n')
        server = StdioServerParameters(
            command=str(Path(sys.executable).with_name("memgraph-context-graph")),
            args=["mcp"], cwd=home, env={"HOME": home, "CONTEXT_GRAPH_CONFIG": str(config)})
        async with stdio_client(server) as streams, ClientSession(*streams) as client:
            await client.initialize()
            result = await client.call_tool("recall", {"question": "requires"})
            if result.is_error:
                raise RuntimeError(result.content)
            return result.content[0].text


def check():
    with instance() as (graph, url, db):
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


if __name__ == "__main__":
    for key in list(os.environ):
        if key.startswith(("MEMGRAPH_", "CONTEXT_GRAPH_")):
            del os.environ[key]
    check()
