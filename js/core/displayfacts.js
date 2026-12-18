/*
 * Display facts (lane F3, harness and feature detection only).
 *
 * Read-only measurement of the facts a later UHD-interface decision would rest on. It reads what the
 * browser and the platform report and changes nothing: no tier, no artwork ceiling, no viewport, no
 * class, no stored value. Health Center > App shows the result as "Display facts".
 *
 * Do not equate 4K video with a 4K interface. Both platforms document a 1920x1080 graphics plane on
 * their UHD models (webOS "Supported App Resolution": UHD models graphics 1920x1080, video
 * 3840x2160; Samsung "Managing Screen Resolution": design for 1920x1080). So a UHD panel is reported
 * here as a fact about the panel, never as permission to draw the interface at 3840.
 *
 * Sources read, each feature-detected and wrapped so a missing or throwing API reads "not reported":
 *   - window.innerWidth / innerHeight, devicePixelRatio, screen.width / height (standard).
 *   - The CSS zoom of <html> / <body> and the layout scale innerWidth / 1920 (the app's layout width).
 *   - webOS: PalmSystem.deviceInfo (a JSON string; screenWidth / screenHeight; undocumented, it is
 *     what webOSTV.js parses) and, only if webOSTV.js is present (I.tv does not bundle it),
 *     webOS.deviceInfo(cb) -> {screenWidth, screenHeight, uhd, uhd8K}. LG documents its screenWidth as
 *     "the screen width in pixels for video playback", not the graphics plane.
 *   - Tizen: tizen.systeminfo.getPropertyValue('DISPLAY') -> resolutionWidth / resolutionHeight, and
 *     webapis.productinfo.isUdPanelSupported() / is8KPanelSupported(). The productinfo calls need the
 *     privilege http://developer.samsung.com/privilege/productinfo, which tizen/config.xml does NOT
 *     declare (adding one changes the install consent: an owner decision), so on a TV they are
 *     expected to throw a SecurityError and read "not reported".
 *   - The current artwork ceilings, from js/core/visualcap.js ceilings(): shown, never changed.
 *
 * Pure apart from the injected root object; ES5 for Chromium 38+.
 */
(function (root) {
  'use strict';

  var LAYOUT_W = 1920, LAYOUT_H = 1080; // css/app.css and the viewport meta in index.html
  var ASYNC_TIMEOUT_MS = 1500;

  function attempt(f) { try { return f(); } catch (e) { return undefined; } }
  // A pixel size or count we may print: finite, positive, below an absurd bound; anything else is null.
  function px(v) {
    var n = typeof v === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(v) ? parseFloat(v) : v;
    return typeof n === 'number' && isFinite(n) && n > 0 && n <= 20000 ? Math.round(n) : null;
  }
  function ratio(v) {
    var n = typeof v === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(v) ? parseFloat(v) : v;
    return typeof n === 'number' && isFinite(n) && n > 0 && n <= 16 ? Math.round(n * 1000) / 1000 : null;
  }
  function bool(v) { return v === true || v === false ? v : null; }
  function platformOf(r) {
    if (attempt(function () { return !!(r.tizen || (r.webapis && r.webapis.productinfo)); })) return 'tizen';
    if (attempt(function () { return !!(r.PalmSystem || r.webOSSystem || r.webOS); })) return 'webos';
    return 'browser';
  }
  function zoomOf(r) {
    var z = attempt(function () {
      var doc = r.document, z = null;
      if (!doc) return null;
      [doc.documentElement, doc.body].forEach(function (el) {
        if (!el || z !== null) return;
        var v = el.style && el.style.zoom;
        if (!v && typeof r.getComputedStyle === 'function') v = r.getComputedStyle(el).zoom;
        if (/%$/.test(String(v))) v = parseFloat(v) / 100;
        var n = ratio(v);
        if (n !== null) z = n;
      });
      return z;
    });
    return z == null ? null : z;
  }
  // PalmSystem.deviceInfo is a JSON string on webOS (sometimes already an object in emulators).
  function palmInfo(r) {
    return attempt(function () {
      var s = (r.PalmSystem || r.webOSSystem || {}).deviceInfo;
      var o = typeof s === 'string' ? JSON.parse(s) : s;
      return o && typeof o === 'object' ? o : null;
    }) || null;
  }

  function blank() {
    return {
      platform: 'browser',
      viewportW: null, viewportH: null, dpr: null, screenW: null, screenH: null,
      layoutW: LAYOUT_W, layoutH: LAYOUT_H, layoutScale: null, cssZoom: null, rasterW: null, rasterH: null,
      webosVideoW: null, webosVideoH: null, webosUhd: null, webosUhd8K: null,
      tizenDisplayW: null, tizenDisplayH: null, tizenUdPanel: null, tizen8KPanel: null,
      ceilings: null, uhdInterface: false, pending: false
    };
  }

  /*
   * collect({root, ceilings}) -> facts (synchronous part). ceilings is visualcap.ceilings(tier); it is
   * copied for display only. Never throws.
   */
  function collect(env) {
    env = env || {};
    var r = env.root || {}, f = blank();
    f.platform = platformOf(r);
    f.viewportW = px(attempt(function () { return r.innerWidth; }));
    f.viewportH = px(attempt(function () { return r.innerHeight; }));
    f.dpr = ratio(attempt(function () { return r.devicePixelRatio; }));
    f.screenW = px(attempt(function () { return r.screen.width; }));
    f.screenH = px(attempt(function () { return r.screen.height; }));
    f.layoutScale = f.viewportW !== null ? Math.round(f.viewportW / LAYOUT_W * 1000) / 1000 : null;
    f.cssZoom = zoomOf(r);
    // Only when the pixel ratio was reported: an assumed ratio of 1 would show a number the TV never gave.
    if (f.viewportW !== null && f.viewportH !== null && f.dpr !== null) {
      f.rasterW = Math.round(f.viewportW * f.dpr); f.rasterH = Math.round(f.viewportH * f.dpr);
    }
    var pi = palmInfo(r);
    if (pi) { f.webosVideoW = px(pi.screenWidth); f.webosVideoH = px(pi.screenHeight); }
    f.tizenUdPanel = bool(attempt(function () { return r.webapis.productinfo.isUdPanelSupported(); }));
    f.tizen8KPanel = bool(attempt(function () { return r.webapis.productinfo.is8KPanelSupported(); }));
    var c = env.ceilings;
    if (c && typeof c === 'object') {
      f.ceilings = { backdrop: String(c.backdrop || ''), poster: String(c.poster || ''), wide: String(c.wide || ''),
        detailPoster: String(c.detailPoster || ''), raised: c.raised === true };
    }
    return f;
  }

  /*
   * collectAsync({root, ceilings, setTimeout}, done, timeoutMs) -> the synchronous facts with
   * pending: true; done(facts) is called exactly once with the asynchronous answers added (webOS
   * deviceInfo when webOSTV.js is present, Tizen DISPLAY), or after timeoutMs with whatever arrived.
   */
  function collectAsync(env, done, timeoutMs) {
    env = env || {};
    var r = env.root || {}, f = collect(env), waiting = 0, finished = false, timer = null;
    var later = env.setTimeout || function (fn, ms) { return setTimeout(fn, ms); };
    var cancel = env.clearTimeout || function (id) { clearTimeout(id); };
    function finish() {
      if (finished) return;
      finished = true;
      if (timer !== null) attempt(function () { cancel(timer); });
      f.pending = false;
      if (typeof done === 'function') attempt(function () { done(f); });
    }
    function one() { if (--waiting <= 0) finish(); }
    function begin(start) {
      waiting++;
      var called = false;
      var cb = function (apply) { return function (v) { if (called || finished) return; called = true; attempt(function () { apply(v); }); one(); }; };
      var ok = attempt(function () { start(cb); return true; });
      if (!ok && !called) { called = true; one(); }
    }
    f.pending = true;
    waiting = 1; // held until every start below has been made, so a synchronous answer cannot finish early
    if (attempt(function () { return typeof r.webOS.deviceInfo === 'function'; })) {
      begin(function (cb) {
        r.webOS.deviceInfo(cb(function (info) {
          if (!info) return;
          if (f.webosVideoW === null) f.webosVideoW = px(info.screenWidth);
          if (f.webosVideoH === null) f.webosVideoH = px(info.screenHeight);
          f.webosUhd = bool(info.uhd); f.webosUhd8K = bool(info.uhd8K);
        }));
      });
    }
    if (attempt(function () { return typeof r.tizen.systeminfo.getPropertyValue === 'function'; })) {
      begin(function (cb) {
        var fail = cb(function () {});
        r.tizen.systeminfo.getPropertyValue('DISPLAY', cb(function (d) {
          if (!d) return;
          f.tizenDisplayW = px(d.resolutionWidth); f.tizenDisplayH = px(d.resolutionHeight);
        }), fail);
      });
    }
    timer = attempt(function () { return later(finish, timeoutMs > 0 ? timeoutMs : ASYNC_TIMEOUT_MS); });
    if (timer === undefined) timer = null;
    one();
    return f;
  }

  /*
   * describe(facts) -> [{key, value}] in display order. value is a short Latin string, true / false,
   * or null for "not reported"; the screen translates labels, yes / no and "not reported".
   */
  function pair(w, h) { return w !== null && h !== null ? w + '×' + h : null; }
  function describe(f) {
    f = f || blank();
    var c = f.ceilings;
    return [
      { key: 'viewport', value: pair(f.viewportW, f.viewportH) },
      { key: 'dpr', value: f.dpr !== null ? String(f.dpr) : null },
      { key: 'raster', value: pair(f.rasterW, f.rasterH) },
      { key: 'screen', value: pair(f.screenW, f.screenH) },
      { key: 'layout', value: f.layoutScale !== null ? f.layoutW + '×' + f.layoutH + ' · ×' + f.layoutScale : null },
      { key: 'zoom', value: f.cssZoom !== null ? String(f.cssZoom) : null },
      { key: 'webosVideo', value: pair(f.webosVideoW, f.webosVideoH) },
      { key: 'webosUhd', value: f.webosUhd },
      { key: 'webosUhd8K', value: f.webosUhd8K },
      { key: 'tizenDisplay', value: pair(f.tizenDisplayW, f.tizenDisplayH) },
      { key: 'tizenUd', value: f.tizenUdPanel },
      { key: 'tizen8K', value: f.tizen8KPanel },
      { key: 'ceilings', value: c ? [c.backdrop, c.poster, c.wide].join(' / ') : null }
    ];
  }

  var api = { LAYOUT_W: LAYOUT_W, LAYOUT_H: LAYOUT_H, ASYNC_TIMEOUT_MS: ASYNC_TIMEOUT_MS,
    collect: collect, collectAsync: collectAsync, describe: describe, blank: blank };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.displayfacts = api; }
})(this);
