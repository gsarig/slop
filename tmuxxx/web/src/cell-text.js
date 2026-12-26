// Cell text: the word, the line and the link under the pointer, worked out
// from a terminal's cells by tmux's own rules, since tmux fills mouse_word,
// mouse_line and mouse_hyperlink only from a real mouse event, which the app
// never sends for a right-click.
//
// rows: [{ cells: [{ chars, width }], wrapped }], where width 0 marks the
// second half of a wide character (tmux's padding), chars '' an empty cell,
// and wrapped that the row runs on into the next one (GRID_LINE_WRAPPED, the
// opposite end from xterm.js's isWrapped).
//
// Pure: no DOM, no tmux.

const SPACE = { chars: ' ', width: 1 };

function cellAt(rows, x, y) {
  const row = rows[y];
  const c = row && row.cells[x];
  if (!c) return SPACE;
  return c.chars === '' && c.width !== 0 ? SPACE : c;
}

const isPadding = (c) => c.width === 0;

// grid_line_length: the row without its trailing spaces.
function lineLength(rows, y) {
  const row = rows[y];
  let px = row ? row.cells.length : 0;
  while (px > 0) {
    const c = cellAt(rows, px - 1, y);
    if (isPadding(c) || c.chars !== ' ') break;
    px--;
  }
  return px;
}

// format_is_word_separator: a space, or a character of word-separators.
function isSeparator(separators, c) {
  if (c.chars === ' ') return true;
  return !!c.chars && [...separators].includes(c.chars);
}

// format_grid_word: from the cell under the pointer back to a separator, then
// forward to the next, following wrapped rows both ways. null for no word.
export function wordAt(rows, x, y, separators) {
  let found = false;
  for (;;) {
    const c = cellAt(rows, x, y);
    if (!isPadding(c) && isSeparator(separators, c)) {
      found = true;
      break;
    }
    if (x === 0) {
      if (y === 0) break;
      if (!(rows[y - 1] && rows[y - 1].wrapped)) break;
      y--;
      x = lineLength(rows, y);
      if (x === 0) break;
    }
    x--;
  }
  let out = '';
  for (;;) {
    if (found) {
      const end = lineLength(rows, y);
      if (end === 0 || x === end - 1) {
        if (y === rows.length - 1) break;
        if (!(rows[y] && rows[y].wrapped)) break;
        y++;
        x = 0;
      } else {
        x++;
      }
    }
    found = true;
    const c = cellAt(rows, x, y);
    if (isPadding(c)) continue;
    if (isSeparator(separators, c)) break;
    out += c.chars;
  }
  return out || null;
}

// format_grid_line: the row's text up to its length. null for an empty row.
export function lineAt(rows, y) {
  let out = '';
  const end = lineLength(rows, y);
  for (let x = 0; x < end; x++) {
    const c = cellAt(rows, x, y);
    if (!isPadding(c)) out += c.chars;
  }
  return out || null;
}

// The text of a `capture-pane -p -e` row as [char, link] pairs: SGR and other
// escapes dropped, OSC 8 hyperlinks (ESC ] 8 ; params ; uri ST) followed.
function captured(text) {
  const out = [];
  let link = null;
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '\x1b') {
      const ch = String.fromCodePoint(text.codePointAt(i));
      out.push([ch, link]);
      i += ch.length;
      continue;
    }
    if (text[i + 1] === ']') {
      let end = text.indexOf('\x1b\\', i);
      let stLength = 2;
      const bell = text.indexOf('\x07', i);
      if (bell !== -1 && (end === -1 || bell < end)) {
        end = bell;
        stLength = 1;
      }
      if (end === -1) return null;
      const body = text.slice(i + 2, end);
      const m = /^8;[^;]*;(.*)$/s.exec(body);
      if (m) link = m[1] || null;
      i = end + stLength;
      continue;
    }
    if (text[i + 1] === '[') {
      let j = i + 2;
      while (j < text.length && !(text.charCodeAt(j) >= 0x40 && text.charCodeAt(j) <= 0x7e)) j++;
      i = j + 1;
      continue;
    }
    i += 2;
  }
  return out;
}

// format_grid_hyperlink, from a captured row: the link of the cell under the
// pointer (the wide character's first half when on its second), found by
// walking the captured text against the row's cells. Any mismatch means the
// row changed between the two, and gives null.
export function linkAt(row, x, capturedText) {
  const pairs = captured(capturedText);
  if (!pairs) return null;
  const rows = [row];
  while (x > 0 && isPadding(cellAt(rows, x, 0))) x--;
  if (isPadding(cellAt(rows, x, 0))) return null;
  const text = pairs.map((p) => p[0]);
  let pos = 0;
  for (let cx = 0; cx <= x; cx++) {
    const c = cellAt(rows, cx, 0);
    if (isPadding(c)) continue;
    const chars = [...c.chars];
    if (pos + chars.length > text.length) return null;
    for (let k = 0; k < chars.length; k++) {
      if (text[pos + k] !== chars[k]) return null;
    }
    if (cx === x) return pairs[pos][1];
    pos += chars.length;
  }
  return null;
}

// A cell's foreground: its palette index (0 to 255), '#rrggbb' for a true
// colour, or null for the terminal's default.
function foreground(c) {
  if (c.isFgPalette()) return c.getFgColor();
  if (c.isFgRGB()) return `#${c.getFgColor().toString(16).padStart(6, '0')}`;
  return null;
}

// The shown rows of an xterm.js buffer (the IBuffer API: baseY, getLine,
// getCell, isWrapped) as rows for the functions above: a row wraps into the
// next when the next one is a continuation of it. With `attrs`, each cell
// also carries `dim` (SGR 2) and `fg` (foreground()), for readers of a
// program's screen (claude-screen.js); without it the cells are as above.
export function rowsFromBuffer(buffer, rowCount, cols, { attrs = false } = {}) {
  const out = [];
  const cell = buffer.getNullCell ? buffer.getNullCell() : undefined;
  for (let y = 0; y < rowCount; y++) {
    const line = buffer.getLine(buffer.baseY + y);
    const next = buffer.getLine(buffer.baseY + y + 1);
    const cells = [];
    for (let x = 0; x < cols; x++) {
      const c = line && line.getCell(x, cell);
      if (!c) cells.push(attrs ? { chars: '', width: 1, dim: false, fg: null } : { chars: '', width: 1 });
      else if (attrs) cells.push({ chars: c.getChars(), width: c.getWidth(), dim: c.isDim() !== 0, fg: foreground(c) });
      else cells.push({ chars: c.getChars(), width: c.getWidth() });
    }
    out.push({ cells, wrapped: !!(next && next.isWrapped && y + 1 < rowCount) });
  }
  return out;
}
