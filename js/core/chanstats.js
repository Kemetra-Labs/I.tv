/*
 * Per-profile channel watch time by time of day (round 9). Local and explainable: minutes of live
 * playback per channel in four local-time buckets (morning 05-12, afternoon 12-17, evening 17-22,
 * night 22-05), decaying exponentially (mean life 30 days), so old habits fade. Bounded: at most
 * MAX_CHANNELS channels, the least watched leave first; values are rounded to 0.1 minute.
 * Pure functions over a plain object {v: 1, ch: {channelId: {m: [4 numbers], t: lastUpdateMs}}},
 * so the Library stores it as JSON and Node tests can drive it with fixed clocks.
 */
(function (root) {
  'use strict';

  var MAX_CHANNELS = 100, TAU_MS = 30 * 86400000, MIN_KEEP = 0.2, BUCKET_CAP = 50000;
  var BUCKETS = ['morning', 'afternoon', 'evening', 'night'];

  // 0 morning (05-12), 1 afternoon (12-17), 2 evening (17-22), 3 night (22-05); local time of the TV.
  function bucketOf(ts) {
    var h = new Date(ts).getHours();
    return h >= 5 && h < 12 ? 0 : h >= 12 && h < 17 ? 1 : h >= 17 && h < 22 ? 2 : 3;
  }
  function empty() { return { v: 1, ch: {} }; }
  function num(x) { x = +x; return isFinite(x) && x > 0 ? Math.min(x, BUCKET_CAP) : 0; }

  // Saved data is checked on load: anything malformed is dropped, the bounds are enforced.
  function clean(d) {
    var out = empty();
    if (!d || typeof d !== 'object' || !d.ch || typeof d.ch !== 'object') return out;
    for (var id in d.ch) {
      if (!Object.prototype.hasOwnProperty.call(d.ch, id)) continue;
      var e = d.ch[id];
      if (!e || Object.prototype.toString.call(e.m) !== '[object Array]' || e.m.length !== 4) continue;
      var m = [num(e.m[0]), num(e.m[1]), num(e.m[2]), num(e.m[3])];
      if (m[0] + m[1] + m[2] + m[3] <= 0) continue;
      out.ch[id] = { m: m, t: +e.t > 0 ? +e.t : 0 };
    }
    trim(out, 0);
    return out;
  }

  function factor(from, now) { return from > 0 && now > from ? Math.exp(-(now - from) / TAU_MS) : 1; }
  // The entry's minutes as of `now` (not stored: reading never writes).
  function decayed(e, now) {
    var f = factor(e.t, now);
    return [e.m[0] * f, e.m[1] * f, e.m[2] * f, e.m[3] * f];
  }
  function total(m) { return m[0] + m[1] + m[2] + m[3]; }
  function r1(x) { return Math.round(x * 10) / 10; }

  // Keep at most MAX_CHANNELS: drop faded entries, then the least watched (as of now).
  function trim(d, now) {
    var ids = [], tot = {};
    for (var id in d.ch) if (Object.prototype.hasOwnProperty.call(d.ch, id)) {
      tot[id] = total(now ? decayed(d.ch[id], now) : d.ch[id].m);
      if (tot[id] < MIN_KEEP && now) { delete d.ch[id]; continue; }
      ids.push(id);
    }
    if (ids.length <= MAX_CHANNELS) return;
    ids.sort(function (a, b) { return tot[a] - tot[b]; });
    for (var i = 0; i < ids.length - MAX_CHANNELS; i++) delete d.ch[ids[i]];
  }

  // Adds minutes of watching channel `id` at time `now`. Returns d.
  function add(d, id, minutes, now) {
    if (!d || !id || !(minutes > 0)) return d;
    var e = Object.prototype.hasOwnProperty.call(d.ch, id) ? d.ch[id] : null, b = bucketOf(now);
    var m = e ? decayed(e, now) : [0, 0, 0, 0];
    m[b] += minutes;
    d.ch[id] = { m: [r1(Math.min(m[0], BUCKET_CAP)), r1(Math.min(m[1], BUCKET_CAP)), r1(Math.min(m[2], BUCKET_CAP)), r1(Math.min(m[3], BUCKET_CAP))], t: now };
    var n = 0;
    for (var k in d.ch) if (Object.prototype.hasOwnProperty.call(d.ch, k)) n++;
    if (n > MAX_CHANNELS) trim(d, now);
    return d;
  }

  // Every channel with its decayed minutes: [{id, m: [4], total, top: bucket index with most minutes, share}].
  function entries(d, now) {
    var out = [];
    if (!d || !d.ch) return out;
    for (var id in d.ch) if (Object.prototype.hasOwnProperty.call(d.ch, id)) {
      var m = decayed(d.ch[id], now), tt = total(m), top = 0;
      for (var b = 1; b < 4; b++) if (m[b] > m[top]) top = b;
      if (tt > 0) out.push({ id: id, m: m, total: tt, top: top, share: tt ? m[top] / tt : 0 });
    }
    return out;
  }

  /*
   * "Your channels now": channels watched at least `min` minutes (decayed) in the current time-of-day
   * bucket, most watched in that bucket first. opts: {min (default 3), limit (default 20), ok(id)}.
   */
  function now(d, at, opts) {
    opts = opts || {};
    var b = bucketOf(at), min = opts.min != null ? opts.min : 3, list = entries(d, at).filter(function (e) {
      return e.m[b] >= min && (!opts.ok || opts.ok(e.id));
    });
    list.sort(function (x, y) { return y.m[b] - x.m[b] || y.total - x.total || (x.id < y.id ? -1 : 1); });
    return list.slice(0, opts.limit || 20).map(function (e) { e.bucket = b; return e; });
  }

  // "Most watched": every channel with at least `min` decayed minutes in total, most first.
  function most(d, at, opts) {
    opts = opts || {};
    var min = opts.min != null ? opts.min : 1;
    var list = entries(d, at).filter(function (e) { return e.total >= min && (!opts.ok || opts.ok(e.id)); });
    list.sort(function (x, y) { return y.total - x.total || (x.id < y.id ? -1 : 1); });
    return opts.limit ? list.slice(0, opts.limit) : list;
  }

  // Why a channel is listed: {bucket: 'evening'} when one time of day holds at least half of the
  // minutes, else {bucket: ''} ("you often watch this").
  function reason(e) {
    if (!e) return null;
    return { bucket: e.share >= 0.5 ? BUCKETS[e.top] : '', minutes: Math.round(e.total) };
  }

  function count(d) { var n = 0; if (d && d.ch) for (var k in d.ch) if (Object.prototype.hasOwnProperty.call(d.ch, k)) n++; return n; }

  var api = { bucketOf: bucketOf, empty: empty, clean: clean, add: add, entries: entries, now: now, most: most, reason: reason, count: count,
    BUCKETS: BUCKETS, MAX_CHANNELS: MAX_CHANNELS, TAU_MS: TAU_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.chanstats = api; }
})(this);
