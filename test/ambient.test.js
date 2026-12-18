// Ambient idle screen (js/core/ambient.js): the gates, the burn-in shift, the
// info cleaning, and source guards on the wiring (js/app.js, screens, settings).
var test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
var AMB = require('../js/core/ambient.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }

function okState() {
  return { pref: true, tier: 'modern', reducedMotion: false, highContrast: false,
    cinema: false, playing: false, modal: false, screen: 'home', idleMs: AMB.IDLE_MS };
}

test('eligible: three idle minutes on a browsing screen, modern tier, setting on', function () {
  assert.strictEqual(AMB.IDLE_MS, 180000);
  assert.strictEqual(AMB.eligible(okState()), true);
  var s = okState(); s.idleMs = AMB.IDLE_MS - 1;
  assert.strictEqual(AMB.eligible(s), false, 'not before three minutes');
  s = okState(); s.pref = undefined;
  assert.strictEqual(AMB.eligible(s), true, 'old saved data has no key and reads as on');
  ['home', 'movies', 'series', 'detail', 'mylist', 'collection', 'similar', 'franchise', 'person']
    .forEach(function (name) {
      var x = okState(); x.screen = name;
      assert.strictEqual(AMB.eligible(x), true, name);
    });
});

test('eligible: every gate closes it', function () {
  [['pref', false], ['tier', 'compat'], ['reducedMotion', true], ['highContrast', true],
   ['cinema', true], ['playing', true], ['modal', true]].forEach(function (kv) {
    var s = okState(); s[kv[0]] = kv[1];
    assert.strictEqual(AMB.eligible(s), false, kv[0]);
  });
  ['player', 'live', 'guide', 'settings', 'profiles', 'source', 'search', 'health',
   'calibration', 'transfer', 'insights', 'sportsguide', 'welcome', '', undefined]
    .forEach(function (name) {
      var s = okState(); s.screen = name;
      assert.strictEqual(AMB.eligible(s), false, 'never on ' + name);
    });
  assert.strictEqual(AMB.eligible(null), false);
  assert.strictEqual(AMB.eligible(), false);
});

test('shift: five nearby offsets, stepping each minute, wrapping both ways', function () {
  var seen = {};
  for (var m = 0; m < 5; m++) {
    var s = AMB.shift(m);
    assert(Math.abs(s.x) <= 28 && Math.abs(s.y) <= 20, 'small steps only');
    seen[s.x + ',' + s.y] = 1;
  }
  assert.strictEqual(Object.keys(seen).length, 5, 'five distinct resting places');
  assert.deepStrictEqual(AMB.shift(5), AMB.shift(0));
  assert.deepStrictEqual(AMB.shift(-1), AMB.shift(4));
  assert.deepStrictEqual(AMB.shift('junk'), AMB.shift(0));
});

test('cleanInfo: real data only, nothing invented', function () {
  assert.strictEqual(AMB.cleanInfo(null), null);
  assert.strictEqual(AMB.cleanInfo({}), null);
  assert.strictEqual(AMB.cleanInfo({ art: '', title: '  ', sub: 'x' }), null);
  assert.deepStrictEqual(AMB.cleanInfo({ art: 'a.jpg', title: '  Film  Name ', sub: ' S1 E2 ' }),
    { art: 'a.jpg', title: 'Film Name', sub: 'S1 E2' });
  assert.deepStrictEqual(AMB.cleanInfo({ art: 'a.jpg', sub: 'orphan' }),
    { art: 'a.jpg', title: '', sub: '' }, 'a sub-line never stands without its title');
  assert.deepStrictEqual(AMB.cleanInfo({ title: 'Only a title' }),
    { art: '', title: 'Only a title', sub: '' });
  assert.deepStrictEqual(AMB.cleanInfo({ art: 42, title: {} }), null, 'junk types drop out');
});

test('module: no DOM, no fetch, ES5; loaded before the screens', function () {
  var core = read('js/core/ambient.js');
  assert(!/document\.|new Image|XMLHttpRequest|fetch\(|createElement/.test(core), 'pure logic');
  var index = read('index.html');
  assert(index.indexOf('js/core/ambient.js') > index.indexOf('js/core/atmosphere.js'));
  assert(index.indexOf('js/core/ambient.js') < index.indexOf('js/ui/screens-browse.js'));
});

test('wiring: checkIdle asks the pure gate; wake keys are swallowed by the saver contract', function () {
  var app = read('js/app.js');
  assert(/ITV\.ambient\.eligible\(/.test(app), 'the decision lives in the pure module');
  assert(/ambientInfo/.test(app), 'the top screen reports what it shows');
  assert(/if \(saverOn\) \{ hideSaver\(\); e\.preventDefault\(\); e\.stopPropagation\(\); return; \}/.test(app),
    'the first key only wakes, exactly as the plain screensaver');
  assert(!/kenBurns|Ken Burns.*scale|transform: scale/.test(app), 'no Ken Burns before the F3 measurements');
  var settings = read('js/ui/screen-settings.js');
  assert(/set\.ambientIdle/.test(settings) && /ambientIdle/.test(settings), 'Settings > Display row');
  var lib = read('js/core/library.js');
  assert(/ambientIdle: true/.test(lib), 'on by default, per profile');
});
