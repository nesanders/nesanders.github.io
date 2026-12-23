/*
 * Shared search engine for the site, used by both the top-bar quick search
 * (_includes/search-loader.html) and the Search page (filtered-search.js),
 * so the two always give the same answers.
 *
 * Data: assets/data/search-index.json (title, url, date, year, venue,
 * categories, tags, description) plus the full text from the theme's
 * assets/js/data/search.json, joined by url.
 */
(function () {
  'use strict';

  var cache = {};

  function getJson(url) {
    if (!cache[url]) {
      cache[url] = fetch(url).then(function (r) {
        if (!r.ok) throw new Error(url + ': ' + r.status);
        return r.json();
      });
    }
    return cache[url];
  }

  function norm(s) { return String(s || '').toLowerCase(); }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function reEscape(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /* A word matches at the start of a word: "ai" finds "AI" and "AI-driven", not "OpenAI" or "said". */
  function wordRe(w, flags) { return new RegExp('(^|[^\\p{L}\\p{N}])(' + reEscape(w) + ')', (flags || '') + 'u'); }

  function words(q) { return norm(q).split(/\s+/).filter(Boolean); }

  /* Mark matched words in raw text, escaping every piece (so entities are never split). */
  function highlight(text, ws) {
    text = String(text || '');
    if (!ws.length) return escapeHtml(text);
    var re = new RegExp('(^|[^\\p{L}\\p{N}])(' + ws.map(reEscape).join('|') + ')', 'giu');
    var out = '', last = 0, m;
    while ((m = re.exec(text)) !== null) {
      var start = m.index + m[1].length;
      out += escapeHtml(text.slice(last, start)) + '<mark>' + escapeHtml(m[2]) + '</mark>';
      last = start + m[2].length;
      if (m[0].length === 0) re.lastIndex++;
    }
    return out + escapeHtml(text.slice(last));
  }

  /*
   * Does post p match? ws: search words (all must appear in the post's title,
   * description, venue, tags, categories or full text). f: optional filters
   * {from, to, venue, category, tag}, compared case-insensitively.
   */
  function matches(p, ws, f) {
    f = f || {};
    var from = parseInt(f.from, 10), to = parseInt(f.to, 10);
    if (!isNaN(from) && p.year < from) return false;
    if (!isNaN(to) && p.year > to) return false;
    if (f.venue && norm(p.venue) !== norm(f.venue)) return false;
    if (f.category && !p.categories.some(function (c) { return norm(c) === norm(f.category); })) return false;
    if (f.tag && !p.tags.some(function (t) { return norm(t) === norm(f.tag); })) return false;
    if (ws.length) {
      var hay = p._hay || (p._hay = norm([p.title, p.description, p.venue, p.tags.join(' '), p.categories.join(' '), p.content || ''].join(' ')));
      if (!ws.every(function (w) { return wordRe(w, 'i').test(hay); })) return false;
    }
    return true;
  }

  /* If a search word appears only in the body, a short excerpt around its first match (HTML), else ''. */
  function snippet(p, ws, cls) {
    if (!ws.length || !p.content) return '';
    var shown = norm([p.title, p.description].join(' '));
    var missing = ws.filter(function (w) { return !wordRe(w, 'i').test(shown); });
    if (!missing.length) return '';
    var m = wordRe(missing[0], 'i').exec(p.content);
    if (!m) return '';
    var at = m.index + m[1].length;
    var start = Math.max(0, p.content.lastIndexOf(' ', Math.max(0, at - 90)));
    var end = p.content.indexOf(' ', Math.min(p.content.length, at + 110));
    if (end === -1) end = p.content.length;
    var text = (start > 0 ? '…' : '') + p.content.slice(start, end).trim() + (end < p.content.length ? '…' : '');
    return '<p class="' + (cls || 'fs-snippet') + '">' + highlight(text, ws) + '</p>';
  }

  /*
   * Load the posts. onFullText (optional) is called once full text is attached
   * ('ready') or could not be loaded ('failed'); the returned promise resolves
   * with the posts as soon as the small index is in.
   */
  function load(indexUrl, fullTextUrl, onFullText) {
    return getJson(indexUrl).then(function (posts) {
      getJson(fullTextUrl).then(function (items) {
        var byUrl = {};
        items.forEach(function (it) { byUrl[it.url] = it.content || ''; });
        posts.forEach(function (p) { p.content = byUrl[p.url] || ''; delete p._hay; });
        posts.fullText = 'ready';
        if (onFullText) onFullText('ready');
      }).catch(function () {
        posts.fullText = 'failed';
        if (onFullText) onFullText('failed');
      });
      if (!posts.fullText) posts.fullText = 'loading';
      return posts;
    });
  }

  window.SiteSearch = {
    load: load,
    words: words,
    matches: matches,
    highlight: highlight,
    snippet: snippet,
    escapeHtml: escapeHtml,
    norm: norm
  };
})();
