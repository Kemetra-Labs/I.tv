var assert = require('assert');
var fs = require('fs'), path = require('path');
var S = require('../js/storage.js');
var test = require('node:test');

test('sources', function () {
  // Minimal XHR stub serving fixtures by URL
  var routes = {};
  global.XMLHttpRequest = function () {};
  global.XMLHttpRequest.prototype.open = function (m, url) { this.url = url; };
  global.XMLHttpRequest.prototype.abort = function () {};
  global.XMLHttpRequest.prototype.send = function () {
    var self = this, r = routes[this.url];
    setTimeout(function () {
      if (!r) { self.onerror(); return; }
      if (r === 'timeout') { self.ontimeout(); return; }
      self.status = r.status || 200; self.responseText = r.body; self.onload();
    }, 1);
  };
  var SRC = require('../js/core/sources.js');
  var CAT = require('../js/core/catalog.js');

  assert.strictEqual(SRC.validate({ type: 'm3u', url: 'javascript:alert(1)' }).error, 'invalid_url');
  assert.strictEqual(SRC.validate({ type: 'xtream', server: 'prov.example:8080', user: 'u', pass: '' }).error, 'missing_credentials');
  var vx = SRC.validate({ type: 'xtream', server: 'prov.example:8080/', user: 'u', pass: 'p' });
  assert(vx.ok); assert.strictEqual(vx.source.server, 'http://prov.example:8080'); assert(SRC.insecure(vx.source));
  assert.strictEqual(SRC.validate({ type: 'm3u', url: 'https://x/y.m3u', epgUrl: 'ftp://x' }).error, 'invalid_epg');
  assert.strictEqual(SRC.hostOf('http://user:pw@host.example:80/x'), 'host.example');
  assert.strictEqual(SRC.migrateLegacy({ mode: 'm3u', url: 'http://old/list.m3u' })[0].url, 'http://old/list.m3u');
  assert.strictEqual(SRC.migrateLegacy(null).length, 0);

  routes['https://ok.example/list.m3u'] = { body: fs.readFileSync(path.join(__dirname, '..', 'sample', 'demo.m3u'), 'utf8') };
  routes['https://down.example/list.m3u'] = { status: 503, body: '' };
  routes['https://hls.example/master.m3u8'] = { body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\na.m3u8\n' };

  var cache = new S.Cache('t'); // no indexedDB in node -> memory
  var a = SRC.validate({ type: 'm3u', url: 'https://ok.example/list.m3u', name: 'A' }).source;
  var b = SRC.validate({ type: 'm3u', url: 'https://down.example/list.m3u', name: 'B' }).source;
  var h = SRC.validate({ type: 'm3u', url: 'https://hls.example/master.m3u8', name: 'Single' }).source;

  return new Promise(function (resolve, reject) {
    SRC.loadAll([a, b, h], cache, {}, function (err, res) {
      try {
        assert.ifError(err);
        assert.strictEqual(res.status[a.id].ok, true);
        assert.strictEqual(res.status[b.id].ok, false); // isolated failure
        assert.strictEqual(res.status[b.id].error, 'http');
        assert.strictEqual(res.status[h.id].count, 1); // HLS link treated as one stream
        var count = res.items.length;
        // Network down for A on the next refresh -> cached copy used
        delete routes['https://ok.example/list.m3u'];
        SRC.loadAll([a], cache, {}, function (e2, res2) {
          try {
            assert.strictEqual(res2.status[a.id].fromCache, true);
            assert.strictEqual(res2.items.length, count - 1);
            var cat = new CAT.Catalog(res2.items);
            assert(cat.count('live') > 0);
            SRC.test(b, function (t) {
              try { assert.strictEqual(t.ok, false); console.log('sources tests passed'); resolve(); } catch (x) { reject(x); }
            });
          } catch (x) { reject(x); }
        });
      } catch (x) { reject(x); }
    });
  });
});
