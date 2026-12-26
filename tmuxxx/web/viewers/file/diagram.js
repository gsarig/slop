// The diagram box: one Mermaid block of a shown note drawn in the app's
// look, with zoom and pan. A port of a diagram kit made for web pages,
// copied rather than loaded because the kit fetches its libraries from a CDN
// the page's policy blocks. Kept
// from the kit: Mermaid's settings, the size rule, the fit that never
// enlarges, the node classes and the controls. Changed: the colours come
// from the app's theme variables, ⛶ fills the panel's body rather than the
// window, and the wheel zooms only while the box fills the panel (in the
// note, the wheel scrolls the note).
//
// It is the only caller of the Mermaid and svg-pan-zoom connectors, so
// neither connector holds the other library.

import * as mermaid from './mermaid.js';
import * as panzoom from './panzoom.js';
import { fill } from '../../src/words.js';

// Tallest a box gets, as a share of the panel body's height; a smaller
// diagram gets a box its own height, so it is never blown up.
const MAX_HEIGHT_SHARE = 0.8;
// Below this, a box would be too short to use the zoom buttons comfortably.
const MIN_HEIGHT_PX = 220;
const PADDING_PX = 24;
// The share of the accent colour in the secondary fill, over the island.
const SECONDARY_MIX = 0.18;

let drawn = 0;

// Both libraries, once per page (the Script loader keeps each load).
export function load(doc) {
  return Promise.all([mermaid.load(doc), panzoom.load(doc)]);
}

// A CSS colour (#rgb, #rrggbb, rgb() or rgba()) as [r, g, b], or null.
function rgb(colour) {
  const c = String(colour).trim();
  let m = /^#([0-9a-f]{3})$/i.exec(c);
  if (m) return [...m[1]].map((h) => parseInt(h + h, 16));
  m = /^#([0-9a-f]{6})/i.exec(c);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(c);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

// share of a over b, as #rrggbb, since Mermaid takes plain colours only.
function mix(a, b, share) {
  const x = rgb(a);
  const y = rgb(b);
  if (!x || !y) return b;
  return '#' + x.map((v, i) => Math.round(v * share + y[i] * (1 - share)).toString(16).padStart(2, '0')).join('');
}

// Mermaid's settings: the kit's, with the kit's tokens read from the app's
// theme variables on the panel's body.
export function settings(body) {
  const style = getComputedStyle(body);
  const v = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
  const island = v('--island', '#2b2d30');
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    themeVariables: {
      fontFamily: style.fontFamily || 'system-ui, sans-serif',
      fontSize: '14px',
      background: island,
      textColor: v('--text', '#dfe1e5'),
      mainBkg: v('--chip', '#34363b'),
      primaryColor: v('--chip', '#34363b'),
      primaryTextColor: v('--text', '#dfe1e5'),
      primaryBorderColor: v('--tab-ring', '#4c5058'),
      nodeBorder: v('--tab-ring', '#4c5058'),
      lineColor: v('--muted', '#8c8f96'),
      clusterBkg: v('--raise', '#2f3135'),
      clusterBorder: v('--line', '#393b40'),
      titleColor: v('--text', '#dfe1e5'),
      edgeLabelBackground: island,
      secondaryColor: mix(v('--info', '#6b9bf2'), island, SECONDARY_MIX),
      tertiaryColor: v('--raise', '#2f3135'),
    },
    flowchart: { htmlLabels: true, curve: 'basis', useMaxWidth: false },
  };
}

const XLINK = 'http://www.w3.org/1999/xlink';

// Takes the address off every link in a drawn diagram (a node's `click ...
// href`), so a click on it does nothing. Left in place, a relative address
// would navigate the whole page away from the app, since it stays on the
// app's own origin and the host lets that through.
export function disarmLinks(root) {
  for (const a of root.querySelectorAll('a')) {
    a.removeAttribute('href');
    a.removeAttributeNS(XLINK, 'href');
    a.removeAttribute('target');
  }
}

// Fits the diagram to its box, but never past its natural size, which
// svg-pan-zoom's own fit would do to a small diagram.
function fitView(pz) {
  pz.resize();
  pz.fit();
  pz.center();
  if (pz.realZoom() > 1) {
    pz.zoom(pz.level() / pz.realZoom());
    pz.center();
  }
}

// Draws one <pre class="md-mermaid"> in place: a box with the diagram, or
// the failure's words. body is the panel's body (the scroll box), words the
// viewer's words. Resolves to { dispose() }.
export async function draw(pre, { body, words }) {
  const doc = pre.ownerDocument;
  const box = doc.createElement('div');
  box.className = 'fv-diagram';
  pre.replaceWith(box);
  let svgText;
  try {
    mermaid.configure(settings(body));
    svgText = await mermaid.render(`tmuxxx-file-diagram-${++drawn}`, pre.textContent);
  } catch (err) {
    box.className = 'fv-diagram-error';
    box.textContent = fill(words.diagramFailed, { message: String((err && err.message) || err) });
    return { dispose() {} };
  }
  if (!box.isConnected) return { dispose() {} };
  // Mermaid's own output (securityLevel strict), not the note's text.
  box.innerHTML = svgText;
  disarmLinks(box);
  const svg = box.querySelector('svg');
  const vb = svg.viewBox && svg.viewBox.baseVal;
  const natW = (vb && vb.width) || svg.getBBox().width;
  const natH = (vb && vb.height) || svg.getBBox().height;
  const boxW = box.clientWidth || natW;
  const maxH = body.clientHeight * MAX_HEIGHT_SHARE;
  const fits = natW <= boxW && natH + PADDING_PX <= maxH;
  box.style.height = `${Math.max(MIN_HEIGHT_PX, fits ? natH + PADDING_PX : maxH)}px`;
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.style.maxWidth = 'none';
  const pz = panzoom.attach(svg);
  fitView(pz);

  // ⛶: the box covers the panel's body where it is scrolled to, and the
  // body stops scrolling; ✕ or Esc puts it back.
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'fv-diagram-full';
  box.append(btn);
  const isFull = () => box.classList.contains('fv-full');
  const set = (full) => {
    box.classList.toggle('fv-full', full);
    body.classList.toggle('fv-noscroll', full);
    box.style.top = full ? `${body.scrollTop}px` : '';
    box.style.setProperty('--fv-full-height', `${body.clientHeight}px`);
    btn.textContent = full ? '✕' : '⛶';
    btn.title = full ? words.diagramBack : words.diagramFull;
    pz.wheel(full);
    fitView(pz);
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && isFull()) {
      e.preventDefault();
      e.stopPropagation();
      set(false);
    }
  };
  btn.addEventListener('click', () => set(!isFull()));
  doc.addEventListener('keydown', onKey, true);
  set(false);
  // The box's width follows the panel's (a drag of its edge, full view).
  const resized = new ResizeObserver(() => fitView(pz));
  resized.observe(box);
  return {
    dispose() {
      resized.disconnect();
      doc.removeEventListener('keydown', onKey, true);
      if (isFull()) body.classList.remove('fv-noscroll');
      try {
        pz.destroy();
      } catch {
        // the SVG may be gone with the note already
      }
    },
  };
}
