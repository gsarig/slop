// The one connector to svg-pan-zoom (3.6.1, its minified build vendored
// flat by scripts/vendor.mjs, which sets the svgPanZoom global): nothing
// else touches the global. Loaded with a <script> element beside Mermaid;
// diagram.js is its only caller. It hands back the few calls the diagram box
// needs, not the library's own object.

import { loadScript } from '../../src/script-loader.js';

const FILE = new URL('../../vendor/svg-pan-zoom.min.js', import.meta.url);

export function load(doc = globalThis.document) {
  return loadScript(FILE, doc);
}

// Zoom and pan on an SVG element: drag pans, + Reset − are the library's own
// controls, the wheel zooms only once wheel(true) is called.
export function attach(svg) {
  const pz = globalThis.svgPanZoom(svg, {
    zoomEnabled: true,
    mouseWheelZoomEnabled: false,
    controlIconsEnabled: true,
    fit: true,
    center: true,
    minZoom: 0.2,
    maxZoom: 20,
    zoomScaleSensitivity: 0.3,
  });
  return {
    resize: () => pz.resize(),
    fit: () => pz.fit(),
    center: () => pz.center(),
    zoom: (level) => pz.zoom(level),
    level: () => pz.getZoom(),
    realZoom: () => pz.getSizes().realZoom,
    wheel: (on) => (on ? pz.enableMouseWheelZoom() : pz.disableMouseWheelZoom()),
    destroy: () => pz.destroy(),
  };
}
