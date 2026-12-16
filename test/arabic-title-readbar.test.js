// UX council ideas 3+4: Arabic secondary title/genre from the same TMDB language=ar answer
// (zero extra requests), and the optional focus reading bar (full focused text + position).
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var TM = require('../js/core/tmdb.js');
var F = require('../js/core/featured.js');
var A = require('../js/ui/a11y.js');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');
var T = require('../js/core/transfer.js');
var I = require('../js/ui/i18n.js');

var V3 = '0123456789abcdef0123456789abcdef';
function world(handler) {
  var w = { sent: [], now: 0, timers: [] };
  w.xhr = function () {
    var x = { headers: {}, status: 0, responseText: '' };
    x.open = function (m, url) { x.url = url; };
    x.setRequestHeader = function (k, v) { x.headers[k] = v; };
    x.getResponseHeader = function () { return null; };
    x.send = function () {
      w.sent.push(x.url);
      var r = handler(x.url);
      x.status = r.status; x.responseText = JSON.stringify(r.body || {});
      x.onload();
    };
    return x;
  };
  w.setTimeout = function (fn, ms) { w.timers.push({ fn: fn, at: w.now + ms }); };
  w.tick = function (ms) {
    w.now += ms;
    var due = w.timers.filter(function (t) { return t.at <= w.now; });
    w.timers = w.timers.filter(function (t) { return t.at > w.now; });
    due.forEach(function (t) { t.fn(); });
  };
  w.cache = { m: {}, get: function (k, cb) { cb(null, w.cache.m[k] || null); },
    set: function (k, v, cb) { w.cache.m[k] = v; if (cb) cb(null); } };
  w.client = function (lang) {
    return new TM.Client({ key: V3, cache: w.cache, xhr: w.xhr, now: function () { return w.now; },
      setTimeout: w.setTimeout, lang: lang });
  };
  return w;
}
// TMDB in Arabic: localized title/genres in the same search + details answers as the synopsis.
function arabicTmdb(url) {
  if (/search\/movie/.test(url)) return { status: 200, body: { results: [
    { id: 27205, title: 'استهلال', original_title: 'Inception', release_date: '2010-07-15' }] } };
  if (/movie\/27205/.test(url)) return { status: 200, body: { id: 27205, title: 'استهلال',
    overview: 'يجد لص الأحلام نفسه داخل أحلام الآخرين لزرع فكرة في عقل رجل أعمال.',
    release_date: '2010-07-15', genres: [{ id: 28, name: 'أكشن' }, { id: 878, name: 'خيال علمي' }] } };
  return { status: 404 };
}

test('arabic title/genre: same language=ar answer, no extra request, provider stays headline', function () {
  var w = world(arabicTmdb), c = w.client('ar'), got;
  c.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e, d) { got = d; });
  w.tick(1000);
  assert.strictEqual(w.sent.length, 2, 'search + details only, exactly as before');
  w.sent.forEach(function (u) { assert(/language=ar/.test(u), u); assert(u.indexOf(V3) > 0, 'key only as api_key'); });
  assert.strictEqual(got.title, 'استهلال');
  assert.strictEqual(got.genre, 'أكشن, خيال علمي');

  var item = { id: 'x', kind: 'movie', title: 'Inception (2010) 4K', genre: 'Action, Sci-Fi', plot: 'Provider plot.' };
  var filled = TM.fill(item, got);
  assert(filled.indexOf('titleAr') >= 0 && filled.indexOf('genreAr') >= 0, filled.join(','));
  assert.strictEqual(item.title, 'Inception (2010) 4K', 'provider title untouched');
  assert.strictEqual(item.genre, 'Action, Sci-Fi', 'provider genre untouched (filters/recommendations)');
  assert.strictEqual(TM.secondaryTitle(item, 'ar', 'Inception'), 'استهلال');
  assert.strictEqual(TM.secondaryTitle(item, 'en', 'Inception'), '', 'English UI unchanged');
  assert.strictEqual(TM.genreFor(item, 'ar'), 'أكشن, خيال علمي');
  assert.strictEqual(TM.genreFor(item, 'en'), 'Action, Sci-Fi');
  // Hero meta line speaks Arabic genre in an Arabic UI, provider genre otherwise.
  assert.deepStrictEqual(F.metaParts({ year: 2010, genre: item.genre, genreAr: item.genreAr }, null, 'ar'),
    ['2010', 'أكشن, خيال علمي']);
  assert.deepStrictEqual(F.metaParts({ year: 2010, genre: item.genre, genreAr: item.genreAr }, null, 'en'),
    ['2010', 'Action, Sci-Fi']);

  // Cached Arabic answer: a second lookup sends nothing; an English client never reads it.
  var again;
  c.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e, d) { again = d; });
  assert.strictEqual(w.sent.length, 2);
  assert.strictEqual(again.title, 'استهلال');
  var en = w.client('en-US');
  en.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function () {});
  w.tick(1000);
  assert.strictEqual(w.sent.length, 4, 'English asks its own question');
  assert(/language=en-US/.test(w.sent[2]), w.sent[2]);
});

test('no Arabic at TMDB (or TMDB off): nothing claimed, nothing changes', function () {
  // language=ar but TMDB has no Arabic title/genre: English comes back, kept apart nowhere.
  var item = { id: 'y', kind: 'movie', title: 'Inception', genre: 'Action', plot: 'Provider plot.' };
  var filled = TM.fill(item, { id: 27205, title: 'Inception', genre: 'Action, Science Fiction', plot: 'Dreams.' });
  assert.deepStrictEqual(filled, []);
  assert.strictEqual(item.titleAr, undefined);
  assert.strictEqual(item.genreAr, undefined);
  assert.strictEqual(TM.secondaryTitle(item, 'ar', 'Inception'), '');
  assert.strictEqual(TM.genreFor(item, 'ar'), 'Action');
  // Provider already lists the Arabic name: no duplicate secondary line.
  var ar = { title: 'استهلال', titleAr: 'استهلال' };
  assert.strictEqual(TM.secondaryTitle(ar, 'ar', 'استهلال'), '');
  assert.strictEqual(TM.secondaryTitle(null, 'ar', 'x'), '');
  assert.strictEqual(TM.arabicLabel('استهلال'), true);
  assert.strictEqual(TM.arabicLabel('Inception'), false);
  assert.strictEqual(TM.arabicLabel(''), false);
  // An answer cached before this feature has no title field: fill is a no-op for the new line.
  var old = { title: 'Inception', genre: 'Action' };
  assert.deepStrictEqual(TM.fill(old, { id: 1, genre: 'أكشن' }), ['genreAr']);
  assert.strictEqual(old.titleAr, undefined);
});

test('reading bar logic: position, visibility surfaces, full untruncated label', function () {
  function el(attrs, text) {
    return { textContent: text || '', getAttribute: function (k) { return attrs[k] != null ? attrs[k] : null; },
      querySelector: function () { return null; } };
  }
  assert.deepStrictEqual(A.positionOf(el({ 'aria-posinset': '3', 'aria-setsize': '40' })), { n: 3, total: 40 });
  assert.strictEqual(A.positionOf(el({ 'aria-posinset': '1', 'aria-setsize': '1' })), null, 'a lone item says no place');
  assert.strictEqual(A.positionOf(el({})), null);
  assert.strictEqual(A.positionOf(el({ 'aria-posinset': 'x', 'aria-setsize': '40' })), null);
  assert.strictEqual(A.positionOf(null), null);

  assert.strictEqual(A.readBarVisible({ pref: true, screen: 'home' }), true);
  assert.strictEqual(A.readBarVisible({ pref: false, screen: 'home' }), false, 'off by default');
  assert.strictEqual(A.readBarVisible({ pref: true, screen: 'player' }), false, 'never over the player/OSD/subtitles');
  assert.strictEqual(A.readBarVisible({ pref: true, screen: 'detail', cinema: true }), false, 'cinema stays quiet');
  assert.strictEqual(A.readBarVisible({ pref: true, screen: 'detail', cinema: false }), true);
  assert.strictEqual(A.readBarVisible({ pref: true, screen: 'settings', modal: true }), false, 'dialogs (secret fields) never echoed');
  assert.strictEqual(A.readBarVisible({ pref: true, screen: 'home', saver: true }), false);
  assert.strictEqual(A.readBarVisible(null), false);

  // The spoken label caps at 140; the bar's label is the full text.
  var long = new Array(220).join('عنوان ');
  assert.strictEqual(A.labelOf(el({}, long)).length, A.MAX);
  assert.strictEqual(A.labelOf(el({}, long), 1000), A.clean(long, 1000));
  assert(A.labelOf(el({}, long), 1000).length > 140);
});

test('reading bar setting: off by default, old data, per profile, transfer codes', function () {
  var store = S.makeStore(S.memoryLs());
  var lib = new L.Library(store, 'default');
  assert.strictEqual(lib.pref('focusReadBar'), false);
  lib.setPref('focusReadBar', true); lib.flush();
  assert.strictEqual(new L.Library(store, 'default').pref('focusReadBar'), true);
  assert.strictEqual(new L.Library(store, 'kids').pref('focusReadBar'), false, 'per profile');
  var old = S.makeStore(S.memoryLs());
  old.set('p.default.prefs', { lang: 'ar' });
  assert.strictEqual(new L.Library(old, 'default').pref('focusReadBar'), false, 'old saved data reads as off');
  assert.strictEqual(L.prefOk('focusReadBar', true), true);
  assert.strictEqual(L.prefOk('focusReadBar', 'yes'), false);

  var p = T.build(lib, { prefs: true }, Date.now());
  assert.strictEqual(p.s.focusReadBar, true, 'changed value travels');
  var to = new L.Library(S.makeStore(S.memoryLs()), 'b');
  var res = T.merge(to, T.parse(JSON.parse(JSON.stringify(p)), Date.now()), { parts: { prefs: true } });
  assert(res.prefsChanged.indexOf('focusReadBar') >= 0);
  assert.strictEqual(to.pref('focusReadBar'), true);
  clearTimeout(lib.timer); clearTimeout(to.timer);
});

test('wiring: secondary line, bar markup/CSS, positions, strings in both languages', function () {
  var root = path.join(__dirname, '..');
  var read = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
  assert(/secondaryTitle\(item, ITV\.i18n\.current\(\), name\)/.test(read('js/ui/screen-detail.js')));
  assert(/genreFor\(item, ITV\.i18n\.current\(\)\)/.test(read('js/ui/screen-detail.js')));
  assert(/secondaryTitle\(item, ITV\.i18n\.current\(\), name\)/.test(read('js/ui/screens-browse.js')), 'hero too');
  assert(/metaParts\(item, ITV\.titles\.qualityLabel, ITV\.i18n\.current\(\)\)/.test(read('js/ui/screens-browse.js')));
  var html = read('index.html');
  assert(/id="focusReadBar" class="focus-readbar hidden" aria-hidden="true"/.test(html));
  var css = read('css/app.css');
  assert(/\.focus-readbar \{[^}]*bottom: 88px[^}]*pointer-events: none[^}]*font-size: 38px/.test(css),
    'fixed above the 80px hints, 38px, pointer-transparent');
  assert(/\.hero-title-ar \{/.test(css) && /\.detail-title-ar \{/.test(css));
  var comp = read('js/ui/components.js');
  assert.strictEqual((comp.match(/aria-posinset/g) || []).length, 4, 'Rows, Grid, VList, Buttons carry true positions');
  assert(/aria-posinset/.test(read('js/app.js')), 'rail too');
  assert(/set\.focusReadBar/.test(read('js/ui/screen-settings.js')));
  ['en', 'ar'].forEach(function (l) {
    I.setLang(l);
    assert(I.t('set.focusReadBar') !== 'set.focusReadBar');
    assert.strictEqual(I.t('a11y.position', { n: 3, total: 40 }), l === 'ar' ? '3 من 40' : '3 of 40');
  });
  I.setLang('en');
  assert.strictEqual(Object.keys(I.strings.en).length, Object.keys(I.strings.ar).length, 'i18n parity');
});
