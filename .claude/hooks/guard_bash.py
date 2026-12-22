#!/usr/bin/env python3
# This reads command text. It cannot see through variables, aliases or scripts
# and stops mistakes, not an agent determined to get around it.
import json
import os
import re
import shlex
import signal
import subprocess
import sys
from urllib.parse import parse_qsl, unquote

PROTECTED = {"main", "master", "staging", "develop"}
TEXT_COMMANDS = set("git gh grep egrep rg echo printf cat head tail less wc sed awk sort diff ls cd".split())
DB_CLIENTS = set("psql dbmate pg_dump pg_dumpall pg_restore createdb dropdb".split())
LOCAL_HOSTS = {"", "localhost", "127.0.0.1", "::1", "host.docker.internal"}
GIT_GLOBAL_VALUES = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"}
COMMIT_VALUES = set("mFCctSu")
PREFIXES = set("! { if then elif else while until do time command builtin exec env sudo nohup xargs".split())
ASSIGNMENT = re.compile(r"[A-Za-z_]\w*=")
VARIABLE = re.compile(r"\$(?:[A-Za-z_]\w*|\{[^}]+\})")
URL = re.compile(r"postgres(?:ql)?://[^\s'\"<>]+", re.IGNORECASE)
SUBSTITUTION = re.compile(r"\x01(\d+)\x02")
PUNCTUATION = ";&|()<>"
QUOTED = {ord(char): chr(0xE000 + index) for index, char in enumerate(PUNCTUATION)}
UNQUOTE = {ord(value): key for key, value in QUOTED.items()}
HEREDOC = re.compile(r"""<<(-)?[ \t]*(['"]?)([\w.-]+)\2(?=$|[\s;&|()<>])""")
OPERATOR = re.compile(r"&>>?|[<>]+&|<>|>\||>+|<+|\|[|&]|&&|[;&|()]")
HEREDOC_BODY = re.compile(r"\x03(\d+)\x04")
OPEN_CASE = re.compile(r"\bcase\s+\S+\s+in\b(?!.*\besac\b)", re.DOTALL)
SHELLS = {"bash", "sh", "zsh"}
HOOK_REASON = "git hooks must not be skipped or moved. Fix the failing check instead."
PUSH_REASON = ("never push to main, master, staging or develop. "
               "Push the issue branch and open a pull request into develop.")
REMOTE_REASON = "only local databases are allowed here. Live databases change through the deploy pipeline."


def block(reason):
    print(f"Blocked: {reason}", file=sys.stderr)
    sys.exit(2)


def scan(raw, substitutions, bodies, start=0, closing="", quote=""):
    # Prepares a command for shlex. Each $(...) and heredoc body moves to a list and leaves a numbered
    # marker behind, quoted punctuation is disguised so it cannot split a command, and comments go.
    parts, pending = [], []
    index, depth = start, 0
    while index < len(raw):
        char = raw[index]
        if char == "\\" and quote != "'" and index + 1 < len(raw):
            if raw[index + 1] != "\n":
                parts.append(raw[index:index + 2].translate(QUOTED))
            index += 2
            continue
        if not quote and char == closing and depth == 0:
            # The ) after a case pattern does not close $(...).
            if closing != ")" or not OPEN_CASE.search("".join(parts)):
                break
        if char in "'\"" and quote in ("", char):
            quote = "" if quote else char
        elif quote != "'" and (raw.startswith("$(", index) or char == "`"):
            offset, end_char = (2, ")") if char == "$" else (1, "`")
            source, end = scan(raw, substitutions, bodies, index + offset, end_char)
            parts.append(f"\x01{len(substitutions)}\x02")
            substitutions.append((source, raw[index + offset:end]))
            index = end + 1
            continue
        elif not quote:
            if char == "#" and (index == start or raw[index - 1] in " \t\n" + PUNCTUATION):
                newline = raw.find("\n", index)
                index = len(raw) if newline == -1 else newline
                continue
            if char == "<" and (index == start or raw[index - 1] != "<"):
                match = HEREDOC.match(raw, index)
                if match:
                    pending.append((len(parts), match))
                    parts.append(match[0])
                    index = match.end()
                    continue
            if char == "\n":
                end = index + 1
                for part, match in pending:
                    indent = r"\t*" if match[1] else ""
                    terminator = re.compile(rf"^{indent}{re.escape(match[3])}(?:\r?\n|$)", re.M)
                    found = terminator.search(raw, end)
                    if not found:
                        break
                    body = raw[end:found.start()]
                    # Bash runs $(...) and backticks in the body unless the closing word is quoted.
                    live = "" if match[2] else scan(body, substitutions, bodies, quote="heredoc")[0]
                    markers = "".join(marker[0] for marker in SUBSTITUTION.finditer(live))
                    parts[part] = f"< \x03{len(bodies)}\x04{markers}"
                    bodies.append(body)
                    end = found.end()
                pending.clear()
                parts.append(" ; ")
                index = end
                continue
            if closing == ")" and char in "()":
                depth = max(0, depth + (1 if char == "(" else -1))
        parts.append(char.translate(QUOTED) if quote else char)
        index += 1
    return "".join(parts), index


def groups(source):
    lexer = shlex.shlex(source, posix=True, punctuation_chars=True)
    lexer.whitespace_split = True
    lexer.commenters = ""
    try:
        tokens = list(lexer)
    except ValueError:
        tokens = re.findall(r"[;&|()<>]+|[^\s;&|()<>]+", source.replace('"', "").replace("'", ""))
    group = []
    for token in tokens:
        if token.strip(PUNCTUATION):
            group.append(token)
            continue
        for operator in OPERATOR.findall(token):
            if "<" in operator or ">" in operator:
                group.append(operator)
            else:
                yield group, operator
                group = []
    yield group, ""


def path_from(folder, value):
    path = os.path.expanduser(os.path.expandvars(value))
    if path and path != "-" and "$" not in path and (folder or os.path.isabs(path)):
        return os.path.realpath(os.path.join(folder or "", path))


def ask_git(folder, *args):
    return subprocess.run(["git", "-C", folder, *args], stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, text=True).stdout.strip()


def checkout_of(folder):
    # A branch belongs to the whole checkout, not to one folder in it. A new worktree does not exist yet.
    return folder and (ask_git(folder, "rev-parse", "--show-toplevel") or folder)


def branch_at(folder, branches):
    folder = checkout_of(folder)
    if not folder or folder in branches:
        return branches.get(folder, "")
    return ask_git(folder, "symbolic-ref", "--quiet", "--short", "HEAD")


def check_hooks(subcommand, args):
    if subcommand in {"log", "grep", "show", "diff"}:
        return
    remaining = iter(args)
    for arg in remaining:
        if arg == "--":
            break
        if arg in ("--no-veri", "--no-verif", "--no-verify"):
            block(HOOK_REASON)
        if subcommand == "commit" and re.match(r"^-[^-]", arg):
            for index, flag in enumerate(arg[1:], start=1):
                if flag == "n":
                    block(HOOK_REASON)
                if flag in COMMIT_VALUES:
                    if index == len(arg) - 1 and flag not in "Su":
                        next(remaining, None)
                    break


def check_config(args):
    for index, arg in enumerate(args):
        if arg.lower() != "core.hookspath":
            continue
        before, after = args[:index], args[index + 1:]
        if set(before) & {"get", "get-all", "--get", "--get-all", "get-regexp", "--get-regexp"}:
            return
        if set(before) & {"unset", "--unset", "--unset-all"} or (after and after[0] != ".githooks"):
            block(HOOK_REASON)


def without_redirects(args, scripts, bodies):
    kept = []
    tokens = iter(args)
    for arg in tokens:
        if OPERATOR.fullmatch(arg) and ("<" in arg or ">" in arg):
            if kept and kept[-1].isdigit():
                kept.pop()
            target = next(tokens, "")
            if match := HEREDOC_BODY.match(target):
                scripts.append(bodies[int(match[1])])
            elif arg == "<<<":
                scripts.append(target.translate(UNQUOTE))
        else:
            kept.append(arg)
    return kept


def check_push(args, folder, branches):
    if any(
        arg.startswith(("--force", "+")) or arg == "--mirror" or re.fullmatch(r"-[A-Za-z]*f[A-Za-z]*", arg)
        for arg in args
    ):
        block("force pushes are not allowed. Push a new commit normally.")
    refspecs = [arg for arg in args if not arg.startswith("-")]
    if not any(arg.startswith("--repo=") for arg in args):
        refspecs = refspecs[1:]
    destinations = {re.sub(r"^(?:refs/)?heads/", "", ref.rsplit(":", 1)[-1]) for ref in refspecs}
    if destinations & PROTECTED or set(args) & {"--all", "--branches"}:
        block(PUSH_REASON)
    if all(ref in ("HEAD", "@") for ref in refspecs) and (branch := branch_at(folder, branches)) in PROTECTED:
        block(f"this folder is on {branch}. Switch to an issue branch before pushing.")


def checkout_branch(subcommand, args, folder, branches):
    # Remembers the branch that switch or checkout moves to. A checkout of files changes nothing.
    if not folder or "--" in args:
        return
    targets = [target for flag, target in zip(args, args[1:])
               if re.fullmatch(r"-[A-Za-z]*[bBcC]|--(?:force-)?create|--orphan", flag)]
    if not targets:
        targets = [arg for arg in args if arg == "-" or not arg.startswith("-")]
        if subcommand == "checkout" and targets and os.path.lexists(os.path.join(folder, targets[0])):
            return
    if len(targets) == 1:
        branches[checkout_of(folder)] = targets[0]


def check_git(args, folder, branches):
    options = iter(args)
    for arg in options:
        if not arg.startswith("-") or arg == "--":
            break
        option, equals, value = arg.partition("=")
        if option in GIT_GLOBAL_VALUES and not equals:
            value = next(options, "")
        if option == "-C" and value:
            folder = path_from(folder, value)
        if option == "-c":
            key, _, setting = value.partition("=")
            if key.lower() == "core.hookspath" and setting != ".githooks":
                block(HOOK_REASON)
    else:
        return
    subcommand, args = arg, list(options)
    check_hooks(subcommand, args)
    if subcommand == "config":
        check_config(args)
    elif subcommand == "push":
        check_push(args, folder, branches)
    elif subcommand in {"switch", "checkout"}:
        checkout_branch(subcommand, args, folder, branches)
    elif subcommand == "commit" and (branch := branch_at(folder, branches)) in PROTECTED:
        block(f"this folder is on {branch}. Create an issue branch named <type>/<issue>-<slug> first.")
    elif subcommand == "reset" and "--hard" in args:
        block("git reset --hard discards work. Ask the user first.")


def check_database(group, raw, has_command):
    names = list(map(os.path.basename, group)) if has_command else []
    clients = set(names) & DB_CLIENTS
    drop = "dropdb" in clients or ("dbmate" in clients and "drop" in group[names.index("dbmate") + 1:])
    if drop or (has_command and re.search(r"\bdrop\s+(?:database\b|schema\s+public\b)", raw, re.I)):
        block("dropping a database or schema is not allowed. Ask the user.")
    hosts = []
    group = [os.path.expandvars(arg) for arg in group]
    for url in URL.findall(" ".join(group)):
        location, _, query = url.split("://", 1)[1].partition("?")
        address = location.split("/", 1)[0].rsplit("@", 1)[-1]
        for entry in address.split(","):
            host, _, _ = entry[1:].partition("]") if entry.startswith("[") else entry.partition(":")
            hosts.append(host)
        hosts.extend(value for key, value in parse_qsl(query) if key in ("host", "hostaddr"))
    for index, arg in enumerate(group):
        if re.match(r"PGHOST(?:ADDR)?=", arg):
            hosts.append(arg.split("=", 1)[1])
        if not clients:
            continue
        if arg in ("-h", "--host"):
            hosts.extend(group[index + 1:index + 2])
        elif arg.startswith(("-h", "--host=")):
            hosts.append(arg.removeprefix("--host=") if arg.startswith("--") else arg[2:])
        conninfo = arg.removeprefix("--dbname=")
        if re.match(r"\w+\s*=", conninfo):
            settings = re.findall(r"(?:^|\s)host(?:addr)?\s*=\s*(?:'([^']*)'|(\S*))", conninfo)
            hosts.extend(quoted or plain for quoted, plain in settings)
    if clients and re.search(r"\bsslmode\s*=\s*'?(?:require\b|verify-)", " ".join(group), re.IGNORECASE):
        block(REMOTE_REASON)
    for host in ",".join(hosts).split(","):
        host = unquote(os.path.expandvars(host)).lower()
        if host not in LOCAL_HOSTS and not host.startswith("/") and not VARIABLE.fullmatch(host):
            block(REMOTE_REASON)


def check_rm(args, folder, session):
    options = args[:args.index("--")] if "--" in args else args
    if not any(arg == "--recursive" or re.fullmatch(r"-[A-Za-z]*[rR][A-Za-z]*", arg) for arg in options):
        return
    targets = (session, os.path.realpath(os.path.expanduser("~")))
    for index, arg in enumerate(args):
        if index < len(options) and arg.startswith("-"):
            continue
        if arg == "*" or arg.endswith("/*"):
            arg = arg[:-1] or "."
        path = path_from(folder, arg)
        if path and any(os.path.commonpath([path, target]) == path for target in targets):
            block("this would delete the home folder or the project folder. Name a specific subfolder.")


def shell_scripts(args, inputs):
    # What a shell will run: its -c text, or its input when it has neither -c nor a script file.
    from_stdin = False
    options = iter(args)
    for flag in options:
        if re.fullmatch(r"-[A-Za-z]*c[A-Za-z]*", flag):
            return [next(options, "")]
        if flag == "--":
            return inputs if from_stdin or next(options, None) is None else []
        if flag == "-" or not flag.startswith(("-", "+")):
            return inputs if from_stdin or flag == "-" else []
        flags = flag[1:] if not flag.startswith("--") else ""
        from_stdin |= flag.startswith("-") and "s" in flags
        if flags.endswith(("o", "O")) or flag == "--emulate":
            next(options, None)
    return inputs


def check_command(raw, folder, session, branches, substitutions, bodies, source=None):
    # eval and bash -c can receive markers made by an outer scan, so every level shares both lists.
    # Returns the text this command prints, because a shell that receives it will run it.
    source = scan(raw, substitutions, bodies)[0] if source is None else source
    folders, printed, piped_from = [], [], 0

    def run(script, nested=None):
        return check_command(script, folder, session, branches, substitutions, bodies, nested)

    for tokens, separator in groups(source):
        scripts = []
        group = [token.translate(UNQUOTE) for token in without_redirects(tokens, scripts, bodies)]
        command = next((index for index, token in enumerate(group)
                        if token not in PREFIXES and not ASSIGNMENT.match(token)), len(group))
        name = os.path.basename(group[command]) if command < len(group) else ""
        for match in SUBSTITUTION.finditer(" ".join(tokens)):
            nested, nested_raw = substitutions[int(match[1])]
            output = run(nested_raw, nested)
            if match[0] in name:
                # In bash -c "$(cat <<EOF ...)" the printed text is the command.
                for script in output:
                    run(script)
        is_text = name in TEXT_COMMANDS
        if not is_text:
            check_database(group, raw, bool(name))
        if name == "cd":
            target = next((arg for arg in group[command + 1:] if arg == "-" or not arg.startswith("-")), "~")
            folder = path_from(folder, target)
        for index, token in enumerate(group):
            executable, args = os.path.basename(token), group[index + 1:]
            if executable == "git":
                check_git(args, folder, branches)
            elif is_text:
                continue
            elif executable == "rm":
                check_rm(args, folder, session)
            elif executable in {"eval", "trap"}:
                run(" ".join(args))
            elif executable in SHELLS:
                for script in shell_scripts(args, scripts + printed[piped_from:]):
                    run(script)
        printed += scripts + [" ".join(group[command + 1:]).replace(r"\n", "\n")]
        if separator in {"|", "|&"}:
            if not group or group[0] in {"}", "fi", "done", "esac"}:
                piped_from = 0  # { ...; } | bash: any of the earlier text can come from inside.
        elif group or separator != ";":  # A line break after | continues the pipeline.
            piped_from = len(printed)
        if separator == "(":
            folders.append(folder)
        if separator == ")" and folders:
            folder = folders.pop()
    return printed


if __name__ == "__main__":
    # A hook that runs out of time lets the command through, so give up and block well before that.
    signal.signal(signal.SIGALRM, lambda *_: block(
        "the command guard took too long to read this command. Simplify it, or ask the user."))
    signal.alarm(5)
    try:
        data = json.load(sys.stdin)
        session = os.path.realpath(data.get("cwd", os.getcwd()))
        command = data["tool_input"]["command"]
        if not isinstance(command, str):
            raise ValueError("expected a command string")
        check_command(command, session, session, {}, [], [])
    except Exception:
        block("the command guard could not read this command. Simplify it, or ask the user.")
