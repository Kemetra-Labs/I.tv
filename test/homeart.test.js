// Home artwork background: which picture (js/core/homeart.js), the settle-then-load-then-
// crossfade timing that keeps fast browsing from decoding a backdrop per step, suspension
// while the live channel background plays, the on-by-default preference, and the wiring.
var assert = require('assert');
var test = require('node:test');
var HA = require('../js/core/homeart.js');
var LIB = require('../js/core/library.js'), S = require('../js/storage.js');
var I = require('../js/ui/i18n.js');
var T = require('../js/core/transfer.js');
var fs = require('fs'), path = require('path');
function read(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }

// Fake timers: run(ms) fires everything due, in order, including timers armed while firing.
function fakeTimers() {
  var now = 0, seq = 0, queue = [];
  return {
    set: function (fn, ms) { var id = ++seq; queue.push({ id: id, at: now + ms, fn: fn }); return id; },
    clear: function (id) { queue = queue.filter(function (q) { return q.id !== id; }); },
    run: function (ms) {
      var until = now + ms;
      for (;;) {
        queue.sort(function (a, b) { return a.at - b.at || a.id - b.id; });
        if (!queue.length || queue[0].at > until) break;
        var q = queue.shift(); now = q.at; q.fn();
      }
      now = until;
    }
  };
}
// A scheduler whose loads are recorded and answered by hand (or at once, when auto).
function rig(auto) {
  var timers = fakeTimers(), loads = [], commits = [], waiting = {};
  var sch = new HA.Scheduler({
    timers: timers,
    load: function (url, done) {
      loads.push(url);
      if (auto != null) done(auto);
      else waiting[url] = done;
    },
    onCommit: function (url) { commits.push(url); }
  });
  return { sch: sch, timers: timers, loads: loads, commits: commits,
    answer: function (url, ok) { var d = waiting[url]; delete waiting[url]; d(ok); } };
}

test('artFor: backdrop first, poster next, channels and chips get the brand backdrop', function () {
  assert.strictEqual(HA.artFor({ kind: 'movie', backdrop: 'http://x/b.jpg', logo: 'http://x/p.jpg' }), 'http://x/b.jpg');
  assert.strictEqual(HA.artFor({ kind: 'series', logo: 'http://x/p.jpg' }), 'http://x/p.jpg');
  assert.strictEqual(HA.artFor({ kind: 'episode', logo: 'http://x/still.jpg' }), 'http://x/still.jpg');
  assert.strictEqual(HA.artFor({ kind: 'live', logo: 'http://x/logo.png' }), '', 'a channel logo is not stretched over the screen');
  assert.strictEqual(HA.artFor({ kind: 'live', backdrop: 'http://x/b.jpg', logo: 'http://x/logo.png' }), 'http://x/b.jpg',
    'a channel with a real backdrop keeps it, as the hero always did');
  assert.strictEqual(HA.artFor({ kind: 'genre', title: 'Drama' }), '');
  assert.strictEqual(HA.artFor({ kind: 'movie' }), '');
  assert.strictEqual(HA.artFor(null), '');
  // TMDB sizes match the hero's old URLs exactly, so the cache entry is shared, never a
  // second download of the same picture at another size.
  assert.strictEqual(HA.artFor({ kind: 'movie', backdrop: 'https://image.tmdb.org/t/p/original/b.jpg' }),
    'https://image.tmdb.org/t/p/w1280/b.jpg');
  assert.strictEqual(HA.artFor({ kind: 'movie', logo: 'https://image.tmdb.org/t/p/original/p.jpg' }),
    'https://image.tmdb.org/t/p/w780/p.jpg');
  // Provider URLs still pass the one safety gate.
  assert.strictEqual(HA.artFor({ kind: 'movie', backdrop: 'javascript:alert(1)' }), '');
  assert.strictEqual(HA.artFor({ kind: 'movie', logo: 'file:///etc/passwd' }), '');
});

test('enabled: on unless turned off, and never while the live channel is the picture', function () {
  assert.strictEqual(HA.enabled(true, false), true);
  assert.strictEqual(HA.enabled(undefined, false), true, 'old saved data has no key and reads as on');
  assert.strictEqual(HA.enabled(false, false), false);
  assert.strictEqual(HA.enabled(true, true), false, 'the live channel wins');
});

test('settle: fast browsing loads nothing; only the title stopped on is fetched and shown', function () {
  var r = rig(true);
  ['a', 'b', 'c', 'd'].forEach(function (u) {
    assert.strictEqual(r.sch.show('http://x/' + u + '.jpg'), 'pending');
    r.timers.run(120); // a held arrow key: each step lands well inside the settle delay
  });
  assert.deepStrictEqual(r.loads, [], 'no backdrop decoded per step');
  assert.deepStrictEqual(r.commits, []);
  r.timers.run(HA.SETTLE_MS);
  assert.deepStrictEqual(r.loads, ['http://x/d.jpg'], 'only where focus rested');
  assert.deepStrictEqual(r.commits, ['http://x/d.jpg']);
  assert.strictEqual(r.sch.current, 'http://x/d.jpg');
  // The same title again (a rebuild, a guide update): nothing reloads or fades.
  assert.strictEqual(r.sch.show('http://x/d.jpg'), 'keep');
  r.timers.run(HA.SETTLE_MS * 2);
  assert.deepStrictEqual(r.loads, ['http://x/d.jpg']);
  assert.deepStrictEqual(r.commits, ['http://x/d.jpg']);
});

test('load first: the old picture stays until the new one is ready, then one commit', function () {
  var r = rig(null);
  r.sch.show('http://x/a.jpg'); r.timers.run(HA.SETTLE_MS); r.answer('http://x/a.jpg', true);
  assert.deepStrictEqual(r.commits, ['http://x/a.jpg']);
  r.sch.show('http://x/b.jpg'); r.timers.run(HA.SETTLE_MS);
  assert.deepStrictEqual(r.loads, ['http://x/a.jpg', 'http://x/b.jpg']);
  assert.deepStrictEqual(r.commits, ['http://x/a.jpg'], 'still the old picture while b loads: no blank dip');
  r.answer('http://x/b.jpg', true);
  assert.deepStrictEqual(r.commits, ['http://x/a.jpg', 'http://x/b.jpg']);
});

test('a superseded load never commits, and returning to the shown picture cancels the pending one', function () {
  var r = rig(null);
  r.sch.show('http://x/a.jpg'); r.timers.run(HA.SETTLE_MS); r.answer('http://x/a.jpg', true);
  r.sch.show('http://x/b.jpg'); r.timers.run(HA.SETTLE_MS); // b loading
  r.sch.show('http://x/c.jpg');                              // focus moved on before b arrived
  r.answer('http://x/b.jpg', true);
  assert.deepStrictEqual(r.commits, ['http://x/a.jpg'], 'b arrived too late to matter');
  r.timers.run(HA.SETTLE_MS); r.answer('http://x/c.jpg', true);
  assert.deepStrictEqual(r.commits, ['http://x/a.jpg', 'http://x/c.jpg']);
  // Out to another title and back before it settles: the shown picture simply stays.
  r.sch.show('http://x/d.jpg'); r.timers.run(100);
  assert.strictEqual(r.sch.show('http://x/c.jpg'), 'keep');
  r.timers.run(HA.SETTLE_MS * 2);
  assert.deepStrictEqual(r.loads.filter(function (u) { return /d\.jpg/.test(u); }), [], 'd was never loaded');
  assert.deepStrictEqual(r.commits, ['http://x/a.jpg', 'http://x/c.jpg']);
});

test('a picture that fails falls back to the brand backdrop, not the previous title', function () {
  var r = rig(null);
  r.sch.show('http://x/a.jpg'); r.timers.run(HA.SETTLE_MS); r.answer('http://x/a.jpg', true);
  r.sch.show('http://x/broken.jpg'); r.timers.run(HA.SETTLE_MS); r.answer('http://x/broken.jpg', false);
  assert.deepStrictEqual(r.commits, ['http://x/a.jpg', ''], 'brand backdrop behind the new title');
  // A channel or chip (no artwork) does the same, with no load at all.
  r.sch.show('http://x/a.jpg'); r.timers.run(HA.SETTLE_MS); r.answer('http://x/a.jpg', true);
  var loads = r.loads.length;
  r.sch.show(''); r.timers.run(HA.SETTLE_MS);
  assert.strictEqual(r.loads.length, loads, 'the brand backdrop is a local file, not a load');
  assert.strictEqual(r.commits[r.commits.length - 1], '');
});

test('suspended: the live channel wins, nothing loads behind it, artwork returns after', function () {
  var r = rig(true);
  r.sch.show('http://x/a.jpg'); r.timers.run(HA.SETTLE_MS);
  assert.deepStrictEqual(r.commits, ['http://x/a.jpg']);
  r.sch.suspend();
  assert.strictEqual(r.sch.show('http://x/b.jpg'), 'suspended', 'browsing behind the channel loads no artwork');
  r.timers.run(HA.SETTLE_MS * 2);
  assert.deepStrictEqual(r.loads, ['http://x/a.jpg']);
  assert.deepStrictEqual(r.commits, ['http://x/a.jpg']);
  // The channel stops: the title focused meanwhile is what comes back.
  assert.strictEqual(r.sch.resume(), 'pending');
  r.timers.run(HA.SETTLE_MS);
  assert.deepStrictEqual(r.commits, ['http://x/a.jpg', 'http://x/b.jpg']);
  // Suspending mid-load drops that load; resuming to the shown picture reloads nothing.
  var r2 = rig(null);
  r2.sch.show('http://x/a.jpg'); r2.timers.run(HA.SETTLE_MS); r2.answer('http://x/a.jpg', true);
  r2.sch.show('http://x/b.jpg'); r2.timers.run(HA.SETTLE_MS); // b loading
  r2.sch.suspend(); r2.answer('http://x/b.jpg', true);
  assert.deepStrictEqual(r2.commits, ['http://x/a.jpg'], 'a load finishing behind the channel is dropped');
  r2.sch.show('http://x/a.jpg');
  assert.strictEqual(r2.sch.resume(), 'keep');
  assert.deepStrictEqual(r2.loads, ['http://x/a.jpg', 'http://x/b.jpg'], 'no reload of what is already shown');
});

test('stop: leaving Home cancels the pending picture; what is shown stays for the return', function () {
  var r = rig(true);
  r.sch.show('http://x/a.jpg'); r.timers.run(HA.SETTLE_MS);
  r.sch.show('http://x/b.jpg'); r.timers.run(100);
  r.sch.stop();
  r.timers.run(HA.SETTLE_MS * 2);
  assert.deepStrictEqual(r.loads, ['http://x/a.jpg'], 'nothing loads while Home is not shown');
  assert.strictEqual(r.sch.show('http://x/a.jpg'), 'keep', 'back on the same title: no reload, no fade');
});

test('preference: on by default, remembered per profile, old data reads as on', function () {
  var store = S.makeStore(S.memoryLs()), lib = new LIB.Library(store, 'default');
  assert.strictEqual(lib.pref('homeAmbientBg'), true, 'on by default: it reuses the hero picture');
  lib.setPref('homeAmbientBg', false);
  lib.flush();
  assert.strictEqual(new LIB.Library(store, 'default').pref('homeAmbientBg'), false);
  assert.strictEqual(new LIB.Library(store, 'kids').pref('homeAmbientBg'), true, 'another profile has its own choice');
  var old = S.makeStore(S.memoryLs());
  old.set('p.default.prefs', { lang: 'ar', preview: false });
  var ol = new LIB.Library(old, 'default');
  assert.strictEqual(ol.pref('homeAmbientBg'), true, 'old saved data reads as on');
  assert.strictEqual(ol.pref('preview'), false, 'other prefs intact');
  assert.strictEqual(LIB.prefOk('homeAmbientBg', false), true);
  assert.strictEqual(LIB.prefOk('homeAmbientBg', 'yes'), false, 'only a boolean is accepted from imported settings');
  clearTimeout(lib.timer); clearTimeout(ol.timer);
});

test('transfer codes carry the setting only when it is off', function () {
  var lib = new LIB.Library(S.makeStore(S.memoryLs()), 'a');
  var p = T.build(lib, { prefs: true }, Date.now());
  assert(!('homeAmbientBg' in p.s), 'the default is not exported');
  lib.data.prefs.homeAmbientBg = false;
  p = T.build(lib, { prefs: true }, Date.now());
  assert.strictEqual(p.s.homeAmbientBg, false);
  var to = new LIB.Library(S.makeStore(S.memoryLs()), 'b');
  var res = T.merge(to, T.parse(JSON.parse(JSON.stringify(p)), Date.now()), { parts: { prefs: true } });
  assert(res.prefsChanged.indexOf('homeAmbientBg') >= 0);
  assert.strictEqual(to.pref('homeAmbientBg'), false);
  clearTimeout(lib.timer); clearTimeout(to.timer);
});

test('strings: English and Arabic, naming the cost, the way out and the live channel', function () {
  ['en', 'ar'].forEach(function (l) {
    I.setLang(l);
    ['set.homeAmbientBg', 'set.homeAmbientBgNote'].forEach(function (k) {
      assert(I.t(k) && I.t(k) !== k, l + ' ' + k);
    });
  });
  I.setLang('en');
  assert(/nothing extra is downloaded/.test(I.t('set.homeAmbientBgNote')));
  assert(/Turn it off if browsing feels slow/.test(I.t('set.homeAmbientBgNote')));
  assert(/live channel/.test(I.t('set.homeAmbientBgNote')), 'the note says the channel wins');
  I.setLang('ar');
  assert(/لا يُحمَّل شيء إضافي/.test(I.t('set.homeAmbientBgNote')));
  assert(/أوقفها إذا كان التصفح بطيئًا/.test(I.t('set.homeAmbientBgNote')));
  assert(/قناة مباشرة/.test(I.t('set.homeAmbientBgNote')));
  I.setLang('en');
});

test('wiring: script order, Home-only ambient, live suspension, and the Settings row', function () {
  var html = read('index.html');
  var homebg = html.indexOf('src="js/core/homebg.js"'), homeart = html.indexOf('src="js/core/homeart.js"');
  var browse = html.indexOf('src="js/ui/screens-browse.js"');
  assert(homebg > 0 && homeart > homebg && browse > homeart, 'homeart.js loads before the screens');
  var b = read('js/ui/screens-browse.js');
  assert(/new ITV\.homeart\.Scheduler/.test(b) && /ITV\.homeart\.artFor\(item\)/.test(b), 'the hero asks homeart which picture');
  assert(/ambient: true/.test(b), 'Home opts in');
  assert.strictEqual((b.match(/ambient: true/g) || []).length, 1, 'only Home: other row screens keep the plain hero');
  assert(/syncAmbient/.test(b) && /pref\('homeAmbientBg'\)/.test(b), 'the class follows the preference on every build');
  assert(/s\.setArtSuspended\(on \|\|/.test(b), 'the live channel suspends the artwork');
  assert(/if \(!liveOn\) s\.setArtSuspended\(false\)/.test(b), 'and its stopping (or being off) brings the artwork back');
  assert(/hero\.leave\(\)/.test(b), 'leaving a row screen cancels its pending picture');
  assert(/hero-bg-on/.test(b), 'the visible layer is marked (the browser checks read it)');
  var set = read('js/ui/screen-settings.js');
  assert(/t\('set\.homeAmbientBg'\)/.test(set), 'Settings can turn it off');
  assert(set.indexOf("t('cinema.label')") < set.indexOf("t('set.homeAmbientBg')"), 'appended after Cinema mode in Display');
});

test('css: full frame dimmed under the rows, mirrored, themes kept, live channel wins', function () {
  var css = read('css/app.css');
  assert(/\.scr-home\.ambient-on \.hero \{ height: 1080px; \}/.test(css), 'the hero stretches over the whole frame');
  assert(/\.scr-home\.ambient-on \.hero-bg \{ width: 1920px; height: 1080px; opacity: \.5; \}/.test(css), 'dimmed picture');
  assert(/\.scr-home\.ambient-on \.hero-shade \{ height: 1080px;[^}]*linear-gradient\(0deg, rgba\(0,0,0,\.96\)/.test(css),
    'a strong bottom scrim keeps the rows readable');
  assert(/\[dir=rtl\] \.scr-home\.ambient-on \.hero-shade/.test(css), 'the reading-side scrim mirrors in Arabic');
  assert(/\.scr-home\.ambient-on \.hero-text \{ bottom: 630px; \}/.test(css), 'hero text keeps its exact place');
  assert(/\.scr-home\.ambient-on\.hero-on \.hero-bg \{ opacity: \.85; \}/.test(css), 'the spotlight brings the picture forward');
  assert(/transition: opacity \.45s/.test(css), 'opacity-only crossfade, in step with homeart.FADE_MS');
  assert.strictEqual(HA.FADE_MS, 450);
  assert(/\.theme-midnight \.scr-home\.ambient-on \.hero-shade/.test(css), 'Midnight keeps its tint');
  assert(/\.theme-contrast \.scr-home\.ambient-on \.hero-bg \{ opacity: \.18; \}/.test(css), 'High contrast keeps it faint');
  assert(/\.scr-home\.ambient-on\.live-bg \.hero \{ height: 560px; \}/.test(css), 'the live channel restores the plain hero geometry');
  assert(/\.scr-home\.ambient-on\.live-bg \.hero-bg \{[^}]*opacity: 0; \}/.test(css), 'and the artwork steps aside for the picture');
  assert(css.indexOf('var(--') < 0, 'no custom properties, as everywhere in this stylesheet');
});
