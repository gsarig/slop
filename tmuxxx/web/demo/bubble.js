// Bubble: says, next to what was just pressed, what the app would do there,
// with a link to the page's section about it. It stays until it is closed or
// something else is pressed.

const GAP = 12;
const EDGE = 8;
// Where the arrow sits when nothing is in the bubble's way.
const ARROW = 30;

const clamp = (value, max) => Math.max(EDGE, Math.min(value, max - EDGE));

export class Bubble {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'bubble';
    this.el.hidden = true;
    this.el.setAttribute('role', 'status');
    document.body.append(this.el);
    // The button pressed, or the spot in a terminal's text.
    const press = (e) => {
      if (this.el.contains(e.target)) return;
      this.hide();
      const button = e.target.closest('button');
      this.pressed = button || { getBoundingClientRect: () => new DOMRect(e.clientX, e.clientY) };
    };
    window.addEventListener('mousedown', press, true);
    // From the keyboard a click comes alone, with no count.
    window.addEventListener('click', (e) => { if (!e.detail) press(e); }, true);
  }

  // notice: scene.js's NOTICES. beside: the element it belongs to, for a press
  // inside a report's own frame, which is not heard here.
  show({ title, text, note, more, section }, beside = this.pressed) {
    const add = (tag, props) => Object.assign(document.createElement(tag), props);
    const close = add('button', { type: 'button', className: 'bubble-close', textContent: '✕', ariaLabel: 'Close', onclick: () => this.hide() });
    const words = add('p', { textContent: text });
    if (title) words.prepend(add('strong', { textContent: title }), ' ');
    this.el.replaceChildren(close, words);
    if (note) this.el.append(add('p', { className: 'bubble-note', textContent: note }));
    if (more) this.el.append(add('a', { textContent: `${more} ↓`, target: '_parent', href: new URL(`#${section}`, window.parent.location.href).href }));
    this.el.hidden = false;
    this._place(beside.getBoundingClientRect());
  }

  hide() {
    this.el.hidden = true;
  }

  // Right of what is in the sidebar, else under it, or over it near the
  // window's bottom.
  _place(at) {
    const { offsetWidth: w, offsetHeight: h } = this.el;
    const [x, y] = [at.left + at.width / 2, at.top + at.height / 2];
    const { right: sidebar } = document.querySelector('.sidebar').getBoundingClientRect();
    const right = x < sidebar;
    const over = !right && at.bottom + GAP + h > window.innerHeight;
    const left = right ? at.right + GAP : clamp(x - ARROW, window.innerWidth - w);
    const top = right ? clamp(y - ARROW, window.innerHeight - h) : over ? at.top - GAP - h : at.bottom + GAP;
    this.el.dataset.side = right ? 'right' : over ? 'over' : 'under';
    this.el.style.left = `${left}px`;
    this.el.style.top = `${top}px`;
    this.el.style.setProperty('--arrow', `${right ? y - top : x - left}px`);
  }
}
