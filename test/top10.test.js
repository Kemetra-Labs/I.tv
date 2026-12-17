// Top 10, honestly (creative-motion council idea 7): cleaned provider ratings nominate at
// most 30 candidates, TMDB verifies with vote_count >= 5, one source ranks the row, and
// weak coverage hides it. Pure ranking first, then the Home wiring as static checks (the
// pattern the other UI tests use; nothing here opens a browser or a network).
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var T = require('../js/core/top10.js');
var I = require('../js/ui/i18n.js');
function read(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }

var seq = 0;
function item(over) {
  seq++;
  var it = { id: 's:m:' + seq, kind: 'movie', title: 'Film ' + seq, group: 'Movies',
    logo: 'http://img.example/p' + seq + '.jpg', year: 2000 + (seq % 20), rating: 8 };
  Object.keys(over || {}).forEach(function (k) { it[k] = over[k]; });
  return it;
}
function films(n, rating) {
  var out = [];
  for (var i = 0; i < n; i++) out.push(item({ rating: rating == null ? 9 - i * 0.1 : rating, title: 'F' + i }));
  return out;
}

test('cleanRating: only a real 0-10 rating survives, nothing is rescaled or invented', function () {
  assert.strictEqual(T.cleanRating(8.36), 8.4);
  assert.strictEqual(T.cleanRating('7.5'), 7.5);
  assert.strictEqual(T.cleanRating(10), 10);
  [0, -1, 10.1, 85, 100, NaN, Infinity, '', '  ', 'abc', null, undefined, {}, []].forEach(function (v) {
    assert.strictEqual(T.cleanRating(v), 0, JSON.stringify(v));
  });
});

test('candidates: rating, known year and poster are all required', function () {
  var good = item({ rating: 9 });
  var pool = T.candidates([good,
    item({ rating: 0 }), item({ rating: 85 }), item({ year: 0, _y: 0 }),
    item({ year: 0, _y: 2015, rating: 8.5 }),           // year parsed from the title counts
    item({ logo: '' }), item({ logo: '   ' }), item({ kind: 'live' }), item({ kind: 'episode' }),
    item({ adult: 1, rating: 9.9 }), item({ unavailable: true, rating: 9.8 })]);
  assert.deepStrictEqual(pool.map(function (e) { return e.item; }), [good, pool[1].item]);
  assert.strictEqual(pool[1].year, 2015);
});

test('candidates: the ok rule (hidden, Kids, blocked) is honoured', function () {
  var hidden = item({ rating: 9.9, group: 'Secret' });
  var pool = T.candidates([hidden, item({ rating: 8 })],
    { ok: function (it) { return it.group !== 'Secret'; } });
  assert.strictEqual(pool.length, 1);
  assert.notStrictEqual(pool[0].item, hidden);
});

test('candidates: one entry per version group, the best-rated copy stands for the work', function () {
  var pool = T.candidates([
    item({ _g: 'g1', rating: 7.0, title: 'Same (2010) HD' }),
    item({ _g: 'g1', rating: 8.2, title: 'Same (2010) 4K' }),
    item({ _g: 'g1', rating: 8.2, title: 'Same (2010) FHD', _q: 3 }),
    item({ rating: 6, title: 'Other' })]);
  assert.strictEqual(pool.length, 2);
  assert.strictEqual(pool[0].item.title, 'Same (2010) FHD'); // rating tie: higher quality copy
  assert.strictEqual(pool[0].rating, 8.2);
});

test('candidates: the same TMDB work from two sources shows once; pool is capped at 30', function () {
  var a = item({ rating: 9, tmdb: 42 }), b = item({ rating: 8.9, tmdbId: 42 });
  var pool = T.candidates([a, b].concat(films(40)));
  assert.strictEqual(pool.length, T.POOL);
  assert.strictEqual(pool.filter(function (e) { return e.item === a || e.item === b; }).length, 1);
});

test('providerTop: ten or nothing -- weak coverage hides the row', function () {
  assert.deepStrictEqual(T.providerTop(T.candidates(films(9))), []);
  assert.deepStrictEqual(T.providerTop([]), []);
  var top = T.providerTop(T.candidates(films(12)));
  assert.strictEqual(top.length, 10);
  assert.strictEqual(top[0].source, 'provider');
  assert(top[0].rating >= top[9].rating);
});

test('verifiedTop: vote_count >= 5 or it does not verify; ten verified or no TMDB row', function () {
  var pool = T.candidates(films(12));
  var found = {};
  pool.forEach(function (e, i) { found[e.item.id] = { rating: 6 + i * 0.1, voteCount: 100 }; });
  found[pool[11].item.id] = { rating: 9.9, voteCount: 4 };   // thin: never verifies
  found[pool[10].item.id] = { rating: 9.8 };                  // no count: never verifies
  var top = T.verifiedTop(pool, found);
  assert.strictEqual(top.length, 10);
  assert.strictEqual(top[0].source, 'tmdb');
  assert.strictEqual(top[0].item, pool[9].item);              // re-ranked by TMDB, not provider
  assert(top.every(function (e) { return e.voteCount >= T.MIN_VOTES; }));
  delete found[pool[0].item.id];                              // now only nine verify
  assert.deepStrictEqual(T.verifiedTop(pool, found), []);     // caller keeps the provider row
});

test('verifiedTop: a junk TMDB rating cannot verify, ties go to more votes', function () {
  var pool = T.candidates(films(11));
  var found = {};
  pool.forEach(function (e) { found[e.item.id] = { rating: 8, voteCount: 10 }; });
  found[pool[0].item.id] = { rating: 85, voteCount: 9999 };
  found[pool[1].item.id] = { rating: 8, voteCount: 5000 };
  var top = T.verifiedTop(pool, found);
  assert.strictEqual(top.length, 10);
  assert.strictEqual(top[0].item, pool[1].item);
  assert(!top.some(function (e) { return e.item === pool[0].item; }));
});

test('ranking is deterministic whatever order the catalog arrived in', function () {
  var list = films(15, 8); // every rating equal: year, then title, then id decide
  var a = T.candidates(list).map(function (e) { return e.item.id; });
  var b = T.candidates(list.slice().reverse()).map(function (e) { return e.item.id; });
  assert.deepStrictEqual(a, b);
});

test('i18n: the row names its source in English and Arabic', function () {
  ['row.top10', 'row.top10Provider', 'row.top10Tmdb', 'top10.hero', 'top10.srcProvider', 'top10.srcTmdb']
    .forEach(function (k) {
      assert(I.strings.en[k], 'missing English ' + k);
      assert(I.strings.ar[k], 'missing Arabic ' + k);
    });
  assert(/provider/.test(I.strings.en['row.top10Provider']));
  assert(/TMDB/.test(I.strings.en['row.top10Tmdb']) && /TMDB/.test(I.strings.ar['row.top10Tmdb']));
  assert.strictEqual(Object.keys(I.strings.en).length, Object.keys(I.strings.ar).length);
});

test('wiring: bounded enrichment, adult showcase rule, private cache-only, hideable row', function () {
  var app = read('js/app.js'), browse = read('js/ui/screens-browse.js'),
    settings = read('js/ui/screen-settings.js'), html = read('index.html'), css = read('css/app.css');
  assert(html.indexOf('src="js/core/top10.js"') > 0, 'core module loads');
  assert(/app\.top10 = function/.test(app));
  assert(/ITV\.top10\.candidates\(app\.catalog\.kinds\.movie\.concat\(app\.catalog\.kinds\.series\)/.test(app),
    'candidates from movies and series only');
  assert(/ADULT_GROUP\.test\(it\.group/.test(app), 'adult-named categories refused for the showcase');
  assert(/cacheOnly: app\.isPrivate\(\)/.test(app.slice(app.indexOf('app.top10'))), 'private session sends nothing');
  assert(/flying < 4/.test(app), 'lookups throttled under the TMDB queue cap');
  assert(!/kinds\.live/.test(app.slice(app.indexOf('app.top10'), app.indexOf('app.top10') + 2000)), 'no live channels');
  assert(/isHomeRowHidden\('top10'\)/.test(browse), 'row respects the Home-row setting');
  assert(/type: 'top10'/.test(browse) && /top10-rank/.test(browse) && /top10-rating/.test(browse));
  assert(/\['top10', 'row\.top10'\]/.test(settings), 'Settings can hide the row');
  assert(/\.top10-rank \{[^}]*font-size: 200px/.test(css), 'huge numeral');
  assert(css.indexOf('#ffb347') >= 0 && !/\.top10[^{]*\{[^}]*#ffb347/.test(css), 'star is not the favorite amber');
});
