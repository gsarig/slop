// git.py's output, split: its first line is the meta (JSON), the rest the
// patch or the file's text. Pure. Returns { meta, patch } or { error } with
// the reason in words for the log; a meta that reports git.py's own refusal
// comes back as { meta } with meta.error { key, text }.

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStrings = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');

function checkNote(n) {
  return isObject(n) && typeof n.key === 'string' && Number.isInteger(n.count) && isStrings(n.paths);
}

function checkBig(b) {
  return isObject(b) && typeof b.path === 'string' && (b.oldPath === null || typeof b.oldPath === 'string')
    && Number.isInteger(b.added) && Number.isInteger(b.deleted) && Number.isInteger(b.bytes);
}

export function readOutput(out) {
  const text = String(out || '');
  const nl = text.indexOf('\n');
  const head = nl === -1 ? text : text.slice(0, nl);
  let meta;
  try {
    meta = JSON.parse(head);
  } catch {
    return { error: 'the first line is not JSON' };
  }
  if (!isObject(meta) || meta.v !== 1) return { error: 'not version 1' };
  if (meta.error !== undefined) {
    if (!isObject(meta.error) || typeof meta.error.key !== 'string' || typeof meta.error.text !== 'string') return { error: 'a malformed error' };
    return { meta, patch: '' };
  }
  if (typeof meta.repo !== 'string' || !meta.repo) return { error: 'no repo' };
  if (meta.notes !== undefined && !(Array.isArray(meta.notes) && meta.notes.every(checkNote))) return { error: 'malformed notes' };
  if (meta.big !== undefined && !(Array.isArray(meta.big) && meta.big.every(checkBig))) return { error: 'malformed big entries' };
  if (meta.cmp !== undefined && !(isObject(meta.cmp) && typeof meta.cmp.kind === 'string')) return { error: 'malformed comparison' };
  return { meta, patch: nl === -1 ? '' : text.slice(nl + 1) };
}
