/*
 * Round 6: the Home "featured" spotlight and the hero's meta line. Pure functions (no DOM), tested in Node.
 * pick(sources, opts): up to opts.max (default 5) titles for the spotlight, taken in order from lists the
 * app already computes (Continue Watching, Up next, Because you watched, suggestions, recently added,
 * the first movies/series). Only movies, series and episodes that are not unavailable and pass opts.ok
 * (hidden, adult and Kids rules); one per version group and one per series; titles with artwork first
 * (a spotlight without a picture is a poor spotlight), keeping each list's order.
 * metaParts(item, qualityLabel, lang): "year · genre · ★ rating · quality", only parts that exist.
 * With lang 'ar' an Arabic TMDB genre (item.genreAr, js/core/tmdb.js) is shown instead of the provider's.
 * Rotator: the spotlight's idle rotation timing (injectable clock and timers).
 * The spotlight no longer uses the rotator: while it has the focus its title must not
 * change by itself (key contract, LEDGER).
 */
(function (root) {
  'use strict';
  var KINDS = { movie: 1, series: 1, episode: 1 };

  function hasArt(it) { return !!(it && (it.backdrop || it.logo)); }

  // sources: [{ items: [...], why: 'continue' | 'upNext' | ... }] in priority order.
  function pick(sources, opts) {
    opts = opts || {};
    var max = opts.max || 5, ok = opts.ok || function () { return true; };
    var seen = {}, withArt = [], without = [];
    for (var s = 0; s < (sources || []).length; s++) {
      var src = sources[s], list = (src && src.items) || [];
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        if (!it || !KINDS[it.kind] || it.unavailable || !ok(it)) continue;
        var keys = [it.id];
        if (it._g) keys.push('g:' + it._g);
        if (it.kind === 'episode' && it.seriesId) keys.push(it.seriesId);
        if (it.kind === 'series') keys.push(it.id);
        var dup = false;
        for (var k = 0; k < keys.length; k++) if (seen[keys[k]]) dup = true;
        if (dup) continue;
        for (k = 0; k < keys.length; k++) seen[keys[k]] = 1;
        (hasArt(it) ? withArt : without).push({ item: it, why: src.why || '' });
        if (withArt.length >= max) return withArt;
      }
    }
    return withArt.concat(without).slice(0, max);
  }

  function metaParts(item, qualityLabel, lang) {
    var out = [];
    if (!item) return out;
    var y = item.year || item._y;
    if (y) out.push(String(y));
    var genre = lang === 'ar' && item.genreAr ? item.genreAr : item.genre;
    if (genre) out.push(String(genre).split(/\s*[,/|]\s*/).slice(0, 2).join(', '));
    var r = +item.rating;
    if (r > 0 && r <= 10) out.push('★ ' + (Math.round(r * 10) / 10));
    var q = item._q && qualityLabel ? qualityLabel(item._q) : '';
    if (q) out.push(q);
    return out;
  }

  /*
   * Rotator({ every, timers }): call poke() on every key (it restarts the wait), start()/stop() as the
   * spotlight gains and loses focus; onTick runs after `every` ms with no key. A stopped rotator never
   * fires. timers: { set(fn, ms), clear(id) } (defaults to setTimeout/clearTimeout).
   */
  function Rotator(opts) {
    this.every = opts.every || 9000;
    this.onTick = opts.onTick;
    this.canRun = opts.canRun || function () { return true; };
    var g = typeof window !== 'undefined' ? window : root;
    this.timers = opts.timers || { set: function (f, ms) { return g.setTimeout(f, ms); }, clear: function (id) { g.clearTimeout(id); } };
    this.on = false; this.id = null;
  }
  Rotator.prototype.arm = function () {
    var self = this;
    if (this.id != null) this.timers.clear(this.id);
    this.id = null;
    if (!this.on) return;
    this.id = this.timers.set(function () {
      self.id = null;
      if (!self.on) return;
      if (self.canRun()) self.onTick();
      self.arm();
    }, this.every);
  };
  Rotator.prototype.start = function () { this.on = true; this.arm(); };
  Rotator.prototype.stop = function () { this.on = false; this.arm(); };
  Rotator.prototype.poke = function () { if (this.on) this.arm(); };

  var api = { pick: pick, metaParts: metaParts, hasArt: hasArt, Rotator: Rotator };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.featured = api; }
})(this);
