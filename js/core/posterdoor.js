/*
 * "The poster opens the door" (creative council idea 1): the shared-element
 * transition from a focused movie / series card to its detail page, and back.
 *
 * No DOM here. This module decides whether the transition may run and does the
 * FLIP geometry; js/ui/poster-door.js owns the overlay element and the timers.
 *
 * Rules (council performance budget):
 *   - modern visual tier only (js/core/visualcap.js); the compatibility tier,
 *     Reduce motion and High contrast keep today's instant screen swap;
 *   - transform and opacity only, never width / height animation;
 *   - the overlay carries the already-decoded card picture, so it never waits
 *     on the network and never depends on the card surviving virtualization;
 *   - every key interrupts: OK / Back / arrows act at once on the screen
 *     underneath, the overlay is removed in the same turn and can never be
 *     left stuck (a hard timer also removes it if no key ever comes).
 *
 * Geometry: the overlay box is laid out at the TARGET rect and transformed
 * back to the SOURCE rect (FLIP). The picture inside counter-transforms so
 * its total scale stays uniform: the crop window morphs from card aspect to
 * backdrop / poster aspect while the picture itself is never stretched.
 * That is what lets a 2:3 poster open into a full-screen series backdrop
 * without a distorted frame in between.
 */
(function (root) {
  'use strict';

  var DURATION_MS = 420;        // forward: card -> detail (council figure)
  var REVERSE_MS = 360;         // Back: detail -> card, a touch quicker
  var CLEANUP_MS = 90;          // hard removal after the motion should be over
  var FRAME_W = 1920, FRAME_H = 1080;

  // eligible({kind, tier, reduceMotion, highContrast, hasPicture, autoplay})
  // Only a movie / series detail page is a door. An episode card counts: it
  // opens its series page (Continue Watching / Up next). Live channels, genre
  // chips and autoplay opens (the player is next, not a page to look at)
  // never animate.
  function eligible(o) {
    o = o || {};
    if (o.kind !== 'movie' && o.kind !== 'series' && o.kind !== 'episode') return false;
    if (o.tier !== 'modern') return false;
    if (o.reduceMotion || o.highContrast) return false;
    if (!o.hasPicture || o.autoplay) return false;
    return true;
  }

  // A rect the overlay can start / land on: real size, and at least partly
  // inside the 1920x1080 frame (a card half off the edge is fine, a card
  // virtualized away or measured while hidden is not).
  function validRect(r) {
    if (!r) return false;
    var x = +r.x, y = +r.y, w = +r.w, h = +r.h;
    if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) return false;
    if (w < 40 || h < 40 || w > FRAME_W || h > FRAME_H) return false;
    return x + w > 0 && y + h > 0 && x < FRAME_W && y < FRAME_H;
  }
  function rectOf(r) { return { x: +r.x, y: +r.y, w: +r.w, h: +r.h }; }

  /*
   * flip(from, to) -> {
   *   outer: {x, y, sx, sy},   // translate + scale taking the target box to `from`
   *   inner: {x, y, sx, sy}    // counter-transform for the picture inside it
   * }
   * The overlay element sits at `to` (left/top/width/height set once, never
   * animated); applying outer makes it look exactly like `from`, and the
   * identity transform is `to` itself. The inner picture is the same size as
   * the target box; its counter-transform keeps the combined scale uniform
   * (cover: the picture always fills the morphing crop window, centred).
   * Returns null for a degenerate rect pair.
   */
  function flip(from, to) {
    if (!validRect(from) || !validRect(to)) return null;
    var sx = from.w / to.w, sy = from.h / to.h;
    var total = Math.max(sx, sy);            // uniform picture scale at `from`
    var ix = total / sx, iy = total / sy;    // inner counter-scale
    // Centre the picture in the crop window: its visual size at `from` is
    // (total*to.w) x (total*to.h); the offset is divided by the outer scale
    // because the outer transform maps inner coordinates to the screen.
    var vx = (from.w - total * to.w) / 2, vy = (from.h - total * to.h) / 2;
    return {
      outer: { x: from.x - to.x, y: from.y - to.y, sx: sx, sy: sy },
      inner: { x: vx / sx, y: vy / sy, sx: ix, sy: iy },
      total: total
    };
  }

  function num(n) { return Math.round(n * 10000) / 10000; }
  // One transform string, translate then scale, origin at the top-left.
  function transform(t) {
    if (!t) return 'none';
    return 'translate(' + num(t.x) + 'px,' + num(t.y) + 'px) scale(' + num(t.sx) + ',' + num(t.sy) + ')';
  }
  var IDENTITY = { x: 0, y: 0, sx: 1, sy: 1 };

  /*
   * What a key does while the door is moving. Every key cancels the overlay
   * and is then handled normally by the screen underneath in the same turn,
   * so OK plays, arrows move focus and Back leaves immediately, mid-motion
   * or not. Back during the forward motion additionally asks for the reverse
   * door from wherever the poster currently is. Nothing is ever swallowed.
   */
  function keyAction(active, direction, k) {
    if (!active) return 'none';
    if (k === 'BACK' && direction === 'forward') return 'reverse';
    return 'cancel';
  }

  var api = {
    DURATION_MS: DURATION_MS, REVERSE_MS: REVERSE_MS, CLEANUP_MS: CLEANUP_MS,
    FRAME_W: FRAME_W, FRAME_H: FRAME_H,
    eligible: eligible, validRect: validRect, rectOf: rectOf,
    flip: flip, transform: transform, IDENTITY: IDENTITY, keyAction: keyAction
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.posterdoor = api; }
})(this);
