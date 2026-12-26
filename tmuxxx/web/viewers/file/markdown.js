// The file viewer's Markdown: toHtml (pure: a note's text into HTML through
// marked, with Obsidian's forms, the frontmatter table and diagram
// placeholders), headingFor (pure: which of the note's headings a fragment
// names) and draw (sanitize, insert, point pictures at the file address,
// colour code blocks, draw diagrams).
//
// toHtml's HTML is not safe to insert as it is: it keeps any raw HTML the
// note holds, for the sanitizer (purify.js) to strip. What it adds itself
// never loads or navigates: every link is written as <a data-href> and
// every picture as <img data-ref>, never with href or src, each with its
// target exactly as the source wrote it (decodeTarget decodes it once, at
// the click or when the picture is pointed at the file address). The
// classes it adds all start with md- or language-, the only ones the
// sanitizer keeps.

import { createParser } from './marked.js';
import { wikilink, embed, callout } from './obsidian.js';
import { decodeTarget } from './paths.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);

const WEB = /^https?:\/\//i;
const WIKI = /^(!?)\[\[([^[\]\n]+?)\]\]/;
// A code block's language as a class: only the characters a language name
// has, so the class cannot carry anything else.
const LANG = /^[\w+#.-]+$/;
// A frontmatter's top-level key: at the start of the line, before a colon
// followed by a space or the line's end.
const KEY = /^([^\s#:'"-][^:]*?):(?:[ \t]+(.*))?$/;

const titleAttr = (title) => (title ? ` title="${escape(title)}"` : '');

// A leading frontmatter block (--- on the first line, closed by --- or ...)
// into the folded Properties table, and the text after it; or null.
function frontmatter(text, words) {
  const lines = text.split('\n');
  if (lines[0].replace(/\r$/, '') !== '---') return null;
  const end = lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)\r?$/.test(l));
  if (end < 0) return null;
  const block = lines.slice(1, end).map((l) => l.replace(/\r$/, ''));
  const rows = [];
  for (const line of block) {
    const m = KEY.exec(line);
    if (m) rows.push({ key: m[1].trim(), lines: m[2] ? [m[2]] : [] });
    else if (rows.length && line.trim()) rows.at(-1).lines.push(line.trim());
  }
  const summary = `<summary>${escape(words.properties || 'Properties')}</summary>`;
  const inner = rows.length
    ? `<table><tbody>${rows.map((r) => `<tr><th>${escape(r.key)}</th><td>${r.lines.map(escape).join('<br>')}</td></tr>`).join('')}</tbody></table>`
    : `<pre>${escape(block.join('\n'))}</pre>`;
  return { html: `<details class="md-props">${summary}${inner}</details>\n`, rest: lines.slice(end + 1).join('\n') };
}

// A note's text into HTML. ctx: { vault } (the vault's key, or null outside
// a vault), { breaks } (a single line break starts a new line, Obsidian's
// default) and { words } (the viewer's words.json).
export function toHtml(text, { vault = null, breaks = false, words = {} } = {}) {
  const src = String(text == null ? '' : text);
  const props = frontmatter(src, words);
  const wiki = {
    name: 'wikilink',
    level: 'inline',
    start(s) {
      const i = s.search(/!?\[\[/);
      return i < 0 ? undefined : i;
    },
    tokenizer(s) {
      const m = WIKI.exec(s);
      if (m) return { type: 'wikilink', raw: m[0], embed: m[1] === '!', inner: m[2] };
      return undefined;
    },
    renderer(token) {
      if (token.embed) {
        const e = embed(token.inner);
        if (e.kind === 'picture') {
          const size = (e.width ? ` width="${e.width}"` : '') + (e.height ? ` height="${e.height}"` : '');
          return `<img data-ref="${escape(e.ref)}" alt="${escape(token.inner.split('|')[0].trim())}"${size}>`;
        }
        return link(wikilink(e.target, vault).href, e.label);
      }
      const w = wikilink(token.inner, vault);
      return link(w.href, w.label);
    },
  };
  // A wikilink's or a note embed's link: an obsidian address in the vault
  // colour, a same-note heading link, or the label alone outside a vault.
  const link = (href, label) => {
    if (!href) return `<span class="md-wikilink md-dead">${escape(label)}</span>`;
    const cls = href.startsWith('#') ? '' : ' class="md-wikilink"';
    return `<a${cls} data-href="${escape(href)}">${escape(label)}</a>`;
  };
  const renderer = {
    link({ href, title, tokens }) {
      return `<a data-href="${escape(href)}"${titleAttr(title)}>${this.parser.parseInline(tokens)}</a>`;
    },
    image({ href, title, text: alt }) {
      if (WEB.test(href)) return `<a data-href="${escape(href)}"${titleAttr(title)}>${escape(alt || href)}</a>`;
      return `<img data-ref="${escape(href)}" alt="${escape(alt)}"${titleAttr(title)}>`;
    },
    code({ text: code, lang }) {
      const name = String(lang || '').trim().split(/\s+/)[0];
      if (name.toLowerCase() === 'mermaid') return `<pre class="md-mermaid">${escape(code)}</pre>\n`;
      const cls = name && LANG.test(name) ? ` class="language-${escape(name)}"` : '';
      return `<pre><code${cls}>${escape(code)}</code></pre>\n`;
    },
    blockquote({ text: inner }) {
      const lines = String(inner).split('\n');
      const c = callout(lines[0]);
      if (!c) return false;
      const title = parser.inline(c.title);
      const body = parser.html(lines.slice(1).join('\n'));
      const cls = `md-callout md-tone-${c.tone}`;
      if (c.fold) {
        return `<details class="${cls}"${c.fold === '+' ? ' open' : ''}><summary class="md-callout-title">${title}</summary><div class="md-callout-body">${body}</div></details>\n`;
      }
      return `<div class="${cls}"><div class="md-callout-title">${title}</div><div class="md-callout-body">${body}</div></div>\n`;
    },
  };
  const parser = createParser({ renderer, extensions: [wiki], breaks });
  return (props ? props.html : '') + parser.html(props ? props.rest : src);
}

// A heading's slug as GitHub makes it: lower case, trimmed, every character
// dropped that is not a letter, a digit, a mark, a space, a hyphen or an
// underscore, then each space a hyphen.
const slug = (text) => String(text).toLowerCase().trim().replace(/[^\p{L}\p{N}\p{M} _-]/gu, '').replace(/ /g, '-');

// Which of the note's headings (their texts, in order) a fragment names, or
// -1. First GitHub's form over every heading (the slug, a repeated one
// counted as slug-1, slug-2), then Obsidian's (the text itself, trimmed,
// ignoring case). The fragment is already decoded.
export function headingFor(fragment, texts) {
  const want = String(fragment).toLowerCase();
  const seen = new Map();
  for (let i = 0; i < texts.length; i++) {
    const s = slug(texts[i]);
    const n = seen.get(s) || 0;
    seen.set(s, n + 1);
    if ((n ? `${s}-${n}` : s) === want) return i;
  }
  const plain = String(fragment).trim().toLowerCase();
  return texts.findIndex((t) => String(t).trim().toLowerCase() === plain);
}

// A picture that is a web address, or that the host has no picture for (a
// missing file, a reference it refused), becomes a link to the same
// reference, which a click resolves as any other link.
function pictureLink(img) {
  const a = img.ownerDocument.createElement('a');
  const ref = img.getAttribute('data-ref') || '';
  a.setAttribute('data-href', ref);
  a.textContent = img.getAttribute('alt') || ref;
  img.replaceWith(a);
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// Draws a note into container. ctx is toHtml's; tools:
//   sanitize(html)        -> a fragment (purify.js)
//   picture(target)       -> the file address of a picture reference
//   highlight(code, lang) -> highlight.js's HTML, or null
//   diagram(pre)          -> Promise<{ dispose() }>, one Mermaid block drawn
//   alive()               -> false once the viewer has moved on
// Returns { diagrams }: a promise of the drawn diagrams' handles, drawn one
// at a time after the note itself, each after a turn of the event loop so
// the panes keep drawing between them.
export function draw(container, text, ctx, tools) {
  container.replaceChildren(tools.sanitize(toHtml(text, ctx)));
  for (const img of container.querySelectorAll('img[data-ref]')) {
    const ref = img.getAttribute('data-ref');
    if (WEB.test(ref)) {
      pictureLink(img);
      continue;
    }
    img.addEventListener('error', () => pictureLink(img), { once: true });
    img.src = tools.picture(decodeTarget(ref).target);
  }
  for (const code of container.querySelectorAll('pre > code[class*="language-"]')) {
    const m = /(?:^|\s)language-(\S+)/.exec(code.className);
    const html = m ? tools.highlight(code.textContent, m[1]) : null;
    // highlight.js's own output: the text escaped, with span tags only.
    if (html != null) code.innerHTML = html;
  }
  const pres = [...container.querySelectorAll('pre.md-mermaid')];
  const diagrams = (async () => {
    const handles = [];
    for (const pre of pres) {
      await tick();
      if (!tools.alive()) break;
      handles.push(await tools.diagram(pre));
    }
    return handles;
  })();
  return { diagrams };
}
