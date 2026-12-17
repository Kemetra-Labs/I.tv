/*
 * Content identity (lane G1). Saved data (favorites, My List, progress, watched, history, collections, own channel
 * numbers) is keyed by catalog item ids. Xtream ids are the provider's own stream / series ids; M3U ids are a hash of
 * the normalized title (and the tvg-id). When a provider renumbers or renames, an id disappears and the saved entry
 * silently stops showing. This module keeps a small per-profile sidecar ("ident": id -> what the item was, from
 * provider metadata only) and, after a COMPLETE network refresh, moves a saved entry to the new id only when the
 * evidence is exact and unique. Pure logic, ES5, no network, no storage (the Library owns storage).
 *
 * What a record holds (never a title, a URL or a login): kind, source id, the title key (normalized base + year, the
 * same evidence quality-version grouping uses), the provider TMDB id, quality and language tags, a live channel's
 * tvg-id, an episode's series id with season and episode number.
 *
 * Rules, all of them refusals first:
 *  - never when the saved id still exists in the catalog (nothing to repair), unless the provider reused that id for a
 *    title with a different TMDB id (then the entry leaves, if its own title can be found uniquely);
 *  - never from a source / kind that did not answer whole this refresh (failed, unsupported, degraded, carried, cache);
 *  - never by title alone: a movie or series needs the same provider TMDB id, or the same base title AND year (both
 *    present), and the same kind, quality and language tags; a live channel the same tvg-id and quality;
 *  - the saved source still listed: only inside that source; the saved source gone (removed and added again): across the
 *    sources that answered whole, and then only if exactly one title matches;
 *  - two or more matches stay unresolved (nothing moves), a different TMDB id is a different title, a remake has another
 *    year, a candidate the profile may not see (hidden, adult, Kids rules) is never a target;
 *  - nothing is ever deleted: an entry that cannot be matched stays exactly as saved.
 * Episodes: a series' episode entry moves to the episode of the freshly loaded list with the same season and episode
 * number only when that pair is unique in the list and the target has no saved state of its own.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var T = isNode ? require('./titles.js') : root.ITV.titles;
  var CAT = isNode ? require('./catalog.js') : root.ITV.catalog;

  var IDENT_MAX = 1500, KEY_MAX = 120;
  var KIND_CH = { live: 'l', movie: 'm', series: 's', episode: 'e' };
  var CH_KIND = { l: 'live', m: 'movie', s: 'series', e: 'episode' };
  var SET_KEYS = ['favorites', 'watchlist', 'watched'];

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function plain(v) { return !!v && typeof v === 'object' && Object.prototype.toString.call(v) !== '[object Array]'; }
  function isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function keysOf(o) { var out = []; for (var k in o) if (own(o, k)) out.push(k); return out; }
  function posInt(v) { return typeof v === 'number' && isFinite(v) && v > 0 && Math.floor(v) === v ? v : 0; }
  function sstr(v, max) { return typeof v === 'string' ? v.slice(0, max || KEY_MAX) : ''; }

  function qualityOf(it) {
    if (it.kind === 'live') return T.parse(it.title).quality || 0;
    return CAT.titleKey(it).q;
  }

  // The evidence of one item, or null when there is nothing to verify a later match against.
  function fingerprint(it, now) {
    if (!it || typeof it.id !== 'string' || !own(KIND_CH, it.kind)) return null;
    var f = { k: KIND_CH[it.kind], s: sstr(it.sourceId, 40), t: now || Date.now() };
    if (it.kind === 'movie' || it.kind === 'series') {
      var tk = CAT.titleKey(it);
      if (tk.title) f.tk = tk.title.slice(0, KEY_MAX);
      if (tk.tmdb) f.m = tk.tmdb.slice(0, 12);
      if (tk.q) f.q = tk.q;
      if (tk.lang) f.l = tk.lang.slice(0, 40);
    } else if (it.kind === 'live') {
      var e = String(it.epgId || '').trim().toLowerCase();
      if (e) { f.e = e.slice(0, KEY_MAX); var q = qualityOf(it); if (q) f.q = q; }
    } else {
      if (typeof it.seriesId === 'string' && it.seriesId) f.r = it.seriesId.slice(0, 200);
      if (posInt(it.season)) f.se = it.season;
      if (posInt(it.episode)) f.ep = it.episode;
    }
    if (!(f.tk || f.m || f.e || (f.r && f.se && f.ep))) return null;
    return f;
  }
  function same(a, b) {
    return a.k === b.k && a.s === b.s && a.tk === b.tk && a.m === b.m && a.q === b.q && a.l === b.l && a.e === b.e && a.r === b.r && a.se === b.se && a.ep === b.ep;
  }

  // A saved sidecar is checked on load: anything malformed is dropped, the size is bounded.
  function cleanOne(f) {
    if (!plain(f) || !own(CH_KIND, f.k)) return null;
    var o = { k: f.k, s: sstr(f.s, 40), t: +f.t || 0 };
    if (sstr(f.tk)) o.tk = sstr(f.tk);
    if (sstr(f.m, 12)) o.m = sstr(f.m, 12);
    if (posInt(f.q)) o.q = f.q;
    if (sstr(f.l, 40)) o.l = sstr(f.l, 40);
    if (sstr(f.e)) o.e = sstr(f.e);
    if (sstr(f.r, 200)) o.r = sstr(f.r, 200);
    if (posInt(f.se)) o.se = f.se;
    if (posInt(f.ep)) o.ep = f.ep;
    return o.tk || o.m || o.e || (o.r && o.se && o.ep) ? o : null;
  }
  function clean(v) {
    var out = {};
    if (!plain(v)) return out;
    var ids = keysOf(v), list = [];
    for (var i = 0; i < ids.length; i++) {
      if (ids[i].length > 200) continue;
      var o = cleanOne(v[ids[i]]);
      if (o) list.push([ids[i], o]);
    }
    list.sort(function (a, b) { return b[1].t - a[1].t; });
    for (var j = 0; j < list.length && j < IDENT_MAX; j++) out[list[j][0]] = list[j][1];
    return out;
  }

  // Keeps the newest IDENT_MAX records (oldest first out; explicit comparator).
  function prune(map, keep) {
    var ids = keysOf(map);
    if (ids.length <= IDENT_MAX) return;
    ids.sort(function (a, b) { return map[a].t - map[b].t; });
    for (var i = 0; i < ids.length - IDENT_MAX; i++) if (ids[i] !== keep) delete map[ids[i]];
  }
  // Remember (or, with refresh, update) what an item is. true when the sidecar changed. noPrune: the caller prunes once.
  function note(map, it, now, refresh, noPrune) {
    if (!it || typeof it.id !== 'string' || it.id.length > 200) return false;
    if (own(map, it.id) && !refresh) return false;
    var f = fingerprint(it, now);
    if (!f) return false;
    if (own(map, it.id)) {
      var o = map[it.id];
      if (same(o, f)) return false;
      // The id now points at another title (another kind or TMDB id): keep what the viewer saved it as.
      if (o.k !== f.k || (o.m && f.m && o.m !== f.m)) return false;
      f.t = o.t || f.t;
    }
    map[it.id] = f;
    if (!noPrune) prune(map, it.id);
    return true;
  }

  /* ---------- matching ---------- */

  // Every id a profile's saved data refers to.
  function referenced(d) {
    var r = {}, i, k;
    SET_KEYS.forEach(function (key) { for (k in d[key]) if (own(d[key], k)) r[k] = 1; });
    for (k in d.progress) if (own(d.progress, k)) r[k] = 1;
    for (i = 0; i < d.history.length; i++) if (d.history[i] && typeof d.history[i].id === 'string') r[d.history[i].id] = 1;
    for (i = 0; i < d.recentLive.length; i++) r[d.recentLive[i]] = 1;
    ['collections', 'chgroups'].forEach(function (key) {
      d[key].forEach(function (c) { for (var j = 0; j < c.ids.length; j++) r[c.ids[j]] = 1; });
    });
    for (k in d.chnum) if (own(d.chnum, k)) r[k] = 1;
    return r;
  }

  /*
   * plan(d, cat, opts) -> {moves: {oldId: newId}, stats: {orphans, moved, ambiguous, stale, blocked, nomatch}}.
   * d: a Library's data. cat: the catalog just built from whole answers. opts:
   *   fresh(sourceId, kind) -> true when that source answered that kind whole this refresh (required: no answer, no move),
   *   present(sourceId)     -> whether the source is still in the app (default: it has items in the catalog),
   *   allowed(item)         -> whether this profile may see the target (hidden / adult / Kids rules).
   */
  function plan(d, cat, opts) {
    opts = opts || {};
    var res = { moves: {}, stats: { orphans: 0, moved: 0, ambiguous: 0, stale: 0, blocked: 0, nomatch: 0 } };
    var fresh = opts.fresh || function () { return false; }, allowed = opts.allowed || function () { return true; };
    var ident = d.ident, ids = keysOf(ident), orphans = [], refs = null, i, id, f;
    for (i = 0; i < ids.length; i++) {
      id = ids[i]; f = ident[id];
      if (f.k === 'e') continue;
      var cur = cat.byId[id];
      // Still listed: nothing to repair, unless the provider reused the id for another title (a different TMDB id).
      if (cur && !(f.m && cur.tmdb && String(cur.tmdb) !== f.m)) continue;
      if (!refs) refs = referenced(d);
      if (refs[id]) orphans.push(id);
    }
    res.stats.orphans = orphans.length;
    if (!orphans.length) return res;
    var present = opts.present;
    if (!present) {
      var seen = {};
      for (i = 0; i < cat.items.length; i++) seen[cat.items[i].sourceId] = 1;
      present = function (sid) { return own(seen, sid); };
    }
    // What the orphans ask for, then one pass over the catalog collecting only matching candidates.
    var wantM = {}, wantT = {}, wantE = {}, any = false;
    for (i = 0; i < orphans.length; i++) {
      f = ident[orphans[i]]; var kind = CH_KIND[f.k];
      if (f.m) { wantM[kind + '|' + f.m] = []; any = true; }
      if (f.tk) { wantT[kind + '|' + f.tk] = []; any = true; }
      if (f.e) { wantE[kind + '|' + f.e] = []; any = true; }
    }
    if (any) {
      for (i = 0; i < cat.items.length; i++) {
        var it = cat.items[i], key;
        if (it.kind === 'live') {
          if (!it.epgId) continue;
          key = 'live|' + String(it.epgId).trim().toLowerCase();
          if (own(wantE, key)) wantE[key].push(it);
        } else if (it.kind === 'movie' || it.kind === 'series') {
          var tk = CAT.titleKey(it);
          if (tk.tmdb && own(wantM, (key = it.kind + '|' + tk.tmdb))) wantM[key].push(it);
          if (tk.title && own(wantT, (key = it.kind + '|' + tk.title))) wantT[key].push(it);
        }
      }
    }
    for (i = 0; i < orphans.length; i++) {
      id = orphans[i]; f = ident[id];
      var k = CH_KIND[f.k], inSource = present(f.s);
      if (inSource && !fresh(f.s, k)) { res.stats.stale++; continue; }
      var inScope = function (c) { return inSource ? c.sourceId === f.s : fresh(c.sourceId, k); };
      var cands = f.m && own(wantM, k + '|' + f.m) ? wantM[k + '|' + f.m].filter(inScope) : [];
      if (!cands.length && f.tk) {
        // By title key: a candidate carrying a different TMDB id is another title.
        cands = wantT[k + '|' + f.tk].filter(inScope).filter(function (c) { return !(f.m && c.tmdb && String(c.tmdb) !== f.m); });
      }
      if (!cands.length && f.e) cands = wantE[k + '|' + f.e].filter(inScope);
      if (!cands.length) { res.stats.nomatch++; continue; }
      // Same quality and language tags (a vanished HD copy never moves to the SD copy that is still listed).
      var fq = f.q || 0, fl = f.l || '';
      cands = cands.filter(function (c) { return qualityOf(c) === fq && (k === 'live' || (CAT.titleKey(c).lang === fl)); });
      if (!cands.length) { res.stats.nomatch++; continue; }
      if (cands.length > 1) { res.stats.ambiguous++; continue; }
      if (!allowed(cands[0])) { res.stats.blocked++; continue; }
      res.moves[id] = cands[0].id; res.stats.moved++;
    }
    return res;
  }

  // Episodes of a freshly loaded series: saved episode entries whose id is not in the list move to the episode with the
  // same season and episode number, when that pair is unique in the list and the target has nothing saved of its own.
  function planEpisodes(d, series, episodes) {
    var res = { moves: {}, stats: { orphans: 0, moved: 0, ambiguous: 0, nomatch: 0 } };
    if (!series || !isArr(episodes) || !episodes.length) return res;
    var inList = {}, bySE = {}, i, id;
    for (i = 0; i < episodes.length; i++) {
      var ep = episodes[i];
      if (!ep || typeof ep.id !== 'string') continue;
      inList[ep.id] = 1;
      if (posInt(ep.season) && posInt(ep.episode)) { var sk = ep.season + 'x' + ep.episode; (bySE[sk] || (bySE[sk] = [])).push(ep.id); }
    }
    var ev = {}; // old id -> [season, episode] from the entries; conflicting evidence drops the id
    function see(eid, s, e) {
      if (typeof eid !== 'string' || inList[eid] || !posInt(s) || !posInt(e)) return;
      if (own(ev, eid) && (ev[eid] === null || ev[eid][0] !== s || ev[eid][1] !== e)) { ev[eid] = null; return; }
      if (!own(ev, eid)) ev[eid] = [s, e];
    }
    for (id in d.progress) if (own(d.progress, id)) { var p = d.progress[id]; if (p && p.kind === 'episode' && p.seriesId === series.id) see(id, p.season, p.episode); }
    for (i = 0; i < d.history.length; i++) { var h = d.history[i]; if (h && h.kind === 'episode' && h.seriesId === series.id) see(h.id, h.season, h.episode); }
    for (id in d.ident) if (own(d.ident, id)) { var f = d.ident[id]; if (f.k === 'e' && f.r === series.id) see(id, f.se, f.ep); }
    var olds = keysOf(ev);
    function hasState(eid) {
      return own(d.progress, eid) || own(d.watched, eid) || own(d.favorites, eid) || own(d.watchlist, eid);
    }
    for (i = 0; i < olds.length; i++) {
      id = olds[i];
      if (!hasState(id) && !own(d.ident, id)) continue; // a history line alone is not worth a move
      res.stats.orphans++;
      if (ev[id] === null) { res.stats.ambiguous++; continue; }
      var t = bySE[ev[id][0] + 'x' + ev[id][1]];
      if (!t) { res.stats.nomatch++; continue; }
      if (t.length > 1) { res.stats.ambiguous++; continue; }
      if (hasState(t[0])) { res.stats.nomatch++; continue; }
      res.moves[id] = t[0]; res.stats.moved++;
    }
    return res;
  }

  /* ---------- applying ---------- */

  function renameSet(set, moves) {
    var n = 0;
    for (var old in moves) if (own(moves, old) && own(set, old)) {
      var to = moves[old];
      if (!own(set, to) || set[old] > set[to]) set[to] = set[old]; // the newer time stays
      delete set[old]; n++;
    }
    return n;
  }
  function renameList(list, moves) {
    var out = [], seen = {}, n = 0;
    for (var i = 0; i < list.length; i++) {
      var id = own(moves, list[i]) ? moves[list[i]] : list[i];
      if (id !== list[i]) n++;
      if (!own(seen, id)) { seen[id] = 1; out.push(id); }
    }
    return { list: out, n: n };
  }

  // Moves entries to their new ids in every part of the profile's data. Returns the data keys that changed.
  function apply(d, moves) {
    var changed = [], any = false, k;
    for (k in moves) if (own(moves, k)) { any = true; break; }
    if (!any) return changed;
    SET_KEYS.forEach(function (key) { if (renameSet(d[key], moves)) changed.push(key); });
    var prog = false;
    for (var id in moves) if (own(moves, id) && own(d.progress, id)) {
      var e = d.progress[id], to = moves[id];
      if (!own(d.progress, to) || d.progress[to].ts < e.ts) d.progress[to] = e;
      delete d.progress[id]; prog = true;
    }
    for (var pid in d.progress) if (own(d.progress, pid)) { var pe = d.progress[pid]; if (pe && own(moves, pe.seriesId)) { pe.seriesId = moves[pe.seriesId]; prog = true; } }
    if (prog) changed.push('progress');
    var hist = false;
    d.history.forEach(function (h) {
      if (!h) return;
      if (own(moves, h.id)) { h.id = moves[h.id]; hist = true; }
      if (h.seriesId && own(moves, h.seriesId)) { h.seriesId = moves[h.seriesId]; hist = true; }
    });
    if (hist) {
      var byId = {}, uniq = [];
      d.history.forEach(function (h) { var cur = byId[h.id]; if (cur === undefined) { byId[h.id] = uniq.length; uniq.push(h); } else if (h.ts > uniq[cur].ts) uniq[cur] = h; });
      d.history = uniq; changed.push('history');
    }
    var rl = renameList(d.recentLive, moves);
    if (rl.n) { d.recentLive = rl.list; changed.push('recentLive'); }
    ['collections', 'chgroups'].forEach(function (key) {
      var any2 = false;
      d[key].forEach(function (c) { var r = renameList(c.ids, moves); if (r.n) { c.ids = r.list; any2 = true; } });
      if (any2) changed.push(key);
    });
    var num = false;
    for (var nid in moves) if (own(moves, nid) && own(d.chnum, nid)) { if (!own(d.chnum, moves[nid])) d.chnum[moves[nid]] = d.chnum[nid]; delete d.chnum[nid]; num = true; }
    if (num) changed.push('chnum');
    var ver = false;
    for (var g in d.versions) if (own(d.versions, g) && own(moves, d.versions[g])) { d.versions[g] = moves[d.versions[g]]; ver = true; }
    if (ver) changed.push('versions');
    var idc = false;
    for (var oid in moves) if (own(moves, oid) && own(d.ident, oid)) { delete d.ident[oid]; idc = true; } // re-noted from the new item
    if (idc) changed.push('ident');
    return changed;
  }

  /*
   * reconcile(d, cat, opts, now) -> {changed: [data keys], stats, backfilled}. One call after a whole network refresh:
   * records evidence for saved ids the catalog still has (old saved data has none: the NEXT id change is then
   * recoverable), moves what plan() proves, and re-links the episodes of series whose episode lists are already in
   * the catalog (M3U series; Xtream series do it when opened, see planEpisodes).
   */
  function reconcile(d, cat, opts, now) {
    var out = { changed: [], stats: null, backfilled: 0, episodes: 0 }, i, id, it;
    var saved = {};
    SET_KEYS.forEach(function (key) { for (var k in d[key]) if (own(d[key], k)) saved[k] = Math.max(saved[k] || 0, +d[key][k] || 0); });
    for (id in d.progress) if (own(d.progress, id)) saved[id] = Math.max(saved[id] || 0, +d.progress[id].ts || 0);
    var sids = keysOf(saved), idChanged = false;
    for (i = 0; i < sids.length; i++) {
      it = cat.byId[sids[i]];
      if (it && note(d.ident, it, saved[sids[i]] || now, true, true)) { out.backfilled++; idChanged = true; }
    }
    prune(d.ident);
    var p = plan(d, cat, opts);
    out.stats = p.stats;
    var ch = apply(d, p.moves);
    // The new ids carry the evidence from now on (the old records were dropped by apply).
    for (id in p.moves) if (own(p.moves, id) && cat.byId[p.moves[id]] && note(d.ident, cat.byId[p.moves[id]], now, true, true)) idChanged = true;
    // Episodes of series that carry their lists now.
    var orphanSeries = {};
    for (id in d.progress) if (own(d.progress, id)) { var pe = d.progress[id]; if (pe && pe.kind === 'episode' && pe.seriesId && !cat.byId[id]) orphanSeries[pe.seriesId] = 1; }
    for (var sid in orphanSeries) if (own(orphanSeries, sid)) {
      var sr = cat.byId[sid];
      if (!sr || sr.kind !== 'series' || !sr.seasons || !(opts && opts.fresh && opts.fresh(sr.sourceId, 'series'))) continue;
      var pe2 = planEpisodes(d, sr, cat.episodesOf(sr));
      out.episodes += pe2.stats.moved;
      ch = ch.concat(apply(d, pe2.moves));
    }
    if (idChanged && ch.indexOf('ident') < 0) ch.push('ident');
    var seenKey = {};
    out.changed = ch.filter(function (k) { if (seenKey[k]) return false; seenKey[k] = 1; return true; });
    return out;
  }

  var api = {
    fingerprint: fingerprint, clean: clean, note: note, prune: prune, plan: plan, planEpisodes: planEpisodes, apply: apply, reconcile: reconcile,
    IDENT_MAX: IDENT_MAX
  };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.identity = api; }
})(this);
