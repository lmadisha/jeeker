"""Check types when a Claude Code turn ends, where the session changed TypeScript.

Issue work happens in worktrees beside the folder a session starts in, so the
folders come from the session's tool calls. A folder counts only if TypeScript
changed there since the session first named it. That keeps another task's
unfinished work out of the message.
"""

from contextlib import suppress
from datetime import datetime
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time


def git(folder, *args):
    return os.fsdecode(subprocess.run(["git", *args], cwd=folder, capture_output=True).stdout)


def mtime(path, parents=False):
    with suppress(FileNotFoundError, NotADirectoryError):
        return path.stat().st_mtime
    return mtime(path.parent, parents=True) if parents else float("-inf")


def last_change(folder):
    base = git(folder, "merge-base", "HEAD", "origin/develop").strip() or "HEAD"
    diff = git(folder, "diff", "--name-only", "--no-renames", "-z", base, "--", "*.ts", "*.tsx")
    other = git(folder, "ls-files", "--others", "--exclude-standard", "-z", "--", "*.ts", "*.tsx")
    return max((mtime(folder / name, True) for name in (diff + other).split("\0") if name), default=float("-inf"))


def read_transcript(data):
    start, calls, turn, prompt = None, [], 0, data.get("prompt_id")
    with suppress(OSError), open(data.get("transcript_path") or "", encoding="utf-8", errors="replace") as lines:
        for line in lines:
            try:
                entry = json.loads(line)
                stamp = datetime.fromisoformat(entry["timestamp"].replace("Z", "+00:00")).timestamp()
                start = stamp if start is None else start
                if entry.get("type") == "user" and prompt and entry.get("promptId") == prompt:
                    turn, prompt = len(calls), None
                elif entry.get("type") == "assistant" and isinstance(entry["message"]["content"], list):
                    calls.extend((stamp, "\n".join(map(str, block["input"].values())))
                                 for block in entry["message"]["content"]
                                 if isinstance(block, dict) and block.get("type") == "tool_use")
            except (KeyError, TypeError, AttributeError, ValueError, OverflowError, OSError):
                continue
    return start, calls, turn


def main():
    data = json.load(sys.stdin)
    tasks = data.get("background_tasks") or []
    if data.get("stop_hook_active") or any(t.get("type") in ("subagent", "workflow", "teammate") for t in tasks):
        return 0
    project = Path(os.environ.get("CLAUDE_PROJECT_DIR") or ".").resolve()
    cwd = Path(data.get("cwd") or project).resolve()
    folders = [Path(line[9:]) for line in git(project, "worktree", "list", "--porcelain").splitlines()
               if line.startswith("worktree ")]
    deepest = next((path for path in (cwd, *cwd.parents) if path in folders), project)
    builders = [t.get("command") or "" for t in tasks if t.get("type") == "shell"]
    pending = []
    for folder in folders:
        pattern = re.compile(rf"(?<![\w-]){re.escape(folder.name)}(?![\w-])")
        # While a builder still runs there, types may be half done.
        if not folder.is_dir() or any("codex" in cmd and pattern.search(cmd) for cmd in builders):
            continue
        # Touched after a check passes, so nothing runs again until TypeScript changes.
        cache = folder / "node_modules/.cache/typecheck-on-stop"
        if (changed := last_change(folder)) > mtime(cache):
            pending.append((folder, pattern, cache, changed))

    start, calls, turn = read_transcript(data) if pending else (None, [], 0)
    errors = []
    for folder, pattern, cache, changed in pending:
        since = start
        if folder not in (project, deepest):
            # This turn must name it, and the change must be newer than its first naming in the session.
            named = [(index, stamp) for index, (stamp, inputs) in enumerate(calls) if pattern.search(inputs)]
            if not named or named[-1][0] < turn:
                continue
            since = named[0][1]
        if since is not None and changed < since:
            continue
        started = time.time()
        result = subprocess.run(["/usr/bin/env", "pnpm", "typecheck"], cwd=folder, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, text=True, errors="replace")
        if result.returncode:
            errors.extend((f"Types do not pass in {folder}:", *result.stdout.splitlines()[-30:]))
        else:
            cache.parent.mkdir(parents=True, exist_ok=True)
            cache.touch()
            os.utime(cache, (started, started))
    if errors:
        print(*errors, "Fix this before finishing. If a module cannot be found, run pnpm install "
              "in that folder first. If another session is working in that folder, "
              "change nothing there and say so.", sep="\n", file=sys.stderr)
    return 2 if errors else 0


sys.exit(main())
