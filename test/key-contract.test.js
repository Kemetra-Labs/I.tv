// The frozen key contract (docs/LEDGER.md "Back and colour-key contract"): the colour-key map
// does not move, Back walks one step out at a time, and the teaching texts and hint bars say
// what the code actually does. These are wiring checks over the dispatch order, the per-screen
// colour handlers, the hints each screen shows, and the tip strings in both languages.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var I = require('../js/ui/i18n.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }
function at(src, needle, label) {
  var i = src.indexOf(needle);
  assert(i >= 0, label + ': missing ' + needle);
  return i;
}
function order(src, needles, label) {
  var last = -1;
  needles.forEach(function (n) {
    var i = at(src, n, label);
    assert(i > last, label + ': ' + n + ' out of order');
    last = i;
  });
}

test('dispatch order: dialog, player, rail, screen, Back, rail edge, Green search', function () {
  var app = read('js/app.js');
  var dispatch = app.slice(app.indexOf('function dispatch(k)'));
  order(dispatch, [
    'if (UI.modalOpen()) {',
    "if (cur.name === 'player')",
    "if (app.zone === 'rail') return railKey(k);",
    'if (cur.key(k)) return true;',
    "if (k === 'BACK') { app.back(); return true; }",
    'if (cur.root && UI.hdir(k) < 0) { focusRail(); return true; }',
    "if (k === 'GREEN' && cur.name !== 'search' && cur.name !== 'source')"
  ], 'dispatch');
});

test('Back contract: layer, zone, screen, rail / Home, exit -- one step at a time', function () {
  var app = read('js/app.js');
  var back = app.slice(app.indexOf('app.back = function ()'));
  order(back, [
    'if (UI.modalOpen()) { UI.closeModal(); return; }', // layer
    'if (app.stack.length > 1)', // screen
    "if (cur && cur.name !== 'home' && app.catalog.count()) { app.go('home'); return; }",
    "if (app.zone !== 'rail' && cur && cur.root) { focusRail(); return; }", // rail
    "UI.confirm(t('exit.confirm')" // exit, asked first
  ], 'app.back');
  assert(back.indexOf('{ safe: true }') >= 0, 'the exit confirm starts on Cancel');
  // The zone step lives in the screens: Back first returns to the screen's start zone.
  assert(read('js/ui/screen-settings.js').indexOf("if (UI.hdir(k) < 0 || k === 'BACK') { setZone('sec'); return true; }") >= 0,
    'settings rows -> sections');
  assert(read('js/ui/screen-live.js').indexOf("if (k === 'BACK') { stopPreview(); setZone('cats'); return true; }") >= 0,
    'live channels -> categories');
  assert(read('js/ui/screen-player.js').indexOf("if (mode === 'buttons') {\n          if (k === 'UP' || k === 'DOWN' || k === 'BACK')") >= 0,
    'player controls -> OSD hidden, still playing');
  // The contract is written down in one line in the docs.
  assert(read('docs/LEDGER.md').indexOf('layer -> zone -> screen -> rail / Home -> exit') >= 0,
    'the one-line contract in LEDGER.md');
});

test('colour matrix: every handler the teaching texts name exists, where they name it', function () {
  var detail = read('js/ui/screen-detail.js'), live = read('js/ui/screen-live.js'),
    player = read('js/ui/screen-player.js'), browse = read('js/ui/screens-browse.js'),
    profiles = read('js/ui/screen-profiles.js');
  // Detail: Yellow favorite (watched in the episode list), Blue My List, Red cinema, Green search.
  at(detail, "if (k === 'YELLOW' && zone !== 'eps') { app.toggleFavorite(item);", 'detail yellow');
  at(detail, "if (k === 'YELLOW' && ep) { app.lib.markWatched(ep,", 'detail episode yellow');
  at(detail, "if (k === 'BLUE') { app.toggleWatchlist(item);", 'detail blue');
  at(detail, 'if (k === CIN.KEY) { toggleCinema();', 'detail red');
  // Live TV list: Green in-category search, Blue guide, Red reminder, Yellow favorite.
  at(live, "if (k === 'GREEN') { askSearch();", 'live green');
  at(live, "if (k === 'BLUE' || k === 'GUIDE') { stopPreview(); app.go('guide'", 'live blue');
  at(live, "if (k === 'RED' && zone === 'channels'", 'live red reminder');
  at(live, "if (k === 'YELLOW' && ch) { app.toggleFavorite(ch);", 'live yellow');
  // Guide: Yellow jumps to now, Blue closes.
  at(live, "if (k === 'YELLOW' || k === 'D0') { toNow();", 'guide yellow');
  // Player: Green go-to-time (film and episode), Blue episodes / guide, Red cinema / last
  // channel, Yellow favorite while live.
  at(player, "if (k === 'GREEN' && E.seekable()) { gotoDialog();", 'player green');
  at(player, "if (k === 'BLUE' && item.kind === 'episode') { openEpisodes();", 'player blue episodes');
  at(player, "if (k === 'YELLOW') { app.toggleFavorite(item); showOsd(false);", 'player live yellow');
  // Browse cards: Yellow favorite, Blue My List; profiles: Yellow edit.
  at(browse, "if (k === 'YELLOW') { app.toggleFavorite(item); return 'refresh'; }", 'card yellow');
  at(browse, "if (k === 'BLUE') { app.toggleWatchlist(item); return 'refresh'; }", 'card blue');
  at(profiles, "if (k === 'YELLOW') { edit();", 'profiles yellow');
});

test('hint bars name the colour keys their screen answers', function () {
  // Bars come from the one registry (js/core/keyhelp.js); screens only ask for theirs.
  var live = read('js/ui/screen-live.js'), detail = read('js/ui/screen-detail.js'),
    player = read('js/ui/screen-player.js'), settings = read('js/ui/screen-settings.js'),
    registry = read('js/core/keyhelp.js');
  at(live, "D.hintsFor('live')", 'live bar from registry');
  at(detail, "D.hintsFor('detail', 'fav')", 'detail fav bar from registry');
  at(detail, "D.hintsFor('detail', 'eps')", 'detail eps bar from registry');
  at(player, "D.hintsFor('player', m)", 'player bar from registry');
  // The three that were missing before the contract: live reminder, film Green, Settings Green.
  at(registry, "['red', 'remind.set']", 'live hint: red reminder');
  assert.strictEqual((registry.match(/\['green', 'player\.goto'\]/g) || []).length, 4,
    'green go-to-time hinted for film and episode, bar and panel alike');
  at(settings, "['green', t('hint.search')]", 'settings hint: green search');
  assert.strictEqual((registry.match(/\['green', 'hint\.search'\]/g) || []).length >= 2, true,
    'detail hints green search in both zones');
});

test('teaching texts tell the truth in both languages', function () {
  var en = I.strings.en, ar = I.strings.ar;
  // Green does not search from anywhere: in a film it goes to a time.
  assert(en['tips.0.text'].indexOf('from anywhere') < 0);
  assert(en['tips.0.text'].indexOf('goes to a time in a film') >= 0);
  assert(en['tips.0.text'].indexOf('in Settings') >= 0);
  assert(ar['tips.0.text'].indexOf('من أي مكان') < 0);
  assert(ar['tips.0.text'].indexOf('داخل الفيلم') >= 0);
  assert(ar['tips.0.text'].indexOf('في الإعدادات') >= 0);
  // The channel list opens toward the start side: Left in English, Right in Arabic.
  assert(en['tips.1.text'].indexOf('Left opens the channel list') >= 0);
  assert(ar['tips.1.text'].indexOf('زر اليمين يفتح قائمة القنوات') >= 0);
  assert(ar['tips.1.text'].indexOf('زر اليسار يفتح') < 0);
  // My List is Blue, not Yellow, in both languages.
  assert(en['mylist.empty'].indexOf('blue button') >= 0 && en['mylist.empty'].indexOf('yellow') < 0);
  assert(ar['mylist.empty'].indexOf('الزر الأزرق') >= 0 && ar['mylist.empty'].indexOf('الأصفر') < 0);
  // No string was added or dropped: the parity guard in i18n.test.js still covers the same set.
  assert.strictEqual(Object.keys(en).length, Object.keys(ar).length);
});

test('a reminder never switches channel on a stray OK, and the hero stays put', function () {
  var app = read('js/app.js'), browse = read('js/ui/screens-browse.js');
  // The reminder confirm focuses Dismiss first, like every other dangerous confirm.
  at(app, "{ noLabel: t('remind.dismiss'), onNo: done, safe: true }", 'reminder confirm is safe');
  // While the spotlight has the focus nothing rotates it and no button is reset under the hand.
  assert(browse.indexOf('Rotator') < 0, 'no idle rotation wiring in the rows screen');
  assert(browse.indexOf('fade ? 0') < 0, 'showFeature never resets the chosen button');
  at(browse, 'heroBtns.i = Math.min(keep, heroBtns.list.length - 1);', 'the chosen button is kept');
});
