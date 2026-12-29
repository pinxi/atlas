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


def retired(role):
    return definition(role).with_suffix(".md.retired")


def role_files(role):
    paths = [definition(role), retired(role)]
    for client in CLIENTS:
        path = client_path(role, client)
        paths += [path, disabled(path)]
    return paths


def transition(role, action, new=None, dry_run=False, approved=False):
    """Preview the same bounded set of edits that apply will perform."""
    files = role_files(role)
    routed = tomllib.loads(ROUTING.read_text())["roles"]
    deleting = action == "delete"
    source = retired(role) if deleting else definition(role)
    if not source.is_file() or any(path.is_symlink() for path in files):
        raise ValueError(f"Expected a regular {source}")
    if new and (new in routed or any(path.exists() or path.is_symlink() for path in role_files(new))):
        raise ValueError(f"Destination already in use: {new}")
    references = re.compile(r"\batlas[_-]" + role + r"\b")
    active = [Path("AGENTS.md"), Path("CLAUDE.md"), *Path(".ai/skills").glob("*/SKILL.md"),
              *Path(".ai/policies").glob("*.md"), *DEFINITIONS.glob("*.md")]
    for folder, suffix in CLIENTS.values():
        active.extend(folder.glob(f"*{suffix}"))
    for path in active:
        if path not in files and references.search(path.read_text()):
            raise ValueError(f"Review active reference in {path} before {action}")
    changes = {}
    if deleting:
        if role in routed or definition(role).exists() or role in registered_roles():
            raise ValueError("Cannot delete an active role")
        if not approved and not dry_run:
            raise ValueError("Deleting a retired role requires --approve-delete")
        for path in files:
            if path.exists():
                changes[path] = None
    else:
        if retired(role).exists():
            raise ValueError("Conflicting retired definition")
        if role in routed:
            target = ROUTING.read_text()
            line = rf"(?m)^{role}\s*=.*\n?"
            replacement = lambda m: m[0].replace(role, new, 1) if new else ""
            changed, count = re.subn(line, replacement, target)
            if count != 1 or set(tomllib.loads(changed)["roles"]) != (routed.keys() - {role}) | ({new} if new else set()):
                raise ValueError("Review route before changing it")
            changes[ROUTING] = changed
        for client in CLIENTS:
            validate_refs(role, client)
            path = client_path(role, client)
            off = disabled(path)
            if path.exists() and off.exists():
                raise ValueError(f"Duplicate registration for {client}")
            if path.exists() or off.exists():
                validate_native(role, client, path if path.exists() else off)
        if new:
            for old, dest in zip(files, role_files(new)):
                if old.exists():
                    changes[dest] = references.sub(lambda m: m[0][:6] + new, old.read_text())
                    changes[old] = None
        else:
            changes[retired(role)] = source.read_text()
            changes[source] = None
            for client in CLIENTS:
                path = client_path(role, client)
                if path.exists():
                    changes[disabled(path)] = path.read_text()
                    changes[path] = None
    before = {p: p.read_text() if p.exists() else None for p in changes}
    for path, text in changes.items():
        print("remove" if text is None else "write", path)
    if dry_run:
        return
    try:
        for path, text in changes.items():
            if text is None:
                path.unlink()
            else:
                path.write_text(text)
    except BaseException:
        for path, text in before.items():
            if text is None:
                path.unlink(missing_ok=True)
            else:
                path.write_text(text)
        raise



def active_capture(config):
    """Review enabled capture settings and executable hooks in project configuration."""
    if isinstance(config, list):
        return any(active_capture(value) for value in config)
    if not isinstance(config, dict) or config.get("enabled") is False:
        return False
    for key, value in config.items():
        if not value or (isinstance(value, dict) and value.get("enabled") is False):
            continue
        key = key.lower().replace("-", "_")
        if key in ("capture", "auto_capture", "autocapture", "automatic_capture"):
            if isinstance(value, dict):
                if value.get("enabled") or value.get("connectors"):
                    return True
            else:
                return True
        if key in ("command", "args", "url") and re.search(
                r"\bcapture\b|context[-_]graph|sessions[-_]graph|bolt://", str(value), re.I):
            return True
        if active_capture(value):
            return True
    return False


def check(selected):
    sys.path.insert(0, str(Path("scripts").resolve()))
    from graph_clients import CLAUDE, policies

    routed = tomllib.loads(ROUTING.read_text())["roles"]
    if selected and selected not in routed:
        raise ValueError(f"Unknown active role {selected}")
    if registered_roles() != routed.keys():
        raise ValueError("Check role routing against native registrations")
    for client, (folder, suffix) in CLIENTS.items():
        for path in folder.glob(f"*{suffix}"):
            if suffix == ".toml":
                identity = tomllib.loads(path.read_text()).get("name", "")
                role = identity.removeprefix("atlas_")
            else:
                names = re.findall(r"^name: (.*)$", path.read_text().partition("\n---\n")[0], re.M)
                if len(names) != 1:
                    raise ValueError(f"Missing or duplicate identity in {path}")
                role = names[0].removeprefix("atlas-")
            if role not in routed or path != client_path(role, client):
                raise ValueError(f"Unexpected or duplicate identity in {path}")
        for link in SKILLS[client].iterdir():
            if link.is_symlink() and not (link / "SKILL.md").samefile(
                    Path(".ai/skills", link.name, "SKILL.md")):
                raise ValueError(f"Broken skill {link}")
    for path in map(Path, (".codex/config.toml", ".claude/settings.json", ".mcp.json")):
        if path.exists():
            parse = tomllib.loads if path.suffix == ".toml" else json.loads
            if active_capture(parse(path.read_text())):
                raise ValueError(f"Check for automatic capture in {path}")
    # Enforce the same access matrix used by the native graph probes.
    for client, role, access in policies(Path.cwd()):
        if not selected or selected == role:
            print(role, client, access)
    for role, route in routed.items():
        if (len(route) != 4 or not all(isinstance(s, str) and s.strip() for s in route)
                or any(value not in ("low", "medium", "high") for value in route[1::2])):
            raise ValueError(f"Invalid route for {role}")
        for client in CLIENTS:
            path = client_path(role, client)
            validate_native(role, client, path)
            validate_refs(role, client)
            if disabled(path).exists():
                raise ValueError(f"Conflicting registration for {role}")
            if role == "challenger" and re.search(
                    r"atlas-graph|dev_graph\.py|bolt://|mcp__|graph_clients\.py",
                    definition(role).read_text() + path.read_text()):
                raise ValueError("Challenger must only use supplied evidence")
            if role not in CLAUDE:
                if client == "codex":
                    keys = tomllib.loads(path.read_text()).keys()
                    if keys != {"name", "description", "developer_instructions"}:
                        raise ValueError(f"Review access for {path}")
                else:
                    lines = path.read_text().partition("\n---\n")[0].splitlines()
                    if len(lines) != 4 or lines[-1] != "tools: Read, Grep, Glob":
                        raise ValueError(f"Review access for {path}")
    print(f"Validated {len(routed)} roles in both clients")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("list")
    commands.add_parser("check").add_argument("selected", nargs="?")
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
    for action in ("rename", "retire", "delete"):
        cmd = commands.add_parser(action)
        cmd.add_argument("role")
        cmd.add_argument("--dry-run", action="store_true")
        if action == "rename":
            cmd.add_argument("new")
        if action == "delete":
            cmd.add_argument("--approve-delete", action="store_true")
    args = parser.parse_args()
    try:
        if args.action == "check":
            return check(args.selected)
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
        if args.action in ("rename", "retire", "delete"):
            return transition(role, args.action, getattr(args, "new", None), args.dry_run,
                              getattr(args, "approve_delete", False))
        if args.action == "create":
            if retired(role).exists() or role in registered_roles() or role in tomllib.loads(ROUTING.read_text())["roles"]:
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
