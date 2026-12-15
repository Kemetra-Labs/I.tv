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
