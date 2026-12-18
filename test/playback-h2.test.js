// Lane H2: seek ergonomics and recovery. State-machine tests: the real engine (js/player/engine.js) and the real player
// screen (js/ui/screen-player.js) run in vm contexts on ONE fake clock and fake timers, against a stub platform adapter.
// Nothing here reads the wall clock, waits, or opens a connection; a TV is not involved (device gates: docs/TEST-MATRIX.md PB-1).
var assert = require('assert'), test = require('node:test'), fs = require('fs'), path = require('path'), vm = require('vm');
var ROOT = path.join(__dirname, '..') + path.sep;
var PC = require('../js/core/playctl.js'), S = require('../js/storage.js'), L = require('../js/core/library.js'), I = require('../js/ui/i18n.js');

/* ---------- fake clock and timers (shared by the engine and the screen) ---------- */
function Sched() {
  var s = this;
  s.t = Date.UTC(2026, 5, 1, 12, 0, 0); s.timers = []; s.seq = 0;
  s.setTimeout = function (fn, ms) { var id = ++s.seq; s.timers.push({ id: id, at: s.t + (+ms || 0), fn: fn }); return id; };
  s.clearTimeout = function (id) { s.timers = s.timers.filter(function (x) { return x.id !== id; }); };
  s.setInterval = function (fn, ms) { var id = ++s.seq; s.timers.push({ id: id, at: s.t + ms, fn: fn, every: ms }); return id; };
  s.Date = { now: function () { return s.t; } };
  s.advance = function (ms) {
    var end = s.t + ms;
    for (;;) {
      var due = s.timers.filter(function (x) { return x.at <= end; }).sort(function (a, b) { return a.at - b.at || a.id - b.id; })[0];
      if (!due) break;
      s.t = due.at;
      if (due.every) due.at += due.every; else s.timers = s.timers.filter(function (x) { return x !== due; });
      due.fn();
    }
    s.t = end;
  };
  s.pending = function () { return s.timers.length; };
}

/* ---------- the stub platform adapter (what js/player/engine.js documents) ---------- */
// Like the real adapters, it reports no length once stopped (HTML5: the source is removed; AVPlay: the player is closed)
// and none until the stream's metadata arrived (up()).
function Adapter(mediaDur) {
  this.mediaDur = mediaDur == null ? 0 : mediaDur; this.dur = 0; this.pos = 0; this.isPaused = false;
  this.loads = []; this.seeks = []; this.stops = 0; this.onEvent = function () {};
}
Adapter.prototype.load = function (url, start, session) { this.loads.push({ url: url, start: start }); this.session = session; this.pos = start || 0; this.dur = 0; this.isPaused = false; };
Adapter.prototype.play = function () { this.isPaused = false; this.onEvent('playing', null, this.session); };
Adapter.prototype.pause = function () { this.isPaused = true; this.onEvent('paused', null, this.session); };
Adapter.prototype.seek = function (s) { this.seeks.push(s); this.pos = s; };
Adapter.prototype.stop = function () { this.stops++; this.dur = 0; };
Adapter.prototype.position = function () { return this.pos; };
Adapter.prototype.duration = function () { return this.dur; };
Adapter.prototype.paused = function () { return this.isPaused; };
['audioTracks', 'textTracks'].forEach(function (n) { Adapter.prototype[n] = function () { return []; }; });
['selectAudio', 'selectText', 'setAspect', 'setRect'].forEach(function (n) { Adapter.prototype[n] = function () {}; });
Adapter.prototype.emit = function (type, data, session) { this.onEvent(type, data, session === undefined ? this.session : session); };
// The stream's metadata arrived and the first picture is up.
Adapter.prototype.up = function (dur) { if (dur != null) this.mediaDur = dur; this.dur = this.mediaDur; this.emit('ready'); this.emit('playing'); };

function engineClass(sched) {
  var sb = { module: { exports: {} }, console: console, setTimeout: sched.setTimeout, clearTimeout: sched.clearTimeout, Date: sched.Date };
  sb.require = function (p) { return require(path.join(ROOT, 'js', 'player', p)); };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(ROOT + 'js/player/engine.js', 'utf8'), sb);
  return sb.module.exports;
}
// An engine on a fake clock. opts: engine options (defaults), dur: the stream's length.
function engineRig(opts) {
  opts = opts || {};
  var sched = new Sched(), P = engineClass(sched), a = new Adapter(opts.dur == null ? 1200 : opts.dur), net = { on: true };
  var e = new P.Engine(a, Object.assign({ isOnline: function () { return net.on; } }, opts.engine || {}));
  var log = { progress: [], states: [], errors: [], loads: [] };
  e.on('progress', function (p, d) { log.progress.push([p, d]); });
  e.on('state', function (s) { log.states.push(s); });
  e.on('error', function (c) { log.errors.push(c); });
  e.on('load', function (it, info) { log.loads.push(info); });
  return { sched: sched, P: P, a: a, e: e, log: log, net: net,
    vod: function (id, startAt) { return { id: id || 'm1', kind: 'movie', url: 'http://h/' + (id || 'm1') + '.mp4', alts: opts.alts || [] }; } };
}
var MOVIE = { id: 'a:m:1', kind: 'movie', title: 'A film', url: 'http://h/m1.mp4' };

/* ---------- playctl: the pure pieces ---------- */
test('seekTarget: stays inside the video, never moves against its direction, unknown length does not move forward', function () {
  assert.strictEqual(PC.seekTarget(100, 1, 10, 600), 110);
  assert.strictEqual(PC.seekTarget(100, -1, 10, 600), 90);
  assert.strictEqual(PC.seekTarget(5, -1, 30, 600), 0, 'floors at the start');
  assert.strictEqual(PC.seekTarget(590, 1, 300, 600), 597, 'END_MARGIN before the end');
  // short episode: the step is longer than the video
  assert.strictEqual(PC.seekTarget(5, 1, 300, 45), 42);
  assert.strictEqual(PC.seekTarget(0, 1, 300, 45), 42);
  // inside the last END_MARGIN seconds, or a clip shorter than the margin: a forward skip stays put (it used to jump back)
  assert.strictEqual(PC.seekTarget(99, 1, 10, 100), 99);
  assert.strictEqual(PC.seekTarget(1, 1, 10, 2), 1);
  assert.strictEqual(PC.seekTarget(2, 1, 10, 3), 2);
  // a backward skip never moves forward either
  assert.strictEqual(PC.seekTarget(99, -1, 10, 100), 89);
  assert.ok(PC.seekTarget(99, -1, 0, 100) <= 99);
  // unknown length (0, NaN, Infinity, negative): nothing to measure a forward skip against
  [0, NaN, Infinity, -5, undefined, null].forEach(function (d) { assert.strictEqual(PC.seekTarget(40, 1, 30, d), 40, String(d)); });
  assert.strictEqual(PC.seekTarget(40, -1, 30, 0), 10, 'backward still works without a length');
  // bad numbers
  assert.strictEqual(PC.seekTarget(NaN, 1, 10, 100), 10);
  assert.strictEqual(PC.seekTarget(-4, 1, 10, 100), 10);
  assert.strictEqual(PC.seekTarget(10, 1, NaN, 100), 10);
  assert.strictEqual(PC.seekTarget(10, 1, -3, 100), 10);
});

test('skip ramp: 10 s, 30 s, 1 min, 5 min while held; a pause or the other direction starts again', function () {
  var r = new PC.SkipRamp(), t = 10000, steps = [];
  for (var i = 0; i < 40; i++) { steps.push(r.press(1, t)); t += 100; } // a held key: 10 presses a second
  var counted = steps.filter(Boolean);
  assert.strictEqual(counted[0], 10);
  assert.deepStrictEqual(counted.filter(function (x, i) { return i === 0 || x !== counted[i - 1]; }), [10, 30, 60, 300], 'the step climbs, one level at a time');
  assert.ok(steps.some(function (x) { return x === 0; }), 'key repeats closer than the minimum gap are ignored (they add no distance)');
  assert.ok(counted.length < steps.length / 2 + 1);
  t += 3000; // released
  assert.strictEqual(r.press(1, t), 10, 'a pause starts at 10 s again');
  assert.strictEqual(r.press(1, t + 450), 30);
  assert.strictEqual(r.press(-1, t + 900), 10, 'the other direction starts again');
  r.reset();
  assert.strictEqual(r.press(1, t + 1000), 10);
});

test('skip ramp: the clock going backwards starts a new run; presses are not ignored until it catches up', function () {
  var r = new PC.SkipRamp();
  assert.strictEqual(r.press(1, 5000000), 10);
  assert.strictEqual(r.press(1, 5000450), 30);
  // the TV corrected its clock an hour back
  assert.strictEqual(r.press(1, 5000450 - 3600000), 10, 'a new run, not 0');
  assert.strictEqual(r.press(1, 5000450 - 3600000 + 450), 30, 'and it ramps from there');
  assert.strictEqual(r.press(1, NaN), 10, 'a bad clock value cannot wedge it either');
});

/* ---------- engine: seek ---------- */
test('seekTo: only a finite time, inside the video, on a loaded stream; seek while paused stays paused', function () {
  var r = engineRig(), e = r.e, a = r.a;
  e.play(r.vod('m1'));
  assert.strictEqual(e.seekTo(100), false, 'loading: nothing to seek in');
  assert.deepStrictEqual(a.seeks, []);
  a.up();
  assert.strictEqual(e.state, 'playing');
  [NaN, Infinity, -Infinity, undefined, 'abc'].forEach(function (x) { assert.strictEqual(e.seekTo(x), false, String(x)); });
  assert.deepStrictEqual(a.seeks, [], 'a bad target never reaches the platform');
  assert.ok(isFinite(e.position()), 'and never becomes the position');
  assert.strictEqual(e.seekTo(-50), true); assert.strictEqual(a.seeks.pop(), 0, 'negative clamps to the start');
  assert.strictEqual(e.seekTo(5000), true); assert.strictEqual(a.seeks.pop(), 1198, 'beyond the end clamps inside the video');
  assert.strictEqual(e.seekTo('90'), true); assert.strictEqual(a.seeks.pop(), 90);
  assert.strictEqual(e.seekBy(NaN), false);
  assert.strictEqual(e.seekBy(10), true); assert.strictEqual(a.seeks.pop(), 100);
  // paused: the seek lands, the state stays paused, resume plays on from there
  e.togglePause(); assert.strictEqual(e.state, 'paused');
  assert.strictEqual(e.seekTo(300), true);
  assert.strictEqual(e.state, 'paused'); assert.strictEqual(e.position(), 300);
  e.togglePause(); assert.strictEqual(e.state, 'playing'); assert.strictEqual(e.position(), 300);
  e.stop();
});

test('seekTo is refused while loading, retrying, waiting for the network, failed, ended and stopped', function () {
  var r = engineRig({ engine: { vodAttempts: 2 } }), e = r.e, a = r.a, t = r.sched;
  e.play(r.vod('m1')); a.up();
  // a failure: retrying
  a.emit('error', 'network');
  assert.strictEqual(e.state, 'retrying');
  a.dur = 1200; // a platform that still reports the old length must not matter
  assert.strictEqual(e.seekTo(60), false);
  t.advance(2000); // the retry loads again
  assert.strictEqual(e.state, 'loading'); a.dur = 1200;
  assert.strictEqual(e.seekTo(60), false, 'loading');
  a.up();
  // offline
  a.emit('waiting'); r.net.on = false; e.setOnline(false); a.dur = 1200;
  assert.strictEqual(e.state, 'offline');
  assert.strictEqual(e.seekTo(60), false, 'waiting for the network');
  // out of attempts: error
  r.net.on = true; e.setOnline(true); a.emit('error', 'network'); t.advance(5000); a.emit('error', 'network'); t.advance(5000);
  a.dur = 1200;
  assert.strictEqual(e.state, 'error');
  assert.strictEqual(e.seekTo(60), false, 'failed');
  e.retry(); a.up(); a.emit('ended');
  a.dur = 1200;
  assert.strictEqual(e.state, 'ended');
  assert.strictEqual(e.seekTo(60), false, 'ended');
  e.stop(); a.dur = 1200;
  assert.strictEqual(e.seekTo(60), false, 'stopped');
  assert.deepStrictEqual(a.seeks, [], 'not one seek reached the platform');
});

test('unknown duration: not seekable, no seek, no saved progress; becomes seekable when the length is learned', function () {
  var r = engineRig({ dur: 0 }), e = r.e, a = r.a;
  e.play(r.vod('m1')); a.up();
  assert.strictEqual(e.state, 'playing');
  [0, NaN, Infinity, -1].forEach(function (d) {
    a.dur = d;
    assert.strictEqual(e.duration(), 0, String(d)); assert.strictEqual(e.seekable(), false);
    assert.strictEqual(e.seekTo(30), false); assert.strictEqual(e.seekBy(10), false);
  });
  assert.deepStrictEqual(a.seeks, []);
  // a player that learns the length late (HTML5 on a stream whose metadata comes after the first frame)
  a.dur = 600; a.emit('ready');
  assert.strictEqual(e.seekable(), true); assert.strictEqual(e.seekTo(30), true); assert.deepStrictEqual(a.seeks, [30]);
  e.stop();
});

test('a live stream is never seekable, whatever the platform reports', function () {
  var r = engineRig(), e = r.e, a = r.a;
  e.play({ id: 'l1', kind: 'live', url: 'http://h/1.ts' }); a.up();
  assert.strictEqual(e.seekable(), false); assert.strictEqual(e.seekTo(30), false); assert.deepStrictEqual(a.seeks, []);
  e.stop();
});

/* ---------- engine: progress is not lost ---------- */
test('progress keeps the last known length when the platform reports none (network wait, failure, suspend, stop)', function () {
  // stop while waiting for the network
  var r = engineRig(), e = r.e, a = r.a;
  e.play(r.vod('m1')); a.up(); a.pos = 600; a.emit('time');
  a.emit('waiting'); r.net.on = false; e.setOnline(false); a.pos = 0; // buffering stalled and the TV went offline: the adapter is stopped
  assert.strictEqual(e.state, 'offline');
  r.log.progress.length = 0;
  e.stop();
  assert.deepStrictEqual(r.log.progress, [[600, 1200]], 'stop reports where the video was, with its length');

  // suspend while waiting for the network
  r = engineRig(); e = r.e; a = r.a;
  e.play(r.vod('m1')); a.up(); a.pos = 480; a.emit('time');
  a.emit('waiting'); r.net.on = false; e.setOnline(false); r.log.progress.length = 0;
  e.suspend();
  assert.deepStrictEqual(r.log.progress, [[480, 1200]]);
  e.stop();

  // the retries ran out: the failure reports the position reached, not one up to 15 s older
  r = engineRig({ engine: { vodAttempts: 1, progressEveryMs: 60000 } }); e = r.e; a = r.a;
  e.play(r.vod('m1')); a.up(); a.pos = 700; a.emit('time'); r.log.progress.length = 0;
  a.pos = 725; a.emit('time'); // not reported: the periodic report is 60 s apart
  assert.deepStrictEqual(r.log.progress, []);
  a.emit('error', 'network');
  assert.strictEqual(e.state, 'error');
  assert.deepStrictEqual(r.log.progress, [[725, 1200]]);
  e.stop();

  // nothing is reported for a play that never got a picture (no length, nothing to resume)
  r = engineRig({ engine: { vodAttempts: 1 } }); e = r.e; a = r.a;
  e.play(r.vod('m1'), { startAt: 300 }); e.item && 0;
  a.emit('error', 'network');
  assert.strictEqual(e.state, 'error'); assert.deepStrictEqual(r.log.progress, []);
  // a live stream never reports progress
  r = engineRig({ engine: { liveAttempts: 1 } }); e = r.e; a = r.a;
  e.play({ id: 'l1', kind: 'live', url: 'http://h/1.ts' }); a.up(); a.pos = 50; a.emit('time'); a.emit('error', 'network');
  e.stop();
  assert.deepStrictEqual(r.log.progress, []);
});

test('progress reaches the saved library: stop first, then flush (profile switch, exit, sleep end)', function () {
  // The order the app's exit paths must use: engine.stop() reports the last progress, flush() writes it.
  function run(order) {
    var store = S.makeStore(S.memoryLs()), lib = new L.Library(store, 'p'), r = engineRig(), e = r.e, a = r.a;
    e.on('progress', function (pos, dur) { lib.saveProgress(MOVIE, pos, dur); });
    e.play(r.vod('a:m:1')); a.up(); a.pos = 640; a.emit('time');
    r.log.progress.length = 0;
    if (order === 'stop-first') { e.stop(); lib.flush(); } else { lib.flush(); e.stop(); }
    var reread = new L.Library(store, 'p'), p = reread.progressOf(MOVIE.id);
    return p ? p.pos : null;
  }
  // 'time' above already reported 640 once (the first periodic report), so make the last report older than the stop
  var store = S.makeStore(S.memoryLs()), lib = new L.Library(store, 'p'), r = engineRig({ engine: { progressEveryMs: 600000 } }), e = r.e, a = r.a;
  e.on('progress', function (pos, dur) { lib.saveProgress(MOVIE, pos, dur); });
  e.play(r.vod('a:m:1')); a.up(); a.pos = 100; a.emit('time'); lib.flush();
  a.pos = 640; a.emit('time'); // 600 s of reporting interval: not reported yet
  var before = new L.Library(store, 'p').progressOf(MOVIE.id);
  assert.strictEqual(before.pos, 100);
  e.stop(); lib.flush();
  assert.strictEqual(new L.Library(store, 'p').progressOf(MOVIE.id).pos, 640, 'stop, then flush: the last position is saved');
  // flush first (the old order in the exit, profile-switch and sleep-end paths): the stop's report waits for a timer that never runs
  store = S.makeStore(S.memoryLs()); lib = new L.Library(store, 'p'); r = engineRig({ engine: { progressEveryMs: 600000 } }); e = r.e; a = r.a;
  e.on('progress', function (pos, dur) { lib.saveProgress(MOVIE, pos, dur); });
  e.play(r.vod('a:m:1')); a.up(); a.pos = 100; a.emit('time'); lib.flush(); a.pos = 640; a.emit('time');
  lib.flush(); e.stop();
  assert.strictEqual(new L.Library(store, 'p').progressOf(MOVIE.id).pos, 100, 'flush, then stop: the last 540 s are lost');
  void run;
  // and the app's three exit paths use the right order
  var app = fs.readFileSync(ROOT + 'js/app.js', 'utf8');
  assert.ok(!/app\.lib\.flush\(\);\s*app\.engine\.stop\(\)/.test(app), 'no exit path flushes before the engine reports its progress');
  assert.strictEqual((app.match(/app\.engine\.stop\(\);\s*app\.lib\.flush\(\)/g) || []).length, 3, 'exit, profile switch and sleep end stop first, then flush');
});

test('saveProgress refuses a position that is not a finite number (NaN was stored, Infinity marked the title watched)', function () {
  var lib = new L.Library(S.makeStore(S.memoryLs()), 'p');
  lib.saveProgress(MOVIE, NaN, 1200); lib.saveProgress(MOVIE, Infinity, 1200); lib.saveProgress(MOVIE, undefined, 1200); lib.saveProgress(MOVIE, 'x', 1200);
  assert.strictEqual(lib.progressOf(MOVIE.id), null); assert.ok(!lib.isWatched(MOVIE.id));
  lib.saveProgress(MOVIE, 300, 1200); assert.strictEqual(lib.progressOf(MOVIE.id).pos, 300);
  lib.saveProgress(MOVIE, NaN, 1200); assert.strictEqual(lib.progressOf(MOVIE.id).pos, 300, 'a bad report leaves the good one');
  lib.saveProgress(MOVIE, 300, NaN); lib.saveProgress(MOVIE, 300, 0); lib.saveProgress(MOVIE, 300, Infinity);
  assert.strictEqual(lib.progressOf(MOVIE.id).dur, 1200, 'a length that is not known saves nothing');
});

/* ---------- engine: latest request wins, source switch, offline recovery, lifecycle, reset ---------- */
test('latest request wins: late events of an older load change nothing, one connection at a time', function () {
  var r = engineRig({ alts: ['http://h/alt1.mp4', 'http://h/alt2.mp4'] }), e = r.e, a = r.a;
  e.play(r.vod('m1')); a.up(); a.pos = 250; a.emit('time');
  var s1 = a.session;
  assert.strictEqual(e.switchSource(1), true);
  var s2 = a.session;
  assert.notStrictEqual(s1, s2);
  assert.strictEqual(e.switchSource(2), true, 'a second pick while the first loads: the newest wins');
  assert.strictEqual(a.loads.length, 3);
  assert.deepStrictEqual(a.loads.map(function (l) { return l.url.split('/').pop(); }), ['m1.mp4', 'alt1.mp4', 'alt2.mp4']);
  assert.strictEqual(a.loads[2].start, 250, 'a film keeps its place across the switch');
  // late events from the two older loads
  a.emit('playing', null, s1); a.emit('error', 'unsupported', s1); a.emit('ended', null, s2); a.emit('error', 'network', s2);
  assert.strictEqual(e.state, 'loading'); assert.strictEqual(e.attempt, 0);
  assert.strictEqual(a.loads.length, 3, 'a stale callback opened nothing');
  a.up();
  assert.strictEqual(e.state, 'playing'); assert.strictEqual(e.sourceInfo().index, 3);
  // a seek is refused between the switch and the first picture of the new source
  e.switchSource(0); a.dur = 1200;
  assert.strictEqual(e.seekTo(900), false); assert.deepStrictEqual(a.seeks, []);
  e.stop();
});

test('a new item replaces the old one: its late events and its pending timers do nothing', function () {
  var r = engineRig(), e = r.e, a = r.a, t = r.sched;
  e.play({ id: 'A', kind: 'movie', url: 'http://h/a.mp4' }); a.up(); a.pos = 90; a.emit('time');
  var sA = a.session;
  e.play({ id: 'B', kind: 'movie', url: 'http://h/b.mp4' });
  a.emit('ended', null, sA); a.emit('error', 'network', sA);
  assert.strictEqual(e.item.id, 'B'); assert.strictEqual(e.state, 'loading');
  assert.strictEqual(a.loads[1].start, 0, 'B starts at 0, not at A\'s position');
  t.advance(1000);
  assert.strictEqual(a.loads.length, 2);
  e.stop();
  assert.strictEqual(t.pending(), 0, 'stop leaves no engine timer behind');
});

test('offline recovery: waits without spending attempts, then exactly one load; a second online event adds none', function () {
  var r = engineRig(), e = r.e, a = r.a, t = r.sched;
  e.play(r.vod('m1')); a.up(); a.pos = 400; a.emit('time');
  a.emit('waiting');
  assert.strictEqual(e.state, 'buffering');
  var spent = e.totalAttempts, loads = a.loads.length;
  r.net.on = false; e.setOnline(false);
  assert.strictEqual(e.state, 'offline');
  t.advance(60000);
  assert.strictEqual(e.totalAttempts, spent, 'no attempt spent while offline');
  assert.strictEqual(a.loads.length, loads, 'no connection opened while offline');
  r.net.on = true; e.setOnline(true); e.setOnline(true); e.setOnline(true);
  assert.strictEqual(a.loads.length, loads + 1, 'exactly one reconnect');
  assert.strictEqual(a.loads[loads].start, 400, 'resumes where it was');
  assert.strictEqual(e.totalAttempts, spent + 1);
  a.up(); assert.strictEqual(e.state, 'playing');
  // the 'online' event can be missed: the platform poll finds the network again
  a.emit('waiting'); r.net.on = false; e.setOnline(false); assert.strictEqual(e.state, 'offline');
  r.net.on = true; t.advance(3100);
  assert.strictEqual(e.state, 'loading'); assert.strictEqual(a.loads.length, loads + 2);
  e.stop();
});

test('offline for too long: the wait ends with the offline error, the viewer\'s Try Again starts fresh', function () {
  var r = engineRig(), e = r.e, a = r.a, t = r.sched;
  e.play(r.vod('m1')); a.up();
  a.emit('waiting'); r.net.on = false; e.setOnline(false);
  t.advance(121000);
  assert.strictEqual(e.state, 'error'); assert.deepStrictEqual(r.log.errors, ['offline']);
  r.net.on = true; e.retry();
  assert.strictEqual(e.state, 'loading'); assert.strictEqual(e.totalAttempts, 1);
  e.stop();
});

test('lifecycle: suspend releases the stream, resume opens one, a repeated resume opens none, progress is kept', function () {
  var r = engineRig(), e = r.e, a = r.a, t = r.sched;
  e.play(r.vod('m1')); a.up(); a.pos = 300; a.emit('time');
  var stops = a.stops, loads = a.loads.length;
  r.log.progress.length = 0;
  e.suspend();
  assert.strictEqual(e.state, 'idle'); assert.deepStrictEqual(r.log.states.slice(-1), ['suspended']);
  assert.strictEqual(a.stops, stops + 1, 'the connection is released');
  assert.deepStrictEqual(r.log.progress, [[300, 1200]]);
  t.advance(600000); // hours in the background change nothing
  assert.strictEqual(a.loads.length, loads);
  assert.strictEqual(e.restore(function (it) { return it.id === 'm1'; }), true);
  assert.strictEqual(a.loads.length, loads + 1); assert.strictEqual(a.loads[loads].start, 300);
  assert.strictEqual(e.restore(), false, 'a second resume event');
  e.setOnline(true); e.setOnline(true);
  assert.strictEqual(a.loads.length, loads + 1, 'and the online events that come with a resume: still one stream');
  a.up(); assert.strictEqual(e.state, 'playing');
  e.suspend(); e.suspend();
  assert.strictEqual(r.log.progress.length, 2, 'a second suspend has nothing to report');
  e.stop();
});

test('lifecycle: suspend while offline, resume while offline waits (no load), the network then gives one load', function () {
  var r = engineRig(), e = r.e, a = r.a;
  e.play(r.vod('m1')); a.up(); a.pos = 200; a.emit('time');
  a.emit('waiting'); r.net.on = false; e.setOnline(false);
  var loads = a.loads.length;
  e.suspend();
  e.setOnline(r.net.on); // the app resyncs before restoring
  e.restore();
  assert.strictEqual(a.loads.length, loads, 'offline: nothing opened');
  assert.strictEqual(e.state, 'offline');
  r.net.on = true; e.setOnline(true);
  assert.strictEqual(a.loads.length, loads + 1); assert.strictEqual(a.loads[loads].start, 200);
  e.stop();
});

test('lifecycle: a stop on purpose, a failure or an ended video is not brought back by a resume', function () {
  var r = engineRig({ engine: { vodAttempts: 1 } }), e = r.e, a = r.a;
  e.play(r.vod('m1')); a.up(); e.suspend(); e.stop();
  assert.strictEqual(e.restore(), false, 'stopped while suspended');
  e.play(r.vod('m2')); a.emit('error', 'network'); assert.strictEqual(e.state, 'error');
  var loads = a.loads.length; e.suspend();
  assert.strictEqual(e.state, 'error', 'the error box stays');
  assert.strictEqual(e.restore(), false); assert.strictEqual(a.loads.length, loads);
  e.play(r.vod('m3')); a.up(); a.emit('ended'); e.suspend();
  assert.strictEqual(e.restore(), false);
  e.stop();
});

test('lifecycle: a title that disappeared while suspended is not restored', function () {
  var r = engineRig(), e = r.e, a = r.a;
  e.play(r.vod('m1')); a.up(); e.suspend();
  var loads = a.loads.length;
  assert.strictEqual(e.restore(function () { return false; }), false);
  assert.strictEqual(a.loads.length, loads); assert.strictEqual(e.state, 'idle'); assert.strictEqual(e.item, null);
});

test('retry budget: ten connections for one play however many sources, never more than one at a time; reset starts fresh', function () {
  var r = engineRig({ alts: ['http://h/b.mp4', 'http://h/c.mp4'], engine: { vodAttempts: 5, backoffBaseMs: 10, backoffCapMs: 10 } }), e = r.e, a = r.a, t = r.sched;
  e.play(r.vod('m1'));
  for (var i = 0; i < 40 && e.state !== 'error'; i++) { a.emit('error', 'network'); t.advance(20); }
  assert.strictEqual(e.state, 'error');
  assert.strictEqual(a.loads.length, 10, 'the play\'s budget');
  assert.ok(e.lastDiag.capped); assert.strictEqual(e.totalAttempts, 10);
  // the viewer's own Try Again: a fresh budget, a single load
  e.retry();
  assert.strictEqual(a.loads.length, 11); assert.strictEqual(e.totalAttempts, 1); assert.strictEqual(e.attempt, 0);
  a.up(); assert.strictEqual(e.state, 'playing');
  // a new play resets position, length and error
  a.pos = 800; a.emit('time');
  e.play(r.vod('m9'), { startAt: 5 });
  assert.strictEqual(e.lastDur, 0); assert.strictEqual(e.lastPos, 5); assert.strictEqual(e.error, null); assert.strictEqual(e.totalAttempts, 1);
  e.stop();
  assert.strictEqual(t.pending(), 0);
});

/* ---------- the real player screen on the real engine ---------- */
function anyProxy() {
  var f = function () { return anyProxy(); };
  return new Proxy(f, { get: function (t, k) { if (k === Symbol.toPrimitive) return function () { return ''; }; if (k === 'then') return undefined; return anyProxy(); }, set: function () { return true; }, apply: function () { return anyProxy(); }, construct: function () { return anyProxy(); } });
}
function screenRig(opts) {
  opts = opts || {};
  var sched = new Sched(), P = engineClass(sched), a = new Adapter(opts.dur == null ? 1200 : opts.dur), net = { on: true };
  var E = new P.Engine(a, Object.assign({ isOnline: function () { return net.on; } }, opts.engine || {}));
  var els = [], menus = [], instances = [], times = [], toasts = [], backs = [];
  function mkEl(tag, cls, text) {
    var e = { tag: tag, name: cls || '', className: cls || '', textContent: text || '', style: {}, children: [], appendChild: function (c) { e.children.push(c); return c; }, setAttribute: function () {}, removeChild: function () {}, parentNode: null };
    els.push(e); return e;
  }
  var dom = new Proxy({ h: mkEl, clear: function () {}, dirAuto: function (x) { return x; } }, { get: function (t, k) { return k in t ? t[k] : function () { return anyProxy(); }; } });
  var uiObj = {
    menu: function (o) { menus.push(o); },
    Buttons: function () { instances.push(this); this.list = []; this.i = 0; this.focused = false; this.set = function (l) { this.list = l; }; this.setFocused = function (f) { this.focused = f; }; this.key = function () {}; this.click = function () {}; this.render = function () {}; },
    timeEntry: function (o) { times.push(o); return { layer: { parentNode: null } }; }, closeModal: function () {}, hdir: function () { return 1; },
    playStatus: function (E2) { return E2.state === 'offline' ? 'offline' : ''; }
  };
  var UIm = anyProxy();
  var lib = new L.Library(opts.store || S.makeStore(S.memoryLs()), 'p');
  var series = opts.series || null;
  var xtream = opts.source || null;
  var app = { engine: E, lib: lib, top: function () { return { name: 'player' }; }, toast: function (m) { toasts.push(m); }, back: function () { backs.push(1); },
    isPrivate: function () { return false; }, guide: { nowNext: function () { return {}; } },
    catalog: { get: function (id) { return series && id === series.id ? series : null; }, episodesOf: function (s) { var out = []; (s.seasons || []).forEach(function (se) { out = out.concat(se.episodes || []); }); return out; } },
    sourceOf: function () { return xtream; }, subState: function () { return opts.subState || { s: {} }; },
    liveSources: function () { return null; }, movieLadder: function () { return null; }, qualityOpts: function () { return {}; }, notePlayedVersion: function () {},
    canTimeshift: function () { return false; }, canCatchup: function () { return false; }, upkeep: function () {}, isBlocked: function () { return false; },
    homeBgWanted: function () { return false; }, liveContext: [], sleepAt: 0 };
  app = new Proxy(app, { get: function (t, k) { return k in t ? t[k] : function () { return ''; }; }, set: function (t, k, v) { t[k] = v; return true; } });
  var ITV = { dom: dom, ui: new Proxy(uiObj, { get: function (t, k) { return k in t ? t[k] : UIm[k]; } }), util: require('../js/core/util.js'), i18n: I, screens: {},
    playctl: PC, cinema: require('../js/core/cinema.js'), titles: require('../js/core/titles.js'), subs: require('../js/player/subs.js'), trackprefs: require('../js/core/trackprefs.js'),
    playerr: require('../js/core/playerr.js'), subscription: require('../js/core/subscription.js'), platform: { online: function () { return net.on; } },
    keyhelp: anyProxy(), imgqueue: { FOCUSED: 0 }, chGroups: anyProxy(), numberEntry: Object.assign(function () {}, { key: function () { return false; } }), channelNumberDialog: function () {} };
  var sandbox = { ITV: ITV, document: anyProxy(), console: console, Date: sched.Date, Math: Math, JSON: JSON, String: String, Object: Object, Array: Array,
    setTimeout: sched.setTimeout, clearTimeout: sched.clearTimeout, setInterval: sched.setInterval, clearInterval: sched.clearTimeout };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(ROOT + 'js/ui/screen-player.js', 'utf8'), sandbox);
  var scr = sandbox.ITV.screens.player(app);
  I.setLang('en');
  function el(name) { var f = els.filter(function (x) { return x.name === name; })[0]; assert.ok(f, 'no element ' + name); return f; }
  var h = { sched: sched, a: a, E: E, lib: lib, app: app, scr: scr, net: net, menus: menus, times: times, toasts: toasts, backs: backs, el: el,
    key: function (k) { return scr.key(k); },
    advance: function (ms) { sched.advance(ms); },
    // enter the player and bring the stream up (metadata and first picture)
    play: function (item, o) { o = o || {}; h.item = item; scr.enter({ item: item, startAt: o.startAt || 0 }); if (o.up !== false) { a.up(o.dur); if (o.pos != null) { a.pos = o.pos; a.emit('time'); } } },
    row: function (label) { var r = instances[0].list.filter(function (x) { return x.label === label; })[0]; return r; },
    openRow: function () { scr.key('UP'); return instances[0].list; },
    errText: function () { return el('player-error-msg').textContent; },
    errLabels: function () { return JSON.parse(JSON.stringify(instances[1].list.map(function (x) { return x.label; }))); },
    close: function () { scr.leave('home'); E.stop(); } };
  return h;
}
var EP1 = { id: 'a:e:1', kind: 'episode', seriesId: 'a:s:1', title: 'One', season: 1, episode: 1, url: 'http://h/e1.mp4' };
var EP2 = { id: 'a:e:2', kind: 'episode', seriesId: 'a:s:1', title: 'Two', season: 1, episode: 2, url: 'http://h/e2.mp4' };
var SERIES = { id: 'a:s:1', seasons: [{ season: 1, episodes: [EP1, EP2] }] };

test('screen: holding fast forward shows 10 s, 30 s, 1 min, 5 min (never "+0 s"), and seeks once, 650 ms after the last press', function () {
  var h = screenRig({ dur: 7200 });
  h.play(MOVIE, { pos: 100 });
  var shown = [];
  for (var i = 0; i < 30; i++) { h.key('FF'); shown.push(h.el('osd-skip').textContent); h.advance(33); } // a held key: 30 presses a second
  assert.ok(shown.every(function (s) { return !/\+0\b/.test(s) && /\+/.test(s); }), 'an ignored key repeat never writes +0: ' + JSON.stringify(shown.filter(function (s) { return /\+0\b/.test(s); })));
  var seen = {}; shown.forEach(function (s) { seen[s.replace(/[\u202A\u202C]/g, '')] = 1; });
  assert.ok(seen['\u00BB\u00BB +10 s'] && seen['\u00BB\u00BB +30 s'], JSON.stringify(Object.keys(seen)));
  assert.deepStrictEqual(h.a.seeks, [], 'nothing is sent while the key is held');
  h.advance(500); assert.deepStrictEqual(h.a.seeks, [], 'still inside the 650 ms window');
  h.advance(200); assert.strictEqual(h.a.seeks.length, 1, 'one seek');
  assert.ok(h.a.seeks[0] > 100 && h.a.seeks[0] <= 7197);
  h.close();
});

test('screen: a skip never lands outside a short episode and never jumps backwards near the end', function () {
  // 45 s clip, 5 min step: lands 3 s before the end
  var h = screenRig({ dur: 45 });
  h.play(MOVIE, { pos: 5 });
  h.key('FF'); h.advance(700); assert.deepStrictEqual(h.a.seeks, [15]);
  h.close();
  h = screenRig({ dur: 45 });
  h.play(MOVIE, { pos: 5 });
  for (var i = 0; i < 12; i++) { h.key('FF'); h.advance(450); } // climbs to the 5 minute step
  h.advance(700);
  assert.ok(h.a.seeks.length >= 1);
  h.a.seeks.forEach(function (s) { assert.ok(s <= 42 && s >= 5, String(s)); });
  for (i = 1; i < h.a.seeks.length; i++) assert.ok(h.a.seeks[i] >= h.a.seeks[i - 1], 'forward skips never go back');
  h.close();
  // a clip hardly longer than the end margin: forward does not rewind, backward goes to the start
  h = screenRig({ dur: 4 });
  h.play(MOVIE, { pos: 2 });
  h.key('FF'); h.advance(700);
  assert.ok(h.a.seeks.every(function (s) { return s >= 2; }), 'FF in a 4 s clip never seeks backwards: ' + JSON.stringify(h.a.seeks));
  h.key('RW'); h.advance(700);
  assert.strictEqual(h.a.seeks[h.a.seeks.length - 1], 0);
  h.close();
  // inside the last 3 seconds of a longer video
  h = screenRig({ dur: 100 });
  h.play(MOVIE, { pos: 99 });
  h.key('FF'); h.advance(700);
  assert.ok(h.a.seeks.every(function (s) { return s >= 98; }), 'no jump back from 99 s: ' + JSON.stringify(h.a.seeks));
  h.close();
  // the LEFT / RIGHT keys share the rule
  h = screenRig({ dur: 100 });
  h.play(MOVIE, { pos: 99 });
  h.key('RIGHT'); h.advance(700);
  assert.ok(h.a.seeks.every(function (s) { return s >= 98; }), JSON.stringify(h.a.seeks));
  h.close();
});

test('screen: unknown duration: no time bar, no length, no skip, no Go to time, no saved progress', function () {
  var h = screenRig({ dur: 0 });
  h.play(MOVIE, { pos: 120 });
  assert.strictEqual(h.E.seekable(), false);
  h.key('FF'); h.key('RW'); h.key('RIGHT'); h.key('LEFT'); h.key('GREEN'); h.advance(2000);
  assert.deepStrictEqual(h.a.seeks, []); assert.deepStrictEqual(h.times, [], 'no Go to time dialog');
  assert.strictEqual(h.el('osd-bar').style.visibility, 'hidden');
  assert.strictEqual(h.el('osd-tend').textContent, ''); assert.strictEqual(h.el('osd-tleft').textContent, '');
  var labels = h.openRow().map(function (x) { return x.label; });
  ['player.rewind', 'player.forward', 'player.goto', 'common.restart'].forEach(function (k) { assert.ok(labels.indexOf(I.t(k)) < 0 && !labels.some(function (l) { return l.indexOf(I.t(k)) >= 0; }), k + ' is offered without a length'); });
  h.E.stop();
  assert.strictEqual(h.lib.progressOf(MOVIE.id), null, 'nothing is saved without a length');
  h.close();
  // the length arrives late: the controls follow
  h = screenRig({ dur: 0 });
  h.play(MOVIE, { pos: 10 });
  h.a.dur = 600; h.a.emit('time');
  h.key('FF'); h.advance(700);
  assert.strictEqual(h.a.seeks.length, 1);
  h.close();
});

test('screen: the newest request wins: a second skip replaces the first, Go to time replaces a pending skip', function () {
  var h = screenRig({ dur: 3600 });
  h.play(MOVIE, { pos: 600 });
  h.key('FF'); h.advance(300); h.key('FF'); h.advance(700);
  assert.strictEqual(h.a.seeks.length, 1, 'two presses, one seek');
  h.a.seeks.length = 0;
  // Go to time while a skip is pending: the skip is dropped, the typed time is applied
  h.key('RW'); h.advance(100);
  h.key('GREEN');
  assert.strictEqual(h.times.length, 1);
  h.advance(2000);
  assert.deepStrictEqual(h.a.seeks, [], 'the pending skip did not fire under the dialog');
  h.times[0].onEnter(1800);
  assert.deepStrictEqual(h.a.seeks, [1800]);
  h.close();
});

test('screen: Go to time typed for one video is never applied to another', function () {
  var h = screenRig({ dur: 3600, series: SERIES });
  h.play(EP1, { pos: 100 });
  h.key('GREEN');
  assert.strictEqual(h.times.length, 1);
  var old = h.times[0];
  // another episode starts while the dialog is still on screen
  h.scr.enter({ item: EP2, startAt: 0 }); h.a.up(3600);
  h.a.seeks.length = 0;
  old.onEnter(3000);
  assert.deepStrictEqual(h.a.seeks, [], 'the second episode was not seeked with a time checked against the first');
  old.onChange && old.onChange(3000);
  h.close();
});

test('screen: a pending skip is dropped when the source is switched, the stream fails, ends or the player is left', function () {
  var h = screenRig({ dur: 3600, engine: {} });
  var item = { id: 'a:m:5', kind: 'movie', title: 'Five', url: 'http://h/5.mp4', alts: ['http://h/5b.mp4'] };
  h.play(item, { pos: 600 });
  // source switch (the Switch source control)
  h.key('FF'); h.advance(100);
  var sw = h.openRow().filter(function (x) { return x.label === I.t('player.switchSource'); })[0];
  assert.ok(sw, 'a source switch control exists with alternates');
  sw.action();
  h.a.dur = 3600; // the new source's metadata arrives before the pending timer would have fired
  h.advance(2000);
  assert.deepStrictEqual(h.a.seeks, [], 'the skip belonged to the old stream');
  assert.strictEqual(h.el('osd-bar-seek').style.display, 'none', 'and no seek mark stays on the bar');
  h.a.up();
  // an error right after a skip
  h.key('FF'); h.advance(100);
  h.a.emit('error', 'unsupported'); // not retried: the play fails at once
  h.advance(2000);
  assert.deepStrictEqual(h.a.seeks, []);
  // leave: the timers are gone
  h.E.retry(); h.a.up(); h.key('FF'); h.advance(100);
  h.scr.leave('home');
  h.advance(5000);
  assert.deepStrictEqual(h.a.seeks, []);
  h.E.stop();
});

test('screen: a skip that was never applied is not saved as progress when the next episode takes over', function () {
  var h = screenRig({ dur: 3000, series: SERIES });
  h.play(EP1, { pos: 700 });
  h.key('FF'); h.advance(100); // pending: 710 s, not applied yet
  h.openRow();
  var next = h.row(I.t('player.next') + ' \u202A\u25B6\u258F\u202C');
  assert.ok(next, JSON.stringify(h.openRow().map(function (x) { return x.label; })));
  next.action(); h.advance(10);
  assert.strictEqual(h.lib.progressOf(EP1.id).pos, 700, 'saved where it really was');
  assert.strictEqual(h.E.item.id, EP2.id);
  h.close();
});

test('screen: leaving the player saves the position while the network is down', function () {
  var h = screenRig({ dur: 3000 });
  h.app.engine.on('progress', function (pos, dur) { h.lib.saveProgress(MOVIE, pos, dur); });
  h.play(MOVIE, { pos: 900 }); // the first periodic report (900) goes out at once
  h.a.pos = 1000; h.a.emit('time'); // the next one is 15 s away
  h.a.emit('waiting'); h.net.on = false; h.E.setOnline(false);
  assert.strictEqual(h.E.state, 'offline');
  h.scr.leave('home');
  assert.strictEqual(h.lib.progressOf(MOVIE.id).pos, 1000, 'where the video really was, not the last periodic report');
});

/* ---------- the profile change and the manual track choice, on the real screen ---------- */
test('screen: a pending skip does not outlive a profile change or leaving the player (nothing fires later)', function () {
  var h = screenRig({ dur: 3600 });
  h.play(MOVIE, { pos: 300 });
  h.key('FF'); h.advance(200);
  // switchProfile: stop first, then leave (the screen is torn down, the page reloads)
  h.E.stop(); h.scr.leave('home');
  h.advance(60000);
  assert.deepStrictEqual(h.a.seeks, []);
  assert.strictEqual(h.sched.pending(), 0, 'no screen or engine timer is left');
});

test('screen: a track picked by hand stays after a reload of the stream (retry, other source)', function () {
  var h = screenRig({ dur: 3600 });
  var tracks = { audio: [{ index: 0, lang: 'en', label: 'EN', active: true }, { index: 1, lang: 'ar', label: 'AR', active: false }] }, picks = [];
  h.a.audioTracks = function () { return tracks.audio; };
  h.a.selectAudio = function (i) { picks.push(i); tracks.audio.forEach(function (x) { x.active = x.index === i; }); };
  h.play(MOVIE, { pos: 10 });
  h.a.emit('tracks');
  var au = h.openRow().filter(function (x) { return x.label === I.t('player.audio'); })[0];
  au.action();
  var m = h.menus[h.menus.length - 1];
  m.onPick(m.items.filter(function (x) { return x.value === 1; })[0]);
  assert.deepStrictEqual(picks, [1]);
  // the stream reloads (Try again): the engine's own default (the first track) is back, the viewer's pick is put back on
  tracks.audio[0].active = true; tracks.audio[1].active = false;
  h.E.retry(); h.a.up(); h.a.emit('tracks');
  assert.strictEqual(picks[picks.length - 1], 1, 'the manual choice was applied again, not the default');
  h.close();
});

/* ---------- error messages on the real screen ---------- */
test('screen: the error box says what the evidence supports and offers a safe next action', function () {
  function fail(opts, cls, detail, o) {
    var h = screenRig(Object.assign({ dur: 600, engine: { vodAttempts: 1, liveAttempts: 1 } }, opts || {}));
    h.play(o && o.item || MOVIE, { up: false });
    h.a.emit('error', detail ? { cls: cls, detail: detail } : cls);
    assert.strictEqual(h.E.state, 'error');
    return h;
  }
  var h = fail(null, 'network');
  assert.strictEqual(h.errText(), I.t('err.network')); assert.deepStrictEqual(h.errLabels(), [I.t('common.retry'), I.t('common.back')]);
  h = fail(null, 'timeout'); assert.strictEqual(h.errText(), I.t('err.timeout'));
  h = fail(null, 'init'); assert.strictEqual(h.errText(), I.t('err.init'));
  h = fail(null, 'unavailable'); assert.strictEqual(h.errText(), I.t('err.unavailable'));
  // decoded and refused: the format is named; an HTML5 "not supported" before any data: the ambiguous message
  h = fail(null, 'unsupported', { mediaError: 3, readyState: 1, networkState: 2 }); assert.strictEqual(h.errText(), I.t('err.unsupportedFmt', { f: 'MP4' }));
  h = fail(null, 'unsupported', { mediaError: 4, readyState: 0, networkState: 3 }); assert.strictEqual(h.errText(), I.t('err.unsupported'));
  // a class nobody knows: honest and generic, never a raw key
  h = fail(null, 'weird'); assert.strictEqual(h.errText(), I.t('err.generic')); assert.ok(!/^err\./.test(h.errText()));
  // offline wins, as before
  h = screenRig({ dur: 600, engine: { vodAttempts: 1 } }); h.play(MOVIE, { up: false }); h.net.on = false; h.a.emit('error', 'network');
  assert.strictEqual(h.E.state, 'offline');
  // with alternate sources the viewer may pick one (their own action)
  var item = { id: 'a:m:5', kind: 'movie', title: 'Five', url: 'http://h/5.mp4', alts: ['http://h/5b.mp4'] };
  h = fail({ engine: { vodAttempts: 1, maxAttemptsPerPlay: 1 } }, 'unsupported', { mediaError: 3, readyState: 1 }, { item: item });
  assert.deepStrictEqual(h.errLabels(), [I.t('common.retry'), I.t('player.switchSource'), I.t('common.back')]);
  // the connection budget is named, with the number
  h = screenRig({ dur: 600, engine: { vodAttempts: 5, maxAttemptsPerPlay: 2, backoffBaseMs: 1, backoffCapMs: 1 } });
  h.play(MOVIE, { up: false }); h.a.emit('error', 'network'); h.advance(5); h.a.emit('error', 'network'); h.advance(5);
  assert.strictEqual(h.E.state, 'error');
  assert.ok(h.E.lastDiag.capped); assert.strictEqual(h.errText(), I.plural('err.attempts', 2));
});

test('screen: an ended subscription, reported by the provider, is named; no evidence, no claim', function () {
  var now = Date.UTC(2026, 5, 1, 12, 0, 0), SUB = require('../js/core/subscription.js'), DAY = 86400000;
  var src = { id: 's1', type: 'xtream', name: 'x' };
  function stateWith(info, at) {
    var st = SUB.clean(null);
    assert.strictEqual(SUB.record(st, src, { ok: true, info: info }, at), true);
    return st;
  }
  function message(st) {
    var h = screenRig({ dur: 600, source: src, subState: st, engine: { vodAttempts: 1 } });
    h.play(MOVIE, { up: false }); h.a.emit('error', 'network');
    assert.strictEqual(h.E.state, 'error');
    return h.errText();
  }
  // the provider said "expired"
  assert.strictEqual(message(stateWith({ status: 'Expired', expDate: 0, maxConnections: 1, activeConnections: 0 }, now - 1000)), I.t('err.expired'));
  // an end date in the past, on a clock that can be trusted
  assert.strictEqual(message(stateWith({ status: 'Active', expDate: now - 2 * DAY, maxConnections: 1, activeConnections: 0 }, now - 1000)), I.t('err.expired'));
  // an end date in the future, an open account: no claim
  assert.strictEqual(message(stateWith({ status: 'Active', expDate: now + 20 * DAY, maxConnections: 1, activeConnections: 0 }, now - 1000)), I.t('err.network'));
  // a report older than a week could be out of date (renewed since): no claim
  assert.strictEqual(message(stateWith({ status: 'Expired', expDate: 0, maxConnections: 1, activeConnections: 0 }, now - 8 * DAY)), I.t('err.network'));
  // no report for this source at all: no claim
  assert.strictEqual(message({ s: {} }), I.t('err.network'));
  // a decode error the platform reported is not blamed on the account
  var st = stateWith({ status: 'Expired', expDate: 0, maxConnections: 1, activeConnections: 0 }, now - 1000);
  var h = screenRig({ dur: 600, source: src, subState: st, engine: { vodAttempts: 1 } });
  h.play(MOVIE, { up: false }); h.a.emit('error', { cls: 'unsupported', detail: { mediaError: 3, readyState: 1 } });
  assert.strictEqual(h.errText(), I.t('err.unsupportedFmt', { f: 'MP4' }));
  // an M3U source has no account
  h = screenRig({ dur: 600, source: { id: 's1', type: 'm3u' }, subState: st, engine: { vodAttempts: 1 } });
  h.play(MOVIE, { up: false }); h.a.emit('error', 'network');
  assert.strictEqual(h.errText(), I.t('err.network'));
});

/* ---------- real-TV fix R1: the buffering indicator and the live format error text, through the real screen ---------- */
function bufferShown(h) { var b = h.el('player-buffer'); return { text: b.textContent, shown: / show$/.test(b.className) }; }

test('screen: buffering shows a percentage (HTML5: share of a 10 s target; AVPlay: its own number), "Buffering..." when nothing is reported, and goes when playing', function () {
  var h = screenRig({ dur: 7200 });
  h.play(MOVIE, { pos: 100 });
  assert.deepStrictEqual(bufferShown(h), { text: '', shown: false }, 'hidden while playing');
  // HTML5: seconds buffered ahead
  h.a.ahead = 4; h.a.bufferedAhead = function () { return this.ahead; };
  h.a.emit('waiting'); assert.strictEqual(h.E.state, 'buffering');
  assert.deepStrictEqual(bufferShown(h), { text: I.t('player.bufferingPct', { p: 40 }), shown: true });
  assert.strictEqual(I.t('player.bufferingPct', { p: 40 }), 'Buffering 40%');
  assert.strictEqual(h.el('osd-status').textContent, 'Buffering 40%', 'the OSD status line agrees');
  h.a.ahead = 7.6; h.advance(500); assert.strictEqual(bufferShown(h).text, 'Buffering 75%');
  h.a.ahead = 30; h.advance(500); assert.strictEqual(bufferShown(h).text, 'Buffering 99%', 'never 100 while buffering');
  h.a.ahead = 0; h.advance(500); assert.strictEqual(bufferShown(h).text, 'Buffering 0%');
  // the picture is back: the indicator goes and stays gone
  h.a.emit('playing'); assert.deepStrictEqual(bufferShown(h), { text: '', shown: false });
  h.a.ahead = 5; h.advance(5000); assert.deepStrictEqual(bufferShown(h), { text: '', shown: false });
  // nothing reported: no number is invented
  delete h.a.bufferedAhead; h.a.emit('waiting');
  assert.deepStrictEqual(bufferShown(h), { text: I.t('player.buffering'), shown: true }); assert.ok(!/\d/.test(bufferShown(h).text));
  h.a.emit('playing');
  // AVPlay: the platform's own progress, unknown until it reports one
  h.a.bufferingPercent = function () { return this.pct; }; h.a.pct = -1;
  h.a.emit('waiting'); assert.strictEqual(bufferShown(h).text, I.t('player.buffering'));
  h.a.pct = 37; h.advance(500); assert.strictEqual(bufferShown(h).text, 'Buffering 37%');
  h.a.pct = 100; h.advance(500); assert.strictEqual(bufferShown(h).text, 'Buffering 99%');
  h.close();
  assert.deepStrictEqual(bufferShown(h), { text: '', shown: false }, 'leaving the player clears it');
});

test('screen: the indicator is redrawn at most twice a second, only when its text changed, and only while buffering; it takes no key and no focus', function () {
  var h = screenRig({ dur: 7200, engine: { vodStallTimeoutMs: 200000 } }); // no reconnect during this test
  h.play(MOVIE, { pos: 100 });
  var b = h.el('player-buffer'), writes = 0, v = b.textContent, classes = 0, cn = b.className;
  Object.defineProperty(b, 'textContent', { get: function () { return v; }, set: function (x) { writes++; v = x; } });
  Object.defineProperty(b, 'className', { get: function () { return cn; }, set: function (x) { classes++; cn = x; } });
  h.a.ahead = 0; h.a.bufferedAhead = function () { return this.ahead; };
  h.a.emit('waiting');
  // 11 s of buffering with a buffer that does not move: one write for the text, one for the class
  h.advance(11000);
  assert.strictEqual(writes, 1); assert.strictEqual(classes, 1);
  // 10 s of a buffer that fills 0.5 s each half second: a new text each tick, never more than two per second
  writes = 0;
  for (var i = 0; i < 20; i++) { h.a.ahead += 0.5; h.advance(500); }
  assert.ok(writes <= 2 * 10 + 1 && writes >= 19, 'writes ' + writes);
  // playing: no timer keeps writing
  h.a.emit('playing'); var after = writes; h.a.ahead = 3; h.advance(10000); assert.strictEqual(writes, after, 'cleared once by the state change, nothing written afterwards'); assert.strictEqual(v, '');
  // the indicator is not a control: it is not in the controls row, and keys behave the same while it is showing
  h.a.emit('waiting');
  assert.ok(!/focus/.test(b.className)); assert.strictEqual(h.key('INFO'), h.key('INFO'));
  var buffering = [h.key('LEFT'), h.key('RIGHT')];
  h.a.emit('playing'); h.advance(2000);
  assert.deepStrictEqual([h.key('LEFT'), h.key('RIGHT')], buffering, 'the remote contract is the same buffering or not');
  h.close();
});

test('screen: a film that stalls reconnects after the shorter timeout and the viewer sees the percentage meanwhile', function () {
  var h = screenRig({ dur: 7200 });
  h.a.stop = function () { this.stops++; this.dur = 0; this.pos = 0; };
  h.play(MOVIE, { pos: 600 });
  h.a.bufferedAhead = function () { return 2; };
  h.a.emit('waiting'); assert.strictEqual(bufferShown(h).text, 'Buffering 20%');
  h.advance(11000); assert.strictEqual(h.E.state, 'buffering'); assert.strictEqual(h.a.loads.length, 1);
  h.advance(1100); assert.strictEqual(h.E.state, 'retrying'); assert.deepStrictEqual(bufferShown(h), { text: '', shown: false });
  h.advance(2100); assert.strictEqual(h.a.loads.length, 2); assert.strictEqual(h.a.loads[1].start, 600, 'resumed at the position');
  h.close();
});

test('screen: after the MPEG-TS and then the HLS twin were both refused, the error says both were tried (no format is suggested twice)', function () {
  var x = { id: 's1', type: 'xtream', server: 'http://prov.example', user: 'u', pass: 'p', liveFormat: 'ts' };
  var LF = require('../js/core/livefmt.js'), srcs = [x], ctx = { webos: true };
  var h = screenRig({ source: x, dur: 0, engine: { liveAttempts: 1, urlFor: function (u) { return LF.resolve(u, srcs, ctx); }, altFormat: function (u) { return LF.alternate(u, srcs, ctx); } } });
  var ch = { id: 's1:l:1', kind: 'live', title: 'C', url: 'http://prov.example/live/u/p/1.ts', alts: [] };
  h.play(ch, { up: false });
  h.a.emit('error', { cls: 'unsupported', detail: { mediaError: 4, readyState: 0 } });   // ts refused: the twin loads
  assert.strictEqual(h.a.loads.length, 2); assert.ok(/1\.m3u8$/.test(h.a.loads[1].url));
  h.a.emit('error', { cls: 'unsupported', detail: { mediaError: 4, readyState: 0 } });   // twin refused too
  assert.strictEqual(h.E.state, 'error');
  assert.strictEqual(h.errText(), I.t('err.unsupported') + ' ' + I.t('err.triedBoth'));
  assert.ok(h.errText().indexOf('prov.example') < 0 && h.errText().indexOf('1.m3u8') < 0);
  // a plain ts failure on Tizen: the old hint, nothing about HLS having been tried
  var h2 = screenRig({ source: x, dur: 0, engine: { liveAttempts: 1 } });
  h2.play(ch, { up: false }); h2.a.emit('error', { cls: 'unsupported', detail: { avplayError: 'PLAYER_ERROR_NOT_SUPPORTED_FILE' } });
  assert.strictEqual(h2.errText(), I.t('err.unsupportedFmt', { f: 'MPEG-TS' }) + ' ' + I.t('err.tryFormat', { f: 'HLS (m3u8)' }));
  // Auto on webOS asks for HLS, so a failure there suggests MPEG-TS (the format the failed address used, not the saved setting)
  var auto = Object.assign({}, x, { liveFormat: '' }), h3 = screenRig({ source: auto, dur: 0, engine: { liveAttempts: 1, urlFor: function (u) { return LF.resolve(u, [auto], ctx); } } });
  h3.play(ch, { up: false }); assert.ok(/1\.m3u8$/.test(h3.a.loads[0].url));
  h3.a.emit('error', { cls: 'unsupported', detail: { mediaError: 3, readyState: 1 } });
  assert.strictEqual(h3.errText(), I.t('err.unsupportedFmt', { f: 'HLS' }) + ' ' + I.t('err.tryFormat', { f: 'MPEG-TS' }));
});
