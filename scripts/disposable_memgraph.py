"""One empty local instance per diagnostic. Never use the development graph."""
from contextlib import contextmanager
import socket
import subprocess
import time
import uuid


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


@contextmanager
def disposable():
    # Only Docker's new container ID can select the target or be cleaned up.
    cid = docker("run", "-d", "--name", f"atlas_pilot_{uuid.uuid4().hex}",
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
        yield url, cid
    finally:
        docker("rm", "-fv", cid)
