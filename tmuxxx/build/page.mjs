// The public page itself: what it holds, the live app in it, the keyboard and
// the wheel, narrow windows, the clips and reduced motion.
import { FEATURES } from '../web/features/index.js';
import { MORE } from '../web/features/more.js';
import { BUILD, SITE } from '../web/page/site.js';

export const path = null;
const CLIPS = FEATURES.filter((f) => !f.picture);
const SETTLE_MS = 2500;
const TAB_PRESSES = 10;
// Enough to be sure Shift+Tab is stuck, not slow.
const OUT_PRESSES = 60;

const app = (page) => page.frameLocator('.live iframe');
const inFrame = (page) => page.evaluate(() => document.activeElement.tagName === 'IFRAME');
// Whether the live app is in place, its smooth scroll over, and has the
// keyboard: its top at the window's, or its bottom for a feature low in it.
const arrives = (page, low) => page.waitForFunction((end) => {
  const { top, bottom } = document.querySelector('.live').getBoundingClientRect();
  return Math.abs(end ? bottom - window.innerHeight : top) < 2 && document.activeElement.tagName === 'IFRAME';
}, !!low).then(() => true, () => false);
// What scrolls inside the app: nothing should but a viewer's own content.
const scrollers = async (page) => {
  const all = await Promise.all(page.frames().slice(1).map((frame) => frame.evaluate(() => [document.scrollingElement, ...document.querySelectorAll('.sidebar')]
    .filter((e) => e.scrollHeight > e.clientHeight).map((e) => `${e.className || e.tagName} ${e.scrollHeight - e.clientHeight}`))));
  return all.flat().join(', ');
};
const playing = (page, id) => page.evaluate((s) => !document.querySelector(`#${s} video`).paused, id);
// Long enough for a clip that would start by itself to have started.
const scrollTo = async (page, id, sleep) => {
  await page.evaluate((s) => document.getElementById(s).scrollIntoView({ behavior: 'instant', block: 'center' }), id);
  await sleep(900);
};
// Whether it plays within a few seconds: a busy computer loads it late.
const starts = (page, id) => page.waitForFunction((s) => {
  const video = document.querySelector(`#${s} video`);
  return !video.paused && video.currentTime > 0;
}, id).then(() => true, () => false);

async function wide({ open, shot, ok, sleep }) {
  const page = await open('/', { viewport: { width: 1720, height: 980 } });
  await app(page).locator('.sb-row').first().waitFor();
  await sleep(SETTLE_MS);
  const live = app(page);
  await shot('p-1720', page);

  ok('title and heading', await page.title() === SITE.name && await page.locator('h1').innerText() === SITE.name);
  ok('the app\'s title bar', await live.locator('#titlebar .name').innerText() === SITE.name);
  ok('no picture in the app\'s place', !await page.evaluate(() => performance.getEntriesByType('resource').some((r) => r.name.endsWith('/app.jpg'))));
  ok('two intro lines and the post', await page.locator('header p:visible').count() === 3 && JSON.stringify(await page.locator('header p a:visible').evaluateAll((all) => all.map((a) => a.getAttribute('href')))) === JSON.stringify([`#${BUILD.id}`, SITE.why.url]));
  ok('the Work report shows', await live.frameLocator('.pv-frame').locator('.card').count() === 5);
  ok('no scroll bar in the app', !await scrollers(page), await scrollers(page));
  const menu = await page.locator('nav a').evaluateAll((all) => all.map((a) => a.getAttribute('href')));
  ok('menu', menu.length === FEATURES.length + 2 && await page.evaluate((all) => all.every((h) => document.querySelector(h)), menu), String(menu.length));
  ok('sections in order', JSON.stringify(await page.locator('main section').evaluateAll((all) => all.map((s) => `#${s.id}`))) === JSON.stringify(menu));
  ok('smaller things', await page.locator(`#${MORE.id} li`).count() === MORE.items.length, String(MORE.items.length));
  // The clipboard is the visitor's, so the check only listens for the prompt.
  await page.evaluate(() => { navigator.clipboard.writeText = async (text) => { window.copiedText = text; }; });
  const build = page.locator(`#${BUILD.id}`);
  await build.locator('.try').click();
  ok('the prompt is copied', await page.evaluate(() => window.copiedText) === BUILD.prompt && await build.locator('.try').innerText() === BUILD.copied);
  ok('the guide is linked last', menu.at(-1) === `#${BUILD.id}` && await build.locator('p a').getAttribute('href') === BUILD.link.url && BUILD.prompt.includes(BUILD.link.url));
  ok('made by', (await page.locator('footer').innerText()).startsWith(SITE.madeBy) && await page.locator('footer a').count() === SITE.links.length);
  const icons = await page.locator('.top a img').evaluateAll((all) => all.map((i) => [i.alt, i.parentElement.href, i.naturalWidth > 0]));
  ok('website and code at the top', icons.length === 2 && icons.every(([alt, href, drawn]) => alt && href.startsWith('https://') && drawn), JSON.stringify(icons));
  ok('the taskbar\'s icons', await page.locator('.taskbar img').evaluateAll((all) => all.length === 9 && all.every((i) => i.naturalWidth > 0)));
  ok('a button per clip, none for a picture', await page.locator('.shown .try').count() === CLIPS.length && await page.locator('section:has(.pictures) .try').count() === 0);
  await page.locator(`#${MORE.id} .to-top`).click();
  ok('every section leads back to the top', await page.locator('main section > .to-top').count() === menu.length
    && await page.waitForFunction(() => !window.scrollY).then(() => true, () => false));
  ok('no broken picture',await page.evaluate(async () => {
    const all = [...document.querySelectorAll('.pictures img')];
    await Promise.all(all.map((i) => i.decode()));
    return all.length > 3 && all.every((i) => i.naturalWidth);
  }));

  // The keyboard and the wheel stay the page's.
  ok('the keyboard is not in the app', !await inFrame(page));
  await page.keyboard.press('PageDown');
  await sleep(900);
  ok('Page Down scrolls', await page.evaluate(() => window.scrollY) > 300);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const at = await page.locator('.live iframe').boundingBox();
  await page.mouse.move(at.x + 500, at.y + 500);
  await page.mouse.wheel(0, 400);
  await sleep(900);
  ok('the wheel over a terminal scrolls', await page.evaluate(() => window.scrollY) > 300);

  // A first press on a card of the report gives the app the keyboard too.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await live.frameLocator('.pv-frame').locator('.card', { hasText: 'SKY-87' }).click();
  await live.locator('.tab.current', { hasText: 'Skynet' }).waitFor();
  await sleep(700);
  await page.keyboard.press('1');
  ok('a first press on a card gives it the keyboard', await live.locator('.sb-row.st-working, .sb-row.st-idle', { hasText: 'off switch' }).waitFor().then(() => true, () => false));

  // A bubble's link goes to its section, and the app stays as it was.
  await live.locator('.mic').click();
  ok('nor with the voice commands listed', !await scrollers(page), await scrollers(page));
  await live.locator('.bubble a').click();
  ok('a bubble leads to its section', await page.waitForFunction(() => {
    const { top } = document.getElementById('voice').getBoundingClientRect();
    return top >= 0 && top < 100;
  }).then(() => true, () => false) && await live.locator('.mic.is-listening').waitFor().then(() => true, () => false));
  await sleep(500);
  await shot('p-voice', page);

  // "Try it live" opens the app at each feature, in view; a second press
  // starts it clean.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const wrong = [];
  for (const f of CLIPS) {
    await page.locator(`#${f.id} .try`).click();
    // First, since the app before may show the same pane.
    const there = await arrives(page, f.start.low);
    // Chromium drops a smooth scroll asked for in the last one's last moments.
    await sleep(300);
    await live.locator(`body:has(.frame[data-pane="${f.start.pane || f.start.tabs[f.start.tab][0]}"])`).waitFor();
    const src = await page.evaluate(() => document.querySelector('.live iframe').contentWindow.location.search);
    if (!there || src !== `?at=${f.id}`) wrong.push(f.id);
  }
  ok('every button opens its feature', !wrong.length, wrong.join(', '));
  await page.locator('#projects .try').click();
  await live.locator('.sb-pill').click();
  await live.locator('.tab.current', { hasText: 'Memento Mori' }).waitFor();
  await page.locator('#projects .try').click();
  await live.locator('.tab.current', { hasText: 'Main' }).waitFor();
  ok('a second press starts clean', await live.locator('.sb-pill').count() === 1);

  // No keyboard trap.
  await page.locator('#menus .try').click();
  await live.locator('.pane[data-pane="%7"].active').waitFor();
  await sleep(700);
  await live.locator('.pane[data-pane="%7"]').click();
  const has = (selector) => page.evaluate((s) => document.activeElement === document.querySelector(s), selector);
  let presses = 0;
  while (!await has('nav a') && presses < TAB_PRESSES) { await page.keyboard.press('Tab'); presses++; }
  ok('Tab reaches the first link after the app', await has('nav a'), `${presses} presses`);
  // Above the app a browser has its own toolbar, which this one lacks.
  await page.evaluate(() => document.querySelector('header').prepend(Object.assign(document.createElement('a'), { href: '#', id: 'above' })));
  await live.locator('.pane[data-pane="%7"]').click();
  presses = 0;
  while (!await has('#above') && presses < OUT_PRESSES) { await page.keyboard.press('Shift+Tab'); presses++; }
  ok('Shift+Tab leaves it at the top', await has('#above'), `${presses} presses`);
}

async function clips({ open, ok, sleep }) {
  const page = await open('/', { viewport: { width: 1280, height: 900 } });
  await sleep(SETTLE_MS);
  ok('no clip plays off screen', !await playing(page, 'panes'));
  await scrollTo(page, 'panes', sleep);
  ok('it plays on screen', await starts(page, 'panes'));
  const label = () => page.locator('#panes .clip').getAttribute('aria-label');
  ok('its label says pause', (await label()).startsWith(SITE.pause));
  await scrollTo(page, 'running', sleep);
  ok('it stops off screen', !await playing(page, 'panes'));
  await scrollTo(page, 'panes', sleep);
  await page.locator('#panes .clip').click();
  ok('a click stops it', !await playing(page, 'panes') && (await label()).startsWith(SITE.play));
  await page.keyboard.press('Enter');
  ok('Enter starts it', await starts(page, 'panes'));
  await page.keyboard.press('Enter');
  await scrollTo(page, 'running', sleep);
  await scrollTo(page, 'panes', sleep);
  ok('a stopped one stays stopped', !await playing(page, 'panes'));

  // The film with sound waits to be played, and has its captions.
  const film = page.locator('#voice .details video');
  ok('the voice film waits', await film.evaluate((v) => v.controls && v.paused && !v.autoplay));
  await film.scrollIntoViewIfNeeded();
  ok('it plays, with captions', await film.evaluate(async (v) => {
    const [track] = v.textTracks;
    v.muted = true;
    await v.play();
    for (let i = 0; i < 100 && !(v.currentTime > 0.2 && track.cues?.length); i++) await new Promise((r) => setTimeout(r, 100));
    v.pause();
    return v.currentTime > 0.2 && track.mode === 'showing' && track.cues.length === 6;
  }));

  const still = await open('/', { viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await sleep(SETTLE_MS);
  await scrollTo(still, 'panes', sleep);
  ok('reduced motion: nothing starts by itself', !await playing(still, 'panes'));
}

async function laptop({ open, shot, ok, sleep }) {
  const page = await open('/', { viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const live = app(page);
  await live.locator('.sb-row').first().waitFor();
  await sleep(SETTLE_MS);
  await shot('p-1280', page);
  ok('1280: the Work report shows', await live.frameLocator('.pv-frame').locator('.card').count() === 5);
  ok('1280: no scroll bar in the app', !await scrollers(page), await scrollers(page));
  // By the pointer's place, as a visitor's press on the scaled-down tab lands.
  const tab = await live.locator('.tab', { hasText: 'Memento Mori' }).boundingBox();
  await page.mouse.click(tab.x + tab.width / 2, tab.y + tab.height / 2);
  await live.locator('.tab.current', { hasText: 'Memento Mori' }).waitFor();
  // The window, not the pane: a picture of what is taller than the window
  // resizes it.
  // A slow browser may draw the terminals late, so first until nothing changes.
  let before;
  let now = await page.screenshot();
  for (let i = 0; i < 10 && !(before && now.equals(before)); i++) {
    await sleep(700);
    before = now;
    now = await page.screenshot();
  }
  await sleep(700);
  ok('reduced motion: the spinners stand still', now.equals(await page.screenshot()));
}

// Every link of the menu, once clicked, is the one marked, and in view. With
// reduced motion, so that nothing glides and a slow browser has no say in it.
async function menu({ open, ok }, width) {
  const page = await open('/', { viewport: { width, height: 844 }, reducedMotion: 'reduce' });
  await page.locator('nav a').first().waitFor();
  ok(`${width}: nothing marked above the sections`, await page.locator('nav [aria-current]').count() === 0);
  const missed = [];
  for (const id of await page.locator('main section').evaluateAll((all) => all.map((s) => s.id))) {
    await page.evaluate((to) => document.querySelector(`nav [href="#${to}"]`).click(), id);
    await page.waitForFunction((to) => {
      const [link, ...others] = document.querySelectorAll('nav [aria-current]');
      const { left, right } = link ? link.getBoundingClientRect() : {};
      return !others.length && !!link && link.hash === `#${to}` && left >= 0 && right <= window.innerWidth;
    }, id, { timeout: 3000 }).catch(() => missed.push(id));
  }
  ok(`${width}: the menu follows`, !missed.length, missed.join(' '));
}

// Rounded as a window with room beside it, square as a maximised one.
async function corners({ open, ok }, width, radius) {
  const page = await open('/', { viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  const drawn = await page.locator('.live iframe').evaluate((f) => getComputedStyle(f).borderRadius);
  ok(`${width}: the window's corners`, drawn === radius, drawn);
}

async function narrow({ open, shot, ok, sleep }, width, canPlay) {
  const page = await open('/', { viewport: { width, height: 844 } });
  await sleep(SETTLE_MS);
  await shot(`p-${width}`, page);
  const asked = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name));
  const unwanted = asked.filter((name) => /live\.html|\.ttf$/.test(name));
  ok(`${width}: no app, no terminal font`, asked.length > 3 && !unwanted.length, unwanted.join(' '));
  ok(`${width}: a picture of the app`, await page.locator('.still img').evaluate((i) => i.decode().then(() => i.naturalWidth > 1500 && i.getBoundingClientRect().width > 300)));
  ok(`${width}: no button and no taskbar`, await page.locator('.shown .try:visible, .taskbar:visible').count() === 0);
  ok(`${width}: the prompt can be copied`, await page.locator(`#${BUILD.id} .try`).isVisible());
  await shot(`p-${width}-build`, page.locator(`#${BUILD.id}`));
  ok(`${width}: no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  if (!canPlay) return;
  await scrollTo(page, 'panes', sleep);
  ok(`${width}: the clips play`, await starts(page, 'panes'));
}

export default async (tools) => {
  const probe = await tools.open('/');
  const canPlay = await probe.evaluate(() => !!document.createElement('video').canPlayType('video/mp4; codecs="avc1.640028"'));
  await probe.context().close();
  if (!canPlay) console.log('skip  the clips: this browser plays no H.264');
  // One at a time: a page that opens takes the keyboard from the others in Firefox.
  await wide(tools);
  await laptop(tools);
  await corners(tools, 1720, '0px');
  await corners(tools, 2200, '8px');
  if (canPlay) await clips(tools);
  for (const width of [1099, 390]) await narrow(tools, width, canPlay);
  for (const width of [1720, 390]) await menu(tools, width);
};
