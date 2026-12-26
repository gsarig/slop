// Link press: which mouse press on a link in a pane the page keeps for
// itself, and which release opens the link, as Windows Terminal with tmux's
// mouse bindings behaves. No DOM: pane-terminal.js asks on each press and
// release.
//
// kind is the link under the pointer: 'osc' for an OSC 8 hyperlink (what
// Claude Code prints), 'plain' for a web address that is only printed text,
// null for none. tracking: the pane's program asked for mouse reports. mode:
// the pane shows tmux's copy or view mode, where tmux's copy-mode table takes
// the clicks and no link opens.
//
// Actions:
//   swallow  the press and its release never reach xterm.js or the program,
//            so a program tracking the mouse (Claude Code) does not select the
//            word; a release on the same link opens it.
//   watch    the press goes on to xterm.js, so a drag still selects; a release
//            on the same link with nothing selected opens it.
//   pass     the press goes on as if no link were there.
// A middle press is always default-prevented, so Chromium never starts its
// autoscroll.

const LEFT = 0;
const MIDDLE = 1;

export function linkPress({ button, shift, tracking, mode, kind }) {
  const preventDefault = button === MIDDLE;
  const pass = { action: 'pass', preventDefault };
  if (button !== LEFT && button !== MIDDLE) return pass;
  // Shift is a forced selection in xterm.js, as Shift+drag is in Windows
  // Terminal, so a path can still be selected and copied.
  if (shift || mode || !kind) return pass;
  if (kind === 'osc') return tracking ? { action: 'swallow', preventDefault: true } : { action: 'watch', preventDefault };
  // A printed web address opens only on a middle click (Windows Terminal's
  // middle click is a Ctrl+click there); a left click is the program's.
  if (kind === 'plain' && button === MIDDLE) return { action: 'swallow', preventDefault: true };
  return pass;
}

// pressed: { action, button, url, kind } kept from the press; link: the link
// under the pointer at the release ({ url, kind } or null); selection: the
// terminal has a selection.
// A selection blocks only a watched left press: a left press clears the old
// selection in xterm.js, so a selection at its release is a drag from the
// link. A middle press neither clears nor starts one, so a selection still
// highlighted from earlier says nothing about this press.
export function linkRelease({ pressed, button, link, selection }) {
  if (!pressed || !link || button !== pressed.button) return false;
  if (link.url !== pressed.url || link.kind !== pressed.kind) return false;
  if (pressed.action === 'swallow') return true;
  return pressed.action === 'watch' && !(pressed.button === LEFT && selection);
}
