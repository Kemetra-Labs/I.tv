// My Entertainment Insights (lane E2), the real screen code (js/ui/screen-insights.js) with the real dom.js and
// components.js on a tiny fake DOM: remote navigation (Up / Down / OK / Back, no focus trap), the two controls,
// the honest states (off, empty, data, unset clock), Kids and blocked filtering of what is named, Arabic, and the
// delete confirmation. The clock is injected (Date is replaced inside the sandbox), nothing reads the real one.
process.env.TZ = 'America/New_York';
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path'), vm = require('vm');
var I = require('../js/ui/i18n.js');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');
var INS = require('../js/core/insights.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }
function at(y, mo, d, h, mi) { return new Date(y, mo - 1, d, h || 0, mi || 0, 0).getTime(); }
var NOW = at(2026, 12, 17, 20, 0);

// A fake DOM just big enough for dom.js and VList.
function El(tag) { this.tagName = tag; this.className = ''; this.children = []; this.attrs = {}; this.style = {}; this.textContent = ''; this.parentNode = null; }
El.prototype.appendChild = function (c) { c.parentNode = this; this.children.push(c); return c; };
El.prototype.removeChild = function (c) { var i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; };
Object.defineProperty(El.prototype, 'firstChild', { get: function () { return this.children[0] || null; } });
El.prototype.setAttribute = function (k, v) { this.attrs[k] = String(v); };
El.prototype.getAttribute = function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; };
El.prototype.addEventListener = function () {};
El.prototype.querySelector = function (sel) {
  var m = /^\[data-i="(\d+)"\]$/.exec(sel), found = null;
  (function walk(n) { for (var i = 0; i < n.children.length && !found; i++) { var c = n.children[i]; if (m && c.attrs['data-i'] === m[1]) found = c; else walk(c); } })(this);
  return found;
};
function textOf(n) { return (n.textContent || '') + n.children.map(textOf).join(''); }
function find(n, cls, out) { out = out || []; n.children.forEach(function (c) { if ((' ' + c.className + ' ').indexOf(' ' + cls + ' ') >= 0) out.push(c); find(c, cls, out); }); return out; }

function load(files, sb) { files.forEach(function (f) { vm.runInContext(read(f), sb, { filename: f }); }); }
function harness(o) {
  o = o || {};
  var store = S.makeStore(S.memoryLs()), lib = new L.Library(store, 'p'), toasts = [], backs = 0, timers = [];
  var clock = { now: o.now || NOW };
  var FakeDate = function (a, b, c, d, e, f) { var x = arguments.length ? new (Function.prototype.bind.apply(Date, [null].concat([].slice.call(arguments))))() : new Date(clock.now); return x; };
  FakeDate.now = function () { return clock.now; }; FakeDate.UTC = Date.UTC; FakeDate.prototype = Date.prototype;
  var doc = { createElement: function (t) { return new El(t); }, createTextNode: function (t) { var e = new El('#text'); e.textContent = t; return e; }, addEventListener: function () {}, body: new El('body'), documentElement: new El('html') };
  var sb = { ITV: {}, document: doc, Date: FakeDate, Math: Math, JSON: JSON, String: String, Object: Object, Array: Array, console: console, parseInt: parseInt, isFinite: isFinite, isNaN: isNaN, Number: Number,
    setTimeout: function (fn) { timers.push(fn); return timers.length; }, clearTimeout: function () {}, setInterval: function () { return 0; }, clearInterval: function () {} };
  sb.window = sb; vm.createContext(sb);
  sb.ITV.i18n = I; sb.ITV.util = require('../js/core/util.js'); sb.ITV.insights = INS; sb.ITV.keyhelp = require('../js/core/keyhelp.js'); sb.ITV.screens = {};
  load(['js/core/imgqueue.js', 'js/core/posterhalo.js', 'js/core/rhythm.js', 'js/ui/dom.js', 'js/ui/components.js'], sb);
  load(['js/ui/screen-insights.js'], sb);
  var items = o.items || { live: [], movie: [], series: [] };
  var catalog = { kinds: items, get: function (id) { var all = items.live.concat(items.movie, items.series); for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i]; return null; } };
  var kids = !!o.kids;
  var app = { lib: lib, catalog: catalog, toast: function (m) { toasts.push(m); }, isKids: function () { return kids; },
    recOk: function () { return o.ok || function (it) { return !it.unavailable && !(kids && it.group !== 'Kids'); }; }, back: function () { backs++; }, go: function () {} };
  var scr = sb.ITV.screens.insights(app);
  var h = { sb: sb, app: app, lib: lib, store: store, scr: scr, toasts: toasts, clock: clock, timers: timers, el: scr.el,
    get backs() { return backs; },
    enter: function (back) { scr.enter({}, !!back); return h.rows(); },
    rows: function () { return scr.rows(); },
    text: function () { return h.rows().map(function (r) { return [r.label, r.value, r.note].filter(Boolean).join(' | '); }); },
    key: function (k) { return scr.key(k); },
    focused: function () { var f = find(scr.el, 'focused'); return f.length ? textOf(f[0]) : ''; },
    modal: function () { return sb.ITV.ui.modalOpen() },
    flush: function () { while (timers.length) timers.shift()(); } };
  return h;
}
var libs = [];
test.after(function () { libs.forEach(function (l) { clearTimeout(l.timer); }); });
function mk(o) { var h = harness(o); libs.push(h.lib); return h; }
function movie(id, extra) { var o = { id: id, kind: 'movie', title: 'Film ' + id, group: 'Movies', genre: 'Comedy' }; for (var k in extra || {}) o[k] = extra[k]; return o; }
function liveCh(id, extra) { var o = { id: id, kind: 'live', title: 'Channel ' + id, group: 'News' }; for (var k in extra || {}) o[k] = extra[k]; return o; }
function rec(h, it, sec, now, kids) { var d = INS.describe(it, {}); while (sec > 0) { var n = Math.min(sec, 3000); assert.ok(INS.add(h.lib.insights(), d, n, now, { kids: kids !== false })); sec -= n; } }

test('off by default: the screen opens with the switch off, says what it will and will not do, and names nothing', function () {
  I.setLang('en');
  var h = mk(), rows = h.enter();
  assert.strictEqual(h.lib.insightsOn(), false);
  assert.strictEqual(rows[0].label, 'Count my viewing'); assert.strictEqual(rows[0].value, 'Off');
  assert.strictEqual(rows[1].label, "Delete this profile's insights");
  var txt = h.text().join('\n');
  assert.ok(/Insights is off\. Turn it on/.test(txt) && /never looks back/.test(txt));
  assert.ok(/Kept for 60 days on this TV, for this profile only\. Never sent, shared or exported, and not part of a transfer code or the phone companion\./.test(txt));
  assert.ok(/Private sessions, previews, hidden categories and adult titles are not counted/.test(txt));
  assert.ok(!/Last 7 days/.test(txt), 'no numbers while there is nothing to show');
  assert.strictEqual(h.store.get('p.p.insights', null), null, 'opening the screen writes nothing');
});

test('the switch: turning on starts counting from today and says earlier viewing is not included; off keeps the numbers', function () {
  I.setLang('en');
  var h = mk(); h.enter();
  h.key('OK'); // the first row is the switch
  assert.strictEqual(h.lib.insightsOn(), true);
  assert.deepStrictEqual(h.toasts, ['Counting started. Earlier viewing is not included.']);
  var txt = h.text().join('\n');
  assert.ok(/Counted since \u202A2026-12-17\u202C\. Earlier viewing is not included\./.test(txt), txt);
  assert.ok(/Nothing counted yet\. Watch something full screen and come back\./.test(txt), 'an empty state that says so');
  assert.ok(!/Last 7 days/.test(txt));
  assert.strictEqual(h.rows()[0].value, 'On');
  rec(h, movie('m1'), 600, h.clock.now);
  h.key('OK'); // off again
  assert.strictEqual(h.lib.insightsOn(), false);
  assert.strictEqual(h.toasts[1], 'Counting stopped. What was counted stays until you delete it.');
  assert.strictEqual(h.lib.insights().d['20261217'].m, 600, 'the numbers stay');
  txt = h.text().join('\n');
  assert.ok(/Counting is off since \u202A2026-12-17\u202C\. Days after that are not counted\./.test(txt) && /Last 7 days/.test(txt));
});

test('an unset TV clock: the switch refuses to turn on, and the screen says why', function () {
  I.setLang('en');
  var h = mk({ now: Date.UTC(2005, 0, 1) }); h.enter();
  h.key('OK');
  assert.strictEqual(h.lib.insightsOn(), false);
  assert.ok(/clock is not set/.test(h.toasts[0]));
  assert.ok(/clock is not set/.test(h.text().join('\n')));
});

test('with data: week, comparison only when comparable, per-day minutes with uncounted days marked, tops and finished', function () {
  I.setLang('en');
  var m1 = movie('m1', { genre: 'Drama' }), c1 = liveCh('c1');
  var h = mk({ items: { live: [c1], movie: [m1], series: [] } });
  h.lib.setInsightsOn(true, at(2026, 12, 14, 9));
  rec(h, m1, 3 * 3600 + 20 * 60, at(2026, 12, 16, 21)); rec(h, c1, 90 * 60, at(2026, 12, 17, 12));
  h.lib.data.watched = { m1: at(2026, 12, 16, 22), other: at(2026, 12, 15, 22) };
  var rows = h.enter(), txt = h.text().join('\n');
  assert.ok(/Counted since \u202A2026-12-14\u202C/.test(txt));
  var week = rows.filter(function (r) { return /^Last 7 days/.test(r.label); })[0];
  assert.strictEqual(week.value, '4 h 50 min');
  assert.ok(/Live TV 1 h 30 min · Movies 3 h 20 min · Series under a minute|Series 0 minutes/.test(week.note) && /Not fully counted/.test(week.note), week.note);
  var cur = rows.filter(function (r) { return r.label === 'Last 7 complete days (to yesterday)'; })[0];
  assert.strictEqual(cur.value, 'Not fully counted'); assert.ok(/No comparison/.test(cur.note), 'no comparison with a week that was not counted');
  var prev = rows.filter(function (r) { return r.label === 'The 7 complete days before'; })[0];
  assert.strictEqual(prev.value, 'Not fully counted');
  var days = rows.filter(function (r) { return /^\u202A2026-12-1\d\u202C$/.test(r.label); });
  assert.strictEqual(days.length, 7);
  assert.strictEqual(days[0].value, 'not counted'); assert.strictEqual(days[2].value, 'not counted'); assert.strictEqual(days[3].value, '0 minutes'); assert.strictEqual(days[5].value, '3 h 20 min'); assert.strictEqual(days[6].value, '1 h 30 min');
  assert.ok(/Favorite genres, last 30 days/.test(txt) && /Drama \| 3 h 20 min/.test(txt), 'the genre is capitalized for display only');
  assert.ok(/Film m1 \| 3 h 20 min/.test(txt) && /Channel c1 \| 1 h 30 min/.test(txt));
  assert.ok(/Finished, counted days since \u202A2026-12-14\u202C/.test(txt), 'a shorter coverage is not labelled "last 30 days"');
  assert.ok(/Films \| 1/.test(txt) && /Episodes \| 0/.test(txt) && /Other titles \| 1/.test(txt), 'finished comes from the watched list');
  assert.ok(/A finished series is not claimed/.test(txt));
  assert.ok(!/Time on titles or channels that are gone or hidden/.test(txt), 'nothing to report there');
});

test('two fully counted weeks give a comparison', function () {
  I.setLang('en');
  var m1 = movie('m1'), h = mk({ items: { live: [], movie: [m1], series: [] } });
  h.lib.setInsightsOn(true, at(2026, 11, 20, 9));
  rec(h, m1, 3600, at(2026, 12, 8, 20)); rec(h, m1, 5400, at(2026, 12, 16, 20));
  var rows = h.enter();
  var cur = rows.filter(function (r) { return r.label === 'Last 7 complete days (to yesterday)'; })[0];
  var prev = rows.filter(function (r) { return r.label === 'The 7 complete days before'; })[0];
  assert.strictEqual(prev.value, '1 h'); assert.strictEqual(cur.value, '1 h 30 min');
  assert.strictEqual(cur.note, '30 minutes more than the 7 complete days before');
  assert.strictEqual(rows.filter(function (r) { return /^Finished/.test(r.label); }).map(function (r) { return r.label; }).join('|'), 'Finished, counted days since \u202A2026-11-20\u202C');
});

test('M1/M2 on the screen: today is not compared, finished never reaches back before counting, an uncounted window says so', function () {
  I.setLang('en');
  var m1 = movie('m1'), h = mk({ items: { live: [], movie: [m1], series: [] } });
  // Counting began today: nothing finished earlier is claimed, nothing is compared.
  h.lib.setInsightsOn(true, NOW);
  h.lib.data.watched = { m1: at(2026, 12, 10, 22), other: at(2026, 12, 17, 12) };
  rec(h, m1, 1800, NOW);
  var rows = h.enter(), txt = h.text().join('\n');
  assert.ok(/Finished, counted days since \u202A2026-12-17\u202C/.test(txt), 'label says from when');
  assert.ok(/Other titles \| 1/.test(txt) && /Films \| 0/.test(txt), 'only today\'s stamp counts');
  var cur = rows.filter(function (r) { return r.label === 'Last 7 complete days (to yesterday)'; })[0];
  assert.strictEqual(cur.value, 'Not fully counted'); assert.ok(/No comparison/.test(cur.note) && /Today is never compared/.test(cur.note));
  var week = rows.filter(function (r) { return /^Last 7 days \(today so far included\)/.test(r.label); })[0];
  assert.strictEqual(week.value, '30 minutes');
  // Data on days that are not counted (an older save) never shows minutes or a finished block of numbers.
  var h2 = mk({ items: { live: [], movie: [m1], series: [] } });
  h2.lib.data.insights.d['20261216'] = { l: 600, m: 0, e: 0, g: {}, c: {}, t: {}, a: 1 };
  h2.lib.data.insights.since = '20261217'; h2.lib.data.insights.on = true;
  h2.lib.data.watched = { m1: at(2026, 12, 16, 22) };
  var r2 = h2.enter(), t2 = h2.text().join('\n');
  assert.ok(/not counted/.test(t2) && !/10 minutes/.test(t2));
  assert.ok(/Films \| 0/.test(t2), 'the finished stamp on an uncounted day is not claimed');
});

test('Kids profile: only what a Kids profile may see is named, and the screen says so; hidden or removed titles are one line', function () {
  I.setLang('en');
  var kid = movie('kid', { group: 'Kids', genre: 'Animation' }), grown = movie('grown', { group: 'Drama', genre: 'Horror' });
  var h = mk({ kids: true, items: { live: [], movie: [kid, grown], series: [] } });
  h.lib.setInsightsOn(true, at(2026, 12, 14, 9));
  rec(h, kid, 1200, at(2026, 12, 15, 20), true); rec(h, grown, 2400, at(2026, 12, 16, 21), false); rec(h, movie('removed', { group: 'Kids' }), 600, at(2026, 12, 15, 22), true);
  h.lib.data.watched = { grown: at(2026, 12, 16, 22), kid: at(2026, 12, 16, 23) };
  var txt = (h.enter(), h.text().join('\n'));
  assert.ok(/Lists show only what a Kids profile may see\./.test(txt));
  assert.ok(/Film kid \| 20 minutes/.test(txt));
  assert.ok(!/Film grown|Horror|horror/.test(txt), 'a title or genre a Kids profile may not see is not named');
  assert.ok(/Animation/.test(txt));
  assert.ok(/Time on titles or channels that are gone or hidden now \| 10 minutes/.test(txt), 'the removed Kids title is one line');
  assert.ok(/Films \| 1/.test(txt), 'a finished title the Kids gate refuses is not counted');
});

test('blocked titles and an adult-named category are not named for a grown-up profile either', function () {
  I.setLang('en');
  var ok1 = movie('ok1'), hid = movie('hid', { group: 'Hidden' }), adult = movie('adult', { group: 'Adults 18+' });
  var h = mk({ items: { live: [], movie: [ok1, hid, adult], series: [] }, ok: function (it) { return it.group !== 'Hidden'; } });
  h.lib.setInsightsOn(true, at(2026, 12, 14, 9));
  rec(h, ok1, 600, at(2026, 12, 16, 20)); rec(h, hid, 600, at(2026, 12, 16, 20));
  // An adult-named title is refused when it is recorded; old or hand-edited data that holds one is still not named.
  INS.add(h.lib.insights(), { kind: 'movie', titleId: 'adult' }, 600, at(2026, 12, 16, 20), { kids: true });
  var txt = (h.enter(), h.text().join('\n'));
  assert.ok(/Film ok1/.test(txt) && !/Film hid|Film adult/.test(txt));
  assert.ok(/gone or hidden now \| 20 minutes/.test(txt));
});

test('remote: Down reaches every row, Up returns, OK on Delete asks first, Back is left to the app (no focus trap)', function () {
  I.setLang('en');
  var m1 = movie('m1'), h = mk({ items: { live: [], movie: [m1], series: [] } });
  h.lib.setInsightsOn(true, at(2026, 12, 14, 9)); rec(h, m1, 600, at(2026, 12, 16, 20));
  var rows = h.enter(), n = rows.length, i;
  assert.ok(n > 15);
  assert.ok(/Count my viewing/.test(h.focused()), 'focus starts on the switch');
  for (i = 0; i < n - 1; i++) assert.strictEqual(h.key('DOWN'), true);
  assert.strictEqual(h.key('DOWN'), true, 'the last row absorbs Down instead of leaving the screen');
  for (i = 0; i < n - 1; i++) assert.strictEqual(h.key('UP'), true);
  assert.ok(/Count my viewing/.test(h.focused()));
  assert.strictEqual(h.key('UP'), true, 'Up on the first row is not a trap, and does not leave a dead end');
  assert.strictEqual(h.key('BACK'), false, 'Back is for the app: it returns to Settings');
  assert.strictEqual(h.key('LEFT'), true); assert.strictEqual(h.key('RIGHT'), true);
  assert.strictEqual(h.key('INFO'), false, 'INFO and the colour keys stay with the app');
  assert.strictEqual(h.key('GREEN'), false);
  // Delete: OK on the second row opens a confirmation; nothing is deleted until it is accepted.
  h.key('DOWN'); assert.ok(/Delete this profile's insights/.test(h.focused()));
  h.key('OK');
  assert.strictEqual(h.sb.ITV.ui.modalOpen(), true, 'a confirmation is open');
  assert.strictEqual(h.lib.insights().d['20261216'].m, 600, 'still there');
  h.sb.ITV.ui.closeModal();
  assert.strictEqual(h.lib.insights().d['20261216'].m, 600, 'Back (closing it) deletes nothing');
});

test('delete: confirmed deletion empties the profile\'s insights and the screen, once', function () {
  I.setLang('en');
  var m1 = movie('m1'), h = mk({ items: { live: [], movie: [m1], series: [] } });
  h.lib.setInsightsOn(true, at(2026, 12, 14, 9)); rec(h, m1, 600, at(2026, 12, 16, 20));
  h.enter(); h.key('DOWN'); h.key('OK');
  // The confirmation's items: Yes first, Cancel second (focus starts on Cancel, the safe one).
  var m = h.sb.document.body.children[h.sb.document.body.children.length - 1];
  var items = find(m, 'mitem'); assert.strictEqual(items.length, 2);
  assert.ok(/Cancel/.test(textOf(items[1])) && /Remove/.test(textOf(items[0])));
  assert.ok(/mitem vrow selected|mitem vrow focused/.test(items[1].className) && /focused/.test(items[1].className), 'the safe answer is focused');
  h.sb.ITV.ui.modalKey('UP'); h.sb.ITV.ui.modalKey('OK');
  assert.deepStrictEqual(h.lib.insights().d, {});
  assert.strictEqual(h.toasts[h.toasts.length - 1], 'Insights deleted');
  assert.ok(!/Last 7 days/.test(h.text().join('\n')));
  assert.strictEqual(h.lib.insightsOn(), true, 'counting stays as it was');
});

test('Arabic: every row has Arabic text, plurals agree with the number, dates and numbers stay left to right', function () {
  I.setLang('ar');
  var m1 = movie('m1', { title: 'فيلم', genre: 'دراما' }), h = mk({ items: { live: [], movie: [m1], series: [] } });
  h.lib.setInsightsOn(true, at(2026, 12, 14, 9));
  rec(h, m1, 120, at(2026, 12, 16, 20)); rec(h, movie('m1'), 60 * 60 + 5 * 60, at(2026, 12, 17, 12));
  var rows = h.enter(), txt = h.text().join('\n');
  I.setLang('en');
  assert.ok(rows.every(function (r) { return !/^(ins|set|common)\./.test(String(r.label)) && !/^(ins|set|common)\./.test(String(r.value || '')); }), 'no raw key');
  assert.ok(/\u202A2026-12-14\u202C/.test(txt), 'the date is isolated left to right');
  assert.ok(/فيلم \| 1 س 7 د/.test(txt) || /فيلم \| /.test(txt));
  assert.ok(/دراما/.test(txt));
  I.setLang('ar');
  assert.strictEqual(h.sb.ITV.insightsUI.dur(120), 'دقيقتان'); assert.strictEqual(h.sb.ITV.insightsUI.dur(60), 'دقيقة واحدة');
  assert.strictEqual(h.sb.ITV.insightsUI.dur(5 * 60), '5 دقائق'); assert.strictEqual(h.sb.ITV.insightsUI.dur(12 * 60), '12 دقيقةً');
  assert.strictEqual(h.sb.ITV.insightsUI.dur(3600 + 300), '1 س 5 د'); assert.strictEqual(h.sb.ITV.insightsUI.dur(7200), '2 س');
  assert.strictEqual(h.sb.ITV.insightsUI.dur(20), 'أقل من دقيقة'); assert.strictEqual(h.sb.ITV.insightsUI.dur(0), '0 دقيقة');
  I.setLang('en');
});

test('strings: every ins.* key exists in English and Arabic with the same placeholders, and counted keys have all forms', function () {
  var en = I.strings.en, ar = I.strings.ar, keys = Object.keys(en).filter(function (k) { return /^ins\./.test(k); });
  assert.ok(keys.length > 40);
  keys.forEach(function (k) {
    assert.ok(Object.prototype.hasOwnProperty.call(ar, k), 'ar missing ' + k);
    assert.strictEqual((en[k].match(/\{\w+\}/g) || []).sort().join(), (ar[k].match(/\{\w+\}/g) || []).sort().join(), k);
  });
  ['ins.min', 'ins.days'].forEach(function (k) { ['one', 'two', 'few', 'many'].forEach(function (f) { assert.ok(en[k + '.' + f] && ar[k + '.' + f], k + '.' + f); }); });
  // Every key the two files use exists.
  var used = {}, m;
  ['js/ui/screen-insights.js', 'js/core/keyhelp.js'].forEach(function (f) { var re = /'((?:ins|help\.back)\.[\w.]+)'/g, src = read(f); while ((m = re.exec(src))) used[m[1]] = 1; });
  Object.keys(used).forEach(function (k) { assert.ok(en[k] && ar[k], k); });
  assert.ok(!/t\('ins\.(min|days)'/.test(read('js/ui/screen-insights.js')), 'counted keys only through plural()');
});

test('the Settings row is named and visible even when the feature is off; the screen is not on any other menu or screen', function () {
  var set = read('js/ui/screen-settings.js');
  assert.ok(/label: t\('ins\.entry'\), value: L\.insightsOn\(\) \? t\('common\.on'\) : t\('common\.off'\), note: t\('ins\.entryNote'\), action: function \(\) \{ app\.go\('insights'\); \}/.test(set));
  assert.ok(!/insights/i.test(read('js/ui/screens-browse.js')), 'Home and the browse screens never surface it');
  assert.strictEqual(I.strings.en['ins.entry'], 'My Entertainment Insights');
});
