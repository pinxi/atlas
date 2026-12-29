"""Manage versioned Atlas role definitions and their local client registrations."""

import argparse
import json
import re
import sys
from pathlib import Path
import tomllib


def registration(path, expected):
    try:
        text = path.read_text()
        if path.suffix == ".toml":
            valid = tomllib.loads(text).get("name") == expected
        else:
            header, end, _ = text.partition("\n---\n")
            valid = end and header.startswith("---\n") and f"name: {expected}" in header.splitlines()
    except FileNotFoundError:
        return "MISSING"
    except (OSError, ValueError):
        return "INVALID"
    return expected if valid else "INVALID"


DEFINITIONS = Path(".ai/agents")
ROUTING = Path(".ai/routing.toml")
CLIENTS = {"codex": (Path(".codex/agents"), ".toml"), "claude": (Path(".claude/agents"), ".md")}
SCOPE = ".ai/policies/ATLAS_PRODUCT_SCOPE.md"


def definition(role):
    if not re.fullmatch(r"[a-z][a-z0-9_]*", role):
        raise ValueError("Use a lowercase role without the atlas_ prefix")
    return DEFINITIONS / f"atlas_{role}.md"


def client_path(role, client):
    folder, suffix = CLIENTS[client]
    return folder / f"atlas-{role}{suffix}"


def registered_roles():
    return {p.stem.removeprefix("atlas-") for folder, suffix in CLIENTS.values()
            for p in folder.glob(f"atlas-*{suffix}")}


def inventory():
    routed = tomllib.loads(ROUTING.read_text())["roles"]
    registered = registered_roles()
    failed = False
    for role in [*routed, *sorted(registered - routed.keys())]:
        codex = registration(client_path(role, "codex"), f"atlas_{role}")
        claude = registration(client_path(role, "claude"), f"atlas-{role}")
        extra = "" if role in routed else "  UNROUTED"
        print(f"{role}  Codex: {codex}  Claude: {claude}{extra}")
        failed |= bool(extra) or codex != f"atlas_{role}" or claude != f"atlas-{role}"
    return int(failed)



GRAPH = "atlas-graph"
SKILLS = {"codex": Path(".agents/skills"), "claude": Path(".claude/skills")}


def skill_link(client, name, action):
    if not re.fullmatch(r"[a-z][a-z0-9-]*", name):
        raise ValueError("Invalid skill name")
    target = Path(".ai/skills", name)
    link = SKILLS[client] / name
    expected = Path("../..") / target
    if not (target / "SKILL.md").is_file():
        raise ValueError(f"Missing skill {name}")
    if link.is_symlink() and link.readlink() != expected:
        raise ValueError(f"Unexpected skill target {link}")
    if action == "register":
        if not link.is_symlink():
            link.symlink_to(expected, target_is_directory=True)
    elif link.is_symlink():
        for role in registered_roles():
            if client_path(role, client).exists() and f"../skills/{name}/" in definition(role).read_text():
                raise ValueError(f"{role} still references {name}")
        link.unlink()
    print(link)


def validate_refs(role, client):
    text = definition(role).read_text()
    if SCOPE not in text or not Path(SCOPE).is_file():
        raise ValueError(f"Missing product scope for {role}")
    names = re.findall(r"\.\./skills/([a-z0-9-]+)/SKILL\.md", text)
    if role != "challenger" and GRAPH not in names:
        raise ValueError(f"Missing graph guidance for {role}")
    for name in names:
        skill = SKILLS[client] / name / "SKILL.md"
        if not skill.samefile(Path(".ai/skills", name, "SKILL.md")):
            raise ValueError(f"Invalid skill {skill}")


def validate_native(role, client, path):
    text = path.read_text()
    shared = str(definition(role))
    if client == "codex":
        data = tomllib.loads(text)
        valid = data.get("name") == "atlas_" + role and shared in data.get("developer_instructions", "")
    else:
        header, end, body = text.partition("\n---\n")
        valid = end and f"name: atlas-{role}" in header.splitlines() and (
            path.samefile(shared) if role == "challenger" else shared in body)
    if not valid or (path.is_symlink() and (client, role) != ("claude", "challenger")):
        raise ValueError(f"Wrong registration or shared reference in {path}")


def disabled(path):
    return path.with_name(path.name + ".disabled")


def register(role, client, enable):
    path = client_path(role, client)
    off = disabled(path)
    if path.exists() and off.exists():
        raise ValueError(f"Conflicting registrations for {path}")
    if enable:
        validate_refs(role, client)
    if path.exists() or off.exists():
        active = path if path.exists() else off
        validate_native(role, client, active)
        if enable != path.exists():
            active.rename(path if enable else off)
    elif enable:
        sys.path.insert(0, str(Path("scripts").resolve()))
        from graph_clients import CLAUDE
        if role in CLAUDE:
            raise ValueError(f"Restore {path} from Git to preserve its permissions")
        instructions = (f"Read {definition(role)} and follow it. Never delegate. "
                        "Use supplied evidence only for restricted assignments.")
        description = f"Atlas {role.replace('_', ' ')} specialist."
        if client == "codex":
            text = (f'name = "atlas_{role}"\ndescription = "{description}"\n'
                    f'developer_instructions = "{instructions}"\n')
        else:
            text = (f"---\nname: atlas-{role}\ndescription: {description}\n"
                    f"tools: Read, Grep, Glob\n---\n\n{instructions}\n")
        with path.open("x") as stream:
            stream.write(text)
    if enable:
        roles = tomllib.loads(ROUTING.read_text())["roles"]
        if role not in roles:
            with ROUTING.open("a") as stream:
                stream.write(f"{role} = {json.dumps(roles['product'])}\n")
    print(path)



def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("list")
    skill = commands.add_parser("skill")
    skill.add_argument("action_name", choices=("register", "unregister"))
    skill.add_argument("client", choices=CLIENTS)
    skill.add_argument("name")
    for action in ("show", "create", "update", "register", "unregister"):
        cmd = commands.add_parser(action)
        cmd.add_argument("role")
        if action in ("register", "unregister"):
            cmd.add_argument("client", choices=CLIENTS)
        if action == "create":
            cmd.add_argument("purpose", nargs="?", default="")
        if action == "update":
            cmd.add_argument("file", type=Path)
    args = parser.parse_args()
    try:
        if args.action == "list":
            return inventory()
        if args.action == "skill":
            return skill_link(args.client, args.name, args.action_name)
        role = args.role
        path = definition(role)
        if path.is_symlink():
            raise ValueError("Expected a regular role definition")
        if args.action in ("register", "unregister"):
            return register(role, args.client, args.action == "register")
        if args.action == "create":
            if role in registered_roles() or role in tomllib.loads(ROUTING.read_text())["roles"]:
                raise ValueError(f"Role already in use: {role}")
            title = role.replace("_", " ").title()
            purpose = args.purpose.strip() or "Describe the assigned responsibility before registration."
            with path.open("x") as stream:
                stream.write(f"# {title}\n\nApply {SCOPE}.\nUse [atlas-graph](../skills/atlas-graph/SKILL.md) with supplied evidence.\n\n{purpose}\n\nReturn findings to the caller. Never delegate.\n")
        elif args.action == "show":
            print(path.read_text(), end="")
            return 0
        elif args.action == "update":
            old = path.read_text()
            new = args.file.read_text()
            if SCOPE not in new or not new.strip():
                raise ValueError(f"Keep the shared principles reference to {SCOPE}")
            if role == "challenger" and new.partition("\n---\n")[:2] != old.partition("\n---\n")[:2]:
                raise ValueError("Keep the tool-free Challenger registration unchanged")
            path.write_text(new)
        print(path)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    raise SystemExit(main())
