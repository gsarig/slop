// Every feature's demo, a few at a time: it opens its own page at the feature,
// starts where the feature's file says and plays its clip's steps.
import { FEATURES } from '../web/features/index.js';
import { play, settled } from './play.mjs';

export const path = null;
const AT_ONCE = 2;

// What is on screen, in the words of a feature's `start`.
const shown = (page) => page.evaluate(() => {
  const on = (selector) => [...document.querySelectorAll(selector)].find((el) => el.checkVisibility());
  const { classList, dataset } = on('.frame.active, .frame.empty') || { classList: [], dataset: {} };
  return {
    pane: dataset.pane, tab: document.querySelector('.tab.current').dataset.window, empty: [...classList].includes('empty'),
    // An orchestrator's own report is no part of a start.
    viewer: (/viewer-(diff|merge)/.exec((on('.panel .panel-body') || {}).className) || [])[1],
    notice: !document.getElementById('notice').hidden,
  };
});

// What a play leaves behind that its own steps do not look for.
const AFTER = {
  projects: async (page) => await page.locator('.sb-pill').count() === 0 && await page.locator('.tab.current .count').innerText() === '2',
  questions: async (page) => await page.locator('.tab', { hasText: 'Skynet (keep an eye on)' }).count() === 1,
};

export default async ({ open, ok }) => {
  const waiting = [...FEATURES];
  const worker = async () => {
    for (let f = waiting.shift(); f; f = waiting.shift()) {
      const page = await open(`/${f.live || 'live.html'}?at=${f.id}`);
      await settled(page);
      const at = await shown(page);
      const { pane, tab, float, viewer, notice } = f.start;
      const right = (float ? at.pane === '%8' : pane ? at.pane === pane : at.tab === tab) && at.viewer === viewer && at.notice === !!notice;
      ok(`${f.id} starts in place`, right, right ? '' : JSON.stringify(at));
      if (!f.picture) {
        try {
          await play(page, f);
          ok(`${f.id} plays`, !AFTER[f.id] || await AFTER[f.id](page));
        } catch (e) {
          ok(`${f.id} plays`, false, e.message.split('\n').slice(0, 6).join('\n'));
        }
      }
      await page.context().close();
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
};
