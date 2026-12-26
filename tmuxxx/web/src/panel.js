// The panel: a viewer's island beside (side view) or over (full view) the
// pane it was opened from. A header the height of a pane header holds the
// viewer's title, the subtitle the viewer sets, the side/full toggle and the
// close button; the body is where the viewer mounts (viewers.js), with the
// class viewer-<name> so a viewer's CSS can scope to it. Markup is the
// <template> in index.html, styles in app.css, words in strings.json.
//
// It is a sibling of the pane area inside #stage, placed at a box in the
// pane area's pixels (panel-layout.js) offset by the area's place in the
// stage, so it sits above every pane and floating pane and below the overlay
// and the notices. One panel at a time: a new seq (a new viewer or text)
// disposes of the mounted viewer and mounts afresh, unless the mounted
// viewer offers update() and the new seq names the same viewer beside the
// same pane: then the viewer gets the new request in place. A viewer that
// offers refresh() gets the header's refresh button.
//
// The viewer's panel API works for one mount: a remount or a close silences
// the old one, an update does not. A remount or a close disposes of the
// viewer before it silences the API, so the viewer's dispose can start one
// last job (a clean-up in WSL). Its members:
//   setSubtitle(text)  the short line beside the title
//   run(job)           a script in WSL (wsl-jobs.js)
//   close()            closes the panel as its ✕ does
//   setNav(nav)        null, or { back, forward, go(step) }: ← and → at the
//                      header's start, each disabled when its flag is false,
//                      go(-1) or go(1) on a click
//   setAction(action)  null, or { label, run() }: a named button before ↻
//   links              { press(url, button), external(url), info(url) }: a
//                      link in the viewer, pressed (the link router's rule,
//                      beside the mounted pane), opened in its program, or
//                      asked about
//   files              { text(path), picture(note, ref) }: the host's file
//                      address (file-address.js)
//   paneFolder()       the mounted pane's current folder, or null
//   copy(text)         puts text on the clipboard
//   releaseKeyboard()  hands the keyboard back from the viewer (to the pane
//                      in a docked position, to the panel in full view), for
//                      a viewer whose frame took focus: a cross-origin
//                      frame's key events never reach the app's listeners
// The nav and the action are hidden again at every mount and close.
//
// Parking: park(seq) hides a panel whose tab is not the current one without
// unmounting its viewer (the session's pin, kept alive across tab changes),
// and calls the handle's pause(); the next show() of the same seq brings it
// back as it was and calls resume(). Any other show() mounts afresh and
// hide() disposes, parked or not.
//
// The ✕ is hidden while the mounted viewer is the pinned one (PINNED_VIEWER,
// which only the session's pin opens, so nothing but the pin's own rule
// should close it), worked out from each mount's request: a file opened over
// it in place mounts afresh and shows its ✕.
//
// The toggle shows where it goes: full view from the docked position, and
// back to the viewer's dock (side or below) from full view.
//
// The panel draws and reports; it decides nothing about the tab. A mount
// that fails calls onFailed(viewer) and the caller closes the panel.
//
//   loader     viewers.js's ViewerLoader
//   onClose()  the close button, or the viewer's panel.close()
//   onToggle() the toggle
//   onFailed(viewer, error)
//   onRun(job) the WSL job runner (wsl-jobs.js run), for the viewer's run
//   onLink(pane, url, button), onExternal(url), onLinkInfo(url),
//   onPaneFolder(pane)  the viewer's links and pane folder
//   onCopy(text) the viewer's copy
//   onReleaseKeyboard() the viewer's releaseKeyboard
//   files      the file address client, for the viewer's files

import { PINNED_VIEWER } from './panel-zoom.js';

export class Panel {
  constructor(doc, stage, area, template, strings, loader) {
    this.doc = doc;
    this.stage = stage;
    this.area = area;
    this.strings = strings;
    this.loader = loader;
    this.el = template.content.firstElementChild.cloneNode(true);
    this.title = this.el.querySelector('.panel-title');
    this.subtitle = this.el.querySelector('.panel-subtitle');
    this.refreshButton = this.el.querySelector('.panel-refresh');
    this.nav = this.el.querySelector('.panel-nav');
    this.backButton = this.el.querySelector('.panel-back');
    this.forwardButton = this.el.querySelector('.panel-forward');
    this.actionButton = this.el.querySelector('.panel-action');
    this.toggleButton = this.el.querySelector('.panel-toggle');
    this.closeButton = this.el.querySelector('.panel-close');
    this.body = this.el.querySelector('.panel-body');
    this.closeButton.title = strings.panelClose;
    this.refreshButton.title = strings.panelRefresh;
    this.backButton.title = strings.panelBack;
    this.forwardButton.title = strings.panelForward;
    this.onClose = () => {};
    this.onToggle = () => {};
    this.onFailed = () => {};
    this.onRun = () => Promise.reject(new Error('no job runner'));
    this.onLink = () => {};
    this.onExternal = () => {};
    this.onLinkInfo = () => new Promise(() => {});
    this.onPaneFolder = () => Promise.resolve(null);
    this.onCopy = () => {};
    this.onReleaseKeyboard = () => {};
    this.files = null;
    // The nav's and the action's current owners, set by the mounted viewer.
    this._nav = null;
    this._action = null;
    // The buttons keep the keyboard where it is, as the tab row's do.
    for (const b of [this.refreshButton, this.toggleButton, this.closeButton, this.backButton, this.forwardButton, this.actionButton]) {
      b.addEventListener('mousedown', (e) => e.preventDefault());
    }
    this.backButton.addEventListener('click', () => {
      if (this._nav && this._nav.back) this._nav.go(-1);
    });
    this.forwardButton.addEventListener('click', () => {
      if (this._nav && this._nav.forward) this._nav.go(1);
    });
    this.actionButton.addEventListener('click', () => {
      if (this._action) this._action.run();
    });
    this.closeButton.addEventListener('click', () => this.onClose());
    this.toggleButton.addEventListener('click', () => this.onToggle());
    this.refreshButton.addEventListener('click', () => {
      if (this.handle && this.handle.refresh) this.handle.refresh();
    });
    this.seq = null;
    this.handle = null;
    // The mounted request's viewer and pane, to tell an update from a
    // remount, and the mount's token, which its panel API checks.
    this.mounted = null;
    this.token = null;
    this.parked = false;
    // The pane area's place in the stage, and whether the viewer's size is
    // held (holdSize), when it is not read again.
    this._origin = null;
    this._held = false;
    this.el.hidden = true;
    stage.append(this.el);
  }

  // state: session.js's panel ({ seq, viewer, text, pane, mode, dock }) or null;
  // box: where it goes, in the pane area's pixels; header: the pane header's
  // height as the boxes round it; keyboard: whether the panel has the keyboard.
  show(state, box, header, keyboard) {
    if (!state || !box) {
      this.hide();
      return;
    }
    if (this.parked && state.seq === this.seq) this._unpark(true);
    if (state.seq !== this.seq) {
      const m = this.mounted;
      if (this.handle && this.handle.update && m && m.viewer === state.viewer && m.pane === state.pane) {
        this.seq = state.seq;
        this.handle.update({ text: state.text, pane: state.pane });
      } else {
        this._mount(state);
      }
    }
    const full = state.mode === 'full';
    const below = state.dock === 'below';
    this.el.classList.toggle('full', full);
    this.el.classList.toggle('dock-below', below);
    this.el.classList.toggle('keyboard', !!keyboard);
    const back = below ? this.strings.panelBelowView : this.strings.panelSideView;
    this.toggleButton.title = full ? back : this.strings.panelFullView;
    const s = this.el.style;
    // Reading it lays the page out, the boxes just changed included, and a
    // drag, whose every step would, never moves it.
    if (!this._held) this._origin = { left: this.area.offsetLeft, top: this.area.offsetTop };
    s.left = `${this._origin.left + box.left}px`;
    s.top = `${this._origin.top + box.top}px`;
    s.width = `${box.width}px`;
    s.height = `${box.height}px`;
    s.setProperty('--pane-header', `${header}px`);
    this.el.hidden = false;
  }

  // Keeps the viewer at its size while the panel's own changes (on), so a
  // drag does not lay out a large diff or a framed page at every step; off
  // gives it the panel's size again.
  holdSize(on) {
    this._held = on;
    const s = this.body.style;
    const [width, height] = on ? [this.body.offsetWidth, this.body.offsetHeight] : [];
    s.width = on ? `${width}px` : '';
    s.height = on ? `${height}px` : '';
    s.flex = on ? 'none' : '';
  }

  hide() {
    this._unpark(false);
    this.el.hidden = true;
    this._dispose();
  }

  // Out of sight with its viewer kept, when seq is the mounted one; else as
  // hide().
  park(seq) {
    if (this.el.hidden || seq !== this.seq) {
      this.hide();
      return;
    }
    if (this.parked) return;
    this.parked = true;
    this.el.classList.add('parked');
    if (this.handle && this.handle.pause) this.handle.pause();
  }

  // Back from parking; resume: whether the viewer goes on (a show), or is
  // about to be disposed or replaced (a hide or a new mount).
  _unpark(resume) {
    if (!this.parked) return;
    this.parked = false;
    this.el.classList.remove('parked');
    if (resume && this.handle && this.handle.resume) this.handle.resume();
  }

  // Whether the panel is on screen: shown and not parked.
  shown() {
    return !this.el.hidden && !this.parked;
  }

  focus() {
    this.el.focus({ preventScroll: true });
  }

  contains(el) {
    return !!el && this.el.contains(el);
  }

  async _mount(state) {
    this._unpark(false);
    this._dispose();
    const token = {};
    this.token = token;
    this.seq = state.seq;
    this.mounted = { viewer: state.viewer, pane: state.pane };
    this.body.replaceChildren();
    this.body.className = `panel-body viewer-${state.viewer}`;
    this.title.textContent = state.viewer;
    this.subtitle.textContent = '';
    this.refreshButton.hidden = true;
    this.closeButton.hidden = state.viewer === PINNED_VIEWER;
    const live = () => this.token === token;
    const pane = state.pane;
    const files = this.files;
    const api = {
      setSubtitle: (text) => { if (live()) this.subtitle.textContent = String(text); },
      run: (job) => (live() ? this.onRun(job) : Promise.reject(new Error('the panel closed'))),
      close: () => { if (live()) this.onClose(); },
      setNav: (nav) => { if (live()) this._setNav(nav); },
      setAction: (action) => { if (live()) this._setAction(action); },
      links: {
        press: (url, button) => { if (live()) this.onLink(pane, String(url), button); },
        external: (url) => { if (live()) this.onExternal(String(url)); },
        info: (url) => (live() ? this.onLinkInfo(String(url)) : new Promise(() => {})),
      },
      files: {
        text: (path) => (live() && files ? files.text(path) : Promise.resolve({ status: 'failed', reason: 'the panel closed' })),
        picture: (note, ref) => (files ? files.picture(note, ref) : ''),
        page: (path, stamp, scroll) => (files ? files.page(path, stamp, scroll) : ''),
      },
      paneFolder: () => (live() ? this.onPaneFolder(pane) : Promise.resolve(null)),
      copy: (text) => { if (live()) this.onCopy(String(text)); },
      releaseKeyboard: () => { if (live()) this.onReleaseKeyboard(); },
    };
    const r = await this.loader.mount(state.viewer, this.body, { text: state.text, pane: state.pane }, api);
    if (this.token !== token) {
      if (r.ok) r.handle.dispose();
      return;
    }
    if (!r.ok) {
      this.onFailed(state.viewer, r.error);
      return;
    }
    this.handle = r.handle;
    this.title.textContent = r.title;
    this.refreshButton.hidden = !r.handle.refresh;
  }

  // The viewer's dispose runs while its API still works, so it can start one
  // last job; the API goes silent right after.
  _dispose() {
    this.seq = null;
    this.mounted = null;
    this.refreshButton.hidden = true;
    this.closeButton.hidden = false;
    this._setNav(null);
    this._setAction(null);
    // The next viewer gets the panel's own size, in the middle of a drag too.
    this.holdSize(false);
    const h = this.handle;
    this.handle = null;
    if (h) {
      try {
        h.dispose();
      } catch {
        // a viewer's dispose that throws leaves nothing to undo here
      }
    }
    this.token = null;
  }

  // ← and → at the header's start: hidden for null, else shown with each
  // button disabled when it has nowhere to go.
  _setNav(nav) {
    this._nav = nav || null;
    this.nav.hidden = !nav;
    if (!nav) return;
    this.backButton.disabled = !nav.back;
    this.forwardButton.disabled = !nav.forward;
  }

  // The named button before ↻: hidden for null, else its label (textContent)
  // and its title, for a label the header cuts short.
  _setAction(action) {
    this._action = action || null;
    this.actionButton.hidden = !action;
    if (!action) return;
    this.actionButton.textContent = String(action.label);
    this.actionButton.title = String(action.label);
  }
}
