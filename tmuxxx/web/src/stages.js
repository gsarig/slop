// Stages: a ticket's lifecycle, read from the pane option @claude_stages, and
// the rule for how old its status note is. Pure, so it runs under Node tests;
// lifecycle.js draws the result.
//
// The option holds one line of JSON, written by the Claude status line from
// the lifecycle line in the ticket's status note:
//   {"v": 1, "ticket", "route", "date": "YYYY-MM-DD", "url",
//    "stages": [{ "name", "state", "detail" }, ...]}
// Nine stages in the writer's order; the page holds no copy of their names,
// and the last one is Done by position. Unlike header items, a lifecycle with
// one stage unreadable means nothing, so any fault gives no lifecycle at all.

// The age, in working days, from which the note reads as stale ('warn') and
// as very stale ('old').
export const WARN_AT = 3;
export const OLD_AT = 6;

const STAGE_COUNT = 9;
const STATES = new Set(['done', 'current', 'pending', 'skipped']);
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// value: the option's text. Returns { stages, error }: stages null when the
// option is empty or unreadable, error the reason when unreadable. Otherwise
// stages is { ticket, route, date, url, list: [{ name, state, detail }],
// current, finished }: current the index of the current stage (the last one
// when finished), finished true when the last stage is current or done.
export function parseStages(value) {
  const none = (error) => ({ stages: null, error });
  if (!value) return none(null);
  let doc;
  try {
    doc = JSON.parse(value);
  } catch (err) {
    return none(`not JSON: ${err.message}`);
  }
  if (!isObject(doc) || doc.v !== 1) return none(`version ${isObject(doc) ? JSON.stringify(doc.v) : '(none)'}`);
  for (const name of ['ticket', 'route', 'date', 'url']) {
    if (typeof doc[name] !== 'string') return none(`${name} is not a string`);
  }
  if (!DATE.test(doc.date)) return none(`date ${JSON.stringify(doc.date)}`);
  if (!Array.isArray(doc.stages) || doc.stages.length !== STAGE_COUNT) return none(`not ${STAGE_COUNT} stages`);
  const list = [];
  for (const s of doc.stages) {
    if (!isObject(s) || typeof s.name !== 'string' || !s.name) return none('a stage has no name');
    if (!STATES.has(s.state)) return none(`${s.name} state ${JSON.stringify(s.state)}`);
    if (typeof s.detail !== 'string') return none(`${s.name} detail is not a string`);
    list.push({ name: s.name, state: s.state, detail: s.detail });
  }
  const currents = list.map((s, i) => (s.state === 'current' ? i : -1)).filter((i) => i !== -1);
  const last = list.length - 1;
  if (currents.length > 1) return none(`${currents.length} stages are current`);
  if (!currents.length && list[last].state !== 'done') return none('no stage is current and the last is not done');
  const current = currents.length ? currents[0] : last;
  return {
    stages: {
      ticket: doc.ticket, route: doc.route, date: doc.date, url: doc.url, list, current,
      finished: list[last].state === 'current' || list[last].state === 'done',
    },
    error: null,
  };
}

// The number of Monday-to-Friday days after `date` (YYYY-MM-DD), up to and
// including `today` (a Date, read in local time); 0 for a date in the future.
// Days are counted on the calendar (through UTC dates of the same numbers),
// so a clock change is no day: whole weeks give 5 each, the rest are walked.
export function workingDaysSince(date, today) {
  const m = DATE.exec(date);
  if (!m) return 0;
  const from = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const to = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const total = Math.round((to - from) / DAY_MS);
  if (total <= 0) return 0;
  let days = Math.floor(total / 7) * 5;
  for (let i = total - (total % 7) + 1; i <= total; i++) {
    const wd = new Date(from + i * DAY_MS).getUTCDay();
    if (wd !== 0 && wd !== 6) days++;
  }
  return days;
}

// null when the ticket is finished or the note is under WARN_AT working days
// old; 'warn' under OLD_AT; 'old' from there.
export function ageLevel(days, finished) {
  if (finished || days < WARN_AT) return null;
  return days < OLD_AT ? 'warn' : 'old';
}

// YYYY-MM-DD of a Date in local time, for noticing a new day.
export function localDay(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
