"""The diff viewer's one claude caller, run in WSL as a tmuxxx job.

    explain <pane>    standard input: {"system": ..., "prompt": ...} as JSON

Runs one `claude -p` with the account, profile and backend of the Claude
session in that pane: it finds the session's `claude` process under the
pane, takes an allowlist of variables from that process's environment and
starts `claude` with exactly those, so the call bills where the session
does. The values never leave that process: not in a tmux option, a buffer, a
file, a log line or this script's output, and any token value an error text
echoes is masked before it is printed.

Prints one line of JSON: {ok, text, error, usage, modelUsage, costUsd,
durationMs}, plus timeout or noSession when they apply.
"""
import json
import os
import shutil
import subprocess
import sys

# What decides which account, profile or endpoint serves the call (and what
# claude needs to run at all); nothing of the session's own plumbing.
ALLOW = [
    "PATH", "HOME", "TERM",
    "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy", "NODE_EXTRA_CA_CERTS",
    "ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_MODEL", "CLAUDE_CONFIG_DIR",
    "ANTHROPIC_SMALL_FAST_MODEL", "CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS",
]
SECRETS = ["ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY"]
TIMEOUT_S = 30
MAX_ERROR = 500
DEFAULT_MODEL = "sonnet"
STATE_DIR = (".local", "state", "tmuxxx", "explain")


def flags(system, model):
    # The call: no settings, hooks or tools of the caller's, the
    # fixed system prompt in place of the default one, no transcript, low
    # effort, JSON out.
    return ["-p", "--restricted", "--no-session-persistence", "--system-prompt", system,
            "--tools", "", "--permission-prompts", "none", "--strict-mcp-config",
            "--effort", "low", "--model", model, "--output-format", "json"]


def out(result):
    sys.stdout.write(json.dumps(result, ensure_ascii=True) + "\n")
    sys.stdout.flush()


def fail(error, **extra):
    out({"ok": False, "text": "", "error": error[:MAX_ERROR], "usage": None, "modelUsage": None,
         "costUsd": None, "durationMs": None, **extra})


def pane_pid(pane):
    r = subprocess.run(["tmux", "display-message", "-p", "-t", pane, "#{pane_id}\t#{pane_pid}"],
                       stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    found, _, pid = r.stdout.decode("ascii", "replace").strip().partition("\t")
    if r.returncode != 0 or found != pane or not pid.isdigit():
        return None
    return int(pid)


def read(path):
    try:
        with open(path, "rb") as fh:
            return fh.read()
    except OSError:
        return b""


def children():
    """Each process's children, from /proc."""
    kids = {}
    for name in os.listdir("/proc"):
        if not name.isdigit():
            continue
        stat = read(f"/proc/{name}/stat").decode("utf-8", "replace")
        # The command name sits in parentheses and may hold spaces.
        rest = stat[stat.rfind(")") + 2:].split()
        if len(rest) > 1 and rest[1].isdigit():
            kids.setdefault(int(rest[1]), []).append(int(name))
    return kids


def is_claude(pid):
    argv = read(f"/proc/{pid}/cmdline").split(b"\0")
    if argv and os.path.basename(argv[0]) == b"claude":
        return True
    # A script started by its #! line keeps its interpreter as the first
    # word; the kernel names the process after the script.
    return read(f"/proc/{pid}/comm").strip() == b"claude"


def find_claude(root):
    """The shallowest of root and its descendants that is claude, or None:
    a pane started straight on claude has it as its own process."""
    if is_claude(root):
        return root
    kids = children()
    level = [root]
    seen = set()
    while level:
        nxt = []
        for pid in level:
            for kid in sorted(kids.get(pid, [])):
                if kid in seen:
                    continue
                seen.add(kid)
                if is_claude(kid):
                    return kid
                nxt.append(kid)
        level = nxt
    return None


def session_env(pid):
    env = {}
    for entry in read(f"/proc/{pid}/environ").split(b"\0"):
        key, sep, value = entry.partition(b"=")
        if not sep:
            continue
        k = key.decode("utf-8", "replace")
        if k in ALLOW:
            env[k] = value.decode("utf-8", "surrogateescape")
    return env


def session_model(pid, env):
    """With another backend, the session's own --model (its wrapper passes
    the chosen model there); else ANTHROPIC_MODEL; else sonnet."""
    if env.get("ANTHROPIC_BASE_URL"):
        argv = [a.decode("utf-8", "replace") for a in read(f"/proc/{pid}/cmdline").split(b"\0")]
        for i, a in enumerate(argv):
            if a == "--model" and i + 1 < len(argv) and argv[i + 1]:
                return argv[i + 1]
            if a.startswith("--model=") and len(a) > 8:
                return a[8:]
    return env.get("ANTHROPIC_MODEL") or DEFAULT_MODEL


def masker(env):
    secrets = [env[k] for k in SECRETS if env.get(k)]

    def mask(text):
        for s in secrets:
            text = text.replace(s, "***")
        return text
    return mask


def explain(pane, request):
    system = request.get("system")
    prompt = request.get("prompt")
    if not isinstance(system, str) or not isinstance(prompt, str):
        fail("the request needs a system prompt and a prompt")
        return
    root = pane_pid(pane)
    pid = find_claude(root) if root else None
    if not pid:
        fail("no Claude session in this pane", noSession=True)
        return
    env = session_env(pid)
    mask = masker(env)
    model = session_model(pid, env)
    claude = shutil.which("claude", path=env.get("PATH", ""))
    if not claude:
        fail("claude is not on the session's PATH")
        return
    home = env.get("HOME") or os.path.expanduser("~")
    cwd = os.path.join(home, *STATE_DIR)
    os.makedirs(cwd, exist_ok=True)
    try:
        r = subprocess.run([claude, *flags(system, model)], input=prompt.encode("utf-8"), env=env, cwd=cwd,
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=TIMEOUT_S)
    except subprocess.TimeoutExpired:
        fail(f"claude -p timed out after {TIMEOUT_S * 1000}ms", timeout=True)
        return
    stderr = mask(r.stderr.decode("utf-8", "replace"))
    if r.returncode != 0 and not r.stdout.strip():
        fail(mask(f"claude -p failed: {stderr.strip()}"))
        return
    try:
        data = json.loads(r.stdout.decode("utf-8", "replace"))
    except ValueError as err:
        fail(f"claude -p returned non-JSON output: {err}")
        return
    if not isinstance(data, dict):
        fail("claude -p returned an unexpected answer")
        return
    if data.get("is_error") or r.returncode != 0:
        fail(mask(f"claude -p reported an error: {data.get('result') or stderr.strip() or 'unknown'}"))
        return
    result = data.get("result")
    out({
        "ok": True,
        "text": mask(result) if isinstance(result, str) else "",
        "error": None,
        "usage": data.get("usage") if isinstance(data.get("usage"), dict) else None,
        "modelUsage": data.get("modelUsage") if isinstance(data.get("modelUsage"), dict) else None,
        "costUsd": data.get("total_cost_usd") if isinstance(data.get("total_cost_usd"), (int, float)) else None,
        "durationMs": data.get("duration_ms") if isinstance(data.get("duration_ms"), (int, float)) else None,
    })


def main(argv):
    if len(argv) != 2 or argv[0] != "explain":
        fail("usage: claude.py explain <pane>")
        return 0
    try:
        request = json.loads(sys.stdin.buffer.read().decode("utf-8", "replace") or "{}")
    except ValueError:
        request = {}
    try:
        explain(argv[1], request if isinstance(request, dict) else {})
    except Exception as err:  # noqa: BLE001
        # Only the exception's type: its message could quote a value.
        fail(f"claude.py failed: {type(err).__name__}")
    return 0


if __name__ == "__main__":
    # Run as `python3 -c <this> tmuxxx-job <args>` by the job runner, or as a
    # file with its arguments by the tests.
    args = sys.argv[1:]
    if args[:1] == ["tmuxxx-job"]:
        args = args[1:]
    sys.exit(main(args))
