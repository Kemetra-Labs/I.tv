// Expanding focus card («كارت التركيز المتوسع», visual package 2): the pure
// settle / cancel / guard / content logic (js/core/focuscard.js), plus source
// guards pinning the wiring (Rows + Grid beside the halo, dialog collapse, the
// CSS transform/opacity-only treatment and its guard twins, no new request).
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var FC = require('../js/core/focuscard.js');
function read(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }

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
function rig() {
  var timers = fakeTimers(), events = [];
  var ctl = new FC.Controller({
    timers: timers,
    show: function (p) { events.push('show:' + p); },
    hide: function (p) { events.push('hide:' + p); }
  });
  return { ctl: ctl, timers: timers, events: events };
}

test('timing: settles after the halo and Focus Preview, glides in 320 ms', function () {
  assert.strictEqual(FC.SETTLE_MS, 550);
  assert(FC.SETTLE_MS > 500, 'after focusmeta 500 ms rest');
  assert.strictEqual(FC.EXPAND_MS, 320);
});

test('eligibleKind: titles expand, live logos and chips never do', function () {
  ['movie', 'series', 'episode'].forEach(function (k) { assert.strictEqual(FC.eligibleKind(k), true, k); });
  ['live', 'genre', '', undefined, null].forEach(function (k) { assert.strictEqual(FC.eligibleKind(k), false, String(k)); });
});

test('enabled: modern tier only, and every guard turns it off alone', function () {
  var on = { tier: 'modern', highContrast: false, cinema: false, reducedMotion: false, liveBg: false, belt: false, modal: false };
  assert.strictEqual(FC.enabled(on), true);
  assert.strictEqual(FC.enabled({ tier: 'compat' }), false, 'compatibility floor stays plain');
  assert.strictEqual(FC.enabled({}), false, 'unknown tier is compat, the safe side');
  assert.strictEqual(FC.enabled(null), false);
  ['highContrast', 'cinema', 'reducedMotion', 'liveBg', 'belt', 'modal'].forEach(function (guard) {
    var st = { tier: 'modern' }; st[guard] = true;
    assert.strictEqual(FC.enabled(st), false, guard);
  });
});

test('content: real backdrop / rating / year / story only, nothing invented', function () {
  var c = FC.content({ kind: 'movie', backdrop: 'https://x/b.jpg', rating: 8.26, year: 2024 }, '  A  story\n here. ');
  assert.deepStrictEqual(c, { backdrop: 'https://x/b.jpg', rating: '\u2605 8.3', year: '2024', plot: 'A story here.' });
  assert.strictEqual(FC.content({ kind: 'movie' }, ''), null, 'nothing real: no panel');
  assert.strictEqual(FC.content({ kind: 'movie', rating: 0, year: 2024 }, ''), null, 'year alone is not a panel');
  assert.strictEqual(FC.content({ kind: 'movie', rating: 11 }, ''), null, 'rating over 10 is noise');
  assert.strictEqual(FC.content({ kind: 'movie', rating: 'x' }, ''), null);
  assert.strictEqual(FC.content({ kind: 'live', backdrop: 'https://x/b.jpg', rating: 9 }, 'plot'), null, 'live never');
  assert.strictEqual(FC.content({ kind: 'movie', unavailable: true, rating: 9 }, ''), null);
  assert.strictEqual(FC.content(null, 'plot'), null);
  var plotOnly = FC.content({ kind: 'series', year: 1800 }, 'Only a story.');
  assert.strictEqual(plotOnly.year, '', 'implausible year stays missing');
  assert.strictEqual(plotOnly.rating, '');
  var long = FC.content({ kind: 'movie' }, new Array(400).join('x'));
  assert.strictEqual(long.plot.length, FC.PLOT_MAX, 'story capped for two lines');
});

test('shiftFor / originFor: neighbours clear the overlap, edges grow inward', function () {
  assert.strictEqual(FC.shiftFor(0), 0);
  assert.strictEqual(FC.shiftFor(1), 38);
  assert.strictEqual(FC.shiftFor(-1), 38);
  assert.strictEqual(FC.shiftFor(2), 18);
  assert.strictEqual(FC.shiftFor(3), 0);
  assert.strictEqual(FC.originFor(0, 5, false), 'left center');
  assert.strictEqual(FC.originFor(4, 5, false), 'right center');
  assert.strictEqual(FC.originFor(2, 5, false), 'center');
  assert.strictEqual(FC.originFor(0, 5, true), 'right center', 'RTL mirrors the outer edge');
  assert.strictEqual(FC.originFor(4, 5, true), 'left center');
  assert.strictEqual(FC.originFor(0, 1, false), 'center');
});

test('controller: expands only after the settle, moving on cancels the pending', function () {
  var r = rig();
  assert.strictEqual(r.ctl.focus('a', 'A', true), 'pending');
  r.timers.run(FC.SETTLE_MS - 1);
  assert.deepStrictEqual(r.events, [], 'not yet');
  assert.strictEqual(r.ctl.focus('b', 'B', true), 'pending', 'focus moved before the settle');
  r.timers.run(FC.SETTLE_MS);
  assert.deepStrictEqual(r.events, ['show:B'], 'only the title stopped on expands');
  assert.strictEqual(r.ctl.shown('b'), true);
  assert.strictEqual(r.ctl.focus('b', 'B', true), 'keep', 're-renders never restart it');
  r.timers.run(5000);
  assert.deepStrictEqual(r.events, ['show:B']);
});

test('controller: a shown expansion collapses at once when focus moves', function () {
  var r = rig();
  r.ctl.focus('a', 'A', true); r.timers.run(FC.SETTLE_MS);
  assert.strictEqual(r.ctl.focus('b', 'B', true), 'pending');
  assert.deepStrictEqual(r.events, ['show:A', 'hide:A'], 'collapsed immediately, not after a fade');
  assert.strictEqual(r.ctl.shown('a'), false);
});

test('controller: guard closing (belt / dialog / theme) collapses and cancels', function () {
  var r = rig();
  r.ctl.focus('a', 'A', true); r.timers.run(FC.SETTLE_MS);
  assert.strictEqual(r.ctl.focus('a', 'A', false), 'off');
  assert.deepStrictEqual(r.events, ['show:A', 'hide:A']);
  var r2 = rig();
  r2.ctl.focus('a', 'A', true);
  assert.strictEqual(r2.ctl.focus('a', 'A', false), 'off', 'pending cancelled by the belt');
  r2.timers.run(5000);
  assert.deepStrictEqual(r2.events, []);
});

test('controller: off() is blur / leave / dialog; rebuild transfers at once', function () {
  var r = rig();
  r.ctl.focus('a', 'A', true); r.timers.run(FC.SETTLE_MS);
  assert.strictEqual(r.ctl.focus('a', 'A2', true), 'transfer', 'same title, new card');
  assert.deepStrictEqual(r.events, ['show:A', 'hide:A', 'show:A2']);
  assert.strictEqual(r.ctl.off(), 'off');
  assert.deepStrictEqual(r.events, ['show:A', 'hide:A', 'show:A2', 'hide:A2']);
  assert.strictEqual(r.ctl.focus(null, null, true), 'off');
  var r2 = rig();
  r2.ctl.focus('a', 'A', true);
  assert.strictEqual(r2.ctl.focus('a', 'A2', true), 'wait', 'rebuilt while waiting');
  r2.timers.run(FC.SETTLE_MS);
  assert.deepStrictEqual(r2.events, ['show:A2'], 'expands the card on screen');
});

/* ---------------- source guards ---------------- */

test('wiring: loaded before dom/components, Rows + Grid sync beside the halo', function () {
  var index = read('index.html');
  assert(index.indexOf('js/core/focuscard.js') > 0, 'script included');
  assert(index.indexOf('js/core/focuscard.js') < index.indexOf('js/ui/dom.js'), 'core before ui');
  var comp = read('js/ui/components.js');
  assert((comp.match(/attachDecor\(this\)/g) || []).length === 2, 'halo + expansion controllers per component');
  assert(/expanders\.push\(owner\)/.test(comp), 'Rows and Grid register for dialog collapse');
  assert(/st\.belt = owner\.motion\.belt\(\)/.test(comp), 'belt guard read live');
  assert(/st\.modal = isOpen\(\)/.test(comp), 'dialog guard read live');
  assert((comp.match(/collapseExpansions\(\);/g) || []).length >= 4, 'every dialog opening collapses');
  assert(/resyncExpansions\(\)/.test(comp), 'dialog close re-syncs the resting card');
  assert(/halo\.focus\(p\.key, p\.card, false\)/.test(comp), 'expansion replaces the halo on its card');
  assert(/expand\.shown\(key\)/.test(comp), 'halo kept off the expanded key');
  var scr = read('js/ui/screens-browse.js');
  assert(/rows\.syncHalo\(\); \} \/\/ the expanded card/.test(scr), 'Focus Preview landing refreshes the panel');
});

test('drawing: transform/opacity only, panel absolute and pointer-transparent', function () {
  var css = read('css/app.css');
  assert(/\.card\.focused\.card-expanded \{[^}]*scale\(1\.22\)/.test(css), 'poster growth');
  assert(/\.card-wide\.focused\.card-expanded \{[^}]*scale\(1\.14\)/.test(css), 'wide growth');
  assert(/\.card-expand \{[^}]*position: absolute;[^}]*pointer-events: none;/.test(css), 'panel overlays, never layouts');
  assert(/\.card-expand-plot \{[^}]*max-height: 66px; overflow: hidden;/.test(css), 'two story lines');
  ['theme-contrast', 'reduce-motion', 'cinema', 'live-bg', 'belt'].forEach(function (g) {
    assert(new RegExp('\\.' + g + ' \\.card-expand').test(css), g + ' CSS twin hides the panel');
  });
  assert(!/\.card-expand[^{]*\{[^}]*(filter|blur)/.test(css), 'no blur/filter');
  var dom = read('js/ui/dom.js');
  assert(/artUrl\(content\.backdrop, 'w1280'\)/.test(dom), "backdrop is the hero's exact URL");
  assert(/loadImage\(url, IQ\.FOCUSED, IQ\.BACKDROP_MAX_PX/.test(dom), 'through the queue at the focused tier');
  assert(/aria-hidden/.test(dom.slice(dom.indexOf('function showExpand'), dom.indexOf('function hideExpand'))), 'decorative beside the hero');
  var core = read('js/core/focuscard.js');
  assert(!/fetch|XMLHttpRequest|enrich/.test(core.replace(/\/\*[\s\S]*?\*\//g, '')), 'no new request from the pure logic');
});
