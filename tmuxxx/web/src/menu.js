// Menu: a tmux display-menu drawn by the page.
// actions.js gives the items already expanded and filtered; this draws them
// from index.html's #menu-template with textContent only, takes the keys
// tmux's menu.c takes, and reports a pick or a close. Styles in app.css.
//
// spec: { title, items: [{ name, key, greyed, alert, icon, tone } |
//   { separator: true }], first (start on the first item, for a key-opened
//   menu), pick(index), closed() }. icon (drawn in the terminal font) and
//   tone (a .tone-<name> class) are optional, for the pane header's "⋯" list.
//   The menu is its own handle: key(name) for queued keys, close().

import { keyEventName } from './keys.js';

const CLOSE_KEYS = new Set(['Escape', 'q', 'C-c', 'C-g']);
// Kept between the menu and the window's edge, in CSS pixels.
const EDGE = 4;

export class Menu {
  // template: the <template> holding one .menu with its .menu-item and
  // .menu-separator pieces; layer: the element it opens in; at: { x, y },
  // the window point its top left goes to, moved to stay inside the window.
  constructor(doc, template, layer, spec, at, onClose) {
    this.spec = spec;
    this.closed = false;
    this.onClose = onClose || (() => {});
    const piece = (name) => template.content.querySelector(`template[data-piece="${name}"]`).content.firstElementChild;
    this.el = template.content.querySelector('.menu').cloneNode(true);
    const title = this.el.querySelector('.menu-title');
    title.textContent = spec.title || '';
    title.hidden = !spec.title;
    const list = this.el.querySelector('.menu-items');
    // A list with any icon gives every row the icon column, empty where an
    // item has none, so the names line up; a list without icons (tmux's own
    // menus) has no column at all.
    const iconColumn = spec.items.some((item) => !item.separator && item.icon);
    this.rows = spec.items.map((item, i) => {
      if (item.separator) return list.appendChild(piece('separator').cloneNode(true));
      const row = piece('item').cloneNode(true);
      row.querySelector('.menu-name').textContent = item.name;
      row.querySelector('.menu-key').textContent = item.key || '';
      const icon = row.querySelector('.menu-icon');
      icon.textContent = item.icon || '';
      icon.hidden = !iconColumn;
      if (item.tone) icon.classList.add(`tone-${item.tone}`);
      row.classList.toggle('greyed', !!item.greyed);
      row.classList.toggle('alert', !!item.alert && !item.greyed);
      row.addEventListener('mousemove', () => {
        if (this._selectable(i)) this._highlight(i);
      });
      row.addEventListener('click', () => {
        if (this._selectable(i)) this.spec.pick(i);
      });
      return list.appendChild(row);
    });
    this.current = -1;
    if (spec.first) this._highlight(this._next(-1, 1));
    this.el.addEventListener('keydown', (e) => {
      const { action, name } = keyEventName(e);
      if (action.action === 'pass') return;
      e.preventDefault();
      if (name) this.key(name);
    });
    layer.append(this.el);
    this._place(doc, at);
    this.el.focus();
  }

  focus() {
    this.el.focus();
  }

  // As menu.c: the items' own keys first, then moving, Enter and closing.
  key(name) {
    if (this.closed) return;
    const hit = this.spec.items.findIndex((it, i) => this._selectable(i) && it.key === name);
    if (hit !== -1) {
      this.spec.pick(hit);
      return;
    }
    if (name === 'Down') this._highlight(this._next(this.current, 1));
    else if (name === 'Up') this._highlight(this._next(this.current, -1));
    else if (name === 'Home' || name === 'g') this._highlight(this._next(-1, 1));
    else if (name === 'End' || name === 'G') this._highlight(this._next(this.spec.items.length, -1));
    else if (name === 'Enter') {
      if (this.current !== -1) this.spec.pick(this.current);
    } else if (CLOSE_KEYS.has(name)) {
      this.close();
      this.spec.closed();
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.el.remove();
    this.onClose();
  }

  _selectable(i) {
    const it = this.spec.items[i];
    return !!it && !it.separator && !it.greyed;
  }

  // The next selectable item from `from` in direction `d`, wrapping; -1 if none.
  _next(from, d) {
    const n = this.spec.items.length;
    for (let step = 1, i = from; step <= n; step++) {
      i = (((i + d) % n) + n) % n;
      if (this._selectable(i)) return i;
    }
    return -1;
  }

  _highlight(i) {
    if (this.current !== -1 && this.rows[this.current]) this.rows[this.current].classList.remove('current');
    this.current = i;
    if (i !== -1 && this.rows[i]) {
      this.rows[i].classList.add('current');
      this.rows[i].scrollIntoView({ block: 'nearest' });
    }
  }

  _place(doc, at) {
    const w = doc.documentElement.clientWidth;
    const h = doc.documentElement.clientHeight;
    const r = this.el.getBoundingClientRect();
    this.el.style.left = `${Math.max(EDGE, Math.min(at.x, w - r.width - EDGE))}px`;
    this.el.style.top = `${Math.max(EDGE, Math.min(at.y, h - r.height - EDGE))}px`;
  }
}
