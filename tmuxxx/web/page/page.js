// The page: draws the intro with the live app, the menu, a section per feature,
// the list of smaller things, the way to the guide and the last line, from site.js and web/features.
// Every text is set with textContent.
import { FEATURES } from '../features/index.js';
import { MORE } from '../features/more.js';
import { SIZES } from '../clips/sizes.js';
import { BUILD, SITE } from './site.js';
import { clip } from './clip.js';
import { LiveApp } from './live.js';
import { follow } from './menu.js';
import { taskbar } from './taskbar.js';

function el(tag, { text, children = [], ...props } = {}) {
  const e = Object.assign(document.createElement(tag), props);
  if (text !== undefined) e.textContent = text;
  e.append(...children);
  return e;
}

function pictures({ id, shows, beside }) {
  const [width, height] = SIZES[id];
  const images = [el('img', { src: `clips/${id}.jpg`, alt: shows, width, height })];
  // It has no words of its own: `shows` is about both.
  if (beside) images.push(el('img', { src: `clips/${beside}`, alt: '' }));
  return el('div', { className: 'pictures', children: images });
}

const row = (cell) => (texts) => el('tr', { children: texts.map((text) => el(cell, { text })) });

// A video with sound, which waits to be played: <video>.mp4, .jpg and .vtt.
function watch(name) {
  const track = el('track', { src: `clips/${name}.vtt`, kind: 'captions', srclang: 'en', label: 'English', default: true });
  const video = el('video', { src: `clips/${name}.mp4`, poster: `clips/${name}.jpg`, controls: true, preload: 'none', playsInline: true, children: [track] });
  // Safari leaves a default track off.
  video.textTracks[0].mode = 'showing';
  return video;
}

function detail({ title, text = [], table, video }) {
  const more = text.map((t) => el('p', { text: t }));
  if (video) more.push(watch(video));
  if (table) more.push(el('table', { children: [el('thead', { children: [row('th')(table[0])] }), el('tbody', { children: table.slice(1).map(row('td')) })] }));
  return [el('h3', { text: title }), ...more];
}

const toTop = () => el('a', { className: 'to-top', href: '#top', text: SITE.toTop });

function section(feature, live) {
  const { id, title, text, wide, details = [], picture, retired } = feature;
  const badge = retired ? [' ', el('span', { className: 'badge', text: SITE.retired })] : [];
  const words = [el('h2', { text: title }), ...text.map((t) => el('p', { text: t }))];
  words[0].append(...badge);
  const shown = picture ? pictures(feature) : clip(feature, SIZES[id]);
  const [width, height] = SIZES[id];
  shown.style.setProperty('--w', width);
  shown.style.setProperty('--h', height);
  const button = picture ? [] : [el('button', { type: 'button', className: 'try', text: SITE.tryLive, onclick: () => live.show(feature) })];
  return el('section', {
    id, className: wide ? 'feature wide' : 'feature',
    children: [
      el('div', { className: 'words', children: words }), el('div', { className: 'shown', children: [shown, ...button] }),
      ...(details.length ? [el('div', { className: 'details', children: details.flatMap(detail) })] : []),
      toTop(),
    ],
  });
}

function buildYourOwn({ id, title, text, prompt, copy, copied, link }) {
  const onclick = ({ target }) => navigator.clipboard.writeText(prompt).then(() => { target.textContent = copied; });
  return el('section', {
    id,
    children: [
      el('h2', { text: title }), ...text.map((t) => el('p', { text: t })), el('blockquote', { text: prompt }),
      el('button', { type: 'button', className: 'try', text: copy, onclick }),
      el('p', { children: [el('a', { href: link.url, text: link.text })] }), toTop(),
    ],
  });
}

// The app as it opens, for a window too narrow to run it; a tap opens the
// picture by itself, to zoom in. Lazy, so a wide window never loads it.
function still() {
  const [width, height] = SIZES.app;
  const img = el('img', { loading: 'lazy', alt: SITE.stillAlt, width, height });
  img.src = 'clips/app.jpg';
  return el('a', { className: 'still if-narrow', href: 'clips/app.jpg', children: [img] });
}

const notPublic = (className, end) => el('p', {
  className, children: [SITE.notPublic.text, el('a', { href: `#${BUILD.id}`, text: SITE.notPublic.link }), end],
});
const live = new LiveApp();
document.title = SITE.name;
const icons = SITE.links.filter(({ icon }) => icon).map(({ text, url, icon }) => el('a', { href: url, title: text, children: [el('img', { src: icon, alt: text })] }));
document.querySelector('header').append(
  el('div', { className: 'top', children: [el('h1', { text: SITE.name }), el('div', { children: icons })] }), el('p', { text: SITE.intro }),
  notPublic('if-wide', SITE.notPublic.wide), notPublic('if-narrow', SITE.notPublic.narrow),
  el('p', { children: [SITE.why.text, el('a', { href: SITE.why.url, text: SITE.why.post })] }),
  live.el, still(), taskbar(),
);
document.querySelector('nav').append(...[...FEATURES, MORE, BUILD].map(({ id, title }) => el('a', { href: `#${id}`, text: title })));
document.querySelector('main').append(
  ...FEATURES.map((feature) => section(feature, live)),
  el('section', { id: MORE.id, children: [el('h2', { text: MORE.title }), el('ul', { children: MORE.items.map((text) => el('li', { text })) }), toTop()] }),
  buildYourOwn(BUILD),
);
document.querySelector('footer').append(SITE.madeBy, ...SITE.links.flatMap(({ text, url }) => [' ', el('a', { href: url, text })]));
follow(document.querySelector('nav'), [...document.querySelectorAll('main section')]);

// The sections came after the browser looked for the address's one.
if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
