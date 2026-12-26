// The file viewer: a text file or a Markdown note in the panel, read through
// the host's read-only file address (the panel's files), drawn as Markdown
// for .md and .markdown and as numbered, coloured text otherwise. No WSL
// jobs. It owns the view's life: mount shows the request's file, update
// shows another (a click in a pane, the command, a link in the shown file;
// all reach it through Session.openViewer), refresh reads the same file
// again keeping the scroll, dispose stops.
//
// Every file shown while the panel stays open joins the back and forward
// list (history.js), which the header's ← and → walk. The header's named
// button opens the shown file in its usual program, named by the host.
//
// One load at a time in effect: each show takes a new generation, and a
// load whose generation is no longer the newest draws nothing, so of two
// quick requests the newest is the one drawn. mount returns its handle at
// once and loads after it, so a second request during the first load takes
// the update path. Until the first file is drawn the body says it is
// loading; later loads keep the shown file until the next one is ready.
//
// A note's diagrams draw one at a time after the note, so each one's handle
// joins the viewer's list as soon as it is drawn: moving on while later ones
// still draw then disposes the drawn ones (their Esc listener, a filled
// panel's stopped scroll), and one drawn for a file no longer shown is
// disposed at once.
//
// Links in a shown note: one listener on the body takes left clicks
// (click) and middle clicks (auxclick) on a[data-href]. A link to a heading
// in the same note scrolls to it and touches neither the router nor the
// list; anything else goes to the link router beside the mounted pane. A
// middle press on a link is default-prevented so no autoscroll starts.
//
// A copy keeps the file's formatting without the panel's colours (copy.js).

import { History } from './history.js';
import { requestPath, resolveLink, fileUrl, nameOf } from './paths.js';
import * as markdown from './markdown.js';
import * as textView from './text.js';
import * as diagram from './diagram.js';
import { onCopy } from './copy.js';
import { sanitize } from './purify.js';
import * as hl from '../../src/hl.js';
import { fill } from '../../src/words.js';

const MARKDOWN = /\.(md|markdown)$/i;
const HEADINGS = 'h1, h2, h3, h4, h5, h6';
const LEFT = 0;
const MIDDLE = 1;

let words = null;
// The words, once per page; a failure is tried again on the next mount.
function loadWords() {
  if (!words) {
    words = fetch(new URL('./words.json', import.meta.url))
      .then((r) => {
        if (!r.ok) throw new Error(`words.json: ${r.status}`);
        return r.json();
      })
      .catch((err) => {
        words = null;
        throw err;
      });
  }
  return words;
}

const message = (err) => String((err && err.message) || err);
const size = (text) => new TextEncoder().encode(text).length;

// The pieces the viewer draws with, real in the app and stand-ins in tests.
//   words()                 -> Promise<words.json>
//   prepare(doc)            -> Promise, highlight.js loaded (a failure draws
//                              plain text)
//   markdown(container, text, ctx, tools) -> { diagrams }
//   text(container, text, path)
//   loadDiagrams(doc)       -> Promise, Mermaid and svg-pan-zoom loaded
//   drawDiagram(pre, { body, words }) -> Promise<{ dispose() }>
export const DEFAULT_DEPS = {
  words: loadWords,
  prepare: (doc) => hl.load(doc).catch(() => {}),
  markdown: (container, text, ctx, tools) => markdown.draw(container, text, ctx, tools),
  text: (container, text, path) => textView.draw(container, text, path, hl),
  loadDiagrams: (doc) => diagram.load(doc),
  drawDiagram: (pre, opts) => diagram.draw(pre, opts),
};

const NO_DIAGRAM = { dispose() {} };

export class FileViewer {
  constructor(body, request, panel, deps = DEFAULT_DEPS) {
    this.body = body;
    this.doc = body.ownerDocument;
    this.panel = panel;
    this.deps = deps;
    this.history = new History();
    this.gen = 0;
    this.disposed = false;
    this.words = null;
    this.diagrams = [];
    this.path = null;
    this.shown = false;
    this._onClick = (e) => this._click(e);
    this._onDown = (e) => {
      if (e.button === MIDDLE && this._linkOf(e)) e.preventDefault();
    };
    this._onCopy = (e) => onCopy(e, body);
    body.addEventListener('copy', this._onCopy);
    body.addEventListener('click', this._onClick);
    body.addEventListener('auxclick', this._onClick);
    body.addEventListener('mousedown', this._onDown);
    this.ready = this._open(request.text);
  }

  update(request) {
    this.ready = this._open(request.text);
  }

  refresh() {
    const cur = this.history.current;
    if (cur) this.ready = this._show(cur.path, this.body.scrollTop);
  }

  dispose() {
    this.disposed = true;
    this.gen++;
    this._dropDiagrams();
    this.body.removeEventListener('copy', this._onCopy);
    this.body.removeEventListener('click', this._onClick);
    this.body.removeEventListener('auxclick', this._onClick);
    this.body.removeEventListener('mousedown', this._onDown);
  }

  async _words() {
    if (!this.words) this.words = await this.deps.words();
    return this.words;
  }

  // A request's text: the same file reloads keeping the scroll; another
  // saves the scroll, joins the list and shows from the top.
  async _open(text) {
    const gen = ++this.gen;
    let w;
    try {
      w = await this._words();
    } catch (err) {
      if (gen === this.gen && !this.disposed) this._message(message(err));
      return;
    }
    // A newer request came while the words loaded: this one is superseded and
    // must not join the list, or save the shown file's scroll onto itself.
    if (gen !== this.gen || this.disposed) return;
    let path = requestPath(text, null);
    if (!path) {
      const folder = await this.panel.paneFolder();
      if (gen !== this.gen || this.disposed) return;
      path = requestPath(text, folder);
      if (!path) {
        this._message(fill(w.noFolder, { path: String(text || '').split('\n')[0] }));
        return;
      }
    }
    const cur = this.history.current;
    if (cur && cur.path === path) {
      await this._show(path, this.body.scrollTop, gen);
      return;
    }
    if (cur) this.history.saveScroll(this.body.scrollTop);
    this.history.push(path);
    await this._show(path, 0, gen);
  }

  // ← (-1) and → (1): the entry's file at the place it was left.
  _go(step) {
    this.history.saveScroll(this.body.scrollTop);
    const entry = step < 0 ? this.history.back() : this.history.forward();
    if (entry) this.ready = this._show(entry.path, entry.scroll);
  }

  _nav() {
    this.panel.setNav({ back: this.history.canBack, forward: this.history.canForward, go: (step) => this._go(step) });
  }

  async _show(path, scroll, gen = ++this.gen) {
    if (gen !== this.gen) return;
    this.panel.setSubtitle(nameOf(path));
    this._nav();
    const w = await this._words();
    if (!this.shown && gen === this.gen && !this.disposed) this._message(w.loading);
    const url = fileUrl(path);
    const [file, info] = await Promise.all([this.panel.files.text(path), this.panel.links.info(url), this.deps.prepare(this.doc)]);
    if (gen !== this.gen || this.disposed) return;
    // Set only now: until this file draws, a click on a relative link in the
    // shown one resolves against the shown one's folder.
    this.path = path;
    if (file.status === 'notText') {
      this.panel.links.external(url);
      this.panel.close();
      return;
    }
    this._dropDiagrams();
    this.shown = true;
    if (file.status === 'missing') {
      this.panel.setAction(null);
      this._message(fill(w.missing, { path }));
      return;
    }
    if (file.status !== 'ok') {
      this.panel.setAction(null);
      this._message(fill(w.failed, { reason: file.reason || file.status }));
      return;
    }
    this.panel.setAction({ label: info.openLabel, run: () => this.panel.links.external(url) });
    this.body.replaceChildren();
    if (file.cut) {
      const note = this.doc.createElement('div');
      note.className = 'fv-cut';
      note.textContent = fill(w.cut, { size: fill(w.kib, { n: Math.round(size(file.text) / 1024) }), button: info.openLabel });
      this.body.append(note);
    }
    const page = this.doc.createElement('div');
    this.body.append(page);
    if (MARKDOWN.test(path)) {
      page.className = 'fv-doc fv-md';
      const tools = {
        sanitize,
        picture: (target) => this.panel.files.picture(path, target),
        highlight: (code, lang) => hl.highlight(code, lang),
        diagram: (pre) => this._diagram(pre, gen),
        alive: () => gen === this.gen && !this.disposed,
      };
      // Each diagram's handle joins this.diagrams in _diagram, as it is drawn.
      // Line breaks as Obsidian shows them: kept, unless the note's vault has
      // "Strict line breaks" on.
      this.deps.markdown(page, file.text, { vault: info.vault, breaks: !info.strictLineBreaks, words: w }, tools);
    } else {
      page.className = 'fv-doc fv-plain';
      this.deps.text(page, file.text, path);
    }
    this.body.scrollTop = scroll;
  }

  // Never rejects: a diagram that fails, loading or drawing, shows the
  // failure in its place and the note's later diagrams still draw.
  async _diagram(pre, gen) {
    const live = () => gen === this.gen && !this.disposed;
    const failed = (err) => {
      pre.className = 'fv-diagram-error';
      pre.textContent = fill(this.words.diagramFailed, { message: message(err) });
      return NO_DIAGRAM;
    };
    try {
      await this.deps.loadDiagrams(this.doc);
    } catch (err) {
      return failed(err);
    }
    if (!live()) return NO_DIAGRAM;
    let handle;
    try {
      handle = await this.deps.drawDiagram(pre, { body: this.body, words: this.words });
    } catch (err) {
      return live() ? failed(err) : NO_DIAGRAM;
    }
    if (live()) this.diagrams.push(handle);
    else handle.dispose();
    return handle;
  }

  // The body scrolls again even if a diagram's own dispose could not tell
  // it was filling the panel.
  _dropDiagrams() {
    for (const d of this.diagrams.splice(0)) d.dispose();
    this.body.classList.remove('fv-noscroll');
  }

  _message(text) {
    this._dropDiagrams();
    const p = this.doc.createElement('div');
    p.className = 'fv-message';
    p.textContent = text;
    this.body.replaceChildren(p);
  }

  _linkOf(e) {
    const a = e.target && e.target.closest ? e.target.closest('a[data-href]') : null;
    return a && this.body.contains(a) ? a : null;
  }

  _click(e) {
    const a = this._linkOf(e);
    if (!a) return;
    e.preventDefault();
    const button = e.type === 'auxclick' ? e.button : LEFT;
    if (button !== LEFT && button !== MIDDLE) return;
    const target = resolveLink(a.getAttribute('data-href'), this.path || '/');
    if (target.kind === 'heading') {
      if (button !== LEFT) return;
      const page = this.body.querySelector('.fv-doc');
      const heads = page ? [...page.querySelectorAll(HEADINGS)] : [];
      const i = markdown.headingFor(target.fragment, heads.map((h) => h.textContent));
      // The body alone scrolls, by arithmetic: scrollIntoView would scroll
      // every ancestor too, the app's own page included.
      if (i >= 0) this.body.scrollTop += heads[i].getBoundingClientRect().top - this.body.getBoundingClientRect().top;
      return;
    }
    if (target.kind === 'file' || target.kind === 'other') this.panel.links.press(target.url, button);
  }
}

export default {
  title: 'file',
  css: true,
  mount(body, request, panel) {
    return new FileViewer(body, request, panel);
  },
};
