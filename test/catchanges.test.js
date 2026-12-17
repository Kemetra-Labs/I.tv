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

test('bounded: at most CH_MAX changes and GONE_MAX records, and the summary says when the count is capped', function () {
  var prev = films('sA', 2000), st = primed(prev);
  CH.run(st, cat(prev), cat(prev.slice(450).concat(films('sA', 600, 50000))), ctx());
  assert.strictEqual(st.ch.length, CH.CH_MAX); assert.strictEqual(st.gone.length, CH.GONE_MAX);
  assert.ok(JSON.stringify(st).length < 120 * 1024, JSON.stringify(st).length);
  var c = CH.summary(st, { now: NOW, get: function (id) { return { id: id }; }, allowed: whole, allowedGone: whole, saved: function () { return false; } });
  assert.strictEqual(c.capped, true); assert.strictEqual(c.counts.n, CH.CH_MAX);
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

test('large catalog: comparing 100k titles with churn stays inside a time budget', function () {
  var n = 100000, prev = [], cur = [], i;
  for (i = 0; i < n; i++) prev.push(m('sA', i, 'Title ' + i + ' (' + (1950 + i % 70) + ')'));
  for (i = 0; i < n; i++) if (i % 100) cur.push(prev[i]);                 // 1% leave
  for (i = 0; i < 1000; i++) cur.push(m('sA', n + i, 'Arrival ' + i + ' (2026)')); // 1000 arrive
  for (i = 0; i < 300; i++) cur.push(m('sA', 2 * n + i, 'Title ' + (i * 100) + ' (' + (1950 + (i * 100) % 70) + ')')); // renumbered
  var pc = cat(prev), cc = cat(cur), st = primed([prev[1]]);
  st.seen['sA|movie'] = NOW - 1;
  var t0 = Date.now();
  CH.run(st, pc, cc, ctx());
  var ms = Date.now() - t0;
  assert.ok(ms < 1500, 'took ' + ms + ' ms');
  var c = sts(st), byState = { n: 0, b: 0, v: 0 };
  for (var k in c) byState[c[k]]++;
  assert.strictEqual(byState.n, CH.CH_MAX, 'bounded');
  assert.ok(st.gone.length <= CH.GONE_MAX);
  assert.ok(!c['sA:m:200000'], 'a renumbered title is not first seen');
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
  assert.ok(/if \(!items\.length && app\.firstSeen\)/.test(br), 'provider dates first; first seen only when they are absent');
  assert.ok(br.indexOf("x.why === 'seen' ? t('chg.firstSeen')") > 0, 'the spotlight never calls a first-seen title "recently added"');
  assert.ok(read('js/ui/screen-health.js').indexOf('changeRows(out)') > 0);
  assert.ok(!/toast[^\n]*chg\./.test(app + br), 'no notification');
});

test('i18n: every key in EN and AR, Arabic is Arabic, never "new release"', function () {
  var keys = ['row.firstSeenMovies', 'row.firstSeenSeries', 'chg.title', 'chg.note', 'chg.notYet', 'chg.notYetNote', 'chg.firstSeen', 'chg.back', 'chg.updated',
    'chg.version', 'chg.gone', 'chg.goneNote', 'chg.savedBack', 'chg.savedGone', 'chg.partial', 'chg.suspect', 'chg.kind.movie', 'chg.kind.series'];
  keys.forEach(function (k) {
    I.setLang('en'); var en = I.t(k);
    I.setLang('ar'); var ar = I.t(k);
    assert.ok(en && en !== k, 'en ' + k); assert.ok(ar && ar !== k && ar !== en, 'ar ' + k);
    assert.ok(/[\u0600-\u06FF]/.test(ar), 'arabic ' + k);
    assert.ok(!/new release/i.test(en), k);
  });
  I.setLang('en');
});
