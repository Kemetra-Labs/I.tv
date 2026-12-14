/*
 * Local, explainable suggestions. No network, no AI: it scores unwatched titles by how often the
 * viewer watched or favorited things from the same provider category.
 */
(function (root) {
  'use strict';

  // Returns [{item, reason}] where reason is the category that drove the pick.
  function suggest(catalog, lib, opts) {
    opts = opts || {};
    var limit = opts.limit || 20;
    var weight = {};
    var hist = lib.history();
    for (var i = 0; i < hist.length; i++) {
      var h = hist[i];
      if (h.kind === 'live' || !h.group) continue;
      var key = (h.kind === 'episode' ? 'series' : h.kind) + '|' + h.group;
      weight[key] = (weight[key] || 0) + Math.max(1, 5 - Math.floor(i / 20)); // recent views count more
    }
    var favs = lib.favoriteIds().concat(lib.watchlistIds());
    for (var f = 0; f < favs.length; f++) {
      var it = catalog.get(favs[f]);
      if (it && it.kind !== 'live') weight[it.kind + '|' + it.group] = (weight[it.kind + '|' + it.group] || 0) + 3;
    }
    var keys = [];
    for (var k in weight) if (weight.hasOwnProperty(k)) keys.push(k);
    if (!keys.length) return [];
    keys.sort(function (a, b) { return weight[b] - weight[a]; });

    var out = [], seen = {};
    var hidden = opts.hidden || lib.data.hidden; // the app passes every hidden category (adult, Kids profile)
    // Round-robin over the top categories so one category does not fill the row.
    var top = keys.slice(0, 5).map(function (key) {
      var kind = key.split('|')[0], group = key.slice(kind.length + 1);
      if (hidden[key]) return [];
      return catalog.inGroup(kind, group).filter(function (it) {
        return !lib.isWatched(it.id) && !lib.progressOf(it.id) && !lib.isFavorite(it.id) && !lib.inWatchlist(it.id) && !(opts.hideAdult && it.adult);
      }).sort(function (a, b) { return (b.rating || 0) - (a.rating || 0) || (b.added || 0) - (a.added || 0); })
        .map(function (it) { return { item: it, reason: group }; });
    });
    for (var round = 0; out.length < limit; round++) {
      var added = false;
      for (var t = 0; t < top.length && out.length < limit; t++) {
        var c = top[t][round];
        if (c && !seen[c.item.id]) { seen[c.item.id] = 1; out.push(c); added = true; }
      }
      if (!added) break;
    }
    return out;
  }

  var api = { suggest: suggest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.recommend = api; }
})(this);
