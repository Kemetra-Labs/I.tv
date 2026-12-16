/*
 * Connection budget (owner's numbers, 2026-12-16): 5 attempts per live source with
 * 2/4/8/16 s waits, 10 attempts per play in total across alternates, then stop with a
 * clear message. Attempts count the first try. The viewer's own setting (3/5/8 per
 * source) is respected, but the total cap governs. Stable playing refills the budget;
 * flapping does not. Auto-quality switches spend from it and never exceed it.
 */
var assert = require('assert');
var P = require('../js/player/engine.js');
var U = require('../js/core/util.js');
var I = require('../js/ui/i18n.js');
var test = require('node:test');

function FakeAdapter() { this.loads = []; this.stops = 0; this.pos = 0; this.dur = 3600; this.isPaused = false; this.onEvent = function () {}; }
FakeAdapter.prototype.load = function (url, start, session) { this.loads.push({ url: url, start: start, at: Date.now() }); this.session = session; this.pos = start || 0; };
FakeAdapter.prototype.play = function () { this.isPaused = false; this.onEvent('playing', null, this.session); };
FakeAdapter.prototype.pause = function () { this.isPaused = true; this.onEvent('paused', null, this.session); };
FakeAdapter.prototype.seek = function (s) { this.pos = s; };
FakeAdapter.prototype.stop = function () { this.stops++; };
FakeAdapter.prototype.position = function () { return this.pos; };
FakeAdapter.prototype.duration = function () { return this.dur; };
FakeAdapter.prototype.paused = function () { return this.isPaused; };
FakeAdapter.prototype.audioTracks = function () { return []; };
FakeAdapter.prototype.textTracks = function () { return []; };
FakeAdapter.prototype.selectAudio = function () {}; FakeAdapter.prototype.selectText = function () {};
FakeAdapter.prototype.setAspect = function () {}; FakeAdapter.prototype.setRect = function () {};

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function urls(a) { return a.loads.map(function (l) { return l.url; }); }
// Scaled-down waits (5/10/20/40 ms stand in for 2/4/8/16 s); no stable refill unless asked.
var fast = { startTimeoutMs: 5000, stallTimeoutMs: 5000, backoffBaseMs: 5, backoffCapMs: 40, stableResetMs: 60000 };
// Fail every load the moment it starts until the engine gives up.
async function driveToError(a, e) {
  for (var i = 0; i < 200 && e.state !== 'error'; i++) {
    if (e.state === 'loading' || e.state === 'playing' || e.state === 'buffering') a.onEvent('error', 'network');
    await wait(5);
  }
  assert.strictEqual(e.state, 'error', 'the engine stopped instead of trying forever');
}

test('the approved numbers are the defaults', function () {
  assert.strictEqual(P.DEFAULTS.liveAttempts, 5, '5 attempts per channel');
  assert.strictEqual(P.DEFAULTS.maxAttemptsPerPlay, 10, '10 attempts per play in total');
  assert.deepStrictEqual([0, 1, 2, 3].map(function (n) {
    return U.backoff(n, P.DEFAULTS.backoffBaseMs, P.DEFAULTS.backoffCapMs);
  }), [2000, 4000, 8000, 16000], 'waits of 2, 4, 8 then 16 seconds between the 5 attempts');
  // A legacy reconnect count keeps its old meaning (first try + that many more).
  assert.strictEqual(P.validate(P.DEFAULTS, { liveRetries: 5 }).liveAttempts, 6);
  assert.strictEqual(P.validate(P.DEFAULTS, { liveAttempts: 5, liveRetries: 8 }).liveAttempts, 5, 'the new name wins');
});

test('per-source cap, alternate, then the total cap stops the play with a capped diag', async function () {
  var a = new FakeAdapter(), e = new P.Engine(a, fast), errors = [], retries = 0, diags = [];
  e.on('error', function (c) { errors.push(c); });
  e.on('retry', function () { retries++; });
  e.on('diag', function (d) { diags.push(d); });
  e.play({ id: 'dead', kind: 'live', url: 'u1' }, { urls: ['u1', 'u2', 'u3', 'u4', 'u5'] });
  await driveToError(a, e);
  assert.deepStrictEqual(urls(a), ['u1', 'u1', 'u1', 'u1', 'u1', 'u2', 'u2', 'u2', 'u2', 'u2'],
    '5 attempts on the first source, 5 on the alternate, and the third copy is never opened');
  assert.strictEqual(retries, 8, '4 reconnects per source');
  assert.deepStrictEqual(errors, ['network'], 'one final error');
  var last = diags[diags.length - 1];
  assert.strictEqual(last.action, 'fail');
  assert.strictEqual(last.capped, true, 'the budget is what stopped the play');
  assert.strictEqual(last.totalAttempts, 10);
  assert.strictEqual(last.maxTotalAttempts, 10);
  // Nothing more happens on its own, however late an event arrives.
  a.onEvent('error', 'network');
  await wait(60);
  assert.strictEqual(a.loads.length, 10, 'no eleventh connection');
  // Try Again is the viewer's action: a fresh budget.
  e.retry();
  assert.strictEqual(a.loads.length, 11);
  assert.strictEqual(e.totalAttempts, 1);
  e.stop();
});

test('the waits between attempts grow 1x, 2x, 4x, 8x', async function () {
  var a = new FakeAdapter();
  var e = new P.Engine(a, { startTimeoutMs: 5000, stallTimeoutMs: 5000, backoffBaseMs: 20, backoffCapMs: 160, stableResetMs: 60000 });
  e.play({ id: 'slow', kind: 'live', url: 'only' });
  await driveToError(a, e);
  assert.strictEqual(a.loads.length, 5, 'one source, 5 attempts, then the error');
  assert.strictEqual(e.lastDiag.capped, false, 'the source ran out, not the budget');
  var gaps = [];
  for (var i = 1; i < a.loads.length; i++) gaps.push(a.loads[i].at - a.loads[i - 1].at);
  [20, 40, 80, 160].forEach(function (want, i) {
    assert(gaps[i] >= want - 5 && gaps[i] < want + 250,
      'wait ' + (i + 1) + ' is about ' + want + ' ms (scaled 2/4/8/16 s), got ' + gaps[i]);
  });
});

test('the viewer setting is respected per source, the total cap still governs', async function () {
  // 8 chosen: 8 on the first source, only 2 left for the alternate, third never opened.
  var a = new FakeAdapter(), e = new P.Engine(a, Object.assign({}, fast, { liveAttempts: 8 }));
  e.play({ id: 'eight', kind: 'live', url: 'u1' }, { urls: ['u1', 'u2', 'u3'] });
  await driveToError(a, e);
  assert.deepStrictEqual(urls(a), ['u1', 'u1', 'u1', 'u1', 'u1', 'u1', 'u1', 'u1', 'u2', 'u2']);
  assert.strictEqual(e.lastDiag.capped, true);
  // 3 chosen: more alternates are reached, still 10 in total.
  a = new FakeAdapter(); e = new P.Engine(a, Object.assign({}, fast, { liveAttempts: 3 }));
  e.play({ id: 'three', kind: 'live', url: 'u1' }, { urls: ['u1', 'u2', 'u3', 'u4', 'u5'] });
  await driveToError(a, e);
  assert.deepStrictEqual(urls(a), ['u1', 'u1', 'u1', 'u2', 'u2', 'u2', 'u3', 'u3', 'u3', 'u4']);
  assert.strictEqual(e.lastDiag.capped, true);
});

test('stable playing refills the budget; a flapping stream does not', async function () {
  var opts = Object.assign({}, fast, { maxAttemptsPerPlay: 3, stableResetMs: 30 });
  // Flapping: a playing frame, then death, again — the budget still runs out.
  var a = new FakeAdapter(), e = new P.Engine(a, opts);
  e.play({ id: 'flap', kind: 'live', url: 'u1' }, { urls: ['u1', 'u2'] });
  a.onEvent('error', 'network'); await wait(20);          // retry: load 2
  a.onEvent('playing'); a.onEvent('error', 'network');    // one frame is not stability
  await wait(30);                                          // retry: load 3
  assert.strictEqual(a.loads.length, 3);
  a.onEvent('playing'); a.onEvent('error', 'network');
  assert.strictEqual(e.state, 'error', 'capped: flapping never refilled the budget');
  assert.strictEqual(e.lastDiag.capped, true);
  assert.strictEqual(a.loads.length, 3);
  // Stable: half a minute in real life (30 ms here) of clean playing earns a fresh budget.
  a = new FakeAdapter(); e = new P.Engine(a, opts);
  e.play({ id: 'stable', kind: 'live', url: 'u1' }, { urls: ['u1', 'u2'] });
  a.onEvent('error', 'network'); await wait(20);
  a.onEvent('error', 'network'); await wait(30);
  assert.strictEqual(a.loads.length, 3, 'budget spent');
  a.onEvent('playing');
  await wait(60);
  assert.strictEqual(e.totalAttempts, 0, 'stable playing refilled the budget');
  assert.strictEqual(e.attempt, 0);
  a.onEvent('error', 'network');
  await wait(20);
  assert.strictEqual(a.loads.length, 4, 'the next failure reconnects instead of giving up');
  assert.strictEqual(e.state, 'loading');
  e.stop();
});

test('auto quality spends from the budget and never exceeds it', async function () {
  var a = new FakeAdapter(), events = [];
  var e = new P.Engine(a, Object.assign({}, fast, { maxAttemptsPerPlay: 2 }));
  e.on('quality', function (d) { events.push(d.action + ':' + d.q); });
  var quality = { levels: [4, 3, 2], auto: true, floor: 2, stalls: 3, windowMs: 1000, stableMs: 60000, cooldownMs: 0 };
  function stall() { a.onEvent('waiting'); a.onEvent('playing'); }
  e.play({ id: 'aq', kind: 'live', url: 'uhd' }, { urls: ['uhd', 'fhd', 'hd'], quality: quality });
  a.onEvent('playing');
  stall(); stall(); a.onEvent('waiting'); // repeated buffering: step down, spending attempt 2
  assert.deepStrictEqual(urls(a), ['uhd', 'fhd']);
  assert.deepStrictEqual(events, ['down:3']);
  a.onEvent('playing');
  stall(); stall(); a.onEvent('waiting'); // would step down again, but the budget is spent
  assert.deepStrictEqual(urls(a), ['uhd', 'fhd'], 'no switch the budget cannot pay for');
  assert.deepStrictEqual(events, ['down:3'], 'and no silent quality event either');
  assert.strictEqual(e.qualityInfo().q, 3, 'the stream the viewer has keeps playing');
  assert.strictEqual(e.quality.stallAt.length, 0, 'stale stall evidence is dropped');
  a.onEvent('playing');
  a.onEvent('error', 'network');
  assert.strictEqual(e.state, 'error');
  assert.strictEqual(e.lastDiag.capped, true, 'a real failure now stops at the cap');
  assert.strictEqual(a.loads.length, 2);
});

test('a source the viewer picks by hand starts a fresh budget', async function () {
  var a = new FakeAdapter(), e = new P.Engine(a, Object.assign({}, fast, { maxAttemptsPerPlay: 1 }));
  e.play({ id: 'hand', kind: 'live', url: 'u1' }, { urls: ['u1', 'u2'] });
  a.onEvent('playing');
  assert.strictEqual(e.attemptsLeft(), 0, 'the one attempt is spent');
  assert.strictEqual(e.switchSource(1), true, 'the viewer may still switch by hand');
  assert.deepStrictEqual(urls(a), ['u1', 'u2']);
  assert.strictEqual(e.totalAttempts, 1, 'counted against the fresh budget');
  e.stop();
});

test('the capped stop has a clear message in English and Arabic', function () {
  I.setLang('en');
  var en = I.t('err.attempts', { n: 10 });
  assert(/10 connection attempts/.test(en) && /block/.test(en), en);
  I.setLang('ar');
  var ar = I.t('err.attempts', { n: 10 });
  assert(/10/.test(ar) && ar !== 'err.attempts' && /محاولات/.test(ar), ar);
  I.setLang('en');
});
