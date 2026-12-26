// Film: takes a page's pictures at an even rate, however slowly the computer
// draws them. The page's clock stands still but for one frame's time before
// each picture, and so does everything that moves by it: timers, drawing, and
// the stylesheets' animations. Recorded live, a page drawn without a graphics
// card misses frames, and its motion jerks.
//
// It is also a `time` for play.mjs, so that the steps go by the film's clock.
const QUALITY = 95;
// Well under a frame, so that drawing which takes two turns, such as a
// terminal cleared for its new size and then drawn, is whole in the picture.
const DRAW_MS = 4;

// Moves the document's animations on by ms. One that began since the last
// call starts from its beginning, not from the time the last picture took.
function moveAnimations([ms, first]) {
  window.filmed ??= new Set();
  for (const animation of document.getAnimations()) {
    if (!window.filmed.has(animation)) {
      window.filmed.add(animation);
      animation.pause();
      if (!first) animation.currentTime = 0;
      continue;
    }
    const to = Number(animation.currentTime) + ms;
    if (to >= animation.effect.getComputedTiming().endTime) animation.finish();
    else animation.currentTime = to;
  }
}

export class Film {
  // Before the page loads: its clock becomes one that can be stopped.
  static async prepare(page) {
    await page.clock.install();
    await page.addInitScript((ms) => {
      window.requestAnimationFrame = (draw) => setTimeout(() => draw(performance.now()), ms);
      window.cancelAnimationFrame = (id) => clearTimeout(id);
    }, DRAW_MS);
  }

  // box is the part of the window to take, onFrame gets each picture, a JPEG.
  constructor(page, { fps, box, onFrame }) {
    Object.assign(this, { page, box, onFrame, step: 1000 / fps, ms: 0, frames: 0, shown: 0 });
  }

  async start() {
    await this.page.clock.pauseAt(await this.page.evaluate(() => Date.now() + 100));
    await this.moveAnimations(0, true);
  }

  now() {
    return this.ms;
  }

  async sleep(ms) {
    this.ms += ms;
    // Half a ms over, since a frame's length is no round number.
    while ((this.frames + 1) * this.step <= this.ms + 0.5) await this.frame();
  }

  async frame() {
    this.frames += 1;
    // The page's clock counts whole ms.
    const to = Math.round(this.frames * this.step);
    const passed = to - this.shown;
    this.shown = to;
    await this.page.clock.runFor(passed);
    await this.moveAnimations(passed);
    await this.onFrame(await this.page.screenshot({ type: 'jpeg', quality: QUALITY, clip: this.box, caret: 'initial' }));
  }

  // A report has a document of its own.
  async moveAnimations(ms, first = false) {
    await Promise.all(this.page.frames().map((frame) => frame.evaluate(moveAnimations, [ms, first])));
  }
}
