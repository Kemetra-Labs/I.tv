/*
 * Collections / franchises (lane E1b). Pure and ES5: no DOM, no network, no clock.
 *
 * What it answers: "which films of THIS catalog belong to the same TMDB collection as this film, in
 * release order?". Catalog only: a part TMDB lists that the catalog does not hold is counted, never a card.
 *
 * Evidence (a film is listed once, whatever number of ways it matched):
 *  1. The film's own TMDB collection id (item.tmdbCollection, kept by enrichment) equals the seed's.
 *  2. The collection's parts (tmdb.collection(), when the viewer's key asked for them): the part's TMDB
 *     id equals the film's TMDB id (the provider's or the one enrichment found), or, for a film with no
 *     TMDB id at all, the normalized title and the year are both equal (the localized or the original
 *     title). Never matched: a title alone, a series, a film whose own collection id names another
 *     collection, a film whose TMDB id differs from every part.
 * Order: release year ascending (the provider's year, else the matched part's; a film without either goes last), then TMDB's release date, then the
 * normalized title, then the id: deterministic whatever the catalog order. One entry per version group:
 * the seed for its own group, otherwise the first of the group in that order.
 * The caller's gate (opts.ok: hidden, Kids, adult, unavailable) decides what may be listed at all.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;

  var LIST_MAX = 40, MIN_SHOWN = 2;

  function yearOf(it) { return (it && (it._y || it.year)) || 0; }
  function tmdbOf(it) { return String(it.tmdb || it.tmdbId || ''); }
  function collId(it) { var c = it && it.tmdbCollection; return c && typeof c.id === 'number' && c.id > 0 ? c.id : 0; }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

  /*
   * of(items, seed, parts, opts): items are the catalog's movies; seed is the film being viewed (it
   * must carry tmdbCollection); parts as tmdb.collection() answers (or null: own collection ids only).
   * opts.ok(item) is the viewer's gate; opts.titleKey(item) is the catalog's title key (normalized
   * "base year", '' without a year).
   * -> {id, name, items (ordered, one per version group, at most LIST_MAX), extra: parts not in the catalog}.
   */
  function of(items, seed, parts, opts) {
    opts = opts || {};
    var ok = opts.ok || function () { return true; };
    var cid = collId(seed);
    var out = { id: cid, name: cid ? String(seed.tmdbCollection.name || '') : '', items: [], extra: 0 };
    if (!cid || !seed || seed.kind !== 'movie') return out;
    parts = parts && parts.length ? parts : [];
    var byId = Object.create(null), byTitle = Object.create(null), claimed = Object.create(null), i;
    for (i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (!p || !(p.id > 0)) continue;
      byId[p.id] = p;
      if (p.year) {
        var names = [p.title, p.orig];
        for (var n = 0; n < names.length; n++) {
          var k = names[n] ? U.normalize(names[n]) : '';
          if (k && !byTitle[k + ' ' + p.year]) byTitle[k + ' ' + p.year] = p;
        }
      }
    }
    var found = [], date = Object.create(null), year = Object.create(null);
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || it.kind !== 'movie' || !it.id) continue;
      var own = collId(it), part = null, tm = tmdbOf(it), hit = it === seed;
      if (own && own !== cid) continue; // its own evidence names another collection
      if (parts.length) {
        if (tm) part = byId[tm] || null;
        else if (opts.titleKey) { var key = opts.titleKey(it); if (key) part = byTitle[key] || null; }
      }
      if (!hit && own !== cid && !part) continue;
      if (part) claimed[part.id] = 1; // held by the catalog, even when the gate keeps it off the screen
      if (!ok(it)) continue;
      if (!part && tm && byId[tm]) part = byId[tm];
      date[it.id] = part ? part.date || '' : '';
      year[it.id] = yearOf(it) || (part ? part.year || 0 : 0); // TMDB's year when the provider gave none
      found.push(it);
    }
    found.sort(function (a, b) {
      var ya = year[a.id], yb = year[b.id];
      if (ya !== yb) return !ya ? 1 : !yb ? -1 : ya - yb;
      var da = date[a.id], db = date[b.id];
      if (da && db && da !== db) return cmp(da, db);
      return cmp(U.normalize(a.title), U.normalize(b.title)) || cmp(String(a.id), String(b.id));
    });
    var groups = Object.create(null), sg = seed._g || '';
    for (i = 0; i < found.length && out.items.length < LIST_MAX; i++) {
      var f = found[i], g = f._g || '';
      if (g) {
        if (g === sg && f !== seed && found.indexOf(seed) >= 0) continue; // the seed stands for its own group
        if (groups[g]) continue;
        groups[g] = 1;
      }
      out.items.push(f);
    }
    var x = 0;
    for (var id in byId) if (!claimed[id]) x++;
    out.extra = x;
    return out;
  }
  // True when the collection page has something to show: the seed and at least one other film.
  function worthShowing(res) { return !!res && res.items.length >= MIN_SHOWN; }

  var api = { of: of, worthShowing: worthShowing, LIST_MAX: LIST_MAX, MIN_SHOWN: MIN_SHOWN };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.franchise = api; }
})(this);
