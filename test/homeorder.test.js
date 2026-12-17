// Personalized Home composition (lane K): js/core/homeorder.js pure logic, Library prefs, and the wiring in
// Home, Settings and index.html. EN/AR strings exist for every new key.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var H = require('../js/core/homeorder.js');
var I = require('../js/ui/i18n.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }
function rows(ids) { return ids.map(function (id) { return { id: id }; }); }
function ids(r) { return r.map(function (x) { return x.id; }); }

test('no saved order and no daypart: rows are returned unchanged', function () {
  var r = rows(['continue', 'favs', 'movies']);
  assert.deepStrictEqual(ids(H.apply(r, {})), ['continue', 'favs', 'movies']);
  assert.deepStrictEqual(ids(H.apply(r, { order: '', daypart: 'noon' })), ['continue', 'favs', 'movies']);
  assert.notStrictEqual(H.apply(r, {}), r, 'a new array');
});

test('saved order wins; unplaced rows keep default order after the placed ones; groups follow their key', function () {
  var r = rows(['continue', 'because-0', 'because-1', 'favs', 'coll-a', 'movies', 'mystery']);
  var out = H.apply(r, { order: 'movies,favs', daypart: 'evening' });
  assert.deepStrictEqual(ids(out), ['movies', 'favs', 'continue', 'because-0', 'because-1', 'coll-a', 'mystery']);
});

test('time of day: moves a few rows, never above the resume rows, nothing when the hour has no rule', function () {
  var r = rows(['continue', 'upNext', 'suggest', 'chNow', 'favs', 'topic-news', 'live']);
  assert.deepStrictEqual(ids(H.apply(r, { daypart: 'evening' })), ['continue', 'upNext', 'chNow', 'favs', 'suggest', 'topic-news', 'live']);
  assert.deepStrictEqual(ids(H.apply(r, { daypart: 'morning' })), ['continue', 'upNext', 'topic-news', 'suggest', 'chNow', 'favs', 'live']);
  assert.deepStrictEqual(ids(H.apply(r, { daypart: '' })), ids(r));
  assert.deepStrictEqual(ids(H.apply(rows(['suggest', 'chNow']), { daypart: 'evening' })), ['chNow', 'suggest']);
});

test('daypart by hour', function () {
  assert.strictEqual(H.daypart(4), ''); assert.strictEqual(H.daypart(5), 'morning'); assert.strictEqual(H.daypart(11), 'morning');
  assert.strictEqual(H.daypart(12), ''); assert.strictEqual(H.daypart(17), ''); assert.strictEqual(H.daypart(18), 'evening');
  assert.strictEqual(H.daypart(23), 'evening'); assert.strictEqual(H.daypart(NaN), ''); assert.strictEqual(H.daypart(30), '');
});

test('parse / effective / move are safe on junk and keep every key exactly once', function () {
  assert.deepStrictEqual(H.parse('live,live,zzz,,favs'), ['live', 'favs']);
  var eff = H.effective('live,favs');
  assert.strictEqual(eff.length, H.DEFAULT_KEYS.length);
  assert.deepStrictEqual(eff.slice(0, 2), ['live', 'favs']);
  assert.deepStrictEqual(H.parse(H.move('', 'favs', 'top')).slice(0, 2), ['favs', 'continue']);
  assert.deepStrictEqual(H.effective(H.move('', 'continue', 1)).slice(0, 2), ['upNext', 'continue']);
  assert.strictEqual(H.effective(H.move('', 'continue', -1)).join(), H.DEFAULT_KEYS.join(), 'cannot move above the first');
  assert.strictEqual(H.move('', 'nope', 1), '');
  var s = ''; for (var i = 0; i < 50; i++) s = H.move(s, H.DEFAULT_KEYS[i % 21], i % 2 ? 1 : 'top');
  assert.ok(s.length <= 400 && /^([A-Za-z0-9-]{1,24}(,[A-Za-z0-9-]{1,24})*)?$/.test(s));
  assert.strictEqual(H.effective(s).length, H.DEFAULT_KEYS.length);
});

test('prefs: defaults off, validated like the other settings', function () {
  var L = require('../js/core/library.js');
  assert.ok(L.prefOk('homeContext', true) && !L.prefOk('homeContext', 'yes'));
  assert.ok(L.prefOk('homeOrder', 'live,favs') && L.prefOk('homeOrder', '') && !L.prefOk('homeOrder', '<b>') && !L.prefOk('homeOrder', new Array(60).join('abcdef,')));
});

test('wiring: Home applies the order after hiding, daypart is per visit, scripts and strings in place', function () {
  var b = read('js/ui/screens-browse.js');
  assert.ok(/rows = rows\.filter\(function \(r\) \{ return !L\.isHomeRowHidden\(r\.id\); \}\);[\s\S]*ITV\.homeorder\.apply\(rows/.test(b));
  assert.ok(/if \(!isBack\) homeDay = null;/.test(b));
  var html = read('index.html');
  assert.ok(html.indexOf('src="js/core/homeorder.js"') > html.indexOf('src="js/core/util.js"') && html.indexOf('src="js/core/homeorder.js"') < html.indexOf('src="js/ui/screens-browse.js"'));
  var keys = ['set.homeCtx', 'set.homeCtxNote', 'set.homeCtx.morning', 'set.homeCtx.evening', 'set.homeCtx.none', 'set.homeCtx.ordered',
    'set.homeShow', 'set.homeHide', 'set.homeUp', 'set.homeDown', 'set.homeTop', 'set.homeReset', 'set.homeResetNote', 'set.homeResetDone'];
  ['en', 'ar'].forEach(function (lang) {
    I.setLang(lang);
    keys.forEach(function (k) { assert.ok(I.t(k) && I.t(k) !== k, lang + ' ' + k); });
  });
  I.setLang('en');
  assert.ok(!/\.sort\(\)/.test(read('js/core/homeorder.js')));
  H.DEFAULT_KEYS.forEach(function (k) { if (k !== 'collections' && k !== 'because') assert.ok(read('js/ui/screens-browse.js').indexOf("'" + k + "'") >= 0 || k.indexOf('topic-') === 0, k); });
});
