/*
 * Favorites artwork (visual package 3, lane F7): the viewer's own favorites
 * lend their backdrops to two quiet surfaces -- a collage behind the Zezo
 * launch logo, and a slow rotation inside the Ambient idle screen
 * (js/core/ambient.js). This module is the decision only: which entries may
 * show, in what order, and when each surface may use them. js/app.js owns
 * the DOM, the timers and the image queue; entries arrive already resolved
 * from the local catalog (never a network wait, never invented art).
 *
 * An entry is {art, title, sub} with real data only (ambient.cleanInfo does
 * the cleaning); an entry without both art and title never shows, and the
 * same artwork never shows twice in one list. With too few valid favorites
 * each surface keeps exactly what it had before: the plain launch stage,
 * or the current title's Ambient frame.
 *
 * Gates: the collage is decorative decoding, so modern tier only and never
 * High contrast; never while "Who's watching?" is about to ask (one
 * profile's favorites must not greet another), and never in a private
 * session. Reduce motion keeps the collage still (the CSS twin fades
 * nothing). The loading shine (skeleton pulse + poster blur-up) is modern
 * tier only and never Reduce motion, High contrast or cinema; the
 * compatibility tier keeps the still placeholder it always had.
 * No DOM here; ES5.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var AMB = isNode ? require('./ambient.js') : root.ITV.ambient;

  var MAX_COLLAGE = 6;    // tiles behind the launch logo (3 x 2)
  var MIN_COLLAGE = 2;    // fewer than this is not a collage: plain stage
  var MAX_ROTATE = 12;    // Ambient frames: the current title + favorites
  var ROTATE_MS = 30000;  // one Ambient frame rests this long (checkIdle's cadence)

  // Clean, de-duplicated entries with both art and a title, capped.
  function clean(entries, max) {
    var out = [], seen = {};
    if (!entries || typeof entries.length !== 'number') return out;
    for (var i = 0; i < entries.length && out.length < (max || MAX_ROTATE); i++) {
      var e = AMB.cleanInfo(entries[i]);
      if (!e || !e.art || !e.title || seen[e.art]) continue;
      seen[e.art] = 1;
      out.push(e);
    }
    return out;
  }

  // The launch collage: up to MAX_COLLAGE favorites, starting at a seed
  // offset (the wiring passes the day number, so the wall changes daily
  // without any stored state). [] when there is no honest collage to show.
  function collage(entries, seed) {
    var list = clean(entries, MAX_ROTATE);
    if (list.length < MIN_COLLAGE) return [];
    var start = ((Math.floor(+seed || 0) % list.length) + list.length) % list.length;
    var out = [];
    for (var i = 0; i < list.length && out.length < MAX_COLLAGE; i++) {
      out.push(list[(start + i) % list.length]);
    }
    return out;
  }

  // Ambient frames: the current title first (the frame Ambient always
  // showed), then favorites that are not that same artwork. One frame
  // means no rotation -- the fallback is the pre-F7 behaviour exactly.
  function frames(current, favorites) {
    var head = clean([current], 1);
    var rest = clean(favorites, MAX_ROTATE);
    var out = head.slice();
    for (var i = 0; i < rest.length && out.length < MAX_ROTATE; i++) {
      if (!head.length || rest[i].art !== head[0].art) out.push(rest[i]);
    }
    return out;
  }
  function canRotate(list) { return !!list && list.length > 1; }
  // The frame for a rotation step (0 = the current title), wrapping.
  function frameAt(list, step) {
    if (!list || !list.length) return null;
    var n = list.length;
    return list[((Math.floor(+step || 0) % n) + n) % n];
  }

  // state: {tier, highContrast, picking, privateSession} -- plain values.
  function collageAllowed(state) {
    state = state || {};
    return state.tier === 'modern' && !state.highContrast &&
      !state.picking && !state.privateSession;
  }
  // state: {tier, reducedMotion, highContrast, cinema}
  function shineAllowed(state) {
    state = state || {};
    return state.tier === 'modern' && !state.reducedMotion &&
      !state.highContrast && !state.cinema;
  }

  var api = {
    MAX_COLLAGE: MAX_COLLAGE, MIN_COLLAGE: MIN_COLLAGE, MAX_ROTATE: MAX_ROTATE,
    ROTATE_MS: ROTATE_MS, clean: clean, collage: collage, frames: frames,
    canRotate: canRotate, frameAt: frameAt,
    collageAllowed: collageAllowed, shineAllowed: shineAllowed
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.favart = api; }
})(this);
