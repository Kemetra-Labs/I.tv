/*
 * Ambient idle screen: after three minutes without input on a browsing or detail
 * screen, the plain OLED screensaver (js/app.js) becomes a quiet picture of what
 * the viewer was looking at -- its artwork crossfaded in dim, a clock, the title
 * and, only when the data is real, the next episode or the programme on now.
 *
 * This module is the decision only; js/app.js owns the DOM and the timers, and
 * each screen reports what it is showing (ambientInfo()). No DOM here; ES5.
 *
 * Gates, all of them: the setting on (Settings > Display, on by default), the
 * modern visual tier only (js/core/visualcap.js; the compatibility tier keeps
 * the plain screensaver exactly as before), never with Reduce motion, High
 * contrast or cinema mode, never while anything plays (full screen, preview,
 * guide corner, live Home background), never under a dialog, and only on the
 * browsing / detail screens below -- never Settings, profiles, setup, Live TV,
 * the guide or the player. Any key wakes it and is not executed (js/app.js
 * already owns that contract for the screensaver).
 *
 * No Ken Burns, no scaling, no blur: lane F3 gated those on real-device display
 * measurements that have not happened yet. The artwork only crossfades
 * (opacity, the transition the hero already uses), and the text block steps a
 * few pixels each minute against burn-in (shift()).
 */
(function (root) {
  'use strict';

  var IDLE_MS = 3 * 60000;

  // The screens Ambient may cover. Everything else (player, live, guide,
  // settings, profiles, source, search, health, calibration, transfer,
  // the personal report, sportsguide, welcome) is excluded by omission.
  var SCREENS = {
    home: 1, movies: 1, series: 1, detail: 1, mylist: 1,
    collection: 1, similar: 1, franchise: 1, person: 1
  };

  // state: {pref, tier, reducedMotion, highContrast, cinema, playing, modal,
  // screen, idleMs} -- plain values the wiring reads, as atmosphere.enabled.
  function eligible(state) {
    state = state || {};
    return state.pref !== false && state.tier === 'modern' &&
      !state.reducedMotion && !state.highContrast && !state.cinema &&
      !state.playing && !state.modal &&
      !!SCREENS[state.screen] && (state.idleMs || 0) >= IDLE_MS;
  }

  // Burn-in care: the clock/title block rests at one of five nearby offsets,
  // stepping once a minute. Small enough never to look like a layout change,
  // enough that no pixel holds the same text all evening.
  var SHIFTS = [[0, 0], [28, 14], [-24, 20], [20, -16], [-28, -12]];
  function shift(minute) {
    var m = Math.floor(+minute || 0);
    var s = SHIFTS[((m % SHIFTS.length) + SHIFTS.length) % SHIFTS.length];
    return { x: s[0], y: s[1] };
  }

  // What a screen may show: {art, title, sub} with real data only. Anything
  // missing stays missing (''), and with neither art nor title there is
  // nothing to be ambient about: null, and the plain screensaver keeps its turn.
  function cleanInfo(info) {
    if (!info) return null;
    var art = typeof info.art === 'string' ? info.art : '';
    var title = typeof info.title === 'string' ? info.title.replace(/\s+/g, ' ').replace(/^ | $/g, '') : '';
    var sub = typeof info.sub === 'string' ? info.sub.replace(/\s+/g, ' ').replace(/^ | $/g, '') : '';
    if (!art && !title) return null;
    return { art: art, title: title, sub: title ? sub : '' };
  }

  var api = { IDLE_MS: IDLE_MS, SCREENS: SCREENS, eligible: eligible, shift: shift, cleanInfo: cleanInfo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.ambient = api; }
})(this);
