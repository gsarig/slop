// Geometry: tmux's cells to the pane area's pixels, for one tab. tmux keeps
// its one-cell dividers and label rows; the app draws each of them wider and
// taller, so every pane is an island with `pad` pixels round its text, a
// `header` above it and `gap` pixels to its neighbours and to the window's
// edge. Session asks for each tab's `fit` (the tmux size that fills the pane
// area), View for the current tab's boxes. Pure, no DOM.
//
// A measure is { width, height, left, top, cell: { width, height }, gap,
// pad, header, dpr }: the pane area's size and page origin, the cell size and
// the theme's sizes, all in CSS pixels, and devicePixelRatio. A tab is
// { tree, sidebars, labels, floats, zoomed, atSent, cols, rows }: layout.js's
// tree of the tiled panes (null when every pane floats), the ids of its
// sidebar panes, whether a pane in the top row has its label row inside its
// cell (pane-border-status top; false while the tree picker turns it off),
// its floating panes in cells as list-panes gives them ({ id, left, top,
// width, height }), the pane tmux's own zoom shows (or null), whether the tab
// is at the size the app last sent it ({ x, y }) and the tab's size in cells.
// It may also carry `fill`, whether its right edge is always the area's (side
// view, beside the panel), and `claude`, the ids of its Claude panes (any of its panes,
// floats included); without it every header is one row; `pairs`, the sessions
// with a shell of their own in the tab, { session, shell } by pane id; and
// `zoomedPair`, the one that the sidebar's zoom shows together, or null.
//
// A session and its shell that lie side by side or one above the other
// (pairs.js joinedPairs) are one cell to every sum here, and share that cell's
// island (splitPair). So a shell adds no gap and no header, and never changes
// the tab's size or another pane's place. Pairs apart are ordinary panes.
//
// Header rows: a Claude pane's header has a second row, one cell tall, in a
// tab whose tiled panes are not stacked (tallTab), and while it is zoomed
// (tmux's zoom of a tiled pane, or the sidebar's zoom). Such a tab gives
// every tiled pane the same room above its text, so a shell beside a Claude
// pane keeps a one-row header with a blank strip under it and its text on
// the Claude pane's line. A zoom never resizes the tab, so it never asks
// whether the tab is tall.
//
// Sums are done in whole device pixels: the cell is whole device pixels
// already (xterm.js rounds it), the gap, padding and header are rounded down,
// so they never cost more room than the theme asks, and every box is shifted
// by the fraction of a device pixel the area's origin sits at, so text lands
// on whole device pixels on screen and stays crisp.
//
// Columns: every tmux column boundary (a divider or the tab's edge) gets one
// pixel position, shared by every pane that ends or starts there, so edges
// that line up in tmux line up on screen. A pane after a divider starts `gap`
// past the widest natural edge (start, padding and columns) among the panes
// that end at it, so a pane with fewer dividers beside it takes the
// difference on its right. Rows likewise, on the bottom. The sidebar is drawn
// by the app, so its column gives up the gap and adds nothing to the tab.

import { layoutPanes } from './layout.js';
import { joinedPairs, mergePairs } from './pairs.js';

// Rounds float noise off a product (7.2 * 1.25 is 9.000000000000002).
const q = (v) => Math.round(v * 1e6) / 1e6;

// A measure in device pixels: cell, gap (G), padding (P), header (H), the
// whole device pixels the area spans (W x HH) and the shift that puts its
// first one on a whole device pixel of the page. Exported for the panel's
// layout (panel-layout.js), whose boxes must line up with these.
export function units(m) {
  const dpr = m.dpr > 0 ? m.dpr : 1;
  const left = q((m.left || 0) * dpr);
  const top = q((m.top || 0) * dpr);
  const x0 = Math.ceil(left);
  const y0 = Math.ceil(top);
  return {
    dpr,
    cw: q(m.cell.width * dpr),
    ch: q(m.cell.height * dpr),
    G: Math.floor(q(m.gap * dpr)),
    P: Math.floor(q(m.pad * dpr)),
    H: Math.floor(q(m.header * dpr)),
    W: Math.max(0, Math.floor(q(left + m.width * dpr)) - x0),
    HH: Math.max(0, Math.floor(q(top + m.height * dpr)) - y0),
    sx: x0 - left,
    sy: y0 - top,
  };
}

// The sidebar the app draws: an @sidebar pane in tmux's full-height first
// column. Any other @sidebar pane is laid out as a pane.
function sidebarLeaf(tree, sidebars, leaves) {
  if (!tree || tree.kind === 'pane') return null;
  const ids = new Set(sidebars || []);
  return leaves.find((l) => ids.has(l.id) && l.x === 0 && l.y === 0 && l.h === tree.h && l.w < tree.w) || null;
}

// The tab with its joined pairs as one cell each, which the sums work on.
const merged = (tab) => (tab.pairs && tab.tree ? { ...tab, tree: mergePairs(tab.tree, joinedPairs(tab.tree, tab.pairs)) } : tab);

// Whether the tiled tree has panes one above another anywhere: a `v`
// container at any depth. The sidebar is a full-height column and floating
// panes are not in the tree, so neither counts.
export function isStacked(tree) {
  if (!tree || tree.kind === 'pane') return false;
  return tree.kind === 'v' || tree.children.some(isStacked);
}

// Whether a tab's tiled panes get the room for a two-row header: its top
// panes have their label row, it is not stacked, and one of its tiled panes
// other than the drawn sidebar is a Claude pane.
export function tallTab(tab) {
  tab = merged(tab);
  if (tab.labels === false || !tab.tree || isStacked(tab.tree) || !(tab.claude || []).length) return false;
  const claude = new Set(tab.claude);
  const leaves = layoutPanes(tab.tree);
  const side = sidebarLeaf(tab.tree, tab.sidebars, leaves);
  return leaves.some((l) => l !== side && claude.has(l.id));
}

// The rows a header of `header` device pixels has (0, 1 or 2).
const headerRows = (header, u) => (header <= 0 ? 0 : header > u.H ? 2 : 1);

// One axis: items { s, e, base } (first cell, end cell exclusive, natural
// size from its start). A start after boundary b sits at end(b) + G; starts
// in `fixed` are given. Boundaries are solved left to right (or top to
// bottom), which tmux's layouts allow: every start but 0 follows an earlier
// end.
function solve(items, fixed, G, cell) {
  const start = new Map(fixed);
  if (!start.has(0)) start.set(0, 0);
  const end = new Map();
  const startOf = (s) => (start.has(s) ? start.get(s) : s * cell);
  for (const b of [...new Set(items.map((i) => i.e))].sort((x, y) => x - y)) {
    let edge = -Infinity;
    for (const it of items) if (it.e === b) edge = Math.max(edge, startOf(it.s) + it.base);
    end.set(b, edge);
    if (!start.has(b + 1)) start.set(b + 1, edge + G);
  }
  return { startOf, end };
}

// Both axes of a tree, unstretched: the column and row solutions, the
// sidebar leaf, each leaf's header and text rows, and the overhead X and Y
// the gaps, padding and headers add to tmux's cells. `tall`: whether the
// tree's panes get the room for a two-row header (tallTab, or a zoomed
// Claude pane).
//
// Per leaf: `head` is the room above its text, `header` the header drawn in
// it (a shell in a tall tab draws one row in two rows' room: its strip),
// `rows` the header's rows and `lines` its text rows. A top-row pane without
// its label row (the tree picker) has no header at all, Claude or not.
function solveTree(tree, tab, u, tall = false) {
  const leaves = layoutPanes(tree);
  const side = sidebarLeaf(tree, tab.sidebars, leaves);
  const panes = leaves.filter((l) => l !== side);
  const labels = tab.labels !== false;
  const claude = new Set(tab.claude || []);
  const info = new Map(panes.map((l) => {
    const bare = l.y === 0 && !labels;
    const head = bare ? 0 : u.H + (tall ? u.ch : 0);
    const header = bare ? 0 : (tall && claude.has(l.id) ? u.H + u.ch : u.H);
    const lines = l.y === 0 && labels ? l.h - 1 : l.h;
    return [l.id, { head, header, rows: headerRows(header, u), lines }];
  }));
  const fixed = side ? [[side.w + 1, (side.w + 1) * u.cw]] : [];
  const cols = solve(panes.map((l) => ({ s: l.x, e: l.x + l.w, base: 2 * u.P + l.w * u.cw })), fixed, u.G, u.cw);
  const rows = solve(panes.map((l) => {
    const { head, lines } = info.get(l.id);
    return { s: l.y, e: l.y + l.h, base: head + 2 * u.P + lines * u.ch };
  }), [], u.G, u.ch);
  const right = cols.end.get(tree.w);
  const bottom = rows.end.get(tree.h);
  return {
    leaves: panes, side, info, cols, rows, right, bottom,
    x: right - tree.w * u.cw,
    y: bottom - tree.h * u.ch,
  };
}

// A one-pane tree of the tab's size, for a tab tmux zooms and a tab with no
// tiled pane.
const onePane = (id, w, h) => ({ kind: 'pane', id, x: 0, y: 0, w, h });

// The tmux size that fills the area for the tab's shape, and the overhead
// that shape adds to the cells, in CSS pixels. tmux's zoom keeps the full
// tree, so the size of a zoomed tab is that of its tiled shape. A tall tab
// (tallTab) costs exactly one text row: its overhead grows by one cell.
export function fit(tab, m) {
  tab = merged(tab);
  const u = units(m);
  const tree = tab.tree || onePane('%0', 2, 2);
  const { x, y } = solveTree(tree, tab, u, tallTab(tab));
  return {
    cols: Math.floor(q((u.W - x) / u.cw)),
    rows: Math.floor(q((u.HH - y) / u.ch)),
    x: x / u.dpr,
    y: y / u.dpr,
  };
}

// The tab's boxes in the pane area's CSS pixels:
//   panes    id -> { left, top, width, height, header, rows, text: { left,
//            top } }, each shown pane's island, its header's height and
//            rows (0, 1 or 2) and where its terminal goes
//   sidebar  { id, left, top, width, height } or null
//   handle   (divider) -> { left, top, width, height }, a divider's drag
//            handle (layout.js listDividers' divider)
//            A joined session and shell share one island: each has its part
//            of it, with `pads`, { right, bottom }, the room its part keeps
//            past its text there
//   joined   the pairs that share one, { session, shell, way }, way 'h' side
//            by side and 'v' stacked
//   pad, header  the padding and one-row header the boxes use, the theme's
//            rounded down to whole device pixels, for CSS that lines up
//            with them (the panel's header is one row too)
//
// Under tmux's zoom a Claude pane that is a leaf of the tiled tree gets two
// rows; a zoomed float keeps one, since its tab was not sized for two.
export function placeTab(tab, m) {
  const u = units(m);
  const css = (v, shift) => (v + shift) / u.dpr;
  // head: the room above the text; header: the header drawn in it.
  const box = (l, t, r, b, head, header = head) => ({
    left: css(l, u.sx), top: css(t, u.sy), width: (r - l) / u.dpr, height: (b - t) / u.dpr,
    header: header / u.dpr, rows: headerRows(header, u),
    text: { left: css(l + u.P, u.sx), top: css(t + head + u.P, u.sy) },
  });
  const panes = new Map();
  let sidebar = null;
  const atSent = tab.atSent || {};
  const cells = new Map(tab.tree ? layoutPanes(tab.tree).map((l) => [l.id, l]) : []);
  // The pairs drawn in one island, the tiled ones here and a zoomed one below.
  const joined = tab.tree && !tab.zoomed ? joinedPairs(tab.tree, tab.pairs || []) : [];
  const tree = tab.tree && tab.zoomed ? onePane(tab.zoomed, tab.tree.w, tab.tree.h) : mergePairs(tab.tree, joined);
  let solved = null;
  // A tab at the size the app sent it stretches its outer edges to the
  // area's, so the window's edge keeps its gap; any other size stays at its
  // natural size from (0, 0): small, or clipped, never squeezed.
  // tab.fill (beside a side-view panel): the right edge is always the area's,
  // so the pane's border keeps to the panel's while tmux catches up with a
  // drag.
  const edgeX = (b) => (b === tree.w && (tab.fill || (atSent.x && u.W >= solved.right)) ? u.W : solved.cols.end.get(b));
  const edgeY = (b) => (b === tree.h && atSent.y && u.HH >= solved.bottom ? u.HH : solved.rows.end.get(b));
  if (tree) {
    const tall = tab.zoomed
      ? (tab.claude || []).includes(tab.zoomed) && cells.has(tab.zoomed)
      : tallTab(tab);
    solved = solveTree(tree, tab.zoomed ? { ...tab, sidebars: [] } : tab, u, tall);
    for (const l of solved.leaves) {
      const { head, header, lines } = solved.info.get(l.id);
      const [left, top, right, bottom] = [solved.cols.startOf(l.x), solved.rows.startOf(l.y), edgeX(l.x + l.w), edgeY(l.y + l.h)];
      const pair = joined.find((p) => p.session === l.id);
      if (pair) {
        const shell = cells.get(pair.shell);
        const session = { width: cells.get(l.id).w, height: lines - 1 - shell.h };
        const parts = splitPair({ l: left, t: top, r: right, b: bottom, head, header }, session, pair.way, u, box);
        panes.set(pair.session, parts.session);
        panes.set(pair.shell, parts.shell);
        continue;
      }
      const b = box(left, top, right, bottom, head, header);
      if (tab.zoomed && (tab.sidebars || []).includes(l.id)) sidebar = { id: l.id, left: b.left, top: b.top, width: b.width, height: b.height };
      else panes.set(l.id, b);
    }
    if (solved.side) {
      const s = solved.side;
      sidebar = { id: s.id, left: css(0, u.sx), top: css(0, u.sy), width: ((s.w + 1) * u.cw - u.G) / u.dpr, height: u.HH / u.dpr };
    } else if (!sidebar) {
      // An @sidebar pane elsewhere is drawn in its island.
      const id = (tab.sidebars || []).find((x) => panes.has(x));
      if (id) {
        const b = panes.get(id);
        panes.delete(id);
        sidebar = { id, left: b.left, top: b.top, width: b.width, height: b.height };
      }
    }
  }
  joined.push(...placeFloats(tab, u, solved, box, panes));
  const handle = (d) => {
    if (!solved || tab.zoomed) return null;
    let c = tab.tree;
    for (const i of d.path) c = c.children[i];
    // The line inside a pair: the one cell between the two texts, across the
    // pair's own island.
    const pair = joined.find((p) => p.session === c.children[d.index].id);
    if (pair) {
      const s = panes.get(pair.session);
      return pair.way === 'h'
        ? { left: s.left + s.width - s.pads.right, top: s.top, width: u.cw / u.dpr, height: s.height }
        : { left: s.left, top: s.top + s.height, width: s.width, height: u.ch / u.dpr };
    }
    const left = solved.cols.startOf(c.x);
    const top = solved.rows.startOf(c.y);
    const right = edgeX(c.x + c.w);
    const bottom = edgeY(c.y + c.h);
    const a = c.children[d.index];
    if (d.vertical) {
      const at = solved.cols.end.get(a.x + a.w);
      return { left: css(at, u.sx), top: css(top, u.sy), width: u.G / u.dpr, height: (bottom - top) / u.dpr };
    }
    const at = solved.rows.end.get(a.y + a.h);
    return { left: css(left, u.sx), top: css(at, u.sy), width: (right - left) / u.dpr, height: (u.G + u.H) / u.dpr };
  };
  return { panes, sidebar, handle, joined, pad: u.P / u.dpr, header: u.H / u.dpr };
}

// placeTab's result moved down by dy CSS pixels: each pane's box and text
// origin, the sidebar's box and every divider handle. The panel's below
// position places the tab in a strip-tall measure whose top is below the
// area's, then shifts it into the area's pixels; every other field of a box
// (its header, rows, the room above its text) is the same at any height.
export function shiftPlacement(g, dy) {
  const panes = new Map();
  for (const [id, b] of g.panes) panes.set(id, { ...b, top: b.top + dy, text: { ...b.text, top: b.text.top + dy } });
  const handle = (d) => {
    const h = g.handle(d);
    return h ? { ...h, top: h.top + dy } : h;
  };
  return { ...g, panes, sidebar: g.sidebar ? { ...g.sidebar, top: g.sidebar.top + dy } : g.sidebar, handle };
}

// A layout drawn from the measure `held` while the window is dragged, with the
// edges that touch the area's right or bottom following the pane area's live
// size (`live`, a measure too). Everything else stays: inner borders, each
// pane's text origin, the handles, and the panes in `stay` (floating ones,
// which may lie against the area's edge without being its border). A box
// never gets narrower or lower than nothing; the window cuts off the rest.
// g may also hold a panel's box (panelBox). Each pane's box keeps the width
// its header is folded for as `fold`, so a step folds no header.
export function stretchPlacement(g, held, live, stay) {
  const dw = live.width - held.width;
  const dh = live.height - held.height;
  const u = units(held);
  const right = (u.W + u.sx) / u.dpr;
  const bottom = (u.HH + u.sy) / u.dpr;
  // Within a pixel: a panel's box is rounded on its own, and the next edge is
  // a whole gap away.
  const follow = (b) => ({
    ...b,
    width: Math.abs(b.left + b.width - right) < 1 ? Math.max(0, b.width + dw) : b.width,
    height: Math.abs(b.top + b.height - bottom) < 1 ? Math.max(0, b.height + dh) : b.height,
  });
  const panes = new Map();
  for (const [id, b] of g.panes) panes.set(id, stay.has(id) ? b : { ...follow(b), fold: b.width });
  return { ...g, panes, sidebar: g.sidebar && follow(g.sidebar), panelBox: g.panelBox && follow(g.panelBox) };
}

// The box a session and its shell share, divided at the one cell between them:
// beside each other in its middle, which leaves half a cell on each side of the
// line; stacked at the top of it, since that row is the shell's header. So
// the two take exactly the room of one pane as large as both, and neither
// loses a cell. whole: { l, t, r, b, head, header } in device pixels, as
// `box` takes them; session: its cells of text, { width, height }; way: 'h'
// or 'v', how they lie. Returns the two parts.
function splitPair(whole, session, way, u, box) {
  const { l, t, r, b, head, header } = whole;
  const part = (made, text, pads) => ({
    ...made,
    rows: Math.min(made.rows, text.rows),
    text: { left: (text.l + u.sx) / u.dpr, top: (text.t + u.sy) / u.dpr },
    pads: { right: pads.right / u.dpr, bottom: pads.bottom / u.dpr },
  });
  const text = { l: l + u.P, t: t + head + u.P, rows: 2 };
  if (way === 'h') {
    const end = text.l + session.width * u.cw;
    const half = Math.floor(u.cw / 2);
    return {
      session: part(box(l, t, end + half, b, head, header), text, { right: half, bottom: u.P }),
      shell: part(box(end + half, t, r, b, head, Math.min(header, u.H)), { l: end + u.cw, t: text.t, rows: 1 }, { right: u.P, bottom: u.P }),
    };
  }
  const end = text.t + session.height * u.ch;
  return {
    session: part(box(l, t, r, end, head, header), text, { right: u.P, bottom: 0 }),
    shell: part(box(l, end, r, b, u.ch), { l: text.l, t: end + u.ch, rows: 1 }, { right: u.P, bottom: u.P }),
  };
}

// How two floats lie with exactly one cell between them, b right of or under
// a: 'h', 'v', or null when they do not (tmux moved one while the tab changed
// size, and the sidebar program has not put it back yet).
function adjoin(a, b) {
  if (b.top === a.top && b.height === a.height && b.left === a.left + a.width + 1) return 'h';
  if (b.left === a.left && b.width === a.width && b.top === a.top + a.height + 1) return 'v';
  return null;
}

// A floating pane's island: its cells, padding and header. Its ring's top
// left cell is scaled from the tab's cells onto the area, as tiles shift by
// the gaps, and the island kept inside the area; a ring on the tab's last
// column or row puts the island's edge on the area's. A float whose ring
// starts on the sidebar's divider column (the sidebar's zoom) starts a gap
// right of the sidebar's box and fills the area right and down; it has two
// header rows when it is a Claude pane, as it would tiled. Every other float
// has one row. The zoomed float is two rows shorter than its tab, which
// leaves room for the second row in any tab. A session and its shell zoomed
// together divide the box one zoomed pane would get. Returns the joined pairs.
function placeFloats(tab, u, solved, box, panes) {
  const cols = tab.cols || (tab.tree ? tab.tree.w : 0);
  const rows = tab.rows || (tab.tree ? tab.tree.h : 0);
  const claude = new Set(tab.claude || []);
  const floats = tab.floats || [];
  const joined = [];
  const side = solved && solved.side;
  const { session, shell } = tab.zoomedPair || {};
  const [first, second] = [session, shell].map((id) => floats.find((f) => f.id === id));
  // Whether a float is the sidebar's zoom.
  const zooms = (f) => !!side && f.left - 1 === side.w && !tab.zoomed;
  const way = first && second && zooms(first) ? adjoin(first, second) : null;
  for (const f of floats) {
    if (way && f === second) continue;
    const zoom = zooms(f);
    const cells = way && f === first ? { width: second.left + second.width - f.left, height: second.top + second.height - f.top } : f;
    const head = zoom && claude.has(f.id) ? u.H + u.ch : u.H;
    const w = 2 * u.P + cells.width * u.cw;
    const h = head + 2 * u.P + cells.height * u.ch;
    let x = Math.round(cols > 0 ? ((f.left - 1) * u.W) / cols : (f.left - 1) * u.cw);
    let y = Math.round(rows > 0 ? ((f.top - 1) * u.HH) / rows : (f.top - 1) * u.ch);
    if (zoom) {
      x = (side.w + 1) * u.cw;
      const r = tab.fill ? u.W : Math.max(x + w, u.W);
      const b = Math.max(y + h, u.HH);
      if (cells === f) {
        panes.set(f.id, box(x, y, r, b, head));
      } else {
        const parts = splitPair({ l: x, t: y, r, b, head, header: head }, first, way, u, box);
        joined.push({ session, shell, way });
        panes.set(f.id, parts.session);
        panes.set(second.id, parts.shell);
      }
      continue;
    }
    if (cols > 0 && f.left + f.width >= cols - 1) x = u.W - w;
    if (rows > 0 && f.top + f.height >= rows - 1) y = u.HH - h;
    x = Math.max(0, Math.min(x, u.W - w));
    y = Math.max(0, Math.min(y, u.HH - h));
    panes.set(f.id, box(x, y, x + w, y + h, u.H));
  }
  return joined;
}

// A floating pane dragged in the app, in tmux's numbers: the border's top
// left cell and its size (move-pane -X/-Y and resize-pane -x/-y both count
// the border, one cell outside the pane's text on each side). pane: the
// floating pane in cells as list-panes gives them ({ left, top, width,
// height }); edges: which of its edges are dragged ({ left, right, bottom }),
// none for a move by its header; dx, dy: how far, in cells; cols, rows: the
// tab's size. A move keeps the pane inside the tab; an edge stops at the
// tab's edge and keeps FLOAT_MIN cells of text.
export const FLOAT_MIN = { cols: 10, rows: 2 };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));

export function floatDrag(pane, edges, dx, dy, cols, rows) {
  let x = pane.left - 1;
  let y = pane.top - 1;
  let w = pane.width + 2;
  let h = pane.height + 2;
  if (!edges.left && !edges.right && !edges.bottom) {
    return { x: clamp(x + dx, 0, cols - w), y: clamp(y + dy, 0, rows - h), w, h };
  }
  const minW = FLOAT_MIN.cols + 2;
  const minH = FLOAT_MIN.rows + 2;
  if (edges.right) w = clamp(w + dx, minW, cols - x);
  if (edges.left) {
    const right = x + w;
    x = clamp(x + dx, 0, right - minW);
    w = right - x;
  }
  if (edges.bottom) h = clamp(h + dy, minH, rows - y);
  return { x, y, w, h };
}
