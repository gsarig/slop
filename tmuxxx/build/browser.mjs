// Browser: serves web/ on a free port and opens its pages in a headless
// browser, for the checks and the clip recorder. BROWSER picks the engine:
// chromium (the default), firefox or webkit.
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import playwright from 'playwright';

const BUILD = fileURLToPath(new URL('.', import.meta.url));
const ENGINE = process.env.BROWSER || 'chromium';
const SERVER_MS = 10000;

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

async function serve(port) {
  // Quiet: it reports every request the browser gave up, such as a clip scrolled past.
  const server = spawn('python3', [`${BUILD}../serve.py`, String(port)], { stdio: 'ignore' });
  // It ends with this process at the latest, however that ends, and does not
  // hold it open.
  server.unref();
  const kill = () => server.kill();
  process.once('exit', kill);
  for (const end = Date.now() + SERVER_MS; Date.now() < end;) {
    try {
      await fetch(`http://127.0.0.1:${port}/live.html`);
      return () => { process.off('exit', kill); kill(); };
    } catch {
      await sleep(50);
    }
  }
  throw new Error('serve.py did not start');
}

// Starts both. Returns:
//   open(path, context): a page of its own in a new context (Playwright's
//     options, over the size given here), loaded; its errors go to `errors`.
//     A third argument, prepare(page), runs before it loads.
//   errors: page errors, console errors, failed requests and answers.
//   stop(): ends both.
export async function start({ width, height, scale = 1 }) {
  // fonts.conf names its folder from the working folder.
  process.chdir(BUILD);
  const port = await freePort();
  const stopServer = await serve(port);
  // The scale and size are flags too: with the page's emulation alone,
  // xterm.js's canvas is measured at the browser's own scale.
  const chromium = {
    args: [`--force-device-scale-factor=${scale}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--window-size=${width},${height}`],
  };
  const browser = await playwright[ENGINE].launch({
    ...(ENGINE === 'chromium' ? chromium : {}), env: { ...process.env, FONTCONFIG_FILE: `${BUILD}fonts.conf` },
  });
  const errors = [];
  return {
    errors,
    async open(path, context = {}, prepare = () => {}) {
      const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, ...context })).newPage();
      const add = (text) => errors.push(`${path}: ${text}`);
      page.on('pageerror', (e) => add(e.stack || e.message));
      // In WebKit a screenshot adds a style of Playwright's own, which the
      // page's content policy refuses. Chromium would report one of the page's.
      const ofShot = (text) => ENGINE === 'webkit' && text.startsWith('Refused to apply a stylesheet');
      page.on('console', (m) => { if (m.type() === 'error' && !ofShot(m.text())) add(m.text()); });
      // A browser drops a video's request as soon as it has enough of it, and
      // the live app's when it's opened anew before they have ended.
      const dropped = (r) => r.url().endsWith('.mp4') || /abort|cancel/i.test(r.failure()?.errorText);
      page.on('requestfailed', (r) => { if (!dropped(r)) add(`failed ${r.url()}: ${r.failure()?.errorText}`); });
      page.on('response', (r) => { if (r.status() >= 400) add(`${r.status()} ${r.url()}`); });
      await prepare(page);
      await page.goto(`http://127.0.0.1:${port}${path}`);
      return page;
    },
    async stop() {
      await browser.close();
      stopServer();
    },
  };
}
