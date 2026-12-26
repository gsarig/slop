/* The Work report's drawing. work.html loads it last, after TEXT (work-text.js), DATA
 * (work-data.js) and report-kit.js.
 *
 * Every value reaches the page through textContent or an attribute, never as markup. The
 * page talks to the tmuxxx viewer around it with exactly three messages,
 * {tmuxxx: 1, click: "<card key>"} on a click on a card with a ticket,
 * {tmuxxx: 1, copy: "<one line>"} on a click on a backlog item and
 * {tmuxxx: 1, scroll: <pixels>} while scrolling (at most every 500 ms), and it restores
 * the scroll the viewer passes back as #y=<pixels>. Opened as a plain file in a browser
 * it sends nothing. Relative times and the calendar's now line move every 30 s. */
(function () {
  'use strict';

  var kit = window.reportKit;
  var fill = kit.fill, el = kit.el, post = kit.post;
  var pad = kit.pad, hhmm = kit.hhmm, dayKey = kit.dayKey, weekday = kit.weekday, fromDate = kit.fromDate;
  var projectClass = kit.projectClass;
  var HOUR_PX = 34;
  var DAY_FIRST = 9;
  var DAY_LAST = 18;
  var TICK_MS = 30000;
  // A deadline's colour: red within this many days (overdue included), amber within the
  // next.
  var DUE_RED_DAYS = 2;
  var DUE_AMBER_DAYS = 5;
  var ICONS = {
    call: [['rect', { x: 3, y: 5, width: 18, height: 16, rx: 2 }], ['path', { d: 'M3 10h18M8 3v4M16 3v4' }], ['path', { d: 'M12 13v3l2 1' }]],
    top: [['path', { d: 'M5 21V4M5 4h11l-2 4 2 4H5' }]],
    gap: [['path', { d: 'M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9' }]],
    cal: [['rect', { x: 3, y: 5, width: 18, height: 16, rx: 2 }], ['path', { d: 'M3 10h18M8 3v4M16 3v4' }]],
    ahead: [['path', { d: 'M5 12h14M13 6l6 6-6 6' }]],
    backlog: [['path', { d: 'M9 18h6M10 22h4M15.1 14c.2-1 .7-1.7 1.4-2.5A4.7 4.7 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.2 1.5 1.4 2.5' }]]
  };

  function icon(name) { return kit.icon(ICONS[name]); }

  function age(ts) {
    if (!ts) return TEXT.never;
    var now = Date.now();
    var then = new Date(ts * 1000);
    var secs = Math.max(0, (now - then.getTime()) / 1000);
    if (secs < 60) return TEXT.ageNow;
    if (secs < 3600) return fill(TEXT.ageMinutes, { n: Math.floor(secs / 60) });
    var today = new Date(now);
    if (dayKey(then) === dayKey(today)) return fill(TEXT.ageHours, { n: Math.floor(secs / 3600) });
    var yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    if (dayKey(then) === dayKey(yesterday)) return fill(TEXT.ageYesterday, { time: hhmm(then) });
    return fill(TEXT.ageDays, { n: Math.max(1, Math.round(secs / 86400)) });
  }

  function ageText(word, ts, stale) {
    return fill(TEXT[word], { age: age(ts) }) + (stale ? ' ' + TEXT.staleMark : '');
  }

  // An element whose text is a word with {age}, kept current by the 30 s tick.
  function ageEl(tag, cls, word, ts, stale) {
    var e = el(tag, cls + (stale ? ' stale' : ''), ageText(word, ts, stale));
    e.setAttribute('data-age', String(ts || 0));
    e.setAttribute('data-word', word);
    if (stale) e.setAttribute('data-stale', '1');
    return e;
  }

  function updateAges() {
    var all = document.querySelectorAll('[data-age]');
    for (var i = 0; i < all.length; i++) {
      all[i].textContent = ageText(all[i].getAttribute('data-word'), +all[i].getAttribute('data-age'),
        all[i].hasAttribute('data-stale'));
    }
  }

  function hours(h) {
    if (h === null || h === undefined) return '';
    var whole = Math.floor(h + 1e-9);
    var mins = Math.round((h - whole) * 60);
    return mins ? whole + ' h ' + pad(mins) : whole + ' h';
  }

  function num(v) {
    return v === null || v === undefined ? '' : String(Math.round(v * 100) / 100);
  }

  function cardTitle(c) {
    return c.ticket ? (c.title ? c.ticket + ' ' + c.title : c.ticket) : c.title;
  }

  function clickable(node, c) {
    if (!c.clickable || !c.key) return;
    node.classList.add('click');
    node.addEventListener('click', function () { post({ tmuxxx: 1, click: c.key }); });
  }

  function todaysEvents(now) {
    var key = dayKey(now);
    return DATA.calls.events.filter(function (e) { return dayKey(new Date(e.start * 1000)) === key; });
  }

  // ---- the Now strip ---------------------------------------------------------------

  function box(iconName, cls, k, v, s) {
    var b = el('div', 'box');
    var ic = el('span', 'ic ' + cls);
    ic.appendChild(icon(iconName));
    var text = el('div');
    text.appendChild(el('div', 'k', k));
    text.appendChild(el('div', 'v', v));
    if (s) text.appendChild(s);
    b.appendChild(ic);
    b.appendChild(text);
    return b;
  }

  function renderNow() {
    var host = document.getElementById('now');
    var now = new Date();
    var nextCall = todaysEvents(now).filter(function (e) { return e.end * 1000 > now.getTime(); })[0];
    var callBox;
    if (nextCall) {
      var start = new Date(nextCall.start * 1000);
      var mins = Math.round((start.getTime() - now.getTime()) / 60000);
      var when = mins <= 0 ? TEXT.now : mins < 60 ? fill(TEXT.inMinutes, { n: mins }) :
        fill(TEXT.inHours, { h: Math.floor(mins / 60), m: pad(mins % 60) });
      callBox = box('call', 'call', TEXT.nextCall, hhmm(start) + ' · ' + when, el('div', 's', nextCall.title));
    } else {
      callBox = box('call', 'call', TEXT.nextCall, TEXT.noMoreCalls, null);
    }
    var top = DATA.top === null ? null : DATA.cards[DATA.top];
    var topBox;
    if (top) {
      var s = el('div', 's');
      if (top.project_label) {
        var pj = el('span', 'pj ' + projectClass(top.project), top.project_label);
        s.appendChild(pj);
        s.appendChild(document.createTextNode(' · '));
      }
      s.appendChild(document.createTextNode(cardTitle(top)));
      topBox = box('top', 'top', TEXT.topPriority, top.next || cardTitle(top), s);
      clickable(topBox, top);
    } else {
      topBox = box('top', 'top', TEXT.topPriority, TEXT.nothingOpen, null);
    }
    var ts = DATA.timesheet;
    var gap = ts && ts.unlogged ? hours(ts.unlogged.total) : TEXT.notLoggedNone;
    var gapSub = ageEl('div', 's', 'asOf', ts ? ts.updated : 0, DATA.stale.timesheet);
    host.replaceChildren(callBox, topBox, box('gap', 'gap', TEXT.notLogged, gap, gapSub));
  }

  // ---- the week line ---------------------------------------------------------------

  function renderWeek() {
    var c = DATA.counts;
    var host = document.getElementById('week');
    var left = el('span');
    left.appendChild(document.createTextNode(TEXT.weekPlan + ' '));
    left.appendChild(el('b', null, fill(TEXT.weekDone, { n: c.mine_done, m: c.total })));
    left.appendChild(document.createTextNode(' ' + TEXT.weekDoneTail));
    var mid = el('span', null, fill(TEXT.weekCounts, { p: c.pending, i: c.in_progress, w: c.waiting }));
    var src = el('span', 'src' + (DATA.stale.plan ? ' stale' : ''), DATA.plans.map(function (p) {
      if (!p.week_of) return fill(TEXT.planNone, { project: p.project_label });
      var d = p.date ? fromDate(p.date) : null;
      return fill(TEXT.planFrom, {
        project: p.project_label,
        author: (p.author || '').split(' ')[0],
        date: d ? weekday(d) + ' ' + d.getDate() : p.week_of
      }) + (p.stale ? ' ' + TEXT.staleMark : '');
    }).join(' · ') + ' · ');
    // The board's one age: the newest of the files it is read from.
    src.appendChild(ageEl('span', '', 'updated', DATA.updated.board, false));
    var bar = el('span', 'wkbar');
    var total = c.total || 1;
    var done = el('i', 'done');
    done.style.width = (100 * c.mine_done / total) + '%';
    var doing = el('i', 'doing');
    doing.style.width = (100 * c.in_progress / total) + '%';
    bar.appendChild(done);
    bar.appendChild(doing);
    host.replaceChildren(left, mid, src, bar);
  }

  // ---- the board -------------------------------------------------------------------

  function life(stages) {
    var row = el('div', 'life');
    stages.forEach(function (s) {
      var i = el('i', s[1]);
      i.title = s[0];
      row.appendChild(i);
    });
    return row;
  }

  // The card's deadline, coloured by how near it is; days count from today's midnight.
  function dueEl(iso) {
    var d = fromDate(iso);
    var days = Math.round((d.getTime() - new Date().setHours(0, 0, 0, 0)) / 86400000);
    var cls = days <= DUE_RED_DAYS ? 'due red' : days <= DUE_AMBER_DAYS ? 'due amber' : 'due';
    var when = d.getDate() + ' ' + d.toLocaleDateString('en-GB', { month: 'short' });
    return el('span', cls, fill(days < 0 ? TEXT.overdue : TEXT.due, { date: when }));
  }

  function cardEl(c) {
    var d = el('div', 'card ' + projectClass(c.project) + (c.flagged ? ' flagged' : ''));
    var top = el('div', 'top');
    if (c.flagged) {
      var f = el('span', 'flag');
      f.appendChild(icon('top'));
      top.appendChild(f);
    }
    if (c.project_label) top.appendChild(el('span', 'proj', c.project_label));
    if (c.due) top.appendChild(dueEl(c.due));
    d.appendChild(top);
    d.appendChild(el('div', 'tt', cardTitle(c)));
    if (c.ticket && !c.has_folder) d.appendChild(el('div', 'next', TEXT.noFolder));
    else if (c.next) d.appendChild(el('div', 'next', TEXT.nextPrefix + c.next));
    if (c.comms_behind) d.appendChild(el('div', 'next', TEXT.nextPrefix + TEXT.commsBehind));
    if (c.note) d.appendChild(el('div', 'note', c.note));
    if (c.refs && c.refs.length) d.appendChild(el('div', 'note', fill(TEXT.refs, { ids: c.refs.join(', ') })));
    if (c.stages && c.stages.length) d.appendChild(life(c.stages));
    d.appendChild(el('div', 'why', (c.ticket ? '' : TEXT.notOnTicket + ' · ') + c.why));
    clickable(d, c);
    return d;
  }

  function waitingEl(c) {
    var d = el('div', 'w ' + projectClass(c.project));
    d.appendChild(el('span', 'n', cardTitle(c)));
    d.appendChild(el('span', 'who', [c.project_label, c.who || TEXT.waitingNobody].filter(Boolean).join(' · ')));
    var label = '';
    if (c.since) {
      var days = Math.round((new Date().setHours(0, 0, 0, 0) - fromDate(c.since).getTime()) / 86400000);
      label = days <= 0 ? TEXT.waitingToday : fill(TEXT.waitingDays, { n: days });
    }
    d.appendChild(el('span', 'age', label));
    if (c.due) d.appendChild(dueEl(c.due));
    clickable(d, c);
    return d;
  }

  function column(name, word, order, draw) {
    var cards = DATA.cards.filter(function (c) { return c.column === name; });
    var col = el('div', 'col');
    var head = el('div', 'ch', TEXT[word] + ' ');
    head.appendChild(el('span', 'cnt', cards.length));
    head.appendChild(el('span', 'ord', TEXT[order]));
    col.appendChild(head);
    if (!cards.length) col.appendChild(el('div', 'empty', TEXT.emptyColumn));
    cards.forEach(function (c) { col.appendChild(draw(c)); });
    return col;
  }

  function renderBoard() {
    document.getElementById('board').replaceChildren(
      column('pending', 'columnPending', 'orderPriority', cardEl),
      column('in_progress', 'columnInProgress', 'orderPriority', cardEl),
      column('waiting', 'columnWaiting', 'orderWaiting', waitingEl));
  }

  // ---- the timesheet ---------------------------------------------------------------

  function blockHead(iconName, title, source) {
    var h = el('div', 'bh');
    h.appendChild(icon(iconName));
    h.appendChild(document.createTextNode(title));
    if (source) h.appendChild(source);
    return h;
  }

  function renderTimesheet() {
    var host = document.getElementById('timesheet');
    var ts = DATA.timesheet;
    var src = ageEl('span', 'src', 'timesheetSource', ts.updated, DATA.stale.timesheet);
    var parts = [blockHead('gap', TEXT.timesheet + (ts.as_of ? ' · ' + ts.as_of : ''), src)];
    if (!ts.days || !ts.days.length) {
      parts.push(el('div', 'none', TEXT.noTimesheet));
      host.replaceChildren.apply(host, parts);
      return;
    }
    var sum = el('div', 'tsum');
    [[TEXT.billable, ts.billable], [TEXT.nonBillable, ts.non_billable], [TEXT.scheduled, ts.allocated],
      [TEXT.left, ts.allocated !== null && ts.billable !== null ? ts.allocated - ts.billable : null]].forEach(function (p) {
      var s = el('span', null, p[0] + ' ');
      s.appendChild(el('b', null, num(p[1])));
      sum.appendChild(s);
    });
    parts.push(sum);
    var table = el('table');
    var thead = el('thead');
    var hr = el('tr');
    hr.appendChild(el('th', 'pj', TEXT.project));
    ts.days.forEach(function (d) {
      var bits = String(d).split(' ');
      var th = el('th', null, bits[0]);
      if (bits[1]) th.appendChild(el('small', null, bits[1].split('-').pop()));
      hr.appendChild(th);
    });
    hr.appendChild(el('th', 'tot', TEXT.loggedScheduled));
    thead.appendChild(hr);
    table.appendChild(thead);
    var body = el('tbody');
    var known = DATA.projects.map(function (p) { return p.name; });
    function row(r, cls) {
      var tr = el('tr', cls);
      var name = el('td', 'pj');
      name.appendChild(el('b', null, r.name));
      tr.appendChild(name);
      r.days.forEach(function (v) { tr.appendChild(el('td', v ? '' : 'z', v ? num(v) : '')); });
      var tot = el('td', 'tot');
      tot.appendChild(el('b', null, num(r.logged)));
      if (r.allocated !== null) tot.appendChild(document.createTextNode(' / ' + num(r.allocated)));
      tr.appendChild(tot);
      body.appendChild(tr);
    }
    ts.projects.forEach(function (r) {
      var key = String(r.name).toLowerCase();
      row(r, known.indexOf(key) >= 0 ? projectClass(key) : 'plain');
    });
    if (ts.totals) row(ts.totals, 'sum');
    if (ts.unlogged) {
      var tr = el('tr', 'unl');
      tr.appendChild(el('td', 'pj', TEXT.unlogged));
      ts.days.forEach(function (d) {
        var h = ts.unlogged.days[d];
        tr.appendChild(el('td', h ? 'gap' : '', h ? hours(h) : ''));
      });
      tr.appendChild(el('td', 'tot', hours(ts.unlogged.total)));
      body.appendChild(tr);
    }
    table.appendChild(body);
    parts.push(table);
    host.replaceChildren.apply(host, parts);
  }

  // ---- the calendar ----------------------------------------------------------------

  function calSource() {
    return ageEl('span', 'src', DATA.calls.failed ? 'calendarFailed' : 'calendarSource', DATA.calls.updated,
      !!DATA.calls.failed);
  }

  function eventClass(e) {
    return e.project ? projectClass(e.project) : '';
  }

  function renderToday() {
    var host = document.getElementById('today');
    var now = new Date();
    var events = todaysEvents(now);
    var head = blockHead('cal', TEXT.today + ' · ' + weekday(now) + ' ' + now.getDate(), calSource());
    if (!events.length) {
      host.replaceChildren(head, el('div', 'none', TEXT.noCallsToday));
      return;
    }
    var first = DAY_FIRST;
    var last = DAY_LAST;
    events.forEach(function (e) {
      var s = new Date(e.start * 1000);
      var t = new Date(e.end * 1000);
      first = Math.min(first, s.getHours());
      var endHour = dayKey(t) === dayKey(now) ? t.getHours() + (t.getMinutes() ? 1 : 0) : 24;
      last = Math.max(last, endHour);
    });
    var day = el('div', 'day');
    day.style.height = ((last - first) * HOUR_PX) + 'px';
    for (var h = first; h <= last; h++) {
      var line = el('div', 'hr');
      line.style.top = ((h - first) * HOUR_PX) + 'px';
      line.appendChild(el('span', null, h + ':00'));
      day.appendChild(line);
    }
    var base = new Date(now.getFullYear(), now.getMonth(), now.getDate(), first).getTime();
    events.forEach(function (e) {
      var top = (e.start * 1000 - base) / 3600000 * HOUR_PX;
      var height = Math.max(14, (e.end - e.start) / 3600 * HOUR_PX - 3);
      var ev = el('div', 'ev ' + eventClass(e) + (e.end * 1000 < now.getTime() ? ' past' : ''));
      ev.style.top = top + 'px';
      ev.style.height = height + 'px';
      ev.appendChild(el('b', null, e.title));
      var when = hhmm(new Date(e.start * 1000)) + '–' + hhmm(new Date(e.end * 1000));
      ev.appendChild(el('span', null, e.organizer ? when + ' · ' + e.organizer : when));
      day.appendChild(ev);
    });
    var at = (now.getTime() - base) / 3600000;
    if (at >= 0 && at <= last - first) {
      var nl = el('div', 'nowline');
      nl.style.top = (at * HOUR_PX) + 'px';
      day.appendChild(nl);
    }
    host.replaceChildren(head, day);
  }

  function renderComing() {
    var host = document.getElementById('coming');
    var now = new Date();
    var todayKey = dayKey(now);
    var tomorrow = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
    var head = blockHead('ahead', TEXT.comingUp, el('span', 'src', TEXT.comingUpSource));
    var list = el('div', 'uplist');
    var lastKey = null;
    DATA.calls.events.forEach(function (e) {
      var s = new Date(e.start * 1000);
      var key = dayKey(s);
      if (key <= todayKey) return;
      if (key !== lastKey) {
        list.appendChild(el('div', 'uph', weekday(s) + ' ' + s.getDate() + (key === tomorrow ? ' · ' + TEXT.tomorrow : '')));
        lastKey = key;
      }
      var item = el('div', 'ui ' + eventClass(e));
      var t = el('span', 't', hhmm(s));
      t.appendChild(el('small', null, hhmm(new Date(e.end * 1000))));
      var n = el('span', 'n');
      n.appendChild(el('b', null, e.title));
      if (e.organizer) n.appendChild(el('small', null, e.organizer));
      item.appendChild(t);
      item.appendChild(n);
      list.appendChild(item);
    });
    if (!lastKey) list.appendChild(el('div', 'none', TEXT.noCallsAhead));
    host.replaceChildren(head, list);
  }

  // ---- the backlog -----------------------------------------------------------------

  function renderBacklog() {
    var host = document.getElementById('backlog');
    var b = DATA.backlog;
    host.replaceChildren(blockHead('backlog', TEXT.backlog, el('span', 'src', fill(TEXT.backlogOpen, { n: b.open, p: b.projects }))));
    kit.backlogLines(host, b, function (iso) { return kit.dayMonth(fromDate(iso)); });
  }

  // ---- warnings ---------------------------------------------------------------------

  function renderWarnings() {
    var host = document.getElementById('warnings');
    var list = DATA.warnings || [];
    host.hidden = !list.length;
    if (!list.length) return;
    var d = el('details');
    d.appendChild(el('summary', null, list.length === 1 ? TEXT.warning : fill(TEXT.warnings, { n: list.length })));
    var ul = el('ul');
    list.forEach(function (w) { ul.appendChild(el('li', null, w)); });
    d.appendChild(ul);
    host.replaceChildren(d);
  }

  renderWarnings();
  renderNow();
  renderWeek();
  renderBoard();
  renderTimesheet();
  renderToday();
  renderComing();
  renderBacklog();
  kit.restoreScroll();
  setInterval(function () {
    renderNow();
    renderToday();
    updateAges();
  }, TICK_MS);
})();
