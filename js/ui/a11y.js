/*
 * Round 11: accessibility helpers. ES5, no DOM needed for the logic (tested in Node).
 *
 * I.tv moves a "focused" class rather than DOM focus (remote navigation), so a TV screen reader has no
 * focused DOM element to read. The app therefore writes the focused item's title into one polite live
 * region (#a11yLive, role=status) once focus has settled. Whether a TV reads it is DEVICE VALIDATION
 * REQUIRED: Samsung's TTS guide documents live regions (Tizen 4.0 "only assertive mode is supported",
 * Tizen 2.4 reads changed live text); LG documents only "supportsAudioGuidance" in appinfo.json and
 * "follow the WAI-ARIA specs". See docs/EXPERIMENTS.md.
 *
 * clean(text, max): one line, collapsed spaces, at most max characters (an ellipsis when cut).
 * Announcer({read, write, delay, setTimeout, clearTimeout}): poke() after anything that may move focus;
 *   once nothing pokes for `delay` ms, read() gives the focused item's text and write(text) speaks it
 *   when it differs from the last one written (a held arrow key speaks only where it stops).
 *   reset() forgets the last text (a new screen or dialog says its item again); stop() cancels.
 * reducedMotion(pref, matchMedia): the setting, or the system's prefers-reduced-motion where the engine
 *   knows it (Chromium 74+; older TV engines simply answer no).
 * Focus reading bar (Settings > Display, pref focusReadBar, off by default; there is no senior
 *   profile to default it on for): the visible twin of the Announcer -- one fixed bar above the
 *   hints showing the focused item's full labelOf text (uncapped, unlike the spoken 140) at
 *   38 px with its position ("3 of 40", from aria-posinset/aria-setsize the list components set),
 *   touching no layout. Hidden where it would fight the surface: the player (OSD, subtitles,
 *   cinema), cinema mode on a detail page, any dialog (a secret prompt's field must never be
 *   echoed big), and the screensaver. positionOf(el) and readBarVisible(state) are the logic.
 */
(function (root) {
  'use strict';
  var MAX = 140, DELAY = 350;

  function clean(text, max) {
    max = max || MAX;
    var s = String(text == null ? '' : text).replace(/[\s ]+/g, ' ').replace(/^ | $/g, '');
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  function Announcer(o) {
    this.o = o || {};
    this.delay = this.o.delay != null ? this.o.delay : DELAY;
    this.st = this.o.setTimeout || function (f, ms) { return setTimeout(f, ms); };
    this.ct = this.o.clearTimeout || function (id) { clearTimeout(id); };
    this.timer = null; this.last = ''; this.on = true;
  }
  Announcer.prototype.poke = function () {
    if (!this.on) return;
    var self = this;
    if (this.timer != null) this.ct(this.timer);
    this.timer = this.st(function () { self.timer = null; self.flush(); }, this.delay);
  };
  Announcer.prototype.flush = function () {
    if (!this.on) return '';
    var text = '';
    try { text = clean(this.o.read ? this.o.read() : ''); } catch (e) { text = ''; }
    if (!text || text === this.last) return '';
    this.last = text;
    if (this.o.write) this.o.write(text);
    return text;
  };
  Announcer.prototype.reset = function () { this.last = ''; };
  Announcer.prototype.stop = function () { if (this.timer != null) this.ct(this.timer); this.timer = null; this.last = ''; };
  Announcer.prototype.setOn = function (on) { this.on = !!on; if (!this.on) this.stop(); };

  function reducedMotion(pref, mm) {
    if (pref) return true;
    try { return !!(mm && mm('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }

  /* DOM part (browser only): the text of a focused element. A card says its title and subtitle (not the
   * badges); anything else says its aria-label or its visible text. Provider text is only read here, and
   * written back with textContent by the caller. */
  // max caps the text (the spoken default); the reading bar passes a large one for the full text.
  function labelOf(el, max) {
    if (!el || !el.getAttribute) return '';
    var a = el.getAttribute('aria-label');
    if (a) return clean(a, max);
    var cap = el.querySelector && el.querySelector('.card-cap');
    if (cap) {
      var parts = [], num = el.querySelector('.card-num');
      if (num && num.textContent) parts.push(num.textContent);
      for (var c = cap.firstChild; c; c = c.nextSibling) if (c.textContent) parts.push(c.textContent);
      return clean(parts.join(', '), max);
    }
    return clean(el.textContent, max);
  }

  // "3 of 40": the focused item's place in its list, from the aria attributes the components set
  // (virtualized lists know the true total; the DOM alone would only count the drawn window).
  // null when the item carries no position (a lone button, a keyboard key, a guide cell).
  function positionOf(el) {
    if (!el || !el.getAttribute) return null;
    var n = +el.getAttribute('aria-posinset'), total = +el.getAttribute('aria-setsize');
    return n >= 1 && total >= n && total > 1 ? { n: n, total: total } : null;
  }

  // Whether the reading bar may show: the preference, and no surface it would fight (see header).
  // state: {pref, screen, modal, cinema, saver}.
  function readBarVisible(state) {
    state = state || {};
    return !!(state.pref && !state.modal && !state.saver && !state.cinema && state.screen !== 'player');
  }

  var api = { clean: clean, Announcer: Announcer, reducedMotion: reducedMotion, labelOf: labelOf, positionOf: positionOf,
    readBarVisible: readBarVisible, MAX: MAX, DELAY: DELAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.a11y = api; }
})(this);
