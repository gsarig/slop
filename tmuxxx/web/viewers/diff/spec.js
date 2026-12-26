// The comparison a request's text names, for git.py collect. Pure.
//
// Empty text is the default rule (git.py decides: everything uncommitted,
// else the branch against the default branch, else the last commit).
// Otherwise one of: --staged (or --cached), --unstaged, one revision R (R
// against the working tree), A..B, A...B (from where A and B meet), or A B.
// A revision is a word of REVISION's characters that does not start with a
// dash, so nothing in the text can reach git as an option; git.py checks
// the same rule again before it runs git.
//
// `--repo <folder>`, anywhere in the text, names the repo instead of the
// pane's own; the folder must be absolute. scripts/tmuxxx.sh sends one
// argument per line, so the folder is the whole line after `--repo` (spaces
// and all), or the next word when both share a line; every other line splits
// on spaces, as a header click's empty text or a caller's "main HEAD~1" does.
//
// Returns { kind: 'default' | 'staged' | 'unstaged' | 'revs', words } with
// the words to pass to git.py as they are, plus repo when the text names one,
// or { error: 'not a comparison' }.

export const REVISION = /^[A-Za-z0-9_][A-Za-z0-9._/@{}~^:+-]*$/;
const FOLDER = /^\/[^\0]*$/;
const REFUSED = { error: 'not a comparison' };

// The text's words, with the --repo folder taken out; null when --repo is
// given twice or without a folder.
function split(text) {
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
      if (repo !== null) return null;
      if (i + 1 < parts.length) repo = parts[++i];
      else want = true;
    }
  }
  if (want || (repo !== null && !FOLDER.test(repo))) return null;
  return { words, repo };
}

// A revision word, or a range of two of them joined by .. or ...
function revisionWord(word) {
  const m = /^(.*?)(\.\.\.?)(.*)$/.exec(word);
  if (!m) return REVISION.test(word);
  const [, a, , b] = m;
  return REVISION.test(a) && REVISION.test(b) && !a.endsWith('.') && !b.startsWith('.') && !b.includes('..');
}

export function parseSpec(text) {
  const parts = split(text);
  if (!parts) return REFUSED;
  const spec = comparison(parts.words);
  if (spec.error || parts.repo === null) return spec;
  return { ...spec, repo: parts.repo };
}

function comparison(words) {
  if (!words.length) return { kind: 'default', words: [] };
  if (words.length === 1 && (words[0] === '--staged' || words[0] === '--cached')) return { kind: 'staged', words: ['--staged'] };
  if (words.length === 1 && words[0] === '--unstaged') return { kind: 'unstaged', words };
  if (words.length === 1 && revisionWord(words[0])) return { kind: 'revs', words };
  if (words.length === 2 && words.every((w) => REVISION.test(w) && !w.includes('..'))) return { kind: 'revs', words };
  return REFUSED;
}
