// Compressed XMLTV guides: feature detection, the skip path on engines without DecompressionStream,
// and real decompression (Node 18+ has DecompressionStream) of a small gzip fixture built with zlib.
var assert = require('assert'), zlib = require('zlib');
var test = require('node:test');

// XHR stub: text routes (responseText) and binary routes (response as an ArrayBuffer).
var routes = {}, requested = [];
global.XMLHttpRequest = function () {};
global.XMLHttpRequest.prototype.open = function (m, url) { this.url = url; };
global.XMLHttpRequest.prototype.abort = function () {};
global.XMLHttpRequest.prototype.send = function () {
  var self = this, r = routes[this.url];
  requested.push(this.url);
  setTimeout(function () {
    if (!r) { self.onerror(); return; }
    self.status = r.status || 200;
    if (self.responseType === 'arraybuffer') {
      var b = Buffer.isBuffer(r.body) ? r.body : Buffer.from(String(r.body));
      self.response = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    } else self.responseText = String(r.body);
    self.onload();
  }, 1);
};
var SRC = require('../js/core/sources.js');
var S = require('../js/storage.js');
var CAT = require('../js/core/catalog.js');

function xml(n) {
  var now = Date.now(), out = ['<?xml version="1.0" encoding="UTF-8"?><tv>'];
  for (var c = 1; c <= n; c++) out.push('<channel id="ch' + c + '"><display-name>Channel ' + c + '</display-name></channel>');
  for (c = 1; c <= n; c++) {
    var st = new Date(now - 600000), sp = new Date(now + 3000000);
    var f = function (d) { return d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000'; };
    out.push('<programme start="' + f(st) + '" stop="' + f(sp) + '" channel="ch' + c + '"><title>نشرة ' + c + ' &amp; more</title></programme>');
  }
  out.push('</tv>');
  return out.join('\n');
}
function catalog(n) {
  var items = [];
  for (var i = 1; i <= n; i++) items.push({ id: 's1:l:' + i, sourceId: 's1', kind: 'live', title: 'Channel ' + i, group: 'G', epgId: 'ch' + i, url: 'http://h/live/u/p/' + i + '.ts' });
  return new CAT.Catalog(items);
}
function loadEpg(urls, cat) {
  return new Promise(function (resolve) {
    SRC.loadEpg(urls, cat, new S.Cache('gz' + Math.random()), 3600000, function (err, guide, fromCache, info) { resolve({ err: err, guide: guide, fromCache: fromCache, info: info }); });
  });
}

test('gzip feature detection: six checks, any missing one means no support', function () {
  assert.strictEqual(typeof DecompressionStream, 'function', 'Node 18+ provides DecompressionStream');
  assert.strictEqual(SRC.gzipSupport(global), true);
  assert.strictEqual(SRC.gzipSupport({}), false);
  var full = { DecompressionStream: DecompressionStream, Response: Response, ReadableStream: ReadableStream, TextDecoder: TextDecoder, Uint8Array: Uint8Array, ArrayBuffer: ArrayBuffer };
  assert.strictEqual(SRC.gzipSupport(full), true);
  ['DecompressionStream', 'Response', 'ReadableStream', 'TextDecoder', 'Uint8Array', 'ArrayBuffer'].forEach(function (k) {
    var env = Object.assign({}, full); delete env[k];
    assert.strictEqual(SRC.gzipSupport(env), false, 'missing ' + k);
  });
  // 6: an engine whose DecompressionStream refuses 'gzip' (only 'deflate', say)
  var picky = Object.assign({}, full, { DecompressionStream: function (f) { if (f !== 'deflate') throw new TypeError('unsupported'); } });
  assert.strictEqual(SRC.gzipSupport(picky), false);
  // ReadableStream without pipeThrough (Chromium 43-58)
  var oldRs = function () {}; oldRs.prototype = {};
  assert.strictEqual(SRC.gzipSupport(Object.assign({}, full, { ReadableStream: oldRs })), false);
});

test('gunzipText: real gzip, plain bytes (already decoded by the engine), corrupt data', function () {
  var text = xml(3);
  var gz = zlib.gzipSync(Buffer.from(text, 'utf8'));
  function run(buf) { return new Promise(function (res) { SRC.gunzipText(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), function (e, t) { res({ e: e, t: t }); }); }); }
  return run(gz).then(function (r) {
    assert.ifError(r.e); assert.strictEqual(r.t, text); // Arabic survives the UTF-8 decode across chunks
    return run(Buffer.from(text, 'utf8'));
  }).then(function (r) {
    assert.ifError(r.e); assert.strictEqual(r.t, text);
    var bad = Buffer.concat([gz.slice(0, 12), Buffer.from('not gzip at all, truncated')]);
    return run(bad);
  }).then(function (r) {
    assert.ok(r.e); assert.strictEqual(r.e.code, 'bad_gzip');
  });
});

test('loadEpg reads .xml.gz where DecompressionStream exists', function () {
  routes['https://epg.example/guide.xml.gz'] = { body: zlib.gzipSync(Buffer.from(xml(5), 'utf8')) };
  SRC.setGzipEnv(null);
  return loadEpg(['https://epg.example/guide.xml.gz'], catalog(5)).then(function (r) {
    assert.ifError(r.err);
    assert.strictEqual(r.fromCache, false);
    assert.strictEqual(r.info.gzRead, 1); assert.strictEqual(r.info.gzSkipped, 0); assert.strictEqual(r.info.ok, true);
    assert.strictEqual(r.guide.list({ epgId: 'ch3' }).length, 1);
    assert.strictEqual(r.guide.list({ epgId: 'ch3' })[0].title, 'نشرة 3 & more');
    assert.strictEqual(JSON.stringify(r.info).indexOf('epg.example'), -1, 'info never holds a URL');
  });
});

test('loadEpg skips .xml.gz on engines without decompression and says so; plain guides still load', function () {
  routes['https://epg.example/b.xml.gz'] = { body: zlib.gzipSync(Buffer.from(xml(2), 'utf8')) };
  routes['https://epg.example/plain.xml'] = { body: xml(4) };
  SRC.setGzipEnv({}); // a Chromium 38-79 TV: none of the six
  requested.length = 0;
  return loadEpg(['https://epg.example/b.xml.gz', 'https://epg.example/plain.xml'], catalog(4)).then(function (r) {
    SRC.setGzipEnv(null);
    assert.ifError(r.err);
    assert.strictEqual(r.info.gzSkipped, 1); assert.strictEqual(r.info.gzRead, 0);
    assert.deepStrictEqual(requested, ['https://epg.example/plain.xml'], 'the .gz guide is not even downloaded');
    assert.strictEqual(r.guide.list({ epgId: 'ch4' }).length, 1);
  });
});

test('loadEpg with only a skipped .gz guide reports it as unavailable', function () {
  SRC.setGzipEnv({});
  return loadEpg(['https://epg.example/only.xml.gz?x=1'], catalog(1)).then(function (r) {
    SRC.setGzipEnv(null);
    assert.ok(r.err); assert.strictEqual(r.err.code, 'epg_unavailable');
    assert.strictEqual(r.info.ok, false); assert.strictEqual(r.info.gzSkipped, 1);
    console.log('gz tests passed');
  });
});

test('loadEpg names why no guide loaded (Health shows the cause, not "other")', function () {
  routes['https://epg.example/empty.xml'] = { body: '<?xml version="1.0"?><tv><channel id="zz"><display-name>Nobody</display-name></channel></tv>' };
  routes['https://epg.example/gone.xml'] = { status: 404, body: 'nope' };
  SRC.setGzipEnv(null);
  return loadEpg(['https://epg.example/gone.xml'], catalog(2)).then(function (r) {
    assert.strictEqual(r.info.ok, false); assert.strictEqual(r.info.error, 'not_found');
    return loadEpg(['https://epg.example/empty.xml'], catalog(2));
  }).then(function (r) {
    assert.strictEqual(r.info.ok, false); assert.strictEqual(r.info.error, 'no_programmes');
    SRC.setGzipEnv({});
    return loadEpg(['https://epg.example/only2.xml.gz'], catalog(1));
  }).then(function (r) {
    SRC.setGzipEnv(null);
    assert.strictEqual(r.info.error, 'epg_gz_skipped');
    var H = require('../js/core/health.js'), h = new H.Health({ get: function () { return null; }, set: function () {}, remove: function () {} }, { now: function () { return 1000; }, writeDelayMs: 1e9 });
    h.guideResult(r.info, null);
    assert.strictEqual(h.d.guide.error, 'epg_gz_skipped', 'Health keeps the cause');
    h.close();
    assert.strictEqual(JSON.stringify(r.info).indexOf('epg.example'), -1);
  });
});
