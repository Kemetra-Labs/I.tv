// Update notice: version comparison, silent failure on every error path, and the Settings switch.
// Fake XHR only; no network in tests, none needed.
var assert = require('assert');
var test = require('node:test');
var UP = require('../js/core/update.js');
var LIB = require('../js/core/library.js');

// reply: {status, body} | 'error' | 'timeout' | 'throw'. Records every request made.
function world(reply) {
  var w = { sent: [] };
  w.xhr = function () {
    var x = { headers: {}, status: 0, responseText: '' };
    x.open = function (m, url) { x.method = m; x.url = url; };
    x.setRequestHeader = function (k, v) { x.headers[k] = v; };
    x.send = function () {
      w.sent.push({ method: x.method, url: x.url, headers: x.headers, timeout: x.timeout });
      if (reply === 'error') return x.onerror();
      if (reply === 'timeout') return x.ontimeout();
      if (reply === 'throw') throw new Error('no network stack');
      x.status = reply.status;
      x.responseText = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body || {});
      x.onload();
    };
    return x;
  };
  w.check = function (opts) {
    var out = { calls: 0, result: 'unset' };
    opts = opts || {};
    if (!opts.xhr) opts.xhr = w.xhr;
    if (!opts.current) opts.current = '1.0.0';
    UP.check(opts, function (r) { out.calls++; out.result = r; });
    return out;
  };
  return w;
}
function release(tag) { return { status: 200, body: { tag_name: tag, html_url: 'https://github.com/Kemetra-Labs/I.tv/releases/tag/' + tag } }; }

test('parseVersion accepts the tag shapes a release would carry, rejects the rest', function () {
  assert.deepStrictEqual(UP.parseVersion('v1.2.3'), [1, 2, 3]);
  assert.deepStrictEqual(UP.parseVersion('1.2.3'), [1, 2, 3]);
  assert.deepStrictEqual(UP.parseVersion('v1.2'), [1, 2, 0]);
  assert.deepStrictEqual(UP.parseVersion('2'), [2, 0, 0]);
  assert.deepStrictEqual(UP.parseVersion('v1.10.0'), [1, 10, 0]);
  assert.deepStrictEqual(UP.parseVersion('v1.1.0-beta.1'), [1, 1, 0]);
  ['', 'v', 'latest', 'v1.x.0', '1.0.0.1', 'a1.0.0', null, undefined, {}].forEach(function (v) {
    assert.strictEqual(UP.parseVersion(v), null, JSON.stringify(v));
  });
});

test('compareVersions is numeric, not lexical', function () {
  assert.strictEqual(UP.compareVersions('1.0.0', '1.0.0'), 0);
  assert.strictEqual(UP.compareVersions('v1.0.0', '1.0'), 0);
  assert.strictEqual(UP.compareVersions('1.0.1', '1.0.0'), 1);
  assert.strictEqual(UP.compareVersions('1.10.0', '1.9.9'), 1); // '10' > '9' as numbers
  assert.strictEqual(UP.compareVersions('2.0.0', '1.99.99'), 1);
  assert.strictEqual(UP.compareVersions('0.9.9', '1.0.0'), -1);
  assert.strictEqual(UP.compareVersions('junk', '1.0.0'), null);
  assert.strictEqual(UP.isNewer('1.1.0', '1.0.0'), true);
  assert.strictEqual(UP.isNewer('1.0.0', '1.0.0'), false);
  assert.strictEqual(UP.isNewer('junk', '1.0.0'), false);
});

test('a newer release is reported once, normalized, from one anonymous GET', function () {
  var w = world(release('v1.1.0'));
  var out = w.check({});
  assert.strictEqual(out.calls, 1);
  assert.deepStrictEqual(out.result, { version: '1.1.0' });
  assert.strictEqual(w.sent.length, 1);
  assert.strictEqual(w.sent[0].method, 'GET');
  assert.strictEqual(w.sent[0].url, 'https://api.github.com/repos/Kemetra-Labs/I.tv/releases/latest');
  assert.ok(w.sent[0].timeout > 0, 'bounded wait');
  // Nothing about the viewer rides along: no authorization, no identifiers in headers.
  assert.deepStrictEqual(Object.keys(w.sent[0].headers), ['Accept']);
});

test('same or older release stays silent', function () {
  ['v1.0.0', 'v0.9.9', '1.0'].forEach(function (tag) {
    var out = world(release(tag)).check({});
    assert.strictEqual(out.calls, 1, tag);
    assert.strictEqual(out.result, null, tag);
  });
});

test('every failure is silent: no release yet, rate limit, offline, timeout, garbage', function () {
  var replies = [
    { status: 404, body: { message: 'Not Found' } },   // no release published yet (today's state)
    { status: 403, body: { message: 'API rate limit exceeded' } },
    { status: 500, body: {} },
    { status: 200, body: 'not json {' },
    { status: 200, body: {} },                          // no tag_name
    { status: 200, body: { tag_name: 'nightly' } },     // unparsable tag
    { status: 200, body: { tag_name: 42 } },
    'error', 'timeout', 'throw'
  ];
  replies.forEach(function (r, i) {
    var out = world(r).check({});
    assert.strictEqual(out.calls, 1, 'reply ' + i);
    assert.strictEqual(out.result, null, 'reply ' + i);
  });
});

test('switched off in Settings: no request is made at all', function () {
  var w = world(release('v9.9.9'));
  var out = w.check({ enabled: false });
  assert.strictEqual(out.result, null);
  assert.strictEqual(w.sent.length, 0);
});

test('an unparsable running version never asks', function () {
  var w = world(release('v9.9.9'));
  assert.strictEqual(w.check({ current: 'dev' }).result, null);
  assert.strictEqual(w.sent.length, 0);
});

test('the updateCheck preference defaults on and round-trips through prefOk', function () {
  assert.strictEqual(LIB.DEFAULT_PREFS.updateCheck, true);
  assert.strictEqual(LIB.prefOk('updateCheck', false), true);
  assert.strictEqual(LIB.prefOk('updateCheck', true), true);
  assert.strictEqual(LIB.prefOk('updateCheck', 'yes'), false);
});
