/*
 * Adaptive atmosphere (lane F2, extended beyond Home with the Ambient idle screen): a restrained,
 * artwork-derived ambience for the Home artwork background, the detail page backdrop and the
 * Movies / Series browse background (js/core/homeart.js), built on what is already there:
 *
 *   - tint: the surface element's own background colour, which sits under the half-opaque
 *     artwork layers, becomes a very dark colour taken from the focused picture. The dim
 *     picture then fades into its own hue instead of plain black. One solid fill on an
 *     element that already exists: no new layer, no blur, no filter, no animation.
 *   - readability: a picture whose average is bright (a white poster, a snowfield) gets one
 *     class (.atm-bright) that lowers the picture's opacity, so the rows and hero text sit on
 *     a darker field. Opacity only; Reduce motion already removes its transition.
 *
 * Where the colour comes from, honestly: the hero has already loaded and decoded the picture
 * (homeart's Scheduler, through the image queue). The wiring draws THAT decoded image into a
 * 16x9 canvas once per committed picture and reads it back. Provider artwork is cross-origin
 * and loaded without CORS (adding crossOrigin would change the request and could break art a
 * provider serves without the header), so its canvas is tainted and the read throws: then the
 * tint is a deterministic one picked by hashing the picture URL from a fixed set of dark
 * palette hues, and the readability class is not applied (brightness unknown, the existing
 * scrims stay as they are). No fetch, no second download, no CORS request, ever.
 *
 * Gates (enabled): modern visual tier only (js/core/visualcap.js; the compatibility tier
 * touches no canvas, no class and no inline style, exactly as before), the artwork
 * background setting on, and never in High contrast, cinema mode or under the live Home
 * background (the video must stay visible). Reduce motion keeps the tint: nothing here
 * animates. The wiring is Hero.atmosphere (Home) and surfaceAtmosphere (detail, browse)
 * in js/ui/screens-browse.js; both read only the picture their scheduler already decoded.
 *
 * No DOM here; ES5 for Chromium 38+. The tests pin the colour math and the contrast bound.
 */
(function (root) {
  'use strict';

  var SAMPLE_W = 16, SAMPLE_H = 9;  // the read-back canvas: 144 pixels, one drawImage per commit
  // The tint's relative luminance never exceeds this, so every palette text colour keeps
  // >= 4.5:1 against the bare tint even where no scrim covers it (the brand rose #ff3d6e, the tightest, needs <= 0.018).
  var TINT_MAX_LUM = 0.016;
  var BRIGHT_LUM = 0.4;             // a picture whose mean relative luminance passes this is "bright"
  var MIN_ALPHA = 16;               // pixels more transparent than this do not count
  // Text colours that may sit over the Home background (css/app.css palette).
  var TEXT = ['#fff', '#eef1f6', '#c6ccd8', '#9aa3b5', '#8a93a6', '#ff3d6e', '#ff8a8a', '#ffb347', '#5fd38d'];
  // Fallback hues (unreadable artwork): the brand rose, the Midnight surface, the intro's plum
  // and the ok green, each taken down to the tint bound. Palette colours only.
  var FALLBACK_SRC = ['#ff3d6e', '#0b1220', '#2a1430', '#5fd38d'];

  function lin(c) { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function lumRgb(r, g, b) { return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); }
  function parse(hex) {
    hex = String(hex || '').replace('#', '');
    if (hex.length === 3) hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) return null;
    return [parseInt(hex.substr(0, 2), 16), parseInt(hex.substr(2, 2), 16), parseInt(hex.substr(4, 2), 16)];
  }
  function hex2(n) { n = Math.max(0, Math.min(255, Math.round(n))); return (n < 16 ? '0' : '') + n.toString(16); }
  function toHex(rgb) { return '#' + hex2(rgb[0]) + hex2(rgb[1]) + hex2(rgb[2]); }
  function lum(hex) { var c = parse(hex); return c ? lumRgb(c[0], c[1], c[2]) : 0; }
  // WCAG 2 contrast ratio of two hex colours.
  function contrast(a, b) {
    var x = lum(a), y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  function ch(v) { v = Math.floor(+v || 0); return v < 0 ? 0 : v > 255 ? 255 : v; }
  // The darkest-needed scaling of a colour: keep its hue, scale every channel by the same
  // factor (never brighter than the colour itself) until its luminance is within the bound.
  function tintOf(rgb) {
    if (!rgb) return '#000000';
    // Whole channels first, rounded down (a sampled mean is fractional, and rounding it up
    // could cross the bound: 1.7, 37.75, 48.6 used to print as #022631, luminance 0.0162).
    var r = ch(rgb[0]), g = ch(rgb[1]), b = ch(rgb[2]);
    if (lumRgb(r, g, b) <= TINT_MAX_LUM) return toHex([r, g, b]);
    var lo = 0, hi = 1;
    for (var i = 0; i < 16; i++) {
      var k = (lo + hi) / 2;
      if (lumRgb(r * k, g * k, b * k) <= TINT_MAX_LUM) lo = k; else hi = k;
    }
    var out = [Math.floor(r * lo), Math.floor(g * lo), Math.floor(b * lo)];
    return toHex(out);
  }

  // Mean colour and mean relative luminance of an RGBA pixel array (canvas getImageData).
  // null when nothing in it is opaque enough to count.
  function sample(data, w, h) {
    if (!data || !w || !h) return null;
    var n = Math.min(data.length >> 2, w * h), r = 0, g = 0, b = 0, l = 0, k = 0;
    for (var i = 0; i < n; i++) {
      var o = i * 4;
      if (data[o + 3] < MIN_ALPHA) continue;
      r += data[o]; g += data[o + 1]; b += data[o + 2];
      l += lumRgb(data[o], data[o + 1], data[o + 2]);
      k++;
    }
    if (!k) return null;
    return { rgb: [r / k, g / k, b / k], lum: l / k, n: k };
  }

  // A small stable string hash (djb2, 32-bit), for the deterministic fallback.
  function hash(s) {
    s = String(s || '');
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return h >>> 0;
  }
  var FALLBACK = [];
  for (var fi = 0; fi < FALLBACK_SRC.length; fi++) FALLBACK.push(tintOf(parse(FALLBACK_SRC[fi])));
  function fallbackTint(key) { return FALLBACK[hash(key) % FALLBACK.length]; }

  // state: {tier, ambient, highContrast, cinema, liveBg} (plain booleans the wiring reads
  // from the body / screen class and the preferences, as posterhalo.enabled does).
  function enabled(state) {
    state = state || {};
    return state.tier === 'modern' && !!state.ambient && !state.highContrast && !state.cinema && !state.liveBg;
  }

  // decide(state, sampled|null, key) -> null (leave the screen exactly as it is) or
  // {tint: '#rrggbb', bright: bool, source: 'art'|'fallback'}.
  function decide(state, s, key) {
    if (!enabled(state) || !key) return null;
    if (s && s.rgb) return { tint: tintOf(s.rgb), bright: s.lum >= BRIGHT_LUM, source: 'art' };
    return { tint: fallbackTint(key), bright: false, source: 'fallback' };
  }

  // The origin part of a URL ('' for data: and relative ones): a tainted read is remembered
  // per origin, so a provider whose art cannot be read is not drawn into the canvas again.
  function originOf(url) {
    var m = /^(https?:\/\/[^\/?#]+)/i.exec(String(url || ''));
    return m ? m[1].toLowerCase() : '';
  }

  var api = {
    SAMPLE_W: SAMPLE_W, SAMPLE_H: SAMPLE_H, TINT_MAX_LUM: TINT_MAX_LUM, BRIGHT_LUM: BRIGHT_LUM,
    TEXT: TEXT, FALLBACK: FALLBACK,
    lum: lum, contrast: contrast, parse: parse, toHex: toHex, tintOf: tintOf, sample: sample,
    hash: hash, fallbackTint: fallbackTint, enabled: enabled, decide: decide, originOf: originOf
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.atmosphere = api; }
})(this);
