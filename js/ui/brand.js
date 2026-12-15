/*
 * Zezo T.V brand: the logo images and the launch intro. ES5; the timing rules are plain functions (tested in
 * Node, test/brand.test.js), the DOM part runs in the browser only.
 *
 * Logo files (drawn by scripts/brand/build.js, our own constant artwork): assets/logo.svg (mark + wordmark),
 * assets/logo-mark.svg, assets/logo-word.svg. They are shown as <img> (SVG images work on Chromium 38), so no
 * markup is ever built from strings.
 *
 * Launch intro: index.html holds a dark stage (#intro) that is on screen while the scripts load. The logo on
 * it is visible from the first frame, at the same size and place as on the webOS splash (assets/splash.png is
 * drawn from INTRO.LOCKUP by scripts/brand/build.js), so the hand-off from the splash does not blink. At boot
 * the app decides (introMode):
 *   'none'  - already shown in this session (a profile switch or a language change reloads the page; the
 *             flag lives in sessionStorage, expected to be cleared when the TV closes the app: DEVICE VALIDATION
 *             REQUIRED), or the boot was so slow (page older than LATE_MS) that the stylesheet's safety fade
 *             is about to hide the stage or already has: the stage is removed and never comes back.
 *   'quick' - Reduce motion (the setting or the system preference): the logo stays still and the stage only
 *             fades (200 ms) once the first screen is ready. No minimum time.
 *   'full'  - a soft brand light sweeps once across the still logo (opacity and transform only: the sweep
 *             and, while fading out, the stage are the only composited layers).
 * The stage starts to fade at introEndAt(): when the first screen is ready (Home with the saved catalog, the
 * welcome screen, or "Who's watching?"), never later than CAP_MS whatever happens. In 'full' mode it is not
 * faded before MIN_MS (0.9 s, the sweep's length), so a first screen that is ready earlier stays covered
 * until then: an accepted startup cost of at most MIN_MS + FADE_MS (about 1.3 s after boot) on a launch
 * where no key is pressed. 'quick' and 'none' add nothing. Any key (the key is used up) or a pointer click
 * skips it with the quick fade. While the stage is up, body has the class intro-on, so the 1920 x 1080 brand
 * backdrop JPEG is not decoded under the animation (css: .intro-on). Timing on a slow TV is DEVICE
 * VALIDATION REQUIRED.
 */
(function (root) {
  'use strict';
  var NAME = 'Zezo T.V';
  var LOGO = { full: 'assets/logo.svg', mark: 'assets/logo-mark.svg', word: 'assets/logo-word.svg' };
  // MIN_MS: the animation's own length (the sweep runs 100-900 ms). CAP_MS: the latest start of the fade, so
  // the stage is gone by CAP_MS + FADE_MS = 2.5 s at worst. LATE_MS: a page older than this at boot gets no
  // intro, safely before the css safety fade (introSafety: 6 s delay) starts. LOCKUP: where the logo sits on
  // the stage and on the webOS splash (logo.svg 557 x 120 at 1.6x, centred; css .intro-logo matches it).
  var INTRO = { MIN_MS: 900, CAP_MS: 2100, FADE_MS: 400, QUICK_FADE_MS: 200, LATE_MS: 5500, FLAG: 'itv.intro',
    LOCKUP: { left: 514, top: 444, width: 891, height: 192 } };

  // o: {shown: already shown in this session, reduceMotion, off: no stage in the page,
  //     late: the page has been up longer than LATE_MS}
  function introMode(o) {
    o = o || {};
    if (o.shown || o.off || o.late) return 'none';
    return o.reduceMotion ? 'quick' : 'full';
  }
  // When the stage starts to fade: readyAt is null until the first screen is ready.
  function introEndAt(mode, startAt, readyAt) {
    var cap = startAt + INTRO.CAP_MS;
    if (mode === 'none') return startAt;
    if (readyAt == null) return cap;
    var min = mode === 'full' ? startAt + INTRO.MIN_MS : startAt;
    return Math.min(cap, Math.max(readyAt, min));
  }
  function introFadeMs(mode, skipped) { return mode === 'full' && !skipped ? INTRO.FADE_MS : INTRO.QUICK_FADE_MS; }

  /* ---------------- browser part ---------------- */
  function img(kind, cls) {
    var im = root.document.createElement('img');
    im.className = cls || '';
    im.src = LOGO[kind] || LOGO.full;
    im.alt = kind === 'mark' ? '' : NAME;
    im.setAttribute('draggable', 'false');
    return im;
  }

  function sessionGet() { try { return root.sessionStorage.getItem(INTRO.FLAG); } catch (e) { return null; } }
  function sessionSet() { try { root.sessionStorage.setItem(INTRO.FLAG, '1'); } catch (e) { /* private mode: shows again */ } }
  // How long the page has been up (ms), from Navigation Timing (Chromium 38 has it); null when unknown.
  function pageAge() {
    try {
      var t = root.performance && root.performance.timing, ns = t && t.navigationStart;
      return ns > 0 ? Date.now() - ns : null;
    } catch (e) { return null; }
  }
  // The stylesheet's safety fade has already started or ended (fallback when the page age is unknown).
  function safetyFaded(el) {
    try {
      var cs = root.getComputedStyle ? root.getComputedStyle(el) : null;
      return !!cs && (cs.visibility === 'hidden' || parseFloat(cs.opacity) < 1);
    } catch (e) { return false; }
  }
  // True when boot came too late for the intro: it must not take the stage back from the safety fade.
  function isLate(age, faded) { return (age != null && age > INTRO.LATE_MS) || !!faded; }
  function setBodyFlag(body, on) {
    if (!body) return;
    var c = (body.className || '').replace(/ ?\bintro-on\b/g, '');
    body.className = on ? (c ? c + ' intro-on' : 'intro-on') : c;
  }

  // Intro(el, {reduceMotion, now, setTimeout, clearTimeout, session: {get, set}, pageAge(), faded(el), body}):
  // start() once at boot,
  // ready() when the first screen is ready, key() from the key handler (true = the key was used to skip).
  function Intro(el, o) {
    o = o || {};
    this.el = el; this.o = o;
    this.now = o.now || function () { return Date.now(); };
    this.st = o.setTimeout || function (f, ms) { return root.setTimeout(f, ms); };
    this.ct = o.clearTimeout || function (id) { root.clearTimeout(id); };
    this.session = o.session || { get: sessionGet, set: sessionSet };
    this.pageAge = o.pageAge || pageAge;
    this.faded = o.faded || safetyFaded;
    this.body = o.body !== undefined ? o.body : (root.document ? root.document.body : null);
    this.state = 'idle'; this.timer = null;
    this.info = { mode: 'none', startAt: 0, readyAt: null, fadeAt: null, goneAt: null, skipped: false, late: false };
  }
  Intro.prototype.start = function () {
    var shown = !!this.session.get(), late = false;
    if (this.el && !shown) late = isLate(this.pageAge(), this.faded(this.el));
    var mode = introMode({ shown: shown, reduceMotion: !!this.o.reduceMotion, off: !this.el, late: late });
    this.info.mode = mode;
    this.info.late = late;
    this.info.startAt = this.now();
    // A late boot counts as shown: a reload in this session (profile, language) must not bring it back either.
    if (late) this.session.set();
    if (mode === 'none') { this._remove(); return mode; }
    this.session.set();
    this.state = 'on';
    setBodyFlag(this.body, true);
    // Taking control stops the stylesheet's safety fade (for a page whose scripts never ran).
    this.el.className = 'intro ' + (mode === 'full' ? 'play' : 'still');
    var self = this;
    if (this.el.addEventListener) this.el.addEventListener('click', function (e) { e.stopPropagation(); self.skip(); }, false);
    this._plan();
    return mode;
  };
  Intro.prototype._plan = function () {
    var self = this, at = introEndAt(this.info.mode, this.info.startAt, this.info.readyAt);
    if (this.timer) this.ct(this.timer);
    this.timer = this.st(function () { self.timer = null; self._fade(false); }, Math.max(0, at - this.now()));
  };
  Intro.prototype.ready = function () {
    if (this.state !== 'on' || this.info.readyAt != null) return;
    this.info.readyAt = this.now();
    this._plan();
  };
  Intro.prototype.active = function () { return this.state === 'on'; };
  Intro.prototype.skip = function () { if (this.state === 'on') this._fade(true); };
  // Any key while the stage is up only skips it (the key does nothing else).
  Intro.prototype.key = function () { if (this.state !== 'on') return false; this.skip(); return true; };
  Intro.prototype._fade = function (skipped) {
    if (this.state !== 'on') return;
    if (this.timer) { this.ct(this.timer); this.timer = null; }
    this.state = 'fading';
    this.info.skipped = skipped;
    this.info.fadeAt = this.now();
    var ms = introFadeMs(this.info.mode, skipped), self = this;
    this.el.style.webkitTransitionDuration = ms + 'ms';
    this.el.style.transitionDuration = ms + 'ms';
    this.el.className += ' out';
    this.st(function () { self._remove(); }, ms + 40);
  };
  Intro.prototype._remove = function () {
    if (this.timer) { this.ct(this.timer); this.timer = null; }
    this.state = 'done';
    this.info.goneAt = this.now();
    setBodyFlag(this.body, false);
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
  };

  var api = { NAME: NAME, LOGO: LOGO, INTRO: INTRO, introMode: introMode, introEndAt: introEndAt, introFadeMs: introFadeMs, isLate: isLate, img: img, Intro: Intro };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.brand = api; }
})(this);
