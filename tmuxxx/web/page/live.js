// Live app: the one frame that runs it. It fits the window, scaled down where
// the app would get too narrow for its reports, and opens at a feature. In a
// narrow window no frame is loaded; the class `narrow` on the body says so to
// the stylesheet.
import { SITE } from './site.js';

const WIDE = window.matchMedia('(min-width: 1100px)');
const WIDTH = [1540, 1720];
// Room for the whole sidebar and both reports, so neither scrolls inside the
// app: the page does.
const HEIGHT = 1320;
const PAGE = 'live.html';

export class LiveApp {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'live';
    this.frame = document.createElement('iframe');
    this.frame.title = SITE.liveTitle;
    this.asked = false;
    this.frame.addEventListener('load', () => {
      if (this.asked) this.frame.contentWindow.focus();
      this.asked = false;
    });
    const width = () => this._width();
    WIDE.addEventListener('change', width);
    width();
    window.addEventListener('resize', () => this._fit());
  }

  // Loads the app once the window is first wide enough.
  _width() {
    document.body.classList.toggle('narrow', !WIDE.matches);
    if (!WIDE.matches) return;
    if (!this.frame.src) {
      this.frame.src = PAGE;
      this.el.append(this.frame);
    }
    this._fit();
  }

  _fit() {
    if (!WIDE.matches) return;
    const room = document.documentElement.clientWidth;
    const width = Math.min(WIDTH[1], Math.max(WIDTH[0], room));
    this.el.classList.toggle('floating', room > width);
    const scale = Math.min(1, room / width);
    Object.assign(this.frame.style, { width: `${width}px`, height: `${HEIGHT}px`, transform: `scale(${scale})` });
    Object.assign(this.el.style, { width: `${width * scale}px`, height: `${HEIGHT * scale}px` });
  }

  // Opens the app afresh at a feature, brings its top into view, or its bottom
  // for one low in the sidebar, and gives it the keyboard once it is there.
  // Replaced, so the Back button leaves the page.
  show({ id, start, live = PAGE }) {
    this.asked = true;
    this.frame.contentWindow.location.replace(new URL(`${live}?at=${id}`, document.baseURI));
    this.el.scrollIntoView({ block: start.low ? 'end' : 'start' });
  }
}
