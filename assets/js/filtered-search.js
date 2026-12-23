/*
 * Filtered search for /search/.
 * Filters live in the URL query (?q=&from=&to=&venue=&category=&tag=), so any
 * filtered view can be linked to, e.g. from a dot on a year chart.
 * Filters and title/description matching work as soon as the small index loads;
 * full-text matching switches on once the theme's quick-search file (the same
 * one the top-bar search uses, so often already cached) has loaded.
 */
(function () {
  'use strict';

  var root = document.getElementById('fsearch');
  if (!root) return;

  var FIELDS = ['q', 'from', 'to', 'venue', 'category', 'tag'];
  var el = {};
  FIELDS.forEach(function (f) { el[f] = document.getElementById('fs-' + f); });
  var countEl = document.getElementById('fs-count');
  var clearBtn = document.getElementById('fs-clear');
  var listEl = document.getElementById('fs-results');
  var posts = [];
  var fullTextState = 'loading'; /* loading | ready | failed */

  function norm(s) { return String(s || '').toLowerCase(); }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function reEscape(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /* Words match at the start of a word: "ai" finds "AI" and "AI-driven", not "OpenAI" or "said". */
  function wordRe(w, flags) { return new RegExp('(^|[^\\p{L}\\p{N}])(' + reEscape(w) + ')', flags + 'u'); }

  /* Mark matched words in raw text, escaping every piece (so entities are never split). */
  function highlight(text, words) {
    text = String(text);
    if (!words.length) return escapeHtml(text);
    var re = new RegExp('(^|[^\\p{L}\\p{N}])(' + words.map(reEscape).join('|') + ')', 'giu');
    var out = '', last = 0, m;
    while ((m = re.exec(text)) !== null) {
      var start = m.index + m[1].length;
      out += escapeHtml(text.slice(last, start)) + '<mark>' + escapeHtml(m[2]) + '</mark>';
      last = start + m[2].length;
      if (m[0].length === 0) re.lastIndex++;
    }
    return out + escapeHtml(text.slice(last));
  }

  function label(s) { return String(s).replace(/-/g, ' '); }

  /* Fill a <select> with values (sorted) and their counts. */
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

  function tally(getter) {
    var c = {};
    posts.forEach(function (p) {
      [].concat(getter(p)).forEach(function (v) { if (v !== '' && v != null) c[v] = (c[v] || 0) + 1; });
    });
    return c;
  }

  /* Select a value case-insensitively; adds an option if the URL names one not in the list. */
  function setSelect(select, value) {
    if (!value) { select.value = ''; return; }
    var want = norm(value);
    for (var i = 0; i < select.options.length; i++) {
      if (norm(select.options[i].value) === want) { select.selectedIndex = i; return; }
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
    ['from', 'to', 'venue', 'category', 'tag'].forEach(function (f) { setSelect(el[f], params.get(f)); });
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
    var words = norm(el.q.value).split(/\s+/).filter(Boolean);
    var from = parseInt(el.from.value, 10);
    var to = parseInt(el.to.value, 10);
    var venue = norm(el.venue.value);
    var cat = norm(el.category.value);
    var tag = norm(el.tag.value);

    var hits = posts.filter(function (p) {
      if (!isNaN(from) && p.year < from) return false;
      if (!isNaN(to) && p.year > to) return false;
      if (venue && norm(p.venue) !== venue) return false;
      if (cat && !p.categories.some(function (c) { return norm(c) === cat; })) return false;
      if (tag && !p.tags.some(function (t) { return norm(t) === tag; })) return false;
      if (words.length) {
        var hay = norm([p.title, p.description, p.venue, p.tags.join(' '), p.categories.join(' '), p.content || ''].join(' '));
        if (!words.every(function (w) { return wordRe(w, 'i').test(hay); })) return false;
      }
      return true;
    });

    var active = FIELDS.some(function (f) { return el[f].value.trim(); });
    ['from', 'to', 'venue', 'category', 'tag'].forEach(function (f) { el[f].classList.toggle('fs-active', !!el[f].value); });
    clearBtn.hidden = !active;
    countEl.textContent = hits.length + (hits.length === 1 ? ' publication' : ' publications') +
      (active ? ' match' + (hits.length === 1 ? 'es' : '') : '') +
      (words.length && fullTextState === 'loading' ? ' (searching titles and descriptions; full text still loading…)' : '') +
      (words.length && fullTextState === 'failed' ? ' (full text unavailable; searched titles and descriptions only)' : '');

    listEl.innerHTML = hits.map(function (p) {
      var meta = '<span class="fs-date">' + escapeHtml(p.date) + '</span>' +
        (p.venue ? ' · <span class="fs-venue">' + escapeHtml(p.venue) + '</span>' : '') +
        (p.categories.length ? ' · ' + escapeHtml(p.categories.join(', ')) : '');
      var tags = p.tags.map(function (t) {
        return '<button type="button" data-tag="' + escapeHtml(t) + '">' + escapeHtml(t) + '</button>';
      }).join('');
      return '<li><div class="fs-meta">' + meta + '</div>' +
        '<a class="fs-title" href="' + escapeHtml(p.url) + '">' + highlight(p.title, words) + '</a>' +
        (p.description ? '<p>' + highlight(p.description, words) + '</p>' : '') +
        snippet(p, words) +
        (tags ? '<div class="fs-tags">' + tags + '</div>' : '') + '</li>';
    }).join('');
  }

  /* If a search word appears only in the body, show a short excerpt around its first match. */
  function snippet(p, words) {
    if (!words.length || !p.content) return '';
    var shown = norm([p.title, p.description].join(' '));
    var missing = words.filter(function (w) { return !wordRe(w, 'i').test(shown); });
    if (!missing.length) return '';
    var m = wordRe(missing[0], 'i').exec(p.content);
    if (!m) return '';
    var at = m.index + m[1].length;
    var start = Math.max(0, p.content.lastIndexOf(' ', Math.max(0, at - 90)));
    var end = p.content.indexOf(' ', Math.min(p.content.length, at + 110));
    if (end === -1) end = p.content.length;
    var text = (start > 0 ? '…' : '') + p.content.slice(start, end).trim() + (end < p.content.length ? '…' : '');
    return '<p class="fs-snippet">' + highlight(text, words) + '</p>';
  }

  function update() { writeUrl(); render(); }

  function init(data) {
    posts = data;
    var years = tally(function (p) { return p.year; });
    var yearKeys = Object.keys(years).sort().reverse();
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
    loadFullText();

    el.q.addEventListener('input', update);
    ['from', 'to', 'venue', 'category', 'tag'].forEach(function (f) { el[f].addEventListener('change', update); });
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

  function loadFullText() {
    fetch(root.getAttribute('data-fulltext'))
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (items) {
        var byUrl = {};
        items.forEach(function (it) { byUrl[it.url] = it.content || ''; });
        posts.forEach(function (p) { p.content = byUrl[p.url] || ''; });
        fullTextState = 'ready';
        render();
      })
      .catch(function () { fullTextState = 'failed'; render(); });
  }

  fetch(root.getAttribute('data-index'))
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(init)
    .catch(function () { countEl.textContent = 'Search could not load. Please try reloading the page.'; });
})();
