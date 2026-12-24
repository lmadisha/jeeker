"""Exercise the Stop hook with real Git worktrees and a fake pnpm."""

from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

HOOK = Path(__file__).with_name("typecheck-on-stop.sh").resolve()
START, LOOK, CHANGE, TURN = range(1767225600, 1767225604)
ERROR = "apps/api typecheck: src/a.ts(1,1): error TS2322: test error"
ADVICE = (
    "Fix this before finishing. If a module cannot be found, run pnpm install "
    "in that folder first. If another session is working in that folder, "
    "change nothing there and say so."
)


def user(prompt, second):
    return {"type": "user", "promptId": prompt, "timestamp": stamp(second)}


def stamp(second):
    return f"2026-01-01T00:00:0{second - START}.000Z"


def tool(value):
    return {"type": "assistant", "timestamp": stamp(LOOK), "message": {"content": [
        {"type": "tool_use", "name": "Read", "input": {"args": [{"path": value}]}},
    ]}}


def fixture(root):
    folders = {name: root / name for name in ("main", "app-12", "app-123")}
    main = folders["main"]
    folders["nested"] = main / ".claude/worktrees/nested"
    main.mkdir()
    env = dict(os.environ, GIT_CONFIG_GLOBAL="/dev/null", GIT_CONFIG_NOSYSTEM="1",
               CLAUDE_PROJECT_DIR=str(main), PATH=f"{root}{os.pathsep}{os.environ['PATH']}")

    def git(*args, folder=main):
        return subprocess.check_output(["git", *args], cwd=folder, env=env,
                                       stderr=subprocess.PIPE, text=True)

    git("init", "--bare", str(root / "origin"))
    git("init", "-b", "develop")
    git("config", "user.name", "Hook Test")
    git("config", "user.email", "test@example.com")
    (main / ".gitignore").write_text("node_modules/\n.claude/worktrees/\n")
    (main / "src").mkdir()
    (main / "src/a.ts").write_text("export {};\n")
    git("add", ".")
    git("commit", "-m", "Initial tree")
    git("remote", "add", "origin", str(root / "origin"))
    git("push", "origin", "develop")
    for name in ("app-12", "app-123"):
        git("worktree", "add", "-b", name, str(folders[name]))

    log, transcript = root / "calls", root / "transcript.jsonl"
    pnpm = root / "pnpm"
    pnpm.write_text(f"""#!{sys.executable}
import json, sys, time
from pathlib import Path
with open({str(log)!r}, "a") as output:
    print(json.dumps([time.time(), str(Path.cwd()), *sys.argv[1:]]), file=output)
files = [*Path.cwd().rglob("*.ts"), *Path.cwd().rglob("*.tsx")]
if any("BROKEN" in path.read_text() for path in files):
    if "-s" not in sys.argv:
        print("packages/shared typecheck: Done\\n" * 40 + {ERROR!r})
    sys.exit(2)
""")
    pnpm.chmod(0o755)

    def change(mode="dirty", name="app-12", content="BROKEN", when=CHANGE):
        folder = folders[name]
        path = folder / (mode if "." in mode else "odd \n file.tsx" if mode == "untracked" else "src/a.ts")
        if mode == "renamed-committed":
            os.utime(path, (START, START))
            git("mv", "src/a.ts", "src/b.ts", folder=folder)
            path = folder / "src"
        elif mode.startswith("deleted"):
            path.unlink()
            path = folder / "src"
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content)
        if mode.endswith("committed"):
            git("add", ".", folder=folder)
            git("commit", "-m", "Change TypeScript", folder=folder)
        os.utime(path, (when, when))

    def check(label, names=(), failures=(), lines=None, cwd="main", **fields):
        if lines is None:
            lines = [user("current", START), tool("../app-12."), user("current", TURN)]  # the last is a tool result
        log.write_text("")
        transcript.write_text("".join((line if isinstance(line, str) else json.dumps(line))
                                      + "\n" for line in lines))
        data = dict(prompt_id="current", cwd=str(folders[cwd] / "src"),
                    transcript_path=str(transcript))
        data.update(fields)
        result = subprocess.run([str(HOOK)], input=json.dumps(data), cwd=main, env=env,
                                capture_output=True, text=True)
        runs = [json.loads(line) for line in log.read_text().splitlines()]
        calls = [run[1:] for run in runs]
        assert result.returncode == (2 if failures else 0), (
            f"{label}: exit {result.returncode}, calls={calls}, stderr={result.stderr!r}"
        )
        assert sorted(calls) == sorted([str(folders[name]), "typecheck"] for name in names), (
            f"{label}: expected pnpm typecheck in {names}, got {calls}"
        )
        assert not result.stdout, (label, result.stdout)
        if failures:
            for name in failures:
                assert f"Types do not pass in {folders[name]}:\n" in result.stderr, (label, result.stderr)
            assert result.stderr.count(ERROR) == len(failures), (label, result.stderr)
            assert result.stderr.splitlines()[-1] == ADVICE, (label, result.stderr)
        else:
            assert not result.stderr, (label, result.stderr)
        return [run[0] for run in runs]

    (folders["app-12"] / "node_modules").mkdir()
    return change, check, git


def exercise(case):
    with TemporaryDirectory() as temp:
        change, check, git = fixture(Path(temp).resolve())
        if case in ("dirty", "committed", "untracked", "without origin"):
            if case == "without origin":
                git("update-ref", "-d", "refs/remotes/origin/develop")
            change(case)
            check(case, ("app-12",), ("app-12",))
            if case == "dirty":
                check("failed check runs again", ("app-12",), ("app-12",))
        elif case.startswith(("deleted", "renamed")):
            change(case)
            check(case, ("app-12",))
        elif "." in case:
            change(case)
            check(f"only {case} changed", ("app-12",))
        elif case == "cache":
            cache = Path(temp) / "app-12/node_modules/.cache/typecheck-on-stop"
            change("untracked", content="export {};", when=START)
            change(content="export {};\n")
            ran_at, = check("file that equals develop, as after a merge", ("app-12",))
            marked_at = cache.stat().st_mtime
            assert marked_at <= ran_at, f"mark written too late: {marked_at} > {ran_at}"
            check("passing check is cached")
            change(content="export {};")
            os.utime(cache, (LOOK, LOOK))
            check("newer than cache", ("app-12",))
            # Types can also break through a file that no longer differs from develop.
            change(content="export {};\n")
            os.utime(cache, (LOOK, LOOK))
            check("file put back to develop's version", ("app-12",))
            check("passing check is cached again")
            change("src/new/added.ts", content="export {};", when=START)
            os.utime(cache, (START - 1, START - 1))
            check("file added by the branch", ("app-12",))
            (Path(temp) / "app-12/src/new/added.ts").unlink()
            check("added file is removed", ("app-12",))
            check("passing check is cached after a removal")
            change(content="export {};\n", when=START)
            change("tsconfig.base.json")
            os.utime(cache, (LOOK, LOOK))
            check("compiler settings changed", ("app-12",))
        elif case == "references":
            old = [user("previous", START), tool("~/dev/app-12/src")]
            current = [user("current", TURN)]
            change(when=START)
            check("only looked at")
            change()
            check("named only in earlier turn", lines=old + current)
            check("named again this turn", ("app-12",), ("app-12",),
                  lines=old + current + [tool("./app-12") | {"timestamp": stamp(TURN)}])
            check("missing prompt ID", ("app-12",), ("app-12",), lines=old)
            check("tool result and assistant text", lines=current + [
                tool("app-12") | {"type": "user"},
                {"type": "assistant", "message": {"content": "Use app-12"}},
            ])
            for name in ("app-123", "my-app-12", "app-12-old"):
                check(name, lines=current + [tool(name)])
        elif case == "background":
            change()
            for kind in ("subagent", "workflow", "teammate"):
                check(kind, background_tasks=[{"type": kind}])
            for command, active in (("cd ../app-12 && codex", True),
                                    ("codex -C ../app-123", False),
                                    ("cd ../app-12 && pnpm dev", False)):
                expected = () if active else ("app-12",)
                check(command, expected, expected,
                      background_tasks=[{"type": "shell", "command": command}])
            check("builder finished", ("app-12",), ("app-12",))
        elif case == "own":
            change(name="main", when=START)
            check("own change older than session", lines=[user("current", LOOK)])
            change(name="main")
            for label, fields, lines in (
                ("own folder", {}, [user("current", START), user("current", TURN)]),
                ("missing transcript", {"transcript_path": str(Path(temp) / "missing")}, []),
                ("invalid lines", {}, ["not JSON", "null", user("current", START)]),
            ):
                check(label, ("main",), ("main",), lines=lines, **fields)
            change()
            check("cwd worktree", ("main", "app-12"), ("main", "app-12"),
                  lines=[user("current", START)], cwd="app-12")
            check("already stopped", stop_hook_active=True)
            git("worktree", "add", "-b", "nested", ".claude/worktrees/nested")
            change(name="nested")
            check("nested cwd worktree", ("main", "nested"), ("main", "nested"),
                  lines=[user("current", START)], cwd="nested")
        else:
            for file in ("README.md", "docs/a.json", "package.json", "node_modules/ignored.ts"):
                change(file)
            check("nothing that the type check reads")
            change()
            change(name="app-123")
            check("both fail", ("app-12", "app-123"), ("app-12", "app-123"),
                  lines=[user("current", START), tool(["app-12", "app-123"])])
            shutil.rmtree(Path(temp) / "app-123")
            check("a worktree whose folder is gone", ("app-12",), ("app-12",))


if __name__ == "__main__":
    cases = ("dirty", "committed", "untracked", "without origin", "deleted", "deleted-committed",
             "renamed-committed", "tsconfig.base.json", "apps/api/tsconfig.json", "packages/i18n/en.json",
             "pnpm-lock.yaml", "cache", "references", "background", "own", "two folders")
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(exercise, cases))
    print("Typecheck Stop hook tests passed.")
