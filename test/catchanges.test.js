// Catalog changes (lane G1b): js/core/catchanges.js (evidence-only changes between two whole refreshes) and its wiring.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var CH = require('../js/core/catchanges.js');
var CAT = require('../js/core/catalog.js');
var I = require('../js/ui/i18n.js');
var LIB = require('../js/core/library.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }

var NOW = Date.UTC(2026, 11, 17, 20, 0, 0);
function m(sid, pid, title, extra) {
  var it = { id: sid + ':m:' + pid, sourceId: sid, kind: 'movie', title: title, group: 'Films', url: 'http://h/' + sid + '/' + pid };
  for (var k in extra || {}) it[k] = extra[k];
  return it;
}
function s(sid, pid, title, extra) {
  var it = { id: sid + ':s:' + pid, sourceId: sid, kind: 'series', title: title, group: 'Shows' };
  for (var k in extra || {}) it[k] = extra[k];
  return it;
}
function cat(items) { return new CAT.Catalog(items.map(function (x) { var c = {}; for (var k in x) c[k] = x[k]; return c; })); }
function films(sid, n, from) { var out = []; for (var i = from || 0; i < (from || 0) + n; i++) out.push(m(sid, i, 'Film ' + i + ' (' + (1950 + i % 70) + ')')); return out; }
var SRC = [{ id: 'sA', fp: 'fa' }], TWO = [{ id: 'sA', fp: 'fa' }, { id: 'sB', fp: 'fb' }];
function whole() { return true; }
function ctx(extra) { var c = { now: NOW, sources: SRC, whole: whole }; for (var k in extra || {}) c[k] = extra[k]; return c; }
// A state that already compared once (the starting point is behind it).
function primed(prevItems, sources) {
  var st = CH.empty();
  CH.run(st, cat(prevItems), cat(prevItems), ctx({ now: NOW - 86400000, sources: sources || SRC }));
  assert.strictEqual(st.ch.length + st.gone.length, 0);
  return st;
}
function sts(st) { var o = {}; st.ch.forEach(function (e) { o[e.id] = e.st; }); return o; }
function goneIds(st) { return st.gone.map(function (g) { return g.id; }).sort(); }

test('first run / first install: a silent starting point, nothing is "new"', function () {
  var st = CH.empty(), base = films('sA', 20);
  var r = CH.run(st, cat(base), cat(base.concat(films('sA', 5, 100))), ctx());
  assert.deepStrictEqual(st.ch, []); assert.deepStrictEqual(st.gone, []);
  assert.deepStrictEqual(r.base.sort(), ['sA|movie', 'sA|series']);
  assert.strictEqual(st.at, 0, 'no comparison happened');
  // No previous lists at all (a first load): also only a starting point.
  var st2 = CH.empty();
  CH.run(st2, null, cat(films('sA', 30)), ctx());
  assert.deepStrictEqual(st2.ch, []);
  assert.ok(st2.seen['sA|movie'], 'the first load is the starting point, so the second refresh already compares');
  CH.run(st2, cat(films('sA', 30)), cat(films('sA', 31)), ctx());
  assert.deepStrictEqual(sts(st2), { 'sA:m:30': 'n' });
});

test('legacy data: missing, corrupt or foreign saved state starts empty and the next compare is silent', function () {
  [null, undefined, 5, 'x', [], { v: 2 }, { v: 1, ch: 'no', gone: {}, fp: [], seen: 3 }].forEach(function (raw) {
    var st = CH.clean(raw);
    assert.deepStrictEqual([st.ch.length, st.gone.length, st.at], [0, 0, 0]);
  });
  var dirty = CH.clean({ v: 1, at: NOW, fp: { sA: 'fa', __proto__: 'x', constructor: 7 }, seen: { 'sA|movie': NOW, 'sA|series': 'bad' },
    ch: [{ id: 'sA:m:1', k: 'movie', s: 'sA', st: 'n', at: NOW }, { id: 'sA:m:1', k: 'movie', s: 'sA', st: 'b', at: NOW }, { id: 'x', k: 'live', st: 'n', at: NOW },
      { id: 'y', k: 'movie', st: 'zz', at: NOW }, { id: 'constructor', k: 'movie', s: 'sA', st: 'n', at: NOW }],
    gone: [{ id: 'sA:m:9', k: 'movie', s: 'sA', t: 'T'.repeat(500), at: NOW, m: 99 }, { id: 3 }] });
  assert.deepStrictEqual(dirty.ch.map(function (e) { return e.id; }), ['sA:m:1', 'constructor']);
  assert.strictEqual(dirty.gone.length, 1); assert.strictEqual(dirty.gone[0].t.length, 80); assert.strictEqual(dirty.gone[0].m, CH.GONE_KEEP);
  assert.strictEqual(dirty.fp.sA, 'fa'); assert.strictEqual(Object.getPrototypeOf(dirty.fp), null);
  assert.strictEqual(dirty.seen['sA|series'], undefined);
  // An install upgraded from a version without this state: the saved catalog is there, the state is not -> silent.
  var st = CH.clean(null), saved = films('sA', 20);
  CH.run(st, cat(saved), cat(saved.concat(films('sA', 3, 200))), ctx());
  assert.deepStrictEqual(st.ch, []);
  // Round trip through JSON keeps everything.
  var p = primed(films('sA', 5));
  CH.run(p, cat(films('sA', 5)), cat(films('sA', 6)), ctx());
  assert.strictEqual(JSON.stringify(CH.clean(JSON.parse(JSON.stringify(p)))), JSON.stringify(p));
});

test('a title that arrives is "first seen on this TV"; one that leaves is recorded, never deleted', function () {
  var prev = films('sA', 20), st = primed(prev);
  var cur = prev.slice(1).concat([m('sA', 500, 'Brand New (2026)')]);
  var r = CH.run(st, cat(prev), cat(cur), ctx());
  assert.deepStrictEqual(r.compared, ['sA|movie'], 'no series before: a starting point for series');
  assert.deepStrictEqual(sts(st), { 'sA:m:500': 'n' });
  assert.deepStrictEqual(goneIds(st), ['sA:m:0']);
  assert.strictEqual(st.gone[0].t, 'Film 0 (1950)'); assert.strictEqual(st.gone[0].m, 1);
  assert.strictEqual(st.at, NOW);
  assert.deepStrictEqual(CH.firstSeen(st, 'movie', NOW), ['sA:m:500']);
  assert.deepStrictEqual(CH.firstSeen(st, 'movie', NOW + CH.KEEP_MS + 1), [], 'the label ages out');
});

test('URL rotation: the same id with another address is no change', function () {
  var prev = films('sA', 10), st = primed(prev);
  var cur = prev.map(function (it) { var c = {}; for (var k in it) c[k] = it[k]; c.url = it.url + '?token=new'; return c; });
  CH.run(st, cat(prev), cat(cur), ctx());
  assert.deepStrictEqual([st.ch.length, st.gone.length], [0, 0]);
});

test('source-id churn: a renumbered title (same TMDB id, same title + year, or same yearless name) is no change', function () {
  var prev = [m('sA', 1, 'Inception (2010)'), m('sA', 2, 'Heat', { tmdb: '949' }), m('sA', 3, 'Plain Name'), m('sA', 4, 'Stays (2001)')];
  var st = primed(prev);
  var cur = [m('sA', 101, 'Inception (2010)'), m('sA', 102, 'Heat (1995)', { tmdb: '949' }), m('sA', 103, 'Plain Name'), m('sA', 4, 'Stays (2001)')];
  CH.run(st, cat(prev), cat(cur), ctx());
  assert.deepStrictEqual([st.ch.length, st.gone.length], [0, 0]);
  // Not unique: two left and two arrived with one title key -> not paired; the arrivals are versions of a known title.
  var p2 = [m('sA', 1, 'Twin (2000)'), m('sA', 2, 'Twin (2000) 4K')], st2 = primed(p2);
  CH.run(st2, cat(p2), cat([m('sA', 11, 'Twin (2000)'), m('sA', 12, 'Twin (2000) 4K')]), ctx());
  assert.deepStrictEqual(sts(st2), { 'sA:m:11': 'v', 'sA:m:12': 'v' });
  assert.strictEqual(st2.gone.length, 2, 'recorded as not in the latest refresh, nothing claimed new');
});

test('same-name remake: another year is another title, never paired with the old one', function () {
  var prev = [m('sA', 1, 'Dune (1984)')], st = primed(prev);
  CH.run(st, cat(prev), cat([m('sA', 2, 'Dune (2021)')]), ctx());
  assert.deepStrictEqual(sts(st), { 'sA:m:2': 'n' });
  assert.deepStrictEqual(goneIds(st), ['sA:m:1']);
  // A remake next to the original: first seen (the year differs), not "another version".
  var p2 = [m('sA', 1, 'Dune (1984)')], st2 = primed(p2);
  CH.run(st2, cat(p2), cat(p2.concat([m('sA', 3, 'Dune (2021)')])), ctx());
  assert.deepStrictEqual(sts(st2), { 'sA:m:3': 'n' });
  // Without a year the name already there is not claimed at all.
  var p3 = [m('sA', 1, 'Dune')], st3 = primed(p3);
  CH.run(st3, cat(p3), cat(p3.concat([m('sA', 4, 'Dune')])), ctx());
  assert.deepStrictEqual(st3.ch, []);
});

test('two providers: a title another source already had is a new version, and a new source is a silent start', function () {
  var a = [m('sA', 1, 'Shared Film (2010)'), m('sA', 2, 'Only A (2011)', { tmdb: '77' })];
  var st = primed(a);
  // Source B is added: its first list is a starting point, not 40 "first seen" titles.
  var b = films('sB', 40);
  CH.run(st, cat(a), cat(a.concat(b)), ctx({ sources: TWO }));
  assert.deepStrictEqual(st.ch, []);
  // Later B adds a title A already had (title + year), one by TMDB id, and one nobody had.
  var b2 = b.concat([m('sB', 900, 'Shared Film (2010)'), m('sB', 901, 'Other Spelling (2011)', { tmdb: '77' }), m('sB', 902, 'Fresh One (2025)')]);
  CH.run(st, cat(a.concat(b)), cat(a.concat(b2)), ctx({ sources: TWO }));
  assert.deepStrictEqual(sts(st), { 'sB:m:900': 'v', 'sB:m:901': 'v', 'sB:m:902': 'n' });
});

test('two qualities / languages: an added quality or language of a known title is another version, not first seen', function () {
  var prev = [m('sA', 1, 'Big Film (2019)')], st = primed(prev);
  CH.run(st, cat(prev), cat(prev.concat([m('sA', 2, 'Big Film 4K (2019)'), m('sA', 3, '|EN| Big Film (2019)'), m('sA', 4, 'AR: Big Film (2019)')])), ctx());
  assert.deepStrictEqual(sts(st), { 'sA:m:2': 'v', 'sA:m:3': 'v', 'sA:m:4': 'v' });
  // The same evidence the duplicate-quality grouping uses: those titles group together in the catalog.
  var c = cat(prev.concat([m('sA', 2, 'Big Film 4K (2019)')]));
  assert.ok(c.kinds.movie[0]._g && c.kinds.movie[0]._g === c.kinds.movie[1]._g);
});

test('partial or failed refresh: nothing changes and nothing is reported', function () {
  var prev = films('sA', 100), st = primed(prev), before = JSON.stringify(st.ch) + JSON.stringify(st.gone);
  // The movie list failed (G1 carried the saved copy or it came empty): not whole -> skipped.
  var r = CH.run(st, cat(prev), cat(films('sA', 10)), ctx({ whole: function (sid, kind) { return kind !== 'movie'; } }));
  assert.deepStrictEqual(r.skipped, ['sA|movie']);
  assert.strictEqual(JSON.stringify(st.ch) + JSON.stringify(st.gone), before);
  assert.strictEqual(st.skip['sA|movie'].w, 'partial');
  // Every kind failed (a whole failed refresh read from the saved copy): still nothing.
  CH.run(st, cat(prev), cat([]), ctx({ whole: function () { return false; } }));
  assert.deepStrictEqual([st.ch.length, st.gone.length], [0, 0]);
  // The next whole refresh compares again with what the TV held, and clears the note.
  CH.run(st, cat(prev), cat(prev.concat([m('sA', 777, 'After (2026)')])), ctx());
  assert.deepStrictEqual(sts(st), { 'sA:m:777': 'n' });
  assert.strictEqual(st.skip['sA|movie'], undefined);
});

test('a truncated list (mass drop) is not trusted, and the full list after it is a silent starting point', function () {
  var full = films('sA', 400), st = primed(full), cut = full.slice(0, 150);
  var r = CH.run(st, cat(full), cat(cut), ctx());
  assert.deepStrictEqual(r.skipped, ['sA|movie']);
  assert.deepStrictEqual([st.ch.length, st.gone.length], [0, 0], 'no mass of "not in the latest refresh"');
  assert.strictEqual(st.skip['sA|movie'].w, 'suspect');
  CH.run(st, cat(cut), cat(full), ctx());
  assert.deepStrictEqual([st.ch.length, st.gone.length], [0, 0], 'no mass of "back again" or "first seen"');
  // Below the threshold (fewer than 50 and a quarter) it is an ordinary change.
  var st2 = primed(full);
  CH.run(st2, cat(full), cat(full.slice(10)), ctx());
  assert.strictEqual(st2.gone.length, 10);
});

test('deleted and reappearing series: back again by id, or with a new id and the same title key', function () {
  var prev = [s('sA', 1, 'Show One (2015)'), s('sA', 2, 'Show Two (2016)'), s('sA', 3, 'Third (2017)')], st = primed(prev);
  var mid = prev.slice(2);
  CH.run(st, cat(prev), cat(mid), ctx());
  assert.deepStrictEqual(goneIds(st), ['sA:s:1', 'sA:s:2']);
  CH.run(st, cat(mid), cat(mid.concat([s('sA', 1, 'Show One (2015)'), s('sA', 22, 'Show Two (2016)')])), ctx());
  assert.deepStrictEqual(sts(st), { 'sA:s:1': 'b', 'sA:s:22': 'b' });
  assert.deepStrictEqual(st.gone, []);
});

test('a title not in the list is kept as a record for GONE_KEEP whole refreshes, then dropped silently', function () {
  var prev = films('sA', 5), st = primed(prev), cur = prev.slice(1);
  CH.run(st, cat(prev), cat(cur), ctx());
  for (var i = 1; i < CH.GONE_KEEP; i++) { CH.run(st, cat(cur), cat(cur), ctx({ now: NOW + i })); assert.strictEqual(st.gone.length, 1, 'kept ' + i); }
  assert.strictEqual(st.gone[0].m, CH.GONE_KEEP);
  CH.run(st, cat(cur), cat(cur), ctx({ now: NOW + 99 }));
  assert.strictEqual(st.gone.length, 0);
  // Partial refreshes do not count as missed.
  var st2 = primed(prev);
  CH.run(st2, cat(prev), cat(cur), ctx());
  for (var j = 0; j < 10; j++) CH.run(st2, cat(cur), cat(cur), ctx({ whole: function () { return false; } }));
  assert.strictEqual(st2.gone[0].m, 1);
});

test('updated: only a series whose provider date moved forward', function () {
  var prev = [s('sA', 1, 'Dated (2015)', { added: NOW - 9e8 }), s('sA', 2, 'Undated (2016)'), m('sA', 3, 'Film (2017)', { added: NOW - 9e8 })], st = primed(prev);
  var cur = [s('sA', 1, 'Dated (2015)', { added: NOW - 1e6 }), s('sA', 2, 'Undated (2016)', { added: NOW }), m('sA', 3, 'Film (2017)', { added: NOW })];
  CH.run(st, cat(prev), cat(cur), ctx());
  assert.deepStrictEqual(sts(st), { 'sA:s:1': 'u' });
});

test('episode numbering: episodes are not compared (lists load on demand); F1 reports gaps only in reliable lists', function () {
  var ep = function (id, n) { return { id: 'sA:e:' + id, sourceId: 'sA', kind: 'episode', seriesId: 'sA:s:1', season: 1, episode: n, title: 'E' + n, url: 'u' }; };
  var prev = [s('sA', 1, 'Show (2015)'), ep(1, 1), ep(2, 2)], st = primed(prev);
  CH.run(st, cat(prev), cat([s('sA', 1, 'Show (2015)'), ep(10, 1), ep(20, 2), ep(30, 3)]), ctx());
  assert.deepStrictEqual([st.ch.length, st.gone.length], [0, 0]);
  assert.ok(read('js/core/journey.js').indexOf('the season\'s numbers are unique positive whole numbers') > 0);
});

test('a source edited to another server, or removed, loses its records; the edit is a silent start', function () {
  var prev = films('sA', 10), st = primed(prev);
  CH.run(st, cat(prev), cat(prev.slice(2).concat([m('sA', 50, 'New (2026)')])), ctx());
  assert.ok(st.ch.length && st.gone.length);
  CH.run(st, cat(prev), cat(films('sA', 30, 1000)), ctx({ sources: [{ id: 'sA', fp: 'other' }] }));
  assert.deepStrictEqual([st.ch.length, st.gone.length], [0, 0]);
  var st2 = primed(prev);
  CH.run(st2, cat(prev), cat(prev.slice(2)), ctx());
  CH.run(st2, cat(prev), cat([]), ctx({ sources: [] }));
  assert.deepStrictEqual([st2.ch.length, st2.gone.length, Object.keys(st2.fp).length, Object.keys(st2.seen).length], [0, 0, 0, 0]);
});

test('bounded: at most CH_MAX changes and GONE_MAX records; a departure the records have no room for is refused, nothing pushed out', function () {
  var list = films('sA', 2000), st = primed(list), t, r;
  // Five ordinary refreshes, each with 100 arrivals and 100 departures: 500 of each, more than either cap.
  for (t = 0; t < 5; t++) {
    var next = list.slice(100).concat(films('sA', 100, 50000 + t * 100));
    r = CH.run(st, cat(list), cat(next), ctx({ now: NOW + t }));
    list = next;
  }
  assert.strictEqual(st.ch.length, CH.CH_MAX); assert.strictEqual(st.gone.length, CH.GONE_MAX);
  assert.deepStrictEqual(r.skipped, ['sA|movie'], 'the fifth: 100 more departures and no room left');
  assert.strictEqual(st.skip['sA|movie'].w, 'suspect');
  assert.strictEqual(goneIds(st).indexOf('sA:m:0') >= 0, true, 'the oldest record was not pushed out for room');
  assert.ok(JSON.stringify(st).length < 120 * 1024, JSON.stringify(st).length);
  var sumOpts = { now: NOW + 9, get: function (id) { return { id: id }; }, allowed: whole, allowedGone: whole, saved: function () { return false; } };
  var c = CH.summary(st, sumOpts);
  assert.strictEqual(c.capped, true); assert.strictEqual(c.counts.n, CH.CH_MAX);
  assert.strictEqual(c.goneCapped, false, 'no record was cut: the count is exact');
  // A state saved by an earlier build that cut records keeps its '+' until the records fall below the cap.
  var legacy = CH.clean(JSON.parse(JSON.stringify(st))); legacy.gc = 1;
  assert.strictEqual(CH.clean(JSON.parse(JSON.stringify(legacy))).gc, 1, 'the flag survives a save');
  assert.ok(/x\[0\] === 'g' \? c\.goneCapped : c\.capped\) \? '\+'/.test(read('js/ui/screen-health.js')), 'Health shows "+" on a capped record count');
  for (t = 0; t < CH.GONE_KEEP + 1; t++) CH.run(legacy, cat(list), cat(list), ctx({ now: NOW + 20 + t }));
  assert.strictEqual(legacy.gone.length, 0);
  assert.strictEqual(CH.summary(legacy, sumOpts).goneCapped, false);
});

test('review 1: a whole list after a refresh that lost more than GONE_MAX (under a quarter) brings no burst of "first seen"', function () {
  var full = films('sA', 10000), st = primed(full), cut = full.slice(2000);
  var r = CH.run(st, cat(full), cat(cut), ctx());
  assert.deepStrictEqual(r.skipped, ['sA|movie'], 'more departures than can be recorded: not trusted');
  assert.strictEqual(st.skip['sA|movie'].w, 'suspect');
  assert.deepStrictEqual([st.ch.length, st.gone.length], [0, 0]);
  CH.run(st, cat(cut), cat(full), ctx({ now: NOW + 1 }));
  assert.deepStrictEqual([st.ch.length, st.gone.length], [0, 0], 'the whole list returning is a silent starting point');
  CH.run(st, cat(full), cat(full.concat([m('sA', 99999, 'Real Arrival (2026)')])), ctx({ now: NOW + 2 }));
  assert.deepStrictEqual(sts(st), { 'sA:m:99999': 'n' }, 'and the next refresh compares again');
});

test('review 2: a truncated starting point followed by the whole list is not a burst of "first seen"', function () {
  var full = films('sA', 20000), st = CH.empty();
  CH.run(st, null, cat(full.slice(0, 1000)), ctx({ now: NOW - 2 })); // the first whole refresh came cut short
  var r = CH.run(st, cat(full.slice(0, 1000)), cat(full), ctx({ now: NOW - 1 }));
  assert.deepStrictEqual(r.skipped, ['sA|movie']);
  assert.strictEqual(st.skip['sA|movie'].w, 'arrivals');
  assert.deepStrictEqual([st.ch.length, st.gone.length, st.at], [0, 0, 0], 'nothing reported, Health still reads Not compared');
  var c = CH.summary(st, { now: NOW, get: function () { return null; }, allowed: whole, allowedGone: whole, saved: function () { return false; } });
  assert.deepStrictEqual(c.skipped.map(function (k) { return k.w; }), ['arrivals']);
  I.setLang('en'); assert.ok(/gained many titles/.test(I.t('chg.arrivals')));
  // The whole list is the new starting point: the next refresh compares against it.
  CH.run(st, cat(full), cat(full.concat([m('sA', 77777, 'Next (2026)')])), ctx());
  assert.deepStrictEqual(sts(st), { 'sA:m:77777': 'n' });
  assert.strictEqual(st.skip['sA|movie'], undefined);
  // A modest number of arrivals (up to a quarter, or 50) is still an ordinary comparison.
  var st2 = primed(films('sA', 100));
  CH.run(st2, cat(films('sA', 100)), cat(films('sA', 150)), ctx());
  assert.strictEqual(st2.ch.length, 50);
});

test('a guarded restart drops the records of titles that are back, silently; stale records never linger', function () {
  var base = films('sA', 100), st = primed(base), less = base.slice(5);
  CH.run(st, cat(base), cat(less), ctx());
  assert.strictEqual(st.gone.length, 5);
  CH.run(st, cat(less), cat(base.concat(films('sA', 200, 5000))), ctx({ now: NOW + 1 }));
  assert.strictEqual(st.skip['sA|movie'].w, 'arrivals');
  assert.deepStrictEqual([st.ch.length, st.gone.length], [0, 0], 'no "back again", no record left for a title that is here');
  // A record whose title sits in both lists (left behind by a silent start) goes at the next comparison.
  var st2 = primed(base);
  st2.gone.push({ id: 'sA:m:3', k: 'movie', s: 'sA', t: 'Film 3', y: 1953, g: 'Films', gh: '', a: 0, tk: '', at: NOW - 5, m: 1 });
  CH.run(st2, cat(base), cat(base), ctx());
  assert.deepStrictEqual(st2.gone, []);
});

test('mass "updated": a provider touching every series date reports nothing; a few real updates still show', function () {
  var prev = [], cur = [], i;
  for (i = 0; i < 200; i++) { prev.push(s('sA', i, 'Show ' + i + ' (2010)', { added: NOW - 9e8 })); cur.push(s('sA', i, 'Show ' + i + ' (2010)', { added: NOW - 1000 })); }
  var st = primed(prev);
  CH.run(st, cat(prev), cat(cur), ctx());
  assert.deepStrictEqual(st.ch, [], 'no 200 "updated by the provider"');
  var cur2 = cur.map(function (x, j) { return j < 3 ? s('sA', j, x.title, { added: NOW }) : x; });
  CH.run(st, cat(cur), cat(cur2), ctx({ now: NOW + 1 }));
  assert.deepStrictEqual(sts(st), { 'sA:s:0': 'u', 'sA:s:1': 'u', 'sA:s:2': 'u' });
});

test('a kind the provider does not offer (Xtream without series) is not applicable: no note, no write', function () {
  var prev = films('sA', 10), st = primed(prev);
  var noSeries = { whole: function (sid, kind) { return kind === 'movie'; }, na: function (sid, kind) { return kind === 'series'; } };
  CH.run(st, cat(prev), cat(prev), ctx(noSeries));
  assert.strictEqual(st.skip['sA|series'], undefined, 'no "did not arrive whole" for a kind that does not exist');
  // With the films list failing twice, the second refresh changes nothing that would need saving.
  var failing = { whole: function () { return false; }, na: noSeries.na };
  CH.run(st, cat(prev), cat(prev), ctx(failing));
  assert.strictEqual(st.skip['sA|movie'].w, 'partial');
  var r = CH.run(st, cat(prev), cat(prev), ctx({ whole: failing.whole, na: failing.na, now: NOW + 5 }));
  assert.strictEqual(r.changed, false, 'catchg is not rewritten at every refresh');
  var app = read('js/app.js');
  assert.ok(app.indexOf('na: naKind(res)') > 0);
  assert.ok(/function naKind\(res\)[\s\S]{0,400}st\.unsupported[\s\S]{0,80}indexOf\(kind\) >= 0/.test(app));
});

test('saved states use own-property checks: "constructor" or "__proto__" is no state', function () {
  var raw = JSON.parse('{"v":1,"ch":[{"id":"a","k":"movie","s":"sA","st":"constructor","at":' + NOW + '},{"id":"b","k":"movie","s":"sA","st":"__proto__","at":' + NOW + '},' +
    '{"id":"c","k":"movie","s":"sA","st":"toString","at":' + NOW + '},{"id":"d","k":"movie","s":"sA","st":"n","at":' + NOW + '}],' +
    '"skip":{"sA|movie":{"w":"constructor","at":1},"sA|series":{"w":"partial","at":1}}}');
  var st = CH.clean(raw);
  assert.deepStrictEqual(st.ch.map(function (e) { return e.id; }), ['d']);
  assert.deepStrictEqual(Object.keys(st.skip), ['sA|series']);
  var c = CH.summary(st, { now: NOW, get: function (id) { return { id: id }; }, allowed: whole, allowedGone: whole, saved: function () { return false; } });
  assert.strictEqual(c.counts.n, 1);
  assert.ok(!own(c.counts, 'constructor'));
});
function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

test('a title that left from a hidden category with a name longer than the kept text is still hidden', function () {
  var longGroup = 'VOD | ' + 'Private collection '.repeat(6) + 'end';
  assert.ok(longGroup.length > 80);
  var prev = films('sA', 10).concat([m('sA', 500, 'Secret Film (2001)', { group: longGroup })]), st = primed(prev);
  CH.run(st, cat(prev), cat(prev.slice(0, 10)), ctx());
  var rec = st.gone[0];
  assert.strictEqual(rec.g.length, 80, 'only the first 80 characters are kept for display');
  var hidden = {}; hidden['movie|' + longGroup] = 1;
  assert.strictEqual(CH.goneAllowed(rec, hidden, false, false), false, 'gated on the full hidden-map key');
  assert.strictEqual(CH.goneAllowed(rec, { 'movie|Films': 1 }, false, false), true);
  var other = {}; other['series|' + longGroup] = 1;
  assert.strictEqual(CH.goneAllowed(rec, other, false, false), true, 'the kind is part of the key');
  assert.strictEqual(CH.goneAllowed(CH.clean(JSON.parse(JSON.stringify(st))).gone[0], hidden, false, false), false, 'after a save too');
});

test('Home: the first-seen fallback is chosen on whether the catalog has provider dates, not on this profile\'s view', function () {
  var br = read('js/ui/screens-browse.js');
  var src = br.slice(br.indexOf('  function newRow('), br.indexOf('\n  }\n', br.indexOf('  function newRow(')) + 4);
  function mk(dated, seen, visible) {
    var app = { catalog: { recentlyAdded: function () { return dated; } }, firstSeen: function () { return seen; },
      isKids: function () { return true; }, collapse: function (l) { return l; } };
    var newRow = new Function('shown', 'unblocked', 't', src + '\nreturn newRow;')(
      function (a, l) { return l.filter(visible); }, function (a, l) { return l.filter(visible); }, function (k) { return k; });
    return newRow(app, 'newMovies', 'movie', 'row.recentMovies', 'row.firstSeenMovies');
  }
  var dated = [{ id: 'x1', adult: 0, group: 'Adults only' }, { id: 'x2', group: 'Adults only' }, { id: 'x3', group: 'Adults only' }];
  var seen = [{ id: 'y1', group: 'Kids' }];
  // A Kids profile on Xtream sees none of the dated titles: the row keeps its name and stays as before.
  var r = mk(dated, seen, function (it) { return it.group === 'Kids'; });
  assert.strictEqual(r.title, 'row.recentMovies'); assert.ok(!r.firstSeen); assert.deepStrictEqual(r.items, []);
  // A catalog with no provider dates (M3U): first seen, under its own name.
  var r2 = mk([], seen, function () { return true; });
  assert.strictEqual(r2.title, 'row.firstSeenMovies'); assert.strictEqual(r2.firstSeen, true);
  // Dated and visible: unchanged.
  var r3 = mk(dated, seen, function () { return true; });
  assert.strictEqual(r3.title, 'row.recentMovies'); assert.strictEqual(r3.items.length, 3);
});

test('the screens drawn before the deferred compare are refreshed when it changed what they show', function () {
  var app = read('js/app.js');
  assert.ok(/if \(r\.changed\) app\.cache\.set\('catchg', chgState\);[\s\S]{0,200}if \(r\.shown\) changeScreens\(\);/.test(app));
  var prev = films('sA', 10), st = primed(prev);
  assert.strictEqual(CH.run(st, cat(prev), cat(prev), ctx()).shown, false, 'an unchanged compare redraws nothing');
  assert.strictEqual(CH.run(st, cat(prev), cat(prev.concat([m('sA', 70, 'More (2026)')])), ctx()).shown, true);
});

test('summary gates: hidden, adult and Kids titles are neither counted nor named; saved titles are named', function () {
  var prev = [m('sA', 1, 'Kept Fav (2001)'), m('sA', 2, 'Gone Fav (2002)'), m('sA', 3, 'Night Stuff (2003)', { adult: 1 }), m('sA', 4, 'Hidden Cat (2004)', { group: 'Secret' }),
    m('sA', 5, 'Other (2005)', { group: 'XXX Films' })];
  var st = primed(prev);
  var cur = [prev[0], m('sA', 10, 'Visible New (2026)'), m('sA', 11, 'Adult New (2026)', { adult: 1 }), m('sA', 12, 'Hidden New (2026)', { group: 'Secret' })];
  CH.run(st, cat(prev), cat(cur), ctx());
  var c2 = cat(cur), hidden = { 'movie|Secret': 1, __adult: 1 }, saved = { 'sA:m:2': 1, 'sA:m:3': 1, 'sA:m:4': 1, 'sA:m:5': 1 };
  function sum(kids, hideAdult) {
    return CH.summary(st, { now: NOW, get: function (id) { return c2.get(id); },
      allowed: function (it) { return !CAT.isHidden(it, hidden) && !(kids && it.adult); },
      allowedGone: function (g) { return CH.goneAllowed(g, hidden, kids, hideAdult); },
      saved: function (id) { return !!saved[id]; } });
  }
  var a = sum(false, true);
  assert.strictEqual(a.counts.n, 1, 'only the visible new title');
  assert.deepStrictEqual(a.savedGone.map(function (g) { return g.t; }), ['Gone Fav (2002)']);
  assert.strictEqual(a.counts.g, 1);
  var k = sum(true, true);
  assert.deepStrictEqual([k.counts.g, k.savedGone.length], [0, 0], 'a Kids profile is never shown titles that left');
  var open = CH.summary(st, { now: NOW, get: function (id) { return c2.get(id); }, allowed: whole, allowedGone: function (g) { return CH.goneAllowed(g, {}, false, false); }, saved: function (id) { return !!saved[id]; } });
  assert.strictEqual(open.counts.g, 4);
  assert.strictEqual(open.counts.n, 3);
});

function bigRun(n, leave, arrive, renum) {
  var prev = [], cur = [], i;
  for (i = 0; i < n; i++) prev.push(m('sA', i, 'Title ' + i + ' (' + (1950 + i % 70) + ')'));
  for (i = 0; i < n; i++) if (i >= leave) cur.push(prev[i]);
  for (i = 0; i < arrive; i++) cur.push(m('sA', n + i, 'Arrival ' + i + ' (2026)'));
  for (i = 0; i < renum; i++) cur.push(m('sA', 2 * n + i, 'Title ' + i + ' (' + (1950 + i % 70) + ')'));
  var pc = cat(prev), cc = cat(cur), st = primed([prev[1]]);
  st.seen['sA|movie'] = NOW - 1;
  var t0 = Date.now();
  var r = CH.run(st, pc, cc, ctx());
  return { ms: Date.now() - t0, st: st, r: r };
}

// Wall-clock budgets on a shared CI runner: a scheduler spike is not an
// algorithmic regression, so an over-budget run is retried and the best of up
// to three counts (the review 2.4 pattern below). A real regression -- the old
// per-change scan took seconds -- is slow on every run and still fails.
function bigBest(n, leave, arrive, renum, budget) {
  var x = bigRun(n, leave, arrive, renum);
  for (var rep = 0; rep < 2 && x.ms >= budget; rep++) {
    var y = bigRun(n, leave, arrive, renum);
    if (y.ms < x.ms) x = y;
  }
  return x;
}

test('large catalog: 100k titles stay linear and inside a time budget, classified or refused', function () {
  // CH_MAX arrivals and 300 departures, 100 of them renumbered: every arrival is classified.
  var x = bigBest(100000, 300, CH.CH_MAX, 100, 700);
  assert.ok(x.ms < 700, 'took ' + x.ms + ' ms (the old per-change scan took seconds)');
  var c = sts(x.st), byState = { n: 0, b: 0, v: 0 };
  for (var k in c) byState[c[k]]++;
  assert.strictEqual(byState.n, CH.CH_MAX);
  assert.strictEqual(x.st.gone.length, 200);
  assert.ok(!c['sA:m:200000'], 'a renumbered title is not first seen');
  // 24,000 arrivals (just under a quarter): more than CH_MAX would be first seen, refused by the absolute limb.
  var y = bigBest(100000, 300, 24000, 100, 700);
  assert.ok(y.ms < 700, 'took ' + y.ms + ' ms');
  assert.deepStrictEqual(y.r.skipped, ['sA|movie']);
  assert.strictEqual(y.st.skip['sA|movie'].w, 'arrivals');
  assert.deepStrictEqual([y.st.ch.length, y.st.gone.length], [0, 0]);
});

test('large catalog: 30% churn at 100k is refused before any per-title work, inside a time budget', function () {
  var x = bigBest(100000, 30000, 30000, 0, 300);
  assert.ok(x.ms < 300, 'took ' + x.ms + ' ms');
  assert.deepStrictEqual(x.r.skipped, ['sA|movie']);
  assert.deepStrictEqual([x.st.ch.length, x.st.gone.length], [0, 0]);
});

test('transfer compatibility: the state is device-wide, outside every profile, transfer code and backup', function () {
  assert.ok(LIB.PROFILE_KEYS.indexOf('catchg') < 0);
  assert.ok(read('js/core/transfer.js').indexOf('catchg') < 0);
  assert.ok(read('js/core/library.js').indexOf('catchg') < 0);
  assert.ok(read('js/app.js').indexOf("app.cache.set('catchg'") > 0, 'saved in the cache, next to the catalog copies');
});

test('wiring: script order, only after a network refresh, Home fallback, Health rows', function () {
  var html = read('index.html');
  assert.ok(html.indexOf('js/core/catchanges.js') > html.indexOf('js/core/catalog.js'));
  assert.ok(html.indexOf('js/core/catchanges.js') < html.indexOf('js/app.js'));
  var app = read('js/app.js');
  assert.ok(/var prevCat = hadCatalog \? app\.catalog : null;/.test(app));
  assert.ok(app.indexOf('if (!opts.cacheOnly) catalogChanges(prevCat, app.catalog, res);') > 0, 'network refreshes only (a start from the saved copy compares nothing)');
  assert.ok(app.indexOf('fresh: wholeKind(res)') > 0, 'the same whole-answer rule as the identity repair');
  var br = read('js/ui/screens-browse.js');
  assert.ok(br.indexOf("newRow(app, 'newMovies', 'movie', 'row.recentMovies', 'row.firstSeenMovies')") > 0);
  assert.ok(/if \(!dated\.length && app\.firstSeen\)/.test(br), 'provider dates first; first seen only when the catalog has none');
  assert.ok(br.indexOf("x.why === 'seen' ? t('chg.firstSeen')") > 0, 'the spotlight never calls a first-seen title "recently added"');
  assert.ok(read('js/ui/screen-health.js').indexOf('changeRows(out)') > 0);
  assert.ok(!/toast[^\n]*chg\./.test(app + br), 'no notification');
});

test('i18n: every key in EN and AR, Arabic is Arabic, never "new release"', function () {
  var keys = ['row.firstSeenMovies', 'row.firstSeenSeries', 'chg.title', 'chg.note', 'chg.notYet', 'chg.notYetNote', 'chg.firstSeen', 'chg.back', 'chg.updated',
    'chg.version', 'chg.gone', 'chg.goneNote', 'chg.savedBack', 'chg.savedGone', 'chg.partial', 'chg.suspect', 'chg.arrivals', 'chg.kind.movie', 'chg.kind.series'];
  keys.forEach(function (k) {
    I.setLang('en'); var en = I.t(k);
    I.setLang('ar'); var ar = I.t(k);
    assert.ok(en && en !== k, 'en ' + k); assert.ok(ar && ar !== k && ar !== en, 'ar ' + k);
    assert.ok(/[\u0600-\u06FF]/.test(ar), 'arabic ' + k);
    assert.ok(!/new release/i.test(en), k);
  });
  I.setLang('en');
});

test('review 2.1: a starting point cut short by less than a quarter brings no burst of "first seen" (absolute arrival limb)', function () {
  var full = films('sA', 10000), st = CH.empty();
  CH.run(st, null, cat(full.slice(0, 8000)), ctx({ now: NOW - 2 })); // the first whole refresh came 20% short
  var r = CH.run(st, cat(full.slice(0, 8000)), cat(full), ctx({ now: NOW - 1 }));
  assert.deepStrictEqual(r.skipped, ['sA|movie'], '2,000 would be first seen: more than CH_MAX, not trusted');
  assert.strictEqual(st.skip['sA|movie'].w, 'arrivals');
  assert.deepStrictEqual([st.ch.length, st.gone.length], [0, 0]);
  // The whole list is the new starting point: the next refresh compares again.
  CH.run(st, cat(full), cat(full.concat([m('sA', 77001, 'Later (2026)')])), ctx());
  assert.deepStrictEqual(sts(st), { 'sA:m:77001': 'n' });
  // CH_MAX arrivals exactly is still an ordinary comparison.
  var st2 = primed(films('sA', 4000));
  CH.run(st2, cat(films('sA', 4000)), cat(films('sA', 4000 + CH.CH_MAX)), ctx());
  assert.strictEqual(st2.ch.length, CH.CH_MAX);
});

test('review 2.2: the record room is shared by every source and kind; no record is pushed out and later read as "first seen"', function () {
  var fl = films('sA', 4000), sr = [], i;
  for (i = 0; i < 4000; i++) sr.push(s('sA', i, 'Show ' + i + ' (' + (1950 + i % 70) + ')'));
  var st = primed(fl.concat(sr));
  // Both kinds lose 250 (each under a quarter and under 400 on its own): 500 records would not fit.
  var r = CH.run(st, cat(fl.concat(sr)), cat(fl.slice(250).concat(sr.slice(250))), ctx());
  assert.deepStrictEqual(r.compared, ['sA|movie']);
  assert.deepStrictEqual(r.skipped, ['sA|series'], 'no room for 250 more: the series list is not trusted');
  assert.strictEqual(st.gone.length, 250);
  // They all come back: 250 films back again, the series list a silent start. Never 100 false "first seen".
  CH.run(st, cat(fl.slice(250).concat(sr.slice(250))), cat(fl.concat(sr)), ctx({ now: NOW + 1 }));
  var c = sts(st), n = 0, b = 0;
  for (var k in c) { if (c[k] === 'n') n++; if (c[k] === 'b') b++; }
  assert.deepStrictEqual([n, b], [0, 250]);
  assert.deepStrictEqual(st.gone, []);
  // Records of the other kind count against the room before this one records anything.
  var st2 = primed(fl.concat(sr));
  CH.run(st2, cat(fl.concat(sr)), cat(fl.slice(300).concat(sr)), ctx());
  assert.strictEqual(st2.gone.length, 300);
  var r2 = CH.run(st2, cat(fl.slice(300).concat(sr)), cat(fl.slice(300).concat(sr.slice(150))), ctx({ now: NOW + 1 }));
  assert.deepStrictEqual(r2.skipped, ['sA|series'], '300 kept + 150 new > 400');
  assert.strictEqual(st2.gone.length, 300);
});

test('review 2.3: a stale record whose title is here under a new id with a unique title key goes, at a silent start and at a compare', function () {
  var base = films('sA', 100), st = primed(base);
  CH.run(st, cat(base), cat(base.slice(1)), ctx());
  assert.deepStrictEqual(goneIds(st), ['sA:m:0']);
  // A silent start (the source's list after an untrusted one) where Film 0 is back under another id.
  st.sus['sA|movie'] = NOW;
  var back = base.slice(1).concat([m('sA', 9000, 'Film 0 (1950)')]);
  CH.run(st, cat(base.slice(1)), cat(back), ctx({ now: NOW + 1 }));
  assert.deepStrictEqual(st.gone, [], 'dropped on the title key, not only the id');
  // At a compare: a record left behind while the title sat in both lists under another id goes silently.
  var st2 = primed(back);
  CH.run(st2, cat(base), cat(base.slice(1)), ctx({ now: NOW - 10 }));
  assert.deepStrictEqual(goneIds(st2), ['sA:m:0']);
  CH.run(st2, cat(back), cat(back), ctx());
  assert.deepStrictEqual([st2.gone.length, st2.ch.length], [0, 0]);
  // Two titles of the source with that key: nothing is claimed, the record ages as before.
  var st3 = primed(back);
  CH.run(st3, cat(base), cat(base.slice(1)), ctx({ now: NOW - 10 }));
  var twice = back.concat([m('sA', 9001, 'Film 0 (1950)')]);
  CH.run(st3, cat(twice), cat(twice), ctx());
  assert.deepStrictEqual(goneIds(st3), ['sA:m:0']);
  assert.strictEqual(st3.gone[0].m, 2);
});

test('review 2.4: the hidden-category gate hashes the hidden keys once per summary (400 records x 600 hidden, < 10 ms)', function () {
  var st = CH.empty(), hidden = { __adult: 1 }, i;
  for (i = 0; i < 600; i++) hidden['movie|Category number ' + i + ' with a long provider name'] = 1;
  for (i = 0; i < CH.GONE_MAX; i++) st.gone.push({ id: 'sA:m:' + i, k: 'movie', s: 'sA', t: 'T' + i, y: 0, g: 'G' + (i % 900), gh: require('../js/core/util.js').hash('movie|Category number ' + (i % 900) + ' with a long provider name'), a: 0, tk: '', at: NOW, m: 1 });
  CH.summary(st, { now: NOW, get: function () { return null; }, allowed: whole, allowedGone: whole, saved: function () { return false; } }); // warm up
  var best = Infinity;
  for (var rep = 0; rep < 3; rep++) {
    var t0 = process.hrtime(), hs = CH.hiddenHashes(hidden);
    var c = CH.summary(st, { now: NOW, get: function () { return null; }, allowed: whole, saved: function () { return false; },
      allowedGone: function (g) { return CH.goneAllowed(g, hidden, false, false, hs); } });
    var d = process.hrtime(t0); best = Math.min(best, d[0] * 1000 + d[1] / 1e6);
  }
  var shown = 0; for (i = 0; i < CH.GONE_MAX; i++) if (i % 900 >= 600) shown++;
  assert.strictEqual(c.counts.g, shown);
  assert.ok(best < 10, 'took ' + best.toFixed(2) + ' ms');
  assert.ok(/hiddenHashes\(h\)/.test(read('js/app.js')), 'the app builds the set once per summary');
});

test('review 2.5: renumbering of more than a quarter is no change, not a "lost many titles" note', function () {
  var prev = films('sA', 400), st = primed(prev);
  var cur = prev.slice(150).concat(prev.slice(0, 150).map(function (it, j) { return m('sA', 5000 + j, it.title); }));
  var r = CH.run(st, cat(prev), cat(cur), ctx());
  assert.deepStrictEqual(r.compared, ['sA|movie']);
  assert.deepStrictEqual(r.skipped, []);
  assert.strictEqual(st.skip['sA|movie'], undefined);
  assert.deepStrictEqual([st.ch.length, st.gone.length], [0, 0]);
});

test('review 2.6: after a compare only Home and Health redraw; at boot only where the catalog lacks provider dates', function () {
  var app = read('js/app.js');
  var fn = app.slice(app.indexOf('  function changeScreens('), app.indexOf('\n  }\n', app.indexOf('  function changeScreens(')) + 4);
  assert.ok(fn.length > 30);
  var calls = [];
  var mk = function (n) { return { dataChanged: function () { calls.push(n); } }; };
  var fake = { screens: { home: mk('home'), health: mk('health'), search: mk('search'), live: mk('live') } };
  new Function('app', fn + '\nchangeScreens();')(fake);
  assert.deepStrictEqual(calls.sort(), ['health', 'home']);
  assert.ok(/loadChanges\(function \(\) \{ if \(chgState\.ch\.length && !providerDated\(\)\) changeScreens\(\); \}\)/.test(app));
  var pd = app.slice(app.indexOf('  function providerDated('), app.indexOf('\n  }\n', app.indexOf('  function providerDated(')) + 4);
  var dated = function (n) { var l = []; for (var i = 0; i < n; i++) l.push({ added: 5 }); return l; };
  var run = function (kinds) { return new Function('app', pd + '\nreturn providerDated();')({ catalog: { kinds: kinds } }); };
  assert.strictEqual(run({ movie: dated(3), series: dated(3) }), true);
  assert.strictEqual(run({ movie: dated(3), series: dated(2) }), false, 'a kind with fewer than 3 dated titles shows first seen');
  assert.strictEqual(run({ movie: [], series: [] }), false);
});
