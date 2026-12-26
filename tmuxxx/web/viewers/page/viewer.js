// The page viewer: a self-contained HTML page that a program in WSL builds,
// shown in a locked-down frame and kept current. Only the pin opens it
// (session.js: a tab whose @tmuxxx_page names the program), never a request
// or a header item, so the panel hides its ✕ while it is mounted.
//
// The request's text is the program's argv as a JSON array of strings, the
// first an absolute path. Every job runs through the panel as one small bash
// script that exports TMUX_PANE as the mounted pane and execs the argv with
// one more word: `refresh`, which prints {"page": "<abs path>", "stamp":
// "<hash>"}, or `click <key>`, which prints {"ok": true} or {"refused":
// "<line>"}. The program decides everything; this viewer only frames the
// page and passes clicks on.
//
// The last answer per program is kept in module state: a mount with one shows
// that page at once, and its refresh reloads it only when the stamp differs. A
// mount with none shows a spinner until its first refresh answers or fails.
//
// Refresh runs at mount, every INTERVAL_MS and on ↻, one at a time. While the
// panel is parked (its tab not current, the viewer kept: pause()) no refresh
// runs, so no WSL job starts for a page nobody sees; resume() starts the
// interval again and runs one at once, unless one started before the park is
// still running: that one's answer, at most one job old, stands in for it. The
// frame's src is set once, from the first answer; a new stamp reloads it
// through contentWindow.location.replace, which works across origins and adds
// no history entry. The stamp goes in the query and the last scroll in the
// fragment (file-address.js page), so the page lands where it was. A failed
// refresh shows in the subtitle and keeps the page.
//
// The frame carries sandbox="allow-scripts" (and the host's answer its own
// sandbox policy), so the page has an opaque origin and its only way out is
// postMessage. A message counts only when its source is this frame, and only
// in one of three shapes: { tmuxxx: 1, click: KEY }, { tmuxxx: 1, scroll: Y } or
// { tmuxxx: 1, copy: TEXT }, which goes to the clipboard and runs no program.
// The last scroll is kept per page path in module state, so a remount (after
// the panel closed: another tab's panel took over, a reconnect) passes it on.
//
// A press in the frame moves the keyboard into it, where the app's key
// listeners never see a key: the parent window's blur, and on the next tick
// the frame as the active element, hands the keyboard back.

import { fill } from '../../src/words.js';
import { readPageArgv } from '../../src/panel-zoom.js';

export const INTERVAL_MS = 30000;
export const REFUSED_MS = 5000;
const CLICK_KEY = /^[A-Za-z0-9._:-]{1,64}$/;
const MAX_SCROLL = 10000000;
const MAX_COPY = 2000;
// Never copied: with a line break or a control character, pasting the text
// into a shell or a prompt could press Enter or send a key.
const UNSAFE_COPY = /[\p{Cc}\u2028\u2029]/u;
// $1 is the pane, the rest the argv and its command.
const JOB = 'export TMUX_PANE="$1"; shift; exec "$@"';
const REFRESH_TIMEOUT_MS = 30000;
const CLICK_TIMEOUT_MS = 30000;

// The last scroll per page path, for as long as the app's page lives.
const scrolls = new Map();
// The last refresh answer per program (its argv as JSON), as long.
const answers = new Map();

let words = null;
// The words, once per page; a failure is tried again on the next mount.
function loadWords() {
  if (!words) {
    words = fetch(new URL('./words.json', import.meta.url))
      .then((r) => {
        if (!r.ok) throw new Error(`words.json: ${r.status}`);
        return r.json();
      })
      .catch((err) => {
        words = null;
        throw err;
      });
  }
  return words;
}

export const DEFAULT_DEPS = {
  words: loadWords,
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (id) => clearInterval(id),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
};

const message = (err) => String((err && err.message) || err);

// The argv from the request's text, or null (panel-zoom.js's reader, which
// the pin checked the tab's option with).
export const readArgv = readPageArgv;

// A message from the page: { click }, { scroll } or { copy }, or null for
// anything else (a bad key, scroll value or text included).
export function readMessage(data) {
  if (!data || typeof data !== 'object' || data.tmuxxx !== 1) return null;
  if ('click' in data) return typeof data.click === 'string' && CLICK_KEY.test(data.click) ? { click: data.click } : null;
  if ('scroll' in data) {
    const y = data.scroll;
    return Number.isInteger(y) && y >= 0 && y <= MAX_SCROLL ? { scroll: y } : null;
  }
  if ('copy' in data) {
    const text = data.copy;
    return typeof text === 'string' && text && text.length <= MAX_COPY && !UNSAFE_COPY.test(text) ? { copy: text } : null;
  }
  return null;
}

// A refresh answer: { page, stamp }, or null.
export function readRefresh(out) {
  let r;
  try {
    r = JSON.parse(String(out).trim());
  } catch {
    return null;
  }
  if (!r || typeof r.page !== 'string' || !r.page.startsWith('/') || typeof r.stamp !== 'string' || !r.stamp) return null;
  return { page: r.page, stamp: r.stamp };
}

export class PageViewer {
  constructor(body, request, panel, deps = DEFAULT_DEPS) {
    this.body = body;
    this.panel = panel;
    this.deps = deps;
    this.doc = body.ownerDocument;
    this.win = this.doc.defaultView;
    this.pane = request.pane;
    this.argv = readArgv(request.text);
    this.program = JSON.stringify(this.argv);
    this.words = null;
    this.disposed = false;
    this.running = false;
    // Parked (pause), and whether _start got as far as the frame and the timer.
    this.paused = false;
    this.live = false;
    // The keys whose click job is still running: a second click on one (a
    // double click) starts no second job, since the program's click need not
    // be safe to repeat.
    this.clicking = new Set();
    // The shown page: { page, stamp }, from an earlier mount's answer or once
    // the first refresh answered.
    this.shown = null;
    this.spinner = null;
    // The subtitle when no refusal is showing, and the refusal's timer.
    this.base = '';
    this.flashTimer = null;
    this.blurTimer = null;
    this.timer = null;
    this.frame = this.doc.createElement('iframe');
    this.frame.className = 'pv-frame';
    this.frame.setAttribute('sandbox', 'allow-scripts');
    this.frame.setAttribute('referrerpolicy', 'no-referrer');
    this._onMessage = (e) => this._message(e);
    this._onBlur = () => this._blur();
    this.ready = this._start();
  }

  async _start() {
    try {
      this.words = await this.deps.words();
    } catch {
      this.words = {};
    }
    if (this.disposed) return;
    if (!this.argv) {
      const p = this.doc.createElement('div');
      p.className = 'pv-message';
      p.textContent = this._say('badArgv', {});
      this.body.replaceChildren(p);
      return;
    }
    this.body.replaceChildren(this.frame);
    const last = answers.get(this.program);
    if (last) this._show(last);
    else this._spin();
    this.win.addEventListener('message', this._onMessage);
    this.win.addEventListener('blur', this._onBlur);
    this.live = true;
    if (this.paused) return;
    this._startTimer();
    await this.refresh();
  }

  _startTimer() {
    if (this.timer) this.deps.clearInterval(this.timer);
    this.timer = this.deps.setInterval(() => this.refresh(), INTERVAL_MS);
  }

  // The panel is parked: no refresh until resume().
  pause() {
    if (this.paused || this.disposed) return;
    this.paused = true;
    if (this.timer) this.deps.clearInterval(this.timer);
    this.timer = null;
  }

  // The panel is shown again: one refresh now (none when the one started before
  // the park is still running; its answer stands in), then the interval.
  resume() {
    if (!this.paused || this.disposed) return;
    this.paused = false;
    if (!this.live) return;
    this._startTimer();
    this.refresh();
  }

  _say(key, values) {
    return fill((this.words && this.words[key]) || key, values);
  }

  _job(word, extra, timeoutMs) {
    return this.panel.run({ interpreter: 'bash', script: JOB, args: [this.pane, ...this.argv, word, ...extra], timeoutMs });
  }

  // Runs refresh, unless one is still running or the panel is parked; reloads
  // on a new stamp.
  async refresh() {
    if (this.disposed || !this.argv || this.running || this.paused) return;
    this.running = true;
    let answer = null;
    let failure = null;
    try {
      const r = await this._job('refresh', [], REFRESH_TIMEOUT_MS);
      if (r.code !== 0) failure = (r.out.trim() || r.err.trim() || `exit ${r.code}`).split('\n')[0];
      else if (!(answer = readRefresh(r.out))) failure = this._say('badAnswer', {});
    } catch (err) {
      failure = message(err);
    }
    this.running = false;
    if (this.disposed) return;
    this._stopSpin();
    if (failure) {
      this._subtitle(this._say('refreshFailed', { reason: failure }));
      return;
    }
    this._subtitle('');
    answers.set(this.program, answer);
    if (this.shown && this.shown.page === answer.page && this.shown.stamp === answer.stamp) return;
    this._show(answer);
  }

  _show(answer) {
    const url = this.panel.files.page(answer.page, answer.stamp, scrolls.get(answer.page) || 0);
    if (!this.shown) this.frame.src = url;
    else this.frame.contentWindow.location.replace(url);
    this.shown = answer;
  }

  _spin() {
    this.spinner = this.doc.createElement('div');
    this.spinner.className = 'pv-spinner';
    this.body.append(this.spinner);
  }

  // Removed, not hidden: an endless animation slows typing.
  _stopSpin() {
    if (this.spinner) this.spinner.remove();
    this.spinner = null;
  }

  // The base subtitle, shown unless a refusal is showing.
  _subtitle(text) {
    this.base = text;
    if (!this.flashTimer) this.panel.setSubtitle(text);
  }

  // A line for REFUSED_MS, then the base subtitle again.
  _flash(text) {
    if (this.flashTimer) this.deps.clearTimeout(this.flashTimer);
    this.panel.setSubtitle(text);
    this.flashTimer = this.deps.setTimeout(() => {
      this.flashTimer = null;
      if (!this.disposed) this.panel.setSubtitle(this.base);
    }, REFUSED_MS);
  }

  _message(e) {
    if (this.disposed || e.source !== this.frame.contentWindow) return;
    const m = readMessage(e.data);
    if (!m) return;
    if ('scroll' in m) {
      if (this.shown) scrolls.set(this.shown.page, m.scroll);
      return;
    }
    if ('copy' in m) {
      this.panel.copy(m.copy);
      return;
    }
    if (this.clicking.has(m.click)) return;
    this._click(m.click);
  }

  async _click(key) {
    let line = null;
    this.clicking.add(key);
    try {
      const r = await this._job('click', [key], CLICK_TIMEOUT_MS);
      let answer = null;
      try {
        answer = JSON.parse(r.out.trim());
      } catch {
        answer = null;
      }
      if (answer && typeof answer.refused === 'string') line = answer.refused;
      else if (r.code !== 0) line = this._say('clickFailed', { reason: (r.err.trim() || `exit ${r.code}`).split('\n')[0] });
      else if (!answer || answer.ok !== true) line = this._say('clickFailed', { reason: this._say('badClickAnswer', {}) });
    } catch (err) {
      line = this._say('clickFailed', { reason: message(err) });
    } finally {
      this.clicking.delete(key);
    }
    if (line && !this.disposed) this._flash(line);
  }

  _blur() {
    if (this.blurTimer) this.deps.clearTimeout(this.blurTimer);
    this.blurTimer = this.deps.setTimeout(() => {
      this.blurTimer = null;
      if (!this.disposed && this.doc.activeElement === this.frame) this.panel.releaseKeyboard();
    }, 0);
  }

  dispose() {
    this.disposed = true;
    this._stopSpin();
    if (this.timer) this.deps.clearInterval(this.timer);
    for (const t of [this.flashTimer, this.blurTimer]) if (t) this.deps.clearTimeout(t);
    this.timer = null;
    this.flashTimer = null;
    this.blurTimer = null;
    this.win.removeEventListener('message', this._onMessage);
    this.win.removeEventListener('blur', this._onBlur);
  }
}

export default {
  title: 'page',
  css: true,
  mount(body, request, panel) {
    const v = new PageViewer(body, request, panel);
    return {
      dispose: () => v.dispose(),
      refresh: () => { v.refresh(); },
      pause: () => v.pause(),
      resume: () => v.resume(),
    };
  },
};
