"""The diff viewer's one git caller, run in WSL as a tmuxxx job.

    collect <pane> [--repo <folder>] [words...]  the diff the panel shows
    file <repo> <kind> <path> <old> [revs]       one file's diff, uncut (Load diff)
    content <repo> <source> <path>               a file as one revision holds it

Each prints one line of ASCII JSON (the meta), then the patch or the file's
bytes. Every NUL becomes U+2400, since tmux prints a buffer as a C string and
would end the job's output at the first one.

collect takes the repo from --repo when the request named one, else from the
pane: the review item of the Claude header (@claude_header) while the pane
runs Claude, else the pane's folder; then git's top folder for it. Its words are the comparison, as spec.js accepts it:
none (the default rule), --staged, --unstaged, or revisions. file and content
take the repo collect reported, so a session that moved to another repo
cannot mix two repos in one panel.

git never takes its optional locks (GIT_OPTIONAL_LOCKS=0), so a refresh never
holds the index lock while the session's own git commands run.
"""
import hashlib
import json
import os
import re
import subprocess
import sys

# A file whose diff is over either limit arrives with its header lines only,
# named in meta.big, until the page asks for it alone (Load diff).
MAX_LINES = 1000
MAX_BYTES = 256 * 1024
# Untracked files: one over this size, and any past the first MAX_UNTRACKED,
# is named in a note and not diffed.
MAX_UNTRACKED_BYTES = 1024 * 1024
MAX_UNTRACKED = 200
# content: the explanations use a file's whole text only under 20,000 bytes,
# so one more byte tells them it is longer.
MAX_CONTENT = 20001
# git's own binary test: a NUL in the first 8,000 bytes.
BINARY_PROBE = 8000
# A note names at most this many paths beside its count: one un-ignored
# folder can hold thousands of files.
NOTE_PATHS = 10

EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
REVISION = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9._/@{}~^:+-]*$")
# session.js's CLAUDE_PANE: the pane runs Claude and its bar is on, since the
# header option outlives a Claude that exited.
CLAUDE_PANE = "#{&&:#{==:#{pane_current_command},claude},#{==:#{@claude_bar},on}}"
NUL_MARK = "␀".encode("utf-8")
DIFF_OPTS = ["diff", "--no-ext-diff", "--no-color", "--src-prefix=a/", "--dst-prefix=b/"]


class Refused(Exception):
    """A request git.py will not run, with the meta error's key and text."""

    def __init__(self, key, text=""):
        super().__init__(text)
        self.key = key
        self.text = text


def env():
    e = dict(os.environ)
    e["GIT_OPTIONAL_LOCKS"] = "0"
    e["LC_ALL"] = "C"
    return e


def git(repo, *args, check=True):
    """git's stdout as bytes; a failure raises Refused with git's first error line."""
    cmd = ["git", "-c", "core.quotePath=false", "-C", repo, *args]
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env(), cwd="/")
    if check and r.returncode != 0:
        first = next((l for l in r.stderr.decode("utf-8", "replace").splitlines() if l.strip()), "git failed")
        raise Refused("git", first.strip())
    return r.stdout if check else (r.returncode, r.stdout)


def ok(repo, *args):
    return git(repo, *args, check=False)[0] == 0


def text(b):
    return b.decode("utf-8", "replace").strip()


def revision_word(word):
    m = re.match(r"^(.*?)(\.\.\.?)(.*)$", word)
    if not m:
        return bool(REVISION.match(word))
    a, _, b = m.groups()
    return bool(REVISION.match(a) and REVISION.match(b)) and not a.endswith(".") and not b.startswith(".") and ".." not in b


def comparison(words):
    """spec.js's rule again: ('default'|'staged'|'unstaged'|'revs', revs)."""
    if not words:
        return "default", []
    if len(words) == 1 and words[0] in ("--staged", "--cached"):
        return "staged", []
    if len(words) == 1 and words[0] == "--unstaged":
        return "unstaged", []
    if len(words) == 1 and revision_word(words[0]):
        return "revs", list(words)
    if len(words) == 2 and all(REVISION.match(w) and ".." not in w for w in words):
        return "revs", list(words)
    raise Refused("badWords", " ".join(words))


# ---- the repo ---------------------------------------------------------------

def top_of(folder):
    code, out = git(folder, "rev-parse", "--show-toplevel", check=False)
    if code != 0 or not out.strip():
        raise Refused("notRepo", folder)
    return text(out)


def repo_of_pane(pane):
    # The pane's own id first: tmux answers an unknown pane with an empty
    # expansion, not an error.
    fmt = "#{pane_id}\t#{?" + CLAUDE_PANE + ",#{@claude_header},}\t#{pane_current_path}"
    r = subprocess.run(["tmux", "display-message", "-p", "-t", pane, fmt], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    found, _, rest = r.stdout.decode("utf-8", "replace").rstrip("\n").partition("\t")
    if r.returncode != 0 or found != pane:
        raise Refused("pane", pane)
    header, _, folder = rest.partition("\t")
    repo = ""
    if header:
        try:
            doc = json.loads(header)
            for item in doc.get("items", []):
                if isinstance(item, dict) and item.get("kind") == "review" and isinstance(item.get("repo"), str):
                    repo = item["repo"]
                    break
        except (ValueError, AttributeError):
            repo = ""
    return top_of(repo or folder)


def check_repo(repo):
    code, out = git(repo, "rev-parse", "--is-inside-work-tree", check=False)
    if code != 0 or text(out) != "true":
        raise Refused("notRepo", repo)


# ---- status -----------------------------------------------------------------

def status(repo):
    """git status's entries: [(XY, path)], renames giving their new path."""
    out = git(repo, "status", "--porcelain=v1", "-z", "-uall")
    entries = []
    parts = out.split(b"\0")
    i = 0
    while i < len(parts):
        p = parts[i]
        i += 1
        if len(p) < 4:
            continue
        xy = p[:2].decode("ascii", "replace")
        entries.append((xy, p[3:].decode("utf-8", "surrogateescape")))
        if "R" in xy or "C" in xy:
            i += 1  # the rename's old path
    return entries


def file_mode_on(repo):
    code, out = git(repo, "config", "--type=bool", "core.filemode", check=False)
    return code != 0 or text(out) != "false"


# ---- untracked files, written as git diff --no-index writes them -------------

def c_quote(name_bytes, prefix):
    """A path as git's headers write it: C-quoted when it holds a quote, a
    backslash or a control character (core.quotePath off leaves the rest)."""
    raw = prefix + name_bytes
    if not any(c in (0x22, 0x5C) or c < 0x20 or c == 0x7F for c in name_bytes):
        return raw
    esc = {0x07: b"\\a", 0x08: b"\\b", 0x09: b"\\t", 0x0A: b"\\n", 0x0B: b"\\v", 0x0C: b"\\f", 0x0D: b"\\r", 0x22: b'\\"', 0x5C: b"\\\\"}
    out = b'"'
    for c in raw:
        if c in esc:
            out += esc[c]
        elif c < 0x20 or c == 0x7F:
            out += b"\\%03o" % c
        else:
            out += bytes([c])
    return out + b'"'


def untracked_patch(repo, path, filemode=True):
    full = os.path.join(repo, path)
    name = path.encode("utf-8", "surrogateescape")
    if os.path.islink(full):
        mode = b"120000"
        data = os.readlink(full).encode("utf-8", "surrogateescape")
    else:
        with open(full, "rb") as fh:
            data = fh.read()
        mode = b"100755" if filemode and os.stat(full).st_mode & 0o100 else b"100644"
    blob = hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()[:7].encode()
    a, b = c_quote(name, b"a/"), c_quote(name, b"b/")
    out = [b"diff --git " + a + b" " + b, b"new file mode " + mode, b"index 0000000.." + blob]
    if not data:
        return b"\n".join(out) + b"\n"
    # git ends the +++ line with a tab when the name holds a space.
    plus = b"+++ " + b + (b"\t" if b" " in name else b"")
    if b"\0" in data[:BINARY_PROBE]:
        out.append(b"Binary files /dev/null and " + b + b" differ")
        return b"\n".join(out) + b"\n"
    lines = data.split(b"\n")
    last_nl = data.endswith(b"\n")
    if last_nl:
        lines = lines[:-1]
    n = len(lines)
    out += [b"--- /dev/null", plus, b"@@ -0,0 +1" + (b"" if n == 1 else b",%d" % n) + b" @@"]
    out += [b"+" + l for l in lines]
    if not last_nl:
        out.append(b"\\ No newline at end of file")
    return b"\n".join(out) + b"\n"


def untracked(repo, entries, notes):
    """The untracked files' patches, with the ones left out named in a note."""
    paths = [p for xy, p in entries if xy == "??"]
    filemode = file_mode_on(repo)
    patches, skipped = [], []
    for i, p in enumerate(paths):
        full = os.path.join(repo, p)
        try:
            big = not os.path.islink(full) and os.path.getsize(full) > MAX_UNTRACKED_BYTES
        except OSError:
            continue
        if i >= MAX_UNTRACKED or big:
            skipped.append(p)
            continue
        try:
            patches.append(untracked_patch(repo, p, filemode))
        except OSError:
            skipped.append(p)
    if skipped:
        notes.append(note("untrackedNotShown", skipped))
    return b"".join(patches)


# ---- cutting large files ----------------------------------------------------

def unquote(b):
    if not b.startswith(b'"'):
        return b
    out, body = b"", b[1:-1] if b.endswith(b'"') else b[1:]
    esc = {b"a": b"\x07", b"b": b"\x08", b"t": b"\t", b"n": b"\n", b"v": b"\x0b", b"f": b"\x0c", b"r": b"\r", b'"': b'"', b"\\": b"\\"}
    i = 0
    while i < len(body):
        c = body[i:i + 1]
        if c == b"\\" and i + 1 < len(body):
            n = body[i + 1:i + 2]
            if n in esc:
                out += esc[n]
                i += 2
                continue
            if re.match(rb"[0-7]{3}", body[i + 1:i + 4]):
                out += bytes([int(body[i + 1:i + 4], 8)])
                i += 4
                continue
        out += c
        i += 1
    return out


def section_paths(header):
    """A file section's new and old paths, from its ---/+++ lines (or its
    diff --git line when it has none)."""
    old = new = None
    for line in header:
        if line.startswith(b"--- "):
            old = line[4:]
        elif line.startswith(b"+++ "):
            new = line[4:]
        elif line.startswith(b"rename from "):
            old = b"a/" + line[12:]
        elif line.startswith(b"rename to "):
            new = b"b/" + line[10:]

    def clean(p):
        if p is None:
            return None
        p = unquote(p.rstrip(b"\t"))
        if p == b"/dev/null":
            return None
        return p[2:] if p[:2] in (b"a/", b"b/") else p

    old, new = clean(old), clean(new)
    if old is None and new is None and header:
        m = re.match(rb"^diff --git a/(.*) b/(.*)$", header[0])
        if m:
            old, new = m.group(1), m.group(2)
    dec = lambda p: p.decode("utf-8", "replace") if p is not None else None
    return dec(new), dec(old)


def sections(patch):
    """The patch split into one byte string per file (diff --git)."""
    starts = [m.start() for m in re.finditer(rb"(?m)^diff --git ", patch)]
    if not starts:
        return [patch] if patch else []
    out = [patch[:starts[0]]] if starts[0] else []
    for i, s in enumerate(starts):
        out.append(patch[s:starts[i + 1] if i + 1 < len(starts) else len(patch)])
    return out


def cut_large(patch, big):
    """Replaces each file over a limit with its header lines; lists it in big."""
    out = []
    for sec in sections(patch):
        lines = sec.split(b"\n")
        first_hunk = next((i for i, l in enumerate(lines) if l.startswith(b"@@")), None)
        if first_hunk is None:
            out.append(sec)
            continue
        added = deleted = 0
        for l in lines[first_hunk:]:
            if l.startswith(b"+"):
                added += 1
            elif l.startswith(b"-"):
                deleted += 1
        if added + deleted <= MAX_LINES and len(sec) <= MAX_BYTES:
            out.append(sec)
            continue
        new, old = section_paths(lines[:first_hunk])
        big.append({"path": new if new is not None else old, "oldPath": old, "added": added, "deleted": deleted, "bytes": len(sec)})
        out.append(b"\n".join(lines[:first_hunk]) + b"\n")
    return b"".join(out)


# ---- the comparison ---------------------------------------------------------

def default_branch(repo):
    code, out = git(repo, "symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD", check=False)
    if code == 0 and text(out):
        return text(out)
    for name in ("main", "master"):
        if ok(repo, "rev-parse", "-q", "--verify", "refs/heads/" + name):
            return name
    return ""


def last_commit(repo):
    out = git(repo, "log", "-1", "--format=%h%x00%s", "HEAD")
    h, _, s = text(out).partition("\0")
    return {"hash": h, "subject": s}


def resolve(repo, kind, revs, entries):
    """The comparison's meta and the git diff arguments for it."""
    has_head = ok(repo, "rev-parse", "-q", "--verify", "HEAD^{commit}")
    branch = text(git(repo, "symbolic-ref", "-q", "--short", "HEAD", check=False)[1])
    if kind == "staged":
        return {"kind": "staged", "source": "index"}, ["--staged"]
    if kind == "unstaged":
        return {"kind": "unstaged", "source": "worktree"}, []
    if kind == "revs":
        if len(revs) == 1 and ".." not in revs[0]:
            return {"kind": "revs", "revs": revs, "source": "worktree"}, ["--end-of-options", revs[0]]
        head = revs[1] if len(revs) == 2 else re.split(r"\.\.\.?", revs[0], maxsplit=1)[1]
        return {"kind": "revs", "revs": revs, "source": head}, ["--end-of-options", *revs]
    # The default rule.
    if entries or not has_head:
        base = "HEAD" if has_head else EMPTY_TREE
        return {"kind": "uncommitted", "base": "HEAD" if has_head else "", "source": "worktree"}, [base]
    default = default_branch(repo)
    short = default.split("/", 1)[1] if default.startswith("origin/") else default
    if branch and default and branch != short:
        revs = [default + "...HEAD"]
        return {"kind": "branch", "base": default, "head": branch, "revs": revs, "source": "HEAD"}, revs
    parent = ok(repo, "rev-parse", "-q", "--verify", "HEAD~1^{commit}")
    revs = ["HEAD~1" if parent else EMPTY_TREE, "HEAD"]
    return {"kind": "last", "commit": last_commit(repo), "revs": revs, "source": "HEAD"}, revs


def note(key, paths):
    return {"key": key, "count": len(paths), "paths": paths[:NOTE_PATHS]}


def notes_for(kind, entries):
    notes = []
    if kind == "staged":
        unstaged = [p for xy, p in entries if xy != "??" and xy[1] not in " ?!"]
        if unstaged:
            notes.append(note("unstagedNotIncluded", unstaged))
    if kind in ("staged", "unstaged"):
        new = [p for xy, p in entries if xy == "??"]
        if new:
            notes.append(note("untrackedNotIncluded", new))
    return notes


def collect(pane, folder, words):
    kind, revs = comparison(words)
    repo = top_of(folder) if folder else repo_of_pane(pane)
    # Only the default rule and the staged and unstaged notes use the status,
    # which on a Windows drive costs seconds.
    entries = status(repo) if kind in ("default", "staged", "unstaged") else []
    cmp, args = resolve(repo, kind, revs, entries)
    notes = notes_for(kind, entries)
    patch = git(repo, *DIFF_OPTS, *args, "--")
    if cmp["kind"] == "uncommitted":
        patch += untracked(repo, entries, notes)
    big = []
    patch = cut_large(patch, big)
    branch = text(git(repo, "symbolic-ref", "-q", "--short", "HEAD", check=False)[1])
    meta = {"v": 1, "repo": repo, "branch": branch, "cmp": cmp, "notes": notes, "big": big}
    return meta, patch


def one_file(repo, kind, path, old, revs):
    check_repo(repo)
    paths = [path] + ([old] if old and old != path else [])
    if kind == "uncommitted":
        tracked = ok(repo, "ls-files", "--error-unmatch", "--", path) or not os.path.lexists(os.path.join(repo, path))
        if not tracked:
            return {"v": 1, "repo": repo}, untracked_patch(repo, path, file_mode_on(repo))
        has_head = ok(repo, "rev-parse", "-q", "--verify", "HEAD^{commit}")
        args = ["HEAD" if has_head else EMPTY_TREE]
    elif kind == "staged":
        args = ["--staged"]
    elif kind == "unstaged":
        args = []
    elif kind in ("revs", "branch", "last"):
        if not all(revision_word(r) or r == EMPTY_TREE for r in revs) or not revs:
            raise Refused("badWords", " ".join(revs))
        args = ["--end-of-options", *revs]
    else:
        raise Refused("badWords", kind)
    return {"v": 1, "repo": repo}, git(repo, *DIFF_OPTS, *args, "--", *paths)


def content(repo, source, path):
    check_repo(repo)
    if source == "worktree":
        # The text goes to a model backend, so a symlink gives its target's
        # name, as git stores it, never the target's content, and nothing
        # outside the repo is read.
        full = os.path.join(repo, path)
        link = os.path.islink(full)
        # A link's own place, not its target's, must be inside the repo.
        where = os.path.join(os.path.realpath(os.path.dirname(full)), os.path.basename(full)) if link else os.path.realpath(full)
        real_repo = os.path.realpath(repo)
        if os.path.commonpath([real_repo, where]) != real_repo:
            raise Refused("read", path)
        try:
            if link:
                data = os.readlink(full).encode("utf-8", "surrogateescape")[:MAX_CONTENT]
            else:
                with open(full, "rb") as fh:
                    data = fh.read(MAX_CONTENT)
        except OSError as err:
            raise Refused("read", str(err))
    elif source == "index":
        data = git(repo, "show", ":" + path)[:MAX_CONTENT]
    elif revision_word(source) and ".." not in source:
        data = git(repo, "show", "--end-of-options", source + ":" + path)[:MAX_CONTENT]
    else:
        raise Refused("badWords", source)
    return {"v": 1, "repo": repo}, data


def emit(meta, body):
    out = sys.stdout.buffer
    out.write(json.dumps(meta, ensure_ascii=True).encode("ascii") + b"\n")
    out.write(body.replace(b"\0", NUL_MARK))
    out.flush()


def main(argv):
    try:
        if len(argv) >= 4 and argv[0] == "collect" and argv[2] == "--repo":
            if not os.path.isabs(argv[3]):
                raise Refused("notRepo", argv[3])
            meta, body = collect(argv[1], argv[3], argv[4:])
        elif len(argv) >= 2 and argv[0] == "collect":
            meta, body = collect(argv[1], None, argv[2:])
        elif len(argv) >= 5 and argv[0] == "file":
            meta, body = one_file(argv[1], argv[2], argv[3], argv[4], argv[5:])
        elif len(argv) == 4 and argv[0] == "content":
            meta, body = content(argv[1], argv[2], argv[3])
        else:
            raise Refused("usage", " ".join(argv[:1]))
    except Refused as r:
        meta, body = {"v": 1, "error": {"key": r.key, "text": r.text}}, b""
    emit(meta, body)
    return 0


if __name__ == "__main__":
    # Run as `python3 -c <this> tmuxxx-job <args>` by the job runner, or as a
    # file with its arguments by the tests.
    args = sys.argv[1:]
    if args[:1] == ["tmuxxx-job"]:
        args = args[1:]
    sys.exit(main(args))
