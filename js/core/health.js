/*
 * I.tv Health Center data: a local-only, bounded diagnostics recorder. Nothing leaves the TV.
 *
 * What it keeps (counters, never content):
 *   sources   per source id: type, last attempt / last success time, item counts per kind, last error
 *             class (a short code such as 'auth_failed' or 'network'; never a URL, name or login)
 *   guide     last load time, programme count, guide channels, channel match ratio
 *             (channels with guide data / channels with an epg id), compressed guides read or skipped
 *   play      failures by class, reconnects (engine retries), source switches, network waits, buffering
 *             events, start latency samples (load -> first picture; median of the last 20),
 *             unsupported-format failures per Xtream source and container (to suggest TS <-> HLS)
 *   timings   app start (scripts, boot -> Home, boot -> Home with the saved catalog), cache restore,
 *             catalog build: the last 5 samples each
 *   cache     storage estimate (navigator.storage.estimate where it exists) or an approximation
 *   days      daily counters for the last 7 days
 *   events    the last 50 events (type, class, time; no titles, no ids that embed URLs)
 *   visual    the last visual-capability measurement (js/core/visualcap.js): tier, engine,
 *             key-to-painted-focus median/p95, held-arrow dropped frames, artwork count and
 *             decoded pixel sizes in the window. Numbers and enums only, never URLs or titles.
 *   viewing   play counts per kind (live / movie / episode / catchup). Counts only, no titles, and
 *             they leave the TV only when the user opts in on the report page.
 * One localStorage key ('itv.health'), hard size bounds, writes batched. Every public method is
 * wrapped so a bug here never throws into the app. Malformed stored data is replaced by defaults.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;

  var KEY = 'health';
  var LIMITS = { events: 50, days: 7, samples: 20, sources: 20, timings: 5, timingNames: 16, unsupported: 10 };
  var PLAY_CLASSES = ['network', 'timeout', 'unsupported', 'unavailable', 'init', 'offline'];
  var FORMATS = ['hls', 'ts', 'mp4', 'mkv', 'webm', 'other'];
  var KINDS = ['live', 'movie', 'series', 'episode', 'catchup'];
  var SRC_TYPES = ['m3u', 'xtream', 'demo'];
  var AUTH_ERRORS = { auth_failed: 1, account_expired: 1, account_banned: 1, account_disabled: 1, forbidden: 1 };
  var GUIDE_STALE_MS = 24 * 3600000;

  function now0() { return Date.now(); }
  function num(v, max) { v = Number(v); if (!isFinite(v) || v < 0) return 0; return max != null && v > max ? max : v; }
  function int(v, max) { return Math.round(num(v, max)); }
  function code(v) { v = String(v == null ? '' : v); return /^[a-z][a-z0-9_]{0,31}$/.test(v) ? v : (v ? 'other' : ''); }
  function oneOf(v, list, dflt) { return list.indexOf(v) >= 0 ? v : dflt; }
  function isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function obj(v) { return v && typeof v === 'object' && !isArr(v) ? v : null; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function dayOf(ms) { var d = new Date(ms); return d.getFullYear() + '-' + U.pad2(d.getMonth() + 1) + '-' + U.pad2(d.getDate()); }

  function median(list) {
    if (!list || !list.length) return 0;
    var a = list.slice().sort(function (x, y) { return x - y; }), m = a.length >> 1;
    return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
  }

  /* ---------- sanitizing (for the export, and any text this module stores) ---------- */
  var URL_RE = /\b[a-z][a-z0-9+.\-]*:\/\/[^\s"'<>]*/gi;
  var IP_RE = /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?\b/g;
  var HOST_RE = /\b(?:[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d{1,5})?\b/gi;
  var LOCAL_RE = /\blocalhost(?::\d{1,5})?\b/gi;
  var EMAIL_RE = /[^\s@"']+@[^\s@"']+/g;
  var CRED_PATH_RE = /\/(?:live|movie|series|timeshift)\/[^\s"]*/gi;
  // Any string that goes into a report: credentials redacted, then URLs, hosts, IPs, e-mail-like
  // text and Xtream paths replaced, control characters dropped, length capped.
  function sanitize(s, max) {
    s = U.redact(String(s == null ? '' : s));
    s = s.replace(URL_RE, '[url]').replace(EMAIL_RE, '[hidden]').replace(CRED_PATH_RE, '[path]')
      .replace(IP_RE, '[host]').replace(LOCAL_RE, '[host]').replace(HOST_RE, '[host]');
    s = s.replace(/[\u0000-\u001f\u007f]+/g, ' ');
    return s.length > (max || 80) ? s.slice(0, max || 80) : s;
  }
  // Deep copy of plain data with every string (keys too) sanitized; depth and size bounded.
  function sanitizeDeep(v, depth) {
    depth = depth || 0;
    if (depth > 6) return null;
    if (typeof v === 'string') return sanitize(v);
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    if (typeof v === 'boolean' || v == null) return v == null ? null : v;
    if (isArr(v)) { var a = []; for (var i = 0; i < v.length && i < 100; i++) a.push(sanitizeDeep(v[i], depth + 1)); return a; }
    if (typeof v === 'object') {
      var o = {}, n = 0;
      for (var k in v) if (has(v, k) && n++ < 100) {
        var sk = sanitize(k, 40);
        if (sk !== '__proto__') o[sk] = sanitizeDeep(v[k], depth + 1); // L1: '__proto__' would replace the copy's prototype, not make a key
      }
      return o;
    }
    return null;
  }

  /* ---------- stored shape ---------- */
  function blankPlay() {
    var fail = {};
    for (var i = 0; i < PLAY_CLASSES.length; i++) fail[PLAY_CLASSES[i]] = 0;
    return { fail: fail, retries: 0, nextSource: 0, offlineWaits: 0, buffering: 0, latency: [], unsupported: {}, plays: { live: 0, movie: 0, episode: 0, catchup: 0 } };
  }
  function blank() { return { v: 1, since: 0, sources: {}, guide: null, play: blankPlay(), timings: {}, cache: null, days: [], events: [], visual: null }; }

  // Rebuild from whatever was stored: wrong types, huge arrays and unknown fields are dropped.
  function clean(raw) {
    var out = blank();
    raw = obj(raw);
    if (!raw) return out;
    out.since = int(raw.since);
    var src = obj(raw.sources), n = 0;
    if (src) for (var id in src) if (has(src, id) && n < LIMITS.sources && /^[\w\-]{1,24}$/.test(id)) {
      var r = obj(src[id]);
      if (!r) continue;
      n++;
      var kinds = obj(r.kinds) || {};
      out.sources[id] = {
        type: oneOf(r.type, SRC_TYPES, 'm3u'), lastAttempt: int(r.lastAttempt), lastSuccess: int(r.lastSuccess),
        lastError: code(r.lastError), lastErrorAt: int(r.lastErrorAt), fails: int(r.fails, 1e6), fromCache: !!r.fromCache,
        count: int(r.count, 1e7), kinds: { live: int(kinds.live, 1e7), movie: int(kinds.movie, 1e7), series: int(kinds.series, 1e7) }
      };
    }
    var g = obj(raw.guide);
    if (g) out.guide = {
      at: int(g.at), tried: int(g.tried), ok: !!g.ok, error: code(g.error), fromCache: !!g.fromCache, programmes: int(g.programmes, 1e8),
      channels: int(g.channels, 1e7), withEpgId: int(g.withEpgId, 1e7), matched: int(g.matched, 1e7), byName: int(g.byName, 1e7),
      urls: int(g.urls, 100), gzRead: int(g.gzRead, 100), gzSkipped: int(g.gzSkipped, 100)
    };
    var p = obj(raw.play);
    if (p) {
      var f = obj(p.fail) || {};
      for (var i = 0; i < PLAY_CLASSES.length; i++) out.play.fail[PLAY_CLASSES[i]] = int(f[PLAY_CLASSES[i]], 1e7);
      out.play.retries = int(p.retries, 1e7); out.play.nextSource = int(p.nextSource, 1e7);
      out.play.offlineWaits = int(p.offlineWaits, 1e7); out.play.buffering = int(p.buffering, 1e7);
      if (isArr(p.latency)) out.play.latency = p.latency.slice(-LIMITS.samples).map(function (x) { return int(x, 600000); });
      var un = obj(p.unsupported), m = 0;
      if (un) for (var sid in un) if (has(un, sid) && m < LIMITS.unsupported && /^[\w\-]{1,24}$/.test(sid) && obj(un[sid])) {
        m++; out.play.unsupported[sid] = {};
        for (var j = 0; j < FORMATS.length; j++) { var c = int(un[sid][FORMATS[j]], 1e6); if (c) out.play.unsupported[sid][FORMATS[j]] = c; }
      }
      var pl = obj(p.plays) || {};
      for (var k in out.play.plays) if (has(out.play.plays, k)) out.play.plays[k] = int(pl[k], 1e7);
    }
    var tm = obj(raw.timings), tn = 0;
    if (tm) for (var name in tm) if (has(tm, name) && tn < LIMITS.timingNames && /^[a-zA-Z]{1,24}$/.test(name) && isArr(tm[name])) {
      tn++; out.timings[name] = tm[name].slice(-LIMITS.timings).map(function (x) { return int(x, 3600000); });
    }
    var ca = obj(raw.cache);
    if (ca) out.cache = { at: int(ca.at), usage: int(ca.usage), quota: int(ca.quota), localBytes: int(ca.localBytes), catalogBytes: int(ca.catalogBytes),
      guideBytes: int(ca.guideBytes), method: ca.method === 'estimate' ? 'estimate' : 'approx' };
    if (isArr(raw.days)) out.days = raw.days.slice(-LIMITS.days).filter(function (d) { return obj(d) && /^\d{4}-\d{2}-\d{2}$/.test(d.d); }).map(function (d) {
      return { d: d.d, fails: int(d.fails, 1e6), retries: int(d.retries, 1e6), buffering: int(d.buffering, 1e6), plays: int(d.plays, 1e6), srcFails: int(d.srcFails, 1e6) };
    });
    if (isArr(raw.events)) out.events = raw.events.slice(-LIMITS.events).filter(obj).map(cleanEvent);
    out.visual = cleanVisual(raw.visual);
    return out;
  }
  function cleanEvent(e) {
    var o = { t: int(e.t), type: code(e.type) || 'other' };
    if (e.cls) o.cls = code(e.cls);
    if (e.fmt) o.fmt = oneOf(e.fmt, FORMATS, 'other');
    if (e.kind) o.kind = oneOf(e.kind, KINDS, '');
    if (e.src) o.src = oneOf(e.src, SRC_TYPES, '');
    if (e.n != null) o.n = int(e.n, 1e7);
    return o;
  }

  // One visual measurement, rebuilt field by field: enums and bounded numbers only.
  function cleanVisual(v) {
    v = obj(v);
    if (!v) return null;
    return {
      at: int(v.at), trigger: v.trigger === 'manual' ? 'manual' : 'first',
      tier: v.tier === 'modern' ? 'modern' : 'compat',
      detected: v.detected === 'modern' ? 'modern' : 'compat',
      override: ['auto', 'modern', 'compat'].indexOf(v.override) >= 0 ? v.override : 'auto',
      engine: int(v.engine, 999), durationMs: int(v.durationMs, 3600000),
      keyN: int(v.keyN, 10000), keyMedian: int(v.keyMedian, 5000), keyP95: int(v.keyP95, 5000), keyMax: int(v.keyMax, 5000),
      frames: int(v.frames, 1000000), dropped: int(v.dropped, 1000000), longestFrame: int(v.longestFrame, 60000),
      images: int(v.images, 100000), imagePixels: int(v.imagePixels, 1e12),
      maxImageW: int(v.maxImageW, 20000), maxImageH: int(v.maxImageH, 20000), raf: !!v.raf
    };
  }

  /* ---------- recorder ---------- */
  // store: {get(key, fallback), set(key, value)} (ITV.store). opts: {now(), writeDelayMs, timers: false}
  function Health(store, opts) {
    this.store = store; this.o = opts || {};
    this.now = this.o.now || now0;
    this.delay = this.o.writeDelayMs != null ? this.o.writeDelayMs : 5000;
    var raw = null;
    try { raw = store ? store.get(KEY, null) : null; } catch (e) { raw = null; }
    this.d = clean(raw);
    if (!this.d.since) this.d.since = this.now();
    this.timer = null;
  }
  var P = Health.prototype;

  P._save = function () {
    var self = this;
    if (this.closed) return;
    if (!this.delay) return this.flush();
    if (this.timer) return;
    this.timer = setTimeout(function () { self.timer = null; self.flush(); }, this.delay);
  };
  P.flush = function () {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.closed) return; // Settings > Reset: nothing is written back on the way out
    try { if (this.store) this.store.set(KEY, this.d); } catch (e) { /* quota: the counters stay in memory */ }
  };
  P._day = function () {
    var d = dayOf(this.now()), days = this.d.days, last = days[days.length - 1];
    if (!last || last.d !== d) { last = { d: d, fails: 0, retries: 0, buffering: 0, plays: 0, srcFails: 0 }; days.push(last); }
    if (days.length > LIMITS.days) days.splice(0, days.length - LIMITS.days);
    return last;
  };
  P._event = function (e) {
    e.t = this.now();
    this.d.events.push(cleanEvent(e));
    if (this.d.events.length > LIMITS.events) this.d.events.splice(0, this.d.events.length - LIMITS.events);
  };
  P._src = function (s) {
    var id = s && /^[\w\-]{1,24}$/.test(s.id) ? s.id : '';
    if (!id) return null;
    var r = this.d.sources[id];
    if (!r) {
      var ids = Object.keys(this.d.sources);
      if (ids.length >= LIMITS.sources) delete this.d.sources[ids[0]];
      r = this.d.sources[id] = { type: 'm3u', lastAttempt: 0, lastSuccess: 0, lastError: '', lastErrorAt: 0, fails: 0, fromCache: false, count: 0, kinds: { live: 0, movie: 0, series: 0 } };
    }
    r.type = oneOf(s.type, SRC_TYPES, r.type);
    return r;
  };

  // A network load of a source starts.
  P.sourceAttempt = function (s) { var r = this._src(s); if (r) { r.lastAttempt = this.now(); this._save(); } };
  // st: a status record from ITV.sources.loadAll ({ok, error, fromCache, count}).
  P.sourceResult = function (s, st) {
    var r = this._src(s);
    if (!r || !st) return;
    if (!r.lastAttempt) r.lastAttempt = this.now();
    if (st.ok) { r.lastSuccess = this.now(); r.lastError = ''; r.fails = 0; r.fromCache = false; r.count = int(st.count, 1e7); }
    else {
      r.lastError = code(st.error) || 'network'; r.lastErrorAt = this.now(); r.fails++; r.fromCache = !!st.fromCache;
      this._day().srcFails++;
      this._event({ type: 'source', cls: r.lastError, src: r.type });
    }
    this._save();
  };
  // Titles per source and kind, counted from the built catalog (sourceId on every item).
  // sources (optional): records are created for sources not seen yet (only read from the cache so far).
  P.catalogCounts = function (catalog, sources) {
    var per = {}, items = (catalog && catalog.items) || [];
    for (var j = 0; sources && j < sources.length; j++) this._src(sources[j]);
    for (var i = 0; i < items.length; i++) {
      var it = items[i], c = per[it.sourceId] || (per[it.sourceId] = { live: 0, movie: 0, series: 0 });
      if (has(c, it.kind)) c[it.kind]++;
    }
    for (var id in this.d.sources) if (has(this.d.sources, id) && per[id]) {
      var r = this.d.sources[id];
      r.kinds = per[id]; r.count = per[id].live + per[id].movie + per[id].series;
    }
    this._save();
  };

  // Guide statistics: programmes, guide channels with programmes, and how many catalog channels
  // that have an epg id (tvg-id / epg_channel_id) found guide data. Pure; O(channels).
  // Final review (TV-5): the first sweep resolves every live channel against the guide, which is slow on a TV
  // right after a load; the app runs it in idle slices (GuideStatsJob.step(n): n channels per call, true when
  // done) and only the Health Center waits for it.
  function GuideStatsJob(guide, catalog) {
    this.guide = guide; this.live = (catalog && catalog.kinds && catalog.kinds.live) || []; this.i = -1;
    this.out = { programmes: 0, channels: 0, withEpgId: 0, matched: 0, byName: 0 };
  }
  GuideStatsJob.prototype.step = function (n) {
    var out = this.out, guide = this.guide, live = this.live;
    if (this.i < 0) {
      var progs = (guide && guide.programmes) || {};
      for (var k in progs) if (has(progs, k) && progs[k] && progs[k].length) { out.channels++; out.programmes += progs[k].length; }
      this.i = 0;
    }
    for (var end = Math.min(live.length, this.i + (n || 0)); this.i < end; this.i++) {
      var ch = live[this.i], hit = guide && guide.resolve ? guide.resolve(ch) : '';
      if (ch.epgId) { out.withEpgId++; if (hit) out.matched++; }
      else if (hit) out.byName++;
    }
    return this.i >= live.length;
  };
  GuideStatsJob.prototype.result = function () { return this.out; };
  function guideStats(guide, catalog) { var j = new GuideStatsJob(guide, catalog); j.step(Infinity); return j.result(); }
  // info: {ok, error, fromCache, urls, gzRead, gzSkipped} from ITV.sources.loadEpg; stats from guideStats
  // (null: not counted yet, the last counts stay until guideStatsDone gives this guide's).
  P.guideResult = function (info, stats) {
    info = info || {};
    var prev = this.d.guide || {}, t = this.now();
    stats = stats || prev;
    var g = {
      at: info.ok && !info.fromCache ? t : (info.ok && info.updated ? int(info.updated) : int(prev.at)), tried: t, ok: !!info.ok,
      error: info.ok ? '' : code(info.error) || 'other', fromCache: !!info.fromCache,
      programmes: int(stats.programmes), channels: int(stats.channels), withEpgId: int(stats.withEpgId), matched: int(stats.matched), byName: int(stats.byName),
      urls: int(info.urls, 100),
      // A guide served from the saved copy did not try the URLs: keep what the last real load found.
      gzRead: info.fromCache ? int(prev.gzRead) : int(info.gzRead, 100), gzSkipped: info.fromCache ? int(prev.gzSkipped) : int(info.gzSkipped, 100)
    };
    this.d.guide = g;
    if (!g.ok) this._event({ type: 'guide', cls: g.error });
    this._save();
  };

  // The guide statistics of the guide guideResult recorded, once counted (TV-5).
  P.guideStatsDone = function (stats) {
    var g = this.d.guide;
    if (!g || !stats) return;
    g.programmes = int(stats.programmes); g.channels = int(stats.channels); g.withEpgId = int(stats.withEpgId); g.matched = int(stats.matched); g.byName = int(stats.byName);
    this._save();
  };

  // One engine 'diag' object (js/player/engine.js). src: the item's source ({id, type}) or null.
  P.diag = function (d, src) {
    if (!d) return;
    var cls = oneOf(d.cls, PLAY_CLASSES, 'network'), p = this.d.play, day = this._day();
    if (d.action === 'retry') { p.retries++; day.retries++; }
    else if (d.action === 'next-source') p.nextSource++;
    else if (d.action === 'wait-network') p.offlineWaits++;
    else if (d.action === 'fail') {
      p.fail[cls]++; day.fails++;
      this._event({ type: 'fail', cls: cls, fmt: d.format, kind: d.kind, src: src && src.type });
    }
    // Containers an Xtream source keeps failing on as unsupported, to suggest the other live format.
    if (cls === 'unsupported' && d.live && src && src.type === 'xtream' && /^[\w\-]{1,24}$/.test(src.id) && (d.action === 'fail' || d.action === 'next-source' || d.action === 'format-fallback')) {
      var un = p.unsupported, ids = Object.keys(un);
      if (!un[src.id] && ids.length >= LIMITS.unsupported) delete un[ids[0]];
      var row = un[src.id] || (un[src.id] = {}), f = oneOf(d.format, FORMATS, 'other');
      row[f] = (row[f] || 0) + 1;
    }
    this._save();
  };
  P.buffering = function () { this.d.play.buffering++; this._day().buffering++; this._save(); };
  // Load -> first picture, in ms (0: no sample). kind counts a play (viewing counts: kinds only, never
  // titles) unless play === false (a Live TV preview, or a source switch within the same play).
  P.started = function (ms, kind, play) {
    var p = this.d.play;
    if (ms > 0 && ms < 600000) { p.latency.push(Math.round(ms)); if (p.latency.length > LIMITS.samples) p.latency.splice(0, p.latency.length - LIMITS.samples); }
    if (play !== false) {
      if (has(p.plays, kind)) p.plays[kind]++;
      this._day().plays++;
    }
    this._save();
  };
  P.timing = function (name, ms) {
    if (!/^[a-zA-Z]{1,24}$/.test(name) || !(ms >= 0) || ms > 3600000) return;
    var t = this.d.timings;
    if (!t[name] && Object.keys(t).length >= LIMITS.timingNames) return;
    var l = t[name] || (t[name] = []);
    l.push(Math.round(ms));
    if (l.length > LIMITS.timings) l.splice(0, l.length - LIMITS.timings);
    this._save();
  };
  // The last visual measurement (js/core/visualcap.js Sampler result + resolved tier).
  P.visualResult = function (r) {
    if (!r) return;
    this.d.visual = cleanVisual(U.extend({ at: this.now() }, r));
    this._save();
  };
  P.cacheUsage = function (c) { this.d.cache = clean({ cache: U.extend({ at: this.now() }, c || {}) }).cache; this._save(); };
  // Stop writing for good (Settings > Reset clears storage, then reloads; the unload / suspend flush
  // and a pending batched write must not bring the old record back).
  P.close = function () { if (this.timer) { clearTimeout(this.timer); this.timer = null; } this.closed = true; };
  P.clear = function () { this.d = blank(); this.d.since = this.now(); this.flush(); };

  // Plain summary for the screen: copies, medians computed.
  P.summary = function () {
    var p = this.d.play, fails = 0;
    for (var k in p.fail) if (has(p.fail, k)) fails += p.fail[k];
    var timings = {};
    for (var n in this.d.timings) if (has(this.d.timings, n)) timings[n] = { last: this.d.timings[n][this.d.timings[n].length - 1] || 0, median: median(this.d.timings[n]), n: this.d.timings[n].length };
    return {
      since: this.d.since, sources: this.d.sources, guide: this.d.guide, timings: timings, cache: this.d.cache, days: this.d.days, visual: this.d.visual,
      play: { fail: p.fail, fails: fails, retries: p.retries, nextSource: p.nextSource, offlineWaits: p.offlineWaits, buffering: p.buffering,
        latencyMedian: median(p.latency), latencyN: p.latency.length, unsupported: p.unsupported, plays: p.plays }
    };
  };

  /*
   * problems(ctx) -> [{code, section, sev: 'error'|'warn'|'info', action, params}]
   * ctx: {sources: [{id, type, liveFormat}], epgUrls: n, guideAt: ms (app's last fresh guide), now,
   *       tmdb: 'off' | 'ok' | 'auth' | 'rate' | 'offline', epgUnresolved: n manual guide matches needing attention}
   * action: 'sources' (open the source's settings), 'refresh', 'refreshGuide', 'liveFormat', 'settings'.
   */
  P.problems = function (ctx) {
    ctx = ctx || {};
    var out = [], t = ctx.now || this.now(), d = this.d, srcs = ctx.sources || [];
    for (var i = 0; i < srcs.length; i++) {
      var s = srcs[i], r = d.sources[s.id];
      if (!r || !r.lastError || r.lastErrorAt < r.lastSuccess) continue;
      if (AUTH_ERRORS[r.lastError]) out.push({ code: 'srcAuth', section: 'sources', sev: 'error', action: 'sources', source: s.id, params: { e: r.lastError } });
      else out.push({ code: r.fromCache ? 'srcCached' : 'srcFailing', section: 'sources', sev: r.fromCache ? 'warn' : 'error', action: 'refresh', source: s.id, params: { e: r.lastError } });
    }
    var g = d.guide;
    if (g && g.gzSkipped) out.push({ code: 'guideGz', section: 'guide', sev: 'warn', action: '', params: { n: g.gzSkipped } });
    if (ctx.epgUrls) {
      var at = Math.max(ctx.guideAt || 0, g && g.at || 0);
      if (!at || (g && !g.ok && !g.programmes)) out.push({ code: 'guideMissing', section: 'guide', sev: 'warn', action: 'refreshGuide', params: {} });
      else if (t - at > GUIDE_STALE_MS) out.push({ code: 'guideOld', section: 'guide', sev: 'warn', action: 'refreshGuide', params: { h: Math.floor((t - at) / 3600000) } });
      if (g && g.withEpgId >= 10 && g.matched / g.withEpgId < 0.5 && g.programmes) out.push({ code: 'guideMatch', section: 'guide', sev: 'info', action: '', params: { p: Math.round(100 * g.matched / g.withEpgId) } });
    }
    // Lane C3: manual guide matches that no longer check out (the app counts them; nothing about them is stored here).
    if (ctx.epgUnresolved > 0) out.push({ code: 'epgMap', section: 'guide', sev: 'warn', action: '', params: { n: int(ctx.epgUnresolved, 1000) } });
    var un = d.play.unsupported;
    for (var j = 0; j < srcs.length; j++) {
      // Real-TV fix R1: this TV was refused MPEG-TS for the source, the HLS twin played, and it is remembered (a fact, no action
      // needed; saving the source in Settings starts the learning over). `hlsOnThisTv` comes from the app's device flag.
      if (srcs[j].type === 'xtream' && srcs[j].hlsOnThisTv === true) out.push({ code: 'liveHls', section: 'playback', sev: 'info', action: 'sources', source: srcs[j].id, params: {} });
      var row = un[srcs[j].id];
      if (!row || srcs[j].type !== 'xtream') continue;
      var cur = srcs[j].liveFormat === 'm3u8' ? 'hls' : 'ts';
      if ((row[cur] || 0) >= 3) out.push({ code: 'liveFormat', section: 'playback', sev: 'warn', action: 'liveFormat', source: srcs[j].id, params: { f: cur === 'ts' ? 'HLS' : 'MPEG-TS', c: cur === 'ts' ? 'MPEG-TS' : 'HLS', n: row[cur] } });
    }
    var p = d.play, netFails = p.fail.network + p.fail.timeout;
    if (netFails >= 5) out.push({ code: 'playNetwork', section: 'playback', sev: 'warn', action: 'settings', params: { n: netFails } });
    if (p.fail.offline >= 2) out.push({ code: 'playOffline', section: 'playback', sev: 'info', action: '', params: { n: p.fail.offline } });
    if (p.latency.length >= 3 && median(p.latency) > 8000) out.push({ code: 'slowStart', section: 'playback', sev: 'info', action: '', params: { s: Math.round(median(p.latency) / 1000) } });
    // TMDB metadata (optional): the app passes the client's state; nothing about it is stored here.
    if (ctx.tmdb === 'auth') out.push({ code: 'tmdbAuth', section: 'app', sev: 'warn', action: 'settings', params: {} });
    else if (ctx.tmdb === 'rate') out.push({ code: 'tmdbRate', section: 'app', sev: 'info', action: '', params: {} });
    else if (ctx.tmdb === 'offline') out.push({ code: 'tmdbOffline', section: 'app', sev: 'info', action: '', params: {} });
    var c = d.cache;
    if (c && c.quota && c.usage / c.quota > 0.9) out.push({ code: 'storageFull', section: 'app', sev: 'warn', action: '', params: { p: Math.round(100 * c.usage / c.quota) } });
    return out;
  };

  /*
   * report(ctx, opts) -> plain object, every string sanitized. Never holds hostnames, usernames,
   * passwords, URLs, source names or titles. ctx: {version, platform: {name, engine}, caps (ITV.caps.probe()),
   * sources: [{id, type, liveFormat}], epgUrls: n, guideAt, now}. opts.viewing: include play counts per kind.
   */
  P.report = function (ctx, opts) {
    ctx = ctx || {}; opts = opts || {};
    var s = this.summary(), t = ctx.now || this.now(), srcs = ctx.sources || [];
    var ago = function (ms) { return ms ? Math.max(0, Math.round((t - ms) / 60000)) : null; };
    var caps = obj(ctx.caps) || {};
    var out = {
      report: 'itv-diagnostics', format: 1, version: String(ctx.version || ''), generatedDay: dayOf(t), since: dayOf(s.since || t),
      platform: { name: String((ctx.platform && ctx.platform.name) || ''), engine: String((ctx.platform && ctx.platform.engine) || '') },
      caps: { types: obj(caps.types) || {}, audioTracksApi: !!caps.audioTracksApi, textTracksApi: !!caps.textTracksApi, mse: !!caps.mse, avplay: !!caps.avplay,
        gzipGuides: !!ctx.gzip },
      sources: srcs.map(function (src, i) {
        var r = s.sources[src.id] || {};
        var o = { n: i + 1, type: oneOf(src.type, SRC_TYPES, 'm3u'), status: r.lastError && r.lastErrorAt >= r.lastSuccess ? (r.fromCache ? 'cached' : 'failing') : r.lastSuccess ? 'ok' : 'unknown',
          lastError: r.lastError || '', minutesSinceAttempt: ago(r.lastAttempt), minutesSinceSuccess: ago(r.lastSuccess), titles: r.count || 0, kinds: r.kinds || {} };
        if (src.type === 'xtream') o.liveFormat = src.liveFormat === 'm3u8' ? 'hls' : 'ts';
        return o;
      }),
      guide: s.guide ? { ok: s.guide.ok, error: s.guide.error, minutesSinceLoad: ago(Math.max(ctx.guideAt || 0, s.guide.at)), programmes: s.guide.programmes,
        guideChannels: s.guide.channels, channelsWithEpgId: s.guide.withEpgId, matched: s.guide.matched, matchedByName: s.guide.byName,
        guideUrls: s.guide.urls, compressedRead: s.guide.gzRead, compressedSkipped: s.guide.gzSkipped } : null,
      playback: { failures: s.play.fail, reconnects: s.play.retries, sourceSwitches: s.play.nextSource, networkWaits: s.play.offlineWaits,
        bufferingEvents: s.play.buffering, startMedianMs: s.play.latencyMedian, startSamples: s.play.latencyN },
      visual: { current: obj(ctx.visual) ? { tier: ctx.visual.tier === 'modern' ? 'modern' : 'compat',
          detected: ctx.visual.detected === 'modern' ? 'modern' : 'compat',
          override: ['auto', 'modern', 'compat'].indexOf(ctx.visual.override) >= 0 ? ctx.visual.override : 'auto',
          engine: int(ctx.visual.engine, 999), ceilingsRaised: false } : null,
        lastMeasurement: s.visual ? (function () { var v = U.extend({}, s.visual); v.minutesAgo = ago(v.at); delete v.at; return v; })() : null },
      timings: s.timings, cache: s.cache ? { usageBytes: s.cache.usage, quotaBytes: s.cache.quota, localStorageBytes: s.cache.localBytes,
        catalogBytesApprox: s.cache.catalogBytes, guideBytesApprox: s.cache.guideBytes, method: s.cache.method } : null,
      days: s.days.map(function (d) { var o = { day: d.d, failures: d.fails, reconnects: d.retries, buffering: d.buffering, sourceFailures: d.srcFails }; if (opts.viewing) o.plays = d.plays; return o; }),
      events: this.d.events.map(function (e) { var o = U.extend({}, e); o.minutesAgo = ago(e.t); delete o.t; return o; }),
      problems: this.problems(ctx).map(function (p) { return p.code; })
    };
    // Viewing counts leave the TV only when the user turns them on, and even then only as counts.
    if (opts.viewing) out.viewing = { plays: s.play.plays };
    return sanitizeDeep(out);
  };

  /* ---------- storage size (for the App section) ---------- */
  // Bytes of I.tv's own localStorage entries (UTF-16: two bytes per character).
  function localBytes(ls, prefix) {
    var n = 0; prefix = prefix || 'itv.';
    try {
      for (var i = 0; i < ls.length; i++) { var k = ls.key(i); if (k && k.indexOf(prefix) === 0) n += (k.length + String(ls.getItem(k) || '').length) * 2; }
    } catch (e) { return 0; }
    return n;
  }
  // Approximate JSON size of a big list from an evenly spaced sample (never stringifies it all).
  function approxBytes(list, sample) {
    if (!list || !list.length) return 0;
    sample = Math.min(list.length, sample || 300);
    var step = list.length / sample, total = 0;
    for (var i = 0; i < sample; i++) { try { total += JSON.stringify(list[Math.floor(i * step)], skipPrivate).length; } catch (e) { /* cyclic: skip */ } }
    return Math.round(total / sample * list.length);
  }
  function skipPrivate(k, v) { return k.charAt(0) === '_' || k === 'topics' ? undefined : v; }
  // cb({usage, quota}) from navigator.storage.estimate where the engine has it (Chromium 61+), else cb(null).
  function estimate(nav, cb) {
    var done = false, timer = null;
    function once(v) { if (!done) { done = true; clearTimeout(timer); cb(v); } }
    try {
      if (!nav || !nav.storage || typeof nav.storage.estimate !== 'function') return once(null);
      timer = setTimeout(function () { once(null); }, 3000);
      nav.storage.estimate().then(function (e) { once(e && isFinite(e.usage) ? { usage: e.usage, quota: e.quota || 0 } : null); }, function () { once(null); });
    } catch (e) { once(null); }
  }

  /* ---------- start latency / play counts from the engine's events ---------- */
  // Fed by engine 'load' (item kind + {preview, again, promoted}) and 'state' events. Each play's clock
  // starts at its own load, so zapping or previewing while the previous item is still loading,
  // retrying or offline never adds that time to the next item's start. Retries and network waits of
  // the same play are included. Returns {ms, kind, play} to record with Health.started, or null.
  function StartTracker(now) { this.now = now || now0; this.t0 = 0; this.kind = ''; this.preview = false; this.counted = false; }
  StartTracker.prototype.load = function (kind, info) {
    info = info || {};
    if (info.promoted) {
      if (!this.preview) return null;
      this.preview = false;
      // Already showing the picture: the preview just became the viewer's play.
      if (!this.t0 && !this.counted) { this.counted = true; return { ms: 0, kind: this.kind, play: true }; }
      return null;
    }
    this.t0 = this.now();
    this.kind = String(kind || '');
    this.preview = !!info.preview;
    if (!info.again) this.counted = false;
    return null;
  };
  StartTracker.prototype.state = function (s) {
    if (s === 'playing' && this.t0) {
      var out = { ms: this.now() - this.t0, kind: this.kind, play: !this.preview && !this.counted };
      if (out.play) this.counted = true;
      this.t0 = 0;
      return out;
    }
    if (s === 'idle' || s === 'error' || s === 'ended' || s === 'suspended') this.t0 = 0;
    return null;
  };

  // Wrap every public method: diagnostics must never throw into the app.
  function guard(fn) { return function () { try { return fn.apply(this, arguments); } catch (e) { return undefined; } }; }
  ['sourceAttempt', 'sourceResult', 'catalogCounts', 'guideResult', 'diag', 'buffering', 'started', 'timing', 'visualResult', 'cacheUsage', 'clear', 'close', 'flush', 'summary', 'problems', 'report']
    .forEach(function (m) { P[m] = guard(P[m]); });

  var api = { Health: Health, StartTracker: StartTracker, clean: clean, cleanVisual: cleanVisual, sanitize: sanitize, sanitizeDeep: sanitizeDeep, guideStats: guideStats, GuideStatsJob: GuideStatsJob, median: median,
    localBytes: localBytes, approxBytes: approxBytes, estimate: estimate, LIMITS: LIMITS, KEY: KEY, AUTH_ERRORS: AUTH_ERRORS, PLAY_CLASSES: PLAY_CLASSES };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.health = api; }
})(this);
