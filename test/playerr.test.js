// Lane H2: playback error classification (js/core/playerr.js). Pure: evidence in, category + message key + safe next actions out.
var assert = require('assert'), test = require('node:test'), fs = require('fs'), path = require('path');
var PE = require('../js/core/playerr.js'), I = require('../js/ui/i18n.js');

function diag(over) { return Object.assign({ cls: 'network', action: 'fail', raw: {}, format: 'mp4', capped: false, maxTotalAttempts: 10, live: false }, over || {}); }
var KEYS = ['err.network', 'err.timeout', 'err.unsupported', 'err.unsupportedFmt', 'err.unavailable', 'err.init', 'err.offline', 'err.attempts', 'err.expired', 'err.generic', 'err.tryFormat'];

test('every message key exists in English and Arabic with the same placeholders', function () {
  KEYS.forEach(function (k) {
    assert.ok(I.strings.en[k], 'en ' + k); assert.ok(I.strings.ar[k], 'ar ' + k);
    assert.deepStrictEqual((I.strings.ar[k].match(/\{\w+\}/g) || []).sort(), (I.strings.en[k].match(/\{\w+\}/g) || []).sort(), k);
  });
  // the plural forms of the budget message the classification points at
  ['one', 'two', 'few', 'many'].forEach(function (f) { assert.ok(I.strings.en['err.attempts.' + f] && I.strings.ar['err.attempts.' + f], f); });
  // the new messages name no address, no login and do not claim more than the evidence
  ['en', 'ar'].forEach(function (l) { ['err.expired', 'err.generic'].forEach(function (k) { assert.ok(!/https?:|:\/\/|\d{3,}/.test(I.strings[l][k]), l + k); }); });
  assert.ok(/last account report|may be/.test(I.strings.en['err.expired']), 'the expiry message hedges: it is a report, not a fact about the stream');
});

test('each engine class maps to its own message; the next actions are safe and ordered', function () {
  var c = PE.classify('network', diag(), { online: true, sources: 1 });
  assert.deepStrictEqual([c.cat, c.key], ['network', 'err.network']); assert.deepStrictEqual(c.next, ['retry', 'back']);
  assert.deepStrictEqual([PE.classify('timeout', diag({ cls: 'timeout' }), { online: true }).cat, PE.classify('timeout', null, {}).key], ['timeout', 'err.timeout']);
  assert.deepStrictEqual([PE.classify('init', null, {}).cat, PE.classify('init', null, {}).key], ['init', 'err.init']);
  assert.deepStrictEqual([PE.classify('unavailable', null, {}).cat, PE.classify('unavailable', null, {}).key], ['unavailable', 'err.unavailable']);
  assert.deepStrictEqual([PE.classify('offline', null, {}).cat, PE.classify('offline', null, {}).key], ['offline', 'err.offline']);
  // another source is offered only when the play has one, and never by itself
  ['network', 'timeout', 'unavailable', 'unsupported', 'weird'].forEach(function (k) {
    assert.deepStrictEqual(PE.classify(k, diag(), { online: true, sources: 3 }).next, ['retry', 'switch-source', 'back'], k);
    assert.deepStrictEqual(PE.classify(k, diag(), { online: true, sources: 1 }).next, ['retry', 'back'], k);
  });
  assert.deepStrictEqual(PE.classify('init', null, { sources: 3 }).next, ['retry', 'back'], 'the player failing to start is not the source');
  assert.deepStrictEqual(PE.classify('offline', null, { sources: 3 }).next, ['retry', 'back'], 'offline is not the source either');
});

test('unsupported: the format is named only when the platform decoded and refused it', function () {
  // HTML5 MediaError 3 (decode), or 4 after metadata arrived
  var c = PE.classify('unsupported', diag({ format: 'mkv', raw: { mediaError: 3, readyState: 1 } }), { online: true });
  assert.deepStrictEqual([c.cat, c.key, c.args], ['format', 'err.unsupportedFmt', { f: 'MKV' }]);
  c = PE.classify('unsupported', diag({ format: 'hls', raw: { mediaError: 4, readyState: 2 } }), { online: true });
  assert.strictEqual(c.key, 'err.unsupportedFmt'); assert.strictEqual(c.args.f, 'HLS');
  // AVPlay's own name
  c = PE.classify('unsupported', diag({ format: 'ts', raw: { avplayError: 'PLAYER_ERROR_NOT_SUPPORTED_FILE' } }), { online: true });
  assert.strictEqual(c.args.f, 'MPEG-TS');
  // 4 before any data: a dead link and a codec look the same here, so the message says neither for sure
  c = PE.classify('unsupported', diag({ raw: { mediaError: 4, readyState: 0 } }), { online: true });
  assert.deepStrictEqual([c.cat, c.key, c.args], ['unsure', 'err.unsupported', null]);
  // no raw detail at all
  assert.strictEqual(PE.classify('unsupported', diag(), { online: true }).cat, 'unsure');
  assert.strictEqual(PE.classify('unsupported', null, { online: true }).cat, 'unsure');
  // a format the app does not list is not named
  c = PE.classify('unsupported', diag({ format: 'other', raw: { mediaError: 3, readyState: 1 } }), { online: true });
  assert.deepStrictEqual([c.cat, c.key], ['format', 'err.unsupported']);
  // Xtream live: the other live format is suggested, for either case
  c = PE.classify('unsupported', diag({ raw: { mediaError: 3, readyState: 1 } }), { online: true, live: true, liveFormat: 'm3u8' });
  assert.deepStrictEqual(c.hint, { key: 'err.tryFormat', args: { f: 'MPEG-TS' } });
  c = PE.classify('unsupported', diag(), { online: true, live: true, liveFormat: 'ts' });
  assert.deepStrictEqual(c.hint, { key: 'err.tryFormat', args: { f: 'HLS (m3u8)' } });
  assert.strictEqual(PE.classify('unsupported', diag(), { online: true, live: false, liveFormat: 'ts' }).hint, null);
  assert.strictEqual(PE.classify('unsupported', diag(), { online: true, live: true, liveFormat: '' }).hint, null);
});

test('precedence: expired report, then the connection budget, then offline, then the class', function () {
  var ctx = { online: true, sources: 1 };
  var capped = diag({ capped: true, maxTotalAttempts: 10 });
  var c = PE.classify('network', capped, ctx);
  assert.deepStrictEqual([c.cat, c.key, c.args], ['budget', 'err.attempts', { n: 10 }]);
  assert.strictEqual(PE.classify('unsupported', capped, ctx).cat, 'budget', 'the budget message wins over the class (as before)');
  // offline: the platform says so, or the engine does; a capped stop is still named as the cap first (as before)
  assert.strictEqual(PE.classify('network', diag(), { online: false }).cat, 'offline');
  assert.strictEqual(PE.classify('unsupported', diag(), { online: false }).cat, 'offline');
  assert.strictEqual(PE.classify('network', capped, { online: false }).cat, 'budget');
  // an account the provider reported ended explains a failure it could cause...
  var acct = { online: true, account: { ended: true } };
  ['network', 'timeout', 'unavailable'].forEach(function (k) { assert.strictEqual(PE.classify(k, diag(), acct).cat, 'expired', k); });
  assert.strictEqual(PE.classify('network', capped, acct).cat, 'expired', 'also the one the budget stopped');
  assert.strictEqual(PE.classify('unsupported', diag({ raw: { mediaError: 4, readyState: 0 } }), acct).cat, 'expired', 'an ambiguous refusal');
  // ...and nothing else
  assert.strictEqual(PE.classify('unsupported', diag({ raw: { mediaError: 3, readyState: 1 } }), acct).cat, 'format', 'a decode error is the stream\'s');
  assert.strictEqual(PE.classify('init', diag(), acct).cat, 'init');
  assert.strictEqual(PE.classify('network', diag(), { online: false, account: { ended: true } }).cat, 'offline', 'no network is not an account problem');
  assert.strictEqual(PE.classify('offline', diag(), acct).cat, 'offline');
  assert.strictEqual(PE.classify('', diag(), acct).cat, 'generic');
  ['true', 1, {}, null, undefined].forEach(function (v) { assert.notStrictEqual(PE.classify('network', diag(), { online: true, account: { ended: v } }).cat, 'expired', String(v)); });
});

test('no evidence, no claim: unknown classes and junk input give the honest generic message, nothing invented', function () {
  ['weird', '', null, undefined, 5, {}, [], 'NETWORK', '__proto__', 'constructor', 'hasOwnProperty'].forEach(function (code) {
    var c = PE.classify(code, diag(), { online: true });
    assert.strictEqual(c.cat, 'generic', String(code)); assert.strictEqual(c.key, 'err.generic');
    assert.ok(!/^err\.(expired|attempts|unsupported)/.test(c.key));
  });
  // evidence the platform never gives is not read: an HTTP status in the raw detail changes nothing
  var base = PE.classify('network', diag(), { online: true });
  [{ httpStatus: 403 }, { status: 410 }, { http: 404 }, { statusCode: 401 }].forEach(function (raw) {
    var c = PE.classify('network', diag({ raw: raw }), { online: true });
    assert.deepStrictEqual(c, base, JSON.stringify(raw));
  });
  // hostile detail does not throw or change the result
  [null, 5, 'x', [], { mediaError: '3', readyState: '1' }, { avplayError: { toString: function () { throw new Error('x'); } } }].forEach(function (raw) {
    var c = PE.classify('unsupported', diag({ raw: raw }), { online: true });
    assert.strictEqual(c.cat, 'unsure', String(raw));
  });
  [null, undefined, 5, 'x', []].forEach(function (ctx) { assert.ok(PE.classify('network', diag(), ctx).key); });
  assert.ok(PE.classify('network').key);
});

test('output carries no address, no login, no raw platform text; inputs are not changed', function () {
  var d = diag({ raw: { mediaError: 4, readyState: 0, networkState: 3 }, itemId: 'a:m:1' });
  var before = JSON.stringify(d);
  var ctx = { online: true, live: true, sources: 2, liveFormat: 'ts', account: { ended: false } };
  var cb = JSON.stringify(ctx);
  var c = PE.classify('unsupported', d, ctx);
  assert.strictEqual(JSON.stringify(d), before); assert.strictEqual(JSON.stringify(ctx), cb);
  var s = JSON.stringify(c);
  assert.ok(!/http|user|pass|token|:\/\//i.test(s), s);
  // pure: the same evidence always gives the same answer
  assert.deepStrictEqual(PE.classify('unsupported', d, ctx), c);
  // the module reads no clock, storage or network
  var src = fs.readFileSync(path.join(__dirname, '..', 'js/core/playerr.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/Date|localStorage|XMLHttpRequest|fetch\(|setTimeout|Math\.random/.test(src));
});

test('index.html loads the classifier before the player screen', function () {
  var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  var a = html.indexOf('src="js/core/playerr.js"'), b = html.indexOf('src="js/ui/screen-player.js"');
  assert.ok(a > 0 && b > a);
});
