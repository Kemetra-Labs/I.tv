/*
 * Visual capability layer (UX council idea 5, measurement-first timing).
 *
 * This module classifies the TV as "modern" or "compat" from a signal the app already
 * has (the Chromium engine major in the user agent, via ITV.platform.info) and
 * measures how the interface actually performs on this device: key-press to painted
 * focus, frame intervals while an arrow is held, and the count / decoded size of
 * artwork loaded during the measurement window.
 *
 * Deliberately NOT done here (council timing, strict): no ceiling is raised.
 * ceilings() returns today's sizes (backdrop w1280, poster w342, wide w780) and no
 * neighbour prefetch for BOTH tiers, including a manual "modern" override. Raising
 * sharpness or prefetch waits for real-device numbers from a measurement session
 * (docs/TEST-MATRIX.md, VC-1..VC-4). The effects the tier gates are the poster
 * halo (js/core/posterhalo.js, creative council idea 6) and the Home adaptive
 * atmosphere (js/core/atmosphere.js, lane F2): modern only, compat stays plain. A UHD-panel experiment and blur / Ken Burns touches are likewise
 * deferred decisions, documented there, not implemented.
 *
 * No DOM here except through injected timers / rAF, so Node tests drive it with a
 * fake clock. ES5 for Chromium 38+.
 */
(function (root) {
  'use strict';

  // Engine majors at or above this are "modern": roughly 2022-and-later TV engines
  // (webOS 22 ships Chromium 87, Tizen 2022 Chromium 94; a 2024 LG is far above).
  // The supported floor (webOS 3 / Chromium 38, Tizen 2017 / Chromium 47) and any
  // unknown engine stay "compat", the safe side. The number only classifies; it
  // unlocks nothing by itself (see ceilings).
  var MODERN_MIN_ENGINE = 85;
  var OVERRIDES = ['auto', 'modern', 'compat'];
  var FRAME_MS = 1000 / 60;      // one 60 Hz frame; dropped frames are estimated against it
  var LONG_FRAME_MS = 34;        // an interval past two frames counts as dropped
  var HELD_WINDOW_MS = 700;      // frames count while an arrow was pressed this recently
  var MAX_KEY_SAMPLES = 240;

  function engineOf(ua) {
    var m = /(?:Chrome|Chromium)\/(\d+)/.exec(String(ua || ''));
    return m ? parseInt(m[1], 10) : 0;
  }
  function detect(ua) {
    var engine = engineOf(ua);
    return { engine: engine, tier: engine >= MODERN_MIN_ENGINE ? 'modern' : 'compat' };
  }
  function cleanOverride(v) { return OVERRIDES.indexOf(v) >= 0 ? v : 'auto'; }
  // resolve({ua, override}) -> {engine, detected, override, tier}
  function resolve(input) {
    input = input || {};
    var d = detect(input.ua), o = cleanOverride(input.override);
    return { engine: d.engine, detected: d.tier, override: o, tier: o === 'auto' ? d.tier : o };
  }
  // The ceilings are today's for every tier and override (the modern-gated effects, the
  // poster halo and the Home atmosphere, reuse pictures already loaded). A later
  // change may raise a ceiling for "modern" only on device-session evidence; until
  // then this function is the one place that proves nothing moved.
  function ceilings(tier) {
    return {
      tier: tier === 'modern' ? 'modern' : 'compat',
      backdrop: 'w1280', poster: 'w342', wide: 'w780', detailPoster: 'w780',
      neighbourPrefetch: 0, raised: false
    };
  }

  function percentile(sorted, p) {
    if (!sorted.length) return 0;
    var i = Math.min(sorted.length - 1, Math.floor(p * sorted.length));
    return sorted[i];
  }
  function summarise(samples) {
    var a = samples.slice().sort(function (x, y) { return x - y; });
    if (!a.length) return { n: 0, median: 0, p95: 0, max: 0 };
    var m = a.length >> 1;
    return {
      n: a.length,
      median: Math.round(a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2),
      p95: Math.round(percentile(a, 0.95)),
      max: Math.round(a[a.length - 1])
    };
  }

  /*
   * new Sampler({now, raf, setTimeout, clearTimeout, onDone, durationMs})
   * start(trigger): begin a window (first session, or on demand from Health).
   * noteKey(t0): an arrow key was dispatched at t0; the sample lands on the next
   *   painted frame (rAF callback), so it is press-to-focus-on-screen, not just
   *   handler time. Without rAF it falls back to a 0 ms timer and says so.
   * noteArrow(): an arrow press/repeat; keeps the frame loop counting held-arrow
   *   frame intervals for HELD_WINDOW_MS after the last one.
   * noteImage(w, h): artwork finished loading/decoding in the window. Sizes are
   *   decoded pixel dimensions; download bytes are not honestly measurable for
   *   cross-origin provider art, so none are claimed.
   * stop(): finish now and return the result; the duration timer does the same.
   */
  function Sampler(opts) {
    opts = opts || {};
    this._now = opts.now || function () { return Date.now(); };
    this._raf = opts.raf || null;
    this._set = opts.setTimeout || function (f, ms) { return setTimeout(f, ms); };
    this._clear = opts.clearTimeout || function (id) { clearTimeout(id); };
    this._onDone = opts.onDone || function () {};
    this.durationMs = opts.durationMs || 30000;
    this.active = false;
  }
  Sampler.prototype.start = function (trigger) {
    if (this.active) return false;
    this.active = true;
    this.trigger = trigger === 'manual' ? 'manual' : 'first';
    this.startedAt = this._now();
    this.keys = [];
    this.frames = 0; this.dropped = 0; this.longest = 0;
    this.lastFrame = 0; this.lastArrow = 0; this.loopOn = false;
    this.images = 0; this.pixels = 0; this.maxW = 0; this.maxH = 0;
    this.rafUsed = !!this._raf;
    var self = this;
    this.timer = this._set(function () { self.stop(); }, this.durationMs);
    return true;
  };
  Sampler.prototype._frameLoop = function () {
    if (this.loopOn || !this._raf) return;
    this.loopOn = true;
    var self = this;
    var step = function () {
      if (!self.active) { self.loopOn = false; return; }
      var t = self._now();
      if (t - self.lastArrow > HELD_WINDOW_MS) { self.loopOn = false; self.lastFrame = 0; return; }
      if (self.lastFrame) {
        var gap = t - self.lastFrame;
        self.frames++;
        if (gap > self.longest) self.longest = gap;
        if (gap > LONG_FRAME_MS) self.dropped += Math.max(1, Math.round(gap / FRAME_MS) - 1);
      }
      self.lastFrame = t;
      self._raf(step);
    };
    this._raf(step);
  };
  Sampler.prototype.noteArrow = function () {
    if (!this.active) return;
    this.lastArrow = this._now();
    this._frameLoop();
  };
  Sampler.prototype.noteKey = function (t0) {
    if (!this.active) return;
    var self = this;
    var land = function () {
      if (!self.active || self.keys.length >= MAX_KEY_SAMPLES) return;
      var ms = self._now() - t0;
      if (ms >= 0 && ms < 5000) self.keys.push(ms);
    };
    if (this._raf) this._raf(land); else this._set(land, 0);
  };
  Sampler.prototype.noteImage = function (w, h) {
    if (!this.active) return;
    w = Math.round(+w) || 0; h = Math.round(+h) || 0;
    if (w <= 0 || h <= 0 || w > 20000 || h > 20000) return;
    this.images++;
    this.pixels += w * h;
    if (w * h > this.maxW * this.maxH) { this.maxW = w; this.maxH = h; }
  };
  Sampler.prototype.result = function () {
    var k = summarise(this.keys || []);
    return {
      trigger: this.trigger || 'first',
      durationMs: Math.max(0, Math.round(this._now() - (this.startedAt || this._now()))),
      keyN: k.n, keyMedian: k.median, keyP95: k.p95, keyMax: k.max,
      frames: this.frames || 0, dropped: this.dropped || 0,
      longestFrame: Math.round(this.longest || 0),
      images: this.images || 0, imagePixels: this.pixels || 0,
      maxImageW: this.maxW || 0, maxImageH: this.maxH || 0,
      raf: !!this.rafUsed
    };
  };
  Sampler.prototype.stop = function () {
    if (!this.active) return null;
    this.active = false;
    if (this.timer != null) this._clear(this.timer);
    this.timer = null;
    var r = this.result();
    this._onDone(r);
    return r;
  };
  // A window with almost no input proves nothing: the first-session sampler only
  // counts as done (and is stored) once it saw real browsing or real artwork.
  function enough(r) { return !!r && (r.keyN >= 3 || r.images >= 5); }

  var api = {
    MODERN_MIN_ENGINE: MODERN_MIN_ENGINE, OVERRIDES: OVERRIDES,
    engineOf: engineOf, detect: detect, cleanOverride: cleanOverride,
    resolve: resolve, ceilings: ceilings, summarise: summarise,
    Sampler: Sampler, enough: enough
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.visualcap = api; }
})(this);
