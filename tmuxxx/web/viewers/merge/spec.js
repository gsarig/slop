// The repo a request's text names, for merge.py state. Pure.
//
// Empty text is the pane's own repo (merge.py decides: the Claude header's
// merge or review item, else the pane's folder). `--repo <folder>` names
// another; the folder must be absolute. scripts/tmuxxx.sh sends one argument
// per line, so the folder is the whole line after `--repo` (spaces and all),
// or the next word when both share a line. Any other word is refused.
//
// Returns { repo } (null for the pane's own) or { error }.
//
// The --repo parsing copies the diff viewer's spec.js on purpose, so either
// viewer can be deleted alone.

const FOLDER = /^\/[^\0]*$/;
const REFUSED = { error: 'not a merge request' };

export function parseSpec(text) {
  const words = [];
  let repo = null;
  let want = false;
  for (const line of String(text || '').split('\n')) {
    if (want) {
      repo = line.trim();
      want = false;
      continue;
    }
    const parts = line.trim().split(/\s+/).filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] !== '--repo') {
        words.push(parts[i]);
        continue;
      }
      if (repo !== null) return REFUSED;
      if (i + 1 < parts.length) repo = parts[++i];
      else want = true;
    }
  }
  if (want || words.length || (repo !== null && !FOLDER.test(repo))) return REFUSED;
  return { repo };
}
