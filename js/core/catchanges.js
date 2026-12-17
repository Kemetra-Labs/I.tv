/*
 * Catalog changes (lane G1b): what really changed in the film and series lists between two refreshes, said only
 * when there is evidence. Pure logic: no DOM, network or storage; the clock is handed in.
 *
 * Where the evidence comes from: the catalog the app already holds when a network refresh starts IS the previous
 * successful list of each source (the saved copy or the previous refresh; G1 keeps a kind that failed as its saved
 * copy). The app hands that previous catalog and the new one to run() after the new one is built. No extra request,
 * no second copy of the catalog: the only thing saved is the small, bounded change state below (device-wide, catalog
 * facts only, no viewing data; each profile's gates are applied when it is shown).
 *
 * Honesty rules, pinned by test/catchanges.test.js:
 *   - A source / kind is compared only when this refresh answered it whole (not failed, degraded, unsupported, carried
 *     or read from the saved copy) AND the previous catalog held it. Otherwise nothing changes and nothing is reported.
 *   - The first comparison of a source / kind (first install, a source just added, an upgrade from a version without
 *     this state, a source edited to another server) is a silent starting point: nothing is "new" at first.
 *   - A list that lost more than a quarter of its titles (and at least 50) is not trusted: nothing is recorded, and
 *     the next refresh of that source / kind is a silent new starting point (a truncated list never turns into a mass
 *     of "not in the latest refresh" or, one refresh later, a mass of "back again").
 *   - Same id with another address (URL rotation) is no change. An id that left while another id with the same title
 *     key (normalized base title + year) arrived in the same source, uniquely, is the provider renumbering: no change.
 *     Titles without a year pair the same way on the normalized title. A remake (other year) is a different title.
 *   - "First seen on this TV" is never "new release": it says when this TV first saw it, nothing about the title.
 *     A title whose title key the previous catalog already had (another source, another quality or language) is a
 *     new version, not first seen; a title without a year whose name was already there is not reported at all.
 *   - "Updated by the provider" only for a series whose provider date (Xtream last_modified) moved forward.
 *   - "Not in the latest refresh" is a record, never a deletion: nothing is removed from any list or library. A record
 *     is kept for GONE_KEEP whole refreshes of its source / kind, then dropped silently; if the title returns (same id,
 *     or the same title key in the same source) it is "back again".
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;
  var CAT = isNode ? require('./catalog.js') : root.ITV.catalog;

  var KINDS = ['movie', 'series'];
  var CH_MAX = 400, GONE_MAX = 400, KEEP_MS = 30 * 86400000, GONE_KEEP = 5, TEXT_MAX = 80;
  var MASS_MIN = 50, MASS_PART = 0.25;
  var STATES = { n: 1, b: 1, u: 1, v: 1 };

  function isObj(o) { return !!o && typeof o === 'object' && !(o instanceof Array); }
  function num(v) { return typeof v === 'number' && isFinite(v) && v > 0 ? v : 0; }
  function str(v, max) { return typeof v === 'string' ? v.slice(0, max || TEXT_MAX) : ''; }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function dict() { return Object.create(null); }
  function empty() { return { v: 1, at: 0, fp: dict(), seen: dict(), sus: dict(), skip: dict(), ch: [], gone: [] }; }

  // Saved state -> a clean state. Anything malformed is dropped entry by entry; an unknown version starts empty.
  function clean(raw) {
    var s = empty();
    if (!isObj(raw) || raw.v !== 1) return s;
    s.at = num(raw.at);
    var k;
    if (isObj(raw.fp)) for (k in raw.fp) if (own(raw.fp, k) && typeof raw.fp[k] === 'string') s.fp[k] = raw.fp[k].slice(0, 16);
    ['seen', 'sus'].forEach(function (f) { if (isObj(raw[f])) for (var x in raw[f]) if (own(raw[f], x) && num(raw[f][x])) s[f][x] = raw[f][x]; });
    if (isObj(raw.skip)) for (k in raw.skip) if (own(raw.skip, k) && isObj(raw.skip[k]) && typeof raw.skip[k].w === 'string') s.skip[k] = { w: raw.skip[k].w.slice(0, 12), at: num(raw.skip[k].at) };
    var ids = {};
    (raw.ch instanceof Array ? raw.ch : []).forEach(function (e) {
      if (!isObj(e) || typeof e.id !== 'string' || !e.id || ids['k' + e.id] || !STATES[e.st] || KINDS.indexOf(e.k) < 0 || !num(e.at)) return;
      ids['k' + e.id] = 1;
      if (s.ch.length < CH_MAX) s.ch.push({ id: e.id.slice(0, 200), k: e.k, s: str(e.s, 40), st: e.st, at: e.at });
    });
    ids = {};
    (raw.gone instanceof Array ? raw.gone : []).forEach(function (e) {
      if (!isObj(e) || typeof e.id !== 'string' || !e.id || ids['k' + e.id] || KINDS.indexOf(e.k) < 0 || !num(e.at)) return;
      ids['k' + e.id] = 1;
      if (s.gone.length < GONE_MAX) s.gone.push({ id: e.id.slice(0, 200), k: e.k, s: str(e.s, 40), t: str(e.t), y: num(e.y), g: str(e.g), a: e.a ? 1 : 0,
        tk: str(e.tk, 16), at: e.at, m: Math.min(GONE_KEEP, Math.max(1, Math.floor(num(e.m)) || 1)) });
    });
    return s;
  }

  // Title key (normalized base + year) of a film or series, '' when the title does not carry both.
  function tkOf(it) { return CAT.titleKey(it).title; }
  function tkHash(tk) { return tk ? U.hash(tk) : ''; } // what a record keeps (a short hash, not the text)
  function nameOf(it) { return it._n != null ? it._n : U.normalize(it.title); }
  function tmdbOf(it) { return it.tmdb ? String(it.tmdb) : ''; }

  // A catalog's films / series by source: {kind: {sid: {ids: map, list: []}}}.
  function bySource(cat) {
    var out = {};
    KINDS.forEach(function (kind) {
      var m = Object.create(null), list = cat && cat.kinds && cat.kinds[kind] ? cat.kinds[kind] : [];
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        if (!it || typeof it.id !== 'string') continue;
        var b = m[it.sourceId] || (m[it.sourceId] = { ids: Object.create(null), list: [] });
        b.ids[it.id] = it; b.list.push(it);
      }
      out[kind] = m;
    });
    return out;
  }

  // Unique pairs of left / arrived items on one key (key fn returns '' to skip). Paired ids go into `paired`.
  function pairOn(removed, added, keyFn, paired) {
    var a = Object.create(null), b = Object.create(null), i, k;
    for (i = 0; i < removed.length; i++) if (!paired[removed[i].id] && (k = keyFn(removed[i]))) a[k] = a[k] ? -1 : i + 1;
    for (i = 0; i < added.length; i++) if (!paired[added[i].id] && (k = keyFn(added[i]))) b[k] = b[k] ? -1 : i + 1;
    for (k in a) if (a[k] > 0 && b[k] > 0) { paired[removed[a[k] - 1].id] = 1; paired[added[b[k] - 1].id] = 1; }
  }

  function addCh(state, id, kind, sid, st, now) {
    for (var i = 0; i < state.ch.length; i++) if (state.ch[i].id === id) { state.ch.splice(i, 1); break; }
    state.ch.unshift({ id: id, k: kind, s: sid, st: st, at: now });
  }

  /*
   * run(state, prevCat, curCat, ctx): compares and updates `state` in place. Returns {changed, compared, base, skipped}.
   * ctx: { sources: [{id, fp}], whole: fn(sid, kind) -> the source answered this kind whole this refresh, now }.
   */
  function run(state, prevCat, curCat, ctx) {
    var now = ctx.now, res = { changed: false, compared: [], base: [], skipped: [] };
    var prev = bySource(prevCat), cur = bySource(curCat), known = {};
    var present = {};
    // What the previous catalog already had, per kind, built only when an arrival needs it: title keys and TMDB ids
    // (every source), and, only for an arrival without a year, the normalized names.
    function prevKeys(kind, names) {
      var kn = known[kind] || (known[kind] = { tk: null, tmdb: null, names: null });
      var list = prevCat && prevCat.kinds && prevCat.kinds[kind] ? prevCat.kinds[kind] : [], i, x, k;
      if (!kn.tk) {
        kn.tk = dict(); kn.tmdb = dict();
        for (i = 0; i < list.length; i++) { x = list[i]; k = tkOf(x); if (k) kn.tk[k] = 1; k = tmdbOf(x); if (k) kn.tmdb[k] = 1; }
      }
      if (names && !kn.names) { kn.names = dict(); for (i = 0; i < list.length; i++) kn.names[nameOf(list[i])] = 1; }
      return kn;
    }
    (ctx.sources || []).forEach(function (src) {
      var sid = src.id;
      present[sid] = 1;
      if (state.fp[sid] !== undefined && state.fp[sid] !== src.fp) {
        // The source now points at another server or account: what was recorded for it says nothing about this one.
        state.ch = state.ch.filter(function (e) { return e.s !== sid; });
        state.gone = state.gone.filter(function (e) { return e.s !== sid; });
        KINDS.forEach(function (kind) { delete state.seen[sid + '|' + kind]; delete state.sus[sid + '|' + kind]; });
        res.changed = true;
      }
      if (state.fp[sid] !== src.fp) { state.fp[sid] = src.fp; res.changed = true; }
      KINDS.forEach(function (kind) {
        var key = sid + '|' + kind, p = prev[kind][sid], c = cur[kind][sid];
        if (!ctx.whole(sid, kind)) { state.skip[key] = { w: 'partial', at: now }; res.skipped.push(key); res.changed = true; return; }
        if (!state.seen[key] || state.sus[key] || !p || !p.list.length) {
          // Starting point: first time, after an untrusted list, or no previous list to compare with.
          state.seen[key] = now; delete state.sus[key]; delete state.skip[key];
          res.base.push(key); res.changed = true;
          return;
        }
        var cids = c ? c.ids : Object.create(null), clist = c ? c.list : [], added = [], removed = [], i, it;
        for (i = 0; i < clist.length; i++) if (!p.ids[clist[i].id]) added.push(clist[i]);
        for (i = 0; i < p.list.length; i++) if (!cids[p.list[i].id]) removed.push(p.list[i]);
        if (removed.length > Math.max(MASS_MIN, p.list.length * MASS_PART)) {
          state.sus[key] = now; state.skip[key] = { w: 'suspect', at: now };
          res.skipped.push(key); res.changed = true;
          return;
        }
        delete state.skip[key];
        state.seen[key] = now; state.at = now; res.compared.push(key); res.changed = true;
        // Provider renumbering: one id left, one arrived, same provider TMDB id, or title key (or, without a year, the same
        // name), uniquely.
        var paired = Object.create(null);
        pairOn(removed, added, tmdbOf, paired);
        pairOn(removed, added, tkOf, paired);
        pairOn(removed, added, function (x) { return tkOf(x) ? '' : nameOf(x); }, paired);
        // Records of titles that are not in this list: one more refresh missed.
        var goneIdx = Object.create(null), goneTk = Object.create(null);
        state.gone = state.gone.filter(function (g) {
          if (g.s !== sid || g.k !== kind) return true;
          if (cids[g.id]) return true; // back with its id: classified below
          return ++g.m <= GONE_KEEP;
        });
        for (i = 0; i < state.gone.length; i++) {
          var g = state.gone[i];
          if (g.s !== sid || g.k !== kind) continue;
          goneIdx[g.id] = g;
          if (g.tk) goneTk[g.tk] = goneTk[g.tk] ? -1 : g;
        }
        var backIds = Object.create(null);
        for (i = 0; i < added.length; i++) {
          it = added[i];
          if (paired[it.id]) continue;
          var tk = tkOf(it), th = tkHash(tk), back = goneIdx[it.id] || (th && goneTk[th] && goneTk[th] !== -1 ? goneTk[th] : null);
          if (back) { backIds[back.id] = 1; addCh(state, it.id, kind, sid, 'b', now); continue; }
          // Another version of a title the catalog already had: the same evidence version grouping uses (TMDB id, or
          // base title + year), whichever source or quality it came from.
          var kn = prevKeys(kind, !tk);
          if ((tk && kn.tk[tk]) || (tmdbOf(it) && kn.tmdb[tmdbOf(it)])) addCh(state, it.id, kind, sid, 'v', now);
          else if (!tk && kn.names[nameOf(it)]) continue; // no year: the name was already there, nothing claimed
          else addCh(state, it.id, kind, sid, 'n', now);
        }
        if (kind === 'series') for (i = 0; i < clist.length; i++) {
          it = clist[i];
          var was = p.ids[it.id];
          if (was && num(was.added) && num(it.added) > was.added) addCh(state, it.id, kind, sid, 'u', now);
        }
        state.gone = state.gone.filter(function (g) { return !backIds[g.id]; });
        for (i = 0; i < removed.length; i++) {
          it = removed[i];
          if (paired[it.id] || goneIdx[it.id]) continue;
          state.gone.unshift({ id: it.id, k: kind, s: sid, t: str(String(it.title || '')), y: num(it._y || it.year), g: str(String(it.group || '')),
            a: it.adult ? 1 : 0, tk: tkHash(tkOf(it)), at: now, m: 1 });
        }
      });
    });
    // Sources removed from this TV: their records go (the ids can never come back under that source id).
    var before = state.ch.length + state.gone.length;
    state.ch = state.ch.filter(function (e) { return present[e.s] && now - e.at <= KEEP_MS && e.at <= now + 86400000; }).slice(0, CH_MAX);
    state.gone = state.gone.filter(function (e) { return present[e.s]; }).slice(0, GONE_MAX);
    for (var sid in state.fp) if (own(state.fp, sid) && !present[sid]) { delete state.fp[sid]; res.changed = true; }
    ['seen', 'sus', 'skip'].forEach(function (f) { for (var k in state[f]) if (own(state[f], k) && !present[k.split('|')[0]]) { delete state[f][k]; res.changed = true; } });
    if (state.ch.length + state.gone.length !== before) res.changed = true;
    return res;
  }

  // May a profile be shown a title that left the catalog? Only its saved category and adult flag can be checked: a Kids
  // profile never is (its allowed categories are those of the catalog now), adult-flagged or adult-named ones never are
  // while adult titles are hidden, and a hidden category stays hidden.
  var ADULT_RE = /(\b(adult|xxx|porn)|18\+|\u0644\u0644\u0643\u0628\u0627\u0631)/i;
  function goneAllowed(rec, hidden, kids, hideAdult) {
    if (kids || (hideAdult && (rec.a || ADULT_RE.test(rec.g) || ADULT_RE.test(rec.t)))) return false;
    return !CAT.isHidden({ kind: rec.k, group: rec.g, adult: !!rec.a }, hidden);
  }

  // The 'first seen' ids of one kind, newest first, within the keep window.
  function firstSeen(state, kind, now) {
    var out = [];
    for (var i = 0; i < state.ch.length; i++) { var e = state.ch[i]; if (e.st === 'n' && e.k === kind && now - e.at <= KEEP_MS) out.push(e.id); }
    return out;
  }

  /*
   * What a profile may be shown. opts: { get(id) -> current item or null, allowed(item) -> bool, allowedGone(record) ->
   * bool, saved(id) -> bool (this profile saved it), now, named: max named titles }.
   * Returns {at, counts: {n, b, u, v, g}, capped, savedGone: [record], savedBack: [item], skipped: [{sid, kind, w, at}]}.
   */
  function summary(state, opts) {
    var counts = { n: 0, b: 0, u: 0, v: 0, g: 0 }, max = opts.named || 5, out = { at: state.at, counts: counts, capped: state.ch.length >= CH_MAX,
      savedGone: [], savedBack: [], skipped: [] }, i;
    for (i = 0; i < state.ch.length; i++) {
      var e = state.ch[i];
      if (opts.now - e.at > KEEP_MS) continue;
      var it = opts.get(e.id);
      if (!it || !opts.allowed(it)) continue; // gone again, hidden, adult, Kids: neither counted nor named
      counts[e.st]++;
      if (e.st === 'b' && opts.saved(e.id) && out.savedBack.length < max) out.savedBack.push(it);
    }
    for (i = 0; i < state.gone.length; i++) {
      var g = state.gone[i];
      if (!opts.allowedGone(g)) continue;
      counts.g++;
      if (opts.saved(g.id) && out.savedGone.length < max) out.savedGone.push(g);
    }
    for (var k in state.skip) if (own(state.skip, k)) { var p = k.split('|'); out.skipped.push({ sid: p[0], kind: p[1], w: state.skip[k].w, at: state.skip[k].at }); }
    return out;
  }

  var api = { clean: clean, run: run, firstSeen: firstSeen, summary: summary, empty: empty, goneAllowed: goneAllowed,
    CH_MAX: CH_MAX, GONE_MAX: GONE_MAX, GONE_KEEP: GONE_KEEP, KEEP_MS: KEEP_MS, MASS_MIN: MASS_MIN, MASS_PART: MASS_PART };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.catchanges = api; }
})(this);
