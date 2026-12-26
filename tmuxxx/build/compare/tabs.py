"""Puts the demo's sessions into a tmux server of their own, for the real app to attach to.

    tabs.py up <socket> <conf with the app's label format>    the tabs, on session main
    tabs.py size <socket>                                     the demo's pane widths, once attached
    tabs.py down <socket>
"""
import json
import os
import re
import shlex
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ["COMPARE_DIR"]
NODE = os.environ["COMPARE_NODE"]
TMUX = os.environ.get("COMPARE_TMUX", "/usr/local/bin/tmux")
KEPT = ("pane-border-format", "@pane_name", "pane-border-lines", "pane-border-status", "@terminal_colour", "window-active-style", "window-style")
socket = sys.argv[2]
assert re.fullmatch(r"tmuxxx-[a-z]+", socket), "a test socket only"
env = {k: v for k, v in os.environ.items() if k not in ("TMUX", "TMUX_PANE", "TMUX_TMPDIR")}


def tmux(*args):
    # No config of its own: a call that finds no server running starts one, which would load the user's.
    r = subprocess.run([TMUX, "-L", socket, "-f", "/dev/null", *args], capture_output=True, text=True, env=env)
    if r.returncode:
        sys.exit(f"tmux {' '.join(args)[:200]}: {r.stderr}")
    return r.stdout.strip()


def up(source):
    data = json.loads(subprocess.run([NODE, os.path.join(HERE, "tabs.mjs")], capture_output=True, text=True, check=True).stdout)
    ids = os.path.join(OUT, "ids.json")
    conf = os.path.join(OUT, "tmux.conf")
    with open(source, encoding="utf-8") as fh:
        kept = [line for line in fh if any(line.startswith(f"set -g {k} ") for k in KEPT)]
    with open(conf, "w", encoding="utf-8") as fh:
        fh.write("set -g mouse on\nset -g default-terminal tmux-256color\nset -as terminal-features ',*:RGB:hyperlinks'\n" + "".join(kept))
        fh.write("set -g @sidebar_width 30\nset -g @sidebar_wide_at 200\nset -g @sidebar_wide_width 40\n")
        for name, value in (("meeting", data["bar"]["meeting"]), ("running", json.dumps(data["bar"]["running"])), ("resources", json.dumps(data["bar"]["resources"]))):
            with open(os.path.join(OUT, name), "w", encoding="utf-8") as out:
                out.write(value.replace("#", "\\u0023") + "\n")
            fh.write(f"set -g @tmuxxx_{name} 'cat {OUT}/{name}'\n")
        fh.write("bind -n C-M-S-Left display 'back'\nbind -n C-M-S-Right display 'forward'\n")

    def run(name, file, *args):
        return "exec -a " + name + " " + " ".join(shlex.quote(a) for a in (NODE, os.path.join(HERE, file), *args))

    def pane_command(pane):
        return "bash -c " + shlex.quote(run("claude" if data["panes"][pane]["kind"] == "claude" else "node", "pane.mjs", pane))

    subprocess.run([TMUX, "-L", socket, "-f", conf, "new-session", "-d", "-s", "main", "-x", "210", "-y", "50", "-n", "start", "sleep 600"], check=True, env=env)
    known = {}
    for tab in data["tabs"]:
        window, first = tmux("new-window", "-d", "-t", "main:", "-n", tab["name"], "-P", "-F", "#{window_id} #{pane_id}", pane_command(tab["panes"][0])).split()
        known[tab["panes"][0]] = first
        for pane in tab["panes"][1:]:
            known[pane] = tmux("split-window", "-d", "-" + tab["dir"], "-t", first, "-P", "-F", "#{pane_id}", pane_command(pane))
        side = tmux("split-window", "-d", "-hbf", "-l", "40", "-t", first, "-P", "-F", "#{pane_id}", "bash -c " + shlex.quote(run("sidebar", "sidebar.mjs", ids)))
        tmux("set", "-p", "-t", side, "@sidebar", "1")
        if tab.get("hub"):
            tmux("set", "-w", "-t", window, "@sidebar_hub_tab", tab["hub"])
            tmux("set", "-w", "-t", window, "@tmuxxx_page", json.dumps(["/usr/bin/env", "COMPARE_DIR=" + OUT, "python3", os.path.join(HERE, "page.py"), tab["page"]]))
    for pane, real in known.items():
        p = data["panes"][pane]
        if p["kind"] == "claude":
            for option, value in (("@claude_bar", "on"), ("@claude_label", p["name"]), ("@claude_colour", p["colour"]), ("@claude_platform", p["platform"]),
                                  ("@claude_header", p["header"]), ("@claude_stages", p["stages"])):
                if value not in ("", '""'):
                    tmux("set", "-p", "-t", real, option, value)
        else:
            tmux("set", "-p", "-t", real, "@shell_label", p["name"])
    with open(ids, "w", encoding="utf-8") as fh:
        json.dump(known, fh)
    tmux("kill-window", "-t", "main:start")
    tmux("select-window", "-t", "main:^")
    print(tmux("list-panes", "-s", "-t", "main", "-F", "#{window_name} #{pane_id} #{pane_width}x#{pane_height} #{pane_current_command} #{@sidebar}"))


def size():
    """The sidebars as wide as the sidebar program makes them, the splits as the demo's."""
    tabs = json.loads(subprocess.run([NODE, os.path.join(HERE, "tabs.mjs")], capture_output=True, text=True, check=True).stdout)["tabs"]
    with open(os.path.join(OUT, "ids.json"), encoding="utf-8") as fh:
        ids = json.load(fh)
    sides = dict(line.split("\t") for line in tmux("list-panes", "-s", "-t", "main", "-f", "#{@sidebar}", "-F", "#{window_name}\t#{pane_id}").splitlines())
    for tab in tabs:
        first = ids[tab["panes"][0]]
        beside, cols, rows = tmux("display", "-p", "-t", first, "#{?@tmuxxx_side_panel,#{@tmuxxx_side_panel},0} #{window_width} #{window_height}").split()
        two = len(tab["panes"]) == 2
        side = int(beside) or (40 if int(cols) >= 200 or not two else 30)
        tmux("resize-pane", "-t", sides[tab["name"]], "-x", str(side))
        if two:
            # The label row on top is not one of the first pane's rows.
            across = tab["dir"] == "h"
            room = int(cols) - side - 2 if across else int(rows) - 1
            tmux("resize-pane", "-t", first, "-x" if across else "-y", str(int(tab["split"] * room + 0.5) - (0 if across else 1)))


if sys.argv[1] == "up":
    up(sys.argv[3])
elif sys.argv[1] == "size":
    size()
else:
    tmux("kill-server")
