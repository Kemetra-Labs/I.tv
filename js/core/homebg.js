/*
 * Live Home background: the last (or currently playing) live channel keeps playing behind the
 * Home screen while the viewer browses. No DOM here; the app wires this controller to the one
 * shared engine, so the background is the same single player instance as the Live TV preview,
 * the guide's corner window and full screen. That is the whole one-connection guarantee:
 *
 *   - a channel already playing (full screen, preview, guide corner) is adopted as-is: no
 *     play() call, so no new provider connection and no reload;
 *   - a cold start plays the last channel through that same engine, as a preview (not counted
 *     as a chosen play, like the Live TV preview box);
 *   - opening content or the Live TV screen hands the stream over to that screen, which
 *     promotes, adopts, replaces or stops it through the same engine (its load() closes the
 *     previous source first), so two streams never run at once;
 *   - leaving Home for anywhere else stops the engine, which is also the mute: AVPlay has no
 *     per-player mute, so stopping is the only clean silence on both platforms.
 *
 * Off by default (library pref `homeLiveBg`): Home is the first screen, and auto-starting a
 * stream there would spend the subscription's one connection (and bandwidth, with sound)
 * before the viewer asked for anything. A hidden / adult / Kids-blocked channel never starts
 * and is never adopted, and a stream that failed for good is not restarted by a data refresh:
 * it retries only when the viewer leaves Home and comes back.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  // Engine states in which a stream is (or is becoming) the picture on screen.
  var ACTIVE = { loading: 1, playing: 1, buffering: 1, paused: 1, retrying: 1, offline: 1 };
  // Leaving Home for these keeps the same stream: the player promotes it (or replaces it
  // through the same engine), Live TV adopts it into the preview box or replaces it there.
  var HAND_OVER = { player: 1, live: 1 };

  function isActive(state) { return !!ACTIVE[state]; }
  function handsOver(next) { return !!HAND_OVER[next]; }

  /*
   * new Controller({
   *   engine: the shared engine (or a function returning it),
   *   enabled: function () -> bool   (the setting, and not a private session),
   *   lastChannel: function () -> channel|null   (most recent live channel still in the catalog),
   *   blocked: function (channel) -> bool   (hidden, adult, Kids, or gone from the catalog),
   *   sources: function (channel) -> [urls]|null   (backup sources, like the preview's),
   *   onChange: function (channel|null, engineState)   (the Home screen's class and badge)
   * })
   * Every method returns what it did ('start', 'keep', 'hand-over', 'stop', 'off', 'none',
   * 'busy', 'blocked', 'error'), which the tests assert and the app ignores.
   */
  function Controller(opts) {
    opts = opts || {};
    this._engine = opts.engine;
    this._enabled = opts.enabled || function () { return false; };
    this._lastChannel = opts.lastChannel || function () { return null; };
    this._blocked = opts.blocked || function () { return false; };
    this._sources = opts.sources || null;
    this._onChange = opts.onChange || null;
    this.channel = null;   // the channel shown behind Home, while this controller owns it
    this.own = false;      // true while Home owns the stream (false after a hand-over)
    this.held = false;     // stopped on purpose while staying on Home ("Still watching?"): a data
                           // refresh must not restart it; leaving and returning to Home may
  }
  Controller.prototype._e = function () { return typeof this._engine === 'function' ? this._engine() : this._engine; };
  Controller.prototype._notify = function () {
    if (this._onChange) this._onChange(this.own ? this.channel : null, this._e() ? this._e().state : 'idle');
  };

  // Home is on screen (entered, resumed after a suspension, or its data changed).
  Controller.prototype.enter = function () {
    this.held = false;
    var e = this._e();
    if (!e) return 'none';
    if (!this._enabled()) return this.own ? this.stop() : 'off';
    var item = e.item;
    if (item && isActive(e.state)) {
      if (item.kind !== 'live') return 'busy'; // never hijack a film, never open a second stream
      if (this._blocked(item)) { this.own = true; this.channel = item; this.stop(); return 'blocked'; }
      // Adopt the stream that is already playing: no play() call, no new connection.
      var same = this.own && this.channel && this.channel.id === item.id;
      this.channel = item; this.own = true;
      e.setRect(null);
      this._notify();
      return same ? 'keep' : 'adopt';
    }
    if (item && item.kind === 'live' && e.state === 'error') {
      // It failed for good behind Home: keep the badge, do not restart it on every refresh.
      // Leaving Home stops the engine, so the next visit tries once more, bounded as usual.
      this.channel = item; this.own = true;
      this._notify();
      return 'error';
    }
    var last = this._lastChannel();
    if (!last || !last.url || last.kind !== 'live' || this._blocked(last)) {
      this.channel = null; this.own = false;
      this._notify();
      return 'none';
    }
    var urls = this._sources ? this._sources(last) : null;
    e.setRect(null);
    e.play(last, { preview: true, urls: urls && urls.length ? urls : null });
    this.channel = last; this.own = true;
    this._notify();
    return 'start';
  };

  // Home's data or the setting changed while Home is on screen.
  Controller.prototype.sync = function () {
    if (this.held && !this.own) return 'held';
    if (!this._enabled()) return this.own ? this.stop() : 'off';
    if (this.own && this.channel && this._blocked(this.channel)) { this.stop(); return 'blocked'; }
    if (!this.own) return this.enter(); // the catalog arrived, or the setting was turned on
    this._notify();
    return this._e() && this._e().state === 'error' ? 'error' : 'keep';
  };

  // Leaving Home for `next`: hand the stream to the player / Live TV, stop it anywhere else.
  Controller.prototype.leave = function (next) {
    if (!this.own) return 'none';
    if (handsOver(next)) {
      this.own = false; this.channel = null;
      this._notify();
      return 'hand-over';
    }
    return this.stop();
  };

  // Stop the background stream (leaving Home, the setting turned off, "Still watching?"
  // unanswered). Only a stream this controller owns is stopped.
  Controller.prototype.stop = function () {
    if (!this.own) return 'none';
    var e = this._e();
    this.own = false; this.channel = null;
    if (e) e.stop();
    this._notify();
    return 'stop';
  };

  // "Still watching?" went unanswered while Home was on screen: stop, and stay stopped
  // until the viewer leaves Home and comes back (sync() alone must not restart it).
  Controller.prototype.hold = function () {
    var r = this.stop();
    this.held = true;
    return r;
  };

  // The engine changed state: the badge follows (connecting, buffering, failed).
  Controller.prototype.stateChanged = function () { if (this.own) this._notify(); };

  var api = { Controller: Controller, isActive: isActive, handsOver: handsOver };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.homebg = api; }
})(this);
