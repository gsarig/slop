// Player: does a feature's `play` steps (web/features/index.js) on its open
// page, for the clip recorder and the checks.
//
// A step does one thing, then waits, then checks:
//   click, rightClick, hover: a selector, and `at` for a spot in it, [x, y]
//     pixels from its corner, where a terminal's text has no element of its own
//   drag: a selector, by [x, y] pixels
//   drop: a selector, a file named `file`
//   key: a key or a chord; type: some text
//   wait: ms; expect: a selector of something that must be on screen by then
// `text` narrows a selector to an element holding it, and frame: true looks
// inside the report's frame.
//
// The browser draws no pointer, so an arrow is drawn on the page and moved
// together with every mouse move.
//
// The steps go by `time`: { now(), sleep(ms), step }, step being the ms between
// two moves of a glide. It is the computer's own unless the caller brings one.
import { setTimeout as sleep } from 'node:timers/promises';

const EXPECT_MS = 5000;
const GLIDE_MS = 550;
const DRAG_MS = 900;
const PRESS_MS = 60;
const TYPE_MS = 70;
const SETTLE_MS = 2500;
const POINTER = '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22"><path d="M3 2v15l4-3.6 2.6 6 2.7-1.2-2.6-5.8 5.3-.4z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
const FILE_STYLE = 'position:absolute;left:16px;top:18px;padding:4px 9px;border-radius:5px;background:#3a3c42;color:#e6e6e8;font:12px "Segoe UI",sans-serif;white-space:nowrap;box-shadow:0 4px 14px #0008';

const REAL = { now: () => performance.now(), sleep, step: 14 };

const middle = (box) => [box.x + box.width / 2, box.y + box.height / 2];
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2);

class Player {
  constructor(page, time) {
    this.page = page;
    this.time = time;
    const { width, height } = page.viewportSize();
    this.at = [width / 2, height / 2];
  }

  async drawPointer() {
    await this.page.evaluate(([svg, [x, y]]) => {
      const el = document.createElement('div');
      el.id = 'pointer';
      el.style.cssText = `position:fixed;left:-3px;top:-2px;z-index:99;pointer-events:none;transform:translate(${x}px,${y}px)`;
      el.innerHTML = svg;
      document.body.append(el);
    }, [POINTER, this.at]);
  }

  async moveTo([x, y]) {
    this.at = [x, y];
    await Promise.all([
      this.page.mouse.move(x, y),
      this.page.evaluate(([px, py]) => { document.getElementById('pointer').style.transform = `translate(${px}px,${py}px)`; }, [x, y]),
    ]);
  }

  // By the clock, so a slow machine makes fewer steps and not a longer glide.
  async glide([x, y], ms = GLIDE_MS) {
    const [fromX, fromY] = this.at;
    const began = this.time.now();
    for (let t = 0; t < 1;) {
      t = Math.min(1, (this.time.now() - began) / ms);
      await this.moveTo([fromX + (x - fromX) * ease(t), fromY + (y - fromY) * ease(t)]);
      await this.time.sleep(this.time.step);
    }
  }

  find(selector, { text, frame }) {
    const root = frame ? this.page.frameLocator('.pv-frame') : this.page;
    return root.locator(selector, { hasText: text }).filter({ visible: true }).first();
  }

  // Goes to the middle of a step's element, or to its spot `at`, once
  // Playwright finds it in view, still and not covered.
  async reach(selector, step) {
    const target = this.find(selector, step);
    await target.hover({ trial: true });
    const box = await target.boundingBox();
    await this.glide(step.at ? [box.x + step.at[0], box.y + step.at[1]] : middle(box));
  }

  async press(button) {
    await this.page.mouse.down({ button });
    await this.time.sleep(PRESS_MS);
    await this.page.mouse.up({ button });
  }

  async drag(step) {
    await this.reach(step.drag, step);
    await this.page.mouse.down();
    await this.glide([this.at[0] + step.by[0], this.at[1] + step.by[1]], DRAG_MS);
    await this.page.mouse.up();
  }

  // The events a file from Explorer would bring, from a file made in the page.
  async drop(step) {
    const box = await this.find(step.drop, step).boundingBox();
    await this.page.evaluate(([name, css]) => {
      const el = document.createElement('span');
      el.style.cssText = css;
      el.textContent = name;
      document.getElementById('pointer').append(el);
    }, [step.file, FILE_STYLE]);
    await this.moveTo([box.x + box.width * 0.9, box.y + box.height * 0.9]);
    await this.glide(middle(box), DRAG_MS);
    await this.page.evaluate(([name, [x, y]]) => {
      document.querySelector('#pointer span').remove();
      const data = new DataTransfer();
      data.items.add(new File([''], name));
      for (const type of ['dragover', 'drop']) {
        document.elementFromPoint(x, y).dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: data }));
      }
    }, [step.file, this.at]);
  }

  async step(step) {
    if (step.click) { await this.reach(step.click, step); await this.press('left'); }
    if (step.rightClick) { await this.reach(step.rightClick, step); await this.press('right'); }
    if (step.hover) await this.reach(step.hover, step);
    if (step.drag) await this.drag(step);
    if (step.drop) await this.drop(step);
    if (step.key) await this.page.keyboard.press(step.key);
    for (const letter of step.type || '') {
      await this.page.keyboard.type(letter);
      await this.time.sleep(TYPE_MS);
    }
    if (step.wait) await this.time.sleep(step.wait);
    if (step.expect) await this.find(step.expect, step).waitFor({ timeout: EXPECT_MS });
  }
}

// Waits until the app has drawn itself, and what its start opened with it.
export async function settled(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.frame.active, .frame.empty').first().waitFor();
  await sleep(SETTLE_MS);
}

export async function play(page, feature, time = REAL) {
  const player = new Player(page, time);
  await player.drawPointer();
  for (const step of feature.play) {
    try {
      await player.step(step);
    } catch (e) {
      throw new Error(`${feature.id}, at ${JSON.stringify(step)}: ${e.message}`, { cause: e });
    }
  }
}
