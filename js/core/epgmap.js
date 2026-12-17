/*
 * Manual guide matching (lane C3, "Smart EPG repair"): the viewer's own, opt-in link from one live channel to
 * one guide channel, kept per profile. The automatic matching in js/core/xmltv.js is unchanged and stays the
 * default; an override only wins for the channel it was made for, and only while it still checks out.
 *
 * Honesty and safety rules, all enforced here (pure functions, no storage, no clock unless passed in):
 *  - The viewer picks the guide channel by its display name and sees a preview of what the guide really
 *    holds (now / next, or "no programmes") before anything is saved. Nothing is guessed, ranked into
 *    place or applied silently; no programme data is ever made up.
 *  - A mapping belongs to one live channel id (which carries its source id), to that source, and to a hash of
 *    that source's host. If the source or the provider behind it changes, the mapping stops applying.
 *  - Only a live channel the caller says is allowed (not hidden, not adult, not Kids-blocked) can be mapped; with
 *    no `allowed` function nothing is allowed. Guide channels and programmes that read as adult are not offered
 *    while adult content is hidden.
 *  - An override applies only when its guide channel is still in the guide, still carries the name it had when
 *    it was chosen, and has programmes. The `allowed` gate and the adult-name rule are checked again every time
 *    an override is applied or listed (not only when it was saved), so a mapping saved earlier stops applying
 *    after Hide adult is turned on, the channel becomes hidden / Kids-blocked, or the profile becomes Kids. Otherwise the channel simply falls back to the automatic match and the
 *    override is reported as unresolved (Health Center) so the viewer can fix, keep or remove it.
 *  - Stored per profile as {v: 1, m: {'c:<channel id>': {g, n, s, p, t, ts}}}: the guide channel id and display
 *    name (guide data), the channel's source id and provider hash, a short channel title for the Health Center
 *    and a time. Never an address, a login or a programme. Keys are prefixed so no id can be a prototype key.
 *    Bounded (MAX), cleaned on load: malformed entries are dropped, the newest are kept.
 * ES5 only.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;
  var XMLTV = null, CH = null, TT = null;
  function libs() {
    if (XMLTV) return;
    XMLTV = isNode ? require('./xmltv.js') : root.ITV.xmltv;
    CH = isNode ? require('./channels.js') : root.ITV.channels;
    TT = isNode ? require('./titles.js') : root.ITV.titles;
  }

  var MAX = 300, ID_MAX = 160, NAME_MAX = 100, TITLE_MAX = 60, SRC_MAX = 80, QUERY_MAX = 60, RESULTS_MAX = 40, PREFIX = 'c:';
  var ADULT = /(\b(adult|xxx|porn)|18\+|\u0644\u0644\u0643\u0628\u0627\u0631)/i; // the app's adult-name rule (app.hidden)

  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function isObj(v) { return !!v && typeof v === 'object' && Object.prototype.toString.call(v) !== '[object Array]'; }
  function empty() { return { v: 1, m: {} }; }
  // A short single-line display string: control characters and line breaks become spaces, runs collapse, cut at max.
  function sane(s, max) {
    return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }
  function plainId(v, max) { return typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(v); }
  // A guide id is whatever the guide wrote, but never an address (an id like that could carry a login).
  function guideIdOk(v) { return plainId(v, ID_MAX) && v.indexOf('://') < 0; }
  function adultName(s) { return ADULT.test(String(s || '')); }

  function recOk(chId, r) {
    return isObj(r) && guideIdOk(r.g) && typeof r.n === 'string' && plainId(r.s, SRC_MAX) && typeof r.p === 'string' && chId.indexOf(r.s + ':') === 0;
  }
  function cleanRec(r) { return { g: r.g, n: sane(r.n, NAME_MAX), s: r.s, p: sane(r.p, 16), t: sane(r.t, TITLE_MAX), ts: isFinite(+r.ts) && +r.ts > 0 ? +r.ts : 0 }; }

  // Saved data is checked on load; anything malformed is dropped and the bound is enforced (newest kept).
  function clean(d) {
    var out = empty();
    if (!isObj(d) || !isObj(d.m)) return out;
    var ks = Object.keys(d.m), list = [];
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i];
      if (k.indexOf(PREFIX) !== 0) continue;
      var chId = k.slice(PREFIX.length), r = d.m[k];
      if (!plainId(chId, 200) || !recOk(chId, r)) continue;
      list.push({ k: k, r: cleanRec(r) });
    }
    list.sort(function (a, b) { return b.r.ts - a.r.ts || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0); });
    for (var j = 0; j < list.length && j < MAX; j++) out.m[list[j].k] = list[j].r;
    return out;
  }

  function count(st) { return st && isObj(st.m) ? Object.keys(st.m).length : 0; }
  // The saved record of one live channel, only for that channel's own source.
  function get(st, ch) {
    if (!st || !ch || typeof ch.id !== 'string' || !own(st.m, PREFIX + ch.id)) return null;
    var r = st.m[PREFIX + ch.id];
    return r && r.s === ch.sourceId ? r : null;
  }
  function getById(st, chId) { return st && typeof chId === 'string' && own(st.m, PREFIX + chId) ? st.m[PREFIX + chId] : null; }
  function ids(st) {
    var out = [], ks = st && isObj(st.m) ? Object.keys(st.m) : [];
    for (var i = 0; i < ks.length; i++) out.push(ks[i].slice(PREFIX.length));
    return out;
  }
  // Plain code-unit order (same as the default sort, spelled out: deterministic and explicit).
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

  // Guide channel ids the overrides point at (the guide download keeps their programmes).
  function wantedIds(st) {
    var out = [], seen = Object.create(null), ks = st && isObj(st.m) ? Object.keys(st.m) : [];
    for (var i = 0; i < ks.length; i++) { var g = st.m[ks[i]].g; if (!seen[g]) { seen[g] = 1; out.push(g); } }
    return out.sort(cmp);
  }

  function eligible(ch, opts) {
    if (!ch || ch.kind !== 'live' || typeof ch.id !== 'string' || typeof ch.sourceId !== 'string' || !ch.sourceId) return 'not_live';
    if (ch.id.indexOf(ch.sourceId + ':') !== 0 || ch.id.length > 200 || ch.sourceId.length > SRC_MAX) return 'not_live';
    if (!opts || typeof opts.allowed !== 'function' || !opts.allowed(ch)) return 'blocked'; // fail closed
    return '';
  }
  function providerOf(ch, opts) { var p = opts && typeof opts.provider === 'function' ? opts.provider(ch) : ''; return sane(p, 16); }

  /*
   * set(st, ch, guideChannelId, opts) -> {ok, reason, prev, rec}
   * opts: {guide, allowed(ch), provider(ch), hideAdult (default true), now}
   * reasons: not_live, blocked, no_guide, bad_id, adult_guide, full. The guide's own display name is
   * recorded (never a caller-supplied one). prev is what to pass to restore() to undo.
   */
  function set(st, ch, guideId, opts) {
    opts = opts || {};
    var why = eligible(ch, opts);
    if (why) return { ok: false, reason: why };
    var guide = opts.guide;
    if (!guideIdOk(guideId)) return { ok: false, reason: 'bad_id' };
    if (!guide || !isObj(guide.channels) || !own(guide.channels, guideId) || !guide.channels[guideId] || !sane(guide.channels[guideId].name, NAME_MAX)) return { ok: false, reason: 'no_guide' };
    var gname = sane(guide.channels[guideId].name, NAME_MAX);
    if (opts.hideAdult !== false && adultName(gname)) return { ok: false, reason: 'adult_guide' };
    var key = PREFIX + ch.id, prev = own(st.m, key) ? st.m[key] : null;
    if (!prev && count(st) >= MAX) return { ok: false, reason: 'full' };
    var rec = { g: guideId, n: gname, s: ch.sourceId, p: providerOf(ch, opts), t: sane(ch.title, TITLE_MAX), ts: opts.now || Date.now() };
    st.m[key] = rec;
    return { ok: true, prev: prev, rec: rec };
  }
  // Back to the automatic match for one channel; returns what was there (for undo) or null.
  function remove(st, chId) {
    var key = PREFIX + chId;
    if (typeof chId !== 'string' || !own(st.m, key)) return null;
    var prev = st.m[key];
    delete st.m[key];
    return prev;
  }
  // Undo: put back what set() / remove() returned as prev (null: there was nothing before).
  function restore(st, chId, prev) {
    if (!prev) { remove(st, chId); return true; }
    if (!plainId(chId, 200) || !recOk(chId, prev)) return false;
    var key = PREFIX + chId;
    if (!own(st.m, key) && count(st) >= MAX) return false;
    st.m[key] = cleanRec(prev);
    return true;
  }
  function reset(st) { var n = count(st); st.m = {}; return n; }
  // The viewer reviewed a renamed guide channel and keeps it: adopt its current name.
  // opts.hideAdult (default true): a renamed guide channel that reads as adult is refused.
  function accept(st, chId, guide, opts) {
    var r = getById(st, chId);
    if (!r || !guide || !isObj(guide.channels) || !own(guide.channels, r.g) || !guide.channels[r.g]) return false;
    var n = sane(guide.channels[r.g].name, NAME_MAX);
    if (!n) return false;
    if (!opts || opts.hideAdult !== false) { if (adultName(n)) return false; }
    r.n = n;
    return true;
  }

  /* ---------- does an override still check out? ---------- */
  function hasProgrammes(guide, g) { return !!guide && isObj(guide.programmes) && own(guide.programmes, g) && !!guide.programmes[g] && guide.programmes[g].length > 0; }
  function hasChannels(guide) {
    if (!guide || !isObj(guide.channels)) return false;
    for (var k in guide.channels) if (own(guide.channels, k)) return true;
    return false;
  }
  function sameName(a, b) { return U.normalize(a) === U.normalize(b); }
  /*
   * check(rec, guide, ch, opts) -> 'ok' | 'blocked' | 'adult_guide' | 'no_guide' | 'missing_guide' | 'renamed' | 'no_programmes' | 'other_provider'
   * Only 'ok' is applied. ch may be null (the channel left the list; the caller reports that itself). With a channel,
   * opts.allowed(ch) must say yes (fail closed) and, unless opts.hideAdult === false, neither the saved nor the current
   * guide name may read as adult: both are decided now, not when the match was saved.
   */
  function check(rec, guide, ch, opts) {
    if (ch && (!opts || typeof opts.allowed !== 'function' || !opts.allowed(ch))) return 'blocked';
    if ((!opts || opts.hideAdult !== false) && adultName(rec.n)) return 'adult_guide';
    if (ch && rec.p && providerOf(ch, opts) !== rec.p) return 'other_provider';
    if (!guide || !isObj(guide.channels)) return 'no_guide';
    if (!hasChannels(guide)) return 'no_guide';
    if (!own(guide.channels, rec.g) || !guide.channels[rec.g]) return 'missing_guide';
    var cur = sane(guide.channels[rec.g].name, NAME_MAX);
    if ((!opts || opts.hideAdult !== false) && adultName(cur)) return 'adult_guide';
    if (rec.n && !sameName(sane(rec.n, NAME_MAX), cur)) return 'renamed';
    return hasProgrammes(guide, rec.g) ? 'ok' : 'no_programmes';
  }
  // The guide channel id to use for this channel, or '' (the automatic match decides).
  function resolve(st, guide, item, opts) {
    var r = get(st, item);
    if (!r) return '';
    return check(r, guide, item, opts) === 'ok' ? r.g : '';
  }

  /*
   * report(st, guide, lookup, opts) -> {rows: [{chId, state, title, guideName, guideCurrent}], hidden: n}
   * lookup(chId) -> the live channel or null (removed from the lists). states: ok, no_guide, missing_guide, renamed,
   * no_programmes, other_provider, channel_gone. A channel that exists but is not allowed (hidden, adult, Kids) is
   * left out entirely and only counted in `hidden`, and so is a match with an adult-looking guide name while adult is hidden; a removed channel shows its saved title unless that reads as adult.
   */
  function report(st, guide, lookup, opts) {
    opts = opts || {};
    var rows = [], hidden = 0, all = ids(st).sort(cmp);
    for (var i = 0; i < all.length; i++) {
      var chId = all[i], r = getById(st, chId), ch = lookup ? lookup(chId) : null, state, title;
      if (ch) {
        if (typeof opts.allowed !== 'function' || !opts.allowed(ch)) { hidden++; continue; }
        if (ch.sourceId !== r.s) state = 'other_provider';
        else state = check(r, guide, ch, opts);
        title = sane(ch.title, TITLE_MAX);
      } else {
        state = 'channel_gone';
        title = r.t && !adultName(r.t) && opts.hideAdult !== false ? r.t : '';
      }
      var gc = guide && isObj(guide.channels) && own(guide.channels, r.g) && guide.channels[r.g] ? sane(guide.channels[r.g].name, NAME_MAX) : '';
      // A match whose guide name reads as adult (saved or now) is not listed while adult is hidden.
      if (state === 'adult_guide' || (opts.hideAdult !== false && (adultName(r.n) || adultName(gc)))) { hidden++; continue; }
      rows.push({ chId: chId, state: state, title: title, guideName: r.n, guideCurrent: gc });
    }
    return { rows: rows, hidden: hidden };
  }
  // Guide channel ids the overrides point at that the loaded guide was not made with: no programmes kept for them and
  // not recorded as asked for (guide.extra, set by sources.loadEpg). A guide download would be needed for these.
  function uncovered(st, guide) {
    var w = wantedIds(st), ex = guide && Object.prototype.toString.call(guide.extra) === '[object Array]' ? guide.extra : [], out = [];
    for (var i = 0; i < w.length; i++) if (!hasProgrammes(guide, w[i]) && ex.indexOf(w[i]) < 0) out.push(w[i]);
    return out;
  }
  // Rows that need the viewer. A guide that is not loaded is not counted: the guide problems already say so.
  function unresolved(rep) { var n = 0; for (var i = 0; i < rep.rows.length; i++) if (rep.rows[i].state !== 'ok' && rep.rows[i].state !== 'no_guide') n++; return n; }

  /* ---------- search and preview of guide channels ---------- */
  // Search index per guide: one entry per guide channel with a display name, built once.
  function indexOf(guide) {
    libs();
    var cached = guide._emIdx;
    var ks = Object.keys(guide.channels);
    if (cached && cached.n === ks.length) return cached.list;
    var list = [];
    for (var i = 0; i < ks.length; i++) {
      var id = ks[i], c = guide.channels[id];
      if (!c || !guideIdOk(id)) continue;
      var name = sane(c.name, NAME_MAX), n = U.normalize(name);
      if (!n) continue;
      var f = TT ? TT.searchKey(n).split(TT.ALT_SEP)[0] : n;
      list.push({ id: id, name: name, n: n, f: f, sk: CH ? CH.nameKey(name) : n });
    }
    try { guide._emIdx = { n: ks.length, list: list }; } catch (e) { /* frozen: rebuilt next time */ }
    return list;
  }
  function queryKeys(q) {
    libs();
    var n = U.normalize(String(q == null ? '' : q).slice(0, QUERY_MAX));
    var f = TT ? TT.searchKey(n).split(TT.ALT_SEP)[0] : n;
    return { n: n, f: f, words: f.split(' ').filter(Boolean) };
  }
  /*
   * search(guide, query, opts) -> {items: [{id, name, hasProgrammes, programmes, country, quality, same}], total, more}
   * By display name only (a query of at least 2 letters); every word must appear. Names written exactly like the query
   * first, then the same name with tags stripped, then names that start with it, then the rest; channels with programmes before empty ones; then by name and id (deterministic).
   * `same` counts other guide channels with the same name (tell them apart by id / country / quality). Adult-named
   * guide channels are left out unless opts.hideAdult === false. opts.limit (default RESULTS_MAX).
   */
  function search(guide, query, opts) {
    opts = opts || {};
    var out = { items: [], total: 0, more: false };
    if (!guide || !isObj(guide.channels)) return out;
    var q = queryKeys(query);
    if (q.n.replace(/\s/g, '').length < 2 || !q.words.length) return out;
    var list = indexOf(guide), hits = [], hide = opts.hideAdult !== false, byName = Object.create(null), i, e;
    for (i = 0; i < list.length; i++) { e = list[i]; byName[e.n] = (byName[e.n] || 0) + 1; }
    for (i = 0; i < list.length; i++) {
      e = list[i];
      if (hide && adultName(e.name)) continue;
      var ok = true;
      for (var w = 0; w < q.words.length && ok; w++) if (e.f.indexOf(q.words[w]) < 0 && e.n.indexOf(q.words[w]) < 0) ok = false;
      if (!ok) continue;
      var rank = e.n === q.n ? 0 : e.f === q.f || e.sk === q.n ? 1 : e.f.indexOf(q.f) === 0 || e.n.indexOf(q.n) === 0 ? 2 : 3;
      hits.push({ e: e, rank: rank, has: hasProgrammes(guide, e.id) ? 0 : 1 });
    }
    hits.sort(function (a, b) {
      return a.rank - b.rank || a.has - b.has || (a.e.name < b.e.name ? -1 : a.e.name > b.e.name ? 1 : 0) || (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0);
    });
    out.total = hits.length;
    var limit = Math.max(1, Math.min(opts.limit || RESULTS_MAX, RESULTS_MAX));
    out.more = hits.length > limit;
    libs();
    for (i = 0; i < hits.length && i < limit; i++) {
      e = hits[i].e;
      var np = hasProgrammes(guide, e.id) ? guide.programmes[e.id].length : 0;
      out.items.push({ id: e.id, name: e.name, hasProgrammes: np > 0, programmes: np, country: XMLTV ? XMLTV.guideCountry(e.id, e.name) : '',
        quality: CH ? CH.quality({ title: e.name }) || 0 : 0, same: byName[e.n] - 1 });
    }
    return out;
  }

  /*
   * preview(guide, id, at, opts) -> {ok, id, name, hasProgrammes, loaded, programmes, now, next, hidden}
   * loaded: the guide really answered for this channel (it holds a programme list for it, or was downloaded asking for
   * it); a channel without programmes that is not loaded is "not loaded yet", only a loaded one is known to be empty.
   * What the guide really holds for that channel: the programme on at `at` and the next one (titles and times as
   * written in the guide), or nothing. With adult hiding on, a channel whose name or programme reads as adult
   * returns hidden: true and no titles. Never reads another channel, never fills a gap.
   */
  function preview(guide, id, at, opts) {
    opts = opts || {};
    var hide = opts.hideAdult !== false;
    if (!guide || !isObj(guide.channels) || !guideIdOk(id) || !own(guide.channels, id) || !guide.channels[id]) return { ok: false };
    var name = sane(guide.channels[id].name, NAME_MAX), out = { ok: true, id: id, name: name, hasProgrammes: false, loaded: false, programmes: 0, now: null, next: null, hidden: false };
    if (hide && adultName(name)) { out.hidden = true; return out; }
    if (!hasProgrammes(guide, id)) {
      out.loaded = (isObj(guide.programmes) && own(guide.programmes, id)) || (Object.prototype.toString.call(guide.extra) === '[object Array]' && guide.extra.indexOf(id) >= 0);
      return out;
    }
    out.loaded = true;
    var list = guide.programmes[id];
    out.hasProgrammes = true; out.programmes = list.length;
    at = at || Date.now();
    var idx = -1, i;
    for (i = 0; i < list.length; i++) if (list[i] && list[i].start <= at) idx = i; else break;
    function shape(p) {
      if (!p) return null;
      if (hide && (adultName(p.title) || adultName(p.category))) { out.hidden = true; return null; }
      return { title: sane(p.title, 120), start: p.start, stop: p.stop };
    }
    var nowP = idx >= 0 && list[idx].stop > at ? list[idx] : null;
    out.now = shape(nowP);
    out.next = shape(list[idx + 1] || null);
    if (out.hidden) { out.now = null; out.next = null; }
    return out;
  }

  var api = { MAX: MAX, QUERY_MAX: QUERY_MAX, RESULTS_MAX: RESULTS_MAX, empty: empty, clean: clean, count: count, get: get, getById: getById, ids: ids,
    wantedIds: wantedIds, set: set, remove: remove, restore: restore, reset: reset, accept: accept, check: check, resolve: resolve, report: report,
    unresolved: unresolved, uncovered: uncovered, hasChannels: hasChannels, search: search, preview: preview, adultName: adultName, sane: sane };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.epgmap = api; }
})(this);
