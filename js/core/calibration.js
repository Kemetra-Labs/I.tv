/*
 * Visual calibration data (no DOM): the declared visual system of css/app.css,
 * as numbers a screen can draw and a test can check. The calibration screen
 * (Settings > Display) renders exactly this -- safe-area frames, the type
 * scale, the semantic palette and a black ramp -- so a minute on the real
 * panel measures overscan, Arabic clipping, panel black and backdrop
 * sharpness against the same values the rest of the app is built from.
 * If the system in the css/app.css header changes, change it here too;
 * test/calibration-info.test.js checks the two still agree.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  var W = 1920, H = 1080;

  // Safe-area frames as a percentage inset on every side: the panel edge, then
  // the frames a TV's overscan may eat. The outermost frame still fully
  // visible on the panel is the overscan the app's edges have to live with.
  var FRAMES = [0, 2.5, 5];
  function frameInset(pct) {
    return { x: Math.round(W * pct / 100), y: Math.round(H * pct / 100) };
  }

  // The type scale declared in css/app.css (24 is the floor), largest first so
  // the screen reads as a ladder. role is an i18n key naming where it is used.
  var TYPE_SCALE = [
    { px: 72, role: 'cal.type.hero' },
    { px: 52, role: 'cal.type.title' },
    { px: 40, role: 'cal.type.section' },
    { px: 32, role: 'cal.type.subhead' },
    { px: 28, role: 'cal.type.body' },
    { px: 24, role: 'cal.type.caption' }
  ];

  // The semantic palette declared in css/app.css: one swatch per meaning.
  var PALETTE = [
    { name: 'cal.pal.ink', hex: '#000000' },
    { name: 'cal.pal.surface', hex: '#121419' },
    { name: 'cal.pal.raised', hex: '#1d2028' },
    { name: 'cal.pal.focus', hex: '#262a33' },
    { name: 'cal.pal.line', hex: '#2c303a' },
    { name: 'cal.pal.text', hex: '#eef1f6' },
    { name: 'cal.pal.secondary', hex: '#c6ccd8' },
    { name: 'cal.pal.muted', hex: '#9aa3b5' },
    { name: 'cal.pal.faint', hex: '#8a93a6' },
    { name: 'cal.pal.brand', hex: '#ff3d6e' },
    { name: 'cal.pal.warm', hex: '#ffb347' },
    { name: 'cal.pal.ok', hex: '#5fd38d' }
  ];

  // Near-black steps for panel black: each step should be just distinguishable
  // from its neighbour on a good panel; steps that merge are crushed black.
  var BLACK_RAMP = ['#000000', '#050505', '#0a0a0a', '#101010', '#161616', '#1d1d1d', '#262626', '#333333'];

  var api = { W: W, H: H, FRAMES: FRAMES, frameInset: frameInset,
    TYPE_SCALE: TYPE_SCALE, PALETTE: PALETTE, BLACK_RAMP: BLACK_RAMP };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.calibration = api; }
})(this);
