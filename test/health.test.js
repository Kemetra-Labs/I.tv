// Health Center recorder: bounds, sanitization, counters, problems, persistence of malformed data.
var assert = require('assert');
var test = require('node:test');
var H = require('../js/core/health.js');
var S = require('../js/storage.js');
var CAT = require('../js/core/catalog.js');
var XMLTV = require('../js/core/xmltv.js');

function store() { return S.makeStore(S.memoryLs()); }
function clock(start) { var t = start || Date.UTC(2026, 11, 15, 12); var f = function () { return t; }; f.add = function (ms) { t += ms; }; return f; }

test('counters, medians and the stored key', function () {
  var st = store(), now = clock(), h = new H.Health(st, { now: now, writeDelayMs: 0 });
  var xt = { id: 's1', type: 'xtream' };
  h.sourceAttempt(xt);
  h.sourceResult(xt, { ok: true, count: 1200 });
  h.diag({ cls: 'network', action: 'retry', format: 'ts', live: true, kind: 'live' }, xt);
  h.diag({ cls: 'network', action: 'retry', format: 'ts', live: true, kind: 'live' }, xt);
  h.diag({ cls: 'network', action: 'fail', format: 'ts', live: true, kind: 'live' }, xt);
  h.diag({ cls: 'offline', action: 'wait-network', format: 'ts', live: true, kind: 'live' }, xt);
  h.diag({ cls: 'unsupported', action: 'next-source', format: 'hls', live: true, kind: 'live' }, xt);
  h.buffering(); h.buffering();
  [3000, 1000, 2000].forEach(function (ms) { h.started(ms, 'live'); });
  h.started(500, 'movie');
  h.timing('bootToHome', 640); h.timing('bootToHome', 600); h.timing('bad name!', 5);
  var s = h.summary();
  assert.strictEqual(s.play.retries, 2);
  assert.strictEqual(s.play.fail.network, 1);
  assert.strictEqual(s.play.fails, 1);
  assert.strictEqual(s.play.offlineWaits, 1);
  assert.strictEqual(s.play.nextSource, 1);
  assert.strictEqual(s.play.buffering, 2);
  assert.strictEqual(s.play.latencyMedian, 1500); // 500, 1000, 2000, 3000
  assert.deepStrictEqual(s.play.plays, { live: 3, movie: 1, episode: 0, catchup: 0 });
  assert.deepStrictEqual(s.play.unsupported, { s1: { hls: 1 } });
  assert.deepStrictEqual(s.timings.bootToHome, { last: 600, median: 620, n: 2 });
  assert.strictEqual(s.timings['bad name!'], undefined);
  assert.strictEqual(s.sources.s1.count, 1200);
  assert.strictEqual(s.days.length, 1);
  assert.strictEqual(s.days[0].retries, 2); assert.strictEqual(s.days[0].plays, 4);
  // persisted under one key, and read back the same
  assert.ok(st.get('health', null));
  var again = new H.Health(st, { now: now, writeDelayMs: 0 }).summary();
  assert.deepStrictEqual(again, s);
});

test('hard bounds: events, latency samples, days, sources, timings', function () {
  var now = clock(), h = new H.Health(store(), { now: now, writeDelayMs: 0 });
  for (var i = 0; i < 500; i++) { h.diag({ cls: 'timeout', action: 'fail', format: 'mp4', kind: 'movie' }, null); h.started(1000 + i, 'movie'); now.add(3600000); }
  for (i = 0; i < 60; i++) h.sourceResult({ id: 'x' + i, type: 'm3u' }, { ok: false, error: 'network' });
  for (i = 0; i < 40; i++) { h.timing('t' + String.fromCharCode(97 + (i % 26)) + (i > 25 ? 'x' : ''), i); h.timing('boot', i); }
  var d = h.d;
  assert.strictEqual(d.events.length, H.LIMITS.events);
  assert.strictEqual(d.play.latency.length, H.LIMITS.samples);
  assert.strictEqual(d.days.length, H.LIMITS.days);
  assert.ok(Object.keys(d.sources).length <= H.LIMITS.sources);
  assert.ok(Object.keys(d.timings).length <= H.LIMITS.timingNames);
  assert.strictEqual(d.timings.boot.length, H.LIMITS.timings);
  assert.strictEqual(d.play.fail.timeout, 500);
  // the whole stored record stays small (no unbounded growth)
  assert.ok(JSON.stringify(d).length < 16000, 'stored size ' + JSON.stringify(d).length);
});

test('malformed stored data never breaks the recorder', function () {
  var bad = [
    'not json at all', '"a string"', '42', 'null', '[]', '{"v":1,"sources":"x","play":[],"days":{},"events":"e"}',
    JSON.stringify({ sources: { 'http://evil/u/p': { type: 'xtream' }, s1: { type: 'nope', count: -5, lastError: 'http://h/x?password=p', kinds: 7 } },
      play: { fail: { network: 'NaN', __proto__: 1 }, latency: new Array(500).fill(1e12), unsupported: { s1: { ts: 'x', hls: 4 }, '../x': {} } },
      timings: { boot: 'x', ok: [1, 2, 3, 4, 5, 6, 7], 'bad key': [1] }, days: [{ d: 'yesterday' }, { d: '2026-12-14', fails: -1 }],
      events: [{ t: 1, type: 'fail', cls: 'http://x', fmt: 'evil' }], cache: { usage: 'lots', method: 'x' } })
  ];
  bad.forEach(function (raw) {
    var ls = S.memoryLs(); ls.setItem('itv.health', raw);
    var h = new H.Health(S.makeStore(ls), { writeDelayMs: 0 });
    h.diag({ cls: 'network', action: 'fail' }, null);
    h.buffering();
    var s = h.summary();
    assert.ok(s && s.play.fail.network >= 1, 'recorder works after ' + raw.slice(0, 30));
    assert.ok(typeof h.report({}) === 'object');
  });
  var ls = S.memoryLs(); ls.setItem('itv.health', bad[6]);
  var d = new H.Health(S.makeStore(ls), { writeDelayMs: 0 }).d;
  assert.deepStrictEqual(Object.keys(d.sources), ['s1']);
  assert.strictEqual(d.sources.s1.type, 'm3u'); assert.strictEqual(d.sources.s1.count, 0); assert.strictEqual(d.sources.s1.lastError, 'other');
  assert.strictEqual(d.play.latency.length, H.LIMITS.samples); assert.ok(d.play.latency.every(function (x) { return x <= 600000; }));
  assert.deepStrictEqual(d.play.unsupported, { s1: { hls: 4 } });
  assert.deepStrictEqual(d.timings, { ok: [3, 4, 5, 6, 7] });
  assert.deepStrictEqual(d.days.map(function (x) { return x.d; }), ['2026-12-14']);
  assert.strictEqual(d.events[0].cls, 'other'); assert.strictEqual(d.events[0].fmt, 'other');
  assert.strictEqual(d.cache.usage, 0); assert.strictEqual(d.cache.method, 'approx');
  assert.strictEqual(Object.prototype.hasOwnProperty.call({}, 'network'), false); // nothing leaked onto prototypes
});

test('a store that throws (quota, private mode) is survivable', function () {
  var h = new H.Health({ get: function () { throw new Error('x'); }, set: function () { throw new Error('quota'); } }, { writeDelayMs: 0 });
  h.buffering(); h.started(100, 'live'); h.clear();
  assert.strictEqual(h.summary().play.buffering, 0);
  var h2 = new H.Health(null, { writeDelayMs: 0 }); h2.buffering();
  assert.strictEqual(h2.summary().play.buffering, 1);
  // a bad argument never throws out of a public method
  assert.doesNotThrow(function () { h2.diag(null); h2.diag({ cls: {} }, 7); h2.sourceResult(null, null); h2.catalogCounts({ items: [null] }); h2.guideResult(null, null); h2.cacheUsage('x'); });
});

test('sanitize removes URLs, hosts, logins and Xtream paths', function () {
  var samples = [
    'http://user:secret@prov.example.com:8080/live/user/secret/1.ts',
    'see https://cdn.tv/x.m3u8?username=bob&password=hunter2&token=abc',
    'prov.example.com:8080 failed', '10.0.0.7:25461 refused', 'localhost:8099/fx/movie/u/p/1.mp4', 'mail me at a@b.co', '/movie/u/p/12.mkv'
  ];
  samples.forEach(function (x) {
    var y = H.sanitize(x);
    ['secret', 'hunter2', 'bob', 'abc', 'prov.example', 'cdn.tv', '10.0.0.7', '8099', '25461', 'a@b.co', '/u/p/'].forEach(function (needle) {
      assert.strictEqual(y.indexOf(needle), -1, JSON.stringify(x) + ' -> ' + y + ' still has ' + needle);
    });
  });
  assert.strictEqual(H.sanitize('network'), 'network');
  assert.strictEqual(H.sanitize('1.0.0'), '1.0.0'); // versions are not hosts
  assert.strictEqual(H.sanitize('x'.repeat(500)).length, 80);
  assert.strictEqual(H.sanitize('a\u0000b\nc'), 'a b c');
});

test('report from sources with credentials contains none of them', function () {
  var now = clock(), h = new H.Health(store(), { now: now, writeDelayMs: 0 });
  var sources = [
    { id: 'sa1', type: 'xtream', name: 'My Provider prov.example.com', server: 'http://prov.example.com:8080', user: 'alice99', pass: 'Pa55word!', liveFormat: 'ts', epgUrl: 'http://epg.example.org/guide.xml.gz' },
    { id: 'sb2', type: 'm3u', name: 'Family list', url: 'https://lists.example.net/get.php?username=bob77&password=zz9&type=m3u', epgUrl: '' }
  ];
  h.sourceAttempt(sources[0]); h.sourceResult(sources[0], { ok: false, error: 'auth_failed' });
  h.sourceResult(sources[1], { ok: true, count: 50 });
  // Even if a caller passed a raw, URL-bearing error string, it is reduced to a code.
  h.sourceResult(sources[1], { ok: false, error: 'http://lists.example.net/get.php?username=bob77&password=zz9', fromCache: true });
  for (var i = 0; i < 4; i++) h.diag({ cls: 'unsupported', action: 'fail', format: 'ts', live: true, kind: 'live', itemId: 'sa1:l:123', raw: { url: sources[0].server } }, sources[0]);
  h.guideResult({ ok: true, urls: 2, gzSkipped: 1 }, { programmes: 900, channels: 30, withEpgId: 40, matched: 12, byName: 3 });
  h.started(1200, 'live');
  h.cacheUsage({ usage: 5e6, quota: 1e8, localBytes: 12000, method: 'estimate' });
  var ctx = { version: '1.0.0', platform: { name: 'webos', engine: '79' }, caps: { types: { hls: 'probably' }, mse: true, avplay: false },
    sources: sources, epgUrls: 2, guideAt: now(), now: now() };
  var rep = h.report(ctx, {});
  var txt = JSON.stringify(rep);
  ['prov.example.com', 'alice99', 'Pa55word', 'lists.example.net', 'bob77', 'zz9', 'epg.example.org', 'My Provider', 'Family list', 'http', '/u/p/', 'sa1:l:123', 'password', 'username']
    .forEach(function (needle) { assert.strictEqual(txt.indexOf(needle), -1, 'report contains ' + needle + ': ' + txt); });
  assert.strictEqual(rep.sources.length, 2);
  assert.deepStrictEqual(rep.sources.map(function (s) { return [s.n, s.type, s.status]; }), [[1, 'xtream', 'failing'], [2, 'm3u', 'cached']]);
  assert.strictEqual(rep.sources[0].lastError, 'auth_failed');
  assert.strictEqual(rep.sources[0].liveFormat, 'ts');
  assert.strictEqual(rep.playback.failures.unsupported, 4);
  assert.strictEqual(rep.guide.compressedSkipped, 1);
  assert.strictEqual(rep.viewing, undefined, 'viewing counts are off by default');
  assert.strictEqual(rep.days[0].plays, undefined);
  assert.ok(rep.problems.indexOf('srcAuth') >= 0 && rep.problems.indexOf('liveFormat') >= 0 && rep.problems.indexOf('guideGz') >= 0 && rep.problems.indexOf('guideMatch') >= 0);
  var withViewing = h.report(ctx, { viewing: true });
  assert.deepStrictEqual(withViewing.viewing, { plays: { live: 1, movie: 0, episode: 0, catchup: 0 } });
  assert.strictEqual(withViewing.days[0].plays, 1);
  assert.strictEqual(JSON.stringify(withViewing).indexOf('alice99'), -1);
});

test('problems: actionable codes', function () {
  var now = clock(), h = new H.Health(store(), { now: now, writeDelayMs: 0 });
  var xt = { id: 'x1', type: 'xtream', liveFormat: 'ts' }, m = { id: 'm1', type: 'm3u' };
  assert.deepStrictEqual(h.problems({ sources: [xt, m], now: now() }), []);
  h.sourceResult(xt, { ok: false, error: 'account_expired' });
  h.sourceResult(m, { ok: false, error: 'timeout', fromCache: true });
  var p = h.problems({ sources: [xt, m], now: now() });
  assert.deepStrictEqual(p.map(function (x) { return [x.code, x.action, x.source]; }), [['srcAuth', 'sources', 'x1'], ['srcCached', 'refresh', 'm1']]);
  // a later success clears the source problem
  now.add(1000); h.sourceResult(m, { ok: true, count: 3 });
  assert.strictEqual(h.problems({ sources: [m], now: now() }).length, 0);
  // guide: none loaded, then loaded, then older than 24 h
  assert.strictEqual(h.problems({ sources: [], epgUrls: 1, now: now() })[0].code, 'guideMissing');
  h.guideResult({ ok: true, urls: 1 }, { programmes: 10, withEpgId: 2, matched: 2 });
  assert.strictEqual(h.problems({ sources: [], epgUrls: 1, now: now() }).length, 0);
  now.add(25 * 3600000);
  var old = h.problems({ sources: [], epgUrls: 1, now: now() });
  assert.strictEqual(old[0].code, 'guideOld'); assert.strictEqual(old[0].action, 'refreshGuide'); assert.strictEqual(old[0].params.h, 25);
  // Xtream live failing as unsupported in its current format -> suggest the other one
  for (var i = 0; i < 3; i++) h.diag({ cls: 'unsupported', action: 'fail', format: 'ts', live: true, kind: 'live' }, xt);
  var lf = h.problems({ sources: [xt], now: now() }).filter(function (x) { return x.code === 'liveFormat'; })[0];
  assert.deepStrictEqual(lf.params, { f: 'HLS', c: 'MPEG-TS', n: 3 });
  // after switching to HLS the TS failures no longer count
  assert.strictEqual(h.problems({ sources: [{ id: 'x1', type: 'xtream', liveFormat: 'm3u8' }], now: now() }).filter(function (x) { return x.code === 'liveFormat'; }).length, 0);
  // M3U sources never get the Xtream format hint
  for (i = 0; i < 5; i++) h.diag({ cls: 'unsupported', action: 'fail', format: 'ts', live: true, kind: 'live' }, m);
  assert.strictEqual(h.problems({ sources: [m], now: now() }).filter(function (x) { return x.code === 'liveFormat'; }).length, 0);
  for (i = 0; i < 5; i++) h.diag({ cls: 'timeout', action: 'fail' }, null);
  assert.ok(h.problems({ now: now() }).some(function (x) { return x.code === 'playNetwork'; }));
  h.cacheUsage({ usage: 95, quota: 100 });
  assert.ok(h.problems({ now: now() }).some(function (x) { return x.code === 'storageFull' && x.params.p === 95; }));
  h.clear();
  assert.deepStrictEqual(h.problems({ sources: [xt, m], now: now() }), []);
});

test('guideStats: match ratio counts channels with an epg id that found guide data', function () {
  var items = [];
  for (var i = 1; i <= 10; i++) items.push({ id: 's:l:' + i, sourceId: 's', kind: 'live', title: 'Ch ' + i, group: 'G', epgId: i <= 8 ? 'e' + i : '' });
  var cat = new CAT.Catalog(items);
  var progs = {}; for (i = 1; i <= 4; i++) progs['e' + i] = [{ start: 1, stop: 2, title: 'x' }];
  progs.n9 = [{ start: 1, stop: 2, title: 'y' }];
  var g = new XMLTV.Guide({ channels: { n9: { name: 'Ch 9' } }, programmes: progs });
  assert.deepStrictEqual(H.guideStats(g, cat), { programmes: 5, channels: 5, withEpgId: 8, matched: 4, byName: 1 });
  assert.deepStrictEqual(H.guideStats(null, null), { programmes: 0, channels: 0, withEpgId: 0, matched: 0, byName: 0 });
});

test('storage size helpers', function () {
  var ls = S.memoryLs(); ls.setItem('itv.a', 'xxxx'); ls.setItem('other', 'yyyyyyyy');
  assert.strictEqual(H.localBytes(ls), (5 + 4) * 2);
  var list = []; for (var i = 0; i < 5000; i++) list.push({ id: 'a' + i, title: 'Title ' + i, _n: 'title ' + i, topics: ['x'] });
  var exact = JSON.stringify(list.map(function (x) { return { id: x.id, title: x.title }; })).length;
  var approx = H.approxBytes(list, 200);
  assert.ok(Math.abs(approx - exact) / exact < 0.1, 'approx ' + approx + ' vs ' + exact);
  assert.strictEqual(H.approxBytes([], 10), 0);
  return new Promise(function (resolve) {
    H.estimate(null, function (r) {
      assert.strictEqual(r, null);
      H.estimate({ storage: { estimate: function () { return Promise.resolve({ usage: 10, quota: 100 }); } } }, function (r2) {
        assert.deepStrictEqual(r2, { usage: 10, quota: 100 });
        console.log('health tests passed');
        resolve();
      });
    });
  });
});

// Review fixes (F2): each play's clock starts at its own engine 'load'; previews are not plays.
test('StartTracker: zapping while loading / retrying / offline never chains start times', function () {
  var now = clock(), tr = new H.StartTracker(now);
  tr.load('live', {}); now.add(6000);
  assert.strictEqual(tr.state('retrying'), null);
  tr.load('live', {}); now.add(1000); // zap to B while A is still retrying
  var r = tr.state('playing');
  assert.deepStrictEqual(r, { ms: 1000, kind: 'live', play: true });
  // Same-state transitions emit nothing from the engine: a load is enough to restart the clock.
  tr.load('live', {}); now.add(4000); tr.load('movie', {}); now.add(500);
  assert.deepStrictEqual(tr.state('playing'), { ms: 500, kind: 'movie', play: true });
  assert.strictEqual(tr.state('playing'), null, 'one sample per load');
  // Retries of the same play are part of its start time.
  tr.load('live', {}); now.add(2000); tr.state('retrying'); tr.state('loading'); now.add(1000);
  assert.strictEqual(tr.state('playing').ms, 3000);
  // A stop before the picture gives no sample.
  tr.load('live', {}); now.add(100); tr.state('idle'); now.add(100);
  assert.strictEqual(tr.state('playing'), null);
});

test('StartTracker: previews give latency but no play; promotion counts once; switching does not recount', function () {
  var now = clock(), tr = new H.StartTracker(now);
  tr.load('live', { preview: true }); now.add(800);
  assert.deepStrictEqual(tr.state('playing'), { ms: 800, kind: 'live', play: false });
  assert.deepStrictEqual(tr.load('live', { promoted: true }), { ms: 0, kind: 'live', play: true });
  assert.strictEqual(tr.load('live', { promoted: true }), null, 'not counted twice');
  // Promoted while the preview is still loading: the play is counted at the picture.
  tr.load('live', { preview: true }); now.add(100);
  assert.strictEqual(tr.load('live', { promoted: true }), null);
  now.add(200);
  assert.deepStrictEqual(tr.state('playing'), { ms: 300, kind: 'live', play: true });
  // Switching source: a new latency sample, the same play.
  tr.load('live', { again: true }); now.add(700);
  assert.deepStrictEqual(tr.state('playing'), { ms: 700, kind: 'live', play: false });
});

test('started(ms, kind, false) records latency without a play; close() stops all writes (Settings > Reset)', function () {
  var st = store(), now = clock(), h = new H.Health(st, { now: now, writeDelayMs: 0 });
  h.started(1200, 'live', false);
  var s = h.summary();
  assert.strictEqual(s.play.latencyN, 1);
  assert.strictEqual(s.play.plays.live, 0);
  h.started(0, 'live');
  assert.strictEqual(h.summary().play.plays.live, 1);
  assert.strictEqual(h.summary().play.latencyN, 1, 'ms 0 is no sample');
  // Reset: storage is wiped after close(); nothing comes back from flushes or batched writes.
  var st2 = store(), h2 = new H.Health(st2, { now: now, writeDelayMs: 20 });
  h2.buffering();
  h2.close();
  st2.clearAll();
  h2.buffering(); h2.flush(); h2.started(500, 'movie');
  return new Promise(function (r) { setTimeout(r, 60); }).then(function () {
    assert.strictEqual(st2.get(H.KEY, null), null);
  });
});

// Final review (TV-5): the counts are worked out in slices; a guide result without them keeps the last counts.
test('guide statistics in slices, recorded after the guide result', function () {
  var items = [];
  for (var i = 1; i <= 10; i++) items.push({ id: 's:l:' + i, sourceId: 's', kind: 'live', title: 'Ch ' + i, group: 'G', epgId: i <= 8 ? 'e' + i : '' });
  var cat = new CAT.Catalog(items);
  var progs = {}; for (i = 1; i <= 4; i++) progs['e' + i] = [{ start: 1, stop: 2, title: 'x' }];
  progs.n9 = [{ start: 1, stop: 2, title: 'y' }];
  var g = new XMLTV.Guide({ channels: { n9: { name: 'Ch 9' } }, programmes: progs });
  var j = new H.GuideStatsJob(g, cat), steps = 0;
  while (!j.step(3)) steps++;
  assert.strictEqual(steps, 3);
  assert.deepStrictEqual(j.result(), H.guideStats(g, cat));
  var h = new H.Health(store(), { now: clock(), writeDelayMs: 0 });
  h.guideResult({ ok: true, urls: 1 }, { programmes: 7, channels: 2, withEpgId: 3, matched: 1, byName: 0 });
  h.guideResult({ ok: true, urls: 1 }, null);
  assert.strictEqual(h.summary().guide.programmes, 7); // not counted yet: the last counts stay
  h.guideStatsDone(j.result());
  var s = h.summary().guide;
  assert.deepStrictEqual([s.programmes, s.channels, s.withEpgId, s.matched, s.byName], [5, 5, 8, 4, 1]);
});
