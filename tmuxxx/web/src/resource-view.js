// Resource view: the CPU and RAM mark at the far right of the tab row, and the
// report a click on it opens: both readings in numbers over the heaviest
// sessions. What to show comes from resources.js; with no current reading the
// mark's bars are empty and the report is one line saying so.
//
// Presentation only: the mark is in index.html's tab row, the report its
// #resources-template, styles the "resources" section of app.css, words the
// resources object in strings.json. Text is only ever set with textContent.

import { openDropdown } from './dropdown.js';
import { fill } from './words.js';

export class ResourceView {
  // row: the #tabbar element. onClick() is set by the view: the mark was
  // clicked.
  constructor(doc, row, strings) {
    this.doc = doc;
    this.words = strings.resources;
    this.onClick = () => {};
    this.reading = null;
    this.report = null;      // the open report's element
    this.pieces = {};
    for (const t of doc.getElementById('resources-template').content.querySelectorAll('template[data-piece]')) this.pieces[t.dataset.piece] = t;
    this.mark = row.querySelector('.res-mark');
    this.mark.setAttribute('aria-label', this.words.mark);
    this.mark.querySelector('.res-cpu .res-label').textContent = this.words.cpuShort;
    this.mark.querySelector('.res-memory .res-label').textContent = this.words.memoryShort;
    this.mark.addEventListener('mousedown', (e) => e.preventDefault());
    this.mark.addEventListener('click', () => this.onClick());
  }

  _piece(name) {
    return this.pieces[name].content.firstElementChild.cloneNode(true);
  }

  // The reading to draw, or null for none, in the mark and the open report.
  show(reading) {
    this.reading = reading;
    this._drawMeters(this.mark);
    if (this.report) this._drawReport();
  }

  // Opens the report on `layer` under the mark, their right edges aligned;
  // onClose() runs once, when it closes. Returns dropdown.js's handle.
  open(layer, onClose) {
    this.report = this._piece('report');
    const q = (s) => this.report.querySelector(s);
    q('.res-none').textContent = this.words.none;
    q('.res-cpu .res-label').textContent = this.words.cpu;
    q('.res-memory .res-label').textContent = this.words.memory;
    q('.res-by-session').textContent = this.words.sessions;
    q('.res-by-cores').textContent = this.words.cores;
    q('.res-by-memory').textContent = this.words.memory;
    this._drawReport();
    this.mark.classList.add('is-open');
    const r = this.mark.getBoundingClientRect();
    return openDropdown(this.doc, this.report, layer, { x: r.right, y: r.bottom }, () => {
      this.report = null;
      this.mark.classList.remove('is-open');
      onClose();
    });
  }

  // Both bars in `parent`, the mark or the report, each in its level's tone.
  _drawMeters(parent) {
    const { cpu, memory } = this.reading || {};
    const draw = (name, level, percent) => {
      const el = parent.querySelector(`.res-${name}`);
      el.className = `res-meter res-${name}${level ? ` tone-${level}` : ''}`;
      el.querySelector('.res-bar i').style.width = `${percent}%`;
    };
    draw('cpu', cpu && cpu.level, cpu ? cpu.waiting : 0);
    draw('memory', memory && memory.level, memory ? 100 * (1 - memory.free / memory.total) : 0);
  }

  _drawReport() {
    const q = (s) => this.report.querySelector(s);
    const { reading, words } = this;
    q('.res-none').hidden = !!reading;
    q('.res-reading').hidden = !reading;
    if (!reading) return;
    this._drawMeters(this.report);
    const { cpu, memory, by, rows } = reading;
    q('.res-cpu .res-value').textContent = fill(words.waiting, { percent: cpu.waiting });
    q('.res-memory .res-value').textContent = fill(words.free, { free: memory.free.toFixed(1), total: memory.total.toFixed(1) });
    for (const column of ['cores', 'memory']) q(`.res-by-${column}`).classList.toggle('is-sorted', by === column);
    q('.res-rows').replaceChildren(...rows.map((row) => {
      const el = this._piece('row');
      const set = (cls, text) => { el.querySelector(cls).textContent = text; };
      set('.res-tab', row.tab === null ? words.outside : row.tab);
      set('.res-name', row.name || '');
      set('.res-row-cores', row.cores.toFixed(1));
      set('.res-row-memory', fill(words.gb, { size: row.memory.toFixed(1) }));
      return el;
    }));
  }
}
