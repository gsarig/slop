// Sidebar view: the current tab's sidebar, drawn from the view its program
// sends (sidebar-link.js), in the column geometry.js gives it.
//
// From the top: a card per profile with its sessions and usage, the shells,
// the project pills, a growing spacer, the alerts of sessions with no pane,
// the quick links, and the card of running services and hints. Too tall, the
// column scrolls with the wheel. A quick link with worktree slots shows, while
// hovered, a card above it of its trees and their branches. Markup is the #sidebar-template in index.html
// (one inner template per piece), styles in app.css, words in strings.json;
// the view carries level and profile names, never colours, and its own
// glyphs. Text is only ever set with textContent.
//
// Each section, and each session block within a card, is rebuilt only when
// its own data changed, so a change elsewhere loses no click. The page keeps the hover (CSS), the scroll, the selected
// hint and the current row (from its own pane state, so it moves at once);
// the program keeps everything else, the two-click stop included.
//
// A session running a command that works in steps has a step line under its
// model line (its step, name, round and skill) and a bar of one segment per
// step; it dims while the session is not working.
//
// A session on a ticket whose status note has a lifecycle (stages.js) has a
// lifecycle line above the step line, drawn by lifecycle.js from the app's
// own pane state, not the program's view: lifecycles() gets every pane's
// lifecycle on each render. Rows are rebuilt only when the program's data for
// them changes, so every row's line is refilled whenever the lifecycles
// change or the local day has (the note's age counts working days), checked
// on each render and each view from the program. The line is static: no
// pulse, no dimming.
//
// What moves (a working row's ring, a background shell's dot, the pulse of a
// session that asks, the current step's segment) is stepped from a timer here, about 9 times a second,
// not by CSS: an endless CSS animation makes the page draw non-stop, which
// doubled the delay of typed characters. Between steps nothing is drawn. With
// Windows' "Animation effects" off they stand still.
//
// While voice mode is on, its spoken commands (voiceHints) stand in the hints'
// place, by name only; the program's hints come back when it is turned off.
//
// `onAction(action)` gets each click the program must run: { do: 'jump',
// pane }, { do: 'gather', folder }, { do: 'launch', folder } (null for the
// shell link) or { do: 'stop', key } ('all' for stop all).

import { fill } from './words.js';
import { localDay } from './stages.js';
import { splitSlot } from './border-label.js';

const COLOURS = new Set(['work', 'personal', 'deepseek', 'text']);

const colourClass = (name) => `c-${COLOURS.has(name) ? name : 'text'}`;

// A floating shell's glyph in SHELLS, in place of the program's: the same
// nf-md-arrange_bring_to_front as the tab row's floating-shell button
// (index.html), so the row reads as that pane.
const FLOAT_GLYPH = '\u{F003E}';

// The usual model; any other is marked .other-model so it stands out.
const USUAL_MODEL = /^opus\b/i;

const STEP_MS = 112;
const TURN_DEG = 45; // a ring turns once in 8 steps
const PULSE = { period: 1600, low: 0.2 };
const FADE = { period: 3000, low: 0.25 };
const SEGMENT_PULSE = { period: 2400, low: 0.45 }; // the current step's segment, 0.45 to 1 over 1.2 s each way
// The most segments a step bar draws: the total comes from the sidebar
// program unchecked, and one element per step of a huge total would hang
// the page.
const MAX_STEPS = 50;

// The opacity at time t of a swing from 1 down to `low` and back.
const swing = (t, { period, low }) => low + ((1 - low) * (1 + Math.cos((2 * Math.PI * t) / period))) / 2;

// What moves: a selector, and its style n steps in.
const MOVES = [
  ['.st-working .sb-dot', (s, n) => { s.transform = `rotate(${(n * TURN_DEG) % 360}deg)`; }],
  ['.st-idle.bgshell .sb-dot', (s, n) => { s.opacity = swing(n * STEP_MS, FADE); }],
  ['.hub.st-working .sb-dot', (s, n) => { s.opacity = swing(n * STEP_MS, FADE); }],
  // A row has .attention for its first 30 s, then is rebuilt without it.
  ['.attention .sb-dot, .attention .sb-icon', (s, n) => { s.opacity = swing(n * STEP_MS, PULSE); }],
  // A row that stops working is rebuilt (its status is part of its key), so
  // the pulse stops and the step line dims at once.
  ['.st-working .sb-step-bar .now', (s, n) => { s.opacity = swing(n * STEP_MS, SEGMENT_PULSE); }],
];

export class SidebarView {
  // lifecycle: the LifecycleView that draws a row's lifecycle line.
  constructor(doc, area, template, strings, lifecycle) {
    this.doc = doc;
    this.strings = strings;
    this.lifecycle = lifecycle;
    this.stagesByPane = new Map();
    this.lifeDay = null;
    this.pieces = {};
    for (const t of template.content.querySelectorAll('template[data-piece]')) this.pieces[t.dataset.piece] = t;
    this.el = template.content.querySelector('.sidebar').cloneNode(true);
    area.append(this.el);
    const part = (name) => this.el.querySelector(`.sb-${name}`);
    this.parts = {
      cards: part('cards'), shells: part('shells'), pills: part('pills'), alerts: part('alerts'),
      links: part('links'), running: part('running'), silent: part('silent'),
    };
    this.parts.silent.textContent = strings.sidebarSilent;
    this.onAction = () => {};
    this.cards = new Map(); // card id -> { el, title, rows, usage, rowEls: Map pane -> { el, key }, usageKey }
    this.keys = {};         // section -> the data it was last built from
    this.currentPane = null;
    this.floatIds = new Set();
    this.slotsByPane = new Map();
    this.hints = [];
    this.hintSel = 0;
    this.el.addEventListener('click', (e) => this._click(e));
    this.el.addEventListener('mouseover', (e) => this._tooltip(e));
    this.steps = 0;
    this.reducedMotion = doc.defaultView.matchMedia('(prefers-reduced-motion: reduce)');
    setInterval(() => this._step(), STEP_MS);
  }

  _step() {
    const each = (set) => {
      for (const [selector, move] of MOVES) for (const el of this.el.querySelectorAll(selector)) set(el.style, move);
    };
    if (!this.reducedMotion.matches) {
      this.steps++;
      each((s, move) => move(s, this.steps));
    } else if (this.steps) {
      // Just turned off: no mark is left half faded.
      this.steps = 0;
      each((s) => { s.transform = ''; s.opacity = ''; });
    }
  }

  // A session or shell row whose name is cut shows it whole as its tooltip,
  // measured on hover since the width can change at any time. A hovered quick
  // link's card is placed with its bottom on the top of the link's row, so the
  // mouse reaches it without crossing another link.
  _tooltip(e) {
    const item = e.target.closest('.sb-link-item');
    const card = item && item.querySelector('.sb-link-card');
    if (card) card.style.bottom = `${this.parts.links.clientHeight - item.offsetTop}px`;
    const row = e.target.closest('.sb-row');
    if (!row) return;
    const name = row.querySelector('.sb-name');
    row.title = name.scrollWidth > name.clientWidth ? name.textContent : '';
  }

  // The column's box in pixels, or null when the tab shows no sidebar.
  place(box) {
    if (!box) {
      this.hide();
      return;
    }
    const s = this.el.style;
    s.left = `${box.left}px`;
    s.top = `${box.top}px`;
    s.width = `${box.width}px`;
    s.height = `${box.height}px`;
    this.el.hidden = false;
  }

  hide() {
    this.el.hidden = true;
  }

  // A view from the program; the no-data line goes.
  show(view) {
    this.el.classList.remove('silent');
    this.parts.silent.hidden = true;
    this._cards(view.cards || []);
    this._section('shells', view.shells || [], (shells) => this._shells(shells));
    this._section('pills', view.pills || [], (pills) => this._pills(pills));
    this._section('alerts', view.alerts || [], (alerts) => this._alerts(alerts));
    this._section('links', [view.links || [], view.shellLink || ''], ([links, shellLink]) => this._links(links, shellLink));
    this._runningData = [view.running || [], view.stopAll || '', view.hints || []];
    this._showRunning();
    this.current(this.currentPane);
    this._lifeDayCheck();
  }

  // Voice mode's spoken commands (their names) in place of the program's
  // hints while voice is on; null gives the program's back.
  voiceHints(list) {
    this._voiceHints = list && list.length ? list.map((hint) => ({ hint })) : null;
    this._showRunning();
  }

  _showRunning() {
    const [running, stopAll, hints] = this._runningData || [[], '', []];
    this._section('running', [running, stopAll, this._voiceHints || hints],
      ([r, s, h]) => this._running(r, s, h));
  }

  // Every pane's lifecycle (a Map, the same one until one changes): each
  // row's line refilled when it changed or a new day began.
  lifecycles(byPane) {
    const map = byPane || new Map();
    if (map === this.stagesByPane && !this._newDay()) return;
    this.stagesByPane = map;
    this._refillLives();
  }

  _newDay() {
    return localDay(new Date()) !== this.lifeDay;
  }

  _lifeDayCheck() {
    if (this._newDay()) this._refillLives();
  }

  _refillLives() {
    const now = new Date();
    this.lifeDay = localDay(now);
    for (const row of this.el.querySelectorAll('.sb-row[data-pane]')) {
      const slot = row.querySelector('.sb-life');
      if (slot) this._fillLife(slot, row.dataset.pane, now);
    }
  }

  _fillLife(slot, paneId, now) {
    const stages = this.stagesByPane.get(paneId);
    slot.replaceChildren(...(stages && this.lifecycle ? [this.lifecycle.line(stages, now)] : []));
  }

  // No readable answer from the program: one line in the sidebar's place.
  silent() {
    this.el.classList.add('silent');
    this.parts.silent.hidden = false;
  }

  // The pane the app shows active: its row is the current one.
  current(paneId) {
    this.currentPane = paneId || null;
    for (const row of this.el.querySelectorAll('.sb-row')) row.classList.toggle('current', row.dataset.pane === this.currentPane);
  }

  // The panes that are floating shells (session.js), from the app's own pane
  // state like current(), since the program's view does not say.
  floating(ids) {
    this.floatIds = new Set(ids);
    for (const row of this.parts.shells.querySelectorAll('.shellrow')) this._shellLogo(row);
  }

  // Each slot pane's number (a Map of texts), from the app's own pane state
  // too: a row whose slot changed gets its name drawn again.
  slots(byPane) {
    const old = this.slotsByPane;
    this.slotsByPane = byPane;
    for (const row of this.el.querySelectorAll('.sb-row')) {
      const pane = row.dataset.pane;
      if (old.get(pane) === byPane.get(pane)) continue;
      const name = row.querySelector('.sb-name');
      this._fillName(name, name.textContent, pane);
    }
  }

  // A row's name, its worktree slot's number as a badge.
  _fillName(el, name, paneId) {
    const parts = splitSlot(name, this.slotsByPane.get(paneId));
    if (!parts) {
      el.textContent = name;
      return;
    }
    const badge = this.doc.createElement('span');
    badge.className = 'slot';
    badge.textContent = parts[1];
    el.replaceChildren(parts[0], badge, parts[2]);
  }

  _shellLogo(row) {
    const logo = row.querySelector('.sb-logo');
    logo.textContent = this.floatIds.has(row.dataset.pane) ? FLOAT_GLYPH : row.dataset.icon;
    logo.hidden = !logo.textContent;
  }

  // ---- pieces ------------------------------------------------------------

  _piece(name) {
    return this.pieces[name].content.firstElementChild.cloneNode(true);
  }

  _section(name, data, build) {
    const key = JSON.stringify(data);
    if (this.keys[name] === key) return;
    this.keys[name] = key;
    build(data);
  }

  _cards(cards) {
    const seen = new Set();
    const order = [];
    for (const c of cards) {
      seen.add(c.id);
      let card = this.cards.get(c.id);
      if (!card) {
        const el = this._piece('card');
        card = { el, title: el.querySelector('.sb-title'), rows: el.querySelector('.sb-rows'), usage: el.querySelector('.sb-usage'), rowEls: new Map(), usageKey: null, colour: null };
        this.cards.set(c.id, card);
      }
      if (card.colour !== c.colour) {
        card.el.classList.remove(colourClass(card.colour));
        card.colour = c.colour;
        card.el.classList.add(colourClass(c.colour));
      }
      card.title.textContent = c.id;
      this._rows(card, c.rows || [], c.id);
      const usageKey = JSON.stringify(c.usage || []);
      if (usageKey !== card.usageKey) {
        card.usageKey = usageKey;
        card.usage.replaceChildren(...(c.usage || []).map((u) => this._usage(u)));
        card.usage.hidden = !(c.usage || []).length;
      }
      order.push(card.el);
    }
    for (const [id, card] of this.cards) {
      if (seen.has(id)) continue;
      card.el.remove();
      this.cards.delete(id);
    }
    this._order(this.parts.cards, order);
  }

  // Each session block rebuilt only when its row changed; the blocks moved
  // only when their order changed.
  _rows(card, rows, profile) {
    const seen = new Set();
    const order = [];
    for (const r of rows) {
      seen.add(r.pane);
      const key = JSON.stringify(r);
      let entry = card.rowEls.get(r.pane);
      if (!entry || entry.key !== key) {
        const el = this._row(r, profile);
        if (entry) entry.el.replaceWith(el);
        entry = { el, key };
        card.rowEls.set(r.pane, entry);
      }
      order.push(entry.el);
    }
    for (const [pane, entry] of card.rowEls) {
      if (seen.has(pane)) continue;
      entry.el.remove();
      card.rowEls.delete(pane);
    }
    this._order(card.rows, order);
  }

  _order(parent, els) {
    const now = [...parent.children];
    if (now.length === els.length && now.every((el, i) => el === els[i])) return;
    parent.replaceChildren(...els);
  }

  // A hub's icon by its profile: a briefcase for work, a mug for any other.
  hubIcon(profile) {
    return this._piece(profile === 'work' ? 'hub-icon-work' : 'hub-icon-personal');
  }

  _row(r, profile) {
    const el = this._piece('row');
    const q = (s) => el.querySelector(s);
    el.dataset.act = 'jump';
    el.dataset.pane = r.pane;
    el.classList.add(`st-${r.status || 'idle'}`);
    el.classList.toggle('bgshell', !!r.shell && r.status !== 'working');
    el.classList.toggle('attention', !!r.attention);
    el.classList.toggle('current', r.pane === this.currentPane);
    // The hub tab's session: its hub's icon in the dot's place, its status dot
    // moved onto the icon's corner, so the status colours still apply to it.
    if (r.hub) {
      el.classList.add('hub');
      const icon = this.hubIcon(profile);
      const dot = q('.sb-dot');
      dot.replaceWith(icon);
      icon.append(dot);
    }
    this._text(q('.sb-logo'), r.logo);
    this._fillName(q('.sb-name'), r.name, r.pane);
    this._text(q('.sb-tag'), r.tag);
    this._text(q('.sb-icon'), r.icon);
    this._fillLife(q('.sb-life'), r.pane, new Date());
    this._stepLine(q('.sb-step'), r.step);
    const line2 = q('.sb-line2');
    if (!r.model && !r.ctx) {
      line2.remove();
      return el;
    }
    const ctx = q('.sb-ctx');
    if (r.ctx) {
      ctx.classList.add(`lvl-${r.ctx.level || 'ok'}`);
      q('.sb-pie').textContent = r.ctx.pie;
      q('.sb-pct').textContent = `${r.ctx.pct}%`;
    } else {
      ctx.remove();
    }
    q('.sb-model').classList.toggle('other-model', !!r.model && !USUAL_MODEL.test(r.model));
    this._text(q('.sb-model'), r.model);
    this._text(q('.sb-effort'), r.effort);
    this._text(q('.sb-cache'), r.cache);
    return el;
  }

  // The auto-run step under a row's model line, or nothing for a row without
  // one (also a view from a sidebar program that predates the field). The
  // title is the step's whole name, which shows over the row's own tooltip.
  _stepLine(el, step) {
    if (!step) {
      el.remove();
      return;
    }
    const q = (s) => el.querySelector(s);
    q('.sb-step-n').textContent = fill(this.strings.sidebarStepCount, { n: step.n, total: step.total });
    q('.sb-step-name').textContent = step.name;
    this._text(q('.sb-step-round'), step.round ? fill(this.strings.sidebarStepRound, { n: step.round }) : '');
    this._text(q('.sb-step-skill'), fill(this.strings.sidebarStepSkill, { skill: step.skill }));
    const bar = q('.sb-step-bar');
    for (let i = 1; i <= Math.min(step.total, MAX_STEPS); i++) {
      const seg = this.doc.createElement('i');
      if (i < step.n) seg.className = 'done';
      else if (i === step.n) seg.className = 'now';
      bar.append(seg);
    }
    el.title = step.name;
  }

  _usage(u) {
    if (u.kind === 'balance') {
      const el = this._piece('balance');
      el.querySelector('.sb-u-icon').textContent = u.icon;
      el.querySelector('.sb-amount').textContent = u.amount;
      const peak = el.querySelector('.sb-peak');
      if (u.peak) peak.classList.add(`pace-${u.peak}`);
      else peak.remove();
      this._text(el.querySelector('.sb-u-text'), u.text);
      return el;
    }
    const el = this._piece('usage');
    el.querySelector('.sb-u-icon').textContent = u.icon;
    if (u.level) el.classList.add(`heat-${u.level}`);
    el.querySelector('.sb-u-num').textContent = `${u.pct}%`;
    this._text(el.querySelector('.sb-u-stale'), u.stale ? this.strings.sidebarStale : '');
    el.querySelector('.sb-bar i').style.width = `${Math.max(0, Math.min(100, u.pct))}%`;
    const pie = el.querySelector('.sb-u-pie');
    if (u.kind === 'credit') {
      pie.remove();
      el.querySelector('.sb-u-text').textContent = u.amount || '';
    } else {
      this._text(pie, u.pie);
      if (u.pace) pie.classList.add(`pace-${u.pace}`);
      this._text(el.querySelector('.sb-u-text'), u.text);
    }
    return el;
  }

  _shells(shells) {
    const out = [];
    if (shells.length) {
      const title = this._piece('shells-title');
      title.textContent = this.strings.sidebarShells;
      out.push(title);
    }
    for (const s of shells) {
      const el = this._piece('row');
      el.classList.add('shellrow');
      el.dataset.act = 'jump';
      el.dataset.pane = s.pane;
      el.querySelector('.sb-dot').remove();
      el.dataset.icon = s.icon || '';
      this._shellLogo(el);
      this._fillName(el.querySelector('.sb-name'), s.name, s.pane);
      this._text(el.querySelector('.sb-tag'), s.tag);
      el.querySelector('.sb-icon').remove();
      el.querySelector('.sb-line2').remove();
      el.querySelector('.sb-life').remove();
      el.querySelector('.sb-step').remove();
      out.push(el);
    }
    this.parts.shells.replaceChildren(...out);
  }

  _pills(pills) {
    this.parts.pills.replaceChildren(...pills.map((p) => {
      const el = this._piece('pill');
      el.classList.add(colourClass(p.colour));
      el.dataset.act = 'gather';
      el.dataset.folder = p.folder;
      el.querySelector('.sb-pill-title').textContent = p.title;
      el.querySelector('.sb-count').textContent = String(p.count);
      return el;
    }));
  }

  _alerts(alerts) {
    this.parts.alerts.replaceChildren(...alerts.map((a) => {
      const el = this._piece('alert');
      el.classList.add(`st-${a.status}`);
      el.querySelector('.sb-a-icon').textContent = a.icon;
      el.querySelector('.sb-a-project').textContent = a.project;
      return el;
    }));
  }

  // Each quick link is a pill of its name. A link without slots shows its
  // branch as a tooltip; one with slots holds a card of its trees (main, then
  // each slot, with its branch), shown above it on hover (CSS) and placed by
  // _tooltip. A missing branch or free (a sidebar program that predates them)
  // counts as empty.
  _links(links, shellLink) {
    const out = [];
    for (const link of links) {
      const item = this._piece('link');
      item.classList.add(colourClass(link.colour));
      const name = item.querySelector('.sb-link');
      name.dataset.act = 'launch';
      name.dataset.folder = link.folder;
      name.textContent = link.title;
      const slots = link.slots || [];
      if (slots.length) item.append(this._linkCard(link, slots));
      else if (link.branch) name.title = this._branchText(link.branch);
      out.push(item);
    }
    if (shellLink) {
      const b = this._piece('shell-link');
      b.dataset.act = 'launch';
      b.dataset.shell = '1';
      b.querySelector('.icon').textContent = shellLink;
      b.querySelector('.sb-shell-word').textContent = this.strings.sidebarShell;
      out.push(b);
    }
    this.parts.links.replaceChildren(...out);
  }

  // A link's card: its title, then one row per tree, each a launch target
  // for that tree's folder, as the pill's name is for main's.
  _linkCard(link, slots) {
    const card = this._piece('link-card');
    card.querySelector('.sb-lc-title').textContent = link.title;
    const list = card.querySelector('.sb-lc-list');
    const row = (label, folder, branch, free) => {
      const el = this._piece('link-tree');
      el.dataset.act = 'launch';
      el.dataset.folder = folder;
      el.querySelector('.sb-lt-n').textContent = label;
      const b = el.querySelector('.sb-lt-branch');
      b.textContent = free ? this.strings.sidebarFree : this._branchText(branch);
      b.classList.toggle('free', free);
      // The branch is cut with an ellipsis when long: the tooltip shows it whole.
      el.title = b.textContent;
      list.append(el);
    };
    row(this.strings.sidebarMainTree, link.folder, link.branch, false);
    for (const slot of slots) row(this.strings.sidebarSlot.replace('{n}', slot.n), slot.folder, slot.branch, !!slot.free);
    return card;
  }

  // A branch as shown: "HEAD" (no branch checked out) reads as detached.
  _branchText(branch) {
    if (!branch) return '';
    return branch === 'HEAD' ? this.strings.sidebarDetached : branch;
  }

  // The running card: today's lines with their stop buttons, then stop all,
  // then the hints after a separator; titled "hints" when nothing runs.
  _running(running, stopAll, hints) {
    if (!running.length && !hints.length) {
      this.parts.running.replaceChildren();
      return;
    }
    const card = this._piece('card');
    card.classList.add('sb-runcard');
    card.querySelector('.sb-title').textContent = running.length ? this.strings.sidebarRunning : this.strings.sidebarHints;
    card.querySelector('.sb-usage').remove();
    const body = card.querySelector('.sb-rows');
    for (const r of running) {
      const el = this._piece('running-line');
      if (r.state === 'stale') el.classList.add('stale');
      this._text(el.querySelector('.sb-r-icon'), r.icon);
      el.querySelector('.sb-r-words').textContent = r.words;
      const end = el.querySelector('.sb-r-end');
      if (r.state) end.append(this._stopEnd(r));
      body.append(el);
    }
    const stoppable = running.filter((r) => r.state).length;
    if (stoppable) {
      const line = this._piece('running-line');
      line.classList.add('stopall');
      line.querySelector('.sb-r-icon').remove();
      line.querySelector('.sb-r-words').remove();
      const b = this._piece('stop');
      b.dataset.act = 'stop';
      b.dataset.key = 'all';
      if (stopAll === 'armed') {
        b.classList.add('armed');
        b.textContent = this.strings.sidebarStopAllArmed.replace('{n}', String(stoppable));
      } else {
        b.textContent = this.strings.sidebarStopAll;
      }
      line.querySelector('.sb-r-end').append(b);
      body.append(line);
    }
    if (hints.length) body.append(this._hints(hints, running.length > 0));
    this.parts.running.replaceChildren(card);
  }

  _stopEnd(r) {
    if (r.now === 'stopping' || r.now === 'failed') {
      const s = this.doc.createElement('span');
      s.className = `sb-r-state ${r.now}`;
      s.textContent = r.now === 'stopping' ? this.strings.sidebarStopping : this.strings.sidebarFailed;
      return s;
    }
    const b = this._piece('stop');
    b.dataset.act = 'stop';
    b.dataset.key = r.key;
    if (r.now === 'armed') {
      b.classList.add('armed');
      b.textContent = this.strings.sidebarStop;
    } else {
      b.textContent = this.strings.sidebarStopOne;
    }
    return b;
  }

  _hints(hints, separated) {
    const names = hints.map((h) => h.hint);
    if (JSON.stringify(names) !== JSON.stringify(this.hints)) {
      this.hints = names;
      this.hintSel = 0;
    }
    // Names with no explanation have nothing to pick.
    const sel = hints[0].explain ? Math.min(this.hintSel, hints.length - 1) : -1;
    const el = this._piece('hints');
    el.classList.toggle('separated', separated);
    const list = el.querySelector('.sb-hint-names');
    hints.forEach((h, i) => {
      if (i) {
        const sep = this.doc.createElement('span');
        sep.className = 'sb-hint-sep';
        sep.textContent = ' · ';
        list.append(sep);
      }
      const b = this._piece('hint');
      b.dataset.act = 'hint';
      b.dataset.index = String(i);
      b.disabled = sel < 0;
      b.textContent = h.hint;
      b.classList.toggle('selected', i === sel);
      list.append(b);
    });
    this._text(el.querySelector('.sb-hint-explain'), sel >= 0 && hints[sel].explain);
    this._hintData = hints;
    return el;
  }

  _text(el, value) {
    if (value) el.textContent = value;
    else el.remove();
  }

  // ---- clicks --------------------------------------------------------------

  _click(e) {
    const t = e.target.closest && e.target.closest('[data-act]');
    if (!t || !this.el.contains(t)) return;
    const d = t.dataset;
    switch (d.act) {
      case 'jump':
        this.onAction({ do: 'jump', pane: d.pane });
        break;
      case 'gather':
        this.onAction({ do: 'gather', folder: d.folder });
        break;
      case 'launch':
        this.onAction({ do: 'launch', folder: d.shell ? null : d.folder });
        break;
      case 'stop':
        this.onAction({ do: 'stop', key: d.key });
        break;
      case 'hint': {
        // The page's own: the explanation of the clicked hint, no message.
        this.hintSel = Number(d.index);
        const card = t.closest('.sb-hints');
        for (const b of card.querySelectorAll('.sb-hint')) b.classList.toggle('selected', b === t);
        card.querySelector('.sb-hint-explain').textContent = this._hintData[this.hintSel].explain;
        break;
      }
      default:
        break;
    }
  }
}
