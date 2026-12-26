// Pane terminal: one xterm.js per tmux pane, exactly the pane's size. It takes
// tmux's output and seeds, owns the selection, and turns the user's keys,
// text and mouse into calls on the session's `input` object. While the pane
// shows tmux's copy or view mode (copy-mode.js draws it here), it also shows
// the selection and search matches as decorations, the position badge or the
// one-line note for a screen the app does not draw, sends the wheel to tmux
// and holds redraws while the left button is down.
//
// Links: xterm.js finds OSC 8 links and, through its web-links addon, web
// addresses that are only printed text, and underlines the one under the
// pointer. Which press opens which link is link-press.js's rule; the link
// and the button that opened it go to `openLink`, which main.js points at
// the link router (link-route.js): a left click on a text file opens it in
// the panel, anything else goes to the host's checker as before.
// linkUnder() is the link under the pointer now, for a right press's menu.
//
// Only user input leaves a terminal. xterm.js also answers terminal queries
// (cursor position, device attributes, colours) through onData; tmux already
// answers those for its panes, so a second answer would arrive as typed
// garbage. onData and onBinary are therefore forwarded only while a gate is
// open: during the dispatch of a mouse or wheel event, and from
// compositionstart until the first onData after compositionend.

import { Terminal } from '../vendor/xterm.mjs';
import { WebglAddon } from '../vendor/addon-webgl.mjs';
import { Unicode11Addon } from '../vendor/addon-unicode11.mjs';
import { WebLinksAddon } from '../vendor/addon-web-links.mjs';
import { translateKey } from './keys.js';
import { linkPress, linkRelease } from './link-press.js';
import { rowsFromBuffer } from './cell-text.js';
import { fill } from './words.js';

// The mouse gate is shared: xterm.js reports a drag's motion and release from
// the document, even outside the terminal, so it opens in a capture-phase
// listener on window and closes at the end of the dispatch (bubble phase),
// with a zero-delay timer as a fallback when propagation was stopped. Mouse
// reports go to tmux only for the left button and the wheel.
let mouseGate = false;
let gateTimer = null;

function openGate(e) {
  if (e.type === 'wheel') mouseGate = true;
  else if (e.type === 'mousemove') mouseGate = (e.buttons & ~1) === 0;
  else mouseGate = e.button === 0;
  if (gateTimer) clearTimeout(gateTimer);
  gateTimer = setTimeout(closeGate, 0);
}

function closeGate() {
  mouseGate = false;
}

let gateInstalled = false;
function installGate() {
  if (gateInstalled) return;
  gateInstalled = true;
  for (const type of ['mousedown', 'mouseup', 'mousemove', 'wheel']) {
    window.addEventListener(type, openGate, { capture: true, passive: true });
    window.addEventListener(type, closeGate, { passive: true });
  }
}

const FOCUS_REPORTS = new Set(['\x1b[I', '\x1b[O']);
// The timing mode's echo count reads the screen's bottom rows (a busy Claude
// Code session's block of spinner, agents and input box fits in them) besides
// the cursor's row and the one above it.
const COUNTED_ROWS = 20;
const encoder = new TextEncoder();
// Wheel distance per notch: Chromium reports 100 pixels, or 3 lines.
const NOTCH_PIXELS = 100;
const NOTCH_LINES = 3;
// How many lost WebGL contexts the page loads again at once within
// WEBGL_RELOAD_WINDOW_MS, over all panes. With more panes on screen than
// Chromium has contexts (about 16 a page), each reload takes the oldest
// pane's context, which reloads 3 s later (the addon's wait) and takes the
// next, round and round for ever; a context is then lost long after its load,
// so its age cannot tell the loop from an ordinary loss. Past the limit a
// pane waits until it is next shown after being hidden, which ends the round.
// A round that ends by itself is never longer than the panes on screen.
const WEBGL_RELOAD_LIMIT = 16;
const WEBGL_RELOAD_WINDOW_MS = 60000;
// When the page's last reloads at once were made, oldest first.
const reloads = [];

// Whether one more reload at once fits the limit; a yes counts it.
function takeReload(now = performance.now()) {
  while (reloads.length && now - reloads[0] >= WEBGL_RELOAD_WINDOW_MS) reloads.shift();
  if (reloads.length >= WEBGL_RELOAD_LIMIT) return false;
  reloads.push(now);
  return true;
}

// Gives back the WebGL contexts of the canvases under el. xterm.js's WebGL
// addon only removes its canvas on dispose, and the context then lasts until
// garbage collection, still counting towards Chromium's limit.
function releaseContexts(el) {
  if (!el) return;
  for (const canvas of el.querySelectorAll('canvas')) {
    const gl = canvas.getContext('webgl2');
    const ext = gl && gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
  }
}

// The cell size of a terminal with the settings' font, from a probe
// terminal's .xterm-screen once the font has loaded. The probe draws with
// WebGL as the panes do; one that falls back to the DOM renderer measures a
// wider cell than the panes use, which is logged.
export async function measureCell(font, theme, log = () => {}) {
  try {
    await document.fonts.load(`${font.weight} ${font.size}px "${font.family}"`);
  } catch {
    // an unknown font falls back to monospace
  }
  await document.fonts.ready;
  const box = document.createElement('div');
  box.className = 'probe';
  document.body.append(box);
  const t = new Terminal({ ...terminalOptions(font, theme), cols: 10, rows: 10 });
  t.open(box);
  try {
    t.loadAddon(new WebglAddon());
  } catch (err) {
    log(`webgl unavailable for the cell probe, its cell may be wider than the panes': ${err.message}`);
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const r = box.querySelector('.xterm-screen').getBoundingClientRect();
  releaseContexts(box);
  t.dispose();
  box.remove();
  return { width: r.width / 10, height: r.height / 10 };
}

// `theme` is a checked theme (theme.js): its terminal colours, the scrollbar
// slider's included. The scrollbar's width is set in app.css from the theme's
// scrollbarWidth, not here: xterm.js 6 would take it from overviewRuler.width,
// which also turns on the overview ruler, a canvas redrawn on every refresh
// that cost about 15 ms of typing latency.
export function terminalOptions(font, theme) {
  return {
    cols: 80,
    rows: 24,
    fontFamily: `"${font.family}", monospace`,
    fontSize: font.size,
    fontWeight: font.weight,
    fontWeightBold: 'bold',
    lineHeight: font.lineHeight,
    letterSpacing: 0,
    scrollback: 2000,
    allowProposedApi: true,
    theme: theme.terminal,
    cursorBlink: false,
    cursorInactiveStyle: 'none',
    rightClickSelectsWord: false,
    // file:, vscode: and obsidian: links are found and underlined too. Links
    // never open through xterm.js's own activate (the default one would open
    // a browser window): the pane terminal opens them from its own press and
    // release, and adds hover and leave.
    linkHandler: { activate() {}, allowNonHttpProtocols: true },
  };
}

export class PaneTerminal {
  // strings: strings.json, for the badge and the note; theme.marks gives the
  // marks' colours (theme.js); openLink(url, button): a link was clicked,
  // with the button that pressed it (0 left, 1 middle).
  constructor(paneId, input, { font, theme, log, strings, openLink }) {
    installGate();
    this.paneId = paneId;
    this.input = input;
    this.log = log || (() => {});
    this.strings = strings || {};
    this.openLink = openLink || (() => {});
    // The link under the pointer ({ url, kind }, kind 'osc' or 'plain'), and
    // a link press waiting for its release ({ action, button, url, kind }).
    this._link = null;
    this._pressed = null;
    this.markColors = theme.marks;
    this.themes = { idle: theme.terminal, active: theme.terminalActive };
    this.active = false;
    this.mode = false;
    this._decorations = [];
    this._wheel = 0;
    this._buttonDown = false;
    this._held = null;
    this._timing = null;
    this._shown = null;
    this.element = document.createElement('div');
    this.element.className = 'pane';
    this.element.dataset.pane = paneId;
    const options = terminalOptions(font, theme);
    options.linkHandler = {
      ...options.linkHandler,
      hover: (e, url) => this._hover(url, 'osc'),
      leave: (e, url) => this._leave(url, 'osc'),
    };
    this.term = new Terminal(options);
    this.term.loadAddon(new Unicode11Addon());
    this.term.unicode.activeVersion = '11';
    // Printed web addresses: the addon's activate is a no-op, as for OSC 8
    // links. xterm.js asks the OSC 8 provider first, so that link wins where
    // both overlap.
    this.term.loadAddon(new WebLinksAddon(() => {}, {
      hover: (e, url) => this._hover(url, 'plain'),
      leave: (e, url) => this._leave(url, 'plain'),
    }));
    this.opened = false;
    this._disposed = false;
    // A lost WebGL context waiting to be loaded again (_loadWebgl), and
    // whether the pane has been hidden since, which lets the next open load it.
    this._webglLost = false;
    this._hiddenSinceLoss = false;
    this._composing = false;
    this._afterComposition = false;
    this._keyPassed = false;
    this._selectionDirty = false;

    this.term.attachCustomKeyEventHandler((e) => this._key(e));
    this.term.onData((d) => this._data(d, false));
    this.term.onBinary((d) => this._data(d, true));
    this.term.onSelectionChange(() => {
      this._selectionDirty = true;
    });
    this.element.addEventListener('mousedown', (e) => this._press(e), { capture: true });
    // A link press opens on its release, wherever the pointer went; the
    // release always goes on, so copy on select and held redraws still run.
    this._onLinkRelease = (e) => {
      const pressed = this._pressed;
      if (!pressed || e.button !== pressed.button) return;
      this._pressed = null;
      if (linkRelease({ pressed, button: e.button, link: this._link, selection: this.term.hasSelection() })) this.openLink(pressed.url, pressed.button);
    };
    window.addEventListener('mouseup', this._onLinkRelease, true);
    // Copy on select, as Windows Terminal's copyOnSelect: when the drag ends.
    // A redraw held during the drag runs then.
    this._onMouseUp = (e) => {
      if (e.button === 0 && this._buttonDown) {
        this._buttonDown = false;
        const held = this._held;
        this._held = null;
        if (held) held();
      }
      if (!this._selectionDirty) return;
      this._selectionDirty = false;
      if (this.term.hasSelection()) this.input.copy(this.term.getSelection());
    };
    window.addEventListener('mouseup', this._onMouseUp);
    // In a mode the wheel is tmux's, never xterm.js's own
    // scrollback or mouse report.
    this.term.attachCustomWheelEventHandler((e) => {
      if (!this.mode) return true;
      this._wheel += e.deltaMode === 1 ? (e.deltaY * NOTCH_PIXELS) / NOTCH_LINES : e.deltaY;
      const notches = Math.trunc(this._wheel / NOTCH_PIXELS);
      if (notches) {
        this._wheel -= notches * NOTCH_PIXELS;
        this.input.wheel(notches);
      }
      e.preventDefault();
      return false;
    });
    this.badge = document.createElement('div');
    this.badge.className = 'pane-badge';
    this.badge.hidden = true;
    this.note = document.createElement('div');
    this.note.className = 'pane-note';
    this.note.hidden = true;
    this.element.append(this.badge, this.note);
  }

  // ---- links -------------------------------------------------------------

  _hover(url, kind) {
    this._link = { url, kind };
  }

  // The link under the pointer ({ url, kind }), or null.
  linkUnder() {
    return this._link;
  }

  _leave(url, kind) {
    if (this._link && this._link.url === url && this._link.kind === kind) this._link = null;
  }

  // A left press selects the pane, as tmux's MouseDown1Pane does, and so
  // does a middle press on a link (Windows Terminal's middle click on a link
  // is a left click). A swallowed press never reaches xterm.js, so it does
  // not mark the left button down either: nothing would clear the mark, and
  // copy mode would hold its redraws until the next click.
  _press(e) {
    const link = this._link;
    if (e.button === 0 || (e.button === 1 && link)) this.input.click();
    const press = linkPress({
      button: e.button,
      shift: e.shiftKey,
      tracking: this.term.modes.mouseTrackingMode !== 'none',
      mode: this.mode,
      kind: link ? link.kind : null,
    });
    if (press.preventDefault) e.preventDefault();
    this._pressed = press.action === 'pass' ? null : { action: press.action, button: e.button, url: link.url, kind: link.kind };
    if (press.action === 'swallow') {
      e.stopPropagation();
      // What xterm.js does with a press it sees.
      this.focus();
      return;
    }
    if (e.button === 0) this._buttonDown = true;
  }

  // ---- tmux's copy and view mode (copy-mode.js) --------------------------

  setMode(on) {
    this.mode = !!on;
    this._wheel = 0;
    this.element.classList.toggle('mode', this.mode);
    if (!this.mode) this.marks([]);
  }

  // The shown rows as cell-text.js rows.
  cells() {
    return rowsFromBuffer(this.term.buffer.active, this.term.rows, this.term.cols);
  }

  // The bottom `count` shown rows (all of them by default) with each cell's
  // dim flag and colour, for voice mode's reader of Claude's screen
  // (claude-screen.js).
  screenRows(count = this.term.rows) {
    const rows = rowsFromBuffer(this.term.buffer.active, this.term.rows, this.term.cols, { attrs: true });
    return rows.slice(Math.max(0, rows.length - count));
  }

  // The cursor's cell on the shown rows and the row width, for voice mode to
  // tell how far the keys it sent moved Claude's caret.
  cursor() {
    const b = this.term.buffer.active;
    return { x: b.cursorX, y: b.cursorY, cols: this.term.cols };
  }

  // Selection and matches as decorations on the shown rows ({ y, x, width,
  // kind }), the previous ones removed in the same step.
  marks(list) {
    for (const d of this._decorations) d.dispose();
    this._decorations = [];
    const colors = this.markColors;
    if (!colors || !list.length) return;
    const b = this.term.buffer.active;
    const cursorLine = b.baseY + b.cursorY;
    for (const m of list) {
      const marker = this.term.registerMarker(b.viewportY + m.y - cursorLine);
      if (!marker) continue;
      const selection = m.kind === 'selection';
      const deco = this.term.registerDecoration({
        marker,
        x: m.x,
        width: m.width,
        backgroundColor: colors[selection ? 'selection' : m.kind],
        foregroundColor: selection ? undefined : colors.text,
      });
      this._decorations.push(marker);
      if (deco) this._decorations.push(deco);
    }
  }

  // position: copy-mode.js's positionOf, or null; note: the key of a screen
  // in strings.screens, or null.
  overlay({ position, note }) {
    const s = this.strings;
    if (position !== undefined) {
      this.badge.hidden = !position;
      if (position) {
        let text = fill(s.position, position);
        if (position.count) text += fill(position.partial ? s.resultsPartial : s.results, position);
        this.badge.textContent = text;
      }
    }
    if (note !== undefined) {
      this.note.hidden = !note;
      if (note) this.note.textContent = fill(s.undrawnOpen, { screen: (s.screens && s.screens[note]) || note });
    }
  }

  // Runs fn now, or when the left button comes up: a redraw during a drag
  // would move the text under the selection. Only the latest waits.
  whenFree(fn) {
    if (this._buttonDown) this._held = fn;
    else fn();
  }

  get cols() { return this.term.cols; }

  get rows() { return this.term.rows; }

  // xterm.js needs a visible element to open; the view calls this on every
  // render while the pane shows. Past the first, it only loads a lost WebGL
  // context again, once the pane has been hidden since the loss.
  open() {
    if (this.opened) {
      if (this._webglLost && this._hiddenSinceLoss) {
        this._webglLost = false;
        this.log(`webgl reloaded for ${this.paneId} as it is shown again`);
        this._loadWebgl();
      }
      return;
    }
    this.opened = true;
    this.term.open(this.element);
    this._forgetCellOnLeave();
    const ta = this.term.textarea;
    if (ta) {
      ta.addEventListener('compositionstart', () => {
        this._composing = true;
      });
      ta.addEventListener('compositionend', () => {
        this._composing = false;
        this._afterComposition = true;
        // xterm.js emits the composed text from a zero-delay timer; a
        // cancelled composition emits nothing, so the gate closes anyway.
        setTimeout(() => {
          this._afterComposition = false;
        }, 100);
      });
    }
    this._loadWebgl();
  }

  // xterm.js 6's linkifier drops its link when the pointer leaves the screen
  // but keeps the last cell it looked at, and looks for a link again only
  // when the pointer reaches a different cell. So after a menu opens and
  // closes over a link, the pointer back on that same cell finds no link: a
  // left click opens nothing and a right click opens tmux's menu, until the
  // pointer moves one cell. Forgetting the cell on leave makes the next move
  // look again. _lastBufferCell is xterm.js's own private field, read from
  // its Linkifier.ts; if a later xterm.js renames it this does nothing and
  // the old behaviour returns, so check it after an xterm.js upgrade.
  _forgetCellOnLeave() {
    const linkifier = this.term._core && this.term._core.linkifier;
    const screen = this.term.element && this.term.element.querySelector('.xterm-screen');
    if (!linkifier || !screen) return;
    screen.addEventListener('mouseleave', () => {
      linkifier._lastBufferCell = undefined;
    });
  }

  // Whether the view shows the pane, from each render; a hide after a lost
  // context lets the next open load it again.
  shown(visible) {
    if (!visible && this._webglLost) this._hiddenSinceLoss = true;
  }

  // Chromium drops the oldest WebGL context past about 16 per page; the
  // terminal then falls back to xterm.js's DOM renderer, whose cells are not
  // the size the panes were measured with. A pane on screen gets a new
  // context at once while the page's limit allows (takeReload); past it, and
  // for a pane off screen, the pane waits for the next open after a hide
  // (open, shown).
  _loadWebgl() {
    this._webglLost = false;
    this._hiddenSinceLoss = false;
    try {
      const gl = new WebglAddon();
      gl.onContextLoss(() => {
        if (this._disposed) return;
        this.log(`webgl context lost for ${this.paneId}, using the DOM renderer`);
        gl.dispose();
        const onScreen = !this.element.classList.contains('hidden');
        if (onScreen && takeReload()) {
          // After the addon's own handling of the loss has run.
          setTimeout(() => {
            if (this._disposed) return;
            this.log(`webgl reloaded for ${this.paneId}`);
            this._loadWebgl();
          }, 0);
          return;
        }
        if (onScreen) this.log(`webgl reload held back for ${this.paneId} until it is shown again: ${WEBGL_RELOAD_LIMIT} in the last minute`);
        this._webglLost = true;
        this._hiddenSinceLoss = !onScreen;
      });
      this.term.loadAddon(gl);
    } catch (err) {
      this.log(`webgl unavailable for ${this.paneId}: ${err.message}`);
    }
  }

  // `done` runs once xterm.js has parsed the bytes (its write callback), also
  // for a terminal never opened; the session counts unparsed bytes with it.
  // The pane is marked scrollable while it has scrollback, so app.css can keep
  // the scrollbar shown on the active pane: xterm.js gives a scrollbar with
  // nothing to scroll the same class as a hidden one, and forcing that one
  // visible would draw a full-height slider.
  write(bytes, done) {
    const timing = this._timing;
    const token = timing ? timing.written(this.paneId, bytes, this._shown) : null;
    this.term.write(bytes, () => {
      this.element.classList.toggle('scrollable', this.term.buffer.active.baseY > 0);
      if (token) timing.parsed(token);
      if (done) done();
    });
  }

  // ---- the timing mode (key-timing.js, wired by main.js only when on) ----

  // input(paneId): a key or text went to the session; written(paneId, bytes,
  // visible) -> token: a write is handed to xterm.js, visible being a
  // function the hook calls only while a key waits; parsed(token): xterm.js
  // parsed it (its write callback, run per write, in order); rendered(paneId):
  // the terminal drew a frame (inside the frame's animation callback).
  watchTiming(hooks) {
    this._timing = hooks;
    this._shown = () => !this.element.classList.contains('hidden');
    this.term.onRender(() => hooks.rendered(this.paneId));
  }

  // How often ch shows in the counted rows: the cursor's row, the row above
  // it and the bottom COUNTED_ROWS rows of the screen, each row once.
  countOnScreen(ch) {
    const b = this.term.buffer.active;
    const rows = this.term.rows;
    const ys = new Set([b.cursorY, b.cursorY - 1]);
    for (let y = Math.max(0, rows - COUNTED_ROWS); y < rows; y++) ys.add(y);
    let n = 0;
    for (const y of ys) {
      if (y < 0 || y >= rows) continue;
      const line = b.getLine(b.baseY + y);
      if (!line) continue;
      const s = line.translateToString(true);
      for (let i = s.indexOf(ch); i !== -1; i = s.indexOf(ch, i + 1)) n++;
    }
    return n;
  }

  resize(cols, rows) {
    if (cols > 0 && rows > 0 && (cols !== this.term.cols || rows !== this.term.rows)) this.term.resize(cols, rows);
  }

  setScrollback(n) {
    if (n > 0 && this.term.options.scrollback !== n) this.term.options.scrollback = n;
  }

  focus() {
    if (this.opened) this.term.focus();
  }

  // The active pane's terminal takes the active island's background, so its
  // text sits on the darker island; set only on a change, since a new theme
  // redraws the whole terminal.
  setActive(on) {
    if (on === this.active) return;
    this.active = on;
    this.term.options.theme = on ? this.themes.active : this.themes.idle;
  }

  dispose() {
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('mouseup', this._onLinkRelease, true);
    for (const d of this._decorations) d.dispose();
    this._disposed = true;
    releaseContexts(this.element);
    this.term.dispose();
    this.element.remove();
  }

  // Keys are taken here and never reach xterm.js's own encoder (return
  // false). preventDefault stops the browser acting on them (Tab would move
  // focus), except for dead keys and composition, which pass.
  _key(e) {
    if (e.type !== 'keydown') return this._keyPassed;
    const action = translateKey({
      key: e.key,
      code: e.code,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
      metaKey: e.metaKey,
      altGraph: e.getModifierState ? e.getModifierState('AltGraph') : false,
      isComposing: e.isComposing || e.keyCode === 229,
    }, { hasSelection: this.term.hasSelection() });
    if (action.action === 'pass') {
      this._keyPassed = true;
      return true;
    }
    this._keyPassed = false;
    e.preventDefault();
    switch (action.action) {
      case 'key':
        this._userInput();
        this.input.key(action.key);
        break;
      case 'text':
        this._userInput();
        this.input.text(action.text);
        break;
      case 'copy':
        this.input.copy(this.term.getSelection());
        this.term.clearSelection();
        this._selectionDirty = false;
        break;
      case 'paste':
        this._userInput();
        this.input.paste();
        break;
      default:
        break;
    }
    return false;
  }

  // Input sent to tmux clears the selection and returns to the bottom, as in
  // Windows Terminal; xterm.js does both only for input it sends itself.
  _userInput() {
    if (this._timing) this._timing.input(this.paneId);
    this.term.clearSelection();
    this._selectionDirty = false;
    this.term.scrollToBottom();
  }

  _data(d, binary) {
    if (this._composing || this._afterComposition) {
      this._afterComposition = false;
      if (!binary && d) {
        this._userInput();
        this.input.text(d);
      }
      return;
    }
    if (!mouseGate || FOCUS_REPORTS.has(d)) return;
    const bytes = binary ? Uint8Array.from(d, (c) => c.charCodeAt(0) & 0xff) : encoder.encode(d);
    this.input.mouse(bytes);
  }
}
