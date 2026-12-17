// Lane E1: cast and crew discovery. The TMDB credits kept from the details answer, one person's
// filmography (fake XHR, no network), and the catalog-only matching of js/core/people.js.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var TM = require('../js/core/tmdb.js');
var P = require('../js/core/people.js');
var CAT = require('../js/core/catalog.js');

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
var DETAILS = { id: 27205, overview: 'x', release_date: '2010-07-15', genres: [],
  credits: { cast: [{ id: 6193, name: 'Leonardo DiCaprio' }, { id: 6193, name: 'Leonardo DiCaprio' }, { name: 'No Id' }, { id: -4, name: 'Bad' }, { id: 24045, name: 'Joseph Gordon-Levitt' }],
    crew: [{ id: 525, name: 'Christopher Nolan', job: 'Director' }, { id: 9, name: 'Someone', job: 'Producer' }] } };
function handler(url) {
  if (/search\/movie/.test(url)) return { status: 200, body: { results: [{ id: 27205, title: 'Inception', release_date: '2010-07-15' }] } };
  if (/movie\/27205/.test(url)) return { status: 200, body: DETAILS };
  if (/person\/525\?/.test(url)) return { status: 200, body: { id: 525, name: 'Christopher Nolan', combined_credits: {
    crew: [{ id: 27205, media_type: 'movie', title: 'Inception', release_date: '2010-07-15', job: 'Director', popularity: 90 }, { id: 1, media_type: 'movie', title: 'Edit', release_date: '2000-01-01', job: 'Editor', popularity: 99 },
      { id: 77, media_type: 'movie', title: 'Adult', adult: true, release_date: '2001-01-01', job: 'Director' }],
    cast: [{ id: 27205, media_type: 'movie', title: 'Inception', release_date: '2010-07-15', popularity: 90 }, { id: 5, media_type: 'tv', name: 'Show', first_air_date: '2015-05-05', popularity: 10 }, { id: 6, media_type: 'person', name: 'Odd' }] } } };
  return { status: 404 };
}

test('details keep bounded cast and directors with person ids only', function () {
  var w = world(handler), got;
  w.client().lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e, d) { got = d; });
  assert.deepStrictEqual(got.people, { cast: [{ id: 6193, name: 'Leonardo DiCaprio' }, { id: 24045, name: 'Joseph Gordon-Levitt' }], dir: [{ id: 525, name: 'Christopher Nolan' }] });
  assert.strictEqual(got.director, 'Christopher Nolan');
  var item = { kind: 'movie', title: 'Inception' };
  assert.ok(TM.fill(item, got).indexOf('tmdbPeople') >= 0);
  assert.strictEqual(item.director, 'Christopher Nolan');
  var provider = { kind: 'movie', director: 'Provider Name' };
  TM.fill(provider, got);
  assert.strictEqual(provider.director, 'Provider Name', 'the provider text is never overwritten');
});

test('an answer saved before credits were kept is asked again once; a private session keeps it', function () {
  var w = world(handler), n = 0;
  var key = TM.cacheKey({ kind: 'movie', title: 'Inception', year: 2010 }, 'en-US');
  w.cache.m[key] = { ts: 0, data: { id: 27205, title: 'Inception' } };
  var c = w.client(), got;
  c.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e, d) { got = d; }, { cacheOnly: true });
  assert.strictEqual(w.sent.length, 0); assert.strictEqual(got.id, 27205);
  c.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e, d) { got = d; });
  assert.ok(w.sent.length > 0 && got.people, 'refreshed with credits');
  n = w.sent.length;
  c.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function () {});
  assert.strictEqual(w.sent.length, n, 'and cached now');
});

test('person(): one request, filmography bounded and cleaned, cached, private session reads only', function () {
  var w = world(handler), got;
  var c = w.client();
  c.person(525, function (e, d) { got = d; });
  assert.strictEqual(w.sent.length, 1);
  assert.ok(/person\/525\?append_to_response=combined_credits/.test(w.sent[0]) && /api_key=/.test(w.sent[0]));
  assert.strictEqual(got.name, 'Christopher Nolan');
  assert.deepStrictEqual(got.credits.map(function (x) { return x.kind + '|' + x.id + '|' + x.role; }), ['movie|27205|director', 'series|5|cast']);
  c.person('525', function (e, d) { got = d; });
  assert.strictEqual(w.sent.length, 1, 'cached');
  var w2 = world(handler), err;
  w2.client().person(525, function (e) { err = e; }, { cacheOnly: true });
  assert.strictEqual(err.code, 'skipped'); assert.strictEqual(w2.sent.length, 0); assert.deepStrictEqual(w2.cache.m, {});
  ['0', 'x', '1;2', '', -3].forEach(function (bad) { var e2; w2.client().person(bad, function (e) { e2 = e; }); assert.strictEqual(e2.code, 'bad'); });
  var w3 = world(function () { return { status: 404 }; }), r3 = 'unset';
  w3.client().person(99, function (e, d) { r3 = d; });
  assert.strictEqual(r3, null);
});

test('split and of: names, roles, order, bounds', function () {
  assert.deepStrictEqual(P.split('A B, C D ; a b / ، E F|x'), ['A B', 'C D', 'E F']);
  var item = { director: 'Prov Dir', cast: 'Leonardo DiCaprio, Prov Actor', tmdbPeople: { dir: [{ id: 525, name: 'Christopher Nolan' }], cast: [{ id: 6193, name: 'Leonardo DiCaprio' }] } };
  assert.deepStrictEqual(P.of(item), [{ name: 'Christopher Nolan', id: 525, role: 'dir' }, { name: 'Prov Dir', id: 0, role: 'dir' }, { name: 'Leonardo DiCaprio', id: 6193, role: 'cast' }, { name: 'Prov Actor', id: 0, role: 'cast' }]);
  assert.deepStrictEqual(P.of(null), []);
  var many = []; for (var i = 0; i < 40; i++) many.push('Person Number ' + i);
  assert.strictEqual(P.of({ cast: many.join(', ') }).length, P.NAMES_MAX);
});

function mk(id, kind, title, extra) { var it = { id: id, kind: kind, title: title, group: 'G' }; for (var k in (extra || {})) it[k] = extra[k]; return it; }
function run(items, person, ok) { return P.titlesFor(items, person, { ok: ok, titleKey: function (it) { return CAT.titleKey(it).title; } }); }

test('titlesFor: evidence rules, no guessing', function () {
  var items = [
    mk('a', 'movie', 'Inception', { year: 2010 }),                       // credit by title + year
    mk('b', 'movie', 'Inception 2', { year: 2014, tmdb: '999' }),         // other work
    mk('c', 'movie', 'Whatever', { tmdb: '27205' }),                     // credit by TMDB id, no title likeness
    mk('d', 'movie', 'Inception', { year: 2010, tmdb: '555' }),          // same title+year but another TMDB id: never
    mk('e', 'movie', 'Inception'),                                       // no year: the title alone is not enough
    mk('f', 'series', 'Show', { year: 2015 }),                           // series credit by title + year
    mk('g', 'series', 'Inception', { year: 2010 }),                      // another kind than the credit
    mk('h', 'movie', 'Provider Film', { year: 2001, director: 'Christopher Nolan' }),
    mk('i', 'movie', 'Named', { year: 2002, cast: 'Christopher Nolan Jr, X' }), // a name inside a longer name is not a match
    mk('j', 'movie', 'Enriched', { year: 2003, tmdbPeople: { cast: [{ id: 525, name: 'Chris N' }], dir: [] } }),
    mk('k', 'live', 'Inception', { year: 2010 })
  ];
  var credits = [{ kind: 'movie', id: 27205, title: 'Inception', year: 2010, role: 'director' }, { kind: 'series', id: 5, title: 'Show', year: 2015, role: 'cast' },
    { kind: 'movie', id: 31, title: 'Not Here', year: 2005, role: 'cast' }];
  var r = run(items, { name: 'Christopher Nolan', id: 525, credits: credits });
  assert.deepStrictEqual(r.movies.map(function (x) { return x.id; }), ['a', 'j', 'h', 'c'], 'newest first, no year last');
  assert.deepStrictEqual(r.series.map(function (x) { return x.id; }), ['f']);
  assert.strictEqual(r.why.a, 'dir'); assert.strictEqual(r.why.f, 'cast'); assert.strictEqual(r.why.h, 'dir'); assert.strictEqual(r.why.j, 'cast');
  assert.strictEqual(r.extra, 1, 'one credit has no title in the catalog: counted, not listed');
  // deterministic: independent of the input order
  var again = run(items.slice().reverse(), { name: 'Christopher Nolan', id: 525, credits: credits });
  assert.deepStrictEqual(again.movies.map(function (x) { return x.id; }), r.movies.map(function (x) { return x.id; }));
});

test('titlesFor: without credits only the provider text and enrichment answer; the gate always wins', function () {
  var items = [mk('a', 'movie', 'A', { year: 2000, cast: 'Some Actor, Other' }), mk('b', 'movie', 'B', { year: 2001, cast: 'some actor' }), mk('c', 'series', 'C', { year: 2002, director: 'Some Actor' })];
  var r = run(items, { name: 'Some Actor' });
  assert.deepStrictEqual(r.movies.map(function (x) { return x.id; }), ['b', 'a']);
  assert.deepStrictEqual(r.series.map(function (x) { return x.id; }), ['c']);
  assert.strictEqual(r.extra, 0);
  var gated = run(items, { name: 'Some Actor' }, function (it) { return it.id !== 'a'; });
  assert.deepStrictEqual(gated.movies.map(function (x) { return x.id; }), ['b']);
  assert.deepStrictEqual(run(items, {}).movies, []);
  assert.deepStrictEqual(run(items, { name: 'Nobody At All' }).movies, []);
  var big = []; for (var i = 0; i < 200; i++) big.push(mk('m' + i, 'movie', 'T' + i, { year: 1990 + (i % 30), cast: 'Star' }));
  assert.strictEqual(run(big, { name: 'Star' }).movies.length, P.LIST_MAX);
});

test('wiring: the person screen, the detail button, help and i18n exist in both languages', function () {
  var read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
  assert.ok(/ITV\.screens\.person = /.test(read('js/ui/screens-browse.js')));
  assert.ok(/app\.go\('person'/.test(read('js/ui/screen-detail.js')));
  assert.ok(/person: rowsEntry/.test(read('js/core/keyhelp.js')));
  assert.ok(/js\/core\/people\.js/.test(read('index.html')));
  var app = read('js/app.js');
  assert.ok(/app\.personTitles = /.test(app) && /cacheOnly: app\.isPrivate\(\)/.test(app.slice(app.indexOf('app.personCredits'))), 'a private session never asks TMDB');
  var I = require('../js/ui/i18n.js');
  ['detail.people', 'people.title', 'people.dir', 'person.movies', 'person.series', 'person.dir', 'person.cast', 'person.none', 'person.loading', 'person.extra', 'person.noKey', 'help.screen.person'].forEach(function (k) {
    assert.ok(I.strings.en[k] && I.strings.ar[k], k);
  });
});

test('review fixes: a failed credits refresh serves the saved answer; a same-name person is not linked; held but gated credits are not "missing"', function () {
  var w = world(function () { return { status: 500 }; });
  var key = TM.cacheKey({ kind: 'movie', title: 'Inception', year: 2010 }, 'en-US');
  w.cache.m[key] = { ts: 0, data: { id: 27205, title: 'Inception' } };
  var got, e;
  w.client().lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (er, d) { e = er; got = d; });
  assert.strictEqual(e, null); assert.strictEqual(got.id, 27205);
  var items = [mk('a', 'movie', 'A', { year: 2000, cast: 'Chris Evans', tmdbPeople: { cast: [{ id: 111, name: 'Chris Evans' }], dir: [] } }),
    mk('b', 'movie', 'B', { year: 2001, tmdb: '31', cast: 'x' })];
  var r = run(items, { name: 'Chris Evans', id: 222, credits: [{ kind: 'movie', id: 31, title: 'B', year: 2001, role: 'cast' }] }, function (it) { return it.id !== 'b'; });
  assert.deepStrictEqual(r.movies, [], 'another person with the same name, and a gated title');
  assert.strictEqual(r.extra, 0);
});
