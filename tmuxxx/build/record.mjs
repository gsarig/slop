// Clip recorder: plays features in the demo and writes web/clips/<id>.mp4 with
// its first picture, <id>.jpg, or only the picture for a feature that is one.
// `app` is the app as it opens, which a narrow window shows in place of it.
// The only file that knows ffmpeg. film.mjs takes the frames.
//
//   record.mjs [id ...]     all features by default
//
// sizes.js there holds each picture's size as the app shows it, so the page
// can keep its place before it loads. phone-screen.jpg is a photo of a real
// phone and is never touched here.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURES } from '../web/features/index.js';
import { SIZES } from '../web/clips/sizes.js';
import { start } from './browser.mjs';
import { Film } from './film.mjs';
import { play, settled } from './play.mjs';

const CLIPS = fileURLToPath(new URL('../web/clips/', import.meta.url));
const WINDOW = { width: 1720, height: 980 };
const APP = { id: 'app', picture: true, window: { width: 1540, height: 1320 } };
const ALL = [APP, ...FEATURES];
const MAX_WIDTH = 1920;
const SCALE = 2;
const FPS = 60;
const LAST_MS = 1500;
const ENCODE = ['-an', '-map_metadata', '-1', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];

const ffmpeg = (...args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
const even = (n) => 2 * Math.floor(n / 2);

// The part of the window a feature shows, in its pixels.
async function part(page, { crop, pad = {} }) {
  const { width, height } = page.viewportSize();
  if (!crop) return { x: 0, y: 0, width, height };
  const box = await page.locator(crop).first().boundingBox();
  const left = Math.max(0, Math.floor(box.x - (pad.left || 0)));
  const top = Math.max(0, Math.floor(box.y - (pad.top || 0)));
  return {
    x: left, y: top,
    width: even(Math.min(width, Math.ceil(box.x + box.width + (pad.right || 0))) - left),
    height: even(Math.min(height, Math.ceil(box.y + box.height + (pad.bottom || 0))) - top),
  };
}

// Plays a feature into its clip, which is the box in the window, and its own first frame.
async function clip(page, feature, box) {
  const file = join(CLIPS, `${feature.id}.mp4`);
  const encoder = spawn('ffmpeg', [
    '-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-',
    '-vf', `scale='min(${MAX_WIDTH},iw)':-2:flags=lanczos`, ...ENCODE, file,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const ended = once(encoder, 'exit');
  const film = new Film(page, { fps: FPS, box, onFrame: async (jpeg) => { if (!encoder.stdin.write(jpeg)) await once(encoder.stdin, 'drain'); } });
  await film.start();
  await play(page, feature, film);
  await film.sleep(LAST_MS);
  encoder.stdin.end();
  const [code] = await ended;
  if (code) throw new Error(`${feature.id}: ffmpeg ended with ${code}`);
  ffmpeg('-i', file, '-frames:v', '1', '-q:v', '3', '-map_metadata', '-1', join(CLIPS, `${feature.id}.jpg`));
}

async function record(feature) {
  // A bigger app is a smaller window drawn at a larger scale, as the app's
  // own zoom makes it.
  const { id, scale = 1, live = 'live.html', window = WINDOW } = feature;
  const size = { width: Math.round(window.width / scale), height: Math.round(window.height / scale) };
  const browser = await start({ ...size, scale: SCALE * scale });
  try {
    const page = await browser.open(`/${live}?at=${id}`, {}, Film.prepare);
    await settled(page);
    // A clip has the page's text beside it, and no link in it works.
    await page.addStyleTag({ content: '.bubble { display: none; }' });
    const box = await part(page, feature);
    const files = [`${id}.jpg`];
    if (feature.picture) {
      await page.screenshot({ path: join(CLIPS, `${id}.jpg`), clip: box, quality: 90 });
    } else {
      await clip(page, feature, box);
      files.unshift(`${id}.mp4`);
    }
    if (browser.errors.length) throw new Error(`${id}: ${browser.errors.join('\n')}`);
    SIZES[id] = [box.width, box.height];
    console.log(files.map((f) => `${f} ${Math.round(statSync(join(CLIPS, f)).size / 1024)} KB`).join(', '));
  } finally {
    await browser.stop();
  }
}

const ids = process.argv.slice(2);
const unknown = ids.filter((id) => !ALL.some((f) => f.id === id));
if (unknown.length) throw new Error(`no such feature: ${unknown.join(', ')}`);
for (const feature of ALL) if (!ids.length || ids.includes(feature.id)) await record(feature);
const lines = ALL.filter((f) => SIZES[f.id]).map((f) => `  '${f.id}': [${SIZES[f.id].join(', ')}],\n`);
writeFileSync(join(CLIPS, 'sizes.js'), `// Written by build/record.mjs: each picture's width and height in the app.\nexport const SIZES = {\n${lines.join('')}};\n`);
