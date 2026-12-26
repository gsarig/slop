// The diff viewer's page, drawn in the panel's body from diff2html's
// output, with the state a refresh keeps. viewer.js decides what to draw and
// when; this file only draws and reports clicks. Words come from words.json;
// every text from git or Claude is set with textContent.
//
// What it shows, each by name: the summary box (diff-review-banner) with
// the comparison, its notes and the Explain
// controls; the overall summary box; the Split/Unified switch, the other view
// built the first time it shows, the choice kept in localStorage; the file
// list as a sticky column left of the diff, its show/hide control hidden; a
// drag handle setting one width for both views; the file list regrouped
// into folders (tree.js), a lone subfolder merged, each row its base name
// with the full path as its tooltip; a row jumping to its file; a folder's
// collapse collapsing its files; each file's chevron button before its name;
// new and deleted files collapsed at first; an explanation box under each
// file header; synced Split sides; syntax colours; and the stacked layout
// below 700 px (viewer.css).
//
// A file over git.py's limits arrives with its header only: it gets a
// "Load diff" box in place of its diff until onLoadFile brings it whole.
//
// Each view is drawn one file at a time, yielding to the page between
// files, so a large diff never holds the panes' input for long.

import { buildTree } from './tree.js';
import * as d2h from './diff2html.js';
import { fill, pathOf } from './explain.js';

const SVG = 'http://www.w3.org/2000/svg';
const VIEW_KEY = 'tmuxxx-diff-view';
const FORMATS = { split: 'side-by-side', unified: 'line-by-line' };
// Drawing and clearing go a file at a time and give way to keys and frames
// once a step has taken this long (a file of 300 changed lines alone takes
// about 70 ms). The step counts the layout its files cause, forced at once,
// or the next frame would pay it.
const SLICE_MS = 12;
const MIN_LIST = 140;
const MAX_LIST = 0.6;

function svg(doc, cls, paths) {
  const el = doc.createElementNS(SVG, 'svg');
  el.setAttribute('class', cls);
  el.setAttribute('viewBox', '0 0 16 16');
  el.setAttribute('fill', 'none');
  el.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = doc.createElementNS(SVG, 'path');
    p.setAttribute('d', d);
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '1.5');
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
    el.append(p);
  }
  return el;
}

const BANNER_ICON = ['M5 2v9a2 2 0 0 0 2 2h6', 'M11 14V5a2 2 0 0 0-2-2H3', 'M3 5 1 3l2-2M13 11l2 2-2 2'];
const CHEVRON = ['M4 6l4 4 4-4'];

// A timer, not scheduler.yield: with it, a quarter of the typed keys in a
// timing run during a redraw lost their pairing with their echo. A timer's
// 4 ms floor costs once a slice, not once a file.
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

// Calls step(item) for each item, giving way once a slice is used up; false
// when stop() turned true first.
async function sliced(items, step, stop, settle) {
  let start = performance.now();
  for (const item of items) {
    if (stop()) return false;
    step(item);
    settle();
    if (performance.now() - start >= SLICE_MS) {
      await nextTask();
      start = performance.now();
    }
  }
  return !stop();
}

function size(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

export class DiffPage {
  // root: the panel body; words: words.json; storage: localStorage or a
  // stand-in; on: { loadFile(index), explain(), confirm(), cancel() }.
  constructor(root, words, on, storage = globalThis.localStorage) {
    this.root = root;
    this.doc = root.ownerDocument;
    this.words = words;
    this.on = on;
    this.storage = storage;
    this.files = [];
    this.meta = null;
    this.entries = [];
    this.loading = new Set();
    this.loadErrors = new Map();
    this.gen = 0;
    // True while _clear removes the last drawing: its files' indexes no
    // longer match this.files.
    this.clearing = false;
    this._build();
  }

  _el(tag, cls, text) {
    const el = this.doc.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  _build() {
    const w = this.words;
    this.banner = this._el('div', 'diff-review-banner');
    const body = this._el('div', 'diff-review-banner__body');
    this.mode = this._el('div', 'diff-review-banner__mode');
    this.notes = this._el('div', 'diff-review-banner__notes');
    this.explainBox = this._el('div', 'diff-review-explain');
    body.append(this.mode, this.notes, this.explainBox);
    this.banner.append(svg(this.doc, 'diff-review-banner__icon', BANNER_ICON), body);
    this.summary = this._el('div', 'diff-review-summary');
    this.summary.hidden = true;
    this.summaryText = this._el('div', 'diff-review-summary__text');
    this.summary.append(this._el('div', 'diff-review-summary__label', w.overall), this.summaryText);
    this.switch = this._el('div', 'diff-review-view-switch');
    this.switch.setAttribute('role', 'group');
    this.switch.setAttribute('aria-label', w.viewGroup);
    this.switchButtons = {};
    for (const name of ['unified', 'split']) {
      const b = this._el('button', 'diff-review-view-switch__btn', w[name]);
      b.type = 'button';
      b.dataset.view = name;
      this.switchButtons[name] = b;
      this.switch.append(b);
    }
    const views = this._el('div', 'diff-review-views');
    this.viewsEl = views;
    this.views = {};
    for (const name of ['unified', 'split']) {
      const el = this._el('div', `diff-review-layout diff-review-view--${name}`);
      el.hidden = true;
      this.views[name] = { name, el, format: FORMATS[name], built: false, building: null };
      views.append(el);
    }
    this.root.replaceChildren(this.banner, this.summary, this.switch, views);
    this.switch.hidden = true;
    let saved = null;
    try {
      saved = this.storage.getItem(VIEW_KEY);
    } catch {
      // storage refused: the view is simply not remembered
    }
    this.current = saved === 'unified' ? 'unified' : 'split';
    this._pressSwitch();
    // The panel keeps one body element across mounts, so the listeners go
    // with this page (dispose), or every later page's clicks would run twice.
    this.listening = new AbortController();
    const { signal } = this.listening;
    this.root.addEventListener('click', (e) => this._click(e), { signal });
    this.root.addEventListener('pointerdown', (e) => this._resizeStart(e), { signal });
  }

  // ---- the summary box ------------------------------------------------------

  // A status line in place of the notes while git runs, or null.
  status(text) {
    this.banner.classList.remove('is-error');
    if (text === null) {
      this._notes();
      return;
    }
    if (!this.meta) this.mode.textContent = text;
    else this.notes.replaceChildren(this._el('div', 'diff-review-banner__note', text));
  }

  // An error in the summary box; clear: the body emptied too (a refusal),
  // else the last drawn diff stays (a refresh that failed).
  error(text, clear) {
    this.banner.classList.add('is-error');
    if (clear) {
      this._stop();
      this.clearing = false;
      this.meta = null;
      this.files = [];
      for (const v of Object.values(this.views)) {
        v.el.replaceChildren();
        v.el.hidden = true;
        v.built = false;
      }
      this.switch.hidden = true;
      this.summary.hidden = true;
      this.mode.textContent = text;
      this.notes.replaceChildren();
      this.explainBox.replaceChildren();
      return;
    }
    this.notes.replaceChildren(this._el('div', 'diff-review-banner__note diff-review-banner__error', text));
  }

  _modeText(meta) {
    const c = this.words.comparing;
    const cmp = meta.cmp || {};
    if (cmp.kind === 'uncommitted') return cmp.base ? c.uncommitted : c.uncommittedNoCommit;
    if (cmp.kind === 'branch') return fill(c.branch, cmp);
    if (cmp.kind === 'last') return fill(c.last, cmp.commit || {});
    if (cmp.kind === 'staged' || cmp.kind === 'unstaged') return c[cmp.kind];
    const revs = cmp.revs || [];
    if (revs.length === 2) return fill(c.revsTwo, { a: revs[0], b: revs[1] });
    return fill(revs[0] && revs[0].includes('..') ? c.revsRange : c.revsOne, { a: revs[0] || '' });
  }

  _notes() {
    const meta = this.meta;
    if (!meta) return;
    const lines = [];
    if (!this.files.length) lines.push(this.words.nothing);
    for (const n of meta.notes || []) {
      if (!this.words.notes[n.key]) continue;
      // git.py names only the first few paths of a long list.
      const paths = n.paths.join(', ') + (n.count > n.paths.length ? `, ${this.words.notesMore}` : '');
      lines.push(fill(this.words.notes[n.key], { count: n.count, paths }));
    }
    lines.push(fill(this.words.generated, { time: this.generated }));
    if (this.callsLine) lines.push(this.callsLine);
    this.notes.replaceChildren(...lines.map((t) => this._el('div', 'diff-review-banner__note', t)));
  }

  // The calls line under the notes once explanations ran, or null.
  calls(line) {
    this.callsLine = line;
    this._notes();
  }

  // The Explain controls: { button } shows Explain, { ask: n } the question
  // with Explain and Cancel, { progress: text } a line; null, nothing.
  explainUi(ui) {
    const w = this.words;
    const box = this.explainBox;
    box.replaceChildren();
    if (!ui) return;
    if (ui.message) box.append(this._el('div', 'diff-review-banner__note', ui.message));
    if (ui.progress) box.append(this._el('div', 'diff-review-banner__note', ui.progress));
    if (ui.ask) {
      box.append(this._el('div', 'diff-review-banner__note', fill(w.explainAsk, { count: ui.ask })));
      const row = this._el('div', 'diff-review-explain__row');
      row.append(this._button(w.explain, 'confirm'), this._button(w.cancel, 'cancel'));
      box.append(row);
    } else if (ui.button) {
      const row = this._el('div', 'diff-review-explain__row');
      row.append(this._button(w.explain, 'explain'));
      box.append(row);
    }
  }

  _button(text, action) {
    const b = this._el('button', 'diff-review-explain__btn', text);
    b.type = 'button';
    b.dataset.action = action;
    return b;
  }

  // The overall summary's text, or null to remove it.
  overall(text) {
    this.summary.hidden = text === null;
    this.summaryText.textContent = text === null ? '' : text;
  }

  // ---- drawing --------------------------------------------------------------

  // Draws a new diff: meta from git.py, files from diff2html's parse. A
  // refresh keeps, by path, the collapsed files, the closed folders and the
  // scroll position, and resolves once the shown view is complete.
  // entries: each file's explanation box (see explanation), null for "Not
  // explained yet".
  async draw(meta, files, generated, entries) {
    const kept = this.meta ? this._record() : null;
    this._stop();
    const gen = ++this.gen;
    this.meta = meta;
    this.generated = generated;
    this.files = files;
    this.paths = files.map(pathOf);
    this.big = new Map((meta.big || []).map((b) => [b.path, b]));
    this.loadErrors.clear();
    // A Load diff still running belongs to the drawing before, and viewer.js
    // drops its answer, so its button starts over as "Load diff".
    this.loading.clear();
    for (const [i, f] of files.entries()) {
      const b = this.big.get(this.paths[i]);
      if (b) {
        f.addedLines = b.added;
        f.deletedLines = b.deleted;
      }
    }
    this.entries = files.map((_, i) => (entries && entries[i]) || null);
    this.banner.classList.remove('is-error');
    this.mode.textContent = this._modeText(meta);
    this._notes();
    this.switch.hidden = !files.length;
    for (const v of Object.values(this.views)) {
      v.built = false;
      v.building = null;
    }
    if (!(await this._clear(gen))) return;
    this._show();
    await this._buildView(this.views[this.current], gen, kept);
    if (gen !== this.gen) return;
    if (kept) this._restoreScroll(kept);
  }

  // Whether path's diff came cut (over the limits) and is not loaded yet.
  isCut(index) {
    const f = this.files[index];
    return !!f && this.big.has(this.paths[index]) && !f.loaded;
  }

  // The paths loaded with Load diff, for viewer.js to load again after a
  // refresh.
  loadedPaths() {
    return this.files.filter((f) => f.loaded).map(pathOf);
  }

  // A file that came cut, now whole: file is its own parse. Redrawn in
  // place in each built view.
  replaceFile(index, file) {
    const old = this.files[index];
    if (!old) return;
    file.loaded = true;
    this.files[index] = file;
    this.loading.delete(index);
    // A view still building may hold the file's wrapper already; one that
    // does not yet draws the whole file when it gets there.
    for (const v of Object.values(this.views)) {
      const wrapper = v.el.querySelector(`#${v.format}-f${index}`);
      if (!wrapper) continue;
      const collapsed = !!wrapper.querySelector('.d2h-file-collapse.d2h-selected');
      const next = this._renderFile(v, index);
      this._collapse(next, collapsed);
      wrapper.replaceWith(next);
    }
  }

  // A Load diff that failed: its box says so.
  loadFailed(index, text) {
    this.loading.delete(index);
    this.loadErrors.set(index, text);
    for (const v of Object.values(this.views)) {
      const box = v.el.querySelector(`#${v.format}-f${index} .diff-review-load`);
      if (box) box.replaceWith(this._loadBox(index));
    }
  }

  // One file's explanation box: entry { kind, text, partial } or null for
  // "Not explained yet".
  explanation(index, entry) {
    this.entries[index] = entry;
    for (const v of Object.values(this.views)) {
      const old = v.el.querySelector(`#${v.format}-f${index} > .diff-review-callout`);
      if (old) old.replaceWith(this._callout(index));
    }
  }

  _stop() {
    this.gen++;
  }

  // Empties both views a file at a time, from the end, in slices, and says
  // whether it finished (false: a newer draw or an error took over).
  // Removing a large diff's rows at once is one task of about 300 ms, in
  // which no key reaches a pane; one file's rows cost a few ms.
  async _clear(gen) {
    this.clearing = true;
    for (const v of Object.values(this.views)) {
      const files = [...v.el.querySelectorAll('.d2h-wrapper > .d2h-file-wrapper')].reverse();
      const done = await sliced(files, (w) => w.remove(), () => gen !== this.gen, () => void this.root.offsetHeight);
      if (!done) return false;
      v.el.replaceChildren();
    }
    this.clearing = false;
    return true;
  }

  _show() {
    for (const v of Object.values(this.views)) v.el.hidden = v.name !== this.current || !this.files.length;
  }

  _pressSwitch() {
    for (const [name, b] of Object.entries(this.switchButtons)) b.setAttribute('aria-pressed', name === this.current ? 'true' : 'false');
  }

  async _setView(name) {
    if (name === this.current) return;
    this.current = name;
    this._pressSwitch();
    try {
      this.storage.setItem(VIEW_KEY, name);
    } catch {
      // storage refused: the view is simply not remembered
    }
    this._show();
    const v = this.views[name];
    // While clearing, the draw under way builds the view shown once it ends.
    if (!v.built && !v.building && !this.clearing) await this._buildView(v, this.gen, null);
  }

  // diff2html's markup as elements, in a detached <div>.
  _parseHtml(html) {
    const t = this.doc.createElement('template');
    t.innerHTML = html;
    const box = this.doc.createElement('div');
    box.append(t.content);
    return box;
  }

  async _buildView(v, gen, kept) {
    const build = (async () => {
      const files = this.files;
      // The file list first, for every file, from bodies without hunks (its
      // rows need only the names and counts).
      const listBox = this._parseHtml(d2h.html(files.map((f) => ({ ...f, blocks: [] })), { format: v.format, fileList: true }));
      const list = listBox.querySelector('.d2h-file-list-wrapper');
      const wrap = this._el('div', 'd2h-wrapper d2h-dark-color-scheme');
      const resizer = this._el('div', 'diff-review-resizer');
      resizer.setAttribute('aria-hidden', 'true');
      if (list) {
        this._rows(v, list);
        v.el.append(list, resizer);
      }
      v.el.append(wrap);
      const indexes = files.map((_, j) => j);
      const done = await sliced(indexes, (j) => wrap.append(this._renderFile(v, j, kept)), () => gen !== this.gen, () => void this.root.offsetHeight);
      if (!done) return;
      if (list) this._tree(v, list, kept);
      v.built = true;
    })();
    v.building = build;
    try {
      await build;
    } finally {
      if (v.building === build) v.building = null;
    }
  }

  // One file's wrapper, ready: ids by index, the chevron, the explanation
  // box, the collapse state, Load diff for a cut file, colours and synced
  // sides.
  _renderFile(v, index, kept) {
    const file = this.files[index];
    const cut = this.isCut(index);
    const box = this._parseHtml(d2h.html([cut ? { ...file, blocks: [] } : file], { format: v.format, fileList: false }));
    const wrapper = box.querySelector('.d2h-file-wrapper');
    if (!wrapper) return this._el('div');
    wrapper.id = `${v.format}-f${index}`;
    wrapper.dataset.index = String(index);
    const header = wrapper.querySelector('.d2h-file-header');
    const old = wrapper.querySelector('.d2h-file-collapse');
    if (old) old.remove();
    const path = this.paths[index];
    let collapsed = !!(file.isNew || file.isDeleted);
    if (kept && kept.present.has(path)) collapsed = kept.collapsed.has(path);
    const button = this._el('button', 'd2h-file-collapse');
    button.type = 'button';
    button.setAttribute('aria-label', this.words.toggleFile);
    button.append(svg(this.doc, 'diff-review-collapse-icon', CHEVRON));
    if (header) {
      header.prepend(button);
      header.after(this._callout(index));
    }
    const pane = wrapper.querySelector('.d2h-file-diff, .d2h-files-diff');
    if (cut && pane) pane.replaceChildren(this._loadBox(index));
    this._collapse(wrapper, collapsed);
    if (!cut) {
      d2h.highlight(box);
      if (v.format === FORMATS.split) d2h.syncScroll(box);
    }
    return wrapper;
  }

  _loadBox(index) {
    const b = this.big.get(this.paths[index]) || { added: 0, deleted: 0, bytes: 0 };
    const box = this._el('div', 'diff-review-load');
    const err = this.loadErrors.get(index);
    box.append(this._el('span', 'diff-review-load__note', err ? fill(this.words.loadFailed, { text: err })
      : fill(this.words.bigNote, { added: b.added, deleted: b.deleted, size: size(b.bytes) })));
    const button = this._el('button', 'diff-review-load__btn', this.loading.has(index) ? this.words.loading : this.words.loadDiff);
    button.type = 'button';
    button.dataset.index = String(index);
    button.disabled = this.loading.has(index);
    box.append(button);
    return box;
  }

  _callout(index) {
    const entry = this.entries[index] || { kind: 'skipped', text: this.words.notExplained };
    const el = this._el('div', `diff-review-callout diff-review-callout--${entry.kind}`);
    el.append(this._el('span', 'diff-review-callout__text', entry.text));
    if (entry.partial) el.append(this._el('span', 'diff-review-callout__badge', this.words.partial));
    return el;
  }

  _collapse(wrapper, collapsed) {
    const button = wrapper.querySelector('.d2h-file-collapse');
    if (button) {
      button.classList.toggle('d2h-selected', collapsed);
      button.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
    const pane = wrapper.querySelector('.d2h-file-diff, .d2h-files-diff');
    if (pane) pane.classList.toggle('d2h-d-none', collapsed);
  }

  // The file list's rows: each links to its file by index, shows its base
  // name, and keeps its full text (the path, or a rename's) as its tooltip.
  _rows(v, list) {
    const rows = [...list.querySelectorAll('.d2h-file-list > .d2h-file-list-line')];
    rows.forEach((li, i) => {
      li.dataset.index = String(i);
      const link = li.querySelector('.d2h-file-name');
      if (!link) return;
      link.setAttribute('href', `#${v.format}-f${i}`);
      link.dataset.index = String(i);
      link.title = link.textContent.trim();
      const p = this.paths[i] || '';
      link.textContent = p.slice(p.lastIndexOf('/') + 1);
    });
  }

  // The rows regrouped into folders (tree.js), each folder a <details>,
  // open unless the kept state closed it.
  _tree(v, list, kept) {
    const ol = list.querySelector('.d2h-file-list');
    if (!ol) return;
    const rows = new Map([...ol.querySelectorAll(':scope > .d2h-file-list-line')].map((li) => [Number(li.dataset.index), li]));
    const tree = buildTree(this.paths);
    const place = (node, target) => {
      for (const dir of node.dirs) {
        const li = this._el('li', 'diff-review-tree-dir');
        const details = this._el('details');
        details.open = !(kept && kept.closed.has(dir.path));
        details.dataset.path = dir.path;
        const summary = this._el('summary', undefined, dir.name);
        summary.title = dir.path;
        const child = this._el('ol', 'd2h-file-list');
        place(dir, child);
        details.append(summary, child);
        li.append(details);
        target.append(li);
      }
      for (const f of node.files) {
        const row = rows.get(f.index);
        if (row) target.append(row);
      }
    };
    const fresh = this._el('ol', ol.className);
    place(tree, fresh);
    ol.replaceWith(fresh);
  }

  // ---- what a refresh keeps -------------------------------------------------

  _record() {
    const v = this.views[this.current];
    const collapsed = new Set();
    const present = new Set(this.paths || []);
    for (const w of v.el.querySelectorAll('.d2h-wrapper > .d2h-file-wrapper')) {
      const btn = w.querySelector('.d2h-file-collapse');
      if (btn && btn.classList.contains('d2h-selected')) collapsed.add(this.paths[Number(w.dataset.index)]);
    }
    const closed = new Set([...v.el.querySelectorAll('.diff-review-tree-dir > details')].filter((d) => !d.open).map((d) => d.dataset.path));
    const top = this.root.getBoundingClientRect().top;
    let anchor = null;
    for (const w of v.el.querySelectorAll('.d2h-wrapper > .d2h-file-wrapper')) {
      const t = w.getBoundingClientRect().top;
      if (t >= top) {
        anchor = { path: this.paths[Number(w.dataset.index)], offset: t - top };
        break;
      }
    }
    return { collapsed, closed, present, anchor, scrollTop: this.root.scrollTop };
  }

  _restoreScroll(kept) {
    const v = this.views[this.current];
    const index = kept.anchor ? this.paths.indexOf(kept.anchor.path) : -1;
    const w = index >= 0 ? v.el.querySelector(`#${v.format}-f${index}`) : null;
    if (!w) {
      this.root.scrollTop = kept.scrollTop;
      return;
    }
    const top = this.root.getBoundingClientRect().top;
    this.root.scrollTop += w.getBoundingClientRect().top - top - kept.anchor.offset;
  }

  // ---- clicks ---------------------------------------------------------------

  _click(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const sw = t.closest('.diff-review-view-switch__btn');
    if (sw) {
      this._setView(sw.dataset.view);
      return;
    }
    // A file of the drawing being removed: its index names another file now.
    if (this.clearing && this.viewsEl.contains(t)) return;
    const act = t.closest('.diff-review-explain__btn');
    if (act) {
      const fn = this.on[act.dataset.action];
      if (fn) fn();
      return;
    }
    const load = t.closest('.diff-review-load__btn');
    if (load) {
      const index = Number(load.dataset.index);
      if (this.loading.has(index)) return;
      this.loading.add(index);
      this.loadErrors.delete(index);
      for (const v of Object.values(this.views)) {
        const box = v.el.querySelector(`#${v.format}-f${index} .diff-review-load`);
        if (box) box.replaceWith(this._loadBox(index));
      }
      this.on.loadFile(index);
      return;
    }
    const button = t.closest('.d2h-file-collapse');
    if (button && this.root.contains(button)) {
      const wrapper = button.closest('.d2h-file-wrapper');
      if (wrapper) this._collapse(wrapper, !button.classList.contains('d2h-selected'));
      return;
    }
    const summary = t.closest('.diff-review-tree-dir > details > summary');
    if (summary) {
      // Read before the browser flips it: the state before this click.
      const details = summary.parentElement;
      const collapsing = details.open;
      const view = this.views[this.current];
      for (const link of details.querySelectorAll('.d2h-file-name')) {
        const w = view.el.querySelector(`#${view.format}-f${link.dataset.index}`);
        if (w) this._collapse(w, collapsing);
      }
      return;
    }
    const link = t.closest('.d2h-file-list .d2h-file-name');
    if (link) {
      // Scrolled here: following the link would change the app page's URL.
      e.preventDefault();
      const view = this.views[this.current];
      const w = view.el.querySelector(`#${view.format}-f${link.dataset.index}`);
      if (w) this.root.scrollTop += w.getBoundingClientRect().top - this.root.getBoundingClientRect().top;
    }
  }

  // The drag handle on the file list's edge: one width for both views, as a
  // variable on the views' element, kept between a minimum and 60% of the
  // body.
  _resizeStart(e) {
    const handle = e.target.closest && e.target.closest('.diff-review-resizer');
    if (!handle) return;
    e.preventDefault();
    const list = handle.previousElementSibling;
    const startX = e.clientX;
    const start = list.getBoundingClientRect().width;
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('is-dragging');
    this.root.classList.add('diff-review-resizing');
    const move = (ev) => {
      const max = this.root.clientWidth * MAX_LIST;
      const width = Math.max(MIN_LIST, Math.min(max, start + ev.clientX - startX));
      this.viewsEl.style.setProperty('--dr-sidebar-width', `${width}px`);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      handle.classList.remove('is-dragging');
      this.root.classList.remove('diff-review-resizing');
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }

  dispose() {
    this._stop();
    this.listening.abort();
    this.root.classList.remove('diff-review-resizing');
  }
}
