// Scrolling the three columns together by change. Pure.
//
// The column under the pointer leads: its top line maps to the middle
// column's through the side's blocks against the middle (merge.py file's
// oursMiddle and theirsMiddle), and from the middle to the other side the
// same way back. Inside a matching block a line maps line for line; inside
// a changed block, to the other block's start. Without blocks (a file over
// the colour limit) lines map by number. A line past the end maps to the
// other column's last line.

// A line from a to b (forward) or b to a through opcodes [tag, i1, i2, j1, j2].
export function mapLine(line, ops, forward, toCount) {
  const last = Math.max(0, toCount - 1);
  if (!ops) return Math.min(Math.max(0, line), last);
  for (const [tag, i1, i2, j1, j2] of ops) {
    const [f1, f2, t1] = forward ? [i1, i2, j1] : [j1, j2, i1];
    if (line < f1 || line >= f2) continue;
    return Math.min(tag === 'equal' ? t1 + (line - f1) : t1, last);
  }
  return last;
}

// The other columns' top lines when `from` ('left', 'middle' or 'right')
// shows `line` at its top. counts: { left, middle, right } line counts;
// blocks: merge.py file's blocks, or null.
export function follow(from, line, blocks, counts) {
  const om = blocks ? blocks.oursMiddle : null;
  const tm = blocks ? blocks.theirsMiddle : null;
  const mid = from === 'middle' ? line
    : mapLine(line, from === 'left' ? om : tm, true, counts.middle);
  return {
    left: from === 'left' ? line : mapLine(mid, om, false, counts.left),
    middle: mid,
    right: from === 'right' ? line : mapLine(mid, tm, false, counts.right),
  };
}
