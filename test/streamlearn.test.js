var assert = require('assert'), test = require('node:test');
var SL = require('../js/core/streamlearn.js');
var DAY = 86400000, T0 = 1700000000000;
function rec(st, url, type, n, now) { for (var i = 0; i < n; i++) SL.record(st, url, type, now); }

test('keys are hashes, never URLs', function () {
  var st = SL.empty(), url = 'http://user:secret@host.example/live/u/p/1.ts';
  SL.record(st, url, 'ok', T0);
  var json = JSON.stringify(st);
  assert.ok(!/secret|host\.example|http/.test(json), 'no URL material is stored');
  assert.ok(/^[0-9a-f]{8}$/.test(SL.key(url)));
  assert.strictEqual(SL.key(url), SL.key(url));
  assert.notStrictEqual(SL.key(url), SL.key(url + '2'));
});

test('cold start and sparse history keep the given order', function () {
  var st = SL.empty(), urls = ['a', 'b', 'c'];
  assert.deepStrictEqual(SL.rank(st, urls, T0).order, [0, 1, 2]);
  rec(st, 'c', 'ok', 2, T0); // two samples: below the minimum
  var r = SL.rank(st, urls, T0);
  assert.deepStrictEqual(r.order, [0, 1, 2]);
  assert.strictEqual(r.moved, false);
  assert.strictEqual(SL.score(st, 'c', T0), null);
});

test('a reliable backup moves up, a failing one moves down; the chosen source stays first', function () {
  var st = SL.empty(), urls = ['chosen', 'bad', 'unknown', 'good'];
  rec(st, 'good', 'ok', 8, T0); rec(st, 'bad', 'bad', 6, T0); rec(st, 'chosen', 'bad', 9, T0);
  var r = SL.rank(st, urls, T0);
  assert.deepStrictEqual(r.urls, ['chosen', 'good', 'unknown', 'bad']);
  assert.strictEqual(r.moved, true);
});

test('ties keep the original order (deterministic)', function () {
  var st = SL.empty();
  rec(st, 'b', 'ok', 6, T0); rec(st, 'c', 'ok', 6, T0);
  assert.deepStrictEqual(SL.rank(st, ['a', 'b', 'c'], T0).order, [0, 1, 2]);
  assert.deepStrictEqual(SL.rank(st, ['a', 'c', 'b'], T0).order, [0, 1, 2]);
});

test('recency decay: old evidence fades back to unknown', function () {
  var st = SL.empty();
  rec(st, 'x', 'bad', 6, T0);
  assert.ok(SL.score(st, 'x', T0) < 0.4);
  assert.strictEqual(SL.score(st, 'x', T0 + 120 * DAY), null);
  assert.deepStrictEqual(SL.rank(st, ['a', 'x', 'y'], T0 + 120 * DAY).order, [0, 1, 2]);
});

test('stalls count less than failures', function () {
  var st = SL.empty();
  rec(st, 's', 'ok', 4, T0); rec(st, 's', 'stall', 4, T0);
  rec(st, 'f', 'ok', 4, T0); rec(st, 'f', 'bad', 4, T0);
  assert.ok(SL.score(st, 's', T0) > SL.score(st, 'f', T0));
});

test('bounded and corrupt data is cleaned', function () {
  var st = SL.empty(), i;
  for (i = 0; i < SL.MAX + 50; i++) SL.record(st, 'u' + i, 'ok', T0 + i);
  assert.strictEqual(Object.keys(st.s).length, SL.MAX);
  assert.ok(!(SL.key('u0') in st.s), 'the stalest leaves first');
  var c = SL.clean({ v: 1, s: { zz: { ok: 1 }, '0000abcd': { ok: 'x', bad: -4, stall: NaN }, '0000abce': { ok: 5, bad: 1e9, t: 5 }, __proto__: { ok: 1 } } });
  assert.deepStrictEqual(Object.keys(c.s), ['0000abce']);
  assert.strictEqual(c.s['0000abce'].bad, 1000);
  [null, 7, 'x', [], { s: 3 }].forEach(function (bad) { assert.deepStrictEqual(SL.clean(bad), SL.empty()); });
  assert.strictEqual(SL.record(st, '', 'ok', T0), false);
  assert.strictEqual(SL.record(st, 'u', 'cancel', T0), false);
});

test('prototype pollution keys are not special', function () {
  var st = SL.empty();
  SL.record(st, '__proto__', 'ok', T0); SL.record(st, 'constructor', 'bad', T0);
  assert.strictEqual({}.ok, undefined);
  assert.ok(SL.reason(st, '__proto__', T0));
});

test('learning overhead is small', function () {
  var st = SL.empty(), t = Date.now(), urls = [], i;
  for (i = 0; i < 30; i++) urls.push('http://p/' + i);
  for (i = 0; i < 5000; i++) SL.record(st, urls[i % 30], i % 7 ? 'ok' : 'bad', T0 + i);
  for (i = 0; i < 2000; i++) SL.rank(st, urls, T0 + 6000);
  assert.ok(Date.now() - t < 1500, 'took ' + (Date.now() - t) + ' ms');
});

test('library: persistence, profile isolation, private session, switch off, reset, old data', function () {
  var S = require('../js/storage.js'), L = require('../js/core/library.js');
  var store = S.makeStore(S.memoryLs());
  store.set('p.old.history', []);
  assert.strictEqual(Object.keys(new L.Library(store, 'old').sourceStats().s).length, 0, 'old data has no sstats');
  var a = new L.Library(store, 'a'), b = new L.Library(store, 'b'), url = 'http://u:pw@h/1.ts';
  for (var i = 0; i < 4; i++) assert.strictEqual(a.recordSource(url, 'ok', T0), true);
  a.flush();
  assert.strictEqual(SL.score(new L.Library(store, 'a').sourceStats(), url, T0) > 0.5, true, 'persisted');
  assert.strictEqual(SL.score(b.sourceStats(), url, T0), null, 'profiles are isolated');
  assert.ok(!/pw|http/.test(JSON.stringify(store.get('p.a.sstats', null))), 'no address saved');
  var before = JSON.stringify(store.get('p.p.sstats', null)), p = new L.Library(store, 'p');
  p.setPrivate(true);
  assert.strictEqual(p.recordSource(url, 'ok', T0), false);
  p.flush();
  assert.strictEqual(JSON.stringify(store.get('p.p.sstats', null)), before, 'private session writes nothing');
  a.setPref('smartSources', false);
  assert.strictEqual(a.recordSource(url, 'ok', T0), false, 'switched off: nothing recorded');
  a.resetSourceLearning(); a.flush();
  assert.strictEqual(Object.keys(new L.Library(store, 'a').sourceStats().s).length, 0, 'reset');
});
console.log('streamlearn tests passed');
