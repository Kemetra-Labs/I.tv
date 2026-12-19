// Favorites artwork (js/core/favart.js, lane F7): selection, rotation,
// fallback and gates, plus source guards on the wiring (js/app.js,
// js/ui/dom.js, css/app.css, index.html).
var test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
var F = require('../js/core/favart.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }
function favs(n) {
  var out = [];
  for (var i = 0; i < n; i++) out.push({ art: 'a' + i + '.jpg', title: 'Film ' + i });
  return out;
}
function arts(list) { return list.map(function (e) { return e.art; }); }

test('clean: real art and title only, de-duplicated, capped', function () {
  var dirty = [null, {}, { art: 'x.jpg' }, { title: 'No art' }, { art: 7, title: 'Junk' },
    { art: 'a.jpg', title: '  One  ' }, { art: 'a.jpg', title: 'Same art again' },
    { art: 'b.jpg', title: 'Two', sub: ' S1 E2 ' }];
  assert.deepStrictEqual(F.clean(dirty), [
    { art: 'a.jpg', title: 'One', sub: '' },
    { art: 'b.jpg', title: 'Two', sub: 'S1 E2' }
  ]);
  assert.strictEqual(F.clean(favs(20), 3).length, 3, 'the cap holds');
  assert.deepStrictEqual(F.clean(null), []);
  assert.deepStrictEqual(F.clean('junk'), []);
});

test('collage: up to six tiles, seed rotates the wall, too few is no collage', function () {
  assert.deepStrictEqual(arts(F.collage(favs(8), 0)),
    ['a0.jpg', 'a1.jpg', 'a2.jpg', 'a3.jpg', 'a4.jpg', 'a5.jpg']);
  assert.deepStrictEqual(arts(F.collage(favs(8), 7)),
    ['a7.jpg', 'a0.jpg', 'a1.jpg', 'a2.jpg', 'a3.jpg', 'a4.jpg'], 'the seed wraps');
  assert.strictEqual(F.collage(favs(3), -1)[0].art, 'a2.jpg', 'a negative seed still lands inside');
  assert.strictEqual(F.collage(favs(2), 0).length, F.MIN_COLLAGE);
  assert.deepStrictEqual(F.collage(favs(1), 0), [], 'one favorite is not a collage');
  assert.deepStrictEqual(F.collage([], 0), [], 'no favorites: the plain stage');
});

test('frames: current title first, favorites after, never the same art twice', function () {
  var cur = { art: 'now.jpg', title: 'Now Showing', sub: 'Next: S1 E2' };
  var list = F.frames(cur, [{ art: 'now.jpg', title: 'Now Showing' }].concat(favs(3)));
  assert.deepStrictEqual(arts(list), ['now.jpg', 'a0.jpg', 'a1.jpg', 'a2.jpg']);
  assert.strictEqual(list[0].sub, 'Next: S1 E2', 'the current sub-line rides its frame');
  assert.strictEqual(F.frames(cur, favs(30)).length, F.MAX_ROTATE, 'rotation is bounded');
  assert.deepStrictEqual(F.frames(null, favs(2)).length, 2, 'favorites alone still rotate');
  assert.deepStrictEqual(F.frames(null, []), []);
});

test('rotation: one frame never rotates; steps wrap both ways', function () {
  var one = F.frames({ art: 'now.jpg', title: 'Now' }, []);
  assert.strictEqual(F.canRotate(one), false, 'fallback: the pre-F7 Ambient frame');
  assert.strictEqual(F.canRotate(F.frames({ art: 'n.jpg', title: 'N' }, favs(1))), true);
  assert.strictEqual(F.canRotate([]), false);
  var list = F.frames({ art: 'n.jpg', title: 'N' }, favs(2));
  assert.strictEqual(F.frameAt(list, 0).art, 'n.jpg');
  assert.strictEqual(F.frameAt(list, 3).art, 'n.jpg', 'wraps forward');
  assert.strictEqual(F.frameAt(list, -1).art, 'a1.jpg', 'wraps backward');
  assert.strictEqual(F.frameAt([], 0), null);
  assert.strictEqual(F.ROTATE_MS, 30000);
});

test('gates: collage and shine close on tier, contrast, picker, motion, cinema', function () {
  var ok = { tier: 'modern', highContrast: false, picking: false, privateSession: false };
  assert.strictEqual(F.collageAllowed(ok), true);
  [['tier', 'compat'], ['highContrast', true], ['picking', true], ['privateSession', true]]
    .forEach(function (kv) {
      var s = { tier: 'modern' }; s[kv[0]] = kv[1];
      assert.strictEqual(F.collageAllowed(s), false, kv[0]);
    });
  var shine = { tier: 'modern', reducedMotion: false, highContrast: false, cinema: false };
  assert.strictEqual(F.shineAllowed(shine), true);
  [['tier', 'compat'], ['reducedMotion', true], ['highContrast', true], ['cinema', true]]
    .forEach(function (kv) {
      var s = { tier: 'modern' }; s[kv[0]] = kv[1];
      assert.strictEqual(F.shineAllowed(s), false, kv[0]);
    });
  assert.strictEqual(F.collageAllowed(null), false);
  assert.strictEqual(F.shineAllowed(null), false);
});

test('module: no DOM, no fetch; loaded after ambient, before the screens', function () {
  var core = read('js/core/favart.js');
  assert(!/document\.|new Image|XMLHttpRequest|fetch\(|createElement/.test(core), 'pure logic');
  var index = read('index.html');
  assert(index.indexOf('js/core/favart.js') > index.indexOf('js/core/ambient.js'));
  assert(index.indexOf('js/core/favart.js') < index.indexOf('js/ui/screens-browse.js'));
});

test('wiring: Ambient rotates favorites; the collage never delays the intro', function () {
  var app = read('js/app.js');
  assert(/ITV\.favart\.frames\(/.test(app), 'Ambient frames come from the pure module');
  assert(/ITV\.favart\.collage\(/.test(app), 'collage tiles come from the pure module');
  assert(/ITV\.favart\.collageAllowed\(/.test(app), 'the collage gate is asked, not assumed');
  assert(/favoriteIds\(\)/.test(app) && /isBlocked\(/.test(app),
    'favorites resolve through the viewer gate (hidden / adult / Kids)');
  assert(/loadImage\(/.test(app), 'collage art loads through the one image queue');
  var ready = app.slice(app.indexOf('function introReady'));
  assert(ready.indexOf('introCollage') < ready.indexOf('intro.ready'),
    'the collage is offered before ready, and ready is never held for it');
});

test('shine: blur-up and skeleton pulse are modern-only CSS with motion guards', function () {
  var css = read('css/app.css');
  assert(/\.visual-modern \.art-img \{[^}]*opacity: 0/.test(css), 'posters start soft');
  assert(/\.visual-modern \.art-on \.art-img \{[^}]*opacity: 1/.test(css), 'and land sharp');
  assert(/filter: blur\(/.test(css), 'the blur is real, and small');
  assert(/\.visual-modern[^{]*\.skel-card[^{]*\{[^}]*animation:/.test(css), 'skeletons pulse');
  assert(/\.reduce-motion[^{]*\.art-img/.test(css) || /\.reduce-motion \*/.test(css),
    'Reduce motion stills the transition');
  var dom = read('js/ui/dom.js');
  assert(/art-loading/.test(dom) && /art-on/.test(dom), 'dom marks loading and landed art');
});
