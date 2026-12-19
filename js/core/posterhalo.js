/*
 * Poster halo («هالة البوستر», creative council idea 6): a soft ambient glow behind the
 * focused poster / wide card, made from an enlarged, low-opacity copy of the card's own
 * artwork (css: .card-halo; the enlargement softens it and a radial mask feathers the
 * edge). No colour extraction, no blur filter, no WebGL, no Ken Burns, no glass, and no
 * extra download: the DOM layer reuses the exact URL the card already loaded, and only
 * after that picture has actually arrived, so a failed poster is never requested twice.
 *
 * No DOM here. This module decides whether the halo may exist at all and when it may
 * appear:
 *   - modern visual tier only (js/core/visualcap.js): the compatibility floor keeps the
 *     plain card exactly as it was, mask syntax and extra raster included;
 *   - never in High contrast, cinema mode or Reduce motion, and never over the live
 *     Home background (one picture at a time, as with the artwork background);
 *   - focus must settle first (SETTLE_MS, the hero background's own pause), so a held
 *     arrow key never grows a halo per step: moving on cancels the pending halo and
 *     fades the shown one out, and only the title the viewer stops on glows;
 *   - the old halo fades out over FADE_MS while the new one waits out its settle, then
 *     fades in over the same span, so the two crossfade instead of snapping;
 *   - if the card's artwork is still loading when the settle ends, the halo waits a
 *     bounded number of short retries for it rather than fetching anything itself.
 *
 * The controller is keyed by an opaque focus key (row + title, or grid title) with an
 * opaque payload (the card element). A rebuild that replaces the card under the same
 * key transfers the shown halo at once: same title, already settled, no flicker.
 */
(function (root) {
  'use strict';

  var SETTLE_MS = 400;   // focus rests this long before a halo may appear (homeart's pause)
  var FADE_MS = 450;     // opacity crossfade (css: .card-halo transition); keep the two in step
  var MAX_OPACITY = 0.28; // the css cap (.card-halo-on); a glow, never a second poster
  var RETRY_MS = 150;    // artwork still loading: check again this soon
  var MAX_RETRIES = 20;  // ...but give up after ~3 s (a failed poster stays plain)

  // Only titles with real artwork glow. A live channel's logo enlarged behind its tile
  // would be a smear (the hero already shows it at a sane size) and a genre chip has no
  // picture at all; both stay plain, as does anything unknown.
  function eligibleKind(kind) { return kind === 'movie' || kind === 'series' || kind === 'episode'; }

  // state: {tier, highContrast, cinema, reducedMotion, liveBg}. Every guard is a plain
  // boolean the wiring reads from the body class / preferences, so the tests pin each
  // one without a DOM.
  function enabled(state) {
    state = state || {};
    return state.tier === 'modern' && !state.highContrast && !state.cinema &&
      !state.reducedMotion && !state.liveBg;
  }

  /*
   * new Controller({
   *   show: function (payload)        // put the halo on this card now (fade in)
   *   hide: function (payload, now)   // fade it out, or remove at once when now is true
   *   ready: function (payload)       // the card's own artwork has loaded (default: yes)
   *   immediate: boolean              // collapse the shown one at once instead of crossfading
   *                                   // it out (the expanding focus card, js/core/focuscard.js,
   *                                   // shares this settle machine; navigation never waits on it)
   *   settleMs: number                // default SETTLE_MS
   *   timers: { set(fn, ms), clear(id) }   // injectable, as in homeart.Scheduler
   * })
   * focus(key, payload, allowed) is called on every render with the focused card (or
   * null / allowed=false when there is none or a guard is off); it is idempotent, so
   * re-renders never restart the settle. off() is blur / leave: nothing pending, the
   * shown halo removed at once. Every method returns what it did, for the tests.
   */
  function Controller(opts) {
    opts = opts || {};
    this._show = opts.show || function () {};
    this._hide = opts.hide || function () {};
    this._ready = opts.ready || function () { return true; };
    this._immediate = !!opts.immediate;
    this._settleMs = opts.settleMs == null ? SETTLE_MS : opts.settleMs;
    var g = typeof window !== 'undefined' ? window : root;
    this.timers = opts.timers || { set: function (f, ms) { return g.setTimeout(f, ms); }, clear: function (id) { g.clearTimeout(id); } };
    this.current = null;  // {key, payload} whose halo is shown (or fading back in)
    this.pending = null;  // {key, payload} waiting out the settle / artwork retries
    this.timer = null;
    this.retries = 0;
    this.fading = false;  // the shown halo was told to fade out (focus moved on)
  }
  Controller.prototype._arm = function (ms) {
    var self = this;
    if (this.timer != null) this.timers.clear(this.timer);
    this.timer = this.timers.set(function () {
      self.timer = null;
      var p = self.pending;
      if (!p) return;
      if (!self._ready(p.payload)) {
        if (++self.retries > MAX_RETRIES) { self.pending = null; return; }
        self._arm(RETRY_MS);
        return;
      }
      self.pending = null;
      self.current = p;
      self.fading = false;
      self._show(p.payload);
    }, ms);
  };
  Controller.prototype._cancelPending = function () {
    if (this.timer != null) this.timers.clear(this.timer);
    this.timer = null;
    this.pending = null;
    this.retries = 0;
  };
  // The shown one leaves: a crossfade for the halo (kept as current, so stepping
  // back restores it), an immediate collapse in immediate mode.
  Controller.prototype._dismiss = function () {
    if (!this.current) return;
    if (this._immediate) {
      var p = this.current;
      this.current = null;
      this._hide(p.payload, true);
    } else if (!this.fading) { this.fading = true; this._hide(this.current.payload, false); }
  };
  Controller.prototype.focus = function (key, payload, allowed) {
    if (key == null || !payload) return this.off();
    if (!allowed) {
      // An ineligible title (live logo, chip) or a guard now off: no new halo, and the
      // shown one fades out instead of snapping (High contrast also hides it in CSS).
      this._cancelPending();
      this._dismiss();
      return 'off';
    }
    // The card already glowing (maybe fading out after a step away and back): keep it,
    // or bring it back. A rebuilt card under the same key takes the halo over at once.
    if (this.current && this.current.key === key) {
      this._cancelPending();
      if (this.current.payload !== payload) {
        if (this._immediate) {
          this._dismiss();
          this.current = { key: key, payload: payload };
          this._show(payload);
          return 'transfer';
        }
        this._hide(this.current.payload, true);
        this.current = { key: key, payload: payload };
        this.fading = false;
        if (this._ready(payload)) { this._show(payload); return 'transfer'; }
        this.current = null;
        this.pending = { key: key, payload: payload };
        this._arm(RETRY_MS);
        return 'wait-art';
      }
      if (this.fading) { this.fading = false; this._show(payload); return 'restore'; }
      return 'keep';
    }
    if (this.pending && this.pending.key === key) {
      this.pending.payload = payload; // rebuilt while waiting: glow the card on screen
      return 'wait';
    }
    // A new title: the old halo starts fading now, the new one only after the settle,
    // so fast browsing shows no halo at all and slow browsing crossfades.
    this._cancelPending();
    this._dismiss();
    this.pending = { key: key, payload: payload };
    this._arm(this._settleMs);
    return 'pending';
  };
  // Blur, leaving the screen, or a guard turning off: cancel anything pending and take
  // the shown halo away at once (a hidden screen keeps no raster and no timer).
  Controller.prototype.off = function () {
    this._cancelPending();
    if (this.current) { this._hide(this.current.payload, true); this.current = null; }
    this.fading = false;
    return 'off';
  };
  // Is this key the shown one right now (the wiring keeps the halo off an expanded card)?
  Controller.prototype.shown = function (key) { return !!(this.current && this.current.key === key); };

  var api = {
    SETTLE_MS: SETTLE_MS, FADE_MS: FADE_MS, MAX_OPACITY: MAX_OPACITY,
    RETRY_MS: RETRY_MS, MAX_RETRIES: MAX_RETRIES,
    eligibleKind: eligibleKind, enabled: enabled, Controller: Controller
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.posterhalo = api; }
})(this);
