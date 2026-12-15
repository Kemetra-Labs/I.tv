// Round 9: channel watch time by time of day (js/core/chanstats.js) and its use by the Library.
var assert = require('assert');
var test = require('node:test');
var CS = require('../js/core/chanstats.js');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');

// Local wall-clock times: buckets follow the TV's own clock.
function at(h, day) { return new Date(2026, 11, day || 10, h, 30, 0).getTime(); }
var DAY = 86400000;

test('time-of-day buckets', function () {
  assert.strictEqual(CS.bucketOf(at(5)), 0);
  assert.strictEqual(CS.bucketOf(at(11)), 0);
  assert.strictEqual(CS.bucketOf(at(12)), 1);
  assert.strictEqual(CS.bucketOf(at(16)), 1);
  assert.strictEqual(CS.bucketOf(at(17)), 2);
  assert.strictEqual(CS.bucketOf(at(21)), 2);
  assert.strictEqual(CS.bucketOf(at(22)), 3);
  assert.strictEqual(CS.bucketOf(at(2)), 3);
});

test('adding minutes, ranking now / most, reasons', function () {
  var d = CS.empty();
  for (var i = 0; i < 30; i++) CS.add(d, 'news', 1, at(19));
  for (var j = 0; j < 10; j++) CS.add(d, 'sport', 1, at(19));
  for (var k = 0; k < 50; k++) CS.add(d, 'kids', 1, at(8));
  CS.add(d, 'once', 1, at(19));
  var evening = CS.now(d, at(20));
  assert.deepStrictEqual(evening.map(function (e) { return e.id; }), ['news', 'sport'], 'only channels with >= 3 min in this bucket, most first');
  assert.deepStrictEqual(CS.now(d, at(9)).map(function (e) { return e.id; }), ['kids']);
  assert.deepStrictEqual(CS.now(d, at(14)), [], 'nothing watched in the afternoon');
  assert.deepStrictEqual(CS.most(d, at(19)).map(function (e) { return e.id; }), ['kids', 'news', 'sport', 'once']);
  assert.deepStrictEqual(CS.reason(evening[0]), { bucket: 'evening', minutes: 30 });
  // Mixed viewing: no single time of day holds half of it.
  var m = CS.empty();
  [8, 13, 19, 23].forEach(function (h) { CS.add(m, 'x', 5, at(h)); });
  assert.strictEqual(CS.reason(CS.most(m, at(23))[0]).bucket, '');
  // ok() filters (hidden channels, Kids) apply.
  assert.deepStrictEqual(CS.now(d, at(20), { ok: function (id) { return id !== 'news'; } }).map(function (e) { return e.id; }), ['sport']);
  // Empty / missing data.
  assert.deepStrictEqual(CS.now(CS.empty(), at(20)), []);
  assert.deepStrictEqual(CS.most(null, at(20)), []);
});

test('decay over ~30 days', function () {
  var d = CS.empty();
  CS.add(d, 'a', 60, at(19, 1));
  var later = CS.entries(d, at(19, 1) + 30 * DAY)[0];
  assert(Math.abs(later.total - 60 / Math.E) < 0.01, 'one mean life (30 days) leaves 1/e: ' + later.total);
  // Adding later decays the old minutes first.
  CS.add(d, 'a', 10, at(19, 1) + 30 * DAY);
  assert(Math.abs(d.ch.a.m[2] - (60 / Math.E + 10)) < 0.1);
  // A channel not watched for months fades out of "now" and, once tiny, is dropped on the next trim.
  var old = CS.empty();
  CS.add(old, 'gone', 5, at(19, 1));
  assert.deepStrictEqual(CS.now(old, at(19, 1) + 60 * DAY), [], '5 min two months ago is under the 3 min threshold');
});

test('bounds: channel count, minutes, malformed data', function () {
  var d = CS.empty();
  for (var i = 0; i < 150; i++) CS.add(d, 'c' + i, 1 + i, at(19));
  assert.strictEqual(CS.count(d), CS.MAX_CHANNELS);
  assert(!d.ch.c0 && d.ch.c149, 'the least watched leave first');
  assert(JSON.stringify(d).length < 12000, 'stored size stays small: ' + JSON.stringify(d).length);
  CS.add(d, 'big', 1e9, at(19));
  assert(d.ch.big.m[2] <= 50000, 'minutes per bucket are capped');
  // clean(): garbage in, defaults out.
  assert.deepStrictEqual(CS.clean(null), CS.empty());
  assert.deepStrictEqual(CS.clean('x'), CS.empty());
  var c = CS.clean({ v: 1, ch: { ok: { m: [1, 2, 3, 4], t: 5 }, bad: { m: [1] }, neg: { m: [-1, 0, 'x', null], t: 1 }, nan: null, __proto__x: { m: 'no' } } });
  assert.deepStrictEqual(Object.keys(c.ch), ['ok']);
  var many = { v: 1, ch: {} };
  for (var j = 0; j < 300; j++) many.ch['k' + j] = { m: [j, 0, 0, 0], t: 1 };
  assert.strictEqual(CS.count(CS.clean(many)), CS.MAX_CHANNELS);
});

test('library: channel minutes per profile, private session writes nothing', function () {
  var store = S.makeStore(S.memoryLs());
  var a = new L.Library(store, 'a'), b = new L.Library(store, 'b');
  a.addChannelMinutes('ch1', 1, at(19)); a.addChannelMinutes('ch1', 1, at(19)); a.flush();
  assert.strictEqual(CS.count(new L.Library(store, 'a').channelStats()), 1, 'persisted');
  assert.strictEqual(CS.count(b.channelStats()), 0, 'profiles are isolated');

  // Private session: nothing reaches history, progress, watched, recent channels or channel time.
  var p = new L.Library(store, 'p');
  var movie = { id: 'm1', kind: 'movie', title: 'M', group: 'G' }, ch = { id: 'ch9', kind: 'live', title: 'C', group: 'N' };
  var before = JSON.stringify(store.get('p.p.history', null)) + JSON.stringify(store.get('p.p.progress', null)) + JSON.stringify(store.get('p.p.chstats', null));
  p.setPrivate(true);
  p.addHistory(movie); p.addHistory(ch);
  p.saveProgress(movie, 600, 6000, true);
  p.saveProgress(movie, 5990, 6000, true); // would mark it watched
  assert.strictEqual(p.addChannelMinutes('ch9', 1, at(19)), false);
  p.flush();
  assert.deepStrictEqual(p.history(), []); assert.deepStrictEqual(p.recentLiveIds(), []);
  assert.strictEqual(p.progressOf('m1'), null); assert.strictEqual(p.isWatched('m1'), false);
  assert.strictEqual(CS.count(p.channelStats()), 0);
  var after = JSON.stringify(store.get('p.p.history', null)) + JSON.stringify(store.get('p.p.progress', null)) + JSON.stringify(store.get('p.p.chstats', null));
  assert.strictEqual(after, before, 'nothing written to storage');
  // "Previous channel" still works inside the session (memory only).
  p.addHistory({ id: 'ch8', kind: 'live', title: 'D', group: 'N' });
  assert.strictEqual(p.previousLiveId('ch8'), 'ch9');
  assert.deepStrictEqual(p.recentLiveIds(), [], 'not in the saved recent channels');
  // Explicit choices still work (a favorite is not history).
  assert.strictEqual(p.toggleFavorite('m1'), true);
  // Off again: recording resumes. A new Library (app restart) starts with it off.
  p.setPrivate(false);
  p.addHistory(movie);
  assert.strictEqual(p.history().length, 1);
  assert.strictEqual(new L.Library(store, 'p').privateSession, false);
  clearTimeout(p.timer); clearTimeout(a.timer);
});

test('library: reset recommendations, clear history, profile removal, old data', function () {
  var store = S.makeStore(S.memoryLs());
  // Data saved by round 8 (no chstats / recs keys) loads with defaults.
  store.set('p.old.history', [{ id: 'm1', kind: 'movie', ts: 5, group: 'G', seriesId: '' }]);
  var lib = new L.Library(store, 'old');
  assert.strictEqual(lib.recsResetAt(), 0);
  assert.strictEqual(CS.count(lib.channelStats()), 0);
  assert.strictEqual(lib.history().length, 1);

  var movie = { id: 'm2', kind: 'movie', title: 'M', group: 'G' };
  lib.toggleFavorite('m2'); lib.saveProgress(movie, 600, 6000, true); lib.addHistory(movie);
  lib.addChannelMinutes('c', 5, at(19));
  lib.resetRecommendations(false);
  assert(lib.recsResetAt() > 0);
  assert.strictEqual(CS.count(lib.channelStats()), 0, 'channel times cleared');
  assert(lib.isFavorite('m2') && lib.progressOf('m2') && lib.history().length === 2, 'favorites, progress and history stay');
  lib.addChannelMinutes('c', 5, at(19));
  lib.resetRecommendations(true);
  assert.deepStrictEqual(lib.history(), []); assert.strictEqual(lib.progressOf('m2'), null);
  assert(lib.isFavorite('m2'), 'favorites stay even then');
  // Clear history also clears channel times.
  lib.addChannelMinutes('c', 5, at(19)); lib.clearHistory();
  assert.strictEqual(CS.count(lib.channelStats()), 0);
  // Episode numbers are kept in history entries (Up next for lists not loaded yet).
  lib.addHistory({ id: 'e1', kind: 'episode', seriesId: 's', season: 2, episode: 5, title: 'x' });
  assert.strictEqual(lib.history()[0].season, 2); assert.strictEqual(lib.history()[0].episode, 5);
  lib.flush();
  // Removing a profile removes its channel times and reset marker.
  L.profiles.put(store, { id: 'default', name: 'A' });
  L.profiles.put(store, { id: 'old', name: 'B' });
  lib.addChannelMinutes('c', 5, at(19)); lib.flush();
  assert(store.get('p.old.chstats', null) && store.get('p.old.recs', null));
  L.profiles.remove(store, 'old');
  assert.strictEqual(store.get('p.old.chstats', null), null); assert.strictEqual(store.get('p.old.recs', null), null);
  clearTimeout(lib.timer);
});
