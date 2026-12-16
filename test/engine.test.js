var assert = require('assert');
var P = require('../js/player/engine.js');
var test = require('node:test');

test('engine', function () {
  function FakeAdapter() { this.loads = []; this.stops = 0; this.pos = 0; this.dur = 0; this.isPaused = false; this.onEvent = function () {}; }
  FakeAdapter.prototype.load = function (url, start, session) { this.loads.push({ url: url, start: start }); this.session = session; this.pos = start || 0; };
  FakeAdapter.prototype.play = function () { this.isPaused = false; this.onEvent('playing', null, this.session); };
  FakeAdapter.prototype.pause = function () { this.isPaused = true; this.onEvent('paused', null, this.session); };
  FakeAdapter.prototype.seek = function (s) { this.pos = s; };
  FakeAdapter.prototype.stop = function () { this.stops++; };
  FakeAdapter.prototype.position = function () { return this.pos; };
  FakeAdapter.prototype.duration = function () { return this.dur; };
  FakeAdapter.prototype.paused = function () { return this.isPaused; };
  FakeAdapter.prototype.audioTracks = function () { return [{ index: 0, lang: 'en' }, { index: 1, lang: 'ara' }]; };
  FakeAdapter.prototype.textTracks = function () { return [{ index: 3, lang: 'ar' }]; };
  FakeAdapter.prototype.selectAudio = function (i) { this.audio = i; };
  FakeAdapter.prototype.selectText = function (i) { this.text = i; };
  FakeAdapter.prototype.setAspect = function () {}; FakeAdapter.prototype.setRect = function () {};

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  var fast = { startTimeoutMs: 60, stallTimeoutMs: 60, backoffBaseMs: 5, backoffCapMs: 20, liveRetries: 3, vodRetries: 1, progressEveryMs: 0, stableResetMs: 10 };

  return (async function () {
    // 1. Live: errors retry with backoff, then the alternate URL, then a final error (bounded).
    var a = new FakeAdapter(), e = new P.Engine(a, fast), errors = [], retries = 0;
    e.on('error', function (c) { errors.push(c); }); e.on('retry', function () { retries++; });
    e.play({ id: 'l1', kind: 'live', url: 'u1', alts: ['u2'] });
    for (var i = 0; i < 10; i++) { a.onEvent('error', 'network'); await wait(30); }
    assert.strictEqual(errors.length, 1);
    assert.strictEqual(e.state, 'error');
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['u1', 'u1', 'u1', 'u1', 'u2', 'u2', 'u2', 'u2']);
    assert.strictEqual(retries, 6);

    // 2. Recovery resets the retry counter, but only after stable playing (stableResetMs)
    a = new FakeAdapter(); e = new P.Engine(a, fast);
    e.play({ id: 'l2', kind: 'live', url: 'x' });
    a.onEvent('error', 'network'); await wait(15);
    a.onEvent('playing');
    assert.strictEqual(e.state, 'playing'); assert.strictEqual(e.attempt, 1, 'one playing frame does not reset the counter');
    await wait(25);
    assert.strictEqual(e.attempt, 0, 'stable playing resets the counter');

    // 3. Start timeout -> retry (no picture ever)
    a = new FakeAdapter(); e = new P.Engine(a, fast);
    e.play({ id: 'l3', kind: 'live', url: 'x' });
    await wait(90);
    assert(a.loads.length >= 2, 'timeout triggers a reload');
    e.stop();

    // 4. Stale callbacks from a previous load are ignored
    a = new FakeAdapter(); e = new P.Engine(a, fast);
    e.play({ id: 'A', kind: 'live', url: 'a' });
    var oldEmit = a.onEvent;
    var staleSession = e.session;
    e.play({ id: 'B', kind: 'live', url: 'b' });
    // A late event tagged with the previous load's session (what the real adapters now send)
    // must not touch the current item: no retry spent, no state change.
    a.onEvent('error', 'network', staleSession);
    a.onEvent('ended', null, staleSession);
    assert.strictEqual(e.state, 'loading'); assert.strictEqual(e.item.id, 'B'); assert.strictEqual(e.attempt, 0);
    assert.strictEqual(a.loads.length, 2, 'no reload was triggered by the stale events');
    e.stop();

    // 5. Repeated play requests for the same item are ignored
    a = new FakeAdapter(); e = new P.Engine(a, fast);
    e.play({ id: 'C', kind: 'live', url: 'c' }); a.onEvent('playing');
    assert.strictEqual(e.play({ id: 'C', kind: 'live', url: 'c' }), false);
    assert.strictEqual(a.loads.length, 1);
    e.stop();

    // 6. Unsupported codec on VOD: no pointless retries
    a = new FakeAdapter(); e = new P.Engine(a, fast); var err6 = null;
    e.on('error', function (c) { err6 = c; });
    e.play({ id: 'M', kind: 'movie', url: 'm' });
    a.onEvent('error', 'unsupported');
    assert.strictEqual(err6, 'unsupported'); assert.strictEqual(a.loads.length, 1);

    // 7. VOD: resume position, progress events, seek, end
    a = new FakeAdapter(); a.dur = 1000; e = new P.Engine(a, fast);
    var prog = [], ended = 0;
    e.on('progress', function (p, d) { prog.push([p, d]); }); e.on('ended', function () { ended++; });
    e.play({ id: 'M2', kind: 'movie', url: 'm2' }, { startAt: 120 });
    assert.strictEqual(a.loads[0].start, 120);
    a.onEvent('playing'); a.pos = 130; a.onEvent('time');
    assert.deepStrictEqual(prog[prog.length - 1], [130, 1000]);
    assert(e.seekBy(30)); assert.strictEqual(a.pos, 160);
    assert(e.seekBy(-1000)); assert.strictEqual(a.pos, 0);
    a.onEvent('ended');
    assert.strictEqual(ended, 1); assert.strictEqual(e.state, 'ended');

    // 8. Live is not seekable and an 'ended' live stream reconnects
    a = new FakeAdapter(); a.dur = 0; e = new P.Engine(a, fast);
    e.play({ id: 'L', kind: 'live', url: 'l' }); a.onEvent('playing');
    assert.strictEqual(e.seekBy(10), false);
    a.onEvent('ended'); await wait(20);
    assert.strictEqual(a.loads.length, 2);
    e.stop();

    // 9. Suspend / restore keeps the position and releases the player
    a = new FakeAdapter(); a.dur = 1000; e = new P.Engine(a, fast);
    e.play({ id: 'M3', kind: 'movie', url: 'm3' }); a.onEvent('playing'); a.pos = 400; a.onEvent('time');
    var stopsBefore = a.stops;
    e.suspend();
    assert(a.stops > stopsBefore); assert.strictEqual(e.state, 'idle');
    e.restore();
    assert.strictEqual(a.loads[a.loads.length - 1].start, 400);

    // 10. Buffering stall -> retry; buffering clears on time update
    a = new FakeAdapter(); a.dur = 1000; e = new P.Engine(a, fast);
    e.play({ id: 'M4', kind: 'movie', url: 'm4' }); a.onEvent('playing');
    a.onEvent('waiting'); assert.strictEqual(e.state, 'buffering');
    a.onEvent('time'); assert.strictEqual(e.state, 'playing');
    a.onEvent('waiting'); await wait(90);
    assert(a.loads.length >= 2);
    e.stop();

    // 12. A paused VOD that reports buffering (seek while paused) stays paused: no stall reload.
    a = new FakeAdapter(); a.dur = 1000; e = new P.Engine(a, fast);
    e.play({ id: 'P1', kind: 'movie', url: 'p1' }); a.onEvent('playing');
    e.togglePause(); assert.strictEqual(e.state, 'paused');
    a.onEvent('waiting'); assert.strictEqual(e.state, 'paused');
    await wait(90);
    assert.strictEqual(a.loads.length, 1); assert.strictEqual(a.isPaused, true);
    // A real stall while playing, then pause: the first Play press resumes instead of pausing again.
    e.togglePause(); assert.strictEqual(e.state, 'playing');
    a.onEvent('waiting'); assert.strictEqual(e.state, 'buffering');
    a.isPaused = true; e.togglePause(); assert.strictEqual(a.isPaused, false);
    e.stop();

    // 11. Language preferences pick matching tracks
    a = new FakeAdapter(); e = new P.Engine(a, fast);
    e.applyLanguagePrefs('ar', 'ar');
    assert.strictEqual(a.audio, 1); assert.strictEqual(a.text, 3);
    e.applyLanguagePrefs('', 'off'); assert.strictEqual(a.text, -1);
    console.log('engine tests passed');
  })();
});
