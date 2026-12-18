// Adaptive atmosphere (lane F2), behaviour: the real Home hero (js/ui/screens-browse.js Hero and its guards) with the
// real homeart Scheduler, dom.js and components.js on a tiny fake DOM, a stub image loader, a stub canvas and a fake
// clock. Covers: the fallback tint at commit and the canvas read only after the crossfade, superseded pictures (their
// read and their decoded image dropped), live background start / stop, High contrast / cinema / tier / setting switches
// and re-enabling them (the picture on screen gets its fallback tint at once, with no canvas read), leaving the screen,
// a canvas that throws (SecurityError remembered per origin, any other error not), the compatibility tier touching
// nothing, and no style / class write when nothing changes.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path'), vm = require('vm');
var I = require('../js/ui/i18n.js');
var A = require('../js/core/atmosphere.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }

function El(tag) { this.tagName = tag; this.className = ''; this.children = []; this.attrs = {}; this.style = {}; this.textContent = ''; this.parentNode = null; }
El.prototype.appendChild = function (c) { c.parentNode = this; this.children.push(c); return c; };
El.prototype.removeChild = function (c) { var i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; };
Object.defineProperty(El.prototype, 'firstChild', { get: function () { return this.children[0] || null; } });
El.prototype.setAttribute = function (k, v) { this.attrs[k] = String(v); };
El.prototype.getAttribute = function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; };
El.prototype.addEventListener = function () {};
function load(files, sb) { files.forEach(function (f) { vm.runInContext(read(f), sb, { filename: f }); }); }

var FADE = 450 + 80, SETTLE = 400;
// Pixels the stub canvas returns: a bright warm picture (so the art decision differs from any fallback).
var BRIGHT = [240, 200, 150];

function harness(o) {
  o = o || {};
  // Fake clock: timers run in order of their due time.
  var now = 0, seq = 0, timers = [];
  function setT(fn, ms) { var id = ++seq; timers.push({ id: id, fn: fn, at: now + (ms || 0) }); return id; }
  function clearT(id) { timers = timers.filter(function (x) { return x.id !== id; }); }
  function advance(ms) {
    var end = now + ms;
    for (;;) {
      timers.sort(function (a, b) { return a.at - b.at || a.id - b.id; });
      if (!timers.length || timers[0].at > end) break;
      var x = timers.shift(); now = x.at; x.fn();
    }
    now = end;
  }
  // Stub canvas: cv.mode 'ok' | 'security' (throws a SecurityError) | 'error' (any other throw), switchable mid-test.
  var cv = { mode: 'ok', draws: 0, created: 0 };
  function canvasEl() {
    var c = new El('canvas'); cv.created++;
    c.getContext = function () {
      return {
        clearRect: function () {},
        drawImage: function (img) {
          cv.draws++; cv.last = img;
          if (cv.mode === 'security') { var e = new Error('tainted'); e.name = 'SecurityError'; throw e; }
          if (cv.mode === 'error') throw new Error('decode failed');
        },
        getImageData: function (x, y, w, h) {
          var d = [];
          for (var i = 0; i < w * h; i++) d.push(BRIGHT[0], BRIGHT[1], BRIGHT[2], 255);
          return { data: d };
        }
      };
    };
    return c;
  }
  var body = new El('body');
  var doc = { createElement: function (t) { return t === 'canvas' ? canvasEl() : new El(t); }, createTextNode: function (t) { var e = new El('#text'); e.textContent = t; return e; },
    addEventListener: function () {}, removeEventListener: function () {}, body: body, documentElement: new El('html') };
  var sb = { ITV: {}, document: doc, Date: Date, Math: Math, JSON: JSON, String: String, Object: Object, Array: Array, RegExp: RegExp, Error: Error, console: console,
    parseInt: parseInt, isFinite: isFinite, isNaN: isNaN, Number: Number, setTimeout: setT, clearTimeout: clearT, setInterval: function () { return 0; }, clearInterval: function () {} };
  sb.window = sb; vm.createContext(sb);
  sb.ITV.i18n = I; sb.ITV.util = require('../js/core/util.js'); sb.ITV.keyhelp = require('../js/core/keyhelp.js'); sb.ITV.screens = {};
  sb.ITV.catalog = { LENS_KEYS: [] }; // read at load by the browse grid, unused here
  load(['js/core/imgqueue.js', 'js/core/posterhalo.js', 'js/core/rhythm.js', 'js/ui/dom.js', 'js/ui/components.js', 'js/core/homeart.js', 'js/core/atmosphere.js', 'js/core/focusmeta.js'], sb);
  load(['js/ui/screens-browse.js'], sb);
  // Stub loader: loads wait until answered by hand (answer(url, ok)) or answer at once (o.sync).
  var loads = [];
  sb.ITV.dom.loadImage = function (url, prio, maxPx, maxEdge, done) {
    var img = { src: url, tag: 'decoded' };
    var l = { url: url, done: function (ok) { done(ok, ok ? img : null); }, img: img };
    loads.push(l);
    if (o.sync !== false) l.done(true);
    return function () {};
  };
  var prefs = { cinemaMode: false };
  var tier = { v: o.tier || 'modern' };
  var app = { visualCap: function () { return { tier: tier.v }; }, lib: { pref: function (k) { return prefs[k]; } } };
  var screenEl = new El('div'); screenEl.className = 'scr scr-rows scr-home' + (o.ambient === false ? '' : ' ambient-on');
  var heroEl = new El('div'); heroEl.className = 'hero';
  // Count every write of the tint and of the class, to prove unchanged updates write nothing.
  var writes = { bg: 0, cls: 0 }, bgVal, clsVal = heroEl.className;
  Object.defineProperty(heroEl.style, 'backgroundColor', { get: function () { return bgVal === undefined ? '' : bgVal; }, set: function (v) { writes.bg++; bgVal = v; } });
  Object.defineProperty(heroEl, 'className', { get: function () { return clsVal; }, set: function (v) { writes.cls++; clsVal = v; } });
  var H = sb.ITV.homeHero;
  var hero = new H.Hero(heroEl, app);
  hero.atmState = H.atmStateFor(app, screenEl);
  var h = {
    hero: hero, cv: cv, loads: loads, prefs: prefs, tier: tier, writes: writes, advance: advance, body: body, screenEl: screenEl,
    tint: function () { return heroEl.style.backgroundColor; },
    bright: function () { return /\batm-bright\b/.test(heroEl.className); },
    touched: function () { return bgVal !== undefined || writes.cls > 0; },
    // Focus a title's picture and let it settle, load and commit.
    show: function (url) { hero.setBg(url); advance(SETTLE); },
    live: function (on) {
      screenEl.className = screenEl.className.replace(/ ?\blive-bg\b/g, '') + (on ? ' live-bg' : '');
      hero.setSuspended(on);
    }
  };
  return h;
}
var ART = A.decide({ tier: 'modern', ambient: true }, A.sample([BRIGHT[0], BRIGHT[1], BRIGHT[2], 255], 1, 1), 'x');
var U1 = 'https://img.example.org/a.jpg', U2 = 'https://img.example.org/b.jpg', U3 = 'https://other.example.net/c.jpg';

test('commit: fallback tint at once, the canvas read only after the crossfade', function () {
  var h = harness();
  h.show(U1);
  assert.strictEqual(h.hero.art.current, U1);
  assert.strictEqual(h.tint(), A.fallbackTint(U1), 'the new picture gets its fallback tint in the commit task');
  assert.strictEqual(h.cv.draws, 0, 'no canvas work in the task that starts the crossfade');
  assert.strictEqual(h.hero._atmImg, null, 'the decoded image is not left on the hero');
  h.advance(FADE - 1);
  assert.strictEqual(h.cv.draws, 0);
  h.advance(1);
  assert.strictEqual(h.cv.draws, 1, 'one read, after the fade');
  assert.strictEqual(h.cv.last.src, U1, 'of the decoded hero picture itself');
  assert.strictEqual(h.tint(), ART.tint);
  assert.strictEqual(h.bright(), true, 'a bright picture dims');
  // The next picture keeps the tint on screen during its fade, then gets its own.
  h.show(U2);
  assert.strictEqual(h.tint(), ART.tint, 'the outgoing tint stays through the crossfade');
  h.advance(FADE);
  assert.strictEqual(h.cv.draws, 2);
  assert.strictEqual(h.hero._atm.url, U2);
});

test('a superseded picture: its read is dropped, and a superseded load holds no image', function () {
  var h = harness();
  h.show(U1);
  h.advance(100);
  h.show(U2); // committed before U1's fade (and read) finished
  h.advance(FADE * 2);
  assert.strictEqual(h.cv.draws, 1, 'only the picture still shown is read');
  assert.strictEqual(h.cv.last.src, U2);
  // A load that answers after focus moved on: homeart drops it, and so does the hero.
  var g = harness({ sync: false });
  g.hero.setBg(U1); g.advance(SETTLE);
  assert.strictEqual(g.loads.length, 1);
  g.hero.setBg(U2); // U1's load is now superseded
  g.loads[0].done(true);
  assert.strictEqual(g.hero._atmImg, null, 'no image kept for a superseded load');
  assert.strictEqual(g.hero.art.current, '', 'nor committed');
  assert(!g.touched(), 'nothing applied');
});

test('live background start / stop: cleared under the video, the same decision back after', function () {
  var h = harness();
  h.show(U1); h.advance(FADE);
  assert.strictEqual(h.tint(), ART.tint);
  h.live(true);
  assert.strictEqual(h.tint(), '', 'no tint under the live video');
  assert.strictEqual(h.bright(), false);
  h.live(false);
  assert.strictEqual(h.tint(), ART.tint, 'the picture\'s own decision returns');
  assert.strictEqual(h.bright(), true);
  assert.strictEqual(h.cv.draws, 1, 'no second read');
  // Live background starting during the fade: the pending read is dropped.
  var g = harness();
  g.show(U1); g.live(true); g.advance(FADE);
  assert.strictEqual(g.cv.draws, 0);
  assert.strictEqual(g.tint(), '');
  g.live(false);
  assert.strictEqual(g.tint(), A.fallbackTint(U1), 'back on: the fallback tint, no read');
  assert.strictEqual(g.cv.draws, 0);
});

test('High contrast, cinema, tier and the setting: off at once, and re-enabling tints the picture on screen', function () {
  var h = harness();
  h.show(U1); h.advance(FADE);
  // Each guard closes (true) or reopens (false) on a given harness.
  var cases = [
    ['High contrast', function (x, on) { x.body.className = on ? 'theme-contrast' : ''; }],
    ['cinema', function (x, on) { x.prefs.cinemaMode = on; }],
    ['tier', function (x, on) { x.tier.v = on ? 'compat' : 'modern'; }],
    ['artwork background setting', function (x, on) { x.screenEl.className = on ? 'scr scr-rows scr-home' : 'scr scr-rows scr-home ambient-on'; }]
  ];
  cases.forEach(function (c) {
    c[1](h, true); h.hero.syncAtmosphere();
    assert.strictEqual(h.tint(), '', c[0] + ': no tint');
    assert.strictEqual(h.bright(), false, c[0] + ': no dimming class');
    c[1](h, false); h.hero.syncAtmosphere();
    assert.strictEqual(h.tint(), ART.tint, c[0] + ': back on, the picture\'s own decision at once');
  });
  // Turned off during a crossfade (the read is dropped): back on, the picture on screen gets its
  // fallback tint at once, without waiting for a new picture and without a read.
  cases.forEach(function (c) {
    var g = harness();
    g.show(U1); g.advance(FADE);
    g.show(U2);
    c[1](g, true); g.hero.syncAtmosphere();
    g.advance(FADE);
    assert.strictEqual(g.tint(), '', c[0] + ': off');
    c[1](g, false); g.hero.syncAtmosphere();
    assert.strictEqual(g.tint(), A.fallbackTint(U2), c[0] + ': re-enabled on the new picture');
    assert.strictEqual(g.cv.draws, 1, c[0] + ': no read for it');
  });
  assert.strictEqual(h.cv.draws, 1, 'guards never read the canvas');
  // A picture committed while the gate was closed gets its tint when the gate opens.
  var g = harness({ tier: 'compat' });
  g.show(U2); g.advance(FADE);
  assert(!g.touched(), 'the compatibility tier touches no style and no class');
  assert.strictEqual(g.cv.created, 0, 'and creates no canvas');
  g.tier.v = 'modern'; g.hero.syncAtmosphere();
  assert.strictEqual(g.tint(), A.fallbackTint(U2));
  assert.strictEqual(g.cv.draws, 0);
});

test('leaving the screen drops the pending read; the picture keeps a tint of its own', function () {
  var h = harness();
  h.show(U1); h.advance(FADE);
  h.show(U2);
  assert.strictEqual(h.tint(), ART.tint);
  h.hero.leave();
  h.advance(FADE * 2);
  assert.strictEqual(h.cv.draws, 1, 'no read after leaving');
  assert.strictEqual(h.tint(), A.fallbackTint(U2), 'the shown picture\'s fallback, not the previous picture\'s tint');
  assert.strictEqual(h.hero._atmTimer, null);
});

test('a throwing canvas: SecurityError remembered per origin, any other error tried again', function () {
  var h = harness();
  h.cv.mode = 'security';
  h.show(U1); h.advance(FADE);
  assert.strictEqual(h.cv.draws, 1);
  assert.strictEqual(h.tint(), A.fallbackTint(U1), 'tainted art: the fallback tint');
  assert.strictEqual(h.bright(), false, 'brightness unknown: no dimming');
  h.cv.mode = 'ok';
  h.show(U2); // same origin
  assert.strictEqual(h.tint(), A.fallbackTint(U2), 'known-tainted origin: its fallback at once');
  h.advance(FADE);
  assert.strictEqual(h.cv.draws, 1, 'a tainted origin is not drawn again');
  assert.strictEqual(h.hero._atmTimer, null, 'and no read is even scheduled');
  // Another error does not mark the origin.
  h.cv.mode = 'error';
  h.show(U3); h.advance(FADE);
  assert.strictEqual(h.cv.draws, 2);
  assert.strictEqual(h.tint(), A.fallbackTint(U3));
  h.cv.mode = 'ok';
  h.show('https://other.example.net/d.jpg'); h.advance(FADE);
  assert.strictEqual(h.cv.draws, 3, 'the same origin is read again after a non-security error');
  assert.strictEqual(h.tint(), ART.tint);
  assert.strictEqual(h.cv.created, 3, 'a fresh canvas after each failure');
});

test('no style or class write when nothing changes (live background engine updates)', function () {
  var h = harness();
  h.show(U1); h.advance(FADE);
  var bg = h.writes.bg, cls = h.writes.cls;
  for (var i = 0; i < 20; i++) h.hero.syncAtmosphere();
  h.live(false); // the engine reporting "not live" again
  assert.strictEqual(h.writes.bg, bg, 'tint not rewritten');
  assert.strictEqual(h.writes.cls, cls, 'class not rewritten');
  h.live(true);
  var bg2 = h.writes.bg, cls2 = h.writes.cls;
  for (var j = 0; j < 20; j++) h.live(true);
  assert.strictEqual(h.writes.bg, bg2);
  assert.strictEqual(h.writes.cls, cls2);
  // The brand backdrop (no picture): cleared once.
  h.live(false); h.show(''); h.advance(FADE);
  assert.strictEqual(h.tint(), '');
});
