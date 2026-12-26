// Demo session: stands in for the app's session.js. The app's one asks tmux
// for its tabs, panes and output; this one keeps them itself, from scene.js,
// and gives the app's own view (src/view.js) the same state. Sizes and boxes
// still come from the app's geometry.js and panel-layout.js, so everything is
// placed as the app places it.

import { fit } from '../src/geometry.js';
import { listDividers, moveDivider, layoutPanes } from '../src/layout.js';
import { panelLayout, sideShape, nextMode, toggleMode } from '../src/panel-layout.js';
import { PINNED_VIEWER } from '../src/panel-zoom.js';
import { joinedPairs, mergePairs } from '../src/pairs.js';
import { parseHeaderItems } from '../src/header-items.js';
import { parseStages } from '../src/stages.js';
import { fill } from '../src/words.js';
import { claudeScreen, shellScreen } from './screen.js';
import { Jobs } from './jobs.js';
import {
  PANES, TABS, TRAIL, SIDEBAR, TIPS, BAR, RUNNING, PROFILES, REPLY, SHELL_REPLY, NOTICES, HUB_STEPS, MERGE_PANE, MERGE_STEPS, DIFFS, EXPLANATIONS, DROP_FOLDER, FILES,
} from './scene.js';

// The sidebar's columns, by the rule its program follows: wide in a tab of at
// least WIDE_AT columns or with one pane, narrow otherwise.
const SIDE = '%side';
const WIDE = 40;
const NARROW = 30;
const WIDE_AT = 200;
const SPIN_MS = 140;
const ATTENTION_MS = 30000;
const ARMED_MS = 4000;
const STOPPING_MS = 900;
const VOICE_READY_MS = 1200;
const FLOAT = { left: 60, top: 8, width: 84, height: 16 };
// A session's part of the room it shares with its own shell.
const SESSION_SHARE = 0.6;
const HOME = '/home/demo';
// A tab's dot shows its most pressing session, last in this list.
const PRESSING = ['idle', 'working', 'question', 'permission'];
const STATUS_ICON = { permission: '\u{F0ECC}', question: '\u{F1738}', done: '\u{F05E0}' };
const SHELL_ICON = '\u{F018D}';
const PIE = 0xF0A9E;
const encoder = new TextEncoder();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class DemoSession {
  // strings: the app's own words. notice(name, notice): shows one of the
  // scene's NOTICES. still: whether the terminals' spinners stand still.
  constructor({ view, viewers, panelConfig, strings, createTerminal, notice, still }) {
    this.view = view;
    this.strings = strings;
    this.onNotice = notice;
    this.viewers = viewers;
    this.panelConfig = panelConfig;
    this.jobs = new Jobs({ explanations: EXPLANATIONS, diffs: DIFFS, onMerge: (merge) => this._merge(merge), onCard: (key) => this._card(key) });
    this.tabs = TABS.map((t) => ({ hub: '', ...t, panes: [...t.panes], active: t.panes[0], zoom: null, float: null }));
    this.current = this.tabs[0].id;
    this.createTerminal = createTerminal;
    this.panes = new Map();
    for (const [id, spec] of Object.entries(PANES)) this._add(id, spec);
    this.stages = new Map([...this.panes.values()].filter((p) => p.lifecycle).map((p) => [p.id, p.lifecycle]));
    this.running = SIDEBAR.running.map((r) => ({ ...r }));
    this.armed = null;
    this.float = { ...FLOAT };
    this.panel = null;
    this.seq = 0;
    // Panes were visited before the page opened, so the back arrow works at once.
    this.trail = [...TRAIL.map((pane) => ({ tab: this._tabOf(pane).id, pane })), { tab: this.current, pane: this.tabs[0].active }];
    this.step = TRAIL.length;
    this.tick = 0;
    this.fresh = true;
    // Ctrl+B was pressed: the next key is tmux's, not the pane's.
    this.prefix = false;
    if (!still) setInterval(() => this._spin(), SPIN_MS);
    setTimeout(() => {
      this.fresh = false;
      this._sidebar();
    }, ATTENTION_MS);
  }

  start() {
    this._changed();
  }

  _add(id, spec) {
    this.panes.set(id, {
      input: '', platform: '', ...structuredClone(spec), id,
      since: Date.now() - (spec.busyFor || 0) * 1000,
      items: spec.header ? parseHeaderItems(JSON.stringify(spec.header)).items : [],
      lifecycle: spec.stages ? parseStages(JSON.stringify(spec.stages)).stages : null,
      term: this.createTerminal(id, this._input(id)),
      plays: 0,
    });
  }

  // Where a feature's demo starts: tabs ({ tab: its panes }, in place of the
  // scene's), the tab or pane shown, a viewer beside that pane, the floating
  // shell open (float), the sidebar scrolled to its end (low), and the app's
  // cover (notice: 'restoring' or 'wslStopped').
  openAt({ tabs = {}, tab, pane, viewer, float, low, notice }) {
    for (const [id, panes] of Object.entries(tabs)) Object.assign(this._tab(id), { panes: [...panes], active: panes[0] });
    if (pane) this.clickPane(pane);
    else this.clickTab(tab);
    if (viewer) this.openViewer(pane, viewer);
    if (float) this.floatShell();
    this.low = low;
    this._scrollLow();
    if (notice === 'restoring') this.view.showWait(notice);
    else if (notice) this.view.showNotice(notice);
  }

  _scrollLow() {
    const { el } = this.view.sidebar;
    if (this.low) el.scrollTop = el.scrollHeight;
  }

  reconnect() {
    this.view.hideNotice();
  }

  // ---- places and sizes ------------------------------------------------------

  _tab(id = this.current) {
    return this.tabs.find((t) => t.id === id);
  }

  _tabOf(paneId) {
    const own = this._sessionOf(paneId);
    return this.tabs.find((t) => t.panes.includes(own) || t.float === own);
  }

  // The session whose own shell this pane is, or else the pane itself. A tab
  // lists only the session, so the shell goes wherever it goes.
  _sessionOf(paneId) {
    return (this.panes.get(paneId) || {}).session || paneId;
  }

  // The tabs that hold a pane, in the tab row's order.
  _shownTabs() {
    return this.tabs.filter((t) => t.panes.length);
  }

  _claude(ids) {
    return ids.filter((id) => this.panes.get(id).kind === 'claude');
  }

  // tmux's tree of a tab: the sidebar, then its panes.
  _tree(tab, cols, h, sidebarCols) {
    const x = sidebarCols + 1;
    const w = cols - x;
    const leaf = (id, box) => ({ kind: 'pane', id, x, y: 0, w, h, ...box });
    const [a, b] = tab.panes;
    let rest;
    if (!b) {
      rest = [leaf(a)];
    } else if (tab.panes.length > 2) {
      // Equal columns of two panes, one cell between two of them, the last one
      // to the edge; the first pane has a column to itself when the count is odd.
      const ids = [...tab.panes];
      const columns = Math.ceil(ids.length / 2);
      const each = Math.floor((w + 1) / columns);
      const half = Math.floor((h - 1) / 2);
      rest = Array.from({ length: columns }, (_, i) => {
        const box = { x: x + i * each, w: i < columns - 1 ? each - 1 : w - i * each };
        if (!i && ids.length % 2) return leaf(ids.shift(), box);
        const [top, bottom] = ids.splice(0, 2);
        return { kind: 'v', y: 0, h, ...box, children: [leaf(top, { ...box, h: half }), leaf(bottom, { ...box, y: half + 1, h: h - 1 - half })] };
      });
    } else if (tab.dir === 'h') {
      const first = Math.round(tab.split * (w - 1));
      rest = [leaf(a, { w: first }), leaf(b, { x: x + first + 1, w: w - 1 - first })];
    } else {
      const first = Math.round(tab.split * (h - 1));
      rest = [{ kind: 'v', x, y: 0, w, h, children: [leaf(a, { h: first }), leaf(b, { y: first + 1, h: h - 1 - first })] }];
    }
    return { kind: 'h', x: 0, y: 0, w: cols, h, children: [leaf(SIDE, { x: 0, w: sidebarCols }), ...rest] };
  }

  // The tree with each open shell in its session's cell, after it.
  _withShells(node) {
    if (node.kind === 'pane') return node;
    const children = node.children.flatMap((c) => {
      const { shell } = (c.kind === 'pane' && this.panes.get(c.id)) || {};
      if (!shell) return [this._withShells(c)];
      const [extent, place] = shell.way === 'h' ? ['w', 'x'] : ['h', 'y'];
      const room = c[extent] - 1;
      const first = Math.round(room * shell.share);
      const parts = [{ ...c, [extent]: first }, { ...c, id: shell.id, [place]: c[place] + first + 1, [extent]: room - first }];
      return shell.way === node.kind ? parts : [{ kind: shell.way, x: c.x, y: c.y, w: c.w, h: c.h, children: parts }];
    });
    return { ...node, children };
  }

  // The open shells and their sessions, as geometry.js takes them.
  _pairs() {
    return [...this.panes.values()].filter((p) => p.shell).map((p) => ({ session: p.id, shell: p.shell.id }));
  }

  // The sidebar's columns in a tab with several panes or with a panel, from
  // the whole pane area's width.
  _sideCols() {
    const pane = (id) => ({ kind: 'pane', id, x: 0, y: 0, w: 40, h: 40 });
    const tree = { kind: 'h', x: 0, y: 0, w: 122, h: 40, children: [pane(SIDE), { ...pane('a'), x: 41 }, { ...pane('b'), x: 82 }] };
    return fit({ tree, sidebars: [SIDE], labels: true, claude: [] }, this.view.measure()).cols >= WIDE_AT ? WIDE : NARROW;
  }

  // A hub tab keeps its report beside its orchestrator while side view fits;
  // on any other tab, or with another panel, there is none.
  _pin() {
    const tab = this._tab();
    const pinned = this.panel && this.panel.viewer === PINNED_VIEWER;
    if (pinned && this.panel.window === tab.id && this.panel.mode && !this.panel.lastFits) this.panel = null;
    if (!tab.page || (this.panel && this.panel.window === tab.id)) return;
    const places = panelLayout(this.view.measure(), this.panelConfig, { sidebarCols: this._sideCols(), floating: false, claude: true });
    if (places.side.fits) this.panel = this._newPanel(tab.panes[0], PINNED_VIEWER, JSON.stringify([`/${tab.page}`]), 'side');
  }

  _newPanel(pane, viewer, text, dock) {
    return { seq: ++this.seq, window: this.current, pane, viewer, text, dock, share: null, mode: null, lastFits: null };
  }

  // The current tab as geometry.js takes it. A panel or a zoom leaves one
  // pane beside the sidebar, a zoomed session with its shell.
  _layout() {
    const tab = this._tab();
    const m = this.view.measure();
    const panel = this.panel && this.panel.window === tab.id ? this.panel : null;
    const solo = panel ? panel.pane : tab.zoom;
    const claude = this._claude(tab.panes);
    const shape = (sidebarCols, cols, rows) => {
      const { tree } = solo ? sideShape({ pane: solo, sidebar: SIDE, sidebarCols, cols, rows }) : { tree: this._tree(tab, cols, rows, sidebarCols) };
      return {
        tree: panel ? tree : this._withShells(tree), sidebars: [SIDE], labels: true, pairs: this._pairs(),
        claude, zoomed: null, atSent: { x: true, y: true }, cols, rows,
      };
    };
    const sidebarCols = !panel && (solo || tab.panes.length === 1) ? WIDE : this._sideCols();
    let area = m;
    if (panel) {
      const places = panelLayout(m, this.panelConfig, { sidebarCols, floating: false, claude: claude.includes(solo), share: panel.share });
      Object.assign(panel, nextMode(panel, places[panel.dock].fits, panel.dock), { sidebarCols });
      if (panel.mode !== 'full') area = places[panel.mode].paneMeasure;
    }
    const { cols, rows } = fit(shape(sidebarCols, 120, 40), area);
    return { tab, solo, state: shape(sidebarCols, Math.max(cols, sidebarCols + 24), Math.max(rows, 8)) };
  }

  render() {
    if (!this.view.measure()) return;
    this._pin();
    const { tab, solo, state } = this._layout();
    const active = !solo || tab.active === tab.float || this._sessionOf(tab.active) === solo ? tab.active : solo;
    const placeholder = tab.panes.find((id) => this.panes.get(id).placeholder);
    this.view.render({
      windows: this._shownTabs().map((t, i) => ({
        id: t.id, index: i + 1, name: t.name, hub: t.hub, current: t === tab,
        panes: t.panes.filter((id) => !this.panes.get(id).placeholder).length + (t.float ? 1 : 0),
        status: PRESSING[Math.max(0, ...this._claude(t.panes).map((id) => PRESSING.indexOf(this._status(this.panes.get(id)))))],
      })),
      currentWindow: tab.id,
      panes: this._placed(tab, solo, state.tree, active),
      empty: placeholder ? { id: placeholder, hub: false } : null,
      sidebars: [{ id: SIDE, left: 0, top: 0, width: state.tree.children[0].w, height: state.tree.h }],
      // More than two panes share the room evenly (_tree), with nothing to drag.
      dividers: solo || tab.panes.length > 2 ? [] : listDividers(state.tree).filter((d) => d.path.length || d.index > 0),
      tab: state,
      activePane: this._sessionOf(active),
      history: { back: true, forward: true },
      floatShell: !tab.float ? 'none' : active === tab.float ? 'active' : 'open',
      slots: new Map(),
      floatPanes: tab.float ? [tab.float] : [],
      stages: this.stages,
      panel: this.panel && {
        ...this.panel, floating: false, claude: true, resizable: this.panel.mode === 'side' && !tab.page, parked: this.panel.window !== tab.id,
      },
    });
    if (active !== this.focused) {
      this.focused = active;
      this.view.focusPane(active);
    }
  }

  // Every pane as the view takes it, those on screen sized and drawn first.
  _placed(tab, solo, tree, activeId) {
    const boxes = new Map(layoutPanes(tree).map((l) => [l.id, l]));
    return [...this.panes.values()].map((p) => {
      const l = boxes.get(p.id);
      const floats = !!p.floating && tab.float === p.id && !tab.zoom;
      const visible = !!l || floats;
      // The top row holds the pane's label.
      if (l) p.box = { left: l.x, top: l.y || 1, width: l.w, height: l.y ? l.h : l.h - 1 };
      if (floats) p.box = this.float;
      if (visible) {
        p.term.resize(p.box.width, p.box.height);
        this._draw(p);
      }
      const claude = p.kind === 'claude';
      const active = visible && p.id === activeId;
      const colour = claude ? PROFILES[p.profile] : active ? '#dfe1e5' : 'colour245';
      return {
        id: p.id, windowId: (this._tabOf(p.id) || {}).id, ...(p.box || { left: 0, top: 0, width: 1, height: 1 }),
        active, floating: !!p.floating, grips: !!p.floating, z: 0, visible, term: p.term, slot: '',
        headerItems: p.items, stages: p.lifecycle, profile: p.profile || '', claude, placeholder: !!p.placeholder,
        shellButton: !claude || p.hub ? 'none' : p.shell ? 'open' : 'closed', isShell: !!p.session,
        label: p.placeholder ? '' : `#[bold]#[fg=${colour}]${p.platform || '\uF02E'}${active ? '' : '#[fg=colour245]'} ${p.name}`,
      };
    });
  }

  // ---- what the panes show ---------------------------------------------------

  _draw(p) {
    const { cols, rows } = p.term;
    const text = p.kind === 'claude' ? claudeScreen(p, cols, rows, this.tick) : shellScreen(p, cols, rows);
    if (text === p.drawn) return;
    p.drawn = text;
    p.term.write(encoder.encode(text));
  }

  _spin() {
    this.tick++;
    for (const id of this._tab().panes) {
      const p = this.panes.get(id);
      if (p.mode === 'working' && p.box) this._draw(p);
    }
  }

  // Plays scene.js's steps in a pane; a newer play in the same pane ends it.
  async _play(p, steps) {
    const run = ++p.plays;
    for (const s of steps) {
      if (s.wait) await sleep(s.wait);
      if (p.plays !== run) return;
      if (s.add) p.log.push(s.add);
      if (s.run) this.jobs[s.run]();
      if (s.open) this._open(s.open, s.tab);
      if (s.mode === 'working') Object.assign(p, { mode: s.mode, verb: s.verb || p.verb, since: Date.now(), fresh: false });
      // Done is news only in a pane you are not looking at.
      if (s.mode === 'idle') Object.assign(p, { mode: s.mode, step: null, ctx: p.ctx + 2, fresh: this.focused !== p.id });
      this._changed();
    }
  }

  // A new session in a tab, which does not take you there.
  _open(paneId, tabId) {
    const tab = this._tab(tabId);
    tab.panes.push(paneId);
    tab.active = tab.active || paneId;
    this.panes.get(paneId).since = Date.now();
  }

  _changed() {
    this._sidebar();
    this.render();
  }

  // ---- keys ------------------------------------------------------------------

  // What a pane's terminal calls with the user's keys, as the app's session
  // offers it.
  _input(id) {
    const to = (fn) => (value) => {
      const p = this.panes.get(id);
      if (!this._prefixed(value) && !p.placeholder) fn.call(this, p, value);
    };
    return {
      click: () => this.clickPane(id),
      key: to(this._key),
      text: to(this._text),
      paste: () => navigator.clipboard.readText().then((t) => to(this._text)(t.replace(/\s+/g, ' ')), () => {}),
      copy: (text) => this.copy(text),
      mouse() {},
      wheel() {},
    };
  }

  // Refused by the browser without a permission: nothing to tell.
  copy(text) {
    navigator.clipboard.writeText(text).catch(() => {});
  }

  // tmux's prefix, Ctrl+B, and the key after it: & asks whether to close the
  // tab, any other does nothing.
  _prefixed(value) {
    const second = this.prefix;
    this.prefix = !second && value === 'C-b';
    if (second && value === '&') this._askClose(this._tab());
    return second || this.prefix;
  }

  // Files dropped on a pane: their paths are typed into it, never sent.
  dropFiles(id, files) {
    this.clickPane(id);
    const paths = Array.from(files, (f) => DROP_FOLDER + f.name).map((path) => (path.includes(' ') ? `"${path}"` : path));
    this._text(this.panes.get(id), paths.join(' '));
  }

  _text(p, text) {
    if (p.mode === 'ask') {
      if (p.ask.options[Number(text) - 1]) this._answer(p, Number(text) - 1);
      return;
    }
    if (p.busy) return;
    p.input += text;
    this._draw(p);
  }

  _key(p, key) {
    if (p.mode === 'ask') this._askKey(p, key);
    else if (p.busy) {
      if (key === 'C-c') this._end(p);
    } else if (key === 'BSpace') p.input = [...p.input].slice(0, -1).join('');
    else if (key === 'C-u' || key === 'C-c') p.input = '';
    else if (key === 'Enter' && p.input.trim() && p.mode !== 'working') this._send(p);
    this._draw(p);
  }

  _askKey(p, key) {
    const n = p.ask.options.length;
    const at = p.ask.at || 0;
    if (key === 'Down') p.ask.at = (at + 1) % n;
    else if (key === 'Up') p.ask.at = (at + n - 1) % n;
    else if (key === 'Enter') this._answer(p, at);
    else if (key === 'Escape') this._answer(p, n - 1);
  }

  // A shell's running program stops.
  _end(p) {
    p.busy = false;
    p.lines.push({ text: '^C' });
  }

  _send(p) {
    const text = p.input.trim();
    p.input = '';
    if (p.kind === 'shell') {
      p.lines.push({ typed: text }, { text: SHELL_REPLY, grey: true });
      return;
    }
    p.log.push({ user: text });
    let steps = [{ mode: 'working', verb: 'Thinking' }, { wait: 1400 }, { add: { say: REPLY } }, { mode: 'idle' }];
    if (HUB_STEPS[p.id] && !this._tabOf(HUB_STEPS[p.id].pane)) steps = HUB_STEPS[p.id].steps;
    else if (p.id === MERGE_PANE && this.jobs.conflicted()) steps = MERGE_STEPS.resolve;
    else if (p.id === MERGE_PANE && this.jobs.accepted()) steps = MERGE_STEPS.commit;
    this._play(p, steps);
  }

  _answer(p, i) {
    const refused = p.ask.command && i === p.ask.options.length - 1;
    // Long enough to go to another session before it ends.
    const steps = [{ mode: 'working' }, { wait: refused ? 300 : p.tool ? 2600 : 3600 }];
    if (!p.ask.command) steps.unshift({ add: { user: p.ask.options[i].name } });
    if (p.tool && !refused) steps.push({ add: p.tool }, { wait: 700 });
    this._play(p, [...steps, { add: { say: p.answers[i] } }, { mode: 'idle' }]);
  }

  // ---- the sidebar -----------------------------------------------------------

  _status(p) {
    if (p.mode === 'ask') return p.ask.command ? 'permission' : 'question';
    if (p.mode === 'working') return 'working';
    return p.fresh ? 'done' : 'idle';
  }

  _row(p) {
    const status = this._status(p);
    return {
      pane: p.id, name: p.name, status, attention: p.mode === 'ask' && this.fresh, shell: false,
      logo: p.platform, tag: '', icon: STATUS_ICON[status] || '',
      ctx: { pie: String.fromCodePoint(PIE + Math.min(7, Math.floor(p.ctx / 12.5))), pct: p.ctx, level: p.ctx >= 80 ? 'bad' : p.ctx >= 60 ? 'warn' : 'ok' },
      model: p.model, effort: p.effort, cache: '', step: p.step || null, hub: !!p.hub,
    };
  }

  _sidebar() {
    const all = [...this.panes.values()].filter((p) => this._tabOf(p.id));
    const count = (id) => all.filter((p) => p.profile === id).length;
    this.view.bar({ ...BAR, running: [...RUNNING.others, ...Object.entries(RUNNING.sessions).map(([id, icon]) => icon(count(id)))] });
    this.view.sidebarView({
      cards: Object.keys(PROFILES).map((id) => ({
        id, colour: id, rows: all.filter((p) => p.profile === id).map((p) => this._row(p)), usage: SIDEBAR.usage[id],
      })),
      shells: all.filter((p) => p.kind === 'shell' && !p.placeholder && !p.session).map((p) => ({ pane: p.id, name: p.name, tag: '', icon: '' })),
      pills: this._pills(), alerts: SIDEBAR.alerts.map((a) => ({ ...a, icon: STATUS_ICON[a.status] })), links: SIDEBAR.links, shellLink: SHELL_ICON,
      running: this.running, stopAll: this.armed === 'all' ? 'armed' : '', hints: this._tips(),
    });
  }

  // The tips for the active pane and what is going on in it.
  _tips() {
    const tab = this._tab();
    const p = this.panes.get(tab.active);
    if (p.kind === 'shell') return tab === this._tabOf(MERGE_PANE) && this.panes.get(MERGE_PANE).items.some((i) => i.kind === 'merge') ? TIPS.merge : TIPS.shell;
    return p.cold && !p.plays ? TIPS.cold : TIPS.claude;
  }

  // A project's button shows while the project has no tab of its own and at
  // least two of its panes share a tab with something else.
  _pills() {
    const mixed = (id, own) => (this._tabOf(id) || { panes: [] }).panes.some((other) => !own.includes(other));
    return SIDEBAR.pills.filter((pill) => !this._tab(pill.tab).panes.length)
      .map(({ folder, title, colour, panes }) => ({ folder, title, colour, count: panes.filter((id) => mixed(id, panes)).length }))
      .filter((pill) => pill.count > 1);
  }

  // The button's click: the project's panes move to its own tab, which shows.
  _gather(folder) {
    const pill = SIDEBAR.pills.find((p) => p.folder === folder);
    const own = this._tab(pill.tab);
    for (const id of pill.panes) {
      const from = this._tabOf(id);
      from.panes = from.panes.filter((other) => other !== id);
      if (this._sessionOf(from.active) === id) from.active = from.panes[0];
      from.zoom = null;
      own.panes.push(id);
    }
    this.clickPane(own.panes[0]);
  }

  sidebarClick(action) {
    if (action.do === 'jump') this.clickPane(action.pane);
    else if (action.do === 'stop') this._stop(action.key);
    else if (action.do === 'gather') this._gather(action.folder);
    else this.notice('launch', { folder: action.folder || 'your home folder' });
  }

  // The first click asks, the second one stops, as in the app.
  _stop(key) {
    clearTimeout(this.armTimer);
    const sure = this.armed === key;
    this.armed = sure ? null : key;
    if (sure) this._stopNow(this.running.filter((r) => key === 'all' || r.key === key));
    else {
      this.armTimer = setTimeout(() => {
        this.armed = null;
        this._showArmed();
      }, ARMED_MS);
    }
    this._showArmed();
  }

  async _stopNow(items) {
    for (const r of items) r.now = 'stopping';
    await sleep(STOPPING_MS);
    this.running = this.running.filter((r) => !items.includes(r));
    for (const r of items) if (r.ends && this.panes.get(r.ends).busy) this._end(this.panes.get(r.ends));
    this._changed();
  }

  _showArmed() {
    for (const r of this.running) if (r.now !== 'stopping') r.now = r.key === this.armed ? 'armed' : '';
    this._sidebar();
  }

  // ---- tabs and panes --------------------------------------------------------

  _go(tabId, paneId) {
    const tab = this._tab(tabId);
    this.current = tabId;
    if (paneId && paneId !== tab.active) {
      tab.active = paneId;
      if (tab.zoom !== this._sessionOf(paneId)) tab.zoom = null;
    }
    // A panel closes with its pane or tab, not for a floating shell over it; a
    // hub's report stays loaded while you are away.
    const { panel } = this;
    if (panel && panel.viewer !== PINNED_VIEWER && (panel.window !== tabId || ![panel.pane, tab.float].includes(tab.active))) this.panel = null;
    this.panes.get(tab.active).fresh = false;
    this._changed();
  }

  _visit(tabId, paneId) {
    this._go(tabId, paneId);
    const here = this.trail[this.step];
    const pane = this._tab().active;
    if (here.tab === tabId && here.pane === pane) return;
    this.trail = [...this.trail.slice(0, this.step + 1), { tab: tabId, pane }];
    this.step++;
  }

  clickTab(id) {
    this._visit(id, null);
  }

  clickPane(id) {
    this._visit(this._tabOf(id).id, id);
  }

  history(back) {
    const step = this.step + (back ? -1 : 1);
    const to = this.trail[step];
    if (!to) return;
    this.step = step;
    this._go(to.tab, this._tabOf(to.pane) === this._tab(to.tab) ? to.pane : null);
  }

  dragDivider(windowId, divider, delta, done) {
    const tab = this._tab(windowId);
    if (!this.drag) this.drag = this._layout().state.tree;
    const tree = moveDivider(this.drag, divider, delta);
    const cells = new Map(layoutPanes(tree).map((l) => [l.id, l]));
    const joined = joinedPairs(tree, this._pairs());
    const share = (way, a, b) => (way === 'h' ? a.w / (a.w + b.w) : a.h / (a.h + b.h));
    for (const { session, shell, way } of joined) this.panes.get(session).shell.share = share(way, cells.get(session), cells.get(shell));
    const [a, b] = layoutPanes(mergePairs(tree, joined)).filter((l) => l.id !== SIDE);
    if (b) tab.split = share(tab.dir, a, b);
    if (done) this.drag = null;
    this.render();
  }

  // The empty panel's button: its placeholder becomes a plain shell.
  newShell(id) {
    this.panes.get(id).placeholder = false;
    this._changed();
  }

  // A session's own shell: opened beside it, or under it in a cell less than
  // twice as wide as tall, as the app does. An open one only gets the
  // keyboard. A panel in its place closes.
  openShell(id) {
    const p = this.panes.get(id);
    if (this.panel && this.panel.window === this.current) this.panel = null;
    if (!p.shell) {
      const { w, h } = layoutPanes(this._layout().state.tree).find((l) => l.id === id);
      const shell = `${id}00`;
      if (!this.panes.has(shell)) this._add(shell, { kind: 'shell', name: this.strings.shellTitle, prompt: p.folder.replace(HOME, '~') });
      Object.assign(this.panes.get(shell), { session: id, lines: [], input: '' });
      p.shell = { id: shell, way: w >= 2 * h ? 'h' : 'v', share: SESSION_SHARE };
    }
    this.clickPane(p.shell.id);
  }

  // Nothing ever runs in one here, so it closes without the app's question.
  closeShell(id) {
    const { session } = this.panes.get(id);
    const tab = this._tabOf(id);
    if (tab.active === id) tab.active = session;
    this.panes.get(session).shell = null;
    this.panes.get(id).session = null;
    this._changed();
  }

  // Closes a tab, unless it is the last one, and shows the one beside it.
  _closeTab(tab) {
    const shown = this._shownTabs();
    if (shown.length === 1) return;
    const i = shown.indexOf(tab);
    const next = shown[i - 1] || shown[i + 1];
    Object.assign(tab, { panes: [], active: null, zoom: null, float: null });
    if (this.panel && this.panel.window === tab.id) this.panel = null;
    this.trail = [...this.trail.filter((t) => t.tab !== tab.id), { tab: next.id, pane: next.active }];
    this.step = this.trail.length - 1;
    this._go(next.id, null);
  }

  // One floating shell, which comes to the tab that asks for it.
  floatShell() {
    const tab = this._tab();
    const id = [...this.panes.values()].find((p) => p.floating).id;
    if (tab.float !== id) {
      const old = this._tabOf(id);
      if (old) this._closeFloat(old);
      tab.float = id;
      // In a tab too narrow for it, beside a panel, it stays off the sidebar.
      const { tree, cols } = this._layout().state;
      const left = Math.max(tree.children[0].w + 3, Math.min(FLOAT.left, cols - FLOAT.width - 2));
      this.float = { ...FLOAT, left, width: Math.min(FLOAT.width, cols - left - 2) };
    }
    this.clickPane(id);
  }

  _closeFloat(tab) {
    if (tab.active === tab.float) tab.active = tab.panes[0];
    tab.float = null;
  }

  moveFloat(id, box) {
    this.float = { left: box.x + 1, top: box.y + 1, width: box.w - 2, height: box.h - 2 };
    this.render();
  }

  rightClick({ pane, tab: tabId, at }) {
    if (tabId) {
      const tab = this._tab(tabId);
      this._menu(tab.name, { tab: tabId }, { name: 'Rename', key: 'n', run: () => this._askName(tab) });
      return;
    }
    const tab = this._tabOf(pane);
    if (this.panel && this.panel.window === this.current && pane !== tab.float) return;
    this._menu(this.panes.get(pane).name, { point: at }, pane === tab.float
      ? { name: 'Close', key: 'X', run: () => this._closeFloat(tab) }
      : { name: tab.zoom ? 'Unzoom' : 'Zoom', key: 'z', greyed: tab.panes.length < 2, run: () => Object.assign(tab, { active: pane, zoom: tab.zoom ? null : this._sessionOf(pane) }) });
  }

  _menu(title, place, item) {
    const menu = this.view.openMenu({
      title, items: [item], place, closed() {},
      pick: () => {
        menu.close();
        item.run();
        this._changed();
      },
    });
  }

  // tmux's question for a tab's new name. The answer goes to that tab.
  _askName(tab) {
    const box = this.view.ask({
      kind: 'text', labelKey: 'rename-window', input: tab.name, pane: this.focused, changed() {}, cancel: () => box.close(),
      key: (name) => {
        if (name !== 'Enter' && name !== 'Escape') return false;
        if (name === 'Enter' && box.value.trim()) tab.name = box.value.trim();
        box.close();
        this._changed();
        return true;
      },
    });
  }

  // tmux's question before it closes a tab: y or Yes closes it, any other
  // answer leaves it.
  _askClose(tab) {
    const answer = (yes) => {
      box.close();
      if (yes) this._closeTab(tab);
    };
    const no = () => answer(false);
    const box = this.view.ask({
      kind: 'yesno', labelKey: 'kill-window', pane: this.focused, yes: () => answer(true), no, cancel: no, key: no, text: (t) => answer(t === 'y'), changed() {},
    });
  }

  // ---- the panel -------------------------------------------------------------

  async openViewer(pane, viewer, text = '') {
    const r = await this.viewers.load(viewer);
    if (!r.ok) return;
    this.clickPane(pane);
    this.panel = this._newPanel(pane, viewer, text, r.viewer.dock);
    this.render();
  }

  // ---- links and files -------------------------------------------------------

  // A link pressed in a pane: a file opens beside it, as in the app, but for a
  // middle press, which there opens the file's own program.
  pressLink(pane, url, button) {
    const path = url.replace('file://', '');
    if (FILES[path] && !button) this.openViewer(pane, 'file', path);
    else this.openLink(url);
  }

  // A link that leaves the app: says what it would open.
  openLink(url) {
    const name = url.startsWith('file:') ? 'file' : url.split('/').pop();
    this.notice(NOTICES[name] ? name : 'web');
  }

  // What the app's host answers about a file, and its text.
  linkInfo() {
    return Promise.resolve({ openLabel: fill(this.strings.linkOpenIn, { program: 'Obsidian' }) });
  }

  async fileText(path) {
    if (!FILES[path]) return { status: 'missing' };
    return { status: 'ok', text: await (await fetch(new URL(FILES[path], import.meta.url))).text() };
  }

  closePanel() {
    this.panel = null;
    this.render();
  }

  togglePanel() {
    Object.assign(this.panel, toggleMode(this.panel, this.panel.dock));
    this.render();
  }

  resizePanel(seq, share) {
    if (!this.panel || this.panel.seq !== seq) return;
    this.panel.share = share;
    this.render();
  }

  // A click on a card of the Work report: to the session on that ticket, or
  // the orchestrator is told to start it.
  _card(key) {
    const on = [...this.panes.values()].find((p) => p.lifecycle && p.lifecycle.ticket === key && this._tabOf(p.id));
    if (on) {
      this.clickPane(on.id);
      return;
    }
    const hub = this.panes.get(this._tab().panes[0]);
    if (hub.mode === 'working') return;
    const { lifecycle } = this.panes.get(HUB_STEPS[hub.id].pane);
    if (lifecycle.ticket !== key) {
      this.notice('card', { key });
      return;
    }
    hub.input = `/go ${key}`;
    this._key(hub, 'Enter');
  }

  // The header's ⑂ item follows the merge view: the files left to accept, and
  // gone with the merge.
  _merge({ left, over }) {
    const p = this.panes.get(MERGE_PANE);
    p.items = p.items.filter((i) => i.kind !== 'merge' || !over).map((i) => (i.kind === 'merge' ? { ...i, count: String(left) } : i));
    this.render();
  }

  // Voice mode on or off, as its button shows it. Nothing listens here.
  toggleVoice() {
    clearTimeout(this.voiceTimer);
    this.voice = !this.voice;
    this.view.mic(this.voice ? 'starting' : 'off');
    this.view.sidebar.voiceHints(this.voice ? this.strings.voiceHints : null);
    this._scrollLow();
    if (!this.voice) return;
    this.voiceTimer = setTimeout(() => this.view.mic('listening'), VOICE_READY_MS);
    this.notice('voice');
  }

  // Says what the app does where the demo can't, next to what was pressed.
  notice(name, values = {}) {
    this.onNotice(name, { ...NOTICES[name], text: fill(NOTICES[name].text, values) });
  }
}
