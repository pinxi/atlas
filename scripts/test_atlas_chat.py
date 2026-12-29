"""Drive the chat helper with a fake claude CLI and a small catalog. No model is called.

ATLAS_CHAT_REAL_CLI=1 also checks, with the installed claude and dummy keys, that no key is used.
"""

from concurrent.futures import ThreadPoolExecutor
import contextlib
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
import io
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
import webbrowser

SCRIPT = Path(__file__).with_name("atlas-chat")
loader = SourceFileLoader("atlas_chat", str(SCRIPT))
chat = module_from_spec(spec_from_loader(loader.name, loader))
sys.dont_write_bytecode = True
loader.exec_module(chat)

ORIGIN = "http://127.0.0.1:18085"
SESSION = "11111111-2222-3333-4444-555555555555"
HOSTILE = "Risk\x1b[31m \u202eEngine\n<img src=x onerror=alert(1)> " + "x" * 100
CATALOG = {
    "sequence": 7,
    "records": [
        {"key": "Application/risk", "kind": "Application", "name": HOSTILE},
        {"key": "Application/risk#api", "kind": "Component", "name": "Risk API",
         "parent": "Application/risk"},
        {"key": "Application/trading#api", "kind": "Component", "name": "Trading API"},
        {"key": "Capability/private-access", "kind": "Capability", "name": "Private access"},
    ],
    "edges": [
        {"from": "Application/risk", "type": "DEFINES", "to": "Application/risk#api"},
        {"from": "Application/risk#api", "type": "REQUIRES", "to": "Application/trading#api"},
    ],
    "conditions": [], "coverage": [],
    "current": {"scopes": {"Contract/initial/0": ["Application/risk"]}},
}

FAKE = r'''
import json, os, signal, subprocess, sys, time
from pathlib import Path
here = Path(__file__).parent
plan = json.loads((here / "plan.json").read_text())
if sys.argv[1:] == ["--version"]:
    sys.exit(print("9.9.9 (fake)"))
if sys.argv[1:] == ["--help"]:
    flags = ["-p", "--output-format", "--verbose", "--forward-subagent-text", "--system-prompt",
             "--agents", "--tools", "--allowedTools", "--strict-mcp-config", "--mcp-config",
             "--permission-mode", "--setting-sources", "--disable-slash-commands",
             "--json-schema", "--model", "--effort", "--resume"]
    sys.exit(print("\n".join(f for f in flags if f != plan.get("help_missing"))))
if sys.argv[1:] == ["auth", "status"]:
    (here / "auth-env.json").write_text(json.dumps(dict(os.environ)))
    sys.exit(print(json.dumps({"loggedIn": True, "authMethod": "claude.ai",
                               "apiProvider": "firstParty", "email": "private@example.test",
                               **plan.get("auth", {})})))

def emit(event):
    print(json.dumps(event), flush=True)

if plan.get("ignore_term"):
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
pids = [os.getpid()]
if plan.get("child"):
    code = "import signal,time; signal.signal(signal.SIGTERM, signal.SIG_IGN); time.sleep(60)"
    child = subprocess.Popen([sys.executable, "-c", code], stdin=subprocess.DEVNULL,
                             start_new_session=plan["child"] == "session")
    time.sleep(0.2)
    pids.append(child.pid)
(here / "seen.json").write_text(json.dumps({
    "argv": sys.argv[1:], "env": dict(os.environ), "cwd": os.getcwd(),
    "files": os.listdir("."), "stdin": sys.stdin.read(), "group": os.getpgrp()}))
Path("scratch.txt").write_text("written in the run directory")
init = {"type": "system", "subtype": "init", "session_id": plan.get("session", ""),
        "tools": ["Task", "StructuredOutput", "mcp__atlas__find_records",
                  "mcp__atlas__inspect_record", "mcp__atlas__trace_relationships"],
        "mcp_servers": [{"name": "atlas", "status": "connected"}], "apiKeySource": "none",
        "permissionMode": "dontAsk", "agents": ["atlas-modeler", "atlas-discovery"],
        "plugins": []}
init.update(plan.get("init", {}))
if not plan.get("skip_init"):
    emit(init)
for event in plan.get("events", []):
    emit(event)
(here / "pids.json").write_text(json.dumps(pids))
after = plan.get("after")
if after == "hang":
    time.sleep(60)
while after == "flood":
    emit({"type": "system", "subtype": "noise", "data": "x" * 1000})
if after == "long":
    emit({"type": "system", "data": "x" * 100000})
    time.sleep(60)
if after == "garbage":
    print("not json", flush=True)
    time.sleep(60)
'''


def use(identity, name, given, parent=None, model="claude-fake"):
    return {"type": "assistant", "parent_tool_use_id": parent, "message": {
        "model": model,
        "content": [{"type": "tool_use", "id": identity, "name": name, "input": given}]}}


def said(text, parent):
    return {"type": "assistant", "parent_tool_use_id": parent,
            "message": {"model": "claude-sub", "content": [{"type": "text", "text": text}]}}


def got(identity, content, parent=None, error=False):
    return {"type": "user", "parent_tool_use_id": parent, "message": {"content": [
        {"type": "tool_result", "tool_use_id": identity, "content": content, "is_error": error}]}}


def final(known=(), summary="Checked", unknown=("Runtime callers",), **extra):
    return {"type": "result", "subtype": "success", "is_error": False, "structured_output": {
        "summary": summary, "known": list(known), "unknown": list(unknown)}, **extra}


def returned(*refs):
    return [{"type": "text", "text": json.dumps({"refs": list(refs)})}]


HANG = {"events": [use("t1", "Agent", {"subagent_type": "atlas-modeler"})], "after": "hang",
        "session": SESSION}
ANSWER = {"events": [final()], "session": SESSION}


def gone(pids, within=8.0):
    deadline = time.monotonic() + within
    while time.monotonic() < deadline:
        table = chat.processes()
        if not any(p in table and table[p][2] != "Z" for p in pids):
            return True
        time.sleep(0.05)
    return False


class Atlas:
    """Serves the fixture catalog and records every request it gets."""

    def __init__(self, test):
        requests = self.requests = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                requests.append(("GET", self.path))
                body = json.dumps(CATALOG).encode()
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self):
                requests.append(("POST", self.path))
                self.send_response(500)
                self.end_headers()

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, args=(0.05,), daemon=True).start()
        test.addCleanup(self.server.server_close)
        test.addCleanup(self.server.shutdown)


class Case(unittest.TestCase):
    def setUp(self):
        self.directory = Path(tempfile.mkdtemp(prefix="chat-test-")).resolve()
        self.addCleanup(shutil.rmtree, self.directory, True)
        self.addCleanup(self.kill_leftovers)
        fake = self.directory / "claude"
        fake.write_text(f"#!{sys.executable}\n{FAKE}")
        fake.chmod(0o700)
        self.plan(ANSWER)
        self.atlas = Atlas(self)
        self.environ = {"PATH": f"{self.directory}:/usr/bin:/bin", "HOME": str(self.directory),
                        "LANG": "en_US.UTF-8"}
        self.logged = []

    def kill_leftovers(self):
        try:
            for pid in self.read("pids"):
                with contextlib.suppress(OSError):
                    os.kill(pid, signal.SIGKILL)
        except OSError:
            pass

    def plan(self, plan):
        (self.directory / "plan.json").write_text(json.dumps(plan))
        for name in ("seen.json", "pids.json"):
            (self.directory / name).unlink(missing_ok=True)

    def read(self, name):
        return json.loads((self.directory / f"{name}.json").read_text())

    def wait_for(self, name):
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            try:
                return self.read(name)
            except (OSError, ValueError):
                time.sleep(0.02)
        self.fail(f"fake CLI never wrote {name}")

    def start(self, **options):
        # A short timeout so a test of a missing control fails instead of waiting.
        options = {"data": "synthetic", "grace": 0.5, "timeout": 20, "environ": self.environ,
                   **options}
        self.helper = chat.Helper(atlas=self.atlas.url, origins=[ORIGIN],
                                  log=self.logged.append, **options)
        self.server = chat.Server(self.helper, 0)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, args=(0.05,), daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.addCleanup(self.helper.close)
        return self.helper

    def headers(self, **changes):
        headers = {"Host": f"127.0.0.1:{self.port}", "Origin": ORIGIN,
                   "Authorization": f"Bearer {self.helper.token}",
                   "Content-Type": "application/json"}
        headers.update({k.replace("_", "-"): v for k, v in changes.items()})
        return {k: v for k, v in headers.items() if v is not None}

    def raw(self, method, path, headers, body=b""):
        """Send exactly these header lines. Returns (status, headers, body)."""
        lines = [f"{method} {path} HTTP/1.1", *(f"{k}: {v}" for k, v in (
            headers.items() if isinstance(headers, dict) else headers))]
        with socket.create_connection(("127.0.0.1", self.port), timeout=5) as sock:
            sock.sendall("\r\n".join(lines).encode("latin-1") + b"\r\n\r\n" + body)
            data = b""
            while chunk := sock.recv(65536):
                data += chunk
        head, _, content = data.partition(b"\r\n\r\n")
        status, *rest = head.decode("latin-1").split("\r\n")
        return (int(status.split()[1]),
                {k.lower(): v for k, v in (line.split(": ", 1) for line in rest)}, content)

    def ask(self, question="Who calls the Risk API?", chat_id="chat-0001",
            scope="Application/risk", client="claude", **extra):
        body = dict(chatId=chat_id, scope=scope, question=question, client=client, **extra)
        connection = HTTPConnection("127.0.0.1", self.port, timeout=30)
        self.addCleanup(connection.close)
        connection.request("POST", "/runs", json.dumps(body), self.headers(Host=None))
        response = connection.getresponse()
        return connection, response

    def events(self, **request):
        _, response = self.ask(**request)
        self.assertEqual(response.status, 200)
        return [json.loads(line) for line in response]

    def stop(self, identity):
        connection = HTTPConnection("127.0.0.1", self.port, timeout=30)
        connection.request("POST", f"/runs/{identity}/stop", "{}", self.headers(Host=None))
        response = connection.getresponse()
        result = response.status, json.loads(response.read())
        connection.close()
        return result

    def run_to_end(self, plan, **options):
        self.plan(plan)
        self.start(**options)
        events = self.events()
        self.assertEqual(events[-1]["type"], "end")
        return events


class Admission(Case):
    def setUp(self):
        super().setUp()
        self.start()

    def status(self, expected, **changes):
        status, headers, body = self.raw("GET", "/status", self.headers(**changes))
        self.assertEqual(status, expected, (changes, body))
        if expected == 403:
            self.assertNotIn("access-control-allow-origin", headers)
        return headers, body

    def test_host(self):
        for host in (f"evil.example:{self.port}", "127.0.0.1", f"127.0.0.1:{self.port + 1}",
                     f"127.0.0.1.evil.example:{self.port}", None):
            self.status(403, Host=host)
        self.status(200, Host=f"localhost:{self.port}")
        self.status(200)

    def test_origin(self):
        port = self.atlas.url.rsplit(":", 1)[1]
        for origin in (None, "null", "*", "http://evil.example", "http://127.0.0.1:18099",
                       ORIGIN + ".evil.example", "https://127.0.0.1:18085"):
            self.status(403, Origin=origin)
        for origin in (ORIGIN, "http://localhost:18085", f"http://127.0.0.1:{port}",
                       f"http://localhost:{port}"):
            headers, _ = self.status(200, Origin=origin)
            self.assertEqual(headers["access-control-allow-origin"], origin)
        twice = [*self.headers().items(), ("Origin", "http://evil.example")]
        self.assertEqual(self.raw("GET", "/status", twice)[0], 403)

    def test_token(self):
        for value in (None, "", "Bearer ", "Bearer " + "0" * 64, self.helper.token,
                      f"Bearer {self.helper.token}x", "Bearer \xff"):
            self.status(401, Authorization=value)
        for headers in (self.headers(Authorization=None, Cookie=f"token={self.helper.token}"),):
            self.assertEqual(self.raw("GET", "/status", headers)[0], 401)
        path = f"/status?token={self.helper.token}"
        self.assertEqual(self.raw("GET", path, self.headers(Authorization=None))[0], 401)
        _, body = self.status(200)
        self.assertNotIn(self.helper.token.encode(), body)
        self.assertEqual(len(bytes.fromhex(self.helper.token)), 32)
        other = chat.Helper("synthetic", environ=self.environ)
        self.addCleanup(other.close)
        self.assertNotEqual(other.token, self.helper.token)

    def test_cross_site_requests_start_nothing(self):
        body = json.dumps(dict(chatId="chat-0001", scope="Application/risk", question="q",
                               client="claude")).encode()
        for media in ("text/plain", "application/x-www-form-urlencoded",
                      "multipart/form-data; boundary=x", None):
            headers = self.headers(Content_Type=media, Content_Length=str(len(body)))
            self.assertEqual(self.raw("POST", "/runs", headers, body)[0], 415, media)
            foreign = self.headers(Content_Type=media, Origin="http://evil.example",
                                   Authorization=None, Content_Length=str(len(body)))
            self.assertEqual(self.raw("POST", "/runs", foreign, body)[0], 403)
        simple = {"Host": f"127.0.0.1:{self.port}"}
        self.assertEqual(self.raw("GET", "/status", simple)[0], 403)
        self.assertEqual(self.raw("PUT", "/runs", self.headers(Origin="http://evil.example"))[0],
                         403)
        self.assertFalse((self.directory / "seen.json").exists())
        self.assertEqual(self.helper.runs, {})

    def test_preflight(self):
        def preflight(origin, host=None):
            return self.raw("OPTIONS", "/runs", {
                "Host": host or f"127.0.0.1:{self.port}", "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type"})

        for origin, host in (("http://evil.example", None), ("null", None),
                             (ORIGIN, "evil.example")):
            status, headers, _ = preflight(origin, host)
            self.assertEqual(status, 403)
            self.assertFalse([h for h in headers if h.startswith("access-control-")])
        status, headers, _ = preflight(ORIGIN)
        self.assertEqual(status, 204)
        self.assertEqual(headers["access-control-allow-origin"], ORIGIN)
        self.assertEqual(headers["access-control-allow-headers"], "Authorization, Content-Type")

    def test_bodies_are_bounded_and_checked_before_reading(self):
        # No body is ever sent, so each answer proves the request was refused without reading it.
        for changes, expected in (
                (dict(Content_Length="16385"), 413), (dict(Content_Length=None), 411),
                (dict(Content_Length="-1"), 411), (dict(Transfer_Encoding="chunked"), 400),
                (dict(Content_Length="50", Authorization="Bearer no"), 401),
                (dict(Content_Length="50", Origin="http://evil.example"), 403),
                (dict(Content_Length="50", Host="evil.example"), 403)):
            self.assertEqual(self.raw("POST", "/runs", self.headers(**changes))[0], expected,
                             changes)

    def test_request_fields(self):
        for request, expected in (
                (dict(agent="atlas_engineer"), 400), (dict(client="gemini"), 400),
                (dict(client="codex"), 409), (dict(chat_id="../../etc"), 400),
                (dict(chat_id="short"), 400), (dict(question="  "), 400),
                (dict(question="x" * 4097), 400), (dict(question="\ud800"), 400),
                (dict(scope="Application/absent"), 400), (dict(scope="../secrets"), 400),
                (dict(scope=""), 400)):
            _, response = self.ask(**request)
            self.assertEqual(response.status, expected, (request, response.read()))
        self.assertFalse((self.directory / "seen.json").exists())
        self.assertEqual(self.helper.runs, {})


class Startup(Case):
    def test_data_class(self):
        for data in ("enterprise", "unknown", ""):
            with self.assertRaisesRegex(ValueError, "No client is allowed"):
                chat.Helper(data, environ=self.environ)
        root = self.directory / "root"
        shutil.copytree(chat.ROOT / ".ai", root / ".ai", symlinks=True)
        routing = root / ".ai/routing.toml"
        routing.write_text(routing.read_text().replace("enterprise = []",
                                                       'enterprise = ["codex"]'))
        self.start(data="enterprise", root=root)
        _, response = self.ask()
        self.assertEqual(response.status, 403)
        self.assertFalse((self.directory / "seen.json").exists())
        status = self.helper.status()
        self.assertEqual(status["dataClass"], "enterprise")
        self.assertIn("not allowed", status["clients"]["claude"]["reason"])

    def test_status(self):
        self.start()
        status, _, body = self.raw("GET", "/status", self.headers())
        status = json.loads(body)
        self.assertEqual(status["dataClass"], "synthetic")
        self.assertEqual(status["clients"]["claude"], {
            "available": True, "version": "9.9.9 (fake)", "reportsSpecialists": True,
            "reason": ""})
        self.assertFalse(status["clients"]["codex"]["available"])
        self.assertIn("apply_patch", status["clients"]["codex"]["reason"])
        self.assertNotIn(b"private@example.test", body)
        self.assertNotIn("private@example.test", str(self.logged))

    def test_unusable_claude(self):
        for plan, reason in (
                ({"help_missing": "--tools"}, "does not list --tools"),
                ({"help_missing": "--strict-mcp-config"}, "--strict-mcp-config"),
                ({"auth": {"authMethod": "api_key"}}, "not signed in"),
                ({"auth": {"loggedIn": False}}, "not signed in"),
                ({"auth": {"apiProvider": "bedrock"}}, "not signed in")):
            self.plan(plan)
            helper = chat.Helper("synthetic", environ=self.environ)
            self.addCleanup(helper.close)
            self.assertIn(reason, helper.status()["clients"]["claude"]["reason"])
            self.assertFalse(helper.status()["clients"]["claude"]["available"])
        self.plan({"auth": {"loggedIn": False}})
        self.start()
        _, response = self.ask()
        self.assertEqual(response.status, 409)
        self.assertFalse((self.directory / "seen.json").exists())

    def test_addresses(self):
        for url in ("http://evil.example:18081", "https://127.0.0.1:18081", "http://127.0.0.1",
                    "http://user@127.0.0.1:1", "http://127.0.0.1:1/api", "file:///etc"):
            with self.assertRaises(ValueError):
                chat.Helper("synthetic", atlas=url, environ=self.environ)
        with self.assertRaises(ValueError):
            chat.Helper("synthetic", origins=["http://evil.example:80"], environ=self.environ)
        self.assertEqual(chat.ATLAS, "http://127.0.0.1:18081")

    def test_taken_port(self):
        self.start()
        with self.assertRaisesRegex(OSError, "is taken"):
            chat.Server(self.helper, self.port)
        with socket.socket() as other:
            other.bind(("0.0.0.0", 0))
            other.listen()
            with self.assertRaisesRegex(OSError, "is taken"):
                chat.Server(self.helper, other.getsockname()[1])

    def test_atlas_unavailable(self):
        self.start()
        self.helper.atlas = "http://127.0.0.1:9"
        _, response = self.ask()
        self.assertEqual(response.status, 502)
        self.assertFalse((self.directory / "seen.json").exists())


class Command(Case):
    def test_environment_is_an_allowlist(self):
        secret = {name: "synthetic-secret" for name in (
            "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL",
            "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CONFIG_DIR", "OPENAI_API_KEY", "CODEX_API_KEY",
            "AWS_SECRET_ACCESS_KEY", "HTTPS_PROXY", "NODE_OPTIONS", "UNRELATED")}
        self.environ.update(secret)
        self.run_to_end(ANSWER)
        allowed = {*chat.ENV, *chat.SETTINGS, "__CF_USER_TEXT_ENCODING", "LC_CTYPE"}
        for env in (self.read("seen")["env"], self.read("auth-env")):
            self.assertEqual(set(env) - allowed, set())
            self.assertEqual(env["CLAUDE_CODE_DISABLE_CLAUDE_MDS"], "1")
            self.assertEqual(env["CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS"], "1")

    def test_question_is_data_and_command_is_fixed(self):
        hostile = ("--dangerously-skip-permissions --tools Bash; $(touch {0}/a) `touch {0}/b` "
                   "&& touch {0}/c\n\"}}").format(self.directory)
        self.plan(ANSWER)
        self.start()
        self.events(question="benign")
        first = self.read("seen")
        self.events(question=hostile, chat_id="chat-0002")
        second = self.read("seen")
        self.assertEqual(first["argv"], second["argv"])
        self.assertEqual(json.loads(second["stdin"])["question"], hostile)
        self.assertEqual(json.loads(second["stdin"])["scope"], {
            "key": "Application/risk", "kind": "Application",
            "name": chat.clean(HOSTILE, 60)})
        self.assertEqual(json.loads(second["stdin"])["catalogSequence"], 7)
        self.assertFalse([p for p in "abc" if (self.directory / p).exists()])

        argv = second["argv"]
        value = lambda flag: argv[argv.index(flag) + 1]
        self.assertEqual(value("--tools"), "Agent")
        self.assertEqual(value("--permission-mode"), "dontAsk")
        self.assertEqual(value("--setting-sources"), "")
        self.assertEqual((value("--model"), value("--effort")), ("opus", "medium"))
        self.assertIn("--strict-mcp-config", argv)
        self.assertIn("--disable-slash-commands", argv)
        self.assertNotIn("--resume", argv)
        allowed = argv[argv.index("--allowedTools") + 1:argv.index("--strict-mcp-config")]
        self.assertEqual(allowed, [*chat.MCP_TOOLS, *(
            f"Agent(atlas-{r})" for r in ("discovery", "modeler", "migration", "product"))])
        server = json.loads(value("--mcp-config"))["mcpServers"]
        self.assertEqual(list(server), ["atlas"])
        self.assertEqual(server["atlas"]["args"][-3:], ["mcp", "--atlas", self.atlas.url])
        agents = json.loads(value("--agents"))
        self.assertEqual(set(agents), {f"atlas-{r}" for r in chat.SPECIALISTS})
        for agent in agents.values():
            self.assertEqual(agent["tools"], list(chat.MCP_TOOLS))
            self.assertIn("Evidence-only assignment", agent["prompt"])
            self.assertIn("Atlas product scope", agent["prompt"])
        self.assertIn("# Orchestrator", value("--system-prompt"))
        self.assertIn("nothing was created", value("--system-prompt"))

    def test_run_directory_is_new_empty_and_removed(self):
        self.plan(ANSWER)
        self.start()
        self.events()
        first = self.read("seen")
        self.assertEqual(first["files"], [])
        self.assertFalse(Path(first["cwd"]).exists())
        self.assertNotIn(str(chat.ROOT), first["cwd"])
        self.events()
        second = self.read("seen")
        # The same path lets a follow-up resume. It starts empty again.
        self.assertEqual((second["cwd"], second["files"]), (first["cwd"], []))
        self.assertEqual(second["argv"][-2:], ["--resume", SESSION])
        self.events(chat_id="chat-0002")
        other = self.read("seen")
        self.assertNotEqual(other["cwd"], first["cwd"])
        self.assertNotIn("--resume", other["argv"])
        self.helper.close()
        self.assertFalse(self.helper.work.exists())


class Events(Case):
    def test_attribution_refs_and_contract(self):
        secret = "MODEL-TEXT-SENTINEL"
        plan = {"session": SESSION, "events": [
            use("s1", "mcp__atlas__inspect_record", {"key": "Application/risk"}),
            got("s1", returned("Application/risk", "Application/risk#api", "Application/ghost")),
            use("a1", "Agent", {"subagent_type": "atlas-modeler", "prompt": secret,
                                "description": secret}),
            {"type": "user", "parent_tool_use_id": "a1",
             "message": {"content": [{"type": "text", "text": secret}]}},
            use("m1", "mcp__atlas__trace_relationships",
                {"key": "Application/risk#api", "direction": "in"}, parent="a1", model="claude-sub"),
            got("m1", returned("Application/trading#api"), parent="a1"),
            said(secret, "a1"),
            use("m2", "mcp__atlas__find_records", {"text": secret, "kind": secret}, parent="a1"),
            got("a1", [{"type": "text", "text": secret}]),
            use("o1", "StructuredOutput", {}),
            final(known=[
                {"text": "kept", "refs": ["Application/trading#api", "Application/risk",
                                          "Application/risk"]},
                {"text": "not returned by a tool", "refs": ["Capability/private-access"]},
                {"text": "not in the catalog", "refs": ["Application/ghost"]},
                {"text": "not a key", "refs": ["javascript:alert(1)", 7]},
            ], summary="Line one\nLine\x1b two", unknown=["Runtime callers", 4]),
        ]}
        events = self.run_to_end(plan)
        by_type = {}
        for event in events:
            by_type.setdefault(event["type"], []).append(event)
        for event in by_type["run"]:
            self.assertEqual(set(event), {
                "type", "id", "parentRunId", "continuesRunId", "client", "agent", "status",
                "startedAt", "endedAt", "model", "requestedModel", "requestedEffort", "result"})
        first = events[0]
        self.assertEqual((first["type"], first["agent"], first["status"], first["id"]),
                         ("run", "atlas_orchestrator", "Running", "RUN-1"))
        child = [e for e in by_type["run"] if e["id"] == "RUN-2"]
        self.assertEqual([e["status"] for e in child], ["Running", "Running", "Finished"])
        self.assertEqual((child[-1]["agent"], child[-1]["parentRunId"], child[-1]["model"],
                          child[-1]["requestedModel"]),
                         ("atlas_modeler", "RUN-1", "claude-sub", "opus"))
        name = chat.clean(HOSTILE, 60)
        self.assertEqual([(a["runId"], a["text"]) for a in by_type["activity"]], [
            ("RUN-1", f"Inspecting {name}"),
            ("RUN-1", "Asking Atlas modeler"),
            ("RUN-2", "Tracing what points to Risk API"),
            ("RUN-2", "Atlas modeler is reviewing what it found"),
            ("RUN-2", "Atlas modeler is writing findings"),
            ("RUN-2", "Searching records"),
            ("RUN-1", "Writing the answer")])
        self.assertLessEqual(len(name), 60)
        self.assertNotRegex(name, "[\x1b\u202e\n]")
        answer, = by_type["answer"]
        self.assertEqual(set(answer), {"type", "runId", "sequence", "summary", "known", "unknown"})
        self.assertEqual(answer["known"], [
            {"text": "kept", "refs": ["Application/trading#api", "Application/risk"],
             "supported": True},
            {"text": "not returned by a tool", "refs": [], "supported": False},
            {"text": "not in the catalog", "refs": [], "supported": False},
            {"text": "not a key", "refs": [], "supported": False}])
        self.assertEqual((answer["summary"], answer["unknown"], answer["sequence"]),
                         ("Line one\nLine[31m two".replace("[31m", ""), ["Runtime callers"], 7))
        self.assertNotIn(secret, json.dumps(events))
        self.assertEqual([e["type"] for e in events[-3:]], ["answer", "run", "end"])
        self.assertEqual(events[-1], {"type": "end", "runId": "RUN-1", "status": "Finished",
                                      "result": "Answered"})
        self.assertEqual(self.helper.runs["RUN-1"]["sessionRef"], SESSION)
        self.assertEqual(self.helper.runs["RUN-2"]["sessionRef"], "")
        self.assertEqual(self.helper.runs["RUN-1"]["model"], "claude-fake")
        self.assertTrue(gone(self.read("pids")))
        log = " ".join(self.logged)
        self.assertRegex(log, r"run RUN-1 client=claude status=Finished seconds=\d")
        for private in (self.helper.token, "Who calls", "Checked", secret):
            self.assertNotIn(private, log)
        later = self.events()
        self.assertEqual(later[0]["continuesRunId"], "RUN-1")

    def test_activity_reports_writing_only_after_results(self):
        look = {"key": "Application/risk"}
        inspect = "mcp__atlas__inspect_record"
        both = said("Looking", "a1")
        both["message"]["content"] += use("m4", inspect, look)["message"]["content"]
        events = self.run_to_end({"session": SESSION, "events": [
            use("a1", "Agent", {"subagent_type": "atlas-modeler"}),
            said("I will start by looking", "a1"),
            use("m1", inspect, look, parent="a1"),
            use("m2", inspect, look, parent="a1"),
            got("m1", returned(), parent="a1"),
            got("m2", returned(), parent="a1"),
            use("m3", inspect, look, parent="a1"),
            got("m3", returned(), parent="a1"),
            both,
            got("m4", returned(), parent="a1"),
            said("Findings", "a1"),
            said("More findings", "a1"),
            final()]})
        looking = f"Inspecting {chat.clean(HOSTILE, 60)}"
        reviewing = "Atlas modeler is reviewing what it found"
        self.assertEqual(
            [e["text"] for e in events if e["type"] == "activity" and e["runId"] == "RUN-2"],
            [looking, looking, reviewing, looking, reviewing, looking, reviewing,
             "Atlas modeler is writing findings"])

    def test_one_run_per_specialist_dispatch(self):
        dispatch = use("a1", "Agent", {"subagent_type": "atlas-modeler"})
        events = self.run_to_end({"session": SESSION, "events": [
            use("m1", "mcp__atlas__inspect_record", {"key": "Application/risk"}, parent="a1"),
            dispatch, dispatch, final()]})
        children = [e for e in events if e["type"] == "run" and e["id"] != "RUN-1"]
        self.assertEqual({e["id"] for e in children}, {"RUN-2"})
        self.assertEqual((children[-1]["agent"], children[-1]["requestedModel"],
                          children[-1]["requestedEffort"], children[-1]["status"]),
                         ("atlas_modeler", "opus", "medium", "Failed"))

    def test_failed_tool_results_support_nothing(self):
        events = self.run_to_end({"session": SESSION, "events": [
            use("s1", "mcp__atlas__inspect_record", {"key": "Application/risk"}),
            got("s1", returned("Application/risk"), error=True),
            final(known=[{"text": "x", "refs": ["Application/risk"]}])]})
        self.assertEqual(events[-3]["known"][0]["supported"], False)

    def test_unidentified_messages_have_no_agent(self):
        events = self.run_to_end({"session": SESSION, "events": [
            use("m1", "mcp__atlas__inspect_record", {"key": "Application/risk"}, parent="??"),
            final()]})
        child = [e for e in events if e["type"] == "run" and e["id"] == "RUN-2"]
        self.assertEqual((child[0]["agent"], child[0]["parentRunId"], child[0]["requestedModel"]),
                         ("", "RUN-1", ""))
        self.assertEqual(child[-1]["status"], "Failed")

    def test_no_answer(self):
        for plan, result in (
                ({"events": []}, "The client ended without an answer"),
                ({"events": [final(subtype="error_max_turns")]},
                 "The client reported error_max_turns"),
                ({"events": [final(subtype="secret text!", is_error=True)]},
                 "The client reported error"),
                ({"events": [final(structured_output=None)]},
                 "The client returned no structured answer"),
                ({"after": "garbage"}, "The client sent an unreadable stream")):
            with self.subTest(result=result):
                self.plan({"session": SESSION, **plan})
                self.start()
                events = self.events()
                self.assertEqual((events[-1]["status"], events[-1]["result"]), ("Failed", result))
                self.assertNotIn("answer", [e["type"] for e in events])


class Unexpected(Case):
    def killed(self, plan, result):
        plan = {"session": SESSION, "after": "hang", **plan}
        self.plan(plan)
        self.start()
        events = self.events()
        self.assertEqual((events[-1]["status"], events[-1]["result"]), ("Failed", result), plan)
        self.assertNotIn("answer", [e["type"] for e in events])
        seen = self.read("seen")
        self.assertTrue(gone([seen["group"]]))
        with self.assertRaises(ProcessLookupError):
            os.killpg(seen["group"], 0)
        # Nothing to resume after a session that could not be trusted.
        self.assertEqual(self.helper.chats["chat-0001"]["session"], "")

    def test_first_event(self):
        tools = ["Task", "StructuredOutput", *chat.MCP_TOOLS]
        atlas = {"name": "atlas", "status": "connected"}
        for init, result in (
                ({"tools": tools + ["Bash"]}, "The client offered tools outside the allowed set"),
                ({"tools": tools + ["Write"]}, "The client offered tools outside the allowed set"),
                ({"tools": tools[:2]}, "The Atlas tools did not load"),
                ({"mcp_servers": [atlas, {"name": "drive", "status": "connected"}]},
                 "The client loaded other MCP servers or not the Atlas one"),
                ({"mcp_servers": [{"name": "atlas", "status": "failed"}]},
                 "The client loaded other MCP servers or not the Atlas one"),
                ({"apiKeySource": "ANTHROPIC_API_KEY"}, "The client reported an API key source"),
                ({"apiKeySource": None}, "The client reported an API key source"),
                ({"permissionMode": "bypassPermissions"},
                 "The client reported another permission mode"),
                ({"agents": ["atlas-modeler", "general-purpose"]},
                 "The client offered other agents"),
                ({"plugins": [{"name": "p"}]}, "The client loaded plugins"),
                ({"session_id": "../x"}, "The client reported no usable session")):
            with self.subTest(init=init):
                self.killed({"init": init}, result)

    def test_nothing_before_the_first_event(self):
        self.killed({"skip_init": True, "events": [final()]},
                    "The client did not report its session first")

    def test_tool_calls(self):
        dispatch = use("a1", "Agent", {"subagent_type": "atlas-modeler"})
        for events, result in (
                ([use("x", "Bash", {"command": "true"})], "Unexpected tool activity"),
                ([use("x", "Write", {"file_path": "/tmp/x"})], "Unexpected tool activity"),
                ([use("x", "mcp__drive__share", {})], "Unexpected tool activity"),
                ([dispatch, use("x", "Bash", {}, parent="a1")], "Unexpected tool activity"),
                ([dispatch, use("x", "Agent", {"subagent_type": "atlas-modeler"}, parent="a1")],
                 "Unexpected tool activity"),
                ([use("x", "Agent", {"subagent_type": "general-purpose"})],
                 "Unexpected agent dispatch"),
                ([use("x", "Agent", {"subagent_type": "modeler"})], "Unexpected agent dispatch"),
                ([use("x", "Task", {})], "Unexpected agent dispatch")):
            with self.subTest(events=events):
                self.killed({"events": events}, result)


    def test_other_tool_use_blocks(self):
        dispatch = use("a1", "Agent", {"subagent_type": "atlas-modeler"})
        for kind, parent in (("server_tool_use", None), ("mcp_tool_use", None),
                             ("server_tool_use", "a1"), ("mcp_tool_use", "a1")):
            event = use("x", "web_search", {}, parent=parent)
            event["message"]["content"][0]["type"] = kind
            with self.subTest(kind=kind, parent=parent):
                self.killed({"events": [dispatch, event]}, "Unexpected tool activity")


class Ending(Case):
    def begin(self, plan, **options):
        """Start a run and return once the CLI is up, with a thread collecting its events."""
        self.plan(plan)
        if not hasattr(self, "helper"):
            self.start(**options)
        _, response = self.ask()
        collected = []
        thread = threading.Thread(target=lambda: collected.extend(map(json.loads, response)))
        thread.start()
        pids = self.wait_for("pids")
        return collected, thread, pids

    def ended(self, collected, thread, pids):
        thread.join(15)
        self.assertFalse(thread.is_alive())
        self.assertTrue(gone(pids), "a process remains")
        return collected[-1]["status"], collected[-1]["result"]

    def test_stop(self):
        collected, thread, pids = self.begin(HANG)
        while "RUN-2" not in self.helper.runs:
            time.sleep(0.02)
        self.assertEqual(self.stop("RUN-2")[0], 409)
        self.assertEqual(self.stop("RUN-9")[0], 404)
        self.assertEqual(self.stop("RUN-1"), (200, {
            "id": "RUN-1", "status": "Stopped", "result": "Stopped on request"}))
        # Stop answers only once the processes are gone.
        table = chat.processes()
        self.assertFalse([p for p in pids if p in table and table[p][2] != "Z"])
        self.assertEqual(self.ended(collected, thread, pids), ("Stopped", "Stopped on request"))
        child = [e for e in collected if e.get("id") == "RUN-2"][-1]
        self.assertEqual(child["status"], "Stopped")
        self.assertEqual(self.stop("RUN-1")[1]["status"], "Stopped")

    def test_disconnect(self):
        self.plan(HANG)
        self.start()
        connection, response = self.ask()
        response.readline()
        pids = self.wait_for("pids")
        response.close()
        connection.close()
        self.assertTrue(gone(pids), "a process remains")
        self.assertTrue(self.helper.active == {} or self.wait_until_idle())
        self.assertEqual(self.helper.runs["RUN-1"]["status"], "Stopped")

    def wait_until_idle(self):
        deadline = time.monotonic() + 8
        while self.helper.active and time.monotonic() < deadline:
            time.sleep(0.02)
        return not self.helper.active

    def test_timeout(self):
        state = self.begin(HANG, timeout=1)
        self.assertEqual(self.ended(*state), ("Failed", "Timed out after 1 seconds"))

    def test_output_flood(self):
        state = self.begin({"session": SESSION, "after": "flood"}, output_limit=200_000)
        self.assertEqual(self.ended(*state), ("Failed", "Output limit exceeded"))

    def test_long_line(self):
        state = self.begin({"session": SESSION, "after": "long"}, line_limit=50_000)
        self.assertEqual(self.ended(*state), ("Failed", "Output limit exceeded"))

    def test_defaults(self):
        helper = chat.Helper("synthetic", environ=self.environ)
        self.addCleanup(helper.close)
        self.assertEqual((helper.timeout, helper.grace, helper.output_limit, helper.line_limit),
                         (300, 3, 8 * 1024 * 1024, 1024 * 1024))

    def test_child_that_ignores_sigterm(self):
        state = self.begin({**HANG, "ignore_term": True, "child": "group"})
        self.assertEqual(len(state[2]), 2)
        self.assertEqual(self.stop("RUN-1")[1]["status"], "Stopped")
        self.ended(*state)

    def test_child_that_left_the_group(self):
        state = self.begin({**HANG, "child": "session"})
        cli, child = state[2]
        self.assertNotEqual(chat.processes()[child][1], chat.processes()[cli][1])
        time.sleep(1.2)  # One tracking interval.
        self.assertEqual(self.stop("RUN-1")[1]["status"], "Stopped")
        self.ended(*state)

    def test_leftovers_after_a_normal_answer(self):
        state = self.begin({**ANSWER, "child": "group"})
        self.assertEqual(self.ended(*state), ("Finished", "Answered"))

    def test_guard_killed(self):
        state = self.begin({**HANG, "child": "group"})
        os.kill(chat.processes()[state[2][0]][1], signal.SIGKILL)  # The group leader.
        self.assertEqual(self.ended(*state)[0], "Failed")

    def test_helper_shutdown(self):
        state = self.begin({**HANG, "child": "group"})
        self.helper.close()
        self.assertEqual(self.ended(*state), ("Failed", "End not observed"))

    def test_limits_on_runs(self):
        state = self.begin(HANG)
        _, same = self.ask()
        self.assertEqual(same.status, 409)
        _, second = self.ask(chat_id="chat-0002")
        self.assertEqual(second.status, 200)
        second.readline()
        _, third = self.ask(chat_id="chat-0003")
        self.assertEqual(third.status, 429)
        for identity in ("RUN-1", *(i for i in list(self.helper.active) if i != "RUN-1")):
            self.stop(identity)
        self.ended(*state)


class Unconfirmed(Case):
    serial = True

    def test_never_reports_stopped_without_confirmation(self):
        real = chat.end_processes
        def unsure(*args, **kwargs):
            real(*args, **kwargs)
            return False

        self.plan(HANG)
        self.start()
        with patch.object(chat, "end_processes", unsure):
            _, response = self.ask()
            self.wait_for("pids")
            result = self.stop("RUN-1")[1]
            events = [json.loads(line) for line in response]
        self.assertEqual((result["status"], result["result"]),
                         ("Failed", "Could not confirm the process ended"))
        self.assertEqual(events[-1]["status"], "Failed")

    def test_internal_error_still_ends(self):
        self.plan(HANG)
        self.start()
        with patch.object(chat.Stream, "read", side_effect=RuntimeError("private detail")):
            events = self.events()
        self.assertEqual((events[-1]["status"], events[-1]["result"]), ("Failed", "Helper error"))
        self.assertNotIn("private detail", " ".join(self.logged) + json.dumps(events))
        self.assertTrue(gone([self.read("seen")["group"]]))

    def test_cleanup_checks_report_failure(self):
        with patch.object(chat, "processes", side_effect=OSError()):
            self.assertFalse(chat.end_processes(2 ** 22, {}, 0.1))


    def test_end_covers_every_specialist_of_the_run(self):
        self.plan(ANSWER)
        self.start()
        real = chat.Stream.read

        def read(stream, event):
            if event.get("type") == "result":
                stream.new_run("atlas_modeler", stream.run)  # A run the stream no longer holds.
            return real(stream, event)

        stream_class = type("Forgetful", (chat.Stream,), {"read": read})
        accepted = self.helper.accept({"chatId": "chat-0001", "scope": "Application/risk",
                                       "question": "q", "client": "claude"})
        events = []
        with patch.object(chat, "Stream", stream_class):
            self.helper.execute(accepted, lambda event: events.append(event) or True)
        self.assertEqual([e["status"] for e in events if e.get("id") == "RUN-2"], ["Failed"])
        self.assertNotIn("Running", [r["status"] for r in self.helper.runs.values()])


class HelperKilled(Case):
    def test_sigkill_of_the_helper_leaves_nothing(self):
        self.plan({**HANG, "child": "group"})
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        process = subprocess.Popen(
            [sys.executable, "-B", str(SCRIPT), "--data", "synthetic", "--no-open",
             "--port", str(self.port), "--origin", ORIGIN],
            env={**self.environ, "ATLAS_URL": self.atlas.url}, text=True,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        self.addCleanup(process.wait)
        self.addCleanup(process.kill)
        self.addCleanup(process.stdout.close)
        token = None
        for line in process.stdout:
            if found := re.search(rf"#chat={self.port}\.([0-9a-f]{{64}})$", line.strip()):
                self.assertTrue(line.startswith(f"Open: {self.atlas.url}/#chat="))
                token = found[1]
                break
        self.helper = type("Remote", (), {"token": token})
        _, response = self.ask()
        response.readline()
        pids = self.wait_for("pids")
        work = Path(self.read("seen")["cwd"]).parent
        self.addCleanup(shutil.rmtree, work, True)
        process.kill()
        process.wait()
        self.assertTrue(gone(pids), "a process remains")

    def test_sigint_stops_runs_and_cleans_up(self):
        self.plan(HANG)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        process = subprocess.Popen(
            [sys.executable, "-B", str(SCRIPT), "--data", "synthetic", "--no-open",
             "--port", str(self.port), "--origin", ORIGIN],
            env={**self.environ, "ATLAS_URL": self.atlas.url}, text=True,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        self.addCleanup(process.kill)
        self.addCleanup(process.stdout.close)
        for line in process.stdout:
            if line.startswith("Open: "):
                break
        self.helper = type("Remote", (), {"token": line.strip().rsplit(".", 1)[1]})
        _, response = self.ask()
        response.readline()
        pids = self.wait_for("pids")
        work = Path(self.read("seen")["cwd"]).parent
        process.send_signal(signal.SIGINT)
        events = [json.loads(line) for line in response]
        self.assertEqual(events[-1]["result"], "End not observed")
        self.assertEqual(process.wait(15), 0)
        self.assertTrue(gone(pids))
        self.assertFalse(work.exists())


class Opening(Case):
    serial = True

    def test_link_never_reaches_process_arguments(self):
        browser = self.directory / "browser"
        browser.write_text(f"#!{sys.executable}\nimport sys\nfrom pathlib import Path\n"
                           "Path(__file__).with_suffix('.txt').write_text(repr(sys.argv))\n")
        browser.chmod(0o700)
        opened, real = [], subprocess.run

        def run(command, *args, **kwargs):
            if command[0] != "/usr/bin/osascript":
                return real(command, *args, **kwargs)
            opened.append((command, kwargs["input"]))

        environ = {**self.environ, "BROWSER": f"{browser} %s", "ATLAS_URL": self.atlas.url}
        for platform, expected in (("darwin", 1), ("linux", 0)):
            opened.clear()
            output = io.StringIO()
            with patch.dict(os.environ, environ, clear=True), \
                    patch.object(subprocess, "run", run), \
                    patch.object(os, "popen", side_effect=AssertionError("shell opener")), \
                    patch.object(sys, "platform", platform), \
                    patch.object(webbrowser, "_tryorder", None), \
                    patch.object(signal, "signal"), \
                    patch.object(chat.Server, "serve_forever"), \
                    contextlib.redirect_stdout(output), contextlib.redirect_stderr(io.StringIO()):
                chat.serve(["--data", "synthetic", "--port", "0"])
            link = re.search(r"Open: (\S+)", output.getvalue())[1]
            self.assertFalse((self.directory / "browser.txt").exists(), platform)
            self.assertEqual(opened, [(["/usr/bin/osascript"], f'open location "{link}"')]
                             * expected, platform)


class Tools(Case):
    def call(self, *calls):
        requests = [{"jsonrpc": "2.0", "id": 1, "method": "initialize",
                     "params": {"protocolVersion": "2025-06-18"}},
                    {"jsonrpc": "2.0", "method": "notifications/initialized"},
                    {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
                    {"jsonrpc": "2.0", "id": 3, "method": "resources/list"},
                    *({"jsonrpc": "2.0", "id": 4 + i, "method": "tools/call",
                       "params": {"name": name, "arguments": arguments}}
                      for i, (name, arguments) in enumerate(calls))]
        result = subprocess.run(
            [sys.executable, "-I", "-B", str(SCRIPT), "mcp", "--atlas", self.atlas.url],
            input="".join(json.dumps(r) + "\n" for r in requests), text=True,
            capture_output=True, timeout=30, check=True)
        replies = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertEqual(replies[0]["result"]["protocolVersion"], "2025-06-18")
        self.assertEqual([t["name"] for t in replies[1]["result"]["tools"]], list(chat.TOOLS))
        self.assertTrue(all(t["annotations"]["readOnlyHint"]
                            for t in replies[1]["result"]["tools"]))
        self.assertEqual(replies[2]["error"]["code"], -32601)
        return [(r["result"]["content"][0]["text"], r["result"]["isError"]) for r in replies[3:]]

    def test_three_read_only_tools(self):
        found, record, trace, inward = self.call(
            ("find_records", {"text": "risk"}),
            ("inspect_record", {"key": "Application/risk"}),
            ("trace_relationships", {"key": "Application/risk", "direction": "out"}),
            ("trace_relationships", {"key": "Application/trading#api", "direction": "in"}))
        found = json.loads(found[0])
        self.assertEqual(found["refs"], ["Application/risk", "Application/risk#api"])
        record = json.loads(record[0])
        self.assertEqual((record["sequence"], record["selectedBy"]), (7, ["Contract/initial/0"]))
        self.assertIn("Application/risk#api", record["refs"])
        self.assertNotIn("Contract/initial/0", record["refs"])  # Not a record in this catalog.
        trace = json.loads(trace[0])
        self.assertEqual([(e["depth"], e["to"]) for e in trace["edges"]], [
            (1, "Application/risk#api"), (2, "Application/trading#api")])
        self.assertIn("missing path", trace["note"])
        self.assertEqual(len(json.loads(inward[0])["edges"]), 2)
        # One read for the whole run, and nothing else ever.
        self.assertEqual(self.atlas.requests, [("GET", "/api/explorer")])

    def test_results_keep_derivation_lifecycle_and_condition_target(self):
        lifecycle = {"status": "Published", "support": "Deprecated", "current": False}
        catalog = chat.Catalog({
            "sequence": 1,
            "records": [{"key": "Product/a", "kind": "Product", "lifecycle": lifecycle},
                        {"key": "Product/b", "kind": "Product"}],
            "edges": [{"from": "Product/a", "type": "REQUIRES", "to": "Product/b",
                       "properties": {"derived": True}},
                      {"from": "Product/a", "type": "PROVIDES", "to": "Product/b",
                       "properties": {"field": "x"}}],
            "conditions": [{"subject": "Product/a", "status": "Unknown",
                            "appliesTo": "provider", "provider": "Product/b"}]})
        record = catalog.inspect_record("Product/a")
        self.assertEqual(record["record"]["lifecycle"], lifecycle)
        self.assertEqual(catalog.find_records("Product/a")["records"][0]["lifecycle"], lifecycle)
        self.assertEqual(record["conditions"], [
            {"status": "Unknown", "appliesTo": "provider", "provider": "Product/b"}])
        for edges in (record["outgoing"], catalog.inspect_record("Product/b")["incoming"],
                      catalog.trace_relationships("Product/a", "out")["edges"]):
            self.assertEqual([e.get("derived") for e in edges], [True, None])
        texts = chat.prompts(chat.ROOT)
        for role, prompt in texts.items():
            self.assertIn("declared or derived", prompt, role)
            self.assertIn("result is truncated", prompt, role)

    def test_arguments_cannot_reach_paths_or_commands(self):
        results = self.call(
            ("inspect_record", {"key": "../../etc/passwd"}),
            ("inspect_record", {"key": "http://evil.example/"}),
            ("find_records", {"text": "$(touch x)", "kind": "; rm"}),
            ("trace_relationships", {"key": "Application/risk", "direction": "delete"}),
            ("write_record", {"key": "Application/risk"}),
            ("find_records", {"text": "a", "url": "http://evil.example"}))
        self.assertEqual([failed for _, failed in results], [True, True, False, True, True, True])
        self.assertEqual(set(self.atlas.requests), {("GET", "/api/explorer")})

    def test_results_are_bounded(self):
        records = [{"key": f"Product/p{i}", "kind": "Product", "name": "n" * 200,
                    "metadata": {"description": "d" * 500}} for i in range(400)]
        edges = [{"from": "Product/p0", "type": "PROVIDES", "to": r["key"]} for r in records]
        catalog = chat.Catalog({"sequence": 1, "records": records, "edges": edges})
        for result in (catalog.find_records("n"), catalog.inspect_record("Product/p0"),
                       catalog.trace_relationships("Product/p0", "both")):
            self.assertLessEqual(len(json.dumps(result)), chat.RESULT_LIMIT)
            self.assertTrue(result["truncated"])
            shown = json.dumps({k: v for k, v in result.items() if k != "refs"})
            self.assertEqual([r for r in result["refs"] if r not in shown], [])


@unittest.skipUnless(os.environ.get("ATLAS_CHAT_REAL_CLI") and shutil.which("claude"),
                     "set ATLAS_CHAT_REAL_CLI=1 to check the installed claude")
class InstalledClaude(Case):
    """No sign-in, no model: a temporary config directory, dummy keys and a closed port."""

    def first_event(self, settings=None, stored=None, sources=True):
        root = Path(tempfile.mkdtemp(dir=self.directory))
        config, work = root / "config", root / "work"
        config.mkdir()
        work.mkdir()
        if settings:
            key_helper = config / "key-helper"
            key_helper.write_text(f"#!/bin/sh\ntouch '{config}/helper-ran'\necho sk-ant-dummy\n")
            key_helper.chmod(0o700)
            (config / "settings.json").write_text(json.dumps({
                "apiKeyHelper": str(key_helper), "env": {"ANTHROPIC_API_KEY": "sk-ant-dummy"}}))
        if stored:
            (config / ".claude.json").write_text(json.dumps({"primaryApiKey": stored}))
        roles = ("orchestrator", *chat.SPECIALISTS)
        command = chat.claude_command(shutil.which("claude"), chat.prompts(chat.ROOT),
                                      dict.fromkeys(roles, "sonnet"), self.atlas.url)
        if not sources:
            at = command.index("--setting-sources")
            del command[at:at + 2]
        env = {**chat.environment({**os.environ, "ANTHROPIC_API_KEY": "sk-ant-dummy"}),
               "CLAUDE_CONFIG_DIR": str(config), "ANTHROPIC_BASE_URL": "http://127.0.0.1:9"}
        process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                   stderr=subprocess.DEVNULL, cwd=work, env=env, text=True)
        try:
            process.stdin.write("probe")
            process.stdin.close()
            event = next(e for e in map(json.loads, process.stdout) if e.get("subtype") == "init")
        finally:
            process.kill()
            process.wait()
            process.stdout.close()
        return event, (config / "helper-ran").exists()

    def test_keys_are_not_used(self):
        event, ran = self.first_event(settings=True)
        self.assertEqual((event["apiKeySource"], ran), ("none", False))
        stream = chat.Stream({"id": "RUN-1", "sessionRef": ""}, chat.Catalog(CATALOG), None)
        stream.read(event)  # The installed CLI's first event passes every check.
        # Control: without our flag the same settings are used.
        self.assertNotEqual(self.first_event(settings=True, sources=False)[0]["apiKeySource"],
                            "none")
        # A stored Console key is reported, and the helper refuses the run.
        event, _ = self.first_event(stored="sk-ant-dummy-stored")
        with self.assertRaisesRegex(chat.Unsafe, "API key"):
            chat.Stream({}, chat.Catalog(CATALOG), None).read(event)


def parallel():
    """Each test has its own directory and random ports. Tests that patch the module run last."""
    def flatten(suite):
        for test in suite:
            yield from flatten(test) if isinstance(test, unittest.TestSuite) else [test]

    def run(test):
        output = io.StringIO()
        result = unittest.TextTestRunner(stream=output, verbosity=1).run(test)
        return result, output.getvalue()

    tests = list(flatten(unittest.defaultTestLoader.loadTestsFromModule(sys.modules[__name__])))
    started = time.monotonic()
    with ThreadPoolExecutor(8) as pool:
        results = list(pool.map(run, [t for t in tests if not getattr(t, "serial", False)]))
    results += [run(t) for t in tests if getattr(t, "serial", False)]
    failed = [output for result, output in results if not result.wasSuccessful()]
    skipped = sum(len(result.skipped) for result, _ in results)
    print(*failed, sep="\n")
    print(f"{len(tests)} tests, {len(failed)} failed, {skipped} skipped, "
          f"{time.monotonic() - started:.1f}s")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(parallel())
