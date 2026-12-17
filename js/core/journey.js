/*
 * Series Journey (lane F1): where the viewer is in a series, computed only from the episode lists
 * that are already loaded on the TV and the viewer's own watched / progress marks. Pure logic: no
 * DOM, network, storage or clock.
 *
 * Honesty rules, pinned by test/journey.test.js:
 *   - Every count is of LISTED episodes. A provider list can be incomplete, so a season whose
 *     listed episodes are all watched is "all listed episodes watched", never "the season / series
 *     is complete"; no total the provider did not send is invented.
 *   - A gap (episode numbers missing between 1 and the highest listed number) is reported only when
 *     the season's numbers are unique positive whole numbers; otherwise it is unknown, not zero.
 *   - Nothing here asks for more data: a series with no loaded episodes yields null.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  function whole(v) { return typeof v === 'number' && isFinite(v) && v >= 1 && Math.floor(v) === v; }

  // Missing episode numbers of one season list: [] when none, null when the numbers cannot be trusted.
  function gapsOf(episodes) {
    var seen = Object.create(null), max = 0, i, n;
    for (i = 0; i < episodes.length; i++) {
      n = episodes[i] && episodes[i].episode;
      if (!whole(n) || seen[n]) return null;
      seen[n] = 1; if (n > max) max = n;
    }
    if (max > 5000) return null;
    var out = [];
    for (n = 1; n <= max; n++) if (!seen[n]) out.push(n);
    return out;
  }

  // lib: { isWatched(id), progressOf(id) }. seasons: [{ season, name, episodes: [{ id, ... }] }].
  // target: the library's seriesTarget() answer ({ episode, resume, restart }) or null.
  // Returns { seasons: [{ index, season, total, watched, started, state, gaps }], total, watched,
  //   doneSeasons, currentIndex, next } or null. state: 'done' (every listed episode watched),
  //   'part' (some watched or started), 'new' (nothing yet). next: the episode after the target in
  //   the flat list (or null), the "Next episode" fast action.
  function build(seasons, lib, target) {
    if (!seasons || !seasons.length || !lib) return null;
    var out = { seasons: [], total: 0, watched: 0, doneSeasons: 0, currentIndex: -1, next: null, restart: !!(target && target.restart) };
    var flat = [], s, e, ep, row;
    for (s = 0; s < seasons.length; s++) {
      var list = (seasons[s] && seasons[s].episodes) || [];
      row = { index: s, season: seasons[s] ? seasons[s].season : 0, total: list.length, watched: 0, started: 0, state: 'new', gaps: gapsOf(list) };
      for (e = 0; e < list.length; e++) {
        ep = list[e]; flat.push(ep);
        if (lib.isWatched(ep.id)) row.watched++;
        else if (lib.progressOf(ep.id)) row.started++;
      }
      if (row.total && row.watched === row.total) { row.state = 'done'; out.doneSeasons++; }
      else if (row.watched || row.started) row.state = 'part';
      out.total += row.total; out.watched += row.watched;
      out.seasons.push(row);
    }
    if (!out.total) return null;
    if (target && target.episode) {
      for (var i = 0; i < flat.length; i++) {
        if (flat[i].id !== target.episode.id) continue;
        if (i < flat.length - 1) out.next = flat[i + 1];
        break;
      }
      for (s = 0; s < seasons.length; s++) {
        var l2 = seasons[s].episodes || [];
        for (e = 0; e < l2.length; e++) if (l2[e].id === target.episode.id) out.currentIndex = s;
      }
    }
    return out;
  }

  // The fast "Next episode" action: only when the viewer is resuming one episode (the primary button
  // already says Resume) and a later listed episode exists that is not watched and has a stream.
  function nextAction(journey, target, lib) {
    if (!journey || !target || !target.resume || !journey.next) return null;
    var n = journey.next;
    if (!n.url || lib.isWatched(n.id)) return null;
    return n;
  }

  var api = { build: build, gapsOf: gapsOf, nextAction: nextAction };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.journey = api; }
})(this);
