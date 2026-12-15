// Round 9: local, explainable recommendations (js/core/recommend.js).
var assert = require('assert');
var test = require('node:test');
var C = require('../js/core/catalog.js');
var R = require('../js/core/recommend.js');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');

function mv(id, o) { var it = { id: id, sourceId: 's', kind: 'movie', title: 'Movie ' + id, group: 'Films', url: 'http://x/' + id }; for (var k in o) it[k] = o[k]; return it; }
function catalog(items) { return new C.Catalog(items); }
function lib() { return new L.Library(S.makeStore(S.memoryLs()), 'u' + Math.random()); }
function ids(list) { return list.map(function (x) { return (x.item || x).id; }); }
function watch(l, it, done) { l.addHistory(it); if (done) l.markWatched(it, true); else l.saveProgress(it, 2000, 6000); }

var ITEMS = function () {
  return [
    mv('seed', { genre: 'Drama, Crime', director: 'Ann Lee', cast: 'Ben Ray, Cy Dow', year: 2010, group: 'Films' }),
    mv('dir', { genre: 'Comedy', director: 'Ann Lee', year: 1990, group: 'Other' }),          // same director only
    mv('both', { genre: 'Drama, Crime', director: 'Ann Lee', year: 2011, group: 'Films' }),    // strongest
    mv('genre', { genre: 'Crime', year: 1970, group: 'Other' }),                               // one shared genre
    mv('cast', { genre: 'Horror', cast: 'Cy Dow', group: 'Other' }),                           // shared actor
    mv('cat', { group: 'Films' }),                                                             // same category only
    mv('none', { genre: 'Animation', year: 1950, group: 'Cartoons' }),                         // nothing shared
    mv('adult', { genre: 'Drama', adult: true, group: 'Films' }),
    mv('hidden', { genre: 'Drama, Crime', group: 'Secret' }),
    { id: 'ser', sourceId: 's', kind: 'series', title: 'A Series', group: 'Shows', genre: 'Drama' }
  ];
};

test('similar: scores, reasons, threshold, kinds', function () {
  var cat = catalog(ITEMS()), seed = cat.get('seed');
  var res = R.similar(cat, seed, {});
  assert.strictEqual(res[0].item.id, 'both');
  assert.deepStrictEqual(res[0].why.map(function (w) { return w.k; }).slice(0, 2), ['genre', 'director']);
  assert.strictEqual(res[0].why[0].v, 'Drama, Crime');
  var got = ids(res);
  ['dir', 'genre', 'cast', 'cat'].forEach(function (id) { assert(got.indexOf(id) >= 0, id + ' is similar'); });
  assert(got.indexOf('none') < 0, 'nothing shared: not listed');
  assert(got.indexOf('seed') < 0, 'never the title itself');
  assert(got.indexOf('ser') < 0, 'a movie gets movies');
  // Every pick carries at least one reason, and scores are ordered.
  res.forEach(function (r, i) { assert(r.why.length > 0); if (i) assert(res[i - 1].score >= r.score); });
  // Episodes and channels have no "More like this".
  assert.deepStrictEqual(R.similar(cat, { id: 'l', kind: 'live' }, {}), []);
  assert.deepStrictEqual(R.similar(cat, null, {}), []);
});

test('similar: hidden categories, adult flag and Kids rules come from ok()', function () {
  var cat = catalog(ITEMS()), seed = cat.get('seed');
  var hidden = { 'movie|Secret': 1, __adult: 1 };
  var ok = function (it) { return !C.isHidden(it, hidden); };
  var got = ids(R.similar(cat, seed, { ok: ok }));
  assert(got.indexOf('hidden') < 0 && got.indexOf('adult') < 0);
  // Kids: only categories marked Kids are visible -> nothing from grown-up categories.
  var kids = catalog(ITEMS().concat([mv('k1', { genre: 'Drama', group: 'Kids Movies' }), mv('k2', { genre: 'Crime', group: 'Kids Movies' })]));
  var kh = {};
  kids.groups.movie.forEach(function (g) { if (g.topics.indexOf('kids') < 0) kh['movie|' + g.name] = 1; });
  var kok = function (it) { return !C.isHidden(it, kh); };
  var kres = ids(R.similar(kids, kids.get('k1'), { ok: kok }));
  assert.deepStrictEqual(kres, ['k2']);
});

test('similar: one card per version group, other versions of the seed left out', function () {
  var items = ITEMS().concat([
    mv('v1', { title: 'Heist 2012 1080p', genre: 'Crime', year: 2012, group: 'Films' }),
    mv('v2', { title: 'Heist 2012 4K', genre: 'Crime', year: 2012, group: 'Films' }),
    mv('seedv', { title: 'Movie seed 4K', genre: 'Drama, Crime', director: 'Ann Lee', year: 2010, group: 'Films', tmdb: '77' })
  ]);
  items[0].tmdb = '77';
  var cat = catalog(items);
  assert(cat.get('v1')._g && cat.get('v1')._g === cat.get('v2')._g);
  assert(cat.get('seed')._g && cat.get('seed')._g === cat.get('seedv')._g);
  var got = ids(R.similar(cat, cat.get('seed'), {}));
  assert(got.indexOf('seedv') < 0, 'another version of the same title is not "similar"');
  assert.strictEqual(got.filter(function (id) { return id === 'v1' || id === 'v2'; }).length, 1, 'one card per group');
  // A hidden version never stands in: the visible one is used.
  var only = ids(R.similar(cat, cat.get('seed'), { ok: function (it) { return it.id !== 'v1'; } }));
  assert(only.indexOf('v2') >= 0 && only.indexOf('v1') < 0);
});

test('TMDB collection and TMDB similar ids, own collections', function () {
  var items = ITEMS().concat([mv('p2', { genre: 'Action', year: 2003, group: 'X' }), mv('p3', { genre: 'Action', year: 2005, group: 'Y' })]);
  var cat = catalog(items), seed = cat.get('seed');
  seed.tmdbCollection = { id: 9, name: 'Saga' };
  cat.get('p3').tmdbCollection = { id: 9, name: 'Saga' };
  cat.get('p2').tmdbCollection = { id: 9, name: 'Saga' };
  cat._recIdx = null; // TMDB fields arrived after the index was built: a new catalog rebuilds it
  var sc = R.sameCollection(cat, seed, {});
  assert.deepStrictEqual(ids(sc), ['p2', 'p3'], 'oldest first');
  assert.deepStrictEqual(ids(R.sameCollection(cat, seed, { ok: function (it) { return it.id !== 'p2'; } })), ['p3']);
  var res = R.similar(cat, seed, {});
  var p3 = res.filter(function (x) { return x.item.id === 'p3'; })[0];
  assert(p3 && p3.why[0].k === 'collection' && p3.why[0].v === 'Saga', 'nothing else shared: found through the collection');
  // TMDB "similar" ids
  cat.get('none').tmdb = '555'; cat._recIdx = null;
  seed.tmdbSimilar = [555];
  var r2 = R.similar(cat, seed, {});
  var n = r2.filter(function (x) { return x.item.id === 'none'; })[0];
  assert(n && n.why[0].k === 'tmdb');
  // The viewer's own collection holding both titles
  var info = R.collectionsInfo(cat, [{ id: 'c1', name: 'Weekend', ids: ['seed', 'p2'] }]);
  var r3 = R.similar(cat, seed, { userColl: info.userColl, userLists: info.userLists });
  var p2 = r3.filter(function (x) { return x.item.id === 'p2'; })[0];
  assert(p2.why.some(function (w) { return w.k === 'mine' && w.v === 'Weekend'; }));
});

test('seeds and Because-you-watched rows: empty history, substantial only, reset, exclusions', function () {
  var cat = catalog(ITEMS()), l = lib();
  assert.deepStrictEqual(R.seeds(cat, l, {}), [], 'empty history');
  assert.deepStrictEqual(R.because(cat, l, {}), []);
  assert.deepStrictEqual(R.genres(cat, l, {}), []);
  assert.deepStrictEqual(R.seriesActivity(cat, l, {}), []);
  // Started and abandoned after a minute: not a seed.
  l.addHistory(cat.get('seed')); l.saveProgress(cat.get('seed'), 60, 6000);
  assert.deepStrictEqual(R.seeds(cat, l, {}), []);
  // A quarter watched: a seed.
  l.saveProgress(cat.get('seed'), 1600, 6000);
  assert.deepStrictEqual(ids(R.seeds(cat, l, {})), ['seed']);
  var rows = R.because(cat, l, {});
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].seed.id, 'seed');
  assert(ids(rows[0].items).indexOf('both') === 0);
  // Titles already watched or in progress are not suggested.
  l.addHistory(cat.get('both')); l.markWatched(cat.get('both'), true);
  rows = R.because(cat, l, {});
  assert.deepStrictEqual(ids(R.seeds(cat, l, {})), ['both', 'seed']);
  rows.forEach(function (r) { assert(ids(r.items).indexOf('both') < 0 && ids(r.items).indexOf('seed') < 0); });
  // No title appears in two rows.
  var all = [];
  rows.forEach(function (r) { all = all.concat(ids(r.items)); });
  assert.strictEqual(all.length, all.filter(function (x, i) { return all.indexOf(x) === i; }).length);
  // A hidden seed is never named on Home.
  assert.deepStrictEqual(ids(R.seeds(cat, l, { ok: function (it) { return it.id !== 'both'; } })), ['seed']);
  // Reset: what was watched before no longer drives recommendations; progress stays.
  l.resetRecommendations(false);
  assert.deepStrictEqual(R.seeds(cat, l, {}), []);
  assert.deepStrictEqual(R.because(cat, l, {}), []);
  assert(l.progressOf('seed'));
  clearTimeout(l.timer);
});

test('episodes stand for their series; genres weighted by history', function () {
  var eps = [1, 2, 3].map(function (n) { return { id: 'e' + n, kind: 'episode', title: 'E' + n, season: 1, episode: n, url: 'http://x/e' + n }; });
  var items = ITEMS().concat([
    { id: 'sx', sourceId: 's', kind: 'series', title: 'Crime Show', group: 'Shows', genre: 'Crime, Drama', seasons: [{ season: 1, episodes: eps }] },
    { id: 'sy', sourceId: 's', kind: 'series', title: 'Other Crime', group: 'Shows', genre: 'Crime' },
    { id: 'sz', sourceId: 's', kind: 'series', title: 'Third', group: 'Shows', genre: 'Crime' }
  ]);
  var cat = catalog(items), l = lib();
  watch(l, cat.get('e1'), true);
  assert.deepStrictEqual(ids(R.seeds(cat, l, {})), ['sx']);
  var row = R.because(cat, l, {})[0];
  assert(row && ids(row.items).indexOf('sy') >= 0 && ids(row.items).every(function (id) { return cat.get(id).kind === 'series'; }));
  // Genres: Crime from the series (watched: weight 2) and Drama; a played-only movie adds weight 1.
  l.addHistory(cat.get('genre'));
  var g = R.genres(cat, l, {});
  assert.strictEqual(g[0].genre, 'Crime');
  assert(g.some(function (x) { return x.kind === 'movie' && x.genre === 'Crime'; }));
  g.forEach(function (x) { assert(x.titles >= 1 && x.weight > 0); });
  // Only genres with at least two visible titles are offered, and ok() applies.
  var none = R.genres(cat, l, { ok: function (it) { return it.kind !== 'series' || it.id === 'sx'; } });
  assert(!none.some(function (x) { return x.kind === 'series'; }), 'a genre with one visible series is not offered');
  // Older plays weigh less than recent ones (30-day scale).
  var l2 = lib();
  l2.data.history = [{ id: 'dir', kind: 'movie', ts: Date.now() - 300 * 86400000, group: 'Other', seriesId: '' },
    { id: 'genre', kind: 'movie', ts: Date.now() - 1000, group: 'Other', seriesId: '' }];
  var g2 = R.genres(cat, l2, {});
  var crime = g2.filter(function (x) { return x.genre === 'Crime'; })[0], comedy = g2.filter(function (x) { return x.genre === 'Comedy'; })[0];
  assert(crime && (!comedy || crime.weight > comedy.weight));
  clearTimeout(l.timer); clearTimeout(l2.timer);
});

test('series activity: Up next and Unfinished, loaded and lazily loaded lists', function () {
  var eps = [1, 2, 3].map(function (n) { return { id: 'e' + n, kind: 'episode', title: 'E' + n, season: 1, episode: n, url: 'http://x/e' + n }; });
  var items = [
    { id: 'sx', sourceId: 's', kind: 'series', title: 'Loaded', group: 'Shows', seasons: [{ season: 1, episodes: eps }] },
    { id: 'lazy', sourceId: 's', kind: 'series', title: 'Lazy', group: 'Shows', pid: 7 },  // Xtream: episodes load on demand
    { id: 'hid', sourceId: 's', kind: 'series', title: 'Hidden', group: 'Secret' }
  ];
  var cat = catalog(items), l = lib();
  // Loaded series: episode 1 finished -> next is episode 2, state done.
  watch(l, cat.get('e1'), true);
  var a = R.seriesActivity(cat, l, {});
  assert.strictEqual(a.length, 1);
  assert.strictEqual(a[0].state, 'done'); assert.strictEqual(a[0].next.id, 'e2'); assert.strictEqual(a[0].resume, false);
  // In progress on episode 2 -> state progress, resume.
  l.addHistory(cat.get('e2')); l.saveProgress(cat.get('e2'), 300, 2400);
  a = R.seriesActivity(cat, l, {});
  assert.strictEqual(a[0].state, 'progress'); assert.strictEqual(a[0].next.id, 'e2'); assert(a[0].resume);
  // Xtream series whose episodes are not loaded: kept from history and progress entries alone.
  var lazyEp = { id: 'lazy:e:31', kind: 'episode', seriesId: 'lazy', title: 'x', season: 3, episode: 1 };
  l.addHistory(lazyEp); l.markWatched(lazyEp, true);
  var hidEp = { id: 'hid:e:1', kind: 'episode', seriesId: 'hid', title: 'y', season: 1, episode: 1 };
  l.addHistory(hidEp); l.markWatched(hidEp, true);
  a = R.seriesActivity(cat, l, { ok: function (it) { return it.group !== 'Secret' && !(it.seriesId === 'hid'); } });
  assert.deepStrictEqual(a.map(function (x) { return x.series.id; }), ['lazy', 'sx'], 'newest first, hidden series left out');
  assert.strictEqual(a[0].next, null); assert.strictEqual(a[0].state, 'done');
  assert.deepStrictEqual(a[0].last, { id: 'lazy:e:31', season: 3, episode: 1 });
  // Every episode watched: the series leaves both rows.
  [eps[1], eps[2]].forEach(function (e) { l.addHistory(e); l.markWatched(e, true); });
  a = R.seriesActivity(cat, l, { ok: function (it) { return it.group !== 'Secret'; } });
  assert.deepStrictEqual(a.map(function (x) { return x.series.id; }), ['lazy']);
  // Bounded by limit.
  assert.strictEqual(R.seriesActivity(cat, l, { limit: 1 }).length, 1);
  clearTimeout(l.timer);
});

test('bounded cost on a large catalog', function () {
  var items = [], genres = ['Drama', 'Crime', 'Comedy', 'Action', 'Horror', 'Romance', 'Thriller', 'Family'];
  for (var i = 0; i < 50000; i++) {
    items.push(mv('m' + i, { title: 'Title ' + i, group: 'Group ' + (i % 300), genre: genres[i % 8] + ', ' + genres[(i * 7) % 8], cast: 'Actor ' + (i % 997) + ', Actor ' + (i % 389),
      director: 'Dir ' + (i % 211), year: 1950 + (i % 70) }));
  }
  var cat = catalog(items);
  var t0 = Date.now();
  R.index(cat);
  var idxMs = Date.now() - t0;
  t0 = Date.now();
  var res = R.similar(cat, cat.get('m123'), { limit: 20 });
  var simMs = Date.now() - t0;
  assert.strictEqual(res.length, 20);
  // At most CAND_MAX candidates are scored per title, whatever the catalog size.
  var scored = 0;
  R.similar(cat, cat.get('m123'), { ok: function () { scored++; return true; } });
  assert(scored <= R.CAND_MAX, 'scored ' + scored);
  console.log('50k titles: index ' + idxMs + ' ms, similar ' + simMs + ' ms, candidates ' + scored);
  assert(idxMs < 3000 && simMs < 1000);
});

test('suggest() honours the recommendation reset', function () {
  var cat = catalog(ITEMS()), l = lib();
  l.addHistory(cat.get('seed'));
  assert(R.suggest(cat, l, {}).length > 0);
  l.resetRecommendations(false);
  assert.deepStrictEqual(R.suggest(cat, l, {}), []);
  clearTimeout(l.timer);
});

// Review fix: TMDB fields arrive after the index is built (enrichment when a detail page opens). The app
// calls indexLate() after each fill; the index is never reset by the app.
test('titles enriched after the index was built join the TMDB collection and TMDB id lists', function () {
  var T = require('../js/core/tmdb.js');
  var cat = catalog([mv('a', { title: 'Alpha', year: 2001, group: 'G1' }), mv('b', { title: 'Beta', year: 2009, group: 'G2' }), mv('c', { title: 'Gamma', year: 1950, group: 'G3' })]);
  while (!R.prepare(cat, 1)) { /* idle slices, as the app builds it */ }
  assert(R.ready(cat));
  var a = cat.get('a'), b = cat.get('b');
  T.fill(a, { id: 101, collection: { id: 9, name: 'Saga' }, similar: [102] }); R.indexLate(cat, a);
  T.fill(b, { id: 102, collection: { id: 9, name: 'Saga' }, similar: [101] }); R.indexLate(cat, b);
  // b's pages, before a's "More like this" was ever opened.
  assert.deepStrictEqual(ids(R.sameCollection(cat, b, {})), ['a']);
  var sim = R.similar(cat, b, {});
  var hit = sim.filter(function (x) { return x.item.id === 'a'; })[0];
  assert(hit, 'a is found through the collection / TMDB similar id');
  assert.deepStrictEqual(hit.why.slice(0, 2).map(function (w) { return w.k; }), ['collection', 'tmdb']);
  // Calling it again (another visit, or the slices reaching an enriched title) adds nothing twice.
  R.indexLate(cat, a); R.indexLate(cat, b); R.similar(cat, a, {}); R.sameCollection(cat, a, {});
  assert.strictEqual(cat._recIdx.coll[9].length, 2);
  assert.strictEqual(cat._recIdx.tmdb['movie|101'].length, 1);
  // Enriched before the slices reached it: indexed once, by the slices.
  var cat2 = catalog([mv('x', { year: 2001 }), mv('y', { year: 2002 }), mv('z', { year: 2003 })]);
  R.prepare(cat2, 1);
  var z = cat2.get('z');
  T.fill(z, { id: 7, collection: { id: 3, name: 'S' } }); R.indexLate(cat2, z);
  while (!R.prepare(cat2, 1)) { /* rest of the slices */ }
  assert.strictEqual(cat2._recIdx.coll[3].length, 1);
  assert.strictEqual(cat2._recIdx.tmdb['movie|7'].length, 1);
  // Never builds the index itself (no index yet: nothing to do).
  var cat3 = catalog([mv('q')]);
  R.indexLate(cat3, cat3.get('q'));
  assert.strictEqual(cat3._recIdx, undefined);
});
