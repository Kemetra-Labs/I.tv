// Cinema mode: the Red-key toggle logic (js/core/cinema.js), its remembered preference, and
// the wiring that keeps focus visible (badge, hints, dimming that spares the focused control).
var assert = require('assert');
var test = require('node:test');
var CIN = require('../js/core/cinema.js');
var LIB = require('../js/core/library.js'), S = require('../js/storage.js');
var I = require('../js/ui/i18n.js');
var T = require('../js/core/transfer.js');
var fs = require('fs'), path = require('path');
function read(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }

test('eligible: detail pages and films / episodes only, never live or catch-up', function () {
  assert.strictEqual(CIN.KEY, 'RED');
  assert.strictEqual(CIN.eligible('detail', 'movie'), true);
  assert.strictEqual(CIN.eligible('detail', 'series'), true);
  assert.strictEqual(CIN.eligible('player', 'movie'), true);
  assert.strictEqual(CIN.eligible('player', 'episode'), true);
  // Red keeps its live meaning (last channel) and catch-up keeps it too.
  assert.strictEqual(CIN.eligible('player', 'live'), false);
  assert.strictEqual(CIN.eligible('player', 'catchup'), false);
  assert.strictEqual(CIN.eligible('detail', 'live'), false);
  assert.strictEqual(CIN.eligible('detail', 'episode'), false);
  assert.strictEqual(CIN.eligible('home', 'movie'), false);
  assert.strictEqual(CIN.eligible('player', undefined), false);
  assert.strictEqual(CIN.eligible(undefined, undefined), false);
});

test('active: the preference applies only where eligible; leaving suspends, not forgets', function () {
  assert.strictEqual(CIN.active(true, 'detail', 'movie'), true);
  assert.strictEqual(CIN.active(true, 'player', 'episode'), true);
  assert.strictEqual(CIN.active(true, 'player', 'live'), false);
  assert.strictEqual(CIN.active(false, 'detail', 'movie'), false);
  assert.strictEqual(CIN.active(undefined, 'player', 'movie'), false);
  assert.strictEqual(CIN.toggle(false), true);
  assert.strictEqual(CIN.toggle(true), false);
  assert.strictEqual(CIN.toggle(CIN.toggle(true)), true);
});

test('osdMs: cinema hides the OSD sooner, controls still get twice the plain time', function () {
  assert.strictEqual(CIN.osdMs(false, false), 5000);
  assert.strictEqual(CIN.osdMs(true, false), 10000);
  assert.strictEqual(CIN.osdMs(false, true), 2500);
  assert.strictEqual(CIN.osdMs(true, true), 5000);
});

test('className: adds and removes the token once, keeping hidden and kind classes', function () {
  assert.strictEqual(CIN.className('scr scr-detail is-movie screen', true), 'scr scr-detail is-movie screen cinema');
  assert.strictEqual(CIN.className('scr scr-detail is-movie screen cinema', true), 'scr scr-detail is-movie screen cinema');
  assert.strictEqual(CIN.className('scr scr-player screen hidden cinema', false), 'scr scr-player screen hidden');
  assert.strictEqual(CIN.className('cinema', false), '');
  assert.strictEqual(CIN.className('', true), 'cinema');
  assert.strictEqual(CIN.className(null, false), '');
  // A class that merely contains the word is not the token.
  assert.strictEqual(CIN.className('scr cinema-mode', true), 'scr cinema-mode cinema');
});

test('preference: off by default, remembered per profile, old data reads as off', function () {
  var store = S.makeStore(S.memoryLs()), lib = new LIB.Library(store, 'default');
  assert.strictEqual(lib.pref('cinemaMode'), false);
  lib.setPref('cinemaMode', CIN.toggle(lib.pref('cinemaMode')));
  assert.strictEqual(lib.pref('cinemaMode'), true);
  lib.flush();
  assert.strictEqual(new LIB.Library(store, 'default').pref('cinemaMode'), true);
  // Another profile has its own choice.
  assert.strictEqual(new LIB.Library(store, 'kids').pref('cinemaMode'), false);
  // Prefs saved before cinema mode (no key) read as the default, other prefs intact.
  var old = S.makeStore(S.memoryLs());
  old.set('p.default.prefs', { lang: 'ar', theme: 'midnight' });
  var ol = new LIB.Library(old, 'default');
  assert.strictEqual(ol.pref('cinemaMode'), false);
  assert.strictEqual(ol.theme(), 'midnight');
  // Only a boolean is accepted from imported settings.
  assert.strictEqual(LIB.prefOk('cinemaMode', true), true);
  assert.strictEqual(LIB.prefOk('cinemaMode', 'yes'), false);
  clearTimeout(lib.timer); clearTimeout(ol.timer);
});

test('transfer codes carry cinema mode only when it is on', function () {
  var lib = new LIB.Library(S.makeStore(S.memoryLs()), 'a');
  var p = T.build(lib, { prefs: true }, Date.now());
  assert(!('cinemaMode' in p.s), 'the default is not exported');
  lib.data.prefs.cinemaMode = true;
  p = T.build(lib, { prefs: true }, Date.now());
  assert.strictEqual(p.s.cinemaMode, true);
  var to = new LIB.Library(S.makeStore(S.memoryLs()), 'b');
  var res = T.merge(to, T.parse(JSON.parse(JSON.stringify(p)), Date.now()), { parts: { prefs: true } });
  assert(res.prefsChanged.indexOf('cinemaMode') >= 0);
  assert.strictEqual(to.pref('cinemaMode'), true);
  clearTimeout(lib.timer); clearTimeout(to.timer);
});

test('strings: English and Arabic, and the way out is named in both', function () {
  ['en', 'ar'].forEach(function (l) {
    I.setLang(l);
    ['cinema.label', 'hint.cinema', 'cinema.on', 'cinema.off', 'set.cinemaNote'].forEach(function (k) {
      assert(I.t(k) && I.t(k) !== k, l + ' ' + k);
    });
  });
  I.setLang('en'); assert(/Red/.test(I.t('cinema.on')));
  I.setLang('ar'); assert(/الأحمر/.test(I.t('cinema.on')));
  I.setLang('en');
});

test('wiring: script order, Red in both screens, live Red untouched, badge and hints', function () {
  var html = read('index.html');
  var playctl = html.indexOf('src="js/core/playctl.js"'), cinema = html.indexOf('src="js/core/cinema.js"');
  var detail = html.indexOf('src="js/ui/screen-detail.js"'), player = html.indexOf('src="js/ui/screen-player.js"');
  assert(playctl > 0 && cinema > playctl && detail > cinema && player > cinema, 'cinema.js loads before the screens');
  var d = read('js/ui/screen-detail.js'), p = read('js/ui/screen-player.js');
  assert(/k === CIN\.KEY/.test(d) && /toggleCinema/.test(d));
  // Hint bars come from the one registry now (js/core/keyhelp.js): both detail
  // variants and the film / episode OSD variants name Red there.
  var KH = require('../js/core/keyhelp.js');
  ['fav', 'eps'].forEach(function (v) {
    assert(KH.barHints('detail', v).some(function (x) { return x[0] === 'red' && x[1] === 'hint.cinema'; }),
      'detail ' + v + ' hint bar names Red');
  });
  assert(/hintsFor\('detail'/.test(d), 'detail bars render from the registry');
  assert(/cinema-badge/.test(d) && /cinema-badge/.test(p), 'a visible badge on both screens');
  // The player toggles only for eligible kinds; the live last-channel path is unchanged.
  assert(/k === CIN\.KEY && CIN\.eligible\('player', item\.kind\)/.test(p));
  assert(/k === 'RED' \|\| k === 'PREV_CH'\) \{ lastChannel\(\); return true; \}/.test(p));
  ['vod', 'ep'].forEach(function (v) {
    assert(KH.barHints('player', v).some(function (x) { return x[0] === 'red' && x[1] === 'hint.cinema'; }),
      'player ' + v + ' hints name Red');
  });
  assert(/hintsFor\('player'/.test(p), 'player OSD hints render from the registry');
  // Settings > Display can turn it off without opening a title.
  assert(/t\('cinema\.label'\)/.test(read('js/ui/screen-settings.js')));
});

test('css: dimming spares the focused control, subtitles and panels; no custom properties', function () {
  var css = read('css/app.css');
  assert(css.indexOf('var(--') < 0);
  // Focused controls and rows are exempt from the dimming on both screens.
  assert(/\.scr-detail\.cinema \.detail-buttons \.btn:not\(\.focused\)/.test(css));
  assert(/\.scr-detail\.cinema \.detail-episodes \.ep:not\(\.focused\)/.test(css));
  assert(/\.scr-player\.cinema \.osd-buttons \.btn:not\(\.focused\)/.test(css));
  // The backdrop comes forward on the detail page; the badge sits on the end side, mirrored.
  assert(/\.scr-detail\.cinema \.detail-bg \{ opacity: \.95; \}/.test(css));
  assert(/\[dir=rtl\] \.cinema-badge \{ right: auto; left: 90px; \}/.test(css));
  // Nothing that holds the keys or carries the content is dimmed.
  assert(!/cinema[^{]*\.(player-subs|ep-panel|zap-list|player-error|next-box|osd-pause)/.test(css));
  // High contrast keeps its faint backdrop and near-full text opacity.
  assert(/\.theme-contrast \.scr-detail\.cinema \.detail-bg \{ opacity: \.35; \}/.test(css));
});
