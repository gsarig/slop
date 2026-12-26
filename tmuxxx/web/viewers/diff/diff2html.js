// The one connector to diff2html (3.4.56, vendored by scripts/vendor.mjs):
// nothing else touches its globals. The core bundle (Diff2Html: parse and
// html) and the UI bundle (Diff2HtmlUI, with highlight.js inside) are loaded
// with <script> elements on first use, since they are browser bundles, not
// modules; the page's CSP allows its own scripts.
//
// Options: the file list drawn, lines matched within a block, and
// diff2html's dark scheme, which the viewer's stylesheet maps onto the theme.

const BUNDLES = ['diff2html.min.js', 'diff2html-ui.min.js'];
const BASE = new URL('../../vendor/', import.meta.url);

let loading = null;

function script(doc, src) {
  return new Promise((resolve, reject) => {
    const el = doc.createElement('script');
    el.src = src;
    el.onload = resolve;
    el.onerror = () => reject(new Error(`could not load ${src}`));
    doc.head.append(el);
  });
}

// Resolves once both bundles are in; a failed load is tried again on the
// next call.
export function load(doc = globalThis.document) {
  if (globalThis.Diff2Html && globalThis.Diff2HtmlUI) return Promise.resolve();
  if (!loading) {
    loading = BUNDLES.reduce((p, file) => p.then(() => script(doc, new URL(file, BASE).href)), Promise.resolve())
      .catch((err) => {
        loading = null;
        throw err;
      });
  }
  return loading;
}

// A patch's files: diff2html's DiffFile objects.
export function parse(patch) {
  return globalThis.Diff2Html.parse(patch);
}

// format: 'side-by-side' (Split) or 'line-by-line' (Unified). fileList:
// whether the file list is drawn before the files.
export function html(files, { format, fileList }) {
  return globalThis.Diff2Html.html(files, { outputFormat: format, drawFileList: fileList, matching: 'lines', colorScheme: 'dark' });
}

function ui(el) {
  // An empty file list as the input: the constructor would otherwise copy
  // the element's whole markup, which it never uses here.
  return new globalThis.Diff2HtmlUI(el, [], { colorScheme: 'dark' });
}

// Syntax colours for every file under el, by each file's extension.
export function highlight(el) {
  ui(el).highlightCode();
}

// Each file's two Split sides under el scroll together.
export function syncScroll(el) {
  ui(el).synchronisedScroll();
}
