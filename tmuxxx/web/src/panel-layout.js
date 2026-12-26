// The panel's layout: where the panel goes and how much room the pane it was
// opened from keeps, in its two docked positions and in full view, and which
// of its docked position and full view applies. Pure, no DOM.
//
//   side   the pane on the left, the panel on the right of the pane area
//   below  the panel across the top of the pane area beside the sidebar, the
//          pane a strip under it; the sidebar keeps the area's full height
//   full   the panel over the whole pane area beside the sidebar
//
// A viewer picks its docked position (viewers.js's dock); a panel's toggle
// goes between that one and full view.
//
// Its numbers are web/panel.json's, checked by checkPanelConfig:
//   paneShare       the pane's share of the room right of the sidebar (side)
//                   when a panel opens; a drag of the panel's edge gives it
//                   another share (opts.share)
//   minPaneColumns  the pane's minimum in side view, in terminal columns
//   minPanelWidth   the panel's minimum in side view, in page (CSS) pixels,
//                   for side view to fit; a drag may go under it
//   stripShare      the strip's share of the area's height (below)
//   minStripRows    the strip pane's minimum text rows (below): the strip
//                   grows to give them rather than flip to full view
//   minPanelHeight  the panel's minimum above the strip, in page pixels
// Cells and page pixels both scale with the display scale and the app's own
// zoom, so either docked position starts at the same point at any scale.
//
// Boxes are in the pane area's CSS pixels, as geometry.js's: a docked
// panel's box has the outer edges of an island stretched to the area, and
// the pane's island, placed in the smaller `paneMeasure`, keeps one gap from
// it. All sums are done in whole device pixels, as geometry.js does, so those
// edges meet exactly at any scale.

import { fit, units } from './geometry.js';

// Each number's allowed range.
const LIMITS = {
  paneShare: [0.1, 0.9],
  minPaneColumns: [20, 500],
  minPanelWidth: [200, 5000],
  stripShare: [0.1, 0.9],
  minStripRows: [3, 200],
  minPanelHeight: [100, 5000],
};

// The parsed panel.json, checked: an object with each of LIMITS' numbers, or
// it throws { field, message } as theme.js's checkTheme does.
export function checkPanelConfig(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw { field: '(file)', message: 'not an object' };
  const out = {};
  for (const [field, [lo, hi]] of Object.entries(LIMITS)) {
    const v = json[field];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw { field, message: 'must be a number' };
    if (v < lo || v > hi) throw { field, message: `must be from ${lo} to ${hi}` };
    out[field] = v;
  }
  return out;
}

// The shape a tab is sized and placed as in a docked position: the sidebar
// (when there is one, `sidebarCols` wide) beside one pane, as layout.js's
// tree, or the pane alone; `claude` lists the pane as a Claude pane, whose
// header has a second row (geometry.js tallTab). With no size given, a small
// one that gives the same fit (geometry.js's overhead does not depend on the
// cells' sizes).
export function sideShape({ pane, sidebar = null, sidebarCols = 0, cols = null, rows = null, claude = false }) {
  const h = rows || 10;
  const own = claude ? [pane] : [];
  if (!sidebar) {
    return { tree: { kind: 'pane', id: pane, x: 0, y: 0, w: cols || 10, h }, sidebars: [], labels: true, claude: own };
  }
  const w = cols || sidebarCols + 11;
  return {
    tree: {
      kind: 'h', x: 0, y: 0, w, h,
      children: [
        { kind: 'pane', id: sidebar, x: 0, y: 0, w: sidebarCols, h },
        { kind: 'pane', id: pane, x: sidebarCols + 1, y: 0, w: w - sidebarCols - 1, h },
      ],
    },
    sidebars: [sidebar],
    labels: true,
    claude: own,
  };
}

// Every position for a pane area m (geometry.js's measure) and the checked
// config:
//   side   { fits, paneMeasure, shape, box, handle, share, paneColumns,
//            panelWidth }, handle being the gap left of the panel, which the
//            view drags, and share the pane's share after the limits below
//   below  { fits, paneMeasure, offsetTop, shape, box, sidebarSpan,
//            stripRows, panelHeight }
//   full   { fits: true, paneMeasure: m, shape: null, box }
// opts.sidebarCols: the sidebar's columns beside the pane, 0 when the tab
// shows none (side view's narrow width, or below's current one: the caller
// passes the one for its dock); opts.floating: whether the pane is the
// sidebar's zoomed float, whose border lies over the sidebar's divider, so it
// has two columns fewer than the tab beside the sidebar instead of one, and
// two rows fewer instead of one; opts.share: the pane's share of the room
// after a drag, or null for paneShare. A dragged panel shrinks until the two
// have swapped their opening widths, and grows until the pane has
// minPaneColumns, or not at all when it opened with no more. `fits` is always
// the opening split's, so a drag never changes when side view gives way to
// full view. opts.claude: whether the pane is a Claude
// pane (its header's second row); opts.sidebar: the sidebar's drawn box
// (placeTab's), or null, for below's and full view's left edge.
export function panelLayout(m, config, { sidebarCols = 0, floating = true, sidebar = null, claude = false, share = null } = {}) {
  const u = units(m);
  const css = (v, shift) => (v + shift) / u.dpr;
  const top = css(0, u.sy);
  const height = u.HH / u.dpr;
  const right = css(u.W, u.sx);
  // From one gap past the drawn sidebar, or the area's left edge.
  const left = sidebar ? sidebar.left + sidebar.width + u.G / u.dpr : css(0, u.sx);

  // Side view, in device pixels: the pane's island starts where a pane after
  // the sidebar starts (geometry.js), the room is what is left past it but
  // the gap between pane and panel, split by paneShare or by a drag's share.
  const room = sideRoom(u, sidebarCols);
  const shape = sideShape({ pane: '%pane', sidebar: sidebarCols > 0 ? '%sidebar' : null, sidebarCols });
  const measureBeside = (panel) => ({ ...m, width: m.width - (panel + u.G) / u.dpr });
  const columnsBeside = (panel) => {
    const tabCols = fit(shape, measureBeside(panel)).cols;
    return sidebarCols > 0 ? tabCols - sidebarCols - (floating ? 2 : 1) : tabCols;
  };
  const opening = Math.max(0, Math.floor(room - Math.round(config.paneShare * room)));
  const openingColumns = columnsBeside(opening);
  let panel = opening;
  if (share !== null) {
    const least = Math.min(opening, Math.round(config.paneShare * room));
    const most = opening + Math.floor(Math.max(0, openingColumns - config.minPaneColumns) * u.cw);
    panel = Math.max(0, Math.min(most, Math.max(least, Math.round(room - share * room))));
  }
  const panelWidth = panel / u.dpr;
  const side = {
    fits: room > 0 && openingColumns >= config.minPaneColumns && opening / u.dpr >= config.minPanelWidth,
    paneMeasure: measureBeside(panel),
    shape,
    box: { left: css(u.W - panel, u.sx), top, width: panelWidth, height },
    handle: { left: css(u.W - panel - u.G, u.sx), top, width: u.G / u.dpr, height },
    share: (room - panel) / room,
    paneColumns: panel === opening ? openingColumns : columnsBeside(panel),
    panelWidth,
  };

  const full = { fits: true, paneMeasure: m, shape: null, box: { left, top, width: right - left, height } };
  return { side, below: below(m, config, u, { sidebarCols, floating, claude, left, right }), full };
}

// Side view's room in device pixels: the area right of the sidebar less the
// gap between pane and panel.
function sideRoom(u, sidebarCols) {
  return u.W - u.G - (sidebarCols > 0 ? (sidebarCols + 1) * u.cw : 0);
}

// The pane's share for a panel whose left edge is at `left` (the pane area's
// CSS pixels), for a drag; panelLayout limits it.
export function shareAt(m, { sidebarCols }, left) {
  const u = units(m);
  const room = sideRoom(u, sidebarCols);
  return (room - (u.W + u.sx - left * u.dpr)) / room;
}

// Below, in device pixels. The strip's tab rows R: minStripRows text rows,
// plus the label row a tiled pane's top row takes, or the two border rows of
// the sidebar's zoomed float. The shape's overhead does not depend on the
// measure's height, so the room R needs is known before the split: the strip
// is its share of the room or that, whichever is larger, and the panel gets
// the rest. The strip's measure starts on a whole device pixel: at 125% or
// 150% the area's top is often fractional, and geometry.js would then give
// the strip one pixel less, which costs a row when the floor applies.
function below(m, config, u, { sidebarCols, floating, claude, left, right }) {
  const css = (v, shift) => (v + shift) / u.dpr;
  const shape = sideShape({ pane: '%pane', sidebar: sidebarCols > 0 ? '%sidebar' : null, sidebarCols, claude });
  const R = config.minStripRows + (floating && sidebarCols > 0 ? 2 : 1);
  const y = Math.round(fit(shape, m).y * u.dpr);
  const need = y + R * u.ch;
  const room = Math.max(0, u.HH - u.G);
  const strip = Math.min(room, Math.max(Math.round(config.stripShare * room), Math.ceil(need)));
  const panel = room - strip;
  const y0 = Math.ceil(Math.round((m.top || 0) * u.dpr * 1e6) / 1e6);
  const paneMeasure = { ...m, top: (y0 + panel + u.G) / u.dpr, height: strip / u.dpr };
  const stripRows = fit(shape, paneMeasure).rows;
  const panelHeight = panel / u.dpr;
  return {
    fits: room > 0 && stripRows >= R && panelHeight >= config.minPanelHeight,
    paneMeasure,
    offsetTop: paneMeasure.top - (m.top || 0),
    shape,
    box: { left, top: css(0, u.sy), width: right - left, height: panelHeight },
    sidebarSpan: { top: css(0, u.sy), height: u.HH / u.dpr },
    stripRows,
    panelHeight,
  };
}

// The mode after a new measure: { mode, lastFits } and whether the docked
// position (`docked`, side or below) fits now. On opening (no mode yet) the
// docked position when it fits, else full view; a change in fits since
// lastFits (a crossing) sets the mode to match; else the mode stays, so a
// toggle holds until the next crossing.
export function nextMode({ mode = null, lastFits = null } = {}, fits, docked = 'side') {
  if (!mode || fits !== lastFits) return { mode: fits ? docked : 'full', lastFits: fits };
  return { mode, lastFits };
}

// The toggle: the other mode, lastFits unchanged.
export function toggleMode({ mode, lastFits }, docked = 'side') {
  return { mode: mode === 'full' ? docked : 'full', lastFits };
}
