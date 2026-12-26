// Question box: tmux's command-prompt and confirm-before asked by the page.
// actions.js decides what each key does; this draws the box from index.html's
// #question-template with textContent only, keeps the answer in a real <input>
// (so pasting, Greek and the usual editing keys work) and hands every other
// key to the spec. Styles in app.css.
//
// spec: { kind ('text' | 'key' | 'digits' | 'yesno'), labelKey, words,
//   input, yesKey, key(name) -> handled, text(t), changed(value), yes(), no(),
//   cancel() }. The box is its own handle: value, insert(text), setValue(v),
//   key(name) for a queued editing key, next(prompt), focus(), close().

import { keyEventName } from './keys.js';
import { fill } from './words.js';

// Keys the field edits with itself when the spec does not take them.
const EDITING = new Set([
  'BSpace', 'DC', 'Left', 'Right', 'Home', 'End', 'S-Left', 'S-Right', 'S-Home', 'S-End',
  'C-Left', 'C-Right', 'C-S-Left', 'C-S-Right', 'C-h', 'C-a',
]);
// Kept between the box and the window's edge, in CSS pixels.
const EDGE = 4;
// The box's inset in the pane's island, and its width in a narrow pane.
const INSET = 6;
const NARROW = 272;
const NARROW_WIDTH = 260;

export class Question {
  // island: the pane's island in window pixels { left, top, width, height }.
  constructor(doc, template, layer, strings, spec, island, onClose) {
    this.doc = doc;
    this.strings = strings;
    this.spec = spec;
    this.closed = false;
    this.onClose = onClose || (() => {});
    this.el = template.content.querySelector('.question').cloneNode(true);
    this.label = this.el.querySelector('.q-label');
    this.field = this.el.querySelector('.q-field');
    this.hint = this.el.querySelector('.q-hint');
    const buttons = this.el.querySelector('.q-buttons');
    const typed = spec.kind === 'text' || spec.kind === 'digits';
    this.field.hidden = !typed;
    buttons.hidden = spec.kind !== 'yesno';
    this.hint.hidden = spec.kind === 'yesno';
    this.hint.textContent = typed ? strings.askHintText : strings.askHintKey;
    if (spec.kind === 'yesno') {
      const yes = this.el.querySelector('.q-yes');
      const no = this.el.querySelector('.q-no');
      yes.textContent = fill(strings.askYes, { key: spec.yesKey || 'y' });
      no.textContent = strings.askNo;
      yes.addEventListener('click', () => this.spec.yes());
      no.addEventListener('click', () => this.spec.no());
    }
    this._show(spec);
    this.field.addEventListener('keydown', (e) => this._keydown(e));
    this.el.addEventListener('keydown', (e) => {
      if (e.target !== this.field) this._keydown(e);
    });
    this.field.addEventListener('input', () => this.spec.changed(this.field.value));
    layer.append(this.el);
    this._place(island);
    this.focus();
  }

  get value() {
    return this.field.value;
  }

  // Queued text, at the caret.
  insert(text) {
    const f = this.field;
    f.setRangeText(text, f.selectionStart ?? f.value.length, f.selectionEnd ?? f.value.length, 'end');
  }

  setValue(v) {
    this.field.value = v;
    this.field.setSelectionRange(v.length, v.length);
  }

  // A queued editing key, done as the field would do it.
  key(name) {
    const f = this.field;
    const before = f.value;
    const start = f.selectionStart ?? before.length;
    const end = f.selectionEnd ?? before.length;
    if (name === 'BSpace' || name === 'C-h') {
      if (start !== end) f.setRangeText('', start, end, 'end');
      else if (start > 0) f.setRangeText('', start - 1, start, 'end');
    } else if (name === 'DC') {
      if (start !== end) f.setRangeText('', start, end, 'end');
      else f.setRangeText('', start, start + 1, 'end');
    } else if (name === 'Left') f.setSelectionRange(Math.max(0, start - 1), Math.max(0, start - 1));
    else if (name === 'Right') f.setSelectionRange(end + 1, end + 1);
    else if (name === 'Home' || name === 'C-a') f.setSelectionRange(0, 0);
    else if (name === 'End' || name === 'C-e') f.setSelectionRange(before.length, before.length);
    if (f.value !== before) this.spec.changed(f.value);
  }

  // The next prompt of a question with several.
  next(prompt) {
    this._show(prompt);
    this.focus();
  }

  focus() {
    if (!this.field.hidden) this.field.focus();
    else this.el.focus();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.el.remove();
    this.onClose();
  }

  _show({ labelKey, words, input }) {
    const labels = this.strings.askLabels || {};
    this.label.textContent = (labelKey && labels[labelKey]) || words || '';
    this.setValue(input || '');
  }

  // Keys the spec takes are its; in a text question the rest edit the field
  // as the browser does, and typed text, pastes and composition go into it.
  _keydown(e) {
    const { action, name } = keyEventName(e, this.field.selectionStart !== this.field.selectionEnd);
    if (action.action === 'pass') return;
    if (this.spec.kind !== 'text') {
      e.preventDefault();
      if (action.action === 'key') this.spec.key(name);
      else if (action.action === 'text') this.spec.text(action.text);
      return;
    }
    if (action.action === 'key') {
      if (this.spec.key(name)) e.preventDefault();
      else if (!EDITING.has(name)) e.preventDefault();
    }
    // A Ctrl key Windows Terminal keeps does nothing here either.
    if (action.action === 'none') e.preventDefault();
    // text, paste and copy: the field's own.
  }

  _place(island) {
    const w = this.doc.documentElement.clientWidth;
    const narrow = island.width < NARROW;
    const width = narrow ? NARROW_WIDTH : island.width - 2 * INSET;
    const left = narrow ? Math.max(EDGE, Math.min(island.left + INSET, w - width - EDGE)) : island.left + INSET;
    this.el.style.width = `${width}px`;
    this.el.style.left = `${left}px`;
    const h = this.el.getBoundingClientRect().height;
    this.el.style.top = `${Math.max(EDGE, island.top + island.height - INSET - h)}px`;
  }
}
