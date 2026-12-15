// Round 8 performance changes must not change results: normalize's ASCII fast path, the O(1) LRU,
// the catalog's per-group records and the guide name lookup that reuses the catalog's _n.
var assert = require('assert');
var test = require('node:test');
var U = require('../js/core/util.js');
var CAT = require('../js/core/catalog.js');
var XMLTV = require('../js/core/xmltv.js');

// The normalize implementation before the fast path, kept verbatim as the reference.
function reference(s) {
  s = String(s || '').toLowerCase();
  s = s.replace(/[ً-ٰٟـ]/g, '');
  s = s.replace(/[آأإٱ]/g, 'ا');
  s = s.replace(/ى/g, 'ي').replace(/ة/g, 'ه');
  if (s.normalize) s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return s.replace(/[^\w؀-ۿ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

test('normalize: fast path gives the same result as before', function () {
  var fixed = ['', null, undefined, 0, 42, 'Channel 1', '  BBC  One HD ', 'Movie_4 (1999)', 'a--b..c', '\t\nx\ty', 'Ünïcödé Café', 'Ça va',
    'قناة الجزيرة', 'أفلام عربية', 'مُسَلْسَلات', 'الأخبار ـــ', 'Sports | AR', 'S01E02', 'ﻻ', 'İstanbul', 'Straße', 'Ελληνικά', '日本語', '😀 emoji',
    'ؤ ئ ۀ', 'ﬁ ligature', 'x y', 'KK', '__proto__'];
  fixed.forEach(function (s) { assert.strictEqual(U.normalize(s), reference(s), JSON.stringify(s)); });
  // Random strings over ASCII, Latin-1, Arabic and a few other blocks.
  var pools = [[0x20, 0x7e], [0xa0, 0xff], [0x600, 0x6ff], [0x300, 0x36f], [0x370, 0x3ff], [0x2000, 0x206f]];
  var seed = 7; function rnd(n) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; }
  for (var i = 0; i < 20000; i++) {
    var len = rnd(24), s = '';
    var ascii = rnd(2) === 0;
    for (var j = 0; j < len; j++) { var p = pools[ascii ? 0 : rnd(pools.length)]; s += String.fromCharCode(p[0] + rnd(p[1] - p[0] + 1)); }
    assert.strictEqual(U.normalize(s), reference(s), JSON.stringify(s));
  }
});

test('LRU: bounded, most recently used kept, special keys are plain data', function () {
  var l = new U.LRU(3);
  l.set('a', 1); l.set('b', 2); l.set('c', 3);
  assert.strictEqual(l.get('a'), 1);     // a is now the newest
  l.set('d', 4);                          // evicts b
  assert.strictEqual(l.get('b'), undefined);
  assert.deepStrictEqual(l.keys(), ['c', 'a', 'd']);
  l.set('c', 30);                         // update moves c to the end
  assert.deepStrictEqual(l.keys(), ['a', 'd', 'c']);
  assert.strictEqual(l.get('c'), 30);
  l.set('__proto__', 'p'); l.set('hasOwnProperty', 'h');
  assert.strictEqual(l.get('__proto__'), 'p'); assert.strictEqual(l.get('hasOwnProperty'), 'h');
  assert.strictEqual(l.get('toString'), undefined);
  assert.strictEqual(l.size, 3);
  var big = new U.LRU(1000);
  for (var i = 0; i < 5000; i++) { big.set('k' + i, i); big.get('k' + (i - 10)); }
  assert.strictEqual(big.size, 1000);
  assert.strictEqual(big.keys().length, 1000);
});

test('catalog: categories named like Object.prototype members are plain groups', function () {
  var items = ['__proto__', 'constructor', 'toString', 'News', '__proto__'].map(function (g, i) {
    return { id: 's:l:' + i, sourceId: 's', kind: 'live', title: 'C' + i, group: g, adult: g === 'constructor' };
  });
  var cat = new CAT.Catalog(items);
  assert.deepStrictEqual(cat.groups.live.map(function (g) { return g.name + ':' + g.count; }), ['__proto__:2', 'constructor:1', 'toString:1', 'News:1']);
  assert.strictEqual(cat.inGroup('live', '__proto__').length, 2);
  assert.deepStrictEqual(cat.adultGroups, { 'live|constructor': 1 });
  assert.strictEqual(({}).count, undefined, 'nothing written onto Object.prototype');
  // fromM3u's group memo
  var m = CAT.fromM3u({ id: 's' }, [{ name: 'A', group: 'Été', url: 'u1' }, { name: 'A', group: 'ete', url: 'u2' }, { name: 'B', url: 'u3' }]);
  assert.strictEqual(m[0].id, m[1].id, 'same normalized group -> same id as before');
  assert.strictEqual(m[2].group, undefined);
});

test('guide resolve by name uses the catalog title key', function () {
  var cat = new CAT.Catalog([{ id: 's:l:1', sourceId: 's', kind: 'live', title: 'Al Jazéera  HD', group: 'G' }, { id: 's:l:2', sourceId: 's', kind: 'live', title: 'x', tvgName: 'BBC One', group: 'G' }]);
  var g = new XMLTV.Guide({ channels: { a: { name: 'al jazeera hd' }, b: { name: 'BBC ONE' } }, programmes: { a: [{ start: 1, stop: 2 }], b: [{ start: 1, stop: 2 }] } });
  assert.strictEqual(g.resolve(cat.kinds.live[0]), 'a');
  assert.strictEqual(g.resolve(cat.kinds.live[1]), 'b');
  assert.strictEqual(g.resolve({ title: 'Al Jazeera HD' }), 'a'); // an object without _n still works
  console.log('perf-opt tests passed');
});
