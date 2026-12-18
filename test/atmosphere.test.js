// Adaptive atmosphere (lane F2, js/core/atmosphere.js): the colour math, the WCAG bound on the
// tint, tier / High contrast / cinema / live-background gating, Reduce motion (nothing animates,
// so it changes nothing), the deterministic fallback for unreadable (cross-origin) artwork, and
// source guards that the wiring loads nothing and only reads the picture the hero decoded.
var assert = require('assert');
var test = require('node:test');
var A = require('../js/core/atmosphere.js');
var fs = require('fs'), path = require('path');
function read(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }

var ON = { tier: 'modern', ambient: true, highContrast: false, cinema: false, liveBg: false };
function st(patch) { var o = {}, k; for (k in ON) o[k] = ON[k]; for (k in patch) o[k] = patch[k]; return o; }
function px(rgbList) {
  var out = [];
  rgbList.forEach(function (c) { out.push(c[0], c[1], c[2], c.length > 3 ? c[3] : 255); });
  return out;
}

test('contrast(): WCAG 2 ratios', function () {
  assert.strictEqual(Math.round(A.contrast('#fff', '#000') * 100) / 100, 21);
  assert.strictEqual(Math.round(A.contrast('#000', '#000') * 100) / 100, 1);
  assert(Math.abs(A.contrast('#777777', '#ffffff') - 4.48) < 0.01);
  assert.strictEqual(A.contrast('#eef1f6', '#000'), A.contrast('#000', '#eef1f6'), 'symmetric');
});

test('tintOf(): keeps the hue, never brighter than the source, always under the bound', function () {
  var samples = [[255, 255, 255], [255, 0, 0], [0, 255, 0], [0, 0, 255], [200, 150, 30], [12, 40, 90], [128, 128, 128], [255, 61, 110]];
  samples.forEach(function (c) {
    var t = A.parse(A.tintOf(c));
    assert(A.lum(A.tintOf(c)) <= A.TINT_MAX_LUM + 1e-9, c + ' -> ' + A.tintOf(c) + ' too bright');
    for (var i = 0; i < 3; i++) assert(t[i] <= c[i], 'channel ' + i + ' never grows');
    // Hue kept: the strongest channel of the source is still the strongest of the tint.
    var src = c.indexOf(Math.max.apply(null, c)), got = t.indexOf(Math.max.apply(null, t));
    if (c[0] !== c[1] || c[1] !== c[2]) assert.strictEqual(got, src, 'dominant channel kept for ' + c);
  });
  assert.strictEqual(A.tintOf([10, 12, 20]), '#0a0c14', 'an already dark colour is used as is');
  assert.strictEqual(A.tintOf([0, 0, 0]), '#000000');
  assert.strictEqual(A.tintOf(null), '#000000');
});

test('tintOf(): fractional input (a sampled mean) never rounds up past the bound', function () {
  // Rounding these channels used to give #022631, luminance 0.0162 > 0.016.
  var t = A.tintOf([1.7, 37.75, 48.6]);
  assert(A.lum(t) <= A.TINT_MAX_LUM, t + ' ' + A.lum(t));
  assert(A.lum('#022631') > A.TINT_MAX_LUM, 'the example really was over');
  // A sweep of fractional colours just around the bound, and a random one.
  var seed = 7;
  function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
  for (var i = 0; i < 20000; i++) {
    var c = i < 10000 ? [rnd() * 8, 20 + rnd() * 25, 30 + rnd() * 30] : [rnd() * 255, rnd() * 255, rnd() * 255];
    var x = A.tintOf(c), p = A.parse(x);
    assert(A.lum(x) <= A.TINT_MAX_LUM, c + ' -> ' + x);
    for (var k = 0; k < 3; k++) assert(p[k] <= c[k], 'never brighter than the source: ' + c + ' -> ' + x);
  }
  assert.strictEqual(A.tintOf([10.9, 12.2, 20.99]), '#0a0c14', 'dark fractional colour: channels rounded down');
  assert.strictEqual(A.tintOf([-3, 'x', 400]), A.tintOf([0, 0, 255]), 'out-of-range input clamped');
});

test('every palette text colour keeps >= 4.5:1 on any tint (art-derived and fallback)', function () {
  var tints = A.FALLBACK.slice();
  for (var r = 0; r <= 255; r += 51) for (var g = 0; g <= 255; g += 51) for (var b = 0; b <= 255; b += 51) tints.push(A.tintOf([r, g, b]));
  A.TEXT.forEach(function (text) {
    tints.forEach(function (tint) {
      var c = A.contrast(text, tint);
      assert(c >= 4.5, text + ' on ' + tint + ' is ' + c.toFixed(2) + ':1');
    });
  });
  // The palette list is the real one (css/app.css declares each colour).
  var css = read('css/app.css');
  A.TEXT.forEach(function (c) { assert(css.indexOf(c) >= 0, c + ' is a palette colour'); });
});

test('sample(): mean colour and luminance; transparent pixels ignored', function () {
  var s = A.sample(px([[255, 255, 255], [0, 0, 0]]), 2, 1);
  assert.deepStrictEqual(s.rgb, [127.5, 127.5, 127.5]);
  assert(Math.abs(s.lum - 0.5) < 1e-9, 'mean of per-pixel luminance, not luminance of the mean');
  var t = A.sample(px([[255, 0, 0], [0, 0, 255, 0]]), 2, 1);
  assert.deepStrictEqual(t.rgb, [255, 0, 0]);
  assert.strictEqual(t.n, 1);
  assert.strictEqual(A.sample(px([[1, 2, 3, 0]]), 1, 1), null, 'nothing opaque');
  assert.strictEqual(A.sample(null, 16, 9), null);
  assert.strictEqual(A.sample([], 0, 0), null);
});

test('decide(): art when readable, bright flag, deterministic fallback otherwise', function () {
  var white = A.sample(px([[250, 250, 250], [240, 240, 235]]), 2, 1);
  var dusk = A.sample(px([[60, 30, 90], [40, 20, 70]]), 2, 1);
  var d = A.decide(ON, white, 'http://x/a.jpg');
  assert.strictEqual(d.source, 'art');
  assert.strictEqual(d.bright, true, 'a white picture is shown dimmer');
  var e = A.decide(ON, dusk, 'http://x/b.jpg');
  assert.strictEqual(e.bright, false);
  var dp = A.parse(e.tint);
  assert(dp[2] > dp[1], 'a violet picture gives a violet tint');
  var f1 = A.decide(ON, null, 'https://image.tmdb.org/t/p/w1280/abc.jpg');
  var f2 = A.decide(ON, null, 'https://image.tmdb.org/t/p/w1280/abc.jpg');
  assert.strictEqual(f1.source, 'fallback');
  assert.strictEqual(f1.bright, false, 'unknown brightness: the existing scrims stay as they are');
  assert.strictEqual(f1.tint, f2.tint, 'same picture, same fallback tint');
  assert(A.FALLBACK.indexOf(f1.tint) >= 0, 'from the fixed palette-derived set');
  var seen = {};
  for (var i = 0; i < 40; i++) seen[A.fallbackTint('http://x/p' + i + '.jpg')] = 1;
  assert(Object.keys(seen).length > 1, 'different pictures spread over the set');
  assert.strictEqual(A.decide(ON, white, ''), null, 'no picture (brand backdrop): nothing');
});

test('gates: modern tier with the artwork background, never High contrast / cinema / live', function () {
  var s = A.sample(px([[200, 100, 50]]), 1, 1);
  assert(A.decide(ON, s, 'u'));
  assert.strictEqual(A.decide(st({ tier: 'compat' }), s, 'u'), null, 'compatibility tier unchanged');
  assert.strictEqual(A.decide(st({ tier: undefined }), s, 'u'), null, 'unknown tier is the safe side');
  assert.strictEqual(A.decide(st({ ambient: false }), s, 'u'), null, 'Settings > Display turns it off');
  assert.strictEqual(A.decide(st({ highContrast: true }), s, 'u'), null);
  assert.strictEqual(A.decide(st({ cinema: true }), s, 'u'), null);
  assert.strictEqual(A.decide(st({ liveBg: true }), s, 'u'), null, 'the live video stays visible');
  assert.strictEqual(A.enabled(null), false);
  // Reduce motion: nothing here animates (an inline colour and a class), so it stays on;
  // the CSS opacity change rides the existing transition that Reduce motion removes.
  assert(A.decide(st({ reducedMotion: true }), s, 'u'));
});

test('originOf(): per-origin taint memory key', function () {
  assert.strictEqual(A.originOf('https://image.tmdb.org/t/p/w1280/a.jpg'), 'https://image.tmdb.org');
  assert.strictEqual(A.originOf('HTTP://Host:8080/x?y'), 'http://host:8080');
  assert.strictEqual(A.originOf('data:image/png;base64,xx'), '');
  assert.strictEqual(A.originOf('fx/a.png'), '');
});

/* ---------------- source guards ---------------- */
test('module: no DOM, no fetch, no image, ES5', function () {
  var core = read('js/core/atmosphere.js');
  assert(!/document\.|new Image|XMLHttpRequest|fetch\(|createElement/.test(core), 'pure logic');
  var index = read('index.html');
  assert(index.indexOf('js/core/atmosphere.js') > index.indexOf('js/core/homeart.js'));
  assert(index.indexOf('js/core/atmosphere.js') < index.indexOf('js/ui/screens-browse.js'));
});

test('wiring: reads only the decoded hero picture, gated before any canvas, cleared on guards', function () {
  var scr = read('js/ui/screens-browse.js');
  var hero = scr.slice(scr.indexOf('function Hero('), scr.indexOf('Hero.prototype.show ='));
  assert.strictEqual((hero.match(/D\.loadImage\(/g) || []).length, 1, 'still exactly one load: the hero picture');
  assert(!/new Image|crossOrigin|XMLHttpRequest|fetch\(/.test(hero), 'no second download, no CORS request');
  assert(/self\._atmImg = ok && cur && self\.atmState && ITV\.atmosphere\.enabled\(self\.atmState\(\)\) \? img : null/.test(hero),
    'the decoded image is kept only for a current load with the gate open (never on the compatibility tier)');
  assert(/var art = self\.art, cur = gen === art\.gen && !art\.suspended/.test(hero), "homeart's generation / suspend check first");
  assert(/if \(!st \|\| !url \|\| !A\.enabled\(st\)\) return this\._atmSet\(null, ''\)/.test(hero),
    'the gate is checked before the canvas is touched');
  assert(/setTimeout\(function \(\) \{[\s\S]*?if \(gen !== self\.swapGen \|\| self\.art\.current !== url\) return;[\s\S]*?atmRead\(img, url\)[\s\S]*?\}, ITV\.homeart\.FADE_MS \+ 80\)/.test(hero),
    'the canvas read runs after the crossfade, only for the swap still shown');
  assert(/atmCanvas = null;\s*if \(e && e\.name === 'SecurityError' && origin\) atmTainted\[origin\] = 1/.test(hero),
    'a failed canvas is dropped; only a real taint on a real origin is remembered');
  assert(/if \(d \|\| this\._atm \|\| this\.el\.style\.backgroundColor\) this\._atmApply\(d\)/.test(hero),
    'nothing applied, nothing touched');
  assert(/if \(this\.el\.style\.backgroundColor !== bg\)/.test(hero) && /if \(c !== was\) this\.el\.className = c/.test(hero),
    'unchanged updates write nothing');
  // Behaviour: test/atmosphere-hero.test.js drives this code on a stub DOM.
  assert(/if \(this\.atmState\) this\.syncAtmosphere\(\)/.test(hero), 'live background clears / restores it');
  assert(/if \(opts\.ambient\) hero\.atmState = atmStateFor\(app, el\)/.test(scr), 'Home hero...');
  assert(/function atmStateFor\(app, el, surfaceOn\) \{\s*var guards = haloState\(app, el\)/.test(scr), '...with the halo guards');
  assert(/g\.ambient = surfaceOn \? !!surfaceOn\(\) : \/\\bambient-on\\b\/\.test\(el\.className\)/.test(scr),
    'Home follows its ambient-on class; other surfaces pass their own artwork check');
  // Beyond Home: one shared surface helper, used by the detail page and the
  // Movies / Series browse background, reading only the decoded picture.
  assert(/function surfaceAtmosphere\(el, stateFn\)/.test(scr) && /ITV\.surfaceAtmosphere = surfaceAtmosphere/.test(scr));
  var detail = read('js/ui/screen-detail.js');
  assert(/ITV\.surfaceAtmosphere\(el, ITV\.atmStateFor\(app, el/.test(detail), 'detail surface wired');
  assert(/bgAtm\.commit\(url, img/.test(detail) && /bgAtm\.sync\(bgArt\.current\)/.test(detail),
    'detail commits on the backdrop swap and re-syncs when cinema toggles');
  assert(!/new Image|crossOrigin|XMLHttpRequest|fetch\(/.test(detail), 'detail: no second download, no CORS');
  assert(/var bgAtm = surfaceAtmosphere\(el, bgState\)/.test(scr), 'browse surface wired');
  assert(/bgAtm\.commit\(url, img/.test(scr), 'browse commits on its background swap');
});

test('CSS: bright dimming and tint guards for live video and High contrast; no filter or animation', function () {
  var css = read('css/app.css');
  var i = css.indexOf('/* Adaptive atmosphere'), block = css.slice(i, css.indexOf('/* ----------', i));
  assert(i > 0, 'documented block');
  assert(/body:not\(\.theme-contrast\) \.scr-home\.ambient-on:not\(\.live-bg\) \.hero\.atm-bright \.hero-bg \{ opacity: \.38; \}/.test(block));
  assert(/\.scr-home\.live-bg \.hero, \.theme-contrast \.scr-home \.hero \{ background-color: transparent !important; \}/.test(block));
  assert(/\.scr-detail\.atm-bright:not\(\.cinema\) \.detail-bg/.test(block), 'bright detail backdrop dims');
  assert(/\.scr-browse\.atm-bright \.browse-bg/.test(block), 'bright browse backdrop dims');
  assert(/\.theme-contrast \.scr-detail, \.theme-contrast \.scr-browse, \.scr-detail\.cinema \{ background-color: transparent !important; \}/.test(block),
    'High contrast and cinema keep no tint');
  var rules = block.replace(/\/\*[\s\S]*?\*\//g, '');
  assert(!/filter|blur|animation|transition|transform/.test(rules), 'no filter, blur, new animation or transform');
  assert(/Ambient tint \(lane F2/.test(css.slice(0, 6000)), 'the visual freeze header records the exception');
});
