/* The report pages' shared helpers, one global, reportKit, loaded ahead of each report's
 * own script. Values reach the page through textContent or
 * an attribute only, never as markup. post sends a message to the tmuxxx viewer around the
 * page, and nothing when the page is opened as a plain file; loading this file also starts
 * telling the viewer the scroll, at most every SCROLL_EVERY_MS, which it passes back as
 * #y=<pixels> for restoreScroll, called once the page is drawn. The line and backlog helpers
 * read three words from the report's own TEXT, which an earlier script of the page defines:
 * copied, nothingOpen and backlogOlder. */
window.reportKit = (function () {
  'use strict';

  var SVG = 'http://www.w3.org/2000/svg';
  var SCROLL_EVERY_MS = 500;
  var MAX_SCROLL = 10000000;
  var COPIED_MS = 1100;

  function fill(template, vars) {
    return String(template).replace(/\{(\w+)\}/g, function (m, k) {
      return Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m;
    });
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }

  // An icon from its parts, [tag, attributes] each.
  function icon(parts) {
    var s = document.createElementNS(SVG, 'svg');
    s.setAttribute('class', 'i');
    s.setAttribute('viewBox', '0 0 24 24');
    parts.forEach(function (part) {
      var p = document.createElementNS(SVG, part[0]);
      Object.keys(part[1]).forEach(function (k) { p.setAttribute(k, String(part[1][k])); });
      s.appendChild(p);
    });
    return s;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(d) { return d.getHours() + ':' + pad(d.getMinutes()); }
  function dayKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function weekday(d) { return d.toLocaleDateString('en-GB', { weekday: 'short' }); }
  function fromDate(iso) {
    var p = String(iso).split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }

  function post(message) {
    if (window.parent && window.parent !== window) window.parent.postMessage(message, '*');
  }

  function projectClass(name) {
    return name ? 'p-' + String(name).toLowerCase().replace(/[^a-z0-9-]/g, '') : '';
  }

  function dayMonth(d) { return d.getDate() + ' ' + d.toLocaleDateString('en-GB', { month: 'short' }); }

  // A click on node copies text, and `at` reads "Copied" meanwhile.
  function copies(node, at, text) {
    node.addEventListener('click', function () {
      if (node.classList.contains('copied')) return;
      post({ tmuxxx: 1, copy: text });
      var was = Array.prototype.slice.call(at.childNodes);
      node.classList.add('copied');
      at.textContent = TEXT.copied;
      setTimeout(function () {
        node.classList.remove('copied');
        at.replaceChildren.apply(at, was);
      }, COPIED_MS);
    });
    return node;
  }

  function line(title, when, text, badge) {
    var row = el('div', 'it');
    if (badge) row.appendChild(badge);
    row.appendChild(el('span', 't', title));
    row.appendChild(when);
    return copies(row, when, text);
  }

  // "Project · 19 Dec", the project in its colour; day is already worded, or empty.
  function projectDay(project, day) {
    var when = el('span', 'dt');
    when.appendChild(el('span', 'pj ' + projectClass(project), project));
    if (day) when.appendChild(document.createTextNode(' · ' + day));
    return when;
  }

  // A Backlog block's lines, the newest and a few older ones; day words an ISO date.
  function backlogLines(host, b, day) {
    function item(it) { host.appendChild(line(it.title, projectDay(it.project, it.date && day(it.date)), it.copy)); }
    if (!b.open) host.appendChild(el('div', 'none', TEXT.nothingOpen));
    b.newest.forEach(item);
    if (b.older.length) host.appendChild(el('div', 'fold', TEXT.backlogOlder));
    b.older.forEach(item);
  }

  function restoreScroll() {
    var m = /^#y=(\d{1,8})$/.exec(location.hash);
    if (m) window.scrollTo(0, Math.min(+m[1], MAX_SCROLL));
  }

  var lastSent = 0;
  var pending = null;
  function sendScroll() {
    pending = null;
    lastSent = Date.now();
    post({ tmuxxx: 1, scroll: Math.max(0, Math.min(MAX_SCROLL, Math.round(window.scrollY))) });
  }
  window.addEventListener('scroll', function () {
    if (pending) return;
    pending = setTimeout(sendScroll, Math.max(0, SCROLL_EVERY_MS - (Date.now() - lastSent)));
  }, { passive: true });

  return {
    fill: fill, el: el, icon: icon, pad: pad, hhmm: hhmm, dayKey: dayKey, weekday: weekday, fromDate: fromDate,
    post: post, restoreScroll: restoreScroll, projectClass: projectClass, dayMonth: dayMonth, copies: copies,
    line: line, projectDay: projectDay, backlogLines: backlogLines
  };
})();
