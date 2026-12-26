// Highlight: a thin ring round one element with the rest of the page faded,
// in a layer of its own over the page, so the element is never touched. It
// knows nothing of what the element is or why it is marked; the caller calls
// show again when the element moves or is drawn anew. Markup is #highlight in
// index.html, styles in app.css.
export class Highlight {
  // layer: the #highlight element, holding the ring.
  constructor(layer) {
    this.layer = layer;
    this.ring = layer.firstElementChild;
  }

  // The ring on the element, where it is now.
  show(el) {
    const r = el.getBoundingClientRect();
    for (const side of ['left', 'top', 'width', 'height']) this.ring.style[side] = `${r[side]}px`;
    this.layer.hidden = false;
  }

  hide() {
    this.layer.hidden = true;
  }
}
