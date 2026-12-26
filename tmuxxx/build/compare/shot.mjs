// Screenshots through a browser's DevTools port, on the Windows side:
//   node.exe shot.mjs <port> <part of the page's address> <out folder> <name> [tab name...]
// clicks each tab and saves <name>-<tab>.png; prints the page's size.
import { writeFile } from 'node:fs/promises';

const [port, match, out, name, ...tabs] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page' && t.url.includes(match));
if (!page) throw new Error('no such page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
const waiting = new Map();
let next = 1;
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (waiting.has(m.id)) waiting.get(m.id)(m.result || m.error);
};
const send = (method, params = {}) => new Promise((r) => { waiting.set(next, r); ws.send(JSON.stringify({ id: next++, method, params })); });
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
await send('Emulation.setFocusEmulationEnabled', { enabled: true });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await evaluate("window.chrome && chrome.webview && chrome.webview.dispatchEvent(new MessageEvent('message', { data: 'j' + JSON.stringify({ type: 'active', active: true }) })), 1");
console.log(await evaluate('JSON.stringify({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, area: document.getElementById("app").getBoundingClientRect() })'));
for (const tab of tabs) {
  await evaluate(`[...document.querySelectorAll('.tab')].find((t) => t.textContent.includes(${JSON.stringify(tab)})).click()`);
  await sleep(2500);
  const r = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(`${out}/${name}-${tab.replaceAll(' ', '')}.png`, Buffer.from(r.data, 'base64'));
}
ws.close();
