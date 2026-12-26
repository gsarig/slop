// Lifecycle view: a ticket's lifecycle (stages.js) drawn three ways. In the
// sidebar, beside a session's model: the current stage's number and name, the
// status note's age when it is stale and "ticket", over a bar of one segment
// per stage. In the pane header, a chip of one dot per stage and the
// current stage's name. Under the chip, on a click, a table of every stage
// with its marker and detail, whose footer opens the status note.
//
// Presentation only: markup is the #lifecycle-template in index.html (one
// inner template per piece), styles the "Ticket lifecycle" section of
// app.css, words the lifecycle object in strings.json. Stage names come from
// the data. Text is only ever set with textContent.

import { openDropdown } from './dropdown.js';
import { workingDaysSince, ageLevel } from './stages.js';
import { fill } from './words.js';

// A stage's state to the class its segment, dot and table row carry.
const STATE_CLASS = { done: 'done', current: 'now', pending: 'pend', skipped: 'skip' };

export class LifecycleView {
  // template: the #lifecycle-template; strings: strings.json's words.
  constructor(doc, template, strings) {
    this.doc = doc;
    this.words = strings.lifecycle || {};
    this.pieces = {};
    for (const t of template.content.querySelectorAll('template[data-piece]')) this.pieces[t.dataset.piece] = t;
  }

  _piece(name) {
    return this.pieces[name].content.firstElementChild.cloneNode(true);
  }

  // The note's date and age in words: today, 1 working day or more.
  _tip(stages, days) {
    const key = days === 0 ? 'tip0' : days === 1 ? 'tip1' : 'tipN';
    return fill(this.words[key] || '', { date: stages.date, days });
  }

  _marks(parent, stages) {
    for (const s of stages.list) {
      const i = this.doc.createElement('i');
      i.className = STATE_CLASS[s.state];
      parent.append(i);
    }
  }

  // The sidebar line for `today` (a Date): the age shows from WARN_AT
  // working days, and the tooltip always gives the note's date.
  line(stages, today) {
    const el = this._piece('line');
    const q = (s) => el.querySelector(s);
    const days = workingDaysSince(stages.date, today);
    const level = ageLevel(days, stages.finished);
    q('.life-n').textContent = fill(this.words.count || '', { n: stages.current + 1, total: stages.list.length });
    q('.life-name').textContent = stages.list[stages.current].name;
    const age = q('.life-age');
    if (level) {
      age.textContent = fill(this.words.age || '', { days });
      age.classList.add(`age-${level}`);
    } else {
      age.remove();
    }
    q('.life-word').textContent = this.words.source || '';
    this._marks(q('.life-bar'), stages);
    el.title = this._tip(stages, days);
    return el;
  }

  // The header chip. onOpen(rect) gets the chip's own rectangle in window
  // pixels. A press leaves the keyboard where it is, as the header's items do.
  chip(stages, onOpen) {
    const el = this._piece('chip');
    const name = stages.list[stages.current].name;
    this._marks(el.querySelector('.lchip-dots'), stages);
    el.querySelector('.lchip-name').textContent = name;
    el.title = fill(this.words.chip || '', { name });
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', () => onOpen(el.getBoundingClientRect()));
    return el;
  }

  // The table, opened by dropdown.js on `layer` with its top right at `at`,
  // which also gives its handle and calls onClose. onOpenNote(url) is the
  // footer's click, offered only when the note has a link.
  table(stages, today, layer, at, onOpenNote, onClose) {
    const el = this._piece('table');
    const q = (s) => el.querySelector(s);
    q('.ltable-title').textContent = fill(this.words.title || '', { ticket: stages.ticket, route: stages.route });
    const rows = q('.ltable-rows');
    stages.list.forEach((s) => {
      const row = this._piece('table-row');
      row.classList.add(STATE_CLASS[s.state]);
      row.querySelector('.ltable-mark i').className = STATE_CLASS[s.state];
      row.querySelector('.ltable-name').textContent = s.name;
      const detail = row.querySelector('.ltable-detail');
      detail.textContent = s.detail;
      detail.title = s.detail;
      rows.append(row);
    });
    const foot = q('.ltable-foot');
    foot.textContent = this._tip(stages, workingDaysSince(stages.date, today));
    if (stages.url) {
      foot.textContent += this.words.footerOpen || '';
      foot.classList.add('link');
      foot.addEventListener('click', () => onOpenNote(stages.url));
    }
    return openDropdown(this.doc, el, layer, at, onClose);
  }
}
