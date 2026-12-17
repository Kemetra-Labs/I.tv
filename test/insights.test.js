// My Entertainment Insights (lane E2): js/core/insights.js (observed seconds only, local-day buckets, bounds,
// coverage, hostile saved data), the Library wiring (off by default, private session, reset, retention), the
// player glue (Watcher: previews, pauses, blocked and adult content never counted) and the privacy walls
// (never in a transfer code, a backup, the companion, or on Home). Every clock is injected: nothing here reads
// the wall clock (the file passes with the system clock shifted +-400 days). The screen itself is in
// test/insights-screen.test.js.
process.env.TZ = 'America/New_York'; // a zone with DST, so the day-boundary tests are real (set before any Date is made)
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var INS = require('../js/core/insights.js');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');
var T = require('../js/core/transfer.js');
var U = require('../js/core/util.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }

function at(y, mo, d, h, mi, s) { return new Date(y, mo - 1, d, h || 0, mi || 0, s || 0).getTime(); }
var NOW = at(2026, 12, 17, 20, 0);
var TZ_OK = new Date(2026, 6, 1).getTimezoneOffset() === 240 && new Date(2026, 0, 1).getTimezoneOffset() === 300;
var libs = [];
function lib(store, id) { var l = new L.Library(store || S.makeStore(S.memoryLs()), id || 'p'); libs.push(l); return l; }
test.after(function () { libs.forEach(function (l) { clearTimeout(l.timer); }); });
function on(d, now) { INS.setOn(d, true, now || NOW); return d; }
function enabled(now) { return on(INS.empty(), now); }
function movie(id, extra) { var o = { id: id, kind: 'movie', title: 'Film ' + id, group: 'Movies', genre: 'Comedy' }; for (var k in extra || {}) o[k] = extra[k]; return o; }
function live(id, extra) { var o = { id: id, kind: 'live', title: 'Channel ' + id, group: 'News' }; for (var k in extra || {}) o[k] = extra[k]; return o; }
function series(id, extra) { var o = { id: id, kind: 'series', title: 'Show ' + id, group: 'Series', genre: 'Drama' }; for (var k in extra || {}) o[k] = extra[k]; return o; }
function ep(id, sid, extra) { var o = { id: id, kind: 'episode', seriesId: sid, title: 'Ep ' + id, season: 1, episode: 1 }; for (var k in extra || {}) o[k] = extra[k]; return o; }
function dayAt(n) { return at(2026, 12, 17 - n, 21, 0); }
// Records sec seconds in chunks (one add is at most ADD_MAX, like the collector's hand-overs).
function add(d, it, sec, now, kids) {
  var desc = INS.describe(it, {}), ok = false;
  while (sec > 0) { var n = Math.min(sec, 3000); ok = INS.add(d, desc, n, now, { kids: kids !== false }); if (!ok) return false; sec -= n; }
  return ok;
}

/* ---------------- local days, DST ---------------- */

test('day arithmetic is pure UTC calendar arithmetic: no DST, no time zone data needed', function () {
  // Runs everywhere (it never skips): these day numbers are built from UTC midnights of the y/m/d only.
  assert.strictEqual(INS.dayNum('20260309') - INS.dayNum('20260308'), 1);
  assert.strictEqual(INS.dayNum('20261102') - INS.dayNum('20261101'), 1);
  assert.strictEqual(INS.keyOfNum(INS.dayNum('20260308') + 1), '20260309');
  assert.strictEqual(INS.keyOfNum(INS.dayNum('20261101') + 1), '20261102');
  assert.strictEqual(INS.keyOfNum(INS.dayNum('20261231') + 1), '20270101');
  assert.strictEqual(INS.keyOfNum(INS.dayNum('20240228') + 1), '20240229');
  assert.strictEqual(INS.dayNum('20270101') - INS.dayNum('20260101'), 365);
  for (var n = INS.dayNum('20260101'); n < INS.dayNum('20270101'); n++) assert.strictEqual(INS.dayNum(INS.keyOfNum(n)), n);
});

test('day keys are the local calendar date; a 23 or 25 hour day is one day (real DST check when the zone database exists)', function () {
  if (!TZ_OK) {
    // No tz data (a bare container or a TV-like Node): the local zone has no DST, so only what holds in any fixed zone is checked.
    assert.strictEqual(INS.dayKey(at(2026, 3, 8, 23, 59)), '20260308');
    assert.strictEqual(INS.dayKey(at(2026, 3, 9, 0, 0)), '20260309');
    assert.strictEqual(INS.dayKey(at(2026, 11, 1, 23, 59)), '20261101');
    assert.strictEqual(INS.dayKey(at(2026, 11, 2, 0, 0)), '20261102');
    return;
  }
  // 2026-03-08 has 23 hours, 2026-11-01 has 25 hours in New York.
  assert.strictEqual(INS.dayKey(at(2026, 3, 8, 0, 30)), '20260308');
  assert.strictEqual(INS.dayKey(at(2026, 3, 8, 23, 59)), '20260308');
  assert.strictEqual(INS.dayKey(at(2026, 3, 9, 0, 0)), '20260309');
  assert.strictEqual(INS.dayKey(at(2026, 11, 1, 0, 30)), '20261101');
  assert.strictEqual(INS.dayKey(at(2026, 11, 1, 23, 59)), '20261101');
  assert.strictEqual(INS.dayKey(at(2026, 11, 2, 0, 0)), '20261102');
  // Midnight to midnight is 23 / 25 hours: dividing milliseconds by a day would be wrong, the calendar is not.
  assert.strictEqual(at(2026, 3, 9, 0, 0) - at(2026, 3, 8, 0, 0), 23 * 3600000);
  assert.strictEqual(at(2026, 11, 2, 0, 0) - at(2026, 11, 1, 0, 0), 25 * 3600000);
  assert.strictEqual(INS.dayNum('20260309') - INS.dayNum('20260308'), 1);
  assert.strictEqual(INS.dayNum('20261102') - INS.dayNum('20261101'), 1);
  for (var n = INS.dayNum('20260301'); n < INS.dayNum('20260320'); n++) assert.strictEqual(INS.dayNum(INS.keyOfNum(n)), n);
  // The 7-day window that crosses the change is seven distinct consecutive local dates, each with its own seconds.
  var d = enabled(at(2026, 3, 1, 12)), now = at(2026, 3, 10, 12), k;
  for (k = 4; k <= 10; k++) assert.ok(INS.add(d, { kind: 'movie', titleId: 'm' }, 60 * k, at(2026, 3, k, 23, 30), { kids: true }));
  var s = INS.summary(d, now, {});
  assert.deepStrictEqual(s.days.map(function (x) { return x.key; }), ['20260304', '20260305', '20260306', '20260307', '20260308', '20260309', '20260310']);
  assert.deepStrictEqual(s.days.map(function (x) { return x.sec; }), [240, 300, 360, 420, 480, 540, 600]);
  // 23:30 and 00:30 around midnight of the 25-hour day stay on their own dates.
  var f = enabled(at(2026, 10, 30, 12));
  INS.add(f, { kind: 'live', chId: 'c' }, 30, at(2026, 11, 1, 0, 30), {}); INS.add(f, { kind: 'live', chId: 'c' }, 40, at(2026, 11, 1, 23, 30), {}); INS.add(f, { kind: 'live', chId: 'c' }, 50, at(2026, 11, 2, 0, 5), {});
  assert.deepStrictEqual(Object.keys(f.d).sort(), ['20261101', '20261102']);
  assert.strictEqual(f.d['20261101'].l, 70); assert.strictEqual(f.d['20261102'].l, 50);
});

test('day key validation rejects impossible dates and odd values', function () {
  ['20260101', '20261231', '20240229'].forEach(function (k) { assert.ok(INS.validKey(k), k); });
  ['20260231', '20261301', '20260100', '2026121', '202612170', 'x', '', null, 20261217, '19991231', '21000101x', {}, []].forEach(function (k) { assert.ok(!INS.validKey(k), String(k)); });
});

/* ---------------- recording: only what was observed ---------------- */

test('off by default: nothing is recorded and a fresh state is empty', function () {
  var d = INS.empty();
  assert.strictEqual(d.on, false);
  assert.strictEqual(INS.add(d, { kind: 'movie', titleId: 'x' }, 30, NOW, {}), false);
  assert.deepStrictEqual(d.d, {});
  var l = lib();
  assert.strictEqual(l.insightsOn(), false);
  assert.strictEqual(l.recordInsight({ kind: 'movie', titleId: 'x' }, 30, NOW, false), false);
  assert.strictEqual(INS.hasData(l.insights()), false);
  l.flush();
  assert.strictEqual(l.store.get('p.p.insights', null), null, 'nothing is written for a profile that never turned it on');
});

test('add: whole seconds by kind and day, with channel / title hashes and genre text, hashed ids only, never raw ids or names', function () {
  var d = enabled();
  assert.ok(add(d, live('s1:l:101'), 120, NOW));
  assert.ok(add(d, movie('s1:m:5', { genre: 'Comedy, Drama' }), 90, NOW));
  assert.ok(add(d, ep('s1:e:9', 's1:s:2'), 60, NOW));
  var day = d.d['20261217'];
  assert.strictEqual(day.l, 120); assert.strictEqual(day.m, 90); assert.strictEqual(day.e, 60);
  assert.deepStrictEqual(day.g, { comedy: 90, drama: 90 });
  assert.strictEqual(Object.keys(day.c).length, 1); assert.strictEqual(Object.keys(day.t).length, 2);
  var json = JSON.stringify(d);
  assert.ok(!/s1:l:101|s1:m:5|s1:e:9|s1:s:2|Channel|Film|Show/.test(json), 'no id or title is stored');
  assert.ok(Object.keys(day.c).every(function (k) { return /^[0-9a-f]{16}$/.test(k); }));
  assert.strictEqual(INS.hid('l:s1:l:101'), Object.keys(day.c)[0]);
});

test('add refuses what is not a real count of seconds, an unknown kind, an unset clock', function () {
  var d = enabled(), desc = { kind: 'movie', titleId: 'm' };
  [0, -5, 0.4, NaN, Infinity, '30', null, undefined, INS.ADD_MAX + 1].forEach(function (v) { assert.strictEqual(INS.add(d, desc, v, NOW, {}), false, String(v)); });
  assert.strictEqual(INS.add(d, { kind: 'catchup', titleId: 'm' }, 30, NOW, {}), false);
  assert.strictEqual(INS.add(d, { kind: '__proto__' }, 30, NOW, {}), false);
  assert.strictEqual(INS.add(d, null, 30, NOW, {}), false);
  assert.strictEqual(INS.add(d, desc, 30, 0, {}), false, 'clock not set');
  assert.strictEqual(INS.add(d, desc, 30, Date.UTC(2019, 5, 1), {}), false, 'a clock before 2020 is "not set"');
  assert.strictEqual(INS.add(d, desc, 30, NaN, {}), false);
  assert.deepStrictEqual(d.d, {});
  assert.strictEqual(INS.add(d, desc, 12.9, NOW, {}), true); assert.strictEqual(d.d['20261217'].m, 12, 'floored, never rounded up');
  // One kind cannot exceed a day in a day.
  var full = enabled();
  for (var i = 0; i < 30; i++) INS.add(full, { kind: 'live', chId: 'c' }, 3600, NOW, {});
  assert.strictEqual(full.d['20261217'].l, INS.SEC_DAY_MAX);
});

test('bounds: per-day lists keep the biggest, zapping noise is replaced, retention drops old days', function () {
  var d = enabled(), i;
  for (i = 0; i < 12; i++) INS.add(d, { kind: 'live', chId: 'big' + i }, 600, NOW, {});
  INS.add(d, { kind: 'live', chId: 'zap1' }, 5, NOW, {}); // list full of real entries: the newcomer is not listed
  assert.strictEqual(Object.keys(d.d['20261217'].c).length, INS.DAY_TOP);
  assert.ok(!(INS.hid('l:zap1') in d.d['20261217'].c));
  assert.strictEqual(d.d['20261217'].l, 12 * 600 + 5, 'totals still count it');
  var z = enabled();
  for (i = 0; i < 12; i++) INS.add(z, { kind: 'live', chId: 'z' + i }, 3, NOW, {});
  INS.add(z, { kind: 'live', chId: 'real' }, 900, NOW, {}); // a small noise counter makes room
  assert.strictEqual(Object.keys(z.d['20261217'].c).length, INS.DAY_TOP);
  assert.strictEqual(z.d['20261217'].c[INS.hid('l:real')], 900);
  // Genres: at most GENRE_TOP per day.
  var g = enabled();
  for (i = 0; i < 25; i++) INS.add(g, { kind: 'movie', titleId: 'm' + i, genres: ['genre' + (i < 10 ? 'a' : 'b') + i] }, 100, NOW, {});
  assert.ok(Object.keys(g.d['20261217'].g).length <= INS.GENRE_TOP);
  // Retention: a day older than RETAIN_DAYS goes when the next second is recorded.
  var r = enabled(at(2026, 6, 1, 12));
  INS.add(r, { kind: 'movie', titleId: 'a' }, 60, at(2026, 6, 1, 12), {});
  INS.add(r, { kind: 'movie', titleId: 'a' }, 60, at(2026, 6, 1 + INS.RETAIN_DAYS - 1, 12), {});
  assert.strictEqual(Object.keys(r.d).length, 2, 'both inside the window');
  INS.add(r, { kind: 'movie', titleId: 'a' }, 60, at(2026, 6, 1 + INS.RETAIN_DAYS, 12), {});
  assert.strictEqual(Object.keys(r.d).length, 2, 'the oldest day left');
  assert.ok(!('20260601' in r.d));
  // A saved object with more days than the cap keeps the newest.
  var big = { v: 1, on: true, since: '20260101', d: {} };
  for (i = 0; i < 200; i++) big.d[INS.keyOfNum(INS.dayNum('20260101') + i)] = { l: 10 };
  var c = INS.clean(big), keys = Object.keys(c.d).sort();
  assert.strictEqual(keys.length, INS.MAX_DAYS);
  assert.strictEqual(keys[keys.length - 1], INS.keyOfNum(INS.dayNum('20260101') + 199));
});

test('genre text is sanitized: no addresses, markup, reserved names, numbers only', function () {
  assert.strictEqual(INS.genreKey('  Sci-Fi  '), 'sci-fi');
  assert.strictEqual(INS.genreKey('كوميديا'), 'كوميديا');
  ['', 'a', 'http://x.example/p', 'a@b', '<b>', 'x'.repeat(31), '__proto__', 'constructor', 'toString', '2024', 'a\u0000b', 'back\\slash', null, 5, {}].forEach(function (g) { assert.strictEqual(INS.genreKey(g), '', String(g)); });
  assert.deepStrictEqual(INS.genresOf({ genre: 'Drama / Comedy, constructor | http://x/y ; Drama' }), ['drama', 'comedy']);
  assert.deepStrictEqual(INS.genresOf({ genre: '', genreAr: 'دراما، كوميديا' }), ['دراما', 'كوميديا'], 'the Arabic genre stands in when the provider sent none');
  assert.deepStrictEqual(INS.genresOf({}), []);
  assert.deepStrictEqual(INS.genresOf({ genre: 42 }), []);
  assert.deepStrictEqual(INS.genresOf(null), []);
  var d = enabled();
  INS.add(d, { kind: 'movie', titleId: 'm', genres: ['__proto__', 'http://evil/x', 'Fine'] }, 60, NOW, {});
  assert.deepStrictEqual(Object.keys(d.d['20261217'].g), ['fine']);
  assert.strictEqual(({}).polluted, undefined);
});

/* ---------------- coverage honesty ---------------- */

test('since, off and gaps: counting dates are kept and days outside them are not counted', function () {
  var d = INS.empty();
  assert.strictEqual(INS.setOn(d, true, at(2026, 12, 1, 9)), true);
  assert.strictEqual(d.since, '20261201');
  assert.strictEqual(INS.setOn(d, true, at(2026, 12, 1, 10)), false, 'already on');
  assert.strictEqual(INS.setOn(d, false, at(2026, 12, 5, 9)), true);
  assert.strictEqual(d.off, '20261205'); assert.strictEqual(d.on, false);
  assert.strictEqual(INS.add(d, { kind: 'movie', titleId: 'x' }, 60, at(2026, 12, 6, 9), {}), false, 'off: nothing counted');
  INS.setOn(d, true, at(2026, 12, 10, 9));
  assert.deepStrictEqual(d.gaps, [['20261206', '20261209']]);
  assert.strictEqual(d.off, ''); assert.strictEqual(d.since, '20261201', 'the first date is kept');
  var c = function (k) { return INS.counted(d, k); };
  assert.ok(!c('20261130') && c('20261201') && c('20261205') && !c('20261206') && !c('20261209') && c('20261210') && c('20261217'));
  // Off again: the days after the off date are not counted either.
  INS.setOn(d, false, at(2026, 12, 12, 9));
  assert.ok(c('20261212') && !c('20261213'));
  // Re-enabling the same day leaves no gap.
  var e = enabled(at(2026, 12, 1, 9)); INS.setOn(e, false, at(2026, 12, 2, 9)); INS.setOn(e, true, at(2026, 12, 2, 20));
  assert.deepStrictEqual(e.gaps, []);
  // An unset clock cannot turn it on (no "since" date to promise), but can always turn it off.
  var u = INS.empty();
  assert.strictEqual(INS.setOn(u, true, 0), false); assert.strictEqual(u.on, false);
  var v = enabled(); assert.strictEqual(INS.setOn(v, false, 0), true); assert.strictEqual(v.on, false);
});

test('the week comparison is made only when both weeks were fully counted; uncounted days are null, not 0', function () {
  var d = enabled(at(2026, 12, 14, 12)); // counting began on the 14th
  add(d, movie('m1'), 1800, at(2026, 12, 14, 20)); add(d, movie('m1'), 3600, at(2026, 12, 16, 20)); add(d, live('c1'), 600, NOW);
  var s = INS.summary(d, NOW, {});
  assert.strictEqual(s.state, 'data');
  assert.strictEqual(s.coverage.since, '20261214');
  assert.strictEqual(s.coverage.weekCounted, false, 'the 11th to 13th were before counting began');
  assert.strictEqual(s.trend, 'unknown');
  assert.strictEqual(s.week.total, 1800 + 3600 + 600);
  assert.strictEqual(s.week.movie, 5400); assert.strictEqual(s.week.live, 600);
  assert.deepStrictEqual(s.days.map(function (x) { return x.sec; }), [null, null, null, 1800, 0, 3600, 600], 'days before counting are unknown, counted days without viewing are 0');
  assert.deepStrictEqual(s.days.map(function (x) { return x.counted; }), [false, false, false, true, true, true, true]);
  // Two full weeks of counting: a real comparison, in whole minutes.
  var f = enabled(at(2026, 12, 1, 12));
  add(f, movie('m1'), 3600, at(2026, 12, 8, 20)); add(f, movie('m1'), 7200, at(2026, 12, 16, 20));
  var t2 = INS.summary(f, NOW, {});
  assert.strictEqual(t2.coverage.weekCounted && t2.coverage.previousCounted, true);
  assert.strictEqual(t2.trend, 'up'); assert.strictEqual(t2.deltaSec, 3600);
  assert.strictEqual(t2.complete.previous.total, 3600); assert.strictEqual(t2.complete.current.total, 7200);
  var down = enabled(at(2026, 12, 1, 12));
  add(down, movie('m1'), 7200, at(2026, 12, 8, 20)); add(down, movie('m1'), 600, at(2026, 12, 16, 20));
  assert.strictEqual(INS.summary(down, NOW, {}).trend, 'down');
  var same = enabled(at(2026, 12, 1, 12));
  add(same, movie('m1'), 600, at(2026, 12, 8, 20)); add(same, movie('m1'), 600, at(2026, 12, 16, 20));
  assert.strictEqual(INS.summary(same, NOW, {}).trend, 'same');
  // A gap while counting was off breaks the comparison again.
  INS.setOn(f, false, at(2026, 12, 3, 9)); INS.setOn(f, true, at(2026, 12, 14, 9));
  var g = INS.summary(f, NOW, {});
  assert.strictEqual(g.coverage.previousCounted, false); assert.strictEqual(g.trend, 'unknown');
  assert.strictEqual(g.deltaSec, undefined, 'no number without a verdict');
});

test('M2: the up / down / same verdict uses the 7 complete days to yesterday against the 7 before; today never decides it', function () {
  // NOW is 2026-12-17 20:00: complete windows are 12-10..12-16 and 12-03..12-09.
  var f = enabled(at(2026, 12, 3, 9));
  add(f, movie('m1'), 600, at(2026, 12, 5, 20)); add(f, movie('m1'), 600, at(2026, 12, 12, 20));
  var s0 = INS.summary(f, NOW, {});
  assert.strictEqual(s0.trend, 'same');
  // A huge "today so far" changes the headline week but not the verdict: today is not over.
  add(f, movie('m1'), 3 * 3600, NOW);
  var s1 = INS.summary(f, NOW, {});
  assert.strictEqual(s1.week.total, 600 + 3 * 3600, 'the headline week still shows today so far');
  assert.strictEqual(s1.trend, 'same'); assert.strictEqual(s1.deltaSec, 0);
  assert.strictEqual(s1.complete.current.total, 600); assert.strictEqual(s1.complete.previous.total, 600);
  // The same data viewed at 00:05 the next day: the big day is now complete and decides.
  var s2 = INS.summary(f, at(2026, 12, 18, 0, 5), {});
  assert.strictEqual(s2.trend, 'up');
  // Counting began 12-04: the old "7 days incl. today vs the 7 before" windows were fully counted, the complete ones are not (12-03 is missing).
  var g = enabled(at(2026, 12, 4, 9)); add(g, movie('m1'), 600, at(2026, 12, 12, 20));
  var sg = INS.summary(g, NOW, {});
  assert.strictEqual(sg.coverage.weekCounted, true, 'the headline week itself is fully counted');
  assert.strictEqual(sg.coverage.previousCounted, false);
  assert.strictEqual(sg.trend, 'unknown'); assert.strictEqual(sg.deltaSec, undefined);
  // Counted from yesterday only: no verdict either (suppressed), headline still shown.
  var y = enabled(at(2026, 12, 16, 9)); add(y, movie('m1'), 600, NOW);
  var sy = INS.summary(y, NOW, {});
  assert.strictEqual(sy.trend, 'unknown'); assert.strictEqual(sy.week.total, 600);
  // Down, and a one-minute difference is still a difference (whole minutes).
  var dn = enabled(at(2026, 12, 3, 9)); add(dn, movie('m1'), 660, at(2026, 12, 5, 20)); add(dn, movie('m1'), 600, at(2026, 12, 12, 20));
  var sd = INS.summary(dn, NOW, {});
  assert.strictEqual(sd.trend, 'down'); assert.strictEqual(sd.deltaSec, 60);
});

test('M1: finished titles count only days when counting was on, never before since, in a gap or after off; nothing counted is said, not shown as 0', function () {
  var w = {}; w.old1 = at(2026, 12, 1, 10); w.before = at(2026, 12, 9, 23); w.pre = at(2026, 12, 12, 8); w.gap = at(2026, 12, 14, 8); w.ok1 = at(2026, 12, 16, 8); w.ok2 = at(2026, 12, 17, 9);
  var classify = function () { return 'movie'; };
  // Counting began 12-12, was off 12-13..12-15 (a gap), and is on again.
  var d = enabled(at(2026, 12, 12, 7)); INS.setOn(d, false, at(2026, 12, 12, 22)); INS.setOn(d, true, at(2026, 12, 16, 7));
  assert.deepStrictEqual(d.gaps, [['20261213', '20261215']]);
  var s = INS.summary(d, NOW, { watched: w, classify: classify });
  assert.strictEqual(s.finished.movies, 3, 'pre (12-12, the first counted day), ok1 and ok2; not 12-01, 12-09, or the gap day 12-14');
  assert.strictEqual(s.finished.from, '20261212'); assert.strictEqual(s.finished.full, false); assert.strictEqual(s.finished.counted, true);
  // Counting began today: yesterday's and last week's stamps are not claimed.
  var t = enabled(NOW), st = INS.summary(t, NOW, { watched: w, classify: classify });
  assert.strictEqual(st.finished.movies, 1); assert.strictEqual(st.finished.from, '20261217');
  // Nothing counted in the window (counting off since long ago / never started with data): counted false, no numbers.
  var none = INS.empty(); none.d['20261216'] = { l: 60, m: 0, e: 0, g: {}, c: {}, t: {}, a: 1 };
  var sn = INS.summary(none, NOW, { watched: w, classify: classify });
  assert.strictEqual(sn.finished.counted, false); assert.strictEqual(sn.finished.movies, 0); assert.strictEqual(sn.finished.full, false);
  // A full 30 days of counting is labelled as such.
  var full = enabled(at(2026, 11, 1, 9)), sf = INS.summary(full, NOW, { watched: w, classify: classify });
  assert.strictEqual(sf.finished.full, true); assert.strictEqual(sf.finished.movies, 6, 'no gap and counting since before the window: all six stamps are inside the 30 days');
});

test('M1/M2/L3: a day that reads "not counted" never carries minutes, in the days list or in any total', function () {
  var d = INS.empty(); d.since = '20261214'; d.on = true;
  d.d['20261212'] = { l: 3600, m: 0, e: 0, g: {}, c: {}, t: {}, a: 0 }; // before since: stray data
  d.d['20261215'] = { l: 60, m: 0, e: 0, g: {}, c: {}, t: {}, a: 0 };
  var s = INS.summary(d, NOW, {});
  var day10 = s.days.filter(function (x) { return x.key === '20261212'; })[0];
  assert.strictEqual(day10.counted, false); assert.strictEqual(day10.sec, null);
  assert.strictEqual(s.week.total, 60);
});

test('L1: when the gap list overflows, the dropped gap\'s days stay "not counted" (since moves past it)', function () {
  var d = enabled(at(2026, 1, 1, 9)), day = at(2026, 1, 1, 9), i;
  // Ten off / on cycles, each leaving a one-day gap: the two oldest gaps do not fit.
  for (i = 0; i < 10; i++) {
    var off = at(2026, 1, 2 + i * 4, 9), on2 = at(2026, 1, 4 + i * 4, 9);
    INS.setOn(d, false, off); INS.setOn(d, true, on2);
  }
  assert.strictEqual(d.gaps.length, 8);
  // gaps were [Jan 3..3], [Jan 7..7], ..., the first two (Jan 3 and Jan 7) were dropped.
  assert.strictEqual(d.gaps[0][0], '20260111');
  assert.strictEqual(d.since, '20260108', 'since is the day after the newest dropped gap');
  assert.ok(!INS.counted(d, '20260103') && !INS.counted(d, '20260107'), 'the dropped gaps\' days are not counted');
  assert.ok(!INS.counted(d, '20260101') && !INS.counted(d, '20260105'), 'neither is anything before since');
  assert.ok(INS.counted(d, '20260108') && !INS.counted(d, '20260111'));
  // They read null (not 0) in a report whose window covers them.
  var now = at(2026, 1, 20, 12), s = INS.summary(d, now, {});
  var k3 = s.days.filter(function (x) { return x.key === '20260103'; })[0];
  assert.strictEqual(k3, undefined, 'outside the 7-day list');
  var wide = INS.summary(d, at(2026, 1, 9, 12), {});
  wide.days.forEach(function (x) { if (x.key < '20260108') assert.strictEqual(x.sec, null, x.key); });
  // Data older than the new since is gone with it, not left to read as minutes.
  var e = enabled(at(2026, 1, 1, 9)); INS.add(e, { kind: 'live', chId: 'c' }, 120, at(2026, 1, 1, 12), {});
  for (i = 0; i < 9; i++) { INS.setOn(e, false, at(2026, 1, 2 + i * 4, 9)); INS.setOn(e, true, at(2026, 1, 4 + i * 4, 9)); }
  assert.strictEqual(e.d['20260101'], undefined);
  // The same rule when a saved object holds more gaps than fit (cleaned on load).
  var raw = { on: true, since: '20260101', gaps: [] };
  for (i = 0; i < 10; i++) raw.gaps.push([INS.keyOfNum(INS.dayNum('20260103') + i * 4), INS.keyOfNum(INS.dayNum('20260103') + i * 4)]);
  var c = INS.clean(raw);
  assert.strictEqual(c.gaps.length, 8); assert.strictEqual(c.since, '20260108');
  assert.ok(!INS.counted(c, '20260103') && !INS.counted(c, '20260107'));
});

test('L2: turning off with an unset clock is remembered; the next turn-on starts a fresh since and earlier days are not counted', function () {
  var d = enabled(at(2026, 12, 1, 9)); add(d, movie('m1'), 600, at(2026, 12, 5, 20));
  assert.strictEqual(INS.setOn(d, false, 0), true);
  assert.strictEqual(d.on, false); assert.strictEqual(d.offUnknown, true); assert.strictEqual(d.off, '');
  // Off and unknown: days after the last known day are not counted (nothing is claimed for them).
  assert.ok(INS.counted(d, '20261205') && !INS.counted(d, '20261206'));
  var off = INS.summary(d, NOW, {});
  assert.strictEqual(off.coverage.offUnknown, true); assert.strictEqual(off.coverage.off, '');
  // The marker survives a save / load, and cleaning twice changes nothing.
  var again = INS.clean(JSON.parse(JSON.stringify(d)));
  assert.deepStrictEqual(again, d); assert.strictEqual(again.offUnknown, true);
  // Still refused to turn on without a clock.
  assert.strictEqual(INS.setOn(d, true, 0), false); assert.strictEqual(d.offUnknown, true);
  // Turned on with a clock: fresh since, no invented gap or history, earlier data not claimed.
  assert.strictEqual(INS.setOn(d, true, NOW), true);
  assert.strictEqual(d.since, '20261217'); assert.deepStrictEqual(d.gaps, []); assert.strictEqual(d.offUnknown, undefined); assert.strictEqual(d.off, '');
  assert.ok(!INS.counted(d, '20261205') && INS.counted(d, '20261217'));
  assert.strictEqual(INS.summary(d, NOW, {}).week.total, 0);
  // A normal off (clock fine) does not carry the marker.
  INS.setOn(d, false, NOW); assert.strictEqual(d.offUnknown, undefined); assert.strictEqual(d.off, '20261217');
  // A first-ever off with an unset clock, then on: no earlier data, plain since.
  var e = INS.empty(); assert.strictEqual(INS.setOn(e, false, 0), false, 'already off: nothing changes');
  // reset clears the marker.
  var u = enabled(); INS.setOn(u, false, 0); INS.reset(u, NOW); assert.strictEqual(u.offUnknown, undefined);
});

test('L3: saved on:true without a start date is repaired (since from the earliest data day, or switched off), never minutes next to "not counted"', function () {
  var withData = INS.clean({ on: true, since: '', d: { '20261212': { l: 300 }, '20261215': { m: 60 } } });
  assert.strictEqual(withData.on, true); assert.strictEqual(withData.since, '20261212');
  var s = INS.summary(withData, NOW, {});
  s.days.forEach(function (x) { assert.ok(x.counted === (x.key >= '20261212') && (x.counted || x.sec === null), x.key); });
  assert.strictEqual(s.week.total, 360);
  var none = INS.clean({ on: true });
  assert.strictEqual(none.on, false); assert.strictEqual(none.since, '');
  var offData = INS.clean({ on: false, d: { '20261213': { e: 90 } } });
  assert.strictEqual(offData.since, '20261213', 'data with no start date gets one too');
  var bad = INS.clean({ on: true, since: '20261301', d: { '20261214': { l: 60 } } });
  assert.strictEqual(bad.since, '20261214');
  // A valid since is never moved.
  assert.strictEqual(INS.clean({ on: true, since: '20261201', d: { '20261214': { l: 60 } } }).since, '20261201');
});

test('states: off with nothing, empty while on, data, unset clock; stale data falls out of the windows', function () {
  assert.strictEqual(INS.summary(INS.empty(), NOW, {}).state, 'off');
  assert.strictEqual(INS.summary(enabled(), NOW, {}).state, 'empty');
  assert.strictEqual(INS.summary(enabled(), 0, {}).state, 'clock');
  assert.strictEqual(INS.summary(enabled(), 0, {}).week, null);
  var d = enabled(at(2026, 10, 1, 12));
  add(d, movie('m1'), 3600, at(2026, 10, 5, 20));
  var stale = INS.summary(d, NOW, {}); // 73 days later
  assert.strictEqual(stale.week.total, 0); assert.strictEqual(stale.complete.previous.total, 0);
  assert.deepStrictEqual(stale.genres, []);
  assert.strictEqual(stale.state, 'data', 'the data still exists until retention or a reset removes it');
  // Disabled but with data: still reported (it stays until deleted), and says it is off.
  INS.setOn(d, false, at(2026, 10, 6, 12));
  var off = INS.summary(d, at(2026, 10, 7, 12), {});
  assert.strictEqual(off.state, 'data'); assert.strictEqual(off.enabled, false); assert.strictEqual(off.coverage.off, '20261006');
  // Future-dated entries (a clock that was wrong once) never count toward a window.
  var f = enabled(at(2026, 12, 1, 12)); INS.add(f, { kind: 'movie', titleId: 'a' }, 100, at(2027, 3, 1, 12), {});
  assert.strictEqual(INS.summary(f, NOW, {}).week.total, 0);
});

/* ---------------- tops: catalog lookup, missing data, language, filters ---------------- */

function cat(o) { return { live: o.live || [], movie: o.movie || [], series: o.series || [] }; }
function okAll() { return true; }

test('tops: titles, channels and genres by observed time; removed and hidden items collapse into one line', function () {
  var d = enabled(at(2026, 12, 1, 12));
  var m1 = movie('s:m:1', { genre: 'Comedy' }), m2 = movie('s:m:2', { genre: 'Drama' }), m3 = movie('s:m:3'), sr = series('s:s:1', { genre: 'Drama' }), c1 = live('s:l:1'), c2 = live('s:l:2');
  add(d, m1, 3000, NOW); add(d, m2, 1200, NOW); add(d, m3, 600, NOW); add(d, ep('s:e:1', 's:s:1', {}), 4000, NOW); add(d, { kind: 'episode', seriesId: 's:s:1' }, 100, NOW);
  add(d, c1, 5000, NOW); add(d, c2, 900, NOW);
  var gone = movie('s:m:gone'); add(d, gone, 700, NOW);
  var hidden = movie('s:m:hid'); add(d, hidden, 800, NOW);
  var s = INS.summary(d, NOW, { catalog: cat({ movie: [m1, m2, m3, hidden], series: [sr], live: [c1, c2] }), ok: function (it) { return it.id !== 's:m:hid'; } });
  assert.deepStrictEqual(s.titles.map(function (x) { return [x.name, x.kind, x.sec]; }), [['Show s:s:1', 'series', 4100], ['Film s:m:1', 'movie', 3000], ['Film s:m:2', 'movie', 1200], ['Film s:m:3', 'movie', 600]]);
  assert.deepStrictEqual(s.channels.map(function (x) { return [x.name, x.sec]; }), [['Channel s:l:1', 5000], ['Channel s:l:2', 900]]);
  assert.strictEqual(s.otherSec, 700 + 800, 'a title that left the list and a hidden one are one line, never named');
  // Genres: provider tags counted by time; a title with none is not listed (m3 has Comedy by default here, so check separately).
  assert.deepStrictEqual(s.genres.map(function (g) { return [g.name, g.sec]; }), [['comedy', 3000 + 600 + 700 + 800], ['drama', 1200]],
    'a genre is a label on observed time: it cannot be re-checked per title later (it names no title), so a genre of something hidden afterwards stays in the genre totals');
  assert.ok(!JSON.stringify(s).match(/s:m:gone|s:m:hid/), 'the report carries no hidden or removed id');
});

test('missing metadata, empty catalog, odd catalog items: nothing throws, nothing is invented', function () {
  var d = enabled(at(2026, 12, 1, 12));
  add(d, movie('m1', { genre: '' }), 600, NOW); add(d, live('c1'), 600, NOW);
  var noGenre = INS.summary(d, NOW, { catalog: cat({ movie: [movie('m1', { genre: '' })], live: [live('c1')] }) });
  assert.deepStrictEqual(noGenre.genres, [], 'no genre tag: no genre is listed, none is guessed');
  assert.strictEqual(noGenre.titles.length, 1);
  var empty = INS.summary(d, NOW, { catalog: cat({}) });
  assert.deepStrictEqual(empty.titles, []); assert.deepStrictEqual(empty.channels, []);
  assert.strictEqual(empty.otherSec, 1200, 'with nothing loaded all of it is "gone or hidden", never a guess');
  var none = INS.summary(d, NOW, {}); assert.strictEqual(none.otherSec, 1200);
  var odd = INS.summary(d, NOW, { catalog: { live: [null, 5, {}, { id: 7 }, { id: '' }, live('c1')], movie: 'nope', series: null }, ok: null });
  assert.strictEqual(odd.channels.length, 1);
  var noName = INS.summary(d, NOW, { catalog: cat({ movie: [{ id: 'm1', kind: 'movie' }] }) });
  assert.deepStrictEqual(noName.titles, [], 'an item with no title is not listed under a made-up name');
  var thr = INS.summary(d, NOW, { catalog: cat({ movie: [movie('m1')] }), ok: function () { throw new Error('gate'); } });
  assert.deepStrictEqual(thr.titles, [], 'a gate that throws means "do not show"');
});

test('a hash two catalog items share is not resolved (the wrong title is never shown)', function () {
  var d = enabled(at(2026, 12, 1, 12));
  add(d, movie('dup'), 600, NOW);
  var s = INS.summary(d, NOW, { catalog: cat({ movie: [movie('dup', { title: 'One' }), movie('dup', { title: 'Two' })] }) });
  assert.deepStrictEqual(s.titles, []); assert.strictEqual(s.otherSec, 600);
});

test('mixed language: Arabic and English titles and genres are listed as written, with the viewer-facing text untouched', function () {
  var d = enabled(at(2026, 12, 1, 12));
  var a = movie('ar1', { title: 'فيلم تجريبي', genre: 'دراما، كوميديا' }), e = movie('en1', { title: 'English Film', genre: 'Drama' });
  add(d, a, 3000, NOW); add(d, e, 1000, NOW);
  var s = INS.summary(d, NOW, { catalog: cat({ movie: [a, e] }), titleOf: function (it) { return it.title; } });
  assert.deepStrictEqual(s.titles.map(function (x) { return x.name; }), ['فيلم تجريبي', 'English Film']);
  assert.ok(s.genres.some(function (g) { return g.name === 'دراما' && g.sec === 3000; }) && s.genres.some(function (g) { return g.name === 'drama' && g.sec === 1000; }));
});

test('Kids profile: lists recorded outside a Kids profile are never listed to it; the gate hides what it may not see', function () {
  var d = enabled(at(2026, 12, 1, 12));
  var k = movie('kid', { group: 'Kids', genre: 'Animation' }), adultish = movie('grown', { group: 'Drama', genre: 'Horror' });
  add(d, k, 1000, dayAt(2), true);       // a Kids-profile day: its lists are safe for Kids
  add(d, adultish, 2000, dayAt(1), false); // a day recorded in a grown-up profile
  var kidsGate = function (it) { return it.group === 'Kids'; };
  var asKids = INS.summary(d, NOW, { kids: true, catalog: cat({ movie: [k, adultish] }), ok: kidsGate });
  assert.deepStrictEqual(asKids.titles.map(function (x) { return x.name; }), ['Film kid']);
  assert.deepStrictEqual(asKids.genres.map(function (g) { return g.name; }), ['animation'], 'the grown-up day contributes minutes but no genre or title');
  assert.strictEqual(asKids.week.total, 3000, 'time is not a title: it stays in the totals');
  var asAdult = INS.summary(d, NOW, { kids: false, catalog: cat({ movie: [k, adultish] }), ok: kidsGate });
  assert.deepStrictEqual(asAdult.titles.map(function (x) { return x.name; }), ['Film kid'], 'the gate decides, not the flag');
  // In a Kids profile every recorded day is marked Kids-safe; a grown-up day is marked.
  assert.strictEqual(d.d[INS.dayKey(dayAt(2))].a, 0); assert.strictEqual(d.d[INS.dayKey(dayAt(1))].a, 1);
});

test('finished titles come from the watched list timestamps in the same 30 days, classified and gated by the caller', function () {
  var d = enabled(at(2026, 12, 1, 12));
  var w = {}; w.m1 = at(2026, 12, 16, 10); w.m2 = at(2026, 12, 1, 10); w.e1 = at(2026, 12, 10, 10); w.old = at(2026, 10, 1, 10); w.future = at(2027, 1, 1, 10); w.blocked = at(2026, 12, 15, 10); w.unk = at(2026, 12, 15, 11); w.bad = 'x';
  var classify = function (id) { return id === 'blocked' ? '' : id[0] === 'm' ? 'movie' : id[0] === 'e' ? 'episode' : 'other'; };
  var s = INS.summary(d, NOW, { watched: w, classify: classify });
  assert.deepStrictEqual(s.finished, { movies: 2, episodes: 1, other: 1, from: '20261201', full: false, counted: true }, 'old, future, blocked and non-numeric entries are not counted');
  assert.strictEqual(INS.summary(d, NOW, {}).finished, null, 'no watched list given: nothing claimed');
  var hostile = JSON.parse('{"__proto__": 5, "a": 1}');
  assert.doesNotThrow(function () { INS.summary(d, NOW, { watched: hostile, classify: classify }); });
});

/* ---------------- hostile saved data ---------------- */

test('hostile saved data is rebuilt entry by entry: wrong types, bad days, prototype keys, huge numbers, bounds', function () {
  var raw = JSON.parse('{"v":1,"on":"yes","since":"20261301","off":"20261201","gaps":[["20261201","20261105"],["a","b"],5,["20261101","20261102"]],' +
    '"d":{"__proto__":{"l":99},"20261217":{"l":999999999,"m":-5,"e":"7","g":{"__proto__":50,"constructor":5,"fine":30,"http://x/y":4,"x":1},"c":{"__proto__":9,"zzzz":5,"0123456789abcdef":40,"toString":3},"t":[1,2],"a":"x"},"20260231":{"l":5},"20261216":5,"20261215":{"l":0},"hasOwnProperty":{"l":9}}}');
  var c = INS.clean(raw);
  assert.strictEqual(c.on, false, 'only a real true turns it on');
  assert.strictEqual(c.since, '20261217', 'a bad start date is repaired from the earliest day that holds data'); assert.strictEqual(c.off, '20261201');
  assert.deepStrictEqual(c.gaps, [['20261101', '20261102']]);
  assert.deepStrictEqual(Object.keys(c.d), ['20261217']);
  var day = c.d['20261217'];
  assert.strictEqual(day.l, INS.SEC_DAY_MAX); assert.strictEqual(day.m, 0); assert.strictEqual(day.e, 7);
  assert.deepStrictEqual(day.g, { fine: 30 }); assert.deepStrictEqual(day.c, { '0123456789abcdef': 40 }); assert.deepStrictEqual(day.t, {}); assert.strictEqual(day.a, 0);
  assert.strictEqual(({}).l, undefined, 'no prototype pollution');
  assert.strictEqual(Object.getPrototypeOf(c.d), Object.prototype);
  [null, undefined, 5, 'x', [], [1, 2], true, { d: null }, { d: [] }, { d: 5, gaps: 'x' }, { on: true, d: { '20261217': null } }].forEach(function (v) {
    var r = INS.clean(v);
    assert.deepStrictEqual(Object.keys(r).sort(), ['d', 'gaps', 'off', 'on', 'since', 'v']);
    assert.ok(INS.summary(r, NOW, {}).state);
  });
  // Valid data is unchanged by a round trip, and cleaning twice changes nothing.
  var d = enabled(); add(d, movie('m1'), 90, NOW); add(d, live('c1'), 45, NOW, false); INS.setOn(d, false, at(2026, 12, 18, 9));
  var again = INS.clean(JSON.parse(JSON.stringify(d)));
  assert.deepStrictEqual(again, d); assert.deepStrictEqual(INS.clean(again), again);
  var l = lib(); l.store.set('p.p.insights', { on: true, d: { '20261217': { l: 'x' }, '__proto__': 5 }, since: 7 });
  var l2 = new L.Library(l.store, 'p'); libs.push(l2);
  assert.strictEqual(l2.insightsOn(), false, 'on with no start date and no data is switched off, never shown with an unexplained state'); assert.strictEqual(INS.hasData(l2.insights()), false);
});

/* ---------------- the player glue ---------------- */

// The collector: a play of 25 s at 250 ms ticks, pauses, stalls, seeks, gaps, an item switch, midnight.
function sink() { var s = { calls: [], sec: 0, bySec: function () { return s.sec; } }; s.fn = function (d, n, at2) { s.calls.push({ d: d, n: n, at: at2 }); s.sec += n; }; return s; }
function vod(id) { return { kind: 'movie', titleId: id }; }

test('collector: only continuous forward playback counts, in whole seconds, handed over about every 10 s', function () {
  var s = sink(), c = new INS.Collector(s.fn), t0 = at(2026, 12, 17, 20, 0, 0), i;
  for (i = 0; i <= 100; i++) c.tick({ now: t0 + i * 250, pos: 100 + i * 0.25, live: false, desc: vod('a') });
  assert.strictEqual(s.calls.length >= 2, true, 'chunks of about ten seconds');
  c.stop();
  assert.strictEqual(s.sec, 25, '25 s of ticks after the first one, none lost, none invented');
  assert.ok(s.calls.every(function (x) { return x.n >= 1 && x.n <= 11 && x.d.titleId === 'a'; }));
});

test('collector: pause, buffering, error and an off-screen player count nothing, and resuming does not count the gap', function () {
  var s = sink(), c = new INS.Collector(s.fn), t0 = at(2026, 12, 17, 20, 0, 0), i;
  for (i = 0; i <= 20; i++) c.tick({ now: t0 + i * 250, pos: i * 0.25, live: false, desc: vod('a') }); // 5 s
  for (i = 21; i <= 400; i++) c.tick({ now: t0 + i * 250, pos: 5.25, live: false, desc: null });       // a 95 s pause
  for (i = 401; i <= 420; i++) c.tick({ now: t0 + i * 250, pos: 5.25 + (i - 401) * 0.25, live: false, desc: vod('a') }); // 4.75 s more
  c.stop();
  assert.strictEqual(s.sec, 5 + 4, 'the paused minute and a half is not counted');
});

test('collector: a seek, a frozen picture, a long gap between ticks and a clock that went back count nothing for that tick', function () {
  var s = sink(), c = new INS.Collector(s.fn), t = at(2026, 12, 17, 20, 0, 0), pos = 0, i;
  function tick(dt, dpos) { t += dt; pos += dpos; return c.tick({ now: t, pos: pos, live: false, desc: vod('a') }); }
  tick(0, 0);
  for (i = 0; i < 8; i++) assert.strictEqual(tick(500, 0.5), true);          // 4 s counted
  assert.strictEqual(tick(500, 600), false, 'a seek forward: not time watched');
  assert.strictEqual(tick(500, -300), false, 'a seek back');
  assert.strictEqual(tick(500, 0), false, 'frozen picture');
  assert.strictEqual(tick(6000, 6), false, 'a six second hole between ticks');
  assert.strictEqual(tick(-4000, 0.5), false, 'clock went backwards');
  for (i = 0; i < 4; i++) tick(500, 0.5);                                      // 2 s more
  c.stop();
  assert.strictEqual(s.sec, 6);
  // Live has no resume position to check: ticks count while playing.
  var s2 = sink(), c2 = new INS.Collector(s2.fn), tl = at(2026, 12, 17, 21, 0, 0);
  for (i = 0; i <= 8; i++) c2.tick({ now: tl + i * 1000, pos: 0, live: true, desc: { kind: 'live', chId: 'c' } });
  c2.stop(); assert.strictEqual(s2.sec, 8);
});

test('collector: switching item flushes the old one first; midnight splits the day; stop() leaves nothing pending', function () {
  var s = sink(), c = new INS.Collector(s.fn), t = at(2026, 12, 17, 23, 59, 50), i;
  for (i = 0; i <= 5; i++) c.tick({ now: t + i * 1000, pos: i, live: false, desc: vod('a') });            // 5 s on a
  for (i = 6; i <= 20; i++) c.tick({ now: t + i * 1000, pos: i, live: false, desc: vod('a') });           // crosses midnight at i = 10
  c.tick({ now: t + 21000, pos: 0, live: false, desc: vod('b') });
  for (i = 22; i <= 24; i++) c.tick({ now: t + i * 1000, pos: i - 21, live: false, desc: vod('b') });     // 3 s on b
  c.stop();
  var byDay = {};
  s.calls.forEach(function (x) { var k = INS.dayKey(x.at) + x.d.titleId; byDay[k] = (byDay[k] || 0) + x.n; });
  assert.strictEqual(byDay['20261217a'], 9, 'ticks up to and including 23:59:59');
  assert.strictEqual(byDay['20261218a'], 10, 'the tick that crosses midnight only anchors the new day');
  assert.strictEqual(byDay['20261218b'], 3);
  assert.strictEqual(s.sec, 9 + 10 + 3);
  c.stop(); assert.strictEqual(s.sec, 22, 'stopping twice adds nothing');
  // Unusable ticks never throw.
  [null, undefined, {}, { desc: null }, { desc: vod('x'), now: NaN }, { desc: vod('x'), now: -1 }].forEach(function (ev) { assert.doesNotThrow(function () { c.tick(ev); }); });
});

function fakeEnv(over) {
  var l = lib(), clock = { now: at(2026, 12, 17, 20, 0, 0) }, E = { item: null, state: 'playing', preview: false, live: false }, topName = { name: 'player' };
  var env = { lib: l, engine: E, top: function () { return topName.name ? { name: topName.name } : null; }, now: function () { return clock.now; },
    kids: function () { return !!over.kids; }, blocked: over.blocked || function () { return false; }, series: over.series || function () { return null; } };
  var w = new INS.Watcher(env), pos = 0;
  var h = { lib: l, E: E, w: w, clock: clock, top: topName,
    play: function (it, sec, o) { // sec seconds of 250 ms ticks
      o = o || {}; E.item = it; E.live = it.kind === 'live'; w.load();
      for (var i = 0; i < sec * 4; i++) { clock.now += 250; pos += 0.25; E.state = 'playing'; w.time(pos); }
    }, total: function () { return INS.total(l.insights()); } };
  return h;
}

test('Watcher: counts a film played full screen, and nothing while the feature is off, in a private session, or for a preview', function () {
  var h = fakeEnv({});
  h.play(movie('m1'), 30); h.w.flush();
  assert.strictEqual(h.total(), 0, 'off by default: not a second counted');
  h.lib.setInsightsOn(true, h.clock.now);
  h.play(movie('m1'), 30); h.w.state('paused');
  assert.strictEqual(h.total(), 29, '30 s of ticks, the first one is the anchor');
  h.lib.setPrivate(true);
  h.play(movie('m1'), 60); h.w.flush();
  assert.strictEqual(h.total(), 29, 'a private session leaves no trace');
  h.lib.setPrivate(false);
  h.E.preview = true; h.play(movie('m1'), 60); h.w.flush(); h.E.preview = false;
  assert.strictEqual(h.total(), 29, 'a Live TV preview is not watching');
  h.top.name = 'home'; h.play(live('c1'), 60); h.w.flush();
  assert.strictEqual(h.total(), 29, 'the Home live background is not watching');
  h.top.name = 'guide'; h.play(live('c1'), 20); h.w.flush();
  assert.strictEqual(h.total(), 29 + 19, 'the guide corner window is');
  h.top.name = 'player'; h.top.name = null; h.play(movie('m1'), 20); h.w.flush();
  assert.strictEqual(h.total(), 48, 'no screen on top: nothing');
});

test('Watcher: pause, buffering and errors stop counting; the last seconds reach the library when the play stops', function () {
  var h = fakeEnv({});
  h.lib.setInsightsOn(true, h.clock.now);
  h.play(movie('m1'), 12); // 11 counted so far: one chunk of 10 handed over, the rest pending
  var before = h.total();
  assert.ok(before >= 10 && before <= 11);
  h.E.state = 'buffering'; h.w.state('buffering');
  assert.strictEqual(h.total(), 11, 'buffering flushes what was seen');
  for (var i = 0; i < 40; i++) { h.clock.now += 250; h.E.state = 'buffering'; h.w.time(999); }
  assert.strictEqual(h.total(), 11, 'ticks while buffering count nothing');
  h.E.state = 'idle'; h.w.state('idle'); h.w.state('error');
  assert.strictEqual(h.total(), 11);
});

test('Watcher: hidden, blocked and adult content is never counted, an unknown gate answer means no', function () {
  var blocked = { v: false };
  var h = fakeEnv({ blocked: function (it) { return blocked.v || it.id === 'hid'; }, series: function (id) { return id === 'adultshow' ? { id: id, adult: 1, kind: 'series' } : null; } });
  h.lib.setInsightsOn(true, h.clock.now);
  h.play(movie('hid'), 30); h.play(movie('adult', { adult: 1 }), 30); h.play(movie('named', { group: 'Adult Movies 18+' }), 30);
  h.play(live('news', { group: 'XXX Live' }), 30); h.play(ep('e1', 'adultshow'), 30);
  h.play({ id: 'cu', kind: 'catchup', catchupOf: 'c1', title: 'Past programme' }, 30);
  h.play({ id: 'x', kind: 'trailer', title: 'Trailer' }, 30);
  h.w.flush();
  assert.strictEqual(h.total(), 0, 'nothing of that was counted');
  blocked.v = true; h.play(movie('ok1'), 30); h.w.flush();
  assert.strictEqual(h.total(), 0);
  blocked.v = false;
  h.play(movie('ok1'), 30); h.play(live('news'), 30); h.play({ id: 'ts', kind: 'catchup', liveOf: live('news'), title: 'Paused live' }, 30); h.play(ep('e2', 'show1'), 30); h.w.flush();
  var d = h.lib.insights().d[INS.dayKey(h.clock.now)];
  assert.strictEqual(d.m, 29); assert.strictEqual(d.l, 58, 'live and timeshifted live both count for the channel'); assert.strictEqual(d.e, 29);
  var thrower = fakeEnv({ blocked: function () { throw new Error('gate'); } });
  thrower.lib.setInsightsOn(true, thrower.clock.now); thrower.play(movie('m1'), 30); thrower.w.flush();
  assert.strictEqual(thrower.total(), 0, 'a gate that cannot decide counts nothing');
});

test('L5: a gate change while a title plays stops counting (at once through gateChanged, within ~30 s without it)', function () {
  var blocked = { v: false };
  var h = fakeEnv({ blocked: function () { return blocked.v; } });
  h.lib.setInsightsOn(true, h.clock.now);
  var pos = 0;
  function tick(sec) { for (var i = 0; i < sec * 4; i++) { h.clock.now += 250; pos += 0.25; h.E.state = 'playing'; h.w.time(pos); } h.w.flush(); }
  h.E.item = movie('m1'); h.w.load(); tick(20);
  var a = h.total(); assert.ok(a >= 19);
  // Hide adult / a hidden category flipped; the app tells the watcher: the very next tick counts nothing.
  blocked.v = true; h.w.gateChanged(); tick(20);
  assert.strictEqual(h.total(), a, 'no second after gateChanged()');
  // Allowed again: counting resumes (the anchor is re-set by the first tick).
  blocked.v = false; h.w.gateChanged(); tick(10);
  assert.ok(h.total() > a);
  // Without the hook the cached verdict is dropped by the clock: at most DESC_TTL_MS of counting after the change.
  var h2 = fakeEnv({ blocked: function () { return blocked.v; } });
  h2.lib.setInsightsOn(true, h2.clock.now); blocked.v = false; pos = 0;
  function tick2(sec) { for (var i = 0; i < sec * 4; i++) { h2.clock.now += 250; pos += 0.25; h2.E.state = 'playing'; h2.w.time(pos); } h2.w.flush(); }
  h2.E.item = movie('m1'); h2.w.load(); tick2(10);
  var before = h2.total(); blocked.v = true; tick2(120);
  var after = h2.total();
  assert.ok(after - before <= INS.DESC_TTL_MS / 1000 + 1, 'counted ' + (after - before) + ' s after the gate changed');
  tick2(20); assert.strictEqual(h2.total(), after, 'and then nothing');
});

test('Watcher: a Kids profile marks its days Kids-safe, another profile does not', function () {
  var k = fakeEnv({ kids: true }), a = fakeEnv({ kids: false });
  [k, a].forEach(function (h) { h.lib.setInsightsOn(true, h.clock.now); h.play(movie('m1'), 15); h.w.flush(); });
  assert.strictEqual(k.lib.insights().d[INS.dayKey(k.clock.now)].a, 0);
  assert.strictEqual(a.lib.insights().d[INS.dayKey(a.clock.now)].a, 1);
});

/* ---------------- Library: persistence, reset, profiles ---------------- */

test('Library: off by default, persisted per profile, reset keeps the on / off choice, retention on prune', function () {
  var store = S.makeStore(S.memoryLs()), a = lib(store, 'a'), b = lib(store, 'b');
  assert.strictEqual(a.setInsightsOn(true, NOW), true);
  assert.strictEqual(a.setInsightsOn(true, NOW), false);
  assert.ok(a.recordInsight({ kind: 'movie', titleId: 'x', genres: ['drama'] }, 100, NOW, false));
  a.flush();
  var a2 = lib(store, 'a'), b2 = lib(store, 'b');
  assert.strictEqual(a2.insightsOn(), true); assert.strictEqual(a2.insights().d['20261217'].m, 100);
  assert.strictEqual(b2.insightsOn(), false, 'another profile on the same TV sees nothing');
  assert.strictEqual(INS.hasData(b2.insights()), false);
  assert.strictEqual(b.recordInsight({ kind: 'movie', titleId: 'x' }, 50, NOW, false), false);
  // Disabling keeps the numbers until the viewer deletes them.
  a2.setInsightsOn(false, NOW + 86400000 * 2); a2.flush();
  assert.strictEqual(lib(store, 'a').insights().d['20261217'].m, 100);
  // Delete: gone from memory and from the store, the on / off choice is unchanged.
  a2.setInsightsOn(true, NOW + 86400000 * 3);
  assert.strictEqual(a2.resetInsights(NOW + 86400000 * 3), true);
  assert.deepStrictEqual(a2.insights().d, {}); assert.strictEqual(a2.insightsOn(), true); assert.strictEqual(a2.insights().since, INS.dayKey(NOW + 86400000 * 3));
  assert.deepStrictEqual(lib(store, 'a').insights().d, {});
  assert.strictEqual(a2.resetInsights(NOW + 86400000 * 3), true, 'since is re-dated');
  var fresh = lib(store, 'c'); assert.strictEqual(fresh.resetInsights(NOW), false, 'nothing to delete: nothing written');
  // Retention at prune time (app start): older days are dropped, with the injected clock.
  var r = lib(S.makeStore(S.memoryLs()), 'r'); r.setInsightsOn(true, at(2026, 6, 1, 12));
  r.recordInsight({ kind: 'live', chId: 'c' }, 60, at(2026, 6, 1, 12), false);
  r.pruneInsights(at(2026, 6, 1, 12) + 30 * 86400000); assert.strictEqual(Object.keys(r.insights().d).length, 1);
  r.pruneInsights(at(2026, 6, 1, 12) + 90 * 86400000); assert.strictEqual(Object.keys(r.insights().d).length, 0);
});

test('Library: Clear history also deletes the insights (counting stays as it was); removing a profile removes its key', function () {
  var store = S.makeStore(S.memoryLs()), a = lib(store, 'a');
  a.setInsightsOn(true, NOW); a.recordInsight({ kind: 'live', chId: 'c' }, 100, NOW, false);
  a.clearHistory();
  assert.deepStrictEqual(a.insights().d, {}); assert.strictEqual(a.insightsOn(), true);
  assert.ok(L.PROFILE_KEYS.indexOf('insights') >= 0, 'a removed profile takes its insights with it');
  var list = [{ id: 'default', name: '', kids: false }]; store.set('profiles', list);
  var p = L.profiles.put(store, { id: 'u2', name: 'Sam', kids: false });
  var l2 = lib(store, 'u2'); l2.setInsightsOn(true, NOW); l2.recordInsight({ kind: 'live', chId: 'c' }, 100, NOW, false); l2.flush();
  assert.ok(store.get('p.u2.insights', null));
  assert.strictEqual(L.profiles.remove(store, p.id), true);
  assert.strictEqual(store.get('p.u2.insights', null), null);
});

test('Library: a store that refuses the write (quota) keeps the data dirty and writes it at the next flush', function () {
  var ls = S.memoryLs(), refuse = { on: true }, inner = ls.setItem;
  ls.setItem = function (k, v) { if (refuse.on && /insights/.test(k)) throw new Error('QuotaExceededError'); return inner.call(ls, k, v); };
  var store = S.makeStore(ls), l = lib(store, 'q');
  l.setInsightsOn(true, NOW);
  l.recordInsight({ kind: 'movie', titleId: 'x' }, 60, NOW, false); l.flush();
  assert.strictEqual(l.dirty.insights, true, 'refused: still pending');
  refuse.on = false; l.flush();
  assert.strictEqual(lib(store, 'q').insights().d['20261217'].m, 60);
});

/* ---------------- privacy walls ---------------- */

test('not in a transfer code, a backup export or a settings import, and the transfer code never reads it', function () {
  var a = lib(); a.setInsightsOn(true, NOW); a.recordInsight({ kind: 'movie', titleId: 'secret-title', genres: ['drama'] }, 100, NOW, false);
  a.data.favorites = { 's:m:1': NOW }; a.data.prefs.theme = 'midnight';
  var payload = T.build(a, { fav: true, list: true, coll: true, groups: true, prog: true, chnum: true, prefs: true, hist: true }, NOW);
  assert.ok(!/insight|20261217|drama|"l":|"m":100/.test(JSON.stringify(payload)), 'the transfer payload carries none of it');
  assert.ok(!/insight/.test(a.exportPrefs()), 'the settings backup text does not either');
  assert.strictEqual(L.DEFAULT_PREFS.hasOwnProperty('insights'), false, 'no preference key exists for it, so no settings code can carry the switch');
  assert.ok(!/insight/i.test(read('js/core/transfer.js')) && !/insight/i.test(read('js/ui/screen-transfer.js')), 'the transfer modules never mention it');
  // A hand-made code that tries to set it changes nothing.
  var b = lib(); var json = JSON.stringify({ v: 1, t: Math.floor(NOW / 1000), k: 0, d: [], insights: { on: true, d: { '20261217': { l: 999 } } }, s: { insights: true } });
  return new Promise(function (res) {
    T.decode('ITV1P' + U.hash(json) + T.b32(T.utf8(json)), function (err, x) {
      if (!err) { try { T.merge(b, x, T.DEFAULT_PARTS, { allowed: function () { return true; } }, NOW); } catch (e) { /* refused is fine too */ } }
      assert.strictEqual(b.insightsOn(), false); assert.strictEqual(INS.hasData(b.insights()), false);
      res();
    }, NOW);
  });
});

test('the phone companion cannot open the screen, reads no insight, and only the Settings row and the screen name it', function () {
  assert.ok(/PROTECTED = \{[^}]*insights: 1/.test(read('js/core/companion.js')), 'the screen is protected from phone-driven navigation');
  var users = [];
  (function walk(dir) {
    fs.readdirSync(path.join(__dirname, '..', dir)).forEach(function (f) {
      var rel = dir + '/' + f;
      if (fs.statSync(path.join(__dirname, '..', rel)).isDirectory()) return walk(rel);
      if (/\.js$/.test(f) && /insights|Insights/.test(read(rel))) users.push(rel);
    });
  })('js');
  assert.deepStrictEqual(users.sort(), ['js/app.js', 'js/core/companion.js', 'js/core/insights.js', 'js/core/keyhelp.js', 'js/core/library.js', 'js/ui/i18n.js', 'js/ui/screen-insights.js', 'js/ui/screen-settings.js'],
    'Home, the recommender, Health, the player and every other screen never touch it');
  var comp = read('js/core/companion.js').split('\n').filter(function (l) { return /insights/i.test(l); });
  assert.strictEqual(comp.length, 1, 'companion.js mentions it once: the protected-screen list');
  ['js/core/companion-link.js', 'js/ui/companion-ui.js'].forEach(function (f) { assert.ok(!/insight/i.test(read(f)), f); });
});

test('no network, no telemetry, no storage of its own: the module only computes', function () {
  ['js/core/insights.js', 'js/ui/screen-insights.js'].forEach(function (f) {
    var src = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!/XMLHttpRequest|fetch\(|navigator\.sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|new Image|\.hz\(|health\.|app\.cache|app\.store|\.cache\./.test(src), f);
    assert.ok(!/https?:\/\//.test(src), f + ' holds no address');
  });
  // Sort calls all carry a comparator (SonarCloud S2871).
  assert.ok(!/\.sort\(\)/.test(read('js/core/insights.js')) && !/\.sort\(\)/.test(read('js/ui/screen-insights.js')));
});

/* ---------------- wiring and docs ---------------- */

test('wiring: scripts load in order, the screen is lazy, the Settings row is last and the stop-before-flush order stands', function () {
  var html = read('index.html'), app = read('js/app.js');
  assert.ok(html.indexOf('src="js/core/insights.js"') > html.indexOf('src="js/core/identity.js"') && html.indexOf('src="js/core/insights.js"') < html.indexOf('src="js/core/library.js"'));
  assert.ok(html.indexOf('screen-insights.js"></script>') < 0, 'the screen is not an eager script');
  assert.ok(/insights: \['js\/ui\/screen-insights\.js'\]/.test(app));
  assert.ok(/new ITV\.insights\.Watcher\(/.test(app) && /engine\.on\('time', function \(pos\) \{ insights\.time\(pos\); \}\)/.test(app) && /engine\.on\('state', function \(s\) \{ insights\.state\(s\); \}\)/.test(app));
  assert.ok(/beforeunload', function \(\) \{ app\.insightsFlush\(\); app\.lib\.flush\(\);/.test(app), 'the pending seconds are handed over before the unload flush');
  assert.ok(/app\.engine\.stop\(\); app\.lib\.flush\(\); P\.exit\(\)/.test(app) && /app\.engine\.stop\(\); app\.lib\.flush\(\); \/\/ stop first/.test(app), 'exit and profile switch still stop the engine before flushing (the engine\'s idle state hands the pending seconds over)');
  assert.ok(/app\.insightsGate = function \(\) \{ insights\.gateChanged\(\); \}/.test(app) && /if \(!guideOnly && app\.insightsGate\) app\.insightsGate\(\);/.test(app), 'a visibility change (Hide adult, hidden categories) drops the Watcher\'s cached verdict');
  var set = read('js/ui/screen-settings.js'), pers = set.slice(set.indexOf("sec === 'personal'"), set.indexOf("sec === 'health'"));
  assert.ok(/id: 'insights'/.test(pers) && pers.lastIndexOf("id: 'insights'") > pers.indexOf("id: 'xferIn'"), 'appended after the existing personal rows');
  assert.ok(!/insightsOn\(\)\s*\?[^:]*:\s*t\('common\.on'\)/.test(pers), 'the row shows the real state');
  assert.ok(/KH\.entry\('insights'\)|insights: \{/.test(read('js/core/keyhelp.js')));
});

test('docs: the ledger, the evolution table and the device matrix record the lane, and the counts agree', function () {
  var mx = read('docs/TEST-MATRIX.md'), head = /Rows: (\d+) \((\d+) apply to LG webOS, (\d+) to Samsung Tizen/.exec(mx), ev = read('docs/EVOLUTION.md');
  assert.ok(head);
  assert.ok(ev.indexOf('(' + head[1] + ' rows; ' + head[2] + ' apply to LG webOS, ' + head[3] + ' to Samsung Tizen') >= 0, 'EVOLUTION quotes the TEST-MATRIX header');
  var rows = mx.split('\n').filter(function (l) { return /^\| [A-Za-z0-9-]+ \|/.test(l); }).length - 0;
  assert.ok(rows >= 157);
  var row = mx.split('\n').filter(function (l) { return l.indexOf('| INS-1 |') === 0; })[0];
  assert.ok(row && /pending \| pending \|$/.test(row) && /Arabic/.test(row) && /private/i.test(row) && /Kids/.test(row));
  assert.ok(/\| E2 My Entertainment Insights \| IMPLEMENTED AND VERIFIED \(unit\); DEVICE VALIDATION REQUIRED \(INS-1\)/.test(ev));
  var led = read('docs/LEDGER.md');
  assert.ok(/## My Entertainment Insights \(2026-12-17, lane E2\)/.test(led) && /\| Personal \(E2\) \| My Entertainment Insights/.test(led));
  var sec = led.slice(led.indexOf('## My Entertainment Insights (2026-12-17, lane E2)')), row2 = ev.slice(ev.indexOf('| E2 My Entertainment'), ev.indexOf('\n', ev.indexOf('| E2 My Entertainment')));
  assert.ok(/obfuscation, not anonymity/.test(sec) && /hashed ids only/.test(sec) && /hashed ids only/.test(row2), 'the hash is described honestly');
  assert.ok(/Rewinding live/.test(sec) && /Genre minutes cannot be re-gated/.test(sec) && /clock that jumps forward prunes/.test(sec), 'known limits are in the ledger');
  assert.ok(/time-shift\) counts as live time/.test(row2) && /cannot be re-gated/.test(row2) && /up to 60 days of history/.test(row2) && /7 complete days/.test(row2), 'and in the evolution row');
});
