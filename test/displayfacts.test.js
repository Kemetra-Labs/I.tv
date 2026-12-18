// Lane F3 (harness and feature detection only): js/core/displayfacts.js reads display facts and changes
// nothing. Stubs for LG webOS, Samsung Tizen and a plain browser; every API missing or throwing reads
// "not reported" (null); the tiers and artwork ceilings are the same before and after.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var DF = require('../js/core/displayfacts.js');
var VC = require('../js/core/visualcap.js');
var I = require('../js/ui/i18n.js');
function read(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }

var CEIL = { backdrop: 'w1280', poster: 'w342', wide: 'w780', detailPoster: 'w780', neighbourPrefetch: 0, raised: false };
function browserRoot(o) {
  o = o || {};
  return { innerWidth: o.w || 1920, innerHeight: o.h || 1080, devicePixelRatio: o.dpr == null ? 1 : o.dpr,
    screen: { width: o.sw || 1920, height: o.sh || 1080 },
    document: { documentElement: { style: { zoom: o.zoom || '' } }, body: { style: {} } },
    getComputedStyle: function () { return { zoom: '1' }; } };
}
// A fake clock: timers run only when told.
function clock() {
  var q = [];
  return { setTimeout: function (f, ms) { q.push(f); return q.length; }, clearTimeout: function (id) { q[id - 1] = null; },
    run: function () { q.splice(0).forEach(function (f) { if (f) f(); }); } };
}
function valueOf(f, key) { return DF.describe(f).filter(function (d) { return d.key === key; })[0].value; }

test('plain browser: standard facts, every platform fact not reported', function () {
  var f = DF.collect({ root: browserRoot(), ceilings: CEIL });
  assert.strictEqual(f.platform, 'browser');
  assert.strictEqual(valueOf(f, 'viewport'), '1920×1080');
  assert.strictEqual(valueOf(f, 'dpr'), '1');
  assert.strictEqual(valueOf(f, 'raster'), '1920×1080');
  assert.strictEqual(valueOf(f, 'layout'), '1920×1080 · ×1');
  assert.strictEqual(valueOf(f, 'zoom'), '1');
  ['webosVideo', 'webosUhd', 'webosUhd8K', 'tizenDisplay', 'tizenUd', 'tizen8K'].forEach(function (k) { assert.strictEqual(valueOf(f, k), null, k); });
  assert.strictEqual(valueOf(f, 'ceilings'), 'w1280 / w342 / w780');
  assert.strictEqual(f.uhdInterface, false);
});

test('a UHD canvas in a browser (dpr 2) is reported as raster pixels, not as a 4K interface', function () {
  var f = DF.collect({ root: browserRoot({ dpr: 2, sw: 3840, sh: 2160 }), ceilings: CEIL });
  assert.strictEqual(valueOf(f, 'raster'), '3840×2160');
  assert.strictEqual(valueOf(f, 'screen'), '3840×2160');
  assert.strictEqual(f.uhdInterface, false);
  var g = DF.collect({ root: browserRoot({ w: 3840, h: 2160 }) });
  assert.strictEqual(valueOf(g, 'layout'), '1920×1080 · ×2');
  assert.strictEqual(valueOf(g, 'ceilings'), null, 'no ceilings given: not reported');
});

test('no reported pixel ratio: the drawn-pixels row stays not reported, never an assumed 1', function () {
  var r = browserRoot({}); r.devicePixelRatio = undefined;
  var f = DF.collect({ root: r, ceilings: CEIL });
  assert.strictEqual(valueOf(f, 'dpr'), null);
  assert.strictEqual(valueOf(f, 'raster'), null);
  assert.strictEqual(valueOf(f, 'viewport') !== null, true);
});

test('webOS: PalmSystem.deviceInfo (JSON string) and webOS.deviceInfo when webOSTV.js is present', function () {
  var r = browserRoot();
  r.PalmSystem = { deviceInfo: JSON.stringify({ screenWidth: 3840, screenHeight: 2160, modelName: 'X' }) };
  var c = clock(), got = null;
  var f0 = DF.collectAsync({ root: r, setTimeout: c.setTimeout, clearTimeout: c.clearTimeout }, function (f) { got = f; });
  // No webOSTV.js: nothing asynchronous to wait for, done at once.
  assert.strictEqual(f0.platform, 'webos');
  assert(got && got.pending === false);
  assert.strictEqual(valueOf(got, 'webosVideo'), '3840×2160');
  assert.strictEqual(valueOf(got, 'webosUhd'), null);
  assert(!('modelName' in got), 'no model name kept');

  var r2 = browserRoot(), cb = null;
  r2.webOS = { deviceInfo: function (k) { cb = k; } };
  var got2 = null, f2 = DF.collectAsync({ root: r2, setTimeout: c.setTimeout, clearTimeout: c.clearTimeout }, function (f) { got2 = f; });
  assert.strictEqual(f2.pending, true);
  assert.strictEqual(got2, null);
  cb({ screenWidth: 1920, screenHeight: 1080, uhd: true, uhd8K: false });
  assert.strictEqual(valueOf(got2, 'webosUhd'), true);
  assert.strictEqual(valueOf(got2, 'webosUhd8K'), false);
  assert.strictEqual(valueOf(got2, 'webosVideo'), '1920×1080');
  cb({ uhd: false }); // a second answer changes nothing
  assert.strictEqual(valueOf(got2, 'webosUhd'), true);
});

test('Tizen: systeminfo DISPLAY and productinfo panel flags', function () {
  var r = browserRoot();
  r.tizen = { systeminfo: { getPropertyValue: function (name, ok) { assert.strictEqual(name, 'DISPLAY'); ok({ resolutionWidth: 3840, resolutionHeight: 2160 }); } } };
  r.webapis = { productinfo: { isUdPanelSupported: function () { return true; }, is8KPanelSupported: function () { return false; } } };
  var got = null;
  DF.collectAsync({ root: r }, function (f) { got = f; });
  assert.strictEqual(got.platform, 'tizen');
  assert.strictEqual(valueOf(got, 'tizenDisplay'), '3840×2160');
  assert.strictEqual(valueOf(got, 'tizenUd'), true);
  assert.strictEqual(valueOf(got, 'tizen8K'), false);
});

test('every API missing, throwing, answering junk or never answering reads not reported', function () {
  var boom = function () { throw new Error('SecurityError'); };
  var r = {
    get innerWidth() { throw new Error('x'); }, innerHeight: NaN, devicePixelRatio: 'abc', screen: null,
    document: { get documentElement() { throw new Error('x'); }, body: null }, getComputedStyle: boom,
    PalmSystem: { deviceInfo: '{not json' },
    webOS: { deviceInfo: boom },
    tizen: { systeminfo: { getPropertyValue: function (n, ok, fail) { fail(new Error('no')); } } },
    webapis: { productinfo: { isUdPanelSupported: boom, is8KPanelSupported: function () { return 'yes'; } } }
  };
  var got = null;
  var f = DF.collectAsync({ root: r, ceilings: 'junk' }, function (x) { got = x; });
  assert(f && got, 'answers even when everything throws');
  DF.describe(got).forEach(function (d) { assert.strictEqual(d.value, null, d.key + ' should be not reported'); });
  // Absurd sizes are refused too.
  var g = DF.collect({ root: { innerWidth: 99999, innerHeight: -5, devicePixelRatio: Infinity, screen: { width: 0, height: '2160px' } } });
  ['viewport', 'dpr', 'raster', 'screen', 'layout'].forEach(function (k) { assert.strictEqual(valueOf(g, k), null, k); });
  // A callback that never comes: the timeout finishes once with what arrived.
  var c = clock(), n = 0, late = null;
  DF.collectAsync({ root: { tizen: { systeminfo: { getPropertyValue: function (nm, ok) { late = ok; } } } }, setTimeout: c.setTimeout, clearTimeout: c.clearTimeout },
    function () { n++; });
  assert.strictEqual(n, 0);
  c.run();
  assert.strictEqual(n, 1);
  late({ resolutionWidth: 3840, resolutionHeight: 2160 });
  assert.strictEqual(n, 1, 'a late answer after the timeout does not call done again');
  // No root at all, no done: still no throw.
  assert.doesNotThrow(function () { DF.collect(); DF.collectAsync(); DF.describe(); });
});

test('reading facts changes nothing: tiers and artwork ceilings are the same before and after', function () {
  var before = { modern: VC.ceilings('modern'), compat: VC.ceilings('compat'), tier: VC.resolve({ ua: 'Chrome/120', override: 'auto' }) };
  var r = browserRoot({ dpr: 2, w: 3840, h: 2160 });
  r.webapis = { productinfo: { isUdPanelSupported: function () { return true; }, is8KPanelSupported: function () { return true; } } };
  r.webOS = { deviceInfo: function (cb) { cb({ uhd: true, uhd8K: true }); } };
  var snapshot = JSON.stringify(r);
  var f = DF.collectAsync({ root: r, ceilings: VC.ceilings('modern') }, function () {});
  assert.strictEqual(JSON.stringify(r), snapshot, 'the root object is not written');
  assert.deepStrictEqual(VC.ceilings('modern'), before.modern);
  assert.deepStrictEqual(VC.ceilings('compat'), before.compat);
  assert.deepStrictEqual(VC.resolve({ ua: 'Chrome/120', override: 'auto' }), before.tier);
  assert.deepStrictEqual(VC.ceilings('modern'), { tier: 'modern', backdrop: 'w1280', poster: 'w342', wide: 'w780', detailPoster: 'w780', neighbourPrefetch: 0, raised: false });
  assert.strictEqual(f.ceilings.raised, false);
  assert.strictEqual(f.uhdInterface, false);
  // The module has no write path: no storage, no class or style writes, no viewport change.
  var src = read('js/core/displayfacts.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  ['localStorage', 'className', 'setAttribute', 'setPref', '.style.zoom =', 'innerHTML'].forEach(function (w) { assert(src.indexOf(w) < 0, 'unexpected ' + w); });
  // No UHD switch anywhere in Settings.
  assert(!/uhd|4k/i.test(read('js/ui/screen-settings.js').match(/visualMode[\s\S]{0,400}/)[0]), 'no 4K option next to Visual capability');
});

test('Health Center shows Display facts, loaded with the screen; EN and AR strings', function () {
  var app = read('js/app.js'), health = read('js/ui/screen-health.js');
  assert(/health: \['js\/ui\/screen-health\.js', 'js\/core\/displayfacts\.js'\]/.test(app), 'loaded on first use with the Health Center, after it so a failed load never blocks Health');
  assert(health.indexOf('displayRows(out)') > 0 && health.indexOf('ITV.displayfacts.describe') > 0);
  ['en', 'ar'].forEach(function (lang) {
    I.setLang(lang);
    ['health.df', 'health.dfNote', 'health.dfNone', 'health.dfChecking'].concat(DF.describe().map(function (d) { return 'health.df.' + d.key; }))
      .forEach(function (k) { var s = I.t(k); assert(s && s !== k, lang + ' ' + k); });
  });
  I.setLang('en');
  assert(/measurement only/i.test(I.t('health.df')));
  assert(/no 4K interface/i.test(I.t('health.dfNote')));
});
