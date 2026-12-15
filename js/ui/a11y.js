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
  function labelOf(el) {
    if (!el || !el.getAttribute) return '';
    var a = el.getAttribute('aria-label');
    if (a) return clean(a);
    var cap = el.querySelector && el.querySelector('.card-cap');
    if (cap) {
      var parts = [], num = el.querySelector('.card-num');
      if (num && num.textContent) parts.push(num.textContent);
      for (var c = cap.firstChild; c; c = c.nextSibling) if (c.textContent) parts.push(c.textContent);
      return clean(parts.join(', '));
    }
    return clean(el.textContent);
  }

  var api = { clean: clean, Announcer: Announcer, reducedMotion: reducedMotion, labelOf: labelOf, MAX: MAX, DELAY: DELAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.a11y = api; }
})(this);
