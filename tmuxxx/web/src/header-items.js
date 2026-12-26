// Header items: the Claude status line's first line as the pane header draws
// it, read from the pane option @claude_header, and the rule for what fits.
// Pure, so it runs under Node tests; header.js draws the result.
//
// The option holds one line of JSON, {"v": 1, "items": [...]}, written by
// Claude's status line script on every render. That script changes the moment
// its file does, while the app changes only on reinstall, so an item this
// version cannot read (a kind it does not know, a field of the wrong type) is
// skipped alone and the rest still show; only broken JSON or another version
// number gives no items.

// Left to right after the label, whatever order the option lists them in.
export const ORDER = ['path', 'branch', 'site', 'studio', 'note', 'ticket', 'mockup', 'review', 'merge'];

// The kinds that open a viewer in the panel (viewers.js) instead of a link,
// and the viewer each opens.
export const VIEWER_ITEMS = { review: 'diff', merge: 'merge' };

// How far a width may sit past a whole pixel and still count as that pixel,
// so a layout value like 18.0000001 is not rounded up to 19. Below Chrome's
// layout unit (1/64 px) at every display scale, so a real overshoot of one
// unit is never taken for float noise.
const ROUNDING_SLACK = 0.005;

// The fields each kind must carry as strings; url may be empty (no link).
// review's repo is the git work tree's top folder, which the diff viewer
// reads for itself, so the page only checks that it is there.
const FIELDS = {
  path: ['icon', 'full', 'url'],
  branch: ['icon', 'text', 'url'],
  site: ['icon', 'url'],
  studio: ['icon', 'url'],
  note: ['icon', 'target', 'url'],
  ticket: ['icon', 'tracker', 'id', 'url'],
  mockup: ['icon', 'url'],
  review: ['repo'],
  // A merge, rebase or cherry-pick with conflicts: count is the files not
  // yet accepted (still unmerged in git), op the operation, which picks the
  // words once count is 0.
  merge: ['repo', 'count', 'op'],
};
// Fields that must hold one of a few words, since the page picks its words
// and look from them.
const WORDS = {
  target: new Set(['ticket', 'project', 'vault']),
  tracker: new Set(['jira', 'teamwork']),
  op: new Set(['merge', 'rebase', 'pick']),
};
// Fields that must be a whole number written in digits.
const DIGITS = new Set(['count']);
// The colours an item may name; each is a theme key with a .tone-<name>
// class in app.css. Another name draws the item in the header's own colour.
const TONES = new Set(['sanity', 'obsidian']);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// One item, or a reason it cannot be drawn.
function readItem(raw) {
  if (!isObject(raw)) return { reason: 'not an object' };
  const fields = FIELDS[raw.kind];
  if (!fields) return { reason: `unknown kind ${JSON.stringify(raw.kind)}` };
  const item = { kind: raw.kind };
  for (const name of fields) {
    if (typeof raw[name] !== 'string') return { reason: `${raw.kind} ${name} is not a string` };
    if (WORDS[name] && !WORDS[name].has(raw[name])) return { reason: `${raw.kind} ${name} ${JSON.stringify(raw[name])}` };
    if (DIGITS.has(name) && !/^\d+$/.test(raw[name])) return { reason: `${raw.kind} ${name} ${JSON.stringify(raw[name])} is not digits` };
    item[name] = raw[name];
  }
  if (raw.kind === 'path') {
    const forms = raw.forms;
    if (!Array.isArray(forms) || !forms.length || forms.some((f) => typeof f !== 'string')) {
      return { reason: 'path forms is not a list of strings' };
    }
    item.forms = [...forms];
  }
  if (raw.tone !== undefined && typeof raw.tone !== 'string') return { reason: `${raw.kind} tone is not a string` };
  item.tone = TONES.has(raw.tone) ? raw.tone : null;
  return { item };
}

// value: the option's text. Returns { items, error, skipped }: items in
// ORDER (one per kind, the first if the option repeats one), error a reason
// when nothing could be read (null when the option is empty or read), and
// skipped [{ reason, item }] for each item left out, item its JSON text.
export function parseHeaderItems(value) {
  const none = (error) => ({ items: [], error, skipped: [] });
  if (!value) return none(null);
  let doc;
  try {
    doc = JSON.parse(value);
  } catch (err) {
    return none(`not JSON: ${err.message}`);
  }
  if (!isObject(doc) || doc.v !== 1) return none(`version ${isObject(doc) ? JSON.stringify(doc.v) : '(none)'}`);
  if (!Array.isArray(doc.items)) return none('items is not a list');
  const byKind = new Map();
  const skipped = [];
  for (const raw of doc.items) {
    const { item, reason } = readItem(raw);
    if (item) {
      if (!byKind.has(item.kind)) byKind.set(item.kind, item);
    } else {
      skipped.push({ reason, item: JSON.stringify(raw) });
    }
  }
  return { items: ORDER.filter((k) => byKind.has(k)).map((k) => byKind.get(k)), error: null, skipped };
}

// What fits in a header `room` pixels wide: the label, then the items in
// order, each with a gap before it, and "⋯" (more) after a gap when any item
// is hidden. items: [{ widths }], one width per form for the path (longest
// first), one for the others. With every item shown, the longest path form
// that fits; failing that, the rightmost item goes behind "⋯" and the forms
// are tried again, down to no items. Returns { shown, form }: how many items
// show, from the left, and which path form. With nothing fitting, shown is 0
// and the label is cut by the page.
//
// Widths are the page's fractional ones. Each is rounded up and the room down
// before they are added, so the row the fold picks is never wider than the
// header by even a fraction of a pixel: the label is the only piece that
// shrinks, so any overshoot would cut it to an ellipsis while items still
// show. Whole-pixel widths (offsetWidth) are not enough, since the browser
// snaps each one up or down by where the element sits.
export function fitHeader({ room, label, gap, more, items }) {
  const up = (w) => Math.ceil(w - ROUNDING_SLACK);
  const free = Math.floor(room + ROUNDING_SLACK);
  for (let shown = items.length; shown > 0; shown--) {
    const forms = Math.max(1, ...items.slice(0, shown).map((it) => (it.widths || []).length));
    const tail = shown < items.length ? up(gap) + up(more) : 0;
    for (let form = 0; form < forms; form++) {
      let width = up(label) + tail;
      for (const it of items.slice(0, shown)) {
        const w = it.widths || [0];
        width += up(gap) + up(w[Math.min(form, w.length - 1)]);
      }
      if (width <= free) return { shown, form };
    }
  }
  return { shown: 0, form: 0 };
}
