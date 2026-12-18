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

// ---- Review fixes (round 2) ----

test('collection(): an identical request in flight is not sent twice; every asker gets the answer', function () {
  var sent = [], held = [], now = 0;
  var xhr = function () {
    var x = { headers: {}, status: 0, responseText: '' };
    x.open = function (m, url) { x.url = url; };
    x.setRequestHeader = function () {};
    x.getResponseHeader = function () { return null; };
    x.send = function () { sent.push(x.url); held.push(x); };
    return x;
  };
  var cache = { m: {}, get: function (k, cb) { cb(null, cache.m[k] || null); }, set: function (k, v, cb) { cache.m[k] = v; if (cb) cb(null); } };
  var c = new TM.Client({ key: V3, cache: cache, xhr: xhr, now: function () { return now; }, setTimeout: function (fn, ms) { now += ms; fn(); } });
  var got = [];
  c.collection(119, function (e, d) { got.push(['detail', e, d]); });
  c.collection(119, function (e, d) { got.push(['page', e, d]); });
  c.collection('119', function (e, d) { got.push(['again', e, d]); });
  assert.strictEqual(sent.length, 1, 'one request for one collection id while it is in flight');
  held[0].status = 200; held[0].responseText = JSON.stringify(PARTS); held[0].onload();
  assert.deepStrictEqual(got.map(function (g) { return g[0]; }), ['detail', 'page', 'again']);
  got.forEach(function (g) { assert.strictEqual(g[1], null); assert.strictEqual(g[2].parts.length, 4); });
  // After the answer: served from the cache, nothing new sent.
  c.collection(119, function () {});
  assert.strictEqual(sent.length, 1);
  // A failure reaches every waiting asker, and the next ask may try again.
  var errs = [];
  c.collection(77, function (e) { errs.push(e && e.code); });
  c.collection(77, function (e) { errs.push(e && e.code); });
  assert.strictEqual(sent.length, 2);
  held[1].status = 500; held[1].responseText = '{}'; held[1].onload();
  assert.strictEqual(errs.length, 2);
  assert.ok(errs[0] && errs[0] === errs[1]);
  c.collection(77, function () {});
  assert.strictEqual(sent.length, 3, 'nothing stays stuck after a failure');
});

function pageApp(cat, ask) {
  var a = { asked: 0, refreshed: 0, pending: null };
  a.collectionParts = function (coll, done) { a.asked++; if (ask) ask(done); else a.pending = done; };
  a.refreshScreens = function () { a.refreshed++; };
  a.franchiseOf = function (item, parts) { return F.of(cat.kinds.movie, item, parts, { ok: yes, titleKey: tk }); };
  return a;
}
var PAGE_PARTS = [{ id: 1, title: 'Saga One', year: 2001, date: '2001-05-01' }, { id: 2, title: 'Saga Two', year: 2003, date: '2003-05-01' }];

test('collection page: the parts the film page had are reused, no second request', function () {
  var cat = catalog([
    { id: 'a', kind: 'movie', title: 'Saga One (2001)', tmdbCollection: COL },
    { id: 'b', kind: 'movie', title: 'Saga Two (2003)' } // matched by title + year: only the parts know it
  ]);
  var a = pageApp(cat), params = { item: cat.get('a'), parts: PAGE_PARTS };
  var pg = F.page(a, params);
  assert.strictEqual(a.asked, 0, 'no request: the detail page passed its parts');
  assert.ok(pg.show && !pg.wait);
  assert.deepStrictEqual(ids(pg.res), ['a', 'b']);
  F.page(a, params); // a rebuild asks nothing either
  assert.strictEqual(a.asked, 0);
  // The film page passes them on (its own request's answer).
  assert.ok(/app\.go\('franchise', \{ item: item, parts: frState\.item === item \? frState\.parts : null \}\)/.test(fs.readFileSync(path.join(__dirname, '../js/ui/screen-detail.js'), 'utf8')));
});

test('collection page: pending parts never read "none"; a failed request falls back to the films known by id', function () {
  var cat = catalog([
    { id: 'a', kind: 'movie', title: 'Saga One (2001)', tmdbCollection: COL },
    { id: 'b', kind: 'movie', title: 'Saga Two (2003)', tmdbCollection: COL },
    { id: 'c', kind: 'movie', title: 'Saga Three (2005)' }
  ]);
  // Only the seed known while pending: no row, and the empty text is the loading note.
  var solo = catalog([{ id: 'a', kind: 'movie', title: 'Saga One (2001)', tmdbCollection: COL }, { id: 'b', kind: 'movie', title: 'Saga Two (2003)' }]);
  var a0 = pageApp(solo), p0 = { item: solo.get('a') };
  var pg0 = F.page(a0, p0);
  assert.strictEqual(a0.asked, 1);
  assert.ok(pg0.wait && !pg0.show);
  assert.strictEqual(pg0.empty, 'franchise.loading', 'not "No other film of this collection" while the answer is pending');
  a0.pending(null, { id: 119, name: 'S', parts: PAGE_PARTS });
  assert.strictEqual(a0.refreshed, 1);
  var pg0b = F.page(a0, p0);
  assert.ok(pg0b.show && !pg0b.wait);
  assert.deepStrictEqual(ids(pg0b.res), ['a', 'b']);
  // The detail page showed two films (their own collection ids) and its request was still pending:
  // the page asks (coalesced in the client), shows them meanwhile, and keeps them when the request fails.
  var a = pageApp(cat), params = { item: cat.get('a'), parts: null };
  var pg = F.page(a, params);
  assert.ok(pg.wait && pg.show);
  assert.deepStrictEqual(ids(pg.res), ['a', 'b']);
  a.pending({ code: 'net' });
  pg = F.page(a, params);
  assert.ok(!pg.wait && pg.show, 'a failure keeps the films known by id');
  assert.deepStrictEqual(ids(pg.res), ['a', 'b']);
  assert.strictEqual(a.asked, 1);
  // No key: the answer comes at once, nothing is pending.
  var a2 = pageApp(cat, function (done) { done({ code: 'off' }); }), p2 = { item: cat.get('a') };
  var pg2 = F.page(a2, p2);
  assert.ok(!pg2.wait && pg2.show);
  // No collection: nothing asked.
  var a3 = pageApp(cat);
  assert.strictEqual(F.page(a3, { item: cat.get('c') }).show, false);
  assert.strictEqual(a3.asked, 0);
  // The screen uses page() and its empty text.
  var br = fs.readFileSync(path.join(__dirname, '../js/ui/screens-browse.js'), 'utf8');
  var scr = br.slice(br.indexOf('ITV.screens.franchise = function'), br.indexOf('ITV.screens.person = function'));
  assert.ok(/ITV\.franchise\.page\(a, params\)/.test(scr) && /empty = pg\.empty/.test(scr) && /empty: function \(\) \{ return t\(empty\); \}/.test(scr));
  assert.ok(scr.indexOf('collectionParts') < 0, 'the screen never asks TMDB itself');
});

test('same year, mixed dates: a total order whatever the catalog order (A/B/C)', function () {
  // A and C carry TMDB dates, B has none. Comparing dates only when both exist (else titles) made a
  // cycle: A < B (title), B < C (title), C < A (date). Undated films now go after the dated ones.
  var base = [
    { id: 'A', kind: 'movie', title: 'Alpha', year: 2010, tmdb: '11', tmdbCollection: COL },
    { id: 'B', kind: 'movie', title: 'Beta', year: 2010, tmdb: '12' },
    { id: 'C', kind: 'movie', title: 'Gamma', year: 2010, tmdb: '13' }
  ];
  var parts = [{ id: 11, title: 'Alpha', year: 2010, date: '2010-11-01' }, { id: 12, title: 'Beta', year: 2010, date: '' },
    { id: 13, title: 'Gamma', year: 2010, date: '2010-03-01' }];
  var perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  perms.forEach(function (pm) {
    var list = pm.map(function (i) { var o = {}; for (var k in base[i]) o[k] = base[i][k]; return o; });
    var cat = catalog(list);
    assert.deepStrictEqual(ids(F.of(cat.kinds.movie, cat.get('A'), parts, { ok: yes, titleKey: tk })), ['C', 'A', 'B'], 'order ' + pm.join(''));
  });
});

test("a version group's card is the viewer's chosen version (opts.pick), the seed still stands for its own", function () {
  var cat = catalog([
    { id: 'a1', kind: 'movie', title: 'Saga One (2001)', tmdb: '1', tmdbCollection: COL },
    { id: 'b1', kind: 'movie', title: 'Saga Two (2003)', tmdb: '2', tmdbCollection: COL },
    { id: 'b2', kind: 'movie', title: 'Saga Two 4K (2003)', tmdb: '2', tmdbCollection: COL }
  ]);
  var g = cat.get('b1')._g;
  assert.ok(g && g === cat.get('b2')._g, 'fixture: grouped');
  var pick = function (gid) { return gid === g ? 'b2' : ''; };
  assert.deepStrictEqual(ids(F.of(cat.kinds.movie, cat.get('a1'), null, { ok: yes, titleKey: tk })), ['a1', 'b1'], 'no choice: first in order');
  assert.deepStrictEqual(ids(F.of(cat.kinds.movie, cat.get('a1'), null, { ok: yes, titleKey: tk, pick: pick })), ['a1', 'b2']);
  // A chosen version the gate keeps off is not shown: the group's first listed film stands in.
  var gate = function (it) { return it.id !== 'b2'; };
  assert.deepStrictEqual(ids(F.of(cat.kinds.movie, cat.get('a1'), null, { ok: gate, titleKey: tk, pick: pick })), ['a1', 'b1']);
  // Opened from b1, the page's own film stands for its group even when b2 is the chosen one.
  assert.deepStrictEqual(ids(F.of(cat.kinds.movie, cat.get('b1'), null, { ok: yes, titleKey: tk, pick: pick })), ['a1', 'b1']);
  var app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
  var fn = app.slice(app.indexOf('app.franchiseOf = function'), app.indexOf('app.franchiseOf = function') + 700);
  assert.ok(/pick: function \(g\) \{ return app\.lib\.versionFor\(g\); \}/.test(fn));
});

test('detail button: a changed gate (Hide adult, hidden categories) or catalog recomputes the answer', function () {
  var C1 = {}, C2 = {};
  assert.strictEqual(F.stale(null, C1, 's'), true);
  assert.strictEqual(F.stale({ cat: C1, sig: 's' }, C1, 's'), false);
  assert.strictEqual(F.stale({ cat: C1, sig: 's' }, C2, 's'), true, 'another catalog');
  assert.strictEqual(F.stale({ cat: C1, sig: '{}' }, C1, '{"movie|Adult":1}'), true, 'Hide adult turned on');
  var d = fs.readFileSync(path.join(__dirname, '../js/ui/screen-detail.js'), 'utf8');
  assert.ok(/ITV\.franchise\.stale\(st, app\.catalog, app\.gateSig\(\)\)/.test(d), 'the check includes the gate');
  assert.ok(/st\.cat = app\.catalog; st\.sig = app\.gateSig\(\);/.test(d));
  var open = d.slice(d.indexOf('function open(params)'), d.indexOf('function open(params)') + 300);
  assert.ok(/frState\.res = null; frState\.cat = null; frState\.sig = null;/.test(open), 'a new visit recomputes; the parts are kept');
  assert.ok(!/frState\.parts = null/.test(open));
  var app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
  assert.ok(/app\.gateSig = function \(\) \{ return JSON\.stringify\(app\.hidden\(\)\); \};/.test(app));
});
