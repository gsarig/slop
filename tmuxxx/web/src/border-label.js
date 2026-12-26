// Border label: turns a pane's expanded pane-border-format (what tmux draws in
// its border row, with its #[...] style blocks still in it) into text pieces
// for the pane's header: { text, fg, bold, icon }. Pure, so it runs under
// Node tests.
//
// Only what a label can change is read: fg=<colour>, fg=default, bold,
// nobold, none and default; other attributes (bg, italics and the like) are
// ignored. Colours become #rrggbb, or null for the header's own text colour.
// Nerd Font icons are Private Use Area characters; each becomes its own piece
// with icon true, which the header draws in the terminal font.

const NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
const CUBE = [0, 95, 135, 175, 215, 255];

const hex2 = (n) => n.toString(16).padStart(2, '0');
const rgb = (r, g, b) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

function isIcon(cp) {
  return (cp >= 0xe000 && cp <= 0xf8ff) || (cp >= 0xf0000 && cp <= 0x10fffd);
}

// tmux's colour names and numbers (colour_fromstring), with 0 to 15 taken
// from the theme's terminal colours. Anything else is no colour.
export function tmuxColour(s, palette) {
  const c = s.toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  const pal = (i) => (palette && typeof palette[i] === 'string' ? palette[i].toLowerCase() : null);
  const m = /^colou?r(\d{1,3})$/.exec(c);
  if (m) {
    const n = Number(m[1]);
    if (n < 16) return pal(n);
    if (n < 232) {
      const i = n - 16;
      return rgb(CUBE[Math.floor(i / 36)], CUBE[Math.floor(i / 6) % 6], CUBE[i % 6]);
    }
    if (n < 256) {
      const v = 8 + 10 * (n - 232);
      return rgb(v, v, v);
    }
    return null;
  }
  const name = NAMES.indexOf(c);
  if (name !== -1) return pal(name);
  if (c.startsWith('bright') && NAMES.includes(c.slice(6))) return pal(8 + NAMES.indexOf(c.slice(6)));
  const ansi = /^9([0-7])$/.exec(c);
  if (ansi) return pal(8 + Number(ansi[1]));
  return null;
}

export function parseBorderLabel(s, palette) {
  const runs = [];
  let fg = null;
  let bold = false;
  const add = (text, icon) => {
    const last = runs[runs.length - 1];
    if (!icon && last && !last.icon && last.fg === fg && last.bold === bold) last.text += text;
    else runs.push({ text, fg, bold, icon });
  };
  const text = (chunk) => {
    let plain = '';
    for (const ch of chunk) {
      if (isIcon(ch.codePointAt(0))) {
        if (plain) add(plain, false);
        plain = '';
        add(ch, true);
      } else {
        plain += ch;
      }
    }
    if (plain) add(plain, false);
  };

  // A run of # is drawn as tmux's format_draw draws it: n of them show as
  // ceil(n/2), since labels double a # the way a format value must (a "#1"
  // arrives as "##1"). Before a [ the pairs show as one # each and an odd
  // one left over opens a style block, so "##[" is a literal "#[".
  let i = 0;
  let chunk = '';
  const str = s || '';
  while (i < str.length) {
    if (str[i] !== '#' || i + 1 === str.length) {
      chunk += str[i];
      i += 1;
      continue;
    }
    if (str[i + 1] !== '[') {
      let n = 1;
      while (str[i + n] === '#') n += 1;
      if (str[i + n] !== '[') {
        chunk += '#'.repeat(Math.ceil(n / 2));
        i += n;
        continue;
      }
      chunk += '#'.repeat(Math.floor(n / 2));
      if (n % 2 === 0) {
        chunk += '[';
        i += n + 1;
        continue;
      }
      i += n - 1;
    }
    const close = str.indexOf(']', i + 2);
    if (close === -1) {
      chunk += str.slice(i);
      break;
    }
    text(chunk);
    chunk = '';
    for (const attr of str.slice(i + 2, close).split(/[,\s]+/)) {
      const a = attr.toLowerCase();
      if (a === 'default') {
        fg = null;
        bold = false;
      } else if (a === 'none' || a === 'noattr') {
        bold = false;
      } else if (a === 'bold') {
        bold = true;
      } else if (a === 'nobold') {
        bold = false;
      } else if (a.startsWith('fg=')) {
        fg = a === 'fg=default' ? null : tmuxColour(attr.slice(3), palette);
      }
    }
    i = close + 1;
  }
  text(chunk);

  // Trim the label as a whole: leading spaces off the first pieces, trailing
  // off the last, dropping pieces left empty.
  while (runs.length && !runs[0].icon) {
    runs[0].text = runs[0].text.replace(/^ +/, '');
    if (runs[0].text) break;
    runs.shift();
  }
  while (runs.length && !runs[runs.length - 1].icon) {
    const last = runs[runs.length - 1];
    last.text = last.text.replace(/ +$/, '');
    if (last.text) break;
    runs.pop();
  }
  return runs;
}

// The glyphs tmux.conf's pane-border-format puts first in a label: a
// WordPress or Sanity session's platform, else the default for every pane.
// A worktree's glyph is not among them and stays a glyph.
const WORDPRESS = '\u{F05B4}';
const SANITY = '';
const DEFAULT = '';
// Profiles with a logo of their own; any other Claude session gets Claude's.
const PROFILE_LOGOS = new Set(['deepseek', 'kimi']);

// The runs with tmux's glyphs swapped for the header's pictures (web/icons,
// named by svg): the platform's logo, and for the default glyph the
// session's logo by its profile, or a terminal prompt for a pane that is not
// a Claude session. The same array when nothing is swapped.
export function labelIcons(runs, { claude = false, profile = '' } = {}) {
  const pick = (text) => {
    if (text === WORDPRESS) return 'wordpress';
    if (text === SANITY) return 'sanity';
    if (text !== DEFAULT) return null;
    if (!claude) return 'terminal';
    return PROFILE_LOGOS.has(profile) ? profile : 'claude';
  };
  let swapped = false;
  const out = runs.map((r) => {
    const svg = r.icon ? pick(r.text) : null;
    if (!svg) return r;
    swapped = true;
    return { ...r, svg };
  });
  return swapped ? out : runs;
}

// A title split at its worktree slot, [before, '#N', after], or null when it
// names none. slot is N as text, '' for a pane outside a slot. The project's
// name leads a title, so its slot is the first #number there; when that is
// not N, the title leaves the slot out and the number is something else's.
export function splitSlot(text, slot) {
  const m = slot ? /#(\d+)/.exec(text) : null;
  if (!m || m[1] !== slot) return null;
  return [text.slice(0, m.index), m[0], text.slice(m.index + m[0].length)];
}

// The runs with the slot's number as a run of its own, marked slot: true,
// which the header draws as a badge. The same array when there is none.
export function labelSlot(runs, slot) {
  const at = runs.findIndex((r) => !r.icon && /#\d/.test(r.text));
  const parts = at === -1 ? null : splitSlot(runs[at].text, slot);
  if (!parts) return runs;
  const [before, badge, after] = parts;
  const run = runs[at];
  const cut = [{ ...run, text: before }, { ...run, text: badge, slot: true }, { ...run, text: after }];
  return [...runs.slice(0, at), ...cut.filter((r) => r.text), ...runs.slice(at + 1)];
}

// The label's text with its style blocks removed, as the log shows it.
export function labelText(runs) {
  return runs.map((r) => r.text).join('');
}
