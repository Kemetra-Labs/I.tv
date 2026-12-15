// HTML5 adapter subtitle timing and position (round 4 review fixes), against a fake <video> whose
// text track adds cues later (segmented / in-band captions) and whose VTTCue.line can behave like
// Chromium 38 / 47 (a long: 'auto' reads as -1, writing 'auto' becomes 0, the top line).
// Not evidence of TV behaviour: the TV's own cue rendering is DEVICE VALIDATION REQUIRED.
var assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
var test = require('node:test');

function Emitter() { this.l = {}; }
Emitter.prototype.addEventListener = function (n, f) { (this.l[n] || (this.l[n] = [])).push(f); };
Emitter.prototype.fire = function (n) { (this.l[n] || []).forEach(function (f) { f(); }); };

// oldLine: emulate the old IDL `long line` (Chromium 38/47).
function Cue(start, end, line, oldLine) {
  this.startTime = start; this.endTime = end;
  var v = oldLine ? (typeof line === 'number' ? line : -1) : (line == null ? 'auto' : line);
  this.writes = 0;
  var self = this;
  Object.defineProperty(this, 'line', {
    enumerable: true,
    get: function () { return v; },
    set: function (x) { self.writes++; v = oldLine ? (Number(x) | 0) : x; }
  });
}

function setup() {
  var sb = { ITV: {}, document: { createElement: function () { return {}; }, head: { appendChild: function () {} } }, Math: Math, JSON: JSON };
  sb.window = sb;
  ['../js/core/util.js', '../js/player/subs.js', '../js/player/html5.js'].forEach(function (f) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), sb);
  });
  var video = new Emitter();
  var tt = new Emitter();
  var track = { kind: 'subtitles', mode: 'disabled', cues: [], language: 'en', label: '' };
  tt.length = 1; tt[0] = track;
  video.textTracks = tt;
  video.getAttribute = function () { return null; };
  video.pause = function () {};
  var a = new sb.ITV.Html5Adapter(video);
  return { a: a, video: video, track: track, tt: tt };
}

test('default settings never touch provider cue timing or line (old and new engines)', function () {
  [false, true].forEach(function (old) {
    var s = setup();
    var top = new Cue(1, 2, 0, old), pct = new Cue(3, 4, 10, old), plain = new Cue(5, 6, null, old);
    s.track.cues = [top, pct, plain];
    s.a.setSubtitleStyle({ subPos: 'bottom' });
    s.a.selectText(0);
    s.tt.fire('change');
    s.video.fire('timeupdate');
    [top, pct, plain].forEach(function (c) { assert.strictEqual(c.writes, 0, 'line never written with defaults'); });
    assert.strictEqual(top.line, 0); assert.strictEqual(pct.line, 10);
    assert.strictEqual(plain.line, old ? -1 : 'auto', 'still at the bottom (no write of the string auto)');
    assert.strictEqual(top.startTime, 1);
  });
});

test('raised moves cues up; back to bottom restores the provider line exactly (Chromium 38 long line)', function () {
  var s = setup();
  var top = new Cue(1, 2, 0, true), plain = new Cue(5, 6, null, true);
  s.track.cues = [top, plain];
  s.a.selectText(0);
  s.a.setSubtitleStyle({ subPos: 'raised' });
  assert.strictEqual(top.line, -4); assert.strictEqual(plain.line, -4);
  s.a.setSubtitleStyle({ subPos: 'bottom' });
  assert.strictEqual(top.line, 0, 'provider top line restored');
  assert.strictEqual(plain.line, -1, 'auto (-1) restored, never 0 (the top line)');
});

test('delay and position reach cues that arrive after the setting (segmented captions)', function () {
  var s = setup();
  s.track.cues = [new Cue(1, 2, null, false)];
  s.a.selectText(0);
  s.a.setSubtitleDelay(2);
  s.a.setSubtitleStyle({ subPos: 'raised' });
  assert.strictEqual(s.track.cues[0].startTime, 3);
  // A later segment adds cues; no TextTrackList 'change' fires for that.
  var late = new Cue(10, 12, null, false);
  s.track.cues = s.track.cues.concat([late]);
  s.video.fire('timeupdate');
  assert.strictEqual(late.startTime, 12); assert.strictEqual(late.endTime, 14);
  assert.strictEqual(late.line, -4);
  // Repeated checks do not drift.
  s.video.fire('timeupdate'); s.video.fire('timeupdate');
  assert.strictEqual(late.startTime, 12);
  // Back to zero restores originals, also for the late cue.
  s.a.setSubtitleDelay(0);
  s.a.setSubtitleStyle({ subPos: 'bottom' });
  assert.strictEqual(late.startTime, 10); assert.strictEqual(late.line, 'auto');
  assert.strictEqual(s.track.cues[0].startTime, 1);
});

test('stop() forgets the touched state; a new stream with defaults is left alone', function () {
  var s = setup();
  s.track.cues = [new Cue(1, 2, null, false)];
  s.a.selectText(0);
  s.a.setSubtitleDelay(1);
  s.a.setSubtitleDelay(0);
  s.a.stop();
  var fresh = new Cue(4, 5, 0, false);
  s.track.cues = [fresh];
  s.video.fire('timeupdate'); s.tt.fire('change');
  assert.strictEqual(fresh.writes, 0); assert.strictEqual(fresh.startTime, 4);
});
