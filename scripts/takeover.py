"""Show in one short page where the other assistant stopped.

    python scripts/takeover.py codex     Codex is out of quota, another assistant continues
    python scripts/takeover.py claude    Claude is out of quota, another assistant continues
    python scripts/takeover.py gemini    Antigravity (Gemini) is out of quota, another assistant continues

Reads the local session logs, so it works even when the other assistant hit its
limit before writing anything down. Nothing leaves this computer.
"""
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HOME = Path.home()
CHUNK = 8 << 20
MAX_READ = 256 << 20
SECRET = re.compile(
    r"(?i)(gh[pousr]_\w{16,}|github_pat_\w+|sk-[\w-]{16,}|eyJ[\w-]{20,}[\w.-]*|bearer\s+\S{12,}"
    r"|(?:username|password|passwort|token|secret)\s*[=:]\s*\S+|https?://\S+/(?:live|movie|series)/\S+)"
)


def git(*args, cwd=ROOT):
    exe = "git"
    bundled = HOME / ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/git/cmd/git.exe"
    if os.name == "nt" and bundled.exists():
        exe = str(bundled)
    run = subprocess.run([exe, *args], cwd=cwd, capture_output=True, encoding="utf-8", errors="replace")
    return run.stdout.strip()


def clean(text, limit):
    text = re.sub(r"<(environment_context|system-reminder)>.*?</\1>", "", text, flags=re.S)
    text = SECRET.sub("[entfernt]", " ".join(text.split()))
    return text if len(text) <= limit else text[:limit] + " …"


def newest_first(path):
    """Yield parsed log lines from the end without loading a huge file."""
    with path.open("rb") as log:
        position = log.seek(0, 2)
        stop = max(0, position - MAX_READ)
        rest = []
        while position > stop:
            size = min(CHUNK, position - stop)
            position -= size
            log.seek(position)
            block = log.read(size)
            if b"\n" not in block:
                rest.append(block)
                continue
            head, *lines = block.split(b"\n")
            lines[-1] += b"".join(reversed(rest))
            rest = [head]
            for line in reversed(lines):
                try:
                    yield json.loads(line)
                except ValueError:
                    continue
        if position == 0 and rest:
            try:
                yield json.loads(b"".join(reversed(rest)))
            except ValueError:
                pass


def texts(content):
    if isinstance(content, str):
        return content
    return " ".join(part.get("text", "") for part in content or [] if isinstance(part, dict))


def codex_event(entry):
    data = entry.get("payload") or {}
    kind = data.get("type")
    if kind == "task_complete" and data.get("error"):
        return "stop", str(data["error"].get("message", "")) if isinstance(data["error"], dict) else str(data["error"])
    if entry.get("type") != "response_item":
        return None
    if kind == "message" and data.get("role") in ("user", "assistant"):
        return data["role"], texts(data.get("content"))
    if kind in ("function_call", "custom_tool_call", "local_shell_call"):
        return "tool", str(data.get("arguments") or data.get("input") or data.get("action") or "")
    return None


def claude_event(entry):
    if entry.get("isMeta") or entry.get("isSidechain") or entry.get("isCompactSummary"):
        return None
    if entry.get("type") not in ("user", "assistant"):
        return None
    content = (entry.get("message") or {}).get("content")
    if entry.get("isApiErrorMessage"):
        return "stop", texts(content)
    if entry["type"] == "user":
        if isinstance(content, list) and any(p.get("type") == "tool_result" for p in content if isinstance(p, dict)):
            return None
        return "user", texts(content)
    said = texts(content)
    if said.strip():
        return "assistant", said
    for part in content or []:
        if isinstance(part, dict) and part.get("type") == "tool_use":
            detail = part.get("input") or {}
            return "tool", f"{part.get('name')}: {detail.get('description') or detail.get('file_path') or ''}"
    return None


def gemini_event(entry):
    """Antigravity transcript step (CLI and IDE share the format)."""
    kind = entry.get("type")
    content = entry.get("content")
    if entry.get("status") == "ERROR":
        return "stop", str(content or entry.get("error") or "Fehler")
    if kind == "USER_INPUT" and entry.get("source") == "USER_EXPLICIT":
        text = str(content or "")
        found = re.search(r"<USER_REQUEST>(.*?)</USER_REQUEST>", text, re.S)
        return "user", (found.group(1) if found else text).strip()
    if kind != "PLANNER_RESPONSE":
        return None
    if content:
        return "assistant", str(content)
    calls = entry.get("tool_calls") or []
    if calls and isinstance(calls[0], dict):
        name = calls[0].get("name") or calls[0].get("tool_name") or ""
        args = calls[0].get("args") or calls[0].get("arguments") or ""
        return "tool", f"{name}: {str(args)[:200]}"
    return None


def sessions(agent):
    if agent == "gemini":
        # Antigravity CLI (agy) and IDE keep one transcript per conversation.
        found = [p for base in ("antigravity-cli", "antigravity")
                 for p in (HOME / ".gemini" / base / "brain").glob("*/.system_generated/logs/transcript.jsonl")]
    elif agent == "codex":
        found = (HOME / ".codex/sessions").rglob("*.jsonl")
    else:
        slug = re.sub(r"[^A-Za-z0-9]", "-", str(ROOT))
        found = (p for folder in (HOME / ".claude/projects").glob("*")
                 if folder.name == slug or folder.name.endswith("dado-player") for p in folder.glob("*.jsonl"))
    return sorted(found, key=lambda p: p.stat().st_mtime, reverse=True)


def story(agent, path):
    read = {"codex": codex_event, "claude": claude_event, "gemini": gemini_event}[agent]
    entries = newest_first(path)
    orders, replies, tools, stop = [], [], [], None
    for entry in entries:
        event = read(entry)
        if not event or not clean(event[1], 9):
            continue
        kind, text = event
        stamp = str(entry.get("timestamp") or entry.get("created_at") or "")[5:16].replace("T", " ")
        if kind == "user":
            # Injected notices are no orders from Tarik.
            if text.lstrip().startswith(("<", "# AGENTS.md", "[Image", "Caveat:")):
                continue
            orders.append(f"[{stamp}] {clean(text, 900 if orders else 2000)}")
            if len(orders) == 4:
                break
        elif kind == "stop":
            stop = stop or f"[{stamp}] {clean(text, 220)}"
        elif kind == "assistant" and len(replies) < 4:
            replies.append(f"[{stamp}] {clean(text, 700)}")
        elif kind == "tool" and len(tools) < 4 and not orders:
            tools.append(f"[{stamp}] {clean(text, 260)}")
    return orders[::-1], replies[::-1], tools[::-1], stop


def section(title, lines):
    if lines:
        print(f"\n## {title}")
        print("\n".join(lines))


def open_tasks():
    text = (ROOT / "TASKS.md").read_text(encoding="utf-8")
    current = text.partition("## In Arbeit")[2].partition("\n## ")[0]
    result = []
    for block in re.split(r"\n(?=### )", current):
        pending = [clean(line, 400) for line in block.splitlines() if line.startswith("- [ ]")]
        if block.strip().startswith("###") and pending:
            result += [block.strip().splitlines()[0], *pending]
    return result


def checkouts():
    result = []
    for block in git("worktree", "list", "--porcelain").split("\n\n"):
        fields = dict(line.partition(" ")[::2] for line in block.splitlines())
        folder = fields.get("worktree")
        if not folder or not Path(folder).exists():
            continue
        branch = fields.get("branch", "detached").removeprefix("refs/heads/")
        changed = git("status", "--short", cwd=folder).splitlines()
        ahead = git("rev-list", "--count", "origin/main..HEAD", cwd=folder) or "?"
        result.append(f"- {branch}: {folder} · {ahead} Commits vor main · letzter: {git('log', '-1', '--format=%h %s (%cr)', cwd=folder)}")
        result += [f"    uncommittet {line}" for line in changed[:12]]
        if len(changed) > 12:
            result.append(f"    … {len(changed) - 12} weitere")
    return result


def main():
    if len(sys.argv) != 2 or sys.argv[1].lower() not in ("codex", "claude", "gemini"):
        sys.exit("Aufruf: python scripts/takeover.py codex|claude|gemini  (wessen Kontingent leer ist)")
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    agent = sys.argv[1].lower()
    print(f"# Übernahme von {agent.capitalize()} · {time.strftime('%d.%m.%Y %H:%M')} (Zeiten im Log: UTC)")
    for path in sessions(agent)[:6]:
        orders, replies, tools, stop = story(agent, path)
        if not orders:
            continue
        section("Tariks letzte Aufträge, neuester unten", orders)
        section("Letzte Meldungen", replies)
        section("Letzte Schritte", tools)
        section("Abbruch", [stop] if stop else [])
        break
    else:
        print("\nKeine Sitzung gefunden. TASKS.md und Git zeigen den Stand.")
    section("Offen in TASKS.md", open_tasks())
    section("Arbeitszweige", checkouts())
    print("\nJetzt weiterarbeiten: zuletzt offenen Auftrag im passenden Zweig fortsetzen. Nichts davon erneut recherchieren.")


if __name__ == "__main__":
    main()
