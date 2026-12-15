// Round 10: transfer codes (js/core/transfer.js): format round trip, strict validation of corrupted and
// malicious input, merge rules, Kids filtering and profile isolation.
var assert = require('assert');
var test = require('node:test');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');
var T = require('../js/core/transfer.js');
var U = require('../js/core/util.js');

var NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
function lib(store, id) { var l = new L.Library(store || S.makeStore(S.memoryLs()), id || 'a'); return l; }
function done(l) { clearTimeout(l.timer); }
function decodeP(code, now, env) { return new Promise(function (res) { T.decode(code, function (err, x) { res({ err: err, x: x }); }, now || NOW, env); }); }
function encodeP(payload, opts, env) { return new Promise(function (res, rej) { T.encode(payload, opts, function (err, c) { if (err) rej(err); else res(c); }, env); }); }
// A raw code around any JSON text (correct checksum), to feed hand-made payloads to decode().
function rawCode(json) { return 'ITV1P' + U.hash(json) + T.b32(T.utf8(json)); }

function sample() {
  var a = lib();
  a.data.favorites = { 's1abc:l:101': NOW - 5000, 's1abc:l:102': NOW - 4000, 's1abc:m:9': NOW - 3000 };
  a.data.watchlist = { 's1abc:m:7': NOW - 9000 };
  a.data.watched = { 's1abc:m:5': NOW - 86400000 };
  a.data.progress = { 's1abc:e:44': { pos: 600, dur: 2400, ts: NOW - 60000, kind: 'episode', seriesId: 's1abc:s:4', title: 'Show S01E02', logo: 'http://prov.example/u/p/logo.png', season: 1, episode: 2 } };
  a.data.collections = [{ id: 'c1', name: 'Weekend', ids: ['s1abc:m:7', 's1abc:m:9'], ts: NOW - 7000 }];
  a.data.chgroups = [{ id: 'g1', name: 'Morning', ids: ['s1abc:l:101'], ts: NOW - 8000 }];
  a.data.chnum = { 's1abc:l:102': 7 };
  a.data.history = [{ id: 's1abc:m:9', kind: 'movie', ts: NOW - 1000, group: 'Films', seriesId: '' }];
  a.data.prefs.autoNext = false; a.data.prefs.theme = 'midnight'; a.data.prefs.pinHash = 'deadbeef';
  a.data.hidden = { 'live|Adult': 1 };
  return a;
}

test('round trip (plain): every part, history only when ticked, nothing secret', async function () {
  var a = sample(), store = a.store;
  store.set('sources', [{ id: 's1abc', type: 'xtream', server: 'http://prov.example', user: 'u', pass: 'p' }]);
  store.set('pinHash', 'cafe1234'); store.set('tmdb', { key: 'TMDBSECRET' });
  var payload = T.build(a, T.DEFAULT_PARTS, NOW);
  assert.strictEqual(payload.h, undefined, 'history excluded by default');
  // Settings: only the ones changed from their defaults (never the PIN hash or one-time flags).
  assert.deepStrictEqual(Object.keys(payload.s).sort(), ['autoNext', 'theme']);
  var code = await encodeP(payload, {});
  assert(/^ITV1P[0-9A-F]{8}[0-9A-HJKMNP-TV-Z]+$/.test(code), code.slice(0, 20));
  // Case does not matter, and O / I / L typed for 0 / 1 are read as the digits.
  var lower = await decodeP(code.toLowerCase());
  assert.ifError(lower.err);
  var swapped = code.slice(0, 13) + code.slice(13).replace(/0/g, 'O').replace(/1/g, 'l');
  assert.ifError((await decodeP(swapped)).err);
  var json = JSON.stringify(payload);
  ['prov.example', 'pass', 'cafe1234', 'deadbeef', 'TMDBSECRET', 'logo.png', 'pinHash', 'tipsSeen'].forEach(function (s) { assert(json.indexOf(s) < 0, 'leaked ' + s); });
  // Grouped for reading: whitespace and line breaks are ignored on the way back.
  var shown = T.groups(code, 8).join('\n');
  var r = await decodeP('  ' + shown + '\n');
  assert.ifError(r.err);
  var x = r.x;
  assert.deepStrictEqual(T.summary(x), { fav: 3, list: 1, coll: 1, groups: 1, prog: 2, chnum: 1, prefs: Object.keys(x.prefs).length + 1 });
  assert.deepStrictEqual(x.fav.map(function (e) { return e[0]; }).sort(), ['s1abc:l:101', 's1abc:l:102', 's1abc:m:9']);
  assert.strictEqual(x.fav.filter(function (e) { return e[0] === 's1abc:m:9'; })[0][1], Math.floor((NOW - 3000) / 1000) * 1000);
  assert.strictEqual(x.prog[0].seriesId, 's1abc:s:4'); assert.strictEqual(x.prog[0].title, 'Show S01E02'); assert.strictEqual(x.prog[0].pos, 600);
  assert.strictEqual(x.prefs.autoNext, false); assert.strictEqual(x.prefs.theme, 'midnight');
  assert(!('pinHash' in x.prefs));
  assert.deepStrictEqual(x.hidden, ['live|Adult']);
  assert.strictEqual(x.hist, null);
  // History when ticked; Arabic text survives UTF-8.
  a.data.collections[0].name = 'نهاية الأسبوع';
  var p2 = T.build(a, { hist: true, coll: true }, NOW);
  var r2 = await decodeP(await encodeP(p2, {}));
  assert.ifError(r2.err);
  assert.strictEqual(r2.x.hist.length, 1); assert.strictEqual(r2.x.hist[0].group, 'Films');
  assert.strictEqual(r2.x.coll[0].name, 'نهاية الأسبوع');
  assert.strictEqual(r2.x.fav, null);
  done(a);
});

test('gzip only where CompressionStream exists; a gzip code on an engine without it is refused clearly', async function () {
  var a = sample();
  for (var i = 0; i < 300; i++) a.data.favorites['s1abc:l:' + (1000 + i)] = NOW - i * 1000;
  var payload = T.build(a, T.DEFAULT_PARTS, NOW);
  var plain = await encodeP(payload, { gzip: false });
  assert.strictEqual(T.canGzip(), typeof CompressionStream === 'function');
  if (T.canGzip()) {
    var z = await encodeP(payload, { gzip: true });
    assert.strictEqual(z.charAt(4), 'Z');
    assert(z.length < plain.length * 0.6, 'gzip ' + z.length + ' vs plain ' + plain.length);
    var r = await decodeP(z);
    assert.ifError(r.err); assert.strictEqual(r.x.fav.length, 303);
    var old = { Uint8Array: Uint8Array }; // an engine like Chromium 38/47: no streams
    var r2 = await decodeP(z, NOW, old);
    assert.strictEqual(r2.err.code, 'gzip_unsupported');
    // A gzip bomb is cut off at the JSON limit.
    var big = '{"v":1,"t":1,"f":["' + new Array(3000001).join('a') + '"]}';
    var bomb = 'ITV1Z' + U.hash(big) + await new Promise(function (res) {
      var rd = new Response(new Response(big).body.pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
      rd.then(function (buf) { res(T.b32(Array.prototype.slice.call(new Uint8Array(buf)))); });
    });
    assert(bomb.length < 20000);
    var rb = await decodeP(bomb);
    assert.strictEqual(rb.err.code, 'size');
  }
  // Without CompressionStream the encoder silently makes a plain code.
  var p = await encodeP(payload, { gzip: true }, { Uint8Array: Uint8Array });
  assert.strictEqual(p.charAt(4), 'P');
  done(a);
});

test('corrupted and malicious codes are rejected', async function () {
  var a = sample(), code = await encodeP(T.build(a, T.DEFAULT_PARTS, NOW), {});
  async function err(c) { var r = await decodeP(c); return r.err ? r.err.code : 'accepted'; }
  assert.strictEqual(await err(''), 'format');
  assert.strictEqual(await err('hello world'), 'format');
  assert.strictEqual(await err('ITV2P00000000AAAA'), 'version');
  assert.strictEqual(await err(code.slice(0, 5) + 'zzzzzzzz' + code.slice(13)), 'format');
  // One character changed in the body: checksum (or undecodable text).
  var mid = 13 + Math.floor((code.length - 13) / 2), ch = code.charAt(mid) === 'A' ? 'B' : 'A';
  assert(['checksum', 'corrupt'].indexOf(await err(code.slice(0, mid) + ch + code.slice(mid + 1))) >= 0);
  assert.strictEqual(await err(code.slice(0, 5) + '00000000' + code.slice(13)), 'checksum');
  assert(['checksum', 'corrupt'].indexOf(await err(code.slice(0, -7))) >= 0);
  assert.strictEqual(await err(code + '!'), 'corrupt');
  // Huge input.
  assert.strictEqual(await err('ITV1P00000000' + new Array(T.LIMITS.code + 10).join('A')), 'size');
  assert.strictEqual(await err(new Array(T.LIMITS.code * 2 + 10).join(' ')), 'size');
  assert.strictEqual(await err(rawCode('{"v":1,"t":1,"f":["|x","' + new Array(T.LIMITS.json).join('1') + '"]}')), 'size');
  // Not JSON / wrong version inside.
  assert.strictEqual(await err(rawCode('{not json')), 'corrupt');
  assert.strictEqual(await err(rawCode('{"v":2,"t":1}')), 'version');
  assert.strictEqual(await err(rawCode('[1,2]')), 'type');
  assert.strictEqual(await err(rawCode('null')), 'type');
  var t = Math.floor(NOW / 1000);
  function obj(o) { o.v = 1; o.t = t; return rawCode(JSON.stringify(o)); }
  // Wrong types anywhere reject the whole code.
  var bad = [
    { f: 'x' }, { f: ['|s:l:1'] }, { f: ['|s:l:1', 'old'] }, { f: [5, 1] }, { f: ['9|1', 1] }, { d: ['s:'], f: ['1|1', 1] },
    { d: [5] }, { d: ['nocolon'] }, { w: { a: 1 } }, { x: ['|a b', 1] }, { f: ['|http://evil.example/x', 1] },
    { c: [['n', 1]] }, { c: [[5, 1, []]] }, { c: [['', 1, []]] }, { c: [['n', 1, [5]]] }, { c: 'x' },
    { p: [['|s:m:1', 10, 5, 1, 0, '', 0, 0, 't']] }, { p: [['|s:m:1', 1, 5, 1, 2, '', 0, 0, 't']] }, { p: [['|s:m:1', -1, 5, 1, 0, '', 0, 0, 't']] },
    { p: [['|s:m:1', 1, 5, 1, 0, '', 0, 0]] }, { n: ['|s:l:1', 0] }, { n: ['|s:l:1', 1.5] }, { n: ['|s:l:1', '3'] },
    { s: [] }, { s: { autoNext: 'yes' } }, { s: { saverMin: 'NaN' } }, { hd: ['nope'] }, { hd: [5] },
    { h: [['|s:m:1', 'q', 1, '', '', 0, 0]] }, { k: 3 }, { t: 'now' }, { f: ['|s:l:1', 1.5] }, { f: ['|s:l:1', 1e12] }
  ];
  for (var i = 0; i < bad.length; i++) {
    var o = JSON.parse(JSON.stringify(bad[i])), tt = o.t;
    var c = obj(o);
    if (tt !== undefined) c = rawCode(JSON.stringify({ v: 1, t: tt }));
    assert.notStrictEqual(await err(c), 'accepted', JSON.stringify(bad[i]));
  }
  // Prototype pollution: reserved names as ids, settings keys or collection names never land anywhere.
  var evil = [
    '{"v":1,"t":' + t + ',"f":["|__proto__",1]}',
    '{"v":1,"t":' + t + ',"n":["|constructor",3]}',
    '{"v":1,"t":' + t + ',"s":{"__proto__":{"polluted":1}}}',
    '{"v":1,"t":' + t + ',"s":{"constructor":{"prototype":{"polluted":1}}}}',
    '{"v":1,"t":' + t + ',"hd":["__proto__"]}',
    '{"v":1,"t":' + t + ',"d":["__proto__:"],"f":["0|polluted",1]}'
  ];
  for (var j = 0; j < evil.length; j++) {
    var r = await decodeP(rawCode(evil[j]));
    if (!r.err) {
      var b = lib(); T.merge(b, r.x, { parts: { fav: true, list: true, coll: true, groups: true, prog: true, chnum: true, prefs: true, hist: true } }); done(b);
    }
  }
  assert.strictEqual({}.polluted, undefined); assert.strictEqual(Object.prototype.polluted, undefined);
  // Size limits per field.
  var many = []; for (var k = 0; k <= T.LIMITS.set; k++) many.push('|s:l:' + k, 1);
  assert.strictEqual(await err(obj({ f: many })), 'size');
  var colls = []; for (var m = 0; m <= T.LIMITS.coll; m++) colls.push(['c' + m, 1, []]);
  assert.strictEqual(await err(obj({ c: colls })), 'size');
  // Unknown settings from a newer version are skipped, not rejected.
  var ok = await decodeP(obj({ s: { futureThing: 1, autoNext: false } }));
  assert.ifError(ok.err); assert.deepStrictEqual(ok.x.prefs, { autoNext: false });
  // A device clock in the future: times are pulled back to now (+1 day), never later.
  var fut = await decodeP(rawCode(JSON.stringify({ v: 1, t: t + 900000, f: ['|s:l:1', 0] })));
  assert.ifError(fut.err); assert(fut.x.fav[0][1] <= NOW + 86400000);
  done(a);
});

test('merge rules: unions, newest time, progress vs watched, collections by name, channel numbers, settings', function () {
  var b = lib(S.makeStore(S.memoryLs()), 'b');
  b.data.favorites = { 's1abc:l:101': NOW - 100000 };           // older here
  b.data.watched = { 's1abc:m:8': NOW - 1000 };                  // watched here after the code's progress
  b.data.progress = { 's1abc:m:6': { pos: 100, dur: 1000, ts: NOW - 500000, kind: 'movie', seriesId: '', title: 'Six', logo: 'keep.png', season: 0, episode: 0 },
    's1abc:m:5': { pos: 50, dur: 1000, ts: NOW - 90000000, kind: 'movie', seriesId: '', title: 'Five', logo: '', season: 0, episode: 0 } };
  b.data.collections = [{ id: 'cx', name: 'weekend', ids: ['s1abc:m:7'], ts: 1 }, { id: 'cy', name: 'Kids', ids: ['s9:m:1'], ts: 1 }];
  b.data.chnum = { 's1abc:l:200': 7, 's1abc:l:101': 3 };
  var x = {
    fav: [['s1abc:l:101', NOW - 5000], ['s1abc:l:102', NOW - 4000]],
    list: [['s1abc:m:7', NOW - 9000]],
    watched: [['s1abc:m:5', NOW - 86400000]],
    prog: [{ id: 's1abc:m:8', pos: 10, dur: 100, ts: NOW - 50000, kind: 'movie', seriesId: '', season: 0, episode: 0, title: 'Eight' },
      { id: 's1abc:m:6', pos: 300, dur: 1000, ts: NOW - 1000, kind: 'movie', seriesId: '', season: 0, episode: 0, title: 'Six' }],
    coll: [{ name: 'Weekend', ts: NOW, ids: ['s1abc:m:7', 's1abc:m:9'] }, { name: 'Kids', ts: NOW, ids: ['s1abc:m:1'] }],
    groups: [{ name: 'Morning', ts: NOW, ids: ['s1abc:l:101'] }],
    chnum: [['s1abc:l:102', 7], ['s1abc:l:101', 9], ['s1abc:l:103', 12]],
    prefs: { autoNext: false, hideAdult: false }, hidden: ['live|Adult'],
    hist: [{ id: 's1abc:m:9', kind: 'movie', ts: NOW - 1000, group: 'Films', seriesId: '', season: 0, episode: 0 }]
  };
  var res = T.merge(b, x, { parts: { fav: true, list: true, coll: true, groups: true, prog: true, chnum: true, prefs: false, hist: false } });
  // Sets: union, newest time kept.
  assert.strictEqual(b.data.favorites['s1abc:l:101'], NOW - 5000);
  assert(b.isFavorite('s1abc:l:102')); assert(b.inWatchlist('s1abc:m:7'));
  assert.strictEqual(res.added.fav, 1); assert.strictEqual(res.added.list, 1);
  // Watched here after the code's progress: stays watched, no progress.
  assert(b.isWatched('s1abc:m:8')); assert.strictEqual(b.progressOf('s1abc:m:8'), null);
  // Newer progress replaces older (local artwork kept); imported watched clears older local progress.
  assert.strictEqual(b.progressOf('s1abc:m:6').pos, 300); assert.strictEqual(b.progressOf('s1abc:m:6').logo, 'keep.png');
  assert(b.isWatched('s1abc:m:5')); assert.strictEqual(b.progressOf('s1abc:m:5'), null);
  // Collections: 'Weekend' shares a title with 'weekend' -> one list; 'Kids' shares nothing -> 'Kids (2)'.
  assert.strictEqual(b.data.collections.length, 3);
  assert.deepStrictEqual(b.collection('cx').ids, ['s1abc:m:7', 's1abc:m:9']);
  assert.strictEqual(b.data.collections[2].name, 'Kids (2)'); assert.deepStrictEqual(b.data.collections[2].ids, ['s1abc:m:1']);
  assert.strictEqual(b.chGroups().length, 1); assert.strictEqual(b.chGroups()[0].name, 'Morning');
  // Channel numbers: 7 is taken here, 101 already has a number here, 103 gets 12.
  assert.deepStrictEqual(b.data.chnum, { 's1abc:l:200': 7, 's1abc:l:101': 3, 's1abc:l:103': 12 });
  // Settings and history were not ticked.
  assert.strictEqual(b.pref('autoNext'), true); assert(!b.isHidden('live', 'Adult')); assert.strictEqual(b.history().length, 0);
  // Saved to the store at once (flush), under this profile only.
  assert(b.store.get('p.b.favorites', {})['s1abc:l:102']);
  // Importing the same code again changes nothing.
  var again = T.merge(b, x, { parts: { fav: true, list: true, coll: true, groups: true, prog: true, chnum: true } });
  assert.strictEqual(again.added.fav, 0); assert.strictEqual(again.added.coll, 0); assert.strictEqual(b.data.collections.length, 3);
  // Settings when ticked: changed names reported; hidden categories only ever added.
  var r2 = T.merge(b, x, { parts: { prefs: true, hist: true } });
  assert.strictEqual(b.pref('autoNext'), false); assert.strictEqual(b.pref('hideAdult'), false);
  assert(r2.prefsChanged.indexOf('autoNext') >= 0); assert(b.isHidden('live', 'Adult'));
  assert.strictEqual(b.history()[0].id, 's1abc:m:9');
  done(b);
});

test('collection limits: full lists, the 20-list cap and the name length with " (2)"', function () {
  var b = lib();
  var full = []; for (var i = 0; i < T.LIMITS.collItems - 1; i++) full.push('s:m:' + i);
  b.data.collections = [{ id: 'c0', name: 'Big', ids: full.slice(), ts: 1 }];
  for (var k = 1; k < 19; k++) b.data.collections.push({ id: 'c' + k, name: 'L' + k, ids: [], ts: 1 });
  var longName = 'A very long collection name xx'; // 30 characters
  b.data.collections.push({ id: 'cl', name: longName, ids: ['s:m:other'], ts: 1 });
  var res = T.merge(b, { coll: [{ name: 'Big', ts: 5, ids: ['s:m:0', 's:m:new1', 's:m:new2'] }, { name: longName, ts: 5, ids: ['s:m:x'] }] }, { parts: { coll: true } });
  assert.strictEqual(b.collection('c0').ids.length, T.LIMITS.collItems);
  assert.strictEqual(res.skipped.full, 2, JSON.stringify(res)); // one more title did not fit; the 21st list did not fit
  assert.strictEqual(b.data.collections.length, 20);
  var c = lib(); c.data.collections = [{ id: 'cl', name: longName, ids: ['s:m:other'], ts: 1 }];
  T.merge(c, { coll: [{ name: longName, ts: 5, ids: ['s:m:x'] }] }, { parts: { coll: true } });
  assert.strictEqual(c.data.collections[1].name.length, 30); assert(/ \(2\)$/.test(c.data.collections[1].name));
  // Importing the same code again finds the shortened copy: no third list.
  T.merge(c, { coll: [{ name: longName, ts: 5, ids: ['s:m:x'] }] }, { parts: { coll: true } });
  assert.strictEqual(c.data.collections.length, 2);
  done(b); done(c);
});

test('unknown ids are kept but bounded; Kids imports keep only what the Kids rules allow', function () {
  var b = lib(), fav = [];
  for (var i = 0; i < T.LIMITS.unknown + 50; i++) fav.push(['s:l:' + i, NOW]);
  fav.push(['s:l:known', NOW]);
  var res = T.merge(b, { fav: fav }, { parts: { fav: true }, check: function (id) { return id === 's:l:known' ? 'ok' : 'unknown'; } });
  assert.strictEqual(Object.keys(b.data.favorites).length, T.LIMITS.unknown + 1);
  assert.strictEqual(res.skipped.unknown, 50);
  // Kids: blocked and unknown ids are dropped everywhere; hideAdult is never imported.
  var k = lib(S.makeStore(S.memoryLs()), 'kid');
  var check = function (id) { return /^s:kids:/.test(id) ? 'ok' : /^s:adult:/.test(id) ? 'blocked' : 'unknown'; };
  var x = { fav: [['s:kids:1', NOW], ['s:adult:1', NOW], ['s:gone:1', NOW]], list: [['s:adult:2', NOW]],
    coll: [{ name: 'Mix', ts: NOW, ids: ['s:kids:2', 's:adult:3'] }], prog: [{ id: 's:adult:4', pos: 10, dur: 100, ts: NOW, kind: 'movie', seriesId: '', season: 0, episode: 0, title: 'x' }],
    watched: [['s:adult:5', NOW]], chnum: [['s:adult:6', 5]], hist: [{ id: 's:adult:7', kind: 'movie', ts: NOW, group: 'Adult', seriesId: '', season: 0, episode: 0 }],
    prefs: { hideAdult: false, autoNext: false } };
  var r = T.merge(k, x, { kids: true, check: check, parts: { fav: true, list: true, coll: true, groups: true, prog: true, chnum: true, prefs: true, hist: true } });
  assert.deepStrictEqual(Object.keys(k.data.favorites), ['s:kids:1']);
  assert.deepStrictEqual(Object.keys(k.data.watchlist), []);
  assert.deepStrictEqual(k.data.collections[0].ids, ['s:kids:2']);
  assert.deepStrictEqual(k.data.progress, {}); assert.deepStrictEqual(k.data.watched, {}); assert.deepStrictEqual(k.data.chnum, {}); assert.deepStrictEqual(k.history(), []);
  assert.strictEqual(k.pref('hideAdult'), true); assert.strictEqual(k.pref('autoNext'), false);
  assert.strictEqual(r.skipped.blocked, 8);
  done(b); done(k);
});

test('profile isolation: export reads one profile, import writes only the current one', async function () {
  var store = S.makeStore(S.memoryLs());
  var a = lib(store, 'a'); a.toggleFavorite('s1:l:1'); a.toggleWatchlist('s1:m:2'); a.flush();
  var c = lib(store, 'c'); c.toggleFavorite('s1:l:99'); c.flush();
  var before = JSON.stringify(['a', 'c'].map(function (p) { return L.PROFILE_KEYS.map(function (k) { return store.get('p.' + p + '.' + k, null); }); }));
  var code = await encodeP(T.build(a, T.DEFAULT_PARTS, NOW), {});
  assert(code.indexOf('99') < 0 || JSON.stringify(T.build(a, T.DEFAULT_PARTS, NOW)).indexOf('s1:l:99') < 0);
  var r = await decodeP(code);
  var b = lib(store, 'b');
  T.merge(b, r.x, { parts: T.DEFAULT_PARTS });
  assert(b.isFavorite('s1:l:1')); assert(b.inWatchlist('s1:m:2')); assert(!b.isFavorite('s1:l:99'));
  var after = JSON.stringify(['a', 'c'].map(function (p) { return L.PROFILE_KEYS.map(function (k) { return store.get('p.' + p + '.' + k, null); }); }));
  assert.strictEqual(after, before, 'other profiles untouched');
  assert.strictEqual(store.get('pinHash', null), null, 'the TV-wide PIN is never written');
  [a, b, c].forEach(done);
});

test('size: a typical profile makes a short code', async function () {
  var a = lib();
  for (var i = 0; i < 40; i++) a.data.favorites['s1abc:l:' + (2000 + i)] = NOW - i * 60000;
  for (var j = 0; j < 20; j++) a.data.watchlist['s1abc:m:' + (5000 + j)] = NOW - j * 60000;
  var code = await encodeP(T.build(a, { fav: true, list: true }, NOW), {});
  assert(code.length < 2000, String(code.length));
  done(a);
});

/* ---------- Round 10 review fixes ---------- */
var FS = require('fs'), PATH = require('path');

test('R10-1 settings: a hand-made code cannot set values the Settings screens never offer', async function () {
  var t = Math.floor(NOW / 1000);
  var json = JSON.stringify({ v: 1, t: t, s: { refreshHours: 0.0001, stillHours: 0.0001, autoNextSec: -50, liveRetries: 1e6,
    startTimeoutSec: 1, theme: 'evil', lang: 'xx', liveCountry: 'not a code', homeHidden: '<b>', subSize: 'xxl', liveQuality: 9,
    // Values the screens do offer still come across.
    saverMin: 20, autoNext: false } });
  var r = await decodeP(rawCode(json));
  assert.ifError(r.err);
  assert.deepStrictEqual(r.x.prefs, { saverMin: 20, autoNext: false });
  var crafted = await decodeP(rawCode(JSON.stringify({ v: 1, t: t, s: { refreshHours: 0.0001, stillHours: -1, liveRetries: 1e6, autoNextSec: -50 } })));
  assert.ifError(crafted.err);
  var b = lib();
  var res = T.merge(b, crafted.x, { parts: { prefs: true } });
  assert.deepStrictEqual(res.prefsChanged, []);
  assert.strictEqual(b.pref('refreshHours'), 24); assert.strictEqual(b.pref('stillHours'), 4); assert.strictEqual(b.pref('autoNextSec'), 10);
  // Every offered value is accepted (the lists the Settings screens cycle through).
  L.REFRESH_CHOICES.forEach(function (v) { assert(L.prefOk('refreshHours', v)); });
  L.SAVER_CHOICES.forEach(function (v) { assert(L.prefOk('saverMin', v)); });
  L.STILL_CHOICES.forEach(function (v) { assert(L.prefOk('stillHours', v)); });
  assert(L.prefOk('liveCountry', 'EG') && L.prefOk('liveCountry', '') && L.prefOk('homeHidden', 'topic-sports,live') && L.prefOk('hideAdult', false));
  // The subtitle lists match the player's.
  var SUB = require('../js/player/subs.js');
  Object.keys(SUB.CHOICES).forEach(function (k) { assert.deepStrictEqual(L.PREF_CHOICES[k], SUB.CHOICES[k], k); });
  // Every default is valid (a default never fails its own check).
  Object.keys(L.DEFAULT_PREFS).forEach(function (k) { assert(L.prefOk(k, L.DEFAULT_PREFS[k]), k); });
  // The older settings backup (Settings > Import) follows the same rule.
  var c = lib();
  c.importPrefs(JSON.stringify({ v: 1, prefs: { refreshHours: 0.0001, saverMin: 0.001, theme: 'midnight' } }));
  assert.strictEqual(c.pref('refreshHours'), 24); assert.strictEqual(c.pref('saverMin'), 10); assert.strictEqual(c.pref('theme'), 'midnight');
  // A bad value stored on the source TV is not exported.
  var a = lib(); a.data.prefs.refreshHours = 0.5; a.data.prefs.theme = 'contrast';
  assert.deepStrictEqual(T.build(a, { prefs: true }, NOW).s, { theme: 'contrast' });
  [a, b, c].forEach(done);
});

test('R10-2 channel numbers: provider numbers count as in use; a swap made on the other TV comes across', function () {
  function ch(id, num) { return { id: id, num: num }; }
  // Here: X shows provider number 5, Y shows 9, Z shows 12.
  var live = [ch('s:l:X', 5), ch('s:l:Y', 9), ch('s:l:Z', 12)];
  function nums(b) { var out = {}; live.forEach(function (c) { out[c.id] = b.data.chnum.hasOwnProperty(c.id) ? b.data.chnum[c.id] : c.num; }); return out; }
  function unique(m) { var seen = {}; Object.keys(m).forEach(function (k) { assert(!seen[m[k]], 'number ' + m[k] + ' twice'); seen[m[k]] = 1; }); }
  // Only Y -> 5 arrives (X -> 9 was not ticked or X is numbered here): X keeps 5, Y is not given 5.
  var b = lib(); b.data.chnum = { 's:l:X': 5 };
  var r = T.merge(b, { chnum: [['s:l:Y', 5], ['s:l:X', 9]] }, { parts: { chnum: true }, live: live });
  assert.deepStrictEqual(b.data.chnum, { 's:l:X': 5 }); assert.strictEqual(r.skipped.kept, 2); unique(nums(b));
  var b2 = lib();
  T.merge(b2, { chnum: [['s:l:Y', 5]] }, { parts: { chnum: true }, live: live });
  assert.deepStrictEqual(b2.data.chnum, {}); unique(nums(b2));
  // The swap (Y 9 -> 5 moved X 5 -> 9) arrives whole, in either order.
  [[['s:l:Y', 5], ['s:l:X', 9]], [['s:l:X', 9], ['s:l:Y', 5]]].forEach(function (list) {
    var b3 = lib();
    var r3 = T.merge(b3, { chnum: list }, { parts: { chnum: true }, live: live });
    assert.deepStrictEqual(b3.data.chnum, { 's:l:Y': 5, 's:l:X': 9 }); assert.strictEqual(r3.added.chnum, 2); unique(nums(b3));
  });
  // Two imported channels on one free number: the first keeps it. A number freed by an imported move is free.
  var b4 = lib();
  T.merge(b4, { chnum: [['s:l:Z', 40], ['s:l:X', 40], ['s:l:Y', 12]] }, { parts: { chnum: true }, live: live });
  assert.deepStrictEqual(b4.data.chnum, { 's:l:Z': 40, 's:l:Y': 12 }); unique(nums(b4));
  // A dropped number puts its channel back on its provider number, which can clash in turn: dropped too.
  var b5 = lib(); b5.data.chnum = { 's:l:Z': 77 };
  T.merge(b5, { chnum: [['s:l:X', 77], ['s:l:Y', 5]] }, { parts: { chnum: true }, live: live });
  assert.deepStrictEqual(b5.data.chnum, { 's:l:Z': 77 }); unique(nums(b5));
  // Channels already renumbered here (renumber keeps the provider number in _num0).
  var b6 = lib(); b6.data.chnum = { 's:l:X': 30 };
  T.merge(b6, { chnum: [['s:l:Y', 5]] }, { parts: { chnum: true }, live: [{ id: 's:l:X', num: 30, _num0: 5 }, ch('s:l:Y', 9)] });
  assert.deepStrictEqual(b6.data.chnum, { 's:l:X': 30, 's:l:Y': 5 });
  [b, b2, b4, b5, b6].forEach(done);
});

test('R10 size: every code encode() makes is one decode() accepts, even at the largest caps', async function () {
  var a = lib(), i;
  for (i = 0; i < T.LIMITS.set; i++) { a.data.favorites['s1abcdef:l:' + (100000 + i)] = NOW - i * 1000; a.data.watchlist['s1abcdef:m:' + (200000 + i)] = NOW - i * 1000; }
  for (i = 0; i < T.LIMITS.watched; i++) a.data.watched['s1abcdef:e:' + (300000 + i)] = NOW - i * 1000;
  for (i = 0; i < T.LIMITS.chnum; i++) a.data.chnum['s1abcdef:l:' + (100000 + i)] = i + 1;
  for (i = 0; i < T.LIMITS.coll; i++) {
    var ids = []; for (var j = 0; j < T.LIMITS.collItems; j++) ids.push('s1abcdef:m:' + (400000 + i * 1000 + j));
    a.data.collections.push({ id: 'c' + i, name: 'Collection ' + i, ids: ids, ts: NOW });
  }
  var r = await new Promise(function (res) { T.encode(T.build(a, T.DEFAULT_PARTS, NOW), {}, function (err, code) { res({ err: err, code: code }); }); });
  assert(r.err && r.err.code === 'size', 'too big for one code: refused on export, not after typing');
  // Smaller payloads near the limit: whatever encode() returns, decode() reads.
  var b = lib();
  for (i = 0; i < T.LIMITS.set; i++) { b.data.favorites['s1abcdef:l:' + (100000 + i)] = NOW - i * 1000; b.data.watchlist['s1abcdef:m:' + (200000 + i)] = NOW - i * 1000; }
  for (i = 0; i < T.LIMITS.watched; i++) b.data.watched['s1abcdef:e:' + (300000 + i)] = NOW - i * 1000;
  var r2 = await new Promise(function (res) { T.encode(T.build(b, T.DEFAULT_PARTS, NOW), {}, function (err, code) { res({ err: err, code: code }); }); });
  if (r2.err) assert.strictEqual(r2.err.code, 'size');
  else { assert(r2.code.length <= T.LIMITS.code); assert.ifError((await decodeP(r2.code)).err); }
  var fav = lib(); for (i = 0; i < T.LIMITS.set; i++) fav.data.favorites['s1abcdef:l:' + (100000 + i)] = NOW - i * 1000;
  var c3 = await encodeP(T.build(fav, { fav: true }, NOW), {});
  assert(c3.length <= T.LIMITS.code); assert.ifError((await decodeP(c3)).err);
  [a, b, fav].forEach(done);
});

test('R10 lone surrogate: shortened provider text never ends in half an emoji; encode errors reach the callback', async function () {
  var a = lib(), title = new Array(200).join('a') + '😀 more'; // the emoji sits across characters 199/200
  a.data.progress = { 's:m:1': { pos: 1, dur: 10, ts: NOW - 1000, kind: 'movie', seriesId: '', title: title, season: 0, episode: 0 } };
  a.data.history = [{ id: 's:m:1', kind: 'movie', ts: NOW - 1000, group: new Array(120).join('g') + '🎬', seriesId: '' }];
  var p = T.build(a, { prog: true, hist: true }, NOW);
  assert(!/[\uD800-\uDBFF]$/.test(p.p[0][8]), 'title'); assert.strictEqual(p.p[0][8].length, 199);
  assert(!/[\uD800-\uDBFF]$/.test(p.h[0][3]), 'group');
  // Old engines keep a lone surrogate raw and encodeURIComponent throws: encode() reports it instead of throwing.
  var bad = { v: 1, t: 1, toJSON: function () { throw new URIError('URI malformed'); } };
  var r = await new Promise(function (res) { T.encode(bad, {}, function (err, code) { res({ err: err, code: code }); }); });
  assert(r.err && r.err.code === 'corrupt');
  done(a);
});

test('R10-1 typing: every character of a code is on the code keyboard, and the header can be typed as 1TV1', async function () {
  var src = FS.readFileSync(PATH.join(__dirname, '../js/ui/components.js'), 'utf8');
  var m = /\n\s*code: \[([^\]]*)\]/.exec(src);
  assert(m, 'code layout found');
  var keys = {}; m[1].replace(/'([^']*)'/g, function (_, row) { row.split('').forEach(function (ch) { keys[ch] = 1; }); });
  var a = sample(), code = await encodeP(T.build(a, T.DEFAULT_PARTS, NOW), {});
  code.toLowerCase().split('').forEach(function (ch) { assert(keys[ch], 'cannot type ' + ch); });
  'abcdefghjkmnpqrstvwxyz0123456789'.split('').forEach(function (ch) { assert(keys[ch], 'missing key ' + ch); });
  // Typed with 1 or L for the I of the header (and I / L / O for the version digit): still read.
  assert.ifError((await decodeP('1' + code.slice(1))).err);
  assert.ifError((await decodeP('l' + code.slice(1).toLowerCase())).err);
  assert.ifError((await decodeP('ITVl' + code.slice(4))).err);
  assert.strictEqual((await decodeP('XTV1' + code.slice(4))).err.code, 'format');
  assert.strictEqual((await decodeP('ITVO' + code.slice(4))).err.code, 'version');
  done(a);
});

// Final review (SEC-1): a chain of clashes (imported channel i takes the number of channel i-1, every one
// dropped back onto its provider number in turn) used to cost one full pass over every live channel per link.
test('SEC-1 channel numbers: a 3000-link clash chain on 20k channels merges quickly and keeps numbers unique', function () {
  var live = [], list = [], i, N = 20000, K = T.LIMITS.chnum;
  for (i = 1; i <= N; i++) live.push({ id: 's:l:' + i, num: i });
  for (i = 2; i <= K + 1; i++) list.push(['s:l:' + i, i - 1]);
  var b = lib(), t0 = Date.now();
  var r = T.merge(b, { chnum: list }, { parts: { chnum: true }, live: live });
  var ms = Date.now() - t0;
  assert.strictEqual(r.added.chnum, 0); assert.strictEqual(r.skipped.kept, K);
  assert(ms < 500, 'merge took ' + ms + ' ms');
  done(b);
});

// The worklist gives the same answer as the old repeat-until-stable passes (kept here as the reference).
test('SEC-1 channel numbers: worklist merge equals the reference fixed point on random inputs', function () {
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function reference(dchnum, list, live) {
    var d = { chnum: JSON.parse(JSON.stringify(dchnum)) }, cand = {}, order = [], prov = {}, i, id, kept = 0;
    live.forEach(function (c) { var n = c._num0 !== undefined ? c._num0 : c.num; prov['k' + c.id] = n > 0 ? n : 0; });
    list.forEach(function (e) { if (own(d.chnum, e[0]) || own(cand, 'k' + e[0])) { kept++; return; } cand['k' + e[0]] = e[1]; order.push(e[0]); });
    for (var changed = true; changed;) {
      changed = false;
      var owners = {}, k;
      var note = function (cid, n, isCand) { if (!n) return; var o = owners['n' + n] || (owners['n' + n] = { fixed: 0, cands: [] }); if (isCand) o.cands.push(cid); else o.fixed++; };
      for (k in prov) if (own(prov, k)) { id = k.slice(1); if (!own(d.chnum, id) && !own(cand, k)) note(id, prov[k], false); }
      for (k in d.chnum) if (own(d.chnum, k)) note(k, d.chnum[k], false);
      for (i = 0; i < order.length; i++) if (own(cand, 'k' + order[i])) note(order[i], cand['k' + order[i]], true);
      for (k in owners) if (own(owners, k)) {
        var o = owners[k];
        if (!o.cands.length || o.fixed + o.cands.length < 2) continue;
        for (i = o.fixed ? 0 : 1; i < o.cands.length; i++) { delete cand['k' + o.cands[i]]; kept++; changed = true; }
      }
    }
    for (i = 0; i < order.length; i++) if (own(cand, 'k' + order[i])) d.chnum[order[i]] = cand['k' + order[i]];
    return { chnum: d.chnum, kept: kept };
  }
  var seed = 7;
  function rnd(n) { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; }
  for (var round = 0; round < 300; round++) {
    var live = [], list = [], own0 = {}, i, n = 3 + rnd(30);
    for (i = 0; i < n; i++) live.push({ id: 's:l:' + i, num: 1 + rnd(n) });
    for (i = 0; i < rnd(5); i++) own0['s:l:' + rnd(n + 3)] = 1 + rnd(n + 4);
    for (i = 0; i < rnd(2 * n); i++) list.push(['s:l:' + rnd(n + 5), 1 + rnd(n + 4)]);
    var ref = reference(own0, list, live);
    var b = lib(); b.data.chnum = JSON.parse(JSON.stringify(own0));
    var r = T.merge(b, { chnum: list }, { parts: { chnum: true }, live: live });
    assert.deepStrictEqual(b.data.chnum, ref.chnum, 'round ' + round);
    assert.strictEqual(r.skipped.kept, ref.kept, 'round ' + round);
    done(b);
  }
});
