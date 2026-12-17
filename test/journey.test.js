// Series Journey (lane F1): pure logic in js/core/journey.js (listed counts only, gaps only when trustworthy,
// next-episode fast action) and the detail-page / i18n wiring.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var J = require('../js/core/journey.js');
var I = require('../js/ui/i18n.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }
function ep(id, s, e, url) { return { id: id, season: s, episode: e, url: url === undefined ? 'u' : url }; }
function lib(w, p) { return { isWatched: function (id) { return !!(w || {})[id]; }, progressOf: function (id) { return (p || {})[id] || null; } }; }
var S = [{ season: 1, episodes: [ep('a1', 1, 1), ep('a2', 1, 2), ep('a3', 1, 3)] },
  { season: 2, episodes: [ep('b1', 2, 1), ep('b3', 2, 3)] }];

test('null without loaded episodes', function () {
  assert.strictEqual(J.build([], lib()), null);
  assert.strictEqual(J.build([{ season: 1, episodes: [] }], lib()), null);
  assert.strictEqual(J.build(null, lib()), null);
});
test('season states and totals count listed episodes only', function () {
  var j = J.build(S, lib({ a1: 1, a2: 1, a3: 1, b1: 1 }), null);
  assert.deepStrictEqual(j.seasons.map(function (r) { return r.state; }), ['done', 'part']);
  assert.strictEqual(j.total, 5); assert.strictEqual(j.watched, 4); assert.strictEqual(j.doneSeasons, 1);
  var n = J.build(S, lib(), null);
  assert.deepStrictEqual(n.seasons.map(function (r) { return r.state; }), ['new', 'new']);
  var p = J.build(S, lib({}, { b1: { pos: 5, dur: 100 } }), null);
  assert.strictEqual(p.seasons[1].state, 'part'); assert.strictEqual(p.seasons[1].watched, 0);
});
test('gaps: reported only for trustworthy numbers', function () {
  assert.deepStrictEqual(J.gapsOf(S[1].episodes), [2]);
  assert.deepStrictEqual(J.gapsOf([ep('x', 1, 1), ep('y', 1, 2)]), []);
  assert.strictEqual(J.gapsOf([ep('x', 1, 1), ep('y', 1, 1)]), null);
  assert.strictEqual(J.gapsOf([ep('x', 1, 0)]), null);
  assert.strictEqual(J.gapsOf([ep('x', 1, 1.5)]), null);
  assert.strictEqual(J.gapsOf([ep('x', 1, 99999)]), null);
});
test('next and current season follow the target; next action only while resuming', function () {
  var l = lib({}, { a3: { pos: 1, dur: 9 } });
  var tg = { episode: S[0].episodes[2], resume: true };
  var j = J.build(S, l, tg);
  assert.strictEqual(j.next.id, 'b1'); assert.strictEqual(j.currentIndex, 0);
  assert.strictEqual(J.nextAction(j, tg, l).id, 'b1');
  assert.strictEqual(J.nextAction(j, { episode: tg.episode, resume: false }, l), null);
  assert.strictEqual(J.nextAction(J.build(S, lib({ b1: 1 }), tg), tg, lib({ b1: 1 })), null, 'watched next is not offered');
  var last = { episode: S[1].episodes[1], resume: true };
  assert.strictEqual(J.build(S, l, last).next, null);
  var nourl = [{ season: 1, episodes: [ep('p', 1, 1), ep('q', 1, 2, '')] }];
  var t2 = { episode: nourl[0].episodes[0], resume: true };
  assert.strictEqual(J.nextAction(J.build(nourl, lib(), t2), t2, lib()), null);
});
test('EN / AR keys exist with the same variables', function () {
  var en = I.strings.en, ar = I.strings.ar;
  Object.keys(en).filter(function (k) { return /^journey\./.test(k); }).forEach(function (k) {
    if (/\.(one|two|few|many)$/.test(k)) return;
    assert.ok(ar[k], 'ar ' + k);
    assert.deepStrictEqual((en[k].match(/\{\w+\}/g) || []).sort(), (ar[k].match(/\{\w+\}/g) || []).sort(), k);
  });
});
test('detail page is wired to the journey, with no extra fetch', function () {
  var src = read('js/ui/screen-detail.js');
  assert.ok(/JR\.build/.test(src) && /JR\.nextAction/.test(src) && /refreshJourney\(\)/.test(src));
  assert.ok(read('index.html').indexOf('js/core/journey.js') > -1);
  assert.ok(!/ITV\.journey[^;]*(getJson|loadSeriesInfo)/.test(src));
});
