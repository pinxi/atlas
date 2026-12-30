"""Usage counts from this repository's own Claude Code and Codex session files. Text is never kept."""
from datetime import datetime
import json
import os
from pathlib import Path
import re

from atlas_status import git

FORMAT = 1  # Raise it when a summary changes, so every file is read again.
CLAUDE = Path(os.getenv("CLAUDE_CONFIG_DIR") or Path.home() / ".claude") / "projects"
CODEX = Path(os.getenv("CODEX_HOME") or Path.home() / ".codex")
CHATS = Path.home() / ".local/state/atlas-chat/sessions"
COUNTS = ("requests", "inputTokens", "cachedTokens", "outputTokens", "toolCalls", "toolFailures")


def folders(repository):
    """The repository's checkouts. A session elsewhere belongs to another project."""
    listed = git(repository, "worktree", "list", "--porcelain").splitlines()
    return [Path(line[9:]) for line in listed if line.startswith("worktree ")]


def inside(cwd, roots):
    return bool(cwd) and any(Path(os.path.realpath(cwd)).is_relative_to(os.path.realpath(root)) for root in roots)


def records(path, *kinds):
    """Parsed lines that can matter. The text match only avoids parsing the rest."""
    with path.open(errors="replace") as lines:
        for line in lines:
            if any(kind in line for kind in kinds):
                try:
                    row = json.loads(line)
                except ValueError:
                    continue  # The client may still be writing the last line.
                if isinstance(row, dict):
                    yield row


def summary(**fields):
    return dict(dict.fromkeys(COUNTS, 0), model=None, effort=None, startedAt=None, endedAt=None, **fields)


def saw(entry, at):
    if at:
        at = datetime.fromisoformat(at).isoformat()
        entry["startedAt"] = min(filter(None, (entry["startedAt"], at)))
        entry["endedAt"] = max(filter(None, (entry["endedAt"], at)))


def claude(path, session):
    entry, answered = summary(session=session), set()
    for row in records(path, '"assistant"', '"tool_result"'):
        message = row.get("message")
        if row.get("type") not in ("assistant", "user") or not isinstance(message, dict):
            continue
        saw(entry, row.get("timestamp"))
        if row["type"] == "user":
            blocks = message.get("content")
            for block in blocks if isinstance(blocks, list) else []:
                if block.get("type") == "tool_result":
                    entry["toolCalls"] += 1
                    entry["toolFailures"] += bool(block.get("is_error"))
        elif message.get("model") != "<synthetic>" and message.get("id") not in answered:
            answered.add(message.get("id"))  # One response spans several lines that repeat its usage.
            usage = message.get("usage") or {}
            cached = usage.get("cache_read_input_tokens") or 0
            entry["requests"] += 1
            entry["inputTokens"] += (usage.get("input_tokens") or 0) + cached + (usage.get("cache_creation_input_tokens") or 0)
            entry["cachedTokens"] += cached
            entry["outputTokens"] += usage.get("output_tokens") or 0
            entry["model"] = message.get("model") or entry["model"]
            entry["effort"] = row.get("effort") or entry["effort"]
    return entry


def codex(path, head):
    entry = summary(session=head.get("session_id") or head["id"])
    for row in records(path, '"token_usage_record"', '"turn_context"', '"item_completed"'):
        body = row.get("payload") or {}
        if row.get("type") == "turn_context":
            entry["model"], entry["effort"] = body.get("model"), body.get("effort")
        elif row.get("type") == "token_usage_record" and body.get("thread_id") == head["id"]:
            usage = body["usage"]
            entry["requests"] += 1
            entry["inputTokens"] += usage["input_tokens"]
            entry["cachedTokens"] += usage["cached_input_tokens"]
            entry["outputTokens"] += usage["output_tokens"]
        elif body.get("type") == "item_completed" and "status" in (body.get("item") or {}):
            entry["toolCalls"] += 1
            entry["toolFailures"] += body["item"]["status"] == "failed"
        else:
            continue
        saw(entry, row.get("timestamp"))
    return entry


def first(path, key):
    """The first value of one top-level field."""
    return next((row[key] for row in records(path, f'"{key}"') if row.get(key)), None)


def claude_files(roots, chats):
    """Each file with its session. Folder names are ambiguous, so the recorded folder decides."""
    names = [re.sub(r"[^A-Za-z0-9]", "-", str(root)) for root in roots]
    for folder in CLAUDE.iterdir() if CLAUDE.is_dir() else ():
        if any(folder.name.startswith(name) for name in names):
            for path in folder.glob("*.jsonl"):
                yield path, path.stem, roots
    for session in chats:
        folder = CLAUDE / re.sub(r"[^A-Za-z0-9]", "-", str(CHATS / session))
        if (folder / f"{session}.jsonl").is_file():
            yield folder / f"{session}.jsonl", session, [CHATS / session]


def load(repository, store, chats=()):
    """One row per session with its subagents added in. Unchanged files are not read again."""
    try:
        saved = json.loads(store.read_text())
        saved = saved["files"] if saved["format"] == FORMAT else {}
    except (OSError, ValueError, KeyError, TypeError):
        saved = {}
    roots, kept, found = folders(repository), {}, {}

    def read(client, path, summarize):
        try:
            stat = path.stat()
            stamp = [stat.st_size, stat.st_mtime_ns]
            old = saved.get(str(path))
            entry = old["summary"] if old and old["stamp"] == stamp else summarize()
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return  # A client changed its format or removed the file. Leave the session unknown.
        if not entry:
            return  # Another project. Not even its path is kept.
        kept[str(path)] = dict(stamp=stamp, summary=entry)
        if not entry["startedAt"]:
            return
        main = path.stem.endswith(entry["session"])
        row = found.setdefault(f"{client}/{entry['session']}", summary())
        for name in COUNTS:
            row[name] += entry[name]
        for name in ("model", "effort"):
            row[name] = (entry[name] or row[name]) if main else row[name] or entry[name]
        saw(row, entry["startedAt"])
        saw(row, entry["endedAt"])

    for path, session, allowed in claude_files(roots, chats):
        def summarize():
            return claude(path, session) if inside(first(path, "cwd"), allowed) else None
        read("claude", path, summarize)
        if str(path) in kept:
            for part in (path.parent / session / "subagents").rglob("*.jsonl"):
                read("claude", part, lambda: claude(part, session))
    for folder in ("sessions", "archived_sessions"):
        for path in (CODEX / folder).rglob("rollout-*.jsonl"):
            def summarize():
                with path.open() as lines:
                    head = json.loads(lines.readline())["payload"]
                return codex(path, head) if inside(head.get("cwd"), roots) else None
            read("codex", path, summarize)
    if kept != saved:
        try:
            store.parent.mkdir(exist_ok=True)
            partial = store.with_suffix(f".{os.getpid()}")
            partial.write_text(json.dumps(dict(format=FORMAT, files=kept)))
            partial.replace(store)
        except OSError:
            pass  # A read-only sandbox reads everything again next time.
    return found
