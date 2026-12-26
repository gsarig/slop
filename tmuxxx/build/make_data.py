"""Records what the app's own git scripts answer for two public repos, so the
demo's diff and merge viewers get real answers without git behind them.

    python3 make_data.py      writes ../web/demo/data/{diff,merge}.json

Expects clones of ootb-openstreetmap and obsidian-sentinel in ./ootb and
./sentinel; both are reset by a run.
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "..", "web")
OUT = os.path.join(WEB, "demo", "data")
OOTB, SENTINEL = os.path.join(HERE, "ootb"), os.path.join(HERE, "sentinel")
DIFF_COMMIT = "6b6f0e0"       # "Fix fullscreen feature: correct asset loading and editor preview"
MERGE_COMMIT = "16312ad"      # "Fire everyClose when a background tab is closed"
OURS, THEIRS = "feature/reset-first-open", "fix/background-tabs"
SHOWN = {OOTB: "/home/demo/ootb-openstreetmap", SENTINEL: "/home/demo/obsidian-sentinel"}


def git(repo, *args, ok=(0,)):
    r = subprocess.run(["git", "-C", repo, "-c", "user.name=demo", "-c", "user.email=demo@example.com", *args],
                       capture_output=True, text=True)
    if r.returncode not in ok:
        sys.exit(f"git {' '.join(args)}: {r.stderr}")
    return r.stdout


def script(viewer, name, *args):
    r = subprocess.run([sys.executable, os.path.join(WEB, "viewers", viewer, "wsl", name), *args], capture_output=True, text=True)
    out = r.stdout
    for real, shown in SHOWN.items():
        out = out.replace(real, shown)
    return out


def swap(path, old, new):
    with open(path, encoding="utf-8") as fh:
        text = fh.read()
    if old not in text:
        sys.exit(f"{path}: the text to change is not there")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(text.replace(old, new, 1))


def collect(repo):
    out = script("diff", "git.py", "collect", "%0", "--repo", repo)
    meta = json.loads(out.split("\n", 1)[0])
    if "error" in meta:
        sys.exit(f"diff of {repo}: {meta['error']}")
    return out


def diff():
    git(OOTB, "checkout", "-qf", "--detach", DIFF_COMMIT + "^")
    git(OOTB, "clean", "-fdq")
    git(OOTB, "checkout", DIFF_COMMIT, "--", ".")
    git(OOTB, "reset", "-q")
    return {"%5": collect(OOTB)}    # by the scene's pane


TRACKER = "src/handlers/eventTracker.ts"
LEAF = "src/handlers/leafChangeHandler.ts"
TRACKER_OLD = """        // Remove tracking for files that are no longer open
        for (const [path] of openedFiles) {
            if (!currentPaths.has(path)) {
                openedFiles.delete(path);
            }
        }
"""
TRACKER_OURS = """        // Forget files that are no longer open, so opening one again
        // counts as its first open
        for (const [path] of openedFiles) {
            if (!currentPaths.has(path)) {
                openedFiles.delete(path);
                everOpenedFiles.delete(path);
            }
        }
"""
LEAF_OLD = "\t\t\t\t// File is actually closed, not just switched\n"
LEAF_OURS = "\t\t\t\t// File is actually closed, not just switched:\n\t\t\t\t// its next open is a first open again\n\t\t\t\teverOpenedFiles.delete(previousFile.path);\n"


def merge():
    git(SENTINEL, "merge", "--abort", ok=(0, 128))
    # A tag would name the merged commit in place of its branch.
    for tag in git(SENTINEL, "tag").split():
        git(SENTINEL, "tag", "-d", tag)
    git(SENTINEL, "checkout", "-qf", "-B", THEIRS, MERGE_COMMIT)
    git(SENTINEL, "checkout", "-qf", "-B", OURS, MERGE_COMMIT + "^")
    swap(os.path.join(SENTINEL, TRACKER), TRACKER_OLD, TRACKER_OURS)
    swap(os.path.join(SENTINEL, LEAF), LEAF_OLD, LEAF_OURS)
    git(SENTINEL, "commit", "-qam", "Fire the first-open action again after a close")
    git(SENTINEL, "merge", "--no-edit", THEIRS, ok=(1,))
    state = json.loads(script("merge", "merge.py", "state", "%0", "--repo", SENTINEL))
    if "error" in state or len(state["files"]) != 2:
        sys.exit(f"merge: {state}")

    def one(f):
        # The app's own repo check needs the real path, the page the shown one.
        return json.loads(script("merge", "merge.py", "file", SENTINEL, f["path"], f["base"], f["ours"], f["theirs"]))

    conflict = {f["path"]: one(f) for f in state["files"]}
    diffs = {"conflict": collect(SENTINEL)}
    # The resolution: theirs, with ours' one line kept in it.
    git(SENTINEL, "checkout", "--theirs", "--", TRACKER, LEAF)
    swap(os.path.join(SENTINEL, TRACKER), "            openedFiles.delete(path);\n",
         "            openedFiles.delete(path);\n            // Opening it again counts as its first open.\n            everOpenedFiles.delete(path);\n")
    swap(os.path.join(SENTINEL, LEAF), "\t\t\t\topenedFiles.delete(lastActiveLeaf.path);\n",
         "\t\t\t\topenedFiles.delete(lastActiveLeaf.path);\n\t\t\t\teverOpenedFiles.delete(previousFile.path);\n")
    resolved = {f["path"]: one(f) for f in state["files"]}
    git(SENTINEL, "add", TRACKER, LEAF)
    diffs["resolved"] = collect(SENTINEL)
    return {"state": state, "conflict": conflict, "resolved": resolved, "diffs": diffs}


os.makedirs(OUT, exist_ok=True)
for name, build in (("diff", diff), ("merge", merge)):
    with open(os.path.join(OUT, name + ".json"), "w", encoding="utf-8") as fh:
        json.dump(build(), fh, ensure_ascii=False)
    print(name, os.path.getsize(os.path.join(OUT, name + ".json")), "bytes")
