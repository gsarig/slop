// merge.py state's output, checked and turned into what the page shows: the
// groups, each file's buttons and note, the selection after a reload, the
// subtitle and the column labels. Pure; every word comes from words.json.
//
// Groups: Unresolved (markers left, or binary, deleted on one side or a
// submodule), Auto-resolved (still unmerged in git, no marker left) and
// Resolved (staged, from git's resolve-undo list), each sorted by path.
// "Not yet accepted" is the first two together, as the ⑂ item counts.

export const GROUPS = ['unresolved', 'auto', 'resolved'];
const NOTES = new Set(['binary', 'deletedOurs', 'deletedTheirs', 'submodule']);
const OPS = new Set(['merge', 'rebase', 'pick']);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isBlob = (v) => v === null || (typeof v === 'string' && /^[0-9a-f]{40,64}$/.test(v));
const isName = (v) => v === null || v === undefined || typeof v === 'string';

export function fill(template, values = {}) {
  return String(template).replace(/\{(\w+)\}/g, (m, k) => (values[k] === undefined || values[k] === null ? m : String(values[k])));
}

function checkFile(f) {
  return isObject(f) && typeof f.path === 'string' && f.path !== '' && GROUPS.includes(f.group)
    && Number.isInteger(f.markers) && f.markers >= 0 && (f.note === null || NOTES.has(f.note))
    && typeof f.onDisk === 'boolean' && isBlob(f.base) && isBlob(f.ours) && isBlob(f.theirs);
}

function checkCommit(c) {
  return c === null || c === undefined || (isObject(c) && typeof c.hash === 'string' && typeof c.subject === 'string');
}

// merge.py state's one line: { state } (state.error for its own refusal,
// state.op null when nothing is in progress) or { error } with the reason.
export function readState(out) {
  let s;
  try {
    s = JSON.parse(String(out || '').trim());
  } catch {
    return { error: 'not JSON' };
  }
  if (!isObject(s) || s.v !== 1) return { error: 'not version 1' };
  if (s.error !== undefined) {
    if (!isObject(s.error) || typeof s.error.key !== 'string' || typeof s.error.text !== 'string') return { error: 'a malformed error' };
    return { state: s };
  }
  if (typeof s.repo !== 'string' || !s.repo || typeof s.gitdir !== 'string' || !s.gitdir) return { error: 'no repo' };
  if (s.op === null) return Number.isInteger(s.unmerged) ? { state: s } : { error: 'no unmerged count' };
  if (!OPS.has(s.op)) return { error: `unknown operation ${JSON.stringify(s.op)}` };
  if (!Array.isArray(s.files) || !s.files.every(checkFile)) return { error: 'malformed files' };
  const n = s.names;
  if (!isObject(n) || ![n.ours, n.theirs, n.branch, n.onto].every(isName) || !checkCommit(n.commit)) return { error: 'malformed names' };
  const p = s.progress;
  if (p !== null && !(isObject(p) && Number.isInteger(p.n) && Number.isInteger(p.m))) return { error: 'malformed progress' };
  return { state: s };
}

// { unresolved, auto, resolved }: each group's files, sorted by path.
export function groups(files) {
  const by = { unresolved: [], auto: [], resolved: [] };
  for (const f of files) by[f.group].push(f);
  for (const g of GROUPS) by[g].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return by;
}

// A file's buttons and its note's words: Auto-resolved files show Accept and
// Discard; binary and deleted-on-one-side files Accept alone, with a note
// saying what it stages; submodules and Resolved files nothing.
export function actions(file, words) {
  const none = { accept: false, discard: false, note: null };
  if (file.group === 'resolved') return none;
  if (file.note === 'submodule') return { ...none, note: words.notes.submodule };
  if (file.note === 'binary') return { accept: true, discard: false, note: words.notes.binary };
  if (file.note === 'deletedOurs' || file.note === 'deletedTheirs') {
    const side = file.note === 'deletedOurs' ? words.notes.ours : words.notes.theirs;
    return { accept: true, discard: false, note: fill(file.onDisk ? words.notes.deletedKept : words.notes.deletedGone, { side }) };
  }
  if (file.group === 'auto') return { accept: true, discard: true, note: null };
  return none;
}

// The path to select after a load: the same one while it is listed, else
// the first Unresolved, else the first Auto-resolved, else the first
// Resolved; null with no files.
export function pickSelection(files, previous) {
  if (previous && files.some((f) => f.path === previous)) return previous;
  const by = groups(files);
  for (const g of GROUPS) if (by[g].length) return by[g][0].path;
  return null;
}

const base = (repo) => String(repo).replace(/\/+$/, '').split('/').pop() || repo;

// What the operation is, in words: "merging feat into main", "rebasing feat
// onto main, commit 1 of 2", "cherry-picking 1a2b3c4 onto main".
export function operationWords(state, words) {
  const n = state.names;
  const fb = words.fallback;
  if (state.op === 'merge') return fill(words.header.merge, { theirs: n.theirs || fb.theirs, ours: n.ours || fb.branch });
  if (state.op === 'pick') return fill(words.header.pick, { hash: (n.commit && n.commit.hash) || fb.commit, ours: n.ours || fb.branch });
  const values = { branch: n.branch || fb.branch, onto: n.onto || fb.onto };
  if (state.progress) return fill(words.header.rebaseProgress, { ...values, ...state.progress });
  return fill(words.header.rebase, values);
}

// The panel's subtitle: the repo, the operation and what is left, or, with
// every file accepted, what comes next (commit a merge, continue a rebase or
// a cherry-pick).
export function subtitle(state, words) {
  const by = groups(state.files);
  const values = { repo: base(state.repo), header: operationWords(state, words) };
  if (by.unresolved.length) return fill(words.subtitle.unresolved, { ...values, count: by.unresolved.length });
  if (by.auto.length) return fill(words.subtitle.toAccept, { ...values, count: by.auto.length });
  if (by.resolved.length) return state.op === 'merge' ? words.subtitle.allResolvedCommit : words.subtitle.allResolvedContinue;
  return fill(words.subtitle.noFiles, values);
}

// The left (stage 2) and right (stage 3) columns' labels.
export function labels(state, words) {
  const n = state.names;
  const fb = words.fallback;
  const L = words.labels;
  const commit = n.commit || { hash: fb.commit, subject: '' };
  if (state.op === 'merge') {
    return { left: fill(L.yours, { name: n.ours || fb.branch }), right: fill(L.theirs, { name: n.theirs || fb.theirs }) };
  }
  if (state.op === 'pick') {
    return { left: fill(L.yours, { name: n.ours || fb.branch }), right: fill(L.cherryPick, commit) };
  }
  const right = n.branch ? fill(L.yourCommit, { branch: n.branch, ...commit }) : fill(L.yourCommitNoBranch, commit);
  return { left: fill(L.rebasingOnto, { name: n.onto || fb.onto }), right };
}

// "2 conflicts", "1 conflict" or "no conflicts left", for the file bar.
export function markerWords(file, words) {
  if (file.markers === 1) return words.markersOne;
  return file.markers ? fill(words.markers, { count: file.markers }) : words.noMarkers;
}

// The paths the 2 s check watches: every listed file, sorted, since an Accept
// moves its file in the list and the check's token depends on the order.
export const watched = (state) => state.files.map((f) => f.path).sort();
