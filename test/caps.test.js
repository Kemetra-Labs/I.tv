// Capability report: answers are passed through as reported, never invented.
var assert = require('assert');
var C = require('../js/player/caps.js');
var test = require('node:test');

test('caps reports exactly what canPlayType says', function () {
  var asked = [];
  var video = {
    canPlayType: function (t) { asked.push(t); return /mpegurl/i.test(t) ? 'maybe' : /webm/.test(t) ? 'probably' : /mp2t/.test(t) ? 'no' : ''; },
    textTracks: []
  };
  var r = C.probe({ video: video, platform: { name: 'webos', engine: '38' }, avplay: false });
  assert.strictEqual(r.platform, 'webos'); assert.strictEqual(r.engine, '38');
  assert.strictEqual(r.types.hls, 'maybe'); assert.strictEqual(r.types.hlsX, 'maybe');
  assert.strictEqual(r.types.webm, 'probably'); assert.strictEqual(r.types.vp9, 'probably');
  assert.strictEqual(r.types.ts, '', 'non-standard answers are not upgraded');
  assert.strictEqual(r.types.hevc, ''); assert.strictEqual(r.types.mkv, '');
  assert.strictEqual(r.textTracksApi, true); assert.strictEqual(r.audioTracksApi, false);
  assert.strictEqual(r.avplay, false);
  assert.strictEqual(asked.length, C.TYPES.length);
  assert.deepStrictEqual(C.playable(r), ['HLS', 'VP9', 'WebM']);
});

test('caps survives a throwing or missing canPlayType', function () {
  var r = C.probe({ video: { canPlayType: function () { throw new Error('x'); } }, platform: { name: 'tizen', engine: '47' }, avplay: true });
  assert.deepStrictEqual(C.playable(r), []);
  assert.strictEqual(r.avplay, true);
  r = C.probe({ video: {}, platform: { name: 'browser', engine: '?' } });
  assert.strictEqual(r.types.mp4h264, '');
});
