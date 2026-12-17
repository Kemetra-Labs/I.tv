// Lane I1: the real screen code (js/ui/screen-sportsguide.js) with the real dom.js and components.js on a tiny fake DOM:
// remote navigation (no focus trap), the states (no names, no guide, stale, partial, empty), the gates on what can be
// played now (revoked source, hidden, adult, Kids, unavailable, account ended), duplicate channels, reminders, corrections,
// private session, Watch now through the ordinary live path (one stream, no preview), focus / day / scroll kept on return,
// EN / AR and hostile text. The clock is injected (Date is replaced inside the sandbox); the zone is fixed.
process.env.TZ = 'America/New_York';
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path'), vm = require('vm');
var I = require('../js/ui/i18n.js');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');
var SG = require('../js/core/sportsguide.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }
function at(y, mo, d, h, mi) { return new Date(y, mo - 1, d, h || 0, mi || 0, 0).getTime(); }
var H = 3600000, NOW = at(2026, 12, 17, 20, 0);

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

var libs = [];
test.after(function () { libs.forEach(function (l) { clearTimeout(l.timer); }); });
function prog(title, from, to, extra) { var p = { title: title, start: NOW + from * H, stop: NOW + to * H, category: 'Football', desc: '' }; for (var k in (extra || {})) p[k] = extra[k]; return p; }

/*
 * o.channels: [{id, feed, num, sourceId, title, hidden, adult, unavailable, noUrl, sports}]
 * o.feeds: {feedKey: [programmes]}; o.names: names to follow; o.guideEnd (where the feeds' data ends); o.noGuide; o.kids; o.sources: source ids that exist;
 * o.ended: source ids whose account is reported ended; o.statuses: {source id: 'expired' | 'banned' | 'disabled' | 'active' | 'trial'} (xtream accounts with that reported status); o.tick: ms the fake clock advances per Date.now() call.
 */
function harness(o) {
  o = o || {};
  var store = S.makeStore(S.memoryLs()), lib = new L.Library(store, 'p'), toasts = [], backs = 0, timers = [], played = [], engineCalls = [];
  libs.push(lib);
  var clock = { now: o.now || NOW, tick: 0 };
  var FakeDate = function () { return arguments.length ? new (Function.prototype.bind.apply(Date, [null].concat([].slice.call(arguments))))() : new Date(clock.now); };
  FakeDate.now = function () { var v = clock.now; clock.now += clock.tick; return v; }; FakeDate.UTC = Date.UTC; FakeDate.prototype = Date.prototype;
  var doc = { createElement: function (t) { return new El(t); }, createTextNode: function (t) { var e = new El('#text'); e.textContent = t; return e; }, addEventListener: function () {}, removeEventListener: function () {}, body: new El('body'), documentElement: new El('html') };
  var sb = { ITV: {}, document: doc, Date: FakeDate, Math: Math, JSON: JSON, String: String, Object: Object, Array: Array, console: console, parseInt: parseInt, isFinite: isFinite, isNaN: isNaN, Number: Number,
    setTimeout: function (fn) { timers.push(fn); return timers.length; }, clearTimeout: function () {}, setInterval: function () { return 0; }, clearInterval: function () {} };
  sb.window = sb; vm.createContext(sb);
  sb.ITV.i18n = I; sb.ITV.util = require('../js/core/util.js'); sb.ITV.sports = require('../js/core/sports.js'); sb.ITV.sportsguide = require('../js/core/sportsguide.js');
  sb.ITV.subscription = require('../js/core/subscription.js'); sb.ITV.keyhelp = require('../js/core/keyhelp.js'); sb.ITV.library = L; sb.ITV.screens = {};
  load(['js/core/imgqueue.js', 'js/core/posterhalo.js', 'js/core/rhythm.js', 'js/ui/dom.js', 'js/ui/components.js'], sb);
  load(['js/ui/screen-sportsguide.js'], sb);
  // The guide ends where its programmes end: o.guideEnd (default: in three days) clips the feeds and an "End marker" programme stands for the end.
  var endAt = o.guideEnd == null ? NOW + 72 * H : o.guideEnd, feeds = {};
  Object.keys(o.feeds || {}).forEach(function (k) {
    var l = o.feeds[k];
    feeds[k] = Array.isArray(l) ? l.filter(function (p) { return !p || typeof p.stop !== 'number' || p.stop <= endAt; }).concat([{ title: 'End marker', start: endAt - 1, stop: endAt, category: '', desc: '' }]) : l;
  });
  var chans = (o.channels || []).map(function (c) {
    var x = { id: c.id, kind: 'live', title: c.title || c.id, group: c.adult ? 'Adult XXX' : 'Sports', num: c.num || 0, sourceId: c.sourceId || 's1', url: c.noUrl ? '' : 'http://x/' + c.id, unavailable: !!c.unavailable,
      topics: c.sports ? ['sports'] : [], _feed: c.feed };
    x._hidden = !!c.hidden || !!c.adult; return x;
  });
  var byId = {}; chans.forEach(function (c) { byId[c.id] = c; });
  var sourceIds = o.sources || ['s1', 's2', 's3'], statuses = o.statuses || {}, ended = (o.ended || []).concat(Object.keys(statuses));
  var kids = !!o.kids, guide = o.noGuide ? null : {
    programmes: feeds, resolve: function (ch) { return ch._feed || ''; }, isEmpty: function () { return o.emptyGuide === true || !Object.keys(feeds).length; },
    endsAt: function () { throw new Error('the screen must not use the global guide end'); } };
  var engine = { item: o.playing || null, state: o.playing ? 'playing' : 'idle', load: function () { engineCalls.push('load'); }, preview: function () { engineCalls.push('preview'); } };
  var app = {
    lib: lib, guide: guide, engine: engine, catalog: { get: function (id) { return byId[id] || null; } },
    toast: function (m) { toasts.push(m); }, isKids: function () { return kids; }, back: function () { backs++; }, go: function () {},
    hidden: function () { return {}; }, isBlocked: function (c) { return !!c._hidden || (kids && c.group !== 'Sports'); },
    visibleLive: function () { return chans.filter(function (c) { return !app.isBlocked(c) && !(kids && c.group !== 'Sports'); }); },
    sourceOf: function (c) { return sourceIds.indexOf(c.sourceId) >= 0 ? { id: c.sourceId, type: ended.indexOf(c.sourceId) >= 0 ? 'xtream' : 'm3u' } : null; },
    subState: function () { var s = {}; ended.forEach(function (id) { s[id] = { at: clock.now, st: statuses[id] || 'expired', h: 0, ex: 0 }; }); return { v: 1, s: s }; },
    play: function (ch, opts) { played.push({ id: ch.id, opts: opts }); }
  };
  sb.ITV.subscription = { describe: function (src, rec) { return { check: { kind: 'done', stale: false }, clock: 'ok', status: { kind: rec && rec.st !== 'active' ? rec.st : 'ok' }, expiry: { kind: 'none' } }; } };
  load(['js/ui/screen-sportsguide.js'], sb); // re-run so the screen sees the stub (describe is looked up at call time)
  (o.names || []).forEach(function (n) { lib.sgAdd(n); });
  if (o.private) lib.setPrivate(true);
  var scr = sb.ITV.screens.sportsguide(app);
  var h = { sb: sb, app: app, lib: lib, store: store, scr: scr, toasts: toasts, clock: clock, timers: timers, played: played, engineCalls: engineCalls, chans: chans, engine: engine,
    get backs() { return backs; },
    enter: function (back) { scr.enter({}, !!back); return h.rows(); },
    rows: function () { return Array.prototype.slice.call(scr.rows()); }, // the sandbox's arrays are another realm's
    labels: function () { return h.rows().map(function (r) { return r.label; }); },
    text: function () { return h.rows().map(function (r) { return [r.label, r.value, r.note].filter(Boolean).join(' | '); }); },
    key: function (k) { return scr.key(k); },
    focused: function () { var f = find(scr.el, 'focused'); return f.length ? textOf(f[0]) : ''; },
    modal: function () { return sb.ITV.ui.modalOpen(); },
    mkey: function (k) { return sb.ITV.ui.modalKey(k); },
    menu: function () { return find(doc.body, 'mitem-label').map(textOf); },
    // The row the menu cursor is on (a menu starts on the item its caller chose, so a pick walks from the top).
    cursor: function () { var f = find(doc.body, 'vrow').filter(function (e) { return / focused( |$)/.test(e.className); }); return f.length ? textOf(f[0]).replace(/\u2713$/, '') : ''; },
    pick: function (label) {
      var n; for (n = 0; n < 40; n++) h.mkey('UP');
      for (n = 0; n < 60; n++) { if (h.cursor() === label) { h.mkey('OK'); h.flush(); return; } h.mkey('DOWN'); }
      assert.fail('menu has no "' + label + '": ' + h.menu().join(' / '));
    },
    goTo: function (label) {
      var n; for (n = 0; n < 80; n++) h.key('UP');
      for (n = 0; n < 80; n++) { if (h.focused().indexOf(label) >= 0) return; h.key('DOWN'); }
      assert.fail('row not reached: ' + label);
    },
    flush: function () { var n = 0; while (timers.length && n++ < 500) timers.shift()(); } };
  return h;
}
var STD = {
  channels: [{ id: 'a1', feed: 'fa', num: 5, sourceId: 's1', title: 'Arena 1', sports: true }, { id: 'b1', feed: 'fb', num: 2, sourceId: 's2', title: 'Arena 1 (backup)', sports: true }],
  feeds: { fa: [prog('Arsenal v Chelsea', -0.5, 1), prog('Arsenal v Spurs', 2, 3.5), prog('Arsenal Review', 3.6, 3.9), prog('Arsenal Tomorrow', 5, 6)], fb: [prog('Arsenal v Chelsea', -0.5, 1), prog('Arsenal v Spurs', 2, 3.5)] },
  names: ['Arsenal']
};
STD.feeds.fa[3].start = at(2026, 12, 18, 20); STD.feeds.fa[3].stop = at(2026, 12, 18, 21);
function dup(o, extra) { var c = JSON.parse(JSON.stringify(o)); for (var k in (extra || {})) c[k] = extra[k]; return c; }
function mk(o) {
  var h = harness(dup(STD, o));
  // JSON copy lost nothing: programmes are plain data.
  return h;
}

test('no names: the screen opens with how to start, nothing is listed, nothing is written; Back is never trapped', function () {
  I.setLang('en');
  var h = mk({ names: [] }), rows = h.enter();
  assert.deepStrictEqual(rows.map(function (r) { return r.id; }), ['day', 'manage', 'howto', 'scope']);
  assert.strictEqual(rows[0].label, 'Day'); assert.strictEqual(rows[0].value, 'Today'); assert.strictEqual(rows[1].label, 'Names I follow'); assert.strictEqual(rows[1].value, '0 names');
  assert.ok(/Add the teams, leagues or programmes you follow/.test(rows[2].label) && /no scores or fixtures are made up/.test(rows[2].label));
  assert.ok(/From your TV guide only\. No scores, fixtures or live data are added, and nothing is sent anywhere\./.test(rows[3].label));
  assert.strictEqual(h.store.get('p.p.sgteams', null), null, 'opening the screen writes nothing');
  var n = rows.length, i;
  for (i = 0; i < n - 1; i++) assert.strictEqual(h.key('DOWN'), true);
  assert.strictEqual(h.key('DOWN'), true, 'the last row absorbs Down');
  for (i = 0; i < n - 1; i++) assert.strictEqual(h.key('UP'), true);
  assert.strictEqual(h.key('UP'), true);
  assert.strictEqual(h.key('BACK'), false, 'Back is for the app'); assert.strictEqual(h.key('GREEN'), false); assert.strictEqual(h.key('INFO'), false);
  assert.strictEqual(h.key('LEFT'), true); assert.strictEqual(h.key('RIGHT'), true);
  assert.strictEqual(h.engineCalls.length, 0); assert.strictEqual(h.played.length, 0);
});

test('names are added through the on-screen keyboard dialog, listed, removed; a weak name says it is weak; duplicates and the limit are refused', function () {
  I.setLang('en');
  var h = mk({ names: [] }); h.enter();
  h.key('DOWN'); h.key('OK'); // Names I follow
  assert.strictEqual(h.modal(), true);
  assert.deepStrictEqual(h.menu(), ['Add a team, league or programme', 'Close']);
  h.mkey('OK'); h.flush(); // Add
  var info = h.sb.ITV.ui.modalInfo(); assert.strictEqual(info.kind, 'prompt');
  info.setText('Arsenal'); info.submit(); h.flush();
  assert.deepStrictEqual(h.toasts, ['Following "Arsenal"']);
  assert.ok(h.modal() && h.menu().indexOf('Arsenal') >= 0, 'back in the names menu');
  h.pick('Add a team, league or programme'); h.sb.ITV.ui.modalInfo().setText('arsenal'); h.sb.ITV.ui.modalInfo().submit(); h.flush();
  assert.strictEqual(h.toasts[1], 'Already in your list');
  h.pick('Add a team, league or programme'); h.sb.ITV.ui.modalInfo().setText('Al Ahly'); h.sb.ITV.ui.modalInfo().submit(); h.flush();
  assert.ok(/too general to match for sure/.test(h.toasts[2]));
  assert.ok(h.menu().indexOf('Al Ahly  \u00B7  general name') >= 0);
  assert.deepStrictEqual(h.lib.sgData().e, [{ n: 'Arsenal' }, { n: 'Al Ahly' }]);
  h.pick('Arsenal'); assert.deepStrictEqual(h.menu(), ['Stop following "Arsenal"', 'Close']);
  h.pick('Stop following "Arsenal"'); assert.strictEqual(h.toasts[3], 'Stopped following "Arsenal"'); assert.deepStrictEqual(h.lib.sgData().e, [{ n: 'Al Ahly' }]);
  h.pick('Close'); assert.strictEqual(h.modal(), false);
  assert.strictEqual(h.rows()[1].value, '1 name', 'the screen was rebuilt when the dialog closed');
  // Back from a dialog closes it and rebuilds (never trapped).
  h.goTo('Names I follow'); h.key('OK'); assert.ok(h.modal()); h.mkey('BACK'); assert.strictEqual(h.modal(), false);
  // The limit.
  for (var i = 0; i < 25; i++) h.lib.sgAdd('Show ' + i + ' abc');
  h.key('OK'); h.pick('Add a team, league or programme'); h.sb.ITV.ui.modalInfo().setText('One more thing'); h.sb.ITV.ui.modalInfo().submit(); h.flush();
  assert.strictEqual(h.toasts[h.toasts.length - 1], 'You can follow up to 20 names.');
});

test('today: now / up next / later today sections, duplicate channels merged into one row, the channel in use is listed first', function () {
  I.setLang('en');
  var h = mk({ playing: null }), rows = h.enter();
  var ids = rows.map(function (r) { return r.id.indexOf('r:') === 0 ? 'row' : r.id; });
  assert.deepStrictEqual(ids, ['day', 'manage', 'h:now', 'row', 'h:next', 'row', 'h:later', 'row', 'scope']);
  assert.deepStrictEqual(rows.filter(function (r) { return r.row; }).map(function (r) { return r.label; }), ['Arsenal v Chelsea', 'Arsenal v Spurs', 'Arsenal Review'], 'two feeds, two channels: one row per programme; tomorrow is not today');
  assert.deepStrictEqual(rows.filter(function (r) { return r.head; }).map(function (r) { return r.label; }), ['On now', 'Up next', 'Later today']);
  var first = rows[3];
  assert.ok(/^Arena 1 \(backup\) and 1 more channel  ·  Exact match  ·  Arsenal$/.test(first.note), first.note);
  assert.ok(/^\u202A\d\d:\d\d\u2013\d\d:\d\d\u202C$/.test(first.value));
  assert.strictEqual(first.value, '\u202A19:30\u201321:00\u202C');
  // The viewer is watching Arena 1 on source s1: that copy is listed first.
  var h2 = mk({ playing: { id: 'a1', kind: 'live', sourceId: 's1' } }), r2 = h2.enter();
  assert.ok(/^Arena 1 and 1 more channel/.test(r2[3].note), r2[3].note);
  // Reached again after a source switch (the last channel watched is on s2): s2 first.
  var h3 = mk({}); h3.lib.addHistory({ id: 'b1', kind: 'live' }); h3.lib.data.recentLive = ['b1']; assert.ok(/^Arena 1 \(backup\)/.test(h3.enter()[3].note));
});

test('tomorrow: the day row switches, nothing is "now" or "next", the focus stays on the day row', function () {
  I.setLang('en');
  var h = mk(), rows = h.enter();
  assert.ok(/Day/.test(h.focused())); h.key('OK');
  rows = h.rows(); assert.strictEqual(rows[0].value, 'Tomorrow'); assert.ok(/Day/.test(h.focused()), 'focus stays on the day row');
  assert.deepStrictEqual(rows.filter(function (r) { return r.head; }).map(function (r) { return r.label; }), ['Tomorrow']);
  assert.deepStrictEqual(rows.filter(function (r) { return r.row; }).map(function (r) { return r.label; }), ['Arsenal Tomorrow']);
  h.key('OK'); assert.strictEqual(h.rows()[0].value, 'Today');
});

test('states: no guide, an empty guide, a stale guide, a partial one, nothing found, no channels, an unset clock', function () {
  I.setLang('en');
  function t(o) { var h = mk(o); h.enter(); return h.text().join('\n'); }
  assert.ok(/No guide is loaded, so nothing can be listed/.test(t({ noGuide: true })));
  assert.ok(/No guide is loaded/.test(t({ feeds: {}, emptyGuide: true })));
  var stale = t({ guideEnd: NOW - 2 * H }); assert.ok(/Guide data ends \u202A18:00\u202C, before this day starts\. Nothing can be listed for it\./.test(stale), stale); assert.ok(!/Arsenal v/.test(stale));
  var partial = t({ guideEnd: NOW + 2 * H }); assert.ok(/Guide data ends \u202A22:00\u202C\. Later programmes are not in the guide yet\./.test(partial)); assert.ok(/Arsenal v Chelsea/.test(partial));
  assert.ok(/None of your names was found in the guide for this day\./.test(t({ names: ['Zzyzx'] })));
  assert.ok(/No live channel is available to this profile right now\./.test(t({ channels: [] })));
  assert.ok(/clock is not set/.test(t({ now: 5 })));
  var h = mk({ guideEnd: at(2026, 12, 17, 23, 0) }); h.enter(); h.key('OK');
  assert.ok(/Guide data ends \u202A23:00\u202C, before this day starts/.test(h.text().join('\n')), 'tomorrow: the guide ends tonight');
  var other = mk({ guideEnd: at(2026, 12, 20, 10, 0) }); other.enter(); other.key('OK'); other.key('OK');
  assert.ok(!/Guide data ends/.test(other.text().join('\n')));
});

test('only channels this profile can play now: revoked or removed source, hidden / adult, Kids, unavailable, no address, account ended', function () {
  I.setLang('en');
  function titles(o) { var h = mk(o); return h.enter().filter(function (r) { return r.row; }).map(function (r) { return r.label; }); }
  var feeds = { fa: [prog('Arsenal Live A', 1, 2)], fb: [prog('Arsenal Live B', 1, 2)] };
  function ch(extra) { return dup({ id: 'x1', feed: 'fa', sports: true }, extra); }
  assert.deepStrictEqual(titles({ feeds: feeds, channels: [ch()] }), ['Arsenal Live A']);
  assert.deepStrictEqual(titles({ feeds: feeds, channels: [ch({ sourceId: 's9' })] }), [], 'the source was removed or revoked');
  assert.deepStrictEqual(titles({ feeds: feeds, channels: [ch({ hidden: true })] }), [], 'a hidden category');
  assert.deepStrictEqual(titles({ feeds: feeds, channels: [ch({ adult: true })] }), [], 'an adult-gated channel');
  assert.deepStrictEqual(titles({ feeds: feeds, channels: [ch({ unavailable: true })] }), []);
  assert.deepStrictEqual(titles({ feeds: feeds, channels: [ch({ noUrl: true })] }), []);
  assert.deepStrictEqual(titles({ feeds: feeds, channels: [ch({ sourceId: 's2' })], ended: ['s2'] }), [], 'the provider reported the account ended');
  assert.deepStrictEqual(titles({ feeds: feeds, channels: [ch({ sourceId: 's2' })], ended: ['s1'] }), ['Arsenal Live A'], 'another source ending changes nothing');
  assert.deepStrictEqual(titles({ feeds: feeds, channels: [ch({ sourceId: 's2' })], statuses: { s2: 'banned' } }), [], 'a banned account is not playable');
  assert.deepStrictEqual(titles({ feeds: feeds, channels: [ch({ sourceId: 's2' })], statuses: { s2: 'disabled' } }), [], 'a disabled account is not playable');
  assert.deepStrictEqual(titles({ feeds: feeds, channels: [ch({ sourceId: 's2' })], statuses: { s2: 'active' } }), ['Arsenal Live A'], 'an active account is');
  assert.deepStrictEqual(titles({ feeds: feeds, channels: [ch({ sourceId: 's2' })], statuses: { s2: 'trial' } }), ['Arsenal Live A'], 'a trial account is');
  var boom = mk({ feeds: feeds, channels: [ch({ sourceId: 's2' })], statuses: { s2: 'banned' } }); boom.app.subState = function () { throw new Error('store unreadable'); };
  assert.deepStrictEqual(boom.enter().filter(function (r) { return r.row; }).map(function (r) { return r.label; }), ['Arsenal Live A'], 'an unreadable subscription store never hides channels (fail open)');
  assert.deepStrictEqual(titles({ feeds: feeds, channels: [ch(), ch({ id: 'x2', feed: 'fb', hidden: true })] }), ['Arsenal Live A'], 'the programme of a hidden channel is not read');
  // A Kids profile: channels outside the Kids categories are gone from visibleLive.
  var kidsCh = [ch(), ch({ id: 'x2', feed: 'fb' })]; // same group "Sports" here: the stub's Kids filter keeps "Sports"
  assert.deepStrictEqual(titles({ feeds: feeds, channels: kidsCh, kids: true }), ['Arsenal Live A', 'Arsenal Live B']);
  var h = mk({ feeds: feeds, channels: [ch(), ch({ id: 'x2', feed: 'fb', adult: true })] }); h.app.isKids = function () { return true; };
  assert.deepStrictEqual(h.enter().filter(function (r) { return r.row; }).map(function (r) { return r.label; }), ['Arsenal Live A'], 'a Kids profile never lists the adult channel');
  // Adult-named programmes while adult is hidden.
  var hh = mk({ feeds: { fa: [prog('Arsenal XXX Special', 1, 2), prog('Arsenal Live A', 3, 4)] }, channels: [ch()] }); hh.lib.setPref('hideAdult', true);
  assert.deepStrictEqual(hh.enter().filter(function (r) { return r.row; }).map(function (r) { return r.label; }), ['Arsenal Live A']);
});

test('Watch now: the ordinary live path, one stream, the viewer\'s own channel list, no preview, no engine call from the screen', function () {
  I.setLang('en');
  var h = mk(); h.enter(); h.goTo('Arsenal v Chelsea'); h.key('OK');
  assert.strictEqual(h.modal(), true);
  assert.deepStrictEqual(h.menu(), ['Watch now', 'Not what I follow', 'Close'], 'a programme on now: watch, never a reminder');
  h.pick('Watch now');
  assert.strictEqual(h.played.length, 1); assert.strictEqual(h.played[0].id, 'b1', 'the preferred (numbered) copy');
  assert.deepStrictEqual(h.played[0].opts.context.map(function (c) { return c.id; }), ['a1', 'b1']);
  assert.strictEqual(h.engineCalls.length, 0, 'the screen starts no stream of its own');
  assert.strictEqual(h.toasts.length, 0);
  // A programme still to come offers a reminder, never Watch.
  h.goTo('Arsenal v Spurs'); h.key('OK');
  assert.deepStrictEqual(h.menu(), ['Remind me', 'Not what I follow', 'Close']);
  h.mkey('BACK'); assert.strictEqual(h.modal(), false);
});

test('reminders: set once for a programme on duplicate channels, shown on the row, cancelled for every duplicate, refused when the list is full, kept focus', function () {
  I.setLang('en');
  var h = mk(); h.enter(); h.goTo('Arsenal v Spurs'); var idx = h.scr.rows().indexOf(h.scr.rows().filter(function (r) { return r.label === 'Arsenal v Spurs'; })[0]);
  h.key('OK'); h.pick('Remind me');
  assert.strictEqual(h.lib.reminderCount(), 1, 'one reminder although two channels carry it');
  assert.ok(/Reminder set for \u202A?\d\d:\d\d/.test(h.toasts[0]), h.toasts[0]);
  var row = h.rows()[idx]; assert.ok(/Reminder set$/.test(row.note), row.note);
  assert.ok(h.focused().indexOf('Arsenal v Spurs') >= 0, 'the focus stays on the row after the change');
  h.key('OK'); assert.deepStrictEqual(h.menu(), ['Cancel reminder', 'Not what I follow', 'Close']); h.pick('Cancel reminder');
  assert.strictEqual(h.lib.reminderCount(), 0); assert.strictEqual(h.toasts[1], 'Reminder cancelled');
  // A reminder for the same programme made on the other duplicate (Live TV, the guide) is the same one: the row shows it and cancels both.
  var other = h.chans.filter(function (c) { return c.id === 'a1'; })[0], r0 = h.rows()[idx].row;
  h.lib.toggleReminder(other, r0.prog); h.lib.toggleReminder(h.chans[1], r0.prog);
  assert.strictEqual(h.lib.reminderCount(), 2); h.key('DOWN'); h.key('UP');
  h.key('OK'); assert.strictEqual(h.menu()[0], 'Cancel reminder'); h.pick('Cancel reminder'); assert.strictEqual(h.lib.reminderCount(), 0);
  // A full reminder list: nothing is dropped, the viewer is told.
  for (var i = 0; i < L.REMINDERS_MAX; i++) h.lib.data.reminders['z' + i + '|' + (NOW + 99 * H + i)] = { chId: 'z' + i, start: NOW + 99 * H + i, stop: NOW + 100 * H, title: 'T' + i, chTitle: 'C' };
  h.key('OK'); h.pick('Remind me'); assert.strictEqual(h.toasts[h.toasts.length - 1], 'Your reminder list is full. Cancel one first.');
  assert.strictEqual(h.lib.reminderCount(), L.REMINDERS_MAX, 'nothing was evicted');
});

test('corrections: "Not what I follow" hides the match (and says how to bring it back), Not sure rows are confirmed or hidden, never reminded or played', function () {
  I.setLang('en');
  var h = mk({ names: ['Arsenal', 'Al Ahly'], feeds: { fa: [prog('Arsenal v Chelsea', 1, 2), prog('Al Ahly v Zamalek', 3, 4)] }, channels: [{ id: 'a1', feed: 'fa', sports: true, title: 'Arena 1' }] });
  var rows = h.enter();
  assert.deepStrictEqual(rows.map(function (r) { return r.id.indexOf('r:') === 0 ? 'row' : r.id; }), ['day', 'manage', 'h:next', 'row', 'h:maybe', 'row', 'scope']);
  var maybe = rows[5]; assert.strictEqual(maybe.label, 'Al Ahly v Zamalek'); assert.strictEqual(maybe.note, 'Arena 1  \u00B7  Not sure: common name, could be another club  \u00B7  Al Ahly');
  assert.strictEqual(rows[4].note, 'These look like a name you follow but could be something else. Confirm or hide each one.');
  h.goTo('Al Ahly v Zamalek'); h.key('OK');
  assert.deepStrictEqual(h.menu(), ['Yes, this is it', 'No, hide it', 'Close'], 'no Watch now, no reminder for an unsure match');
  h.pick('Yes, this is it'); assert.strictEqual(h.toasts[0], 'Confirmed');
  var after = h.rows(); assert.ok(after.filter(function (r) { return r.id === 'h:maybe'; }).length === 0);
  var conf = after.filter(function (r) { return r.label === 'Al Ahly v Zamalek'; })[0]; assert.ok(/Confirmed by you/.test(conf.note), conf.note);
  h.goTo('Al Ahly v Zamalek'); h.key('OK'); assert.deepStrictEqual(h.menu(), ['Remind me', 'Not what I follow', 'Close'], 'a confirmed match can be reminded');
  h.pick('Not what I follow'); assert.strictEqual(h.toasts[1], 'Hidden. "Forget my corrections" brings it back.');
  assert.ok(h.labels().indexOf('Al Ahly v Zamalek') < 0); assert.ok(/1 match you hid/.test(h.text().join('\n')));
  // Forget my corrections brings it back (as unsure again).
  h.goTo('Names I follow'); h.key('OK'); h.pick('Forget my corrections'); assert.strictEqual(h.toasts[2], 'Corrections forgotten'); h.pick('Close');
  assert.ok(h.labels().indexOf('Al Ahly v Zamalek') >= 0); assert.ok(h.labels().indexOf('Not sure') >= 0);
  // Focus after a row disappears: the same place, never lost, never past the end.
  h.goTo('Arsenal v Chelsea'); h.key('OK'); h.pick('Not what I follow');
  assert.ok(h.focused().length > 0);
});

test('private session: the names and corrections cannot be changed, say so, store nothing; reading what was saved still works', function () {
  I.setLang('en');
  var h = mk({ names: ['Arsenal'] }); h.lib.setPrivate(true); h.enter();
  assert.ok(h.rows().filter(function (r) { return r.row; }).length >= 2, 'what was saved is listed');
  h.goTo('Names I follow'); h.key('OK'); h.pick('Add a team, league or programme');
  assert.ok(/Private session: nothing about the names you follow is saved/.test(h.toasts[0]));
  h.pick('Arsenal'); h.pick('Stop following "Arsenal"'); assert.ok(/Private session/.test(h.toasts[1])); assert.deepStrictEqual(h.lib.sgData().e, [{ n: 'Arsenal' }]);
  h.pick('Close');
  h.goTo('Arsenal v Spurs'); h.key('OK'); h.pick('Not what I follow'); assert.ok(/Private session/.test(h.toasts[h.toasts.length - 1]));
  assert.deepStrictEqual(h.lib.sgData().x, []);
  assert.deepStrictEqual(h.store.get('p.p.sgteams', null).e, [{ n: 'Arsenal' }]);
});

test('delete all asks first; the names and corrections are gone, the screen says how to start again', function () {
  I.setLang('en');
  var h = mk(); h.enter(); h.lib.sgDismiss('12345678'); h.goTo('Names I follow'); h.key('OK');
  h.pick('Delete all names and corrections'); assert.ok(h.modal()); assert.ok(/This cannot be undone/.test(textOfModal(h)));
  assert.deepStrictEqual(h.menu(), ['Remove', 'Cancel']); assert.strictEqual(h.cursor(), 'Cancel', 'the safe answer is under the cursor');
  h.mkey('OK'); h.flush(); assert.strictEqual(h.lib.sgData().e.length, 1, 'Cancel keeps everything'); assert.ok(h.menu().indexOf('Delete all names and corrections') >= 0, 'and returns to the names');
  h.pick('Delete all names and corrections'); h.mkey('UP'); h.mkey('OK'); h.flush();
  assert.deepStrictEqual(h.lib.sgData(), { v: 1, e: [], x: [], c: [] }); assert.strictEqual(h.toasts[h.toasts.length - 1], 'Deleted');
  assert.deepStrictEqual(h.menu(), ['Add a team, league or programme', 'Close']);
  h.pick('Close'); assert.ok(/Add the teams, leagues or programmes you follow/.test(h.text().join('\n')));
  assert.deepStrictEqual(h.store.get('p.p.sgteams', null), { v: 1, e: [], x: [], c: [] });
  function textOfModal(x) { return find(x.sb.document.body, 'modal-title').map(textOf).concat(find(x.sb.document.body, 'modal-text').map(textOf)).join(' '); }
});

test('return from the player or a programme card: the same row, the same day and the same scroll window; a row that is gone leaves the cursor in place', function () {
  I.setLang('en');
  var feeds = { f: [] }, i;
  for (i = 0; i < 30; i++) feeds.f.push(prog('Arsenal Match ' + (i < 10 ? '0' : '') + i, 0.1 + i * 0.12, 0.2 + i * 0.12));
  var h = mk({ feeds: feeds, channels: [{ id: 'a1', feed: 'f', sports: true }] }); h.enter();
  assert.ok(h.rows().length > 30);
  function at12() { return h.rows().indexOf(h.rows().filter(function (r) { return r.label === 'Arsenal Match 12'; })[0]); }
  h.goTo('Arsenal Match 12');
  function windowOf() { return find(h.scr.el, 'vrow').map(function (e) { return e.attrs['data-i']; }).join(','); }
  var before = windowOf(), idx = at12();
  h.key('OK'); h.pick('Close'); // a programme opened and closed
  assert.ok(h.focused().indexOf('Arsenal Match 12') >= 0); assert.strictEqual(windowOf(), before, 'nothing scrolled');
  // Leave (the player takes over), a little time passes, come back with isBack = true: same row, same window.
  h.scr.leave('player'); h.clock.now += 3 * 60000; h.enter(true);
  assert.ok(h.focused().indexOf('Arsenal Match 12') >= 0, 'the focus returns to the same programme'); assert.strictEqual(at12(), idx); assert.strictEqual(windowOf(), before, 'and the same rows are on screen');
  // The day too: tomorrow stays tomorrow after a round trip.
  h.goTo('Day'); h.key('OK'); assert.strictEqual(h.rows()[0].value, 'Tomorrow'); h.scr.leave('player'); h.enter(true);
  assert.strictEqual(h.rows()[0].value, 'Tomorrow'); assert.ok(/Day/.test(h.focused()));
  // A fresh visit (not Back) starts on today with the cursor on top.
  h.scr.leave('home'); h.enter(false); assert.strictEqual(h.rows()[0].value, 'Today'); assert.ok(/Day/.test(h.focused()));
  // The programme the cursor was on has ended while away: the cursor stays at that place (or the end), never off the list.
  h.goTo('Arsenal Match 02'); var was = h.scr.rows().length; h.scr.leave('player'); h.clock.now += 6 * H; h.enter(true);
  assert.ok(h.rows().length > 0 && h.rows().length < was); assert.ok(h.focused().length > 0);
});

test('a big guide is read in slices: a "looking" row first, the result after, a newer build is never overwritten, leaving cancels', function () {
  I.setLang('en');
  var feeds = {}, chans = [], i;
  for (i = 0; i < 400; i++) { feeds['f' + i] = [prog(i % 9 === 0 ? 'Arsenal ' + i : 'Other ' + i, 1, 2)]; chans.push({ id: 'c' + i, feed: 'f' + i, num: i + 1, sports: true }); }
  var h = mk({ feeds: feeds, channels: chans }); h.clock.tick = 5; // every clock read costs 5 ms: the 8 ms budget runs out after two reads
  var rows = h.enter();
  assert.deepStrictEqual(rows.map(function (r) { return r.id; }), ['day', 'manage', 'busy'], 'the day and the names are there at once');
  assert.ok(/Looking through the guide/.test(rows[2].label));
  var guard = 0; while (h.timers.length && guard++ < 400) h.timers.shift()();
  assert.ok(h.rows().filter(function (r) { return r.row; }).length === 45, 'the finished build replaces the busy row: ' + h.rows().length);
  assert.ok(h.rows().every(function (r) { return r.id !== 'busy'; }));
  // Leaving while a build runs: it never lands.
  h.clock.tick = 5; h.enter(true); h.scr.leave('home'); var before = h.rows().length; guard = 0; while (h.timers.length && guard++ < 400) h.timers.shift()();
  assert.strictEqual(h.rows().length, before, 'a cancelled build changes nothing');
  // Two quick changes: only the last answer counts.
  h.clock.tick = 5; h.enter(true); h.key('OK'); h.key('OK'); guard = 0; while (h.timers.length && guard++ < 800) h.timers.shift()();
  assert.strictEqual(h.rows()[0].value, 'Today'); assert.ok(h.rows().every(function (r) { return r.id !== 'busy'; }));
});

test('the guide end shown is the end of the channels this profile can play, not the whole guide (and the screen never asks the guide for its global end)', function () {
  I.setLang('en');
  var feeds = { fa: [prog('Arsenal v Chelsea', 1, 2)], fb: [prog('Arsenal v Spurs', 1, 2)] };
  var h = mk({ feeds: feeds, guideEnd: NOW + 2 * H, channels: [{ id: 'a1', feed: 'fa', sports: true }, { id: 'h1', feed: 'fb', hidden: true }] });
  h.app.guide.programmes.fb.push({ title: 'Far away', start: NOW + 50 * H, stop: NOW + 51 * H, category: '', desc: '' }); // only a hidden channel has data for days
  var txt = h.enter().map(function (r) { return r.label; }).join('\n');
  assert.ok(/Guide data ends \u202A22:00\u202C\. Later programmes are not in the guide yet\./.test(txt), txt);
  var both = mk({ feeds: feeds, guideEnd: NOW + 2 * H, channels: [{ id: 'a1', feed: 'fa', sports: true }, { id: 'b1', feed: 'fb', sports: true }] });
  both.app.guide.programmes.fb.push({ title: 'Far away', start: NOW + 50 * H, stop: NOW + 51 * H, category: '', desc: '' });
  assert.ok(!/Guide data ends/.test(both.enter().map(function (r) { return r.label; }).join('\n')), 'a playable channel with data for days: not partial');
});

test('Arabic: every string is Arabic, the screen is the same in structure, counted nouns agree with the number, no raw key shows', function () {
  I.setLang('ar');
  try {
    var h = mk({ names: ['Arsenal', 'Al Ahly', 'الزمالك'], feeds: { fa: [prog('Arsenal v Chelsea', 1, 2), prog('الأهلي والزمالك', 3, 4, { category: 'كرة القدم' }), prog('Al Ahly v Spurs', 3.2, 3.5)] }, channels: [{ id: 'a1', feed: 'fa', sports: true, title: 'قناة 1' }] });
    var rows = h.enter(), txt = h.text().join('\n');
    assert.ok(!/spg\.|sports\.|remind\./.test(txt), 'no raw key: ' + txt);
    assert.strictEqual(rows[0].label, 'اليوم'); assert.strictEqual(rows[0].value, 'اليوم'); assert.strictEqual(rows[1].label, 'الأسماء التي أتابعها'); assert.strictEqual(rows[1].value, '3 أسماء');
    assert.ok(/مطابقة تامة/.test(txt) && /غير متأكد/.test(txt) && /اسم شائع وقد يكون نادي آخر/.test(txt), txt);
    assert.ok(/الزمالك/.test(rows.filter(function (r) { return r.row && /والزمالك/.test(r.label); })[0].note), 'matched by the folded Arabic name');
    assert.strictEqual(I.plural('spg.count', 1), 'اسم واحد'); assert.strictEqual(I.plural('spg.count', 2), 'اسمان'); assert.strictEqual(I.plural('spg.count', 11), '11 اسمًا');
    assert.strictEqual(I.plural('spg.chMore', 2), 'وقناتان أخريان');
    h.goTo('Al Ahly v Spurs'); h.key('OK');
    assert.deepStrictEqual(h.menu().slice(0, 2), ['نعم، هذا هو', 'لا، أخفِه']); assert.strictEqual(h.menu().length, 3);
    var h2 = mk({ names: [], channels: [] }); assert.ok(/أضف الفرق أو الدوريات أو البرامج التي تتابعها/.test(h2.enter().map(function (r) { return r.label; }).join('\n')));
    var h3 = mk({ guideEnd: NOW - 2 * H }); assert.ok(/تنتهي بيانات الدليل عند \u202A18:00\u202C/.test(h3.enter().map(function (r) { return r.label; }).join('\n')));
  } finally { I.setLang('en'); }
});

test('hostile text: titles, channel names and the viewer\'s names are shown as text, never markup; odd feeds do not break the screen', function () {
  I.setLang('en');
  var evil = '<img src=x onerror=alert(1)>&amp;';
  var h = mk({ names: ['Dune'], channels: [{ id: 'a1', feed: 'f', sports: true, title: evil + ' Channel' }, { id: 'a2', feed: '__proto__', title: 'Proto' }, { id: 'a3', feed: 'constructor', title: 'Ctor' }],
    feeds: { f: [prog('Dune ' + evil, 1, 2, { desc: evil, category: 'Film' }), prog('Dune', NaN, 3), null, { title: 'Dune', start: 'x' }, prog('Dune ' + new Array(3000).join('x'), 4, 5)] } });
  var rows = h.enter(); assert.ok(rows.length >= 4);
  var r = rows.filter(function (x) { return x.row; })[0];
  assert.strictEqual(r.label, 'Dune ' + evil.slice(0, 115), 'a long title is cut for display and kept as text');
  assert.ok(find(h.scr.el, 'set-label').some(function (e) { return textOf(e).indexOf('<img src=x') >= 0; }), 'the markup is on screen as text');
  h.goTo('Dune <img'); h.key('OK');
  var text = find(h.sb.document.body, 'modal-text').map(textOf).join(' '); assert.ok(text.indexOf('<img src=x') >= 0);
  assert.strictEqual(find(h.sb.document.body, 'modal-text').concat(find(h.scr.el, 'set-note')).some(function (e) { return e.children.some(function (c) { return c.tagName === 'img'; }); }), false);
  var added = h.lib.sgAdd(evil + '<b>'); assert.strictEqual(added.ok, true); assert.ok(h.lib.sgData().e[1].n.length <= SG.NAME_MAX);
});

test('the Sports door and the Settings row use the screen name the app registers; the lazy loader knows it', function () {
  var app = read('js/app.js'), br = read('js/ui/screens-browse.js');
  assert.ok(/sportsguide: \['js\/ui\/screen-sportsguide\.js'\]/.test(app));
  assert.ok(/function myTeamsRow\(app\)/.test(br) && /id: 'sp-mine'/.test(br));
  // The chip row shows the count of names, or how to start.
  I.setLang('en'); assert.strictEqual(I.t('spg.chipEmpty'), 'Add the names you follow');
  // Every string the screen uses exists in both languages.
  var keys = {}, src = read('js/ui/screen-sportsguide.js').replace(/\/\*[\s\S]*?\*\//g, ''), m, re = /'((?:spg|help\.back\.sportsguide)[a-zA-Z0-9_.]*)'/g;
  while ((m = re.exec(src))) if (!/\.$/.test(m[1])) keys[m[1]] = 1;
  ['spg.c.exact', 'spg.c.alias', 'spg.c.confirmed', 'spg.c.unknown', 'spg.w.ambiguous', 'spg.w.short', 'spg.w.generic', 'spg.w.desc', 'spg.w.sport', 'spg.w.nosport', 'spg.w.country', 'spg.sec.now', 'spg.sec.next', 'spg.sec.later', 'spg.sec.tomorrow', 'spg.sec.maybe'].forEach(function (k) { keys[k] = 1; });
  Object.keys(keys).forEach(function (k) { assert.ok(I.strings.en.hasOwnProperty(k), 'en ' + k); assert.ok(I.strings.ar.hasOwnProperty(k), 'ar ' + k); });
});
