// The one connector to marked (18.4.2, its ES module vendored flat by
// scripts/vendor.mjs): nothing else in the viewer imports it. It hands back
// a parser built from the Markdown module's renderer overrides and inline
// extensions, as plain functions, so the rest of the viewer never sees
// marked's own objects.
//
// GitHub's flavour (tables, task lists, strikethrough, autolinks) is on.
// breaks: a single line break inside a paragraph starts a new line, as in
// Obsidian by default; without it, it shows as a space, as on GitHub and in
// a vault with Obsidian's "Strict line breaks" on. marked adds no ids to
// headings, which the sanitizer would drop anyway.

import { Marked } from '../../vendor/marked.esm.js';

// renderer: marked's renderer methods to override (each gets marked's token
// and may call this.parser.parseInline(tokens) for its inline content).
// extensions: marked's inline or block extensions.
// breaks: as above.
// Returns { html(text), inline(text) }, both synchronous.
export function createParser({ renderer = {}, extensions = [], breaks = false } = {}) {
  const marked = new Marked({ gfm: true, breaks: !!breaks, async: false, renderer, extensions });
  return {
    html: (text) => marked.parse(String(text)),
    inline: (text) => marked.parseInline(String(text)),
  };
}
