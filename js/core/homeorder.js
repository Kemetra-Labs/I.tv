/*
 * Personalized Home composition (lane K). Pure logic, no DOM, no storage, no clock: Home hands in the
 * rows it built, the viewer's saved order and the daypart, and gets the same rows back in a new order.
 *
 * Rules, pinned by test/homeorder.test.js:
 *   - The default order is Home's own (DEFAULT_KEYS). An empty saved order changes nothing.
 *   - The viewer's saved order is an explicit choice and wins over everything else. Keys the viewer never
 *     placed keep their default order after the placed ones, so a row added by a later version appears
 *     in its default place and never disappears.
 *   - Time of day is an opt-in nudge, only when the viewer has no saved order, only a few existing rows
 *     move, and never ahead of the resume rows (Continue watching, Up next). The daypart is decided by the
 *     caller once per Home visit, so rows never move while the viewer browses.
 *   - Rows are grouped by key: "because-0", "because-1" are the key "because"; every "coll-<id>" is
 *     "collections". A row the module does not know keeps its place relative to its neighbours.
 *   - Nothing is learned or inferred about the viewer: no history, no profile of other people.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  // Home's own order (what screens-browse.js builds when nothing is saved).
  var DEFAULT_KEYS = ['continue', 'upNext', 'because', 'unfinished', 'chNow', 'recentLive', 'sportsLive', 'favs', 'suggest', 'top10',
    'newMovies', 'newSeries', 'watchlist', 'collections', 'genres', 'topic-sports', 'topic-news', 'topic-kids', 'movies', 'series', 'live'];
  var RESUME = { 'continue': 1, upNext: 1 };
  // What each daypart moves up (in this order); every other daypart moves nothing.
  var DAYPART_UP = { morning: ['topic-news', 'newSeries'], evening: ['chNow', 'sportsLive', 'recentLive', 'favs'] };

  function key(id) {
    id = String(id);
    if (/^because-\d+$/.test(id)) return 'because';
    if (id.indexOf('coll-') === 0) return 'collections';
    return id;
  }
  function parse(str) {
    var out = [], seen = {}, parts = String(str || '').split(',');
    for (var i = 0; i < parts.length; i++) {
      var k = parts[i];
      if (DEFAULT_KEYS.indexOf(k) >= 0 && !seen[k]) { seen[k] = 1; out.push(k); }
    }
    return out;
  }
  // The full order the viewer sees in Settings: placed keys first, the rest in default order.
  function effective(saved) {
    var placed = parse(saved), out = placed.slice();
    for (var i = 0; i < DEFAULT_KEYS.length; i++) if (out.indexOf(DEFAULT_KEYS[i]) < 0) out.push(DEFAULT_KEYS[i]);
    return out;
  }
  // Moves one key: delta -1 up, +1 down, or 'top'. Returns the new saved string, or the old one when it cannot move.
  function move(saved, k, how) {
    var list = effective(saved), i = list.indexOf(k), j;
    if (i < 0) return String(saved || '');
    j = how === 'top' ? 0 : i + how;
    if (j < 0 || j >= list.length || j === i) return list.join(',');
    list.splice(i, 1); list.splice(j, 0, k);
    return list.join(',');
  }
  function daypart(hour) {
    hour = +hour;
    if (!(hour >= 0 && hour < 24)) return '';
    return hour >= 5 && hour < 12 ? 'morning' : hour >= 18 ? 'evening' : '';
  }
  function stable(rows, rank) {
    var tagged = rows.map(function (r, i) { return { r: r, i: i, k: rank(r, i) }; });
    tagged.sort(function (a, b) { return a.k !== b.k ? a.k - b.k : a.i - b.i; });
    return tagged.map(function (x) { return x.r; });
  }
  // opts: { order: saved string, daypart: 'morning' | 'evening' | '' }. Returns a new array.
  function apply(rows, opts) {
    opts = opts || {};
    var placed = parse(opts.order), out = rows.slice();
    if (placed.length) {
      var all = effective(opts.order);
      return stable(out, function (r, i) { var p = all.indexOf(key(r.id)); return p < 0 ? 1000 + i : p; });
    }
    var up = DAYPART_UP[opts.daypart];
    if (!up) return out;
    var lead = 0;
    while (lead < out.length && RESUME[key(out[lead].id)]) lead++;
    var moved = [], rest = [];
    out.slice(lead).forEach(function (r) { (up.indexOf(key(r.id)) >= 0 ? moved : rest).push(r); });
    if (!moved.length) return out;
    moved = stable(moved, function (r) { return up.indexOf(key(r.id)); });
    return out.slice(0, lead).concat(moved, rest);
  }
  function reasonKey(part) { return DAYPART_UP[part] ? 'set.homeCtx.' + part : 'set.homeCtx.none'; }

  var api = { DEFAULT_KEYS: DEFAULT_KEYS, DAYPART_UP: DAYPART_UP, key: key, parse: parse, effective: effective, move: move,
    daypart: daypart, apply: apply, reasonKey: reasonKey };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.homeorder = api; }
})(this);
