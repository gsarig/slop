// Bar view: the tab row's own items around the tabs, as Windows Terminal's
// tmux bar shows them: the back and forward carets first, the floating-shell
// button right after the tabs, then the next meeting and the running icons
// (data from bar-feed.js). After the floating-shell button comes voice mode's
// microphone (voice.js gives its state), whose level bars are set from the
// listener's level messages only, never by an endless CSS animation, which
// would make the page draw non-stop.
// Markup is in index.html, styles in app.css, tooltips in strings.json;
// every text is set with textContent.
//
// The meeting's text gives way first in a narrow window (CSS shrink factors):
// it shortens with an ellipsis, its full text in its tooltip, and only once
// just its icon is left are the tabs clipped.

import { parseBorderLabel } from './border-label.js';

// The only tones the tab row keeps from the running items: Claude's glyph,
// and the counts tied to a profile. Every other glyph and count is neutral,
// a stale item's red included (the sidebar's running card still shows it).
const GLYPH_TONES = new Set(['claude']);
const COUNT_TONES = new Set(['personal', 'work']);

// The microphone's states (voice.js), each a class app.css styles.
const MIC_STATES = ['off', 'starting', 'listening', 'hearing', 'dim'];
// Each level bar's share of the level, so the three differ; the lowest a bar
// shrinks to.
const LEVEL_SHARES = [0.6, 1, 0.75];
const LEVEL_FLOOR = 0.15;

export class BarView {
  // row: the #tabbar element. onHistory(back), onFloatShell() and onMic()
  // are set by the view: a caret was clicked, back true for ‹, the
  // floating-shell button or the microphone.
  constructor(doc, row, strings) {
    this.doc = doc;
    this.onHistory = () => {};
    this.onFloatShell = () => {};
    this.onMic = () => {};
    this.back = row.querySelector('.caret.back');
    this.forward = row.querySelector('.caret.forward');
    this.floatShell = row.querySelector('.float-shell');
    this.floatShell.title = strings.floatShell || '';
    this.floatShell.addEventListener('mousedown', (e) => e.preventDefault());
    this.floatShell.addEventListener('click', () => this.onFloatShell());
    this.micButton = row.querySelector('.mic');
    this.micButton.title = strings.voiceButton || '';
    this.micBars = [...this.micButton.querySelectorAll('.mic-levels i')];
    this.micButton.addEventListener('mousedown', (e) => e.preventDefault());
    this.micButton.addEventListener('click', () => this.onMic());
    this.bell = row.querySelector('.meeting-icon');
    this.meetingText = row.querySelector('.meeting-text');
    this.runningEl = row.querySelector('.running');
    this.template = doc.getElementById('running-template');
    this.back.title = strings.historyBack || '';
    this.forward.title = strings.historyForward || '';
    for (const [el, back] of [[this.back, true], [this.forward, false]]) {
      el.addEventListener('mousedown', (e) => e.preventDefault());
      el.addEventListener('click', () => this.onHistory(back));
    }
    this._meeting = null;
    this._running = null;
  }

  // { back, forward }: which carets show.
  history(flags) {
    this.back.hidden = !flags.back;
    this.forward.hidden = !flags.forward;
  }

  // The floating-shell button's state (session.js): 'none', 'open' or
  // 'active', as a class app.css colours.
  floatState(state) {
    this.floatShell.classList.toggle('is-open', state === 'open');
    this.floatShell.classList.toggle('is-active', state === 'active');
  }

  // The microphone: one of MIC_STATES, and while hearing the level, 0 to 1,
  // as the bars' heights.
  mic(state, level = 0) {
    for (const s of MIC_STATES) this.micButton.classList.toggle(`is-${s}`, s === state);
    this.micBars.forEach((bar, i) => {
      const h = state === 'hearing' ? Math.min(1, Math.max(LEVEL_FLOOR, level * LEVEL_SHARES[i])) : LEVEL_FLOOR;
      bar.style.transform = `scaleY(${h})`;
    });
  }

  // The meeting script's text: its Nerd Font bell, then the rest. '' hides it.
  // The space the script prints after the bell is kept (app.css keeps it with
  // white-space: pre), as Windows Terminal shows it. The tooltip is the words
  // alone: the native tooltip has no Nerd Font, so the bell would be a box.
  meeting(text) {
    const value = text || '';
    if (value === this._meeting) return;
    this._meeting = value;
    const runs = parseBorderLabel(value, null);
    const icon = runs.filter((r) => r.icon).map((r) => r.text).join('');
    const rest = runs.filter((r) => !r.icon).map((r) => r.text).join('');
    const words = rest.trim();
    this.bell.textContent = icon;
    this.bell.hidden = !icon;
    this.meetingText.textContent = icon ? rest.trimEnd() : words;
    this.meetingText.hidden = !words;
    this.bell.title = words;
    this.meetingText.title = words;
  }

  // The running items, in order: each glyph in its tone, its count as a badge
  // where the bar shows one, its label as the tooltip.
  running(items) {
    const list = items || [];
    const key = JSON.stringify(list);
    if (key === this._running) return;
    this._running = key;
    this.runningEl.replaceChildren(...list.map((it) => {
      const el = this.template.content.firstElementChild.cloneNode(true);
      const glyph = el.querySelector('.run-glyph');
      glyph.textContent = it.glyph;
      if (GLYPH_TONES.has(it.glyphTone)) glyph.classList.add(`tone-${it.glyphTone}`);
      const badge = el.querySelector('.run-badge');
      badge.textContent = String(it.count);
      badge.hidden = !it.countShown;
      if (COUNT_TONES.has(it.countTone)) badge.classList.add(`tone-${it.countTone}`);
      el.title = it.label;
      return el;
    }));
    this.runningEl.hidden = !list.length;
  }
}
