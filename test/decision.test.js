// One-decision hero (creative council idea 2): declared priority, honest-signal
// validation, alternatives and the spotlight fallback, plus the wiring that puts the
// written reason, the big Play and the two "Or this?" alternatives on Home.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var DEC = require('../js/core/decision.js');
var I = require('../js/ui/i18n.js');

var NOW = 1766000000000;
function m(id, extra) { var o = { id: id, kind: 'movie', title: id }; for (var k in extra || {}) o[k] = extra[k]; return o; }
function ser(id, extra) { var o = m(id, extra); o.kind = 'series'; return o; }
function ep(id, sid, extra) { var o = m(id, extra); o.kind = 'episode'; o.seriesId = sid; return o; }
function ch(id) { return { id: id, kind: 'live', title: id }; }
function decide(cands, opts) { opts = opts || {}; opts.now = NOW; return DEC.decide(cands, opts); }

test('no honest signal: null, so the plain spotlight stands', function () {
  assert.strictEqual(decide([]), null);
  assert.strictEqual(decide(null), null);
  // Spotlight picks alone never become the decision.
  assert.strictEqual(decide([{ item: m('a'), signal: 'spotlight' }, { item: m('b'), signal: 'spotlight' }]), null);
  // Unknown signals and unavailable titles claim nothing.
  assert.strictEqual(decide([{ item: m('a'), signal: 'because' }]), null);
  assert.strictEqual(decide([{ item: m('a', { unavailable: true }), signal: 'continue', posSec: 60, remainingSec: 600 }]), null);
});

test('declared priority: reminder, favorite soon, almost done, next, new, continue', function () {
  var d = decide([
    { item: m('cont'), signal: 'continue', posSec: 600, remainingSec: 5400, ts: NOW },
    { item: ser('new'), signal: 'newEpisode', addedMs: NOW - 3600000 },
    { item: ep('e2', 's1'), signal: 'nextEpisode', ts: NOW },
    { item: m('almost'), signal: 'continue', posSec: 5400, remainingSec: 18 * 60, ts: NOW - 86400000 },
    { item: ch('fav'), signal: 'favSoon', start: NOW + 10 * 60000, stop: NOW + 70 * 60000, prog: { title: 'Match' } },
    { item: ch('rem'), signal: 'reminder', start: NOW + 40 * 60000, stop: NOW + 100 * 60000, prog: { title: 'Film' } }
  ]);
  assert.strictEqual(d.main.item.id, 'rem');
  assert.deepStrictEqual(d.alternatives.map(function (e) { return e.item.id; }), ['fav', 'almost']);
  assert.strictEqual(d.main.minutes, 40);
  assert.strictEqual(d.alternatives[0].minutes, 10);
  assert.strictEqual(d.alternatives[1].signal, 'almostDone'); // promoted from plain continue
  assert.strictEqual(d.alternatives[1].minutes, 18);

  // Without the time-critical pair, almost-done beats next/new/continue however recent.
  d = decide([
    { item: m('cont'), signal: 'continue', posSec: 600, remainingSec: 5400, ts: NOW },
    { item: ser('new'), signal: 'newEpisode', addedMs: NOW - 3600000 },
    { item: ep('e2', 's1'), signal: 'nextEpisode', ts: NOW },
    { item: m('almost'), signal: 'almostDone', posSec: 5400, remainingSec: 25 * 60, ts: NOW - 86400000 }
  ]);
  assert.deepStrictEqual([d.main].concat(d.alternatives).map(function (e) { return e.item.id; }), ['almost', 'e2', 'new']);
});

test('inside a tier: soonest start, fewest minutes left, most recent activity', function () {
  var d = decide([
    { item: m('a'), signal: 'almostDone', posSec: 100, remainingSec: 29 * 60, ts: NOW },
    { item: m('b'), signal: 'almostDone', posSec: 100, remainingSec: 5 * 60, ts: NOW - 999999 },
    { item: m('c'), signal: 'continue', posSec: 100, remainingSec: 7200, ts: NOW - 1000 },
    { item: m('d'), signal: 'continue', posSec: 100, remainingSec: 7200, ts: NOW }
  ]);
  assert.deepStrictEqual([d.main].concat(d.alternatives).map(function (e) { return e.item.id; }), ['b', 'a', 'd']);
  d = decide([
    { item: ch('x'), signal: 'favSoon', start: NOW + 25 * 60000, stop: NOW + 85 * 60000, prog: { title: 'X' } },
    { item: ch('y'), signal: 'favSoon', start: NOW + 5 * 60000, stop: NOW + 65 * 60000, prog: { title: 'Y' } }
  ]);
  assert.strictEqual(d.main.item.id, 'y');
});

test('dishonest facts are dropped, never repaired', function () {
  // A favorite programme in two hours is not "soon"; a reminder beyond the hour waits.
  assert.strictEqual(decide([{ item: ch('a'), signal: 'favSoon', start: NOW + 120 * 60000, stop: NOW + 180 * 60000, prog: {} }]), null);
  assert.strictEqual(decide([{ item: ch('a'), signal: 'reminder', start: NOW + 61 * 60000, stop: NOW + 121 * 60000, prog: {} }]), null);
  // A programme that already ended, a title never started, an "almost done" with an hour left.
  assert.strictEqual(decide([{ item: ch('a'), signal: 'reminder', start: NOW - 7200000, stop: NOW - 3600000, prog: {} }]), null);
  assert.strictEqual(decide([{ item: m('a'), signal: 'continue', posSec: 0, remainingSec: 600 }]), null);
  assert.strictEqual(decide([{ item: m('a'), signal: 'almostDone', posSec: 600, remainingSec: 3600 }]), null);
  // A new episode from last month, or dated in the future, is not new.
  assert.strictEqual(decide([{ item: ser('a'), signal: 'newEpisode', addedMs: NOW - 30 * 86400000 }]), null);
  assert.strictEqual(decide([{ item: ser('a'), signal: 'newEpisode', addedMs: NOW + 86400000 }]), null);
  // Live channels cannot claim title signals and titles cannot claim programme signals.
  assert.strictEqual(decide([{ item: ch('a'), signal: 'continue', posSec: 60, remainingSec: 60 }]), null);
  assert.strictEqual(decide([{ item: m('a'), signal: 'favSoon', start: NOW + 600000, stop: NOW + 3600000, prog: {} }]), null);
  // A reminder that just fired (started, still on) is a decision with 0 minutes.
  var d = decide([{ item: ch('a'), signal: 'reminder', start: NOW - 60000, stop: NOW + 3540000, prog: { title: 'Now' } }]);
  assert.strictEqual(d.main.minutes, 0);
});

test('a favorite programme 31-60 minutes away never outranks watching something now', function () {
  var d = decide([
    { item: ch('fav'), signal: 'favSoon', start: NOW + 45 * 60000, stop: NOW + 105 * 60000, prog: { title: 'Later' } },
    { item: m('cont'), signal: 'continue', posSec: 600, remainingSec: 5400, ts: NOW }
  ]);
  assert.strictEqual(d.main.item.id, 'cont');
  assert.strictEqual(d.alternatives[0].signal, 'favLater');
  assert.strictEqual(d.alternatives[0].minutes, 45);
});

test('alternatives: next distinct titles, spotlight fills, one entry per series/group', function () {
  var d = decide([
    { item: ep('e5', 's1'), signal: 'almostDone', posSec: 2400, remainingSec: 600, ts: NOW },
    { item: ser('s1'), signal: 'newEpisode', addedMs: NOW - 3600000 }, // same series: dropped
    { item: m('v1', { _g: 'g1' }), signal: 'spotlight', rank: 0 },
    { item: m('v2', { _g: 'g1' }), signal: 'spotlight', rank: 1 }, // same version group: dropped
    { item: m('other'), signal: 'spotlight', rank: 2 }
  ]);
  assert.strictEqual(d.main.item.id, 'e5');
  assert.deepStrictEqual(d.alternatives.map(function (e) { return e.item.id; }), ['v1', 'other']);
  // Fewer than two alternatives when nothing else exists; zero when asked.
  d = decide([{ item: m('only'), signal: 'continue', posSec: 60, remainingSec: 5400, ts: NOW }]);
  assert.deepStrictEqual(d.alternatives, []);
  d = decide([{ item: m('a'), signal: 'continue', posSec: 60, remainingSec: 5400, ts: NOW },
    { item: m('b'), signal: 'spotlight' }], { alternatives: 0 });
  assert.deepStrictEqual(d.alternatives, []);
});

test('reason strings exist in both languages and Arabic minutes agree', function () {
  ['decision.label', 'decision.orThis', 'decision.watchChannel', 'decision.almost', 'decision.continue',
   'decision.nextEp', 'decision.newEp', 'decision.updated', 'decision.favNow', 'decision.reminderNow'].forEach(function (k) {
    assert(I.strings.en[k] && I.strings.ar[k], k + ' in en + ar');
  });
  I.setLang('ar');
  assert.strictEqual(I.plural('decision.startsIn', 1, { p: 'ماتش' }), 'على قناتك المفضلة بعد دقيقة واحدة: «ماتش»');
  assert.strictEqual(I.plural('decision.startsIn', 2, { p: 'ماتش' }), 'على قناتك المفضلة بعد دقيقتين: «ماتش»');
  assert.strictEqual(I.plural('decision.startsIn', 10, { p: 'ماتش' }), 'على قناتك المفضلة بعد 10 دقائق: «ماتش»');
  assert.strictEqual(I.plural('decision.reminderStarts', 45, { p: 'فيلم' }), 'تذكيرك يبدأ بعد 45 دقيقةً: «فيلم»');
  assert.strictEqual(I.strings.ar['decision.orThis'], 'أو ده؟');
  I.setLang('en');
  assert.strictEqual(I.plural('decision.startsIn', 10, { p: 'Match' }), 'On your favorite channel in 10 min: "Match"');
});

test('wiring: script loaded, reason + alternatives rendered, no cycling while focused', function () {
  function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }
  assert(read('index.html').indexOf('js/core/decision.js') >= 0, 'decision.js is loaded');
  var browse = read('js/ui/screens-browse.js');
  assert(browse.indexOf('ITV.decision.decide') >= 0, 'Home grades candidates through the pure module');
  assert(browse.indexOf('homeDecision(app, spotlight) || spotlight') >= 0, 'no signal keeps the plain spotlight');
  assert(browse.indexOf("'hero-reason'") >= 0, 'the written reason is rendered on the card');
  assert(browse.indexOf("t('decision.orThis')") >= 0, 'alternatives are named "Or this?" buttons');
  assert(browse.indexOf('entry.decision ? 1 : feat.length') >= 0, 'no position dots in decision mode');
  assert(/feat\[fIdx\] && feat\[fIdx\]\.decision\) return UI\.hdir\(k\) > 0/.test(browse),
    'past the last action the decision card stays put (no rotation while focused)');
  var css = read('css/app.css');
  assert(/\.hero-text\.hero-decision \{ width: 1500px; \}/.test(css), 'the decision card is huge');
  assert(/\.btn-big \{[^}]*height: 92px/.test(css), 'the Play button is big');
  // Deferred by the council until device measurement: none of them ride along.
  assert(!/kenburns|ken-burns/i.test(browse + css), 'no Ken Burns');
});
