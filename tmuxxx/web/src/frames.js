// Pane frames: each shown pane drawn as an island behind its terminal, with a
// header holding the pane's border label (what tmux draws in the row it
// reserves above the pane) and, for a Claude pane, its status line's items
// (header.js draws and fits them), the active pane darker with a light ring,
// and floating panes as raised islands, whose header and edges are grips the
// view drags. Markup is the <template> in index.html, styles in app.css.
//
// Where each island goes, and how tall its header is, comes from
// geometry.js; this file only draws them. A pane in the top row with no
// label row above it (the tree picker turns pane-border-status off) has no
// header. Main's placeholder (session.js) keeps its island, marked .empty,
// with an empty header that takes no click: the empty panel (empty-panel.js)
// is drawn over it.

import { parseBorderLabel, labelText, labelIcons, labelSlot } from './border-label.js';
import { HeaderView, OWN_PRESS } from './header.js';

// Floating panes stack above the divider handles (z-index 4 in app.css); each
// gets three levels from 10 up, the topmost highest: its frame, a shell's frame
// in the same island, its terminal. Tiled frames sit under every terminal, the
// active one over its neighbours so nothing of theirs is drawn over its ring,
// and a shell's frame over its session's.
const FLOAT_Z = 10;
const TILED_FRAME_Z = 0;
const ACTIVE_FRAME_Z = 1;
const SHELL_FRAME_Z = 2;
const TILED_TERM_Z = 3;

// One shared empty list for panes without header items, and one for the
// empty header of Main's placeholder: the header view compares its inputs by
// identity, so a fresh [] each render would redraw it.
const NO_ITEMS = Object.freeze([]);
const NO_RUNS = Object.freeze([]);

// A floating island's grips, in CSS pixels: a press this close to its left,
// right or bottom edge drags that edge, and a corner grip reaches this many
// times as far along the bottom, so the corner is easy to take. The terminal
// covers the island's middle, so only its header and padding take presses.
const EDGE_MIN = 4;
const CORNER_REACH = 3;
const CURSORS = {
  move: 'move', left: 'ew-resize', right: 'ew-resize', bottom: 'ns-resize',
  'left bottom': 'nesw-resize', 'right bottom': 'nwse-resize',
};

// z-indexes of each pane's frame and terminal. z 0 is tmux's topmost
// floating pane. joined: geometry.js's pairs in one island, which stack as
// one, at the lower of the two's places when they float, and look active while
// either is.
export function stacking(panes, joined = []) {
  const floats = panes.filter((p) => p.visible && p.floating).length;
  const byId = new Map(panes.map((p) => [p.id, p]));
  const out = new Map();
  for (const p of panes) {
    const pair = joined.find((j) => j.session === p.id || j.shell === p.id);
    const isShell = !!pair && pair.shell === p.id;
    const own = pair ? [byId.get(pair.session), byId.get(pair.shell)] : [p];
    const active = own.some((x) => x.active);
    if (p.floating) {
      const rank = Math.max(0, floats - 1 - Math.max(...own.map((x) => x.z)));
      const base = FLOAT_Z + 3 * rank;
      out.set(p.id, { frame: base + (isShell ? 1 : 0), term: base + 2, active });
    } else {
      const frame = active ? ACTIVE_FRAME_Z : TILED_FRAME_Z;
      out.set(p.id, { frame: isShell ? SHELL_FRAME_Z : frame, term: TILED_TERM_Z, active });
    }
  }
  return out;
}

function place(el, box) {
  el.style.left = `${box.left}px`;
  el.style.top = `${box.top}px`;
  el.style.width = `${box.width}px`;
  el.style.height = `${box.height}px`;
}

// The smallest box round both.
function around(a, b) {
  const [left, top] = [Math.min(a.left, b.left), Math.min(a.top, b.top)];
  return {
    left, top,
    width: Math.max(a.left + a.width, b.left + b.width) - left,
    height: Math.max(a.top + a.height, b.top + b.height) - top,
  };
}

export class Frames {
  // template: the <template> holding one .frame; log: (line) -> void;
  // header: { strings, onLink(url), onMore(paneId, items, rect),
  // onSelect(paneId), onView(paneId, viewer) }
  // for the headers' items and clicks (header.js), lifecycle (the
  // LifecycleView) and onStages(stages, rect) for a Claude pane's lifecycle
  // chip and its click, onShell(paneId) for a session's `>_` button,
  // onShellClose(paneId) for the ✕ of a session's shell, and
  // onFloatPress(paneId, edges, event) for a left press on a floating
  // island's header (edges {}) or edge ({ left, right, bottom }), which the
  // view turns into a drag.
  constructor(doc, area, template, log, header = {}) {
    this.doc = doc;
    this.area = area;
    this.template = template;
    this.log = log || (() => {});
    this.header = { strings: {}, ...header };
    // What the header of a session's own shell shows, one list for all of them
    // (see NO_ITEMS).
    this.shellRuns = Object.freeze([{ text: this.header.strings.shellTitle, bold: true }]);
    this.frames = new Map();
    this.pad = 0;
  }

  // panes: the view's panes ({ id, active, floating, z, visible, label,
  // headerItems, stages, placeholder, grips, profile, claude, shellButton,
  // isShell }); boxes:
  // geometry.js's islands by pane id ({ left, top, width, height, header,
  // rows }, and fold, the width its header is folded for, when that is not the
  // island's); palette: the theme's 16 terminal colours, for tmux's colour0 to
  // colour15; pad: the padding round
  // a pane's text, for the floating islands' edge grips; joined: the pairs in
  // one island ({ session, shell, way }, geometry.js). Of such a pair the
  // session's frame is the whole island, its header over its own part, and the
  // shell's lies over it with nothing of its own but its header and the line
  // between the two; it looks active while either is. A shown pane without
  // a box (tmux reported it before its layout) is left hidden until it has one.
  update(panes, boxes, palette, pad = 0, joined = []) {
    this.pad = pad;
    const z = stacking(panes, joined);
    const seen = new Set();
    for (const p of panes) {
      seen.add(p.id);
      let f = this.frames.get(p.id);
      if (!f) {
        f = this._create(p.id);
        this.frames.set(p.id, f);
      }
      const island = p.visible ? boxes.get(p.id) : null;
      f.el.hidden = !island;
      f.el.dataset.pane = p.id;
      if (!island) {
        f.box = null;
        continue;
      }
      const box = { left: island.left, top: island.top, width: island.width, height: island.height, header: island.header };
      const pair = joined.find((j) => j.session === p.id || j.shell === p.id);
      const whole = !!pair && pair.session === p.id;
      place(f.el, whole ? around(box, boxes.get(pair.shell)) : box);
      f.header.style.right = whole && pair.way === 'h' ? `${boxes.get(pair.shell).width}px` : '';
      f.el.classList.toggle('beside', !!pair && !whole && pair.way === 'h');
      f.el.classList.toggle('under', !!pair && !whole && pair.way === 'v');
      f.box = box;
      f.el.style.zIndex = String(z.get(p.id).frame);
      f.el.classList.toggle('active', z.get(p.id).active);
      f.el.classList.toggle('floating', p.floating);
      f.el.classList.toggle('shell', !!p.isShell);
      f.header.hidden = box.header <= 0;
      f.header.style.height = `${box.header}px`;
      f.floating = p.floating;
      f.grips = !!p.grips;
      f.empty = !!p.placeholder;
      f.el.classList.toggle('empty', f.empty);
      this._label(f, p, palette);
      this._icons(f, p);
      this._colour(f, p);
      this._chip(f, p);
      f.headerView.shellButton(p.shellButton || 'none');
      f.headerView.closeButton(!!p.isShell);
      f.headerView.show(f.empty ? NO_RUNS : p.isShell ? this.shellRuns : f.shown, f.empty || p.isShell ? NO_ITEMS : (p.headerItems || NO_ITEMS));
      f.headerView.rows(island.rows);
      f.headerView.fit(island.fold ?? box.width, island.fold !== undefined);
    }
    for (const [id, f] of this.frames) {
      if (seen.has(id)) continue;
      f.el.remove();
      this.frames.delete(id);
    }
  }

  // A shown pane's island in the pane area's pixels { left, top, width,
  // height }, for the question box; null for a hidden pane.
  boxOf(paneId) {
    const f = this.frames.get(paneId);
    return f && !f.el.hidden && f.box ? { ...f.box } : null;
  }

  // The clickable item block of every shown tiled pane's header, in the pane
  // area's pixels { left, top, width, height }, for cutting the divider
  // handles that lie over header rows (layout.js splitDivider). Floating
  // panes are left out: they sit above every handle.
  itemBoxes() {
    const out = [];
    for (const f of this.frames.values()) {
      if (f.el.hidden || !f.box || f.floating || f.header.hidden) continue;
      for (const b of f.headerView.itemsBoxes()) out.push({ left: f.box.left + b.left, top: f.box.top + b.top, width: b.width, height: b.height });
    }
    return out;
  }

  // The lifecycle chip, built again only when the pane's lifecycle (the
  // session keeps it by identity until it changes) or its placeholder mark did.
  _chip(f, p) {
    const stages = (!p.isShell && p.stages) || null;
    if (f.stages === stages && f.chipEmpty === f.empty) return;
    f.stages = stages;
    f.chipEmpty = f.empty;
    const { lifecycle, onStages } = this.header;
    const show = stages && !f.empty && lifecycle;
    f.headerView.chip(show ? lifecycle.chip(stages, (rect) => onStages && onStages(stages, rect)) : null);
  }

  // A frame belongs to one pane for its whole life (frames are kept by pane
  // id), so its header's click names that pane; a placeholder's takes none.
  _create(paneId) {
    const el = this.template.content.firstElementChild.cloneNode(true);
    this.area.append(el);
    const header = el.querySelector('.header');
    const { strings, onLink, onMore, onSelect, onView, onShell, onShellClose } = this.header;
    const f = { el, header, headerView: null, label: null, runs: [], shown: [], iconsKey: null, floating: false, grips: false, empty: false, colour: '', stages: null, chipEmpty: false };
    f.headerView = new HeaderView(this.doc, header, strings, onLink, (items, rect) => {
      if (onMore) onMore(paneId, items, rect);
    }, () => {
      if (!f.empty && onSelect) onSelect(paneId);
    }, (viewer) => {
      if (onView) onView(paneId, viewer);
    }, () => {
      if (onShell) onShell(paneId);
    }, () => {
      if (onShellClose) onShellClose(paneId);
    });
    // A floating island's grips: its cursor while hovered, and a left press
    // handed to the view. Only floating islands do anything here, and only
    // while the pointer is over the island itself (header and padding).
    el.addEventListener('pointermove', (e) => {
      const zone = f.grips && !f.empty ? this._zone(f, e) : null;
      el.style.cursor = zone ? CURSORS[zone] : '';
    });
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !f.grips || f.empty || !this.header.onFloatPress) return;
      const zone = this._zone(f, e);
      if (!zone) return;
      const edges = {};
      if (zone !== 'move') for (const side of zone.split(' ')) edges[side] = true;
      this.header.onFloatPress(paneId, edges, e);
    });
    return f;
  }

  // Which grip of a floating island a pointer is on: 'move' on its header,
  // outside its parts with presses of their own (OWN_PRESS); 'left', 'right', 'bottom',
  // 'left bottom' or 'right bottom' in its padding; null elsewhere.
  _zone(f, e) {
    if (!f.box || (e.target.closest && e.target.closest(OWN_PRESS))) return null;
    const r = f.el.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (y < f.box.header) return 'move';
    const edge = Math.max(EDGE_MIN, this.pad);
    const bottom = y >= r.height - edge;
    const corner = edge * CORNER_REACH;
    if (x < (bottom ? corner : edge)) return bottom ? 'left bottom' : 'left';
    if (x >= r.width - (bottom ? corner : edge)) return bottom ? 'right bottom' : 'right';
    return bottom ? 'bottom' : null;
  }

  // The label as the header draws it, tmux's glyphs swapped for pictures
  // (labelIcons) and its worktree slot set apart (labelSlot); a new array
  // only when the label, the slot or the pane's kind changed,
  // since the header view compares its runs by identity. Whether a pane is a
  // Claude session is the session's call (p.claude), which sizes its tab too.
  _icons(f, p) {
    const claude = !!p.claude;
    const key = `${f.label}\n${claude}\n${p.profile || ''}\n${p.slot || ''}`;
    if (f.iconsKey === key) return;
    f.iconsKey = key;
    f.shown = labelSlot(labelIcons(f.runs, { claude, profile: p.profile || '' }), p.slot);
  }

  // The header's glow colour (--pc in app.css): a Claude pane's profile
  // colour, which tmux gives its label's first coloured run (p.claude). Any
  // other pane's label is coloured by whether it is active, not by a profile,
  // so it keeps the neutral glow.
  _colour(f, p) {
    const run = !f.empty && p.claude ? f.runs.find((r) => r.fg) : null;
    const colour = run ? run.fg : '';
    if (f.colour === colour) return;
    f.colour = colour;
    if (colour) f.el.style.setProperty('--pc', colour);
    else f.el.style.removeProperty('--pc');
  }

  // Parsed only when tmux's string changed.
  _label(f, p, palette) {
    const label = p.label || '';
    if (f.label === label) return;
    f.label = label;
    f.runs = parseBorderLabel(label, palette);
    this.log(`header ${p.id} ${labelText(f.runs)}`);
  }
}
