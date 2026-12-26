// The one connector to DOMPurify (3.5.1, its ES module vendored flat by
// scripts/vendor.mjs): the file viewer's sanitizer, the only thing between
// a shown note's raw HTML and the page. It hands back a document fragment.
//
// What survives: an allow list of tags and attributes, with no style, id,
// href or src. A link keeps its address as data-href and a picture its
// reference as data-ref, moved there before DOMPurify drops what is not on
// the list (beforeSanitizeAttributes; a later hook would find href and src
// gone), so nothing in a document can navigate or load by itself: clicks go
// through the viewer's one listener, and the viewer points each picture at
// the host's file address.
//
// ALLOW_DATA_ATTR and ALLOW_ARIA_ATTR are off, since DOMPurify otherwise
// keeps every data-* and aria-* attribute whatever the list says. With them
// off, data-href and data-ref are ordinary listed attributes, whose values
// DOMPurify checks against its own short list of address schemes, which
// would strip every obsidian:, file: and vscode: address. ADD_URI_SAFE_ATTR
// exempts exactly these two from that check, on purpose. Turning
// ALLOW_DATA_ATTR back on is not the way to keep them: it lets every other
// data-* attribute through. An address left in data-href (javascript: one
// included) is inert text until a click, and every click goes to the host's
// link opener, which refuses any address it does not know.

import DOMPurify from '../../vendor/purify.es.mjs';

const TAGS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'blockquote', 'pre', 'code', 'span', 'div',
  'a', 'img', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
  'strong', 'em', 'b', 'i', 'del', 's', 'ins', 'kbd', 'sub', 'sup', 'mark', 'details', 'summary', 'input',
];
const ATTRS = [
  'class', 'title', 'alt', 'width', 'height', 'align', 'colspan', 'rowspan', 'start', 'type',
  'checked', 'disabled', 'open', 'data-href', 'data-ref',
];
const SETTINGS = {
  ALLOWED_TAGS: TAGS,
  ALLOWED_ATTR: ATTRS,
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ADD_URI_SAFE_ATTR: ['data-href', 'data-ref'],
  RETURN_DOM_FRAGMENT: true,
};
// The classes the viewer's own HTML uses; any other token is dropped.
const KEEP_CLASS = /^(md-|language-)/;

let hooked = false;

function hook() {
  if (hooked) return;
  hooked = true;
  DOMPurify.addHook('beforeSanitizeAttributes', (node) => {
    if (node.nodeType !== 1) return;
    const tag = node.nodeName.toLowerCase();
    if (tag === 'a') {
      if (node.hasAttribute('href')) {
        node.setAttribute('data-href', node.getAttribute('href'));
        node.removeAttribute('href');
      }
    } else {
      node.removeAttribute('data-href');
    }
    if (tag === 'img') {
      if (node.hasAttribute('src')) {
        node.setAttribute('data-ref', node.getAttribute('src'));
        node.removeAttribute('src');
      }
    } else {
      node.removeAttribute('data-ref');
    }
  });
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.nodeType !== 1) return;
    if (node.hasAttribute('class')) {
      const kept = node.getAttribute('class').split(/\s+/).filter((c) => KEEP_CLASS.test(c));
      if (kept.length) node.setAttribute('class', kept.join(' '));
      else node.removeAttribute('class');
    }
    // An input stays only as a disabled checkbox (a task list's box).
    if (node.nodeName.toLowerCase() === 'input') {
      node.setAttribute('type', 'checkbox');
      node.setAttribute('disabled', '');
    }
  });
}

// HTML text into a sanitized fragment of the page's document.
export function sanitize(html) {
  hook();
  return DOMPurify.sanitize(String(html), SETTINGS);
}
