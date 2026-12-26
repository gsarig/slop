// Page entry: the app's own view, theme, terminals and viewers, with the demo
// session behind them where the app has tmux and its Windows host.
//
// live.html?at=<feature> starts where that feature's file says (web/features).
// The app runs inside a page here, so three things the app does with a whole
// window are held back: a terminal takes the keyboard only once the visitor
// has given it to this frame, and Tab and the mouse wheel pass a terminal by.

import { View } from '../src/view.js';
import { ViewerLoader } from '../src/viewers.js';
import { checkPanelConfig } from '../src/panel-layout.js';
import { checkTheme } from '../src/theme.js';
import { PaneTerminal, measureCell } from '../src/pane-terminal.js';
import { FEATURES } from '../features/index.js';
import { SITE } from '../page/site.js';
import { Bubble } from './bubble.js';
import { DemoSession } from './session.js';

document.title = SITE.name;
document.querySelector('#titlebar .name').textContent = SITE.name;

// Listened for before the view, which gives a terminal the keyboard on these
// same events. A press counts by itself: the view prevents its default, so it
// may bring no focus event.
let given = false;
const give = () => { given = true; };
window.addEventListener('focus', give);
window.addEventListener('mousedown', give, true);

class GuestTerminal extends PaneTerminal {
  // A press inside a report's own frame brings neither event here, but the
  // document then has the focus.
  focus() {
    if (given || document.hasFocus()) super.focus();
  }
}

// Neither is default-prevented, so the browser moves the focus and scrolls
// the page as anywhere else. The demo's sessions use neither.
const passBy = (e) => {
  if (e.target.closest('.xterm')) e.stopImmediatePropagation();
};
window.addEventListener('keydown', (e) => { if (e.key === 'Tab') passBy(e); }, true);
window.addEventListener('wheel', passBy, { capture: true, passive: true });

// The settings the app runs with.
const FONT = { family: 'CaskaydiaMono Nerd Font', size: 12.5, weight: 300, lineHeight: 1.2 };

const json = (file) => fetch(file).then((r) => r.json());
const [strings, panelFile, themeFile] = await Promise.all([json('strings.json'), json('panel.json'), json('themes/theme-1.json')]);
await Promise.all(['300', 'bold'].map((w) => document.fonts.load(`${w} ${FONT.size}px "${FONT.family}"`)));

const log = (line) => console.debug(line);
const theme = checkTheme(themeFile);
const panelConfig = checkPanelConfig(panelFile);
const view = new View(document, strings, log);
const viewers = new ViewerLoader({ doc: document, log });
// The app's host serves the reports from their own origin; here they are
// plain files, kept apart by the frame's sandbox alone.
view.usePanel(viewers, panelConfig, {
  page: (path, stamp, scroll) => `demo/reports${path}.html?v=${stamp}#y=${scroll}`,
  text: (path) => session.fileText(path),
});
view.applyTheme(theme, FONT);
view.setCellSize(await measureCell(FONT, theme, log));

const bubble = new Bubble();
const session = new DemoSession({
  view, viewers, panelConfig, strings,
  // A card is pressed inside the report's own frame.
  notice: (name, notice) => bubble.show(notice, name === 'card' ? document.querySelector('.panel-title') : undefined),
  createTerminal: (id, input) => new GuestTerminal(id, input, { font: FONT, theme, log, strings, openLink: (url, button) => session.pressLink(id, url, button) }),
  still: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
});
Object.assign(view.handlers, {
  clickTab: (id) => session.clickTab(id),
  clickPane: (id) => session.clickPane(id),
  sidebarClick: (action) => session.sidebarClick(action),
  dragDivider: (...args) => session.dragDivider(...args),
  rightClick: (hit) => session.rightClick(hit),
  history: (back) => session.history(back),
  floatShell: () => session.floatShell(),
  moveFloat: (id, box) => session.moveFloat(id, box),
  openLink: (url) => session.openLink(url),
  externalLink: (url) => session.openLink(url),
  linkInfo: () => session.linkInfo(),
  toggleVoice: () => session.toggleVoice(),
  openViewer: (pane, viewer) => session.openViewer(pane, viewer),
  runJob: (job) => session.jobs.run(job),
  closePanel: () => session.closePanel(),
  togglePanel: () => session.togglePanel(),
  resizePanel: (seq, share) => session.resizePanel(seq, share),
  copyText: (text) => session.copy(text),
  newShell: (id) => session.newShell(id),
  openShell: (id) => session.openShell(id),
  closeShell: (id) => session.closeShell(id),
  reconnect: () => session.reconnect(),
  dropFiles: (id, files) => session.dropFiles(id, files),
  resized: () => session.render(),
});
const feature = FEATURES.find((f) => f.id === new URLSearchParams(window.location.search).get('at'));
if (feature) session.openAt(feature.start);
else session.start();

// Another screen scale or a browser zoom changes the cell, which is whole
// device pixels.
let dpr = window.devicePixelRatio;
window.addEventListener('resize', async () => {
  if (window.devicePixelRatio === dpr) return;
  dpr = window.devicePixelRatio;
  view.setCellSize(await measureCell(FONT, theme, log));
  session.render();
});
