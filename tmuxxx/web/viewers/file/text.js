// A text file in the panel: read-only, a number column beside one
// <pre><code>, coloured by the highlight.js connector when it knows the
// file's extension or name, plain textContent otherwise.

// body: the element to fill; hl: the connector (highlight(text, path)
// returning escaped HTML with spans, or null).
export function draw(body, text, path, hl) {
  const doc = body.ownerDocument;
  const lines = String(text).split('\n');
  if (lines.length > 1 && lines.at(-1) === '') lines.pop();
  const wrap = doc.createElement('div');
  wrap.className = 'fv-text';
  const nums = doc.createElement('pre');
  nums.className = 'fv-nums';
  nums.textContent = lines.map((_, i) => i + 1).join('\n');
  const pre = doc.createElement('pre');
  pre.className = 'fv-code';
  const code = doc.createElement('code');
  const shown = lines.join('\n');
  const html = hl.highlight(shown, path);
  // highlight.js's own output: the text escaped, with span tags only.
  if (html != null) {
    code.className = 'hljs';
    code.innerHTML = html;
  } else {
    code.textContent = shown;
  }
  pre.append(code);
  wrap.append(nums, pre);
  body.append(wrap);
}
