// View: the tab row (its carets, floating-shell button, meeting and running
// icons in bar.js), each
// pane's terminal placed at its text origin inside its frame (frames.js),
// floating panes over the tiled ones in tmux's order, the current tab's
// sidebar (sidebar.js) in its column, drag handles over the dividers' gaps,
// cut around the header items they lie over, every box from geometry.js
// (cells to pixels, asked once per render), the overlay card
// (WSL stopped, tmux ended, settings and theme errors), a toast that fades
// by itself, menus and questions (menu.js, question.js), tmux's and the
// header's "⋯" list, a ticket's lifecycle table (lifecycle.js) and the report
// under the tab row's CPU and RAM mark (resource-view.js), one at a time over a
// see-through layer that takes the presses outside them, and the
// empty panel (empty-panel.js) over an emptied
// Main's placeholder or a hub tab's, whose terminal stays focused but unseen. Markup is in
// index.html, styles in app.css, words in strings.json, colours and sizes in
// the theme file.
//
// A left click on a pane's header, outside the items that open links, makes
// that pane active; on a stacked pane's header, which a divider handle
// covers, a press released within CLICK_SLOP pixels is that click and not a
// drag. The mouse's back and forward side buttons step the pane history, as
// the carets do.
//
// `handlers` (set by main.js) are the session's entry points and the link
// opener:
// { clickTab(id), sidebarClick(action), dragDivider(windowId, divider, delta, done),
//   rightClick({ pane, tab, cell, at, link }), reconnect(), resized(), history(back),
//   openLink(url), clickPane(id), newShell(id), startHub(id), floatShell(),
//   moveFloat(id, box), openShell(id), closeShell(id), minWidth(extra), closePanel(), togglePanel(),
//   resizePanel(seq, share), openViewer(paneId, viewer), runJob(job),
//   pressLink(pane, url, button), externalLink(url), linkInfo(url), paneFolder(pane), toggleVoice() },
// where minWidth gets the widest tab's overhead in CSS pixels whenever it
// changes, for the window's minimum width; openShell opens a session's own
// shell, or goes to it, and closeShell closes the shell with this id
// (session-shell.js); openViewer opens a viewer beside
// a pane as `tmuxxx view` would (a header item's click), runJob is the
// panel's WSL job runner (wsl-jobs.js), the next four serve a viewer's
// links and pane folder (the link router, link-route.js, and the session),
// and toggleVoice is the tab row's microphone (voice.js).
//
// For voice mode (voice.js) the view also shows the microphone's state (mic),
// the numbers over the sidebar rows and tabs on screen (numbers.js) and a
// ring on one row (highlight.js), which it keeps on that row as the sidebar
// changes, gives the names of the rows on screen (titles), and holds the
// popup without its fade while "έφυγε" waits, with a countdown bar that can
// pause (hold, runBar, pauseBar, hideFlash), so the Enter it counts down to
// is never unannounced: other popups (tmux's messages, the zoom notice) wait
// until voice mode's next popup or hideFlash ends the hold.
//
// The panel (panel.js) goes at panel-layout.js's box for the state's panel:
// in side view the current tab is placed in the narrower pane measure, below
// in the strip under the panel. A press in the panel stays there: no tmux
// menu, no file drop into the pane under it, and the panel takes the
// keyboard (its ring shows) until a press on a pane. Opening in full view,
// toggling to it or crossing into it gives the panel the keyboard; a docked
// position (side or below) and closing give it back to the pane.
//
// While the window is dragged, everything is drawn from the measure of the
// drag's start (holdMeasure) until session.js lets go: no text or inner border
// moves. Only the boxes at the pane area's right and bottom edges follow it
// (geometry.js stretchPlacement), text past them cut off.
//
// In side view the gap left of a resizable panel is a drag handle. A drag
// resizes both sides as it goes, as a divider's does: each frame gives the
// session the new share, whose render moves the panel, the handle and the
// pane's border together, and tmux's new size wraps the pane's text just
// after. A viewer too slow to follow (a large diff) keeps its width until the
// release.

import { Frames, stacking } from './frames.js';
import { LifecycleView } from './lifecycle.js';
import { placeTab, floatDrag, shiftPlacement, stretchPlacement } from './geometry.js';
import { EmptyPanel } from './empty-panel.js';
import { SidebarView } from './sidebar.js';
import { BarView } from './bar.js';
import { ResourceView } from './resource-view.js';
import { itemWords } from './header.js';
import { VIEWER_ITEMS } from './header-items.js';
import { splitDivider } from './layout.js';
import { Menu } from './menu.js';
import { Question } from './question.js';
import { fill } from './words.js';
import { Panel } from './panel.js';
import { panelLayout, shareAt } from './panel-layout.js';
import { NumberOverlay, numberTargets } from './numbers.js';
import { Highlight } from './highlight.js';

// How long the toast shows, fade in and out included; app.css reads it as
// --flash-ms.
const FLASH_MS = 4000;
// How far a press on a divider handle may move, in pixels, and still be a
// click on the header under it rather than a drag.
const CLICK_SLOP = 3;
// The longest one step of a panel drag may take to lay out the viewer, in
// milliseconds, before the viewer keeps its width for the rest of the drag.
const SLOW_STEP_MS = 50;
// MouseEvent.button of the mouse's side buttons.
const BUTTON_BACK = 3;
const BUTTON_FORWARD = 4;

// An element at a box in the pane area's pixels.
function setBox(el, box) {
  el.style.left = `${box.left}px`;
  el.style.top = `${box.top}px`;
  el.style.width = `${box.width}px`;
  el.style.height = `${box.height}px`;
}

// Whether a drag carries files (from Explorer), not text or a link.
function hasFiles(e) {
  return !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
}

export class View {
  constructor(doc, strings, log) {
    this.doc = doc;
    this.strings = strings;
    this.tabs = doc.getElementById('tabs');
    this.area = doc.getElementById('panes');
    this.notice = doc.getElementById('notice');
    this.noticeText = doc.getElementById('notice-text');
    this.noticeButton = doc.getElementById('notice-button');
    this.toast = doc.getElementById('flash');
    this.toastText = doc.getElementById('flash-text');
    this.lifecycle = new LifecycleView(doc, doc.getElementById('lifecycle-template'), strings);
    this.frames = new Frames(doc, this.area, doc.getElementById('frame-template'), log, {
      strings,
      lifecycle: this.lifecycle,
      onStages: (stages, rect) => this._openLifecycle(stages, rect),
      onLink: (url) => this.handlers.openLink(url),
      onMore: (paneId, items, rect) => this._openMore(paneId, items, rect),
      onSelect: (id) => this.handlers.clickPane(id),
      onView: (paneId, viewer) => this.handlers.openViewer(paneId, viewer),
      onFloatPress: (id, edges, e) => this._startFloatDrag(id, edges, e),
      onShell: (id) => this.handlers.openShell(id),
      onShellClose: (id) => this.handlers.closeShell(id),
    });
    this.sidebar = new SidebarView(doc, this.area, doc.getElementById('sidebar-template'), strings, this.lifecycle);
    this.sidebar.onAction = (action) => this.handlers.sidebarClick(action);
    this.sidebar.el.addEventListener('scroll', () => this._keepMark());
    this.barView = new BarView(doc, doc.getElementById('tabbar'), strings);
    this.barView.onHistory = (back) => this.handlers.history(back);
    this.barView.onFloatShell = () => this.handlers.floatShell();
    this.barView.onMic = () => this.handlers.toggleVoice();
    this.resources = new ResourceView(doc, doc.getElementById('tabbar'), strings);
    this.resources.onClick = () => this._openDropdown((layer, onClose) => this.resources.open(layer, onClose));
    this.numbers = new NumberOverlay(doc.getElementById('numbers'), doc.getElementById('number-template'));
    this.highlight = new Highlight(doc.getElementById('highlight'));
    // The ringed row while one is: { pane, gone } (markRow).
    this.mark = null;
    this.countdown = this.toast.querySelector('.countdown');
    // A toast that came while voice mode held the popup (_toast); when voice
    // mode's own popup ends the hold, the waiting toast follows its fade.
    this._waitingToast = null;
    this.toast.addEventListener('animationend', (e) => {
      if (e.target === this.toast && e.animationName === 'flash') this._showWaiting();
    });
    this.palette = [];
    // The theme's sizes geometry.js works with, in CSS pixels.
    this.sizes = { gap: 0, pad: 0, header: 0 };
    this.minExtra = null;
    this.handlers = {
      clickTab() {}, sidebarClick() {}, dragDivider() {}, rightClick() {}, reconnect() {}, resized() {}, history() {}, openLink() {}, clickPane() {},
      newShell() {}, startHub() {}, floatShell() {}, moveFloat() {}, openShell() {}, closeShell() {}, minWidth() {}, dropFiles() {}, closePanel() {}, togglePanel() {}, resizePanel() {},
      openViewer() {}, runJob: () => Promise.reject(new Error('no session')),
      pressLink() {}, externalLink() {}, linkInfo: () => new Promise(() => {}), paneFolder: () => Promise.resolve(null),
      toggleVoice() {},
    };
    // The panel, once main.js gives it its loader and layout (usePanel); the
    // keyboard flag, and the last panel drawn ({ seq, mode }).
    this.panel = null;
    this.panelConfig = null;
    this.panelKeyboard = false;
    this._shownPanel = null;
    // The panel's drag handle, and the drag while one lasts.
    this.panelHandle = null;
    this.panelDrag = null;
    // The placeholder the empty panel shows over, for its button.
    this.emptyPanel = new EmptyPanel(this.area, doc.getElementById('empty-template'), strings);
    this.emptyPane = null;
    this.emptyPanel.onNewShell = () => {
      if (this.emptyPane) this.handlers.newShell(this.emptyPane);
    };
    this.emptyPanel.onStartHub = () => {
      if (this.emptyPane) this.handlers.startHub(this.emptyPane);
    };
    this.layer = doc.getElementById('overlay');
    this.menuTemplate = doc.getElementById('menu-template');
    this.questionTemplate = doc.getElementById('question-template');
    // The open menu or question box, and the tab its menu rings.
    this.open = null;
    this.ringed = null;
    // A press on the layer outside the menu or box closes it and does
    // nothing else.
    this.layer.addEventListener('mousedown', (e) => {
      if (e.target !== this.layer) return;
      e.preventDefault();
      e.stopPropagation();
      const open = this.open;
      if (open) open.outside();
    });
    doc.addEventListener('contextmenu', (e) => e.preventDefault());
    // Files dragged in from Explorer: dropped on a pane, their paths go into
    // it; anywhere else nothing happens. Without preventDefault the browser
    // would try to open a dropped file as a page.
    doc.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = this._dropPaneAt(e.clientX, e.clientY) ? 'copy' : 'none';
    });
    doc.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const pane = this._dropPaneAt(e.clientX, e.clientY);
      if (pane && e.dataTransfer.files.length) this.handlers.dropFiles(pane, e.dataTransfer.files);
    });
    this.cell = null;
    // The scale (devicePixelRatio) the cell was measured at.
    this.cellDpr = 0;
    // The measure kept while the window is dragged (holdMeasure), or null.
    this.heldMeasure = null;
    this.state = null;
    this.geometry = null;
    this.drag = null;
    this.handles = [];

    doc.documentElement.style.setProperty('--flash-ms', `${FLASH_MS}ms`);
    this.noticeButton.textContent = strings.reconnect;
    this.noticeButton.addEventListener('click', () => this.handlers.reconnect());
    // A new height can leave the rows as they are, so tmux sends nothing and
    // the islands' bottom edge is redrawn here.
    new ResizeObserver(() => {
      this.handlers.resized();
      if (this.state) this.render(this.state);
    }).observe(this.area);
    // Typing works at once after Alt+Tab: the host focuses WebView2 on
    // activation and the page hands focus to the active pane.
    window.addEventListener('focus', () => this._focusActive());
    // A click outside a terminal (the gap between panes, a pane's header, the
    // tab row) must not take keyboard focus from the active pane, or typing
    // goes nowhere until a pane is clicked. Buttons still get their click;
    // only the focus change is refused.
    // A right press on a pane, its header or a tab opens tmux's menu for it
    // without selecting it; it never reaches xterm.js. The question's field
    // takes presses itself, for its caret and selection.
    // A press in the panel, other than on its buttons, takes the keyboard and
    // keeps its default, so a viewer's text can be selected; a press on a
    // pane gives the keyboard back to it.
    doc.addEventListener('mousedown', (e) => {
      if (e.button === 2 && !this.open) {
        e.preventDefault();
        e.stopPropagation();
        if (!(e.target.closest && e.target.closest('.panel'))) this._rightClick(e);
        return;
      }
      const inPanel = e.target.closest && e.target.closest('.panel');
      if (inPanel && !e.target.closest('button')) {
        this._panelHasKeyboard(true);
        return;
      }
      if (e.target.closest && e.target.closest('.xterm, .frame')) this._panelHasKeyboard(false);
      if (e.target.closest && e.target.closest('.xterm, .q-field')) return;
      e.preventDefault();
      this._focusActive();
    }, true);
    // The side buttons never reach tmux from the app, so the page steps the
    // history itself, while the root table binds the key the carets send.
    // Both the press and the release are default-prevented and stopped, so
    // WebView2 never navigates back or forward and xterm.js reports nothing.
    // Over an open menu or box they do nothing.
    const side = (e) => e.button === BUTTON_BACK || e.button === BUTTON_FORWARD;
    window.addEventListener('mousedown', (e) => {
      if (!side(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const back = e.button === BUTTON_BACK;
      const history = (this.state && this.state.history) || {};
      if (!this.open && (back ? history.back : history.forward)) this.handlers.history(back);
    }, true);
    window.addEventListener('mouseup', (e) => {
      if (!side(e)) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
  }

  // What a right press hit, through every element under the pointer, so a
  // divider handle over a header does not hide the header's pane; the
  // sidebar and the gaps give nothing.
  _rightClick(e) {
    const at = { x: e.clientX, y: e.clientY };
    for (const el of this.doc.elementsFromPoint(e.clientX, e.clientY)) {
      if (el.classList.contains('divider')) continue;
      // The empty panel stands for no pane: its placeholder has no menu; the
      // panel covers its pane.
      if (el.closest('.sidebar, .empty-panel, .panel')) return;
      const tab = el.closest('.tab');
      if (tab && tab.dataset.window) {
        this.handlers.rightClick({ tab: tab.dataset.window, at });
        return;
      }
      const term = el.closest('.pane');
      if (term && term.dataset.pane) {
        const r = term.getBoundingClientRect();
        const cell = this.cell && {
          x: Math.max(0, Math.floor((e.clientX - r.left) / this.cell.width)),
          y: Math.max(0, Math.floor((e.clientY - r.top) / this.cell.height)),
        };
        // The link under the pointer, read now: after a touch hold's leave
        // the terminal has dropped it by the time the session runs.
        const shown = this.state && this.state.panes.find((x) => x.id === term.dataset.pane);
        const link = shown && shown.term && shown.term.linkUnder ? shown.term.linkUnder() : null;
        this.handlers.rightClick({ pane: term.dataset.pane, cell, at, link });
        return;
      }
      const frame = el.closest('.frame');
      if (frame && frame.dataset.pane) {
        this.handlers.rightClick({ pane: frame.dataset.pane, cell: null, at });
        return;
      }
    }
  }

  // The pane a drop at the point lands in, its header included, through the
  // divider handles over it; none with a menu or box open, over the sidebar,
  // over Main's placeholder or over the panel.
  _dropPaneAt(x, y) {
    if (this.open) return null;
    for (const el of this.doc.elementsFromPoint(x, y)) {
      if (el.classList.contains('divider')) continue;
      if (el.closest('.sidebar, .empty-panel, .panel')) return null;
      const term = el.closest('.pane[data-pane]');
      if (term) return term.dataset.pane;
      const frame = el.closest('.frame[data-pane]');
      if (frame) return frame.classList.contains('empty') ? null : frame.dataset.pane;
    }
    return null;
  }

  // A checked theme (theme.js): its chrome values as CSS custom properties on
  // :root, the gap, padding and header sizes geometry.js works with, the
  // terminal colours the frames need, and the settings' terminal font for the
  // headers' icons (absent before the settings load).
  applyTheme(theme, font) {
    const root = this.doc.documentElement.style;
    for (const [name, value] of Object.entries(theme.vars)) root.setProperty(name, value);
    if (font) {
      // The terminal font for any page part that shows code (a viewer's
      // diff), at the panes' size and weight.
      root.setProperty('--font-term', `"${font.family}", monospace`);
      root.setProperty('--font-size-term', `${font.size}px`);
      root.setProperty('--font-weight-term', String(font.weight));
    }
    this.sizes = { gap: theme.gap, pad: theme.panePad, header: theme.paneHeader };
    this.palette = theme.palette;
    if (this.state) this.render(this.state);
  }

  // dpr: the scale the cell was measured at.
  setCellSize(cell, dpr = window.devicePixelRatio) {
    this.cell = cell;
    this.cellDpr = dpr;
    if (this.state) this.render(this.state);
  }

  // The pane area for geometry.js, in CSS pixels: its size and page origin,
  // the cell, the theme's gap, padding and header, and the device pixel
  // ratio; null until the cell is measured. While the window is dragged, the
  // one from the drag's start, so everything worked out from it comes out as it
  // was then: no size goes to tmux and no text moves.
  measure() {
    return this.heldMeasure || this._live();
  }

  // Keeps the present measure (a held one stays), or lets it go. A viewer
  // keeps its size with it, so it is not laid out again at every step.
  holdMeasure(on) {
    this.heldMeasure = on ? this.measure() : null;
    if (this.panel) this.panel.holdSize(on && this.panel.shown());
  }

  // The live measure as text, for seeing whether it still changes, or null
  // while the cell is not yet measured at the present scale, which it asks for.
  liveKey() {
    if (this.cellDpr !== window.devicePixelRatio) {
      this.handlers.resized();
      return null;
    }
    return JSON.stringify(this._live());
  }

  _live() {
    if (!this.cell) return null;
    const r = this.area.getBoundingClientRect();
    return {
      width: r.width, height: r.height, left: r.left, top: r.top,
      cell: { width: this.cell.width, height: this.cell.height },
      ...this.sizes,
      dpr: window.devicePixelRatio || 1,
    };
  }

  // The window's width outside the pane area (the island margins), in CSS
  // pixels, for the minimum window width.
  horizontalMargin() {
    return Math.max(0, this.doc.documentElement.clientWidth - this.area.getBoundingClientRect().width);
  }

  render(state) {
    this.state = state;
    this._renderTabs(state);
    this.barView.history(state.history || {});
    this.barView.floatState(state.floatShell || 'none');
    this.sidebar.lifecycles(state.stages);
    this.sidebar.slots(state.slots);
    if (!this.cell) return;
    // Read before anything below changes a style, or it would lay the page out.
    const live = this.heldMeasure && this._live();
    // The held cell while the window is dragged: with a new scale's, each
    // terminal and the second header row would change height inside boxes that
    // stay.
    const { width: cw, height: ch } = this.measure().cell;
    this.area.style.setProperty('--cw', `${cw}px`);
    this.area.style.setProperty('--ch', `${ch}px`);
    if (state.minExtra !== undefined && state.minExtra !== this.minExtra) {
      this.minExtra = state.minExtra;
      this.handlers.minWidth(state.minExtra);
    }
    let g = this._place(state);
    if (live) g = stretchPlacement(g, this.heldMeasure, live, new Set(state.panes.filter((p) => p.grips).map((p) => p.id)));
    this.geometry = g;
    // The theme's padding and header as the boxes round them, for the pane
    // area's CSS (the sidebar's card headers, a terminal's clip and its
    // scrollbar), so it lines up with the boxes at any scale.
    if (g.pad !== undefined) {
      this.area.style.setProperty('--pane-pad', `${g.pad}px`);
      this.area.style.setProperty('--pane-header', `${g.header}px`);
    }
    this.frames.update(state.panes, g.panes, this.palette, g.pad || 0, g.joined);
    this._placeSidebar(state, g);
    const z = stacking(state.panes, g.joined);
    for (const p of state.panes) {
      const el = p.term.element;
      if (el.parentNode !== this.area) this.area.append(el);
      // A pane tmux reported before its layout sits at its cells until the
      // next render.
      const box = g.panes.get(p.id);
      el.style.left = `${box ? box.text.left : p.left * cw}px`;
      el.style.top = `${box ? box.text.top : p.top * ch}px`;
      // Cut at its island while a narrower size is on its way from tmux, and
      // while the window is dragged at its bottom too.
      const pads = box && (box.pads || { right: g.pad, bottom: g.pad });
      const room = box ? box.left + box.width - pads.right - box.text.left : Infinity;
      const tall = box && live ? box.top + box.height - pads.bottom - box.text.top : Infinity;
      el.style.width = `${Math.max(0, Math.min(p.term.cols * cw, room))}px`;
      el.style.height = `${Math.max(0, Math.min(p.term.rows * ch, tall))}px`;
      // The strip its clip lets show on its right (app.css) would lie past an
      // island with no room for text. Unseen, not hidden, so it keeps the
      // keyboard.
      el.style.opacity = room > 0 ? '' : '0';
      el.classList.toggle('hidden', !p.visible);
      el.classList.toggle('floating', p.floating);
      el.classList.toggle('active', p.active);
      el.classList.toggle('placeholder', !!p.placeholder);
      // The background of the island, which a session and its shell share.
      p.term.setActive(z.get(p.id).active);
      // The scrollbar's room, less beside the line between those two.
      if (box && box.pads) el.style.setProperty('--pane-pad', `${pads.right}px`);
      else el.style.removeProperty('--pane-pad');
      el.style.zIndex = String(z.get(p.id).term);
      p.term.shown(p.visible);
      if (p.visible) p.term.open();
    }
    this._placeEmpty(state, z);
    if (!this.drag) this._renderDividers(state);
    this._showPanel(state, g);
  }

  // The current tab's boxes (geometry.js): its tiled tree and shown floating
  // panes; none while tmux's own zoom shows one pane. In side view the tab
  // is placed in the pane measure left of the panel. Below, it is placed in
  // the strip's measure and moved down into the area's pixels, and the
  // sidebar, which the app draws from its program's messages, keeps the
  // area's full height. g.panelBox is the panel's box, or null, and
  // g.panelHandle, in side view, the gap left of it.
  _place(state) {
    const tab = state.tab;
    const m = this.measure();
    if (!tab || !m) return { panes: new Map(), sidebar: null, handle: () => null, panelBox: null };
    const floats = tab.zoomed ? [] : state.panes.filter((p) => p.visible && p.floating)
      .map(({ id, left, top, width, height }) => ({ id, left, top, width, height }));
    const p = this._panelOf(state);
    if (!p) return { ...placeTab({ ...tab, floats }, m), panelBox: null };
    const opts = this._panelOpts(p);
    if (p.mode === 'side') {
      const side = panelLayout(m, this.panelConfig, opts).side;
      return { ...placeTab({ ...tab, floats, fill: true }, side.paneMeasure), panelBox: side.box, panelHandle: side.handle };
    }
    if (p.mode === 'below') {
      const below = panelLayout(m, this.panelConfig, opts).below;
      const g = shiftPlacement(placeTab({ ...tab, floats }, below.paneMeasure), below.offsetTop);
      if (g.sidebar) g.sidebar = { ...g.sidebar, top: below.sidebarSpan.top, height: below.sidebarSpan.height };
      g.panelBox = panelLayout(m, this.panelConfig, { ...opts, sidebar: g.sidebar }).below.box;
      return g;
    }
    const g = placeTab({ ...tab, floats }, m);
    g.panelBox = panelLayout(m, this.panelConfig, { ...opts, sidebar: g.sidebar }).full.box;
    return g;
  }

  // panel-layout.js's options for the state's panel.
  _panelOpts(p) {
    return { sidebarCols: p.sidebarCols, floating: p.floating, claude: p.claude, share: p.share };
  }

  // The state's panel when it is on the current tab and the page has a
  // panel; else null.
  _panelOf(state) {
    const p = state.panel;
    return p && this.panel && this.panelConfig && p.window === state.currentWindow ? p : null;
  }

  // main.js's viewer loader (viewers.js), the checked panel.json
  // (panel-layout.js), or null when that file is invalid, and the file
  // address client (file-address.js), for the viewers' files.
  usePanel(loader, config, files = null) {
    this.panelConfig = config;
    this.panel = new Panel(this.doc, this.doc.getElementById('stage'), this.area, this.doc.getElementById('panel-template'), this.strings, loader);
    this.panel.files = files;
    this.panel.onClose = () => this.handlers.closePanel();
    this.panel.onToggle = () => this.handlers.togglePanel();
    this.panel.onRun = (job) => this.handlers.runJob(job);
    this.panel.onLink = (pane, url, button) => this.handlers.pressLink(pane, url, button);
    this.panel.onExternal = (url) => this.handlers.externalLink(url);
    this.panel.onLinkInfo = (url) => this.handlers.linkInfo(url);
    this.panel.onPaneFolder = (pane) => this.handlers.paneFolder(pane);
    this.panel.onCopy = (text) => this.handlers.copyText(text);
    this.panel.onReleaseKeyboard = () => this._releaseKeyboard();
    this.panel.onFailed = (viewer) => {
      this.flash('panelViewerFailed', { viewer });
      this.handlers.closePanel();
    };
  }

  // The panel at its box, and where the keyboard goes when it opens, closes
  // or changes mode.
  _showPanel(state, g) {
    if (!this.panel) return;
    const p = this._panelOf(state);
    this._placePanelHandle(p, g);
    const last = this._shownPanel;
    this._shownPanel = p ? { seq: p.seq, mode: p.mode } : null;
    if (!p) {
      // A panel parked on another tab keeps its viewer, out of sight.
      if (state.panel && state.panel.parked) this.panel.park(state.panel.seq);
      else this.panel.hide();
      if (last) {
        this.panelKeyboard = false;
        this._focusActive();
      }
      return;
    }
    // Full view takes the keyboard; a docked position (side or below) leaves
    // it in the pane, which stays in view beside or under the panel.
    const opened = !last || last.seq !== p.seq;
    if (p.mode === 'full' && (opened || last.mode !== 'full')) this.panelKeyboard = true;
    else if (p.mode !== 'full' && last && last.mode === 'full') this.panelKeyboard = false;
    this.panel.show(p, g.panelBox, g.header || 0, this.panelKeyboard);
    if (!last || last.mode !== p.mode || opened) this._focusActive();
  }

  // The drag handle over the gap left of a resizable panel, or none. A drag
  // whose panel closed or changed ends here.
  _placePanelHandle(p, g) {
    const drag = this.panelDrag;
    if (drag && !(p && p.resizable && p.seq === drag.seq)) drag.stop();
    if (!p || !p.resizable) {
      if (this.panelHandle) this.panelHandle.remove();
      this.panelHandle = null;
      return;
    }
    if (!this.panelHandle) {
      this.panelHandle = this.doc.createElement('div');
      this.panelHandle.className = 'divider vertical';
      this.panelHandle.addEventListener('pointerdown', (e) => this._startPanelDrag(e));
      this.area.append(this.panelHandle);
    }
    setBox(this.panelHandle, g.panelHandle);
  }

  _startPanelDrag(e) {
    const p = this.state && this._panelOf(this.state);
    if (e.button !== 0 || this.panelDrag || !p) return;
    e.preventDefault();
    const handle = this.panelHandle;
    handle.setPointerCapture(e.pointerId);
    const opts = this._panelOpts(p);
    const from = e.clientX;
    const { left } = this.geometry.panelBox;
    const drag = { seq: p.seq, x: from, moved: false, frame: 0, held: false, stop: null };
    const step = () => {
      drag.frame = 0;
      const m = this.measure();
      const share = shareAt(m, opts, left + drag.x - from);
      const began = performance.now();
      // The share after panelLayout's limits, so none past them is kept.
      this.handlers.resizePanel(drag.seq, panelLayout(m, this.panelConfig, { ...opts, share }).side.share);
      // That render may have ended the drag (side view no longer fits).
      if (drag.held || this.panelDrag !== drag) return;
      this.panel.body.getBoundingClientRect(); // lays the viewer out, if nothing has yet
      drag.held = performance.now() - began > SLOW_STEP_MS;
      if (drag.held) this.panel.holdSize(true);
    };
    const move = (ev) => {
      drag.x = ev.clientX;
      if (Math.abs(drag.x - from) >= CLICK_SLOP) drag.moved = true;
      if (drag.moved && !drag.frame) drag.frame = requestAnimationFrame(step);
    };
    const end = () => {
      if (drag.frame) {
        cancelAnimationFrame(drag.frame);
        step();
      }
      drag.stop();
    };
    drag.stop = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      if (drag.frame) cancelAnimationFrame(drag.frame);
      this.panel.holdSize(false);
      this.panelDrag = null;
    };
    this.panelDrag = drag;
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  // Focuses the panel when it is shown and has the keyboard.
  _panelFocused() {
    if (!this.panelKeyboard || !this.panel || !this.panel.shown()) return false;
    this.panel.focus();
    return true;
  }

  // A viewer's frame took focus (a press in a cross-origin page, whose key
  // events never reach this page's listeners): in a docked position the
  // keyboard goes back to the active pane, as a press on a pane does; in
  // full view, where that pane is hidden, to the panel itself, so a key never
  // types into the hidden pane. Full view sends no key to tmux at all, for
  // any viewer, the prefix included: ⤢ or ✕ gives the keyboard back. Calling
  // _panelHasKeyboard(true) there would do nothing: full view already set it.
  _releaseKeyboard() {
    if (!this.panel || !this.panel.shown()) return;
    if (this._shownPanel && this._shownPanel.mode === 'full') {
      this.panel.focus();
      return;
    }
    this._panelHasKeyboard(false);
    this._focusActive();
  }

  // The keyboard to the panel (on) or back to the active pane (off).
  _panelHasKeyboard(on) {
    if (this.panelKeyboard === on) return;
    this.panelKeyboard = on;
    if (this.state) this.render(this.state);
    if (on && this.panel) this.panel.focus();
  }

  // The empty panel over the current tab's placeholder, one above its
  // terminal: tiled terminals sit under every floating pane's frame, so a
  // float opened on an empty Main covers the panel.
  _placeEmpty(state, z) {
    const id = state.empty ? state.empty.id : null;
    const box = id && z.has(id) && this.frames.boxOf(id);
    if (!box) {
      this.emptyPane = null;
      this.emptyPanel.hide();
      return;
    }
    this.emptyPane = id;
    this.emptyPanel.show(box, z.get(id).term + 1, !!state.empty.hub);
  }

  // The tab row's meeting and running icons (bar-feed.js's data), and its
  // resource reading (resources.js), null for none.
  bar({ meeting, running, resources }) {
    this.barView.meeting(meeting);
    this.barView.running(running);
    this.resources.show(resources);
  }

  // Each tab: its status dot, its name and how many panes it has. A hub tab
  // (Work, Home), which holds one pane and so shows no count, is drawn in its
  // profile's colour, with its hub's icon in the dot's place (the dot
  // moved onto its corner, as in the sidebar's row) and a thin divider after it
  // when an ordinary tab follows.
  _renderTabs(state) {
    const key = JSON.stringify(state.windows);
    if (key === this._tabsKey) return;
    this._tabsKey = key;
    this.tabs.replaceChildren(...state.windows.flatMap((w, i) => {
      const b = this.doc.createElement('button');
      b.type = 'button';
      b.className = 'tab';
      const dot = this.doc.createElement('span');
      dot.className = `tdot is-${w.status || 'idle'}`;
      const name = this.doc.createElement('span');
      name.className = 'name';
      name.textContent = w.name;
      let lead = dot;
      if (w.hub) {
        lead = this.sidebar.hubIcon(w.hub);
        lead.append(dot);
      }
      b.append(lead, name);
      if (!w.hub) {
        const count = this.doc.createElement('span');
        count.className = 'count';
        count.textContent = String(w.panes);
        b.append(count);
      }
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(w.current));
      b.classList.toggle('current', w.current);
      if (w.hub) b.classList.add('hub', `hub-${w.hub}`);
      b.tabIndex = -1; // keyboard focus stays in the terminals
      b.dataset.window = w.id;
      b.classList.toggle('menu-for', this.ringed === w.id);
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => this.handlers.clickTab(w.id));
      const next = state.windows[i + 1];
      if (!w.hub || !next || next.hub) return [b];
      const sep = this.doc.createElement('span');
      sep.className = 'tab-sep';
      sep.setAttribute('aria-hidden', 'true');
      return [b, sep];
    }));
  }

  // The current tab's sidebar column; none when the tab shows no sidebar.
  _placeSidebar(state, g) {
    this.sidebar.floating(state.floatPanes || []);
    const s = (state.sidebars || [])[0];
    if (!s || !g.sidebar) {
      this.sidebar.place(null);
    } else {
      this.sidebar.place(g.sidebar);
      this.sidebar.current(state.activePane);
    }
    this._keepMark();
  }

  // The program's view of the sidebar, and the no-data line (session.js).
  sidebarView(view) {
    this.sidebar.show(view);
    this._keepMark();
  }

  sidebarSilent() {
    this.sidebar.silent();
    this._keepMark();
  }

  // A vertical divider's handle is the gap between its islands; a
  // horizontal one is the gap and the lower panes' header row, so dragging a
  // header resizes the panes, as dragging tmux's label row does. Its handle
  // is cut around the header items on that row (frames.itemBoxes, fitted in
  // this same render), so they take hovers and clicks; each piece starts
  // the same drag.
  _renderDividers(state) {
    for (const h of this.handles) h.remove();
    const boxes = this.frames.itemBoxes();
    this.handles = [];
    const g = this.geometry;
    for (const d of state.dividers) {
      const whole = g && g.handle(d);
      if (!whole) continue;
      const group = splitDivider(whole, d.vertical, boxes).map((s) => {
        const h = this.doc.createElement('div');
        h.className = d.vertical ? 'divider vertical' : 'divider horizontal';
        setBox(h, s);
        this.area.append(h);
        return h;
      });
      for (const h of group) h.addEventListener('pointerdown', (e) => this._startDrag(e, h, d, group));
      this.handles.push(...group);
    }
  }

  // A divider drag sends the whole moved layout at most once per frame and
  // once more on release; handles are not rebuilt while it lasts. Every
  // piece of the divider's handle (group) moves with the pointer. A press on
  // a horizontal handle that never moves CLICK_SLOP pixels is a click on the
  // header row it covers: it sends no layout and selects that header's pane.
  _startDrag(e, handle, divider, group = [handle]) {
    if (e.button !== 0 || !this.state) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const size = divider.vertical ? this.cell.width : this.cell.height;
    const start = divider.vertical ? e.clientX : e.clientY;
    const from = { x: e.clientX, y: e.clientY };
    const drag = { windowId: this.state.currentWindow, divider, delta: 0, sent: 0, frame: 0, moved: false };
    this.drag = drag;
    const send = (done) => {
      drag.frame = 0;
      if (done || drag.delta !== drag.sent) {
        drag.sent = drag.delta;
        this.handlers.dragDivider(drag.windowId, divider, drag.delta, done);
      }
    };
    const move = (ev) => {
      if (Math.max(Math.abs(ev.clientX - from.x), Math.abs(ev.clientY - from.y)) >= CLICK_SLOP) drag.moved = true;
      drag.delta = Math.round(((divider.vertical ? ev.clientX : ev.clientY) - start) / size);
      const shift = divider.vertical ? `translateX(${drag.delta * size}px)` : `translateY(${drag.delta * size}px)`;
      for (const h of group) h.style.transform = shift;
      if (!drag.frame) drag.frame = requestAnimationFrame(() => send(false));
    };
    const end = (ev) => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      if (drag.frame) cancelAnimationFrame(drag.frame);
      const click = !divider.vertical && !drag.moved && ev.type === 'pointerup';
      if (click) {
        for (const h of group) h.style.transform = '';
      } else {
        send(true);
      }
      this.drag = null;
      if (this.state) this._renderDividers(this.state);
      if (click) this._clickHeaderAt(ev.clientX, ev.clientY);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  // A press on a floating island's header (edges {}) or edge: once the
  // pointer moves CLICK_SLOP pixels it is a drag, the pane is selected (which
  // brings it to the front) and its new box (geometry.js floatDrag, from the
  // pane as it was at the press) goes out at most once per frame and once
  // more on release; tmux's layout change then redraws it. A press that never
  // moves that far is the header's own click, which selects the pane.
  _startFloatDrag(paneId, edges, e) {
    const state = this.state;
    const pane = state && state.panes.find((p) => p.id === paneId);
    if (!pane || !state.tab || !this.cell) return;
    const el = e.currentTarget;
    const { width: cw, height: ch } = this.cell;
    const { cols, rows } = state.tab;
    const from = { x: e.clientX, y: e.clientY };
    const start = { left: pane.left, top: pane.top, width: pane.width, height: pane.height };
    const drag = { moved: false, frame: 0, box: null, sentKey: null };
    const send = () => {
      drag.frame = 0;
      const key = drag.box && `${drag.box.x},${drag.box.y},${drag.box.w},${drag.box.h}`;
      if (!key || key === drag.sentKey) return;
      drag.sentKey = key;
      this.handlers.moveFloat(paneId, drag.box);
    };
    const move = (ev) => {
      if (!drag.moved) {
        if (Math.max(Math.abs(ev.clientX - from.x), Math.abs(ev.clientY - from.y)) < CLICK_SLOP) return;
        drag.moved = true;
        // Captured, the island keeps the drag's cursor wherever the pointer goes.
        el.setPointerCapture(e.pointerId);
        if (!pane.active) this.handlers.clickPane(paneId);
      }
      const dx = Math.round((ev.clientX - from.x) / cw);
      const dy = Math.round((ev.clientY - from.y) / ch);
      drag.box = floatDrag(start, edges, dx, dy, cols, rows);
      if (!drag.frame) drag.frame = requestAnimationFrame(send);
    };
    const end = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      if (drag.frame) cancelAnimationFrame(drag.frame);
      if (!drag.moved) return;
      send();
      // The click that follows this release is no click on the header; it
      // comes in the same turn, so the guard goes once that turn is over.
      const swallow = (c) => c.stopPropagation();
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
  }

  // The pane whose header is under the point, through the divider handles
  // that lie over it, is made active; a placeholder's empty header is not.
  _clickHeaderAt(x, y) {
    for (const el of this.doc.elementsFromPoint(x, y)) {
      if (el.classList.contains('divider')) continue;
      const frame = el.closest('.frame[data-pane]');
      if (frame) {
        if (!frame.classList.contains('empty')) this.handlers.clickPane(frame.dataset.pane);
        return;
      }
    }
  }

  // An open menu or box keeps the focus.
  // The panel keeps the keyboard while it has it.
  focusPane(id) {
    if (this.open) return;
    if (this._panelFocused()) return;
    const p = this.state && this.state.panes.find((x) => x.id === id);
    if (p && p.visible) p.term.focus();
  }

  _focusActive() {
    if (this.open) {
      this.open.handle.focus();
      return;
    }
    if (this._panelFocused()) return;
    const p = this.state && this.state.panes.find((x) => x.visible && x.active);
    if (p) p.term.focus();
  }

  // ---- menus and questions (actions.js) ----------------------------------

  // spec: actions.js's menu; spec.place: { point } at the pointer, { tab }
  // under that tab, else { pane } at its top left. Returns the menu.
  openMenu(spec) {
    this._closeOpen();
    const place = spec.place || {};
    const menu = new Menu(this.doc, this.menuTemplate, this._showLayer(), spec, this._menuAt(place), () => this._closed(menu));
    this.open = { handle: menu, outside: () => { menu.close(); spec.closed(); } };
    this._ring(place.tab || null);
    return menu;
  }

  // The header's "⋯" list for pane paneId: its hidden items, each with its
  // icon in its tone, under the "⋯" button (rect, window pixels). A pick
  // opens the item's link, or its viewer beside that pane; an item with
  // neither is greyed. No tmux command is involved.
  _openMore(paneId, items, rect) {
    if (!items.length) return;
    const spec = {
      title: '',
      items: items.map((item) => ({
        name: itemWords(this.strings, item).name, icon: item.icon || '', tone: item.tone, greyed: !item.url && !VIEWER_ITEMS[item.kind],
      })),
      pick: (i) => {
        menu.close();
        const viewer = VIEWER_ITEMS[items[i].kind];
        if (viewer) this.handlers.openViewer(paneId, viewer);
        else this.handlers.openLink(items[i].url);
      },
      closed() {},
      place: { point: { x: rect.left, y: rect.bottom } },
    };
    const menu = this.openMenu(spec);
  }

  // A ticket's lifecycle table under its header chip (rect, window pixels),
  // right-aligned to it; the footer closes it and opens the status note.
  _openLifecycle(stages, rect) {
    const handle = this._openDropdown((layer, onClose) => this.lifecycle.table(stages, new Date(), layer, { x: rect.right, y: rect.bottom },
      (url) => {
        handle.close();
        this.handlers.openLink(url);
      },
      onClose));
  }

  // A dropdown (dropdown.js) in place of whatever is open, closed by a press
  // outside it: open(layer, onClose) puts it on the layer and returns its handle.
  _openDropdown(open) {
    this._closeOpen();
    const handle = open(this._showLayer(), () => this._closed(handle));
    this.open = { handle, outside: () => handle.close() };
    return handle;
  }

  // spec: actions.js's question, in spec.pane's island. Returns the box.
  ask(spec) {
    this._closeOpen();
    const box = new Question(this.doc, this.questionTemplate, this._showLayer(), this.strings, spec, this._islandOf(spec.pane), () => this._closed(box));
    this.open = { handle: box, outside: () => spec.cancel() };
    return box;
  }

  _showLayer() {
    this.layer.hidden = false;
    return this.layer;
  }

  _closeOpen() {
    if (this.open) this.open.handle.close();
  }

  _closed(handle) {
    if (!this.open || this.open.handle !== handle) return;
    this.open = null;
    this.layer.hidden = true;
    this._ring(null);
    this._focusActive();
  }

  // The tab a menu belongs to, ringed while it is open.
  _ring(windowId) {
    this.ringed = windowId;
    for (const b of this.tabs.children) b.classList.toggle('menu-for', !!windowId && b.dataset.window === windowId);
  }

  _menuAt(place) {
    if (place.point) return place.point;
    if (place.tab) {
      const b = [...this.tabs.children].find((x) => x.dataset.window === place.tab);
      if (b) {
        const r = b.getBoundingClientRect();
        return { x: r.left, y: r.bottom };
      }
    }
    const box = place.pane && this._islandOf(place.pane);
    return box ? { x: box.left, y: box.top } : { x: 0, y: 0 };
  }

  // A pane's island in window pixels; the pane area when it is not shown.
  _islandOf(paneId) {
    const a = this.area.getBoundingClientRect();
    const box = paneId && this.frames.boxOf(paneId);
    if (!box) return { left: a.left, top: a.top, width: a.width, height: a.height };
    return { left: a.left + box.left, top: a.top + box.top, width: box.width, height: box.height };
  }

  // kind: 'wslStopped' or 'tmuxEnded', shown over the panes' last frame with
  // a Reconnect button.
  showNotice(kind) {
    this.noticeText.textContent = this.strings[kind] || kind;
    this.noticeButton.hidden = false;
    this.notice.classList.remove('wait');
    this.notice.hidden = false;
  }

  // kind: 'restoring', an opaque cover over the whole window with no button,
  // until hideNotice.
  showWait(kind) {
    this.noticeText.textContent = this.strings[kind];
    this.noticeButton.hidden = true;
    this.notice.classList.add('wait');
    this.notice.hidden = false;
  }

  showSettingsError(error) {
    this._showError('settingsError', error);
  }

  showThemeError(error) {
    this._showError('themeError', error);
  }

  // A start that failed: the error's message, with no Reconnect, since the
  // host sends the settings only once.
  showStartError(message) {
    this._showError('startError', { message });
  }

  // values: { file, field, message }, or { message } alone; filled through
  // fill, so a `$&` in a message stays text.
  _showError(kind, values) {
    this.noticeText.textContent = fill(this.strings[kind], values);
    this.noticeButton.hidden = true;
    this.notice.classList.remove('wait');
    this.notice.hidden = false;
  }

  hideNotice() {
    this.notice.hidden = true;
    this.notice.classList.remove('wait');
  }

  // The toast at the bottom right for FLASH_MS: strings[kind] with its
  // {names} from values, {screen} in words from strings.screens (useTerminal).
  // A new one replaces the one before and restarts the fade. While voice mode
  // holds the popup (hold), a toast waits and shows once the hold ends, unless
  // `over` is set, as for voice mode's own popups, which end the hold.
  flash(kind, values = {}, over = false) {
    this._toast(this._words(kind, values), over);
  }

  // tmux's own words: a message, a config error or a failed command.
  message(text) {
    this._toast(text);
  }

  _words(kind, values) {
    const screens = this.strings.screens || {};
    const words = { ...values };
    if (values.screen) words.screen = screens[values.screen] || values.screen;
    return fill(this.strings[kind] || kind, words);
  }

  _toast(text, over = false) {
    if (this.toast.classList.contains('held') && !over) {
      this._waitingToast = text;
      return;
    }
    this._unhold();
    this.toastText.textContent = text;
    this.toast.classList.remove('show');
    void this.toast.offsetWidth; // restart the animation
    this.toast.classList.add('show');
  }

  // ---- voice mode (voice.js) --------------------------------------------------

  // The microphone's state: off, starting, listening, hearing (with the
  // level, 0 to 1) or dim.
  mic(state, level) {
    this.barView.mic(state, level);
  }

  // The popup with strings[kind], shown with no fade until voice mode's next
  // popup or hideFlash; a countdown already running keeps running.
  hold(kind, values = {}) {
    this.toastText.textContent = this._words(kind, values);
    this.toast.classList.remove('show');
    this.toast.classList.add('held');
  }

  // The held popup's countdown bar, running out over ms.
  runBar(ms) {
    this.doc.documentElement.style.setProperty('--countdown-ms', `${ms}ms`);
    this.countdown.hidden = true;
    this.countdown.classList.remove('paused');
    void this.countdown.offsetWidth; // restart the animation
    this.countdown.hidden = false;
  }

  // The countdown stops where it is (on) or goes on from there (off).
  pauseBar(on) {
    this.countdown.classList.toggle('paused', on);
  }

  // The held popup and its countdown go at once; a toast that waited for
  // them shows now.
  hideFlash() {
    this._unhold();
    this.toast.classList.remove('show');
    this._showWaiting();
  }

  _showWaiting() {
    const text = this._waitingToast;
    this._waitingToast = null;
    if (text) this._toast(text);
  }

  _unhold() {
    this.toast.classList.remove('held');
    this.countdown.hidden = true;
    this.countdown.classList.remove('paused');
  }

  // The numbers over the sidebar's session and shell rows and the tabs that
  // are on screen now, or only over the rows of `panes`, with the same
  // numbers; returns what each number stands for (numbers.js).
  showNumbers(panes) {
    return this.numbers.show(...this._numbered(), panes);
  }

  // What each number would stand for, counted as showNumbers counts, with
  // nothing shown: "πήγαινε N" said with no numbers on screen.
  numberTargets() {
    return numberTargets(...this._numbered());
  }

  hideNumbers() {
    this.numbers.hide();
  }

  // { pane, name } of each sidebar row on screen, the name whole even where
  // the sidebar cuts it.
  titles() {
    return this._numbered()[1].map(({ el, pane }) => ({ pane, name: el.querySelector('.sb-name').textContent }));
  }

  // Rings the pane's row, if it is on screen, until unmark; returns whether it
  // was. gone() is called when the row leaves the screen, its ring gone.
  markRow(pane, gone) {
    const row = this._numbered()[1].find((r) => r.pane === pane);
    if (!row) return false;
    this.mark = { pane, gone };
    this.highlight.show(row.el);
    return true;
  }

  unmark() {
    this.mark = null;
    this.highlight.hide();
  }

  // The ring follows its row, which the sidebar moves or draws anew: left
  // where it was, it would stand on another session.
  _keepMark() {
    if (!this.mark) return;
    const { pane, gone } = this.mark;
    if (this.markRow(pane, gone)) return;
    this.unmark();
    gone();
  }

  // The tabs and sidebar rows wholly inside their scrolled or clipped box.
  _numbered() {
    const inside = (el, box) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.left >= box.left - 1 && r.right <= box.right + 1 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
    };
    const tabBox = this.tabs.getBoundingClientRect();
    const tabs = [...this.tabs.querySelectorAll('.tab')]
      .filter((el) => inside(el, tabBox))
      .map((el) => ({ el, id: el.dataset.window }));
    let rows = [];
    const side = this.sidebar.el;
    if (!side.hidden && !side.classList.contains('silent')) {
      const sideBox = side.getBoundingClientRect();
      rows = [...side.querySelectorAll('.sb-row[data-pane]')]
        .filter((el) => inside(el, sideBox))
        .map((el) => ({ el, pane: el.dataset.pane }));
    }
    return [tabs, rows];
  }
}
