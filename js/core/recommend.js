/*
 * Local, explainable recommendations. No network, no AI: every pick carries the reason it was made.
 *  - suggest(): unwatched titles from the provider categories the viewer watches most (round 1).
 *  - similar(): titles like one title, scored on shared genres, director, cast, provider category, year,
 *    TMDB collection / TMDB "similar" ids (only when TMDB enrichment filled them) and the viewer's own
 *    collections (round 9).
 *  - seeds() / because(): "Because you watched <title>" from the latest finished or substantially
 *    watched titles.
 *  - genres(): the viewer's favourite genres, weighted by watch history.
 *  - seriesActivity(): series in progress for "Unfinished series" and "Up next".
 * Bounded cost: a per-catalog index (genre, director, lead cast, TMDB ids) is built once, on first use; each seed
 * scores at most CAND_MAX candidates. Callers pass ok(item) (hidden categories, adult, Kids) and cache
 * the results; nothing here writes anything.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var CAT = isNode ? require('./catalog.js') : root.ITV.catalog;

  // Returns [{item, reason}] where reason is the category that drove the pick.
  function suggest(catalog, lib, opts) {
    opts = opts || {};
    var limit = opts.limit || 20;
    var weight = {};
    var since = lib.recsResetAt ? lib.recsResetAt() : 0;
    var hist = lib.history().filter(function (h) { return h.ts > since; });
    for (var i = 0; i < hist.length; i++) {
      var h = hist[i];
      if (h.kind === 'live' || !h.group) continue;
      var key = (h.kind === 'episode' ? 'series' : h.kind) + '|' + h.group;
      weight[key] = (weight[key] || 0) + Math.max(1, 5 - Math.floor(i / 20)); // recent views count more
    }
    var favs = stampedIds(lib.data.favorites, since).concat(stampedIds(lib.data.watchlist, since));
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
        return !lib.isWatched(it.id) && !lib.progressOf(it.id) && !lib.isFavorite(it.id) && !lib.inWatchlist(it.id) && !(opts.hideAdult && it.adult) &&
          !CAT.isHidden(it, hidden) && (!opts.ok || opts.ok(it));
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

  function stampedIds(set, since) {
    var ids = [];
    for (var k in set) if (set.hasOwnProperty(k) && (+set[k] || 0) > since) ids.push(k);
    return ids.sort(function (a, b) { return set[b] - set[a]; });
  }

  /* ---------------- title features ---------------- */
  function key(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, ''); }
  // "A, B / C" -> up to max distinct names (2..40 characters), as {k: normalized, v: as written}.
  function names(s, max) {
    var out = [], seen = {};
    if (!s) return out;
    var parts = String(s).split(/\s*[,\/|;]\s*/);
    for (var i = 0; i < parts.length && out.length < max; i++) {
      var v = parts[i].replace(/^\s+|\s+$/g, ''), k = key(v);
      if (k.length < 2 || v.length > 40 || seen[k]) continue;
      seen[k] = 1; out.push({ k: k, v: v });
    }
    return out;
  }
  // Index keys only (no display names): one lower-casing per field, the first `max` names. Gives the
  // same keys as key() on genresOf() / names() (lookups use those), for ordinary spacing.
  var SEP = /\s*[,\/|;]\s*/, GSEP = /\s*[,\/|]\s*/, ODD_WS = /\s\s|[^\S ]/, WS = /\s+/g;
  function keysOf(s, max, sep, maxLen) {
    var parts = String(s).toLowerCase().split(sep), out = [];
    for (var i = 0; i < parts.length && out.length < max; i++) {
      var k = parts[i];
      if (ODD_WS.test(k)) k = k.replace(WS, ' ');
      k = k.trim();
      if (k.length < 2 || k.length > maxLen || out.indexOf(k) >= 0) continue;
      out.push(k);
    }
    return out;
  }
  function tmdbOf(it) { return String(it.tmdb || it.tmdbId || ''); }
  // Computed per call (not stored on the item): 50,000 cached feature objects would cost a TV megabytes.
  function features(it) {
    var g = CAT.genresOf(it).map(function (x) { return { k: key(x), v: x }; });
    return {
      genres: g, cast: names(it.cast, 6), director: names(it.director, 2), year: CAT.yearOf(it), tmdb: tmdbOf(it),
      coll: it.tmdbCollection && it.tmdbCollection.id ? String(it.tmdbCollection.id) : '', collName: it.tmdbCollection ? String(it.tmdbCollection.name || '') : '',
      sim: it.tmdbSimilar || null
    };
  }

  /* ---------------- per-catalog index ---------------- */
  // genre key / director key / lead cast / TMDB collection / TMDB id -> movies and series. Built once per catalog.
  // Built in slices while the app is idle (prepare), or at once by the first caller that needs it.
  function index(catalog, budget) {
    var idx = catalog._recIdx;
    if (!idx) idx = catalog._recIdx = { genre: Object.create(null), dir: Object.create(null), cast: Object.create(null), coll: Object.create(null),
      tmdb: Object.create(null), pos: 0, done: false, ms: 0 };
    if (idx.done) return idx;
    var t0 = Date.now(), mv = catalog.kinds.movie || [], sr = catalog.kinds.series || [], n = mv.length + sr.length;
    var end = budget ? Math.min(n, idx.pos + budget) : n;
    for (var p = idx.pos; p < end; p++) {
      var it = p < mv.length ? mv[p] : sr[p - mv.length], kind = it.kind;
      if (it.genre) {
        var gs = keysOf(it.genre, 8, GSEP, 30);
        for (var g = 0; g < gs.length; g++) { var gk = kind + '|' + gs[g]; (idx.genre[gk] || (idx.genre[gk] = [])).push(it); }
      }
      if (it.director) { var ds = keysOf(it.director, 2, SEP, 40); for (var d = 0; d < ds.length; d++) (idx.dir[ds[d]] || (idx.dir[ds[d]] = [])).push(it); }
      // The first three names of the cast only: the leads say the most, and the index stays small.
      if (it.cast) { var cs = keysOf(it.cast, 3, SEP, 40); for (var c = 0; c < cs.length; c++) (idx.cast[cs[c]] || (idx.cast[cs[c]] = [])).push(it); }
      if (it.tmdbCollection || it.tmdb || it.tmdbId) addTmdb(idx, it);
    }
    idx.pos = end;
    idx.done = end >= n;
    idx.ms += Date.now() - t0;
    return idx;
  }
  // One idle slice of the index; true when it is complete.
  function prepare(catalog, budget) { return index(catalog, budget || 4000).done; }
  function ready(catalog) { return !!(catalog._recIdx && catalog._recIdx.done); }
  // A title's TMDB collection and TMDB id lists (short lists: the duplicate check is cheap). A title
  // enriched before the slices reach it is met twice, so neither path adds it twice.
  function addTmdb(idx, it) {
    var l;
    if (it.tmdbCollection && it.tmdbCollection.id) {
      l = idx.coll[it.tmdbCollection.id] || (idx.coll[it.tmdbCollection.id] = []);
      if (l.indexOf(it) < 0) l.push(it);
    }
    var tm = tmdbOf(it);
    if (tm) {
      l = idx.tmdb[it.kind + '|' + tm] || (idx.tmdb[it.kind + '|' + tm] = []);
      if (l.indexOf(it) < 0) l.push(it);
    }
  }
  // TMDB fields arrive later (enrichment when a detail page opens; they are not kept in the catalog
  // cache): the app adds the title here as soon as they do. Never builds the index: a title the
  // slices have not reached yet is indexed when they do.
  function indexLate(catalog, it) {
    var idx = catalog && catalog._recIdx;
    if (!idx || !it || (it.kind !== 'movie' && it.kind !== 'series')) return;
    addTmdb(idx, it);
  }

  /* ---------------- similarity ---------------- */
  var CAND_MAX = 1500, MIN_SCORE = 1.5;
  // Score of candidate c against the seed's features fs: {score, why: [{k, v, s}] strongest first}.
  function score(fs, seed, c, opts) {
    var fc = features(c), s = 0, why = [], i, j;
    if (fs.coll && fc.coll === fs.coll) { s += 5; why.push({ k: 'collection', v: fs.collName, s: 5 }); }
    if (fs.sim && fc.tmdb && fs.sim.indexOf(+fc.tmdb) >= 0) { s += 3; why.push({ k: 'tmdb', v: '', s: 3 }); }
    var shared = [];
    for (i = 0; i < fs.genres.length; i++) for (j = 0; j < fc.genres.length; j++) if (fs.genres[i].k === fc.genres[j].k) shared.push(fs.genres[i].v);
    if (shared.length) { var gsc = 2 * Math.min(3, shared.length); s += gsc; why.push({ k: 'genre', v: shared.slice(0, 2).join(', '), s: gsc }); }
    for (i = 0; i < fs.director.length; i++) for (j = 0; j < fc.director.length; j++) if (fs.director[i].k === fc.director[j].k) {
      if (!why.some(function (w) { return w.k === 'director'; })) { s += 3; why.push({ k: 'director', v: fs.director[i].v, s: 3 }); }
    }
    var cast = [];
    for (i = 0; i < fs.cast.length; i++) for (j = 0; j < fc.cast.length; j++) if (fs.cast[i].k === fc.cast[j].k) cast.push(fs.cast[i].v);
    if (cast.length) { var csc = 1.5 * Math.min(3, cast.length); s += csc; why.push({ k: 'cast', v: cast.slice(0, 2).join(', '), s: csc }); }
    if (c.kind === seed.kind && c.group && c.group === seed.group) { s += 1.5; why.push({ k: 'category', v: c.group, s: 1.5 }); }
    if (fs.year && fc.year) {
      var dy = Math.abs(fs.year - fc.year), ys = dy <= 2 ? 1 : dy <= 5 ? 0.5 : 0;
      if (ys) { s += ys; why.push({ k: 'year', v: String(fc.year), s: ys }); }
    }
    var mine = opts.userColl && opts.userColl[seed.id], cm = opts.userColl && opts.userColl[c.id];
    if (mine && cm) for (i = 0; i < mine.length; i++) if (cm.indexOf(mine[i]) >= 0) { s += 2; why.push({ k: 'mine', v: mine[i], s: 2 }); break; }
    why.sort(function (a, b) { return b.s - a.s; });
    return { score: s, why: why };
  }

  /*
   * Titles like `seed` (a movie or series): [{item, score, why}] best first, one per version group.
   * opts: {ok(item) -> bool (visibility: hidden, adult, Kids), skip(item) -> bool (e.g. watched),
   *        limit (20), exclude {id: 1}, the viewer's own collections: userColl {itemId: [collection names]}
   *        and userLists {itemId: [[titles of each collection holding it]]} (see collectionsInfo)}.
   */
  function similar(catalog, seed, opts) {
    opts = opts || {};
    if (!seed || (seed.kind !== 'movie' && seed.kind !== 'series')) return [];
    var idx = index(catalog), fs = features(seed), kind = seed.kind, lists = [];
    indexLate(catalog, seed);
    if (fs.sim) fs.sim.slice(0, 20).forEach(function (id) { var l = idx.tmdb[kind + '|' + id]; if (l) lists.push(l); });
    if (fs.coll && idx.coll[fs.coll]) lists.push(idx.coll[fs.coll]);
    fs.director.forEach(function (d) { if (idx.dir[d.k]) lists.push(idx.dir[d.k]); });
    fs.cast.slice(0, 3).forEach(function (c) { if (idx.cast[c.k]) lists.push(idx.cast[c.k]); });
    if (opts.userLists && opts.userLists[seed.id]) opts.userLists[seed.id].forEach(function (l) { lists.push(l); });
    if (seed.group != null && catalog.byGroup[kind + '|' + seed.group]) lists.push(catalog.byGroup[kind + '|' + seed.group]);
    // Rarer genres say more about a title: their lists go first.
    var gl = fs.genres.map(function (g) { return idx.genre[kind + '|' + g.k]; }).filter(Boolean).sort(function (a, b) { return a.length - b.length; });
    lists = lists.concat(gl);
    var seen = Object.create(null), cand = [], per = Math.max(200, Math.ceil(CAND_MAX / Math.max(1, lists.length)));
    seen[seed.id] = 1;
    for (var l = 0; l < lists.length && cand.length < CAND_MAX; l++) {
      var list = lists[l], took = 0;
      for (var i = 0; i < list.length && took < per && cand.length < CAND_MAX; i++) {
        var c = list[i];
        if (seen[c.id]) continue;
        seen[c.id] = 1;
        if (c.kind !== 'movie' && c.kind !== 'series') continue;
        if (seed._g && c._g === seed._g) continue; // another version of the same title
        if (opts.exclude && opts.exclude[c.id]) continue;
        took++;
        cand.push(c);
      }
    }
    var scored = [];
    for (var k = 0; k < cand.length; k++) {
      var it = cand[k];
      if (opts.ok && !opts.ok(it)) continue;
      if (opts.skip && opts.skip(it)) continue;
      var r = score(fs, seed, it, opts);
      if (r.score >= MIN_SCORE) scored.push({ item: it, score: r.score, why: r.why, i: k });
    }
    scored.sort(function (a, b) { return b.score - a.score || (b.item.rating || 0) - (a.item.rating || 0) || (b.item.added || 0) - (a.item.added || 0) || a.i - b.i; });
    var out = [], groups = Object.create(null), limit = opts.limit || 20;
    for (var n = 0; n < scored.length && out.length < limit; n++) {
      var g = scored[n].item._g;
      if (g) { if (groups[g]) continue; groups[g] = 1; }
      out.push({ item: scored[n].item, score: scored[n].score, why: scored[n].why });
    }
    return out;
  }

  // Other titles in the seed's TMDB collection (filled by optional TMDB enrichment only).
  function sameCollection(catalog, seed, opts) {
    opts = opts || {};
    if (!seed || !seed.tmdbCollection || !seed.tmdbCollection.id) return [];
    var idx = index(catalog);
    indexLate(catalog, seed);
    var list = idx.coll[seed.tmdbCollection.id] || [], out = [], groups = Object.create(null);
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it === seed || (seed._g && it._g === seed._g) || (opts.ok && !opts.ok(it))) continue;
      if (it._g) { if (groups[it._g]) continue; groups[it._g] = 1; }
      out.push(it);
    }
    return out.sort(function (a, b) { return CAT.yearOf(a) - CAT.yearOf(b); });
  }

  // The viewer's collections as similarity input: {userColl: {itemId: [names]}, userLists: {itemId: [[items]]}}.
  function collectionsInfo(catalog, collections) {
    var held = Object.create(null), lists = Object.create(null);
    (collections || []).forEach(function (c) {
      var items = [];
      for (var i = 0; i < c.ids.length; i++) { var it = catalog.get(c.ids[i]); if (it) items.push(it); }
      for (var j = 0; j < items.length; j++) {
        (held[items[j].id] || (held[items[j].id] = [])).push(c.name);
        (lists[items[j].id] || (lists[items[j].id] = [])).push(items);
      }
    });
    return { userColl: held, userLists: lists };
  }

  /* ---------------- what the viewer watched ---------------- */
  var SUBSTANTIAL_RATIO = 0.25, SUBSTANTIAL_SEC = 1200;
  // Finished, or watched for a quarter of its length (or 20 minutes).
  function substantial(lib, id) {
    if (lib.isWatched(id)) return true;
    var p = lib.progressOf(id);
    return !!p && p.dur > 0 && (p.pos / p.dur >= SUBSTANTIAL_RATIO || p.pos >= SUBSTANTIAL_SEC);
  }
  /*
   * The latest finished or substantially watched movies and series (an episode stands for its series),
   * newest first: [{item, ts}]. Only history after the last "Reset recommendations".
   * opts: {max (2), ok(item)}.
   */
  function seeds(catalog, lib, opts) {
    opts = opts || {};
    var max = opts.max || 2, since = lib.recsResetAt ? lib.recsResetAt() : 0, out = [], seen = {};
    var hist = lib.history();
    for (var i = 0; i < hist.length && out.length < max; i++) {
      var h = hist[i];
      if (h.ts <= since || (h.kind !== 'movie' && h.kind !== 'episode')) continue;
      var id = h.kind === 'episode' ? h.seriesId : h.id;
      if (!id || seen[id] || !substantial(lib, h.id)) continue;
      var it = catalog.get(id);
      if (!it || (opts.ok && !opts.ok(it))) continue;
      seen[id] = 1;
      out.push({ item: it, ts: h.ts });
    }
    return out;
  }

  /*
   * "Because you watched" rows: [{seed, items: [{item, why}]}] for up to opts.max (2) seeds. Titles the
   * viewer finished or has in progress are left out, and no title appears in two rows.
   * opts: {max, limit (20), ok, userColl, userLists}.
   */
  function because(catalog, lib, opts) {
    opts = opts || {};
    var ss = seeds(catalog, lib, { max: opts.max || 2, ok: opts.ok }), used = {}, out = [];
    ss.forEach(function (s) { used[s.item.id] = 1; });
    var skip = function (it) { return lib.isWatched(it.id) || !!lib.progressOf(it.id) || !!used[it.id]; };
    ss.forEach(function (s) {
      var res = similar(catalog, s.item, { ok: opts.ok, skip: skip, limit: opts.limit || 20, userColl: opts.userColl, userLists: opts.userLists });
      if (res.length < 2) return;
      res.forEach(function (r) { used[r.item.id] = 1; });
      out.push({ seed: s.item, items: res });
    });
    return out;
  }

  /*
   * Favourite genres from watch history: [{genre (as the provider writes it), kind, weight, titles}],
   * strongest first. A play counts 1, a finished or substantial one 2, scaled by recency (a 30-day
   * scale); favorites and My List add 1. Only genres with at least two visible titles to offer.
   * opts: {limit (8), ok}.
   */
  function genres(catalog, lib, opts) {
    opts = opts || {};
    var now = opts.now || Date.now(), since = lib.recsResetAt ? lib.recsResetAt() : 0, acc = Object.create(null), order = [];
    function addItem(it, w) {
      if (!it || (it.kind !== 'movie' && it.kind !== 'series') || (opts.ok && !opts.ok(it))) return;
      var gs = CAT.genresOf(it);
      for (var g = 0; g < gs.length; g++) {
        var k = it.kind + '|' + key(gs[g]);
        var a = acc[k] || (acc[k] = { genre: gs[g], kind: it.kind, weight: 0, titles: 0, ids: {} });
        if (a.weight === 0) order.push(k);
        a.weight += w;
        if (!a.ids[it.id]) { a.ids[it.id] = 1; a.titles++; }
      }
    }
    lib.history().forEach(function (h) {
      if (h.ts <= since || (h.kind !== 'movie' && h.kind !== 'episode')) return;
      var it = catalog.get(h.kind === 'episode' ? h.seriesId : h.id);
      var rec = 1 / (1 + Math.max(0, now - h.ts) / (30 * 86400000));
      addItem(it, (substantial(lib, h.id) ? 2 : 1) * rec);
    });
    stampedIds(lib.data.favorites, since).concat(stampedIds(lib.data.watchlist, since)).forEach(function (id) { addItem(catalog.get(id), 1); });
    var idx = index(catalog), out = [];
    order.sort(function (a, b) { return acc[b].weight - acc[a].weight || (a < b ? -1 : 1); });
    for (var i = 0; i < order.length && out.length < (opts.limit || 8); i++) {
      var a = acc[order[i]], list = idx.genre[order[i]] || [], n = 0;
      // The browse filter matches the genre as written: count titles carrying exactly this spelling.
      for (var j = 0; j < list.length && n < 2; j++) if (CAT.genresOf(list[j]).indexOf(a.genre) >= 0 && (!opts.ok || opts.ok(list[j]))) n++;
      if (n >= 2) out.push({ genre: a.genre, kind: a.kind, weight: Math.round(a.weight * 100) / 100, titles: a.titles });
    }
    return out;
  }

  /*
   * Series being watched, newest activity first: [{series, ts, state: 'progress'|'done', next: episode|null,
   * resume, last: {id, season, episode}}]. state 'done' means the latest activity finished an episode.
   * next is the episode to watch (Library.seriesTarget) when the series' episode list is loaded, null
   * when it is not (Xtream loads episodes when the series page opens). Fully watched series are left out.
   * opts: {ok(item), limit (20)}.
   */
  function seriesActivity(catalog, lib, opts) {
    opts = opts || {};
    var act = Object.create(null), ids = [];
    function note(sid, ts, state, id, season, episode) {
      if (!sid || !ts) return;
      var a = act[sid];
      if (!a) { ids.push(sid); a = act[sid] = { ts: 0 }; }
      if (ts > a.ts) { a.ts = ts; a.state = state; a.last = { id: id, season: season || 0, episode: episode || 0 }; }
    }
    var p = lib.data.progress;
    for (var id in p) if (p.hasOwnProperty(id) && p[id].seriesId) note(p[id].seriesId, p[id].ts, 'progress', id, p[id].season, p[id].episode);
    lib.history().forEach(function (h) {
      if (h.kind === 'episode' && h.seriesId && lib.isWatched(h.id)) note(h.seriesId, lib.watchedAt(h.id), 'done', h.id, h.season, h.episode);
    });
    ids.sort(function (a, b) { return act[b].ts - act[a].ts; });
    var out = [];
    for (var i = 0; i < ids.length && out.length < (opts.limit || 20); i++) {
      var series = catalog.get(ids[i]), a = act[ids[i]];
      if (!series || series.kind !== 'series' || (opts.ok && !opts.ok(series))) continue;
      var eps = catalog.episodesOf(series), next = null, resume = false;
      if (eps.length) {
        var tg = lib.seriesTarget(eps);
        if (!tg || tg.restart) continue; // every episode watched
        next = tg.episode; resume = !!tg.resume;
        if (opts.ok && !opts.ok(next)) continue;
      }
      out.push({ series: series, ts: a.ts, state: a.state, next: next, resume: resume, last: a.last });
    }
    return out;
  }

  var api = { suggest: suggest, similar: similar, sameCollection: sameCollection, seeds: seeds, because: because, genres: genres,
    seriesActivity: seriesActivity, prepare: prepare, ready: ready, indexLate: indexLate, collectionsInfo: collectionsInfo, substantial: substantial, features: features, index: index, CAND_MAX: CAND_MAX, MIN_SCORE: MIN_SCORE };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.recommend = api; }
})(this);
