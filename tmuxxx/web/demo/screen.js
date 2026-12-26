// Terminal text: draws a scripted Claude Code session, or a shell, as the
// escape codes xterm.js shows, wrapped to the pane's width. Pure: a pane's
// data in, one string out, so a pane is redrawn whole whenever it changes.
//
// In a text, `backticks` take Claude's code colour and *stars* are bold.

const RESET = '\x1b[0m';
const fg = (n) => `\x1b[38;5;${n}m`;
const GREY = fg(248);
const RULE = fg(244);
const ORANGE = fg(174);
const BLUE = fg(153);
const GREEN = fg(114);
const WHITE = fg(231);
const BOLD = '\x1b[1m';
const TO_END = '\x1b[K';
const USER_BG = '\x1b[48;5;236m';
const ADDED = '\x1b[48;2;33;58;43m';
const REMOVED = '\x1b[48;2;74;34;40m';
const SPINNER = ['·', '✢', '✳', '✶', '✻', '✽'];

const link = (url, text) => `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\`;
const size = (s) => [...s].length;
const cut = (s, n) => (size(s) > n ? `${[...s].slice(0, Math.max(0, n - 1)).join('')}…` : s);

// Words into lines of at most `width` cells, a styled run kept across a wrap:
// [{ text, size }]. `base` is the plain text's style.
function wrap(text, width, base = '') {
  const lines = [{ text: base, size: 0 }];
  for (const run of String(text).split(/(`[^`]+`|\*[^*]+\*)/)) {
    if (!run) continue;
    const marked = /^[`*]./.test(run);
    const style = RESET + base + (run[0] === '`' && marked ? BLUE : marked ? BOLD : '');
    lines.at(-1).text += style;
    for (const word of (marked ? run.slice(1, -1) : run).split(/(\s+)/)) {
      let line = lines.at(-1);
      if (line.size && line.size + size(word) > width) {
        line = { text: style, size: 0 };
        lines.push(line);
        if (!word.trim()) continue;
      }
      line.text += word;
      line.size += size(word);
    }
  }
  return lines.map((l) => ({ text: l.text + RESET, size: l.size }));
}

// Wrapped lines, the first behind `first` and the others behind `rest`.
const hang = (lines, first, rest = first) => lines.map((l, i) => (i ? rest : first) + l.text);

function block(b, cols) {
  const w = Math.max(10, cols - 2);
  if (b.user !== undefined) return hang(wrap(b.user, w - 2, USER_BG + WHITE), `${USER_BG}${GREY}❯ `, `${USER_BG}  `).map((l) => `${l}${USER_BG}${TO_END}${RESET}`);
  if (b.say !== undefined) return b.say.split('\n').flatMap((p, i) => (p ? hang(wrap(p, w), i ? '  ' : `${WHITE}●${RESET} `, '  ') : ['']));
  if (b.tool !== undefined) {
    const out = (b.out || []).map((l, i) => `${GREY}  ${i ? ' ' : '⎿'}  ${RESET}${cut(l, w - 5)}`);
    const arg = cut(b.arg, w - b.tool.length - 4);
    return [`${GREEN}●${RESET} ${BOLD}${b.tool}${RESET}(${b.file ? link(`file://${b.file}`, arg) : arg})`, ...out];
  }
  if (b.edit !== undefined) {
    const lines = b.lines.map(([sign, n, text]) => {
      const bg = { '+': ADDED, '-': REMOVED }[sign] || '';
      return `      ${bg}${GREY}${String(n).padStart(4)} ${RESET}${bg}${sign} ${cut(text, w - 14)}${bg && TO_END}${RESET}`;
    });
    return [`${GREEN}●${RESET} ${BOLD}Update${RESET}(${cut(b.edit, w - 10)})`, `${GREY}  ⎿  ${RESET}${b.note}`, ...lines];
  }
  return [`${GREY}✻ ${b.done}${RESET}`];
}

function askLines(a, cols) {
  const w = Math.max(10, cols - 2);
  const options = a.options.flatMap((o, i) => {
    const on = i === (a.at || 0);
    const head = ` ${on ? `${BLUE}❯${RESET}` : ' '} ${GREY}${i + 1}.${RESET} `;
    return [...hang(wrap(o.name, w - 6, on ? BLUE : ''), head, '      '), ...(o.note ? hang(wrap(o.note, w - 6, GREY), '      ') : [])];
  });
  const foot = ` ${GREY}${cut('↑/↓ to navigate · enter to select · esc to cancel', w)}${RESET}`;
  if (a.command) {
    const dashes = `${fg(239)}${'╌'.repeat(cols)}${RESET}`;
    return [
      `${BLUE}${'─'.repeat(cols)}${RESET}`, ` ${BOLD}${BLUE}${a.title}${RESET}`, ` ${GREY}${cut(a.note, w)}${RESET}`, '',
      dashes, ...hang(wrap(a.command, w), ' '), dashes, '', ` ${a.question}`, ...options, '', foot,
    ];
  }
  return [
    `${RULE}${'─'.repeat(cols)}${RESET}`, ` ${BOLD}Ask${RESET}${GREY} · ${RESET}${a.title}`, '',
    ...hang(wrap(a.question, w), ' '), '', ...options, '', foot,
  ];
}

// The last `rows` lines as one frame, so nothing flickers; at: the cursor's
// { line, col }, or null to hide it.
function paint(lines, rows, at) {
  const from = Math.max(0, lines.length - rows);
  const cursor = at ? `\x1b[${at.line - from + 1};${at.col + 1}H\x1b[?25h` : '\x1b[?25l';
  return `\x1b[?2026h${RESET}\x1b[H\x1b[2J\x1b[3J${lines.slice(from).join('\r\n')}${cursor}\x1b[?2026l`;
}

// pane: { model, folder, log, mode ('idle' | 'working' | 'ask'), ask, verb,
// since, input }; tick: the spinner's step.
export function claudeScreen(pane, cols, rows, tick) {
  const lines = [
    `${ORANGE} ▐\x1b[48;5;16m▛███▛█${RESET}   ${BOLD}Claude Code${RESET}`,
    `${ORANGE}▝▜\x1b[48;5;16m█████${RESET}${ORANGE}█▀${RESET}  ${GREY}${cut(pane.model, cols - 12)}${RESET}`,
    `${ORANGE} ▝▝   ▝▝${RESET}   ${GREY}${cut(pane.folder, cols - 12)}${RESET}`, '',
  ];
  for (const b of pane.log) lines.push(...block(b, cols), '');
  if (pane.mode === 'ask') return paint([...lines, ...askLines(pane.ask, cols)], rows, null);
  const working = pane.mode === 'working';
  if (working) {
    const s = Math.max(1, Math.round((Date.now() - pane.since) / 1000));
    const time = s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
    lines.push(`${ORANGE}${SPINNER[tick % SPINNER.length]} ${pane.verb}… ${GREY}(${time} · ↓ ${(s * 0.09 + 0.4).toFixed(1)}k tokens)${RESET}`, '');
  }
  const rule = `${RULE}${'─'.repeat(cols)}${RESET}`;
  const typed = wrap(pane.input, Math.max(8, cols - 4));
  lines.push(rule, ...hang(typed, '❯ ', '  '));
  const at = { line: lines.length - 1, col: 2 + typed.at(-1).size };
  lines.push(rule, `  ${ORANGE}⏵⏵ auto mode on${GREY}${cut(working ? ' · esc to interrupt' : ' (shift+tab to cycle)', cols - 18)}${RESET}`);
  return paint(lines, rows, at);
}

// pane: { lines: [{ typed } | { text, green, grey }], prompt, input, busy }.
export function shellScreen(pane, cols, rows) {
  const prompt = `${GREEN}${BOLD}demo${RESET}:${BLUE}${pane.prompt}${RESET}$ `;
  const lines = pane.lines.map((l) => (l.typed !== undefined ? prompt + l.typed : (l.green ? GREEN : l.grey ? GREY : '') + cut(l.text, cols) + RESET));
  lines.push(pane.busy ? '' : prompt + pane.input);
  const col = pane.busy ? 0 : size('demo:$ ') + size(pane.prompt) + size(pane.input);
  return paint(lines, rows, { line: lines.length - 1, col: Math.min(cols - 1, col) });
}
