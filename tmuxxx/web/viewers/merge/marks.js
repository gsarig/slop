// Each column's line classes, from the blocks merge.py file returns
// (difflib's opcodes, [tag, i1, i2, j1, j2] from a to b). Pure.
//
// Left and right: a line this side changed against the base is `changed`,
// a line this side added `added`, and a line in a block both sides changed
// `conflict`. Middle: marker lines and the lines between them `conflict`,
// other lines that differ from the base `merged`. They are hints from
// difflib, not git's merge, so a rare block may be tinted differently; the
// markers on disk come from git.
//
// Returns { left, middle, right }: arrays as long as each column, a class
// or null per line.

const OPEN = /^<<<<<<<(?: |$)/;
const CLOSE = /^>>>>>>>(?: |$)/;

// The base ranges [i1, i2) a side changed.
const changedRanges = (ops) => ops.filter((o) => o[0] !== 'equal').map((o) => [o[1], o[2]]);

// Two base ranges touch: an insert at a range's edge counts, as git counts
// changes next to each other as one conflict.
const touch = ([a1, a2], [b1, b2]) => a1 <= b2 && b1 <= a2;

function side(count, ops, otherOps) {
  const out = new Array(count).fill(null);
  const other = changedRanges(otherOps);
  for (const [tag, i1, i2, j1, j2] of ops) {
    if (tag === 'equal') continue;
    const cls = other.some((r) => touch([i1, i2], r)) ? 'conflict' : tag === 'insert' ? 'added' : 'changed';
    for (let j = j1; j < j2 && j < count; j++) out[j] = cls;
  }
  return out;
}

function middle(lines, ops) {
  const out = new Array(lines.length).fill(null);
  for (const [tag, , , j1, j2] of ops) {
    if (tag === 'equal') continue;
    for (let j = j1; j < j2 && j < lines.length; j++) out[j] = 'merged';
  }
  let open = -1;
  for (let j = 0; j < lines.length; j++) {
    if (open === -1 && OPEN.test(lines[j])) open = j;
    if (open !== -1 && CLOSE.test(lines[j])) {
      for (let k = open; k <= j; k++) out[k] = 'conflict';
      open = -1;
    }
  }
  // a block left open to the end is still a conflict
  if (open !== -1) for (let k = open; k < lines.length; k++) out[k] = 'conflict';
  return out;
}

// file: merge.py file's output with text and blocks. A missing side (an
// empty column) has no lines to mark.
export function lineMarks(file) {
  const t = file.text;
  const b = file.blocks;
  if (!b) return { left: new Array(t.ours.length).fill(null), middle: new Array(t.middle.length).fill(null), right: new Array(t.theirs.length).fill(null) };
  return {
    left: side(t.ours.length, b.baseOurs, b.baseTheirs),
    middle: middle(t.middle, b.baseMiddle),
    right: side(t.theirs.length, b.baseTheirs, b.baseOurs),
  };
}
