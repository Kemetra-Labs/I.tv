// Round 5: per-profile collections and chosen versions, stored with backward-compatible defaults.
var assert = require('assert');
var test = require('node:test');
var LIB = require('../js/core/library.js'), S = require('../js/storage.js');

test('collections: create, rename, add/remove, delete, limits', function () {
  var store = S.makeStore(S.memoryLs()), lib = new LIB.Library(store, 'default');
  assert.deepStrictEqual(lib.collections(), []);
  var c = lib.createCollection('  Friday   night  ');
  assert.strictEqual(c.name, 'Friday night');
  assert.strictEqual(lib.createCollection('   '), null);
  assert.strictEqual(lib.createCollection('x'.repeat(80)).name.length, LIB.COLLECTION_NAME_MAX);
  assert.strictEqual(lib.toggleInCollection(c.id, 's1:m:1'), true);
  assert.strictEqual(lib.toggleInCollection(c.id, 's1:m:2'), true);
  assert.deepStrictEqual(lib.collection(c.id).ids, ['s1:m:2', 's1:m:1']); // newest first
  assert.strictEqual(lib.inCollection(c.id, 's1:m:1'), true);
  assert.deepStrictEqual(lib.collectionsOf('s1:m:1').map(function (x) { return x.id; }), [c.id]);
  assert.strictEqual(lib.toggleInCollection(c.id, 's1:m:1'), false);
  assert.strictEqual(lib.inCollection(c.id, 's1:m:1'), false);
  assert.strictEqual(lib.renameCollection(c.id, 'Weekend'), true);
  assert.strictEqual(lib.renameCollection(c.id, ''), false);
  assert.strictEqual(lib.collection(c.id).name, 'Weekend');
  // Saved at once and read back by a new library (a restart).
  var again = new LIB.Library(store, 'default');
  assert.strictEqual(again.collection(c.id).name, 'Weekend');
  assert.deepStrictEqual(again.collection(c.id).ids, ['s1:m:2']);
  assert.strictEqual(lib.deleteCollection(c.id), true);
  assert.strictEqual(lib.deleteCollection(c.id), false);
  assert.strictEqual(new LIB.Library(store, 'default').collection(c.id), null);
  // At most COLLECTIONS_MAX collections and COLLECTION_ITEMS_MAX titles each.
  var lib2 = new LIB.Library(S.makeStore(S.memoryLs()), 'default');
  for (var i = 0; i < LIB.COLLECTIONS_MAX; i++) assert(lib2.createCollection('C' + i));
  assert.strictEqual(lib2.createCollection('one too many'), null);
  var big = lib2.collections()[0];
  for (var j = 0; j < LIB.COLLECTION_ITEMS_MAX; j++) lib2.toggleInCollection(big.id, 'id' + j);
  assert.strictEqual(lib2.toggleInCollection(big.id, 'extra'), false);
  assert.strictEqual(lib2.collection(big.id).ids.length, LIB.COLLECTION_ITEMS_MAX);
  // Ids are unique even for the same name.
  var lib3 = new LIB.Library(S.makeStore(S.memoryLs()), 'default');
  assert.notStrictEqual(lib3.createCollection('Same').id, lib3.createCollection('Same').id);
});

test('collections: old saved data and malformed data load safely', function () {
  var ls = S.memoryLs(), store = S.makeStore(ls);
  // Data saved by round 8 has no collections or versions keys at all.
  store.set('p.default.favorites', { a: 1 });
  store.set('p.default.prefs', { lang: 'ar' });
  var lib = new LIB.Library(store, 'default');
  assert.deepStrictEqual(lib.collections(), []);
  assert.strictEqual(lib.versionFor('v1'), '');
  assert.strictEqual(lib.isFavorite('a'), true);
  assert.strictEqual(lib.pref('lang'), 'ar');
  assert.strictEqual(lib.pref('cleanTitles'), false);
  assert.strictEqual(lib.pref('searchTranslit'), false);
  // Hand-edited or corrupted values are cleaned, never thrown on.
  store.set('p.bad.collections', [null, 5, { id: 'c1', name: 'Ok', ids: ['a', 3, 'b'] }, { id: 'c2' }, { id: 'c3', name: 'x'.repeat(99), ids: 'nope' }]);
  store.set('p.bad.versions', ['not', 'a', 'map']);
  var bad = new LIB.Library(store, 'bad');
  assert.deepStrictEqual(bad.collections().map(function (c) { return [c.id, c.name.length, c.ids]; }), [['c1', 2, ['a', 'b']], ['c3', LIB.COLLECTION_NAME_MAX, []]]);
  assert.strictEqual(bad.versionFor('v'), '');
  store.set('p.bad2.collections', { not: 'an array' });
  assert.deepStrictEqual(new LIB.Library(store, 'bad2').collections(), []);
});

test('collections and versions belong to one profile', function () {
  var store = S.makeStore(S.memoryLs());
  var a = new LIB.Library(store, 'default'), b = new LIB.Library(store, 'kid1');
  var ca = a.createCollection('Mine');
  a.toggleInCollection(ca.id, 'x:m:1');
  a.setVersion('vabc', 'x:m:2');
  assert.deepStrictEqual(b.collections(), []);
  assert.strictEqual(b.versionFor('vabc'), '');
  assert.strictEqual(a.versionFor('vabc'), 'x:m:2');
  // Removing a profile removes its collections and choices.
  LIB.profiles.put(store, { id: 'u2', name: 'Two' });
  var u2 = new LIB.Library(store, 'u2');
  u2.createCollection('Theirs'); u2.setVersion('v1', 'x:m:9');
  assert(LIB.PROFILE_KEYS.indexOf('collections') >= 0 && LIB.PROFILE_KEYS.indexOf('versions') >= 0);
  assert.strictEqual(LIB.profiles.remove(store, 'u2'), true);
  assert.strictEqual(store.get('p.u2.collections', null), null);
  assert.strictEqual(store.get('p.u2.versions', null), null);
  // Not part of the settings backup code.
  assert.strictEqual(a.exportPrefs().indexOf('Mine'), -1);
});

test('chosen versions: remembered per group, bounded', function () {
  var store = S.makeStore(S.memoryLs()), lib = new LIB.Library(store, 'default');
  lib.setVersion('g1', 'a'); lib.setVersion('g1', 'b');
  assert.strictEqual(lib.versionFor('g1'), 'b');
  assert.strictEqual(new LIB.Library(store, 'default').versionFor('g1'), 'b');
  assert.strictEqual(lib.versionFor('__proto__'), '');
  for (var i = 0; i < 520; i++) lib.setVersion('g' + i, 'id' + i);
  assert.strictEqual(Object.keys(lib.data.versions).length, 500);
  assert.strictEqual(lib.versionFor('g519'), 'id519');
  assert.strictEqual(lib.versionFor('g2'), ''); // the oldest choices leave first
});

// Final review (F1): playing a version remembers it for its group (not in a private session, no needless write).
test('chosen versions: the played version is remembered', function () {
  var store = S.makeStore(S.memoryLs()), lib = new LIB.Library(store, 'default');
  assert.strictEqual(lib.playedVersion('g1', 'b'), true);
  assert.strictEqual(lib.versionFor('g1'), 'b');
  assert.strictEqual(lib.playedVersion('g1', 'b'), false);
  lib.flush();
  assert.strictEqual(new LIB.Library(store, 'default').versionFor('g1'), 'b');
  lib.setPrivate(true);
  assert.strictEqual(lib.playedVersion('g1', 'c'), false);
  assert.strictEqual(lib.versionFor('g1'), 'b');
  assert.strictEqual(lib.playedVersion('', 'c'), false);
  clearTimeout(lib.timer);
});
