var assert = require('assert');
var AQ = require('../js/core/autoq.js');
var P = require('../js/player/engine.js');
var LIB = require('../js/core/library.js');
var test = require('node:test');

// Auto quality safeguards (owner's conditions): one hiccup never steps down, repeated
// buffering does, stability climbs back, a manual pin always wins, the floor holds and
// says so. Pure controller first (fake clock), then the real engine with a fake adapter.

test('autoq controller', function () {
  // Ladder: FHD(3) playing, HD(2) and SD(1) copies, floor HD.
  function ctl(extra) {
    var o = { levels: [3, 2, 1], idx: 0, floor: 2 };
    for (var k in extra) o[k] = extra[k];
    return new AQ.Controller(o);
  }

  // 1. One hiccup (even two) never steps down.
  var c = ctl();
  assert.strictEqual(c.onStall(1000), null, 'one stall: no step down');
  assert.strictEqual(c.onStall(5000), null, 'two stalls: still no step down');
  assert.strictEqual(c.currentQ(), 3);

  // 2. A third buffering episode inside the window steps down one level (to HD, the
  //    closest lighter copy at or above the floor — never straight to SD).
  var d = c.onStall(9000);
  assert.deepStrictEqual([d.action, d.idx, d.q, d.fromQ], ['down', 1, 2, 3]);
  c.applied(d.idx, 9000, 'down');
  assert.strictEqual(c.currentQ(), 2);

  // 3. Stability climbs back to the ceiling, one level at a time, never above it.
  d = c.onStable();
  assert.deepStrictEqual([d.action, d.idx, d.q], ['up', 0, 3], 'stable: back up to where the viewer started');
  c.applied(d.idx, 40000, 'up');
  assert.strictEqual(c.onStable(), null, 'already at the ceiling: no climb above the viewer\'s choice');

  // 4. Spread-out hiccups do not add up: stalls older than the window are forgotten.
  c = ctl();
  assert.strictEqual(c.onStall(0), null);
  assert.strictEqual(c.onStall(50000), null);
  assert.strictEqual(c.onStall(100000), null, 'three stalls over 100 s: never three inside the 60 s window');
  assert.strictEqual(c.onStall(110000), null, 'only two inside the window now');
  d = c.onStall(115000);
  assert(d && d.action === 'down', 'three inside the window: step down');

  // 5. The floor holds: at HD with only SD below, strong evidence says so once and
  //    does not switch; lowering the floor to SD lets the same evidence step down.
  c = ctl(); c.applied(1, 0, 'down');
  assert.strictEqual(c.onStall(40000), null);
  assert.strictEqual(c.onStall(45000), null);
  d = c.onStall(50000);
  assert.deepStrictEqual([d.action, d.q], ['floor', 2], 'floor reached: tell the viewer, do not switch');
  assert.strictEqual(c.currentQ(), 2, 'still at the floor quality');
  assert.strictEqual(c.onStall(55000), null, 'the floor notice is said once per play');
  c = ctl({ floor: 1 }); c.applied(1, 0, 'down');
  c.onStall(40000); c.onStall(45000);
  d = c.onStall(50000);
  assert.deepStrictEqual([d.action, d.q], ['down', 1], 'floor SD: the step down to SD is allowed');

  // 6. Cooldown: no burst of switches (each is a new provider connection). Evidence
  //    gathered during the cooldown still counts on the next episode after it.
  c = ctl({ floor: 1 });
  c.onStall(0); c.onStall(1000); d = c.onStall(2000); c.applied(d.idx, 2000, 'down');
  c.onStall(3000); c.onStall(4000);
  assert.strictEqual(c.onStall(5000), null, 'inside the cooldown: no second step down yet');
  d = c.onStall(40000);
  assert(d && d.action === 'down' && d.q === 1, 'still stalling after the cooldown: step down');

  // 7. A manual pin always wins: no step down, no climb, until Auto is picked again.
  c = ctl();
  c.setManual(0);
  assert.strictEqual(c.onStall(0), null);
  assert.strictEqual(c.onStall(1000), null);
  assert.strictEqual(c.onStall(2000), null, 'pinned: repeated buffering does not move the quality');
  c.setManual(1);
  assert.strictEqual(c.onStable(), null, 'pinned low: stability does not climb either');
  c.setAuto(100000);
  d = c.onStable();
  assert(d && d.action === 'up' && d.q === 3, 'Auto picked again: climbs back to the ceiling');

  // 8. Auto off in Settings: nothing moves.
  c = ctl({ auto: false });
  c.onStall(0); c.onStall(1000);
  assert.strictEqual(c.onStall(2000), null);
  assert.strictEqual(c.active(), false);

  // 9. Unknown quality is never an auto step, and an unknown current quality is inert.
  c = new AQ.Controller({ levels: [3, 0, 2], idx: 0, floor: 1 });
  c.onStall(0); c.onStall(1000); d = c.onStall(2000);
  assert.strictEqual(d.idx, 2, 'the unknown copy is skipped for the known HD copy');
  c = new AQ.Controller({ levels: [0, 2, 1], idx: 0, floor: 1 });
  c.onStall(0); c.onStall(1000);
  assert.strictEqual(c.onStall(2000), null, 'current quality unknown: no claim, no switch');
  assert.deepStrictEqual(c.choices().map(function (x) { return x.q; }), [2, 1]);

  // 10. A failed climb waits longer next time (no flapping), capped, never parked.
  c = ctl();
  assert.strictEqual(c.stableMs(), AQ.STABLE_MS);
  c.applied(1, 0, 'down');
  assert.strictEqual(c.stableMs(), AQ.STABLE_MS, 'first step down: the quick climb back');
  c.applied(0, 30000, 'up'); c.applied(1, 40000, 'down');
  assert.strictEqual(c.stableMs(), AQ.STABLE_MS * 2, 'climb failed: wait twice as long');
  c.applied(0, 100000, 'up'); c.applied(1, 110000, 'down');
  c.applied(0, 230000, 'up'); c.applied(1, 240000, 'down');
  assert.strictEqual(c.stableMs(), AQ.MAX_STABLE_MS, 'capped: it still climbs back eventually');

  // 11. Error fallback sync: never climb back above a level that just failed.
  c = ctl();
  c.noteExternal(1);
  assert.strictEqual(c.currentQ(), 2);
  assert.strictEqual(c.onStable(), null, 'the FHD copy failed: no climb back to it this play');
  assert.strictEqual(c.ceilingQ, 2);

  // 12. Snapshot/restore keeps the same decisions (suspend/restore).
  c = ctl(); c.applied(1, 0, 'down'); c.setManual(1);
  var c2 = new AQ.Controller(c.snapshot());
  assert.strictEqual(c2.currentQ(), 2);
  assert.strictEqual(c2.manual, true);
  assert.strictEqual(c2.ceilingQ, 3);
});

test('autoq movie ladder', function () {
  function v(id, q, codec, lang) { return { id: id, url: 'u-' + id, _q: q, _codec: codec, _lang: lang }; }
  var fhd = v('fhd', 3, 'HEVC', ['ar']), hd = v('hd', 2, 'HEVC', ['ar']), sd = v('sd', 1, 'HEVC', ['ar']);
  fhd.alts = ['u-fhd-backup'];
  var lad = AQ.movieLadder(fhd, [sd, fhd, hd]);
  assert.deepStrictEqual(lad.levels, [3, 0, 2, 1], 'best first; the chosen copy\'s backup follows it, unknown quality');
  assert.deepStrictEqual(lad.urls, ['u-fhd', 'u-fhd-backup', 'u-hd', 'u-sd']);
  assert.strictEqual(lad.startIdx, 0);

  // Starting from the HD copy: the ceiling is HD, FHD sits above the start index.
  lad = AQ.movieLadder(hd, [fhd, hd, sd]);
  assert.deepStrictEqual(lad.levels, [3, 2, 1]);
  assert.strictEqual(lad.startIdx, 1, 'the viewer\'s chosen version is where playback starts');

  // A different dub or codec is not an auto step: excluded, even if it is the only lighter copy.
  var dub = v('dub', 2, 'HEVC', ['en']), h264 = v('h264', 2, 'H264', ['ar']);
  assert.strictEqual(AQ.movieLadder(fhd, [fhd, dub]), null, 'different language: no ladder');
  assert.strictEqual(AQ.movieLadder(fhd, [fhd, h264]), null, 'different codec: no ladder');
  lad = AQ.movieLadder(fhd, [fhd, dub, hd]);
  assert.deepStrictEqual(lad.levels, [3, 0, 2], 'only the same-language, same-codec copy joins (0 is the chosen copy\'s backup)');

  // No real ladder: unknown chosen quality, one version, duplicate levels only.
  assert.strictEqual(AQ.movieLadder(v('x', 0, '', []), [v('x', 0, '', []), hd]), null);
  assert.strictEqual(AQ.movieLadder(fhd, [fhd]), null);
  var fhd2 = v('fhd2', 3, 'HEVC', ['ar']);
  assert.strictEqual(AQ.movieLadder(fhd, [fhd, fhd2]), null, 'same level twice is not a ladder');
  assert.strictEqual(AQ.movieLadder(fhd, [fhd2, hd]), null, 'chosen version filtered out: never silently play another copy');
});

test('autoq preferences', function () {
  assert.strictEqual(LIB.DEFAULT_PREFS.autoQuality, true, 'on by default, with the safeguards');
  assert.strictEqual(LIB.DEFAULT_PREFS.autoQualityFloor, 2, 'the default floor is HD, not SD');
  assert.strictEqual(LIB.prefOk('autoQuality', false), true);
  assert.strictEqual(LIB.prefOk('autoQuality', 'yes'), false, 'imported settings: only a boolean');
  [1, 2, 3].forEach(function (q) { assert.strictEqual(LIB.prefOk('autoQualityFloor', q), true); });
  assert.strictEqual(LIB.prefOk('autoQualityFloor', 4), false, 'the floor cannot be 4K (that would disable stepping down)');
  assert.strictEqual(LIB.prefOk('autoQualityFloor', 0), false);
});

test('autoq in the engine', function () {
  function FakeAdapter() { this.loads = []; this.stops = 0; this.pos = 0; this.dur = 3600; this.isPaused = false; this.onEvent = function () {}; }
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

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  var fast = { startTimeoutMs: 5000, stallTimeoutMs: 5000, backoffBaseMs: 5, backoffCapMs: 20, stableResetMs: 10 };
  // Fast auto quality for tests: 3 stalls / 1 s window, climb after 40 ms stable, no cooldown.
  function quality(levels, extra) {
    var o = { levels: levels, auto: true, floor: 2, stalls: 3, windowMs: 1000, stableMs: 40, cooldownMs: 0 };
    for (var k in extra) o[k] = extra[k];
    return o;
  }
  function stall(a) { a.onEvent('waiting'); a.onEvent('playing'); }

  return (async function () {
    // 1. Live FHD with HD/SD station copies: one or two hiccups change nothing; the
    //    third buffering episode steps down to HD and reports it; stability climbs back.
    var a = new FakeAdapter(), e = new P.Engine(a, fast), events = [];
    e.on('quality', function (d) { events.push(d.action + ':' + d.q); });
    e.play({ id: 'l1', kind: 'live', url: 'fhd' }, { urls: ['fhd', 'hd', 'sd'], quality: quality([3, 2, 1]) });
    a.onEvent('playing');
    stall(a); stall(a);
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd'], 'two hiccups: no switch, no new connection');
    a.onEvent('waiting'); // third episode: step down at once, not after more stutter
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd', 'hd'], 'repeated buffering: stepped down to HD');
    assert.deepStrictEqual(events, ['down:2'], 'the change is reported, never silent');
    assert.strictEqual(e.qualityInfo().q, 2);
    assert.strictEqual(e.qualityInfo().auto, true);
    a.onEvent('playing');
    await wait(90);
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd', 'hd', 'fhd'], 'stable again: climbed back by itself');
    assert.deepStrictEqual(events, ['down:2', 'up:3']);
    e.stop();

    // 2. The floor: at HD with only SD below, repeated buffering holds and says so once.
    a = new FakeAdapter(); e = new P.Engine(a, fast); events = [];
    e.on('quality', function (d) { events.push(d.action + ':' + d.q); });
    e.play({ id: 'l2', kind: 'live', url: 'hd' }, { urls: ['hd', 'sd'], quality: quality([2, 1]) });
    a.onEvent('playing');
    stall(a); stall(a); stall(a); stall(a);
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['hd'], 'never below the HD floor by itself');
    assert.deepStrictEqual(events, ['floor:2'], 'and the viewer is told once');
    e.stop();

    // 3. A manual pin wins over repeated buffering and over stability; Auto hands back.
    a = new FakeAdapter(); e = new P.Engine(a, fast); events = [];
    e.on('quality', function (d) { events.push(d.action + ':' + d.q); });
    e.play({ id: 'l3', kind: 'live', url: 'fhd' }, { urls: ['fhd', 'hd', 'sd'], quality: quality([3, 2, 1]) });
    a.onEvent('playing');
    assert.strictEqual(e.setQuality(0), true, 'pin FHD');
    stall(a); stall(a); stall(a);
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd'], 'pinned: buffering does not move it');
    assert.strictEqual(e.setQuality(1), true, 'pin HD instead');
    a.onEvent('playing');
    await wait(90);
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd', 'hd'], 'pinned low: stability does not climb');
    assert.strictEqual(e.setQualityAuto(), true);
    await wait(90);
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd', 'hd', 'fhd'], 'Auto again: climbs back');
    assert.deepStrictEqual(events, ['manual:3', 'manual:2', 'auto:2', 'up:3']);
    e.stop();

    // 4. Switching source by hand also stands auto down for the play.
    a = new FakeAdapter(); e = new P.Engine(a, fast); events = [];
    e.on('quality', function (d) { events.push(d.action + ':' + d.q); });
    e.play({ id: 'l4', kind: 'live', url: 'fhd' }, { urls: ['fhd', 'hd'], quality: quality([3, 2]) });
    a.onEvent('playing');
    assert.strictEqual(e.switchSource(1), true);
    a.onEvent('playing');
    await wait(90);
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd', 'hd'], 'hand-picked source: no auto climb away from it');
    assert.deepStrictEqual(events, ['manual:2']);
    e.stop();

    // 5. VOD: the position survives a step down and the climb back; buffering caused
    //    by seeking is not evidence.
    a = new FakeAdapter(); e = new P.Engine(a, fast); events = [];
    e.on('quality', function (d) { events.push(d.action + ':' + d.q); });
    e.play({ id: 'm1', kind: 'movie', url: 'fhd' }, { urls: ['fhd', 'hd'], startAt: 600, quality: quality([3, 2]) });
    a.onEvent('playing');
    e.seekBy(30);
    stall(a); stall(a); stall(a);
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd'], 'buffering right after a seek does not count');
    a.pos = 900;
    await wait(3100); // past the seek grace (3 s) — the only slow wait in this file
    stall(a); stall(a); a.onEvent('waiting');
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd', 'hd'], 'real repeated buffering steps the film down');
    assert.strictEqual(a.loads[1].start, 900, 'same position on the lighter copy');
    a.onEvent('playing');
    await wait(90);
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd', 'hd', 'fhd']);
    assert.strictEqual(a.loads[2].start, 900, 'and the same position on the way back up');
    e.stop();

    // 6. A preview never steps quality by itself; promoting it to full screen arms auto.
    a = new FakeAdapter(); e = new P.Engine(a, fast);
    e.play({ id: 'l6', kind: 'live', url: 'fhd' }, { preview: true, urls: ['fhd', 'hd'], quality: quality([3, 2]) });
    a.onEvent('playing');
    stall(a); stall(a); stall(a);
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd'], 'preview: no auto switch nobody asked for');
    e.play({ id: 'l6', kind: 'live', url: 'fhd' }, { urls: ['fhd', 'hd'], quality: quality([3, 2]) }); // promotion
    stall(a); stall(a); a.onEvent('waiting');
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd', 'hd'], 'full screen: auto quality is armed');
    e.stop();

    // 7. No ladder (single copy / unknown qualities): playback is exactly as before.
    a = new FakeAdapter(); e = new P.Engine(a, fast);
    e.play({ id: 'l7', kind: 'live', url: 'only' }, { urls: ['only', 'backup'], quality: quality([0, 0]) });
    assert.strictEqual(e.qualityInfo(), null, 'unknown qualities: no quality menu, no claim');
    a.onEvent('playing');
    stall(a); stall(a); stall(a);
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['only']);
    e.stop();

    // 8. Auto off (Settings): the ladder exists for pinning, but nothing moves alone.
    a = new FakeAdapter(); e = new P.Engine(a, fast);
    e.play({ id: 'l8', kind: 'live', url: 'fhd' }, { urls: ['fhd', 'hd'], quality: quality([3, 2], { auto: false }) });
    a.onEvent('playing');
    stall(a); stall(a); stall(a);
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd'], 'auto off: no step down');
    assert.strictEqual(e.qualityInfo().auto, false);
    assert.strictEqual(e.setQuality(1), true, 'pinning by hand still works with auto off');
    assert.deepStrictEqual(a.loads.map(function (l) { return l.url; }), ['fhd', 'hd']);
    e.stop();
  })();
});
