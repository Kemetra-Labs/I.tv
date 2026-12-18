/*
 * Expanding focus card («كارت التركيز المتوسع», visual package 2 of 3): the card the
 * viewer rests on grows in place and shows the title's own backdrop, its real rating
 * and two lines of its story -- the streaming-app moment, without leaving the row or
 * the grid. Transform and opacity only: no layout moves, the strip / grid offsets,
 * the focus index and the edge counting never know it happened, and the neighbours
 * only glide a few pixels away (shiftFor) and dim, also by transform / opacity.
 *
 * Coordination with what already exists (the decision, also in docs/EVOLUTION.md):
 * the poster halo (js/core/posterhalo.js, 400 ms) still comes first as the soft
 * glow; this card settles later (SETTLE_MS, after the halo and after Focus Preview's
 * 500 ms metadata rest) and, while it is expanded, it replaces the halo on that same
 * card -- the wiring fades the halo out as the expansion opens, so the two never
 * stack two rasters on one card. Focus Preview itself is untouched: the hero above
 * the rows and the Movies / Series artwork background keep showing the same title;
 * the expanded card is the close-up of the card under the hand, fed only by data the
 * item already carries (provider fields, or what a detail visit / Focus Preview
 * already enriched). No new request is ever made for it: the backdrop panel reuses
 * the exact w1280 URL the hero / grid background already loaded for this title
 * (js/core/homeart.js artFor), so it is a cache hit, not a download.
 *
 * No DOM here. The rules:
 *   - modern visual tier only; never High contrast, cinema, Reduce motion, the live
 *     Home background, the fast belt (a held arrow / rapid presses) or under a dialog;
 *   - only movie / series / episode cards with something real to show (a backdrop, a
 *     rating or a story): a title with none of the three never grows an empty panel,
 *     and live logos and genre chips stay plain, as with the halo;
 *   - focus must rest SETTLE_MS first; moving on, a dialog, blur or leaving cancels
 *     a pending expansion and collapses a shown one at once;
 *   - a rebuild that replaces the card under the same key transfers the expansion
 *     at once (same title, already settled), as the halo does.
 */
(function (root) {
  'use strict';

  var SETTLE_MS = 550;  // after the halo (400) and Focus Preview's rest (500): the richest layer last
  var EXPAND_MS = 320;  // transform / opacity glide (css: .card-expanded); keep the two in step
  var PLOT_MAX = 220;   // story text kept for the two panel lines (css clips to two lines)
  // Neighbour glide, by distance from the focused card: enough to clear the grown
  // card's overlap (~27 px each side at the css scales), fading with distance.
  var SHIFT = [0, 38, 18];

  function eligibleKind(kind) { return kind === 'movie' || kind === 'series' || kind === 'episode'; }

  // state: {tier, highContrast, cinema, reducedMotion, liveBg, belt, modal} -- the
  // halo's guards plus the two moments an expansion must never start or survive.
  function enabled(state) {
    state = state || {};
    return state.tier === 'modern' && !state.highContrast && !state.cinema &&
      !state.reducedMotion && !state.liveBg && !state.belt && !state.modal;
  }

  // What the panel may show, real data only: {backdrop, rating, year, plot}.
  // plot is the language-chosen story the wiring passes (tmdb.plotFor); a rating
  // outside (0, 10] and a year that is not a plausible year are provider noise and
  // stay missing, exactly as the hero's meta line treats them. Returns null when
  // there is nothing real to show: no panel, no growth.
  function content(item, plot) {
    if (!item || !eligibleKind(item.kind) || item.unavailable) return null;
    var backdrop = typeof item.backdrop === 'string' && item.backdrop ? item.backdrop : '';
    var r = +item.rating;
    var rating = r > 0 && r <= 10 ? '\u2605 ' + (Math.round(r * 10) / 10) : '';
    var y = +item.year;
    var year = y >= 1900 && y <= 2100 ? String(Math.floor(y)) : '';
    var story = typeof plot === 'string' ? plot.replace(/\s+/g, ' ').replace(/^ | $/g, '') : '';
    if (story.length > PLOT_MAX) story = story.slice(0, PLOT_MAX);
    if (!backdrop && !rating && !story) return null;
    return { backdrop: backdrop, rating: rating, year: year, plot: story };
  }

  // How far a neighbour at this distance glides away, in px (0 = stay). The wiring
  // signs it: away from the focused card, mirrored in RTL.
  function shiftFor(distance) {
    var d = Math.abs(Math.floor(+distance || 0));
    return d < SHIFT.length ? SHIFT[d] : 0;
  }

  // The transform origin for a card at a row / grid edge, so growth opens inward
  // instead of off the frame: first column grows from its outer edge, last column
  // likewise, everything else from the centre. rtl mirrors which edge is outer.
  function originFor(col, cols, rtl) {
    if (!(cols > 1) || col == null) return 'center';
    var edge = col <= 0 ? 'first' : col >= cols - 1 ? 'last' : '';
    if (!edge) return 'center';
    var left = (edge === 'first') !== !!rtl; // first column is the right edge in RTL
    return (left ? 'left' : 'right') + ' center';
  }

  /*
   * new Controller({
   *   show: function (payload)   // expand this card now
   *   hide: function (payload)   // collapse it at once (the css glides it back)
   *   settleMs: number           // default SETTLE_MS
   *   timers: { set(fn, ms), clear(id) }   // injectable, as in posterhalo
   * })
   * focus(key, payload, allowed) on every focus render (idempotent); off() is blur /
   * leave / dialog. Unlike the halo there is no crossfade to protect: a shown
   * expansion collapses the moment focus moves, so navigation never waits on it.
   * Methods return what they did, for the tests.
   */
  function Controller(opts) {
    opts = opts || {};
    this._show = opts.show || function () {};
    this._hide = opts.hide || function () {};
    this._settleMs = opts.settleMs == null ? SETTLE_MS : opts.settleMs;
    var g = typeof window !== 'undefined' ? window : root;
    this.timers = opts.timers || { set: function (f, ms) { return g.setTimeout(f, ms); }, clear: function (id) { g.clearTimeout(id); } };
    this.current = null;  // {key, payload} expanded now
    this.pending = null;  // {key, payload} waiting out the settle
    this.timer = null;
  }
  Controller.prototype._arm = function () {
    var self = this;
    if (this.timer != null) this.timers.clear(this.timer);
    this.timer = this.timers.set(function () {
      self.timer = null;
      var p = self.pending;
      if (!p) return;
      self.pending = null;
      self.current = p;
      self._show(p.payload);
    }, this._settleMs);
  };
  Controller.prototype._cancelPending = function () {
    if (this.timer != null) this.timers.clear(this.timer);
    this.timer = null;
    this.pending = null;
  };
  Controller.prototype._collapse = function () {
    if (!this.current) return false;
    var p = this.current;
    this.current = null;
    this._hide(p.payload);
    return true;
  };
  Controller.prototype.focus = function (key, payload, allowed) {
    if (key == null || !payload) return this.off();
    if (!allowed) {
      // A guard closed (belt, dialog, theme) or nothing real to show: collapse now.
      this._cancelPending();
      this._collapse();
      return 'off';
    }
    if (this.current && this.current.key === key) {
      this._cancelPending();
      if (this.current.payload !== payload) {
        // Rebuilt under the same title: the new card takes the expansion at once.
        this._collapse();
        this.current = { key: key, payload: payload };
        this._show(payload);
        return 'transfer';
      }
      return 'keep';
    }
    if (this.pending && this.pending.key === key) {
      this.pending.payload = payload; // rebuilt while waiting: expand the card on screen
      return 'wait';
    }
    // A new title: the old expansion collapses at once, the new one only after the
    // settle, so fast browsing never grows a card per step.
    this._cancelPending();
    this._collapse();
    this.pending = { key: key, payload: payload };
    this._arm();
    return 'pending';
  };
  // Blur, leaving the screen, or a dialog opening: nothing pending, nothing shown.
  Controller.prototype.off = function () {
    this._cancelPending();
    this._collapse();
    return 'off';
  };
  // Is this key the expanded one right now (the wiring keeps the halo off it)?
  Controller.prototype.shown = function (key) { return !!(this.current && this.current.key === key); };

  var api = {
    SETTLE_MS: SETTLE_MS, EXPAND_MS: EXPAND_MS, PLOT_MAX: PLOT_MAX, SHIFT: SHIFT,
    eligibleKind: eligibleKind, enabled: enabled, content: content,
    shiftFor: shiftFor, originFor: originFor, Controller: Controller
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.focuscard = api; }
})(this);
