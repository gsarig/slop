// Runs one file of checks in a headless browser: node check.mjs [steps.mjs |
// hubs.mjs | small.mjs | features.mjs | page.mjs]. W, H and DPR set the window,
// BROWSER the engine (browser.mjs). Pictures go to shots/.
//
// A file's default export does the checks; it gets the page, opened and
// settled, and open() for more of them. `path` names the page it wants, null
// for none; without it that is the app.
import { setTimeout as sleep } from 'node:timers/promises';
import { start } from './browser.mjs';

const SETTLE_MS = 2500;
// The most a wait may take, for a busy computer; each ends as soon as it can.
const TIMEOUT_MS = 20000;
const { default: run, path = '/live.html' } = await import(`./${process.argv[2] || 'steps.mjs'}`);
const browser = await start({ width: Number(process.env.W || 1720), height: Number(process.env.H || 980), scale: Number(process.env.DPR || 1) });
let failed = 0;
const ok = (name, pass, extra = '') => { if (!pass) failed++; console.log(pass ? 'ok  ' : 'FAIL', name, extra); };
try {
  const open = async (at, context) => {
    const page = await browser.open(at, context);
    page.setDefaultTimeout(TIMEOUT_MS);
    return page;
  };
  const page = path && await open(path);
  if (page) await sleep(SETTLE_MS);
  const shot = (n, of = page) => of.screenshot({ path: `shots/${n}.png` });
  await run({ page, open, shot, ok, sleep });
  ok('no page errors', !browser.errors.length, browser.errors.slice(0, 6).join('\n'));
} catch (e) {
  ok('ran to its end', false, e.message.split('\n').slice(0, 6).join('\n'));
} finally {
  await browser.stop();
}
process.exit(failed ? 1 : 0);
