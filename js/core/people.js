/*
 * Cast and crew discovery (lane E1). Pure and ES5: no DOM, no network, no clock.
 *
 * What it answers: "which titles in MY catalog involve this person?". Catalog only: a credit TMDB knows
 * that the viewer's catalog does not hold is counted, never listed as a card.
 *
 * Evidence, strongest first (a title is listed once, whatever number of ways it matched):
 *  1. TMDB person id kept on the title by enrichment (item.tmdbPeople, js/core/tmdb.js).
 *  2. The person's TMDB filmography (opened on demand): the credit's TMDB id equals the provider's TMDB id
 *     for the title (same kind), or the normalized title and the year are both equal. A title with a
 *     provider TMDB id that differs from the credit's is never matched by title.
 *  3. The provider's own cast / director text: the person's name equals one comma-separated name.
 * Never matched: a similar title, a title without a year when only the title agrees, another kind.
 * The caller's gate (opts.ok: hidden, Kids, adult, unavailable) decides what may be listed at all.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;

  var NAMES_MAX = 12, LIST_MAX = 60, NAME_MAX = 80;

  // "A, B ; C / D" (also the Arabic comma) -> trimmed unique names, bounded.
  function split(text) {
    var parts = String(text || '').split(/[,;\/\u060C\u061B|]+/), out = [], seen = {};
    for (var i = 0; i < parts.length && out.length < NAMES_MAX; i++) {
      var n = parts[i].replace(/\s+/g, ' ').trim().slice(0, NAME_MAX), k = U.normalize(n);
      if (n.length < 2 || !k || seen[k]) continue;
      seen[k] = 1; out.push(n);
    }
    return out;
  }

  /*
   * The people a title page can open: [{name, id (TMDB person id or 0), role: 'dir' | 'cast'}], directors
   * first, TMDB entries (with ids) before the provider's text, at most NAMES_MAX, no name twice.
   * A TMDB entry also carries what the credits answer really held (lane F5): photo, and a cast
   * member's character or a director's / creator's job -- each only when present, never invented
   * for a name that came from the provider's text.
   */
  function of(item) {
    var out = [], seen = {};
    function add(name, id, role, src) {
      var k = U.normalize(name);
      if (!k || seen[k] || out.length >= NAMES_MAX) return;
      seen[k] = 1;
      var r = { name: name, id: id || 0, role: role };
      if (src) {
        if (src.photo) r.photo = src.photo;
        if (src.character) r.character = src.character;
        if (src.job) r.job = src.job;
      }
      out.push(r);
    }
    if (!item) return out;
    var tp = item.tmdbPeople;
    if (tp && tp.dir) tp.dir.forEach(function (p) { if (p && p.name) add(p.name, p.id, 'dir', p); });
    split(item.director).forEach(function (n) { add(n, 0, 'dir'); });
    if (tp && tp.cast) tp.cast.forEach(function (p) { if (p && p.name) add(p.name, p.id, 'cast', p); });
    split(item.cast).forEach(function (n) { add(n, 0, 'cast'); });
    return out;
  }

  function hasId(list, id) {
    if (!list) return false;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return true;
    return false;
  }
  function textHas(text, lname, name) {
    if (!text || String(text).toLowerCase().indexOf(lname) < 0) return false; // cheap pre-filter
    var parts = split(text), want = U.normalize(name);
    for (var i = 0; i < parts.length; i++) if (U.normalize(parts[i]) === want) return true;
    return false;
  }
  function yearOf(it) { return (it && (it._y || it.year)) || 0; }
  function tmdbOf(it) { return String(it.tmdb || it.tmdbId || ''); }
  function order(a, b) {
    return (yearOf(b) - yearOf(a)) || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  }

  /*
   * titlesFor(items, person, opts): items are the catalog's movies and series, person = {name, id?, credits?}
   * (credits as tmdb.person() answers). opts.ok(item) is the viewer's gate; opts.titleKey(item) is the
   * catalog's title key (kind-less normalized "base year", '' without a year).
   * -> {movies, series, why: {itemId: 'dir' | 'cast'}, extra: credits not in the catalog}.
   */
  function titlesFor(items, person, opts) {
    opts = opts || {};
    var ok = opts.ok || function () { return true; };
    var name = String((person && person.name) || '').trim(), lname = name.toLowerCase();
    var pid = person && person.id > 0 ? +person.id : 0;
    var credits = person && person.credits && person.credits.length ? person.credits : [];
    var byId = {}, byTitle = {}, claimed = {}, i;
    for (i = 0; i < credits.length; i++) {
      var c = credits[i];
      if (!c || (c.kind !== 'movie' && c.kind !== 'series')) continue;
      byId[c.kind + '|' + c.id] = c;
      if (c.year) { var tk = c.kind + '|' + U.normalize(c.title) + ' ' + c.year; if (!byTitle[tk]) byTitle[tk] = c; }
    }
    var out = { movies: [], series: [], why: Object.create(null), extra: 0 };
    if (!name && !pid) return out;
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || (it.kind !== 'movie' && it.kind !== 'series') || !it.id) continue;
      var role = '', credit = null, tm = tmdbOf(it);
      if (pid && it.tmdbPeople) {
        if (hasId(it.tmdbPeople.dir, pid)) role = 'dir';
        else if (hasId(it.tmdbPeople.cast, pid)) role = 'cast';
      }
      if (credits.length) {
        credit = tm ? byId[it.kind + '|' + tm] || null : null;
        if (!credit && !tm && opts.titleKey) {
          var key = opts.titleKey(it);
          if (key) credit = byTitle[it.kind + '|' + key] || null;
        }
        if (credit && !role) role = credit.role === 'director' ? 'dir' : 'cast';
      }
      // A title whose enriched people name another person id is not matched by a bare name (two people can share one).
      if (!role && name && !(pid && it.tmdbPeople && (it.tmdbPeople.cast || it.tmdbPeople.dir))) {
        if (textHas(it.director, lname, name)) role = 'dir';
        else if (textHas(it.cast, lname, name)) role = 'cast';
      }
      if (!role) continue;
      if (credit) claimed[credit.kind + '|' + credit.id] = 1; // held by the catalog, even when the gate keeps it off the screen
      if (!ok(it)) continue;
      (it.kind === 'movie' ? out.movies : out.series).push(it);
      out.why[it.id] = role;
    }
    out.movies.sort(order); out.series.sort(order);
    out.movies = out.movies.slice(0, LIST_MAX); out.series = out.series.slice(0, LIST_MAX);
    var n = 0;
    for (var k in byId) if (byId.hasOwnProperty(k) && !claimed[k]) n++;
    out.extra = n;
    return out;
  }

  var api = { split: split, of: of, titlesFor: titlesFor, NAMES_MAX: NAMES_MAX, LIST_MAX: LIST_MAX };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.people = api; }
})(this);
