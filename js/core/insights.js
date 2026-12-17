/*
 * My Entertainment Insights (lane E2): an OPTIONAL, private, per-profile view of the viewing this TV actually
 * observed. Pure functions with an injected clock (no DOM, no network, no storage of its own), tested in Node.
 *
 * What is observed, and nothing else: whole seconds of real playback while a title is playing full screen
 * (Collector: the time between two consecutive player time ticks, each tick capped, nothing on pause, buffering,
 * seeks, errors, previews, the Home background, in a private session, with the feature off, or for hidden / adult
 * content). Nothing is inferred from old resume positions: a position says where you stopped, not how long you
 * watched, so earlier viewing is never back-filled. The date counting began (`since`) and the days it was off
 * (`gaps`, `off`) are kept, and every number is labelled with that coverage.
 *
 * State, one plain JSON object per profile (Library key 'insights'; never part of a transfer code, a backup or the
 * phone companion):
 *   {v:1, on:false, since:'YYYYMMDD'|'', off:'YYYYMMDD'|'', offUnknown:true (only when it was turned off while the TV
 *    clock was not set: when is unknown), gaps:[[from,to],..],
 *    d:{ 'YYYYMMDD': {l,m,e: seconds of live / movie / episode, g:{genre:sec}, c:{channelHash:sec}, t:{titleHash:sec}, a:0|1} }}
 * Day keys are the LOCAL calendar date (derived from the clock's y/m/d, never by dividing milliseconds by a day,
 * so a 23 or 25 hour day is one day); day arithmetic runs on UTC midnights of those y/m/d, which have no DST.
 * Channels and titles are kept as 64-bit hashes of their ids (hashed ids only, no names, no addresses; a hash is
 * obfuscation, not anonymity: anyone holding the same catalog can recompute it. A name is looked up in the
 * current catalog when the screen opens, and an item that is gone or hidden is simply not listed). Genres are the
 * provider's own tag text (short, sanitized). Bounds: RETAIN_DAYS days, DAY_TOP entries per day and list, the
 * smallest entry leaves first, every number is clamped, a saved object is rebuilt entry by entry on load.
 */
(function (root) {
  'use strict';

  var RETAIN_DAYS = 60;        // kept: twice the longest window the screen shows, so a window is never cut short
  var MAX_DAYS = 70;           // hard cap on day entries even when the clock misbehaves
  var DAY_TOP = 12;            // channel / title counters kept per day
  var GENRE_TOP = 10;          // genre counters kept per day
  var SEC_DAY_MAX = 86400;     // one kind cannot be watched more than a day in a day
  var ADD_MAX = 3600;          // one recorded chunk (the collector hands over about 10 s at a time)
  var EVICT_BELOW = 60;        // a counter smaller than this (zapping) may be replaced when a day's list is full
  var TICK_MAX_MS = 5000;      // two player ticks further apart than this are not one continuous stretch
  var FLUSH_MS = 10000;        // the collector hands over whole seconds about every 10 s of watching
  var CLOCK_MIN = 1577836800000; // 2020-01-01: an earlier TV clock is "not set" and nothing is counted by day
  var MAX_GAPS = 8;
  var DESC_TTL_MS = 30000;     // the Watcher describes the playing item again at least this often (the viewer's gates may have changed)
  var TOP_N = 5, WINDOW_TOPS = 30;
  var KIND_KEY = { live: 'l', movie: 'm', episode: 'e' };
  var ADULT_GROUP = /(\b(adult|xxx|porn)|18\+|\u0644\u0644\u0643\u0628\u0627\u0631)/i;
  var RESERVED = /^(__proto__|constructor|prototype|hasownproperty|tostring|valueof|__\w+__)$/i;

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isObj(v) { return !!v && typeof v === 'object' && Object.prototype.toString.call(v) !== '[object Array]'; }
  function isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function pad(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }
  function int(v, max) { v = Math.floor(+v); return v >= 1 && isFinite(v) ? Math.min(v, max) : 0; }
  function cmpStr(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function clockOk(now) { return typeof now === 'number' && isFinite(now) && now >= CLOCK_MIN; }

  /* ---------------- local calendar days ---------------- */

  // 'YYYYMMDD' of the local calendar date at `ms`.
  function dayKey(ms) {
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return pad(d.getFullYear(), 4) + pad(d.getMonth() + 1, 2) + pad(d.getDate(), 2);
  }
  // Day number (days since 1970-01-01 of the calendar date), by the UTC midnight of its y/m/d: no DST.
  function numOf(key) { return Math.round(Date.UTC(+key.slice(0, 4), +key.slice(4, 6) - 1, +key.slice(6, 8)) / 86400000); }
  function keyOf(n) {
    var d = new Date(n * 86400000);
    return pad(d.getUTCFullYear(), 4) + pad(d.getUTCMonth() + 1, 2) + pad(d.getUTCDate(), 2);
  }
  function validKey(k) {
    return typeof k === 'string' && /^20\d\d(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(k) && keyOf(numOf(k)) === k;
  }
  // Local midnight (ms) at the start of a day key.
  function startMs(key) { return new Date(+key.slice(0, 4), +key.slice(4, 6) - 1, +key.slice(6, 8)).getTime(); }

  /* ---------------- hashing and genre text ---------------- */

  // Two differently seeded FNV-1a 32-bit hashes, 16 hex characters: ids are stored only as these hashes (obfuscation, not anonymity), and the 64 bits make a
  // wrong match between two catalog items practically impossible (a lookup that is still ambiguous is not shown).
  function hid(s) {
    var a = 0x811c9dc5, b = 0x9747b28c, i, c;
    s = String(s);
    for (i = 0; i < s.length; i++) {
      c = s.charCodeAt(i);
      a ^= c; a = (a + ((a << 1) + (a << 4) + (a << 7) + (a << 8) + (a << 24))) >>> 0;
      b ^= c; b = (b + ((b << 1) + (b << 4) + (b << 7) + (b << 8) + (b << 24))) >>> 0;
    }
    return ('0000000' + a.toString(16)).slice(-8) + ('0000000' + b.toString(16)).slice(-8);
  }
  // A genre as it is kept: trimmed, one space, lower case (Arabic has none), short, no address or markup characters.
  function genreKey(g) {
    if (typeof g !== 'string') return '';
    g = g.replace(/\s+/g, ' ').replace(/^ | $/g, '').toLowerCase();
    if (g.length < 2 || g.length > 30 || RESERVED.test(g)) return '';
    if (/[\u0000-\u001f\u007f\/:@\\<>{}"`]/.test(g) || /^[\d\s.\-]+$/.test(g)) return '';
    return g;
  }
  function genresOf(it) {
    var g = it && typeof it.genre === 'string' && it.genre ? it.genre : it && typeof it.genreAr === 'string' ? it.genreAr : '';
    if (!g) return [];
    var parts = g.split(/\s*[,\/|;\u060C]\s*/), out = [];
    for (var i = 0; i < parts.length && out.length < 4; i++) { var k = genreKey(parts[i]); if (k && out.indexOf(k) < 0) out.push(k); }
    return out;
  }

  /* ---------------- state ---------------- */

  function newDay() { return { l: 0, m: 0, e: 0, g: {}, c: {}, t: {}, a: 0 }; }
  function empty() { return { v: 1, on: false, since: '', off: '', gaps: [], d: {} }; }

  // The `max` largest counters of a map, ties by key, so the result does not depend on key order.
  function topEntries(map, max) {
    var keys = [], k;
    for (k in map) if (own(map, k)) keys.push(k);
    keys.sort(function (a, b) { return map[b] - map[a] || cmpStr(a, b); });
    var out = {};
    for (var i = 0; i < keys.length && i < max; i++) out[keys[i]] = map[keys[i]];
    return out;
  }
  function cleanList(v, keyOk, max) {
    var out = {};
    if (!isObj(v)) return out;
    for (var k in v) if (own(v, k) && keyOk(k)) { var n = int(v[k], SEC_DAY_MAX); if (n) out[k] = n; }
    return topEntries(out, max);
  }
  function hexKey(k) { return /^[0-9a-f]{16}$/.test(k); }
  function genreOk(k) { return genreKey(k) === k && k !== ''; }

  // A saved object is rebuilt field by field: a wrong type, a bad day, a hostile key or a huge number is dropped,
  // the bounds are enforced, and valid data comes back unchanged.
  function clean(raw) {
    var out = empty();
    if (!isObj(raw)) return out;
    out.on = raw.on === true;
    if (validKey(raw.since)) out.since = raw.since;
    if (validKey(raw.off) && !out.on) out.off = raw.off;
    if (raw.offUnknown === true && !out.on) out.offUnknown = true;
    if (isArr(raw.gaps)) {
      var gl = [];
      for (var i = 0; i < raw.gaps.length; i++) {
        var g = raw.gaps[i];
        if (isArr(g) && g.length === 2 && validKey(g[0]) && validKey(g[1]) && g[0] <= g[1]) gl.push([g[0], g[1]]);
      }
      gl.sort(function (a, b) { return cmpStr(a[0], b[0]) || cmpStr(a[1], b[1]); });
      // More than MAX_GAPS: the newest are kept and `since` moves past the dropped ones, so their days stay "not counted".
      if (gl.length > MAX_GAPS) { out.since = laterSince(out.since, gl.slice(0, gl.length - MAX_GAPS)); gl = gl.slice(gl.length - MAX_GAPS); }
      out.gaps = gl;
    }
    if (isObj(raw.d)) {
      var keys = [], k;
      for (k in raw.d) if (own(raw.d, k) && validKey(k) && isObj(raw.d[k])) keys.push(k);
      keys.sort(cmpStr);
      keys = keys.slice(Math.max(0, keys.length - MAX_DAYS));
      for (var j = 0; j < keys.length; j++) {
        var s = raw.d[keys[j]], day = newDay();
        day.l = int(s.l, SEC_DAY_MAX); day.m = int(s.m, SEC_DAY_MAX); day.e = int(s.e, SEC_DAY_MAX);
        day.g = cleanList(s.g, genreOk, GENRE_TOP);
        day.c = cleanList(s.c, hexKey, DAY_TOP);
        day.t = cleanList(s.t, hexKey, DAY_TOP);
        day.a = s.a === 1 || s.a === true ? 1 : 0;
        if (day.l + day.m + day.e > 0) out.d[keys[j]] = day;
      }
    }
    // Counting "on" with no start date (or data with none) would put minutes next to "not counted": repair it from the
    // earliest day that holds data, or, with nothing to go on, switch counting off (turning it on again sets a fresh date).
    if (!out.since) {
      var ds = dayKeys(out);
      if (ds.length) out.since = ds[0]; else if (out.on) out.on = false;
    }
    return out;
  }
  // The day after the latest `to` of `dropped` gaps, when later than `since` (everything before it is then not counted).
  function laterSince(since, dropped) {
    var last = '', i;
    for (i = 0; i < dropped.length; i++) if (dropped[i][1] > last) last = dropped[i][1];
    var n = last ? keyOf(numOf(last) + 1) : '';
    return n > since ? n : since;
  }

  function secOfDay(day) { return day ? day.l + day.m + day.e : 0; }
  function dayKeys(d) { var ks = [], k; for (k in d.d) if (own(d.d, k)) ks.push(k); ks.sort(cmpStr); return ks; }
  function total(d) { var s = 0; for (var k in d.d) if (own(d.d, k)) s += secOfDay(d.d[k]); return s; }
  function hasData(d) { return !!d && isObj(d.d) && total(d) > 0; }

  // Drop what is older than the retention (and keep at most MAX_DAYS entries). True when something went.
  function prune(d, now) {
    if (!clockOk(now)) return false;
    var cutoff = numOf(dayKey(now)) - RETAIN_DAYS + 1, changed = false, ks = dayKeys(d), i;
    for (i = 0; i < ks.length; i++) if (numOf(ks[i]) < cutoff) { delete d.d[ks[i]]; changed = true; }
    ks = dayKeys(d);
    for (i = 0; i < ks.length - MAX_DAYS; i++) { delete d.d[ks[i]]; changed = true; }
    var keep = [];
    for (i = 0; i < d.gaps.length; i++) if (numOf(d.gaps[i][1]) >= cutoff) keep.push(d.gaps[i]); else changed = true;
    d.gaps = keep;
    return changed;
  }

  // Counter +sec; when the day's list is full a counter under EVICT_BELOW seconds makes room, otherwise the
  // newcomer is not listed (the day's kind totals still count it).
  function bump(map, key, sec, cap) {
    if (own(map, key)) { map[key] = Math.min(SEC_DAY_MAX, map[key] + sec); return true; }
    var keys = [], k;
    for (k in map) if (own(map, k)) keys.push(k);
    if (keys.length >= cap) {
      var min = keys[0];
      for (var i = 1; i < keys.length; i++) if (map[keys[i]] < map[min] || (map[keys[i]] === map[min] && keys[i] < min)) min = keys[i];
      if (map[min] >= EVICT_BELOW) return false;
      delete map[min];
    }
    map[key] = sec;
    return true;
  }

  /*
   * Record `seconds` of watching. desc: {kind 'live'|'movie'|'episode', chId, titleId, genres: [...]} (see
   * describe()). Refused (false) when the feature is off, the clock is not set, the kind is unknown or the number
   * is not a whole count of seconds in 1..ADD_MAX. opts.kids: the profile is a Kids profile (the day's lists are
   * then known to hold only what a Kids profile may see; otherwise the day is marked `a`).
   */
  function add(d, desc, seconds, now, opts) {
    if (!d || !isObj(d.d) || !d.on || !isObj(desc) || !own(KIND_KEY, desc.kind)) return false;
    if (!clockOk(now) || typeof seconds !== 'number' || !isFinite(seconds)) return false;
    seconds = Math.floor(seconds);
    if (seconds < 1 || seconds > ADD_MAX) return false;
    var kk = KIND_KEY[desc.kind], key = dayKey(now), day = own(d.d, key) ? d.d[key] : null;
    if (!day) day = newDay();
    var room = SEC_DAY_MAX - day[kk];
    if (room < 1) return false;
    if (seconds > room) seconds = room;
    day[kk] += seconds;
    var listed = false, i;
    if (kk === 'l') {
      if (typeof desc.chId === 'string' && desc.chId && bump(day.c, hid('l:' + desc.chId), seconds, DAY_TOP)) listed = true;
    } else {
      if (typeof desc.titleId === 'string' && desc.titleId && bump(day.t, hid((kk === 'm' ? 'm:' : 's:') + desc.titleId), seconds, DAY_TOP)) listed = true;
      var gs = isArr(desc.genres) ? desc.genres : [];
      for (i = 0; i < gs.length && i < 4; i++) { var gk = genreKey(gs[i]); if (gk && bump(day.g, gk, seconds, GENRE_TOP)) listed = true; }
    }
    if (listed && !(opts && opts.kids)) day.a = 1;
    d.d[key] = day;
    prune(d, now);
    return true;
  }

  function nextKey(k) { return keyOf(numOf(k) + 1); }
  function prevKey(k) { return keyOf(numOf(k) - 1); }

  // Remove every day older than `key` (they are "not counted" once `since` has moved past them).
  function dropBefore(d, key) {
    for (var k in d.d) if (own(d.d, k) && k < key) delete d.d[k];
  }

  // Turn counting on or off. The first time on sets `since`; a later on records the days it was off as a gap. An off
  // with an unset clock cannot say when: it is marked `offUnknown`, and the next on (with a clock) starts a fresh
  // `since` and treats everything earlier as not counted. When the gap list is full the oldest gap is dropped and
  // `since` moves past it (with the days before), so its days stay "not counted" instead of reading "0 minutes".
  // Returns true when the state changed.
  function setOn(d, on, now) {
    on = !!on;
    if (!d || d.on === on) return false;
    if (!clockOk(now)) {
      if (on) return false;
      d.on = false; d.off = ''; d.offUnknown = true;
      return true;
    }
    var today = dayKey(now);
    if (on) {
      if (!d.since || d.offUnknown) { d.since = today; d.gaps = []; dropBefore(d, today); }
      else if (d.off) {
        var from = nextKey(d.off), to = prevKey(today);
        if (from <= to) {
          d.gaps.push([from, to]);
          if (d.gaps.length > MAX_GAPS) {
            var cut = d.gaps.length - MAX_GAPS;
            d.since = laterSince(d.since, d.gaps.slice(0, cut));
            d.gaps = d.gaps.slice(cut);
            dropBefore(d, d.since);
          }
        }
      }
      d.off = '';
      delete d.offUnknown;
      d.on = true;
    } else { d.on = false; d.off = today; delete d.offUnknown; }
    return true;
  }

  // Delete everything counted. Whether counting is on stays; counting then starts again from today.
  function reset(d, now) {
    d.d = {}; d.gaps = []; d.since = ''; d.off = ''; delete d.offUnknown;
    if (d.on && clockOk(now)) d.since = dayKey(now);
    return d;
  }

  // Was counting on during this calendar day (as far as the kept dates show)?
  // When counting was switched off without a usable clock the day is unknown: only days up to the last one that holds
  // data (or `since`) are taken as counted.
  function lastDay(d) {
    var last = d.since, k;
    for (k in d.d) if (own(d.d, k) && k > last) last = k;
    return last;
  }
  function counted(d, key) {
    if (!d.since || key < d.since) return false;
    if (d.off && key > d.off) return false;
    if (d.offUnknown && !d.on && key > lastDay(d)) return false;
    for (var i = 0; i < d.gaps.length; i++) if (key >= d.gaps[i][0] && key <= d.gaps[i][1]) return false;
    return true;
  }

  /* ---------------- what is watched: the item behind a play ---------------- */

  /*
   * The descriptor of what is playing, or null when it must not be counted: not live / movie / episode (a past
   * programme, a trailer), a hidden category or hidden series, an adult-flagged or adult-named title. ctx:
   * {blocked(item) (the app's own hidden / Kids / adult gate), series(id) (catalog lookup)}.
   */
  function adultish(x) { return !!x && typeof x === 'object' && (!!x.adult || ADULT_GROUP.test(String(x.group || ''))); }
  function describe(it, ctx) {
    if (!it || typeof it !== 'object') return null;
    ctx = ctx || {};
    var blocked = typeof ctx.blocked === 'function' ? ctx.blocked : function () { return false; };
    var ch = it.kind === 'live' ? it : it.liveOf && typeof it.liveOf === 'object' && it.liveOf.kind === 'live' ? it.liveOf : null;
    try {
      if (ch) {
        if (!ch.id || blocked(ch) || adultish(ch)) return null;
        return { kind: 'live', chId: String(ch.id) };
      }
      if (it.kind === 'movie') {
        if (!it.id || blocked(it) || adultish(it)) return null;
        return { kind: 'movie', titleId: String(it.id), genres: genresOf(it) };
      }
      if (it.kind === 'episode') {
        var s = it.seriesId && typeof ctx.series === 'function' ? ctx.series(it.seriesId) : null;
        if (blocked(it) || adultish(it) || adultish(s)) return null;
        return { kind: 'episode', titleId: it.seriesId ? String(it.seriesId) : '', genres: genresOf(s && (s.genre || s.genreAr) ? s : it) };
      }
    } catch (e) { return null; } // a gate that cannot decide means "do not count"
    return null;
  }

  /* ---------------- observing playback ---------------- */

  /*
   * Turns player time ticks into whole seconds. tick({now, pos, live, desc}) is called on every player time event;
   * desc is null whenever the play must not count (not playing, paused, buffering, a preview, off screen, private,
   * blocked, feature off): that flushes what was seen and forgets the anchor, so a pause or a stall is never
   * counted when playing resumes. Between two ticks of the same item and day the elapsed wall time counts when it is
   * 1..TICK_MAX_MS and, for a recorded film or episode, the picture moved forward at about real speed (a seek or a
   * frozen picture counts nothing for that tick). The sink gets whole seconds about every FLUSH_MS.
   */
  function Collector(sink) { this.sink = sink; this.reset(); }
  Collector.prototype.reset = function () { this.key = ''; this.desc = null; this.at = 0; this.pos = 0; this.ms = 0; this.day = ''; };
  Collector.prototype.flush = function () {
    if (!this.desc) return 0;
    var s = Math.floor(this.ms / 1000);
    if (s >= 1) { this.ms -= s * 1000; this.sink(this.desc, s, this.at); }
    return s;
  };
  Collector.prototype.stop = function () { this.flush(); this.reset(); };
  Collector.prototype.tick = function (ev) {
    var desc = ev && ev.desc, now = ev ? ev.now : 0;
    if (!desc || typeof now !== 'number' || !isFinite(now) || now <= 0) { this.stop(); return false; }
    var key = desc.kind + '|' + (desc.chId || desc.titleId || ''), day = dayKey(now), pos = +ev.pos || 0;
    if (key !== this.key || day !== this.day) {
      this.flush();
      this.key = key; this.desc = desc; this.day = day; this.at = now; this.pos = pos; this.ms = 0;
      return false;
    }
    var dt = now - this.at, dpos = pos - this.pos;
    this.at = now; this.pos = pos;
    if (!(dt > 0) || dt > TICK_MAX_MS) return false;
    if (!ev.live && (!(dpos > 0) || dpos * 1000 > dt * 2 + 500)) return false;
    this.ms += dt;
    if (this.ms >= FLUSH_MS) this.flush();
    return true;
  };

  /*
   * The glue between the player and the collector, with every dependency passed in so Node can drive it with fakes:
   * env {lib (insightsOn, privateSession, recordInsight), engine ({item, state, preview, live}), top() (the screen on
   * top), blocked(item), series(id), kids(), now()}. It counts only while the engine is really playing a live
   * channel, film or episode full screen (the player, or the guide's corner window), never a preview or the Home
   * background (another screen is on top), never in a private session or while the feature is off. The description of
   * an item is made once per item (and again every DESC_TTL_MS or when the app says its visibility gates changed).
   */
  function Watcher(env) {
    var self = this;
    this.env = env; this.item = null; this.desc = null; this.descAt = 0;
    this.col = new Collector(function (desc, sec, at) { self.env.lib.recordInsight(desc, sec, at, !!self.env.kids()); });
  }
  Watcher.prototype.time = function (pos) {
    var e = this.env, L = e.lib, E = e.engine;
    if (!L.insightsOn() || L.privateSession) { if (this.col.desc) this.col.stop(); return false; }
    var top = e.top(), it = E.item, desc = null;
    if (it && E.state === 'playing' && !E.preview && top && (top.name === 'player' || top.name === 'guide')) {
      var now = e.now();
      // Made once per item, and again at least every DESC_TTL_MS (and at once on gateChanged()): the viewer may have
      // hidden a category or turned Hide adult on since the play began, and counting must stop then.
      if (it !== this.item || !(now - this.descAt < DESC_TTL_MS) || now < this.descAt) {
        this.item = it; this.descAt = now; this.desc = describe(it, { blocked: e.blocked, series: e.series });
      }
      desc = this.desc;
    }
    return this.col.tick({ now: e.now(), pos: pos, live: !!E.live, desc: desc });
  };
  // The viewer changed what is hidden or adult (the app's visibility gates): describe the playing item again.
  Watcher.prototype.gateChanged = function () { this.item = null; this.desc = null; this.descAt = 0; };
  Watcher.prototype.state = function (s) { if (s !== 'playing') this.col.stop(); };
  Watcher.prototype.load = function () { this.col.stop(); this.gateChanged(); };
  Watcher.prototype.flush = function () { this.col.stop(); };

  /* ---------------- the report ---------------- */

  // Seconds on days when counting was on only: a day that reads "not counted" never carries minutes.
  function sumKinds(d, from, to) {
    var r = { live: 0, movie: 0, episode: 0, total: 0 };
    for (var n = from; n <= to; n++) {
      var k = keyOf(n), day = own(d.d, k) && counted(d, k) ? d.d[k] : null;
      if (day) { r.live += day.l; r.movie += day.m; r.episode += day.e; }
    }
    r.total = r.live + r.movie + r.episode;
    return r;
  }
  function allCounted(d, from, to) { for (var n = from; n <= to; n++) if (!counted(d, keyOf(n))) return false; return true; }

  // Per-hash seconds over [from, to]. Days recorded outside a Kids profile contribute no lists to a Kids profile.
  function sumLists(d, from, to, field, kids) {
    var out = {}, n, k, day, h;
    for (n = from; n <= to; n++) {
      k = keyOf(n); day = own(d.d, k) && counted(d, k) ? d.d[k] : null;
      if (!day || (kids && day.a)) continue;
      for (h in day[field]) if (own(day[field], h)) out[h] = (own(out, h) ? out[h] : 0) + day[field][h];
    }
    return out;
  }
  // hash -> catalog item for the hashes in `sums`, from one pass over `items`. A hash two items share is not
  // resolved (shown as unavailable rather than as the wrong title).
  function resolve(sums, items, prefix, into, dup) {
    var want = 0, h;
    for (h in sums) if (own(sums, h)) want++;
    if (!want || !isArr(items)) return;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || typeof it.id !== 'string' || !it.id) continue;
      h = hid(prefix + it.id);
      if (!own(sums, h)) continue;
      if (own(into, h) || own(dup, h)) { dup[h] = 1; delete into[h]; } else into[h] = it;
    }
  }
  // Ranked list from sums + resolved items; seconds of what cannot be shown go to `lost.sec`.
  function ranked(sums, found, ok, nameOf, kindOf, lost) {
    var hs = [], h, list = [];
    for (h in sums) if (own(sums, h)) hs.push(h);
    for (var i = 0; i < hs.length; i++) {
      h = hs[i];
      var it = own(found, h) ? found[h] : null, name = '';
      if (it) { try { name = ok(it) ? String(nameOf(it) || '') : ''; } catch (e) { name = ''; } }
      if (!name) { lost.sec += sums[h]; continue; }
      list.push({ id: it.id, name: name, kind: kindOf(it), sec: sums[h] });
    }
    list.sort(function (a, b) { return b.sec - a.sec || cmpStr(a.name, b.name) || cmpStr(String(a.id), String(b.id)); });
    return list.slice(0, TOP_N);
  }

  /*
   * The whole report for `now`. opts: {kids, catalog: {live, movie, series} (arrays), ok(item) (the same gate the
   * rest of the app uses for this profile), titleOf(item), watched: {id: ms}, classify(id) -> 'movie' | 'episode' |
   * 'other' | '' (empty: must not be shown), locale-free (the screen writes the words)}.
   */
  function summary(d, now, opts) {
    opts = opts || {};
    var out = { enabled: !!(d && d.on), clockOk: clockOk(now), state: 'off', coverage: null, week: null,       trend: 'unknown', complete: null, days: [], genres: [], channels: [], titles: [], otherSec: 0, finished: null, retainDays: RETAIN_DAYS, topDays: WINDOW_TOPS };
    if (!d || !isObj(d.d)) d = empty();
    var any = hasData(d);
    if (!out.clockOk) { out.state = 'clock'; return out; }
    out.state = any ? 'data' : d.on ? 'empty' : 'off';
    var today = numOf(dayKey(now)), i;
    out.coverage = { since: d.since, off: d.off, offUnknown: !!d.offUnknown && !d.on, gaps: d.gaps.length, retainDays: RETAIN_DAYS };
    // The headline week: the last 7 days, today so far included. It is not compared with anything, because today is
    // not over. The up / down / same verdict uses COMPLETE days only: the 7 days ending yesterday against the 7 before,
    // both fully counted (otherwise no verdict).
    var wf = today - 6;
    out.week = sumKinds(d, wf, today);
    out.coverage.weekCounted = allCounted(d, wf, today);
    var cf = today - 7, cl = today - 1, pf = today - 14, pl = today - 8;
    out.complete = { current: sumKinds(d, cf, cl), previous: sumKinds(d, pf, pl), currentCounted: allCounted(d, cf, cl), previousCounted: allCounted(d, pf, pl) };
    out.coverage.completeCounted = out.complete.currentCounted;
    out.coverage.previousCounted = out.complete.previousCounted;
    if (out.complete.currentCounted && out.complete.previousCounted) {
      var dm = Math.round(out.complete.current.total / 60) - Math.round(out.complete.previous.total / 60);
      out.trend = dm > 0 ? 'up' : dm < 0 ? 'down' : 'same';
      out.deltaSec = Math.abs(dm) * 60;
    }
    for (i = wf; i <= today; i++) {
      var k = keyOf(i), day = own(d.d, k) ? d.d[k] : null, c = counted(d, k);
      out.days.push({ key: k, counted: c, sec: c ? secOfDay(day) : null });
    }
    // Favorite genres, most watched channels and titles over the last WINDOW_TOPS days.
    var tf = today - WINDOW_TOPS + 1, kids = !!opts.kids, cat = opts.catalog || {}, lost = { sec: 0 };
    var ok = typeof opts.ok === 'function' ? opts.ok : function () { return true; };
    var nameOf = typeof opts.titleOf === 'function' ? opts.titleOf : function (it) { return it.title; };
    var gsum = sumLists(d, tf, today, 'g', kids), gl = [], g;
    for (g in gsum) if (own(gsum, g)) gl.push({ name: g, sec: gsum[g] });
    gl.sort(function (a, b) { return b.sec - a.sec || cmpStr(a.name, b.name); });
    out.genres = gl.slice(0, TOP_N);
    var csum = sumLists(d, tf, today, 'c', kids), cfound = {}, dup = {};
    resolve(csum, cat.live, 'l:', cfound, dup);
    out.channels = ranked(csum, cfound, ok, nameOf, function () { return 'live'; }, lost);
    var tsum = sumLists(d, tf, today, 't', kids), tfound = {};
    resolve(tsum, cat.movie, 'm:', tfound, dup);
    resolve(tsum, cat.series, 's:', tfound, dup);
    out.titles = ranked(tsum, tfound, ok, nameOf, function (it) { return it.kind === 'series' ? 'series' : 'movie'; }, lost);
    out.otherSec = lost.sec;
    // Finished titles: the watched list's own timestamps in the same window (not time observed by this feature), but
    // only those stamped on days when counting was on (never before `since`, never in a gap or after it was turned
    // off), so the block never reaches back before counting began. `from` is the first counted day of the window and
    // `full` says every day of the window was counted; `counted` is false when no day of it was (nothing is claimed).
    if (isObj(opts.watched) && typeof opts.classify === 'function') {
      var from = startMs(keyOf(tf)), f = { movies: 0, episodes: 0, other: 0, from: '', full: true, counted: false }, id, n;
      for (n = tf; n <= today; n++) {
        if (counted(d, keyOf(n))) { f.counted = true; if (!f.from) f.from = keyOf(n); } else f.full = false;
      }
      if (!f.counted) f.full = false;
      for (id in opts.watched) if (f.counted && own(opts.watched, id)) {
        var ts = opts.watched[id];
        if (typeof ts !== 'number' || !isFinite(ts) || ts < from || ts > now || !counted(d, dayKey(ts))) continue;
        var cls = opts.classify(id);
        if (cls === 'movie') f.movies++; else if (cls === 'episode') f.episodes++; else if (cls === 'other') f.other++;
      }
      out.finished = f;
    }
    return out;
  }

  var api = { RETAIN_DAYS: RETAIN_DAYS, MAX_DAYS: MAX_DAYS, DAY_TOP: DAY_TOP, GENRE_TOP: GENRE_TOP, SEC_DAY_MAX: SEC_DAY_MAX, ADD_MAX: ADD_MAX,
    TICK_MAX_MS: TICK_MAX_MS, FLUSH_MS: FLUSH_MS, DESC_TTL_MS: DESC_TTL_MS, CLOCK_MIN: CLOCK_MIN, TOP_N: TOP_N, WINDOW_TOPS: WINDOW_TOPS,
    empty: empty, clean: clean, add: add, setOn: setOn, reset: reset, prune: prune, counted: counted, summary: summary, describe: describe,
    Collector: Collector, Watcher: Watcher, dayKey: dayKey, dayNum: numOf, keyOfNum: keyOf, validKey: validKey, startMs: startMs, hid: hid, genreKey: genreKey,
    genresOf: genresOf, isAdult: adultish, hasData: hasData, total: total, clockOk: clockOk };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.insights = api; }
})(typeof window !== 'undefined' ? window : this);
