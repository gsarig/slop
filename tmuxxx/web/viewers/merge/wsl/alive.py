"""The merge view's check every 2 s, run in WSL as a tmuxxx job: stat only, no
git, and small, since a job sends its whole script each time.

Reads {gitdir, repo, paths} on standard input and prints {op, token}: op is
merge, rebase, pick or null from git's state files (merge.py's operation()),
token changes when git's state files, the index or a listed file change.
"""
import hashlib
import json
import os
import sys

STATE = ("MERGE_HEAD", "REBASE_HEAD", "CHERRY_PICK_HEAD", "rebase-merge/msgnum", "rebase-apply/next", "index")


# A copy of merge.py's operation(), kept here so the check never sends
# merge.py's 15 KB every 2 s.
def op(gitdir):
    for d in ("rebase-merge", "rebase-apply"):
        if os.path.exists(os.path.join(gitdir, d, "head-name")):
            return "rebase"
    if os.path.exists(os.path.join(gitdir, "CHERRY_PICK_HEAD")):
        return "pick"
    return "merge" if os.path.exists(os.path.join(gitdir, "MERGE_HEAD")) else None


def stamp(path):
    try:
        s = os.lstat(path)
        return "%d.%d" % (s.st_mtime_ns, s.st_size)
    except OSError:
        return "-"


def main():
    req = json.load(sys.stdin)
    gitdir, repo = req["gitdir"], req["repo"]
    seen = [stamp(os.path.join(gitdir, f)) for f in STATE] + [stamp(os.path.join(repo, p)) for p in req.get("paths", [])]
    token = hashlib.sha1("\n".join(seen).encode()).hexdigest()[:16]
    print(json.dumps({"op": op(gitdir), "token": token}))


main()
