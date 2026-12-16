// Live lens bar (creative council idea 3, 2026-12-16): filter chips above the Movies / Series
// grid -- genre / decade / language / quality from the existing facets, plus rating 7+, duration,
// new and unwatched. A lens with too little data is not offered; lenses combine; OK cycles a
// lens; Back removes the last lens before leaving. Core logic in js/core/catalog.js, wiring in
// js/ui/screens-browse.js (guarded here as text, like the key-contract checks).
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var CAT = require('../js/core/catalog.js');
var I = require('../js/ui/i18n.js');
var KH = require('../js/core/keyhelp.js');

var NOW = 1800000000000; // a fixed "now" (ms); added timestamps are ms (xtream.secs)
var DAY = 86400000;
function mv(id, title, extra) {
  var o = { id: id, kind: 'movie', title: title, group: 'Movies', url: 'http://h/' + id + '.mp4' };
  for (var k in extra || {}) o[k] = extra[k];
  return o;
}
function ids(list) { return list.map(function (i) { return i.id; }); }
// Ten films with every field the lenses read: half Action / half Drama, 1990s and 2010s,
// Arabic and English tags, 4K and FHD, ratings either side of 7, durations in all three
// buckets, half added this week and half last year.
function fullList() {
  var list = [];
  for (var i = 0; i < 10; i++) {
    list.push(mv('m' + i,
      'Film ' + i + ' (' + (i < 5 ? 1990 + i : 2010 + i) + ')' + (i % 2 ? ' FHD' : ' 4K') + (i % 2 ? ' [EN]' : ' [AR]'),
      { genre: i < 5 ? 'Action' : 'Drama', rating: i < 5 ? 8 : 5,
        duration: i < 4 ? 2700 : i < 8 ? 5400 : 9000,
        added: i < 5 ? NOW - 2 * DAY : NOW - 300 * DAY }));
  }
  return new CAT.Catalog(list).kinds.movie;
}

test('lens bar: every lens is offered when the data covers the list, in bar order', function () {
  var list = fullList();
  var started = function (it) { return it.id === 'm0' || it.id === 'm1'; };
  var f = CAT.facets(list, { now: NOW, started: started });
  assert.deepStrictEqual(CAT.LENS_KEYS.filter(function (k) { return f.filters[k]; }), CAT.LENS_KEYS);
  assert.deepStrictEqual(f.filters.rating, [{ value: 7, count: 5 }]);
  assert.deepStrictEqual(f.filters.fresh, [{ value: 1, count: 5 }]);
  assert.deepStrictEqual(f.filters.unwatched, [{ value: 1, count: 8 }]);
  assert.deepStrictEqual(f.filters.duration.map(function (v) { return v.value + ':' + v.count; }),
    ['short:4', 'mid:4', 'long:2']);
});

test('lens bar: a lens with too little data is hidden, never guessed', function () {
  // 2 of 20 carry a rating / duration / date: below the share and the minimum (as lang/res).
  var list = [];
  for (var i = 0; i < 20; i++) {
    list.push(mv('x' + i, 'Title ' + i, i < 2 ? { rating: 9, duration: 5400, added: NOW - DAY } : {}));
  }
  var f = CAT.facets(new CAT.Catalog(list).kinds.movie, { now: NOW });
  assert.strictEqual(f.filters.rating, undefined);
  assert.strictEqual(f.filters.duration, undefined);
  assert.strictEqual(f.filters.fresh, undefined);
  // No started predicate: unwatched cannot be judged, so it is not offered either.
  assert.strictEqual(f.filters.unwatched, undefined);
  // Duration as list payloads actually arrive (none until a detail visit): no duration lens.
  var bare = CAT.facets(fullList().map(function (it) { var o = {}; for (var k in it) o[k] = it[k]; delete o.duration; return o; }), { now: NOW });
  assert.strictEqual(bare.filters.duration, undefined);
});

test('lens bar: a toggle that would change nothing is not offered', function () {
  var list = [];
  for (var i = 0; i < 6; i++) list.push(mv('y' + i, 'Top ' + i, { rating: 9, added: NOW - DAY }));
  var f = CAT.facets(new CAT.Catalog(list).kinds.movie, { now: NOW, started: function () { return false; } });
  assert.strictEqual(f.filters.rating, undefined, 'everything is 7+: the lens removes nothing');
  assert.strictEqual(f.filters.fresh, undefined, 'everything is new');
  assert.strictEqual(f.filters.unwatched, undefined, 'nothing started: unwatched removes nothing');
  var allSeen = CAT.facets(new CAT.Catalog(list).kinds.movie, { now: NOW, started: function () { return true; } });
  assert.strictEqual(allSeen.filters.unwatched, undefined, 'everything started: it would leave nothing');
});

test('lenses combine: action + 1990s + Arabic + 4K + 7+ + mid + new + unwatched', function () {
  var list = fullList();
  var started = function (it) { return it.id === 'm2'; };
  var out = CAT.filter(list, { genre: 'Action', decade: 1990, lang: 'AR', res: 4, rating: 7, duration: 'mid', fresh: 1, unwatched: 1 },
    { now: NOW, started: started });
  // m0 is short, m2 is started; m4 alone passes every lens.
  assert.deepStrictEqual(ids(out), ['m4']);
  // Each new lens alone.
  assert.deepStrictEqual(ids(CAT.filter(list, { rating: 7 }, { now: NOW })), ['m0', 'm1', 'm2', 'm3', 'm4']);
  assert.deepStrictEqual(ids(CAT.filter(list, { duration: 'long' }, { now: NOW })), ['m8', 'm9']);
  assert.deepStrictEqual(ids(CAT.filter(list, { fresh: 1 }, { now: NOW })), ['m0', 'm1', 'm2', 'm3', 'm4']);
  assert.strictEqual(CAT.filter(list, { unwatched: 1 }, { now: NOW, started: started }).length, 9);
  // Without a started predicate the unwatched lens is ignored, not guessed.
  assert.strictEqual(CAT.filter(list, { unwatched: 1 }, { now: NOW }).length, 10);
  // No lens on: the list itself, unchanged (the grid cache relies on it).
  assert.strictEqual(CAT.filter(list, {}, { now: NOW }), list);
});

test('duration: stated seconds only, series read a first episode, buckets are honest', function () {
  assert.strictEqual(CAT.durationOf({ duration: 5400 }), 5400);
  assert.strictEqual(CAT.durationOf({}), 0);
  assert.strictEqual(CAT.durationOf({ seasons: [{ episodes: [{ duration: 2700 }] }] }), 2700);
  assert.strictEqual(CAT.durationOf({ seasons: [{ episodes: [{}, {}, {}, { duration: 2700 }] }] }), 0,
    'loaded episodes without durations do not send the lens hunting through seasons');
  assert.strictEqual(CAT.durationBucket({ duration: 3599 }), 'short');
  assert.strictEqual(CAT.durationBucket({ duration: 3600 }), 'mid');
  assert.strictEqual(CAT.durationBucket({ duration: 7200 }), 'mid');
  assert.strictEqual(CAT.durationBucket({ duration: 7201 }), 'long');
  assert.strictEqual(CAT.durationBucket({}), '');
});

test('new: added within 30 days, a day of clock skew, no future dates', function () {
  assert.strictEqual(CAT.isFresh({ added: NOW - 30 * DAY }, NOW), true);
  assert.strictEqual(CAT.isFresh({ added: NOW - 30 * DAY - 1 }, NOW), false);
  assert.strictEqual(CAT.isFresh({ added: NOW + DAY }, NOW), true);
  assert.strictEqual(CAT.isFresh({ added: NOW + 2 * DAY }, NOW), false);
  assert.strictEqual(CAT.isFresh({ added: 0 }, NOW), false);
  assert.strictEqual(CAT.isFresh({}, NOW), false);
});

test('lens counts count cards: a group of versions once, as the grid shows it', function () {
  var c = new CAT.Catalog([
    mv('a1', 'Inception (2010)', { rating: 9, added: NOW - DAY, duration: 8880 }),
    mv('a2', 'Inception 4K (2010)', { rating: 9, added: NOW - DAY, duration: 8880 }),
    mv('b1', 'Heat (1995)', { rating: 8, added: NOW - DAY, duration: 10200 }),
    mv('c1', 'Ronin (1998)', { rating: 5, added: NOW - 300 * DAY, duration: 7320 }),
    mv('d1', 'Thief (1981)', { rating: 5, added: NOW - 300 * DAY, duration: 7440 }),
    mv('e1', 'Short (2020)', { rating: 5, added: NOW - 300 * DAY, duration: 1800 })
  ]);
  var f = CAT.facets(c.kinds.movie, { now: NOW, started: function (it) { return it.id === 'a2'; } });
  assert.strictEqual(f.filters.rating[0].count, 2, 'Inception (2 versions) + Heat');
  assert.strictEqual(f.filters.fresh[0].count, 2);
  assert.strictEqual(f.filters.unwatched[0].count, 4, 'the started version starts its whole card');
  assert.deepStrictEqual(f.filters.duration.map(function (v) { return v.value + ':' + v.count; }), ['short:1', 'long:4']);
});

test('OK cycles a lens: Any -> values -> Any; a stale value turns off first', function () {
  var filt = {};
  assert.strictEqual(CAT.cycleLens(filt, 'genre', ['Action', 'Drama']), 'Action');
  assert.strictEqual(CAT.cycleLens(filt, 'genre', ['Action', 'Drama']), 'Drama');
  assert.strictEqual(CAT.cycleLens(filt, 'genre', ['Action', 'Drama']), '');
  assert.deepStrictEqual(filt, {});
  filt = { genre: 'Western' }; // coverage moved under it
  assert.strictEqual(CAT.cycleLens(filt, 'genre', ['Action', 'Drama']), '');
  filt = {};
  assert.strictEqual(CAT.cycleLens(filt, 'fresh', [1]), 1);
  assert.strictEqual(CAT.cycleLens(filt, 'fresh', [1]), '');
});

test('Back removes the last lens switched on, then the next, then nothing', function () {
  var filt = { genre: 'Action', decade: 1990, rating: 7 }, history = ['genre', 'rating', 'decade'];
  assert.strictEqual(CAT.popLens(filt, history), 'decade');
  assert.strictEqual(CAT.popLens(filt, history), 'rating');
  assert.deepStrictEqual(filt, { genre: 'Action' });
  assert.strictEqual(CAT.popLens(filt, history), 'genre');
  assert.strictEqual(CAT.popLens(filt, history), null);
  // Stale history entries are skipped; without history the last lens in bar order goes.
  filt = { genre: 'Action', unwatched: 1 };
  assert.strictEqual(CAT.popLens(filt, ['fresh']), 'unwatched');
  assert.strictEqual(CAT.popLens(filt, []), 'genre');
  assert.strictEqual(CAT.popLens({}, []), null);
});

function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }

test('wiring: Up from the first row reaches the bar, OK cycles, Back pops before exit', function () {
  var browse = read('js/ui/screens-browse.js');
  assert(browse.indexOf("var FILTERS = ITV.catalog.LENS_KEYS.slice();") >= 0, 'one lens order, from the core');
  assert(browse.indexOf("if (k === 'UP' && grid.i < grid.cols) { setZone(lensList.length ? 'lens' : 'opts'); return true; }") >= 0,
    'Up from the first row reaches the lens bar');
  assert(browse.indexOf("if (k === 'BACK' && zone !== 'opts' && CAT.popLens(filt, lensHistory))") >= 0,
    'Back removes the last lens before leaving');
  assert(browse.indexOf('CAT.cycleLens(filt, k, vals)') >= 0, 'OK cycles the focused lens');
  assert(browse.indexOf("lensCount.textContent = ITV.i18n.plural('common.items', count);") >= 0,
    'the live count beside the chips is the grid size');
  assert(browse.indexOf("chip.setAttribute('aria-pressed'") >= 0, 'chips say whether their lens is on');
  assert(browse.indexOf("chip.setAttribute('aria-label', t('lens.aria'") >= 0, 'chips are read with their value');
  // Started = watched / progress / history, an episode naming its series, any version counting.
  assert(browse.indexOf('d.watched') >= 0 && browse.indexOf('d.progress') >= 0 && browse.indexOf('d.history') >= 0);
  assert(browse.indexOf('app.catalog.variantsOf(item)') >= 0);
  // The Sort & filter menu offers the same lenses (one filter set, two doors).
  assert(browse.indexOf('FILTERS.forEach(function (k) {') >= 0);
});

test('wiring: the bar is styled inside the visual freeze, RTL included', function () {
  var css = read('css/app.css');
  assert(css.indexOf('.lens-chip.focused { border-color: #fff; box-shadow: 0 0 0 4px #fff;') >= 0, 'the one focus ring');
  assert(css.indexOf('[dir=rtl] .lens-bar { left: 40px; right: 452px; }') >= 0, 'the bar mirrors in Arabic');
  assert(css.indexOf('.lens-off .browse-grid { top: -10px; height: 820px; }') >= 0, 'no chips: the grid takes its height back');
  assert(css.indexOf('.theme-contrast .lens-chip.focused') >= 0, 'high contrast covers the chips');
  assert(css.indexOf('.text-large .lens-chip') >= 0, 'large text covers the chips');
});

test('strings: every lens is named in English and Arabic, and the INFO panel teaches it', function () {
  ['filter.rating', 'filter.duration', 'filter.duration.short', 'filter.duration.mid', 'filter.duration.long',
   'filter.fresh', 'filter.unwatched', 'lens.aria', 'help.lens'].forEach(function (k) {
    assert(I.strings.en[k], 'en ' + k);
    assert(I.strings.ar[k], 'ar ' + k);
  });
  assert.strictEqual(I.strings.ar['filter.fresh'], 'جديد');
  assert.strictEqual(I.strings.ar['filter.unwatched'], 'لم يُشاهد');
  assert(KH.panelHints('movies').some(function (x) { return x[0] === 'ud' && x[1] === 'help.lens'; }));
  assert(KH.panelHints('series').some(function (x) { return x[0] === 'ud' && x[1] === 'help.lens'; }));
});
