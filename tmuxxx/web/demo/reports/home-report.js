/* The Home report's drawing. home.html loads it last, after TEXT (home-text.js), DATA
 * (home-data.js) and report-kit.js.
 *
 * Every value reaches the page through textContent, never as markup. A click on an action,
 * a backlog item, an email, a plan or a brief posts {tmuxxx: 1, copy: "<one line>"} to the
 * tmuxxx viewer around the page, which puts it on the clipboard, and shows "Copied" for a
 * second. A block whose data is null is drawn as "Unavailable". Days are counted in the
 * browser, so "tomorrow" is right after midnight. */
(function () {
  'use strict';

  var kit = window.reportKit;
  var el = kit.el, fill = kit.fill;
  var projectClass = kit.projectClass, dayMonth = kit.dayMonth, copies = kit.copies, line = kit.line;
  var SERVERS_ICON = [['rect', { width: 20, height: 8, x: 2, y: 2, rx: 2 }], ['rect', { width: 20, height: 8, x: 2, y: 14, rx: 2 }], ['path', { d: 'M6 6h.01M6 18h.01' }]];
  var ICONS = {
    overdue: [['circle', { cx: 12, cy: 13, r: 8 }], ['path', { d: 'M12 9v4l2 2M5 3 2 6M22 6l-3-3' }]],
    dayoff: [['circle', { cx: 12, cy: 12, r: 4 }], ['path', { d: 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4' }]],
    ready: [['path', { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7ZM14 2v5h6M10 12l5 3-5 3z' }]],
    actions: [['rect', { width: 18, height: 18, x: 3, y: 3, rx: 2 }], ['path', { d: 'm9 12 2 2 4-4' }]],
    emails: [['rect', { width: 20, height: 16, x: 2, y: 4, rx: 2 }], ['path', { d: 'm22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7' }]],
    backlog: [['path', { d: 'M9 18h6M10 22h4M15.1 14c.2-1 .7-1.7 1.4-2.5A4.7 4.7 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.2 1.5 1.4 2.5' }]],
    repos: [['path', { d: 'M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2ZM8 10v4M12 10v2M16 10v6' }]],
    bills: [['path', { d: 'M4 10h12M4 14h9M19 6a7.7 7.7 0 0 0-5.2-2A7.9 7.9 0 0 0 6 12c0 4.4 3.5 8 7.8 8 2 0 3.8-.8 5.2-2' }]],
    newsletter: [['path', { d: 'm16 6 4 14M12 6v14M8 8v12M4 4v16' }]],
    house: [['path', { d: 'M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73zM12 22V12M3.3 7l7.703 4.734a2 2 0 0 0 1.994 0L20.7 7M7.5 4.27l9 5.15' }]],
    servers: SERVERS_ICON
  };

  function iconBox(name, cls) {
    var s = el('span', 'ic ' + cls);
    s.appendChild(kit.icon(ICONS[name]));
    return s;
  }

  // ---- dates -----------------------------------------------------------------------

  // Whole days from today to an ISO date.
  function daysTo(iso) {
    return Math.round((kit.fromDate(iso).getTime() - new Date().setHours(0, 0, 0, 0)) / 86400000);
  }
  // "today", "tomorrow" or "19 Dec".
  function shortDay(iso) {
    var n = daysTo(iso);
    return n === 0 ? TEXT.today : n === 1 ? TEXT.tomorrow : dayMonth(kit.fromDate(iso));
  }
  // A block's data time: "15:00" when it is today's, else its day.
  function stamp(iso) {
    var d = new Date(iso);
    if (!iso || isNaN(d.getTime())) return '';
    return kit.dayKey(d) === kit.dayKey(new Date()) ? kit.hhmm(d) : dayMonth(d);
  }

  // ---- shared pieces ---------------------------------------------------------------

  function box(name, label, value, sub) {
    var b = el('div', 'box');
    b.appendChild(iconBox(name, 'c-' + name + ' ' + projectClass(name)));
    var t = el('div');
    t.appendChild(el('div', 'k', label));
    t.appendChild(el('div', 'v', value));
    if (sub) t.appendChild(el('div', 's', sub));
    b.appendChild(t);
    return b;
  }

  // Draws a block: its head, then what draw(data, add) adds, or "Unavailable".
  function block(id, title, source, data, draw) {
    var host = document.getElementById(id);
    var head = el('div', 'bh');
    head.appendChild(iconBox(id, 'c-' + id + ' ' + projectClass(id)));
    head.appendChild(document.createTextNode(title));
    host.replaceChildren(head);
    if (!data) {
      host.appendChild(el('div', 'none', TEXT.unavailable));
      return;
    }
    if (source) head.appendChild(el('span', 'src', source));
    draw(data, function (tag, cls, text) { return host.appendChild(el(tag, cls, text)); }, host);
  }

  function groupHead(project, note) {
    var g = el('div', 'g ' + projectClass(project));
    var name = String(project).toLowerCase();
    if (ICONS[name]) g.appendChild(iconBox(name, ''));
    g.appendChild(el('span', null, project));
    if (note) g.appendChild(el('span', 'n', note));
    return g;
  }

  function count(n, one, many) { return n === 1 ? TEXT[one] : fill(TEXT[many], { n: n }); }

  // ---- the top row -----------------------------------------------------------------

  function overdueBox(o) {
    if (!o) return box('overdue', TEXT.overdue, TEXT.unavailable);
    if (!o.item) return box('overdue', TEXT.overdue, TEXT.nothingOverdue);
    return box('overdue', TEXT.overdue, o.item.title,
      fill(TEXT.overdueSub, { project: o.item.project, date: shortDay(o.item.due) }) + (o.more ? fill(TEXT.overdueMore, { n: o.more }) : ''));
  }

  function serversBox(s) {
    var ap = s && s.autopilot;
    if (!ap) return box('servers', TEXT.servers, s && s.alert ? s.alert : TEXT.unavailable);
    var counts = ap.urgent || ap.waiting ? fill(TEXT.serversCounts, { u: ap.urgent || 0, w: ap.waiting || 0 }) : TEXT.nothingUrgent;
    var run = ap.error || fill(ap.failed ? TEXT.runFailed : ap.stale ? TEXT.runStale : TEXT.lastRun, { time: stamp(ap.last_run) });
    return s.alert ? box('servers', TEXT.servers, s.alert, counts + ' · ' + run) : box('servers', TEXT.servers, counts, run);
  }

  function dayoffBox(d) {
    if (!d) return box('dayoff', TEXT.dayoff, TEXT.unavailable);
    var run = d.runs.filter(function (r) { return daysTo(r.end) >= 0; })[0];
    if (!run) return box('dayoff', TEXT.dayoff, TEXT.noDayoff);
    var from = kit.fromDate(run.start), first = kit.weekday(from) + ' ' + dayMonth(from), n = daysTo(run.start);
    return box('dayoff', TEXT.dayoff,
      run.end === run.start ? first : fill(TEXT.dayoffRange, { from: first, to: dayMonth(kit.fromDate(run.end)) }),
      n <= 0 ? TEXT.dayoffNow : count(n, 'inOneDay', 'inDays'));
  }

  // ---- the blocks ------------------------------------------------------------------

  function planLine(p) {
    return line(p.title, kit.projectDay(p.project, p.date && shortDay(p.date)), p.path, el('span', 'kd ' + p.kind, TEXT[p.kind]));
  }

  function chips(group) {
    var row = el('div', 'chips ' + group.state);
    row.appendChild(el('span', 'lbl', fill(TEXT[group.state], { n: group.total })));
    group.items.forEach(function (p) {
      var c = el('span', 'chip', p.title);
      c.title = p.title;
      row.appendChild(copies(c, c, p.path));
    });
    if (group.total > group.items.length) row.appendChild(el('span', 'lbl', fill(TEXT.more, { n: group.total - group.items.length })));
    return row;
  }

  function renderReady() {
    var d = DATA.ready;
    block('ready', TEXT.ready, [d.plans && count(d.plans, 'onePlan', 'plans'), d.briefs && count(d.briefs, 'oneBrief', 'briefs')].filter(Boolean).join(', '), d, function (r, add, host) {
      if (!r.items.length) add('div', 'none', TEXT.nothingReady);
      r.items.forEach(function (p) { host.appendChild(planLine(p)); });
      if (r.more) add('div', 'more', fill(TEXT.more, { n: r.more }));
      if (r.groups.length) {
        var states = add('div', 'states');
        r.groups.forEach(function (g) { states.appendChild(chips(g)); });
      }
    });
  }

  function renderBacklog() {
    var d = DATA.backlog;
    block('backlog', TEXT.backlog, d ? fill(TEXT.backlogOpen, { n: d.open, p: d.projects }) : '', d, function (b, add, host) {
      kit.backlogLines(host, b, shortDay);
    });
  }

  function renderActions() {
    var d = DATA.actions;
    block('actions', TEXT.actions, d ? fill(TEXT.shown, { n: d.shown }) : '', d, function (a, add, host) {
      if (!a.groups.length) add('div', 'none', TEXT.nothingOpen);
      a.groups.forEach(function (g) {
        host.appendChild(groupHead(g.project, [g.more && fill(TEXT.more, { n: g.more }), g.later && fill(TEXT.later, { n: g.later })].filter(Boolean).join(' · ')));
        g.items.forEach(function (it) {
          host.appendChild(line(it.title, el('span', 'dt' + (it.overdue ? ' red' : ''), it.due ? shortDay(it.due) : ''), it.copy));
        });
      });
    });
  }

  function renderEmails() {
    var d = DATA.emails;
    block('emails', TEXT.emails, d ? fill(TEXT.open, { n: d.open }) : '', d, function (e, add, host) {
      var rest = [];
      if (!e.open) add('div', 'none', TEXT.noEmails);
      e.groups.forEach(function (g) {
        var hidden = g.total - g.items.length;
        host.appendChild(groupHead(g.project, hidden ? fill(TEXT.newestOf, { n: g.items.length, m: g.total }) : ''));
        if (hidden) rest.push(fill(TEXT.moreEmails, { n: hidden, project: g.project }));
        g.items.forEach(function (it) { host.appendChild(line(it.title, el('span', 'dt', it.date ? shortDay(it.date) : ''), it.copy)); });
      });
      if (e.unsorted) rest.push(fill(TEXT.unsorted, { n: e.unsorted }));
      if (rest.length) add('div', 'fold', rest.join(' · '));
    });
  }

  function renderServers() {
    var d = DATA.servers;
    block('servers', TEXT.servers, d ? stamp(d.as_of) : '', d, function (s, add) {
      if (s.alert) add('div', 'red', s.alert);
      if (!s.problems.length && !s.alert) add('div', '', TEXT.noProblems);
      s.problems.forEach(function (p) {
        var row = add('div');
        row.appendChild(el('span', p.level === 'warn' ? 'amb' : 'red', p.text));
        if (p.sites.length) add('div', 's', p.sites.join(', '));
      });
      if (s.fine) {
        var fine = add('div', 's');
        fine.appendChild(el('span', 'gr', '✓ '));
        fine.appendChild(document.createTextNode(fill(TEXT.fine, { n: s.fine })));
      }
    });
  }

  function renderHouse() {
    var d = DATA.house;
    block('house', TEXT.house, d ? stamp(d.as_of) : '', d, function (s, add) {
      if (s.actions !== null) add('div', '', count(s.actions, 'oneAction', 'openActions'));
      s.router.forEach(function (t) { add('div', 's', t); });
      if (s.updates.length) add('div', 's', fill(TEXT.updates, { list: s.updates.join(', ') }));
    });
  }

  function renderRepos() {
    var d = DATA.repos;
    block('repos', TEXT.repos, d ? stamp(d.as_of) : '', d, function (r, add) {
      r.lines.forEach(function (t, i) { add('div', i ? 's' : '', t); });
      if (r.suggestions) add('div', 's', fill(TEXT.suggestions, { n: r.suggestions, r: r.repos }));
      if (!r.lines.length && !r.suggestions) add('div', 'none', TEXT.nothingToDo);
    });
  }

  document.getElementById('top').replaceChildren(overdueBox(DATA.overdue), serversBox(DATA.servers), dayoffBox(DATA.dayoff));
  renderReady();
  renderBacklog();
  renderActions();
  renderEmails();
  renderServers();
  renderHouse();
  renderRepos();
  kit.restoreScroll();
})();
