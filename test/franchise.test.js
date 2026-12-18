// Lane E1b: collections / franchises. The collection id kept from the details answer, one collection's
// parts (fake XHR, no network), and the catalog-only matching and ordering of js/core/franchise.js.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var TM = require('../js/core/tmdb.js');
var F = require('../js/core/franchise.js');
var CAT = require('../js/core/catalog.js');
var I = require('../js/ui/i18n.js');

var V3 = '0123456789abcdef0123456789abcdef';
function world(handler) {
  var w = { sent: [], now: 0 };
  w.xhr = function () {
    var x = { headers: {}, status: 0, responseText: '' };
    x.open = function (m, url) { x.url = url; };
    x.setRequestHeader = function () {};
    x.getResponseHeader = function () { return null; };
    x.send = function () { w.sent.push(x.url); var r = handler(x.url); x.status = r.status; x.responseText = JSON.stringify(r.body || {}); x.onload(); };
    return x;
  };
  w.cache = { m: {}, get: function (k, cb) { cb(null, w.cache.m[k] || null); }, set: function (k, v, cb) { w.cache.m[k] = v; if (cb) cb(null); } };
  w.client = function () { return new TM.Client({ key: V3, cache: w.cache, xhr: w.xhr, now: function () { return w.now; }, setTimeout: function (fn, ms) { w.now += ms; fn(); } }); };
  return w;
}
var LONG = new Array(200).join('x');
function details(col) {
  return { id: 120, title: 'The Fellowship of the Ring', overview: 'x', release_date: '2001-12-18', genres: [], belongs_to_collection: col };
}
var PARTS = { id: 119, name: 'The Lord of the Rings Collection', parts: [
  { id: 122, title: 'The Return of the King', original_title: 'The Return of the King', release_date: '2003-12-17' },
  { id: 120, title: 'The Fellowship of the Ring', release_date: '2001-12-18' },
  { id: 121, title: 'The Two Towers', release_date: '2002-12-18' },
  { id: 121, title: 'Duplicate', release_date: '2002-12-18' },
  { id: 999, title: 'Adult', adult: true, release_date: '2004-01-01' },
  { id: 1.5, title: 'Bad id' }, { id: '7', title: 'String id' }, { id: 500, title: '' },
  { id: 123, title: 'Unreleased', release_date: '' }
] };
function handler(col) {
  return function (url) {
    if (/search\/movie/.test(url)) return { status: 200, body: { results: [{ id: 120, title: 'The Fellowship of the Ring', release_date: '2001-12-18' }] } };
    if (/movie\/120/.test(url)) return { status: 200, body: details(col) };
    if (/collection\/119\?/.test(url)) return { status: 200, body: PARTS };
    return { status: 404 };
  };
}
var Q = { kind: 'movie', title: 'The Fellowship of the Ring', year: 2001 };

test('the collection id from the details answer is kept, bounded, and stored by fill()', function () {
  var w = world(handler({ id: 119, name: 'LOTR ' + LONG })), got;
  w.client().lookup(Q, function (e, d) { got = d; });
  assert.strictEqual(got.collection.id, 119);
  assert.strictEqual(got.collection.name.length, 120, 'name cut at 120 characters');
  var item = { id: 'a', kind: 'movie', title: 'The Fellowship of the Ring (2001)' };
  TM.fill(item, got);
  assert.deepStrictEqual(item.tmdbCollection, got.collection);
  // A provider-free title never loses a collection it already has.
  TM.fill(item, { id: 120, collection: { id: 5, name: 'Other' } });
  assert.strictEqual(item.tmdbCollection.id, 119);
  [{ id: '119', name: 'x' }, { id: 1.5, name: 'x' }, { id: -3, name: 'x' }, { id: 1e10, name: 'x' }, null, 'x'].forEach(function (bad) {
    var w2 = world(handler(bad)), g2;
    w2.client().lookup(Q, function (e, d) { g2 = d; });
    assert.strictEqual(g2.collection, null, JSON.stringify(bad));
  });
});

test('collection(): one bounded request, cached; adult, duplicate and malformed parts dropped', function () {
  var w = world(handler(null)), got;
  var c = w.client();
  c.collection(119, function (e, d) { got = d; });
  assert.strictEqual(w.sent.length, 1);
  assert.ok(/\/3\/collection\/119\?language=en-US/.test(w.sent[0]) && w.sent[0].indexOf(V3) > 0);
  assert.strictEqual(got.name, 'The Lord of the Rings Collection');
  assert.deepStrictEqual(got.parts.map(function (p) { return p.id; }), [122, 120, 121, 123]);
  assert.deepStrictEqual(got.parts[0], { id: 122, title: 'The Return of the King', orig: '', year: 2003, date: '2003-12-17' });
  assert.strictEqual(got.parts[3].year, 0);
  c.collection(119, function (e, d) { got = d; });
  assert.strictEqual(w.sent.length, 1, 'served from the cache');
  ['0', 'abc', '1234567890', '', '../x'].forEach(function (bad) {
    var code; c.collection(bad, function (e) { code = e && e.code; });
    assert.strictEqual(code, 'bad');
  });
  assert.strictEqual(w.sent.length, 1);
  // Bounded at PARTS_MAX.
  var many = { id: 1, name: 'Many', parts: [] };
  for (var i = 1; i <= 100; i++) many.parts.push({ id: i, title: 'P' + i, release_date: '2000-01-01' });
  var w3 = world(function () { return { status: 200, body: many }; }), g3;
  w3.client().collection(1, function (e, d) { g3 = d; });
  assert.strictEqual(g3.parts.length, TM.PARTS_MAX);
});

test('private session: saved answers only, nothing sent, nothing written', function () {
  var w = world(handler(null)), code, got;
  var c = w.client();
  c.collection(119, function (e) { code = e && e.code; }, { cacheOnly: true });
  assert.strictEqual(code, 'skipped');
  assert.strictEqual(w.sent.length, 0);
  assert.deepStrictEqual(Object.keys(w.cache.m), []);
  c.collection(119, function () {}); // a normal session saves it
  w.sent.length = 0;
  c.collection(119, function (e, d) { got = d; }, { cacheOnly: true });
  assert.strictEqual(w.sent.length, 0);
  assert.strictEqual(got.parts.length, 4, 'a saved answer is served');
  // The app passes cacheOnly in a private session, like enrich() and personCredits().
  var app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
  assert.ok(/cl\.collection\(coll\.id, done, \{ cacheOnly: app\.isPrivate\(\) \}\)/.test(app));
});

function catalog(items) { return new CAT.Catalog(items.map(function (x) { x.url = x.url || 'u'; return x; })); }
var tk = function (it) { return CAT.titleKey(it).title; };
var yes = function () { return true; };
function ids(r) { return r.items.map(function (x) { return x.id; }); }
var COL = { id: 119, name: 'LOTR' };

test('order by year, ties by release date, title then id; deterministic in any catalog order', function () {
  var base = [
    { id: 'c', kind: 'movie', title: 'Part C', year: 2003, tmdbCollection: COL },
    { id: 'a', kind: 'movie', title: 'Part A', year: 2001, tmdbCollection: COL },
    { id: 'b2', kind: 'movie', title: 'Part B', year: 2002, tmdbCollection: COL },
    { id: 'b1', kind: 'movie', title: 'Part B', year: 2002, tmdbCollection: COL },
    { id: 'n', kind: 'movie', title: 'No Year', tmdbCollection: COL },
    { id: 'x', kind: 'movie', title: 'Another Part', year: 2002, tmdbCollection: COL }
  ];
  var want = ['a', 'x', 'b1', 'c', 'n']; // b1 and b2 are two versions of one film (same title and year): one card
  for (var r = 0; r < 6; r++) {
    var list = base.map(function (x) { var o = {}; for (var k in x) o[k] = x[k]; return o; });
    list.push(list.splice(r, 1)[0]); // a different catalog order each round
    var cat = catalog(list), seed = cat.get('a');
    assert.deepStrictEqual(ids(F.of(cat.kinds.movie, seed, null, { ok: yes, titleKey: tk })), want);
  }
  // The same year: TMDB's release date decides before the title.
  var cat2 = catalog([
    { id: 'p', kind: 'movie', title: 'Alpha', year: 2010, tmdb: '2' },
    { id: 'q', kind: 'movie', title: 'Beta', year: 2010, tmdb: '1', tmdbCollection: COL }
  ]);
  var parts = [{ id: 1, title: 'Beta', year: 2010, date: '2010-03-01' }, { id: 2, title: 'Alpha', year: 2010, date: '2010-11-01' }];
  assert.deepStrictEqual(ids(F.of(cat2.kinds.movie, cat2.get('q'), parts, { ok: yes, titleKey: tk })), ['q', 'p']);
});

test('parts match by TMDB id or by title and year, never by title alone; conflicts never match', function () {
  var cat = catalog([
    { id: 'seed', kind: 'movie', title: 'The Fellowship of the Ring (2001)', tmdbCollection: COL },
    { id: 'byid', kind: 'movie', title: 'LOTR 2 [AR]', tmdb: '121' },
    { id: 'bytitle', kind: 'movie', title: 'The Return of the King (2003) 4K' },
    { id: 'noyear', kind: 'movie', title: 'The Return of the King' },
    { id: 'otherid', kind: 'movie', title: 'The Return of the King (2003)', tmdb: '555' },
    { id: 'othercoll', kind: 'movie', title: 'The Two Towers (2002)', tmdbCollection: { id: 7, name: 'X' } },
    { id: 'series', kind: 'series', title: 'The Two Towers (2002)', tmdb: '121' },
    { id: 'remake', kind: 'movie', title: 'The Return of the King (1980)' }
  ]);
  var parts = [{ id: 120, title: 'The Fellowship of the Ring', year: 2001, date: '2001-12-18' },
    { id: 121, title: 'Les Deux Tours', orig: 'The Two Towers', year: 2002, date: '2002-12-18' },
    { id: 122, title: 'The Return of the King', year: 2003, date: '2003-12-17' }, { id: 123, title: 'Missing', year: 2005, date: '' }];
  var r = F.of(cat.kinds.movie.concat(cat.kinds.series), cat.get('seed'), parts, { ok: yes, titleKey: tk });
  assert.deepStrictEqual(ids(r), ['seed', 'byid', 'bytitle'], 'byid has no year of its own: ordered by its part (2002)');
  assert.strictEqual(r.extra, 1, 'the seed holds 120 (title and year); 123 is not held: only counted');
  assert.strictEqual(r.id, 119); assert.strictEqual(r.name, 'LOTR');
  assert.ok(F.worthShowing(r));
});

test('two versions of one film are one card; the seed stands for its own group', function () {
  var cat = catalog([
    { id: 'a1', kind: 'movie', title: 'Saga One (2001)', tmdb: '1' },
    { id: 'a2', kind: 'movie', title: 'Saga One 4K (2001)', tmdb: '1', tmdbCollection: COL },
    { id: 'b1', kind: 'movie', title: 'Saga Two (2003)', tmdb: '2', tmdbCollection: COL },
    { id: 'b2', kind: 'movie', title: '|EN| Saga Two (2003)', tmdb: '2', tmdbCollection: COL }
  ]);
  assert.ok(cat.get('a1')._g && cat.get('a1')._g === cat.get('a2')._g, 'fixture: grouped');
  var parts = [{ id: 1, title: 'Saga One', year: 2001, date: '' }, { id: 2, title: 'Saga Two', year: 2003, date: '' }];
  var r = F.of(cat.kinds.movie, cat.get('a2'), parts, { ok: yes, titleKey: tk });
  assert.deepStrictEqual(ids(r), ['a2', 'b2'], 'b2 ("en saga two") sorts before b1 ("saga two") in the same group: first in order');
  assert.strictEqual(r.items.length, 2);
});

test('the viewer gate (hidden, adult, Kids) decides what is listed; the app gate mirrors Cast & crew', function () {
  var cat = catalog([
    { id: 's', kind: 'movie', title: 'One (2001)', group: 'Kids Movies', tmdbCollection: COL },
    { id: 'h', kind: 'movie', title: 'Two (2002)', group: 'Hidden', tmdbCollection: COL },
    { id: 'x', kind: 'movie', title: 'Three (2003)', group: 'Adult 18+', tmdbCollection: COL },
    { id: 'k', kind: 'movie', title: 'Four (2004)', group: 'Kids Movies', tmdbCollection: COL },
    { id: 'u', kind: 'movie', title: 'Five (2005)', group: 'Kids Movies', tmdbCollection: COL, unavailable: true }
  ]);
  var hidden = { 'movie|Hidden': 1 };
  var adult = /(\b(adult|xxx|porn)|18\+|\u0644\u0644\u0643\u0628\u0627\u0631)/i;
  var kids = function (it) { return /Kids/.test(it.group); };
  var gate = function (it) { return !it.unavailable && !CAT.isHidden(it, hidden) && !adult.test(it.group || '') && kids(it); };
  assert.deepStrictEqual(ids(F.of(cat.kinds.movie, cat.get('s'), null, { ok: gate })), ['s', 'k']);
  // Only the seed survives the gate: no page.
  var r = F.of(cat.kinds.movie, cat.get('s'), null, { ok: function (it) { return it.id === 's'; } });
  assert.deepStrictEqual(ids(r), ['s']);
  assert.strictEqual(F.worthShowing(r), false);
  var app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
  var fn = app.slice(app.indexOf('app.franchiseOf = function'), app.indexOf('app.franchiseOf = function') + 500);
  assert.ok(/app\.recOk\(\)/.test(fn) && /ADULT_GROUP\.test/.test(fn) && /catalog\.kinds\.movie/.test(fn));
});

test('missing metadata: no collection, a series, or a film alone in the catalog shows nothing', function () {
  var cat = catalog([
    { id: 'solo', kind: 'movie', title: 'Solo (2001)', tmdbCollection: COL },
    { id: 'plain', kind: 'movie', title: 'Plain (2002)' },
    { id: 'ser', kind: 'series', title: 'Show (2002)', tmdbCollection: COL }
  ]);
  var all = cat.kinds.movie.concat(cat.kinds.series);
  var r = F.of(all, cat.get('solo'), [{ id: 4, title: 'Elsewhere', year: 2009, date: '' }], { ok: yes, titleKey: tk });
  assert.deepStrictEqual(ids(r), ['solo']);
  assert.strictEqual(r.extra, 1);
  assert.strictEqual(F.worthShowing(r), false, 'only itself in the catalog: no row');
  assert.deepStrictEqual(F.of(all, cat.get('plain'), null, {}).items, []);
  assert.deepStrictEqual(F.of(all, cat.get('ser'), null, {}).items, []);
  assert.deepStrictEqual(F.of(all, null, null, {}).items, []);
  assert.deepStrictEqual(F.of(all, { kind: 'movie', tmdbCollection: { id: 'x' } }, null, {}).items, []);
  assert.strictEqual(F.worthShowing(null), false);
});

test('prototype keys in ids, titles and part names are plain data', function () {
  var cat = catalog([
    { id: '__proto__', kind: 'movie', title: '__proto__ (2001)', tmdbCollection: COL },
    { id: 'constructor', kind: 'movie', title: 'constructor (2002)' },
    { id: 'hasOwnProperty', kind: 'movie', title: 'toString (2003)', tmdb: '3' }
  ]);
  var parts = [{ id: 2, title: 'constructor', year: 2002, date: '' }, { id: 3, title: 'valueOf', year: 2003, date: '' },
    { id: 4, title: '__proto__', year: 1999, date: '' }];
  var r = F.of(cat.kinds.movie, cat.get('__proto__'), parts, { ok: yes, titleKey: tk });
  assert.deepStrictEqual(ids(r), ['__proto__', 'constructor', 'hasOwnProperty']);
  assert.strictEqual(r.extra, 1);
  assert.strictEqual({}.polluted, undefined);
  assert.strictEqual(Object.prototype.constructor, Object);
});

test('wiring: script, button, screen, help and EN/AR strings', function () {
  var read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
  var html = read('index.html');
  assert.ok(html.indexOf('js/core/franchise.js') > html.indexOf('js/core/catalog.js'));
  assert.ok(/app\.go\('franchise'/.test(read('js/ui/screen-detail.js')));
  assert.ok(/ITV\.screens\.franchise = function/.test(read('js/ui/screens-browse.js')));
  assert.ok(/franchise: rowsEntry\('help\.screen\.franchise'/.test(read('js/core/keyhelp.js')));
  var en = I.strings ? I.strings.en : null, ar = I.strings ? I.strings.ar : null;
  ['detail.franchise', 'detail.franchiseNoName', 'row.franchise', 'franchise.order', 'franchise.loading', 'franchise.extra', 'franchise.none', 'help.screen.franchise'].forEach(function (k) {
    if (en) {
      assert.ok(en[k], 'en ' + k);
      assert.ok(ar[k] && /[\u0600-\u06FF]/.test(ar[k]) && ar[k] !== en[k], 'real Arabic for ' + k);
    } else assert.ok(read('js/ui/i18n.js').split("'" + k + "'").length === 3, k + ' in EN and AR');
  });
});
