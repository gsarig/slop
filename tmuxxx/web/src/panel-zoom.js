// The panel's zoom keeper: the state of the one open panel (its tab, pane,
// viewer and mode), the zoom it makes for it, the checks that close it when
// anything outside changes the tab, and the steps that put the tab back as it
// was. No DOM: Session feeds it its tabs and panes and sends what it asks
// for, so it runs under node --test with stand-in states and timers.
//
// Opening: the pane is zoomed with the user's own prefix z binding (the
// sidebar's zoom where the tab has a sidebar, tmux's own elsewhere), which the
// host runs on the pane. The kind of zoom, read from the tab when the open
// starts:
//
//   kind      the tab before opening            done           still in place
//   sidebar   a sidebar, 2+ real tiled panes    z on the pane  @sidebar_zoomed is the pane
//   tmux      no sidebar, 2+ panes              z on the pane  zoomed, the pane active
//   none      one real tiled pane               nothing        the pane is still the only one
//   kept      already zoomed on the pane        nothing        as for its zoom
//   (any) + previous: zoomed on another pane Q: z on Q, wait for no zoom, then
//             as above
//
// The sidebar's zoom shows a session together with its own shell
// (@sidebar_zoomed_shell). A panel stands beside one pane, so for either of
// the two that zoom is one on another pane, Q the session: undone first, and
// back on close.
//
// "Real tiled panes" are the tab's panes that are neither the sidebar nor
// Main's placeholder and do not float, the sidebar's zoomed floats counted as
// tiled. Both bindings toggle, and the sidebar's runs as a background job, so
// the keeper reads the tab before each press and waits for the refresh that
// shows the zoom, WAIT_MS at most. Before it presses z for the panel's own
// zoom it marks the tab with @tmuxxx_panel_zoom, the pane's id: the sidebar
// program then zooms that pane alone, without its session or shell. On the
// refresh that first shows the zoom in place, it keeps the tab's full-width
// layout (the sidebar's record for its zoom, the tab's own layout for tmux's,
// which tmux reports un-zoomed while zoomed) and the ids of the sessions'
// shells in it, and the docked position may begin: Session then sizes the
// tab for it (side view narrows it and sets @tmuxxx_side_panel on it; below
// shortens it and sets nothing).
//
// Outside changes that close the panel, checked after every refresh, tab
// change and pane removal: the session's current tab is another; the pane is
// gone or on another tab; the zoom is no longer in place; or, once a refresh
// showed the tab at the size the app last sent it, another size (another
// client took the tab over).
//
// Parking: a panel requested with park: true (the session's pin) is not
// closed when, once open, its tab stops being current. It stays the keeper's
// one panel, parked: its tab keeps the docked size and @tmuxxx_side_panel, the
// view hides it without unmounting the viewer, and it shows again as it was
// when its tab is current again. Every other outside change still closes it
// while it is parked (the pane gone or moved, the zoom no longer in place,
// another size), and a request for any other tab or pane replaces it as it
// would an open panel: it yields to the next panel. Whether a replaced or
// closed panel's tab gets its normal size back is the host's: Session leaves a
// tab that keeps room for its own page as it is (_widen).
// A reset forgets it with everything else.
//
// Putting back, in order: (1) the tab's normal size and @tmuxxx_side_panel
// unset, in one line (the host's widen); (2) z on the pane when the keeper's
// own zoom is still in place, and @tmuxxx_panel_zoom unset after it, or on
// the first line when there is no zoom to undo; (3) once a refresh shows the
// tab at that size (WAIT_MS at most, else nothing), the kept layout, without
// the cells of shells that ended meanwhile (pairs.js foldGone), but only
// if it lists exactly the tab's panes. The sidebar program puts back a layout
// of its own on that un-zoom, right only when the tab has its size back by
// then; this one comes after both, so it decides the sizes. After the zoom is gone, select-layout;
// under a kept zoom of tmux's own, select-layout and the zoom again, so the
// next un-zoom shows the full-width splits; under a kept sidebar zoom, or with
// no zoom, nothing; (4) z on Q again, when a zoom was taken from it and (3)
// saw no zoom. A request that replaces an open panel waits until (3) is done,
// and takes (4) over when it is for the same tab: the sidebar's zoom of Q runs
// in the background, so the new panel would find the tab without it and its own
// z would only undo it.
// A panel closed while its z press has not shown yet (the sidebar's zoom runs
// in the background) waits for that zoom, WAIT_MS at most, and presses z once
// more when it lands, before (3); its mark stays until then, or until the
// wait is given up, since that z reads it. A narrowed tab whose normal size could not
// go out (the app in the back) gets no layout until a size for it does.
//
//   host   { snapshot() -> { current, windows, panes } (Maps of Session's
//            windows and panes), send(commands), zoom(paneId, windowId) (the
//            z binding on that pane), refresh() -> the number of the refresh
//            that will show the state from now on, widen(windowId, after) ->
//            { cols, rows }, null when no size is needed, or false when the
//            tab was narrowed and its normal size could not go out (step 1,
//            with `after` on its line),
//            sentSize(windowId) -> { cols, rows } or null, changed(),
//            notice(kind, values), closed({ window, pane, viewer }, reason)
//            (optional: told of every close before anything is sent) }
//   timers { set(fn, ms), clear(id) }
//   log    (line) -> void

import { quote } from './control.js';
import { parseAnyLayout, layoutPanes, serializeLayout } from './layout.js';
import { nextMode, toggleMode } from './panel-layout.js';
import { foldGone } from './pairs.js';

export const WAIT_MS = 3000;
// The viewer only Session's pin opens (a tab's @tmuxxx_page): never zoomed,
// its ✕ hidden, and refused for requests and header items.
export const PINNED_VIEWER = 'page';

// The pinned viewer's argv, from a tab's @tmuxxx_page or the request text the
// pin hands that viewer: a JSON array of strings whose first is an absolute
// path, or null.
export function readPageArgv(text) {
  let argv;
  try {
    argv = JSON.parse(String(text));
  } catch {
    return null;
  }
  if (!Array.isArray(argv) || !argv.length || !argv.every((a) => typeof a === 'string')) return null;
  return argv[0].startsWith('/') ? argv : null;
}

const panesOf = (snap, windowId) => [...snap.panes.values()].filter((p) => p.windowId === windowId);

// The tab's real tiled panes: not the sidebar, not the placeholder, not
// floating, except the sidebar's zoomed floats. In a hub tab with a marked pane
// (@sidebar_hub) only that one counts: the sidebar program moves any other
// out, so one passing through must not close the pinned panel.
export function realTiled(snap, windowId) {
  const w = snap.windows.get(windowId);
  const own = panesOf(snap, windowId).filter((p) => !p.sidebar);
  const hubOnly = !!(w && w.hub) && own.some((p) => p.hub);
  return own.filter((p) => !p.placeholder && (!hubOnly || p.hub)
    && (!p.floating || (w && [w.sidebarZoomed, w.zoomedShell].includes(p.id))));
}

// The pane the tab shows zoomed, and by whose zoom: { pane, zoom } or null; of
// a session zoomed with its shell, the session.
export function zoomedPane(snap, windowId) {
  const w = snap.windows.get(windowId);
  if (!w) return null;
  const own = panesOf(snap, windowId);
  if (w.sidebarZoomed && own.some((p) => p.id === w.sidebarZoomed)) return { pane: w.sidebarZoomed, zoom: 'sidebar' };
  if (w.zoomed) {
    const active = own.find((p) => p.active);
    if (active) return { pane: active.id, zoom: 'tmux' };
  }
  return null;
}

// The zoom an open from this pane makes: { kind, zoom, previous }, where
// zoom is the kind of zoom whose being in place is checked ('sidebar',
// 'tmux' or 'none') and previous the pane another zoom was taken from.
export function predictKind(snap, windowId, paneId) {
  const current = zoomedPane(snap, windowId);
  if (current && inPlace(snap, windowId, paneId, current.zoom)) return { kind: 'kept', zoom: current.zoom, previous: null };
  const hasSidebar = panesOf(snap, windowId).some((p) => p.sidebar);
  const kind = realTiled(snap, windowId).length <= 1 ? 'none' : (hasSidebar ? 'sidebar' : 'tmux');
  return { kind, zoom: kind, previous: current ? current.pane : null };
}

// Whether a zoom of that kind still shows the pane, alone. With no zoom, the pane
// is the tab's only real tiled pane, or the tab's placeholder while the tab
// has none (the pin's anchor on an emptied hub tab; once Start hub
// un-marks it the same pane is the one real tiled pane).
export function inPlace(snap, windowId, paneId, zoom) {
  const w = snap.windows.get(windowId);
  const p = snap.panes.get(paneId);
  if (!w || !p || p.windowId !== windowId) return false;
  if (zoom === 'sidebar') return w.sidebarZoomed === paneId && !w.zoomedShell;
  if (zoom === 'tmux') return !!w.zoomed && p.active;
  const tiled = realTiled(snap, windowId);
  if (tiled.length === 1 && tiled[0].id === paneId) return true;
  return tiled.length === 0 && !!p.placeholder;
}

// The command that takes the panel's mark off a tab.
const unmark = (windowId) => `set -wqu -t ${quote(windowId)} @tmuxxx_panel_zoom`;

const anyZoom = (w) => !!(w && (w.zoomed || w.sidebarZoomed));

// The kept layout as it can be put back, or null: without the cells of the
// sessions' shells (`shells`, ids) that ended, it must list exactly the tab's
// panes, floating ones included, since select-layout matches its cells to
// panes by index, so after a split or another pane's exit it would put panes
// in the wrong cells. A layout with cells taken out is in the classic format,
// which tmux applies leaving floating panes as they are.
export function putBackLayout(layout, shells, snap, windowId) {
  if (!layout) return null;
  let parsed;
  try {
    parsed = parseAnyLayout(layout);
  } catch {
    return null;
  }
  const own = new Set(panesOf(snap, windowId).map((p) => p.id));
  const tiled = foldGone(parsed.tiled, own, shells);
  const ids = [...(tiled ? layoutPanes(tiled).map((l) => l.id) : []), ...parsed.floats.map((f) => f.paneId)];
  if (ids.length !== own.size || !ids.every((id) => own.has(id))) return null;
  return tiled === parsed.tiled ? layout : serializeLayout(tiled);
}

export class PanelKeeper {
  constructor({ host, timers, log, waitMs = WAIT_MS }) {
    this.host = host;
    this.timers = timers;
    this.log = log || (() => {});
    this.waitMs = waitMs;
    this._seq = 0;
    this.panel = null;
    this.putback = null;
    this.pending = null;
    this._idle = [];
  }

  // Forget everything, sending nothing: the link reset or the app moved to
  // another session. The attach cleanup puts the tab back when the app shows
  // that session again.
  reset() {
    for (const s of [this.panel, this.putback]) if (s && s.timer) this.timers.clear(s.timer);
    this.panel = null;
    this.putback = null;
    this.pending = null;
    this._settled();
  }

  // ---- what Session asks -------------------------------------------------

  // The open panel for the view: { seq, window, pane, viewer, text, mode,
  // dock, share, parked }, or null until its zoom is in place. seq changes with each
  // new viewer or text; dock is the viewer's docked position (side or below),
  // mode that or full; share, the pane's share of side view's room after a
  // drag of the panel's edge, or null (panel-layout.js); parked, that its tab is not the current one.
  state() {
    const p = this.panel;
    if (!p || p.phase !== 'open') return null;
    // Parked from the moment its tab is not current, even before the next
    // check notes it, so no render in between unmounts its viewer.
    const parked = p.park && this.host.snapshot().current !== p.window;
    return { seq: p.seq, window: p.window, pane: p.pane, viewer: p.viewer, text: p.text, mode: p.mode, dock: p.dock, share: p.share, parked };
  }

  // The tab the panel is on, while any panel is opening or open.
  window() {
    return this.panel ? this.panel.window : null;
  }

  // The kind of zoom the panel's tab shows, once known.
  zoomOf(windowId) {
    const p = this.panel;
    return p && p.window === windowId && p.zoom ? p.zoom : null;
  }

  // The panel on this tab, while one is opening or open: { pane, dock,
  // viewer, text, share }, or null.
  panelOn(windowId) {
    const p = this.panel;
    return p && p.window === windowId ? { pane: p.pane, dock: p.dock, viewer: p.viewer, text: p.text, share: p.share } : null;
  }

  // Whether a panel is opening, open, waiting or being put back.
  busy() {
    return !!(this.panel || this.putback || this.pending);
  }

  // Resolves once no tab is being put back: at once, or when the last step is
  // done or given up (WAIT_MS bounds each).
  whenIdle() {
    return this.putback ? new Promise((resolve) => this._idle.push(resolve)) : Promise.resolve();
  }

  _settled() {
    for (const resolve of this._idle.splice(0)) resolve();
  }

  // Whether the only panel is one parked on another tab than windowId, which
  // a request on windowId replaces (the parked panel yields).
  yields(windowId) {
    const p = this.panel;
    return !!(p && p.parked && p.window !== windowId && !this.putback && !this.pending);
  }

  // A docked position on this tab: { pane, zoom, mode } once the zoom is in
  // place and the mode is side or below, else null. Session sizes and places
  // the tab for it.
  dockedLayout(windowId) {
    const p = this.panel;
    if (!p || p.window !== windowId || p.phase !== 'open' || p.mode === 'full') return null;
    return { pane: p.pane, zoom: p.zoom, mode: p.mode };
  }

  // Whether a pane of this tab is drawn: in a docked position under the
  // sidebar's zoom, only the panel's pane (the sidebar is drawn apart), since
  // the tab's other panes are laid out for the whole area and would show
  // through beside or under the panel.
  shows(windowId, paneId) {
    const s = this.dockedLayout(windowId);
    return !(s && s.zoom === 'sidebar') || paneId === s.pane;
  }

  // Whether the tab's dividers get handles: not in a docked position under
  // the sidebar's zoom, whose tiled tree is not what is drawn.
  dividers(windowId) {
    const s = this.dockedLayout(windowId);
    return !(s && s.zoom === 'sidebar');
  }

  // ---- requests ----------------------------------------------------------

  // A checked request { pane, window, viewer, text, dock }, with whether its
  // docked position (dock, side by default) fits now. The same pane on the
  // same tab with the same dock only swaps the viewer; any other, a viewer of
  // the other dock on the same pane included, closes the open panel and waits
  // until its tab is put back, so the tab is sized afresh for the new dock
  // (kept across the swap, the zoom would leave the sidebar at side view's
  // narrow width, refitted while @tmuxxx_side_panel was still set). A request
  // that waits is replaced by a later one.
  request(req, fits) {
    req = { ...req, dock: req.dock === 'below' ? 'below' : 'side', park: !!req.park };
    const p = this.panel;
    if (p && p.pane === req.pane && p.window === req.window && p.dock === req.dock) {
      Object.assign(p, { viewer: req.viewer, text: req.text, park: req.park, seq: ++this._seq });
      this.host.changed();
      return;
    }
    this.pending = { ...req, fits };
    if (p) this.close('replaced');
    this._next();
  }

  _next() {
    if (this.panel || this.putback || !this.pending) return;
    const req = this.pending;
    this.pending = null;
    this.panel = {
      ...req, seq: ++this._seq, phase: 'select', ...nextMode({}, req.fits, req.dock),
      kind: null, zoom: null, previous: null, layout: null, shells: [], zoomSent: false,
      share: null, sent: null, sentAfter: 0, seen: false, parked: false, after: this.host.refresh(), timer: null,
    };
    delete this.panel.fits;
    this._wait(this.panel, 'select');
  }

  // A wait of WAIT_MS: when it runs out, the panel closes with a notice.
  _wait(p, what) {
    if (p.timer) this.timers.clear(p.timer);
    p.timer = this.timers.set(() => {
      p.timer = null;
      if (this.panel !== p) return;
      this.log(`panel ${p.pane}: ${what} timed out`);
      this.host.notice('panelTimeout', { viewer: p.viewer });
      this.close('timeout');
    }, this.waitMs);
  }

  // ---- checks ----------------------------------------------------------

  // After a refresh (seq, its number) or a tab change (seq null): the open
  // steps, the outside changes and the put-back steps.
  check(seq = null) {
    const snap = this.host.snapshot();
    const fresh = (after) => seq !== null && seq >= after;
    const p = this.panel;
    if (p) this._checkPanel(p, snap, fresh);
    const pb = this.putback;
    if (pb && fresh(pb.after)) this._checkPutback(pb, snap);
    this._next();
  }

  _checkPanel(p, snap, fresh) {
    if (p.phase === 'select') {
      // The first refresh after the request (and its select-window, if any)
      // reads the tab.
      if (!fresh(p.after)) return;
      const pane = snap.panes.get(p.pane);
      if (snap.current !== p.window || !pane || pane.windowId !== p.window) {
        this.close('outside');
        return;
      }
      Object.assign(p, predictKind(snap, p.window, p.pane));
      if (p.previous) {
        p.phase = 'unzoom';
        this.host.zoom(p.previous, p.window);
        p.after = this.host.refresh();
        this._wait(p, 'un-zoom');
        return;
      }
      p.previous = p.owed || null;
      this._zoom(p, snap);
      return;
    }
    // While waiting for a zoom: only the tab and the pane. Once open, a panel
    // that parks does so when its tab is not current, and is checked on.
    const pane = snap.panes.get(p.pane);
    if (!pane || pane.windowId !== p.window || (snap.current !== p.window && !(p.park && p.phase === 'open'))) {
      this.close('outside');
      return;
    }
    const parked = snap.current !== p.window;
    if (parked !== p.parked) {
      p.parked = parked;
      this.log(`panel ${p.viewer} on ${p.pane} ${parked ? 'parked' : 'back from parking'}`);
    }
    if (p.phase === 'unzoom') {
      if (fresh(p.after) && !anyZoom(snap.windows.get(p.window))) this._zoom(p, snap);
      return;
    }
    if (p.phase === 'zoom') {
      if (fresh(p.after) && inPlace(snap, p.window, p.pane, p.zoom)) this._opened(p, snap);
      return;
    }
    // Open: the zoom and the size.
    if (!inPlace(snap, p.window, p.pane, p.zoom)) {
      this.close('outside');
      return;
    }
    const w = snap.windows.get(p.window);
    if (p.sent && fresh(p.sentAfter)) {
      const at = w.width === p.sent.cols && w.height === p.sent.rows;
      if (at) p.seen = true;
      else if (p.seen) {
        this.log(`panel ${p.pane}: tab ${p.window} is ${w.width}x${w.height}, not the ${p.sent.cols}x${p.sent.rows} sent`);
        this.close('outside');
      }
    }
  }

  _zoom(p, snap) {
    p.phase = 'zoom';
    if (p.kind === 'sidebar' || p.kind === 'tmux') {
      p.zoomSent = true;
      this.host.send(`set -w -t ${quote(p.window)} @tmuxxx_panel_zoom ${quote(p.pane)}`);
      this.host.zoom(p.pane, p.window);
      p.after = this.host.refresh();
      this._wait(p, 'zoom');
      return;
    }
    // kept and none: nothing to press, so it is in place now if ever.
    if (inPlace(snap, p.window, p.pane, p.zoom)) this._opened(p, snap);
    else this.close('outside');
  }

  // The zoom is in place: keep the layout to put back, and let the docked
  // position begin.
  _opened(p, snap) {
    if (p.timer) this.timers.clear(p.timer);
    p.timer = null;
    const w = snap.windows.get(p.window);
    if (p.zoom === 'sidebar') p.layout = w.zoomLayout || null;
    else if (p.zoom === 'tmux') p.layout = w.layout || null;
    // The sidebar's own list too: of a zoom kept, a shell may be gone by now.
    p.shells = [...w.zoomShells, ...panesOf(snap, p.window).filter((x) => x.sessionShell).map((x) => x.id)];
    p.phase = 'open';
    p.sent = this.host.sentSize(p.window);
    p.seen = false;
    this.log(`panel ${p.viewer} open on ${p.pane}: ${p.kind}${p.previous ? ` (from ${p.previous})` : ''}, ${p.mode}`);
    this.host.changed();
  }

  // A size Session sent for the panel's tab: the "seen at the sent size"
  // wait starts again, on the refreshes numbered `after` and later: an
  // earlier one, still on its way, may show a size sent before it, and a drag
  // sends many.
  // A put-back still waiting for a size for its tab takes this one.
  sizeSent(windowId, cols, rows, after) {
    const pb = this.putback;
    if (pb && pb.window === windowId && pb.sent === false) pb.sent = { cols, rows };
    const p = this.panel;
    if (!p || p.window !== windowId) return;
    p.sent = { cols, rows };
    p.sentAfter = after;
    p.seen = false;
  }

  // A new measure: whether the panel's docked position fits
  // (panel-layout.js's nextMode). Returns whether the mode changed.
  measured(windowId, fits) {
    const p = this.panel;
    if (!p || p.window !== windowId) return false;
    const was = p.mode;
    Object.assign(p, nextMode(p, fits, p.dock));
    return p.mode !== was;
  }

  // The toggle: the other mode (the docked one or full), until the next
  // crossing.
  toggle() {
    const p = this.panel;
    if (!p || p.phase !== 'open') return;
    Object.assign(p, toggleMode(p, p.dock));
    this.host.changed();
  }

  // A step of a drag of the panel's edge: the pane's new share, kept until
  // the panel closes. seq: the panel the drag began on.
  resize(seq, share) {
    const p = this.panel;
    if (!p || p.seq !== seq || p.phase !== 'open' || p.mode !== 'side') return;
    p.share = share;
    this.host.changed();
  }

  // ---- closing -----------------------------------------------------------

  // Closes the panel and starts putting its tab back (steps 1 and 2 at once,
  // 3 and 4 on the refreshes that follow).
  close(reason = 'close') {
    const p = this.panel;
    if (!p) return;
    if (p.timer) this.timers.clear(p.timer);
    this.panel = null;
    this.log(`panel ${p.viewer} on ${p.pane} closed: ${reason}`);
    if (this.host.closed) this.host.closed({ window: p.window, pane: p.pane, viewer: p.viewer }, reason);
    if (p.phase === 'select') {
      if (p.owed) this._zoomBack(p.owed, p.window);
      this.host.changed();
      this._next();
      return;
    }
    const snap = this.host.snapshot();
    const own = p.zoomSent && inPlace(snap, p.window, p.pane, p.zoom);
    // A z press that has not shown yet: its zoom may still land, and is
    // undone when it does.
    const pane = snap.panes.get(p.pane);
    const late = p.phase === 'zoom' && p.zoomSent && !own && !!pane && pane.windowId === p.window;
    const sent = this.host.widen(p.window, own || late ? [] : [unmark(p.window)]);
    if (own) {
      this.host.zoom(p.pane, p.window);
      this.host.send(unmark(p.window));
    }
    // Whether the tab is to end with no zoom from this pane: the keeper
    // un-zoomed it, or the zoom was already gone.
    const keptInPlace = p.kind === 'kept' && inPlace(snap, p.window, p.pane, p.zoom);
    const putback = {
      window: p.window, pane: p.pane, kind: p.kind, zoom: p.zoom, layout: p.layout, shells: p.shells,
      previous: p.previous, unzoomed: !keptInPlace && p.kind !== 'none', sent, late, timer: null,
      after: this.host.refresh(),
    };
    if (p.kind === 'none' && !p.previous) {
      this.host.changed();
      this._next();
      return;
    }
    this.putback = putback;
    putback.timer = this.timers.set(() => {
      putback.timer = null;
      if (this.putback !== putback) return;
      this.log(`panel put-back of ${putback.window} timed out`);
      this._putbackDone();
    }, this.waitMs);
    this.host.changed();
  }

  // For a caller that shows the tab another way next: the tab's panel closed,
  // the request waiting for the tab dropped, and step 4 left out, of a
  // put-back already under way too. Returns whether that dropped a zoom;
  // whenIdle says when the tab is back.
  clear(windowId, reason) {
    if (this.pending && this.pending.window === windowId) this.pending = null;
    let dropped = false;
    for (const s of [this.panel, this.putback]) {
      if (!s || s.window !== windowId) continue;
      dropped = dropped || !!(s.previous || s.owed);
      s.previous = null;
      s.owed = null;
    }
    if (this.window() === windowId) this.close(reason);
    return dropped;
  }

  // Step 4: Q's zoom, now, or handed to the request waiting for the same tab,
  // whose own z would otherwise undo it.
  _zoomBack(previous, windowId) {
    if (this.pending && this.pending.window === windowId) this.pending.owed = previous;
    else this.host.zoom(previous, windowId);
  }

  _checkPutback(pb, snap) {
    const w = snap.windows.get(pb.window);
    if (!w) {
      pb.late = false;
      this._putbackDone();
      return;
    }
    // A late zoom from the closed panel's press: undone once it shows, then
    // the steps below wait for a refresh after that.
    if (pb.late) {
      if (!inPlace(snap, pb.window, pb.pane, pb.zoom)) return;
      pb.late = false;
      this.host.zoom(pb.pane, pb.window);
      this.host.send(unmark(pb.window));
      pb.after = this.host.refresh();
      return;
    }
    // No normal size went out yet for a narrowed tab: no layout until one does.
    if (pb.sent === false) return;
    if (pb.sent && (w.width !== pb.sent.cols || w.height !== pb.sent.rows)) return;
    const t = quote(pb.window);
    const layout = putBackLayout(pb.layout, pb.shells, snap, pb.window);
    if (pb.unzoomed) {
      if (anyZoom(w)) return;
      if (layout) this.host.send(`select-layout -t ${t} ${quote(layout)}`);
      if (pb.previous) this._zoomBack(pb.previous, pb.window);
      this._putbackDone();
      return;
    }
    if (pb.zoom === 'tmux' && inPlace(snap, pb.window, pb.pane, 'tmux') && layout) {
      this.host.send([`select-layout -t ${t} ${quote(layout)}`, `resize-pane -Z -t ${quote(pb.pane)}`]);
    }
    this._putbackDone();
  }

  _putbackDone() {
    const pb = this.putback;
    if (pb && pb.timer) this.timers.clear(pb.timer);
    if (pb && pb.late) this.host.send(unmark(pb.window));
    this.putback = null;
    this._settled();
    if (this.pending) this._next();
  }

  // ---- attach ----------------------------------------------------------

  // The first sizes after an attach have gone out (with @tmuxxx_side_panel
  // unset after each marked tab's size): on the next line, z on each pane the
  // keeper zoomed whose zoom is still in place, then every mark unset.
  attachCleanup() {
    const snap = this.host.snapshot();
    const unsets = [];
    for (const w of snap.windows.values()) {
      if (!w.panelZoom) continue;
      const z = zoomedPane(snap, w.id);
      if (z && inPlace(snap, w.id, w.panelZoom, z.zoom)) this.host.zoom(w.panelZoom, w.id);
      unsets.push(unmark(w.id));
    }
    if (unsets.length) this.host.send(unsets);
  }
}
