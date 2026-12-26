// The diff viewer: a git repo's diff in the panel, in the app's
// colours, with optional explanations by the pane's own Claude
// session. It owns the viewer's life: mount draws the comparison the
// request names (spec.js), update draws a new request beside the same pane,
// refresh draws the same again, dispose stops. git and claude run in WSL as
// jobs (the panel's run) of the two scripts in wsl/, fetched once from this
// folder.
//
// One collect at a time: a request or refresh while git runs records its
// words, and when the run ends one more runs with the newest words; only
// that one is drawn. mount returns its handle before git starts, so a second
// click during the first run takes the update path instead of a remount.

import { parseSpec } from './spec.js';
import { readOutput } from './read.js';
import * as d2h from './diff2html.js';
import { DiffPage } from './page.js';
import { Explainer, fill, pathOf } from './explain.js';

const COLLECT_MS = 120000;
const EXPLAIN_MS = 45000;

const json = (file) => fetch(new URL(file, import.meta.url)).then((r) => {
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  return r.json();
});
const text = (file) => fetch(new URL(file, import.meta.url)).then((r) => {
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  return r.text();
});

let assets = null;
// The words, prompts and the two scripts, once per page; a failure is tried
// again on the next mount.
function loadAssets() {
  if (!assets) {
    assets = Promise.all([json('./words.json'), json('./prompts.json'), text('./wsl/git.py'), text('./wsl/claude.py')])
      .then(([words, prompts, git, claude]) => ({ words, prompts, git, claude }))
      .catch((err) => {
        assets = null;
        throw err;
      });
  }
  return assets;
}

const lastLine = (s) => String(s || '').trim().split('\n').pop() || '';

class DiffViewer {
  constructor(body, request, panel) {
    this.body = body;
    this.pane = request.pane;
    this.text = request.text || '';
    this.panel = panel;
    this.page = null;
    this.meta = null;
    this.busy = false;
    this.again = false;
    this.disposed = false;
    this.starting = false;
    this.ready = this._start();
  }

  // Loads the assets and diff2html, then draws. When either fails, the
  // panel says so and the next update or refresh tries again.
  async _start() {
    this.starting = true;
    const [as, ds] = await Promise.allSettled([loadAssets(), d2h.load(this.body.ownerDocument)]);
    this.starting = false;
    if (this.disposed) return;
    const failed = [as, ds].find((r) => r.status === 'rejected');
    if (failed) {
      const why = String((failed.reason && failed.reason.message) || failed.reason);
      // The words may be what failed to load.
      this.body.textContent = as.status === 'fulfilled' ? fill(as.value.words.errors.scripts, { text: why }) : why;
      return;
    }
    const a = as.value;
    this.assets = a;
    this.words = a.words;
    this.page = new DiffPage(this.body, a.words, {
      loadFile: (i) => this._loadFile(i),
      explain: () => this.explainer.request(),
      confirm: () => this.explainer.confirm(),
      cancel: () => this.explainer.cancel(),
    });
    this.explainer = new Explainer({
      prompts: a.prompts,
      words: a.words,
      call: (system, prompt) => this._claude(system, prompt),
      content: (file) => this._content(file),
      onEntry: (i, entry) => this.page.explanation(i, entry),
      onState: () => this._explainState(),
    });
    this.page.status(a.words.reading);
    await this._collect();
  }

  update(request) {
    this.text = request.text || '';
    this._again();
  }

  refresh() {
    this._again();
  }

  _again() {
    if (this.page) this._collect();
    else if (!this.starting && !this.disposed) this.ready = this._start();
  }

  dispose() {
    this.disposed = true;
    if (this.page) this.page.dispose();
  }

  // ---- collect ----------------------------------------------------------------

  async _collect() {
    if (!this.page) return;
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    try {
      do {
        this.again = false;
        await this._collectOnce(this.text);
      } while (this.again && !this.disposed);
    } finally {
      this.busy = false;
    }
  }

  _job(args, extra = {}) {
    return this.panel.run({ script: this.assets.git, interpreter: 'python3', args, cwd: '/', timeoutMs: COLLECT_MS, ...extra });
  }

  async _collectOnce(words) {
    const w = this.words;
    const spec = parseSpec(words);
    if (spec.error) {
      this.page.error(fill(w.errors.badWords, { text: words.trim().replace(/\s*\n\s*/g, ' ') }), true);
      this._subtitle(null);
      return;
    }
    if (this.meta) this.page.status(w.refreshing);
    let r;
    try {
      r = await this._job(['collect', this.pane, ...(spec.repo ? ['--repo', spec.repo] : []), ...spec.words]);
    } catch (err) {
      if (this.disposed || this.again) return;
      const timeout = err && err.message === 'timeout';
      this.page.error(timeout ? w.errors.timeout : fill(w.errors.job, { text: (err && err.message) || err }), !this.meta);
      return;
    }
    if (this.disposed || this.again) return;
    const out = readOutput(r.out);
    if (out.error) {
      this.page.error(fill(w.errors.job, { text: lastLine(r.err) || out.error }), !this.meta);
      return;
    }
    if (out.meta.error) {
      const e = out.meta.error;
      this.meta = null;
      this.page.error(fill(w.errors[e.key] || w.errors.job, { text: e.text }), true);
      this._subtitle(null);
      return;
    }
    let files;
    try {
      files = d2h.parse(out.patch);
    } catch (err) {
      this.page.error(fill(w.errors.diff2html, { text: (err && err.message) || err }), !this.meta);
      return;
    }
    const loaded = this.page.loadedPaths();
    this.meta = out.meta;
    const big = new Set((out.meta.big || []).map((b) => b.path));
    const entries = this.explainer.setFiles(files, (i) => big.has(pathOf(files[i])));
    const drawn = this.page.draw(out.meta, files, new Date().toLocaleString(), entries);
    this._subtitle(out.meta);
    this._explainState();
    await drawn;
    if (this.disposed || this.again) return;
    // Files loaded with Load diff before the refresh load again.
    files.forEach((f, i) => {
      if (loaded.includes(pathOf(f)) && this.page.isCut(i)) {
        this.page.loading.add(i);
        this._loadFile(i);
      }
    });
  }

  _subtitle(meta) {
    if (!meta) {
      this.panel.setSubtitle('');
      return;
    }
    const files = this.page.files;
    const repo = meta.repo.slice(meta.repo.lastIndexOf('/') + 1);
    const added = files.reduce((n, f) => n + (f.addedLines || 0), 0);
    const deleted = files.reduce((n, f) => n + (f.deletedLines || 0), 0);
    this.panel.setSubtitle(fill(files.length === 1 ? this.words.subtitleOne : this.words.subtitle, { repo, files: files.length, added, deleted }));
  }

  // ---- Load diff --------------------------------------------------------------

  async _loadFile(index) {
    const meta = this.meta;
    const file = this.page.files[index];
    if (!meta || !file) return;
    const cmp = meta.cmp || {};
    const path = pathOf(file);
    const old = file.oldName && file.oldName !== '/dev/null' ? file.oldName : path;
    let r;
    try {
      r = await this._job(['file', meta.repo, cmp.kind, path, old, ...(cmp.revs || [])]);
    } catch (err) {
      if (meta === this.meta) this.page.loadFailed(index, err && err.message === 'timeout' ? this.words.errors.timeout : String((err && err.message) || err));
      return;
    }
    if (this.disposed || meta !== this.meta) return;
    const out = readOutput(r.out);
    const e = out.error || (out.meta.error && fill(this.words.errors[out.meta.error.key] || this.words.errors.job, { text: out.meta.error.text }));
    const parsed = e ? [] : d2h.parse(out.patch);
    if (e || !parsed.length) {
      this.page.loadFailed(index, e || lastLine(r.err) || this.words.nothing);
      return;
    }
    this.page.replaceFile(index, parsed[0]);
    this.explainer.replaceFile(index, this.page.files[index]);
    this._subtitle(meta);
  }

  // ---- explanations -----------------------------------------------------------

  async _content(file) {
    const meta = this.meta;
    if (!meta || !meta.cmp || !meta.cmp.source) return null;
    const r = await this._job(['content', meta.repo, meta.cmp.source, pathOf(file)]);
    const out = readOutput(r.out);
    if (out.error || out.meta.error) return null;
    return out.patch;
  }

  async _claude(system, prompt) {
    const r = await this.panel.run({
      script: this.assets.claude, interpreter: 'python3', args: ['explain', this.pane], cwd: '/',
      input: JSON.stringify({ system, prompt }), timeoutMs: EXPLAIN_MS,
    });
    try {
      return JSON.parse(lastLine(r.out));
    } catch {
      return { ok: false, error: lastLine(r.err) || 'claude.py gave no answer' };
    }
  }

  _explainState() {
    if (!this.page || !this.explainer) return;
    const s = this.explainer.state();
    const w = this.words;
    if (s.running) this.page.explainUi({ progress: fill(w.explaining, { done: s.done, total: s.total }) });
    else if (s.asking) this.page.explainUi({ ask: s.asking, message: s.message });
    else this.page.explainUi(s.pending || s.message ? { button: s.pending > 0, message: s.message } : null);
    this.page.overall(s.overall);
    const u = s.usage;
    const fmt = (n) => n.toLocaleString('en-US');
    this.page.calls(u ? fill(w.callsLine, { calls: u.calls, models: u.models.join(', ') || '?', in: fmt(u.inputTokens), out: fmt(u.outputTokens) })
      + (u.costUsd > 0 ? fill(w.callsCost, { cost: u.costUsd.toFixed(4) }) : '') : null);
  }
}

export default {
  title: 'diff',
  css: true,
  mount(body, request, panel) {
    const v = new DiffViewer(body, request, panel);
    return {
      dispose: () => v.dispose(),
      update: (req) => v.update(req),
      refresh: () => v.refresh(),
    };
  },
};
