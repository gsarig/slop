// Pairs: a Claude session and its own shell (the pane option @session_shell)
// in a tab's tree of tiled panes (layout.js). Pure, no DOM.

const extent = (kind) => (kind === 'h' ? 'w' : 'h');
const place = (kind) => (kind === 'h' ? 'x' : 'y');

// The tree without the cells of the shells in `shells` that are not in `live`
// (a Set of pane ids): the cell before each one in its container, or the one
// after it when it was the first, takes its room, as tmux gives it, so every
// other pane keeps its size. Null when nothing is left; the same tree when
// every shell lives.
export function foldGone(tree, live, shells) {
  const gone = new Set(shells.filter((id) => !live.has(id)));
  if (!gone.size || !tree) return tree;
  const fold = (node) => {
    if (node.kind === 'pane') return gone.has(node.id) ? null : node;
    let start = node[place(node.kind)];
    const kids = [];
    let spare = 0;
    for (const c of node.children) {
      const kept = fold(c);
      const size = c[extent(node.kind)] + 1;
      if (!kept && kids.length) kids.push(grow(kids.pop(), node.kind, size, 'end'));
      else if (!kept) spare += size;
      else if (spare) {
        kids.push(grow(kept, node.kind, spare, 'start', start));
        spare = 0;
      } else kids.push(kept);
    }
    if (!kids.length) return null;
    return kids.length === 1 ? kids[0] : { ...node, children: kids };
  };
  return fold(tree);
}

// The cell `cells` larger along `kind`, at its end or its start (then from
// position `at` on). In a container that runs the same way only the child on
// that side grows.
function grow(node, kind, cells, side, at) {
  const out = { ...node, [extent(kind)]: node[extent(kind)] + cells };
  if (side === 'start') out[place(kind)] = at;
  if (node.kind === 'pane') return out;
  const last = side === 'end' ? node.children.length - 1 : 0;
  out.children = node.children.map((c, i) => (node.kind !== kind || i === last ? grow(c, kind, cells, side, at) : c));
  return out;
}

// The pairs drawn in one frame: of `pairs` ({ session, shell }, pane ids),
// the ones whose cells follow each other in one container, session first, each
// with `way`, that container's kind. A pair swapped apart by hand is left out.
export function joinedPairs(tree, pairs) {
  const out = [];
  const walk = (node) => {
    if (node.kind === 'pane') return;
    node.children.forEach((c, i) => {
      const next = node.children[i + 1];
      const pair = next && pairs.find((p) => p.session === c.id && p.shell === next.id);
      if (pair) out.push({ session: pair.session, shell: pair.shell, way: node.kind });
      walk(c);
    });
  };
  if (tree) walk(tree);
  return out;
}

// The tree with each joined pair as one cell, the session's id over the room
// of both, so a tab is sized and placed as if the shell were not there. The
// same tree without any.
export function mergePairs(tree, joined) {
  if (!joined.length) return tree;
  const shells = new Set(joined.map((p) => p.shell));
  const merge = (node) => {
    if (node.kind === 'pane') return node;
    const kids = [];
    for (const c of node.children) {
      if (shells.has(c.id)) kids.push(grow(kids.pop(), node.kind, c[extent(node.kind)] + 1, 'end'));
      else kids.push(merge(c));
    }
    return kids.length === 1 ? kids[0] : { ...node, children: kids };
  };
  return merge(tree);
}
