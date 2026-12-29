"""One empty local instance per diagnostic. Never use the development graph."""
from contextlib import contextmanager
import signal
import socket
import subprocess
import time
import uuid


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


@contextmanager
def cleanup_on_exit(cleanup):
    """Unwind nested disposable runs on interruption, protecting each teardown."""
    def interrupt(*_):
        raise KeyboardInterrupt

    previous = {sig: signal.getsignal(sig) for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)}
    try:
        for sig in previous:
            signal.signal(sig, interrupt)
        yield
    finally:
        for sig in previous:
            signal.signal(sig, signal.SIG_IGN)
        try:
            cleanup()
        finally:
            for sig, handler in previous.items():
                signal.signal(sig, handler)


@contextmanager
def disposable():
    run = uuid.uuid4().hex
    label = f"atlas.pilot={run}"
    cid = None

    def cleanup():
        # An interrupted docker run may have created the container before returning its ID.
        owned = cid or docker("ps", "-aq", "--no-trunc", "--filter", "label=" + label)
        if not owned:
            return
        try:
            volumes = docker("inspect", "-f", "{{range .Mounts}}{{println .Name}}{{end}}", owned).split()
        finally:
            docker("rm", "-fv", owned)
        if volumes:
            remaining = set(volumes).intersection(docker("volume", "ls", "-q").split())
            if remaining:
                raise RuntimeError(f"Memgraph {owned} left volumes {remaining}")

    with cleanup_on_exit(cleanup):
        cid = docker("run", "-d", "--name", f"atlas_pilot_{run}", "--label", label,
                     "-p", "127.0.0.1::7687", "memgraph/memgraph:3.15.0",
                     "--telemetry-enabled=false")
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
