// Theme: checks a theme file (web/themes/<name>.json) and turns it into what
// the page applies: CSS custom properties for the chrome, the terminal's
// colours (--term-<name>) and the scrollbar's width (--scrollbar-width),
// xterm.js's theme
// for the terminals, the 16 terminal colours in tmux's order for border
// labels, and the title bar's colours for the host. Pure, so it runs under
// Node tests; main.js loads the file and hands the results on.
//
// A bad file throws { field, message }, which the page shows as a theme error.

export const DEFAULT_THEME = 'theme-1';

// Every chrome key a theme must set. titleBar and titleText are optional and
// default to bg and text. work, personal and deepseek are the sidebar's
// profile colours (Kimi's card shares DeepSeek's); bad and alert its two reds:
// bad for a nearly full context and the cache mark, alert for usage past 90%,
// a permission prompt, a stale service and an armed stop. islandActive and
// ringActive are the active pane's background and ring. The tab row's running
// icons and the pane header's items are drawn in tones, each a key here:
// barIcon for a plain glyph, claude for the Claude mark, count for a count's
// badge, sanity and obsidian for the Studio and note items; work, personal
// and alert serve them too. radius, gap, panePad and paneHeader are px
// lengths: the islands' corners, the space between and around them, the
// space around a pane's text and the height of its header.
export const REQUIRED_CHROME = [
  'bg', 'island', 'islandActive', 'ringActive', 'line', 'text', 'muted', 'dim',
  'accent', 'ok', 'warn', 'info', 'bad', 'alert',
  'work', 'personal', 'deepseek',
  'barIcon', 'claude', 'count', 'sanity', 'obsidian',
  'raise', 'chip', 'track',
  'tabActive', 'tabActiveText', 'tabRing',
  'backdrop', 'shadow',
  'radius', 'gap', 'panePad', 'paneHeader',
  'fontUi', 'fontSizeUi', 'fontSizeHeader', 'fontSizeSmall',
];

// xterm.js's names for the 16 terminal colours, in tmux's order (colour0 to
// colour15, black to brightwhite).
export const PALETTE_KEYS = [
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite',
];

// The host parses bg, text, titleBar and titleText as #rrggbb for the title
// bar and window background; copy mode's marks are xterm.js decorations,
// which take only #rrggbb, in tabRing (selection), warn (matches) and accent
// (the current match), with bg as their text. islandActive is also the active
// terminal's background, opaque like the island it replaces.
const HEX_KEYS = ['bg', 'text', 'titleBar', 'titleText', 'warn', 'accent', 'tabRing', 'islandActive'];
// geometry.js does arithmetic with gap, panePad and paneHeader, so lengths
// are plain px.
const PX_KEYS = ['radius', 'gap', 'panePad', 'paneHeader'];
const HEX = /^#[0-9a-fA-F]{6}$/;
const PX = /^\d+(\.\d+)?px$/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (field, message) => {
  throw { field, message };
};

// tabActiveText -> --tab-active-text
export function cssName(key) {
  return '--' + key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
}

export function checkTheme(json) {
  if (!isObject(json)) fail('(file)', 'must be a JSON object');
  const chrome = json.chrome;
  if (!isObject(chrome)) fail('chrome', 'must be an object');
  for (const key of REQUIRED_CHROME) {
    if (!(key in chrome)) fail(`chrome.${key}`, 'required');
  }
  for (const [key, value] of Object.entries(chrome)) {
    if (typeof value !== 'string' || !value.trim()) fail(`chrome.${key}`, 'must be a non-empty string');
  }
  for (const key of HEX_KEYS) {
    if (key in chrome && !HEX.test(chrome[key])) fail(`chrome.${key}`, 'must be a colour as #rrggbb');
  }
  for (const key of PX_KEYS) {
    if (!PX.test(chrome[key])) fail(`chrome.${key}`, 'must be a length in px, such as 4px');
  }
  if (!isObject(json.terminal)) fail('terminal', 'must be an object');
  if (!Number.isInteger(json.scrollbarWidth) || json.scrollbarWidth <= 0) fail('scrollbarWidth', 'must be a positive whole number');

  const vars = {};
  for (const [key, value] of Object.entries(chrome)) vars[cssName(key)] = value;
  vars['--scrollbar-width'] = `${json.scrollbarWidth}px`;
  // The terminal's colours too, as --term-<name> (--term-bright-red), for
  // page parts that colour code the way the panes do.
  for (const [key, value] of Object.entries(json.terminal)) {
    if (typeof value === 'string') vars[`--term-${cssName(key).slice(2)}`] = value;
  }
  return {
    vars,
    terminal: { ...json.terminal },
    // The active pane's terminal: the same colours on the active island.
    terminalActive: { ...json.terminal, background: chrome.islandActive, cursorAccent: chrome.islandActive },
    palette: PALETTE_KEYS.map((k) => (typeof json.terminal[k] === 'string' ? json.terminal[k] : null)),
    scrollbarWidth: json.scrollbarWidth,
    gap: parseFloat(chrome.gap),
    panePad: parseFloat(chrome.panePad),
    paneHeader: parseFloat(chrome.paneHeader),
    marks: {
      selection: chrome.tabRing.toLowerCase(),
      match: chrome.warn.toLowerCase(),
      current: chrome.accent.toLowerCase(),
      text: chrome.bg.toLowerCase(),
    },
    titleBar: {
      caption: (chrome.titleBar || chrome.bg).toLowerCase(),
      text: (chrome.titleText || chrome.text).toLowerCase(),
      bg: chrome.bg.toLowerCase(),
    },
  };
}
