// Visual capability layer: tier detection from the engine signal, the manual
// override, ceilings that do not move in any mode, and the measurement sampler
// (key-to-painted-focus, held-arrow dropped frames, artwork decoded sizes),
// stored locally through the Health recorder.
var assert = require('assert');
var test = require('node:test');
var VC = require('../js/core/visualcap.js');
var LIB = require('../js/core/library.js'), S = require('../js/storage.js');
var H = require('../js/core/health.js');
var I = require('../js/ui/i18n.js');
var fs = require('fs'), path = require('path');
function read(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }

var UA_2024_LG = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 Chrome/120.0.6099.270 Safari/537.36';
var UA_OLD_LG = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 Chrome/38.0.2125.122 Safari/537.36';
var UA_OLD_SAMSUNG = 'Mozilla/5.0 (SMART-TV; Linux; Tizen 3.0) AppleWebKit/537.36 Chrome/47.0.2526.69 TV Safari/537.36';

test('detect: modern engines classify modern, the supported floor and unknown stay compat', function () {
  assert.deepStrictEqual(VC.detect(UA_2024_LG), { engine: 120, tier: 'modern' });
  assert.deepStrictEqual(VC.detect(UA_OLD_LG), { engine: 38, tier: 'compat' });
  assert.deepStrictEqual(VC.detect(UA_OLD_SAMSUNG), { engine: 47, tier: 'compat' });
  assert.deepStrictEqual(VC.detect(''), { engine: 0, tier: 'compat' }, 'no signal is the safe side');
  assert.deepStrictEqual(VC.detect(null), { engine: 0, tier: 'compat' });
  assert.strictEqual(VC.detect('Chrome/' + VC.MODERN_MIN_ENGINE).tier, 'modern');
  assert.strictEqual(VC.detect('Chrome/' + (VC.MODERN_MIN_ENGINE - 1)).tier, 'compat');
});

test('resolve: auto follows detection, a manual override wins, junk means auto', function () {
  assert.deepStrictEqual(VC.resolve({ ua: UA_2024_LG, override: 'auto' }),
    { engine: 120, detected: 'modern', override: 'auto', tier: 'modern' });
  assert.strictEqual(VC.resolve({ ua: UA_2024_LG, override: 'compat' }).tier, 'compat', 'forced down');
  assert.strictEqual(VC.resolve({ ua: UA_OLD_LG, override: 'modern' }).tier, 'modern', 'forced up');
  assert.strictEqual(VC.resolve({ ua: UA_OLD_LG, override: 'turbo' }).override, 'auto');
  assert.strictEqual(VC.resolve({}).tier, 'compat');
});

test('ceilings: nothing is raised in either tier, manual modern included', function () {
  ['modern', 'compat', 'junk', undefined].forEach(function (tier) {
    var c = VC.ceilings(tier);
    assert.strictEqual(c.backdrop, 'w1280', 'backdrop stays w1280 until device numbers say otherwise');
    assert.strictEqual(c.poster, 'w342');
    assert.strictEqual(c.wide, 'w780');
    assert.strictEqual(c.neighbourPrefetch, 0, 'no prefetch is switched on');
    assert.strictEqual(c.raised, false);
  });
  // The artwork call sites still ask for today's sizes.
  assert(/artUrl\(item\.backdrop, 'w1280'\)/.test(read('js/core/homeart.js')));
  assert(/'w780' : 'w342'/.test(read('js/ui/dom.js')));
});

// Fake clock + rAF queue: frames land only when the test paints them.
function rig(durationMs) {
  var now = 1000, rafQ = [], timers = [], seq = 0;
  var done = [];
  var sampler = new VC.Sampler({
    now: function () { return now; },
    raf: function (f) { rafQ.push(f); },
    setTimeout: function (f, ms) { var id = ++seq; timers.push({ id: id, at: now + ms, f: f }); return id; },
    clearTimeout: function (id) { timers = timers.filter(function (t) { return t.id !== id; }); },
    durationMs: durationMs || 30000,
    onDone: function (r) { done.push(r); }
  });
  return {
    sampler: sampler, done: done,
    now: function () { return now; },
    advance: function (ms) {
      now += ms;
      timers.filter(function (t) { return t.at <= now; }).forEach(function (t) {
        timers = timers.filter(function (x) { return x.id !== t.id; }); t.f();
      });
    },
    paint: function () { var q = rafQ; rafQ = []; q.forEach(function (f) { f(now); }); }
  };
}

test('sampler: key-to-painted-focus samples, held-arrow dropped frames, artwork sizes', function () {
  var r = rig();
  assert.strictEqual(r.sampler.start('manual'), true);
  assert.strictEqual(r.sampler.start('manual'), false, 'one window at a time');
  // Three arrow presses, each painted 16 / 33 / 50 ms after dispatch.
  [16, 33, 50].forEach(function (ms) {
    var t0 = r.now();
    r.sampler.noteArrow(); r.sampler.noteKey(t0);
    r.advance(ms); r.paint();
  });
  // Held arrow: frames every ~16 ms, then one 100 ms stall (about 5 dropped).
  for (var i = 0; i < 10; i++) { r.sampler.noteArrow(); r.advance(16); r.paint(); }
  r.sampler.noteArrow(); r.advance(100); r.paint();
  r.sampler.noteImage(1280, 720);
  r.sampler.noteImage(342, 513);
  r.sampler.noteImage(0, 0); r.sampler.noteImage('x', null);
  var out = r.sampler.stop();
  assert.strictEqual(out.trigger, 'manual');
  assert.strictEqual(out.keyN, 3);
  assert.strictEqual(out.keyMedian, 33);
  assert.strictEqual(out.keyMax, 50);
  assert.ok(out.frames >= 10, 'held-arrow frames counted: ' + out.frames);
  assert.ok(out.dropped >= 4, 'the 100 ms stall counts as dropped frames: ' + out.dropped);
  assert.ok(out.longestFrame >= 100);
  assert.strictEqual(out.images, 2, 'junk sizes are not counted');
  assert.strictEqual(out.maxImageW, 1280); assert.strictEqual(out.maxImageH, 720);
  assert.strictEqual(out.imagePixels, 1280 * 720 + 342 * 513);
  assert.strictEqual(out.raf, true);
  assert.deepStrictEqual(r.done, [out], 'onDone fires once with the result');
  assert.strictEqual(r.sampler.stop(), null, 'stopping twice is a no-op');
});

test('sampler: the duration timer ends the window; an idle first window is not enough', function () {
  var r = rig(5000);
  r.sampler.start('first');
  r.advance(5000);
  assert.strictEqual(r.done.length, 1, 'auto-stop at the duration');
  assert.strictEqual(VC.enough(r.done[0]), false, 'no browsing, no stored verdict');
  assert.strictEqual(VC.enough({ keyN: 3, images: 0 }), true);
  assert.strictEqual(VC.enough({ keyN: 0, images: 5 }), true);
  assert.strictEqual(VC.enough(null), false);
  // Notes outside a window are ignored, never throw.
  r.sampler.noteArrow(); r.sampler.noteKey(0); r.sampler.noteImage(100, 100);
});

test('preference: auto by default, per profile, only the offered values import', function () {
  var store = S.makeStore(S.memoryLs());
  var lib = new LIB.Library(store, 'default');
  assert.strictEqual(lib.pref('visualMode'), 'auto');
  lib.setPref('visualMode', 'modern');
  assert.strictEqual(new LIB.Library(store, 'default').pref('visualMode'), 'modern');
  assert.strictEqual(new LIB.Library(store, 'kids').pref('visualMode'), 'auto', 'another profile is unaffected');
  assert.strictEqual(LIB.prefOk('visualMode', 'compat'), true);
  assert.strictEqual(LIB.prefOk('visualMode', 'turbo'), false);
  assert.strictEqual(LIB.prefOk('visualMode', true), false);
});

test('health storage: the measurement persists bounded, sanitized, and reaches the report', function () {
  var store = S.makeStore(S.memoryLs());
  var h = new H.Health(store, { writeDelayMs: 0, now: function () { return 1700000000000; } });
  h.visualResult({ trigger: 'manual', tier: 'modern', detected: 'modern', override: 'auto', engine: 120,
    durationMs: 30000, keyN: 42, keyMedian: 18, keyP95: 41, keyMax: 90, frames: 300, dropped: 7,
    longestFrame: 83, images: 64, imagePixels: 12345678, maxImageW: 1280, maxImageH: 720, raf: true,
    url: 'http://prov.example/secret.jpg' });
  var s = h.summary();
  assert.strictEqual(s.visual.tier, 'modern');
  assert.strictEqual(s.visual.keyMedian, 18);
  assert.strictEqual(s.visual.url, undefined, 'unknown fields never persist');
  var again = new H.Health(store, { writeDelayMs: 0 }).summary();
  assert.deepStrictEqual(again.visual, s.visual, 'read back the same');
  var report = h.report({ visual: { tier: 'modern', detected: 'modern', override: 'auto', engine: 120 } });
  assert.strictEqual(report.visual.current.tier, 'modern');
  assert.strictEqual(report.visual.current.ceilingsRaised, false);
  assert.strictEqual(report.visual.lastMeasurement.dropped, 7);
  assert.strictEqual(JSON.stringify(report).indexOf('prov.example'), -1);
  // Malformed stored visual data is rebuilt, not trusted.
  var bad = H.cleanVisual({ tier: 'turbo', engine: 'x', keyMedian: -5, images: 1e12, at: 'yesterday' });
  assert.strictEqual(bad.tier, 'compat'); assert.strictEqual(bad.engine, 0);
  assert.strictEqual(bad.keyMedian, 0); assert.ok(bad.images <= 100000);
  assert.strictEqual(H.cleanVisual('nope'), null);
  h.clear();
  assert.strictEqual(h.summary().visual, null, 'clearing diagnostics clears the measurement');
});

test('strings and wiring: en + ar, Settings row, Health rows, first-session start', function () {
  var keys = ['set.visualMode', 'set.visualModeNote', 'visual.auto', 'visual.modern', 'visual.compat',
    'health.visualTier', 'health.visualNone', 'health.visualMeasure', 'health.visualMeasureNote',
    'health.visualStarted', 'health.visualDone', 'health.visualKey', 'health.visualKeyVal',
    'health.visualFrames', 'health.visualFramesVal', 'health.visualImages', 'health.visualImagesVal',
    'health.visualImagesNote'];
  ['en', 'ar'].forEach(function (lang) {
    I.setLang(lang);
    keys.forEach(function (k) { assert.notStrictEqual(I.t(k), k, lang + ' ' + k); });
  });
  I.setLang('en');
  assert(/Artwork sizes stay exactly as they are/.test(I.t('set.visualModeNote')), 'the note says no ceiling moves');
  assert(/poster halo/.test(I.t('set.visualModeNote')), 'the note names the one modern-gated effect');
  assert(/not download sizes/.test(I.t('health.visualImagesNote')), 'image sizes are honestly labelled');
  var app = read('js/app.js'), set = read('js/ui/screen-settings.js'), health = read('js/ui/screen-health.js');
  assert(/measureVisual\('first'\)/.test(app), 'first session measures');
  assert(/visualKey\(k, t0\)/.test(app), 'arrow keys are timed around dispatch');
  assert(/t\('set\.visualMode'\)/.test(set), 'Settings > Display can force the tier');
  assert(set.indexOf("t('set.homeAmbientBg')") < set.indexOf("t('set.visualMode')"), 'appended last in Display');
  assert(/health\.visualMeasure/.test(health), 'Health can measure on demand');
  assert(/<script src="js\/core\/visualcap\.js"><\/script>/.test(read('index.html')));
});
