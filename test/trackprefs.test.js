// Lane H1: per-series and per-channel remembered audio / subtitle / aspect (js/core/trackprefs.js, Library, the player menus).
var assert = require('assert'), test = require('node:test'), fs = require('fs'), path = require('path'), vm = require('vm');
var TP = require('../js/core/trackprefs.js'), S = require('../js/storage.js'), L = require('../js/core/library.js'), I = require('../js/ui/i18n.js');

var EP = { id: 'a:e:11', kind: 'episode', seriesId: 'a:s:7', title: 'Some Show S1E1' };
var EP2 = { id: 'a:e:12', kind: 'episode', seriesId: 'a:s:7' };
var OTHER_EP = { id: 'a:e:99', kind: 'episode', seriesId: 'a:s:8' };
var CH = { id: 'a:l:5', kind: 'live', title: 'News' };
var MOVIE = { id: 'a:m:1', kind: 'movie' };
function aud(index, lang, extra) { var o = { index: index, lang: lang, label: lang }; for (var k in (extra || {})) o[k] = extra[k]; return o; }

test('language codes: ar / ara / ar-EG / AR_eg are one language; unknown and empty are not usable', function () {
  assert.strictEqual(TP.lang('ar'), 'ar');
  assert.strictEqual(TP.lang('ara'), 'ar');
  assert.strictEqual(TP.lang('ar-EG'), 'ar');
  assert.strictEqual(TP.lang('AR_eg'), 'ar');
  assert.strictEqual(TP.lang('fre'), 'fr'); assert.strictEqual(TP.lang('fra'), 'fr');
  assert.strictEqual(TP.lang('zh-Hans'), 'zh');
  ['', 'und', 'unk', 'mul', 'x', 'english!', null, undefined, 5, {}, '--'].forEach(function (x) { assert.strictEqual(TP.lang(x), '', String(x)); });
});

test('a track is described by language, role and codec, never by its number', function () {
  var d = TP.describe(aud(7, 'ara', { kind: 'main', codec: 'AC3' }));
  assert.deepStrictEqual(d, { l: 'ar', k: '', c: 'ac3' });
  assert.ok(!('index' in d) && !/7/.test(JSON.stringify(d)));
  assert.strictEqual(TP.describe(aud(0, '')), null, 'no language: nothing stable to remember');
  assert.strictEqual(TP.describe(aud(0, 'und')), null);
  assert.strictEqual(TP.describe(null), null);
  assert.strictEqual(TP.describe(aud(0, 'en', { kind: 'main-desc' })).k, 'desc');
  assert.strictEqual(TP.describe(aud(0, 'en', { kind: 'commentary' })).k, 'comm');
  assert.strictEqual(TP.describe(aud(0, 'en', { kind: 'captions' })).k, 'cc');
  assert.strictEqual(TP.describe(aud(0, 'en', { kind: 'alternative' })).k, '');
  assert.strictEqual(TP.describe(aud(0, 'en', { codec: 'a/b c<script>' })).c, 'abcscript'.slice(0, 12));
});

test('matching follows the description when the track numbers change from one episode to the next', function () {
  var st = TP.empty(), key = TP.scope(EP);
  var ep1 = [aud(0, 'en'), aud(1, 'ar'), aud(2, 'fr')];
  assert.ok(TP.set(st, key, 'audio', TP.describe(ep1[1]), 1000));
  var ep2 = [aud(0, 'fr'), aud(1, 'en'), aud(2, 'ara')]; // same languages, different order and spelling
  var r = TP.resolve(TP.get(st, key), ep2, [], {});
  assert.strictEqual(r.audio.index, 2, 'found by language, not by the old index 1');
  assert.strictEqual(r.sub, null); assert.strictEqual(r.aspect, null);
  assert.ok(!/index/.test(JSON.stringify(st)), 'no index is stored');
});

test('unavailable track: no fabricated choice, profile defaults stand', function () {
  var st = TP.empty(), key = TP.scope(EP);
  TP.set(st, key, 'audio', { l: 'ar', k: '', c: '' }, 1);
  TP.set(st, key, 'sub', { l: 'ar', k: '', c: '' }, 2);
  var r = TP.resolve(TP.get(st, key), [aud(0, 'en'), aud(1, 'fr')], [aud(5, 'en')], {});
  assert.strictEqual(r.audio, null); assert.strictEqual(r.sub, null);
  assert.strictEqual(TP.match([], { l: 'ar', k: '', c: '' }), null);
  assert.strictEqual(TP.match([aud(0, '')], { l: 'ar', k: '', c: '' }), null, 'a track without a language never matches');
  assert.strictEqual(TP.match([aud(0, 'ar')], null), null);
  assert.strictEqual(TP.resolve(null, [aud(0, 'ar')], [], {}).audio, null);
});

test('role: audio description and commentary never replace a normal track, nor the reverse; codec and exact role break ties', function () {
  var normal = { l: 'en', k: '', c: '' }, desc = { l: 'en', k: 'desc', c: '' }, comm = { l: 'en', k: 'comm', c: '' };
  var onlyDesc = [aud(0, 'en', { kind: 'main-desc' })];
  assert.strictEqual(TP.match(onlyDesc, normal), null, 'a description track is not "English"');
  assert.strictEqual(TP.match([aud(0, 'en', { kind: 'main' })], desc), null);
  assert.strictEqual(TP.match([aud(0, 'en', { kind: 'commentary' }), aud(1, 'en', { kind: 'main-desc' })], comm).index, 0);
  assert.strictEqual(TP.match([aud(0, 'en', { kind: 'main-desc' }), aud(1, 'en', { kind: 'main' })], normal).index, 1);
  var codecs = [aud(0, 'en', { codec: 'aac' }), aud(1, 'en', { codec: 'ac3' })];
  assert.strictEqual(TP.match(codecs, { l: 'en', k: '', c: 'ac3' }).index, 1, 'same codec preferred');
  assert.strictEqual(TP.match(codecs, { l: 'en', k: '', c: 'dts' }).index, 0, 'unknown codec still matches by language, first in the list');
  assert.strictEqual(TP.match(codecs, { l: 'en', k: '', c: '' }).index, 0);
  // captions: a plain subtitle track of the same language stands in for a remembered caption track, exact role preferred
  var subs = [aud(0, 'en', { kind: 'subtitles' }), aud(1, 'en', { kind: 'captions' })];
  assert.strictEqual(TP.match(subs, { l: 'en', k: 'cc', c: '' }).index, 1);
  assert.strictEqual(TP.match(subs, { l: 'en', k: '', c: '' }).index, 0);
  assert.strictEqual(TP.match([subs[1]], { l: 'en', k: '', c: '' }).index, 1, 'the only English track stands in');
});

test('manual choice in the current play wins over the remembered one', function () {
  var st = TP.empty(), key = TP.scope(EP);
  TP.set(st, key, 'audio', { l: 'ar', k: '', c: '' }, 1); TP.set(st, key, 'sub', 'off', 2); TP.set(st, key, 'aspect', 'cover', 3);
  var tracks = [aud(0, 'en'), aud(1, 'ar')], entry = TP.get(st, key);
  assert.strictEqual(TP.resolve(entry, tracks, [], {}).audio.index, 1);
  assert.strictEqual(TP.resolve(entry, tracks, [], { audio: true }).audio, null, 'audio picked by hand: left alone');
  assert.strictEqual(TP.resolve(entry, tracks, [], { sub: true }).sub, null);
  assert.strictEqual(TP.resolve(entry, tracks, [], {}).sub, 'off', 'off needs no track');
  assert.strictEqual(TP.resolve(entry, tracks, [], {}).aspect, 'cover');
});

test('scopes: only an episode (by series) or a live channel; ids are hashed, no title, no URL', function () {
  assert.strictEqual(TP.scope(EP), TP.scope(EP2), 'every episode of a series shares one scope');
  assert.notStrictEqual(TP.scope(EP), TP.scope(OTHER_EP));
  assert.ok(/^s[0-9a-f]{8}$/.test(TP.scope(EP)) && /^c[0-9a-f]{8}$/.test(TP.scope(CH)));
  assert.strictEqual(TP.scope(MOVIE), ''); assert.strictEqual(TP.scope({ kind: 'episode' }), '');
  assert.strictEqual(TP.scope({ kind: 'live' }), ''); assert.strictEqual(TP.scope(null), '');
  assert.strictEqual(TP.scope({ kind: 'live', id: 'a:l:5', liveOf: CH, url: 'http://u:p@h/1.ts' }), TP.scope(CH), 'channel only by id');
  var st = TP.empty();
  TP.set(st, TP.scope({ kind: 'live', id: 'http://user:secret@host.example/1.ts', title: 'Secret Title' }), 'aspect', 'fill', 1);
  assert.ok(!/secret|host\.example|http|Title/.test(JSON.stringify(st)));
});

test('set validates; reset removes the entry; later writes keep other fields', function () {
  var st = TP.empty(), key = TP.scope(CH);
  assert.strictEqual(TP.set(st, key, 'aspect', 'stretch', 1), false);
  assert.strictEqual(TP.set(st, key, 'audio', { l: 'ar' }, 1), true);
  assert.strictEqual(TP.set(st, key, 'audio', { l: 'ARABIC' }, 1), false);
  assert.strictEqual(TP.set(st, key, 'audio', 'off', 1), false, 'off is for subtitles only');
  assert.strictEqual(TP.set(st, key, 'sub', 'off', 2), true);
  assert.strictEqual(TP.set(st, key, 'nope', 'x', 2), false);
  assert.strictEqual(TP.set(st, 'nokey', 'aspect', 'fill', 2), false);
  assert.strictEqual(TP.set(st, '__proto__', 'aspect', 'fill', 2), false);
  assert.strictEqual(TP.set(st, key, 'aspect', 'fill', 3), true);
  assert.deepStrictEqual(TP.get(st, key), { t: 3, a: { l: 'ar', k: '', c: '' }, s: 'off', p: 'fill' });
  assert.strictEqual(TP.reset(st, key), true); assert.strictEqual(TP.get(st, key), null);
  assert.strictEqual(TP.reset(st, key), false);
});

test('bounded: at most 200 entries, the least recently written leave first', function () {
  var st = TP.empty(), i, first = TP.scope({ kind: 'live', id: 'ch0' });
  for (i = 0; i < 260; i++) TP.set(st, TP.scope({ kind: 'live', id: 'ch' + i }), 'aspect', 'cover', 1000 + i);
  assert.strictEqual(Object.keys(st.e).length, TP.MAX);
  assert.strictEqual(TP.MAX, 200);
  assert.strictEqual(TP.get(st, first), null, 'oldest gone');
  assert.ok(TP.get(st, TP.scope({ kind: 'live', id: 'ch259' })), 'newest kept');
  // writing an old scope again makes it fresh
  var k60 = TP.scope({ kind: 'live', id: 'ch60' });
  assert.ok(TP.get(st, k60));
  TP.set(st, k60, 'aspect', 'fill', 99999);
  for (i = 260; i < 460; i++) TP.set(st, TP.scope({ kind: 'live', id: 'ch' + i }), 'aspect', 'cover', 2000 + i);
  assert.strictEqual(Object.keys(st.e).length, 200);
  assert.ok(TP.get(st, k60), 'recently written entry survived 199 newer-than-the-others writes');
  // clean() enforces the bound on oversized saved data too
  var big = { v: 1, e: {} };
  for (i = 0; i < 500; i++) big.e['c' + TP.hash('x' + i)] = { t: i + 1, p: 'cover' };
  assert.ok(Object.keys(TP.clean(big).e).length <= 200);
});

test('corrupt saved data is cleaned, never thrown on', function () {
  [null, undefined, 5, 'x', [], { v: 1 }, { e: 5 }, { e: [] }, { e: null }].forEach(function (d) {
    assert.deepStrictEqual(TP.clean(d), { v: 1, e: {} });
  });
  var key = TP.scope(EP);
  var good = {}; good[key] = { t: 5, a: { l: 'ar', k: 'weird', c: 'AC-3!' }, s: 'off', p: 'cover' };
  var d = TP.clean({ v: 1, e: Object.assign({
    'zz': { p: 'cover' }, 'cdeadbeef': 'str', 'c00000000': { t: 'x', a: 'str', s: 5, p: 'stretch' }, 'c11111111': { a: { l: 'toolonglang' } },
    'c22222222': { a: { l: 'ar' } }, 's33333333': null, 'cABCDEF12': { p: 'fill' }
  }, good) });
  assert.deepStrictEqual(Object.keys(d.e).sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; }), [key, 'c22222222'].sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; }));
  assert.deepStrictEqual(d.e[key], { t: 5, a: { l: 'ar', k: '', c: 'ac-3' }, s: 'off', p: 'cover' }, 'unknown role dropped to normal, codec sanitised');
  assert.strictEqual(d.e.c22222222.t, 0);
  assert.strictEqual(TP.get(null, key), null); assert.strictEqual(TP.get(d, 5), null);
});

test('__proto__ and other hostile keys cannot pollute or be stored', function () {
  var raw = JSON.parse('{"v":1,"e":{"__proto__":{"p":"cover","polluted":true},"constructor":{"p":"fill"},"c11111111":{"__proto__":{"polluted":true},"p":"cover"},"s22222222":{"a":{"l":"ar","__proto__":{"x":1}}}}}');
  var d = TP.clean(raw);
  assert.deepStrictEqual(Object.keys(d.e).sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; }), ['c11111111', 's22222222']);
  assert.strictEqual({}.polluted, undefined); assert.strictEqual(d.e.c11111111.polluted, undefined);
  assert.strictEqual(Object.getPrototypeOf(d.e.s22222222.a), Object.prototype);
  assert.strictEqual(d.e.s22222222.a.x, undefined);
  assert.strictEqual(TP.get(d, '__proto__'), null); assert.strictEqual(TP.get(d, 'constructor'), null); assert.strictEqual(TP.get(d, 'hasOwnProperty'), null);
  assert.strictEqual(TP.reset(d, '__proto__'), false);
  assert.strictEqual(TP.set(d, 'constructor', 'aspect', 'fill', 1), false);
  assert.strictEqual(TP.scope({ kind: 'live', id: '__proto__' }).length, 9, 'a hostile id is only hashed');
});

test('Library: per profile, saved and cleaned on load, PROFILE_KEYS, reset, private session writes nothing', function () {
  var store = S.makeStore(S.memoryLs()), a = new L.Library(store, 'a'), b = new L.Library(store, 'b');
  assert.ok(L.PROFILE_KEYS.indexOf('tprefs') >= 0, 'removed with its profile');
  assert.strictEqual(a.trackScope(EP), 'series'); assert.strictEqual(a.trackScope(CH), 'channel'); assert.strictEqual(a.trackScope(MOVIE), '');
  assert.strictEqual(a.canRememberTracks(MOVIE), false);
  assert.strictEqual(a.rememberTrack(MOVIE, 'aspect', 'fill'), false, 'films have no scope');
  assert.strictEqual(a.rememberTrack(EP, 'audio', { l: 'ar', k: '', c: '' }), true);
  assert.strictEqual(a.rememberTrack(EP, 'sub', 'off'), true);
  assert.strictEqual(a.rememberTrack(CH, 'aspect', 'cover'), true);
  assert.strictEqual(a.trackPrefs(EP2).a.l, 'ar', 'another episode of the same series');
  assert.strictEqual(a.trackPrefs(OTHER_EP), null);
  assert.strictEqual(b.trackPrefs(EP), null, 'profiles are isolated');
  // written at once, read back by a new Library, no id text, no number
  var again = new L.Library(store, 'a');
  assert.strictEqual(again.trackPrefs(EP).s, 'off'); assert.strictEqual(again.trackPrefs(CH).p, 'cover');
  var raw = JSON.stringify(store.get('p.a.tprefs', null));
  assert.ok(!/a:e:|a:s:|a:l:|http|index/.test(raw), raw);
  // private session: nothing written, nothing removed; reading what is saved still works
  a.setPrivate(true);
  assert.strictEqual(a.canRememberTracks(EP), false);
  assert.strictEqual(a.rememberTrack(EP, 'aspect', 'fill'), false);
  assert.strictEqual(a.rememberTrack(OTHER_EP, 'aspect', 'fill'), false);
  assert.strictEqual(a.resetTrackPrefs(EP), false);
  assert.strictEqual(a.trackPrefs(EP).s, 'off');
  assert.strictEqual(JSON.stringify(store.get('p.a.tprefs', null)), raw, 'storage untouched');
  a.setPrivate(false);
  assert.strictEqual(a.resetTrackPrefs(EP), true);
  assert.strictEqual(a.trackPrefs(EP2), null);
  assert.strictEqual(new L.Library(store, 'a').trackPrefs(EP), null, 'reset is saved');
  assert.strictEqual(a.resetTrackPrefs(EP), false);
  assert.ok(a.trackPrefs(CH), 'the channel entry is untouched');
  // corrupt stored value
  store.set('p.c.tprefs', { v: 1, e: { __proto__x: 1, c12345678: { p: 'nope' } } });
  assert.deepStrictEqual(new L.Library(store, 'c').data.tprefs, { v: 1, e: {} });
  store.set('p.d.tprefs', 'garbage');
  assert.deepStrictEqual(new L.Library(store, 'd').data.tprefs, { v: 1, e: {} });
  // removing a profile removes the key
  L.profiles.put(store, { id: 'a', name: 'A' }); L.profiles.put(store, { id: 'gone', name: 'G' });
  var g = new L.Library(store, 'gone'); g.rememberTrack(CH, 'aspect', 'fill');
  assert.ok(store.get('p.gone.tprefs', null));
  assert.strictEqual(L.profiles.remove(store, 'gone'), true);
  assert.strictEqual(store.get('p.gone.tprefs', null), null);
});

test('wiring: index.html loads the module before the library, the player uses only the pure API', function () {
  var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  var i = html.indexOf('js/core/trackprefs.js'), j = html.indexOf('js/core/library.js');
  assert.ok(i > 0 && i < j);
  var src = fs.readFileSync(path.join(__dirname, '..', 'js/ui/screen-player.js'), 'utf8');
  assert.ok(/app\.lib\.canRememberTracks\(item\)/.test(src), 'rows are only offered where remembering is allowed');
});

test('English and Arabic strings exist and differ', function () {
  ['player.remember.series', 'player.remember.channel', 'player.remembered.series', 'player.remembered.channel', 'player.rememberReset', 'player.rememberReset.done'].forEach(function (k) {
    assert.ok(I.strings.en[k] && I.strings.ar[k], k);
    assert.notStrictEqual(I.strings.en[k], I.strings.ar[k]);
  });
});

/* ---------- the real player screen, driven through its menus with a stubbed engine and dialogs ---------- */
function anyProxy() {
  var f = function () { return anyProxy(); };
  return new Proxy(f, { get: function (t, k) { if (k === Symbol.toPrimitive) return function () { return ''; }; if (k === 'then') return undefined; return anyProxy(); }, set: function () { return true; }, apply: function () { return anyProxy(); }, construct: function () { return anyProxy(); } });
}
function harness(opts) {
  opts = opts || {};
  var handlers = {}, calls = [], toasts = [], menus = [], instances = [];
  var tracks = { audio: opts.audio || [], text: opts.text || [] };
  var E = {
    state: 'playing', item: null, urls: [], subDelay: 0,
    on: function (n, fn) { (handlers[n] = handlers[n] || []).push(fn); },
    emit: function (n) { (handlers[n] || []).forEach(function (fn) { fn(); }); },
    audioTracks: function () { return tracks.audio; }, textTracks: function () { return tracks.text; },
    selectAudio: function (i) { calls.push(['audio', i]); tracks.audio.forEach(function (x) { x.active = x.index === i; }); return true; },
    selectText: function (i) { calls.push(['text', i]); tracks.text.forEach(function (x) { x.active = x.index === i; }); return true; },
    setAspect: function (m) { calls.push(['aspect', m]); },
    applyLanguagePrefs: function (a, s) { calls.push(['defaults', a, s]); if (opts.onDefaults) opts.onDefaults(tracks, a, s); },
    play: function (it) { E.item = it; }, setRect: function () {}, seekable: function () { return false; }, qualityInfo: function () { return null; },
    canSubtitleDelay: function () { return false; }, stop: function () {}, switchSource: function () { return true; }, resume: function () {}, pause: function () {}
  };
  E = new Proxy(E, { get: function (t, k) { return k in t ? t[k] : function () { return ''; }; }, set: function (t, k, v) { t[k] = v; return true; } });
  var UIm = anyProxy(), uiObj = {
    menu: function (o) { menus.push(o); },
    Buttons: function () { instances.push(this); this.list = []; this.i = 0; this.focused = false; this.set = function (l) { this.list = l; }; this.setFocused = function (f) { this.focused = f; }; this.key = function () {}; this.click = function () {}; },
    hdir: function () { return 1; }
  };
  var lib = new L.Library(opts.store || S.makeStore(S.memoryLs()), 'p');
  var app = { engine: E, lib: lib, top: function () { return { name: 'player' }; }, toast: function (m) { toasts.push(m); },
    isPrivate: function () { return lib.privateSession; }, guide: { nowNext: function () { return {}; } }, catalog: { get: function () { return null; } },
    liveSources: function () { return null; }, movieLadder: function () { return null; }, qualityOpts: function () { return {}; },
    canTimeshift: function () { return false; }, canCatchup: function () { return false; }, upkeep: function () {}, back: function () {},
    isBlocked: function () { return false; }, homeBgWanted: function () { return false; }, liveContext: [], sleepAt: 0, applySubStyle: function () {} };
  // Anything the screen reads that this test does not care about (title text, artwork, guide) answers with nothing.
  app = new Proxy(app, { get: function (t, k) { return k in t ? t[k] : function () { return ''; }; }, set: function (t, k, v) { t[k] = v; return true; } });
  var timers = [];
  var ITV = { dom: anyProxy(), ui: new Proxy(uiObj, { get: function (t, k) { return k in t ? t[k] : UIm[k]; } }), util: require('../js/core/util.js'), i18n: I, screens: {},
    playctl: require('../js/core/playctl.js'), cinema: require('../js/core/cinema.js'), titles: require('../js/core/titles.js'), subs: require('../js/player/subs.js'),
    trackprefs: TP, keyhelp: anyProxy(), imgqueue: { FOCUSED: 0 }, chGroups: anyProxy(), numberEntry: Object.assign(function () {}, { key: function () { return false; } }), channelNumberDialog: function () {} };
  var sandbox = { ITV: ITV, document: anyProxy(), console: console, Date: Date, Math: Math, JSON: JSON, String: String, Object: Object, Array: Array,
    setTimeout: function (fn) { timers.push(fn); return timers.length; }, clearTimeout: function () {}, setInterval: function () { return 0; }, clearInterval: function () {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/ui/screen-player.js'), 'utf8'), sandbox);
  var scr = sandbox.ITV.screens.player(app);
  var h = {
    E: E, lib: lib, app: app, toasts: toasts, menus: menus, calls: calls, tracks: tracks,
    flush: function () { while (timers.length) timers.shift()(); },
    play: function (item) { h.item = item; calls.length = 0; toasts.length = 0; scr.enter({ item: item }); h.flush(); },
    last: function () { return menus[menus.length - 1]; },
    // Opens the controls row the way the remote does and runs the control with this label.
    openMenu: function (label) {
      scr.key(h.item.kind === 'live' ? 'OK' : 'UP');
      var row = instances[0].list.filter(function (x) { return x.label === label; })[0];
      assert.ok(row, 'no control ' + label + ' in ' + JSON.stringify(instances[0].list.map(function (x) { return x.label; })));
      row.action();
      return h.last();
    },
    pickRow: function (menu, value) {
      var it = menu.items.filter(function (x) { return x.value === value; })[0];
      assert.ok(it, 'no row ' + value + ' in ' + JSON.stringify(menu.items.map(function (x) { return x.value; })));
      menu.onPick(it); h.flush();
    },
    rows: function (menu) { var out = []; for (var i = 0; i < menu.items.length; i++) out.push(menu.items[i].value); return out; },
    emitTracks: function () { E.emit('tracks'); }
  };
  I.setLang('en');
  return h;
}

function twoTrackStream() {
  return { audio: [aud(0, 'en', { active: true }), aud(1, 'ar'), aud(2, 'fr')], text: [aud(7, 'en', { kind: 'subtitles' }), aud(8, 'ar', { kind: 'subtitles' })] };
}

test('screen: remember audio for the series; the next episode applies it by language even when the numbers differ', function () {
  var h = harness(twoTrackStream());
  h.play(EP);
  var m = h.openMenu(I.t('player.audio'));
  assert.deepStrictEqual(h.rows(m), [0, 1, 2, 'remember'], 'one remember row, nothing to reset yet');
  assert.strictEqual(m.items[3].label, I.t('player.remember.series'));
  // the viewer picks Arabic by hand, then remembers it
  h.pickRow(m, 1);
  assert.deepStrictEqual(h.calls.filter(function (c) { return c[0] === 'audio'; }), [['audio', 1]]);
  assert.strictEqual(h.lib.trackPrefs(EP), null, 'picking a track alone remembers nothing');
  m = h.openMenu(I.t('player.audio'));
  h.toasts.length = 0;
  h.pickRow(m, 'remember');
  assert.deepStrictEqual(h.toasts, [I.t('player.remembered.series')], 'exactly one toast');
  assert.deepStrictEqual(h.lib.trackPrefs(EP), { t: h.lib.trackPrefs(EP).t, a: { l: 'ar', k: '', c: '' }, s: null, p: null });
  assert.ok(!JSON.stringify(h.lib.data.tprefs).match(/index|"1"/));
  // next episode: a different order and spelling; the remembered language is found, the number 1 is not reused
  h.tracks.audio = [aud(0, 'fra'), aud(1, 'eng', { active: true }), aud(2, 'ara')];
  h.play(EP2); h.emitTracks();
  assert.deepStrictEqual(h.calls.filter(function (c) { return c[0] === 'audio'; }), [['audio', 2]]);
  var order = h.calls.map(function (c) { return c[0]; });
  assert.ok(order.indexOf('defaults') >= 0 && order.indexOf('defaults') < order.indexOf('audio'), 'profile defaults run first, the remembered choice after');
  // another series is not touched
  h.tracks.audio = [aud(0, 'en', { active: true }), aud(1, 'ar')];
  h.play(OTHER_EP); h.emitTracks();
  assert.deepStrictEqual(h.calls.filter(function (c) { return c[0] === 'audio'; }), []);
  // a film has no remember rows at all
  h.play(MOVIE);
  m = h.openMenu(I.t('player.audio'));
  assert.deepStrictEqual(h.rows(m), [0, 1]);
});

test('screen: a remembered track the stream does not have falls back to the profile defaults', function () {
  var h = harness({ audio: [aud(0, 'en', { active: true }), aud(1, 'fr')], text: [aud(7, 'en', { kind: 'subtitles' })] });
  h.lib.rememberTrack(EP, 'audio', { l: 'ar', k: '', c: '' }); h.lib.rememberTrack(EP, 'sub', { l: 'ar', k: '', c: '' });
  h.play(EP); h.emitTracks(); h.emitTracks();
  assert.deepStrictEqual(h.calls.map(function (c) { return c[0]; }), ['aspect', 'defaults'], 'only the aspect start and the profile defaults ran');
  assert.ok(!h.calls.some(function (c) { return c[0] === 'audio' || c[0] === 'text'; }), 'no track was selected');
  assert.deepStrictEqual(h.toasts, [], 'no toast either');
});

test('screen: a manual choice in the current play wins, even when the track shows up late', function () {
  var h = harness({ audio: [], text: [] });
  h.lib.rememberTrack(CH, 'audio', { l: 'ar', k: '', c: '' });
  h.play(CH); h.emitTracks(); // nothing yet: nothing applied
  assert.ok(!h.calls.some(function (c) { return c[0] === 'audio'; }));
  h.tracks.audio = [aud(0, 'en', { active: true }), aud(1, 'fr')];
  var m = h.openMenu(I.t('player.audio'));
  h.pickRow(m, 1); // the viewer chose French by hand
  h.tracks.audio.push(aud(2, 'ar')); // the remembered language appears afterwards
  h.emitTracks();
  assert.deepStrictEqual(h.calls.filter(function (c) { return c[0] === 'audio'; }), [['audio', 1]], 'the remembered track did not take over');
  // without the manual choice a late track is picked up once, and only once
  var h2 = harness({ audio: [aud(0, 'en', { active: true })], text: [] });
  h2.lib.rememberTrack(CH, 'audio', { l: 'ar', k: '', c: '' });
  h2.play(CH); h2.emitTracks();
  assert.ok(!h2.calls.some(function (c) { return c[0] === 'audio'; }));
  h2.tracks.audio.push(aud(3, 'ara')); h2.emitTracks(); h2.emitTracks();
  assert.deepStrictEqual(h2.calls.filter(function (c) { return c[0] === 'audio'; }), [['audio', 3]]);
});

test('screen: subtitles: remember Off or a language; picking a subtitle by hand wins over the remembered one', function () {
  var h = harness(twoTrackStream());
  h.play(CH);
  var m = h.openMenu(I.t('player.subtitles'));
  assert.deepStrictEqual(h.rows(m), [-1, 7, 8, 'remember'], 'nothing is showing: Off is the current choice and can be remembered');
  h.toasts.length = 0; h.pickRow(m, 'remember');
  assert.strictEqual(h.lib.trackPrefs(CH).s, 'off'); assert.deepStrictEqual(h.toasts, [I.t('player.remembered.channel')]);
  // next play of the channel: Off is applied without any track
  h.tracks.text.forEach(function (x) { x.active = true; });
  h.play(CH); h.emitTracks();
  assert.deepStrictEqual(h.calls.filter(function (c) { return c[0] === 'text'; }), [['text', -1]]);
  // remember a language instead
  h.tracks.text.forEach(function (x) { x.active = x.index === 8; });
  m = h.openMenu(I.t('player.subtitles')); h.pickRow(m, 'remember');
  assert.deepStrictEqual(h.lib.trackPrefs(CH).s, { l: 'ar', k: '', c: '' });
  // manual pick before the tracks event: the viewer's Off wins
  h.tracks.text = [aud(4, 'ar', { kind: 'subtitles' })];
  h.play(CH);
  m = h.openMenu(I.t('player.subtitles')); h.pickRow(m, -1);
  h.emitTracks();
  assert.deepStrictEqual(h.calls.filter(function (c) { return c[0] === 'text'; }), [['text', -1]]);
});

test('screen: aspect: remember per series, apply at start, back to the profile aspect for anything else', function () {
  var h = harness(twoTrackStream());
  h.play(EP);
  var m = h.openMenu(I.t('player.aspect'));
  assert.deepStrictEqual(h.rows(m), ['contain', 'cover', 'fill', 'remember']);
  h.pickRow(m, 'cover'); // by hand (this also stays the profile's aspect, as before)
  assert.strictEqual(h.lib.pref('aspect'), 'cover');
  h.lib.setPref('aspect', 'contain');
  m = h.openMenu(I.t('player.aspect')); h.pickRow(m, 'fill');
  m = h.openMenu(I.t('player.aspect'));
  h.toasts.length = 0; h.pickRow(m, 'remember');
  assert.strictEqual(h.lib.trackPrefs(EP).p, 'fill'); assert.deepStrictEqual(h.toasts, [I.t('player.remembered.series')]);
  h.lib.setPref('aspect', 'contain');
  h.play(EP2);
  assert.deepStrictEqual(h.calls.filter(function (c) { return c[0] === 'aspect'; }), [['aspect', 'fill']]);
  m = h.openMenu(I.t('player.aspect'));
  assert.ok(m.items.filter(function (x) { return x.value === 'fill'; })[0].active, 'the menu shows what is really on screen');
  h.play(MOVIE);
  assert.deepStrictEqual(h.calls.filter(function (c) { return c[0] === 'aspect'; }), [['aspect', 'contain']]);
});

test('screen: Reset to profile defaults: one toast, saved choice gone, profile defaults applied now', function () {
  var h = harness(twoTrackStream());
  h.lib.setPref('audioLang', 'fr');
  h.lib.rememberTrack(EP, 'audio', { l: 'ar', k: '', c: '' }); h.lib.rememberTrack(EP, 'aspect', 'cover');
  h.play(EP);
  assert.deepStrictEqual(h.calls[0], ['aspect', 'cover']);
  var m = h.openMenu(I.t('player.audio'));
  assert.deepStrictEqual(h.rows(m), [0, 1, 2, 'remember', 'forget']);
  assert.strictEqual(m.items[4].label, I.t('player.rememberReset'));
  h.calls.length = 0; h.toasts.length = 0;
  h.pickRow(m, 'forget');
  assert.deepStrictEqual(h.toasts, [I.t('player.rememberReset.done')], 'one toast, nothing after it');
  assert.strictEqual(h.lib.trackPrefs(EP), null);
  assert.deepStrictEqual(h.calls, [['aspect', 'contain'], ['defaults', 'fr', h.lib.pref('subLang')]]);
  // the next episode no longer applies it
  h.tracks.audio = [aud(0, 'en', { active: true }), aud(1, 'ar')];
  h.play(EP2); h.emitTracks();
  assert.ok(!h.calls.some(function (c) { return c[0] === 'audio'; }));
  m = h.openMenu(I.t('player.audio'));
  assert.deepStrictEqual(h.rows(m), [0, 1, 'remember'], 'no reset row once nothing is remembered');
});

test('screen: private session: nothing is offered and nothing written, saved choices still apply', function () {
  var store = S.makeStore(S.memoryLs());
  var h = harness({ store: store, audio: [aud(0, 'en', { active: true }), aud(1, 'ar')], text: [] });
  h.lib.rememberTrack(EP, 'audio', { l: 'ar', k: '', c: '' });
  var before = JSON.stringify(store.get('p.p.tprefs', null));
  h.lib.setPrivate(true);
  h.play(EP); h.emitTracks();
  assert.deepStrictEqual(h.calls.filter(function (c) { return c[0] === 'audio'; }), [['audio', 1]], 'reading a saved choice leaves no trace');
  var m = h.openMenu(I.t('player.audio'));
  assert.deepStrictEqual(h.rows(m), [0, 1], 'no remember, no reset row');
  m = h.openMenu(I.t('player.aspect'));
  assert.deepStrictEqual(h.rows(m), ['contain', 'cover', 'fill']);
  h.lib.flush();
  assert.strictEqual(JSON.stringify(store.get('p.p.tprefs', null)), before);
  assert.deepStrictEqual(h.toasts, []);
});

test('screen: a channel with no language on its tracks offers no remember row (nothing stable to store)', function () {
  var h = harness({ audio: [aud(0, '', { active: true }), aud(1, 'und')], text: [] });
  h.play(CH);
  var m = h.openMenu(I.t('player.audio'));
  assert.deepStrictEqual(h.rows(m), [0, 1]);
});

test('adapters pass the stable characteristics through (role for HTML5, codec when AVPlay reports one) and keep their index for applying only', function () {
  var sb = { ITV: {}, document: { createElement: function () { return {}; }, head: { appendChild: function () {} } }, Math: Math, JSON: JSON, String: String };
  sb.window = sb;
  var video = { addEventListener: function () {}, getAttribute: function () { return null; }, pause: function () {} };
  video.audioTracks = { length: 2, 0: { language: 'ara', kind: 'main', label: '', enabled: true }, 1: { language: 'en', kind: 'main-desc', label: '', enabled: false }, addEventListener: function () {} };
  video.textTracks = { length: 2, 0: { language: 'ar', kind: 'captions', mode: 'showing', label: '' }, 1: { language: 'en', kind: 'chapters', mode: 'disabled', label: '' }, addEventListener: function () {} };
  sb.webapis = { avplay: { getTotalTrackInfo: function () { return [
    { type: 'AUDIO', index: 4, extra_info: JSON.stringify({ language: 'ara', fourCC: 'AC3' }) },
    { type: 'AUDIO', index: 5, extra_info: '{"language":"eng"}' }, { type: 'TEXT', index: 9, extra_info: '{"track_lang":"eng"}' }, { type: 'VIDEO', index: 0, extra_info: '{}' }]; },
    getCurrentStreamInfo: function () { return [{ type: 'AUDIO', index: 4 }]; } } };
  ['../js/core/util.js', '../js/player/subs.js', '../js/player/html5.js', '../js/player/avplay.js'].forEach(function (f) { vm.runInNewContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), sb); });
  var h5 = new sb.ITV.Html5Adapter(video), at = h5.audioTracks(), tt = h5.textTracks();
  assert.strictEqual(at[0].kind, 'main'); assert.strictEqual(at[1].kind, 'main-desc');
  assert.strictEqual(tt.length, 1); assert.strictEqual(tt[0].kind, 'captions');
  assert.deepStrictEqual(TP.describe(at[0]), { l: 'ar', k: '', c: '' }); assert.strictEqual(TP.describe(at[1]).k, 'desc'); assert.strictEqual(TP.describe(tt[0]).k, 'cc');
  var av = new sb.ITV.AvplayAdapter({}), aa = av.audioTracks();
  assert.strictEqual(aa.length, 2); assert.strictEqual(aa[0].index, 4); assert.strictEqual(aa[0].codec, 'AC3'); assert.strictEqual(aa[1].codec, '');
  assert.deepStrictEqual(TP.describe(aa[0]), { l: 'ar', k: '', c: 'ac3' });
  assert.strictEqual(TP.describe(av.textTracks()[0]).l, 'en');
  // a stored description matches the AVPlay track whatever number the platform gave it
  assert.strictEqual(TP.match(aa, { l: 'ar', k: '', c: 'ac3' }).index, 4);
}
);
