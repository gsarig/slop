"""The merge viewer's one git caller, run in WSL as a tmuxxx job.

    state <pane> [--repo <folder>]          the operation, its names and its files
    file <repo> <path> <base> <ours> <theirs>
                                            one file's three versions and the
                                            file on disk, with their matching blocks
    select <pane> <json>                    sets @tmuxxx_merge on the pane's window
    select <pane> --unset <mount>           unsets it if it is still that mount's
    accept <repo> <path>                    stages the file (git add)
    discard <repo> <path>                   puts git's conflict back (checkout -m)

Each prints one line of ASCII JSON; a refusal is {"v": 1, "error": {key, text}}.
JSON escapes every NUL, so the output never meets tmux's C-string buffers.

state takes the repo from --repo when the request named one, else from the
pane: the merge item of the Claude header (@claude_header), then its review
item, while the pane runs Claude, else the pane's folder; then git's top
folder for it. The lookup copies the diff viewer's git.py on purpose, so
either viewer can be deleted alone.

The groups come from git alone. Unresolved: unmerged, and the file on disk
still has a marker line, or it is binary, deleted on one side, or a
submodule. Auto-resolved: unmerged with none of those. Resolved: in git's
resolve-undo list and no longer unmerged (git drops that list when a
rebase's or a cherry-pick's next step starts, so it holds only this step's
files). Left is stage 2 (git's "ours"), right stage 3 ("theirs"), base stage
1, each by blob id, so a file keeps its columns once it is accepted.

state, file and select never take git's optional locks (GIT_OPTIONAL_LOCKS=0),
so a reload every few seconds never holds the index lock while Claude's or the
user's git runs; accept and discard write the index, as the user asked.
"""
import difflib
import json
import os
import re
import subprocess
import sys

# A version over COLOUR_LINES lines comes without blocks: no tints, and the
# columns scroll together by line number. Over MAX_LINES, no text at all.
# difflib without its junk heuristic is near quadratic on code full of
# repeated lines, so the blocks stop where that starts to show.
COLOUR_LINES = 2000
MAX_LINES = 10000
# git's own binary test: a NUL in the first 8,000 bytes.
BINARY_PROBE = 8000
SUBMODULE_MODE = "160000"
# A conflict marker line: seven <, then a space or the line's end.
MARKER = re.compile(rb"^<<<<<<<(?: |\r?$)", re.M)
BLOB = re.compile(r"^(?:[0-9a-f]{40}|[0-9a-f]{64})$")
PANE = re.compile(r"^%\d+$")
MOUNT = re.compile(r"^[0-9a-z]{6,64}$")
OPTION = "@tmuxxx_merge"
# session.js's CLAUDE_PANE: the pane runs Claude and its bar is on, since the
# header option outlives a Claude that exited.
CLAUDE_PANE = "#{&&:#{==:#{pane_current_command},claude},#{==:#{@claude_bar},on}}"
# The header items whose repo names the session's repo, in order.
HEADER_KINDS = ("merge", "review")


class Refused(Exception):
    """A request merge.py will not run, with the error's key and text."""

    def __init__(self, key, text=""):
        super().__init__(text)
        self.key = key
        self.text = text


def env(optional_locks=False):
    e = dict(os.environ)
    if not optional_locks:
        e["GIT_OPTIONAL_LOCKS"] = "0"
    e["LC_ALL"] = "C"
    return e


def git(repo, *args, check=True, writes=False):
    """git's stdout as bytes; a failure raises Refused with git's first error line.
    Paths are literal: a file named with * or :( is never a pattern."""
    cmd = ["git", "--literal-pathspecs", "-c", "core.quotePath=false", "-C", repo, *args]
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env(writes), cwd="/")
    if check and r.returncode != 0:
        first = next((l for l in r.stderr.decode("utf-8", "replace").splitlines() if l.strip()), "git failed")
        raise Refused("git", first.strip())
    return r.stdout if check else (r.returncode, r.stdout)


def text(b):
    return b.decode("utf-8", "replace").strip()


def tmux(*args):
    r = subprocess.run(["tmux", *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode != 0:
        raise Refused("tmux", text(r.stderr) or "tmux failed")
    return r.stdout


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
            items = [i for i in json.loads(header).get("items", []) if isinstance(i, dict) and isinstance(i.get("repo"), str)]
            for kind in HEADER_KINDS:
                repo = next((i["repo"] for i in items if i.get("kind") == kind), "")
                if repo:
                    break
        except (ValueError, AttributeError):
            repo = ""
    return top_of(repo or folder)


def check_repo(repo):
    """A repo named by an earlier state: absolute, and git's top folder."""
    if not os.path.isabs(repo):
        raise Refused("notRepo", repo)
    code, out = git(repo, "rev-parse", "--show-toplevel", check=False)
    if code != 0 or os.path.realpath(text(out)) != os.path.realpath(repo):
        raise Refused("notRepo", repo)


def inside(repo, path):
    """The file's full path, refused when it leaves the repo."""
    full = os.path.join(repo, path)
    real_repo = os.path.realpath(repo)
    where = os.path.join(os.path.realpath(os.path.dirname(full)), os.path.basename(full))
    if os.path.isabs(path) or os.path.commonpath([real_repo, where]) != real_repo:
        raise Refused("path", path)
    return full


# ---- the operation ----------------------------------------------------------

def read_file(gitdir, name):
    try:
        with open(os.path.join(gitdir, name), "r", encoding="utf-8", errors="replace") as fh:
            return fh.read().strip()
    except OSError:
        return None


def operation(gitdir):
    """merge, rebase, pick or None, from git's state files. A rebase comes
    first: its own steps can write CHERRY_PICK_HEAD or MERGE_HEAD. git am
    keeps rebase-apply/ too, without head-name."""
    for d in ("rebase-merge", "rebase-apply"):
        if os.path.exists(os.path.join(gitdir, d, "head-name")):
            return "rebase"
    if os.path.exists(os.path.join(gitdir, "CHERRY_PICK_HEAD")):
        return "pick"
    if os.path.exists(os.path.join(gitdir, "MERGE_HEAD")):
        return "merge"
    return None


def current_branch(repo):
    code, out = git(repo, "symbolic-ref", "--short", "-q", "HEAD", check=False)
    if code == 0 and out.strip():
        return text(out)
    code, out = git(repo, "rev-parse", "--short", "HEAD", check=False)
    return text(out) if code == 0 else "HEAD"


def name_of(repo, rev):
    """A revision's name from name-rev (feat, origin/feat, tags/v1), or None."""
    code, out = git(repo, "name-rev", "--name-only", "--no-undefined", rev, check=False)
    name = text(out) if code == 0 else ""
    if name.endswith("^0"):
        name = name[:-2]
    return name or None


def commit_of(repo, rev):
    """{hash, subject} of a commit, or None."""
    code, out = git(repo, "log", "-1", "--no-show-signature", "--format=%h%x00%s", rev, "--", check=False)
    if code != 0 or b"\0" not in out:
        return None
    h, _, s = out.decode("utf-8", "replace").rstrip("\n").partition("\0")
    return {"hash": h, "subject": s}


def merged_branch(gitdir):
    """The branch MERGE_MSG names ("Merge branch 'feat'", "Merge
    remote-tracking branch 'origin/feat'"), or None."""
    msg = read_file(gitdir, "MERGE_MSG") or ""
    m = re.match(r"^Merge (?:remote-tracking )?branch(?:es)? '([^']+)'", msg)
    return m.group(1) if m else None


def names(repo, gitdir, op):
    """The words the page builds its labels from: plain data, no words of
    its own, so words.json keeps every word the viewer shows."""
    if op == "merge":
        return {"ours": current_branch(repo), "theirs": name_of(repo, "MERGE_HEAD") or merged_branch(gitdir)}
    if op == "pick":
        return {"ours": current_branch(repo), "commit": commit_of(repo, "CHERRY_PICK_HEAD")}
    base = "rebase-merge" if os.path.isdir(os.path.join(gitdir, "rebase-merge")) else "rebase-apply"
    head = read_file(gitdir, os.path.join(base, "head-name")) or ""
    branch = head[len("refs/heads/"):] if head.startswith("refs/heads/") else None
    onto = read_file(gitdir, os.path.join(base, "onto"))
    commit = commit_of(repo, "REBASE_HEAD")
    if commit is None:
        original = read_file(gitdir, os.path.join(base, "original-commit"))
        commit = commit_of(repo, original) if original else None
    return {"branch": branch, "onto": name_of(repo, onto) if onto else None, "commit": commit}


def progress(gitdir, op):
    """{n, m}: the rebase's commit n of m (msgnum/end, or next/last for the
    apply backend), or None."""
    if op != "rebase":
        return None
    for d, n, m in (("rebase-merge", "msgnum", "end"), ("rebase-apply", "next", "last")):
        a = read_file(gitdir, os.path.join(d, n))
        b = read_file(gitdir, os.path.join(d, m))
        if a and b and a.isdigit() and b.isdigit():
            return {"n": int(a), "m": int(b)}
    return None


# ---- the files --------------------------------------------------------------

def stages(out):
    """ls-files -u or --resolve-undo, -z: {path: {stage: (mode, blob)}}."""
    by = {}
    for entry in out.split(b"\0"):
        if not entry:
            continue
        head, _, path = entry.partition(b"\t")
        parts = head.split(b" ")
        if len(parts) != 3:
            continue
        mode, blob, stage = (p.decode("ascii", "replace") for p in parts)
        by.setdefault(path.decode("utf-8", "surrogateescape"), {})[stage] = (mode, blob)
    return by


def blob_of(st, n):
    return st[n][1] if n in st else None


def look(full):
    """(onDisk, binary, markers) of the file on disk; a file that cannot be
    read counts as present, with no markers, so it is never Auto-resolved."""
    try:
        if not os.path.lexists(full):
            return False, False, 0
        if os.path.islink(full) or os.path.isdir(full):
            return True, False, 0
        with open(full, "rb") as fh:
            data = fh.read()
    except OSError:
        return True, False, None
    if b"\0" in data[:BINARY_PROBE]:
        return True, True, 0
    return True, False, len(MARKER.findall(data))


def unmerged_file(repo, path, st):
    full = os.path.join(repo, path)
    on_disk, binary, markers = look(full)
    note = None
    if any(mode == SUBMODULE_MODE for mode, _ in st.values()):
        note = "submodule"
    elif "2" not in st:
        note = "deletedOurs"
    elif "3" not in st:
        note = "deletedTheirs"
    elif binary:
        note = "binary"
    unresolved = note is not None or markers is None or markers > 0
    return {
        "path": path, "group": "unresolved" if unresolved else "auto", "markers": markers or 0, "note": note,
        "onDisk": on_disk, "base": blob_of(st, "1"), "ours": blob_of(st, "2"), "theirs": blob_of(st, "3"),
    }


def state(pane, repo_arg):
    if repo_arg is not None:
        if not os.path.isabs(repo_arg):
            raise Refused("notRepo", repo_arg)
        repo = top_of(repo_arg)
    else:
        repo = repo_of_pane(pane)
    gitdir = text(git(repo, "rev-parse", "--absolute-git-dir"))
    op = operation(gitdir)
    unmerged = stages(git(repo, "ls-files", "-u", "-z"))
    if op is None:
        return {"v": 1, "repo": repo, "gitdir": gitdir, "op": None, "unmerged": len(unmerged)}
    resolved = stages(git(repo, "ls-files", "--resolve-undo", "-z"))
    files = [unmerged_file(repo, p, st) for p, st in unmerged.items()]
    for path, st in resolved.items():
        if path in unmerged:
            continue
        files.append({
            "path": path, "group": "resolved", "markers": 0, "note": None, "onDisk": os.path.lexists(os.path.join(repo, path)),
            "base": blob_of(st, "1"), "ours": blob_of(st, "2"), "theirs": blob_of(st, "3"),
        })
    return {
        "v": 1, "repo": repo, "gitdir": gitdir, "op": op, "names": names(repo, gitdir, op),
        "progress": progress(gitdir, op), "files": files,
    }


# ---- one file ---------------------------------------------------------------

def lines_of(data):
    """Text lines without their ends; a last line end adds no empty line."""
    t = data.decode("utf-8", "replace")
    parts = t.split("\n")
    if parts and parts[-1] == "":
        parts.pop()
    return [p[:-1] if p.endswith("\r") else p for p in parts]


def blocks(a, b):
    """difflib's opcodes from a to b, as [tag, i1, i2, j1, j2]."""
    return [list(op) for op in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes()]


def one_file(repo, path, base, ours, theirs):
    check_repo(repo)
    full = inside(repo, path)
    data = {}
    for name, blob in (("base", base), ("ours", ours), ("theirs", theirs)):
        if blob == "-":
            data[name] = b""
        elif BLOB.match(blob):
            data[name] = git(repo, "cat-file", "blob", blob)
        else:
            raise Refused("badWords", blob)
    try:
        with open(full, "rb") as fh:
            data["middle"] = fh.read()
        on_disk = True
    except FileNotFoundError:
        data["middle"] = b""
        on_disk = False
    except OSError as err:
        raise Refused("read", str(err))
    meta = {"v": 1, "repo": repo, "path": path, "onDisk": on_disk}
    if any(b"\0" in d[:BINARY_PROBE] for d in data.values()):
        return {**meta, "binary": True}
    lines = {k: lines_of(d) for k, d in data.items()}
    longest = max(len(v) for v in lines.values())
    if longest > MAX_LINES:
        return {**meta, "tooBig": True, "lines": longest}
    out = {**meta, "text": lines, "blocks": None}
    if longest <= COLOUR_LINES:
        b, o, t, m = lines["base"], lines["ours"], lines["theirs"], lines["middle"]
        out["blocks"] = {
            "baseOurs": blocks(b, o), "baseTheirs": blocks(b, t), "baseMiddle": blocks(b, m),
            "oursMiddle": blocks(o, m), "theirsMiddle": blocks(t, m),
        }
    return out


# ---- the selection ----------------------------------------------------------

def select(pane, value):
    if not PANE.match(pane):
        raise Refused("pane", pane)
    try:
        doc = json.loads(value)
    except ValueError:
        raise Refused("badWords", "not JSON")
    if not isinstance(doc, dict):
        raise Refused("badWords", "not an object")
    tmux("set-option", "-w", "-t", pane, OPTION, value)
    return {"v": 1}


def unset(pane, mount):
    """Unsets the option only while it is still this mount's. Both -t
    matter: a run-shell -b job has no client, so without them tmux would read
    and clear the most recently used window."""
    if not PANE.match(pane):
        raise Refused("pane", pane)
    if not MOUNT.match(mount):
        raise Refused("badWords", mount)
    tmux("if-shell", "-F", "-t", pane, "#{m:*" + mount + "*,#{" + OPTION + "}}", "set-option -wu -t " + pane + " " + OPTION)
    return {"v": 1}


# ---- accept and discard -----------------------------------------------------

def unmerged_stages(repo, path):
    st = stages(git(repo, "ls-files", "-u", "-z", "--", path)).get(path)
    if not st:
        raise Refused("notUnmerged", path)
    return st


def accept(repo, path):
    check_repo(repo)
    full = inside(repo, path)
    st = unmerged_stages(repo, path)
    if any(mode == SUBMODULE_MODE for mode, _ in st.values()):
        raise Refused("submodule", path)
    _, binary, markers = look(full)
    if markers is None:
        raise Refused("read", path)
    if not binary and markers > 0:
        raise Refused("markers", path)
    # Stages the file as it is on disk, or its removal when it is gone.
    git(repo, "add", "--", path, writes=True)
    return {"v": 1}


def discard(repo, path):
    check_repo(repo)
    inside(repo, path)
    unmerged_stages(repo, path)
    git(repo, "checkout", "-m", "--", path, writes=True)
    return {"v": 1}


def main(argv):
    try:
        if len(argv) == 4 and argv[0] == "state" and argv[2] == "--repo":
            out = state(argv[1], argv[3])
        elif len(argv) == 2 and argv[0] == "state":
            out = state(argv[1], None)
        elif len(argv) == 6 and argv[0] == "file":
            out = one_file(*argv[1:])
        elif len(argv) == 4 and argv[0] == "select" and argv[2] == "--unset":
            out = unset(argv[1], argv[3])
        elif len(argv) == 3 and argv[0] == "select":
            out = select(argv[1], argv[2])
        elif len(argv) == 3 and argv[0] == "accept":
            out = accept(argv[1], argv[2])
        elif len(argv) == 3 and argv[0] == "discard":
            out = discard(argv[1], argv[2])
        else:
            raise Refused("usage", " ".join(argv[:1]))
    except Refused as r:
        out = {"v": 1, "error": {"key": r.key, "text": r.text}}
    sys.stdout.write(json.dumps(out, ensure_ascii=True) + "\n")
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    # Run as `python3 -c <this> tmuxxx-job <args>` by the job runner, or as a
    # file with its arguments by the tests.
    args = sys.argv[1:]
    if args[:1] == ["tmuxxx-job"]:
        args = args[1:]
    sys.exit(main(args))
