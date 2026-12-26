// A copy from the shown file: its structure (headings, lists, tables, code,
// bold, links) as HTML with none of the panel's look. The browser's own copy
// writes every computed style into its HTML, so a note pasted into an email
// or a document would bring the panel's light text and dark background along,
// and its links would have no address, since a shown note's links carry
// data-href only (purify.js).

// Attributes that are part of the content, not of its look.
const KEEP = new Set(['align', 'colspan', 'rowspan', 'start', 'type', 'checked']);
// Not in the selection as the user sees it (unselectable line numbers and
// fold titles, folded text), or no use outside the panel (a picture's address
// works only in the app; a diagram is drawn with the panel's styles).
const DROP = '.fv-nums, summary, details:not([open]), img, .fv-diagram';
const WEB = /^(https?|mailto):/i;
// What a selection inside one of these still is when pasted alone.
const INLINE = 'a, strong, b, em, i, code, del, s, ins, mark, kbd, sub, sup';
// Pieces that mean nothing without the element around them.
const NEEDS = { LI: 'ul, ol', TD: 'tr', TH: 'tr', TR: 'thead, tbody, tfoot, table', THEAD: 'table', TBODY: 'table', TFOOT: 'table' };

// The range's HTML, for a range inside the element `root`.
export function copyHtml(range, root) {
  const doc = root.ownerDocument;
  let box = doc.createElement('div');
  box.append(range.cloneContents());
  // A triple click ends at the start of the next block, which the clone holds
  // empty: pasted, it would be a blank line or an empty bullet.
  const last = box.lastElementChild;
  if (last && last === box.lastChild && !last.textContent && !last.matches('hr, br, input')) last.remove();

  let at = range.commonAncestorContainer;
  if (at.nodeType !== 1) at = at.parentElement;
  for (; at && at !== root; at = at.parentElement) {
    const wanted = at.matches(INLINE)
      || (at.matches('pre') && box.textContent.includes('\n'))
      || [...box.children].some((c) => NEEDS[c.tagName] && at.matches(NEEDS[c.tagName]));
    if (!wanted) continue;
    const around = at.cloneNode(false);
    around.append(...box.childNodes);
    box = doc.createElement('div');
    box.append(around);
  }

  for (const el of box.querySelectorAll(DROP)) el.remove();
  for (const el of box.querySelectorAll('details')) el.replaceWith(...el.childNodes);
  for (const el of box.querySelectorAll('*')) {
    const href = el.getAttribute('data-href');
    for (const name of el.getAttributeNames()) if (!KEEP.has(name)) el.removeAttribute(name);
    if (href && WEB.test(href)) el.setAttribute('href', href);
  }
  return box.innerHTML;
}

// The body's copy event: the cleaned HTML, and the plain text as the browser
// has it. A selection that reaches outside the body is left to the browser.
export function onCopy(e, body) {
  const selection = body.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (!body.contains(range.commonAncestorContainer)) return;
  e.clipboardData.setData('text/html', copyHtml(range, body));
  e.clipboardData.setData('text/plain', selection.toString());
  e.preventDefault();
}
