// The viewer loader: what a panel shows comes from a folder under viewers/,
// found by its name alone. Nothing lists the viewers: dropping a folder into
// viewers/ adds one, removing it takes it away. The app names one: `page`,
// which only a hub tab's pin opens (session.js), so requests for it are
// refused.
//
// A folder is viewers/<name>/, the name lowercase letters, digits and `-`
// (VIEWER_NAME). viewer.js is required and default-exports
// { title, css, dock, mount(body, request, panel) }: title is optional (the
// folder name by default), css is true when the folder has a viewer.css to
// load, dock is 'below' for a panel across the top of the pane area with the
// pane as a strip under it, side view (beside the pane) otherwise, mount may
// be async and returns { dispose(), update(request)?, refresh()?, pause()?,
// resume()? }.
// request is { text, pane }; panel is { setSubtitle(text), run(job), close() },
// run being the WSL job runner (wsl-jobs.js) and close closing the panel as
// its ✕ does; dispose may still start one last job. update, when the handle has it,
// gets a new request for the same viewer beside the same pane instead of a
// remount; refresh, when it has it, puts a refresh button in the panel's
// header; pause and resume, when it has them, are called when its panel is
// parked (hidden with the viewer kept, its tab not current) and shown again. The text comes from any program in WSL, so a viewer shows it with
// textContent, never innerHTML.
//
// Only a name that matches VIEWER_NAME is ever imported, so a request can
// reach nothing but a folder under the app's own viewers/. A module is cached
// once it loaded; a failed import is not, so a folder dropped into the
// installed copy later works without a restart. The import and the
// stylesheet's <link> are this file's only DOM.
//
//   importer  (name, attempt) -> Promise<module>; attempt counts the failed
//             imports of that name before this one
//   doc       the document the stylesheet links go into (none in tests that
//             need no CSS)
//   log       (line) -> void

export const VIEWER_NAME = /^[a-z0-9][a-z0-9-]*$/;

// A browser keeps a failed module fetch in its module map, so a retry of the
// same URL would fail again even once the folder exists: each retry after a
// failure gets its own query.
function defaultImporter(name, attempt) {
  const query = attempt > 0 ? `?attempt=${attempt}` : '';
  return import(`../viewers/${name}/viewer.js${query}`);
}

export class ViewerLoader {
  constructor({ importer = defaultImporter, doc = null, log } = {}) {
    this.importer = importer;
    this.doc = doc;
    this.log = log || (() => {});
    this._modules = new Map();
    this._failures = new Map();
    this._styled = new Set();
  }

  // The viewer named `name`: { ok: true, viewer: { name, title, css, dock, mount } }
  // or { ok: false, error } with the reason in words for the log. Never
  // rejects.
  async load(name) {
    if (typeof name !== 'string' || !VIEWER_NAME.test(name)) return { ok: false, error: 'not a viewer name' };
    if (this._modules.has(name)) return { ok: true, viewer: this._modules.get(name) };
    const attempt = this._failures.get(name) || 0;
    let mod;
    try {
      mod = await this.importer(name, attempt);
    } catch (err) {
      this._failures.set(name, attempt + 1);
      return { ok: false, error: `import failed: ${(err && err.message) || err}` };
    }
    const exp = mod && mod.default;
    if (!exp || typeof exp !== 'object' || typeof exp.mount !== 'function') {
      this._failures.set(name, attempt + 1);
      return { ok: false, error: 'viewer.js has no default export with a mount function' };
    }
    const viewer = {
      name,
      title: typeof exp.title === 'string' && exp.title ? exp.title : name,
      css: exp.css === true,
      dock: exp.dock === 'below' ? 'below' : 'side',
      mount: exp.mount,
    };
    this._modules.set(name, viewer);
    this._failures.delete(name);
    return { ok: true, viewer };
  }

  // Loads the viewer, adds its stylesheet on its first open, and mounts it in
  // body: { ok: true, title, handle: { dispose(), update?, refresh?, pause?,
  // resume? } } or { ok: false, error }. Never rejects: a viewer that throws
  // is a failure like a missing one; an update, refresh, pause or resume that
  // throws is logged and goes no further.
  async mount(name, body, request, panel) {
    const loaded = await this.load(name);
    if (!loaded.ok) return loaded;
    const { viewer } = loaded;
    this._style(viewer);
    let handle;
    try {
      handle = await viewer.mount(body, request, panel);
    } catch (err) {
      return { ok: false, error: `mount failed: ${(err && err.message) || err}` };
    }
    const dispose = handle && typeof handle.dispose === 'function' ? () => handle.dispose() : () => {};
    const out = { dispose };
    for (const part of ['update', 'refresh', 'pause', 'resume']) {
      if (!handle || typeof handle[part] !== 'function') continue;
      out[part] = (...args) => {
        try {
          const r = handle[part](...args);
          if (r && typeof r.catch === 'function') r.catch((err) => this.log(`viewer ${name} ${part} failed: ${(err && err.message) || err}`));
        } catch (err) {
          this.log(`viewer ${name} ${part} failed: ${(err && err.message) || err}`);
        }
      };
    }
    return { ok: true, title: viewer.title, handle: out };
  }

  // viewers/<name>/viewer.css, once per viewer, when its export asks for it.
  _style(viewer) {
    if (!viewer.css || !this.doc || this._styled.has(viewer.name)) return;
    this._styled.add(viewer.name);
    const link = this.doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = `viewers/${viewer.name}/viewer.css`;
    this.doc.head.append(link);
  }
}
