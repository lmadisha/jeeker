#!/usr/bin/env python3
# This reads command text, and the env file that dbmate would use. It cannot see through variables, aliases or scripts
# and stops mistakes, not an agent determined to get around it.
# It assumes that every step works, except a cd into a missing folder, and that every if or loop body runs.
import glob
import json
import os
import re
import shlex
import signal
import subprocess
import sys
from collections import namedtuple
from fnmatch import fnmatchcase
from functools import lru_cache
from types import SimpleNamespace
from urllib.parse import parse_qsl, unquote

PROTECTED = {"main", "master", "staging", "develop"}
PROJECT = os.path.realpath(os.path.join(os.path.dirname(__file__), "..", ".."))
TEXT_COMMANDS = set("git gh grep egrep rg echo printf cat head tail less wc sed awk sort diff ls which cd".split())
# Programs that connect to a database, with their short options that take no value. -h can follow those in one word.
DB_CLIENTS = {"psql": "aAbeEHlnqsStwWxXz01", "pg_dump": "abBcCORsvwWx", "pg_dumpall": "acgOrstvwWx",
              "pg_restore": "acCelORsvwWx1", "createdb": "ewW", "dropdb": "efiwW", "dbmate": "v"}
LOCAL_HOSTS = {"", "localhost", "127.0.0.1", "::1", "host.docker.internal"}
GIT_GLOBAL_VALUES = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"}
COMMIT_VALUES = set("mFCctSu")
PUSH_VALUES = {"--push-option", "--receive-pack", "--exec", "--repo", "--recurse-submodules"}
PREFIXES = set("! then elif else do time command builtin exec env sudo nohup xargs".split())
KEYWORDS = {"{": "}", "if": "fi", "case": "esac", "for": "done", "select": "done",
            "while": "done", "until": "done"}
PIPES = {"|", "|&"}
CONTINUATIONS = PIPES | {"&&", "||"}
ASSIGNMENT = re.compile(r"[A-Za-z_]\w*=")
VARIABLE = re.compile(r"\$(?:[A-Za-z_]\w*|\{[^}]+\})")
URL = re.compile(r"postgres(?:ql)?://[^\s'\"<>]+", re.IGNORECASE)
ADDRESS = re.compile(rf"[\w-]*=?{URL.pattern}", re.IGNORECASE)
SUBSTITUTION = re.compile(r"\x01(\d+)\x02")
PUNCTUATION = ";&|()<>"
QUOTED = {ord(char): chr(0xE000 + index) for index, char in enumerate(PUNCTUATION)}
UNQUOTE = {ord(value): key for key, value in QUOTED.items()}
HEREDOC = re.compile(r"""<<(-)?[ \t]*(['"\\]?)([\w.-]+)['"]?(?=$|[\s;&|()<>])""")
OPERATOR = re.compile(r"&>>?|[<>]+&|<>|>\||>+|<+|\|[|&]|&&|[;&|()]")
HEREDOC_BODY = re.compile(r"\x03(\d+)\x04")
GROUP_INPUT = re.compile(r"(?:[)}]|\b(?:done|esac|fi))\s*<\s*\x03(\d+)\x04")
OPEN_CASE = re.compile(r"\bcase\s+\S+\s+in\b(?!.*\besac\b)", re.DOTALL)
SHELLS = {"bash", "sh", "zsh", "dash", "ksh", "source"}
MOVES = {"cd", "pushd", "popd"}
MAKE_NO_FOLDER = TEXT_COMMANDS - {"git", "gh"} | MOVES | set(
    "rm rmdir find test [ [[ stat du tree touch chmod chown eval".split())
# One word that holds a whole command, as in su -c "set -e; git ...", X='git ...' or alias x='git ...'.
COMMAND_TEXT = re.compile(
    rf"(?:^|[=;&|({{\n])\s*(?:(?:\w+=[^\s=;&|({{]*|{'|'.join(PREFIXES)})\s+)*"
    rf"((?:git|rm|sudo|{'|'.join({*MOVES, *SHELLS, *DB_CLIENTS})})\s.*)", re.DOTALL)
# These print a folder that the guard can work out.
FOLDER_OUTPUT = re.compile(r"\s*(pwd|git rev-parse --show-toplevel)\s*(?:2>\s*/dev/null\s*)?")
# A push of HEAD, @ or "$(git branch --show-current)" goes to the branch this folder is on.
CURRENT_BRANCH = re.compile(r"(?:HEAD:)?(?:HEAD|@|\x01\d+\x02)")
DROP = re.compile(r"\bdrop\s+(?:database\b|schema\s+public\b)", re.IGNORECASE)
DETACH = re.compile(r"--detach|-[A-Za-z]*d[A-Za-z]*")
CLOUD = re.compile(r"rds\.amazonaws|cloudsql|googleapis|\.sql\.goog|sslmode\s*=\s*'?(?:require|verify)", re.IGNORECASE)
ANSI_QUOTE = re.compile(r"'((?:\\[\s\S]|[^'\\]|\\$)*)(?:'|$)")
ANSI_ESCAPE = re.compile(r"\\(x[0-9a-fA-F]{1,2}|u[0-9a-fA-F]{1,4}|[0-7]{1,3}|[\s\S])")
ESCAPES = dict(zip("ntrabefv\\'\"?", "\n\t\r\a\b\x1b\f\v\\'\"?"))
# Where a shell is: its folder, the one that cd - returns to and those that pushd kept. Also whether ssh runs it,
# the commands that trap set, and the variables that the text exported (True) or unset (False).
Place = namedtuple("Place", "folder before kept remote traps exported")
HOOK_REASON = "git hooks must not be skipped or moved. Fix the failing check instead."
PUSH_REASON = ("never push to main, master, staging or develop. "
               "Push the issue branch and open a pull request into develop.")
REMOTE_REASON = "only local databases are allowed here. Live databases change through the deploy pipeline."
ENV_FILE_REASON = ("the database address in the env file is not local. "
                   "Put a local DATABASE_URL in front of the command, or ask the user.")
# A setting in an env file: KEY=value, KEY: value or export KEY=value. A quoted value can span lines.
ENV_SETTING = re.compile(r"""^[ \t]*(?:export[ \t]+)?([\w.]+)[ \t]*[=:][ \t]*"""
                         r"""(?:'([^']*)'|"((?:\\[\s\S]|[^"\\])*)"|(.*))""", re.MULTILINE)


def block(reason):
    print(f"Blocked: {reason}", file=sys.stderr)
    sys.exit(2)


def decode_escape(match):
    escape = match[1]
    if escape[0] in "xu" and len(escape) > 1:
        return chr(int(escape[1:], 16))
    if escape[0] in "01234567":
        return chr(int(escape, 8) & 255)
    return ESCAPES.get(escape, match[0])


def scan(raw, substitutions, bodies, start=0, closing="", quote=""):
    # Prepares a command for shlex. Each $(...) and heredoc body moves to a list and leaves a numbered
    # marker behind, quoted punctuation is disguised so it cannot split a command, and comments go.
    parts, pending = [], []
    index, depth = start, 0
    while index < len(raw):
        char = raw[index]
        if not quote and char == "$":
            if raw.startswith("$'", index):
                match = ANSI_QUOTE.match(raw, index + 1)
                parts.append(shlex.quote(ANSI_ESCAPE.sub(decode_escape, match[1])).translate(QUOTED))
                index = match.end()
                continue
            if raw.startswith('$"', index):
                index += 1
                continue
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
                parts.append(" \x05 ")
                index = end
                continue
            if closing == ")" and char in "()":
                depth = max(0, depth + (1 if char == "(" else -1))
        parts.append(char.translate(QUOTED) if quote else char)
        index += 1
    return "".join(parts), index


def groups(source):
    lexer = shlex.shlex(source, posix=True, punctuation_chars=True)
    lexer.whitespace_split, lexer.commenters = True, ""
    try:
        tokens = list(lexer)
    except ValueError:
        tokens = re.findall(r"[;&|()<>]+|[^\s;&|()<>]+", source.replace('"', "").replace("'", ""))
    group, closes = [], []
    previous, function = "", False
    operators = (part for token in tokens for part in
                 ([token] if token.strip(PUNCTUATION) or not token else OPERATOR.findall(token)))
    for token in operators:
        if token == "\x05" and not group and previous in CONTINUATIONS:
            continue
        boundary = token if token in CONTINUATIONS | {";", "&", "(", ")"} else ""
        if token == "\x05":
            boundary = ";"
        starts = all(word in PREFIXES for word in group)
        body = token == "{" and (function or "function" in group)
        if token == "(":
            closes.append(")")
            function = not starts
        elif token == ")":
            boundary = closes.pop() if closes and closes[-1] == ")" else ";"
        elif body or (starts and token in KEYWORDS):
            closes.append(KEYWORDS[token])
            boundary = "(" if body else "{"
        elif starts and closes and token == closes[-1]:
            closes.pop()
            boundary = "}"
        if boundary:
            yield group, boundary
            group, previous = [], boundary
        else:
            group.append(token)
        if token not in {"(", ")", "\x05"}:
            function = False
    yield group, ""


def expand_braces(word):
    # A shell reads {a,b} as two words.
    match = re.search(r"\{([^{}]*,[^{}]*)\}", word)
    if not match:
        return [word]
    return [full for part in match[1].split(",")
            for full in expand_braces(word[:match.start()] + part + word[match.end():])]


def path_from(folder, value, resolve=os.path.realpath):
    # Nothing is known about a variable that is not set here, or the output of $(...). The folder changes PWD.
    value = re.sub(r"\$PWD\b|\$\{PWD\}|^~\+(?=/|$)", lambda _: folder or "\x01", value)
    path = os.path.expanduser(os.path.expandvars(value))
    if path and not re.search(r"[$\x01]", path) and (folder or os.path.isabs(path)):
        return resolve(os.path.join(folder or "", path))


def move(name, args, place, zsh):
    # Where cd, pushd or popd ends, or None when it has nowhere to go.
    folder, kept = place.folder, place.kept
    number = next((arg for arg in args if re.fullmatch(r"[+-]\d+", arg)), "+0" if name == "popd" else "")
    if number:
        # +1 is the second folder in the list that dirs prints, and -0 the last one. Only zsh has cd +1.
        folders = [folder, *kept]
        index = int(number) if number[0] == "+" else len(kept) + int(number)
        if not 0 <= index <= len(kept) or (name == "popd" and not kept) or (name == "cd" and not zsh):
            return None
        if name == "pushd":
            folders = folders[index:] + folders[:index]
        elif name == "popd":
            del folders[index]
        else:
            folders[:1] = [folders.pop(index)]
        if "-n" in args or (name == "popd" and index and not zsh):  # This changes only the list.
            return place._replace(kept=folders[1:])
        return place._replace(folder=folders[0], before=folder, kept=folders[1:])
    targets = [arg for arg in args if arg == "-" or not arg.startswith("-")]
    if name == "pushd" and not targets and (kept or not zsh):
        target, *kept = kept or [""]
    elif targets[:1] == ["-"]:
        target = place.before
    else:
        # A shell keeps the path as typed, so cd .. leaves a link where it was entered.
        resolve = os.path.realpath if "-P" in args else os.path.normpath
        target = path_from(folder, targets[0] if targets else "~", resolve)
    if target == "":
        return None
    if "-n" in args:  # This changes only the list.
        return place._replace(kept=[target, *kept]) if name == "pushd" else place
    return place._replace(folder=target, before=folder, kept=[folder, *kept] if name == "pushd" else kept)


def cd_failed(folder, told):
    # The folder does not exist, and no command before this cd that could have made it was told its name.
    if not folder or os.path.isdir(folder):
        return False
    while not os.path.isdir(os.path.dirname(folder)):
        folder = os.path.dirname(folder)
    return not re.search(rf"(?<![\w-]){re.escape(os.path.basename(folder))}(?![\w-])", told)


@lru_cache(maxsize=None)
def ask_git(folder, *args):
    return subprocess.run(["git", "-C", folder, *args], stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, text=True).stdout.strip()


def checkout_of(folder):
    # A branch belongs to the whole checkout, not to one folder in it. A new worktree does not exist yet.
    return folder and (ask_git(folder, "rev-parse", "--show-toplevel") or os.path.realpath(folder))


def branch_at(folder, branches):
    folder = checkout_of(folder)
    if folder and not os.path.isdir(folder):  # It may be somewhere in a worktree that this text adds.
        folder = max((new for new in branches if os.path.commonpath([new, folder]) == new), key=len, default=folder)
    if not folder or folder in branches:
        return branches.get(folder, [""])[-1]
    return ask_git(folder, "symbolic-ref", "--quiet", "--short", "HEAD")


def check_hooks(subcommand, args):
    if subcommand in {"log", "grep", "show", "diff"}:
        return
    remaining = iter(args)
    for arg in remaining:
        if arg == "--":
            break
        if arg == "--message":
            next(remaining, None)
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
            elif arg in {"<", "<<<"} and target:  # The name of a file stands for what is in it.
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
    words, positional = iter(args), []
    for arg in words:
        if arg in PUSH_VALUES or re.fullmatch(r"-[A-Za-z]*o", arg):
            next(words, None)
        elif not arg.startswith("-"):
            positional.append(arg)
    refspecs = positional[1:]  # The first one is the remote.
    destinations = [re.sub(r"^(?:heads/)?(?!refs/)", "refs/heads/", ref.rsplit(":", 1)[-1]) for ref in refspecs]
    # A lone : means every branch that the remote has too. A * in a refspec stands for any text.
    if ":" in refspecs or set(args) & {"--all", "--branches"} or any(
            fnmatchcase(f"refs/heads/{branch}", ref) for branch in PROTECTED for ref in destinations):
        block(PUSH_REASON)
    current = not refspecs or any(map(CURRENT_BRANCH.fullmatch, refspecs))
    if current and (branch := branch_at(folder, branches)) in PROTECTED:
        block(f"this folder is on {branch}. Switch to an issue branch before pushing.")


def checkout_branch(subcommand, args, folder, branches):
    # Remembers the branch that switch or checkout moves to. A checkout of files changes nothing.
    if not folder or "--" in args:
        return
    args = [part for arg in args for part in (arg.split("=", 1) if arg.startswith("--") else [arg])]
    targets = [target for flag, target in zip(args, args[1:])
               if re.fullmatch(r"-[A-Za-z]*[bBcC]|--(?:force-)?create|--orphan", flag)]
    if not targets:
        targets = [arg for arg in args if arg == "-" or not arg.startswith("-")]
        if subcommand == "checkout" and targets and os.path.lexists(os.path.join(folder, targets[0])):
            return
        if {"-t", "--track"} & set(args):  # origin/develop becomes a local develop.
            targets = [target.partition("/")[2] for target in targets]
    if any(map(DETACH.fullmatch, args)):
        targets = [""]  # Then a commit lands on no branch.
    if len(targets) == 1:
        target, checkout = targets[0], checkout_of(folder)
        # The last two branches this checkout is on. git knows them until this command switches.
        before, now = branches.get(checkout) or (
            ask_git(folder, "rev-parse", "--verify", "--quiet", "--abbrev-ref", "@{-1}"), branch_at(folder, branches))
        branches[checkout] = now, before if target in {"-", "@{-1}"} else target


def add_worktree(args, folder, branches):
    # git worktree add [-b new-branch] folder [branch]. With neither, the branch is named after the folder.
    flag = next((index for index, arg in enumerate(args[:-1]) if re.fullmatch(r"-[A-Za-z]*[bB]", arg)), None)
    created = [] if flag is None else [args.pop(flag + 1)]
    names = [arg for arg in args if not arg.startswith("-")]
    if names and (path := path_from(folder, names[0])):
        detached = any(map(DETACH.fullmatch, args))
        branches[path] = "", "" if detached else (created or names[1:] or [os.path.basename(path)])[0]


def check_git(args, folder, branches):
    options = iter(args)
    for arg in options:
        if not arg.startswith("-") or arg == "--":
            break
        option, equals, value = arg.partition("=")
        if option in GIT_GLOBAL_VALUES and not equals:
            value = next(options, "")
        if option in {"-C", "--git-dir"} and value:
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
    elif subcommand == "worktree" and args[:1] == ["add"]:
        add_worktree(args[1:], folder, branches)
    elif subcommand == "commit" and (branch := branch_at(folder, branches)) in PROTECTED:
        block(f"this folder is on {branch}. Create an issue branch named <type>/<issue>-<slug> first.")
    elif subcommand == "reset" and "--hard" in args:
        block("git reset --hard discards work. Ask the user first.")


def hosts_in(words, flags):
    # Every host these words name. Only the words of a database client, which has flags, can hold -h or -d.
    hosts = []
    # Any program may be given an address. One inside a longer text, such as SQL, is not for connecting.
    for url in URL.findall(" ".join(filter(ADDRESS.match, words))):
        location, _, query = url.split("://", 1)[1].partition("?")
        address = location.split("/", 1)[0].rsplit("@", 1)[-1]
        for entry in address.split(","):
            host, _, _ = entry[1:].partition("]") if entry.startswith("[") else entry.partition(":")
            hosts.append(host)
        hosts.extend(value for key, value in parse_qsl(query) if key in ("host", "hostaddr"))
    for index, arg in enumerate(words):
        if re.match(r"PGHOST(?:ADDR)?=", arg):
            hosts.append(arg.split("=", 1)[1])
        if not flags:
            continue
        if re.fullmatch(rf"-[{flags}]*h|--host", arg):
            hosts.extend(words[index + 1:index + 2])
        elif match := re.match(rf"(?:-[{flags}]*h|--host=)(.*)", arg):
            hosts.append(match[1])
        conninfo = re.sub(rf"^(?:--dbname=|-[{flags}]*d)", "", arg)
        if re.match(r"\w+\s*=", conninfo):
            settings = re.findall(r"(?:^|\s)host(?:addr)?\s*=\s*(?:'([^']*)'|(\S*))", conninfo)
            hosts.extend(quoted or plain for quoted, plain in settings)
    return hosts


def env_file_setting(words, key, folder):
    # dbmate reads .env, or the files that follow each --env-file, and takes the first one that has the key. It ignores
    # --env-file=x and then still reads .env. In a file the last line with the key counts, and $NAME stands for an
    # earlier key there, never for the environment.
    for file in [value for flag, value in zip(words, words[1:]) if flag == "--env-file"] or [".env"]:
        path = path_from(folder, file)
        if path and os.path.isfile(path):
            values = {}
            with open(path, encoding="utf-8", errors="replace") as source:
                for name, single, double, plain in ENV_SETTING.findall(source.read()):
                    value = double or re.split(r"\s#", plain)[0].strip()
                    values[name] = single or re.sub(
                        r"\$\{?([A-Z0-9_]+)\}?", lambda ref: values.get(ref[1], ""), value)
            if key in values:
                return [f"{key}={values[key]}"]
    return []


def inherited(names, group, named, place):
    # The settings that a database client takes from its environment, because no host is named or in spite of it, and
    # the one that dbmate then takes from an env file. A container has its own, and dbmate new connects to nothing.
    if {"docker", "new", "--version", "--help"} & set(names):
        return [], []
    if "dbmate" in names:
        args = group[names.index("dbmate") + 1:]
        text = os.path.expandvars(" ".join(["", *args]))
        variable = re.search(r" (?:-e|--env)[ =](\w+)", text)
        # dbmate looks further when --url is empty, as it is with a variable that is not set.
        named = re.search(rf" (?:-u|--url)[ =]{URL.pattern}", text) or {"-h", "-v"} & set(args)
        keys = [] if named else [variable[1] if variable else "DATABASE_URL"]
    else:  # The other clients use PGHOSTADDR even when a host is named.
        keys = ["PGHOSTADDR"] if named else ["PGHOSTADDR", "PGHOST"]
    keys = [key for key in keys
            if not place.exported.get(key) and not any(word.startswith(f"{key}=") for word in group)]
    environment = {key: value for key, value in os.environ.items() if key not in place.exported}
    from_file = []
    if "dbmate" in names and keys and keys[0] not in environment:
        from_file = env_file_setting(args, keys[0], place.folder)
    return [f"{key}={environment.get(key, '')}" for key in keys], from_file


def check_database(group, raw, told, has_command, place):
    names = list(map(os.path.basename, group)) if has_command else []
    clients = DB_CLIENTS.keys() & names
    flags = "".join(DB_CLIENTS[client] for client in clients)
    drop = "dropdb" in clients or ("dbmate" in clients and "drop" in group[names.index("dbmate") + 1:])
    if has_command and not drop and DROP.search(raw):
        # The SQL may be in this command's words or input, in a variable, or in a file that this text writes.
        files = re.findall(r">\|?\s*['\"]?(?:[^\s'\"&|;<>()]*/)?([^\s'\"&|;<>()/]+)", raw)
        given = re.search("|".join([DROP.pattern, r"[$\x01]", *map(re.escape, files)]), told, re.I)
        drop = given or "dbmate" in clients  # dbmate finds such a file by itself.
    if drop:
        block("dropping a database or schema is not allowed. Ask the user.")
    words = [os.path.expandvars(arg) for arg in group]
    settings, from_file = inherited(names, group, any(hosts_in(words, flags)), place) if clients else ([], [])
    for words, reason in ((words + settings, REMOTE_REASON), (from_file, ENV_FILE_REASON)):
        if clients and (place.remote or CLOUD.search(" ".join(words))):
            block(reason)
        for host in ",".join(hosts_in(words, flags)).split(","):
            host = unquote(os.path.expandvars(host)).lower()
            if host not in LOCAL_HOSTS and not host.startswith("/") and not VARIABLE.fullmatch(host):
                block(reason)


def check_rm(args, folder, session):
    args = [word for arg in args for word in expand_braces(arg)]
    options = args[:args.index("--")] if "--" in args else args
    if not any(arg == "--recursive" or re.fullmatch(r"-[A-Za-z]*[rR][A-Za-z]*", arg) for arg in options):
        return
    # The second line of git's answer is in the main checkout, which a linked worktree cannot do without.
    here, checkout = (ask_git(place, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir")
                      .splitlines() for place in (folder, session))
    targets = [PROJECT, os.path.realpath(os.path.expanduser("~")), *(checkout or [session])]
    if here[1:] == checkout[1:]:  # After cd ../jeeker-5, rm runs in another worktree of this project.
        targets += here
    targets = [target.lower() for target in targets]  # macOS ignores case in names.
    for index, arg in enumerate(args):
        if index < len(options) and arg.startswith("-"):
            continue
        if everything := re.fullmatch(r"(|.*?/)(?:\*+/)*\*+", arg):  # * or **/*
            arg = everything[1] or "."
        path = path_from(folder, arg)
        for match in [path, *glob.glob(path)] if path else []:
            match = match.lower()
            if any(os.path.commonpath([match, target]) == match for target in targets):
                block("this would delete the home folder or the project folder. Name a specific subfolder.")


def shell_scripts(args, inputs):
    # What a shell will run: its -c text, or its input when it has neither -c nor a script file.
    from_stdin = False
    options = iter(args)
    for flag in options:
        if re.fullmatch(r"-[A-Za-z]*c[A-Za-z]*", flag):
            return [next(options, "")]
        if flag == "--":
            return inputs if from_stdin or next(options, None) in {None, "-", "/dev/stdin"} else []
        if flag == "-" or not flag.startswith(("-", "+")):
            return inputs if from_stdin or flag in {"-", "/dev/stdin"} else []
        flags = flag[1:] if not flag.startswith("--") else ""
        from_stdin |= flag.startswith("-") and "s" in flags
        if flags.endswith(("o", "O")) or flag == "--emulate":
            next(options, None)
    return inputs


def remote_command(args):
    # The words after the host in ssh host "...". The remote shell reads them again as one line.
    words, host = iter(args), None
    for word in words:
        if re.fullmatch(r"-[46AaCfGgKkMNnqsTtVvXxYy]*[BbcDEeFIiJLlmOoPpQRSWw]", word):
            next(words, None)
        elif not word.startswith("-"):
            if host:
                return " ".join([word, *words])
            host = word
    return ""


def check_psql(parts, place):
    for match in re.finditer(r"(?m)^[ \t]*\\(?:connect|c)[ \t]+([^\r\n]+)", "\n".join(parts)):
        target = match[1]
        try:
            words = shlex.split(target)
        except ValueError:
            words = target.split()
        # Positional \connect uses database, user, host and port. A dash keeps the existing value.
        if len(words) >= 3 and words[2] != "-" and "=" not in words[0] and not URL.match(words[0]):
            words += ["-h", words[2]]
        check_database(["psql", *words], "", "", True, place)


def check_command(raw, place, state, source=None):
    # Returns where the command ends, the text it prints, because a shell may run that, and whether it failed.
    # eval and bash -c can receive markers made by an outer scan, so every level shares one state.
    source = scan(raw, state.substitutions, state.bodies)[0] if source is None else source
    commands = iter(groups(source))
    # In ( bash ) <<EOF the input comes after the shell that reads it.
    group_inputs = [state.bodies[int(number)] for number in GROUP_INPUT.findall(source)]

    def check_list(place, inputs):
        # Each step is checked in the place where it would run. Some steps do not run: the rest of an && list
        # after a cd that failed, and what follows || when nothing failed. Then the place and the branches from
        # before that step still hold, and stayed keeps them.
        stayed = failed = None
        # The same three values where this pipeline began and where its && list began.
        began = listed = place, stayed, failed
        printed, text, piped = [], [], False

        def run(script, nested=None):
            return check_command(script, place, state, nested)

        def run_shell(name, texts):
            nonlocal place, status
            for script in texts:
                if name in {"eval", "source", "."}:  # These run in this shell, so their cd moves it.
                    place, _, status = run(script)
                else:
                    child = place._replace(kept=[], traps=[], remote=place.remote or name == "ssh")
                    _, _, status = check_command(script, child, state)

        for tokens, separator in commands:
            skipped, status, scripts, ran = stayed, False, [], []
            group = [token.translate(UNQUOTE) for token in without_redirects(tokens, scripts, state.bodies)]
            command = next((i for i, token in enumerate(group)
                            if token not in PREFIXES and not ASSIGNMENT.match(token)), len(group))
            name = os.path.basename(group[command]) if command < len(group) else ""
            for match in SUBSTITUTION.finditer(" ".join(tokens)):
                nested, nested_raw = state.substitutions[int(match[1])]
                _, output, ended = run(nested_raw, nested)
                status = ended and not name  # X=$(...) fails when its command does.
                if place.folder and (known := FOLDER_OUTPUT.fullmatch(nested_raw)):
                    output_folder = place.folder if known[1] == "pwd" else checkout_of(place.folder)
                    group = [token.replace(match[0], output_folder) for token in group]
                if match[0] in name:
                    for script in output:
                        run(script)
            stdin = text if piped else inputs
            told = " ".join(["", *group, *(scripts or stdin)])
            is_text = name in TEXT_COMMANDS
            if not is_text:
                check_database(group, raw, told, bool(name), place._replace(folder=place.folder or state.session))
            if name == "export":  # The output of $(...) is unknown, and may be the address in the env file.
                place = place._replace(exported={**place.exported, **{
                    word.split("=")[0]: True for word in group if ASSIGNMENT.match(word) and "\x01" not in word}})
            if name == "unset":
                place = place._replace(exported={**place.exported, **dict.fromkeys(group[command + 1:], False)})
            if name in MOVES:
                target = move(name, group[command + 1:], place, state.zsh)
                status = not target or cd_failed(target.folder, state.told)
                if status:
                    stayed = stayed or (place, dict(state.branches))
                place = target or place
            for index, token in enumerate(group):
                executable, args = os.path.basename(token), group[index + 1:]
                if executable == "git":
                    check_git(args, place.folder, state.branches)
                elif is_text:
                    continue
                elif executable == "rm":
                    # cd "$X" with an empty X goes nowhere, so rm may run where the command started.
                    check_rm(args, place.folder or state.session, state.session)
                elif executable == "eval":
                    run_shell(executable, [" ".join(args)])
                    break
                elif executable == "trap":
                    place = place._replace(traps=place.traps + [arg for arg in args if arg != "--"][:1])
                    break
                elif executable == "psql":
                    sql_args = [re.sub(rf"^(?:--command=|-[{DB_CLIENTS['psql']}]*c)", "", arg) for arg in args]
                    check_psql((scripts or stdin) + sql_args, place)
                elif executable in SHELLS or (executable == "." and index == command):
                    ran = shell_scripts(args, scripts or stdin)
                    run_shell(executable, ran)
                elif executable == "ssh":  # Its input may be a script too.
                    run_shell(executable, [remote_command(args), *(scripts or stdin)])
                    break
                elif token not in ran and (match := COMMAND_TEXT.search(token)):
                    run(match[1])
            if (group or scripts) and name not in MAKE_NO_FOLDER and not ran:  # What a shell ran is in here already.
                state.told += told
            for script in place.traps:  # The shell can end after any step, and then these run.
                branches = dict(state.branches)
                check_command(script, place._replace(traps=[]), state)
                state.branches = branches
            text += scripts + [" ".join(group[command + 1:]).replace(r"\n", "\n")] if group else scripts
            if separator in {"(", "{"}:
                inner, output, status = check_list(place if separator == "{" else place._replace(traps=[]), stdin)
                text += output
                if separator == "{":
                    place = inner
                elif tokens[-1:] == ["<"] and name in SHELLS | {"."}:  # bash <(echo ...)
                    run_shell(name, output)
            if not skipped and (group or separator in {"(", "{"}):
                failed = status != ("!" in group[:command])
            if separator in PIPES:
                (place, stayed, failed), piped = began, True
            elif separator not in {"(", "{"}:
                # After a | b, bash is back where a started and zsh is where b went.
                # After a && b &, bash never left and zsh is where a went.
                if separator == "&":
                    place, stayed, failed = began if state.zsh else listed
                elif piped and not state.zsh:
                    place, stayed, _ = began
                if separator == ("&&" if failed else "||"):  # The next step does not run.
                    stayed = stayed or (place, dict(state.branches))
                elif stayed:
                    (place, state.branches), stayed = stayed, None
                if separator in {";", "&"}:
                    listed = place, stayed, failed
                began, piped = (place, stayed, failed), False
                printed.extend(text)
                text = []
                if separator in {")", "}", ""}:
                    break
        return place, printed + text, failed

    return check_list(place, group_inputs)


def check(command, session):
    # The agents' tools use bash or zsh, and those end up in different folders after some commands.
    for zsh in (False, True):
        # Before the first cd, cd - stays in zsh and fails in bash.
        check_command(command, Place(session, session if zsh else "", [], False, [], {}), SimpleNamespace(
            told="", session=session, zsh=zsh, branches={}, substitutions=[], bodies=[]))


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
        check(command, session)
    except Exception:
        block("the command guard could not read this command. Simplify it, or ask the user.")
