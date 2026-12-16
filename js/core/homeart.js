/*
 * Home artwork background: the focused title's backdrop (or poster) behind the whole Home
 * screen, dimmed so the rows stay readable. This is the same picture the hero already loads
 * (js/ui/screens-browse.js stretches that one layer over the full screen), so it costs no
 * extra download and no second decode; what it adds is one full-screen raster and an opacity
 * crossfade, which is why Settings > Display can turn it off on a slow TV.
 *
 * No DOM here. This module decides which picture, whether the feature is on, and when a new
 * picture may replace the old one:
 *   - focus must settle first (SETTLE_MS), so a held arrow key browsing fast never loads or
 *     decodes a backdrop per step; only the title the viewer stops on is fetched;
 *   - the new picture is loaded before it is shown, so the crossfade never fades to a blank
 *     or half-decoded frame, and a picture that fails falls back to the brand backdrop
 *     instead of leaving the previous title's art behind the new title's text;
 *   - while the live channel background plays (js/core/homebg.js) this is suspended: the
 *     channel wins, and no artwork is loaded or decoded behind the video. When the channel
 *     stops, the focused title's picture comes back.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;

  var SETTLE_MS = 400;   // focus rests this long before a new picture is even loaded
  var FADE_MS = 450;     // the opacity crossfade (css: .hero-bg transition); keep the two in step

  // The picture for an item: its backdrop, else a movie / series / episode poster. A live
  // channel or genre chip without a backdrop has none ('' = the brand backdrop): a channel
  // logo stretched over the whole screen would be a blur, and the hero already shows it at
  // a sane size.
  // Sizes match what the hero always loaded, so the URL (and the browser cache entry) is
  // the very one the hero used before this feature existed.
  function artFor(item) {
    if (!item) return '';
    var url = item.backdrop ? U.artUrl(item.backdrop, 'w1280')
      : item.kind !== 'live' && item.kind !== 'genre' ? U.artUrl(item.logo, 'w780') : '';
    return U.safeUrl(url) || '';
  }

  // On unless the viewer turned it off (the preference defaults on; old saved data has no
  // key and reads as on), and never while the live channel background is the picture.
  function enabled(prefValue, liveOn) { return prefValue !== false && !liveOn; }

  /*
   * new Scheduler({
   *   load: function (url, done)   // fetch/decode url, then done(true|false); '' is never loaded.
   *                                // May return a cancel function, called when the load is superseded.
   *   settleMs: number             // focus-settle delay (default SETTLE_MS; a deliberate page
   *                                // open, e.g. detail, passes 0 so its backdrop loads at once)
   *   onCommit: function (url)     // show url now ('' = brand backdrop), crossfading from the old
   *   timers: { set(fn, ms), clear(id) }   // injectable, as in featured.Rotator
   * })
   * show(url) is called on every focus change; suspend()/resume() follow the live background
   * (and leaving Home); stop() cancels anything pending without forgetting what is shown.
   * Every method returns what it did, which the tests assert and the UI ignores.
   */
  function Scheduler(opts) {
    opts = opts || {};
    this._load = opts.load || function (url, done) { done(true); };
    this._settleMs = opts.settleMs == null ? SETTLE_MS : opts.settleMs;
    this._onCommit = opts.onCommit || function () {};
    var g = typeof window !== 'undefined' ? window : root;
    this.timers = opts.timers || { set: function (f, ms) { return g.setTimeout(f, ms); }, clear: function (id) { g.clearTimeout(id); } };
    this.current = '';    // the picture on screen ('' = brand backdrop)
    this.wanted = '';     // the focused title's picture, shown or not
    this.pending = null;  // waiting out the settle delay
    this.loading = null;  // being loaded, not yet shown
    this.suspended = false;
    this.timer = null;
    this._cancelLoad = null; // cancels the load in flight, when the loader offers one
    this.gen = 0;         // bumped whenever a load in flight stops mattering
  }
  Scheduler.prototype._arm = function () {
    var self = this;
    if (this.timer != null) this.timers.clear(this.timer);
    this.timer = this.timers.set(function () {
      self.timer = null;
      var url = self.pending;
      self.pending = null;
      if (url == null || self.suspended) return;
      if (!url) { self._commit(''); return; }
      self.loading = url;
      var gen = ++self.gen;
      var cancel = self._load(url, function (ok) {
        if (gen !== self.gen || self.suspended) return; // superseded, suspended or stopped
        self.loading = null;
        self._cancelLoad = null;
        // A failed picture means the brand backdrop, not the previous title's art.
        self._commit(ok ? url : '');
      });
      // A load that already answered synchronously (browser cache) needs no cancel.
      self._cancelLoad = self.loading === url && typeof cancel === 'function' ? cancel : null;
    }, this._settleMs);
  };
  Scheduler.prototype._commit = function (url) {
    if (url === this.current) return 'keep';
    this.current = url;
    this._onCommit(url);
    return 'commit';
  };
  Scheduler.prototype.show = function (url) {
    url = url || '';
    this.wanted = url;
    if (this.suspended) return 'suspended';
    if (url === this.current && this.pending == null && this.loading == null) return 'keep';
    if (url === this.pending || url === this.loading) return 'wait';
    // Back on the picture already shown, before a pending one replaced it: drop the pending
    // one and keep what is on screen (no reload, no fade).
    if (url === this.current) { this.stop(); return 'keep'; }
    this.pending = url;
    this.gen++;           // a load for an earlier title no longer matters
    this.loading = null;
    this._dropLoad();
    this._arm();
    return 'pending';
  };
  // The live channel (or another screen) is the picture now: load and decode nothing.
  Scheduler.prototype.suspend = function () {
    this.suspended = true;
    this.stop();
    return 'suspended';
  };
  Scheduler.prototype.resume = function () {
    this.suspended = false;
    return this.show(this.wanted);
  };
  Scheduler.prototype._dropLoad = function () {
    var c = this._cancelLoad;
    this._cancelLoad = null;
    if (c) { try { c(); } catch (e) { /* a broken cancel must not break navigation */ } }
  };
  // Cancel the settle timer and any load in flight; what is shown stays shown.
  Scheduler.prototype.stop = function () {
    if (this.timer != null) this.timers.clear(this.timer);
    this.timer = null;
    this.pending = null;
    this.loading = null;
    this._dropLoad();
    this.gen++;
    return 'stop';
  };

  var api = { SETTLE_MS: SETTLE_MS, FADE_MS: FADE_MS, artFor: artFor, enabled: enabled, Scheduler: Scheduler };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.homeart = api; }
})(this);
