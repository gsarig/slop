// tmux's layouts: parse the classic string or the JSON one (what a control
// client gets once it sets the new-layouts flag) into a tree of the tiled
// panes, list the dividers between them, move a divider by whole cells and
// write the tree back in the classic format with tmux's checksum, for
// `select-layout` (which keeps floating panes as they are for a classic
// string, layout-custom.c).
//
// A cell is { kind, w, h, x, y } plus `id` ('%<n>') for a pane, or `children`
// for a container: kind 'h' lays its children out left to right ({...} in the
// string), 'v' top to bottom ([...]). Siblings are separated by one cell, the
// divider tmux draws between them.

// layout_checksum in layout-custom.c, over the string after "xxxx,".
export function checksum(body) {
  let csum = 0;
  for (let i = 0; i < body.length; i++) {
    csum = ((csum >> 1) + ((csum & 1) << 15)) & 0xffff;
    csum = (csum + body.charCodeAt(i)) & 0xffff;
  }
  return csum;
}

export function parseLayout(layout) {
  const m = /^[0-9a-f]{4},(.*)$/.exec(layout);
  if (!m) throw new Error(`layout: no checksum in "${layout}"`);
  const s = m[1];
  let i = 0;

  const num = () => {
    const start = i;
    while (i < s.length && s[i] >= '0' && s[i] <= '9') i++;
    if (start === i) throw new Error(`layout: number expected at ${start} in "${s}"`);
    return Number(s.slice(start, i));
  };
  const expect = (ch) => {
    if (s[i] !== ch) throw new Error(`layout: "${ch}" expected at ${i} in "${s}"`);
    i++;
  };

  const cell = () => {
    const w = num();
    expect('x');
    const h = num();
    expect(',');
    const x = num();
    expect(',');
    const y = num();
    if (s[i] === ',' && s[i + 1] >= '0' && s[i + 1] <= '9') {
      i++;
      return { kind: 'pane', w, h, x, y, id: `%${num()}` };
    }
    if (s[i] === '{' || s[i] === '[') {
      const close = s[i] === '{' ? '}' : ']';
      const kind = s[i] === '{' ? 'h' : 'v';
      i++;
      const children = [cell()];
      while (s[i] === ',') {
        i++;
        children.push(cell());
      }
      expect(close);
      return { kind, w, h, x, y, children };
    }
    throw new Error(`layout: pane id or container expected at ${i} in "${s}"`);
  };

  const root = cell();
  if (i !== s.length) throw new Error(`layout: trailing text at ${i} in "${s}"`);
  return root;
}

// The JSON (v2) layout, {"V":2,"L":<cell>}: a cell has t ('h', 'v' or 'p'),
// w, h, x, y, and c (children) or, for a pane, I ('%<n>') and z when it is
// floating (0 is the topmost, as tmux draws them). Floating panes sit in the
// tree among tiled siblings, so they are taken out and every container left
// with one child is replaced by that child, as tmux does when it writes the
// classic string (layout_custom_copy_layout).
function fromJson(layout) {
  let doc;
  try {
    doc = JSON.parse(layout);
  } catch (err) {
    throw new Error(`layout: bad JSON in "${layout}": ${err.message}`);
  }
  if (!doc || doc.V !== 2 || !doc.L) throw new Error(`layout: not a version 2 layout: "${layout}"`);
  const floats = [];
  const num = (cell, k) => {
    if (!Number.isInteger(cell[k])) throw new Error(`layout: "${k}" missing in "${layout}"`);
    return cell[k];
  };
  const walk = (cell) => {
    const geo = { w: num(cell, 'w'), h: num(cell, 'h'), x: num(cell, 'x'), y: num(cell, 'y') };
    if (cell.t === 'p') {
      if (typeof cell.I !== 'string' || !/^%\d+$/.test(cell.I)) throw new Error(`layout: pane without an id in "${layout}"`);
      if (Number.isInteger(cell.z)) {
        floats.push({ paneId: cell.I, z: cell.z });
        return null;
      }
      return { kind: 'pane', ...geo, id: cell.I };
    }
    if ((cell.t !== 'h' && cell.t !== 'v') || !Array.isArray(cell.c)) throw new Error(`layout: bad cell in "${layout}"`);
    const children = cell.c.map(walk).filter(Boolean);
    if (children.length === 0) return null;
    if (children.length === 1) return children[0];
    return { kind: cell.t, ...geo, children };
  };
  const tiled = walk(doc.L);
  if (tiled) {
    tiled.x = 0;
    tiled.y = 0;
  }
  floats.sort((a, b) => a.z - b.z);
  return { tiled, floats };
}

// Either format: { tiled, floats }, where tiled is parseLayout's tree of the
// tiled panes (null when every pane floats) and floats lists the floating
// panes as { paneId, z }, topmost first. A classic string has no floats.
export function parseAnyLayout(layout) {
  const s = String(layout).trimStart();
  if (s.startsWith('{')) return fromJson(s);
  return { tiled: parseLayout(s), floats: [] };
}

function body(cell) {
  const head = `${cell.w}x${cell.h},${cell.x},${cell.y}`;
  if (cell.kind === 'pane') return `${head},${cell.id.slice(1)}`;
  const [open, close] = cell.kind === 'h' ? ['{', '}'] : ['[', ']'];
  return head + open + cell.children.map(body).join(',') + close;
}

export function serializeLayout(root) {
  const b = body(root);
  return `${checksum(b).toString(16).padStart(4, '0')},${b}`;
}

// Panes in tree order, each { id, x, y, w, h }.
export function layoutPanes(root) {
  const out = [];
  const walk = (c) => {
    if (c.kind === 'pane') out.push({ id: c.id, x: c.x, y: c.y, w: c.w, h: c.h });
    else c.children.forEach(walk);
  };
  walk(root);
  return out;
}

// Every divider: { path, index, vertical, x, y, length, depth }, where path
// leads from the root to the container and index is the child left of (or
// above) the divider. A vertical divider is the column between two side by
// side cells.
export function listDividers(root) {
  const out = [];
  const walk = (c, path) => {
    if (c.kind === 'pane') return;
    for (let i = 0; i + 1 < c.children.length; i++) {
      const a = c.children[i];
      if (c.kind === 'h') {
        out.push({ path, index: i, vertical: true, x: a.x + a.w, y: c.y, length: c.h, depth: path.length });
      } else {
        out.push({ path, index: i, vertical: false, x: c.x, y: a.y + a.h, length: c.w, depth: path.length });
      }
    }
    c.children.forEach((child, i) => walk(child, [...path, i]));
  };
  walk(root, []);
  return out;
}

// The narrowest piece of a split handle kept, in pixels: a thinner one is
// too small to grab.
const MIN_SEGMENT = 4;

// A divider's drag handle as pieces { left, top, width, height }, from its
// whole box in the pane area's pixels (geometry.js). A horizontal handle
// covers the header row of the panes below it, and one divider can run under
// several headers (one pane above two side by side): the handle is cut
// around `boxes`, the pixel boxes of the headers' clickable items, so those
// take hovers and clicks and the rest of the row still drags. Boxes off the
// handle's rows or span are ignored; pieces under MIN_SEGMENT pixels wide are
// dropped. A vertical handle stays whole.
export function splitDivider(handle, vertical, boxes) {
  const { left, top, width, height } = handle;
  if (vertical) return [{ left, top, width, height }];
  const right = left + width;
  const cuts = (boxes || [])
    .filter((b) => b.top < top + height && b.top + b.height > top && b.left < right && b.left + b.width > left)
    .map((b) => [Math.max(left, b.left), Math.min(right, b.left + b.width)])
    .sort((a, b) => a[0] - b[0]);
  const out = [];
  let x = left;
  for (const [from, to] of cuts) {
    if (from - x >= MIN_SEGMENT) out.push({ left: x, top, width: from - x, height });
    x = Math.max(x, to);
  }
  if (right - x >= MIN_SEGMENT) out.push({ left: x, top, width: right - x, height });
  return out;
}

const MIN = 2;

// How many cells a cell can give up at one edge along an axis ('w' or 'h').
function slack(cell, dim, atEnd) {
  if (cell.kind === 'pane') return cell[dim] - MIN;
  const along = (cell.kind === 'h') === (dim === 'w');
  if (!along) return Math.min(...cell.children.map((c) => slack(c, dim, atEnd)));
  return slack(atEnd ? cell.children[cell.children.length - 1] : cell.children[0], dim, atEnd);
}

// Grows (delta > 0) or shrinks a cell at its far edge, along with every
// descendant that touches that edge.
function resizeEnd(cell, dim, delta) {
  cell[dim] += delta;
  if (cell.kind === 'pane') return;
  const along = (cell.kind === 'h') === (dim === 'w');
  if (!along) cell.children.forEach((c) => resizeEnd(c, dim, delta));
  else resizeEnd(cell.children[cell.children.length - 1], dim, delta);
}

// Moves a cell's near edge by delta (positive moves it right or down, which
// shrinks the cell).
function resizeStart(cell, dim, pos, delta) {
  cell[pos] += delta;
  cell[dim] -= delta;
  if (cell.kind === 'pane') return;
  const along = (cell.kind === 'h') === (dim === 'w');
  if (!along) cell.children.forEach((c) => resizeStart(c, dim, pos, delta));
  else resizeStart(cell.children[0], dim, pos, delta);
}

// Returns a new tree with the divider moved by `delta` cells (right or down
// when positive), clamped so every pane along it keeps at least 2 cells.
export function moveDivider(root, divider, delta) {
  const tree = structuredClone(root);
  let container = tree;
  for (const i of divider.path) container = container.children[i];
  const a = container.children[divider.index];
  const b = container.children[divider.index + 1];
  const [dim, pos] = divider.vertical ? ['w', 'x'] : ['h', 'y'];
  let d = Math.trunc(delta);
  if (d > 0) d = Math.min(d, Math.max(0, slack(b, dim, false)));
  if (d < 0) d = -Math.min(-d, Math.max(0, slack(a, dim, true)));
  if (d === 0) return tree;
  resizeEnd(a, dim, d);
  resizeStart(b, dim, pos, d);
  return tree;
}
