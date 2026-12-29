"""Read the Claude and Codex account limits from the installed clients. Keep only the windows."""
from datetime import datetime, timedelta, timezone
import json
import re
import subprocess
import threading
from zoneinfo import ZoneInfo

NAMES = {"Current session": "5-hour", "Current week (all models)": "7-day"}
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
LINE = re.compile(r"(Current (?:session|week)[^:]*): (\d+(?:\.\d+)?)% used(?: · resets (.+) \(([\w/+-]+)\))?")
RESET = re.compile(r"(?:([A-Z][a-z]{2}) (\d+)(?:, (\d{4}))?(?: at|,) )?(\d+)(?::(\d\d))?(am|pm)")


def window(name, used, resets=None):
    if not isinstance(used, (int, float)) or not 0 <= used <= 100:
        used = None
    return dict(name=name, usedPercent=used, resetsAt=resets and resets.astimezone(timezone.utc).isoformat(timespec="seconds"))


def reset_time(text, zone, now):
    """Claude leaves out the year, or the whole date, when it is the current one."""
    found = RESET.fullmatch(text or "")
    if not found:
        return None
    month, day, year, hour, minute, half = found.groups()
    try:
        local = now.astimezone(ZoneInfo(zone))
        value = local.replace(hour=int(hour) % 12 + 12 * (half == "pm"), minute=int(minute or 0), second=0, microsecond=0)
        if month:
            return value.replace(year=int(year or local.year), month=MONTHS.index(month) + 1, day=int(day))
        return value if value > local else value + timedelta(days=1)
    except (ValueError, KeyError, OSError):
        return None


def parse_claude(messages, now):
    text = ""
    for message in messages:
        report = message.get("usage_report")
        if report:  # Newer versions send the rows. Their reset times need no parsing.
            rows = (report.get("rate_limits") or {}).get("limits")
            if rows is None:
                raise ValueError("Claude reported no limits")
            found = []
            for row in rows:
                scope = row.get("scope") or {}
                label = next((scope[k]["display_name"] for k in ("model", "surface") if scope.get(k)), "")
                name = {"session": "5-hour", "weekly": "7-day"}.get(row["group"], row["group"])
                resets = row.get("resets_at") and datetime.fromisoformat(row["resets_at"])
                found.append(window(name + (f", {label}" if label else ""), row.get("percent"), resets))
            return found
        if message.get("type") == "assistant":
            text += "\n".join(c.get("text", "") for c in message["message"]["content"]) + "\n"
    found = []
    for line in text.splitlines():
        match = LINE.fullmatch(line.strip())
        if match:
            title, used, resets, zone = match.groups()
            label = re.sub(r"Current week \((.+?)(?: only)?\)", r"7-day, \1", title)
            found.append(window(NAMES.get(title, label), float(used), reset_time(resets, zone, now)))
    if not found:
        raise ValueError("Claude reported no limits")
    return found


def claude(now):
    """The /usage command answers without a model request. No settings, hooks or MCP servers load."""
    done = subprocess.run(["claude", "-p", "/usage", "--output-format", "stream-json", "--verbose", "--no-session-persistence",
                           "--setting-sources", "", "--strict-mcp-config"],
                          capture_output=True, text=True, timeout=30, stdin=subprocess.DEVNULL)
    messages = []
    for line in done.stdout.splitlines():
        try:
            messages.append(json.loads(line))
        except ValueError:
            continue
    return parse_claude(messages, now)


def parse_codex(result):
    by_id = result.get("rateLimitsByLimitId") or {"codex": result["rateLimits"]}
    found = []
    for key, limit in by_id.items():
        for row in filter(None, (limit.get("primary"), limit.get("secondary"))):
            minutes = row.get("windowDurationMins")
            name = "Limit" if not minutes else f"{minutes // 1440}-day" if minutes % 1440 == 0 else f"{minutes / 60:g}-hour"
            resets = row.get("resetsAt") and datetime.fromtimestamp(row["resetsAt"], timezone.utc)
            found.append(window(name if key == "codex" else f"{name}, {limit.get('limitName') or key}", row.get("usedPercent"), resets))
    if not found:
        raise ValueError("Codex reported no limits")
    return found


def codex(now):
    """Ask the installed app-server. It starts no conversation."""
    with subprocess.Popen(["codex", "app-server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, text=True) as server:
        timer = threading.Timer(30, server.kill)
        timer.start()

        def send(**message):
            server.stdin.write(json.dumps(message) + "\n")
            server.stdin.flush()
        try:
            send(id=1, method="initialize", params=dict(clientInfo=dict(name="atlas", version="1")))
            for line in server.stdout:
                message = json.loads(line)
                if message.get("id") in (1, 2) and "error" in message:
                    raise ValueError("Codex refused the limits request")  # Its text can name the account.
                if message.get("id") == 1:
                    send(method="initialized")
                    send(id=2, method="account/rateLimits/read")
                elif message.get("id") == 2:
                    return parse_codex(message["result"])
            raise ValueError("Codex stopped before it answered")
        finally:
            timer.cancel()
            server.kill()


def capture(path, readers=None):
    """Save each client's reading. One that fails keeps its last reading, which then ages."""
    saved = load(path)
    failed = []
    for client, read in (readers or {"claude": claude, "codex": codex}).items():
        now = datetime.now(timezone.utc)
        try:
            saved[client] = dict(readAt=now.isoformat(timespec="seconds"), windows=read(now))
        except (OSError, ValueError, KeyError, TypeError, AttributeError, subprocess.SubprocessError) as error:
            reason = error if type(error) is ValueError else type(error).__name__
            failed.append(f"{client} limits not read: {reason}")
    path.parent.mkdir(exist_ok=True)
    draft = path.with_suffix(".tmp")
    draft.write_text(json.dumps(saved, indent=1) + "\n")
    draft.replace(path)
    return failed


def load(path):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return {}
