// Obsidian's own Markdown forms, pure: a wikilink into an obsidian://open
// address (or a same-note heading link), an embed into a picture or a note
// link, and a callout's first line into its type, colour, title and fold.
//
// A wikilink names the vault by its key (the registry's id, which the host
// reads; the folder's name when the registry does not list it), so two
// vaults with the same folder name cannot be confused. `[[Note#Part]]` and
// `[[Note#^block]]` send `Note#Part` as the file, percent-encoded, which
// Obsidian opens at that heading or block.

// Callout types and their aliases, grouped onto the theme's tones.
const TONES = {
  info: ['note', 'info', 'todo'],
  ok: ['abstract', 'summary', 'tldr', 'tip', 'hint', 'important', 'success', 'check', 'done'],
  warn: ['question', 'help', 'faq', 'warning', 'caution', 'attention'],
  bad: ['failure', 'fail', 'missing', 'danger', 'error', 'bug'],
  obsidian: ['example'],
  muted: ['quote', 'cite'],
};
const TONE_OF = new Map(Object.entries(TONES).flatMap(([tone, types]) => types.map((t) => [t, tone])));
const CALLOUT = /^\[!([^\]\s]+)\]([+-]?)(?:\s+(.*))?$/;
const SIZE = /^(\d+)(?:x(\d+))?$/;

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Splits at the first occurrence of sep: [before, after or null].
function cut(s, sep) {
  const i = s.indexOf(sep);
  return i < 0 ? [s, null] : [s.slice(0, i), s.slice(i + 1)];
}

// The literal name as a target decodeTarget gives back unchanged: each
// segment percent-encoded, so a % or # in the name survives the one decode.
const encodePath = (name) => name.split('/').map(encodeURIComponent).join('/');

// [[inner]] into { href, label }. href is null outside a vault, except for a
// link to a heading in the same note ([[#Setup]]), which is a fragment link
// in or out of a vault.
export function wikilink(inner, vaultKey) {
  const [target, alias] = cut(String(inner), '|');
  const [note, part] = cut(target.trim(), '#');
  const label = alias != null && alias.trim() ? alias.trim() : null;
  if (!note.trim()) {
    if (!part) return { href: null, label: label || target };
    return { href: '#' + encodeURIComponent(part), label: label || part };
  }
  const shown = label || (part ? `${note.trim()} > ${part}` : note.trim());
  if (!vaultKey) return { href: null, label: shown };
  const file = part ? `${note.trim()}#${part}` : note.trim();
  return { href: `obsidian://open?vault=${encodeURIComponent(vaultKey)}&file=${encodeURIComponent(file)}`, label: shown };
}

// ![[inner]] into a picture, { kind: 'picture', ref, width, height }, or a
// note, { kind: 'note', target, label }: a name with no extension, or .md,
// is a note; anything else is tried as a picture. `|500` gives a width,
// `|300x200` both; another text after | is a note's label.
export function embed(inner) {
  const [target, after] = cut(String(inner), '|');
  const name = target.trim();
  const base = cut(name, '#')[0];
  const last = base.slice(base.lastIndexOf('/') + 1);
  const dot = last.lastIndexOf('.');
  const ext = dot > 0 ? last.slice(dot + 1).toLowerCase() : '';
  if (!ext || ext === 'md') {
    const label = after != null && after.trim() && !SIZE.test(after.trim()) ? after.trim() : null;
    return { kind: 'note', target: name, label: label || name };
  }
  const size = after != null ? SIZE.exec(after.trim()) : null;
  return {
    kind: 'picture',
    ref: encodePath(base),
    width: size ? Number(size[1]) : null,
    height: size && size[2] ? Number(size[2]) : null,
  };
}

// A callout's first line, `[!type]`, `[!type]+ Title`, into
// { type, tone, title, fold } or null. An unknown type draws as a note with
// its own name as the title; fold is '+', '-' or null.
export function callout(firstLine) {
  const m = CALLOUT.exec(String(firstLine).trim());
  if (!m) return null;
  const named = m[1].toLowerCase();
  const known = TONE_OF.has(named);
  const type = known ? named : 'note';
  return {
    type,
    tone: TONE_OF.get(type),
    title: m[3] && m[3].trim() ? m[3].trim() : capital(known ? named : m[1]),
    fold: m[2] || null,
  };
}

export const CALLOUT_TYPES = [...TONE_OF.keys()];
