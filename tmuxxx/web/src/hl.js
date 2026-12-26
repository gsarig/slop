// The one connector to highlight.js (@highlightjs/cdn-assets 11.11.1, its
// browser build vendored flat by scripts/vendor.mjs), shared by the viewers
// (the merge viewer and the file viewer): nothing else touches its global.
// It is loaded with <script> elements (script-loader.js) on a viewer's first
// use, never by index.html, so it costs nothing until then; the page's CSP
// allows its own scripts.
//
// The build is the package's common one, which has no PowerShell,
// AutoHotkey or Dockerfile grammar, so those three load after the core
// (EXTRA, vendored as highlight-<name>.min.js): each registers itself on the
// hljs global, with its aliases (ps1, pwsh, ahk, docker). Another grammar is
// a name here and a line in the vendor script.
//
// The language comes from the file's extension (hljs.getLanguage knows the
// common ones and their aliases), never from guessing on the text.

import { loadScript } from './script-loader.js';

const FILE = new URL('../vendor/highlight.min.js', import.meta.url);
const EXTRA = ['powershell', 'autohotkey', 'dockerfile'];

// Resolves once highlight.js and its extra grammars are in; a failed load is
// tried again on the next call (the Script loader loads each file once).
export async function load(doc = globalThis.document) {
  await loadScript(FILE, doc);
  await Promise.all(EXTRA.map((name) => loadScript(new URL(`../vendor/highlight-${name}.min.js`, import.meta.url), doc)));
}

// The language for a path, by its extension or its whole name (Makefile,
// Dockerfile), or null. A bare language name (a fenced block's) is tried
// whole too, since it has no dot.
function language(path) {
  const hljs = globalThis.hljs;
  const name = String(path).split('/').pop();
  const dot = name.lastIndexOf('.');
  for (const key of [dot > 0 ? name.slice(dot + 1) : null, name]) {
    if (key && hljs.getLanguage(key.toLowerCase())) return key.toLowerCase();
  }
  return null;
}

// The whole text as highlight.js's HTML, or null: not loaded, no language
// for the path, or a failure. The caller splits it into lines (lines.js).
export function highlight(text, path) {
  const hljs = globalThis.hljs;
  if (!hljs) return null;
  try {
    const lang = language(path);
    return lang ? hljs.highlight(text, { language: lang, ignoreIllegals: true }).value : null;
  } catch {
    return null;
  }
}
