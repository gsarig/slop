// Header view: one pane header's label and items (header-items.js), drawn in
// the frame's header row, and the fold: when the row runs out of room, the
// path shortens through its forms, then items go behind "⋯" from the right,
// then the label is cut (CSS). Markup is the frame <template> in index.html,
// styles in app.css, tooltips and names in strings.json.
//
// Width is measured only when the label or the items change: each is drawn
// once and read back (the path once per form), and the widths are kept, so a
// resize reruns the fold on numbers alone. A label run is { text, fg, bold,
// icon } from border-label.js, with svg for a picture and slot for a badge.
//
// A ticket's lifecycle chip (lifecycle.js) sits last, at the header's right
// edge, in its own slot, and never folds: the fold gets the header's room
// minus the chip and one gap, so items go behind "⋯" first and the label is
// cut last. The button for a session's own shell (session-shell.js) sits
// right after the label and never folds either: its room comes off the fold's
// the same way.
//
// A Claude pane's header may have two rows (geometry.js, .two-row in
// app.css): the label, the shell's button and the chip on the first, the items and "⋯" on the
// second. Then the fold works on the second row alone, and the label is cut
// only when its own row is too narrow.

import { fitHeader, VIEWER_ITEMS } from './header-items.js';
import { fill } from './words.js';

// The header's parts that keep their own presses and leave the active pane
// as it is: an item that opens a link or a viewer (both have the link
// class), "⋯", the lifecycle chip, the button for a session's shell and that
// shell's ✕.
// frames.js keeps them out of a floating island's drag with the same selector.
export const OWN_PRESS = '.hitem.link, .more, .lchip, .hshell, .hclose';

// strings.headerItems key for an item: its kind, or kind.target for a note
// and kind.tracker for a ticket, whose words differ by those.
function wordsKey(item) {
  if (item.kind === 'note') return `note.${item.target}`;
  if (item.kind === 'ticket') return `ticket.${item.tracker}`;
  return item.kind;
}

// An item's tooltip and its name in the "⋯" list. A path is named by its
// full path; an item that opens neither a link nor a viewer gets no tooltip,
// since it opens nothing.
export function itemWords(strings, item) {
  const words = (strings.headerItems || {})[wordsKey(item)] || {};
  const values = { full: item.full || '', text: item.text || '', id: item.id || '', count: item.count || '' };
  const name = fill(words.name || item.kind, values);
  const opens = item.url || VIEWER_ITEMS[item.kind];
  const title = item.kind === 'path' ? values.full : (opens ? fill(titleWords(words, item) || '', values) : '');
  return { name, title };
}

// The tooltip's words: a merge item with every file accepted says what is
// left, committing a merge or continuing a rebase or cherry-pick.
function titleWords(words, item) {
  if (item.kind !== 'merge' || item.count !== '0') return words.title;
  return item.op === 'merge' ? words.titleDone : words.titleDoneContinue;
}

// The merge item's glyph, then its count of files not yet accepted, or a tick
// once there are none.
const MERGE_GLYPH = '⑂';
const MERGE_DONE = '✓';

export class HeaderView {
  // headerEl: the frame's .header, holding .label, .hshell, .items and .more.
  // onLink(url): an item with a link was clicked. onView(viewer): an item
  // that opens a viewer (VIEWER_ITEMS) was clicked. onMore(items, rect): "⋯"
  // was clicked, with the hidden items and its own rectangle in window
  // pixels. onSelect(): a left click elsewhere on the header, which makes its
  // pane active, as a tool window's header does in an IDE. onShell(): the
  // button for the session's shell was clicked. onClose(): the ✕ of a
  // session's shell was clicked.
  constructor(doc, headerEl, strings, onLink, onMore, onSelect, onView, onShell, onClose) {
    this.doc = doc;
    this.el = headerEl;
    this.strings = strings;
    this.onLink = onLink || (() => {});
    this.onView = onView || (() => {});
    this.onMore = onMore || (() => {});
    this.onSelect = onSelect || (() => {});
    headerEl.addEventListener('click', (e) => {
      if (e.button !== 0 || (e.target.closest && e.target.closest(OWN_PRESS))) return;
      this.onSelect();
    });
    this.labelEl = headerEl.querySelector('.label');
    this.itemsEl = headerEl.querySelector('.items');
    this.moreEl = headerEl.querySelector('.more');
    this.slotEl = headerEl.querySelector('.lslot');
    this.chipEl = null;
    this.shellEl = headerEl.querySelector('.hshell');
    this.shellEl.title = strings.shellOpen || '';
    this.shellEl.setAttribute('aria-label', this.shellEl.title);
    this.shellEl.addEventListener('mousedown', (e) => e.preventDefault());
    this.shellEl.addEventListener('click', () => onShell && onShell());
    this.closeEl = headerEl.querySelector('.hclose');
    this.closeEl.title = strings.shellClose || '';
    this.closeEl.setAttribute('aria-label', this.closeEl.title);
    this.closeEl.addEventListener('mousedown', (e) => e.preventDefault());
    this.closeEl.addEventListener('click', () => onClose && onClose());
    this.moreEl.title = strings.headerMore || '';
    this.moreEl.addEventListener('mousedown', (e) => e.preventDefault());
    this.moreEl.addEventListener('click', () => this.onMore(this.hiddenItems, this.moreEl.getBoundingClientRect()));
    this.runs = null;
    this.source = null;
    this.items = [];
    this.hiddenItems = [];
    this.sizes = null;
    this.fitted = null;
    // The width of the last fit, kept apart from the fold itself.
    this.fittedWidth = null;
    this.box = null;
    this.two = false;
    // The current path's form widths by text, kept while only the label
    // changes.
    this.formWidths = new Map();
  }

  // The header's rows (geometry.js's box): 2 lays it out in two rows, any
  // other count in one. A switch measures again at the next fit: in two rows
  // the label grows to fill its row, so a width kept from there would read as
  // wide as the row and fold every item behind "⋯" in one row; the padding
  // differs between the two forms when a chip shows.
  rows(n) {
    const two = n === 2;
    if (two === this.two) return;
    this.two = two;
    this.el.classList.toggle('two-row', two);
    this.sizes = null;
    this.fitted = null;
    this.box = null;
  }

  // Draws the label and items when either changed; returns whether they did.
  // Compared by identity: the frame parses the label again only when tmux's
  // string changed, and the session builds a new item list only when the
  // option's text did.
  show(runs, items) {
    if (runs === this.runs && items === this.source) return false;
    this.runs = runs;
    this.source = items;
    this.labelEl.replaceChildren(...runs.map((r) => {
      const s = this.doc.createElement('span');
      // A run with svg is drawn as that picture in its colour (app.css), its
      // glyph kept as its accessible name.
      if (r.svg) {
        s.className = `lic lic-${r.svg}`;
        s.setAttribute('aria-label', r.text);
      } else {
        s.textContent = r.text;
      }
      // The slot badge's colours are the pane's, from app.css.
      if (r.slot) s.classList.add('slot');
      else if (r.fg) s.style.color = r.fg;
      if (r.bold) s.classList.add('bold');
      if (r.icon) s.classList.add('icon');
      return s;
    }));
    this.items = items.map((item) => ({ item, el: this._itemEl(item) }));
    this.itemsEl.replaceChildren(...this.items.map((x) => x.el));
    this.itemsEl.hidden = !items.length;
    this.hiddenItems = [];
    this.sizes = null;
    this.fitted = null;
    this.box = null;
    return true;
  }

  // Puts the lifecycle chip `el` in its slot, or empties it (null); the
  // widths are read again at the next fit when it changed.
  chip(el) {
    if (el === this.chipEl) return;
    this.chipEl = el;
    this.slotEl.replaceChildren(...(el ? [el] : []));
    this.slotEl.hidden = !el;
    this.sizes = null;
    this.fitted = null;
    this.box = null;
  }

  // The button for the session's shell: 'none', 'closed' or 'open' (lit). The
  // widths are read again at the next fit when it comes or goes.
  shellButton(state) {
    const hidden = state === 'none';
    this.shellEl.classList.toggle('on', state === 'open');
    this.shellEl.setAttribute('aria-pressed', String(state === 'open'));
    if (this.shellEl.hidden === hidden) return;
    this.shellEl.hidden = hidden;
    this.sizes = null;
    this.fitted = null;
    this.box = null;
  }

  // The ✕ at the right end, for a session's own shell, whose header holds
  // nothing else beside its label: the fold needs no room for it.
  closeButton(shown) {
    if (this.closeEl.hidden === !shown) return;
    this.closeEl.hidden = !shown;
    this.fitted = null;
    this.box = null;
  }

  _itemEl(item) {
    const el = this.doc.createElement('span');
    el.className = `hitem kind-${item.kind}`;
    if (item.tone) el.classList.add(`tone-${item.tone}`);
    const { title } = itemWords(this.strings, item);
    if (title) el.title = title;
    if (item.icon) {
      const icon = this.doc.createElement('span');
      icon.className = 'hicon icon';
      icon.textContent = item.icon;
      // Teamwork's icon is the letters "t.", bold as the status line draws them.
      if (item.kind === 'ticket' && item.tracker === 'teamwork') icon.classList.add('bold');
      el.append(icon);
    }
    const text = item.kind === 'path' ? item.forms[0] : item.kind === 'branch' ? item.text : '';
    if (text) {
      const t = this.doc.createElement('span');
      t.className = 'htext';
      t.textContent = text;
      el.append(t);
    }
    // The diff item is a + and a − in the added and removed colours (app.css).
    if (item.kind === 'review') {
      const pm = this.doc.createElement('span');
      pm.className = 'pm';
      for (const [cls, sign] of [['p', '+'], ['m', '\u2212']]) {
        const s = this.doc.createElement('span');
        s.className = cls;
        s.textContent = sign;
        pm.append(s);
      }
      el.append(pm);
    }
    // The merge item is ⑂ in the warn colour, then the count or ✓ (app.css).
    if (item.kind === 'merge') {
      const glyph = this.doc.createElement('span');
      glyph.className = 'mg';
      glyph.textContent = MERGE_GLYPH;
      const count = this.doc.createElement('span');
      count.className = 'htext';
      count.textContent = item.count === '0' ? MERGE_DONE : item.count;
      el.append(glyph, count);
    }
    const viewer = VIEWER_ITEMS[item.kind];
    if (item.url || viewer) {
      el.classList.add('link');
      el.addEventListener('mousedown', (e) => e.preventDefault());
      el.addEventListener('click', () => (viewer ? this.onView(viewer) : this.onLink(item.url)));
    }
    return el;
  }

  // Reads every width the fold needs, with all items shown at the path's
  // longest form. Runs only after a change, and only while the header shows.
  // Widths are the layout's fractional ones (getBoundingClientRect), never
  // offsetWidth or scrollWidth: those snap each element to a whole pixel, up
  // or down by where it sits, and nine of them can add up to a few pixels
  // short, which the browser then takes from the label. The label is read
  // with shrinking off, at its full width.
  _measure() {
    const cs = getComputedStyle(this.el);
    const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const gap = parseFloat(cs.columnGap) || 0;
    const width = (el) => el.getBoundingClientRect().width;
    for (const x of this.items) x.el.hidden = false;
    this.moreEl.hidden = false;
    const kept = new Map();
    const widths = this.items.map(({ item, el }) => {
      if (item.kind !== 'path') return [width(el)];
      const text = el.querySelector('.htext');
      const out = item.forms.map((form) => {
        let w = this.formWidths.get(form);
        if (w === undefined) {
          text.textContent = form;
          w = width(el);
        }
        kept.set(form, w);
        return w;
      });
      text.textContent = item.forms[0];
      return out;
    });
    this.formWidths = kept;
    this.labelEl.style.flexShrink = '0';
    const label = width(this.labelEl);
    this.labelEl.style.flexShrink = '';
    this.sizes = {
      pad, gap, label, more: width(this.moreEl), items: widths.map((w) => ({ widths: w })),
      chip: this.slotEl.hidden ? 0 : width(this.slotEl),
      shell: this.shellEl.hidden ? 0 : width(this.shellEl),
    };
  }

  // Fits the header to its island's width in pixels. held: the island is drawn
  // at another width for now (a drag of the window). The same fold then reads
  // nothing, and click boxes read for a new one leave no width behind, so the
  // next ordinary fit reads them again where the chip then sits.
  fit(width, held = false) {
    if (this.el.hidden) return;
    if (!this.sizes) this._measure();
    const { pad, gap, label, more, items, chip, shell } = this.sizes;
    // In two rows the second row holds only the items and "⋯": no label, no
    // button and no chip. fitHeader counts a gap before the first item, which that row
    // does not have, so the room gets it back. Exact, since the header's gap
    // is a whole pixel and fitHeader rounds widths up to whole pixels.
    const room = this.two ? width - pad + gap : width - pad - (chip ? chip + gap : 0) - (shell ? shell + gap : 0);
    const { shown, form } = fitHeader({ room, label: this.two ? 0 : label, gap, more, items });
    // The same fold at another width still moves what sits at the right edge
    // (the chip), so the click boxes are read again.
    if (this.fitted && this.fitted.shown === shown && this.fitted.form === form) {
      if (!held && this.fittedWidth !== width) {
        this.fittedWidth = width;
        this.box = this._boxes();
      }
      return;
    }
    this.fitted = { shown, form };
    this.fittedWidth = held ? null : width;
    this.items.forEach(({ item, el }, i) => {
      el.hidden = i >= shown;
      if (item.kind === 'path') el.querySelector('.htext').textContent = item.forms[Math.min(form, item.forms.length - 1)];
    });
    this.hiddenItems = this.items.slice(shown).map((x) => x.item);
    this.moreEl.hidden = !this.hiddenItems.length;
    this.box = this._boxes();
  }

  // The header's clickable parts as boxes in the header's pixels: the shown
  // items with "⋯" as one, and the shell's button, the lifecycle chip and the
  // ✕ as others, since one box spanning them would also cover the empty stretch
  // between them, where the header row should still drag. Fractional,
  // as the fold measures, rather than snapped offsets.
  _boxes() {
    const header = this.el.getBoundingClientRect();
    const span = (els) => {
      if (!els.length) return null;
      const rects = els.map((e) => e.getBoundingClientRect());
      const left = Math.min(...rects.map((r) => r.left)) - header.left;
      const right = Math.max(...rects.map((r) => r.left + r.width)) - header.left;
      return { left, top: 0, width: right - left, height: header.height };
    };
    const items = span([...this.items.filter((x) => !x.el.hidden).map((x) => x.el), ...(this.moreEl.hidden ? [] : [this.moreEl])]);
    const alone = [this.shellEl, this.slotEl, this.closeEl].map((el) => span(el.hidden ? [] : [el]));
    return [items, ...alone].filter(Boolean);
  }

  // The clickable parts' boxes in the header's pixels, as of the last fit.
  itemsBoxes() {
    return (this.box || []).map((b) => ({ ...b }));
  }
}
