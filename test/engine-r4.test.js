// Round 4: diagnostics, offline wait, source switching, option validation, cleanup on stop/suspend.
var assert = require('assert');
var P = require('../js/player/engine.js');
var test = require('node:test');

function FakeAdapter() { this.loads = []; this.stops = 0; this.pos = 0; this.dur = 0; this.isPaused = false; this.onEvent = function () {}; this.info = {}; }
FakeAdapter.prototype.load = function (url, start, session) { this.loads.push({ url: url, start: start }); this.session = session; this.pos = start || 0; };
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
FakeAdapter.prototype.streamInfo = function () { return this.info; };

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
var fast = { startTimeoutMs: 60, stallTimeoutMs: 60, backoffBaseMs: 5, backoffCapMs: 20, liveRetries: 3, vodRetries: 1, progressEveryMs: 0, offlineWaitMs: 200 };
function timerCount(e) { return Object.keys(e.timers).length; }
var SECRET = /user|pass|token|http|\/\//i;

test('format guess from the URL path (never kept)', function () {
  var f = P.formatOf;
  assert.strictEqual(f('http://h:8080/live/u/p/12.m3u8?token=x'), 'hls');
  assert.strictEqual(f('http://h/live/u/p/12.ts'), 'ts');
  assert.strictEqual(f('http://h/live/u/p/12'), 'ts');
  assert.strictEqual(f('http://h/movie/u/p/7.mkv'), 'mkv');
  assert.strictEqual(f('http://h/series/u/p/7.MP4#t=1'), 'mp4');
  assert.strictEqual(f('http://h/a/clip.webm'), 'webm');
  assert.strictEqual(f('http://h/stream'), 'other');
  assert.strictEqual(f('http://example.com'), 'other');
  assert.strictEqual(f(''), 'other');
  assert.strictEqual(f(null), 'other');
});

test('options are validated and clamped', function () {
  var o = P.validate(P.DEFAULTS, { liveRetries: 999, vodRetries: -3, startTimeoutMs: 'abc', stallTimeoutMs: 1e12, backoffBaseMs: 5000, backoffCapMs: 10, offlineWaitMs: NaN, progressEveryMs: null });
  assert.strictEqual(o.liveRetries, 20);
  assert.strictEqual(o.vodRetries, 0);
  assert.strictEqual(o.startTimeoutMs, P.DEFAULTS.startTimeoutMs);
  assert.strictEqual(o.stallTimeoutMs, 300000);
  assert.strictEqual(o.backoffCapMs, 5000, 'cap never below base');
  assert.strictEqual(o.offlineWaitMs, P.DEFAULTS.offlineWaitMs);
  assert.strictEqual(o.progressEveryMs, P.DEFAULTS.progressEveryMs);
  assert.strictEqual(P.validate(P.DEFAULTS, { liveRetries: 4.6 }).liveRetries, 5);
  // Owner's budget defaults: 5 attempts per source, 10 per play, 2/4/8/16 s waits.
  assert.strictEqual(P.DEFAULTS.liveAttempts, 5); assert.strictEqual(P.DEFAULTS.maxAttemptsPerPlay, 10);
  assert.strictEqual(P.DEFAULTS.backoffBaseMs, 2000); assert.strictEqual(P.DEFAULTS.backoffCapMs, 16000);
  assert.strictEqual(P.DEFAULTS.startTimeoutMs, 20000);
  var e = new P.Engine(new FakeAdapter(), { liveRetries: '8' });
  assert.strictEqual(e.o.liveRetries, 8);
  e.setOptions({ liveRetries: 3, startTimeoutMs: -1 });
  assert.strictEqual(e.o.liveRetries, 3); assert.strictEqual(e.o.startTimeoutMs, 1);
});

test('diag events: class, raw detail, format, source n of m, retries; no URL', async function () {
  var a = new FakeAdapter(), e = new P.Engine(a, fast), diags = [];
  e.on('diag', function (d) { diags.push(d); });
  e.play({ id: 'src:live:1', kind: 'live', url: 'http://user:pass@h/live/user/pass/1.m3u8?token=abc', alts: ['http://h/live/user/pass/1.ts'] });
  a.onEvent('error', { cls: 'network', detail: { mediaError: 2, readyState: 0, networkState: 3 } });
  assert.strictEqual(diags.length, 1);
  var d = diags[0];
  assert.strictEqual(d.cls, 'network'); assert.strictEqual(d.action, 'retry');
  assert.deepStrictEqual(d.raw, { mediaError: 2, readyState: 0, networkState: 3 });
  assert.strictEqual(d.format, 'hls'); assert.strictEqual(d.source, 1); assert.strictEqual(d.sources, 2);
  assert.strictEqual(d.attempt, 1); assert.strictEqual(d.maxAttempts, 3); assert.strictEqual(d.live, true);
  assert.strictEqual(d.itemId, 'src:live:1');
  // A string error (old adapters) still works.
  for (var i = 0; i < 3; i++) { await wait(25); a.onEvent('error', 'network'); }
  assert.strictEqual(diags[diags.length - 1].action, 'next-source');
  await wait(5);
  a.onEvent('error', { cls: 'unsupported', detail: { avplayError: 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT' } });
  // live 'unsupported' gets exactly one more try, then fails on the last source
  await wait(25); a.onEvent('error', 'unsupported');
  var last = diags[diags.length - 1];
  assert.strictEqual(last.action, 'fail'); assert.strictEqual(last.format, 'ts'); assert.strictEqual(last.source, 2);
  assert.strictEqual(e.state, 'error'); assert.strictEqual(e.lastDiag, last);
  diags.forEach(function (x) { assert(!SECRET.test(JSON.stringify(x)), 'no URL or credential in ' + JSON.stringify(x)); });
  assert.strictEqual(timerCount(e), 0);
});

test('unavailable is not retried on the same URL', function () {
  var a = new FakeAdapter(), e = new P.Engine(a, fast), err = null;
  e.on('error', function (c) { err = c; });
  e.play({ id: 'm', kind: 'movie', url: 'http://h/movie/u/p/1.mp4' });
  a.onEvent('error', { cls: 'unavailable', detail: { avplayError: 'PLAYER_ERROR_INVALID_URI' } });
  assert.strictEqual(err, 'unavailable'); assert.strictEqual(a.loads.length, 1);
});

test('offline: waits without spending retries, online restarts at once', async function () {
  var a = new FakeAdapter(), net = true, e = new P.Engine(a, Object.assign({}, fast, { isOnline: function () { return net; } }));
  var states = [], retries = 0;
  e.on('state', function (s) { states.push(s); }); e.on('retry', function () { retries++; });
  e.play({ id: 'l', kind: 'live', url: 'http://h/live/u/p/1.ts' });
  a.onEvent('playing');
  // The network drops; the stream then fails.
  net = false; e.setOnline(false);
  assert.strictEqual(e.state, 'playing', 'a playing stream is left alone until it fails');
  a.onEvent('error', 'network');
  assert.strictEqual(e.state, 'offline'); assert.strictEqual(retries, 0);
  assert.strictEqual(e.lastDiag.cls, 'offline'); assert.strictEqual(e.lastDiag.action, 'wait-network'); assert.strictEqual(e.lastDiag.raw.during, 'network');
  var loads = a.loads.length;
  await wait(50);
  assert.strictEqual(a.loads.length, loads, 'nothing loads while offline');
  net = true; e.setOnline(true);
  assert.strictEqual(e.state, 'loading'); assert.strictEqual(a.loads.length, loads + 1);
  a.onEvent('playing'); assert.strictEqual(e.state, 'playing');
  assert(states.indexOf('offline') >= 0);
  e.stop(); assert.strictEqual(timerCount(e), 0);
});

test('offline: going offline while retrying stops the retry; starting offline waits', async function () {
  var a = new FakeAdapter(), net = true, e = new P.Engine(a, Object.assign({}, fast, { backoffBaseMs: 40, isOnline: function () { return net; } }));
  e.play({ id: 'l', kind: 'live', url: 'u' });
  a.onEvent('error', 'network'); assert.strictEqual(e.state, 'retrying');
  net = false; e.setOnline(false);
  assert.strictEqual(e.state, 'offline'); assert.strictEqual(e.timers.retry, undefined);
  await wait(60); assert.strictEqual(a.loads.length, 1);
  e.stop();
  // play() while offline never touches the adapter
  a = new FakeAdapter(); e = new P.Engine(a, Object.assign({}, fast, { isOnline: function () { return false; } }));
  e.play({ id: 'l2', kind: 'live', url: 'u' });
  assert.strictEqual(e.state, 'offline'); assert.strictEqual(a.loads.length, 0);
  e.stop(); assert.strictEqual(timerCount(e), 0);
});

test('offline: the total wait is capped, then fails with the offline class', async function () {
  var a = new FakeAdapter(), e = new P.Engine(a, Object.assign({}, fast, { offlineWaitMs: 80, isOnline: function () { return false; } })), err = null;
  e.on('error', function (c) { err = c; });
  e.play({ id: 'l', kind: 'live', url: 'u' });
  await wait(40);
  // flapping: online for a moment (the load fails because the net is still down), wait continues
  e.setOnline(true); e.setOnline(false);
  assert.strictEqual(e.state, 'offline');
  await wait(70);
  assert.strictEqual(err, 'offline'); assert.strictEqual(e.state, 'error');
  assert.strictEqual(e.lastDiag.action, 'fail');
  assert.strictEqual(timerCount(e), 0);
});

test('switch source: next URL, one connection, VOD keeps its position, wraps around', function () {
  var a = new FakeAdapter(), e = new P.Engine(a, fast);
  assert.strictEqual(e.switchSource(), false, 'nothing playing');
  a.dur = 1000;
  e.play({ id: 'm', kind: 'movie', url: 'a.mp4', alts: ['b.mkv', 'c.webm'] });
  a.onEvent('playing'); a.pos = 300; a.onEvent('time');
  var stops = a.stops;
  assert.strictEqual(e.switchSource(), true);
  assert.strictEqual(a.stops, stops + 1, 'the previous connection is closed first');
  assert.deepStrictEqual(a.loads[a.loads.length - 1], { url: 'b.mkv', start: 300 });
  assert.strictEqual(e.switching, true);
  assert.deepStrictEqual(e.sourceInfo(), { index: 2, count: 3 });
  a.onEvent('playing'); assert.strictEqual(e.switching, false);
  e.switchSource(); e.switchSource();
  assert.deepStrictEqual(e.sourceInfo(), { index: 1, count: 3 });
  // single URL: no switch
  e.play({ id: 'x', kind: 'movie', url: 'only.mp4' }, {});
  assert.strictEqual(e.switchSource(), false);
  e.stop();
});

test('stream info: only reported fields plus what the engine knows', function () {
  var a = new FakeAdapter(), e = new P.Engine(a, fast);
  assert.deepStrictEqual(e.streamInfo(), {});
  a.info = { width: 1920, height: 1080, codec: '', bitrate: 0 };
  e.play({ id: 'l', kind: 'live', url: 'x.m3u8', alts: ['y.ts'] });
  a.onEvent('playing'); a.onEvent('waiting'); a.onEvent('time'); a.onEvent('waiting');
  var si = e.streamInfo();
  assert.deepStrictEqual(si, { width: 1920, height: 1080, format: 'hls', source: 1, sources: 2, live: true, buffering: 2 });
  e.stop();
});

test('subtitle delay only where the adapter supports it', function () {
  var a = new FakeAdapter(), e = new P.Engine(a, fast);
  assert.strictEqual(e.canSubtitleDelay(), false);
  assert.strictEqual(e.setSubtitleDelay(1), false);
  a.canSubtitleDelay = function () { return true; };
  a.setSubtitleDelay = function (s) { this.d = s; };
  assert.strictEqual(e.setSubtitleDelay(0.74), true); assert.strictEqual(a.d, 0.5);
  e.setSubtitleDelay(99); assert.strictEqual(a.d, 30);
  e.play({ id: 'm', kind: 'movie', url: 'a.mp4' });
  assert.strictEqual(a.d, 0, 'a new title starts with no delay');
  e.stop();
});

test('cleanup: stop clears timers and a pending suspension; suspend edge cases', async function () {
  var a = new FakeAdapter(), e = new P.Engine(a, fast);
  a.dur = 1000;
  e.play({ id: 'm', kind: 'movie', url: 'a' }); a.onEvent('playing'); a.pos = 50; a.onEvent('time');
  a.onEvent('waiting'); assert(timerCount(e) > 0);
  e.suspend(); assert.strictEqual(timerCount(e), 0);
  e.stop();
  assert.strictEqual(e.restore(), false, 'a stopped player does not come back on the next foreground');
  // Suspended while retrying: restore starts again from the saved position.
  e.play({ id: 'm', kind: 'movie', url: 'a' }, { startAt: 70 }); a.onEvent('error', 'network');
  assert.strictEqual(e.state, 'retrying');
  e.suspend(); assert.strictEqual(timerCount(e), 0);
  await wait(40); var n = a.loads.length;
  assert.strictEqual(e.restore(), true); assert.strictEqual(a.loads.length, n + 1); assert.strictEqual(a.loads[n].start, 70);
  e.stop();
  // Suspended while waiting for the network: no timers survive; restore waits again if still offline.
  var net = false; e = new P.Engine(a, Object.assign({}, fast, { isOnline: function () { return net; } }));
  e.play({ id: 'l', kind: 'live', url: 'u' }); assert.strictEqual(e.state, 'offline');
  e.suspend(); assert.strictEqual(timerCount(e), 0);
  e.restore(); assert.strictEqual(e.state, 'offline');
  e.stop();
  // A failed stream keeps its error on suspend (no surprise restart behind the error box).
  e = new P.Engine(a, fast);
  e.play({ id: 'm', kind: 'movie', url: 'a' }); a.onEvent('error', 'unsupported');
  assert.strictEqual(e.state, 'error');
  e.suspend(); assert.strictEqual(e.restore(), false); assert.strictEqual(e.state, 'error');
  // Restore after the item was removed: nothing plays.
  e.play({ id: 'gone', kind: 'movie', url: 'a' }); a.onEvent('playing');
  e.suspend(); n = a.loads.length;
  assert.strictEqual(e.restore(function () { return false; }), false);
  assert.strictEqual(a.loads.length, n); assert.strictEqual(e.item, null);
  // A fresh play drops a suspension kept from before.
  e.play({ id: 'a', kind: 'movie', url: 'a' }); a.onEvent('playing'); e.suspend();
  e.play({ id: 'b', kind: 'movie', url: 'b' });
  assert.strictEqual(e.suspended, null);
  e.stop(); assert.strictEqual(timerCount(e), 0);
});

// Review fix (R4-OFFLINE-OLD-STREAM / R2): a stream still playing from its buffer when the TV went
// offline must be stopped when another item is started (play, Live preview move, source switch).
test('offline: play() of another item stops the stream that was still playing', function () {
  var a = new FakeAdapter(), e = new P.Engine(a, fast);
  e.play({ id: 'a', kind: 'live', url: 'http://h/a.ts' }); a.onEvent('playing');
  assert.strictEqual(e.state, 'playing');
  e.setOnline(false);
  assert.strictEqual(e.state, 'playing', 'a playing stream carries on from its buffer');
  var stops = a.stops;
  e.play({ id: 'b', kind: 'live', url: 'http://h/b.ts' }, { force: true });
  assert.strictEqual(e.state, 'offline');
  assert(a.stops > stops, 'the old stream was stopped');
  assert.strictEqual(a.loads.length, 1, 'nothing new loads while offline');
  e.stop();
});

test('offline: switchSource and the network wait leave no decoder running', function () {
  var a = new FakeAdapter(), e = new P.Engine(a, fast);
  e.play({ id: 'a', kind: 'movie', url: 'http://h/a.mp4', alts: ['http://h/b.mp4'] }); a.onEvent('playing');
  e.setOnline(false);
  var stops = a.stops;
  e.switchSource();
  assert.strictEqual(e.state, 'offline'); assert(a.stops > stops);
  e.stop();
});

// Review fix (F2): 'load' events for start-latency / play counts.
test('load events: new play, preview, promotion, switch, retry', function () {
  var a = new FakeAdapter(), e = new P.Engine(a, fast), ev = [];
  e.on('load', function (item, info) { ev.push(item.id + ':' + JSON.stringify(info)); });
  e.play({ id: 'a', kind: 'live', url: 'u1', alts: ['u2'] }, { force: true, preview: true });
  a.onEvent('playing');
  e.play({ id: 'a', kind: 'live', url: 'u1', alts: ['u2'] }); // full screen: same item keeps playing
  e.play({ id: 'a', kind: 'live', url: 'u1', alts: ['u2'] }); // repeated: nothing more
  e.switchSource();
  e.stop();
  e.play({ id: 'b', kind: 'movie', url: 'u3' });
  e._fail('network'); e.retry();
  assert.deepStrictEqual(ev, ['a:{"preview":true}', 'a:{"promoted":true}', 'a:{"preview":false,"again":true}',
    'b:{"preview":false}', 'b:{"preview":false}']);
  e.stop();
});

// Final review (F3): a missed 'online' event must not block playback while navigator.onLine says online.
test('F3 offline flag is not sticky: the platform check clears it, and the wait polls it', async function () {
  var a = new FakeAdapter(), net = false, e = new P.Engine(a, Object.assign({}, fast, { offlineWaitMs: 5000, netPollMs: 20, isOnline: function () { return net; } }));
  e.setOnline(false); // the 'offline' event; the 'online' event never comes
  net = true;
  e.play({ id: 'm', kind: 'movie', url: 'u1' });
  assert.notStrictEqual(e.state, 'offline'); assert.strictEqual(a.loads.length, 1);
  e.stop();
  // Waiting, then the network returns without an event: the poll restarts the play.
  var b = new FakeAdapter(); net = false;
  var e2 = new P.Engine(b, Object.assign({}, fast, { offlineWaitMs: 5000, netPollMs: 20, isOnline: function () { return net; } }));
  e2.setOnline(false);
  e2.play({ id: 'm2', kind: 'movie', url: 'u2' });
  assert.strictEqual(e2.state, 'offline'); assert.strictEqual(b.loads.length, 0);
  await wait(50);
  assert.strictEqual(e2.state, 'offline');
  net = true;
  await wait(60);
  assert.notStrictEqual(e2.state, 'offline'); assert.strictEqual(b.loads.length, 1);
  e2.stop(); assert.strictEqual(timerCount(e2), 0);
});

// Review fix (2026-12-16): a flapping stream (plays a frame, dies, repeats) must exhaust its
// retries, move to the alternate source, and finally fail - never reconnect forever.
test('flapping stream exhausts retries, tries the alternate, then fails', async function () {
  var a = new FakeAdapter(), e = new P.Engine(a, Object.assign({}, fast, { liveRetries: 2, stableResetMs: 60000 }));
  var err = null, retries = 0;
  e.on('error', function (c) { err = c; }); e.on('retry', function () { retries++; });
  e.play({ id: 'flap', kind: 'live', url: 'u1', alts: ['u2'] });
  for (var i = 0; i < 12 && e.state !== 'error'; i++) {
    a.onEvent('playing', null, a.session); // one frame of picture...
    a.onEvent('error', 'network', a.session); // ...then it dies again
    await wait(25);
  }
  assert.strictEqual(e.state, 'error');
  assert.strictEqual(err, 'network');
  assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['u1', 'u1', 'u1', 'u2', 'u2', 'u2'],
    'bounded: initial + 2 retries per source, then the alternate, then fail');
  assert.strictEqual(retries, 4);
  assert.strictEqual(timerCount(e), 0);
});

// Review fix (2026-12-16): after stableResetMs of continuous playing the counter does reset,
// so a stream that was healthy for a while gets its full retry budget again.
test('stable playing resets the retry counter; buffering breaks the stable run', async function () {
  var a = new FakeAdapter(), e = new P.Engine(a, Object.assign({}, fast, { liveRetries: 2, stableResetMs: 30 }));
  e.play({ id: 'ok', kind: 'live', url: 'u1', alts: ['u2'] });
  a.onEvent('error', 'network', a.session); await wait(25);
  assert.strictEqual(e.attempt, 1);
  a.onEvent('playing', null, a.session);
  await wait(50);
  assert.strictEqual(e.attempt, 0, 'stable run reset the counter');
  // Buffering inside the window restarts it: no reset while the stream keeps stalling.
  a.onEvent('error', 'network', a.session); await wait(25);
  assert.strictEqual(e.attempt, 1);
  a.onEvent('playing', null, a.session);
  await wait(15);
  a.onEvent('waiting', null, a.session); assert.strictEqual(e.state, 'buffering');
  await wait(40);
  assert.strictEqual(e.attempt, 1, 'the stall broke the stable run, counter kept');
  e.stop(); assert.strictEqual(timerCount(e), 0);
});

// Review fix (2026-12-16): late events tagged with an older load's session are dropped.
test('stale-session events from a previous item are ignored', async function () {
  var a = new FakeAdapter(), e = new P.Engine(a, fast), errors = [];
  e.on('error', function (c) { errors.push(c); });
  e.play({ id: 'A', kind: 'movie', url: 'a.mp4' });
  var stale = a.session;
  a.onEvent('playing', null, stale);
  e.play({ id: 'B', kind: 'movie', url: 'b.mp4' }, { force: true });
  assert.notStrictEqual(a.session, stale);
  a.onEvent('ended', null, stale);   // would end movie B
  a.onEvent('error', 'network', stale); // would spend a retry on movie B
  a.onEvent('paused', null, stale);
  assert.strictEqual(e.state, 'loading'); assert.strictEqual(e.item.id, 'B');
  assert.strictEqual(e.attempt, 0); assert.deepStrictEqual(errors, []);
  assert.strictEqual(a.loads.length, 2);
  a.onEvent('playing', null, a.session);
  assert.strictEqual(e.state, 'playing', 'current-session events still work');
  e.stop();
});
