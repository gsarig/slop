// highlight.js's HTML for a whole file, split into one HTML string per line.
// Pure. A span that crosses a line end (a block comment, a multi-line
// string) is closed at the end of each line and opened again at the start
// of the next, so every line stands alone in its own row.
//
// highlight.js's output holds only <span class="…"> and </span> tags and
// escaped text, so a line end is always outside a tag and text stays as
// escaped as it came.

const TOKEN = /<span\b[^>]*>|<\/span>|\n|[^<\n]+|</g;

export function splitLines(html) {
  const lines = [];
  const open = [];
  let line = '';
  for (const [t] of String(html).matchAll(TOKEN)) {
    if (t === '\n') {
      lines.push(line + '</span>'.repeat(open.length));
      line = open.join('');
    } else if (t.startsWith('<span')) {
      open.push(t);
      line += t;
    } else if (t === '</span>') {
      if (open.length) {
        open.pop();
        line += t;
      }
    } else {
      line += t;
    }
  }
  lines.push(line + '</span>'.repeat(open.length));
  return lines;
}
