// AVPlay adapter logic that can run without a TV: error classification and stream info parsing,
// against a fake webapis.avplay built from the API reference examples. Not evidence of TV behaviour.
var assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
var test = require('node:test');

function load(fakeAv) {
  var sb = { ITV: {}, webapis: { avplay: fakeAv }, window: { innerWidth: 1920 }, JSON: JSON };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/player/avplay.js'), 'utf8'), sb);
  return sb.ITV.AvplayAdapter;
}

test('AVPlay error names map to classes; only the name is kept', function () {
  var A = load({});
  assert.deepStrictEqual(JSON.parse(JSON.stringify(A.classify('PLAYER_ERROR_NOT_SUPPORTED_FORMAT'))), { cls: 'unsupported', detail: { avplayError: 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT' } });
  assert.strictEqual(A.classify('PLAYER_ERROR_NOT_SUPPORTED_FILE').cls, 'unsupported');
  assert.strictEqual(A.classify('PLAYER_ERROR_INVALID_URI').cls, 'unavailable');
  assert.strictEqual(A.classify('PLAYER_ERROR_CONNECTION_FAILED').cls, 'network');
  assert.strictEqual(A.classify('PLAYER_ERROR_GENEREIC').cls, 'network');
  assert.strictEqual(A.classify(undefined).detail.avplayError, 'UNKNOWN');
  assert(!/[:\/]/.test(A.classify('http://u:p@h/x').detail.avplayError));
});

test('AVPlay stream info from getCurrentStreamInfo (documented example shape)', function () {
  var av = { getCurrentStreamInfo: function () { return [
    { type: 'VIDEO', index: 0, extra_info: '{"fourCC":"H264","Width":"1920","Height":"1080","Bit_rate":" 477000"}' },
    { type: 'AUDIO', index: 1, extra_info: '{"language":"en","channels":"2","sample_rate":"44100","bit_rate":"96000","fourCC":"AACL"}' },
    { type: 'TEXT', index: 2, extra_info: 'not json' }
  ]; } };
  var A = load(av), a = new A({ style: {} });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(a.streamInfo())), { width: 1920, height: 1080, bitrate: 477000, codec: 'H264', audioCodec: 'AACL' });
  av.getCurrentStreamInfo = function () { throw new Error('wrong state'); };
  assert.deepStrictEqual(JSON.parse(JSON.stringify(a.streamInfo())), {});
  av.getCurrentStreamInfo = function () { return [{ type: 'VIDEO', extra_info: '{"width":"1280","height":"720"}' }]; };
  assert.deepStrictEqual(JSON.parse(JSON.stringify(a.streamInfo())), { width: 1280, height: 720 });
  assert.strictEqual(a.canSubtitleDelay(), false, 'not offered on Tizen');
});

// Review fix (player controls, tv-compat F3): a second FF / RW or Go to time while an AVPlay seek is in
// flight must neither build on the stale pre-seek position nor send a second seekTo that AVPlay may refuse.
// Fake AVPlay: seekTo keeps its callbacks until the test completes them. Not evidence of TV behaviour.
function loadTimed(fakeAv, timers) {
  var sb = { ITV: {}, webapis: { avplay: fakeAv }, window: { innerWidth: 1920 }, JSON: JSON,
    setTimeout: function (f, ms) { timers.push({ f: f, ms: ms }); return timers.length; }, clearTimeout: function (id) { if (timers[id - 1]) timers[id - 1].f = null; } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/player/avplay.js'), 'utf8'), sb);
  return sb.ITV.AvplayAdapter;
}
test('AVPlay seeks: one at a time, the latest target queued, position() answers the target at once', function () {
  var calls = [], timers = [];
  var av = { getState: function () { return 'PLAYING'; }, seekTo: function (ms, ok, err) { calls.push({ ms: ms, ok: ok, err: err }); } };
  var A = loadTimed(av, timers), a = new A({ style: {} });
  a.pos = 100;
  a.seek(110);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(a.position(), 110, 'the requested target, not the pre-seek 100');
  a.seek(140); a.seek(200);
  assert.strictEqual(calls.length, 1, 'no second seekTo while the first is in flight');
  assert.strictEqual(a.position(), 200);
  calls[0].ok();
  assert.strictEqual(calls.length, 2, 'the latest queued target is sent after the first completes');
  assert.strictEqual(calls[1].ms, 200000);
  calls[1].ok();
  assert.strictEqual(a.position(), 200);
  assert.strictEqual(a.seeking, false);
  // An error callback frees the queue too; a thrown seekTo (wrong state) never leaves it stuck.
  a.seek(50); calls[2].err();
  assert.strictEqual(a.seeking, false);
  av.seekTo = function () { throw new Error('InvalidStateError'); };
  a.seek(60);
  assert.strictEqual(a.seeking, false);
  // Neither callback ever comes: the guard timer frees the queue and sends the queued target.
  var held = [];
  av.seekTo = function (ms, ok, err) { held.push(ms); };
  a.seek(70); a.seek(80);
  assert.deepStrictEqual(held, [70000]);
  var guard = timers.filter(function (x) { return x.f && x.ms === A.SEEK_GUARD_MS; }).pop();
  guard.f();
  assert.deepStrictEqual(held, [70000, 80000]);
  // A stop (or a new load) forgets an in-flight seek.
  a.stop();
  assert.strictEqual(a.seeking, false);
  assert.strictEqual(a.seekQueued, null);
});
