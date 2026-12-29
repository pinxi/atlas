"""Check the two native role sets offline or run an isolated public Docs MCP read."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import tomllib


ROOT = Path(__file__).resolve().parents[1]
DOCS = "https://mcp-docs.memgraph.com"
TOPICS = ("OPTIONAL MATCH", "MERGE", "EXPLAIN", "PROFILE")
CLIENTS = ("codex", "claude")
READ = {"Read", "Grep", "Glob"}
SHELL = READ | {"Bash"}
EDIT = SHELL | {"Write", "Edit"}
CLAUDE = {
    "product": READ, "discovery": READ, "migration": READ,
    "walkthrough": SHELL, "test": SHELL, "modeler": SHELL, "engineer": EDIT,
    "frontend": EDIT | {"mcp__mobbin__search_screens", "mcp__mobbin__search_flows"},
    "challenger": set(),
}
CLAUDE["orchestrator"] = SHELL | {f"Agent(atlas-{role})" for role in CLAUDE}


def policies(root):
    """Check declarations against design/ATLAS_AGENT_PARITY.md, not runtime grants."""
    skill = root / ".ai/skills/atlas-graph/SKILL.md"
    for folder in (".agents", ".claude"):
        if not (root / folder / "skills/atlas-graph/SKILL.md").samefile(skill):
            raise ValueError(f"Wrong shared skill in {folder}")
    roles = tomllib.loads((root / ".ai/routing.toml").read_text())["roles"]
    for role, expected in CLAUDE.items():
        shared = f".ai/agents/atlas_{role}.md"
        if role not in roles or not (root / shared).is_file():
            raise ValueError(f"Missing shared role or route for {role}")
        if role != "challenger" and "../skills/atlas-graph/SKILL.md" not in (root / shared).read_text():
            raise ValueError(f"Missing graph guidance for {role}")
        codex = tomllib.loads((root / f".codex/agents/atlas-{role}.toml").read_text())
        keys = {"name", "description", "developer_instructions"}
        if role == "challenger":
            keys.add("features")
            if codex.get("features") != dict.fromkeys(
                    ("shell_tool", "apps", "plugins", "memories", "request_permissions_tool"), False):
                raise ValueError("Check Codex Challenger restrictions")
        if (codex.keys() != keys or codex["name"] != "atlas_" + role
                or shared not in codex["developer_instructions"]):
            raise ValueError(f"Check Codex {role} registration")
        path = root / f".claude/agents/atlas-{role}.md"
        header, end, body = path.read_text().partition("\n---\n")
        lines = header.splitlines()
        linked = path.samefile(root / shared) if role == "challenger" else shared in body
        if (not end or len(lines) != 4 or lines[:2] != ["---", f"name: atlas-{role}"]
                or not lines[2].startswith("description: ") or not lines[3].startswith("tools: ")
                or not linked):
            raise ValueError(f"Check Claude {role} registration")
        tools = lines[3].removeprefix("tools: ")
        if (set() if tools == "[]" else set(tools.split(", "))) != expected:
            raise ValueError(f"Check Claude {role} tools")
        for client in CLIENTS:
            access = "inherited shell" if client == "codex" else (
                "Bash" if "Bash" in expected else "sanitized packet")
            if role == "challenger":
                access = "tool-free packet, blind first pass"
            yield client, role, access


def docs_command(client, model, effort):
    if client == "claude":
        config = {"mcpServers": {"memgraph-docs": {"type": "http", "url": DOCS}}}
        return ["claude", "--print", "--output-format", "stream-json", "--verbose",
                "--model", model, "--effort", effort, "--tools", "", "--setting-sources", "",
                "--disable-slash-commands", "--no-session-persistence", "--strict-mcp-config",
                "--mcp-config", json.dumps(config), "--permission-mode", "dontAsk",
                "--allowedTools", "mcp__memgraph-docs__search_docs",
                "--disallowedTools", "mcp__memgraph-docs__report_docs_issue",
                "--system-prompt", "Perform only the requested public documentation search."]
    return codex_command(model, effort) + [
        "-c", "mcp_servers.memgraph-docs.url=" + json.dumps(DOCS),
        "-c", 'mcp_servers.memgraph-docs.enabled_tools=["search_docs"]',
        "-c", 'mcp_servers.memgraph-docs.tools.search_docs.approval_mode="approve"', "-"]


def codex_command(model, effort, *, shell=False):
    cmd = ["codex", "exec", "--ephemeral", "--skip-git-repo-check", "--ignore-user-config",
           "--sandbox", "read-only", "--json", "-m", model,
           "-c", "model_reasoning_effort=" + json.dumps(effort),
           "-c", 'approval_policy="never"', "-c", 'web_search="disabled"',
           "-c", "agents.enabled=false", "--enable", "skip_host_skill_discovery"]
    if not shell:
        cmd.extend(["--disable", "shell_tool", "--disable", "unified_exec"])
    for feature in ("apps", "plugins", "hooks", "multi_agent",
                    "skill_search", "image_generation", "view_image", "memories",
                    "computer_use", "browser_use", "remote_plugin", "goals"):
        cmd.extend(["--disable", feature])
    return cmd


def source(client, events, arguments):
    """Accept one successful native MCP result. Never trust a model's claimed citation."""
    if client == "claude":
        calls = [c for e in events if e["type"] == "assistant" for c in e["message"]["content"]
                 if c["type"] == "tool_use"]
        results = [c for e in events if e["type"] == "user" for c in e["message"]["content"]
                   if c["type"] == "tool_result"]
        if (len(calls) != 1 or calls[0]["name"] != "mcp__memgraph-docs__search_docs"
                or calls[0]["input"] != arguments or len(results) != 1
                or results[0]["tool_use_id"] != calls[0]["id"] or results[0].get("is_error")
                or events[-1]["type"] != "result" or events[-1]["subtype"] != "success"
                or events[-1].get("is_error") or events[-1].get("permission_denials")):
            raise ValueError("Unexpected Claude response")
        content = results[0]["content"]
    else:
        start, = (i for i, e in enumerate(events) if e["type"] == "turn.started")
        calls = []
        for i, event in enumerate(events):
            if event["type"] not in ("item.started", "item.completed"):
                continue
            item = event["item"]
            if item["type"] in ("reasoning", "agent_message"):
                continue
            # Codex may emit startup diagnostics before beginning the requested turn.
            if i < start and item["type"] == "error":
                continue
            if (i < start or item["type"] != "mcp_tool_call" or item["server"] != "memgraph-docs"
                    or item["tool"] != "search_docs" or item["arguments"] != arguments):
                raise ValueError("Unexpected Codex activity")
            if event["type"] == "item.completed":
                calls.append(item)
        if (len(calls) != 1 or calls[0]["status"] != "completed"
                or calls[0]["result"].get("isError") or events[-1]["type"] != "turn.completed"):
            raise ValueError("Unexpected Codex response")
        content = calls[0]["result"]["content"]
    url = re.search(r"https://memgraph\.com/docs/database/[a-zA-Z0-9/#_-]+", str(content))
    if not url:
        raise ValueError("Missing public docs source")
    return url.group()


def docs(client, topic):
    settings = tomllib.loads((ROOT / ".ai/routing.toml").read_text())
    if client not in CLIENTS or topic not in TOPICS or client not in settings["data"]["synthetic"]:
        raise ValueError("Synthetic route unavailable")
    route = settings["roles"]["orchestrator"]
    model, effort = route[:2] if client == "codex" else route[2:]
    arguments = {"query": f"Cypher {topic}", "limit": 1, "product": "database"}
    prompt = ("Call memgraph-docs search_docs exactly once with these exact arguments. "
              "Return the first URL only. " + json.dumps(arguments))
    with tempfile.TemporaryDirectory() as work:
        run = subprocess.run(docs_command(client, model, effort), input=prompt, text=True,
                             cwd=work, capture_output=True, timeout=180, check=True,
                             env={**os.environ, "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1",
                                  "ENABLE_TOOL_SEARCH": "false"})
    return source(client, [json.loads(line) for line in run.stdout.splitlines() if line], arguments)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    probe = parser.add_subparsers().add_parser("docs", help="Run a live synthetic MCP search")
    probe.add_argument("client", choices=CLIENTS)
    probe.add_argument("topic", nargs="?", choices=TOPICS, default=TOPICS[0])
    args = parser.parse_args()
    if hasattr(args, "client"):
        try:
            print(args.client, "search_docs", docs(args.client, args.topic))
        except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, IndexError, AttributeError):
            parser.error("Docs search unverified. Check client access or use the public manual.")
    else:
        try:
            for row in policies(ROOT):
                print(*row)
        except (OSError, ValueError, KeyError) as error:
            parser.error(str(error))


if __name__ == "__main__":
    main()
