/*
 * Transfer codes (round 10): move one profile's personal data between the owner's TVs and profiles with
 * no network service. The code is text the viewer reads on one screen and types (or pastes, or loads
 * from a downloaded file in a desktop browser) on another.
 *
 * What a code can carry (the viewer picks): favorites, My List, own collections, own channel groups,
 * progress + watched, own channel numbers, settings (preferences and hidden categories) and, only when
 * ticked, viewing history. What it NEVER carries: sources, provider URLs or logins, the parental PIN,
 * the TMDB key, Health Center data, channel watch-time statistics, artwork URLs.
 *
 * Format (version 1):
 *   'ITV1' + mode ('P' plain, 'Z' gzip) + 8 hex checksum (FNV-1a of the JSON text) + the UTF-8 JSON
 *   (or its gzip) in Crockford base32. Case and whitespace are ignored on input (the screen shows the
 *   code in capitals, in groups of four).
 *   JSON with short keys; ids share a prefix table (d) and times are seconds before t:
 *   {v:1, t:<seconds>, k:<0|1 kids source>, d:[id prefixes],
 *    f:[id, dt, ...] favorites, w:[id, dt, ...] My List, x:[id, dt, ...] watched,
 *    p:[[id, pos, dur, dt, kind 0 movie|1 episode, seriesId, season, episode, title], ...],
 *    c:[[name, dt, [ids]], ...] collections, g:[...] channel groups, n:[id, number, ...],
 *    s:{prefs subset} settings, hd:[ 'kind|category', ...] hidden categories,
 *    h:[[id, kind l|m|e|s, dt, group, seriesId, season, episode], ...] history}
 *   An id is written '<prefix index>|<rest>' ('|rest' when it has no prefix).
 *
 * Decoding is strict: wrong version, bad checksum, oversize input, a wrong type anywhere, or a reserved
 * key name (__proto__, constructor, prototype) rejects the whole code. Nothing is written until the
 * viewer confirms the preview, and then only into the current profile (merge()).
 *
 * gzip uses CompressionStream / DecompressionStream (Chromium 80+); they are feature-detected and a
 * plain code is always possible. A compressed code cannot be read by a TV without DecompressionStream:
 * decode() reports 'gzip_unsupported' there.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;
  var LIB = isNode ? require('./library.js') : root.ITV.library;

  var VERSION = 1, MAGIC = 'ITV1';
  var LIMITS = {
    code: 300000,       // characters of code accepted (after removing whitespace)
    json: 1000000,      // characters of decoded JSON (also caps gzip expansion)
    set: 3000,          // favorites / My List entries
    watched: 5000,
    prog: 200,          // = the library's progress cap
    coll: 20, collItems: 500, name: 30,
    chnum: 3000, num: 99999,
    hist: 300,
    prefixes: 200,
    hidden: 500,
    id: 200, title: 200, group: 120,
    unknown: 1000       // ids not (yet) in this TV's catalog kept per import
  };
  var PARTS = ['fav', 'list', 'coll', 'groups', 'prog', 'chnum', 'prefs', 'hist'];
  // Viewing history stays on the TV unless the viewer ticks it.
  var DEFAULT_PARTS = { fav: true, list: true, coll: true, groups: true, prog: true, chnum: true, prefs: true, hist: false };
  var RESERVED = { '__proto__': 1, 'constructor': 1, 'prototype': 1, 'hasOwnProperty': 1, '__defineGetter__': 1, '__defineSetter__': 1, '__lookupGetter__': 1, '__lookupSetter__': 1, 'toString': 1, 'valueOf': 1 };
  // Settings never transferred: the PIN (kept outside the profile anyway) and one-time state.
  var PREF_SKIP = { pinHash: 1, tipsSeen: 1 };

  function TErr(code) { var e = new Error(code); e.code = code; return e; }
  function isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function isInt(v) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v; }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  /* ---------- ids ---------- */
  // Content ids are 'source:kind:rest' (never URLs or credentials, see the ledger). Anything that does
  // not look like one is refused rather than stored.
  function idOk(id) {
    return typeof id === 'string' && id.length > 0 && id.length <= LIMITS.id && !RESERVED[id] &&
      !/[\s\x00-\x1f\x7f"'<>\\`]/.test(id) && id.indexOf('://') < 0;
  }
  function IdTable() { this.list = []; this.at = {}; }
  IdTable.prototype.enc = function (id) {
    var cut = id.lastIndexOf(':') + 1, pre = id.slice(0, cut);
    if (!pre) return '|' + id;
    var k = 'k' + pre; // never a bare user string as a key
    if (!own(this.at, k)) { this.at[k] = this.list.length; this.list.push(pre); }
    return this.at[k] + '|' + id.slice(cut);
  };
  function decId(s, d) {
    if (typeof s !== 'string' || s.length > LIMITS.id + 8) throw TErr('type');
    var i = s.indexOf('|');
    if (i < 0) throw TErr('type');
    var idx = s.slice(0, i), id;
    if (idx === '') id = s.slice(1);
    else {
      if (!/^\d{1,3}$/.test(idx) || +idx >= d.length) throw TErr('type');
      id = d[+idx] + s.slice(i + 1);
    }
    if (!idOk(id)) throw TErr('type');
    return id;
  }

  /* ---------- build ---------- */
  function sec(ts) { return Math.floor((+ts || 0) / 1000); }
  function keysOf(o) { var out = []; for (var k in o) if (own(o, k)) out.push(k); return out; }
  function byNewest(o) { return keysOf(o).sort(function (a, b) { return (o[b] || 0) - (o[a] || 0); }); }
  // Cut to max characters without splitting an emoji (a surrogate pair): a lone half makes
  // encodeURIComponent throw on Chromium before 72, whose JSON.stringify keeps it raw.
  function str(v, max) { return String(v == null ? '' : v).slice(0, max).replace(/[\uD800-\uDBFF]$/, ''); }

  // What the current profile has for each part (for the export choices and the preview).
  function counts(lib) {
    var d = lib.data, n = 0;
    for (var k in d.chnum) if (own(d.chnum, k)) n++;
    return { fav: keysOf(d.favorites).length, list: keysOf(d.watchlist).length, coll: d.collections.length, groups: d.chgroups.length,
      prog: keysOf(d.progress).length + keysOf(d.watched).length, chnum: n, prefs: 1, hist: d.history.length };
  }

  // build(lib, parts, now) -> payload object (see the format above). Only the ticked parts.
  function build(lib, parts, now) {
    parts = parts || DEFAULT_PARTS; now = now || Date.now();
    var d = lib.data, T = new IdTable(), t = sec(now), o = { v: VERSION, t: t, k: 0, d: T.list };
    function pairs(set, max) {
      var out = [], ids = byNewest(set);
      for (var i = 0; i < ids.length && out.length < max * 2; i++) if (idOk(ids[i])) out.push(T.enc(ids[i]), t - sec(set[ids[i]]));
      return out;
    }
    function colls(list) {
      return list.slice(0, LIMITS.coll).map(function (c) {
        var ids = [];
        for (var i = 0; i < c.ids.length && ids.length < LIMITS.collItems; i++) if (idOk(c.ids[i])) ids.push(T.enc(c.ids[i]));
        return [str(c.name, LIMITS.name), t - sec(c.ts), ids];
      });
    }
    if (parts.fav) o.f = pairs(d.favorites, LIMITS.set);
    if (parts.list) o.w = pairs(d.watchlist, LIMITS.set);
    if (parts.coll) o.c = colls(d.collections);
    if (parts.groups) o.g = colls(d.chgroups);
    if (parts.prog) {
      o.x = pairs(d.watched, LIMITS.watched);
      o.p = [];
      byNewest(mapTs(d.progress)).slice(0, LIMITS.prog).forEach(function (id) {
        var e = d.progress[id];
        if (!idOk(id) || !e) return;
        // No artwork URL: it can carry provider paths. The catalog has the artwork anyway.
        o.p.push([T.enc(id), Math.max(0, Math.floor(+e.pos || 0)), Math.max(0, Math.floor(+e.dur || 0)), t - sec(e.ts), e.kind === 'episode' ? 1 : 0,
          e.seriesId && idOk(e.seriesId) ? T.enc(e.seriesId) : '', +e.season || 0, +e.episode || 0, str(e.title, LIMITS.title)]);
      });
    }
    if (parts.chnum) {
      o.n = [];
      keysOf(d.chnum).slice(0, LIMITS.chnum).forEach(function (id) { var n = d.chnum[id]; if (idOk(id) && isInt(n) && n > 0 && n <= LIMITS.num) o.n.push(T.enc(id), n); });
    }
    if (parts.prefs) {
      o.s = {};
      // Only settings changed from their defaults: shorter codes, and a default here never overwrites a
      // choice made on the other TV.
      for (var k in LIB.DEFAULT_PREFS) if (own(LIB.DEFAULT_PREFS, k) && !PREF_SKIP[k] && own(d.prefs, k) && typeof d.prefs[k] === typeof LIB.DEFAULT_PREFS[k] && d.prefs[k] !== LIB.DEFAULT_PREFS[k] && LIB.prefOk(k, d.prefs[k])) o.s[k] = d.prefs[k];
      o.hd = keysOf(d.hidden).filter(hiddenOk).slice(0, LIMITS.hidden);
    }
    if (parts.hist) {
      o.h = d.history.slice(0, LIMITS.hist).filter(function (h) { return h && idOk(h.id); }).map(function (h) {
        return [T.enc(h.id), KIND_CH[h.kind] || 'm', t - sec(h.ts), str(h.group, LIMITS.group), h.seriesId && idOk(h.seriesId) ? T.enc(h.seriesId) : '', +h.season || 0, +h.episode || 0];
      });
    }
    return o;
  }
  function mapTs(p) { var o = {}; for (var k in p) if (own(p, k) && p[k]) o[k] = +p[k].ts || 0; return o; }
  var KIND_CH = { live: 'l', movie: 'm', episode: 'e', series: 's' }, CH_KIND = { l: 'live', m: 'movie', e: 'episode', s: 'series' };
  function hiddenOk(k) { return typeof k === 'string' && k.length <= LIMITS.group + 8 && /^(live|movie|series)\|./.test(k) && !RESERVED[k] && !/[\x00-\x1f]/.test(k); }

  /* ---------- validate ---------- */
  // parse(obj, now) -> normalized data, or throws TErr('version' | 'type' | 'size').
  function parse(o, now) {
    now = now || Date.now();
    if (!o || typeof o !== 'object' || isArr(o)) throw TErr('type');
    if (o.v !== VERSION) throw TErr('version');
    if (!isInt(o.t) || o.t < 0 || o.t > 1e11) throw TErr('type');
    var d = o.d == null ? [] : o.d;
    if (!isArr(d)) throw TErr('type');
    if (d.length > LIMITS.prefixes) throw TErr('size');
    for (var i = 0; i < d.length; i++) if (typeof d[i] !== 'string' || !d[i] || d[i].length > LIMITS.id || d[i].charAt(d[i].length - 1) !== ':') throw TErr('type');
    var nowSec = sec(now) + 86400;
    // A time is seconds before t; times after this TV's clock (+1 day) are pulled back to now.
    function ts(dt) {
      if (!isInt(dt) || Math.abs(dt) > 1e10) throw TErr('type');
      var s = o.t - dt;
      if (s < 0) throw TErr('type');
      return Math.min(s, nowSec) * 1000;
    }
    function arr(v, max, step) {
      if (v == null) return null;
      if (!isArr(v)) throw TErr('type');
      if (v.length > max * (step || 1)) throw TErr('size');
      if (step && v.length % step) throw TErr('type');
      return v;
    }
    function pairs(v, max) {
      v = arr(v, max, 2);
      if (!v) return null;
      var out = [];
      for (var j = 0; j < v.length; j += 2) out.push([decId(v[j], d), ts(v[j + 1])]);
      return out;
    }
    function text(v, max) { if (typeof v !== 'string' || v.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v)) throw TErr('type'); return v; }
    function colls(v) {
      v = arr(v, LIMITS.coll);
      if (!v) return null;
      return v.map(function (c) {
        if (!isArr(c) || c.length !== 3 || !isArr(c[2])) throw TErr('type');
        if (c[2].length > LIMITS.collItems) throw TErr('size');
        var name = text(c[0], LIMITS.name).replace(/\s+/g, ' ').replace(/^ | $/g, '');
        if (!name) throw TErr('type');
        return { name: name, ts: ts(c[1]), ids: c[2].map(function (x) { return decId(x, d); }) };
      });
    }
    function small(v) { if (!isInt(v) || v < 0 || v > 1e6) throw TErr('type'); return v; }
    var out = { v: VERSION, t: o.t * 1000, kids: o.k === 1 };
    if (o.k != null && o.k !== 0 && o.k !== 1) throw TErr('type');
    out.fav = pairs(o.f, LIMITS.set);
    out.list = pairs(o.w, LIMITS.set);
    out.watched = pairs(o.x, LIMITS.watched);
    out.coll = colls(o.c);
    out.groups = colls(o.g);
    var p = arr(o.p, LIMITS.prog);
    out.prog = p ? p.map(function (e) {
      if (!isArr(e) || e.length !== 9) throw TErr('type');
      if (e[4] !== 0 && e[4] !== 1) throw TErr('type');
      var pos = small(e[1]), dur = small(e[2]);
      if (pos > dur) throw TErr('type');
      return { id: decId(e[0], d), pos: pos, dur: dur, ts: ts(e[3]), kind: e[4] ? 'episode' : 'movie',
        seriesId: e[5] === '' ? '' : decId(e[5], d), season: small(e[6]), episode: small(e[7]), title: text(e[8], LIMITS.title) };
    }) : null;
    var n = arr(o.n, LIMITS.chnum, 2);
    if (n) {
      out.chnum = [];
      for (var j = 0; j < n.length; j += 2) {
        if (!isInt(n[j + 1]) || n[j + 1] < 1 || n[j + 1] > LIMITS.num) throw TErr('type');
        out.chnum.push([decId(n[j], d), n[j + 1]]);
      }
    } else out.chnum = null;
    if (o.s != null) {
      if (typeof o.s !== 'object' || isArr(o.s)) throw TErr('type');
      var keys = keysOf(o.s);
      if (keys.length > 100) throw TErr('size');
      out.prefs = {};
      keys.forEach(function (k) {
        // Unknown names (a newer version's settings) are skipped; known ones must have the right type.
        if (RESERVED[k] || k === '__proto__') throw TErr('type');
        if (!own(LIB.DEFAULT_PREFS, k) || PREF_SKIP[k]) return;
        var v = o.s[k], def = LIB.DEFAULT_PREFS[k];
        if (typeof v !== typeof def) throw TErr('type');
        if (typeof v === 'string' && v.length > 400) throw TErr('size');
        if (typeof v === 'number' && !isFinite(v)) throw TErr('type');
        // Only a value the Settings screens offer (R10-1): a hand-made code with refreshHours 0.0001
        // would reload the provider catalog at every upkeep. Other values are dropped, not stored.
        if (!LIB.prefOk(k, v)) return;
        out.prefs[k] = v;
      });
    } else out.prefs = null;
    var hd = arr(o.hd, LIMITS.hidden);
    out.hidden = hd ? hd.map(function (k) { if (!hiddenOk(k)) throw TErr('type'); return k; }) : null;
    var h = arr(o.h, LIMITS.hist);
    out.hist = h ? h.map(function (e) {
      if (!isArr(e) || e.length !== 7 || !own(CH_KIND, e[1])) throw TErr('type');
      return { id: decId(e[0], d), kind: CH_KIND[e[1]], ts: ts(e[2]), group: text(e[3], LIMITS.group),
        seriesId: e[4] === '' ? '' : decId(e[4], d), season: small(e[5]), episode: small(e[6]) };
    }) : null;
    return out;
  }

  // Counts for the preview ('12 favorites, 3 collections…'). Parts the code does not have are absent.
  function summary(x) {
    var s = {};
    if (x.fav) s.fav = x.fav.length;
    if (x.list) s.list = x.list.length;
    if (x.coll) s.coll = x.coll.length;
    if (x.groups) s.groups = x.groups.length;
    if (x.prog || x.watched) s.prog = (x.prog ? x.prog.length : 0) + (x.watched ? x.watched.length : 0);
    if (x.chnum) s.chnum = x.chnum.length;
    if (x.prefs || x.hidden) s.prefs = (x.prefs ? keysOf(x.prefs).length : 0) + (x.hidden ? x.hidden.length : 0);
    if (x.hist) s.hist = x.hist.length;
    return s;
  }

  /* ---------- merge ---------- */
  // merge(lib, x, opts) applies the chosen parts of a parsed code to lib (the CURRENT profile only).
  // opts: parts {fav, list, ...}; check(id) -> 'ok' | 'unknown' (not in this TV's catalog yet) |
  // 'blocked' (hidden by the Kids rules); kids: true filters every id through check and drops unknown
  // ones (they cannot be checked); live: this TV's live channels ({id, num, _num0}) for channel numbers.
  // Rules: favorites/My List/watched: union, newest time kept. Progress per id: the newer one; a title
  // watched at or after the progress time stays watched (the progress is dropped), and an imported
  // "watched" newer than local progress clears it. Collections/groups: same name (ignoring case) and a
  // title in common, or either empty -> one list (union, capped); same name with nothing in common ->
  // imported as 'Name (2)'; never more than the limits. Channel numbers: a channel already numbered
  // here keeps its number, and a number any channel here already shows (an own number, or the
  // provider's number when opts.live lists this TV's channels) is not given twice. Settings: only when
  // ticked; hidden categories are added, never un-hidden. History: union by id, newest kept, capped.
  // Returns {added: {part: n}, skipped: {blocked, unknown, full, kept}, prefsChanged: [names]}.
  function merge(lib, x, opts) {
    opts = opts || {};
    var parts = opts.parts || DEFAULT_PARTS, check = opts.check || function () { return 'ok'; }, kids = !!opts.kids;
    var d = lib.data, res = { added: {}, skipped: { blocked: 0, unknown: 0, full: 0, kept: 0 }, prefsChanged: [] }, unknownSeen = {}, unknownN = 0;
    function allow(id) {
      var c = check(id);
      if (c === 'blocked') { res.skipped.blocked++; return false; }
      if (c === 'unknown') {
        if (kids) { res.skipped.blocked++; return false; } // the Kids rules cannot be checked on a title this TV does not have
        if (!own(unknownSeen, 'k' + id)) {
          if (unknownN >= LIMITS.unknown) { res.skipped.unknown++; return false; }
          unknownSeen['k' + id] = 1; unknownN++;
        }
      }
      return true;
    }
    function add(part, n) { res.added[part] = (res.added[part] || 0) + n; }
    function unionSet(key, part, list) {
      var set = d[key], n = 0;
      list.forEach(function (e) {
        if (!allow(e[0])) return;
        if (!own(set, e[0])) { set[e[0]] = e[1]; n++; } else if (e[1] > set[e[0]]) set[e[0]] = e[1];
      });
      add(part, n); lib.touch(key);
    }
    if (parts.fav && x.fav) unionSet('favorites', 'fav', x.fav);
    if (parts.list && x.list) unionSet('watchlist', 'list', x.list);
    if (parts.prog && (x.watched || x.prog)) {
      var nw = 0, np = 0;
      (x.watched || []).forEach(function (e) {
        var id = e[0];
        if (!allow(id)) return;
        if (!own(d.watched, id)) nw++;
        if (!own(d.watched, id) || e[1] > d.watched[id]) d.watched[id] = e[1];
        if (own(d.progress, id) && d.progress[id].ts <= e[1]) delete d.progress[id];
      });
      (x.prog || []).forEach(function (e) {
        if (!allow(e.id)) return;
        if (own(d.watched, e.id) && d.watched[e.id] >= e.ts) { res.skipped.kept++; return; }
        var cur = own(d.progress, e.id) ? d.progress[e.id] : null;
        if (cur && cur.ts >= e.ts) { res.skipped.kept++; return; }
        if (!cur) np++;
        d.progress[e.id] = { pos: e.pos, dur: e.dur, ts: e.ts, kind: e.kind, seriesId: e.seriesId, title: e.title, logo: cur ? cur.logo || '' : '', season: e.season, episode: e.episode };
      });
      pruneProgress(d.progress, LIMITS.prog);
      add('prog', nw + np); lib.touch('watched'); lib.touch('progress');
    }
    if (parts.coll && x.coll) mergeColls(lib, 'collections', 'c', x.coll, allow, res, 'coll');
    if (parts.groups && x.groups) mergeColls(lib, 'chgroups', 'g', x.groups, allow, res, 'groups');
    if (parts.chnum && x.chnum) { add('chnum', mergeNumbers(d, x.chnum, opts.live, allow, res)); lib.touch('chnum'); }
    if (parts.prefs && (x.prefs || x.hidden)) {
      var np2 = 0;
      if (x.prefs) for (var pk in x.prefs) if (own(x.prefs, pk)) {
        if (kids && pk === 'hideAdult') continue; // a Kids profile is always filtered
        if (d.prefs[pk] !== x.prefs[pk]) { d.prefs[pk] = x.prefs[pk]; res.prefsChanged.push(pk); np2++; }
      }
      (x.hidden || []).forEach(function (hk) { if (!own(d.hidden, hk)) { d.hidden[hk] = 1; np2++; } });
      add('prefs', np2); lib.touch('prefs'); lib.touch('hidden');
    }
    if (parts.hist && x.hist) {
      var byId = {}, nh = 0;
      d.history.forEach(function (h) { byId['k' + h.id] = h; });
      x.hist.forEach(function (e) {
        if (!allow(e.id)) return;
        var cur = byId['k' + e.id];
        if (cur && cur.ts >= e.ts) return;
        if (!cur) nh++;
        var h = { id: e.id, kind: e.kind, ts: e.ts, group: e.group, seriesId: e.seriesId };
        if (e.kind === 'episode' && e.season) { h.season = e.season; h.episode = e.episode; }
        byId['k' + e.id] = h;
      });
      var all = [];
      for (var hk2 in byId) if (own(byId, hk2)) all.push(byId[hk2]);
      all.sort(function (a, b) { return b.ts - a.ts; });
      d.history = all.slice(0, LIMITS.hist);
      add('hist', nh); lib.touch('history');
    }
    lib.flush();
    return res;
  }

  // Channel numbers (R10-2). A number counts as in use when ANY channel here shows it: an own number or
  // the provider's number of a channel with no own number (opts.live: this TV's channels). The imported
  // numbers are taken together, so a swap made on the other TV (Y 9 -> 5 moved X 5 -> 9: the code has
  // Y 5 and X 9) comes across whole; an imported number that would still be shown by two channels is
  // dropped (and that channel keeps its number), repeated until every number is shown once.
  // Returns the count of numbers added.
  function provNum(c) { var n = c._num0 !== undefined ? c._num0 : c.num; return isInt(n) && n > 0 ? n : 0; }
  function mergeNumbers(d, list, live, allow, res) {
    var cand = {}, order = [], prov = {}, i, id;
    (live || []).forEach(function (c) { if (c && typeof c.id === 'string') prov['k' + c.id] = provNum(c); });
    list.forEach(function (e) {
      if (!allow(e[0])) return;
      if (own(d.chnum, e[0]) || own(cand, 'k' + e[0])) { res.skipped.kept++; return; }
      cand['k' + e[0]] = e[1]; order.push(e[0]);
    });
    // Who shows each number with the candidates applied; drop candidates on a shared number. A dropped
    // candidate falls back to its provider number, which can make the next number shared, and so on.
    // Final review (SEC-1): this used to repeat a full pass over every live channel per resolved link of
    // such a chain (3000 links x 20k channels took ~50 s in Node, on the UI thread). Now the counts are
    // built once and a worklist re-checks only the number a dropped candidate falls back to: O(live +
    // candidates). Same result: drops only ever add shown numbers, so any order reaches the same end.
    var fixed = {}, cands = {}, queue = [], n, k, b;
    function show(num) { if (num) fixed['n' + num] = (fixed['n' + num] || 0) + 1; }
    for (k in prov) if (own(prov, k)) { id = k.slice(1); if (!own(d.chnum, id) && !own(cand, k)) show(prov[k]); }
    for (k in d.chnum) if (own(d.chnum, k)) show(d.chnum[k]);
    for (i = 0; i < order.length; i++) {
      n = cand['k' + order[i]];
      if (!n) continue;
      b = 'n' + n;
      if (!cands[b]) { cands[b] = []; queue.push(b); }
      cands[b].push(order[i]);
    }
    while (queue.length) {
      b = queue.pop();
      var cs = cands[b], f = fixed[b] || 0;
      if (!cs || !cs.length || f + cs.length < 2) continue;
      // A number shown here already keeps its channel; two imported channels on one number: the first wins.
      var keep = f ? 0 : 1;
      for (i = keep; i < cs.length; i++) {
        id = cs[i];
        delete cand['k' + id]; res.skipped.kept++;
        n = own(prov, 'k' + id) ? prov['k' + id] : 0;
        if (n) { show(n); if (cands['n' + n] && cands['n' + n].length) queue.push('n' + n); }
      }
      cands[b] = cs.slice(0, keep);
    }
    var nn = 0;
    for (i = 0; i < order.length; i++) if (own(cand, 'k' + order[i])) { d.chnum[order[i]] = cand['k' + order[i]]; nn++; }
    return nn;
  }

  function pruneProgress(p, max) {
    var ids = keysOf(p);
    if (ids.length <= max) return;
    ids.sort(function (a, b) { return p[a].ts - p[b].ts; });
    for (var i = 0; i < ids.length - max; i++) delete p[ids[i]];
  }

  function normName(s) { return String(s).replace(/\s+/g, ' ').replace(/^ | $/g, '').toLowerCase(); }
  function mergeColls(lib, key, prefix, list, allow, res, part) {
    var mine = lib.data[key], n = 0;
    list.forEach(function (c) {
      var ids = c.ids.filter(function (id) { return allow(id); });
      if (c.ids.length && !ids.length) return; // every title was filtered out (Kids rules, limits): no empty copy
      // The same list: same name (or an earlier 'Name (2)' import of it) with a title in common; else
      // the same name where either list is empty. Importing one code twice therefore adds nothing.
      var same = null, want = normName(c.name), i;
      for (i = 0; i < mine.length && !same; i++) {
        var nm = normName(mine[i].name), base = nm.replace(/ \(\d+\)$/, '');
        // A long name was shortened to fit ' (2)': its base is then the start of the imported name.
        var cut = base !== nm && nm.length >= LIMITS.name - 1 && want.indexOf(base) === 0;
        if ((nm === want || base === want || cut) && overlap(mine[i].ids, ids)) same = mine[i];
      }
      for (i = 0; i < mine.length && !same; i++) if (normName(mine[i].name) === want && (!mine[i].ids.length || !ids.length)) same = mine[i];
      if (same) {
        var have = {}, added = 0;
        same.ids.forEach(function (id) { have['k' + id] = 1; });
        for (var j = 0; j < ids.length; j++) {
          if (have['k' + ids[j]]) continue;
          if (same.ids.length >= LIMITS.collItems) { res.skipped.full += ids.length - j; break; }
          same.ids.push(ids[j]); have['k' + ids[j]] = 1; added++;
        }
        if (added && c.ts > same.ts) same.ts = c.ts;
        return;
      }
      if (mine.length >= LIMITS.coll) { res.skipped.full++; return; }
      var name = freeName(mine, c.name);
      var nc = { id: prefix + U.hash(name + '|' + c.ts + '|' + mine.length).slice(0, 7), name: name, ids: dedupe(ids).slice(0, LIMITS.collItems), ts: c.ts };
      while (findId(mine, nc.id)) nc.id += 'x';
      mine.push(nc); n++;
    });
    res.added[part] = (res.added[part] || 0) + n;
    lib.touch(key);
  }
  function overlap(a, b) { var s = {}; a.forEach(function (id) { s['k' + id] = 1; }); for (var i = 0; i < b.length; i++) if (s['k' + b[i]]) return true; return false; }
  function dedupe(a) { var s = {}, out = []; a.forEach(function (id) { if (!s['k' + id]) { s['k' + id] = 1; out.push(id); } }); return out; }
  function findId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return true; return false; }
  // 'Name (2)', 'Name (3)'…: the base is shortened so the whole name keeps the length limit.
  function freeName(list, name) {
    function taken(nm) { for (var i = 0; i < list.length; i++) if (normName(list[i].name) === normName(nm)) return true; return false; }
    if (!taken(name)) return name;
    for (var k = 2; k < 100; k++) {
      var suf = ' (' + k + ')', nm = name.slice(0, LIMITS.name - suf.length).replace(/ $/, '') + suf;
      if (!taken(nm)) return nm;
    }
    return name.slice(0, LIMITS.name - 6) + ' (' + U.hash(name).slice(0, 3) + ')';
  }

  /* ---------- text encoding ---------- */
  function env0() { return isNode ? global : root; }
  function canGzip(env) {
    env = env || env0();
    try {
      return typeof env.CompressionStream === 'function' && typeof env.DecompressionStream === 'function' && typeof env.Response === 'function' &&
        typeof env.Uint8Array === 'function' && !!new env.CompressionStream('gzip');
    } catch (e) { return false; }
  }
  // Bytes (array of 0-255) <-> Crockford base32: digits and capital letters without I, L, O and U.
  // Chosen for typing on a TV remote: no capitals vs small letters to tell apart (input is
  // case-insensitive), no 0/O or 1/I/L confusion (O reads as 0; I and L read as 1), no symbols.
  // About 20% longer than base64, but every character is on the on-screen keyboard's first layer.
  var B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  function b32(bytes) {
    var out = [], acc = 0, bits = 0;
    for (var i = 0; i < bytes.length; i++) {
      acc = ((acc & 0xff) << 8) | bytes[i]; bits += 8;
      while (bits >= 5) { bits -= 5; out.push(B32.charAt((acc >> bits) & 31)); }
    }
    if (bits > 0) out.push(B32.charAt((acc << (5 - bits)) & 31));
    return out.join('');
  }
  var B32I = {};
  for (var bi = 0; bi < B32.length; bi++) B32I[B32.charAt(bi)] = bi;
  B32I.O = 0; B32I.I = 1; B32I.L = 1;
  function unb32(s) {
    var out = [], acc = 0, bits = 0;
    s = s.toUpperCase();
    for (var i = 0; i < s.length; i++) {
      var v = B32I[s.charAt(i)];
      if (v === undefined) throw TErr('corrupt');
      acc = ((acc & 0xff) << 5) | v; bits += 5;
      if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); }
    }
    return out;
  }
  function utf8(s) {
    var b = unescape(encodeURIComponent(s)), out = new Array(b.length);
    for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  }
  function fromUtf8(bytes) {
    var parts = [];
    for (var i = 0; i < bytes.length; i += 8192) parts.push(String.fromCharCode.apply(null, bytes.slice(i, i + 8192)));
    try { return decodeURIComponent(escape(parts.join(''))); } catch (e) { throw TErr('corrupt'); }
  }

  // Runs bytes through a (De)CompressionStream; cb(err, bytes as a plain array). Output capped at max.
  function pipe(env, Stream, bytes, max, cb) {
    var done = false;
    function finish(err, v) { if (done) return; done = true; cb(err, v); }
    try {
      var reader = new env.Response(new env.Uint8Array(bytes)).body.pipeThrough(new Stream('gzip')).getReader(), out = [];
      var pump = function () {
        reader.read().then(function (r) {
          if (done) return;
          if (r.done) return finish(null, out);
          for (var i = 0; i < r.value.length; i++) out.push(r.value[i]);
          if (out.length > max) { try { reader.cancel(); } catch (e) { /* ignore */ } return finish(TErr('size')); }
          pump();
        }, function () { finish(TErr('corrupt')); });
      };
      pump();
    } catch (e) { finish(TErr('corrupt')); }
  }

  // encode(payload, {gzip}, cb(err, code)). gzip is used only where the engine has CompressionStream.
  // err.code: 'size' (the code would be longer than decode() accepts: choose fewer parts) or 'corrupt'
  // (text that cannot be written as UTF-8). Never a code that decode() would refuse for its size.
  function encode(payload, opts, cb, env) {
    opts = opts || {}; env = env || env0();
    var json, sum, bytes;
    try {
      json = JSON.stringify(payload);
      if (json.length > LIMITS.json) return cb(TErr('size'));
      sum = U.hash(json).toUpperCase(); bytes = utf8(json);
    } catch (e) { return cb(TErr('corrupt')); }
    function done(code) { cb(code.length > LIMITS.code ? TErr('size') : null, code.length > LIMITS.code ? undefined : code); }
    var plain = function () { return MAGIC + 'P' + sum + b32(bytes); };
    // Base32 makes 8 characters from 5 bytes: a payload this big can never fit, so do not build it.
    if (!opts.gzip || !canGzip(env)) return bytes.length * 8 / 5 + 13 > LIMITS.code ? cb(TErr('size')) : done(plain());
    pipe(env, env.CompressionStream, bytes, LIMITS.json * 2, function (err, z) {
      if (err) return bytes.length * 8 / 5 + 13 > LIMITS.code ? cb(TErr('size')) : done(plain()); // fall back to a plain code
      done(MAGIC + 'Z' + sum + b32(z));
    });
  }

  // decode(text, cb(err, parsed), now, env): err.code is one of format, version, checksum, size,
  // corrupt, type, gzip_unsupported.
  function decode(text, cb, now, env) {
    env = env || env0();
    var done = false;
    function finish(err, v) { if (done) return; done = true; cb(err, v); }
    if (typeof text !== 'string') return finish(TErr('format'));
    if (text.length > LIMITS.code * 2) return finish(TErr('size'));
    var s = text.replace(/\s+/g, '');
    if (s.length > LIMITS.code) return finish(TErr('size'));
    // The header as typed on the code keyboard: 1 or L for the I, O / I / L for a 0 / 1 version digit.
    var head = s.slice(0, 4).toUpperCase().replace(/^[1L]/, 'I');
    head = head.slice(0, 3) + head.charAt(3).replace('O', '0').replace(/[IL]/, '1');
    if (!/^ITV\d$/.test(head)) return finish(TErr('format'));
    if (head !== MAGIC) return finish(TErr('version'));
    var mode = s.charAt(4).toUpperCase(), sum = s.slice(5, 13).toLowerCase().replace(/o/g, '0').replace(/[il]/g, '1'), body = s.slice(13);
    if ((mode !== 'P' && mode !== 'Z') || !/^[0-9a-f]{8}$/.test(sum) || !body) return finish(TErr('format'));
    var bytes;
    try { bytes = unb32(body); } catch (e) { return finish(e); }
    function fromJson(json) {
      if (json.length > LIMITS.json) return finish(TErr('size'));
      if (U.hash(json) !== sum) return finish(TErr('checksum'));
      var o;
      try { o = JSON.parse(json); } catch (e) { return finish(TErr('corrupt')); }
      try { finish(null, parse(o, now)); } catch (e2) { finish(e2.code ? e2 : TErr('type')); }
    }
    if (mode === 'P') {
      if (bytes.length > LIMITS.json * 4) return finish(TErr('size'));
      var json;
      try { json = fromUtf8(bytes); } catch (e) { return finish(e); }
      return fromJson(json);
    }
    if (!canGzip(env)) return finish(TErr('gzip_unsupported'));
    pipe(env, env.DecompressionStream, bytes, LIMITS.json * 4, function (err, out) {
      if (err) return finish(err);
      var j;
      try { j = fromUtf8(out); } catch (e) { return finish(e); }
      fromJson(j);
    });
  }

  // The code in groups of four characters, `perLine` groups to a line (for reading and typing).
  function groups(code, perLine) {
    perLine = perLine || 8;
    var g = [], lines = [];
    for (var i = 0; i < code.length; i += 4) g.push(code.slice(i, i + 4));
    for (var j = 0; j < g.length; j += perLine) lines.push(g.slice(j, j + perLine).join(' '));
    return lines;
  }

  var api = { VERSION: VERSION, LIMITS: LIMITS, PARTS: PARTS, DEFAULT_PARTS: DEFAULT_PARTS, build: build, counts: counts, parse: parse, summary: summary,
    merge: merge, encode: encode, decode: decode, groups: groups, canGzip: canGzip, idOk: idOk, b32: b32, unb32: unb32, utf8: utf8, fromUtf8: fromUtf8 };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.transfer = api; }
})(this);
