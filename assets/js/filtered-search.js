/*
 * The Search page (/search/). Matching comes from search-core.js, shared with
 * the top-bar quick search. Filters live in the URL query
 * (?q=&from=&to=&venue=&category=&tag=), so any filtered view can be linked
 * to, e.g. from a dot on a year chart. Filters and title/description matching
 * work as soon as the small index loads; full-text matching switches on once
 * the full text has loaded.
 */
/* Runs after DOMContentLoaded so search-core.js (deferred, loaded later in the page) is ready. */
document.addEventListener('DOMContentLoaded', function () {
  'use strict';

  var S = window.SiteSearch;
  var root = document.getElementById('fsearch');
  if (!root || !S) return;

  var FIELDS = ['q', 'from', 'to', 'venue', 'category', 'tag'];
  var SELECTS = ['from', 'to', 'venue', 'category', 'tag'];
  var el = {};
  FIELDS.forEach(function (f) { el[f] = document.getElementById('fs-' + f); });
  var countEl = document.getElementById('fs-count');
  var clearBtn = document.getElementById('fs-clear');
  var listEl = document.getElementById('fs-results');
  var posts = [];

  function label(s) { return String(s).replace(/-/g, ' '); }

  function tally(getter) {
    var c = {};
    posts.forEach(function (p) {
      [].concat(getter(p)).forEach(function (v) { if (v !== '' && v != null) c[v] = (c[v] || 0) + 1; });
    });
    return c;
  }

  /* Fill a <select> with values and their counts, by name or by count. */
  function fillSelect(select, counts, sortByName) {
    var keys = Object.keys(counts);
    keys.sort(sortByName
      ? function (a, b) { return a.localeCompare(b); }
      : function (a, b) { return counts[b] - counts[a] || a.localeCompare(b); });
    keys.forEach(function (k) {
      var o = document.createElement('option');
      o.value = k;
      o.textContent = label(k) + ' (' + counts[k] + ')';
      select.appendChild(o);
    });
  }

  /* Select a value case-insensitively; adds an option if the URL names one not in the list. */
  function setSelect(select, value) {
    if (!value) { select.value = ''; return; }
    var want = S.norm(value);
    for (var i = 0; i < select.options.length; i++) {
      if (S.norm(select.options[i].value) === want) { select.selectedIndex = i; return; }
    }
    var o = document.createElement('option');
    o.value = value;
    o.textContent = label(value) + ' (0)';
    select.appendChild(o);
    select.value = value;
  }

  function readUrl() {
    var params = new URLSearchParams(window.location.search);
    el.q.value = params.get('q') || '';
    SELECTS.forEach(function (f) { setSelect(el[f], params.get(f)); });
    /* ?year=YYYY is shorthand for from=to=YYYY */
    if (params.get('year')) { setSelect(el.from, params.get('year')); setSelect(el.to, params.get('year')); }
  }

  function writeUrl() {
    var params = new URLSearchParams();
    FIELDS.forEach(function (f) { if (el[f].value.trim()) params.set(f, el[f].value.trim()); });
    var qs = params.toString();
    history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : ''));
  }

  function render() {
    var ws = S.words(el.q.value);
    var filters = {};
    SELECTS.forEach(function (f) { filters[f] = el[f].value; });
    var hits = posts.filter(function (p) { return S.matches(p, ws, filters); });

    var active = FIELDS.some(function (f) { return el[f].value.trim(); });
    SELECTS.forEach(function (f) { el[f].classList.toggle('fs-active', !!el[f].value); });
    clearBtn.hidden = !active;
    countEl.textContent = hits.length + (hits.length === 1 ? ' publication' : ' publications') +
      (active ? ' match' + (hits.length === 1 ? 'es' : '') : '') +
      (ws.length && posts.fullText === 'loading' ? ' (searching titles and descriptions; full text still loading…)' : '') +
      (ws.length && posts.fullText === 'failed' ? ' (full text unavailable; searched titles and descriptions only)' : '');

    var esc = S.escapeHtml;
    listEl.innerHTML = hits.map(function (p) {
      var meta = '<span class="fs-date">' + esc(p.date) + '</span>' +
        (p.venue ? ' · <span class="fs-venue">' + esc(p.venue) + '</span>' : '') +
        (p.categories.length ? ' · ' + esc(p.categories.join(', ')) : '');
      var tags = p.tags.map(function (t) {
        return '<button type="button" data-tag="' + esc(t) + '">' + esc(t) + '</button>';
      }).join('');
      return '<li><div class="fs-meta">' + meta + '</div>' +
        '<a class="fs-title" href="' + esc(p.url) + '">' + S.highlight(p.title, ws) + '</a>' +
        (p.description ? '<p>' + S.highlight(p.description, ws) + '</p>' : '') +
        S.snippet(p, ws, 'fs-snippet') +
        (tags ? '<div class="fs-tags">' + tags + '</div>' : '') + '</li>';
    }).join('');
  }

  function update() { writeUrl(); render(); }

  function init(data) {
    posts = data;
    var yearKeys = Object.keys(tally(function (p) { return p.year; })).sort().reverse();
    [el.from, el.to].forEach(function (s) {
      yearKeys.forEach(function (y) {
        var o = document.createElement('option');
        o.value = y;
        o.textContent = y;
        s.appendChild(o);
      });
    });
    fillSelect(el.venue, tally(function (p) { return p.venue; }), true);
    fillSelect(el.category, tally(function (p) { return p.categories; }), false);
    fillSelect(el.tag, tally(function (p) { return p.tags; }), false);

    readUrl();
    render();

    el.q.addEventListener('input', update);
    SELECTS.forEach(function (f) { el[f].addEventListener('change', update); });
    clearBtn.addEventListener('click', function () {
      FIELDS.forEach(function (f) { el[f].value = ''; });
      update();
      el.q.focus();
    });
    listEl.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-tag]');
      if (!b) return;
      setSelect(el.tag, b.getAttribute('data-tag'));
      update();
      window.scrollTo({ top: root.offsetTop - 80, behavior: 'smooth' });
    });
  }

  S.load(root.getAttribute('data-index'), root.getAttribute('data-fulltext'), function () { if (posts.length) render(); })
    .then(init)
    .catch(function () { countEl.textContent = 'Search could not load. Please try reloading the page.'; });
});
