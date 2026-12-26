// The one connector to Mermaid (10.9.8, its one browser build vendored flat
// by scripts/vendor.mjs as mermaid.min.js, which sets the mermaid global):
// nothing else touches the global. Loaded with a <script> element on the
// first diagram, never by index.html, so a note without one costs nothing.
// diagram.js is its only caller.

import { loadScript } from '../../src/script-loader.js';

const FILE = new URL('../../vendor/mermaid.min.js', import.meta.url);

export function load(doc = globalThis.document) {
  return loadScript(FILE, doc);
}

// Mermaid's settings (diagram.js builds them from the theme), set before
// each batch of drawing, since the theme's colours may have changed.
export function configure(settings) {
  globalThis.mermaid.initialize(settings);
}

// A diagram's text into its SVG markup; rejects with Mermaid's message on a
// diagram it cannot read. id must be unique on the page. A failed render
// leaves Mermaid's scratch element ('d' + id, holding its error picture) in
// the page's body, where it can push the whole page out of place: it is
// removed before the error goes on.
export async function render(id, text, doc = globalThis.document) {
  try {
    const out = await globalThis.mermaid.render(id, text);
    return out.svg;
  } catch (err) {
    const left = doc && doc.getElementById('d' + id);
    if (left) left.remove();
    throw err;
  }
}
