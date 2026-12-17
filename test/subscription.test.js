// Lane C2 Subscription Center: pure logic (js/core/subscription.js), the account fields it relies on
// (js/core/xtream.js normalizeAuth), the refresh path that feeds it, and static guards on the wiring.
var assert = require('assert'), fs = require('fs'), path = require('path'), test = require('node:test');
var SUB = require('../js/core/subscription.js');
var XT = require('../js/core/xtream.js');
var I = require('../js/ui/i18n.js');
var DAY = 86400000, HOUR = 3600000;
var NOW = Date.UTC(2026, 11, 17, 12, 0, 0);  // a plausible TV clock
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }

var SRC_X = { id: 'sx1', type: 'xtream', name: 'Main', server: 'http://prov.example:8080', user: 'demo user', pass: 'p&ss-9' };
var SRC_M = { id: 'sm1', type: 'm3u', name: 'List', url: 'http://lists.example/get.php?username=u&password=secretpw' };
var SRC_D = { id: 'sd1', type: 'demo', name: 'Demo' };

// What a refresh stores for an answered account: normalizeAuth's info for the given user_info.
function infoOf(ui, si) { var a = XT.normalizeAuth({ user_info: ui, server_info: si || {} }); assert(a.info); return a.info; }
function okStatus(ui, si) { return { ok: true, count: 5, info: infoOf(ui, si) }; }
function recOf(ui, now, si) { var st = SUB.empty(); assert(SUB.record(st, SRC_X, okStatus(ui, si), now)); return st; }
function view(st, now, online, src) { var s = src || SRC_X; return SUB.describe(s, st.s[s.id] || null, { now: now, online: online }); }
function T(lang) {
  I.setLang(lang);
  return { t: I.t, plural: I.plural, srcError: I.srcError, date: function (ms) { return 'D' + ms; } };
}
var FUTURE = function (ms) { return Math.floor((NOW + ms) / 1000); }; // exp_date in unix seconds

/* ---------- the fields come from normalizeAuth, and a gap is told from a zero ---------- */

test('normalizeAuth says which account fields the source actually sent', function () {
  var none = infoOf({ auth: 1, status: 'Active' });
  assert.deepStrictEqual(none.has, { exp: false, max: false, active: false, status: true });
  var nulls = infoOf({ auth: 1, status: 'Active', exp_date: null, max_connections: '', active_cons: null });
  assert.deepStrictEqual(nulls.has, { exp: false, max: false, active: false, status: true });
  assert.strictEqual(infoOf({ auth: 1 }).has.status, false);
  assert.strictEqual(infoOf({ auth: 1 }).status, 'Active', 'normalizeAuth reads a missing status as Active; has.status says it was not sent');
  var zeros = infoOf({ auth: 1, status: 'Active', exp_date: '0', max_connections: '0', active_cons: '0' });
  assert.deepStrictEqual(zeros.has, { exp: true, max: true, active: true, status: true });
  assert.strictEqual(zeros.expDate, 0); assert.strictEqual(zeros.maxConnections, 0);
  var full = infoOf({ auth: 1, status: 'Active', exp_date: '1900000000', max_connections: '3', active_cons: '1' });
  assert.deepStrictEqual(full.has, { exp: true, max: true, active: true, status: true });
  assert.strictEqual(full.maxConnections, 3); assert.strictEqual(full.activeConnections, 1);
  // existing fields unchanged
  assert.strictEqual(full.status, 'Active'); assert.strictEqual(full.expDate, 1900000000000);
});

test('a refused account still hands its fields to the refresh (expired, disabled)', function () {
  var calls = 0;
  XT.loadCatalog({ id: 'a', server: 'http://x.example', user: 'u', pass: 'p' }, function (url, cb) {
    calls++;
    cb(null, { user_info: { auth: 1, status: 'Expired', exp_date: '1000', max_connections: '2', active_cons: '0' } });
  }, function (err) {
    assert.strictEqual(err.code, 'account_expired');
    assert.strictEqual(err.info.maxConnections, 2);
    assert.strictEqual(err.info.has.exp, true);
  });
  assert.strictEqual(calls, 1, 'one account request, nothing else');
});

/* ---------- record: only what was answered, bounded, no secrets ---------- */

test('record keeps numbers, a status word and an error code, never an address or a login', function () {
  var st = SUB.empty();
  var info = infoOf({ auth: 1, status: 'Active', exp_date: String(FUTURE(30 * DAY)), max_connections: '2', active_cons: '1' }, { timestamp_now: String(Math.floor(NOW / 1000)), timezone: 'Europe/London' });
  info.server = 'http://prov.example:8080'; info.user = 'demo user'; info.pass = 'p&ss-9'; // even if a caller passed extras
  assert.strictEqual(SUB.record(st, SRC_X, { ok: true, info: info }, NOW), true);
  assert.strictEqual(SUB.record(st, SRC_M, { ok: false, error: 'http' }, NOW), true);
  var json = JSON.stringify(st);
  assert(!/prov\.example|lists\.example|demo user|p&ss|secretpw|https?:|password|username|Europe/.test(json), json);
  assert.deepStrictEqual(Object.keys(st.s.sx1).sort(), ['ac', 'at', 'e', 'ea', 'ex', 'h', 'mx', 'ne', 'nr', 'sk', 'st', 't']);
  assert.strictEqual(st.s.sx1.mx, 2); assert.strictEqual(st.s.sx1.ac, 1); assert.strictEqual(st.s.sx1.sk, 0);
  assert.strictEqual(st.s.sm1.e, 'http'); assert.strictEqual(st.s.sm1.at, 0, 'a failed M3U fetch is a problem, not a check');
  // provider free text for the status is never stored
  var odd = SUB.empty();
  SUB.record(odd, SRC_X, { ok: true, info: { status: 'Visit http://pay.example now', expDate: 0, maxConnections: 0, activeConnections: 0 } }, NOW);
  assert.strictEqual(odd.s.sx1.st, 'other');
  assert(!/pay\.example/.test(JSON.stringify(odd)));
});

test('demo sources and refreshes served from the saved catalog record nothing', function () {
  var st = SUB.empty();
  assert.strictEqual(SUB.record(st, SRC_D, { ok: true, count: 3 }, NOW), false);
  assert.strictEqual(SUB.record(st, SRC_X, { ok: false, error: 'none', fromCache: true, count: 10 }, NOW), false);
  assert.strictEqual(SUB.record(st, null, { ok: true }, NOW), false);
  assert.strictEqual(SUB.record(st, { id: 'bad id!', type: 'xtream' }, { ok: true, info: {} }, NOW), false);
  assert.deepStrictEqual(st, SUB.empty());
});

test('a failed check keeps the last good snapshot and adds the problem; success clears it', function () {
  var st = recOf({ auth: 1, status: 'Active', exp_date: String(FUTURE(30 * DAY)), max_connections: '2', active_cons: '1' }, NOW);
  var at1 = st.s.sx1.at;
  SUB.record(st, SRC_X, { ok: false, error: 'network', fromCache: true, count: 9 }, NOW + HOUR);
  assert.strictEqual(st.s.sx1.at, at1, 'no new answer: the check time does not move');
  assert.strictEqual(st.s.sx1.mx, 2);
  assert.strictEqual(st.s.sx1.e, 'network'); assert.strictEqual(st.s.sx1.ea, NOW + HOUR);
  SUB.record(st, SRC_X, okStatus({ auth: 1, status: 'Active', exp_date: String(FUTURE(30 * DAY)), max_connections: '2', active_cons: '0' }), NOW + 2 * HOUR);
  assert.strictEqual(st.s.sx1.e, ''); assert.strictEqual(st.s.sx1.at, NOW + 2 * HOUR); assert.strictEqual(st.s.sx1.ac, 0);
});

test('an expired / disabled answer keeps the source\'s own fields next to the error', function () {
  var st = SUB.empty();
  var a = XT.normalizeAuth({ user_info: { auth: 1, status: 'Expired', exp_date: String(FUTURE(-2 * DAY)), max_connections: '1', active_cons: '0' } });
  assert.strictEqual(a.error, 'account_expired');
  SUB.record(st, SRC_X, { ok: false, error: a.error, info: a.info }, NOW);
  var v = view(st, NOW, true);
  assert.strictEqual(v.status.kind, 'expired'); assert.strictEqual(v.expiry.state, 'ended');
  assert.strictEqual(v.error.code, 'account_expired'); assert.strictEqual(v.guide, 'expired');
  assert.strictEqual(v.check.kind, 'done');
});

test('clean() drops malformed saved data and enforces the bound', function () {
  assert.deepStrictEqual(SUB.clean(null), SUB.empty());
  assert.deepStrictEqual(SUB.clean('x'), SUB.empty());
  assert.deepStrictEqual(SUB.clean({ s: [] }), SUB.empty());
  var raw = { v: 1, s: { 'ok-1': { t: 'x', at: 5, st: 'Visit http://x', ex: -4, mx: 'abc', ac: 1e12, h: 99, sk: 'q', e: 'Bad Code!', ea: NaN, ne: 1, nr: 99 }, 'bad id': { at: 1 }, a: 7 } };
  var c = SUB.clean(raw);
  assert.deepStrictEqual(Object.keys(c.s), ['ok-1']);
  var r = c.s['ok-1'];
  assert.strictEqual(r.st, 'other'); assert.strictEqual(r.ex, 0); assert.strictEqual(r.mx, 0); assert.strictEqual(r.ac, 1e6);
  assert.strictEqual(r.h, 3); assert.strictEqual(r.sk, null); assert.strictEqual(r.e, 'other'); assert.strictEqual(r.ea, 0); assert.strictEqual(r.nr, 4);
  var big = { s: {} }; for (var i = 0; i < 50; i++) big.s['s' + i] = { t: 'x', at: 1 };
  assert.strictEqual(Object.keys(SUB.clean(big).s).length, 20);
  var st = SUB.empty(); for (var j = 0; j < 20; j++) st.s['q' + j] = SUB.clean({ s: { a: { at: 1 } } }).s.a;
  assert.strictEqual(SUB.record(st, SRC_X, okStatus({ auth: 1 }), NOW), false, 'full: no 21st record');
});

test('prune forgets removed sources', function () {
  var st = recOf({ auth: 1, status: 'Active' }, NOW);
  SUB.record(st, SRC_M, { ok: true, count: 4 }, NOW);
  assert.strictEqual(SUB.prune(st, [SRC_M]), true);
  assert.deepStrictEqual(Object.keys(st.s), ['sm1']);
  assert.strictEqual(SUB.prune(st, [SRC_M]), false);
});

/* ---------- describing a source: missing / zero / unlimited / invalid are never estimated ---------- */

test('a source that sends nothing: every field is "none" (not provided), nothing is guessed', function () {
  var v = view(recOf({ auth: 1, status: 'Active' }, NOW), NOW, true);
  assert.deepStrictEqual([v.expiry.kind, v.limit.kind, v.active.kind, v.usage], ['none', 'none', 'none', 'unknown']);
  assert.strictEqual(v.status.kind, 'active');
  var nul = view(recOf({ auth: 1, status: 'Active', exp_date: null, max_connections: null, active_cons: null }, NOW), NOW, true);
  assert.deepStrictEqual([nul.expiry.kind, nul.limit.kind, nul.active.kind], ['none', 'none', 'none']);
  // a source that never answered with account fields
  var never = SUB.describe(SRC_X, null, { now: NOW });
  assert.deepStrictEqual([never.check.kind, never.expiry.kind, never.limit.kind, never.active.kind], ['never', 'none', 'none', 'none']);
});

test('zero and unreadable values: sent but not usable, never shown as a number', function () {
  var z = view(recOf({ auth: 1, status: 'Active', exp_date: '0', max_connections: '0', active_cons: '0' }, NOW), NOW, true);
  assert.strictEqual(z.expiry.kind, 'invalid');   // 0 is not an end date
  assert.strictEqual(z.limit.kind, 'invalid');    // a limit of 0 cannot be used
  assert.deepStrictEqual(z.active, { kind: 'value', n: 0 }); // 0 connections in use is a real answer when it was sent
  assert.strictEqual(z.usage, 'unknown');
  var neg = view(recOf({ auth: 1, status: 'Active', exp_date: '-5', max_connections: 'abc', active_cons: 'x' }, NOW), NOW, true);
  assert.strictEqual(neg.expiry.kind, 'invalid'); assert.strictEqual(neg.limit.kind, 'invalid');
  var old = view(recOf({ auth: 1, status: 'Active', exp_date: '86400' }, NOW), NOW, true); // 1970
  assert.strictEqual(old.expiry.kind, 'invalid');
});

test('a far-future end date is open-ended as reported, not an invented lifetime', function () {
  var far = view(recOf({ auth: 1, status: 'Active', exp_date: String(Date.UTC(2100, 0, 1) / 1000) }, NOW), NOW, true);
  assert.strictEqual(far.expiry.kind, 'open');
  var just = view(recOf({ auth: 1, status: 'Active', exp_date: String(Date.UTC(2099, 11, 31) / 1000) }, NOW), NOW, true);
  assert.strictEqual(just.expiry.kind, 'date'); assert.strictEqual(just.expiry.state, 'ok');
});

test('expiry boundaries: ended at the instant, soon up to 7 days, hours inside the last day', function () {
  function at(leftMs) { var st = SUB.empty(); st.s.sx1 = SUB.clean({ s: { sx1: { t: 'x', at: NOW, st: 'active', ex: NOW + leftMs, h: 1 } } }).s.sx1; return SUB.describe(SRC_X, st.s.sx1, { now: NOW, online: true }).expiry; }
  assert.strictEqual(at(-1).state, 'ended');
  assert.strictEqual(at(0).state, 'ended');
  var e1 = at(1); assert.strictEqual(e1.state, 'soon'); assert.strictEqual(e1.hours, 1); assert.strictEqual(e1.inHours, true);
  var h24 = at(DAY); assert.strictEqual(h24.state, 'soon'); assert.strictEqual(h24.inHours, true); assert.strictEqual(h24.hours, 24);
  var d2 = at(DAY + 1); assert.strictEqual(d2.inHours, false); assert.strictEqual(d2.days, 2);
  var d7 = at(7 * DAY); assert.strictEqual(d7.state, 'soon'); assert.strictEqual(d7.days, 7);
  var d7p = at(7 * DAY + 1); assert.strictEqual(d7p.state, 'ok'); assert.strictEqual(d7p.days, 8);
  assert.strictEqual(at(30 * DAY).days, 30);
});

test('rankOf: the reminder stage boundaries are inclusive', function () {
  assert.strictEqual(SUB.rankOf(-5), 0); assert.strictEqual(SUB.rankOf(0), 0);
  assert.strictEqual(SUB.rankOf(1), 1); assert.strictEqual(SUB.rankOf(DAY), 1);
  assert.strictEqual(SUB.rankOf(DAY + 1), 2); assert.strictEqual(SUB.rankOf(3 * DAY), 2);
  assert.strictEqual(SUB.rankOf(3 * DAY + 1), 3); assert.strictEqual(SUB.rankOf(7 * DAY), 3);
  assert.strictEqual(SUB.rankOf(7 * DAY + 1), 4);
});

test('connection usage is judged only from two numbers the source sent', function () {
  function u(ui) { return view(recOf(ui, NOW), NOW, true); }
  assert.strictEqual(u({ auth: 1, max_connections: '2', active_cons: '1' }).usage, 'free');
  assert.strictEqual(u({ auth: 1, max_connections: '2', active_cons: '2' }).usage, 'full');
  assert.strictEqual(u({ auth: 1, max_connections: '2', active_cons: '5' }).usage, 'full');
  assert.strictEqual(u({ auth: 1, max_connections: '2' }).usage, 'unknown');       // count unknown
  assert.strictEqual(u({ auth: 1, active_cons: '1' }).usage, 'unknown');           // limit unknown
  assert.strictEqual(u({ auth: 1, active_cons: '1' }).active.n, 1);
});

test('M3U and demo: no account at all', function () {
  var st = SUB.empty();
  SUB.record(st, SRC_M, { ok: true, count: 100 }, NOW);
  var m = view(st, NOW, true, SRC_M);
  assert.strictEqual(m.type, 'm3u'); assert.strictEqual(m.check.kind, 'done'); assert.strictEqual(m.status, undefined);
  var d = view(st, NOW, true, SRC_D);
  assert.strictEqual(d.type, 'demo');
});

/* ---------- clocks, age, offline ---------- */

test('clock changes: an unset TV clock, a clock far from the source, a clock set back', function () {
  var ui = { auth: 1, status: 'Active', exp_date: String(FUTURE(2 * DAY)) };
  var st = recOf(ui, NOW, { timestamp_now: String(Math.floor(NOW / 1000)) });
  assert.strictEqual(view(st, NOW, true).clock, 'ok');
  // unset clock (webOS 1970 after a flat battery): no days-left claim, the date is still shown
  var unset = SUB.describe(SRC_X, st.s.sx1, { now: Date.UTC(1970, 0, 2), online: true });
  assert.strictEqual(unset.clock, 'unset'); assert.strictEqual(unset.expiry.kind, 'date'); assert.strictEqual(unset.expiry.state, 'unknown');
  assert.strictEqual(unset.expiry.days, undefined);
  // the source's clock was 3 days ahead of the TV when it answered
  var skewed = recOf(ui, NOW, { timestamp_now: String(Math.floor((NOW + 3 * DAY) / 1000)) });
  assert.strictEqual(view(skewed, NOW, true).clock, 'skew');
  var edge = recOf(ui, NOW, { timestamp_now: String(Math.floor((NOW + DAY) / 1000)) });
  assert.strictEqual(view(edge, NOW, true).clock, 'ok', 'exactly a day apart is still within tolerance');
  // the clock was set back before the last answer
  var back = SUB.describe(SRC_X, st.s.sx1, { now: NOW - 2 * HOUR, online: true });
  assert.strictEqual(back.clock, 'back'); assert.strictEqual(back.check.ageMs, 0); assert.strictEqual(back.check.clockBack, true);
});

test('check age: fresh, old after a week, never', function () {
  var st = recOf({ auth: 1, status: 'Active' }, NOW);
  assert.strictEqual(view(st, NOW + 7 * DAY, true).check.stale, false);
  assert.strictEqual(view(st, NOW + 7 * DAY + 1, true).check.stale, true);
  assert.strictEqual(view(SUB.empty(), NOW, true).check.kind, 'never');
});

test('offline: the last answer stays, guidance says offline, nothing is invented', function () {
  var st = recOf({ auth: 1, status: 'Active', exp_date: String(FUTURE(20 * DAY)), max_connections: '2', active_cons: '1' }, NOW);
  SUB.record(st, SRC_X, { ok: false, error: 'network', fromCache: true }, NOW + HOUR);
  var off = view(st, NOW + HOUR, false);
  assert.strictEqual(off.offline, true); assert.strictEqual(off.guide, 'offline');
  assert.strictEqual(off.limit.n, 2); assert.strictEqual(off.expiry.state, 'ok');
  var on = view(st, NOW + HOUR, true);
  assert.strictEqual(on.offline, false); assert.strictEqual(on.guide, 'network');
});

test('guidance is a short fixed list, never provider text', function () {
  var g = SUB.guidance;
  assert.strictEqual(g('auth_failed'), 'auth'); assert.strictEqual(g('account_expired'), 'expired');
  assert.strictEqual(g('account_banned'), 'disabled'); assert.strictEqual(g('account_whatever'), 'other');
  assert.strictEqual(g('forbidden'), 'forbidden'); assert.strictEqual(g('timeout', true), 'network');
  assert.strictEqual(g('timeout', false), 'offline'); assert.strictEqual(g('not_found'), 'link');
  assert.strictEqual(g('bad_json'), 'server'); assert.strictEqual(g('zzz'), 'other');
  assert.strictEqual(g(''), ''); assert.strictEqual(g('none'), '');
});

/* ---------- the reminder ---------- */

function remState(leftMs, ac) { // a recorded account that ends leftMs after NOW
  return recOf({ auth: 1, status: 'Active', exp_date: String(Math.floor((NOW + leftMs) / 1000)), max_connections: '1', active_cons: '0' }, NOW);
}

test('reminder stage boundaries (inclusive) and nothing beyond 7 days', function () {
  function rankAt(leftMs) {
    var st = SUB.empty();
    st.s.sx1 = SUB.clean({ s: { sx1: { t: 'x', at: NOW, st: 'active', ex: NOW + leftMs, h: 1 } } }).s.sx1;
    var d = SUB.due(st, [SRC_X], NOW);
    return d.length ? d[0].rank : -1;
  }
  assert.strictEqual(rankAt(7 * DAY + 1), -1);
  assert.strictEqual(rankAt(7 * DAY), 3);
  assert.strictEqual(rankAt(3 * DAY + 1), 3); assert.strictEqual(rankAt(3 * DAY), 2);
  assert.strictEqual(rankAt(DAY + 1), 2); assert.strictEqual(rankAt(DAY), 1);
  assert.strictEqual(rankAt(1), 1); assert.strictEqual(rankAt(0), 0); assert.strictEqual(rankAt(-DAY), 0);
});

test('reminder is deduped per source, end date and stage; tighter stages fire; renewal starts over', function () {
  var st = remState(6 * DAY);
  var d = SUB.due(st, [SRC_X], NOW);
  assert.strictEqual(d.length, 1); assert.strictEqual(d[0].rank, 3); assert.strictEqual(d[0].days, 6); assert.strictEqual(d[0].name, 'Main');
  // asking is not showing: still due until marked
  assert.strictEqual(SUB.due(st, [SRC_X], NOW).length, 1);
  assert.strictEqual(SUB.markShown(st, 'sx1', 3), true);
  assert.strictEqual(SUB.markShown(st, 'sx1', 3), false);
  assert.strictEqual(SUB.due(st, [SRC_X], NOW).length, 0, 'the same stage never repeats');
  assert.strictEqual(SUB.due(st, [SRC_X], NOW + 2 * DAY).length, 0, '4 days left is still the 7-day stage');
  var later = SUB.due(st, [SRC_X], NOW + 3 * DAY - 1); // refresh keeps the record fresh in the real app
  assert.strictEqual(later.length, 0, 'an answer older than a week or older stages do not fire');
  // time passes with fresh checks: the 3-day and 1-day stages fire once each
  var st2 = remState(6 * DAY); SUB.markShown(st2, 'sx1', 3);
  st2.s.sx1.at = NOW + 3.5 * DAY;           // a check since then
  var d3 = SUB.due(st2, [SRC_X], NOW + 3.5 * DAY); // 2.5 days left
  assert.strictEqual(d3.length, 1); assert.strictEqual(d3[0].rank, 2);
  SUB.markShown(st2, 'sx1', 2);
  assert.strictEqual(SUB.due(st2, [SRC_X], NOW + 3.5 * DAY).length, 0);
  st2.s.sx1.at = NOW + 5.5 * DAY;
  var d1 = SUB.due(st2, [SRC_X], NOW + 5.5 * DAY); // 12 hours left
  assert.strictEqual(d1[0].rank, 1); assert.strictEqual(d1[0].inHours, true); assert.strictEqual(d1[0].hours, 12);
  SUB.markShown(st2, 'sx1', 1);
  st2.s.sx1.at = NOW + 6.5 * DAY;
  var ended = SUB.due(st2, [SRC_X], NOW + 6.5 * DAY);
  assert.strictEqual(ended[0].rank, 0);
  SUB.markShown(st2, 'sx1', 0);
  st2.s.sx1.at = NOW + 20 * DAY;
  assert.strictEqual(SUB.due(st2, [SRC_X], NOW + 20 * DAY).length, 0, 'ended is said once');
  // renewal: a new end date resets the dedupe
  SUB.record(st2, SRC_X, okStatus({ auth: 1, status: 'Active', exp_date: String(Math.floor((NOW + 20 * DAY + 5 * DAY) / 1000)), max_connections: '1', active_cons: '0' }), NOW + 20 * DAY);
  assert.strictEqual(SUB.due(st2, [SRC_X], NOW + 20 * DAY)[0].rank, 3);
  // a looser stage after a tighter one never fires (the clock moved back, or a source that moved its date a little)
  var st3 = remState(DAY / 2); SUB.markShown(st3, 'sx1', 1);
  st3.s.sx1.ex = st3.s.sx1.ne; // same date
  assert.strictEqual(SUB.due(st3, [SRC_X], NOW - 2 * DAY).length, 0);
});

test('reminder: most urgent first, several sources, M3U and demo never', function () {
  var st = SUB.empty();
  var a = { id: 'sa', type: 'xtream', name: 'A' }, b = { id: 'sb', type: 'xtream', name: 'B' }, c = { id: 'sc', type: 'xtream', name: 'C' };
  function put(id, left) { SUB.record(st, { id: id, type: 'xtream' }, okStatus({ auth: 1, status: 'Active', exp_date: String(Math.floor((NOW + left) / 1000)) }), NOW); }
  put('sa', 6 * DAY); put('sb', 2 * HOUR); put('sc', 60 * DAY);
  SUB.record(st, SRC_M, { ok: true, count: 1 }, NOW);
  var d = SUB.due(st, [a, b, c, SRC_M, SRC_D], NOW);
  assert.deepStrictEqual(d.map(function (x) { return x.id; }), ['sb', 'sa']);
});

test('reminder: never from an open-ended, missing or unreadable end date', function () {
  [{ auth: 1 }, { auth: 1, exp_date: '0' }, { auth: 1, exp_date: String(Date.UTC(2100, 0, 1) / 1000) }, { auth: 1, exp_date: '5' }].forEach(function (ui) {
    assert.strictEqual(SUB.due(recOf(ui, NOW), [SRC_X], NOW).length, 0, JSON.stringify(ui));
  });
});

test('reminder with clock changes: nothing on an unset, skewed or set-back clock; stale answers wait', function () {
  var si = { timestamp_now: String(Math.floor(NOW / 1000)) };
  var st = recOf({ auth: 1, status: 'Active', exp_date: String(Math.floor((NOW + 2 * DAY) / 1000)) }, NOW, si);
  assert.strictEqual(SUB.due(st, [SRC_X], NOW).length, 1);
  assert.strictEqual(SUB.due(st, [SRC_X], Date.UTC(1970, 0, 5)).length, 0, 'unset clock');
  assert.strictEqual(SUB.due(st, [SRC_X], NOW - HOUR).length, 0, 'clock set back before the last answer');
  var skew = recOf({ auth: 1, status: 'Active', exp_date: String(Math.floor((NOW + 2 * DAY) / 1000)) }, NOW, { timestamp_now: String(Math.floor((NOW + 5 * DAY) / 1000)) });
  assert.strictEqual(SUB.due(skew, [SRC_X], NOW).length, 0, 'source and TV clocks disagree');
  // a forward jump of the clock cannot raise a reminder from an old snapshot
  assert.strictEqual(SUB.due(st, [SRC_X], NOW + 8 * DAY).length, 0, 'answer older than a week');
  assert.strictEqual(SUB.due(st, [SRC_X], NOW + 7 * DAY).length, 1, 'exactly a week old is still current');
  assert.strictEqual(SUB.due(st, [SRC_X], NOW + 7 * DAY + 1).length, 0);
});

test('a reminder without a stored answer (never checked) is not due', function () {
  assert.strictEqual(SUB.due(SUB.empty(), [SRC_X], NOW).length, 0);
  assert.strictEqual(SUB.markShown(SUB.empty(), 'nope', 1), false);
});

/* ---------- text: English and Arabic, honest and safe ---------- */

test('text says "not provided by this source" for gaps and M3U, in English and Arabic', function () {
  ['en', 'ar'].forEach(function (lang) {
    var TT = T(lang), np = I.t('sub.notProvided');
    var v = view(recOf({ auth: 1 }, NOW), NOW, true), l = SUB.lines(v, TT);
    assert.deepStrictEqual(l.rows.map(function (r) { return r.id; }), ['status', 'expiry', 'limit', 'active', 'checked']);
    ['status', 'expiry', 'limit', 'active'].forEach(function (id) {
      assert.strictEqual(l.rows.filter(function (r) { return r.id === id; })[0].value, np, lang + ' ' + id);
    });
    assert.strictEqual(l.head, np);
    var st = SUB.empty(); SUB.record(st, SRC_M, { ok: true, count: 3 }, NOW);
    var m = SUB.lines(view(st, NOW, true, SRC_M), TT);
    assert.strictEqual(m.rows[0].value, np); assert.strictEqual(m.rows[0].id, 'account');
  });
  assert(/not provided by this source/i.test(T('en').t('sub.notProvided')));
  assert(/[\u0600-\u06FF]/.test(T('ar').t('sub.notProvided')));
});

test('text for a real account: status, end date with days left, limit, usage, check time', function () {
  var TT = T('en');
  var st = recOf({ auth: 1, status: 'Active', exp_date: String(Math.floor((NOW + 12 * DAY) / 1000)), max_connections: '3', active_cons: '2' }, NOW);
  var l = SUB.lines(view(st, NOW, true), TT);
  var by = {}; l.rows.forEach(function (r) { by[r.id] = r.value; });
  assert.strictEqual(by.status, 'Active');
  assert.strictEqual(by.expiry, 'D' + (Math.floor((NOW + 12 * DAY) / 1000) * 1000) + '  ·  12 days left');
  assert.strictEqual(by.limit, '3 connections'); assert.strictEqual(by.active, '2 of 3');
  assert.strictEqual(by.checked, 'D' + NOW);
  assert.strictEqual(l.head, 'Active  ·  12 days left');
  assert.deepStrictEqual(l.notes, []);
  // all connections in use: a safe note, no numbers invented
  var full = SUB.lines(view(recOf({ auth: 1, max_connections: '1', active_cons: '1' }, NOW), NOW, true), TT);
  assert(full.notes.some(function (n) { return n === I.t('sub.full'); }));
  // an expired answer: error text from the existing safe messages plus fixed guidance
  var a = XT.normalizeAuth({ user_info: { auth: 1, status: 'Expired', exp_date: String(FUTURE(-DAY)) } });
  var ex = SUB.empty(); SUB.record(ex, SRC_X, { ok: false, error: a.error, info: a.info }, NOW);
  var el = SUB.lines(view(ex, NOW, true), TT);
  assert.strictEqual(el.head, I.srcError('account_expired'));
  assert(el.notes.indexOf(I.t('sub.g.expired')) >= 0);
  assert(el.rows.some(function (r) { return r.id === 'error'; }));
  // never checked / clock / stale / offline notes
  assert(SUB.lines(SUB.describe(SRC_X, null, { now: NOW }), TT).notes.indexOf(I.t('sub.g.never')) >= 0);
  var off = SUB.lines(view(st, NOW + 8 * DAY, false), TT);
  assert(off.notes.indexOf(I.t('sub.offline')) >= 0);
  assert(off.rows.filter(function (r) { return r.id === 'checked'; })[0].value.indexOf(I.t('sub.old')) > 0);
  var unset = SUB.lines(SUB.describe(SRC_X, st.s.sx1, { now: Date.UTC(1970, 0, 3), online: true }), TT);
  assert(unset.notes.indexOf(I.t('sub.clockUnset')) >= 0);
  assert(!/left/.test(unset.rows[1].value), 'no days-left claim on an unset clock');
  // an invalid date / limit is labelled, not shown as a number
  var bad = SUB.lines(view(recOf({ auth: 1, exp_date: '0', max_connections: '0' }, NOW), NOW, true), TT);
  assert.strictEqual(bad.rows[1].value, I.t('sub.notUsable')); assert.strictEqual(bad.rows[2].value, I.t('sub.notUsable'));
  // open ended
  var op = SUB.lines(view(recOf({ auth: 1, exp_date: String(Date.UTC(2100, 0, 1) / 1000) }, NOW), NOW, true), TT);
  assert.strictEqual(op.rows[1].value, I.t('sub.open'));
});

test('Arabic: plural forms agree with the number and the text reads in Arabic', function () {
  var TT = T('ar');
  [[2, 'يومان متبقيان'], [3, '3 أيام متبقية'], [7, '7 أيام متبقية'], [11, '11 يومًا متبقيًا'], [100, '100 يوم متبقٍ']].forEach(function (c) {
    var st = recOf({ auth: 1, status: 'Active', exp_date: String(Math.floor((NOW + c[0] * DAY) / 1000)) }, NOW);
    var v = view(st, NOW, true);
    if (c[0] <= 7) assert.strictEqual(SUB.lines(v, TT).rows[1].value.split('  ·  ')[1], c[1], String(c[0]));
    else assert.strictEqual(I.plural('sub.daysLeft', c[0]), c[1]);
  });
  assert.strictEqual(I.plural('sub.daysLeft', 1), 'يوم واحد متبقٍ');
  assert.strictEqual(SUB.lines(view(recOf({ auth: 1, status: 'Active', exp_date: String(FUTURE(DAY)) }, NOW), NOW, true), T('ar')).rows[1].value.split('  ·  ')[1], '24 ساعةً متبقية');
  I.setLang('ar');
  assert.strictEqual(I.plural('sub.conn', 2), 'اتصالان'); assert.strictEqual(I.plural('sub.conn', 5), '5 اتصالات');
  var lines = SUB.lines(view(recOf({ auth: 1, status: 'Active', exp_date: String(FUTURE(2 * DAY)), max_connections: '2', active_cons: '2' }, NOW), NOW, true), TT);
  assert.strictEqual(lines.rows[0].value, 'نشط'); assert.strictEqual(lines.rows[3].value, '2 من 2');
  assert(lines.notes.length > 0 && /[\u0600-\u06FF]/.test(lines.notes[0]));
  I.setLang('en');
});

test('reminder text: days, hours and ended, in both languages', function () {
  var en = T('en');
  assert.strictEqual(SUB.reminderText({ rank: 3, days: 6, name: 'Main' }, en), 'Main: ends in 6 days');
  assert.strictEqual(SUB.reminderText({ rank: 2, days: 1, name: 'Main' }, en), 'Main: ends in 1 day');
  assert.strictEqual(SUB.reminderText({ rank: 1, inHours: true, hours: 5, name: 'Main' }, en), 'Main: ends in 5 hours');
  assert(/ended/.test(SUB.reminderText({ rank: 0, name: 'Main' }, en)));
  var ar = T('ar');
  assert.strictEqual(SUB.reminderText({ rank: 3, days: 2, name: 'X' }, ar), 'X: ينتهي خلال يومين');
  assert.strictEqual(SUB.reminderText({ rank: 1, inHours: true, hours: 3, name: 'X' }, ar), 'X: ينتهي خلال 3 ساعات');
  assert(/[\u0600-\u06FF]/.test(SUB.reminderText({ rank: 0, name: 'X' }, ar)));
  I.setLang('en');
});

test('shown text never carries an address, a login or billing language', function () {
  var BAD = /https?:|prov\.example|demo user|p&ss|secretpw|\bprice\b|\bbilling\b|\binvoice\b|\bpayment\b|\bpay now\b|\bsubscribe\b|\bcard\b/i;
  var codes = ['auth_failed', 'account_expired', 'account_banned', 'forbidden', 'network', 'timeout', 'http', 'not_found', 'bad_json', 'empty_playlist', 'zzz'];
  ['en', 'ar'].forEach(function (lang) {
    var TT = T(lang);
    codes.forEach(function (c) {
      [true, false].forEach(function (online) {
        var st = recOf({ auth: 1, status: 'Active', exp_date: String(FUTURE(DAY)), max_connections: '1', active_cons: '1' }, NOW);
        SUB.record(st, SRC_X, { ok: false, error: c }, NOW);
        var l = SUB.lines(view(st, NOW, online), TT), all = [l.head].concat(l.notes, l.rows.map(function (r) { return r.label + ' ' + r.value; })).join(' ');
        assert(!BAD.test(all), lang + ' ' + c + ': ' + all);
        var m = SUB.empty(); SUB.record(m, SRC_M, { ok: false, error: c }, NOW);
        var ml = SUB.lines(view(m, NOW, online, SRC_M), TT);
        assert(!BAD.test([ml.head].concat(ml.notes).join(' ')), lang + ' m3u ' + c);
      });
    });
    ['sub.toastEnded', 'set.subRemindNote', 'sub.intro'].forEach(function (k) { assert(!BAD.test(I.strings[lang][k]), lang + ' ' + k); });
  });
  I.setLang('en');
});

/* ---------- the refresh path (XHR stub): account fields arrive with the refresh, nothing is polled ---------- */

test('a refresh feeds the Subscription Center from the one account answer it already makes', function () {
  var routes = {}, hits = [];
  global.XMLHttpRequest = function () {};
  global.XMLHttpRequest.prototype.open = function (m, url) { this.url = url; };
  global.XMLHttpRequest.prototype.abort = function () {};
  global.XMLHttpRequest.prototype.send = function () {
    var self = this; hits.push(this.url);
    setTimeout(function () {
      var r = routes[self.url];
      if (!r) { self.onerror(); return; }
      self.status = 200; self.responseText = JSON.stringify(r); self.onload();
    }, 1);
  };
  var SRC = require('../js/core/sources.js'), S = require('../js/storage.js');
  var good = SRC.validate({ type: 'xtream', server: 'http://good.example', user: 'u1', pass: 'p1', name: 'Good' }).source;
  var gone = SRC.validate({ type: 'xtream', server: 'http://gone.example', user: 'u2', pass: 'p2', name: 'Gone' }).source;
  var down = SRC.validate({ type: 'xtream', server: 'http://down.example', user: 'u3', pass: 'p3', name: 'Down' }).source;
  // This flow runs the real refresh, which reads the real clock: the expiry is relative to Date.now(), not to the fixed NOW above
  // (a date fixed in 2026 was already in the past on every real clock after 2026-12-26 and the account read as ended).
  routes[XT.apiUrl(good)] = { user_info: { auth: 1, status: 'Active', exp_date: String(Math.floor((Date.now() + 9 * DAY) / 1000)), max_connections: '2', active_cons: '1' }, server_info: { timestamp_now: String(Math.floor(Date.now() / 1000)) } };
  routes[XT.apiUrl(gone)] = { user_info: { auth: 1, status: 'Expired', exp_date: '1000', max_connections: '1', active_cons: '0' } };
  ['get_live_categories', 'get_live_streams', 'get_vod_categories', 'get_vod_streams', 'get_series_categories', 'get_series'].forEach(function (a) { routes[XT.apiUrl(good, a)] = []; });
  var cache = new S.Cache('t-sub');
  return new Promise(function (resolve, reject) {
    SRC.loadAll([good, gone, down], cache, {}, function (err, res) {
      try {
        assert.ifError(err);
        var now = Date.now(), st = SUB.empty();
        [good, gone, down].forEach(function (s) { SUB.record(st, s, res.status[s.id], now); });
        var vg = SUB.describe(good, st.s[good.id], { now: now, online: true });
        assert.strictEqual(vg.limit.n, 2); assert.strictEqual(vg.active.n, 1); assert.strictEqual(vg.expiry.state, 'ok'); assert.strictEqual(vg.clock, 'ok');
        var ve = SUB.describe(gone, st.s[gone.id], { now: now, online: true });
        assert.strictEqual(ve.error.code, 'account_expired'); assert.strictEqual(ve.limit.n, 1); assert.strictEqual(ve.check.kind, 'done');
        var vd = SUB.describe(down, st.s[down.id], { now: now, online: true });
        assert.strictEqual(vd.error.code, 'network'); assert.strictEqual(vd.check.kind, 'never'); assert.strictEqual(vd.guide, 'network');
        assert(!/good\.example|gone\.example|down\.example|u1|p1|p2|p3/.test(JSON.stringify(st)), 'no address or login stored');
        // exactly the requests a refresh made before this lane: one account call per source plus the catalog calls
        assert.strictEqual(hits.filter(function (u) { return /good\.example/.test(u) && u.indexOf('action=') < 0; }).length, 1);
        assert.strictEqual(hits.filter(function (u) { return /gone\.example/.test(u); }).length, 1, 'a refused account stops after its account answer');
        resolve();
      } catch (x) { reject(x); }
    });
  });
});

/* ---------- wiring guards ---------- */

test('wiring: script in index.html, setting default on, i18n parity, PIN-guarded edit, no polling', function () {
  var html = read('index.html'), src = read('js/core/subscription.js');
  assert(html.indexOf('js/core/subscription.js') > html.indexOf('js/core/sources.js'));
  assert(html.indexOf('js/core/subscription.js') < html.indexOf('js/ui/screen-settings.js'));
  assert(!/setInterval|setTimeout|XMLHttpRequest|fetch\(/.test(src), 'the pure module makes no requests and runs no timers');
  var LIB = require('../js/core/library.js');
  assert.strictEqual(LIB.DEFAULT_PREFS.expiryReminder, true);
  // every sub.* / set.sub* key the code uses exists in both languages (sub.g.* guidance keys come from guidance())
  var keys = {};
  [src, read('js/ui/screen-settings.js'), read('js/app.js')].forEach(function (s) { var re = /'((?:sub\.|set\.sub)[\w.]+)'/g, m; while ((m = re.exec(s))) keys[m[1]] = 1; });
  ['auth', 'expired', 'disabled', 'forbidden', 'network', 'offline', 'server', 'link', 'other'].forEach(function (g) { keys['sub.g.' + g] = 1; });
  ['active', 'trial', 'expired', 'banned', 'disabled', 'other'].forEach(function (g) { keys['sub.st.' + g] = 1; });
  keys['set.subscription'] = 1;
  Object.keys(keys).forEach(function (k) {
    if (k === 'sub.g.' || k === 'sub.st.') return;
    var plural = /^sub\.(daysLeft|hoursLeft|conn|toastDays|toastHours)$/.test(k);
    ['en', 'ar'].forEach(function (l) {
      assert(I.strings[l].hasOwnProperty(k), l + ' missing ' + k);
      if (plural) ['one', 'two', 'few', 'many'].forEach(function (f) { assert(I.strings[l].hasOwnProperty(k + '.' + f), l + ' missing ' + k + '.' + f); });
    });
  });
  // the editor is reached only through the existing PIN guard
  var set = read('js/ui/screen-settings.js'), i = set.indexOf("sec === 'subscription'"), j = set.indexOf("sec === 'about'", i);
  var block = set.slice(i, j);
  assert(/guard\(function \(\) \{ app\.go\('source', \{ source: s \}\)/.test(block), 'edit goes through guard()');
  assert(!/app\.go\('source'/.test(block.replace(/guard\(function \(\) \{ app\.go\('source', \{ source: s \}\)/, '')), 'no unguarded route to the source form');
  assert(/SECTIONS = \[[^\]]*'experimental', 'subscription'\]/.test(set), 'new section is last: existing positions do not move');
  // the reminder is skipped in Kids profiles and over the full-screen player, and can be turned off
  var app = read('js/app.js'), k = app.indexOf('function subTrack');
  var body = app.slice(k, app.indexOf('// refresh({cacheOnly', k));
  assert(/expiryReminder/.test(body) && /isKids\(\)/.test(body) && /'player'/.test(body));
  assert(/subTrack\(res, !!opts\.cacheOnly\)/.test(app) && (app.match(/subTrack\(/g) || []).length === 2, 'fed only from the refresh');
});

test('review fixes: guidance only calls disabled/banned "disabled", __proto__ ids refused, unusable active_cons is not provided', function () {
  assert.strictEqual(SUB.guidance('account_disabled'), 'disabled');
  assert.strictEqual(SUB.guidance('account_banned'), 'disabled');
  assert.strictEqual(SUB.guidance('account_trial'), 'other');
  assert.strictEqual(SUB.guidance('account_expired'), 'expired');
  var st = SUB.clean(JSON.parse('{"v":1,"s":{"__proto__":{"t":"x","at":5}}}'));
  assert.strictEqual(Object.keys(st.s).length, 0);
  assert.strictEqual(SUB.record(SUB.empty(), { id: '__proto__', type: 'xtream' }, { ok: true, info: {} }, 1000), false);
  var base = { user_info: { auth: 1, status: 'Active', exp_date: '4102444800', max_connections: '2' }, server_info: {} };
  [['x', false], ['-3', false], ['', false], ['0', true], ['1', true]].forEach(function (c) {
    var r = XT.normalizeAuth({ user_info: Object.assign({}, base.user_info, { active_cons: c[0] }), server_info: {} });
    assert.strictEqual(r.info.has.active, c[1], 'active_cons ' + JSON.stringify(c[0]));
  });
});
