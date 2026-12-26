// Number overlay: voice mode's numbers, a small badge on each sidebar session
// and shell row on screen (at its right), then on each tab (at its left), in
// a layer of their own over the page, so nothing under them moves. Rows come
// first, top to bottom as shown, then the tabs left to right, so a session's
// number can be said without waiting for the badges. The view picks what is
// on screen and hands it here; voice.js keeps the targets this returns while
// the badges show. Markup is #number-template in index.html, styles in
// app.css (the theme's warn colour); the number is set with textContent.
// Badges can stand on some rows only, each with its usual number.

// What each number stands for, numbered from 1 in this order: rows
// ({ el, pane }) as { kind: 'pane', pane }, then tabs ({ el, id }) as
// { kind: 'tab', id }.
export function numberTargets(tabs, rows) {
  return [
    ...rows.map((r) => ({ kind: 'pane', pane: r.pane })),
    ...tabs.map((t) => ({ kind: 'tab', id: t.id })),
  ];
}

export class NumberOverlay {
  // layer: the #numbers element; template: #number-template.
  constructor(layer, template) {
    this.layer = layer;
    this.template = template;
  }

  // Badges over the given rows and tabs, where they are now, or only over the
  // rows of `panes` (a list), with the numbers they have among all; returns
  // all the targets in their numbers' order either way.
  show(tabs, rows, panes) {
    const badges = [];
    const place = (el, n, side) => {
      const r = el.getBoundingClientRect();
      const b = this.template.content.firstElementChild.cloneNode(true);
      b.textContent = String(n);
      b.classList.add(side);
      b.style.left = `${side === 'at-right' ? r.right : r.left}px`;
      b.style.top = `${r.top + r.height / 2}px`;
      badges.push(b);
    };
    rows.forEach((row, i) => {
      if (!panes || panes.includes(row.pane)) place(row.el, i + 1, 'at-right');
    });
    if (!panes) tabs.forEach((tab, i) => place(tab.el, rows.length + i + 1, 'at-left'));
    this.layer.replaceChildren(...badges);
    this.layer.hidden = !badges.length;
    return numberTargets(tabs, rows);
  }

  hide() {
    this.layer.replaceChildren();
    this.layer.hidden = true;
  }
}
