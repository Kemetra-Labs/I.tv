/*
 * Playback engine: one player for the whole app (preview and full screen share it, so a preview never
 * opens a second provider connection). UI-independent; talks to a platform adapter (HTML5 video or
 * Samsung AVPlay) through a small interface:
 *   adapter.load(url, startSec, session) play() pause() seek(sec) stop() position() duration() paused()
 *   adapter.audioTracks() textTracks() selectAudio(i) selectText(i) setAspect(mode) setRect(rect|null)
 *   adapter.onEvent = function (type, data, session) {}   // playing|waiting|paused|ended|error|time|ready|tracks|subtitle;
 *   the adapter echoes the session it got in load() so late events from an older load are dropped
 *   optional: adapter.streamInfo() -> {width, height, codec, bitrate, audioCodec}  (only what the platform reports)
 *             adapter.canSubtitleDelay() / setSubtitleDelay(sec) / setSubtitleStyle(style)
 *   An 'error' event carries either a class string ('network'|'unsupported'|...) or
 *   {cls: 'network', detail: {...raw platform detail, never a URL...}}.
 * Every load gets a session number; events from older sessions are ignored (stale callbacks).
 *
 * Events (engine.on(name, fn)):
 *   state(state, errorClass)   idle|loading|playing|paused|buffering|retrying|offline|error|ended (+ 'suspended')
 *   retry(attempt, max)  error(class, item)  ended(item)  ready(duration)  progress(pos, dur)  time(pos, dur)
 *   tracks()  subtitle({text, ms})
 *   quality({action, q, fromQ, idx})  auto quality (js/core/autoq.js): 'down' / 'up' after an
 *            auto switch between known-quality copies, 'floor' when the floor held, 'manual'
 *            when the viewer pinned a quality, 'auto' when they handed it back. q is 1-4.
 *   load(item, {preview, again, promoted})  a new play (play(), restore(), retry(), replay after the end)
 *            or {again: true} for a source switch of the same play; {promoted: true} when a preview
 *            (play(item, {preview: true})) becomes the real play of the same item (the repeated call
 *            itself is ignored). For start-latency / play counts (js/core/health.js StartTracker).
 *   format({action: 'fallback'|'ok', from, to})  a live Xtream .ts the TV refused as 'unsupported' is retried ONCE as its
 *            HLS twin (webOS only, decided by the app's altFormat hook): 'fallback' when it starts, 'ok' when the HLS picture
 *            came up. 'from' / 'to' are format names ('ts', 'hls'), never addresses. See "Format fallback" below.
 *   diag(d)  one plain object per playback failure (also kept as engine.lastDiag), for the player's
 *            error box and a health/diagnostics module. It never holds a URL, username, password or token:
 *     { t: ms timestamp, cls: 'network'|'timeout'|'unsupported'|'unavailable'|'init'|'offline',
 *       action: 'retry'|'next-source'|'format-fallback'|'wait-network'|'fail',
 *       fmtFallback: true once this play has switched format (so a final 'fail' says both formats were tried),
 *       raw: { mediaError, readyState, networkState }  (HTML5)  or  { avplayError }  (AVPlay)  or {},
 *       format: 'hls'|'ts'|'mp4'|'mkv'|'webm'|'other'  (guessed from the URL path, see formatOf),
 *       source: n (1-based), sources: m, attempt: for action 'retry' the retry about to run (1..max),
 *       otherwise the retries already used on this source; maxAttempts,
 *       totalAttempts / maxTotalAttempts: connection attempts spent / allowed for this play
 *       (see the budget below); capped: true only on the final 'fail' the budget stopped,
 *       live: bool, kind: item.kind, itemId: stable catalog id (never contains a URL) }
 *
 * Connection budget (owner's numbers, 2026-12-16): one source gets 5 connection attempts
 * (the first try counts, so 4 reconnects) with 2 s, 4 s, 8 s, 16 s waits between them, and
 * one play gets 10 attempts in total however many alternate sources it has — retries,
 * next-source fallbacks and auto-quality switches all spend from the same budget, so a dead
 * channel with ten copies cannot open dozens of provider connections and get a
 * single-connection subscription blocked. When the budget is spent the engine stops with a
 * 'fail' diag marked capped and the UI says so. 30 s of continuous playing (stableResetMs)
 * refills the budget like the per-source counter; a new play(), the viewer's own Try Again,
 * and a source / quality the viewer picks by hand also start a fresh budget (their action,
 * not the app hammering). An auto-quality switch the budget cannot pay for does not happen:
 * the stream the viewer has keeps playing instead of being killed for a lighter copy.
 *
 * Format fallback (real-TV fix R1): when a LIVE play ends in class 'unsupported' and the app's altFormat hook names an
 * HLS twin of the address that was just tried (an Xtream /live/.../id.ts on webOS; never the other direction), the engine
 * makes ONE sequential attempt on that twin: the failed connection is closed first (a.stop() in _handleError), the attempt
 * is paid from the same per-source and per-play budget as any other (so it cannot add connections), it is not retried on
 * the source's own counter first, and it happens at most once per play (fmtDone; the viewer's own Try Again starts a fresh
 * play-level state). If the twin fails too, the usual retries / next source / error follow and the format never flips back.
 *
 * Stall timers: buffering mid-play for stallTimeoutMs (live) or vodStallTimeoutMs (film / episode) reconnects; a film's
 * reconnect resumes at the position reached (captured before the stop). Buffering within 3 s of the viewer's own seek
 * keeps the longer live timeout (a progressive file has to fetch a new range).
 *
 * States: 'offline' means the TV reported no network (navigator.onLine / 'offline' event, through
 * engine.setOnline); no retries are spent while waiting. 'online' restarts at once; after
 * offlineWaitMs in total (per play) the engine fails with class 'offline'.
 * engine.switching is true while a different source (alternate URL) is starting.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('../core/util.js') : root.ITV.util;
  var AQ = isNode ? require('../core/autoq.js') : root.ITV.autoq;

  var DEFAULTS = {
    startTimeoutMs: 20000,   // no picture after this long -> treat as failure
    stallTimeoutMs: 25000,   // live: buffering this long mid-play -> retry
    vodStallTimeoutMs: 12000, // film / episode: a progressive file that stops delivering is not going to catch up, and a
                              // reconnect resumes at the position (a seek's own buffering keeps the longer stallTimeoutMs)
    liveAttempts: 5,         // connection attempts per live source, first try included
    vodAttempts: 3,          // per film / episode source (the old vodRetries 2 + the first try)
    maxAttemptsPerPlay: 10,  // total attempts for one play, across every alternate source
    backoffBaseMs: 2000,     // waits between attempts: 2 s, 4 s, 8 s, 16 s
    backoffCapMs: 16000,
    progressEveryMs: 15000,  // how often onProgress fires while playing (persisted by the caller)
    stableResetMs: 30000,    // continuous playing this long before the retry counter resets (a flapping
                             // stream that plays a frame then dies must still exhaust its retries)
    offlineWaitMs: 120000,   // longest total wait for the network to come back, per play
    netPollMs: 3000          // while waiting: how often navigator.onLine is asked again (a missed 'online' event)
  };
  // [min, max, integer?] for every numeric option: bad values (NaN, strings, negatives, huge numbers
  // from a hand-edited backup) are clamped or replaced by the default, never passed to setTimeout.
  var LIMITS = {
    startTimeoutMs: [1, 300000], stallTimeoutMs: [1, 300000], vodStallTimeoutMs: [1, 300000],
    liveAttempts: [1, 21, 1], vodAttempts: [1, 11, 1], maxAttemptsPerPlay: [1, 100, 1],
    liveRetries: [0, 20, 1], vodRetries: [0, 10, 1], // legacy names, translated below
    backoffBaseMs: [0, 60000], backoffCapMs: [0, 120000], progressEveryMs: [0, 600000], stableResetMs: [0, 300000], offlineWaitMs: [0, 900000], netPollMs: [10, 60000]
  };
  function validate(base, opts) {
    var out = U.extend({}, base);
    opts = opts || {};
    for (var k in LIMITS) {
      if (!LIMITS.hasOwnProperty(k) || !opts.hasOwnProperty(k)) continue;
      var v = Number(opts[k]), L = LIMITS[k];
      if (opts[k] === null || opts[k] === '' || isNaN(v)) continue;
      if (L[2]) v = Math.round(v);
      out[k] = U.clamp(v, L[0], L[1]);
    }
    // Before the budget, options counted reconnects (liveRetries 5 = the first try + 5 more).
    // Attempts count the first try, so a legacy value keeps its old meaning (+1); the new
    // name wins when both are given. liveRetries stays readable as attempts - 1.
    if (!opts.hasOwnProperty('liveAttempts') && typeof out.liveRetries === 'number') out.liveAttempts = U.clamp(out.liveRetries + 1, 1, 21);
    if (!opts.hasOwnProperty('vodAttempts') && typeof out.vodRetries === 'number') out.vodAttempts = U.clamp(out.vodRetries + 1, 1, 11);
    if (typeof out.liveAttempts !== 'number') out.liveAttempts = DEFAULTS.liveAttempts;
    if (typeof out.vodAttempts !== 'number') out.vodAttempts = DEFAULTS.vodAttempts;
    if (typeof out.maxAttemptsPerPlay !== 'number') out.maxAttemptsPerPlay = DEFAULTS.maxAttemptsPerPlay;
    out.liveRetries = out.liveAttempts - 1;
    out.vodRetries = out.vodAttempts - 1;
    if (out.backoffCapMs < out.backoffBaseMs) out.backoffCapMs = out.backoffBaseMs;
    // Before the VOD timeout existed, stallTimeoutMs was the one stall timeout: a caller that still sets only that keeps
    // its meaning for films and episodes (the new name wins when both are given).
    var legacyStall = opts.hasOwnProperty('stallTimeoutMs') && opts.stallTimeoutMs !== null && opts.stallTimeoutMs !== '' && !isNaN(Number(opts.stallTimeoutMs));
    if (legacyStall && !opts.hasOwnProperty('vodStallTimeoutMs')) out.vodStallTimeoutMs = out.stallTimeoutMs;
    if (typeof opts.isOnline === 'function') out.isOnline = opts.isOnline;
    // Live address policy (js/core/livefmt.js), supplied by the app: urlFor(url) -> the address to open, altFormat(url) ->
    // the HLS twin of a refused live .ts address or ''. Both are called for live plays only and never see a log.
    if (typeof opts.urlFor === 'function') out.urlFor = opts.urlFor;
    if (typeof opts.altFormat === 'function') out.altFormat = opts.altFormat;
    return out;
  }

  // Container guess from the URL path only (query and fragment ignored). The URL is never kept.
  // Xtream paths: /live/u/p/1.ts, /live/u/p/1.m3u8, /movie/u/p/1.mkv, /series/u/p/1.mp4.
  function formatOf(url) {
    var path = String(url || '').split(/[?#]/)[0].toLowerCase();
    var m = /\.([a-z0-9]{2,5})$/.exec(path), e = m ? m[1] : '';
    if (e === 'm3u8' || e === 'm3u') return 'hls';
    if (e === 'ts' || e === 'mts' || e === 'm2ts') return 'ts';
    if (e === 'mp4' || e === 'm4v' || e === 'mov') return 'mp4';
    if (e === 'mkv') return 'mkv';
    if (e === 'webm') return 'webm';
    if (!e && /\/live\/[^\/]+\/[^\/]+\/\d+$/.test(path)) return 'ts'; // Xtream live without an extension streams MPEG-TS
    return 'other';
  }

  // Error classes shown to the user (mapped to translated messages by the UI).
  var ERR = { NETWORK: 'network', TIMEOUT: 'timeout', UNSUPPORTED: 'unsupported', UNAVAILABLE: 'unavailable', INIT: 'init', OFFLINE: 'offline' };

  function Engine(adapter, opts) {
    this.a = adapter;
    this.o = validate(DEFAULTS, opts);
    this.online = true;
    this.offlineSpent = 0;
    this.offlineSince = 0;
    this.switching = false;
    this.quality = null;     // autoq Controller for this play, or null (no known-quality copies)
    this.fmtDone = false;    // this play already used its one format fallback
    this.fmtOver = null;     // {idx, url, ok}: the HLS twin that replaces source idx after the fallback
    this.startIdx = 0;       // source index the viewer started at (retry returns here)
    this.lastSeekAt = 0;     // buffering right after a seek is not network evidence
    this.lastDiag = null;
    this.stats = { buffering: 0 };
    this.subDelay = 0;
    this.session = 0;
    this.state = 'idle';     // idle|loading|playing|paused|buffering|retrying|error|ended
    this.item = null;
    this.preview = false;
    this.urls = [];
    this.urlIdx = 0;
    this.attempt = 0;        // reconnects already spent on the current source
    this.totalAttempts = 0;  // connection attempts spent by this play (the budget)
    this.live = false;
    this.lastPos = 0;
    this.lastDur = 0;        // the last length the platform reported for this play (adapters report 0 once stopped)
    this.error = null;
    this.timers = {};
    this.listeners = {};
    this.lastProgressAt = 0;
    var self = this;
    // The adapter tags every event with the session of the load it belongs to; an untagged event
    // (an older adapter) is taken as current. Reading self.session here instead would make the
    // stale check in _event compare the session with itself and never drop anything.
    adapter.onEvent = function (type, data, session) { self._event(session == null ? self.session : session, type, data); };
  }

  // Change options at runtime (Settings > Playback). Validated like the constructor's.
  Engine.prototype.setOptions = function (opts) { this.o = validate(this.o, opts); return this.o; };
  // Reconnects allowed on one source (attempts minus the first try); the UI counts these.
  Engine.prototype.maxRetries = function () { return (this.live ? this.o.liveAttempts : this.o.vodAttempts) - 1; };
  // Attempts left in this play's budget; an automatic load may only start while this is > 0.
  Engine.prototype.attemptsLeft = function () { return Math.max(0, this.o.maxAttemptsPerPlay - this.totalAttempts); };
  // Final review (F3): the 'offline' flag comes from the window events, and a TV can miss the 'online'
  // event (Wi-Fi back while the app was suspended or hidden). When the platform check (navigator.onLine)
  // says online, that wins and clears the flag, so one missed event cannot block every later play.
  Engine.prototype._isOnline = function () {
    if (!this.o.isOnline) return this.online;
    var on;
    try { on = this.o.isOnline() !== false; } catch (e) { on = true; }
    if (on && !this.online) this.online = true;
    return on;
  };
  Engine.prototype.sourceInfo = function () { return { index: this.urlIdx + 1, count: this.urls.length }; };
  // The address to open for source i: the app's live format policy first (a live play only), then the twin chosen by a
  // format fallback. Never stored, logged or emitted.
  Engine.prototype._cur = function (i) {
    i = i == null ? this.urlIdx : i;
    var u = this.urls[i];
    if (this.fmtOver && this.fmtOver.idx === i) return this.fmtOver.url;
    if (this.live && u && typeof this.o.urlFor === 'function') {
      try { var r = this.o.urlFor(u); if (typeof r === 'string' && r) return r; } catch (e) { /* the policy never blocks a play */ }
    }
    return u;
  };
  Engine.prototype.format = function () { return formatOf(this._cur()); };
  // The stall timeout for the buffering that just began.
  Engine.prototype._stallMs = function () {
    if (this.live) return this.o.stallTimeoutMs;
    return Date.now() - this.lastSeekAt < 3000 ? Math.max(this.o.vodStallTimeoutMs, this.o.stallTimeoutMs) : this.o.vodStallTimeoutMs;
  };

  Engine.prototype.on = function (name, fn) { (this.listeners[name] || (this.listeners[name] = [])).push(fn); return this; };
  Engine.prototype.emit = function (name, a, b) {
    var l = this.listeners[name] || [];
    for (var i = 0; i < l.length; i++) { try { l[i](a, b); } catch (e) { if (typeof console !== 'undefined') console.error(U.redact(e && e.message)); } }
  };

  Engine.prototype._set = function (s) {
    if (this.state === s) return;
    this.state = s;
    this.emit('state', s, this.error);
  };

  Engine.prototype._clear = function (name) {
    if (name) { clearTimeout(this.timers[name]); delete this.timers[name]; return; }
    for (var k in this.timers) if (this.timers.hasOwnProperty(k)) clearTimeout(this.timers[k]);
    this.timers = {};
  };

  Engine.prototype._timer = function (name, ms, fn) {
    var self = this, s = this.session;
    this._clear(name);
    this.timers[name] = setTimeout(function () { if (s === self.session) fn(); }, ms);
  };

  /*
   * play(item, {startAt, live, urls}) - item is a catalog item; urls defaults to [item.url].concat(item.alts).
   * Repeated calls for the item that is already playing are ignored (fast double OK presses).
   */
  Engine.prototype.play = function (item, opts) {
    opts = opts || {};
    if (this.item && item && this.item.id === item.id && !opts.force &&
        (this.state === 'playing' || this.state === 'loading' || this.state === 'buffering')) {
      // The backup list may have grown since the stream started (Live preview started before the station's
      // sources were known, or with fewer): take the new list, keeping the source that is playing.
      if (opts.urls) this._adoptUrls(opts.urls);
      // A preview promoted to full screen gains its quality ladder here; a source list
      // adopted without levels drops the ladder rather than switching on stale qualities.
      if (this.preview && !opts.preview) { this.preview = false; this.emit('load', item, { promoted: true }); }
      if (opts.quality) this.quality = this._makeQuality(opts, this.urlIdx);
      else if (opts.urls) this.quality = null;
      this._armQualityUp();
      return false;
    }
    this.item = item;
    this.preview = !!opts.preview; // Live TV's preview box: the same player, but not a play the viewer chose
    this.live = opts.live != null ? opts.live : item.kind === 'live';
    this.urls = (opts.urls || [item.url].concat(item.alts || [])).filter(Boolean);
    this.startIdx = Math.max(0, Math.min(this.urls.length - 1, Math.round(Number(opts.urlIdx) || 0)));
    this.urlIdx = this.startIdx;
    this.quality = this._makeQuality(opts, this.urlIdx);
    this.lastSeekAt = 0;
    this.fmtDone = false; this.fmtOver = null;
    this.attempt = 0;
    this.totalAttempts = 0; // a new play, a fresh connection budget
    this.lastPos = opts.startAt || 0;
    this.lastDur = 0;
    this.error = null;
    this.suspended = null;     // a new play replaces anything kept from a suspension
    this.offlineSpent = 0;
    this.switching = false;
    this.lastDiag = null;
    this.stats = { buffering: 0 };
    if (this.subDelay) { this.subDelay = 0; try { if (this.a.setSubtitleDelay) this.a.setSubtitleDelay(0); } catch (e) { /* ignore */ } }
    this.emit('load', item, { preview: this.preview });
    this._start();
    return true;
  };

  // Auto quality for one play (opts.quality: {levels, auto, floor, ...}, see autoq.js).
  // A preview never steps quality by itself: nobody chose it, and no badge would be seen.
  Engine.prototype._makeQuality = function (opts, idx) {
    var q = opts && opts.quality;
    if (!q || !q.levels || !AQ) return null;
    var c = new AQ.Controller({ levels: q.levels, idx: idx, ceilingQ: q.ceilingQ || q.levels[opts.urlIdx || 0],
      floor: q.floor, auto: q.auto !== false && !this.preview, manual: q.manual,
      stalls: q.stalls, windowMs: q.windowMs, stableMs: q.stableMs, cooldownMs: q.cooldownMs });
    return c.choices().length ? c : null;
  };
  // What the player shows: current quality, auto or pinned, and the menu choices.
  Engine.prototype.qualityInfo = function () {
    var c = this.quality;
    if (!c || !this.item) return null;
    var choices = c.choices();
    if (!choices.length) return null;
    return { q: c.currentQ(), auto: c.auto && !c.manual, manual: c.manual, floor: c.floor, choices: choices };
  };
  // The viewer pinned a quality level (its first source index): auto is off for this
  // play, and only picking Auto again hands control back. Manual always wins.
  Engine.prototype.setQuality = function (idx) {
    var c = this.quality;
    if (!c || !this.item || idx == null || idx < 0 || idx >= this.urls.length) return false;
    var fromQ = c.currentQ();
    c.setManual(idx);
    this._clear('qup');
    if (idx !== this.urlIdx) this._switchTo(idx, true); // the viewer's pick: fresh budget
    this.emit('quality', { action: 'manual', q: c.currentQ(), fromQ: fromQ, idx: idx });
    return true;
  };
  Engine.prototype.setQualityAuto = function () {
    var c = this.quality;
    if (!c || !this.item) return false;
    c.setAuto(Date.now());
    this.emit('quality', { action: 'auto', q: c.currentQ(), fromQ: c.currentQ(), idx: this.urlIdx });
    this._armQualityUp();
    return true;
  };
  // An auto decision from the controller: switch (closing the current connection first,
  // like every source switch), then report it — never in silence.
  Engine.prototype._qualitySwitch = function (d) {
    var c = this.quality;
    if (!c || !d) return;
    if (d.action === 'floor') { this.emit('quality', d); return; }
    // An auto switch is a new provider connection and spends from the play's budget.
    // With none left it does not happen — the current stream keeps playing (and if it
    // then truly fails, the budget stops the play with the capped message). The stall
    // evidence is dropped, so one later hiccup cannot step down on stale evidence once
    // stable playing refills the budget.
    if (!this.attemptsLeft()) { if (c.noteBlocked) c.noteBlocked(); return; }
    c.applied(d.idx, Date.now(), d.action);
    this._switchTo(d.idx);
    this.emit('quality', d);
  };
  // After stableWait of continuous playing, one step back up. Any buffering or pause
  // cancels the wait (the 'waiting' / 'paused' handlers clear the timer).
  Engine.prototype._armQualityUp = function () {
    var c = this.quality, self = this;
    if (!c || this.state !== 'playing' || this.timers.qup || c.higherIdx() < 0 || !c.active()) return;
    this._timer('qup', c.stableMs(), function () {
      if (self.state === 'playing') self._qualitySwitch(c.onStable());
    });
  };

  // Replace the source list without restarting: the playing URL keeps playing and keeps its place
  // (put first when the new list does not hold it).
  Engine.prototype._adoptUrls = function (urls) {
    var list = (urls || []).filter(Boolean), cur = this.urls[this.urlIdx];
    if (!list.length) return;
    var at = cur ? list.indexOf(cur) : 0;
    if (at < 0) { list = [cur].concat(list); at = 0; }
    if (this.fmtOver && this.fmtOver.idx === this.urlIdx) this.fmtOver.idx = at; // the twin follows the source it replaces
    this.urls = list; this.urlIdx = at;
  };

  // Next alternate URL (item.alts), on request. The current connection is closed first (adapter.load
  // stops the previous source), so there is never more than one.
  // idx (round 7): a given source (the player's source list); without it, the next one.
  Engine.prototype.switchSource = function (idx) {
    if (!this.item || this.urls.length < 2) return false;
    if (idx != null && (idx < 0 || idx >= this.urls.length || idx === this.urlIdx)) return false;
    var to = idx != null ? idx : (this.urlIdx + 1) % this.urls.length;
    // Switching source by hand is a manual choice: auto quality stands down for this play.
    var c = this.quality, wasAuto = !!(c && c.auto && !c.manual), fromQ = c ? c.currentQ() : 0;
    if (c) c.setManual(to);
    this._switchTo(to, true); // the viewer's pick: fresh budget
    if (wasAuto && c.currentQ()) this.emit('quality', { action: 'manual', q: c.currentQ(), fromQ: fromQ, idx: to });
    return true;
  };
  // The switch itself, shared by the manual and auto paths: position kept for VOD, the
  // current connection closed first, late events from the old source dropped by session.
  // freshBudget: the viewer asked for this switch, so it starts a new budget; an auto
  // quality switch spends from the budget the play already has.
  Engine.prototype._switchTo = function (idx, freshBudget) {
    if (!this.live) { var p = this.position(); if (p > 0) this.lastPos = p; }
    this.urlIdx = idx;
    this.attempt = 0;
    if (freshBudget) this.totalAttempts = 0;
    this.error = null;
    this.switching = true;
    this.session++; // late events from the old source mean nothing now
    try { this.a.stop(); } catch (e) { /* ignore */ }
    this.emit('load', this.item, { preview: this.preview, again: true });
    this._start();
  };

  Engine.prototype._start = function () {
    this.session++;
    this._clear();
    var self = this;
    if (!this.urls.length) { this._diag(ERR.UNAVAILABLE, {}, 'fail'); this._fail(ERR.UNAVAILABLE); return; }
    // The play's connection budget is spent: no automatic load may open another provider
    // connection. Stop here with the capped message instead of trying one more source.
    if (!this.attemptsLeft()) {
      var code = this.error || ERR.NETWORK;
      this._diag(code, {}, 'fail', true);
      this._fail(code);
      return;
    }
    // No network: wait for it instead of spending an attempt on a load that cannot work.
    if (!this._isOnline()) { this._waitNetwork(ERR.OFFLINE, {}); return; }
    this._set('loading');
    this.totalAttempts++; // every load is a provider connection, whatever happens next
    try {
      this.a.load(this._cur(), this.live ? 0 : this.lastPos, this.session);
    } catch (e) {
      this._handleError(ERR.INIT, { exception: String((e && e.name) || 'Error') });
      return;
    }
    this._timer('start', this.o.startTimeoutMs, function () { self._handleError(ERR.TIMEOUT); });
  };

  // The retry counter resets only after stableResetMs of continuous playing. Resetting on the
  // first 'playing' frame let a stream that plays a second and dies reconnect forever, never
  // reaching the alternate source or a final error (and opening a new provider connection each
  // cycle, which single-connection subscriptions punish). The play's connection budget
  // refills on the same terms: a stream that played cleanly for half a minute has earned a
  // fresh budget for whatever happens next; a flapping one has not.
  Engine.prototype._armStableReset = function () {
    if ((!this.attempt && !this.totalAttempts) || this.timers.stable) return;
    if (!this.o.stableResetMs) { this.attempt = 0; this.totalAttempts = 0; return; }
    var self = this;
    this._timer('stable', this.o.stableResetMs, function () {
      if (self.state === 'playing') { self.attempt = 0; self.totalAttempts = 0; }
    });
  };

  Engine.prototype._event = function (session, type, data) {
    if (session !== this.session) return; // stale callback from an older load
    // Between attempts, after a final error or after the end, late player events mean nothing.
    if (this.state === 'idle' || this.state === 'retrying' || this.state === 'offline' || this.state === 'error' || this.state === 'ended') return;
    var self = this;
    switch (type) {
      case 'ready':
        this._noteDur();
        this.emit('ready', this.duration());
        break;
      case 'playing':
        this._clear('start'); this._clear('stall');
        this.error = null;
        this.switching = false;
        this._set('playing');
        if (this.fmtOver && !this.fmtOver.ok && this.fmtOver.idx === this.urlIdx) { this.fmtOver.ok = true; this.emit('format', { action: 'ok', from: 'ts', to: formatOf(this.fmtOver.url) }); }
        this._armStableReset();
        this._armQualityUp();
        break;
      case 'waiting':
        // A seek while paused also reports buffering (AVPlay); only a player that is really
        // trying to play can stall.
        if ((this.state === 'playing' || this.state === 'paused') && !this.a.paused()) {
          this._clear('stable'); // buffering breaks the stable run
          this._clear('qup');    // ...and the climb back up starts over
          this.stats.buffering++;
          this._set('buffering');
          this._timer('stall', this._stallMs(), function () { self._handleError(ERR.TIMEOUT); });
          // Auto quality evidence: one buffering episode. Buffering the viewer caused
          // by seeking is not evidence about the network, so it never counts.
          if (this.quality && Date.now() - this.lastSeekAt > 3000) {
            var d = this.quality.onStall(Date.now());
            if (d) this._qualitySwitch(d);
          }
        }
        break;
      case 'paused':
        if (this.state === 'playing' || this.state === 'buffering') { this._clear('stall'); this._clear('stable'); this._clear('qup'); this._set('paused'); }
        break;
      case 'time':
        var pos = this.a.position();
        if (pos > 0) this.lastPos = pos;
        this._noteDur();
        if (this.state === 'buffering' && !this.a.paused()) { this._clear('stall'); this._set('playing'); this._armStableReset(); this._armQualityUp(); }
        var now = Date.now();
        if (!this.live && now - this.lastProgressAt >= this.o.progressEveryMs) { this.lastProgressAt = now; this.emit('progress', pos, this.duration()); }
        this.emit('time', pos, this.duration());
        break;
      case 'tracks':
        this.emit('tracks');
        break;
      case 'subtitle':
        this.emit('subtitle', data);
        break;
      case 'ended':
        this._clear();
        if (this.live) { this._handleError(ERR.NETWORK); break; } // a live stream should not end: reconnect
        this.emit('progress', this.duration(), this.duration());
        this._set('ended');
        this.emit('ended', this.item);
        break;
      case 'error':
        var cls = data && typeof data === 'object' ? data.cls : data;
        this._handleError(cls || ERR.NETWORK, data && typeof data === 'object' ? data.detail : null);
        break;
    }
  };

  Engine.prototype._diag = function (cls, raw, action, capped) {
    var d = {
      t: Date.now(), cls: cls, action: action, raw: raw || {}, format: this.format(),
      source: this.urlIdx + 1, sources: this.urls.length, attempt: this.attempt, maxAttempts: this.maxRetries(),
      totalAttempts: this.totalAttempts, maxTotalAttempts: this.o.maxAttemptsPerPlay, capped: !!capped, fmtFallback: !!this.fmtOver,
      live: !!this.live, kind: this.item ? this.item.kind : '', itemId: this.item ? this.item.id : ''
    };
    this.lastDiag = d;
    this.emit('diag', d);
    return d;
  };

  // Bounded retries with backoff, then alternate URLs, then a final error. Never loops forever.
  // The play's total budget governs both steps: with none left, neither a retry nor the next
  // alternate may open a connection, however many alternates remain.
  Engine.prototype._handleError = function (code, raw) {
    this._clear();
    // A film reconnects where it stopped: take the position before the stop releases the stream (the next load starts at
    // lastPos; a stop makes the platform report 0).
    if (!this.live) { var at = this.position(); if (at > 0) this.lastPos = at; }
    try { this.a.stop(); } catch (e) { /* ignore */ }
    var max = this.maxRetries();
    // The one format fallback (see "Format fallback" above): a live address the TV refused as unsupported that has an HLS twin.
    var twin = '';
    if (code === ERR.UNSUPPORTED && this.live && !this.fmtDone && this.attempt < max && typeof this.o.altFormat === 'function') {
      try { twin = this.o.altFormat(this._cur()) || ''; } catch (e) { twin = ''; }
      if (typeof twin !== 'string' || twin === this._cur()) twin = '';
    }
    // Codec errors and invalid addresses don't get better (a live 'unsupported' gets one more try:
    // some TVs report a refused first connection that way). With a twin to try, that try is the twin.
    var retryable = (code !== ERR.UNSUPPORTED && code !== ERR.UNAVAILABLE) || (code === ERR.UNSUPPORTED && this.live && this.attempt === 0 && !twin);
    var canRetry = retryable && this.attempt < max;
    var hasNext = this.urlIdx < this.urls.length - 1;
    if (!this.attemptsLeft() && (canRetry || hasNext || twin)) {
      // The budget, not this source, is what stopped the play: say so (diag.capped).
      this._diag(code, raw, 'fail', true);
      this._fail(code);
      return;
    }
    // The network went away: failures say nothing about the stream. Wait instead of retrying.
    if (!this._isOnline()) { this._waitNetwork(code, raw); return; }
    if (canRetry) {
      var delay = U.backoff(this.attempt, this.o.backoffBaseMs, this.o.backoffCapMs);
      this.attempt++;
      this.error = code;
      this._diag(code, raw, 'retry');
      this._set('retrying');
      this.emit('retry', this.attempt, max);
      var self = this;
      this.session++; // drop late events from the failed attempt
      this._timer('retry', delay, function () { self._start(); });
      return;
    }
    if (twin) {
      var from = this.format();
      this._diag(code, raw, 'format-fallback');
      this.fmtDone = true;
      this.fmtOver = { idx: this.urlIdx, url: twin, ok: false };
      this.attempt++; this.switching = true; // the twin is that source's one extra try, paid from its own budget
      this.emit('format', { action: 'fallback', from: from, to: formatOf(twin) });
      this._start(); return;
    }
    if (this.urlIdx < this.urls.length - 1) {
      this._diag(code, raw, 'next-source');
      this.urlIdx++; this.attempt = 0; this.switching = true;
      if (this.quality) this.quality.noteExternal(this.urlIdx);
      this._start(); return;
    }
    this._diag(code, raw, 'fail');
    this._fail(code);
  };

  // 'offline' state: nothing loads, no attempt is spent. setOnline(true) restarts at once; the total
  // wait per play is capped (offlineWaitMs), then the engine fails with class 'offline'.
  // The adapter is always stopped here: play() / switchSource() / retry() while offline reach this
  // through _start before adapter.load (which would otherwise stop the previous source), so without
  // it the old stream kept decoding under the new item's 'Waiting for the network' screen.
  Engine.prototype._waitNetwork = function (code, raw) {
    this._clear();
    this.session++;
    try { this.a.stop(); } catch (e) { /* ignore */ }
    var left = this.o.offlineWaitMs - this.offlineSpent;
    if (left <= 0) { this._diag(ERR.OFFLINE, raw, 'fail'); this._fail(ERR.OFFLINE); return; }
    this._diag(ERR.OFFLINE, U.extend({ during: code }, raw || {}), 'wait-network');
    this.error = ERR.OFFLINE;
    this.offlineSince = Date.now();
    this._set('offline');
    var self = this;
    this._timer('offline', left, function () {
      self.offlineSpent = self.o.offlineWaitMs;
      self._diag(ERR.OFFLINE, {}, 'fail');
      self._fail(ERR.OFFLINE);
    });
    // Ask the platform again now and then: the 'online' event may never come (F3).
    if (this.o.isOnline) {
      var poll = function () {
        if (self.state !== 'offline') return;
        if (self._isOnline()) { self.setOnline(true); return; }
        self._timer('netpoll', self.o.netPollMs, poll);
      };
      this._timer('netpoll', this.o.netPollMs, poll);
    }
  };

  // Called by the app from the platform's online/offline events.
  Engine.prototype.setOnline = function (on) {
    on = on !== false;
    this.online = on;
    if (on) {
      if (this.state !== 'offline') return;
      this.offlineSpent += Date.now() - this.offlineSince;
      this.error = null;
      this._start(); // retry immediately; the attempt counter is not reset, so flapping stays bounded
      return;
    }
    // Lost the network while connecting, retrying or buffering: stop spending attempts now.
    // A stream that is still playing from its buffer carries on until it actually fails.
    if (this.state === 'loading' || this.state === 'retrying' || this.state === 'buffering') {
      try { this.a.stop(); } catch (e) { /* ignore */ }
      this._waitNetwork(ERR.OFFLINE, {});
    }
  };

  Engine.prototype._fail = function (code) {
    this._clear();
    this.session++;
    // Where a film or episode had got to is real progress: a failure must not leave the resume point up to
    // progressEveryMs behind (the adapter was stopped before this, so the length comes from lastDur).
    if (this.item && !this.live && !this.preview && this.lastDur > 0 && this.position() > 0) this.emit('progress', this.position(), this.lastDur);
    this.switching = false;
    this.error = code;
    this._set('error');
    this.emit('error', code, this.item);
  };

  Engine.prototype.retry = function () {
    if (!this.item) return;
    // Back to where the viewer started — or to their pinned quality, which still wins.
    // Try Again is the viewer's own action: a fresh connection budget.
    this.attempt = 0;
    this.totalAttempts = 0;
    this.fmtDone = false; this.fmtOver = null; // the viewer's own new try: the policy decides the format again
    this.urlIdx = this.quality && this.quality.manual ? this.quality.idx : this.startIdx;
    if (this.quality) this.quality.resetTo(this.urlIdx);
    this.error = null; this.offlineSpent = 0; this.switching = false;
    this.emit('load', this.item, { preview: this.preview });
    this._start();
  };

  Engine.prototype.stop = function () {
    var pos = this.position(), dur = this._knownDur(), item = this.item;
    this._clear();
    this.session++;
    try { this.a.stop(); } catch (e) { /* ignore */ }
    var wasActive = this.state !== 'idle' && this.state !== 'error';
    this.suspended = null; // stopped on purpose: a later foreground event must not bring it back
    this.switching = false;
    this.state = 'idle';
    this.emit('state', 'idle');
    if (item && wasActive && !this.live) this.emit('progress', pos, dur);
    this.item = null;
    this.preview = false;
    this.quality = null;
  };

  Engine.prototype.togglePause = function () {
    var held = this.a.paused();
    if ((this.state === 'playing' || this.state === 'buffering') && !held) { this.a.pause(); if (!this.live) this.emit('progress', this.position(), this.duration()); }
    else if (this.state === 'paused' || (this.state === 'buffering' && held)) this.a.play();
    else if (this.state === 'ended' && this.item) { this.lastPos = 0; this.totalAttempts = 0; this.emit('load', this.item, { preview: this.preview }); this._start(); }
  };
  Engine.prototype.pause = function () { if (this.state === 'playing' || this.state === 'buffering') this.togglePause(); };
  Engine.prototype.resume = function () { if (this.state === 'paused') this.a.play(); };

  Engine.prototype.seekable = function () { return !this.live && this.duration() > 0; };
  // A seek is only sent to a stream that is loaded (playing, paused or buffering): while loading, retrying, waiting for
  // the network, failed, ended or stopped there is nothing to seek in, and a late request (a timer set before a source
  // switch or an error) must not reach the next load. The target is a finite time inside the video, END_MARGIN seconds
  // before the end at most (a NaN or Infinity would otherwise become lastPos and then the saved resume point).
  Engine.prototype._canSeekNow = function () {
    return this.seekable() && (this.state === 'playing' || this.state === 'paused' || this.state === 'buffering');
  };
  Engine.prototype.seekBy = function (deltaSec) {
    deltaSec = Number(deltaSec);
    if (!isFinite(deltaSec)) return false;
    return this.seekTo(this.position() + deltaSec);
  };
  Engine.prototype.seekTo = function (sec) {
    sec = Number(sec);
    if (!isFinite(sec) || !this._canSeekNow()) return false;
    var t = U.clamp(sec, 0, Math.max(0, this.duration() - 2));
    this.lastSeekAt = Date.now();
    this.a.seek(t);
    this.lastPos = t;
    return true;
  };

  // What the platform reports about the buffer, for the percentage the player shows while buffering. Only what it really
  // reports: {pct: 0-100} (AVPlay's own buffering progress), {ahead: seconds buffered ahead of the position} (HTML5), or
  // null (nothing reported: the player shows "Buffering" without a number).
  Engine.prototype.bufferInfo = function () {
    try {
      if (typeof this.a.bufferingPercent === 'function') {
        var p = this.a.bufferingPercent();
        return typeof p === 'number' && p >= 0 && p <= 100 ? { pct: Math.round(p) } : null;
      }
      if (typeof this.a.bufferedAhead === 'function') {
        var s = this.a.bufferedAhead();
        return typeof s === 'number' && isFinite(s) && s >= 0 ? { ahead: s } : null;
      }
    } catch (e) { /* no report */ }
    return null;
  };

  Engine.prototype.position = function () { try { var p = this.a.position(); return p > 0 ? p : this.lastPos; } catch (e) { return this.lastPos; } };
  Engine.prototype.duration = function () { try { var d = this.a.duration(); return isFinite(d) && d > 0 ? d : 0; } catch (e) { return 0; } };
  Engine.prototype._noteDur = function () { var d = this.duration(); if (d > 0) this.lastDur = d; };
  // The length for a progress report: what the platform says now, else the last one it reported (it reports none
  // once the adapter has been stopped, e.g. while waiting for the network or after a failure).
  Engine.prototype._knownDur = function () { return this.duration() || this.lastDur; };

  // App went to background: release the decoder and connection; remember where we were.
  // A failed or finished stream stays as it is (its error box or next-episode prompt is on screen).
  Engine.prototype.suspend = function () {
    if (!this.item || this.state === 'idle' || this.state === 'error' || this.state === 'ended') return;
    this.suspended = { item: this.item, pos: this.position(), live: this.live, urls: this.urls, preview: this.preview,
      urlIdx: this.urlIdx, quality: this.quality ? this.quality.snapshot() : null };
    if (!this.live) this.emit('progress', this.suspended.pos, this._knownDur());
    this._clear();
    this.session++;
    try { this.a.stop(); } catch (e) { /* ignore */ }
    this.state = 'idle';
    this.emit('state', 'suspended');
  };
  // stillValid(item) (optional): false when the item disappeared meanwhile (removed source, refresh).
  Engine.prototype.restore = function (stillValid) {
    var s = this.suspended;
    this.suspended = null;
    if (!s) return false;
    if (stillValid && !stillValid(s.item)) { this.item = null; this.emit('state', 'idle'); return false; }
    this.item = null;
    this.play(s.item, { startAt: s.pos, live: s.live, urls: s.urls, force: true, preview: s.preview,
      urlIdx: s.urlIdx || 0, quality: s.quality });
    return true;
  };

  Engine.prototype.audioTracks = function () { try { return this.a.audioTracks() || []; } catch (e) { return []; } };
  Engine.prototype.textTracks = function () { try { return this.a.textTracks() || []; } catch (e) { return []; } };
  Engine.prototype.selectAudio = function (i) { try { this.a.selectAudio(i); return true; } catch (e) { return false; } };
  Engine.prototype.selectText = function (i) { try { this.a.selectText(i); return true; } catch (e) { return false; } };
  Engine.prototype.setAspect = function (m) { try { this.a.setAspect(m); } catch (e) { /* ignore */ } };
  Engine.prototype.setRect = function (r) { try { this.a.setRect(r); } catch (e) { /* ignore */ } };

  // What the platform reports about the current stream, plus what the engine knows itself.
  // Fields without a value are left out.
  Engine.prototype.streamInfo = function () {
    var out = {}, raw = {};
    try { raw = (this.a.streamInfo && this.a.streamInfo()) || {}; } catch (e) { raw = {}; }
    ['width', 'height', 'codec', 'bitrate', 'audioCodec'].forEach(function (k) { if (raw[k]) out[k] = raw[k]; });
    if (this.item) {
      out.format = this.format();
      out.source = this.urlIdx + 1; out.sources = this.urls.length;
      out.live = !!this.live;
      out.buffering = this.stats.buffering;
      var qi = this.qualityInfo();
      if (qi && qi.q) { out.quality = qi.q; out.qualityAuto = qi.auto; }
    }
    return out;
  };

  // Subtitle timing: only where the adapter says it really works (HTML5 cues it can reach).
  Engine.prototype.canSubtitleDelay = function () { try { return !!(this.a.canSubtitleDelay && this.a.canSubtitleDelay()); } catch (e) { return false; } };
  Engine.prototype.setSubtitleDelay = function (sec) {
    if (!this.canSubtitleDelay()) return false;
    sec = U.clamp(Math.round((Number(sec) || 0) * 2) / 2, -30, 30);
    try { this.a.setSubtitleDelay(sec); this.subDelay = sec; return true; } catch (e) { return false; }
  };
  Engine.prototype.setSubtitleStyle = function (st) { try { if (this.a.setSubtitleStyle) this.a.setSubtitleStyle(st); } catch (e) { /* ignore */ } };

  // Pick tracks matching preferred languages (ISO codes or names), once per load. Returns what it really selected:
  // {audio, sub} (sub is true for Off too), so the caller can tell whether the play now follows the profile.
  Engine.prototype.applyLanguagePrefs = function (audioLang, subLang) {
    function match(list, lang) {
      if (!lang) return -1;
      lang = String(lang).toLowerCase();
      for (var i = 0; i < list.length; i++) {
        var l = String(list[i].lang || '').toLowerCase();
        if (l && (l === lang || l.indexOf(lang) === 0 || lang.indexOf(l) === 0)) return list[i].index;
      }
      return -1;
    }
    var a = match(this.audioTracks(), audioLang);
    var out = { audio: false, sub: false };
    if (a >= 0) out.audio = this.selectAudio(a);
    if (subLang === 'off') out.sub = this.selectText(-1);
    else { var t = match(this.textTracks(), subLang); if (t >= 0) out.sub = this.selectText(t); }
    return out;
  };

  var api = { Engine: Engine, ERR: ERR, DEFAULTS: DEFAULTS, LIMITS: LIMITS, validate: validate, formatOf: formatOf };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.player = api; }
})(this);
