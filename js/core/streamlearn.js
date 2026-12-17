/*
 * Source learning (lane C1): which backup source of a channel has actually worked on this TV, per profile.
 * Local, bounded and explainable. It only orders the BACKUPS of a live station: the source the viewer chose
 * always plays first, a manual pick is never reordered, and nothing here opens a stream or probes one. Evidence
 * comes only from sequential playback the viewer started (first picture, a failure that is the stream's own, a
 * buffering episode). Offline and cancelled attempts are not evidence.
 *
 * Sources are keyed by a 32-bit FNV-1a hash of the URL, never the URL: provider addresses can carry the login,
 * and nothing stored or shown here can be turned back into one. A hash collision only blends two sources' counts.
 * State: {v: 1, s: {hash: {ok, bad, stall, t}}}, counts decay with a 14-day mean life, at most MAX sources kept
 * (the stalest leave first). Pure functions with an injected clock, so Node tests drive them deterministically.
 */
(function (root) {
  'use strict';

  var MAX = 200, TAU_MS = 14 * 86400000, MIN_SAMPLES = 3, MARGIN = 0.1, STALL_WEIGHT = 0.25, CAP = 1000;

  function empty() { return { v: 1, s: {} }; }
  function key(url) {
    var h = 0x811c9dc5, s = String(url || '');
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
    return ('00000000' + h.toString(16)).slice(-8);
  }
  function num(x) { x = +x; return isFinite(x) && x > 0 ? Math.min(x, CAP) : 0; }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // Saved data is checked on load: malformed entries are dropped, the bound is enforced.
  function clean(d) {
    var out = empty();
    if (!d || typeof d !== 'object' || !d.s || typeof d.s !== 'object') return out;
    for (var k in d.s) {
      if (!own(d.s, k) || !/^[0-9a-f]{8}$/.test(k)) continue;
      var e = d.s[k];
      if (!e || typeof e !== 'object') continue;
      var r = { ok: num(e.ok), bad: num(e.bad), stall: num(e.stall), t: +e.t > 0 ? +e.t : 0 };
      if (r.ok + r.bad + r.stall > 0) out.s[k] = r;
    }
    trim(out);
    return out;
  }
  function trim(st) {
    var keys = Object.keys(st.s);
    if (keys.length <= MAX) return;
    keys.sort(function (a, b) { return st.s[a].t - st.s[b].t || (a < b ? -1 : 1); });
    for (var i = 0; i < keys.length - MAX; i++) delete st.s[keys[i]];
  }
  function factor(from, now) { return from > 0 && now > from ? Math.exp(-(now - from) / TAU_MS) : 1; }
  function decayed(e, now) {
    var f = factor(e.t, now);
    return { ok: e.ok * f, bad: e.bad * f, stall: e.stall * f };
  }

  // type: 'ok' (first picture), 'bad' (the stream failed), 'stall' (a buffering episode). Returns true when stored.
  function record(st, url, type, now) {
    if (!url || (type !== 'ok' && type !== 'bad' && type !== 'stall')) return false;
    var k = key(url), e = own(st.s, k) ? st.s[k] : (st.s[k] = { ok: 0, bad: 0, stall: 0, t: now });
    var d = decayed(e, now);
    e.ok = Math.min(CAP, d.ok); e.bad = Math.min(CAP, d.bad); e.stall = Math.min(CAP, d.stall);
    e[type] = Math.min(CAP, e[type] + 1);
    e.t = now;
    trim(st);
    return true;
  }

  // Reliability 0..1 with a Laplace prior, or null while there is too little recent evidence (cold start).
  function score(st, url, now) {
    var k = key(url);
    if (!own(st.s, k)) return null;
    var d = decayed(st.s[k], now), n = d.ok + d.bad + d.stall;
    if (n < MIN_SAMPLES) return null;
    return (d.ok + 1) / (d.ok + d.bad + d.stall * STALL_WEIGHT + 2);
  }

  /*
   * Order for urls: index 0 (the source the viewer chose) never moves. Backups with a score clearly above or below
   * neutral (0.5 +- MARGIN) move up or down; unknown ones and near-neutral ones keep their given relative order.
   * Deterministic: ties keep the original index. Returns {urls, order, moved}.
   */
  function rank(st, urls, now) {
    var n = urls.length, rest = [], i;
    for (i = 1; i < n; i++) {
      var sc = score(st, urls[i], now), eff = sc == null || Math.abs(sc - 0.5) < MARGIN ? 0.5 : sc;
      rest.push({ i: i, eff: eff });
    }
    rest.sort(function (a, b) { return b.eff - a.eff || a.i - b.i; });
    var order = n ? [0] : [];
    for (i = 0; i < rest.length; i++) order.push(rest[i].i);
    var moved = false;
    for (i = 0; i < order.length; i++) if (order[i] !== i) moved = true;
    return { order: order, urls: order.map(function (j) { return urls[j]; }), moved: moved };
  }

  // What the viewer can be told about one source, with real counts only (null when nothing is known).
  function reason(st, url, now) {
    var k = key(url);
    if (!own(st.s, k)) return null;
    var d = decayed(st.s[k], now);
    return { ok: Math.round(d.ok), bad: Math.round(d.bad), stall: Math.round(d.stall), known: score(st, url, now) != null };
  }

  var api = { empty: empty, clean: clean, key: key, record: record, score: score, rank: rank, reason: reason,
    MAX: MAX, MIN_SAMPLES: MIN_SAMPLES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.streamlearn = api; }
})(typeof window !== 'undefined' ? window : this);
