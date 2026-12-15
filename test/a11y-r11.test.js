// Round 11: accessibility logic (js/ui/a11y.js) and the new settings (Reduce motion, Read focused item).
var assert = require('assert');
var test = require('node:test');
var A = require('../js/ui/a11y.js');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');
var T = require('../js/core/transfer.js');
var fs = require('fs'), path = require('path');

// Fake timers: run() fires the pending callback, as the browser would after `delay` ms.
function clock() {
  var c = { pending: null, ms: 0, set: 0, cleared: 0 };
  c.st = function (f, ms) { c.pending = f; c.ms = ms; c.set++; return c.set; };
  c.ct = function () { c.pending = null; c.cleared++; };
  c.run = function () { var f = c.pending; c.pending = null; if (f) f(); };
  return c;
}

test('clean: one line, collapsed spaces, capped with an ellipsis', function () {
  assert.strictEqual(A.clean('  BBC\n\tOne   HD  '), 'BBC One HD');
  assert.strictEqual(A.clean(null), '');
  assert.strictEqual(A.clean(undefined), '');
  assert.strictEqual(A.clean(42), '42');
  var long = new Array(300).join('x');
  var c = A.clean(long);
  assert.strictEqual(c.length, A.MAX);
  assert.strictEqual(c.charAt(c.length - 1), '…');
  assert.strictEqual(A.clean('abcdef', 4), 'abc…');
  assert.strictEqual(A.clean('مرحبا   بكم'), 'مرحبا بكم');
});

test('Announcer: speaks only once focus settles, never repeats the same text, resets', function () {
  var c = clock(), focus = 'Movie A', said = [];
  var an = new A.Announcer({ read: function () { return focus; }, write: function (t) { said.push(t); }, setTimeout: c.st, clearTimeout: c.ct });
  assert.strictEqual(c.ms, 0);
  // A held arrow key: many pokes, one announcement (the last item).
  an.poke(); focus = 'Movie B'; an.poke(); focus = 'Movie C'; an.poke();
  assert.strictEqual(c.cleared, 2);
  assert.strictEqual(c.ms, A.DELAY);
  c.run();
  assert.deepStrictEqual(said, ['Movie C']);
  // The same item again (e.g. a background refresh that kept focus): silent.
  an.poke(); c.run();
  assert.deepStrictEqual(said, ['Movie C']);
  focus = 'Movie D'; an.poke(); c.run();
  assert.deepStrictEqual(said, ['Movie C', 'Movie D']);
  // reset(): the same item is said again (a new screen).
  an.reset(); an.poke(); c.run();
  assert.deepStrictEqual(said, ['Movie C', 'Movie D', 'Movie D']);
  // Nothing focused, or a read that throws: nothing is written, no error escapes.
  focus = ''; an.poke(); c.run();
  var bad = new A.Announcer({ read: function () { throw new Error('gone'); }, write: function (t) { said.push(t); }, setTimeout: c.st, clearTimeout: c.ct });
  bad.poke(); c.run();
  assert.strictEqual(said.length, 3);
});

test('Announcer: turned off it schedules nothing and forgets; on again it speaks', function () {
  var c = clock(), said = [];
  var an = new A.Announcer({ read: function () { return 'Channel 7'; }, write: function (t) { said.push(t); }, setTimeout: c.st, clearTimeout: c.ct, delay: 10 });
  an.poke(); c.run();
  assert.deepStrictEqual(said, ['Channel 7']);
  an.setOn(false);
  var sets = c.set;
  an.poke();
  assert.strictEqual(c.set, sets, 'no timer while off');
  assert.strictEqual(an.flush(), '');
  an.setOn(true); an.poke(); c.run();
  assert.deepStrictEqual(said, ['Channel 7', 'Channel 7'], 'turned on again: says the current item');
  // stop() cancels a pending announcement.
  an.poke(); an.stop(); c.run();
  assert.strictEqual(said.length, 2);
});

test('reducedMotion: the setting, or the system preference where the engine knows it', function () {
  assert.strictEqual(A.reducedMotion(true, null), true);
  assert.strictEqual(A.reducedMotion(false, null), false);
  assert.strictEqual(A.reducedMotion(false, function () { return { matches: true }; }), true);
  assert.strictEqual(A.reducedMotion(false, function () { return { matches: false }; }), false);
  // Old engines: matchMedia answers an unknown query with no match, or may throw.
  assert.strictEqual(A.reducedMotion(false, function () { throw new Error('x'); }), false);
  assert.strictEqual(A.reducedMotion(undefined, function () { return {}; }), false);
});

test('settings: defaults, old saved data, persistence', function () {
  var store = S.makeStore(S.memoryLs());
  var lib = new L.Library(store, 'default');
  assert.strictEqual(lib.pref('reduceMotion'), false);
  assert.strictEqual(lib.pref('a11ySpeak'), true);
  lib.setPref('reduceMotion', true); lib.setPref('a11ySpeak', false); lib.flush();
  var again = new L.Library(store, 'default');
  assert.strictEqual(again.pref('reduceMotion'), true);
  assert.strictEqual(again.pref('a11ySpeak'), false);
  // Prefs saved before round 11 have neither key.
  var old = S.makeStore(S.memoryLs());
  old.set('p.default.prefs', { lang: 'ar', theme: 'contrast' });
  var ol = new L.Library(old, 'default');
  assert.strictEqual(ol.pref('reduceMotion'), false);
  assert.strictEqual(ol.pref('a11ySpeak'), true);
  assert.strictEqual(ol.theme(), 'contrast');
  clearTimeout(lib.timer); clearTimeout(again.timer); clearTimeout(ol.timer);
});

test('transfer codes carry the new settings only when changed, and check their type', function () {
  var lib = new L.Library(S.makeStore(S.memoryLs()), 'a');
  var p = T.build(lib, { prefs: true }, Date.now());
  assert(!('reduceMotion' in p.s) && !('a11ySpeak' in p.s), 'defaults are not exported');
  lib.data.prefs.reduceMotion = true; lib.data.prefs.a11ySpeak = false;
  p = T.build(lib, { prefs: true }, Date.now());
  assert.strictEqual(p.s.reduceMotion, true);
  assert.strictEqual(p.s.a11ySpeak, false);
  var x = T.parse(JSON.parse(JSON.stringify(p)), Date.now());
  var to = new L.Library(S.makeStore(S.memoryLs()), 'b');
  var res = T.merge(to, x, { parts: { prefs: true } });
  assert.deepStrictEqual(res.prefsChanged.sort(), ['a11ySpeak', 'reduceMotion']);
  assert.strictEqual(to.pref('reduceMotion'), true);
  // A wrong type is refused like any other setting.
  assert.throws(function () { T.parse({ v: 1, t: 0, s: { reduceMotion: 'yes' } }, Date.now()); });
  clearTimeout(lib.timer); clearTimeout(to.timer);
});

test('markup: live region, script order, dialog roles, CSS rules without custom properties', function () {
  var root = path.join(__dirname, '..');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(/<div id="a11yLive" class="sr-only" role="status" aria-live="polite" aria-atomic="true"><\/div>/.test(html));
  var dom = html.indexOf('src="js/ui/dom.js"'), a11y = html.indexOf('src="js/ui/a11y.js"'), app = html.indexOf('src="js/app.js"');
  assert(dom > 0 && a11y > dom && app > a11y, 'a11y.js after dom.js, before app.js');
  var comp = fs.readFileSync(path.join(root, 'js/ui/components.js'), 'utf8');
  assert.strictEqual((comp.match(/dialogLayer\(opts\.title\)/g) || []).length, 4, 'menu, pin, prompt and timeEntry (Go to time) are ARIA dialogs');
  var css = fs.readFileSync(path.join(root, 'css/app.css'), 'utf8');
  assert(/\.reduce-motion \*[^{]*\{[^}]*transition: none !important/.test(css));
  assert(/\.reduce-motion \.card\.focused[^{]*\{[^}]*transform: none/.test(css));
  assert(css.indexOf('var(--') < 0);
  var info = JSON.parse(fs.readFileSync(path.join(root, 'appinfo.json'), 'utf8'));
  assert.strictEqual(info.accessibility.supportsAudioGuidance, true);
});
