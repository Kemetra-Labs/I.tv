/*
 * Cinematic pause screen (lane V1). Pure and ES5: no DOM, no network, no clock.
 *
 * What it decides for the player (js/ui/screen-player.js owns the DOM):
 *  - allowed(state): whether the cinematic layer may replace the plain paused
 *    badge and back the buffering spinner with the title's own backdrop. The
 *    backdrop is the heavy part (one full-screen picture), so it is modern-tier
 *    only; the compatibility tier keeps the badge and the plain spinner exactly
 *    as before and downloads nothing. High contrast keeps the badge too (a dark
 *    logo could vanish on black, the lane F5 rule, and decorative art is off
 *    there), cinema mode keeps its dimmed-OSD contract untouched, and a title
 *    this profile may not see (hidden category, adult while hidden, a Kids
 *    profile's blocked title: the caller's app.isBlocked) never lends its art,
 *    logo or story. Live channels are out: their pause is the archive
 *    timeshift, and the channel logo already sits in the OSD. Reduce motion is
 *    not a gate: nothing here moves, the layer only fades in, and the global
 *    reduce-motion rule (css/app.css) already kills that fade, so the screen
 *    simply appears.
 *  - content(item, series): what the panel may say, real data only. The name
 *    is the series' for an episode (the logo is the series'), the backdrop is
 *    the episode's own or its series', the story is the episode's plot or its
 *    series' -- never invented, never borrowed from another title. Missing
 *    facts stay missing (''): no backdrop means the panel rests on the dimmed
 *    paused frame itself, no story means no story line.
 *  - times(pos, dur) / bubble(target, dur): the real remaining time, only
 *    when the stream reported a length. An unknown length says nothing
 *    rather than guessing, exactly like the time bar.
 *
 * The layer is display only: it takes no focus and no key, and the player
 * drops it the moment playback resumes, fails or ends, so every control
 * keeps working exactly as it did under the plain badge.
 */
(function (root) {
  'use strict';

  var NAME_MAX = 120, PLOT_MAX = 600;

  function clean(s, max) {
    if (typeof s !== 'string') return '';
    s = s.replace(/\s+/g, ' ').replace(/^ | $/g, '');
    if (s.length > max) {
      s = s.slice(0, max);
      var cut = s.lastIndexOf(' ');
      if (cut > max / 2) s = s.slice(0, cut);
      s += '\u2026';
    }
    return s;
  }
  function str(s) { return typeof s === 'string' ? s.replace(/^\s+|\s+$/g, '') : ''; }
  function num(n) { n = Math.floor(+n); return n > 0 ? n : 0; }

  // Only a film or an episode has a backdrop, a logo and a story to show.
  function eligibleKind(kind) { return kind === 'movie' || kind === 'episode'; }

  // state: {tier, highContrast, cinema, blocked, kind} -- plain values the
  // wiring reads, as ambient.eligible / favart.shineAllowed.
  function allowed(state) {
    state = state || {};
    return state.tier === 'modern' && !state.highContrast && !state.cinema &&
      !state.blocked && eligibleKind(state.kind);
  }

  // The pause panel shows only while really paused, and never over a view
  // that holds the keys (the error box, Up next, the episodes panel, the
  // channel list): those keep the screen they always had.
  function pauseVisible(state, mode) {
    return state === 'paused' && mode !== 'error' && mode !== 'next' &&
      mode !== 'episodes' && mode !== 'list';
  }

  // The backdrop backs the spinner while the stream is on its way (first
  // load) or stalled mid-play (buffering). Retrying, waiting for the network
  // and failing keep the plain screen: those are honest problem states and
  // nothing decorative stands behind them.
  function bufferBackdrop(state) { return state === 'loading' || state === 'buffering'; }

  /*
   * content(item, series) -> {name, backdrop, plot, season, episode, epTitle}
   * series is the episode's series from the catalog, or null for a film.
   * The caller resolves the logo itself (js/core/cinedetail.js logoFor, on
   * the series for an episode, else the film), so the TMDB URL rule and the
   * High contrast rule stay in their one place.
   */
  function content(item, series) {
    if (!item) return { name: '', backdrop: '', plot: '', season: 0, episode: 0, epTitle: '' };
    var ep = item.kind === 'episode';
    return {
      name: clean(ep && series ? series.title : item.title, NAME_MAX),
      backdrop: str(item.backdrop) || (ep && series ? str(series.backdrop) : ''),
      plot: clean(item.plot, PLOT_MAX) || (ep && series ? clean(series.plot, PLOT_MAX) : ''),
      season: ep ? num(item.season) : 0,
      episode: ep ? num(item.episode) : 0,
      epTitle: ep ? clean(item.title, NAME_MAX) : ''
    };
  }

  // Real position / length / time left, or null when the length is unknown
  // (0, NaN, Infinity, negative): nothing is estimated.
  function times(pos, dur) {
    dur = +dur; pos = +pos;
    if (!(dur > 0) || dur === Infinity) return null;
    if (!(pos > 0)) pos = 0;
    if (pos > dur) pos = dur;
    return { pos: pos, dur: dur, left: dur - pos, pct: pos / dur };
  }

  /*
   * bubble(target, dur) -> {target, left, pct, tipPct} or null: the seek
   * time bubble's numbers while seeking, skipping or typing a time. pct is
   * where the mark sits on the bar; tipPct is where the bubble's centre may
   * sit, kept inside the bar so the bubble is never clipped at either end.
   */
  function bubble(target, dur) {
    var tm = times(target, dur);
    if (!tm) return null;
    var pct = tm.pct * 100;
    return { target: tm.pos, left: tm.left, pct: pct,
      tipPct: pct < 6 ? 6 : pct > 94 ? 94 : pct };
  }

  var api = { allowed: allowed, pauseVisible: pauseVisible, bufferBackdrop: bufferBackdrop,
    content: content, times: times, bubble: bubble, eligibleKind: eligibleKind,
    NAME_MAX: NAME_MAX, PLOT_MAX: PLOT_MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.cinepause = api; }
})(this);
