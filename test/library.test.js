var assert = require('assert');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');
var test = require('node:test');

test('library', function () {
  var ls = S.memoryLs();
  var store = S.makeStore(ls);
  var lib = new L.Library(store, 'default');
  var movie = { id: 'sA:m:1', kind: 'movie', title: 'Film', group: 'Action' };
  var live = { id: 'sA:l:1', kind: 'live', title: 'Ch', group: 'News' };

  // Live has no resume position
  lib.saveProgress(live, 100, 0);
  assert.strictEqual(lib.progressOf(live.id), null);
  // Too early -> nothing; unknown duration -> nothing
  lib.saveProgress(movie, 5, 6000); assert.strictEqual(lib.progressOf(movie.id), null);
  lib.saveProgress(movie, 500, Infinity); assert.strictEqual(lib.progressOf(movie.id), null);
  // Normal save is batched (not written until flush)
  lib.saveProgress(movie, 600, 6000);
  assert.strictEqual(lib.resumePosition(movie.id), 600);
  assert.strictEqual(store.get('p.default.progress', null), null);
  lib.flush();
  assert.strictEqual(store.get('p.default.progress', {})[movie.id].pos, 600);
  assert(Math.abs(lib.percent(movie.id) - 0.1) < 1e-9);
  // Persisted across restart
  var lib2 = new L.Library(store, 'default');
  assert.strictEqual(lib2.resumePosition(movie.id), 600);
  // Completion near the end -> watched, progress cleared
  lib2.saveProgress(movie, 5950, 6000);
  assert(lib2.isWatched(movie.id)); assert.strictEqual(lib2.progressOf(movie.id), null);
  assert(L.isDone(5400, 6000) === false && L.isDone(5600, 6000) === true);

  // Profiles are isolated
  var other = new L.Library(store, 'kids');
  assert(!other.isWatched(movie.id));

  // Favorites / watchlist toggles persist immediately
  assert.strictEqual(lib.toggleFavorite(live.id), true);
  assert(new L.Library(store, 'default').isFavorite(live.id));
  assert.strictEqual(lib.toggleFavorite(live.id), false);

  // Series progression
  var eps = [1, 2, 3].map(function (n) { return { id: 'e' + n, kind: 'episode', seriesId: 'S', season: 1, episode: n, title: 'E' + n }; });
  var lib3 = new L.Library(S.makeStore(S.memoryLs()), 'x');
  assert.strictEqual(lib3.seriesTarget(eps).episode.id, 'e1');
  lib3.markWatched(eps[0], true);
  assert.strictEqual(lib3.seriesTarget(eps).episode.id, 'e2');
  lib3.saveProgress(eps[1], 300, 2400);
  var t = lib3.seriesTarget(eps); assert.strictEqual(t.episode.id, 'e2'); assert(t.resume);
  assert.strictEqual(L.nextEpisode(eps, 'e2').id, 'e3');
  assert.strictEqual(L.nextEpisode(eps, 'e3'), null);
  // Continue watching shows one entry per series
  lib3.saveProgress(eps[2], 400, 2400);
  assert.strictEqual(lib3.continueWatching().length, 1);
  assert.strictEqual(lib3.continueWatching()[0].id, 'e3');

  // History + recent live
  lib.addHistory(live); lib.addHistory(movie); lib.addHistory(live);
  assert.deepStrictEqual(lib.history().map(function (h) { return h.id; }), [live.id, movie.id]);
  assert.deepStrictEqual(lib.recentLiveIds(), [live.id]);

  // Export never includes sources/credentials; import validates types
  store.set('sources', [{ pass: 'secret' }]);
  var exp = lib.exportPrefs();
  assert(exp.indexOf('secret') < 0);
  var lib4 = new L.Library(S.makeStore(S.memoryLs()), 'y');
  lib4.importPrefs(JSON.stringify({ v: 1, prefs: { autoNext: false, lang: 'ar', evil: '<script>', preview: 'yes' }, hidden: { 'live|Adult': 1 } }));
  assert.strictEqual(lib4.pref('autoNext'), false); assert.strictEqual(lib4.pref('lang'), 'ar');
  assert.strictEqual(lib4.pref('evil'), undefined); assert.strictEqual(lib4.pref('preview'), true);
  assert(lib4.isHidden('live', 'Adult'));
  assert.throws(function () { lib4.importPrefs('{"v":2}'); });

  // Migration of v1.0 URL-keyed favorites
  var lib5 = new L.Library(S.makeStore(S.memoryLs()), 'z');
  lib5.data.favorites = { 'http://old/url.ts': 1 }; lib5.data.recentLive = ['http://old/url.ts'];
  lib5.migrate(function (k) { return k === 'http://old/url.ts' ? 'sA:l:abc' : null; });
  assert(lib5.isFavorite('sA:l:abc')); assert.deepStrictEqual(lib5.recentLiveIds(), ['sA:l:abc']);
  clearTimeout(lib.timer); clearTimeout(lib2.timer); clearTimeout(lib3.timer);
  console.log('library tests passed');
});
