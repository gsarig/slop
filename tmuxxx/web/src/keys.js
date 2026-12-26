// Key press to tmux key name, literal text or app action.
//
// Each key becomes the name tmux would decode from what Windows Terminal sends
// for it today (extended keys off), so it can go through tmux's key tables
// with `send-keys -K`. Ctrl and Alt combinations take the letter from the
// key's position (`code`), so Ctrl+C interrupts on the Greek layout too, and
// Ctrl+Shift+letter is Ctrl+letter, as tmux receives it from Windows Terminal.
// Ctrl with a digit or punctuation key (CTRL_KEYS) sends what Windows
// Terminal was measured to deliver to a pane for that key position, and
// nothing for the keys Windows Terminal keeps for itself. Ctrl+0, Ctrl+-,
// Ctrl+= and Ctrl+Shift+= never get here: they zoom the window (zoom.js).
//
// The event is a plain object with the KeyboardEvent fields used here plus
// `altGraph` (getModifierState('AltGraph')).

const NAMED = {
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'BSpace',
  Escape: 'Escape',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PPage',
  PageDown: 'NPage',
  Insert: 'IC',
  Delete: 'DC',
};
for (let n = 1; n <= 12; n++) NAMED[`F${n}`] = `F${n}`;

const PASS = { action: 'pass', preventDefault: false };
const COPY = { action: 'copy', preventDefault: true };
const PASTE = { action: 'paste', preventDefault: true };
const key = (k) => ({ action: 'key', key: k, preventDefault: true });
const text = (t) => ({ action: 'text', text: t, preventDefault: true });
// A key Windows Terminal keeps (it opens a tab, Settings or a Windows box, or
// does nothing): the app sends nothing either, and the browser does nothing.
const KEPT = { action: 'none', preventDefault: true };

// Ctrl (no Alt, no AltGr) with a digit or punctuation key, by `code`, with
// `S-` in front for Shift: what reaches the pane, as a tmux key name or as
// literal text, so the pane gets the same bytes as from Windows Terminal
// through tmux. Measured key by key in Windows Terminal
// (test/fixtures/wt-ctrl-keys.json); keys.test.js checks this table against
// the recording and session.test.js checks the bytes in a pane. The printable
// answers (Ctrl+1 gives "1", Ctrl+; gives ";") are what Windows Terminal
// sends, not a slip. Applied by position, so it holds on the Greek layout,
// where Semicolon is a dead key.
export const CTRL_KEYS = Object.freeze({
  Digit1: text('1'),
  Digit2: key('C-Space'),
  Digit3: key('Escape'),
  Digit4: key('C-\\'),
  Digit5: key('C-]'),
  Digit6: key('C-^'),
  Digit7: key('C-_'),
  Digit8: key('BSpace'),
  Digit9: text('9'),
  Backquote: key('C-Space'),
  BracketLeft: key('Escape'),
  BracketRight: key('C-]'),
  Backslash: key('C-\\'),
  Semicolon: text(';'),
  Quote: text("'"),
  Comma: KEPT,
  Period: text('.'),
  Slash: key('C-_'),
  IntlBackslash: KEPT,
  'S-Digit0': KEPT,
  'S-Digit1': KEPT,
  'S-Digit2': KEPT,
  'S-Digit3': KEPT,
  'S-Digit4': KEPT,
  'S-Digit5': KEPT,
  'S-Digit6': KEPT,
  'S-Digit7': KEPT,
  'S-Digit8': key('BSpace'),
  'S-Digit9': text('9'),
  'S-Backquote': key('C-^'),
  'S-Minus': key('C-_'),
  'S-BracketLeft': key('Escape'),
  'S-BracketRight': key('C-]'),
  'S-Backslash': key('C-\\'),
  'S-Semicolon': text(':'),
  'S-Quote': text('"'),
  'S-Comma': KEPT,
  'S-Period': KEPT,
  'S-Slash': key('BSpace'),
  'S-IntlBackslash': KEPT,
});

function prefix(ctrl, alt, shift) {
  return (ctrl ? 'C-' : '') + (alt ? 'M-' : '') + (shift ? 'S-' : '');
}

// One printable character (a code point, which may be two UTF-16 units).
function printable(k) {
  return typeof k === 'string' && [...k].length === 1 && k.codePointAt(0) >= 0x20 && k !== '\x7f';
}

export function translateKey(e, { hasSelection = false } = {}) {
  const k = e.key;
  if (e.isComposing || k === 'Process') return PASS;
  if (e.metaKey) return PASS;
  // By position, ahead of the dead-key exit: Ctrl+; on the Greek layout
  // arrives as a dead key and would otherwise send nothing.
  if (e.ctrlKey && !e.altKey && !e.altGraph) {
    const entry = CTRL_KEYS[(e.shiftKey ? 'S-' : '') + e.code];
    if (entry) return entry;
  }
  if (k === 'Dead' || k === 'Unidentified' || !k) return PASS;

  const ctrl = e.ctrlKey && !e.altGraph;
  const alt = e.altKey && !e.altGraph;
  const shift = e.shiftKey;

  // App keys, as Windows Terminal binds them.
  if (ctrl && !alt && e.code === 'KeyC' && hasSelection) return COPY;
  if (ctrl && !alt && !shift && k === 'Insert' && hasSelection) return COPY;
  if (ctrl && !alt && e.code === 'KeyV') return PASTE;
  if (shift && !ctrl && !alt && k === 'Insert') return PASTE;

  if (k in NAMED) {
    const name = NAMED[k];
    if (name === 'Enter') return key(prefix(ctrl, alt, shift) + 'Enter');
    if (name === 'Tab') return shift && !ctrl && !alt ? key('BTab') : key(prefix(ctrl, alt, shift) + 'Tab');
    if (name === 'BSpace') {
      // Ctrl+Backspace sends ^H, which tmux decodes as C-h.
      if (ctrl) return key(prefix(true, alt, false) + 'h');
      return key(prefix(false, alt, shift) + 'BSpace');
    }
    return key(prefix(ctrl, alt, shift) + name);
  }

  if (!printable(k)) return PASS; // lone modifiers, media keys and the like

  if (e.altGraph) return text(k);

  if (ctrl || alt) {
    const letter = /^Key([A-Z])$/.exec(e.code || '');
    if (letter) {
      const l = letter[1].toLowerCase();
      // A control character has no case, so Shift only shows with Alt alone.
      if (ctrl) return key(prefix(true, alt, false) + l);
      return key('M-' + (shift ? l.toUpperCase() : l));
    }
    if (ctrl && e.code === 'Space') return key(prefix(true, alt, false) + 'Space');
    if (ctrl) return key(prefix(true, alt, false) + k);
    return key('M-' + k);
  }

  return text(k);
}

// A typed character by its tmux key name.
export const keyName = (ch) => (ch === ' ' ? 'Space' : ch);

// A DOM key event as a tmux key name, for the menu and the question box:
// named keys as translateKey names them, a typed character as itself (Space
// by its name). `action` is translateKey's answer.
export function keyEventName(e, hasSelection = false) {
  const a = translateKey({
    key: e.key,
    code: e.code,
    ctrlKey: e.ctrlKey,
    altKey: e.altKey,
    shiftKey: e.shiftKey,
    metaKey: e.metaKey,
    altGraph: e.getModifierState ? e.getModifierState('AltGraph') : false,
    isComposing: e.isComposing || e.keyCode === 229,
  }, { hasSelection });
  if (a.action === 'key') return { action: a, name: a.key };
  if (a.action === 'text') return { action: a, name: keyName(a.text) };
  return { action: a, name: null };
}
