/*
 * Playback engine: one player for the whole app (preview and full screen share it, so a preview never
 * opens a second provider connection). UI-independent; talks to a platform adapter (HTML5 video or
 * Samsung AVPlay) through a small interface:
 *   adapter.load(url, startSec) play() pause() seek(sec) stop() position() duration() paused()
 *   adapter.audioTracks() textTracks() selectAudio(i) selectText(i) setAspect(mode) setRect(rect|null)
 *   adapter.onEvent = function (type, data) {}   // playing|waiting|paused|ended|error|time|ready|tracks|subtitle
 * Every load gets a session number; events from older sessions are ignored (stale callbacks).
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('../core/util.js') : root.ITV.util;

  var DEFAULTS = {
    startTimeoutMs: 20000,   // no picture after this long -> treat as failure
    stallTimeoutMs: 25000,   // buffering this long mid-play -> retry
    liveRetries: 5,          // per URL, with exponential backoff
    vodRetries: 2,
    backoffBaseMs: 1000,
    backoffCapMs: 15000,
    progressEveryMs: 15000   // how often onProgress fires while playing (persisted by the caller)
  };

  // Error classes shown to the user (mapped to translated messages by the UI).
  var ERR = { NETWORK: 'network', TIMEOUT: 'timeout', UNSUPPORTED: 'unsupported', UNAVAILABLE: 'unavailable', INIT: 'init' };

  function Engine(adapter, opts) {
    this.a = adapter;
    this.o = U.extend({}, DEFAULTS, opts || {});
    this.session = 0;
    this.state = 'idle';     // idle|loading|playing|paused|buffering|retrying|error|ended
    this.item = null;
    this.urls = [];
    this.urlIdx = 0;
    this.attempt = 0;
    this.live = false;
    this.lastPos = 0;
    this.error = null;
    this.timers = {};
    this.listeners = {};
    this.lastProgressAt = 0;
    var self = this;
    adapter.onEvent = function (type, data) { self._event(self.session, type, data); };
  }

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
        (this.state === 'playing' || this.state === 'loading' || this.state === 'buffering')) return false;
    this.item = item;
    this.live = opts.live != null ? opts.live : item.kind === 'live';
    this.urls = (opts.urls || [item.url].concat(item.alts || [])).filter(Boolean);
    this.urlIdx = 0;
    this.attempt = 0;
    this.lastPos = opts.startAt || 0;
    this.error = null;
    this._start();
    return true;
  };

  Engine.prototype._start = function () {
    this.session++;
    this._clear();
    var self = this;
    if (!this.urls.length) { this._fail(ERR.UNAVAILABLE); return; }
    this._set('loading');
    try {
      this.a.load(this.urls[this.urlIdx], this.live ? 0 : this.lastPos);
    } catch (e) {
      this._handleError(ERR.INIT);
      return;
    }
    this._timer('start', this.o.startTimeoutMs, function () { self._handleError(ERR.TIMEOUT); });
  };

  Engine.prototype._event = function (session, type, data) {
    if (session !== this.session) return; // stale callback from an older load
    // Between attempts, after a final error or after the end, late player events mean nothing.
    if (this.state === 'idle' || this.state === 'retrying' || this.state === 'error' || this.state === 'ended') return;
    var self = this;
    switch (type) {
      case 'ready':
        this.emit('ready', this.duration());
        break;
      case 'playing':
        this._clear('start'); this._clear('stall');
        this.attempt = 0;
        this.error = null;
        this._set('playing');
        break;
      case 'waiting':
        // A seek while paused also reports buffering (AVPlay); only a player that is really
        // trying to play can stall.
        if ((this.state === 'playing' || this.state === 'paused') && !this.a.paused()) {
          this._set('buffering');
          this._timer('stall', this.o.stallTimeoutMs, function () { self._handleError(ERR.TIMEOUT); });
        }
        break;
      case 'paused':
        if (this.state === 'playing' || this.state === 'buffering') { this._clear('stall'); this._set('paused'); }
        break;
      case 'time':
        var pos = this.a.position();
        if (pos > 0) this.lastPos = pos;
        if (this.state === 'buffering' && !this.a.paused()) { this._clear('stall'); this._set('playing'); }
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
        this._handleError(data || ERR.NETWORK);
        break;
    }
  };

  // Bounded retries with backoff, then alternate URLs, then a final error. Never loops forever.
  Engine.prototype._handleError = function (code) {
    this._clear();
    var max = this.live ? this.o.liveRetries : this.o.vodRetries;
    var retryable = code !== ERR.UNSUPPORTED || (this.live && this.attempt === 0); // codec errors don't get better
    try { this.a.stop(); } catch (e) { /* ignore */ }
    if (retryable && this.attempt < max) {
      var delay = U.backoff(this.attempt, this.o.backoffBaseMs, this.o.backoffCapMs);
      this.attempt++;
      this.error = code;
      this._set('retrying');
      this.emit('retry', this.attempt, max);
      var self = this;
      this.session++; // drop late events from the failed attempt
      this._timer('retry', delay, function () { self._start(); });
      return;
    }
    if (this.urlIdx < this.urls.length - 1) { this.urlIdx++; this.attempt = 0; this._start(); return; }
    this._fail(code);
  };

  Engine.prototype._fail = function (code) {
    this._clear();
    this.session++;
    this.error = code;
    this._set('error');
    this.emit('error', code, this.item);
  };

  Engine.prototype.retry = function () { if (this.item) { this.attempt = 0; this.urlIdx = 0; this.error = null; this._start(); } };

  Engine.prototype.stop = function () {
    var pos = this.position(), dur = this.duration(), item = this.item;
    this._clear();
    this.session++;
    try { this.a.stop(); } catch (e) { /* ignore */ }
    var wasActive = this.state !== 'idle' && this.state !== 'error';
    this.state = 'idle';
    this.emit('state', 'idle');
    if (item && wasActive && !this.live) this.emit('progress', pos, dur);
    this.item = null;
  };

  Engine.prototype.togglePause = function () {
    var held = this.a.paused();
    if ((this.state === 'playing' || this.state === 'buffering') && !held) { this.a.pause(); if (!this.live) this.emit('progress', this.position(), this.duration()); }
    else if (this.state === 'paused' || (this.state === 'buffering' && held)) this.a.play();
    else if (this.state === 'ended' && this.item) { this.lastPos = 0; this._start(); }
  };
  Engine.prototype.pause = function () { if (this.state === 'playing' || this.state === 'buffering') this.togglePause(); };
  Engine.prototype.resume = function () { if (this.state === 'paused') this.a.play(); };

  Engine.prototype.seekable = function () { return !this.live && this.duration() > 0; };
  Engine.prototype.seekBy = function (deltaSec) {
    if (!this.seekable()) return false;
    var t = U.clamp(this.position() + deltaSec, 0, Math.max(0, this.duration() - 2));
    this.a.seek(t);
    this.lastPos = t;
    return true;
  };
  Engine.prototype.seekTo = function (sec) { if (!this.seekable()) return false; this.a.seek(sec); this.lastPos = sec; return true; };

  Engine.prototype.position = function () { try { var p = this.a.position(); return p > 0 ? p : this.lastPos; } catch (e) { return this.lastPos; } };
  Engine.prototype.duration = function () { try { var d = this.a.duration(); return isFinite(d) && d > 0 ? d : 0; } catch (e) { return 0; } };

  // App went to background: release the decoder and connection; remember where we were.
  Engine.prototype.suspend = function () {
    if (!this.item || this.state === 'idle') return;
    this.suspended = { item: this.item, pos: this.position(), live: this.live, urls: this.urls };
    if (!this.live) this.emit('progress', this.suspended.pos, this.duration());
    this._clear();
    this.session++;
    try { this.a.stop(); } catch (e) { /* ignore */ }
    this.state = 'idle';
    this.emit('state', 'suspended');
  };
  Engine.prototype.restore = function () {
    var s = this.suspended;
    this.suspended = null;
    if (!s) return false;
    this.item = null;
    this.play(s.item, { startAt: s.pos, live: s.live, urls: s.urls, force: true });
    return true;
  };

  Engine.prototype.audioTracks = function () { try { return this.a.audioTracks() || []; } catch (e) { return []; } };
  Engine.prototype.textTracks = function () { try { return this.a.textTracks() || []; } catch (e) { return []; } };
  Engine.prototype.selectAudio = function (i) { try { this.a.selectAudio(i); return true; } catch (e) { return false; } };
  Engine.prototype.selectText = function (i) { try { this.a.selectText(i); return true; } catch (e) { return false; } };
  Engine.prototype.setAspect = function (m) { try { this.a.setAspect(m); } catch (e) { /* ignore */ } };
  Engine.prototype.setRect = function (r) { try { this.a.setRect(r); } catch (e) { /* ignore */ } };

  // Pick tracks matching preferred languages (ISO codes or names), once per load.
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
    if (a >= 0) this.selectAudio(a);
    if (subLang === 'off') this.selectText(-1);
    else { var t = match(this.textTracks(), subLang); if (t >= 0) this.selectText(t); }
  };

  var api = { Engine: Engine, ERR: ERR, DEFAULTS: DEFAULTS };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.player = api; }
})(this);
