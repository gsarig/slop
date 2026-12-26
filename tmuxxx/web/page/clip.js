// Clip: one feature's video as a button. It plays while enough of it is on
// screen; a press stops it, and one the visitor stopped stays stopped. With
// reduced motion it waits for a press.
import { SITE } from './site.js';

const ON_SCREEN = 0.25;

export function clip({ id, shows }, [width, height]) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'clip';
  const video = Object.assign(document.createElement('video'), {
    src: `clips/${id}.mp4`, poster: `clips/${id}.jpg`, width, height, preload: 'none', muted: true, loop: true, playsInline: true,
  });
  const mark = document.createElement('span');
  mark.className = 'mark';
  button.append(video, mark);

  let wanted = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let onScreen = false;
  const update = () => {
    button.classList.toggle('stopped', !wanted);
    button.setAttribute('aria-label', `${wanted ? SITE.pause : SITE.play}: ${shows}`);
    if (!wanted || !onScreen) {
      video.pause();
      return;
    }
    video.play().catch((e) => {
      // A pause that came before the video did: scrolled past.
      if (e.name === 'AbortError') return;
      wanted = false;
      update();
    });
  };
  button.addEventListener('click', () => {
    wanted = !wanted;
    update();
  });
  new IntersectionObserver((entries) => {
    onScreen = entries.at(-1).isIntersecting;
    update();
  }, { threshold: ON_SCREEN }).observe(button);
  update();
  return button;
}
