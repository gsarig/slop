// The merge view's DOM: the file list in its three groups, the file bar
// (path, conflicts left, note, Accept and Discard) and the three columns
// (left, the file on disk, right) with their labels and line numbers, each
// line one fixed-height row that never wraps. Every word comes from
// words.json and every label and path is set with textContent; only
// highlight.js's own HTML (escaped text and spans, split by lines.js) goes
// in as markup.
//
// File rows, Accept and Discard are <button>s: view.js leaves a press on a
// button in the panel alone, so a click keeps the keyboard in the strip's
// pane below.
//
// Scrolling: the column under the pointer leads; its top line maps to the
// others' by change (sync.js), and their scroll events are ignored while it
// leads, so the three never chase each other.
//
//   handlers  { select(path), accept(path), discard(path) }

import { groups, actions, markerWords, fill } from './model.js';
import { lineMarks } from './marks.js';
import { follow } from './sync.js';
import { splitLines } from './lines.js';
import * as hl from '../../src/hl.js';

const COLUMNS = ['left', 'middle', 'right'];
const TEXT_OF = { left: 'ours', middle: 'middle', right: 'theirs' };
const ICONS = { unresolved: '✕', auto: '✨', resolved: '✓' };
// How long Discard waits for its confirming click.
const CONFIRM_MS = 4000;

export class MergePage {
  constructor(body, words, handlers) {
    this.body = body;
    this.doc = body.ownerDocument;
    this.words = words;
    this.handlers = handlers;
    this.selected = null;
    this.lead = null;
    this.file = null;
    this.confirmTimer = null;
    this.barPath = null;
    this.pending = null;
    this.rowHeight = 0;
    body.classList.add('viewer-merge');
    this.message = this._el('div', 'mv-message', body);
    this.main = this._el('div', 'mv-main', body);
    this.list = this._el('div', 'mv-list', this.main);
    const detail = this._el('div', 'mv-detail', this.main);
    this.bar = this._el('div', 'mv-bar', detail);
    this.path = this._el('span', 'mv-path', this.bar);
    this.markers = this._el('span', 'mv-markers', this.bar);
    this.note = this._el('span', 'mv-note', this.bar);
    this.error = this._el('span', 'mv-error', this.bar);
    this.acceptButton = this._button(words.accept, words.acceptTitle, () => this._accept());
    this.discardButton = this._button(words.discard, words.discardTitle, () => this._discard());
    this.bar.append(this.acceptButton, this.discardButton);
    this.cols = this._el('div', 'mv-cols', detail);
    this.columns = {};
    for (const name of COLUMNS) {
      const col = this._el('div', `mv-col mv-${name}`, this.cols);
      const label = this._el('div', 'mv-label', col);
      const scroll = this._el('div', 'mv-scroll', col);
      const lines = this._el('div', 'mv-lines', scroll);
      scroll.addEventListener('pointerenter', () => { this.lead = name; });
      scroll.addEventListener('wheel', () => { this.lead = name; }, { passive: true });
      scroll.addEventListener('scroll', () => this._scrolled(name));
      this.columns[name] = { col, label, scroll, lines, count: 0, drawn: null };
    }
    this.showMessage(words.reading);
  }

  _el(tag, cls, parent) {
    const el = this.doc.createElement(tag);
    el.className = cls;
    if (parent) parent.append(el);
    return el;
  }

  _button(text, title, onClick) {
    const b = this.doc.createElement('button');
    b.type = 'button';
    b.className = 'mv-button';
    b.textContent = text;
    b.title = title;
    b.addEventListener('click', onClick);
    return b;
  }

  // A message in place of the view (nothing in progress, an error before the
  // first draw), or none.
  showMessage(text) {
    this.message.textContent = text || '';
    this.message.hidden = !text;
    this.main.hidden = !!text;
  }

  // The list for state (merge.py state's output), `selected` marked.
  drawList(state, selected) {
    const w = this.words;
    this.state = state;
    this.selected = selected;
    const by = groups(state.files);
    const parts = [];
    for (const g of ['unresolved', 'auto', 'resolved']) {
      if (!by[g].length) continue;
      const head = this._el('div', `mv-group mv-group-${g}`);
      const icon = this._el('span', 'mv-icon', head);
      icon.textContent = ICONS[g];
      const name = this._el('span', 'mv-group-name', head);
      name.textContent = w.groups[g];
      const count = this._el('span', 'mv-count', head);
      count.textContent = String(by[g].length);
      parts.push(head);
      for (const f of by[g]) {
        const b = this.doc.createElement('button');
        b.type = 'button';
        b.className = `mv-file mv-file-${g}`;
        if (f.path === selected) b.classList.add('selected');
        b.title = f.path;
        const p = this._el('span', 'mv-file-path', b);
        p.textContent = f.path;
        if (g === 'unresolved' && f.markers > 0) {
          const m = this._el('span', 'mv-file-markers', b);
          m.textContent = String(f.markers);
        }
        b.addEventListener('click', () => this.handlers.select(f.path));
        parts.push(b);
      }
    }
    this.list.replaceChildren(...parts);
    this.showMessage(null);
  }

  // The file bar for `file` (a state's file entry), or empty for none. A
  // redraw of the file already shown (a reload: the 2 s check, ↻, a request)
  // keeps Discard's pending confirmation and the buttons' disabled state
  // while a job on it runs; another file drops the confirmation.
  drawBar(file) {
    const a = file ? actions(file, this.words) : null;
    const same = !!file && file.path === this.barPath;
    if (!same || !a.discard) this._cancelConfirm();
    this.barPath = file ? file.path : null;
    this.error.textContent = '';
    if (!file) {
      this.path.textContent = this.words.noFile;
      this.markers.textContent = '';
      this.note.textContent = '';
      this.acceptButton.hidden = true;
      this.discardButton.hidden = true;
      return;
    }
    this.path.textContent = file.path;
    this.markers.textContent = file.group === 'resolved' || file.note ? '' : markerWords(file, this.words);
    this.note.textContent = a.note || '';
    this.acceptButton.hidden = !a.accept;
    this.discardButton.hidden = !a.discard;
    this.busy(this.pending);
  }

  // path: the file an Accept or Discard job runs on, or null when none does.
  // The buttons stay disabled while the bar shows that file, so a double
  // click, or a click during a reload, cannot start a second job.
  busy(path) {
    this.pending = path || null;
    const off = !!this.pending && this.pending === this.barPath;
    this.acceptButton.disabled = off;
    this.discardButton.disabled = off;
  }

  // The job on path finished: the buttons come back on, unless a newer job
  // has taken its place.
  done(path) {
    if (this.pending === path) this.busy(null);
  }

  // git's or the script's refusal, in the file bar.
  barError(text) {
    this.error.textContent = text || '';
  }

  _accept() {
    if (!this.selected || this.acceptButton.disabled) return;
    this._cancelConfirm();
    this.handlers.accept(this.selected);
  }

  // The first click asks again for CONFIRM_MS; the second runs it.
  _discard() {
    if (!this.selected || this.discardButton.disabled) return;
    if (!this.confirmTimer) {
      this.discardButton.textContent = this.words.discardConfirm;
      this.discardButton.classList.add('confirm');
      this.confirmTimer = setTimeout(() => this._cancelConfirm(), CONFIRM_MS);
      return;
    }
    this._cancelConfirm();
    this.handlers.discard(this.selected);
  }

  _cancelConfirm() {
    if (this.confirmTimer) clearTimeout(this.confirmTimer);
    this.confirmTimer = null;
    this.discardButton.textContent = this.words.discard;
    this.discardButton.classList.remove('confirm');
  }

  // The three columns for `out` (merge.py file's output) under `labels`
  // ({ left, right }). keep: the scroll positions stay (a reload of the same
  // file); otherwise the columns start at the first conflict. A left or right
  // column that would come out as it already is stays as it is: a reload
  // mostly changes the file on disk alone.
  async drawColumns(out, labels, keep) {
    const w = this.words;
    const before = keep ? this._positions() : null;
    this.columns.left.label.textContent = labels.left;
    this.columns.middle.label.textContent = w.labels.middle;
    this.columns.right.label.textContent = labels.right;
    this.cols.classList.remove('plain');
    if (!out || out.tooBig || out.binary || out.submodule) {
      const text = !out ? w.noFile : out.tooBig ? fill(w.tooBig, { lines: out.lines }) : out.submodule ? w.submoduleFile : w.binaryFile;
      for (const name of COLUMNS) {
        this._fill(name, [], [], null, name === 'middle' ? text : '');
        this.columns[name].drawn = null;
      }
      this.file = null;
      return;
    }
    this.file = out;
    // Colours only up to the colour limit, the same one that gives blocks.
    const coloured = !!out.blocks;
    let loaded = false;
    if (coloured) {
      try {
        await hl.load(this.doc);
        loaded = true;
      } catch {
        // no colours: the text is drawn plain
      }
    }
    if (this.file !== out) return;
    this.cols.classList.toggle('plain', !coloured);
    const marks = lineMarks(out);
    for (const name of COLUMNS) {
      const lines = out.text[TEXT_OF[name]];
      const content = name === 'middle' ? null : JSON.stringify([out.path, loaded, lines, marks[name]]);
      if (content && content === this.columns[name].drawn) continue;
      this.columns[name].drawn = content;
      const html = coloured ? hl.highlight(lines.join('\n'), out.path) : null;
      const split = html === null ? null : splitLines(html);
      const missing = name !== 'middle' && !lines.length ? w.missing : '';
      this._fill(name, lines, marks[name], split && split.length === lines.length ? split : null, missing);
    }
    this._measureRow();
    if (before) this._restore(before);
    else this._toFirstConflict(marks.middle);
  }

  _fill(name, lines, marks, html, empty) {
    const c = this.columns[name];
    c.count = lines.length;
    const width = String(lines.length).length;
    c.lines.style.setProperty('--mv-num', `${width}ch`);
    const rows = lines.map((line, i) => {
      const row = this.doc.createElement('div');
      row.className = marks[i] ? `mv-row mk-${marks[i]}` : 'mv-row';
      const num = this._el('span', 'mv-num', row);
      num.textContent = String(i + 1);
      const code = this._el('span', 'mv-code', row);
      if (html) code.innerHTML = html[i];
      else code.textContent = line;
      return row;
    });
    if (!lines.length && empty) {
      const e = this._el('div', 'mv-empty');
      e.textContent = empty;
      rows.push(e);
    }
    c.lines.replaceChildren(...rows);
  }

  _measureRow() {
    const row = this.cols.querySelector('.mv-row');
    if (row) this.rowHeight = row.getBoundingClientRect().height || this.rowHeight;
  }

  _positions() {
    const out = {};
    for (const name of COLUMNS) out[name] = { top: this.columns[name].scroll.scrollTop, left: this.columns[name].scroll.scrollLeft };
    return out;
  }

  _restore(pos) {
    const lead = this.lead;
    this.lead = null;
    for (const name of COLUMNS) {
      this.columns[name].scroll.scrollTop = pos[name].top;
      this.columns[name].scroll.scrollLeft = pos[name].left;
    }
    this.lead = lead;
  }

  // A new file opens at its first conflict in the middle, a few lines above.
  _toFirstConflict(middleMarks) {
    const first = middleMarks.findIndex((m) => m === 'conflict');
    const line = Math.max(0, (first === -1 ? middleMarks.findIndex((m) => m !== null) : first) - 3);
    this._scrollAll('middle', line);
  }

  _scrollAll(from, line) {
    if (!this.rowHeight || !this.file) return;
    const counts = { left: this.columns.left.count, middle: this.columns.middle.count, right: this.columns.right.count };
    const to = follow(from, line, this.file.blocks, counts);
    const lead = this.lead;
    this.lead = null;
    for (const name of COLUMNS) this.columns[name].scroll.scrollTop = to[name] * this.rowHeight;
    this.lead = lead;
  }

  // The leading column scrolled: the others follow by change, keeping the
  // part of a row it is scrolled past.
  _scrolled(name) {
    if (name !== this.lead || !this.rowHeight || !this.file) return;
    const s = this.columns[name].scroll;
    const line = Math.floor(s.scrollTop / this.rowHeight);
    const part = s.scrollTop - line * this.rowHeight;
    const counts = { left: this.columns.left.count, middle: this.columns.middle.count, right: this.columns.right.count };
    const to = follow(name, line, this.file.blocks, counts);
    for (const other of COLUMNS) {
      if (other === name) continue;
      this.columns[other].scroll.scrollTop = to[other] * this.rowHeight + part;
    }
  }

  dispose() {
    this._cancelConfirm();
  }
}
