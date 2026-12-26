// The merge viewer: a merge's, rebase's or cherry-pick's conflicted files in
// the panel, across the top of the pane area with the pane as a strip below
// it (dock 'below'). It owns the view's life: mount loads the words, the two
// scripts and highlight.js, then the state; update (a request on the same
// pane: Claude, the ⑂ header item) and refresh (↻) load it again; dispose
// stops. git runs in WSL as jobs (the panel's run) of wsl/merge.py, the 2 s
// check as wsl/alive.py, fetched once from this folder.
//
// One state load at a time: a request during a load runs one more after it,
// as the diff viewer's collect does. The selection is kept by path across
// loads. Every 2 s one alive.py job, never two at once, stats git's state
// files, the index and the listed files: the operation gone, the panel
// closes; anything changed, the view loads again, keeping each column's
// scroll. Accept and Discard load it themselves, once. Each selection and
// load publishes the selected file as the window option @tmuxxx_merge
// (merge.py select), for the Claude session beside it; the dispose unsets it
// only while it is still this mount's.

import { parseSpec } from './spec.js';
import { readState, pickSelection, subtitle, labels, watched, fill } from './model.js';
import { MergePage } from './page.js';

const STATE_MS = 60000;
const FILE_MS = 60000;
const ALIVE_MS = 10000;
const EVERY_MS = 2000;
// How long a "nothing to show" message stays before the panel closes.
const CLOSE_MS = 3000;

const asset = (file, as) => fetch(new URL(file, import.meta.url)).then((r) => {
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  return as === 'json' ? r.json() : r.text();
});

let assets = null;
// The words and the two scripts, once per page; a failure is tried again on
// the next mount.
function loadAssets() {
  if (!assets) {
    assets = Promise.all([asset('./words.json', 'json'), asset('./wsl/merge.py'), asset('./wsl/alive.py')])
      .then(([words, merge, alive]) => ({ words, merge, alive }))
      .catch((err) => {
        assets = null;
        throw err;
      });
  }
  return assets;
}

const lastLine = (s) => String(s || '').trim().split('\n').pop() || '';
const message = (err) => String((err && err.message) || err);
const mountToken = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

class MergeViewer {
  constructor(body, request, panel) {
    this.body = body;
    this.pane = request.pane;
    this.text = request.text || '';
    this.panel = panel;
    this.mount = mountToken();
    this.page = null;
    this.state = null;
    this.selected = null;
    this.drawnPath = null;
    this.token = null;
    this.loading = null;
    this.again = false;
    this.checking = false;
    this.acting = 0;
    this.disposed = false;
    this.starting = false;
    this.timer = null;
    this.closeTimer = null;
    this.ready = this._start();
  }

  async _start() {
    this.starting = true;
    let a;
    try {
      a = await loadAssets();
    } catch (err) {
      this.starting = false;
      if (!this.disposed) this.body.textContent = message(err);
      return;
    }
    this.starting = false;
    if (this.disposed) return;
    this.assets = a;
    this.words = a.words;
    this.page = new MergePage(this.body, a.words, {
      select: (path) => this._select(path),
      accept: (path) => this._act('accept', path),
      discard: (path) => this._act('discard', path),
    });
    await this._load();
  }

  // The 2 s check, started by the first load that gets a state, whichever
  // that is (the first may fail and ↻ or a request load again). The first
  // check runs at once: its token is what later checks compare with.
  _watch() {
    if (this.timer || this.closeTimer || this.disposed || !this.state) return;
    this.timer = setInterval(() => this._check(), EVERY_MS);
    this._check();
  }

  update(request) {
    this.text = request.text || '';
    this._again();
  }

  refresh() {
    this._again();
  }

  _again() {
    if (this.page) this._load();
    else if (!this.starting && !this.disposed) this.ready = this._start();
  }

  // The timer stops, and the option goes while it is still this mount's (the
  // panel's API still runs this one last job).
  dispose() {
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    if (this.closeTimer) clearTimeout(this.closeTimer);
    if (this.page) this.page.dispose();
    if (this.assets) this._job(['select', this.pane, '--unset', this.mount], FILE_MS).catch(() => {});
  }

  _job(args, timeoutMs, input = null) {
    return this.panel.run({ script: this.assets.merge, interpreter: 'python3', args, cwd: '/', timeoutMs, ...(input ? { input } : {}) });
  }

  // merge.py's one line, parsed; a refusal comes back as { error: { key, text } }.
  _answer(r) {
    try {
      return JSON.parse(lastLine(r.out));
    } catch {
      return { error: { key: 'malformed', text: lastLine(r.err) || 'no answer' } };
    }
  }

  _errorWords(e) {
    return fill(this.words.errors[e.key] || this.words.errors.job, { text: e.text });
  }

  // ---- loading ---------------------------------------------------------------

  // Resolves when the loads end, the one asked for during a load included.
  _load() {
    if (!this.page) return Promise.resolve();
    if (this.loading) {
      this.again = true;
      return this.loading;
    }
    this.loading = (async () => {
      try {
        do {
          this.again = false;
          await this._loadOnce();
        } while (this.again && !this.disposed);
      } finally {
        this.loading = null;
      }
      this._watch();
    })();
    return this.loading;
  }

  async _loadOnce() {
    const w = this.words;
    const spec = parseSpec(this.text);
    if (spec.error) {
      this._fail(fill(w.errors.badWords, { text: this.text.trim().replace(/\s*\n\s*/g, ' ') }));
      return;
    }
    let r;
    try {
      r = await this._job(['state', this.pane, ...(spec.repo ? ['--repo', spec.repo] : [])], STATE_MS);
    } catch (err) {
      if (!this.disposed && !this.again) this._fail(fill(w.errors.job, { text: message(err) }));
      return;
    }
    if (this.disposed || this.again) return;
    const read = readState(lastLine(r.out));
    if (read.error) {
      this._fail(fill(w.errors.malformed, { text: lastLine(r.err) || read.error }));
      return;
    }
    const s = read.state;
    if (s.error) {
      this._fail(this._errorWords(s.error));
      return;
    }
    if (s.op === null) {
      this._end(s.unmerged > 0 ? w.otherOp : w.noOp);
      return;
    }
    // An operation that started after an earlier load found none: the close
    // that load set up no longer applies.
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    const same = this.state && this.state.repo === s.repo;
    this.state = s;
    this.selected = pickSelection(s.files, same ? this.selected : null);
    this.panel.setSubtitle(subtitle(s, w));
    this.page.drawList(s, this.selected);
    await this._drawFile();
  }

  // An error before anything is drawn shows in place of the view; after,
  // in the file bar, and the view stays as it was.
  _fail(text) {
    if (!this.state) {
      this.panel.setSubtitle('');
      this.page.showMessage(text);
    } else {
      this.page.barError(text);
    }
  }

  // Nothing to show: the message, the option unset, and the panel closes
  // after CLOSE_MS.
  _end(text) {
    this.state = null;
    this.panel.setSubtitle('');
    this.page.showMessage(text);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this._job(['select', this.pane, '--unset', this.mount], FILE_MS).catch(() => {});
    if (!this.closeTimer) this.closeTimer = setTimeout(() => this.panel.close(), CLOSE_MS);
  }

  // The selected file's columns (merge.py file), then the option.
  async _drawFile() {
    const s = this.state;
    const f = s && s.files.find((x) => x.path === this.selected);
    this.page.drawBar(f || null);
    if (!f) {
      await this.page.drawColumns(null, labels(s, this.words), false);
      this.drawnPath = null;
      return;
    }
    const keep = this.drawnPath === f.path;
    let out = null;
    if (f.note !== 'submodule') {
      try {
        const r = await this._job(['file', s.repo, f.path, f.base || '-', f.ours || '-', f.theirs || '-'], FILE_MS);
        out = this._answer(r);
      } catch (err) {
        out = { error: { key: 'job', text: message(err) } };
      }
    }
    if (this.disposed || this.state !== s || this.selected !== f.path) return;
    if (out && out.error) {
      this.page.barError(this._errorWords(out.error));
      out = null;
    }
    await this.page.drawColumns(f.note === 'submodule' ? { submodule: true } : out, labels(s, this.words), keep);
    this.drawnPath = f.path;
    this._publish(s, f);
  }

  _publish(s, f) {
    const l = labels(s, this.words);
    const value = JSON.stringify({
      v: 1, mount: this.mount, pane: this.pane, repo: s.repo, file: f.path, op: s.op,
      left: { label: l.left, blob: f.ours }, right: { label: l.right, blob: f.theirs }, base: f.base,
    });
    this._job(['select', this.pane, value], FILE_MS).catch(() => {});
  }

  async _select(path) {
    if (!this.state || path === this.selected) return;
    this.selected = path;
    this.page.drawList(this.state, path);
    await this._drawFile();
  }

  // ---- Accept and Discard ----------------------------------------------------

  // The check rests while a job and its reload run: it would see the job's own
  // change and load the view a second time.
  async _act(kind, path) {
    const s = this.state;
    if (!s) return;
    this.acting++;
    try {
      await this._runAct(kind, path, s);
    } finally {
      this.acting--;
    }
  }

  // The load after a job. The token later checks compare with is read before
  // it, so it has the job's own change, and a change made elsewhere from then
  // on still loads the view again. The old token stays when this one could
  // not be read or the load failed, so the next check loads the view again.
  async _reload() {
    let token = null;
    try {
      token = (await this._alive(this.state)).token;
    } catch {
      // the old token stays
    }
    if (this.disposed) return;
    const before = this.state;
    await this._load();
    if (token !== null && this.state !== before) this.token = token;
  }

  async _runAct(kind, path, s) {
    this.page.busy(path);
    this.page.barError('');
    let out;
    try {
      out = this._answer(await this._job([kind, s.repo, path], FILE_MS));
    } catch (err) {
      out = { error: { key: 'job', text: message(err) } };
    }
    if (this.disposed) return;
    if (out.error) {
      this.page.done(path);
      this.page.barError(this._errorWords(out.error));
      if (out.error.key !== 'notUnmerged') return;
      await this._reload();
      return;
    }
    // The buttons stay off until the reload shows the file's new group.
    await this._reload();
    if (!this.disposed) this.page.done(path);
  }

  // ---- the 2 s check ---------------------------------------------------------

  // alive.py's { op, token } for state s.
  async _alive(s) {
    const input = JSON.stringify({ gitdir: s.gitdir, repo: s.repo, paths: watched(s) });
    const r = await this.panel.run({ script: this.assets.alive, interpreter: 'python3', args: [], cwd: '/', input, timeoutMs: ALIVE_MS });
    return JSON.parse(lastLine(r.out));
  }

  async _check() {
    const s = this.state;
    if (this.checking || this.loading || this.acting || !s || this.disposed) return;
    this.checking = true;
    try {
      const a = await this._alive(s);
      if (this.disposed || this.acting || this.state !== s) return;
      // The operation ended (committed, continued past the last step, or
      // aborted): the panel closes, and dispose unsets the option.
      if (a.op === null) {
        this.panel.close();
        return;
      }
      if (this.token !== null && a.token !== this.token) await this._load();
      this.token = a.token;
    } catch {
      // a failed check is tried again in 2 s
    } finally {
      this.checking = false;
    }
  }
}

export default {
  title: 'merge',
  css: true,
  dock: 'below',
  mount(body, request, panel) {
    const v = new MergeViewer(body, request, panel);
    return {
      dispose: () => v.dispose(),
      update: (req) => v.update(req),
      refresh: () => v.refresh(),
    };
  },
};
