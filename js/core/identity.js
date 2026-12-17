/*
 * Content identity (lane G1). Saved data (favorites, My List, progress, watched, history, collections, own channel
 * numbers) is keyed by catalog item ids. Xtream ids are the provider's own stream / series ids; M3U ids are a hash of
 * the normalized title (and the tvg-id). When a provider renumbers or renames, an id disappears and the saved entry
 * silently stops showing. This module keeps a small per-profile sidecar ("ident": id -> what the item was, from
 * provider metadata only) and, after a COMPLETE network refresh, moves a saved entry to the new id only when the
 * evidence is exact and unique. Pure logic, ES5, no network, no storage (the Library owns storage).
 *
 * What a record holds (never a URL or a login): kind, source id, the title key (the normalized base title + year, the
 * same evidence quality-version grouping uses: it IS the title text, kept on this TV only, cleared with the watch
 * history), the provider TMDB id, quality and language tags, a live channel's tvg-id and normalized name, an episode's
 * series id with season and episode number, the time the record was last seen consistent with the catalog (u) and the
 * catalog signature at which it was last found unmatched (x).
 *
 * Rules, all of them refusals first:
 *  - never when the saved id still exists in the catalog (nothing to repair). A different TMDB id on the same normalized
 *    title is a corrected TMDB id (the record is refreshed, nothing moves). A different TMDB id on a different title is
 *    an id reuse: the entry leaves only if its own title can be found uniquely AND nothing saved for that id is newer
 *    than the record's last-seen time (newer state belongs to the new occupant);
 *  - never from a source / kind that did not answer whole this refresh (failed, unsupported, degraded, carried, cache);
 *  - never by title alone: a movie or series needs the same provider TMDB id, or the same base title AND year (both
 *    present), and the same kind, quality and language tags; a live channel the same tvg-id, quality AND normalized name;
 *  - the saved source still listed: only inside that source; the saved source gone (removed and added again): across the
 *    sources that answered whole, and then only if exactly one title matches;
 *  - two or more matches stay unresolved (nothing moves), a different TMDB id is a different title, a remake has another
 *    year, a candidate the profile may not see (hidden, adult, Kids rules) is never a target;
 *  - a target that already has progress, a watched mark or an own channel number is never overwritten (favorite / My List
 *    / collections are unioned); two orphans that map to one target both stay; a target that is itself an orphan is not used;
 *  - nothing is ever deleted: an entry that cannot be matched stays exactly as saved. apply() computes every new value
 *    first and commits only at the end, so a failure leaves the profile's data exactly as it was.
 * Episodes: a series' episode entry moves to the episode of the freshly loaded list with the same season and episode
 * number only when that pair is unique in the list and the target has no saved state of its own.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var T = isNode ? require('./titles.js') : root.ITV.titles;
  var CAT = isNode ? require('./catalog.js') : root.ITV.catalog;
  var U = isNode ? require('./util.js') : root.ITV.util;

  var IDENT_MAX = 1500, KEY_MAX = 120, SEEN_STEP = 12 * 3600 * 1000;
  var KIND_CH = { live: 'l', movie: 'm', series: 's', episode: 'e' };
  var CH_KIND = { l: 'live', m: 'movie', s: 'series', e: 'episode' };
  var SET_KEYS = ['favorites', 'watchlist', 'watched'];

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function plain(v) { return !!v && typeof v === 'object' && Object.prototype.toString.call(v) !== '[object Array]'; }
  function isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function keysOf(o) { var out = []; for (var k in o) if (own(o, k)) out.push(k); return out; }
  function posInt(v) { return typeof v === 'number' && isFinite(v) && v > 0 && Math.floor(v) === v ? v : 0; }
  function sstr(v, max) { return typeof v === 'string' ? v.slice(0, max || KEY_MAX) : ''; }

  function copyMap(o) { var out = {}; for (var k in o) if (own(o, k)) out[k] = o[k]; return out; }
  function mix(h, str) {
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
    return h;
  }
  // The normalized name of a live channel (tags, quality and year stripped): "BBC One HD" and "bbc one" agree.
  function liveName(it) { return U.normalize(T.parse(it.title).base || it.title).slice(0, KEY_MAX); }

  function qualityOf(it) {
    if (it.kind === 'live') return T.parse(it.title).quality || 0;
    return CAT.titleKey(it).q;
  }

  // The evidence of one item, or null when there is nothing to verify a later match against.
  function fingerprint(it, now, seenAt) {
    if (!it || typeof it.id !== 'string' || !own(KIND_CH, it.kind)) return null;
    var f = { k: KIND_CH[it.kind], s: sstr(it.sourceId, 40), t: now || Date.now() };
    f.u = seenAt || f.t;
    if (it.kind === 'movie' || it.kind === 'series') {
      var tk = CAT.titleKey(it);
      if (tk.title) f.tk = tk.title.slice(0, KEY_MAX);
      if (tk.tmdb) f.m = tk.tmdb.slice(0, 12);
      if (tk.q) f.q = tk.q;
      if (tk.lang) f.l = tk.lang.slice(0, 40);
    } else if (it.kind === 'live') {
      var e = String(it.epgId || '').trim().toLowerCase();
      // A tvg-id alone is too weak (providers reuse and mistype them): the normalized name is part of the evidence.
      var n = e ? liveName(it) : '';
      if (e && n) { f.e = e.slice(0, KEY_MAX); f.n = n; var q = qualityOf(it); if (q) f.q = q; }
    } else {
      if (typeof it.seriesId === 'string' && it.seriesId) f.r = it.seriesId.slice(0, 200);
      if (posInt(it.season)) f.se = it.season;
      if (posInt(it.episode)) f.ep = it.episode;
    }
    if (!(f.tk || f.m || f.e || (f.r && f.se && f.ep))) return null;
    return f;
  }
  function same(a, b) {
    return a.k === b.k && a.s === b.s && a.tk === b.tk && a.m === b.m && a.q === b.q && a.l === b.l && a.e === b.e && a.n === b.n && a.r === b.r && a.se === b.se && a.ep === b.ep;
  }

  // A saved sidecar is checked on load: anything malformed is dropped, the size is bounded.
  function cleanOne(f) {
    if (!plain(f) || !own(CH_KIND, f.k)) return null;
    var o = { k: f.k, s: sstr(f.s, 40), t: +f.t || 0 };
    if (+f.u > 0) o.u = +f.u;
    if (sstr(f.x, 60)) o.x = sstr(f.x, 60);
    if (sstr(f.tk)) o.tk = sstr(f.tk);
    if (sstr(f.m, 12)) o.m = sstr(f.m, 12);
    if (posInt(f.q)) o.q = f.q;
    if (sstr(f.l, 40)) o.l = sstr(f.l, 40);
    if (sstr(f.e)) o.e = sstr(f.e);
    if (sstr(f.n)) o.n = sstr(f.n);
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
  // seenAt (the reconcile pass): the item is in the whole catalog right now, so a record that still agrees with it is
  // marked "last seen consistent" at that time (written at most every SEEN_STEP).
  function note(map, it, now, refresh, noPrune, seenAt) {
    if (!it || typeof it.id !== 'string' || it.id.length > 200) return false;
    if (own(map, it.id) && !refresh) return false;
    var f = fingerprint(it, now, seenAt);
    if (!f) return false;
    if (own(map, it.id)) {
      var o = map[it.id];
      if (same(o, f)) {
        if (seenAt && seenAt - (o.u || o.t || 0) > SEEN_STEP) { o.u = seenAt; return true; }
        return false;
      }
      if (o.k !== f.k) return false;
      // The id now points at a title with another TMDB id: another title (keep what the viewer saved it as), unless it
      // is the same normalized title, i.e. the provider corrected the TMDB id: then the record is refreshed.
      if (o.m && f.m && o.m !== f.m && !(o.tk && o.tk === f.tk)) return false;
      f.t = o.t || f.t;
      if (o.u && !seenAt) f.u = o.u;
    }
    map[it.id] = f;
    if (!noPrune) prune(map, it.id);
    return true;
  }

  /* ---------- matching ---------- */

  // Every id a profile's saved data refers to (what can be repaired).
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
  // The ids a sidecar record is still worth keeping for: everything saved, plus the series of saved episodes.
  function kept(d) {
    var r = referenced(d), k, i;
    for (k in d.progress) if (own(d.progress, k) && d.progress[k] && typeof d.progress[k].seriesId === 'string') r[d.progress[k].seriesId] = 1;
    for (i = 0; i < d.history.length; i++) if (d.history[i] && typeof d.history[i].seriesId === 'string') r[d.history[i].seriesId] = 1;
    return r;
  }
  // Records for ids nothing is saved for any more are dropped (nothing to repair, and less title text kept).
  function dropUnsaved(d) {
    var keep = kept(d), n = 0;
    for (var id in d.ident) if (own(d.ident, id) && !own(keep, id)) { delete d.ident[id]; n++; }
    return n;
  }

  // The newest time of anything saved for one id, or 0 when nothing carries a time. Used for a reused id: state newer
  // than the record was last seen consistent belongs to the title that took the id over.
  function newestSaved(d, id) {
    var t = 0, h, i;
    SET_KEYS.forEach(function (key) { if (own(d[key], id)) t = Math.max(t, +d[key][id] || 0); });
    if (own(d.progress, id) && d.progress[id]) t = Math.max(t, +d.progress[id].ts || 0);
    for (i = 0; i < d.history.length; i++) { h = d.history[i]; if (h && h.id === id) t = Math.max(t, +h.ts || 0); }
    ['collections', 'chgroups'].forEach(function (key) {
      d[key].forEach(function (c) { if (c.ids.indexOf(id) >= 0) t = Math.max(t, +c.ts || 0); });
    });
    return t;
  }
  // State a move must never overwrite: a resume position, a watched mark, an own channel number.
  function hasOwnState(d, id) { return own(d.progress, id) || own(d.watched, id) || own(d.chnum, id); }

  // One signature of the catalog (ids, titles, TMDB ids, guide ids) and of which sources / kinds answered whole.
  function catSig(cat, fresh) {
    var h = 0x811c9dc5, items = cat.items, srcs = {}, i, it;
    for (i = 0; i < items.length; i++) {
      it = items[i];
      h = mix(h, it.id); h = mix(h, '\u0001'); h = mix(h, String(it.title || '')); h = mix(h, '\u0001');
      if (it.tmdb) h = mix(h, String(it.tmdb));
      if (it.epgId) h = mix(h, String(it.epgId));
      if (it._y || it.year) h = mix(h, String(it._y || it.year));
      srcs[it.sourceId] = 1;
    }
    var ks = keysOf(srcs), scope = '';
    ks.sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; });
    for (i = 0; i < ks.length; i++) scope += ks[i] + (fresh(ks[i], 'live') ? 'l' : '-') + (fresh(ks[i], 'movie') ? 'm' : '-') + (fresh(ks[i], 'series') ? 's' : '-') + ';';
    return h.toString(16) + '.' + items.length + '.' + U.hash(scope);
  }

  /*
   * plan(d, cat, opts) -> {moves: {oldId: newId}, unmatched: [ids], sig, stats}. stats: orphans, moved, ambiguous, stale,
   * blocked, nomatch, reused (id reuse with newer state: left alone), occupied (target has own state: left alone),
   * skipped (already unmatched for this very catalog: not scanned again).
   * d: a Library's data. cat: the catalog just built from whole answers. opts:
   *   fresh(sourceId, kind) -> true when that source answered that kind whole this refresh (required: no answer, no move),
   *   present(sourceId)     -> whether the source is still in the app (default: it has items in the catalog),
   *   allowed(item)         -> whether this profile may see the target (hidden / adult / Kids rules).
   */
  function plan(d, cat, opts) {
    opts = opts || {};
    var res = { moves: {}, unmatched: [], sig: '', stats: { orphans: 0, moved: 0, ambiguous: 0, stale: 0, blocked: 0, nomatch: 0, reused: 0, occupied: 0, skipped: 0 } };
    var fresh = opts.fresh || function () { return false; }, allowed = opts.allowed || function () { return true; };
    var ident = d.ident, ids = keysOf(ident), orphans = [], refs = null, i, id, f;
    for (i = 0; i < ids.length; i++) {
      id = ids[i]; f = ident[id];
      if (f.k === 'e') continue;
      var cur = own(cat.byId, id) ? cat.byId[id] : null, reuse = false;
      if (cur && f.m && cur.tmdb && String(cur.tmdb) !== f.m) {
        // Same normalized title with another TMDB id: the provider corrected it (the record is refreshed), not a reuse.
        if (f.tk && f.tk === CAT.titleKey(cur).title) continue;
        if (!f.tk) continue; // a yearless record cannot tell a corrected TMDB id from a reused id: never move
        reuse = true;
      }
      if (cur && !reuse) continue;
      if (!refs) refs = referenced(d);
      if (!own(refs, id)) continue;
      // A reused id: what was saved after the record was last seen consistent may be the new occupant's. Unsure: stay.
      if (reuse) {
        var newest = newestSaved(d, id);
        if (!newest || newest > (f.u || f.t || 0)) { res.stats.reused++; continue; }
      }
      orphans.push(id);
    }
    res.stats.orphans = orphans.length;
    if (!orphans.length) return res;
    var present = opts.present;
    if (!present) {
      var seen = {};
      for (i = 0; i < cat.items.length; i++) seen[cat.items[i].sourceId] = 1;
      present = function (sid) { return own(seen, sid); };
    }
    // An orphan already unmatched for this very catalog (and answer state) is not searched for again.
    var sig = catSig(cat, fresh), todo = [];
    res.sig = sig;
    for (i = 0; i < orphans.length; i++) {
      f = ident[orphans[i]];
      if (f.x && f.x === sig + (present(f.s) ? 'p' : 'n')) { res.stats.skipped++; res.stats.nomatch++; } else todo.push(orphans[i]);
    }
    if (!todo.length) return res;
    // What the orphans ask for, then one pass over the catalog collecting only matching candidates.
    var wantM = {}, wantT = {}, wantE = {}, any = false;
    for (i = 0; i < todo.length; i++) {
      f = ident[todo[i]]; var kind = CH_KIND[f.k];
      if (f.m) { wantM[kind + '|' + f.m] = []; any = true; }
      if (f.tk) { wantT[kind + '|' + f.tk] = []; any = true; }
      if (f.e && f.n) { wantE[kind + '|' + f.e] = []; any = true; }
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
    var claims = {}, orphanSet = {};
    for (i = 0; i < orphans.length; i++) orphanSet[orphans[i]] = 1;
    function notSelf(c) { return c.id !== id; }
    for (i = 0; i < todo.length; i++) {
      id = todo[i]; f = ident[id];
      var k = CH_KIND[f.k], inSource = present(f.s), mark = sig + (inSource ? 'p' : 'n');
      if (inSource && !fresh(f.s, k)) { res.stats.stale++; continue; }
      var inScope = function (c) { return inSource ? c.sourceId === f.s : fresh(c.sourceId, k); };
      var cands = f.m && own(wantM, k + '|' + f.m) ? wantM[k + '|' + f.m].filter(inScope).filter(notSelf) : [];
      if (!cands.length && f.tk) {
        // By title key: a candidate carrying a different TMDB id is another title.
        cands = wantT[k + '|' + f.tk].filter(inScope).filter(notSelf).filter(function (c) { return !(f.m && c.tmdb && String(c.tmdb) !== f.m); });
      }
      if (!cands.length && f.e && f.n) {
        // A live channel: the same tvg-id AND the same normalized name (a tvg-id alone is too weak).
        cands = wantE[k + '|' + f.e].filter(inScope).filter(notSelf).filter(function (c) { return liveName(c) === f.n; });
      }
      if (!cands.length) { res.stats.nomatch++; res.unmatched.push([id, mark]); continue; }
      // Same quality and language tags (a vanished HD copy never moves to the SD copy that is still listed).
      var fq = f.q || 0, fl = f.l || '';
      cands = cands.filter(function (c) { return qualityOf(c) === fq && (k === 'live' || (CAT.titleKey(c).lang === fl)); });
      if (!cands.length) { res.stats.nomatch++; res.unmatched.push([id, mark]); continue; }
      if (cands.length > 1) { res.stats.ambiguous++; res.unmatched.push([id, mark]); continue; }
      if (!allowed(cands[0])) { res.stats.blocked++; continue; }
      var to = cands[0].id;
      // Never onto a title that is itself being repaired, nor onto one with a resume point, watched mark or number of its own.
      if (own(orphanSet, to) || hasOwnState(d, to)) { res.stats.occupied++; continue; }
      (own(claims, to) ? claims[to] : (claims[to] = [])).push(id);
    }
    // Two orphans asking for one target: neither moves (unresolved).
    for (var to2 in claims) if (own(claims, to2)) {
      if (claims[to2].length > 1) { res.stats.ambiguous += claims[to2].length; continue; }
      res.moves[claims[to2][0]] = to2; res.stats.moved++;
    }
    return res;
  }

  // Episodes of a freshly loaded series: saved episode entries whose id is not in the list move to the episode with the
  // same season and episode number, when that pair is unique in the list and the target has nothing saved of its own.
  // Two entries that map to one episode: neither moves.
  function planEpisodes(d, series, episodes) {
    var res = { moves: {}, stats: { orphans: 0, moved: 0, ambiguous: 0, nomatch: 0 } };
    if (!series || !isArr(episodes) || !episodes.length) return res;
    var inList = Object.create(null), bySE = Object.create(null), i, id;
    for (i = 0; i < episodes.length; i++) {
      var ep = episodes[i];
      if (!ep || typeof ep.id !== 'string') continue;
      inList[ep.id] = 1;
      if (posInt(ep.season) && posInt(ep.episode)) { var sk = ep.season + 'x' + ep.episode; (bySE[sk] || (bySE[sk] = [])).push(ep.id); }
    }
    var ev = Object.create(null); // old id -> [season, episode] from the entries; conflicting evidence drops the id
    function see(eid, s, e) {
      if (typeof eid !== 'string' || inList[eid] || !posInt(s) || !posInt(e)) return;
      if (eid in ev && (ev[eid] === null || ev[eid][0] !== s || ev[eid][1] !== e)) { ev[eid] = null; return; }
      if (!(eid in ev)) ev[eid] = [s, e];
    }
    for (id in d.progress) if (own(d.progress, id)) { var p = d.progress[id]; if (p && p.kind === 'episode' && p.seriesId === series.id) see(id, p.season, p.episode); }
    for (i = 0; i < d.history.length; i++) { var h = d.history[i]; if (h && h.kind === 'episode' && h.seriesId === series.id) see(h.id, h.season, h.episode); }
    for (id in d.ident) if (own(d.ident, id)) { var f = d.ident[id]; if (f.k === 'e' && f.r === series.id) see(id, f.se, f.ep); }
    var olds = Object.keys(ev);
    function hasState(eid) {
      return own(d.progress, eid) || own(d.watched, eid) || own(d.favorites, eid) || own(d.watchlist, eid);
    }
    var claims = Object.create(null);
    for (i = 0; i < olds.length; i++) {
      id = olds[i];
      if (!hasState(id) && !own(d.ident, id)) continue; // a history line alone is not worth a move
      res.stats.orphans++;
      if (ev[id] === null) { res.stats.ambiguous++; continue; }
      var t = bySE[ev[id][0] + 'x' + ev[id][1]];
      if (!t) { res.stats.nomatch++; continue; }
      if (t.length > 1) { res.stats.ambiguous++; continue; }
      if (hasState(t[0])) { res.stats.nomatch++; continue; }
      (claims[t[0]] || (claims[t[0]] = [])).push(id);
    }
    Object.keys(claims).forEach(function (to) {
      if (claims[to].length > 1) { res.stats.ambiguous += claims[to].length; return; }
      res.moves[claims[to][0]] = to; res.stats.moved++;
    });
    return res;
  }

  /* ---------- applying ---------- */

  // Each helper returns a new value (the input is never changed), so apply() can compute everything before it commits.
  function renameSet(set, moves) {
    var out = copyMap(set), n = 0;
    for (var old in moves) if (own(moves, old) && own(out, old)) {
      var to = moves[old];
      if (!own(out, to) || out[old] > out[to]) out[to] = out[old]; // the newer time stays
      delete out[old]; n++;
    }
    return { set: out, n: n };
  }
  function renameList(list, moves) {
    var out = [], seen = Object.create(null), n = 0;
    for (var i = 0; i < list.length; i++) {
      var id = own(moves, list[i]) ? moves[list[i]] : list[i];
      if (id !== list[i]) n++;
      if (!(id in seen)) { seen[id] = 1; out.push(id); }
    }
    return { list: out, n: n };
  }
  function cloneOf(o) { var c = {}; for (var k in o) if (own(o, k)) c[k] = o[k]; return c; }

  // Moves entries to their new ids in every part of the profile's data. Returns the data keys that changed.
  // Computes every new value first and assigns them at the very end: an exception while computing leaves d untouched.
  function apply(d, moves) {
    var changed = [], next = {}, any = false, k;
    for (k in moves) if (own(moves, k)) { any = true; break; }
    if (!any) return changed;
    function put(key, v) { next[key] = v; changed.push(key); }
    SET_KEYS.forEach(function (key) { var r = renameSet(d[key], moves); if (r.n) put(key, r.set); });
    var prog = copyMap(d.progress), progCh = false, id;
    for (id in moves) if (own(moves, id) && own(prog, id)) {
      var e = prog[id], to = moves[id];
      if (!own(prog, to) || prog[to].ts < e.ts) prog[to] = e;
      delete prog[id]; progCh = true;
    }
    for (var pid in prog) if (own(prog, pid)) {
      var pe = prog[pid];
      if (pe && typeof pe.seriesId === 'string' && own(moves, pe.seriesId)) { pe = cloneOf(pe); pe.seriesId = moves[pe.seriesId]; prog[pid] = pe; progCh = true; }
    }
    if (progCh) put('progress', prog);
    var hist = false, nh = [];
    d.history.forEach(function (h) {
      if (!h) return;
      var c = h;
      if (own(moves, h.id) || (h.seriesId && own(moves, h.seriesId))) {
        c = cloneOf(h);
        if (own(moves, h.id)) c.id = moves[h.id];
        if (h.seriesId && own(moves, h.seriesId)) c.seriesId = moves[h.seriesId];
        hist = true;
      }
      nh.push(c);
    });
    if (hist) {
      var byId = Object.create(null), uniq = [];
      nh.forEach(function (h) { if (!(h.id in byId)) { byId[h.id] = uniq.length; uniq.push(h); } else if (h.ts > uniq[byId[h.id]].ts) uniq[byId[h.id]] = h; });
      put('history', uniq);
    }
    var rl = renameList(d.recentLive, moves);
    if (rl.n) put('recentLive', rl.list);
    ['collections', 'chgroups'].forEach(function (key) {
      var any2 = false, out = d[key].map(function (c) { var r = renameList(c.ids, moves); if (!r.n) return c; any2 = true; var cc = cloneOf(c); cc.ids = r.list; return cc; });
      if (any2) put(key, out);
    });
    var chnum = copyMap(d.chnum), num = false;
    for (var nid in moves) if (own(moves, nid) && own(chnum, nid)) { if (!own(chnum, moves[nid])) chnum[moves[nid]] = chnum[nid]; delete chnum[nid]; num = true; }
    if (num) put('chnum', chnum);
    var versions = copyMap(d.versions), ver = false;
    for (var g in versions) if (own(versions, g) && own(moves, versions[g])) { versions[g] = moves[versions[g]]; ver = true; }
    if (ver) put('versions', versions);
    var ident = copyMap(d.ident), idc = false;
    for (var oid in moves) if (own(moves, oid) && own(ident, oid)) { delete ident[oid]; idc = true; } // re-noted from the new item
    if (idc) put('ident', ident);
    for (var key in next) if (own(next, key)) d[key] = next[key]; // commit: plain assignments only
    return changed;
  }

  /*
   * reconcile(d, cat, opts, now) -> {changed: [data keys], stats, backfilled}. One call after a whole network refresh:
   * records evidence for saved ids the catalog still has (old saved data has none: the NEXT id change is then
   * recoverable), drops records of ids nothing is saved for, moves what plan() proves, remembers which orphans found no
   * match for this catalog (so the next refresh of an unchanged catalog does not search again), and re-links the
   * episodes of series whose episode lists are already in the catalog (M3U series; Xtream series do it when opened,
   * see planEpisodes).
   */
  function reconcile(d, cat, opts, now) {
    var out = { changed: [], stats: null, backfilled: 0, episodes: 0 }, i, id, it;
    var saved = {};
    SET_KEYS.forEach(function (key) { for (var k in d[key]) if (own(d[key], k)) saved[k] = Math.max(saved[k] || 0, +d[key][k] || 0); });
    for (id in d.progress) if (own(d.progress, id)) saved[id] = Math.max(saved[id] || 0, +d.progress[id].ts || 0);
    var sids = keysOf(saved), idChanged = false;
    for (i = 0; i < sids.length; i++) {
      it = own(cat.byId, sids[i]) ? cat.byId[sids[i]] : null;
      var had = own(d.ident, sids[i]);
      if (it && note(d.ident, it, saved[sids[i]] || now, true, true, now)) { if (!had) out.backfilled++; idChanged = true; }
    }
    if (dropUnsaved(d)) idChanged = true;
    prune(d.ident);
    var p = plan(d, cat, opts);
    out.stats = p.stats;
    var ch = apply(d, p.moves);
    // The new ids carry the evidence from now on (the old records were dropped by apply).
    for (id in p.moves) if (own(p.moves, id) && own(cat.byId, p.moves[id]) && note(d.ident, cat.byId[p.moves[id]], now, true, true, now)) idChanged = true;
    for (i = 0; i < p.unmatched.length; i++) {
      var rec = d.ident[p.unmatched[i][0]];
      if (rec && rec.x !== p.unmatched[i][1]) { rec.x = p.unmatched[i][1]; idChanged = true; }
    }
    // Episodes of series that carry their lists now.
    var orphanSeries = {};
    for (id in d.progress) if (own(d.progress, id)) { var pe = d.progress[id]; if (pe && pe.kind === 'episode' && pe.seriesId && !own(cat.byId, id)) orphanSeries[pe.seriesId] = 1; }
    for (var sid in orphanSeries) if (own(orphanSeries, sid)) {
      var sr = own(cat.byId, sid) ? cat.byId[sid] : null;
      if (!sr || sr.kind !== 'series' || !sr.seasons || !(opts && opts.fresh && opts.fresh(sr.sourceId, 'series'))) continue;
      var pe2 = planEpisodes(d, sr, cat.episodesOf(sr));
      out.episodes += pe2.stats.moved;
      try { ch = ch.concat(apply(d, pe2.moves)); } catch (e) { /* apply commits at the end: a throw leaves the data untouched; keep the main moves */ }
    }
    if (idChanged && ch.indexOf('ident') < 0) ch.push('ident');
    var seenKey = {};
    out.changed = ch.filter(function (k) { if (seenKey[k]) return false; seenKey[k] = 1; return true; });
    return out;
  }

  var api = {
    fingerprint: fingerprint, clean: clean, note: note, prune: prune, plan: plan, planEpisodes: planEpisodes, dropUnsaved: dropUnsaved, apply: apply, reconcile: reconcile,
    IDENT_MAX: IDENT_MAX
  };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.identity = api; }
})(this);
