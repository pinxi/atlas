"""Check local native role names against agents/routing.toml from the repo root."""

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


def main():
    roles = tomllib.loads(Path("agents/routing.toml").read_text())["roles"]
    failed = False
    for role in roles:
        codex = registration(Path(f".codex/agents/atlas-{role}.toml"), f"atlas_{role}")
        claude = registration(Path(f".claude/agents/atlas-{role}.md"), f"atlas-{role}")
        print(f"{role}  Codex: {codex}  Claude: {claude}")
        failed |= codex != f"atlas_{role}" or claude != f"atlas-{role}"
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
