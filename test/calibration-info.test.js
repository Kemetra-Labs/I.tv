// Visual calibration + the INFO panel ("What can I do here?"): the hint
// registry (js/core/keyhelp.js) is the one source for the hint bars and the
// panel, INFO never takes a key a screen already owns, and the calibration
// screen draws the declared visual system (js/core/calibration.js).
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var KH = require('../js/core/keyhelp.js');
var CAL = require('../js/core/calibration.js');
var I = require('../js/ui/i18n.js');
function read(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }

test('registry covers every screen the app can open, plus the rail', function () {
  var found = {};
  fs.readdirSync(path.join(__dirname, '..', 'js', 'ui')).forEach(function (f) {
    if (!/\.js$/.test(f)) return;
    var src = read('js/ui/' + f), m, re = /ITV\.screens\.(\w+)\s*=/g;
    while ((m = re.exec(src))) found[m[1]] = true;
  });
  // Lazy screens live in their own files and are found the same way.
  assert(found.health && found.transfer && found.calibration, 'lazy + calibration screens found');
  Object.keys(found).forEach(function (name) {
    assert(KH.entry(name), 'no hint registry entry for screen ' + name);
  });
  assert(KH.entry('rail'), 'the side menu has its own entry');
  KH.names().forEach(function (name) {
    assert(found[name] || name === 'rail', 'registry entry with no screen: ' + name);
  });
});

test('every registry label, title and Back line exists in English and Arabic', function () {
  var keys = {};
  KH.names().forEach(function (name) {
    keys[KH.titleKey(name)] = true;
    keys[KH.backKey(name)] = true;
    [null, 'rows', 'hero', 'fav', 'eps', 'buttons', 'live', 'ep', 'vod'].forEach(function (v) {
      KH.panelHints(name, v).concat(KH.barHints(name, v)).forEach(function (x) {
        if (x[1]) keys[x[1]] = true;
        keys['help.key.' + x[0]] = true;
      });
    });
  });
  Object.keys(keys).forEach(function (k) {
    assert(I.strings.en[k], 'missing English string ' + k);
    assert(I.strings.ar[k], 'missing Arabic string ' + k);
  });
  assert.strictEqual(Object.keys(I.strings.en).length, Object.keys(I.strings.ar).length);
});

test('INFO modes: the panel only where INFO was unhandled', function () {
  assert.strictEqual(KH.infoMode('live'), 'programme');
  assert.strictEqual(KH.infoMode('guide'), 'programme');
  assert.strictEqual(KH.infoMode('player'), 'player');
  ['home', 'mylist', 'collection', 'similar', 'movies', 'series', 'search', 'detail',
    'settings', 'health', 'transfer', 'profiles', 'profileEdit', 'welcome', 'source',
    'calibration', 'insights', 'sportsguide', 'rail'].forEach(function (name) {
    assert.strictEqual(KH.infoMode(name), 'panel', name);
  });
  assert.strictEqual(KH.infoMode('nope'), '');
});

test('hint bars keep their exact lists, now from the registry', function () {
  assert.deepStrictEqual(KH.barHints('home', 'rows'),
    [['ok', 'common.play'], ['yellow', 'hint.fav'], ['blue', 'hint.list'], ['green', 'hint.search'], ['red', 'hint.remove']]);
  assert.deepStrictEqual(KH.barHints('home', 'hero'),
    [['ok', 'player.hintChoose'], ['yellow', 'hint.fav'], ['blue', 'hint.list'], ['green', 'hint.search']]);
  assert.deepStrictEqual(KH.barHints('detail', 'fav'),
    [['ok', 'common.play'], ['yellow', 'hint.fav'], ['blue', 'hint.list'], ['red', 'hint.cinema'], ['green', 'hint.search'], ['back', '']]);
  assert.deepStrictEqual(KH.barHints('detail', 'eps'),
    [['ok', 'common.play'], ['yellow', 'hint.watched'], ['blue', 'hint.list'], ['red', 'hint.cinema'], ['green', 'hint.search'], ['back', '']]);
  assert.deepStrictEqual(KH.barHints('live'),
    [['ok', 'common.play'], ['yellow', 'hint.fav'], ['red', 'remind.set'], ['blue', 'hint.guide'], ['green', 'hint.search']]);
  assert.deepStrictEqual(KH.barHints('guide'),
    [['ok', 'common.play'], ['yellow', 'hint.now'], ['blue', 'common.close']]);
  assert.deepStrictEqual(KH.barHints('movies'),
    [['ok', 'common.play'], ['green', 'hint.search'], ['red', 'browse.options'], ['yellow', 'hint.fav'], ['blue', 'hint.list']]);
  assert.deepStrictEqual(KH.barHints('search'),
    [['ok', 'common.ok'], ['red', 'hint.delete'], ['back', '']]);
  assert.deepStrictEqual(KH.barHints('profiles'),
    [['ok', 'profile.choose'], ['yellow', 'profile.edit'], ['back', '']]);
  assert.deepStrictEqual(KH.barHints('player', 'live'),
    [['ok', 'player.hintControls'], ['ud', 'player.hintZap'], ['blue', 'hint.guide'], ['yellow', 'hint.fav']]);
  assert.deepStrictEqual(KH.barHints('player', 'ep'),
    [['ok', 'player.hintPause'], ['lr', 'player.hintSeek'], ['ud', 'player.hintControls'], ['red', 'hint.cinema'],
      ['ch', 'player.hintEpisode'], ['blue', 'player.episodes'], ['green', 'player.goto']]);
  assert.deepStrictEqual(KH.barHints('player', 'vod'),
    [['ok', 'player.hintPause'], ['lr', 'player.hintSeek'], ['ud', 'player.hintControls'], ['red', 'hint.cinema'], ['green', 'player.goto']]);
  assert.deepStrictEqual(KH.barHints('player', 'buttons'),
    [['ok', 'player.hintChoose'], ['back', 'player.hintHide']]);
  // Rows screens share the bar but keep their own title / Back line.
  assert.deepStrictEqual(KH.barHints('mylist', 'rows'), KH.barHints('home', 'rows'));
  assert.notStrictEqual(KH.backKey('home'), KH.backKey('mylist'));
  assert.notStrictEqual(KH.backKey('similar'), KH.backKey('collection'));
});

test('the panel says the conditional truth the bars cannot', function () {
  function has(name, variant, key, label) {
    return KH.panelHints(name, variant).some(function (x) { return x[0] === key && x[1] === label; });
  }
  // Green is not "search from anywhere" in browse / Live TV: it searches the category.
  assert(has('movies', null, 'green', 'help.searchCategory'));
  assert(has('live', null, 'green', 'help.searchCategory'));
  assert(has('detail', 'fav', 'green', 'help.searchAnywhere'));
  assert(has('home', 'rows', 'green', 'help.searchAnywhere'));
  // Red on rows only acts on two rows; on Live TV it is the reminder.
  assert(has('home', 'rows', 'red', 'help.redRows'));
  assert(has('live', null, 'red', 'help.remindNext'));
  // INFO explains itself where it opens the panel, and names its first job
  // where the programme card / OSD owns the first press.
  assert(has('settings', null, 'info', 'help.title'));
  assert(has('live', null, 'info', 'help.infoProgramme'));
  assert(has('guide', null, 'info', 'help.infoProgramme'));
  assert(has('player', 'vod', 'info', 'help.infoOsd'));
  // Every panel names where Back goes.
  KH.names().forEach(function (name) { assert(/^help\.back\./.test(KH.backKey(name)), name); });
});

test('wiring: bars, dispatcher, programme card and Settings row', function () {
  assert(/hintsFor\(opts\.help/.test(read('js/ui/screens-browse.js')));
  assert(/hintsFor\('detail', 'fav'\)/.test(read('js/ui/screen-detail.js')));
  assert(/hintsFor\('live'\)/.test(read('js/ui/screen-live.js')));
  assert(/hintsFor\('guide'\)/.test(read('js/ui/screen-live.js')));
  assert(/hintsFor\('player', m\)/.test(read('js/ui/screen-player.js')));
  assert(/hintsFor\('profiles'\)/.test(read('js/ui/screen-profiles.js')));
  var app = read('js/app.js');
  assert(/app\.showKeyHelp/.test(app) && /infoMode\(cur\.name\) === 'panel'/.test(app));
  assert(/mi\.tag === 'programme'/.test(app), 'second INFO from the programme card');
  assert(/showKeyHelp\('rail'\)/.test(app));
  assert(/helpBlocked/.test(app) && /helpBlocked/.test(read('js/ui/screen-settings.js')),
    'the source form keeps INFO while its keyboard is up');
  assert(/tag: 'programme'/.test(read('js/ui/screen-live.js')));
  var settings = read('js/ui/screen-settings.js');
  assert(settings.indexOf("app.go('calibration')") > settings.indexOf('set.homeAmbientBg'),
    'calibration row appended last in Display');
  var index = read('index.html');
  assert(index.indexOf('js/core/keyhelp.js') < index.indexOf('js/ui/dom.js'));
  assert(index.indexOf('js/core/calibration.js') < index.indexOf('js/ui/screen-calibration.js'));
  assert(index.indexOf('js/ui/screen-calibration.js') < index.indexOf('js/app.js'));
});

test('calibration data is the declared visual system', function () {
  assert.deepStrictEqual(CAL.FRAMES, [0, 2.5, 5]);
  assert.deepStrictEqual(CAL.frameInset(0), { x: 0, y: 0 });
  assert.deepStrictEqual(CAL.frameInset(2.5), { x: 48, y: 27 });
  assert.deepStrictEqual(CAL.frameInset(5), { x: 96, y: 54 });
  assert.deepStrictEqual(CAL.TYPE_SCALE.map(function (s) { return s.px; }), [72, 52, 40, 32, 28, 24]);
  var css = read('css/app.css').toLowerCase();
  CAL.PALETTE.forEach(function (c) {
    var hex = c.hex === '#000000' ? '#000' : c.hex;
    assert(css.indexOf(hex) >= 0, 'palette colour not in the declared system: ' + c.hex);
    assert(I.strings.en[c.name] && I.strings.ar[c.name], 'palette name ' + c.name);
  });
  CAL.TYPE_SCALE.forEach(function (s) {
    assert(I.strings.en[s.role] && I.strings.ar[s.role], 'type role ' + s.role);
  });
  // The black ramp only ever gets lighter, from true black.
  var lum = CAL.BLACK_RAMP.map(function (h) { return parseInt(h.slice(1), 16); });
  assert.strictEqual(CAL.BLACK_RAMP[0], '#000000');
  for (var i = 1; i < lum.length; i++) assert(lum[i] > lum[i - 1], 'ramp step ' + i);
  // The vocalised sample really carries diacritics and a hamza to clip.
  ['en', 'ar'].forEach(function (l) {
    var s = I.strings[l]['cal.arabicText'];
    assert(/[ً-ٰٟ]/.test(s), l + ' sample has diacritics');
    assert(s.indexOf('هَمْز') >= 0 || /[أإآ]/.test(s), l + ' sample has hamzas');
  });
  // Calibration CSS keeps the 24 px floor.
  var calCss = css.slice(css.indexOf('.cal-frame'));
  (calCss.match(/font-size:\s*(\d+)px/g) || []).forEach(function (m) {
    assert(parseInt(m.replace(/\D/g, ''), 10) >= 24, 'calibration text under the floor: ' + m);
  });
});
