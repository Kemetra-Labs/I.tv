// Round 5: search (Arabic normalization, typos, transliteration), quality versions, sort and filter.
var assert = require('assert');
var test = require('node:test');
var CAT = require('../js/core/catalog.js'), XT = require('../js/core/xtream.js');

function mv(id, title, extra) {
  var o = { id: id, kind: 'movie', title: title, group: 'Movies', url: 'http://h/' + id + '.mp4' };
  for (var k in extra || {}) o[k] = extra[k];
  return o;
}
function titles(list) { return list.map(function (i) { return i.title; }); }

test('search: Arabic normalization finds the other spellings', function () {
  var c = new CAT.Catalog([mv('a', 'مؤسسة السينما'), mv('b', 'الجزيرة الوثائقية'), mv('c', 'رئيس التحرير'), mv('d', 'کتاب الحیاة'), mv('e', 'فيلم 42'),
    { id: 'l1', kind: 'live', title: 'جزيرة الكنز', group: 'Kids', url: 'http://h/l1.ts' }]);
  assert.deepStrictEqual(titles(c.search('موسسة')), ['مؤسسة السينما']);
  assert.deepStrictEqual(titles(c.search('رييس')), ['رئيس التحرير']);
  assert.deepStrictEqual(titles(c.search('كتاب الحياة')), ['کتاب الحیاة']);
  assert.deepStrictEqual(titles(c.search('فيلم ٤٢')), ['فيلم 42']);
  // With or without the article: both titles, the one that starts with the query first.
  assert.deepStrictEqual(titles(c.search('الجزيرة')), ['الجزيرة الوثائقية', 'جزيرة الكنز']);
  assert.deepStrictEqual(titles(c.search('جزيرة')), ['جزيرة الكنز', 'الجزيرة الوثائقية']);
  assert.deepStrictEqual(titles(c.search('الوثائقية')), ['الجزيرة الوثائقية']);
  assert.strictEqual(c.search('ال').length, 5); // typing the article alone still matches as text (السينما, التحرير...)
});

test('search: typos rank below exact and prefix matches, bounded by length', function () {
  var c = new CAT.Catalog([mv('1', 'Inception (2010)'), mv('2', 'The Matrix (1999)'), mv('3', 'Interception Files'), mv('4', 'Matrix Reloaded'),
    mv('5', 'Avatar'), mv('6', 'Avatars of Light'), mv('7', 'مسلسل الهيبة'), mv('8', 'Cat'), mv('9', 'Cut')]);
  assert.deepStrictEqual(titles(c.search('incepton')), ['Inception (2010)']);       // 1 edit at 8 letters
  assert.deepStrictEqual(titles(c.search('matirx')), ['The Matrix (1999)', 'Matrix Reloaded']); // swap
  assert.deepStrictEqual(titles(c.search('matrix')).slice(0, 2), ['Matrix Reloaded', 'The Matrix (1999)']); // exact: prefix first
  assert.deepStrictEqual(titles(c.search('the matirx')), ['The Matrix (1999)']);
  assert.deepStrictEqual(titles(c.search('مسلسال')), ['مسلسل الهيبة']);
  assert.deepStrictEqual(c.search('cxt').length, 0);                 // 3 letters: no typo tolerance
  assert.deepStrictEqual(titles(c.search('avatr')), ['Avatar', 'Avatars of Light']); // exact distance first
  // Exact results come first, then typos.
  var r = titles(c.search('avatar'));
  assert.deepStrictEqual(r, ['Avatar', 'Avatars of Light']);
  assert.deepStrictEqual(c.search('incepton', { fuzzy: false }), []);
  // A word still being typed with a typo (5+ letters) matches the start of a longer word.
  assert.deepStrictEqual(titles(c.search('reloda')), ['Matrix Reloaded']);
  assert.deepStrictEqual(c.search('zzzzzz'), []);
  // Hidden categories and kinds still apply to typo matches.
  assert.deepStrictEqual(c.search('incepton', { hidden: { 'movie|Movies': 1 } }), []);
  assert.deepStrictEqual(c.search('incepton', { kinds: { live: 1 } }), []);
  // The word index is built in idle slices; a search finishes it if needed.
  var d = new CAT.Catalog([mv('1', 'Inception'), mv('2', 'Gladiator'), mv('3', 'Titanic')]);
  assert.strictEqual(d.prepareSearch(1), false);
  assert.strictEqual(d.prepareSearch(1), false);
  assert.strictEqual(d.prepareSearch(1), true);
  assert.deepStrictEqual(titles(d.search('titanik')), ['Titanic']);
});

test('search: Arabic <-> Latin transliteration only when asked, ranked last', function () {
  var c = new CAT.Catalog([mv('1', 'مسلسل الهيبة'), mv('2', 'Mosalsal Night'), mv('3', 'قناة الجزيرة'), mv('4', 'Al Jazeera Documentary'), mv('5', 'فيلم')]);
  assert.deepStrictEqual(titles(c.search('mosalsal')), ['Mosalsal Night']);
  assert.deepStrictEqual(titles(c.search('mosalsal', { translit: true })), ['Mosalsal Night', 'مسلسل الهيبة']);
  assert.deepStrictEqual(titles(c.search('al jazeera', { translit: true })), ['Al Jazeera Documentary', 'قناة الجزيرة']);
  assert.deepStrictEqual(titles(c.search('الجزيرة', { translit: true })), ['قناة الجزيرة', 'Al Jazeera Documentary']);
  assert.deepStrictEqual(titles(c.search('مسلسل', { translit: true })), ['مسلسل الهيبة', 'Mosalsal Night']);
  assert.deepStrictEqual(titles(c.search('fi', { translit: true })), []); // too short a skeleton: nothing loose
});

test('versions: grouped only on sufficient evidence', function () {
  var c = new CAT.Catalog([
    mv('a', 'Inception (2010) 4K'), mv('b', 'AR: Inception (2010) FHD'), mv('c', 'Inception 2010'),         // same base + year: one group
    mv('d', 'Dune'), mv('e', 'Dune HD'),                                                                       // no year: never grouped
    mv('f', 'Heat (1995)'), mv('g', 'Heat (1986)'),                                                            // years differ: not grouped
    mv('h', 'Solaris (1972)'), mv('i', 'Solaris (2002)', { year: 2002 }),
    { id: 's1', kind: 'series', title: 'Inception (2010)', group: 'S' },                                     // other kind: not grouped
    mv('j', 'Crash (2004)', { tmdb: '1640' }), mv('k', 'Crash (2004) HD', { tmdb: '9999' }),                    // same title + year, TMDB ids differ: not grouped
    mv('l', 'Le Fabuleux Destin (2001)', { tmdb: '194' }), mv('m', 'Amelie FHD', { tmdb: '194' }),               // same provider TMDB id: grouped
    mv('n', 'Ghost (1990)', { year: 1990 }), mv('o', 'Ghost', { year: 1990 })                                  // provider year field counts as a year
  ]);
  var g = function (id) { return c.get(id)._g || ''; };
  assert(g('a') && g('a') === g('b') && g('a') === g('c'));
  assert.strictEqual(g('d'), ''); assert.strictEqual(g('e'), '');
  assert.strictEqual(g('f'), ''); assert.strictEqual(g('g'), '');
  assert.strictEqual(g('h'), ''); assert.strictEqual(g('i'), '');
  assert.strictEqual(g('s1'), '');
  assert.strictEqual(g('j'), ''); assert.strictEqual(g('k'), '');
  assert(g('l') && g('l') === g('m'));
  assert(g('n') && g('n') === g('o'));
  assert.strictEqual(c.variantGroups, 3);
  assert.strictEqual(c.variantExtra, 4);
  // Every version keeps its own id and stays addressable.
  ['a', 'b', 'c'].forEach(function (id) { assert.strictEqual(c.get(id).id, id); });
  assert.deepStrictEqual(c.variantsOf(c.get('b')).map(function (x) { return x.id; }), ['a', 'b', 'c']);
  assert.deepStrictEqual(c.variantsOf(c.get('d')).map(function (x) { return x.id; }), ['d']);
  // Grids show one card per group: the first one the (already filtered) list holds.
  assert.deepStrictEqual(c.collapse(c.kinds.movie).map(function (x) { return x.id; }), ['a', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'n']);
  assert.deepStrictEqual(c.collapse([c.get('c'), c.get('b')]).map(function (x) { return x.id; }), ['c']);
  // Group ids are stable across rebuilds and do not depend on order.
  var c2 = new CAT.Catalog([mv('c', 'Inception 2010'), mv('b', 'AR: Inception (2010) FHD')]);
  assert.strictEqual(c2.get('b')._g, g('b'));
  // Parsed metadata on the titles.
  assert.deepStrictEqual([c.get('a')._q, c.get('b')._q, c.get('b')._lang, c.get('a')._y], [4, 3, ['AR'], 2010]);
  // Hidden versions are filtered before collapsing: a visible version stands in for the group.
  var hidden = { 'movie|Movies': 1 };
  var mixed = new CAT.Catalog([mv('x1', 'Film (2001) 4K'), { id: 'x2', kind: 'movie', title: 'Film (2001)', group: 'Other', url: 'u' }]);
  var vis = mixed.kinds.movie.filter(function (it) { return !CAT.isHidden(it, hidden); });
  assert.deepStrictEqual(mixed.collapse(vis).map(function (x) { return x.id; }), ['x2']);
});

test('versions: provider TMDB ids come from Xtream lists when present', function () {
  var src = { id: 'x', server: 'http://p', user: 'u', pass: 'p' };
  assert.strictEqual(XT.normalizeVod(src, { stream_id: 1, name: 'A', tmdb: '603' }, {}).tmdb, '603');
  assert.strictEqual(XT.normalizeVod(src, { stream_id: 1, name: 'A', tmdb_id: 603 }, {}).tmdb, '603');
  assert.strictEqual(XT.normalizeVod(src, { stream_id: 1, name: 'A', tmdb: 'http://evil' }, {}).tmdb, '');
  assert.strictEqual(XT.normalizeVod(src, { stream_id: 1, name: 'A', tmdb: '0' }, {}).tmdb, '');
  assert.strictEqual(XT.normalizeSeries(src, { series_id: 2, name: 'S', tmdb: '1399' }, {}).tmdb, '1399');
  // Kept through the cache.
  assert.strictEqual(CAT.serialize([mv('a', 'A', { tmdb: '603' })])[0].tmdb, '603');
});

test('sort and filter: only what the list has data for', function () {
  var list = [];
  for (var i = 0; i < 10; i++) list.push(mv('m' + i, 'Film ' + i + (i < 6 ? ' (' + (1990 + i * 4) + ')' : '') + (i % 3 === 0 ? ' 4K' : i % 3 === 1 ? ' FHD' : '') + (i < 5 ? (i % 2 ? ' [AR]' : ' [EN]') : '')));
  var c = new CAT.Catalog(list);
  var f = CAT.facets(c.kinds.movie);
  assert.deepStrictEqual(f.sorts, ['default', 'title', 'year', 'quality']);   // no ratings or dates in this list
  assert.deepStrictEqual(Object.keys(f.filters).sort(), ['decade', 'lang', 'res']);
  assert.deepStrictEqual(f.filters.res.map(function (v) { return v.value + ':' + v.count; }), ['4:4', '3:3']);
  assert.deepStrictEqual(f.filters.lang.map(function (v) { return v.value; }).sort(), ['AR', 'EN']);
  assert.deepStrictEqual(f.filters.decade.map(function (v) { return v.value; }), [2010, 2000, 1990]);
  // Too little data: no filter (3 of 20 carry a language, below the share and the minimum).
  var few = [];
  for (var j = 0; j < 20; j++) few.push(mv('f' + j, 'Title ' + j + (j < 2 ? ' [AR]' : j < 3 ? ' [EN]' : '')));
  assert.strictEqual(CAT.facets(new CAT.Catalog(few).kinds.movie).filters.lang, undefined);
  // One value only: nothing to choose.
  var one = [];
  for (var k = 0; k < 6; k++) one.push(mv('o' + k, 'Show ' + k + ' 4K'));
  assert.strictEqual(CAT.facets(new CAT.Catalog(one).kinds.movie).filters.res, undefined);
  // Genres from the provider's genre field, ratings and dates enable their sorts.
  var g = [mv('g1', 'A', { genre: 'Drama, Action', rating: 7, added: 5 }), mv('g2', 'B', { genre: 'Drama', rating: 6, added: 6 }), mv('g3', 'C', { genre: 'Comedy / Drama' }),
    mv('g4', 'D', { genre: 'Action' })];
  var fg = CAT.facets(g);
  assert.deepStrictEqual(fg.sorts, ['default', 'title', 'added', 'rating']);
  assert.deepStrictEqual(fg.filters.genre.map(function (v) { return v.value + ':' + v.count; }), ['Drama:3', 'Action:2', 'Comedy:1']);
  assert.deepStrictEqual(titles(CAT.filter(g, { genre: 'Action' })), ['A', 'D']);
  // Filters combine; empty filters change nothing.
  assert.strictEqual(CAT.filter(c.kinds.movie, {}), c.kinds.movie);
  assert.deepStrictEqual(titles(CAT.filter(c.kinds.movie, { res: 4, lang: 'EN' })), ['Film 0 (1990) 4K [EN]']);
  assert.deepStrictEqual(titles(CAT.filter(c.kinds.movie, { decade: 2000 })), ['Film 3 (2002) 4K [AR]', 'Film 4 (2006) FHD [EN]']);
  // Sorting: year (title year or provider year), quality; stable for ties.
  assert.deepStrictEqual(titles(CAT.sort(c.kinds.movie, 'year')).slice(0, 2), ['Film 5 (2010)', 'Film 4 (2006) FHD [EN]']);
  assert.deepStrictEqual(CAT.sort(c.kinds.movie, 'quality').slice(0, 4).map(function (x) { return x.id; }), ['m0', 'm3', 'm6', 'm9']);
  assert.strictEqual(CAT.sort(c.kinds.movie, 'default'), c.kinds.movie);
});

test('versions: parsed fields travel with the saved catalog; old saved catalogs still group', function () {
  var raw = [mv('a', 'Inception (2010) 4K'), mv('b', 'AR: Inception (2010) FHD'), mv('c', 'Heat (1995)'), mv('d', 'Ghost', { year: 1990 }), mv('e', 'Ghost (1990) HD')];
  var saved = JSON.parse(JSON.stringify(CAT.serialize(raw)));
  assert.strictEqual(saved[0]._pm, 1);
  assert.strictEqual(saved[0]._q, 4);
  assert.deepStrictEqual(saved[1]._lang, ['AR']);
  var c = new CAT.Catalog(saved);
  assert(c.get('a')._g && c.get('a')._g === c.get('b')._g);
  assert(c.get('d')._g && c.get('d')._g === c.get('e')._g);
  // A catalog saved before round 5 (no parsed fields) gives the same groups and group ids.
  var old = raw.map(function (it) { var o = {}; ['id', 'kind', 'title', 'group', 'url', 'year'].forEach(function (k) { if (it[k] !== undefined) o[k] = it[k]; }); return o; });
  var c2 = new CAT.Catalog(old);
  assert.strictEqual(c2.get('a')._g, c.get('a')._g);
  assert.strictEqual(c2.get('d')._g, c.get('d')._g);
  // A saved field from another parser version is parsed again.
  saved[2]._pm = 99; saved[2]._q = 4;
  var c3 = new CAT.Catalog(saved);
  assert.strictEqual(c3.get('c')._q, undefined);
  assert.strictEqual(c3.get('c')._pm, 1);
});

// Review fix: filter value counts count cards (one per group of versions), as the grid shows them.
test('facets: a group of versions counts once per value', function () {
  var c = new CAT.Catalog([
    mv('a1', 'Inception (2010)', { genre: 'Action' }), mv('a2', 'Inception 4K (2010)', { genre: 'Action' }), mv('a3', '|EN| Inception FHD (2010)', { genre: 'Action' }),
    mv('b1', 'Heat (1995)', { genre: 'Crime' }), mv('b2', 'Heat 4K (1995)', { genre: 'Crime' }),
    mv('c1', 'Ronin FHD (1998)', { genre: 'Action' }), mv('d1', 'Thief 4K (1981)', { genre: 'Crime' })
  ]);
  assert.strictEqual(c.variantGroups, 2);
  var f = CAT.facets(c.kinds.movie), count = function (k, v) { return (f.filters[k] || []).filter(function (x) { return x.value === v; })[0].count; };
  assert.strictEqual(count('genre', 'Action'), 2, 'Inception (3 versions) + Ronin');
  assert.strictEqual(count('genre', 'Crime'), 2, 'Heat (2 versions) + Thief');
  assert.strictEqual(count('res', 4), 3, '4K: Inception, Heat, Thief');
  assert.strictEqual(count('decade', 2010), 1);
  // Each count is the number of cards the filter leaves.
  ['Action', 'Crime'].forEach(function (g) { assert.strictEqual(c.collapse(CAT.filter(c.kinds.movie, { genre: g })).length, count('genre', g)); });
  assert.strictEqual(c.collapse(CAT.filter(c.kinds.movie, { res: 4 })).length, count('res', 4));
});

// Final review (F1): a group card is the group's chosen version (the one the viewer played) when the list holds it.
test('versions: collapse puts the chosen version in the group card, only when the list holds it', function () {
  var c = new CAT.Catalog([mv('a', 'Inception (2010) 4K'), mv('b', 'AR: Inception (2010) FHD'), mv('d', 'Dune'), mv('c', 'Inception 2010')]);
  var pick = function (want) { return function (g) { return g === c.get('a')._g ? want : ''; }; };
  var ids = function (l) { return l.map(function (x) { return x.id; }); };
  assert.deepStrictEqual(ids(c.collapse(c.kinds.movie, pick('c'))), ['c', 'd']); // takes the first card's place
  assert.deepStrictEqual(ids(c.collapse(c.kinds.movie, pick('a'))), ['a', 'd']);
  assert.deepStrictEqual(ids(c.collapse(c.kinds.movie, pick(''))), ['a', 'd']);
  assert.deepStrictEqual(ids(c.collapse([c.get('a'), c.get('d')], pick('b'))), ['a', 'd']); // a filtered list without it
  assert.deepStrictEqual(ids(c.collapse(c.kinds.movie)), ['a', 'd']);
});

// Final review (TV-2): saved version groups make a restart skip the grouping pass, with the same result.
test('versions: a saved group snapshot gives the same groups; a snapshot that does not fit is ignored', function () {
  function list() {
    return [mv('a', 'Inception (2010) 4K'), mv('b', 'AR: Inception (2010) FHD'), mv('d', 'Dune'), mv('c', 'Inception 2010'),
      { id: 's1', kind: 'series', title: 'Show (2001)', group: 'S' }, { id: 's2', kind: 'series', title: 'Show (2001) HD', group: 'S' },
      mv('l', 'Le Fabuleux Destin (2001)', { tmdb: '194' }), mv('m', 'Amelie FHD', { tmdb: '194' })];
  }
  function shape(c) { return { g: c.items.map(function (x) { return x.id + '=' + (x._g || ''); }), v: Object.keys(c.variants).map(function (k) { return k + ':' + c.variants[k].map(function (x) { return x.id; }).join(); }), n: [c.variantGroups, c.variantExtra] }; }
  var full = new CAT.Catalog(CAT.serialize(list()));
  var snap = JSON.parse(JSON.stringify(full.variantSnapshot()));
  assert.strictEqual(snap.list.length, 3);
  var again = new CAT.Catalog(CAT.serialize(list()), { groups: snap });
  assert.strictEqual(again.groupsRestored, true);
  assert.deepStrictEqual(shape(again), shape(full));
  assert.strictEqual(again.get('a')._q, 4); // title metadata is still there
  // Does not fit: another item set, other versions, malformed data -> rebuilt, same as a full build.
  var other = list().slice(0, 4);
  var bad = [snap, { v: 99, pm: snap.pm, y: snap.y, list: snap.list }, { v: snap.v, pm: snap.pm, y: snap.y - 1, list: snap.list },
    { v: snap.v, pm: snap.pm, y: snap.y, list: [['vX', 'movie', 0, 99]] }, { v: snap.v, pm: snap.pm, y: snap.y, list: [['vX', 'live', 0, 1]] },
    { v: snap.v, pm: snap.pm, y: snap.y, list: [['vX', 'movie', 0, 1], ['vY', 'movie', 1, 2]] }, { v: snap.v, pm: snap.pm, y: snap.y, list: 'x' }, 'junk'];
  bad.forEach(function (s, i) {
    var items = i === 0 ? other : list();
    var c = new CAT.Catalog(CAT.serialize(items), { groups: s });
    if (i === 0) { assert.strictEqual(c.groupsRestored, false); assert.deepStrictEqual(shape(c), shape(new CAT.Catalog(CAT.serialize(other)))); return; }
    assert.strictEqual(c.groupsRestored, false, 'snapshot ' + i);
    assert.deepStrictEqual(shape(c), shape(full), 'snapshot ' + i);
  });
  assert.strictEqual(new CAT.Catalog([mv('d', 'Dune')]).variantSnapshot(), null);
});

test('search: onlyIds scopes exact, typo and transliteration matches to one category', function () {
  var c = new CAT.Catalog([
    mv('in', 'Inception (2010)'), mv('out', 'Inception (2010)'),
    mv('ar-in', 'مسلسل الهيبة'), mv('ar-out', 'مسلسل الهيبة')
  ]);
  assert.deepStrictEqual(c.search('inception', { onlyIds: { 'in': 1 } }).map(function (i) { return i.id; }), ['in']);
  assert.deepStrictEqual(c.search('incepton', { onlyIds: { 'in': 1 } }).map(function (i) { return i.id; }), ['in']);
  assert.deepStrictEqual(c.search('mosalsal', { translit: true, onlyIds: { 'ar-in': 1 } }).map(function (i) { return i.id; }), ['ar-in']);
  assert.deepStrictEqual(c.search('inception', { onlyIds: {} }), []);
});
