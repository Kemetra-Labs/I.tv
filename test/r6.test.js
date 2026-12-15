// Round 6: featured spotlight selection, hero meta line, idle rotation timing, theme preference.
var assert = require('assert');
var test = require('node:test');
var F = require('../js/core/featured.js');
var LIB = require('../js/core/library.js'), S = require('../js/storage.js');
var T = require('../js/core/titles.js');

function m(id, extra) { var o = { id: id, kind: 'movie', title: id }; for (var k in extra || {}) o[k] = extra[k]; return o; }

test('pick: kinds, order, art first, duplicates, limits and the filter', function () {
  var live = { id: 'l1', kind: 'live', title: 'Ch', logo: 'x' };
  var a = m('a', { logo: 'p' }), b = m('b'), c = m('c', { backdrop: 'bd' }), gone = m('gone', { unavailable: true, logo: 'p' });
  var v1 = m('v1', { _g: 'g1', logo: 'p' }), v2 = m('v2', { _g: 'g1', logo: 'p' });
  var ser = { id: 's1', kind: 'series', title: 'S', logo: 'p' }, ep = { id: 'e1', kind: 'episode', seriesId: 's1', title: 'E1', logo: 'p' };
  var blocked = m('blocked', { logo: 'p' });
  var got = F.pick([
    { why: 'continue', items: [live, ep, gone, b] },
    { why: 'upNext', items: [ser, v1] },
    { why: 'suggest', items: [v2, a, blocked, c] }
  ], { max: 5, ok: function (it) { return it !== blocked; } });
  // live, unavailable, blocked, the second version of g1 and the series of an episode already picked are left out;
  // titles with art come before b (no art) whatever their list.
  assert.deepStrictEqual(got.map(function (x) { return x.item.id; }), ['e1', 'v1', 'a', 'c', 'b']);
  assert.strictEqual(got[0].why, 'continue');
  assert.strictEqual(F.pick([{ items: [a, c, b] }], { max: 2 }).length, 2);
  assert.deepStrictEqual(F.pick([], {}), []);
  assert.deepStrictEqual(F.pick(null), []);
  assert.deepStrictEqual(F.pick([{ items: [null, undefined, live] }]), []);
});

test('pick stops early once enough titles with art are found', function () {
  var calls = 0, list = [];
  for (var i = 0; i < 1000; i++) list.push(m('m' + i, { logo: 'p' }));
  F.pick([{ items: list }], { max: 5, ok: function () { calls++; return true; } });
  assert.strictEqual(calls, 5);
});

test('metaParts: year, genre (two at most), rating, quality; only what exists', function () {
  assert.deepStrictEqual(F.metaParts(m('x', { year: 2019, genre: 'Drama, Crime, Thriller', rating: 7.46, _q: 4 }), T.qualityLabel),
    ['2019', 'Drama, Crime', '★ 7.5', '4K']);
  assert.deepStrictEqual(F.metaParts(m('x', { _y: 1999 }), T.qualityLabel), ['1999']);
  assert.deepStrictEqual(F.metaParts(m('x', { rating: 0, _q: 9 }), T.qualityLabel), []);
  assert.deepStrictEqual(F.metaParts(m('x', { rating: 55 }), T.qualityLabel), []); // not a 0-10 rating
  assert.deepStrictEqual(F.metaParts(null), []);
});

test('Rotator: fires only after a quiet period, restarts on keys, never when stopped', function () {
  var now = 0, timers = [], ticks = 0, allowed = true;
  var fake = { set: function (f, ms) { timers.push({ f: f, at: now + ms }); return timers.length - 1; }, clear: function (id) { if (timers[id]) timers[id].f = null; } };
  function advance(ms) {
    var end = now + ms;
    for (;;) {
      var next = null;
      timers.forEach(function (t) { if (t.f && t.at <= end && (!next || t.at < next.at)) next = t; });
      if (!next) break;
      now = next.at; var f = next.f; next.f = null; f();
    }
    now = end;
  }
  var r = new F.Rotator({ every: 8000, timers: fake, onTick: function () { ticks++; }, canRun: function () { return allowed; } });
  advance(20000); assert.strictEqual(ticks, 0); // not started
  r.start(); advance(7999); assert.strictEqual(ticks, 0);
  advance(1); assert.strictEqual(ticks, 1);
  advance(5000); r.poke(); advance(5000); assert.strictEqual(ticks, 1); // a key restarts the wait
  advance(3000); assert.strictEqual(ticks, 2);
  allowed = false; advance(16000); assert.strictEqual(ticks, 2); // e.g. a dialog is open: skipped, keeps waiting
  allowed = true; advance(8000); assert.strictEqual(ticks, 3);
  r.stop(); advance(60000); assert.strictEqual(ticks, 3);
  r.poke(); advance(60000); assert.strictEqual(ticks, 3); // poke does not restart a stopped rotator
});

test('theme preference: default, offered values only, old data keeps working', function () {
  var store = S.makeStore(S.memoryLs()), lib = new LIB.Library(store, 'default');
  assert.strictEqual(lib.theme(), 'oled');
  assert.deepStrictEqual(LIB.THEMES, ['oled', 'midnight', 'contrast']);
  lib.setPref('theme', 'midnight'); assert.strictEqual(lib.theme(), 'midnight');
  lib.setPref('theme', 'neon'); assert.strictEqual(lib.theme(), 'oled');
  lib.setPref('theme', 'contrast'); lib.flush();
  assert.strictEqual(new LIB.Library(store, 'default').theme(), 'contrast');
  // Prefs saved before round 6 (no theme key) read as the default.
  var old = S.makeStore(S.memoryLs());
  old.set('p.default.prefs', { lang: 'ar', textSize: 'large' });
  var l2 = new LIB.Library(old, 'default');
  assert.strictEqual(l2.theme(), 'oled');
  assert.strictEqual(l2.pref('textSize'), 'large');
});
