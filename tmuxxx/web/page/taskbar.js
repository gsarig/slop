// Windows' taskbar under the app, as a fresh Windows 11 has it, with the app's
// own icon as the window in use. Only a picture: nothing in it can be clicked.
// The icons in taskbar/ are simple drawings, but for the app's, which is its
// real one.
import { SITE } from './site.js';

const PINNED = ['start', 'search', 'tasks', 'files', 'browser', 'store', 'app'];
const TRAY = ['network', 'sound'];
// The demo's day stands at the same time (demo/reports/dates.js).
const TIME = '11:52';

const icon = (name) => Object.assign(document.createElement('img'), { src: `page/taskbar/${name}.svg`, alt: '' });
const holder = (className, ...children) => {
  const e = Object.assign(document.createElement('span'), { className });
  e.append(...children);
  return e;
};

export function taskbar() {
  const e = Object.assign(document.createElement('div'), { className: 'taskbar', role: 'img', ariaLabel: SITE.taskbarAlt });
  e.append(...PINNED.map((name) => holder(name === 'app' ? 'open' : '', icon(name))), holder('tray', ...TRAY.map(icon), TIME));
  return e;
}
