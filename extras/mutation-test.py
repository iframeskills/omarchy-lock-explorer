#!/usr/bin/env python3
"""mutation-test: proves that the tests catch small deliberate bugs.

A mutant is one small bug, such as a flipped comparison or a dropped line,
written into a throwaway copy of the repo. The tests of its area then run.
A mutant that makes a test fail is killed. A mutant that survives marks code
that no test protects. The run is slow, so it is a manual command
(`make mutation`), never a step of `make test`.

  mutation-test.py                   the targets and the tests that guard them
  mutation-test.py run [<file>...]   mutate every target, or the named files, and run their tests
    --jobs <n>                       repo copies that run at once, default the CPU count
    --full                           every surviving mutant; by default the table stops at 50
    --json <path>                    also write every mutant and its result to <path>
  mutation-test.py --session         one line for the session-start dashboard
Exit codes: 0 ran (survivors are data), 1 error, 2 usage.
"""

import concurrent.futures
import glob
import json
import os
import queue
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time

REPO = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
ROW_CAP = 50


def node_tests(root):
    files = sorted(glob.glob(os.path.join(root, "tests", "*.test.cjs")))
    return ["node", "--test"] + [os.path.relpath(f, root) for f in files if not starts_quickshell(f)]


def starts_quickshell(path):
    with open(path, encoding="utf-8") as f:
        return "quickshell-probe.cjs" in f.read()


SUITES = {
    "node": node_tests,
    "safe-paths": lambda root: ["sh", "-c", "bash extras/test-safe-paths.sh && python3 tests/safe-paths.test.py"],
    "root-theme": lambda root: ["bash", "extras/test-root-theme.sh"],
    "layout-values": lambda root: ["bash", "extras/test-layout-values.sh"],
    "bar-icon": lambda root: ["bash", "extras/test-bar-icon.sh"],
    "qml-report": lambda root: ["python3", "tests/qml-syntax-report.test.py"],
}

SESSION_LOCK = [
    ("readonly property bool locked:", None),
    ("readonly property bool holdsLock:", None),
    ("function refreshLockState(", None),
    ("function releaseLock(", None),
    ("onSecureStateChanged:", None),
]
SECURITY_KEY = [
    ("function handleFido2Finished(", None),
    ("function fido2FailureChecked(", None),
    ("function countFido2Failure(", None),
    ("function startFido2(", None),
    ("function retryFido2(", None),
    ("onExited:", "id: fido2CheckProc"),
]

TARGETS = [
    ("Designer.js", "node", None),
    ("Designs.js", "node", None),
    ("Bridge.js", "node", None),
    ("DisplayPower.js", "node", None),
    ("designs/Typing.js", "node", None),
    ("designs/Strings.js", "node", None),
    ("designs/Ttfx.js", "node", None),
    ("ServiceSessionLock.qml", "node", SESSION_LOCK),
    ("ServiceSecurityKey.qml", "node", SECURITY_KEY),
    ("extras/safe-paths.py", "safe-paths", None),
    ("extras/safe-paths.sh", "safe-paths", None),
    ("plymouth/root-theme.sh", "root-theme", None),
    ("plymouth/common.sh", "layout-values", [("layout_val() {", None), ("layout_text() {", None), ("image_in() {", None)]),
    ("extras/bar-icon.sh", "bar-icon", "all"),
    ("extras/qml-syntax-report.py", "qml-report", "all"),
]

PAST_END = "the loop reads one item past the end, which is undefined and skipped"
EQUIVALENT = {
    ("Designer.js", 'n.anchor = anchor', ''):
        "every starter node is centered, the default of newNode",
    ("Designer.js", 'n.dx = dx', ''):
        "every starter node has dx 0, the default of newNode",
    ("Designer.js", 'for (var i = 0; i < doc.nodes.length; i++) {', 'for (var i = 0; i <= doc.nodes.length; i++) {'):
        PAST_END,
    ("Designer.js", 'for (var i = 0; i < ids.length; i++) used[ids[i]] = true', 'for (var i = 0; i <= ids.length; i++) used[ids[i]] = true'):
        PAST_END,
    ("Designer.js", 'for (var i = 0; i < nodes.length; i++) if (isInput(nodes[i])) { inputNode = nodes[i]; break }', 'for (var i = 0; i <= nodes.length; i++) if (isInput(nodes[i])) { inputNode = nodes[i]; break }'):
        PAST_END,
    ("Designer.js", 'var anchor = anchorAt(x + (comp.w || 0) / 2, y + (comp.h || 0) / 2, screenW, screenH)', 'var anchor = anchorAt(x + (comp.w || 1) / 2, y + (comp.h || 0) / 2, screenW, screenH)'):
        "makeComponent always writes w and h",
    ("Designer.js", 'var anchor = anchorAt(x + (comp.w || 0) / 2, y + (comp.h || 0) / 2, screenW, screenH)', 'var anchor = anchorAt(x + (comp.w || 0) / 2, y + (comp.h || 1) / 2, screenW, screenH)'):
        "makeComponent always writes w and h",
    ("Designs.js", 'return byId(id, user) || byId(DEFAULT_ID) || DESIGNS[0]', 'return byId(id, user) || byId(DEFAULT_ID) && DESIGNS[0]'):
        "the default design is DESIGNS[0], so both give the same design",
    ("Designs.js", 'return byId(id, user) || byId(DEFAULT_ID) || DESIGNS[0]', 'return byId(id, user) || byId(DEFAULT_ID) || DESIGNS[1]'):
        "the default design always exists, so the last fallback is never reached",
    ("designs/Ttfx.js", 'for (var i = 0; i < parts.length; i++) {', 'for (var i = 0; i <= parts.length; i++) {'):
        PAST_END,
    ("designs/Ttfx.js", 'while (j < n) {', 'while (j <= n) {'):
        "one more step past the end of the row ends the row the same way",
    ("designs/Ttfx.js", 'var width = 0', 'var width = 1'):
        "the width only places runs, and text of width 0 has none",
    ('DisplayPower.js', 'for (var i = 0; i < entries.length; i++) {', 'for (var i = 0; i <= entries.length; i++) {'):
        PAST_END,
    ('DisplayPower.js', 'for (var j = 0; screens && j < screens.length; j++) {', 'for (var j = 0; screens && j <= screens.length; j++) {'):
        PAST_END,
    ('designs/Typing.js', 'if (pos <= 0) return 0', 'if (pos <= 1) return 0'):
        "at 1, one step back is 0 either way",
    ('designs/Typing.js', 'if (p > 0 && isSurrogateLow(text.charCodeAt(p)) && isSurrogateHigh(text.charCodeAt(p - 1))) p--', 'if (p >= 0 && isSurrogateLow(text.charCodeAt(p)) && isSurrogateHigh(text.charCodeAt(p - 1))) p--'):
        "at 0 there is no character before p, so the pair test fails either way",
    ('designs/Typing.js', 'if (p < text.length && isSurrogateHigh(text.charCodeAt(pos)) && isSurrogateLow(text.charCodeAt(p))) p++', 'if (p <= text.length && isSurrogateHigh(text.charCodeAt(pos)) && isSurrogateLow(text.charCodeAt(p))) p++'):
        "at the end there is no character after pos, so the pair test fails either way",
    ('designs/Typing.js', 'while (p > 0 && isSpace(text.charAt(p - 1))) p--', 'while (p >= 0 && isSpace(text.charAt(p - 1))) p--'):
        "charAt(-1) is empty, which is not a space",
    ('designs/Typing.js', 'while (p < text.length && isSpace(text.charAt(p))) p++', 'while (p <= text.length && isSpace(text.charAt(p))) p++'):
        "charAt(length) is empty, which is not a space",
    ('designs/Typing.js', 'for (var i = 0; i < text.length; i++) {', 'for (var i = 0; i <= text.length; i++) {'):
        PAST_END,
    ('designs/Typing.js', 'insert = room > 0 ? insert.slice(0, room) : ""', 'insert = room >= 0 ? insert.slice(0, room) : ""'):
        "slicing to 0 gives the empty string either way",
    ('designs/Strings.js', 'for (var i = 0; i < LANGUAGES.length; i++) if (LANGUAGES[i].id === id) return true', 'for (var i = 1; i < LANGUAGES.length; i++) if (LANGUAGES[i].id === id) return true'):
        "LANGUAGES[0] is en, which fromLocale also gives when the language is unknown",
    ('designs/Strings.js', 'for (var i = 0; i < LANGUAGES.length; i++) if (LANGUAGES[i].id === id) return LANGUAGES[i].locale', 'for (var i = 1; i < LANGUAGES.length; i++) if (LANGUAGES[i].id === id) return LANGUAGES[i].locale'):
        "LANGUAGES[0] is en, whose locale en_US is also the default",
    ('designs/Strings.js', 'if (parts.length === 1) return s', 'if (parts.length === 0) return s'):
        "split always gives one part at least, and one part was already tried whole",
    ('designs/Strings.js', 'for (var i = 0; i < parts.length; i += 2) {', 'for (var i = 0; i <= parts.length; i += 2) {'):
        "the part past the end reads as \"undefined\", which no table has",
    ('extras/safe-paths.py', 'fail("bad path component in %s" % target)', 'pass'):
        "normpath already removed every . and .. inside $HOME",
    ('extras/safe-paths.py', 'os.close(fd)', 'pass'):
        "a descriptor leaked until the helper exits a moment later",
    ('extras/safe-paths.py', 'fail("refusing to go through a symlink: %s" % shown)', 'pass'):
        "Linux gives ENOTDIR, not ELOOP, for a symlink opened with O_DIRECTORY, and the next check refuses it",
    ('extras/safe-paths.py', 'fail("cannot open %s after creating it (%s)" % (shown, exc.strerror))', 'pass'):
        "only a race between mkdir and open reaches it",
    ('extras/safe-paths.py', 'return name', 'pass'):
        "no caller uses the returned name",
    ('extras/safe-paths.py', 'out.flush()', 'pass'):
        "closing the file writes the buffer to the same inode after the rename",
    ('extras/safe-paths.py', 'os.fsync(out.fileno())', 'pass'):
        "fsync only matters for a crash, which a test cannot make",
    ('extras/safe-paths.py', 'tmp_name = None', 'pass'):
        "unlinking the renamed temporary name finds nothing, and the error is ignored",
    ('extras/safe-paths.py', 'os.close(dir_fd)', 'pass'):
        "a descriptor leaked until the helper exits a moment later",
    ('extras/safe-paths.py', 'for _ in range(64):', 'for _ in range(65):'):
        "64 random name collisions in a row do not happen",
    ('extras/safe-paths.py', 'candidate = ".%s.%s" % (name, os.urandom(6).hex())', 'candidate = ".%s.%s" % (name, os.urandom(7).hex())'):
        "a longer random name works the same",
    ('extras/safe-paths.py', 'fail("cannot create a temporary beside %s" % shown)', 'pass'):
        "64 random name collisions in a row do not happen",
    ('extras/safe-paths.py', 'if len(argv) < 2:', 'if len(argv) <= 2:'):
        "a short argument list fails with the same usage line in the else branch",
    ('extras/safe-paths.py', 'if len(argv) < 2:', 'if len(argv) < 3:'):
        "a short argument list fails with the same usage line in the else branch",
    ('extras/safe-paths.sh', '_safe_paths drop "$1" "$2" || true', '_safe_paths drop "$1" "$2" && true'):
        "safe-paths.py drop exits 0 on every path",
    ('plymouth/root-theme.sh', '"$overlay/etc/plymouth" "$overlay/usr/share/fonts" || return 1', '"$overlay/etc/plymouth" "$overlay/usr/share/fonts" || return 0'):
        "install -d into a fresh mktemp directory does not fail",
    ('plymouth/root-theme.sh', "font=$(fc-match -f '%{file}' 'JetBrainsMono Nerd Font' 2>/dev/null || true)", "font=$(fc-match -f '%{file}' 'JetBrainsMono Nerd Font' 2>/dev/null && true)"):
        "install-root.sh calls build_addon in an || list, where set -e is off",
    ('extras/bar-icon.sh', 'safe_dir "$config_dir"', ':'):
        "put_file creates the same checked directory chain",
}

NUMBER = r"(?<![\w.$#])\d+(?![\w.])"


def bump(m):
    n = int(m.group(0))
    return "1" if n == 0 else "0" if n == 1 else str(n + 1)


OPERATORS = {
    "js": [
        ("===", "!=="), ("!==", "==="),
        (r"(?<![<>=!])<=", "<"), (r"(?<![<>=!])>=", ">"),
        (r" < ", " <= "), (r" > ", " >= "),
        (r"&&", "||"), (r"\|\|", "&&"),
        (r"\btrue\b", "false"), (r"\bfalse\b", "true"),
        (r"\+\+", "--"), (r"(?<![-\w])--(?=\w|\s*$)", "++"),
        (r"(?<=[\s(=])!(?=[\w(!])", ""),
        (r" \+ 1\b", " - 1"), (r" - 1\b", " + 1"),
        (r"\bMath\.max\b", "Math.min"), (r"\bMath\.min\b", "Math.max"),
        (NUMBER, bump),
    ],
    "py": [
        (r"==", "!="), (r"!=", "=="),
        (r" <= ", " < "), (r" >= ", " > "), (r" < ", " <= "), (r" > ", " >= "),
        (r"\band\b", "or"), (r"\bor\b", "and"),
        (r"\bnot ", ""),
        (r"\bTrue\b", "False"), (r"\bFalse\b", "True"),
        (r" \+ 1\b", " - 1"), (r" - 1\b", " + 1"),
        (NUMBER, bump),
    ],
    "sh": [
        (r" -eq ", " -ne "), (r" -ne ", " -eq "),
        (r" -lt ", " -le "), (r" -le ", " -lt "), (r" -gt ", " -ge "), (r" -ge ", " -gt "),
        (r" == ", " != "), (r" != ", " == "),
        (r"&&", "||"), (r"\|\|", "&&"),
        (r"\[\[ -z ", "[[ -n "), (r"\[\[ -n ", "[[ -z "),
        (r"(?<=[\s\[(])! ", ""),
        (r"\breturn 0\b", "return 1"), (r"\breturn 1\b", "return 0"),
        (r"\bexit 1\b", "exit 0"),
    ],
}

KEYWORDS = {
    "js": ("var ", "let ", "const ", "return", "if ", "if(", "else", "for ", "for(", "while", "do ", "switch",
           "case ", "default", "function", "try", "catch", "finally", "break", "continue", "throw", "}", "{",
           ")", "]", ".", "+", "?", ":", "&&", "||"),
    "py": ("def ", "class ", "if ", "elif ", "else", "for ", "while ", "try", "except", "finally", "with ",
           "import ", "from ", "@", "pass", "break", "continue", "global ", ")", "]", "}"),
    "sh": ("if ", "then", "else", "elif ", "fi", "for ", "while ", "until ", "do", "done", "case ", "esac",
           "function ", "return", "exit", "}", "{", ";;", ")", "local ", "declare ", "set ", "trap "),
}
OPEN_ENDS = ("{", "(", "[", ",", "+", "&&", "||", "?", ":", "=", "\\", "|", " do", " then", ";;")


def language(path):
    return {".js": "js", ".qml": "js", ".py": "py", ".sh": "sh"}[os.path.splitext(path)[1]]


def block_end(text, open_at):
    depth = 0
    for i in range(open_at, len(text)):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return i
    raise ValueError("unbalanced braces")


def brace_regions(text, starts):
    regions = []
    for at in starts:
        open_at = text.index("{", at)
        end = block_end(text, open_at)
        regions.append((text.count("\n", 0, at), text.count("\n", 0, end)))
    return regions


def python_regions(lines):
    regions = []
    for i, line in enumerate(lines):
        m = re.match(r"(\s*)def \w+", line)
        if not m:
            continue
        indent = len(m.group(1))
        end = i
        for j in range(i + 1, len(lines)):
            if lines[j].strip() and len(lines[j]) - len(lines[j].lstrip()) <= indent:
                break
            end = j
        regions.append((i, end))
    return regions


def regions_of(path, text, spec):
    lines = text.split("\n")
    if spec == "all":
        return [(0, len(lines) - 1)]
    if spec:
        starts = []
        for marker, after in spec:
            base = text.index(after) if after else 0
            starts.append(text.index(marker, base))
        return brace_regions(text, starts)
    lang = language(path)
    if lang == "py":
        return python_regions(lines)
    pattern = r"^function \w+\s*\(" if lang == "js" else r"^\w+\(\)\s*\{"
    starts = [m.start() for m in re.finditer(pattern, text, re.M)]
    return brace_regions(text, starts) if starts else [(0, len(lines) - 1)]


def code_mask(line, lang):
    mask = [True] * len(line)
    i, quote = 0, None
    while i < len(line):
        c = line[i]
        if quote:
            mask[i] = False
            if c == "\\" and quote != "'" or c == "\\" and lang != "sh":
                if i + 1 < len(line):
                    mask[i + 1] = False
                i += 2
                continue
            if c == quote:
                quote = None
        elif c in "\"'" or c == "`" and lang == "js":
            quote = c
            mask[i] = False
        elif lang == "js" and line.startswith("//", i) or lang != "js" and c == "#" and (i == 0 or line[i - 1] in " \t") and not line.startswith("#{", i):
            for k in range(i, len(line)):
                mask[k] = False
            break
        i += 1
    return mask


def balanced(code):
    return all(code.count(a) == code.count(b) for a, b in ("()", "[]", "{}"))


def deletable(line, lang):
    s = line.strip()
    if not s or s.startswith(KEYWORDS[lang]) or s.endswith(OPEN_ENDS) or not balanced(s):
        return False
    if lang == "sh" and re.match(r"^[^\s(]*\)", s):
        return False
    if lang == "js" and not re.match(r"^[\w$]", s):
        return False
    return True


def comment(line):
    return line.strip().startswith(("//", "#", "*", "/*"))


def mutants_of(path, text, spec):
    lang = language(path)
    lines = text.split("\n")
    wanted = set()
    for start, end in regions_of(path, text, spec):
        wanted.update(range(start, end + 1))
    heredoc = None
    docstring = False
    made = []
    for n, line in enumerate(lines):
        quotes = line.count('"""') + line.count("'''") if lang == "py" else 0
        if docstring or quotes:
            docstring = docstring != (quotes % 2 == 1)
            continue
        if heredoc:
            if line.strip() == heredoc:
                heredoc = None
            continue
        if lang == "sh":
            m = re.search(r"<<-?\s*['\"]?(\w+)", line)
            if m and "<<<" not in line:
                heredoc = m.group(1)
        if n not in wanted or comment(line):
            continue
        mask = code_mask(line, lang)
        for pattern, replacement in OPERATORS[lang]:
            for m in re.finditer(pattern, line):
                if not all(mask[m.start():m.end()]) or m.start() == m.end():
                    continue
                new = replacement(m) if callable(replacement) else replacement
                mutated = line[:m.start()] + new + line[m.end():]
                if mutated != line:
                    made.append((n, line, mutated))
        if deletable(line, lang):
            indent = line[:len(line) - len(line.lstrip())]
            made.append((n, line, indent + {"js": "", "py": "pass", "sh": ":"}[lang]))
    return made


def toon(value):
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return str(value)
    s = str(value)
    if s == "" or re.search(r"[:,\"\\\[\]{}]", s) or s[0] in "-#" or s != s.strip() \
            or s in ("true", "false", "null") or re.fullmatch(r"-?\d+(\.\d+)?", s):
        return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'
    return s


def row(*fields):
    return "  " + ",".join(toon(f) for f in fields)


def copy_repo(dest):
    listed = subprocess.run(["git", "-C", REPO, "ls-files", "-co", "--exclude-standard", "-z"],
                            capture_output=True, check=True).stdout.decode().split("\0")
    for rel in filter(None, listed):
        src = os.path.join(REPO, rel)
        if not os.path.isfile(src):
            continue
        out = os.path.join(dest, rel)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        shutil.copy2(src, out)


def run_suite(root, suite, timeout):
    env = dict(os.environ, VERIFY_EVIDENCE=os.path.join(root, ".mutation-evidence"))
    start = time.monotonic()
    proc = subprocess.Popen(SUITES[suite](root), cwd=root, env=env, stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        code = proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        os.killpg(proc.pid, signal.SIGKILL)
        proc.wait()
        return "timeout", time.monotonic() - start
    return ("passed" if code == 0 else "failed"), time.monotonic() - start


def write_file(path, text):
    tmp = path + ".mutation-tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    shutil.copymode(path, tmp)
    os.replace(tmp, path)


def die(what, steps, code=1):
    print("error: " + what)
    print("help[%d]:" % len(steps))
    for s in steps:
        print("  Run `%s`" % s)
    sys.exit(code)


def usage_error(problem):
    print("error: " + problem)
    for line in __doc__.split("\n"):
        if line.startswith("  mutation-test.py"):
            print(line)
    die_steps = ["extras/mutation-test.py --help"]
    print("help[1]:")
    print("  Run `%s`" % die_steps[0])
    sys.exit(2)


def parse_args(argv):
    opts = {"command": None, "files": [], "jobs": os.cpu_count() or 2, "full": False, "json": None,
            "help": False, "session": False}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a in ("-h", "--help"):
            opts["help"] = True
        elif a == "--session":
            opts["session"] = True
        elif a == "--full":
            opts["full"] = True
        elif a in ("--jobs", "--json"):
            if i + 1 >= len(argv):
                usage_error(a + " needs a value")
            value = argv[i + 1]
            if a == "--jobs":
                if not value.isdigit() or int(value) < 1:
                    usage_error("--jobs takes a number of 1 or more")
                opts["jobs"] = int(value)
            else:
                opts["json"] = value
            i += 1
        elif a.startswith("-"):
            usage_error("unknown flag " + a)
        elif opts["command"] is None:
            opts["command"] = a
        else:
            opts["files"].append(a)
        i += 1
    if opts["command"] not in (None, "run"):
        usage_error("unknown command " + opts["command"])
    if opts["session"] and (opts["command"] or len(argv) > 1):
        usage_error("--session takes no other flag or command")
    if opts["command"] is None and (opts["files"] or opts["full"] or opts["json"] or "--jobs" in argv):
        usage_error("--jobs, --full, --json and files go with run")
    known = [t[0] for t in TARGETS]
    for f in opts["files"]:
        if f not in known:
            usage_error("not a target: " + f)
    return opts


def show_targets():
    home = os.path.expanduser("~")
    path = os.path.realpath(__file__)
    print("bin: " + ("~" + path[len(home):] if path.startswith(home + "/") else path))
    print("description: mutation testing, whether the tests catch small deliberate bugs")
    print("targets[%d]{file,tests,scope}:" % len(TARGETS))
    for f, suite, spec in TARGETS:
        scope = "file" if spec == "all" else "%d blocks" % len(spec) if spec else "functions"
        print(row(f, suite, scope))
    print("help[2]:")
    print("  Run `extras/mutation-test.py run`")
    print("  Run `extras/mutation-test.py run <file>`")


def run(opts):
    for prog in ("git", "node", "bash", "python3"):
        if shutil.which(prog) is None:
            die(prog + " is missing", ["sudo pacman -S %s" % {"python3": "python"}.get(prog, prog)])
    chosen = [t for t in TARGETS if not opts["files"] or t[0] in opts["files"]]
    work = []
    for path, suite, spec in chosen:
        with open(os.path.join(REPO, path), encoding="utf-8") as f:
            text = f.read()
        for n, before, after in mutants_of(path, text, spec):
            work.append({"file": path, "suite": suite, "line": n + 1, "before": before, "after": after, "text": text})
    scratch = tempfile.mkdtemp(prefix="lock-explorer-mutation-")
    try:
        copies = queue.Queue()
        jobs = max(1, min(opts["jobs"], len(work)))
        for i in range(jobs):
            dest = os.path.join(scratch, str(i))
            copy_repo(dest)
            copies.put(dest)
        first = copies.get()
        timeouts = {}
        for suite in sorted({w["suite"] for w in work}):
            state, took = run_suite(first, suite, 600)
            if state != "passed":
                die("the %s tests fail before any mutation" % suite, ["make test"])
            timeouts[suite] = max(20.0, took * 3 + 10)
        copies.put(first)

        def attempt(w):
            root = copies.get()
            target = os.path.join(root, w["file"])
            lines = w["text"].split("\n")
            lines[w["line"] - 1] = w["after"]
            try:
                write_file(target, "\n".join(lines))
                state, _ = run_suite(root, w["suite"], timeouts[w["suite"]])
            finally:
                write_file(target, w["text"])
                copies.put(root)
            w["result"] = "survived" if state == "passed" else "killed"
            return w

        with concurrent.futures.ThreadPoolExecutor(max_workers=jobs) as pool:
            done = list(pool.map(attempt, work))
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    report(done, chosen, opts)


def report(done, chosen, opts):
    for w in done:
        reason = EQUIVALENT.get((w["file"], w["before"].strip(), w["after"].strip()))
        if reason and w["result"] == "survived":
            w["result"] = "equivalent"
            w["reason"] = reason
    print("targets[%d]{file,killed,scored,equivalent}:" % len(chosen))
    totals = [0, 0, 0]
    for path, _, _ in chosen:
        mine = [w for w in done if w["file"] == path]
        killed = sum(w["result"] == "killed" for w in mine)
        equivalent = sum(w["result"] == "equivalent" for w in mine)
        scored = len(mine) - equivalent
        totals = [totals[0] + killed, totals[1] + scored, totals[2] + equivalent]
        print(row(path, killed, scored, equivalent))
    survivors = [w for w in done if w["result"] == "survived"]
    print("killed: %d" % totals[0])
    print("scored: %d" % totals[1])
    print("equivalent: %d" % totals[2])
    print("score: %s" % toon("%.1f%%" % (100.0 * totals[0] / totals[1]) if totals[1] else "n/a"))
    if survivors:
        shown = survivors if opts["full"] else survivors[:ROW_CAP]
        if len(shown) < len(survivors):
            print("total: %d" % len(survivors))
        print("survivors[%d]{where,mutant}:" % len(shown))
        for w in shown:
            print(row("%s:%d" % (w["file"], w["line"]), w["after"].strip() or "(line removed)"))
        if len(shown) < len(survivors):
            print("(cut, %d more rows; pass --full)" % (len(survivors) - len(shown)))
    else:
        print("survivors[0]:")
        print('note: "every mutant was killed or is a known equivalent"')
    if opts["json"]:
        with open(opts["json"], "w", encoding="utf-8") as f:
            json.dump([{k: v for k, v in w.items() if k != "text"} for w in done], f, indent=1)
        print("json: " + toon(opts["json"]))
    print("help[2]:")
    print("  Run `extras/mutation-test.py run --full`")
    print("  Run `extras/mutation-test.py run <file>`")


def main(argv):
    opts = parse_args(argv)
    if opts["help"]:
        print("\n".join(l for l in __doc__.split("\n") if l.startswith("  ")))
        return 0
    if opts["session"]:
        print("mutation-test: %d targets, manual run with make mutation" % len(TARGETS))
        return 0
    if opts["command"] == "run":
        run(opts)
    else:
        show_targets()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
