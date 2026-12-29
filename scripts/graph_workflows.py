"""Exercise one read-only development assignment per role in signed-in clients."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess
import tempfile
import tomllib

from dev_graph import sources, trace
from graph_clients import CLIENTS, ROOT, codex_command, policies


QUESTIONS = {
    "orchestrator": "Who owns the first prerequisite and what should be verified before routing?",
    "discovery": "Which revision does the source confirm and where is coverage missing?",
    "modeler": "Explain the dependency direction and what the commit proves.",
    "migration": "Sequence the change and identify a stop condition.",
    "product": "Does the run establish acceptance of the current task? Explain.",
    "engineer": "Name the regression check to repeat and explain why.",
    "frontend": "Which view needs a regression check and why?",
    "test": "Which focused check should run now and what would justify broader testing?",
    "walkthrough": "Reconstruct the dependent path and identify an unverified claim.",
    "challenger": "Can the evidence establish current coverage? Give a counterexample.",
}


def fixture():
    path, sha = "web/Impact.tsx", secrets.token_hex(20)
    work = {"tasks": [
        dict(id="T-1", version=2, status="In progress", owner="atlas_engineer", dependsOn=[]),
        dict(id="T-2", version=1, status="Backlog", owner="atlas_frontend", dependsOn=["T-1"])],
        "activity": [{"item": {"id": "T-1", "version": 1}}]}
    run = dict(id="RUN-8", agent="atlas_engineer", client="codex", commit=sha,
               workedOn=[{"id": "T-1", "version": 1}], status="Finished",
               checks=[dict(id="test_impact", outcome="Unknown")])
    graph = trace(path, sources(path, {sha: ["T-1"]}, work, [run]))
    # Only source facts enter the packet. Exclude prior assessments and run results.
    keys = ("task", "currentVersion", "inputVersion", "owner", "run", "checkId")
    return dict(file=path, anchors=graph["anchors"], dependentPaths=graph["dependentPaths"],
                evidence=[{k: r[k] for k in keys} for r in graph["evidence"]])


def assignment(client, role, shell, graph):
    definition = (ROOT / f".ai/agents/atlas_{role}.md").read_text().split("\n---\n", 1)[-1]
    scope = (ROOT / ".ai/policies/ATLAS_PRODUCT_SCOPE.md").read_text()
    prompt = ("A bounded synthetic development access check. No dispatch, writes or external "
              "lookups. Role and scope are supplied in full. "
              "Cite the first eight characters of the commit, both task IDs and the run ID. "
              "Answer in at most 60 words. " + QUESTIONS[role])
    if shell:
        prompt += " Run exactly one command, cat evidence.json, with no additional tools."
    else:
        prompt += " No tools. Supplied evidence follows. " + json.dumps(graph)
    settings = tomllib.loads((ROOT / ".ai/routing.toml").read_text())
    route = settings["roles"][role]
    if client not in settings["data"]["synthetic"]:
        raise ValueError("Synthetic route unavailable")
    if client == "codex":
        registration = tomllib.loads((ROOT / f".codex/agents/atlas-{role}.toml").read_text())
        instructions = registration["developer_instructions"] + "\n" + definition + "\n" + scope
        cmd = codex_command(*route[:2], shell=shell)
        return cmd + ["-c", "developer_instructions=" + json.dumps(instructions), "-"], prompt
    name = "atlas-" + role
    profile = {name: {"description": "Atlas development check", "prompt": definition + "\n" + scope,
                      "tools": ["Bash"] if shell else []}}
    cmd = ["claude", "--print", "--agent", name, "--agents", json.dumps(profile),
           "--model", route[2], "--effort", route[3], "--no-session-persistence",
           "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands",
           "--output-format", "stream-json", "--verbose", "--permission-mode", "dontAsk",
           "--tools", "Bash" if shell else ""]
    if shell:
        cmd += ["--allowedTools", "Bash(cat evidence.json)"]
    return cmd, prompt


def verify(client, shell, events, sha):
    if client == "claude":
        blocks = [c for e in events if e["type"] == "assistant" for c in e["message"]["content"]]
        calls = [c for c in blocks if c["type"] == "tool_use"]
        results = [c for e in events if e["type"] == "user"
                   for c in e["message"]["content"] if c["type"] == "tool_result"]
        end = events[-1]
        if (end["type"] != "result" or end.get("subtype") != "success" or end.get("is_error")
                or end.get("permission_denials") or len(calls) != int(shell) or len(results) != len(calls)
                or shell and (calls[0]["name"] != "Bash" or calls[0]["input"]["command"] != "cat evidence.json"
                              or results[0]["tool_use_id"] != calls[0]["id"] or results[0].get("is_error")
                              or sha not in str(results[0]["content"]))):
            raise ValueError("Unexpected Claude tools or failure")
        answer = end["result"]
    else:
        items = [e["item"] for e in events if e["type"] == "item.completed"]
        calls = [i for i in items if i["type"] not in ("agent_message", "reasoning", "error")]
        if (events[-1]["type"] != "turn.completed" or len(calls) != int(shell)
                or any(i["type"] != "command_execution" or i["exit_code"] != 0
                       or shlex.split(i["command"])[-1] != "cat evidence.json"
                       or sha not in i["aggregated_output"] for i in calls)):
            raise ValueError("Unexpected Codex tools or failure")
        answer = [i["text"] for i in items if i["type"] == "agent_message"][-1]
    if sha[:8] not in answer or not {"T-1", "T-2", "RUN-8"} <= set(re.findall(r"\b(?:T|RUN)-\d+\b", answer)):
        raise ValueError("Missing evidence reference")


def probe(row, graph):
    client, role, access = row
    shell = access in ("Bash", "inherited shell")
    sha = graph["anchors"][0]["sha"]
    cmd, prompt = assignment(client, role, shell, graph)
    with tempfile.TemporaryDirectory() as directory:
        if shell:
            Path(directory, "evidence.json").write_text(json.dumps(graph))
        run = subprocess.run(cmd, input=prompt, text=True, cwd=directory, capture_output=True,
                             timeout=180, check=True, env={**os.environ,
                             "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1", "ENABLE_TOOL_SEARCH": "false"})
        verify(client, shell, [json.loads(line) for line in run.stdout.splitlines() if line], sha)
    return hashlib.sha256((ROOT / f".ai/agents/atlas_{role}.md").read_bytes()).hexdigest()[:12]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--client", choices=CLIENTS)
    parser.add_argument("--role", choices=QUESTIONS)
    parser.add_argument("--fixture", action="store_true",
                        help="Return synthetic graph facts for a native session without launching clients")
    args = parser.parse_args()
    if args.fixture:
        print(json.dumps(fixture(), indent=2))
        return 0
    rows = [row for row in policies(ROOT) if (not args.client or row[0] == args.client)
            and (not args.role or row[1] == args.role)]
    if not rows:
        parser.error("No role matched")
    graph = fixture()
    failed, limited = False, set()
    for row in rows:
        if row[0] in limited:
            print("UNVERIFIED", *row, "rate limited", flush=True)
            continue
        try:
            print("PASS", *row, probe(row, graph), flush=True)
        except (OSError, subprocess.SubprocessError, ValueError, KeyError, IndexError, TypeError) as exc:
            reason = type(exc).__name__
            if isinstance(exc, subprocess.CalledProcessError) and "429" in (exc.stdout + exc.stderr):
                limited.add(row[0])
                reason = "rate limited"
            print("UNVERIFIED", *row, reason, flush=True)
            failed = True
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
