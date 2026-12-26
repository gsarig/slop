// Dropdown: a box the page opens under something pressed, on the overlay
// layer: its place, its closing on Escape or q, and a close that runs once. A
// ticket's lifecycle table (lifecycle.js) and the resource report
// (resource-view.js) open through it; view.js closes it on a press outside.

// Kept between the box and the window's edge, in CSS pixels, as menu.js.
const EDGE = 4;

// Puts `el` (focusable) on `layer`, its top right at `at` ({ x, y }, window
// pixels), kept inside the window. onClose() runs once, when it closes.
// Returns its handle { el, focus(), close() }.
export function openDropdown(doc, el, layer, at, onClose) {
  let closed = false;
  const handle = {
    el,
    focus: () => el.focus(),
    close: () => {
      if (closed) return;
      closed = true;
      el.remove();
      onClose();
    },
  };
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' && e.key !== 'q') return;
    e.preventDefault();
    e.stopPropagation();
    handle.close();
  });
  layer.append(el);
  const w = doc.documentElement.clientWidth;
  const h = doc.documentElement.clientHeight;
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(EDGE, Math.min(at.x - r.width, w - r.width - EDGE))}px`;
  el.style.top = `${Math.max(EDGE, Math.min(at.y, h - r.height - EDGE))}px`;
  el.focus();
  return handle;
}
