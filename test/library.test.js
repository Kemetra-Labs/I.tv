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

test('reminders and previous channel', function () {
  var store = S.makeStore(S.memoryLs());
  var lib = new L.Library(store, 'default');
  var ch = { id: 'sA:l:1', kind: 'live', title: 'Sports 1' }, ch2 = { id: 'sA:l:2', kind: 'live', title: 'News' };
  var now = 1700000000000;
  var prog = { start: now + 10 * 60000, stop: now + 70 * 60000, title: 'Final' };
  assert.strictEqual(lib.toggleReminder(ch, prog), true);
  assert(lib.hasReminder(ch.id, prog.start));
  // Not due yet; due one minute before the start; still due while it runs; gone after it ends.
  assert.strictEqual(lib.dueReminders(now).length, 0);
  assert.strictEqual(lib.dueReminders(prog.start - 60000).length, 1);
  assert.strictEqual(lib.dueReminders(prog.start + 1000)[0].chTitle, 'Sports 1');
  assert.strictEqual(lib.dueReminders(prog.stop).length, 0);
  // Persisted immediately, survives a restart
  assert(new L.Library(store, 'default').hasReminder(ch.id, prog.start));
  // Toggle off, remove, prune
  assert.strictEqual(lib.toggleReminder(ch, prog), false);
  assert.strictEqual(lib.reminderCount(), 0);
  lib.toggleReminder(ch, prog); lib.removeReminder(ch.id, prog.start);
  assert.strictEqual(lib.reminderCount(), 0);
  lib.toggleReminder(ch, prog); lib.pruneReminders(prog.stop + 1);
  assert.strictEqual(lib.reminderCount(), 0);
  // Bounded: the furthest reminder is dropped past 100
  for (var i = 0; i < 105; i++) lib.toggleReminder(ch, { start: now + i * 60000, stop: now + (i + 1) * 60000, title: 'P' + i });
  assert.strictEqual(lib.reminderCount(), 100);
  assert(lib.hasReminder(ch.id, now));
  // Not exported with the settings backup
  assert.strictEqual(JSON.parse(lib.exportPrefs()).reminders, undefined);
  // Previous channel skips the current one
  assert.strictEqual(lib.previousLiveId(ch.id), null);
  lib.addHistory(ch); lib.addHistory(ch2);
  assert.strictEqual(lib.previousLiveId(ch2.id), ch.id);
  assert.strictEqual(lib.previousLiveId('other'), ch2.id);
  // Startup preference defaults to Home and survives import type checks
  assert.strictEqual(lib.pref('startup'), 'home');
});

test('parental PIN and Home rows', function () {
  var store = S.makeStore(S.memoryLs());
  var lib = new L.Library(store, 'default');
  assert.strictEqual(lib.hasPin(), false);
  assert.strictEqual(lib.checkPin('0000'), true); // no PIN: everything is open
  lib.setPin('1234');
  assert(lib.hasPin());
  assert.strictEqual(lib.checkPin('1234'), true);
  assert.strictEqual(lib.checkPin('4321'), false);
  assert.notStrictEqual(lib.pref('pinHash'), '1234'); // never stored in clear
  // Never exported, and an import cannot set or clear it
  var code = lib.exportPrefs();
  assert.strictEqual(JSON.parse(code).prefs.pinHash, undefined);
  var lib2 = new L.Library(S.makeStore(S.memoryLs()), 'default');
  lib2.importPrefs(JSON.stringify({ v: 1, prefs: { pinHash: 'abc', hideAdult: false } }));
  assert.strictEqual(lib2.hasPin(), false);
  lib.importPrefs(JSON.stringify({ v: 1, prefs: { pinHash: '' } }));
  assert(lib.checkPin('1234') && !lib.checkPin('1111'));
  lib.setPin('');
  assert.strictEqual(lib.hasPin(), false);
  // Home rows
  assert.strictEqual(lib.isHomeRowHidden('movies'), false);
  assert.strictEqual(lib.toggleHomeRow('movies'), true);
  lib.toggleHomeRow('series');
  assert(lib.isHomeRowHidden('movies') && lib.isHomeRowHidden('series') && !lib.isHomeRowHidden('live'));
  assert.strictEqual(lib.toggleHomeRow('movies'), false);
  assert.strictEqual(lib.pref('homeHidden'), 'series');
});

test('PIN is shared by every profile and migrates from an old profile setting', function () {
  var store = S.makeStore(S.memoryLs());
  var a = new L.Library(store, 'default'), b = new L.Library(store, 'kid1');
  a.setPin('2468');
  assert(b.hasPin() && b.checkPin('2468') && !b.checkPin('1357'));
  // A PIN saved by an earlier version inside the profile's prefs still works and moves to the TV-wide slot.
  var old = S.makeStore(S.memoryLs());
  var hash = (function () { var l = new L.Library(S.makeStore(S.memoryLs()), 'x'); l.setPin('1111'); return l.store.get('pinHash'); })();
  old.set('p.default.prefs', { pinHash: hash });
  var c = new L.Library(old, 'default');
  assert(c.hasPin() && c.checkPin('1111'));
  assert.strictEqual(old.get('pinHash'), hash);
  c.setPin('');
  assert(!new L.Library(old, 'default').hasPin());
  // Removing the PIN from another profile than the one that held the old copy must not bring it back.
  var old2 = S.makeStore(S.memoryLs());
  old2.set('p.default.prefs', { pinHash: hash });
  new L.Library(old2, 'kid1').setPin('');
  assert(!new L.Library(old2, 'default').hasPin());
});

test('profiles: add, rename, limit and remove with their data', function () {
  var store = S.makeStore(S.memoryLs()), P = L.profiles;
  assert.deepStrictEqual(P.list(store).map(function (p) { return p.id; }), ['default']);
  var kid = P.put(store, { name: 'Sara', kids: true });
  assert(kid.id && kid.kids && P.get(store, kid.id).name === 'Sara');
  P.put(store, { id: kid.id, name: 'Sara B', kids: false });
  assert.strictEqual(P.get(store, kid.id).name, 'Sara B');
  assert.strictEqual(P.get(store, kid.id).kids, false);
  var lib = new L.Library(store, kid.id);
  lib.toggleFavorite('x'); lib.flush();
  assert(store.get('p.' + kid.id + '.favorites', null));
  for (var i = 0; i < 10; i++) P.put(store, { name: 'n' + i });
  assert.strictEqual(P.list(store).length, P.MAX);
  assert.strictEqual(P.remove(store, 'default'), false); // the first profile stays
  assert.strictEqual(P.remove(store, kid.id), true);
  assert.strictEqual(store.get('p.' + kid.id + '.favorites', null), null);
  assert.strictEqual(P.get(store, kid.id), null);
});

test('round 4 playback prefs: defaults equal the old engine values, bad data falls back', function () {
  var L = require('../js/core/library.js');
  function Store(d) { this.d = d || {}; }
  Store.prototype.get = function (k, def) { return this.d.hasOwnProperty(k) ? JSON.parse(JSON.stringify(this.d[k])) : def; };
  Store.prototype.set = function (k, v) { this.d[k] = v; };
  Store.prototype.remove = function (k) { delete this.d[k]; };
  // Old saved prefs without the new keys.
  var lib = new L.Library(new Store({ 'p.default.prefs': { aspect: 'cover', autoNext: false } }), 'default');
  assert.deepStrictEqual(lib.engineOptions(), { liveRetries: 5, startTimeoutMs: 20000 });
  assert.strictEqual(lib.pref('aspect'), 'cover');
  assert.strictEqual(lib.pref('subSize'), 'm'); assert.strictEqual(lib.pref('subBg'), 'shadow');
  lib.setPref('liveRetries', 8); lib.setPref('startTimeoutSec', 45);
  assert.deepStrictEqual(lib.engineOptions(), { liveRetries: 8, startTimeoutMs: 45000 });
  lib.setPref('liveRetries', 1000); lib.setPref('startTimeoutSec', 'x');
  assert.deepStrictEqual(lib.engineOptions(), { liveRetries: 5, startTimeoutMs: 20000 });
  // Backups carry the new prefs only with the right type.
  lib.importPrefs(JSON.stringify({ v: 1, prefs: { liveRetries: 3, subColor: 'yellow', subSize: 7 } }));
  assert.strictEqual(lib.pref('liveRetries'), 3); assert.strictEqual(lib.pref('subColor'), 'yellow'); assert.strictEqual(lib.pref('subSize'), 'm');
});
