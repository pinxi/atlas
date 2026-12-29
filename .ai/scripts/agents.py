"""Manage versioned Atlas role definitions and their local client registrations."""

import argparse
import re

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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("list")
    for action in ("show", "create", "update"):
        cmd = commands.add_parser(action)
        cmd.add_argument("role")
        if action == "create":
            cmd.add_argument("purpose", nargs="?", default="")
        if action == "update":
            cmd.add_argument("file", type=Path)
    args = parser.parse_args()
    try:
        if args.action == "list":
            return inventory()
        role = args.role
        path = definition(role)
        if path.is_symlink():
            raise ValueError("Expected a regular role definition")
        if args.action == "create":
            if role in registered_roles() or role in tomllib.loads(ROUTING.read_text())["roles"]:
                raise ValueError(f"Role already in use: {role}")
            title = role.replace("_", " ").title()
            purpose = args.purpose.strip() or "Describe the assigned responsibility before registration."
            with path.open("x") as stream:
                stream.write(f"# {title}\n\nApply {SCOPE}.\n\n{purpose}\n\nReturn findings to the caller. Never delegate.\n")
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
