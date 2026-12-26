// The menu's place: marks the link of the section you are in, and slides the
// menu sideways to keep that link in view.

// The section that has reached this far from the window's top is the one you
// are in. Just under where a click on a link brings a section, so the link you
// clicked is the one marked.
const LINE = 150;
const CALM = window.matchMedia('(prefers-reduced-motion: reduce)');

export function follow(nav, sections) {
  let marked = null;
  const mark = () => {
    const page = document.documentElement;
    const atEnd = window.scrollY + window.innerHeight >= page.scrollHeight - 1;
    const here = atEnd ? sections.at(-1) : sections.findLast((s) => s.getBoundingClientRect().top <= LINE);
    const link = here ? nav.querySelector(`[href="#${here.id}"]`) : null;
    if (link === marked) return;
    marked?.removeAttribute('aria-current');
    marked = link;
    marked?.setAttribute('aria-current', 'true');
    const left = link ? link.offsetLeft - (nav.clientWidth - link.offsetWidth) / 2 : 0;
    nav.scrollTo({ left, behavior: CALM.matches ? 'instant' : 'smooth' });
  };
  window.addEventListener('scroll', mark, { passive: true });
  window.addEventListener('resize', mark);
  mark();
}
