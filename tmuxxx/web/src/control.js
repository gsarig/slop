// Control-mode client: splits tmux's `-C` stream into pane output, command
// replies and notices, sends command lines and pairs each reply with its line.
//
// The stream arrives as a "byte string": one JavaScript character per byte
// (the host decodes stdout as Latin-1), so pane output is never decoded here;
// tmux splits %output mid-character and the terminal decodes UTF-8 itself.

const BARE = /^[A-Za-z0-9_.,:@/+=-]+$/;

// tmux writes pane bytes below 32 and the backslash as \ooo (control.c).
export function unescapeOctal(s) {
  if (s.indexOf('\\') === -1) return s;
  return s.replace(/\\([0-7]{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
}

export function toBytes(byteString) {
  const out = new Uint8Array(byteString.length);
  for (let i = 0; i < byteString.length; i++) out[i] = byteString.charCodeAt(i) & 0xff;
  return out;
}

const utf8 = new TextDecoder('utf-8');
export function decodeUtf8(byteString) {
  return utf8.decode(toBytes(byteString));
}

// One argument for a tmux command line. Bare when it is only letters, digits
// and _.,:@/+=- ; never bare with %, since a bare word starting with % is read
// as %if and the like (cmd-parse.y). Otherwise double-quoted, escaping what
// tmux's parser expands inside double quotes: \ " $ and a leading ~ (escaped
// everywhere, which is harmless), plus control characters.
export function quote(arg) {
  const s = String(arg);
  if (BARE.test(s)) return s;
  let out = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (ch === '\\') out += '\\\\';
    else if (ch === '"') out += '\\"';
    else if (ch === '$') out += '\\$';
    else if (ch === '~') out += '\\~';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (c === 0x1b) out += '\\e';
    else if (c === 0) continue; // tmux strings end at NUL; nothing can carry one
    else if (c < 0x20 || c === 0x7f) out += '\\u' + c.toString(16).padStart(4, '0');
    else out += ch;
  }
  return out + '"';
}

// Pairs replies: tmux answers every command with its own %begin/%end (or
// %error) block, flags 1 for commands read from this client and 0 for others
// (the startup command, key bindings the app's keys triggered, hooks), which
// are never replies: onPrinted gets them, for what a key binding printed or
// the error it failed with. A command that `if-shell` runs on behalf of the
// app's line gets a flag-1 block too (it inherits the line's state,
// cmd-queue.c), so a line holding an if-shell declares its block count. A line
// that fails to parse gets a single %error block, and a failing command makes
// tmux skip the rest of its line, so an %error block always completes its
// line.
//
// A run (run()) is the exception: its commands come from a file and may hold
// if-shells, so their number cannot be known. Its line is followed by a
// marker line, and every block up to the marker's, errors included, belongs
// to the run. The marker holds a random part chosen per client, so a
// command typed in the app cannot print the next one and end a run early.
const MARKER = 'tmuxxx-end-';

// A random tag of letters and digits, for markers and separators that tmux
// output must not be able to imitate.
export function randomTag() {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(36).padStart(2, '0')).join('');
}

// onKeyLine, when given, is called right before each line sent with
// { keys: true } is written, and for no other line: the timing mode
// (key-timing.js) numbers that line as a key's, so a sidebar frame or any
// other line can never pass for a key's.
export class ControlClient {
  constructor({ write, onOutput, onNotice, onPrinted, onKeyLine }) {
    this._write = write;
    this._onOutput = onOutput || (() => {});
    this._onNotice = onNotice || (() => {});
    this._onPrinted = onPrinted || (() => {});
    this._onKeyLine = onKeyLine || null;
    this._runs = 0;
    this._marker = `${MARKER}${randomTag()}-`;
    this.reset();
  }

  // Forget everything: a new link starts with a new stream. Pending
  // callbacks get null, since their replies will never come. A callback that
  // sends again on null would leave a line waiting for a reply the new
  // stream never brings, pairing every later reply one line late, so the
  // list is emptied once more after they have run.
  reset() {
    const pending = this._pending || [];
    this._buf = '';
    this._block = null;
    this._pending = [];
    this._afterKeys = false;
    for (const p of pending) p.callback(null);
    this._pending = [];
  }

  // Sends one line holding one command or a list of commands joined with
  // ` ; `. The callback runs synchronously when the line's last reply block
  // ends, before any later stream line is handled, with an array of
  // { ok, lines } (lines are byte strings), or null when the link resets.
  // `blocks` is how many reply blocks the line gets: one per command by
  // default, one more for each command an if-shell in it runs. `keys` marks
  // a line that sends keys through the client's key tables: blocks with
  // flags 0 that follow its replies are what the keys' bindings printed.
  send(commands, callback, blocks, { keys = false } = {}) {
    const list = Array.isArray(commands) ? commands : [commands];
    if (list.length === 0 || list.some((c) => !c || /[\r\n]/.test(c))) {
      throw new Error('control: refusing an empty or multi-line command');
    }
    const count = blocks === undefined ? list.length : blocks;
    if (!(Number.isInteger(count) && count >= list.length)) {
      throw new Error(`control: a line of ${list.length} commands cannot get ${blocks} blocks`);
    }
    this._pending.push({ count, keys, replies: [], callback: callback || (() => {}) });
    if (keys && this._onKeyLine) this._onKeyLine();
    this._write(list.join(' ; '));
  }

  request(commands, blocks) {
    return new Promise((resolve) => this.send(commands, resolve, blocks));
  }

  // Sends one line, then `display-message -p tmuxxx-end-<tag>-<n>`, and collects
  // every reply block up to the one holding only that marker: the callback
  // gets the blocks before it (an %error does not end a run), or null when
  // the link resets.
  run(line, callback) {
    if (!line || /[\r\n]/.test(line)) throw new Error('control: refusing an empty or multi-line command');
    const marker = `${this._marker}${++this._runs}`;
    this._pending.push({ marker, replies: [], callback: callback || (() => {}) });
    this._write(line);
    this._write(`display-message -p ${marker}`);
  }

  // A line is handled once, whatever its handling does: when a callback
  // throws, the lines after it are still handled and the handled ones leave
  // the buffer, and only then is the first error thrown on. Leaving the
  // chunk in the buffer instead would run its lines again with the next
  // chunk: output written twice, and a reply block handed to the next
  // command.
  feed(chunk) {
    this._buf += chunk;
    let start = 0;
    let nl;
    let failed = null;
    while ((nl = this._buf.indexOf('\n', start)) !== -1) {
      const line = this._buf.slice(start, nl);
      start = nl + 1;
      try {
        this._line(line);
      } catch (err) {
        if (!failed) failed = { err };
      }
    }
    this._buf = this._buf.slice(start);
    if (failed) throw failed.err;
  }

  _line(line) {
    const block = this._block;
    if (block) {
      // Inside a block every line is reply text until the guard with the
      // same time and number: a captured pane line may itself start with %end.
      if (line === `%end ${block.key}` || line === `%error ${block.key}`) {
        this._block = null;
        this._finish(block, line.startsWith('%end'));
      } else {
        block.lines.push(line);
      }
      return;
    }
    if (line.startsWith('%output ')) {
      const sp = line.indexOf(' ', 8);
      if (sp === -1) return;
      this._onOutput(line.slice(8, sp), toBytes(unescapeOctal(line.slice(sp + 1))));
      return;
    }
    // With pause-after set: %extended-output %<pane> <age> : <data>. Neither
    // the pane nor the age holds " : ", so the data starts after the first.
    if (line.startsWith('%extended-output ')) {
      const sep = line.indexOf(' : ', 17);
      const sp = line.indexOf(' ', 17);
      if (sep === -1 || sp === -1) return;
      this._onOutput(line.slice(17, sp), toBytes(unescapeOctal(line.slice(sep + 3))));
      return;
    }
    if (line.startsWith('%begin ')) {
      const parts = line.slice(7).split(' ');
      this._block = { key: parts.join(' '), flags: parts[2], lines: [] };
      return;
    }
    if (line.startsWith('%')) {
      const sp = line.indexOf(' ');
      const name = sp === -1 ? line.slice(1) : line.slice(1, sp);
      this._onNotice(name, sp === -1 ? '' : line.slice(sp + 1));
    }
  }

  // onPrinted gets, besides the lines, whether the last reply block before
  // them belonged to a key line: a binding's commands run right after the
  // key's line (they join the client's queue then), while a hook fired by
  // any other command also prints with flags 0.
  _finish(block, ok) {
    if (block.flags !== '1') {
      this._onPrinted(block.lines, ok, this._afterKeys);
      return;
    }
    const head = this._pending[0];
    if (!head) return;
    this._afterKeys = !!head.keys;
    if (head.marker) {
      if (ok && block.lines.length === 1 && block.lines[0] === head.marker) {
        this._pending.shift();
        head.callback(head.replies);
      } else {
        head.replies.push({ ok, lines: block.lines });
      }
      return;
    }
    head.replies.push({ ok, lines: block.lines });
    if (!ok || head.replies.length === head.count) {
      this._pending.shift();
      head.callback(head.replies);
    }
  }
}
