/*
 * Focus details: the hero learns about the title the viewer rests on, not only the ones they open.
 *
 * Until now the hero above the rows showed TMDB's synopsis, rating, genre and backdrop only for
 * a title that a detail visit had already enriched; a title never opened showed the provider's
 * bare name. This controller asks TMDB (app.enrich: the viewer's own key, off by default) for the
 * movie or series the focus has rested on, and tells the screen when the answer changed the
 * title, so the hero redraws its text and its backdrop crossfades in (js/core/homeart.js).
 *
 * No DOM here. The rules:
 *   - the focus must rest SETTLE_MS first: a held arrow key never sends a request per step,
 *     only the title stopped on is asked about (TMDB's own client then rate limits and caches);
 *   - only movies and series: no channel or genre chip; an episode asks about its series, and
 *     view() lends it the series' story, backdrop and people where it has none of its own;
 *   - an answer that lands after the focus moved on fills the catalog item (the next visit has
 *     it) but redraws nothing: only the title still focused is redrawn, once;
 *   - a private session sends nothing: app.enrich reads saved answers only there;
 *   - credits(item) is the director / top-cast line, from what the provider or TMDB filled.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  var SETTLE_MS = 500;   // a little longer than homeart's 400: this one may cost a request
  var CAST_MAX = 4;      // names on the hero's cast line
  var NAME_MAX = 60;     // one name, cut (provider strings can be anything)
  var KINDS = { movie: 1, series: 1 };
  // What an episode borrows from its series when it has none of its own (the hero of a
  // "Continue watching" episode shows the series' story, backdrop and people, as a viewer expects).
  // Story and genre come in pairs (provider's, TMDB's Arabic): lent together, only when the episode
  // has neither, so an episode's own English plot is never replaced by the series' Arabic one.
  var LEND = ['backdrop', 'rating', 'year', 'cast', 'director', 'tmdbLogo'];
  var PAIRS = [['plot', 'plotAr'], ['genre', 'genreAr']];

  function eligible(item) { return !!(item && KINDS[item.kind] && !item.unavailable); }

  // The title to ask TMDB about for a focused item: a movie or series itself, an episode's series.
  // seriesOf(id) -> the series or null. Returns null when there is nothing to ask about.
  function target(item, seriesOf) {
    if (!item) return null;
    if (item.kind === 'episode') {
      var s = item.seriesId && seriesOf ? seriesOf(item.seriesId) : null;
      return eligible(s) ? s : null;
    }
    return eligible(item) ? item : null;
  }

  // The item as the hero reads it: an episode with its series' details filling its gaps.
  // A copy, so the catalog's episode is never changed; anything else is returned as it is.
  function view(item, series) {
    if (!item || item.kind !== 'episode' || !series || series.kind !== 'series') return item;
    var o = {}, k;
    for (k in item) if (Object.prototype.hasOwnProperty.call(item, k)) o[k] = item[k];
    for (var i = 0; i < LEND.length; i++) { k = LEND[i]; if (!o[k] && series[k]) o[k] = series[k]; }
    for (var j = 0; j < PAIRS.length; j++) {
      var a = PAIRS[j][0], b = PAIRS[j][1];
      if (!o[a] && !o[b]) { if (series[a]) o[a] = series[a]; if (series[b]) o[b] = series[b]; }
    }
    return o;
  }

  // "A, B, C" (the provider's string or TMDB's) -> at most max trimmed, distinct names.
  function names(s, max) {
    var out = [], seen = {};
    var parts = String(s || '').split(/\s*[,\u060C;|]\s*/);
    for (var i = 0; i < parts.length && out.length < max; i++) {
      var n = parts[i].replace(/\s+/g, ' ').trim().slice(0, NAME_MAX), key = '$' + n.toLowerCase();
      if (n && !seen[key]) { seen[key] = 1; out.push(n); }
    }
    return out;
  }

  // { director: 'A, B' | '', cast: 'C, D, E, F' | '' } for the hero's credits line.
  function credits(item) {
    if (!item || item.kind === 'live' || item.kind === 'genre') return { director: '', cast: '' };
    return { director: names(item.director, 2).join(', '), cast: names(item.cast, CAST_MAX).join(', ') };
  }

  /*
   * new Controller({
   *   enrich: function (item, done(changed)),   // app.enrich; may never call done (failure)
   *   onLanded: function (item),                // the focused item's title changed: redraw it
   *   seriesOf: function (id) -> series|null,   // an episode asks about its series
   *   settleMs: number,                         // default SETTLE_MS
   *   timers: { set(fn, ms), clear(id) }        // injectable
   * })
   * focus(item) on every hero render; stop() when the screen is left.
   * Methods return what they did (the tests read it; the UI ignores it).
   */
  function Controller(opts) {
    opts = opts || {};
    this._enrich = opts.enrich || function () {};
    this._onLanded = opts.onLanded || function () {};
    this._seriesOf = opts.seriesOf || null;
    this._settleMs = opts.settleMs == null ? SETTLE_MS : opts.settleMs;
    var g = typeof window !== 'undefined' ? window : root;
    this.timers = opts.timers || { set: function (f, ms) { return g.setTimeout(f, ms); }, clear: function (id) { g.clearTimeout(id); } };
    this.item = null;   // the focused title
    this.timer = null;
    this.gen = 0;
  }
  Controller.prototype._clear = function () {
    if (this.timer != null) this.timers.clear(this.timer);
    this.timer = null;
  };
  Controller.prototype.focus = function (item) {
    if (item === this.item) return 'same'; // a redraw of the same title asks nothing again
    this._clear();
    this.item = item;
    var gen = ++this.gen;
    var ask = target(item, this._seriesOf);
    if (!ask) return 'skip';
    var self = this;
    this.timer = this.timers.set(function () {
      self.timer = null;
      if (gen !== self.gen) return;
      // Decided by what is focused when the answer lands, not by when it was asked: coming
      // back to the title (or to another episode of the same series) still redraws it.
      self._enrich(ask, function (changed) {
        var cur = self.item;
        if (changed && cur && target(cur, self._seriesOf) === ask) self._onLanded(cur);
      });
    }, this._settleMs);
    return 'armed';
  };
  Controller.prototype.stop = function () { this._clear(); this.item = null; this.gen++; return 'stopped'; };

  var api = { Controller: Controller, credits: credits, names: names, eligible: eligible, target: target, view: view, LEND: LEND, PAIRS: PAIRS, SETTLE_MS: SETTLE_MS, CAST_MAX: CAST_MAX };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.focusmeta = api; }
})(this);
