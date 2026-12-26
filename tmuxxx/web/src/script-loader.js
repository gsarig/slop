// Script loader: loads one of the page's own classic scripts (a vendored
// library that sets a global) with a <script> element, once per URL. The
// promise is kept, so every caller waits on the same load; a failed load is
// dropped again, so the next call tries once more. The page's policy allows
// its own scripts, so this needs nothing else. The connectors to such
// libraries (web/src/hl.js and the file viewer's mermaid.js and panzoom.js)
// share it.

const loads = new Map();

// Resolves once the script at url (a URL or its text) has run.
export function loadScript(url, doc = globalThis.document) {
  const href = String(url);
  if (!loads.has(href)) {
    const p = new Promise((resolve, reject) => {
      const el = doc.createElement('script');
      el.src = href;
      el.onload = resolve;
      el.onerror = () => reject(new Error(`could not load ${href}`));
      doc.head.append(el);
    }).catch((err) => {
      loads.delete(href);
      throw err;
    });
    loads.set(href, p);
  }
  return loads.get(href);
}
