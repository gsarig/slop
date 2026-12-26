// The demo's scene as the real app takes it: the sidebar's view and each
// pane's text, made by the demo's own code.
import { readFile } from 'node:fs/promises';

globalThis.fetch = async (url) => ({ json: async () => JSON.parse(await readFile(url, 'utf8')) });
const { DemoSession } = await import('../../web/demo/session.js');
export const scene = await import('../../web/demo/scene.js');
export const screen = await import('../../web/demo/screen.js');

let shown = null;
const view = { bar() {}, render() {}, measure: () => null, sidebarView: (v) => { shown = v; } };
export const session = new DemoSession({ view, viewers: {}, panelConfig: {}, createTerminal: () => ({}) });
session.fresh = false;
session.start();
export const sidebar = shown;
