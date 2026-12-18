// Real-TV fix R1: live Xtream formats on webOS (the .ts "unsupported" bug), the VOD stall timeout, the buffering percentage.
// The screen-level tests (indicator, error text) live in test/playback-h2.test.js on its harness; this file has the pure pieces
// and the real engine on a fake clock. Nothing here reads the wall clock, waits, opens a connection or touches a TV
// (device gates: docs/TEST-MATRIX.md TV-PB-2).
var assert = require('assert'), test = require('node:test'), fs = require('fs'), path = require('path'), vm = require('vm');
var ROOT = path.join(__dirname, '..') + path.sep;
var LF = require('../js/core/livefmt.js'), XT = require('../js/core/xtream.js'), SRC = require('../js/core/sources.js'), PC = require('../js/core/playctl.js'),
  PE = require('../js/core/playerr.js'), H = require('../js/core/health.js'), S = require('../js/storage.js'), L = require('../js/core/library.js'),
  T = require('../js/core/transfer.js'), I = require('../js/ui/i18n.js'), EN = require('../js/player/engine.js');
function J(v) { return JSON.parse(JSON.stringify(v)); } // objects made inside the engine's vm context have another prototype
function read(p) { return fs.readFileSync(ROOT + p, 'utf8'); }

/* ---------- fixtures ---------- */
function xsrc(fmt, extra) { return Object.assign({ id: 'sA', type: 'xtream', server: 'http://prov.example:8080/', user: 'demo user', pass: 'p&ss', liveFormat: fmt }, extra || {}); }
var WEBOS = { webos: true }, TIZEN = { webos: false };
function live(src, id) { return XT.streamUrl(src, 'live', id || 101); }

/* ---------- the address policy ---------- */
test('streamUrl: the live address follows liveFormat; Auto and TS build MPEG-TS, HLS builds m3u8; films and episodes keep the provider container', function () {
  assert.strictEqual(live(xsrc('m3u8')), 'http://prov.example:8080/live/demo%20user/p%26ss/101.m3u8');
  assert.strictEqual(live(xsrc('ts')), 'http://prov.example:8080/live/demo%20user/p%26ss/101.ts');
  assert.strictEqual(live(xsrc('')), 'http://prov.example:8080/live/demo%20user/p%26ss/101.ts', 'Auto: the catalog keeps the MPEG-TS address, the play decides');
  assert.strictEqual(live(xsrc(undefined)), 'http://prov.example:8080/live/demo%20user/p%26ss/101.ts');
  assert.strictEqual(live(xsrc('auto')), 'http://prov.example:8080/live/demo%20user/p%26ss/101.ts');
  var s = xsrc('');
  assert.strictEqual(XT.streamUrl(s, 'movie', 5, 'mkv'), 'http://prov.example:8080/movie/demo%20user/p%26ss/5.mkv');
  assert.strictEqual(XT.streamUrl(s, 'episode', 6, 'MKV'), 'http://prov.example:8080/series/demo%20user/p%26ss/6.mkv');
  assert.strictEqual(XT.streamUrl(s, 'episode', 6, '.m3u8'), 'http://prov.example:8080/series/demo%20user/p%26ss/6.m3u8', 'HLS only when the provider says so');
  assert.strictEqual(XT.streamUrl(s, 'episode', 6, undefined), 'http://prov.example:8080/series/demo%20user/p%26ss/6.mp4', 'nothing guessed');
  assert.strictEqual(XT.streamUrl(s, 'episode', 6, 'exe'), 'http://prov.example:8080/series/demo%20user/p%26ss/6.mp4');
  assert.strictEqual(XT.streamUrl(s, 'movie', 7, ''), 'http://prov.example:8080/movie/demo%20user/p%26ss/7.mp4');
});

test('episodes: the provider container_extension is used as given (mkv stays mkv, m3u8 only when supplied); no HLS preference is guessed', function () {
  var src = xsrc('');
  var info = XT.normalizeSeriesInfo(src, 44, { seasons: [{ season_number: 1 }], info: {},
    episodes: { '1': [{ id: '11', episode_num: 1, title: 'A', container_extension: 'mkv' }, { id: '12', episode_num: 2, title: 'B', container_extension: 'm3u8' },
      { id: '13', episode_num: 3, title: 'C' }, { id: '14', episode_num: 4, title: 'D', container_extension: 'MP4' }] } });
  var eps = info.seasons[0].episodes;
  assert.deepStrictEqual(eps.map(function (e) { return e.url.slice(e.url.lastIndexOf('.')); }), ['.mkv', '.m3u8', '.mp4', '.mp4']);
  assert.deepStrictEqual(eps.map(function (e) { return e.ext; }), ['mkv', 'm3u8', 'mp4', 'mp4']);
  // films: same rule
  var vod = XT.normalizeVod(src, { stream_id: 9, name: 'F', container_extension: 'mkv' }, {});
  assert.ok(/\/movie\/.*\/9\.mkv$/.test(vod.url));
  // the engine and the live policy never touch these addresses
  eps.forEach(function (e) { assert.strictEqual(LF.resolve(e.url, [src], WEBOS), e.url); assert.strictEqual(LF.alternate(e.url, [src], WEBOS), ''); });
  assert.strictEqual(EN.formatOf(eps[0].url), 'mkv'); assert.strictEqual(EN.formatOf(eps[1].url), 'hls');
});

test('formatOf: .ts and .m3u8 live addresses (the evidence the Health screen shows)', function () {
  assert.strictEqual(EN.formatOf(live(xsrc('ts'))), 'ts'); assert.strictEqual(EN.formatOf(live(xsrc('m3u8'))), 'hls');
  assert.strictEqual(EN.formatOf('http://h/live/u/p/12'), 'ts'); assert.strictEqual(EN.formatOf('http://h/live/u/p/12.m3u8?token=1'), 'hls');
});

test('sources.validate: Auto is stored as empty; the viewer\'s ts and m3u8 stay; old saves keep their ts', function () {
  function fmt(v) { return SRC.validate({ type: 'xtream', server: 'prov.example:8080', user: 'u', pass: 'p', liveFormat: v }).source.liveFormat; }
  assert.strictEqual(fmt(undefined), ''); assert.strictEqual(fmt(''), ''); assert.strictEqual(fmt('auto'), ''); assert.strictEqual(fmt(null), ''); assert.strictEqual(fmt(5), '');
  assert.strictEqual(fmt('ts'), 'ts'); assert.strictEqual(fmt('m3u8'), 'm3u8');
  assert.strictEqual(SRC.validate({ type: 'xtream', server: 'prov.example', user: 'u', pass: 'p' }).source.liveFormat, '');
  assert.strictEqual(SRC.validate({ type: 'm3u', url: 'https://x/y.m3u' }).source.liveFormat, undefined);
});

test('effective format: webOS Auto asks for HLS, Tizen and the browser keep MPEG-TS, an explicit choice wins, the device flag only overrides ts', function () {
  assert.strictEqual(LF.effective(xsrc(''), WEBOS), 'm3u8');
  assert.strictEqual(LF.effective(xsrc(undefined), WEBOS), 'm3u8');
  assert.strictEqual(LF.effective(xsrc(''), TIZEN), 'ts');
  assert.strictEqual(LF.effective(xsrc(''), {}), 'ts'); assert.strictEqual(LF.effective(xsrc(''), null), 'ts');
  assert.strictEqual(LF.effective(xsrc('m3u8'), TIZEN), 'm3u8'); assert.strictEqual(LF.effective(xsrc('m3u8'), WEBOS), 'm3u8');
  assert.strictEqual(LF.effective(xsrc('ts'), WEBOS), 'ts', 'an existing ts is kept: the first play still asks for MPEG-TS');
  assert.strictEqual(LF.effective(xsrc('ts'), TIZEN), 'ts');
  var flagged = { webos: true, hls: function () { return true; } };
  assert.strictEqual(LF.effective(xsrc('ts'), flagged), 'm3u8', 'this TV was refused ts for the source before');
  assert.strictEqual(LF.effective(xsrc('ts'), { webos: false, hls: function () { return true; } }), 'm3u8');
  assert.strictEqual(LF.effective(xsrc('m3u8'), { hls: function () { return false; } }), 'm3u8');
  assert.strictEqual(LF.effective(xsrc(''), { hls: function () { throw new Error('x'); } }), 'ts', 'a failing flag reader reads as no flag');
});

test('resolve: only a live Xtream address of a configured source is rewritten, by credentials prefix; everything else is returned unchanged', function () {
  var a = xsrc('', { id: 'sA' }), b = xsrc('m3u8', { id: 'sB', server: 'http://other.example', user: 'bob', pass: 'x' }), srcs = [a, b];
  var ua = live(a), ub = live(b, 7);
  assert.strictEqual(LF.resolve(ua, srcs, WEBOS), ua.replace(/\.ts$/, '.m3u8'), 'webOS Auto');
  assert.strictEqual(LF.resolve(ua, srcs, TIZEN), ua, 'Tizen unchanged');
  assert.strictEqual(LF.resolve(ub, srcs, TIZEN), ub, 'the other source asked for HLS and keeps it, judged by its own setting');
  assert.strictEqual(LF.resolve(live(b, 7).replace(/\.m3u8$/, '.ts'), srcs, TIZEN), ub, 'a stale .ts address of an HLS source is made HLS');
  assert.strictEqual(LF.resolve(ua.replace(/\.ts$/, '.m3u8'), srcs, TIZEN), ua, 'a stale .m3u8 of an Auto source on Tizen is made MPEG-TS');
  // not rewritten: other hosts, a user or password that differs, films, episodes, catch-up, a query, other extensions, junk
  var keep = ['http://nope.example/live/demo%20user/p%26ss/101.ts', 'http://prov.example:8080/live/demo%20user/wrong/101.ts', 'http://prov.example:8080/live/101.ts',
    XT.streamUrl(a, 'movie', 5, 'mkv'), XT.streamUrl(a, 'episode', 6, 'ts'), 'http://prov.example:8080/timeshift/demo%20user/p%26ss/60/2026-06-01:10-00/101.ts',
    ua + '?x=1', 'http://prov.example:8080/live/demo%20user/p%26ss/101.mkv', '', null, undefined, 5, {}];
  keep.forEach(function (u) { assert.strictEqual(LF.resolve(u, srcs, WEBOS), u, String(u)); });
  assert.strictEqual(LF.resolve(ua, [], WEBOS), ua); assert.strictEqual(LF.resolve(ua, null, WEBOS), ua);
  assert.strictEqual(LF.resolve(ua, [{ type: 'm3u', url: 'http://prov.example:8080/x.m3u' }], WEBOS), ua, 'an M3U source is never rewritten');
  // two accounts on one host are told apart by the user and password
  var c = xsrc('m3u8', { id: 'sC', user: 'demo', pass: 'p' });
  assert.strictEqual(LF.sourceFor(live(a), [c, a]).id, 'sA'); assert.strictEqual(LF.sourceFor(live(c), [a, c]).id, 'sC');
  assert.strictEqual(LF.sourceOfUrl(XT.streamUrl(a, 'movie', 1, 'mp4'), srcs), null, 'films are not live addresses');
});

test('alternate: the HLS twin of a refused .ts, on webOS only, never the other way, never for anything else', function () {
  var a = xsrc('ts'), u = live(a);
  assert.strictEqual(LF.alternate(u, [a], WEBOS), u.replace(/\.ts$/, '.m3u8'));
  assert.strictEqual(LF.alternate(u, [a], TIZEN), '', 'Tizen plays MPEG-TS: no fallback there');
  assert.strictEqual(LF.alternate(u, [a], {}), ''); assert.strictEqual(LF.alternate(u, [a], null), '');
  assert.strictEqual(LF.alternate(u.replace(/\.ts$/, '.m3u8'), [a], WEBOS), '', 'HLS has no further twin: no ping-pong');
  assert.strictEqual(LF.alternate('http://nope.example/live/u/p/1.ts', [a], WEBOS), '');
  assert.strictEqual(LF.alternate(u, [], WEBOS), '');
  assert.strictEqual(LF.alternate(XT.streamUrl(a, 'movie', 1, 'ts'), [a], WEBOS), '');
});

/* ---------- the device flag ---------- */
test('device flag: per source fingerprint, bounded, junk reads as empty, holds no host, user or password', function () {
  var st = S.makeStore(S.memoryLs()), d = new LF.Device(st), a = xsrc('ts'), fp = SRC.fingerprint(a);
  assert.strictEqual(d.needs(fp), false);
  assert.strictEqual(d.mark(fp, 1000), true); assert.strictEqual(d.mark(fp, 2000), false, 'already known');
  assert.strictEqual(d.needs(fp), true); assert.strictEqual(new LF.Device(st).needs(fp), true, 'persisted');
  var raw = JSON.stringify(st.get(LF.STORE_KEY, null));
  ['prov.example', 'demo', 'p&ss', 'http', '8080'].forEach(function (w) { assert.strictEqual(raw.indexOf(w), -1, w); });
  assert.deepStrictEqual(Object.keys(st.get(LF.STORE_KEY, {})), [fp]);
  assert.strictEqual(d.clear(fp), true); assert.strictEqual(d.clear(fp), false); assert.strictEqual(d.needs(fp), false);
  assert.strictEqual(st.get(LF.STORE_KEY, null), null, 'the key is removed with its last entry');
  for (var i = 0; i < 30; i++) d.mark(('0000000' + i.toString(16)).slice(-8), 100 + i);
  assert.strictEqual(d.size(), LF.DEVICE_MAX); assert.strictEqual(d.needs('00000000'), false, 'the oldest left first'); assert.strictEqual(d.needs('0000001d'), true);
  [null, 5, 'x', [], { a: 1 }, { '../x': 1 }, { abc: 'no' }, { abc: NaN }, { abc: -1 }, { __proto__: { abc: 1 } }].forEach(function (v) {
    var s2 = S.makeStore(S.memoryLs()); s2.set(LF.STORE_KEY, v);
    var d2 = new LF.Device(s2); assert.ok(d2.size() <= 1, JSON.stringify(v));
  });
  assert.strictEqual(d.mark('not hex!', 1), false); assert.strictEqual(d.mark(5, 1), false); assert.strictEqual(d.needs(undefined), false);
  assert.strictEqual(new LF.Device(null).mark('abcd1234', 1), true, 'no store: kept for this run only');
});

test('device flag: not in a settings backup, a transfer code, the profile keys or the library; a profile change or removal leaves it alone', function () {
  var st = S.makeStore(S.memoryLs()), d = new LF.Device(st), fp = SRC.fingerprint(xsrc('ts'));
  d.mark(fp, 5);
  var lib = new L.Library(st, 'p');
  lib.data.prefs.liveFormat = 'ts';
  assert.strictEqual(lib.exportPrefs().indexOf(fp), -1); assert.strictEqual(lib.exportPrefs().indexOf('devfmt'), -1);
  var code = JSON.stringify(T.build(lib, { fav: true, list: true, coll: true, groups: true, prog: true, chnum: true, prefs: true, hist: true }, Date.UTC(2026, 5, 1)));
  assert.strictEqual(code.indexOf(fp), -1); assert.strictEqual(code.indexOf('devfmt'), -1);
  var libSrc = read('js/core/library.js') + read('js/core/transfer.js') + read('js/core/companion.js');
  assert.ok(libSrc.indexOf('devfmt') < 0 && libSrc.indexOf('livefmt') < 0, 'the profile, transfer and companion code never name the device flag');
  var p = L.profiles.put(st, { id: 'kid', name: 'K', kids: true }); L.profiles.remove(st, p.id);
  assert.strictEqual(new LF.Device(st).needs(fp), true, 'removing a profile does not touch a per-TV fact');
  // wired once, in the app, from the store (not the library)
  var app = read('js/app.js');
  assert.ok(/new LF\.Device\(app\.store\)/.test(app) && /urlFor: function \(url\) \{ return LF\.resolve\(url, app\.sources, liveFmtCtx\)/.test(app) && /altFormat: function \(url\) \{ return LF\.alternate\(url, app\.sources, liveFmtCtx\)/.test(app));
  assert.ok(/webos: P\.name === 'webos'/.test(app), 'only webOS is asked for HLS and may fall back');
});

/* ---------- the engine on a fake clock ---------- */
function Sched() {
  var s = this;
  s.t = Date.UTC(2026, 5, 1, 12, 0, 0); s.timers = []; s.seq = 0;
  s.setTimeout = function (fn, ms) { var id = ++s.seq; s.timers.push({ id: id, at: s.t + (+ms || 0), fn: fn }); return id; };
  s.clearTimeout = function (id) { s.timers = s.timers.filter(function (x) { return x.id !== id; }); };
  s.Date = { now: function () { return s.t; } };
  s.advance = function (ms) {
    var end = s.t + ms;
    for (;;) {
      var due = s.timers.filter(function (x) { return x.at <= end; }).sort(function (a, b) { return a.at - b.at || a.id - b.id; })[0];
      if (!due) break;
      s.t = due.at; s.timers = s.timers.filter(function (x) { return x !== due; }); due.fn();
    }
    s.t = end;
  };
}
// Like the real adapters, load() closes the previous source: `open` > 1 would mean two connections at once.
function Adapter(dur) {
  this.mediaDur = dur == null ? 0 : dur; this.dur = 0; this.pos = 0; this.isPaused = false; this.loads = []; this.stops = 0; this.open = 0; this.overlap = false; this.onEvent = function () {};
}
Adapter.prototype.load = function (url, start, session) { this.open++; if (this.open > 1) this.overlap = true; this.loads.push({ url: url, start: start }); this.session = session; this.pos = start || 0; this.dur = 0; this.isPaused = false; };
Adapter.prototype.play = function () { this.isPaused = false; };
Adapter.prototype.pause = function () { this.isPaused = true; };
Adapter.prototype.seek = function (s) { this.pos = s; };
Adapter.prototype.stop = function () { this.stops++; this.open = 0; this.dur = 0; };
Adapter.prototype.position = function () { return this.pos; };
Adapter.prototype.duration = function () { return this.dur; };
Adapter.prototype.paused = function () { return this.isPaused; };
['audioTracks', 'textTracks'].forEach(function (n) { Adapter.prototype[n] = function () { return []; }; });
['selectAudio', 'selectText', 'setAspect', 'setRect'].forEach(function (n) { Adapter.prototype[n] = function () {}; });
Adapter.prototype.emit = function (type, data) { this.onEvent(type, data, this.session); };
Adapter.prototype.up = function () { this.dur = this.mediaDur; this.emit('ready'); this.emit('playing'); };
function rig(opts) {
  opts = opts || {};
  var sched = new Sched(), sb = { module: { exports: {} }, console: console, setTimeout: sched.setTimeout, clearTimeout: sched.clearTimeout, Date: sched.Date };
  sb.require = function (p) { return require(path.join(ROOT, 'js', 'player', p)); };
  vm.createContext(sb); vm.runInContext(read('js/player/engine.js'), sb);
  var P = sb.module.exports, a = new Adapter(opts.dur == null ? 1200 : opts.dur);
  var e = new P.Engine(a, Object.assign({ backoffBaseMs: 10, backoffCapMs: 10 }, opts.engine || {}));
  var log = { formats: [], diags: [], states: [], errors: [], progress: [] };
  e.on('format', function (d) { log.formats.push(d); }); e.on('diag', function (d) { log.diags.push(d); });
  e.on('state', function (s) { log.states.push(s); }); e.on('error', function (c) { log.errors.push(c); }); e.on('progress', function (p, d) { log.progress.push([p, d]); });
  return { sched: sched, P: P, a: a, e: e, log: log, advance: sched.advance };
}
// An engine with the app's live format policy (the same two functions app.js passes), for a source list and a platform.
function policyRig(srcs, ctx, extra) {
  var r = rig({ engine: Object.assign({ urlFor: function (u) { return LF.resolve(u, srcs, ctx); }, altFormat: function (u) { return LF.alternate(u, srcs, ctx); } }, extra || {}) });
  r.urls = function () { return r.a.loads.map(function (l) { return l.url.slice(l.url.lastIndexOf('/') + 1); }); };
  return r;
}
function chan(src, id) { return { id: 'sA:l:' + (id || 101), kind: 'live', title: 'C', url: live(src, id || 101), alts: [] }; }
var UNSUP4 = { cls: 'unsupported', detail: { mediaError: 4, readyState: 0, networkState: 3 } };

test('webOS Auto: the first load is the HLS address, no fallback, one connection', function () {
  var a = xsrc(''), r = policyRig([a], WEBOS);
  r.e.play(chan(a)); assert.deepStrictEqual(r.urls(), ['101.m3u8']);
  r.a.up(); assert.strictEqual(r.e.state, 'playing'); assert.strictEqual(r.e.format(), 'hls');
  assert.deepStrictEqual(J(r.log.formats), []); assert.strictEqual(r.a.overlap, false);
  r.e.stop();
});

test('webOS explicit ts refused as unsupported: ONE sequential fallback to the HLS twin of the same channel, inside the same budget', function () {
  var a = xsrc('ts'), r = policyRig([a], WEBOS), e = r.e;
  e.play(chan(a)); assert.deepStrictEqual(r.urls(), ['101.ts']);
  r.a.emit('error', UNSUP4);
  assert.deepStrictEqual(r.urls(), ['101.ts', '101.m3u8'], 'the twin is the next load, without a first retry of the refused address');
  assert.strictEqual(e.totalAttempts, 2, 'it is paid from the play\'s budget');
  assert.deepStrictEqual(J(r.log.formats), [{ action: 'fallback', from: 'ts', to: 'hls' }]);
  var d = r.log.diags[0];
  assert.strictEqual(d.action, 'format-fallback'); assert.strictEqual(d.cls, 'unsupported'); assert.strictEqual(d.format, 'ts'); assert.strictEqual(d.live, true);
  assert.strictEqual(e.attempt, 0); assert.strictEqual(r.a.overlap, false, 'the refused connection was closed before the twin opened');
  r.a.up();
  assert.strictEqual(e.state, 'playing'); assert.strictEqual(e.format(), 'hls');
  assert.deepStrictEqual(J(r.log.formats[1]), { action: 'ok', from: 'ts', to: 'hls' });
  r.a.emit('playing'); assert.strictEqual(r.log.formats.length, 2, 'announced once');
  // nothing the engine says carries an address, a login or a password
  var all = JSON.stringify([r.log.formats, r.log.diags, e.lastDiag, e.streamInfo(), e.sourceInfo()]);
  ['prov.example', 'demo', 'p%26ss', 'p&ss', 'http'].forEach(function (w) { assert.strictEqual(all.indexOf(w), -1, w); });
  e.stop();
});

test('the fallback never loops: when the twin fails too the play ends, the format never flips back, and the budget is the play\'s own', function () {
  var a = xsrc('ts'), r = policyRig([a], WEBOS), e = r.e;
  e.play(chan(a));
  r.a.emit('error', UNSUP4);                 // ts refused -> twin
  r.a.emit('error', UNSUP4); r.advance(50);  // twin refused: the usual live retry of that address (a refused first connection)
  r.a.emit('error', UNSUP4); r.advance(50);
  assert.strictEqual(e.state, 'error'); assert.deepStrictEqual(r.log.errors, ['unsupported']);
  assert.deepStrictEqual(r.urls(), ['101.ts', '101.m3u8', '101.m3u8'], 'one ts, then only the twin');
  assert.strictEqual(r.log.diags.filter(function (d) { return d.action === 'format-fallback'; }).length, 1);
  assert.strictEqual(e.lastDiag.fmtFallback, true);
  assert.strictEqual(r.a.overlap, false); assert.ok(e.totalAttempts <= 10);
  // the error box says both formats were tried and does not suggest one of them
  var c = PE.classify('unsupported', e.lastDiag, { online: true, live: true, sources: 1, liveFormat: 'm3u8' });
  assert.deepStrictEqual(J(c.hint), { key: 'err.triedBoth', args: null });
  // a viewer's Try Again starts the policy over (their own action, a fresh budget): ts is asked for again, one fallback again
  e.retry(); assert.strictEqual(r.urls().pop(), '101.ts'); assert.strictEqual(e.totalAttempts, 1);
  r.a.emit('error', UNSUP4); assert.strictEqual(r.urls().pop(), '101.m3u8');
  e.stop();
});

test('the fallback only spends what is left: with one attempt left the play stops capped, no twin opens', function () {
  var a = xsrc('ts'), r = policyRig([a], WEBOS, { maxAttemptsPerPlay: 1 }), e = r.e;
  e.play(chan(a)); r.a.emit('error', UNSUP4);
  assert.strictEqual(e.state, 'error'); assert.deepStrictEqual(r.urls(), ['101.ts']); assert.strictEqual(e.lastDiag.capped, true);
  var r2 = policyRig([a], WEBOS, { maxAttemptsPerPlay: 2 });
  r2.e.play(chan(a)); r2.a.emit('error', UNSUP4); r2.a.emit('error', UNSUP4); r2.advance(50);
  assert.strictEqual(r2.e.state, 'error'); assert.deepStrictEqual(r2.urls(), ['101.ts', '101.m3u8']); assert.strictEqual(r2.e.lastDiag.capped, true);
});

test('at most one format fallback per play, also with backup sources: the next source is tried as it is', function () {
  var a = xsrc('ts'), b = xsrc('ts', { id: 'sB', server: 'http://two.example', user: 'bob', pass: 'x' }), r = policyRig([a, b], WEBOS), e = r.e;
  var ch = chan(a); ch.alts = [live(b, 7)];
  e.play(ch);
  r.a.emit('error', UNSUP4);                        // a.ts -> a.m3u8 (the one fallback)
  r.a.emit('error', { cls: 'network' }); r.advance(50);     // the twin fails otherwise: a normal retry, still the twin
  for (var i = 0; i < 6 && e.urlIdx === 0; i++) { r.a.emit('error', { cls: 'network' }); r.advance(100); }
  assert.strictEqual(e.urlIdx, 1, 'moved to the backup source');
  var last = r.urls().pop(); assert.strictEqual(last, '7.ts', 'the backup is opened as configured');
  r.a.emit('error', UNSUP4); // refused as unsupported again, but this play already used its fallback
  assert.ok(!/\.m3u8$/.test(r.urls().pop()) , 'no second fallback');
  assert.strictEqual(r.log.diags.filter(function (d) { return d.action === 'format-fallback'; }).length, 1);
  assert.strictEqual(r.a.overlap, false);
  e.stop();
});

test('Tizen is unchanged: no fallback, MPEG-TS is asked for and retried exactly as before', function () {
  var a = xsrc('ts'), r = policyRig([a], TIZEN), e = r.e;
  e.play(chan(a)); r.a.emit('error', { cls: 'unsupported', detail: { avplayError: 'PLAYER_ERROR_NOT_SUPPORTED_FILE' } }); r.advance(50);
  r.a.emit('error', { cls: 'unsupported', detail: { avplayError: 'PLAYER_ERROR_NOT_SUPPORTED_FILE' } }); r.advance(50);
  assert.strictEqual(e.state, 'error'); assert.deepStrictEqual(r.urls(), ['101.ts', '101.ts'], 'the old rule: a live unsupported gets one more try, then stops');
  assert.deepStrictEqual(J(r.log.formats), []); assert.ok(r.log.diags.every(function (d) { return d.action !== 'format-fallback' && d.fmtFallback === false; }));
  // Auto on Tizen is MPEG-TS from the first load
  var auto = policyRig([xsrc('')], TIZEN); auto.e.play(chan(xsrc(''))); assert.deepStrictEqual(auto.urls(), ['101.ts']); auto.e.stop();
});

test('an explicit HLS choice is unchanged: asked for as HLS, never switched to MPEG-TS, failure ends as before', function () {
  [WEBOS, TIZEN].forEach(function (ctx) {
    var a = xsrc('m3u8'), r = policyRig([a], ctx), e = r.e;
    e.play(chan(a)); r.a.emit('error', UNSUP4); r.advance(50); r.a.emit('error', UNSUP4); r.advance(50);
    assert.strictEqual(e.state, 'error'); assert.deepStrictEqual(r.urls(), ['101.m3u8', '101.m3u8']); assert.deepStrictEqual(J(r.log.formats), []);
  });
});

test('after a fallback succeeded, the device flag makes the next play start as HLS (the app\'s wiring: engine "format" ok -> Device.mark)', function () {
  var st = S.makeStore(S.memoryLs()), dev = new LF.Device(st), a = xsrc('ts'), srcs = [a];
  var ctx = { webos: true, hls: function (s) { return dev.needs(SRC.fingerprint(s)); } };
  var r = policyRig(srcs, ctx), e = r.e;
  e.on('format', function (d) { if (d.action === 'ok') dev.mark(SRC.fingerprint(LF.sourceOfUrl(e.urls[e.urlIdx], srcs)), 1); });
  e.play(chan(a)); assert.deepStrictEqual(r.urls(), ['101.ts']);
  r.a.emit('error', UNSUP4); r.a.up();
  assert.strictEqual(dev.needs(SRC.fingerprint(a)), true);
  e.play(chan(a, 202), { force: true }); // another channel of the same source
  assert.strictEqual(r.urls().pop(), '202.m3u8', 'no failed MPEG-TS attempt this time');
  // a fallback that did not end in a picture remembers nothing
  var st2 = S.makeStore(S.memoryLs()), dev2 = new LF.Device(st2), r2 = policyRig(srcs, { webos: true, hls: function (s) { return dev2.needs(SRC.fingerprint(s)); } });
  r2.e.on('format', function (d) { if (d.action === 'ok') dev2.mark('abcd1234', 1); });
  r2.e.play(chan(a)); r2.a.emit('error', UNSUP4); r2.a.emit('error', { cls: 'network' }); r2.advance(50);
  assert.strictEqual(dev2.size(), 0);
  // the viewer saving the source forgets it (screen-settings.js)
  assert.strictEqual(dev.clear(SRC.fingerprint(a)), true); assert.strictEqual(dev.needs(SRC.fingerprint(a)), false);
  assert.ok(/app\.devFmt\.clear\(ITV\.sources\.fingerprint\(s\)\)/.test(read('js/ui/screen-settings.js')));
  e.stop(); r2.e.stop();
});

test('the policy only touches live plays and never blocks one: films ignore it, a throwing hook is ignored', function () {
  var calls = 0, r = rig({ engine: { urlFor: function (u) { calls++; return u + 'X'; }, altFormat: function () { calls++; return 'http://x/y.m3u8'; } } });
  r.e.play({ id: 'm1', kind: 'movie', url: 'http://h/m1.mkv', alts: [] }); r.a.emit('error', { cls: 'unsupported', detail: { mediaError: 3, readyState: 1 } });
  assert.strictEqual(calls, 0); assert.strictEqual(r.a.loads[0].url, 'http://h/m1.mkv'); r.e.stop();
  var bad = rig({ engine: { urlFor: function () { throw new Error('boom'); }, altFormat: function () { throw new Error('boom'); } } });
  bad.e.play({ id: 'l1', kind: 'live', url: 'http://h/live/u/p/1.ts', alts: [] });
  assert.strictEqual(bad.a.loads[0].url, 'http://h/live/u/p/1.ts');
  bad.a.emit('error', { cls: 'unsupported', detail: { mediaError: 3, readyState: 1 } }); bad.advance(50);
  assert.strictEqual(bad.a.loads.length, 2, 'the usual single retry'); bad.e.stop();
  var weird = rig({ engine: { urlFor: function () { return 5; }, altFormat: function (u) { return u; } } });
  weird.e.play({ id: 'l1', kind: 'live', url: 'http://h/live/u/p/1.ts', alts: [] }); weird.a.emit('error', { cls: 'unsupported' });
  weird.advance(50); assert.strictEqual(weird.a.loads.length, 2, 'a non-string address or a twin equal to the address is no twin'); weird.e.stop();
});

/* ---------- stall timers ---------- */
function stall(r, ms) { r.a.emit('waiting'); r.advance(ms); }
test('stall timeout per kind: live keeps 25 s, a film or episode reconnects after 12 s; one connection, no early reconnect', function () {
  assert.strictEqual(EN.DEFAULTS.stallTimeoutMs, 25000); assert.strictEqual(EN.DEFAULTS.vodStallTimeoutMs, 12000);
  var v = rig({ dur: 7200 });
  v.e.play({ id: 'm1', kind: 'movie', url: 'http://h/m1.mkv', alts: [] }); v.a.up();
  v.a.pos = 600; v.a.emit('time');
  v.a.emit('waiting'); assert.strictEqual(v.e.state, 'buffering');
  v.advance(11999); assert.strictEqual(v.e.state, 'buffering'); assert.strictEqual(v.a.loads.length, 1);
  v.advance(2); assert.strictEqual(v.e.state, 'retrying'); assert.strictEqual(v.log.diags[0].cls, 'timeout'); assert.strictEqual(v.log.diags[0].action, 'retry');
  v.advance(20); assert.strictEqual(v.a.loads.length, 2); assert.strictEqual(v.a.overlap, false);
  var l = rig();
  l.e.play({ id: 'c1', kind: 'live', url: 'http://h/live/u/p/1.m3u8', alts: [] }); l.a.up();
  l.a.emit('waiting'); l.advance(24999); assert.strictEqual(l.e.state, 'buffering'); l.advance(2); assert.strictEqual(l.e.state, 'retrying');
  // playing again before the timeout cancels it
  var v2 = rig({ dur: 7200 }); v2.e.play({ id: 'e1', kind: 'episode', url: 'http://h/e.mkv', alts: [] }); v2.a.up();
  v2.a.emit('waiting'); v2.advance(8000); v2.a.emit('playing'); v2.advance(60000); assert.strictEqual(v2.e.state, 'playing'); assert.strictEqual(v2.a.loads.length, 1);
});

test('stall timeout: buffering after the viewer\'s own seek keeps the longer timeout (a progressive file has to fetch a new range)', function () {
  var v = rig({ dur: 7200 });
  v.e.play({ id: 'm1', kind: 'movie', url: 'http://h/m1.mkv', alts: [] }); v.a.up(); v.a.pos = 100; v.a.emit('time');
  assert.strictEqual(v.e.seekTo(3000), true); v.a.emit('waiting');
  v.advance(24000); assert.strictEqual(v.e.state, 'buffering', 'not cut at 12 s'); assert.strictEqual(v.a.loads.length, 1);
  v.advance(1500); assert.strictEqual(v.a.loads.length, 2, 'reconnected after the longer timeout');
  // a stall long after the seek is a plain stall
  var w = rig({ dur: 7200 });
  w.e.play({ id: 'm1', kind: 'movie', url: 'http://h/m1.mkv', alts: [] }); w.a.up(); w.e.seekTo(3000); w.advance(5000); w.a.emit('waiting');
  w.advance(12100); assert.strictEqual(w.a.loads.length, 2);
});

test('stall timeout options: separate and validated; the old stallTimeoutMs alone still sets both; the new name wins', function () {
  var o = EN.validate(EN.DEFAULTS, {}); assert.strictEqual(o.stallTimeoutMs, 25000); assert.strictEqual(o.vodStallTimeoutMs, 12000);
  o = EN.validate(EN.DEFAULTS, { vodStallTimeoutMs: 8000 }); assert.strictEqual(o.vodStallTimeoutMs, 8000); assert.strictEqual(o.stallTimeoutMs, 25000);
  o = EN.validate(EN.DEFAULTS, { stallTimeoutMs: 40000 }); assert.strictEqual(o.stallTimeoutMs, 40000); assert.strictEqual(o.vodStallTimeoutMs, 40000, 'legacy: one timeout for everything');
  o = EN.validate(EN.DEFAULTS, { stallTimeoutMs: 40000, vodStallTimeoutMs: 9000 }); assert.strictEqual(o.vodStallTimeoutMs, 9000);
  o = EN.validate(EN.DEFAULTS, { stallTimeoutMs: 'abc' }); assert.strictEqual(o.vodStallTimeoutMs, 12000, 'a bad legacy value does not touch the new default'); assert.strictEqual(o.stallTimeoutMs, 25000);
  [NaN, 'x', null, '', -5, 0, 1e12, Infinity].forEach(function (v) {
    var p = EN.validate(EN.DEFAULTS, { vodStallTimeoutMs: v });
    assert.ok(p.vodStallTimeoutMs >= 1 && p.vodStallTimeoutMs <= 300000 && isFinite(p.vodStallTimeoutMs), String(v));
  });
  assert.strictEqual(EN.validate(EN.DEFAULTS, { vodStallTimeoutMs: 1e12 }).vodStallTimeoutMs, 300000);
  assert.strictEqual(EN.validate(EN.DEFAULTS, { vodStallTimeoutMs: -5 }).vodStallTimeoutMs, 1);
  assert.strictEqual(EN.validate(EN.DEFAULTS, { vodStallTimeoutMs: null }).vodStallTimeoutMs, 12000);
  assert.deepStrictEqual(EN.LIMITS.vodStallTimeoutMs, [1, 300000]);
  // setOptions at runtime
  var r = rig(); r.e.setOptions({ vodStallTimeoutMs: 5000 }); assert.strictEqual(r.e.o.vodStallTimeoutMs, 5000); assert.strictEqual(r.e.o.stallTimeoutMs, 25000);
});

test('a stall reconnect resumes where the film stopped (position taken before the stream is released), one connection, the progress is kept', function () {
  var v = rig({ dur: 7200 });
  v.a.stop = function () { this.stops++; this.open = 0; this.dur = 0; this.pos = 0; }; // like HTML5: the removed source reports 0
  v.e.play({ id: 'm1', kind: 'movie', url: 'http://h/m1.mkv', alts: [] }, { startAt: 0 }); v.a.up();
  v.a.pos = 600; v.a.emit('time');
  v.a.pos = 640;                 // played on without a time event before it stalled
  v.a.emit('waiting'); v.advance(12001);
  assert.strictEqual(v.e.state, 'retrying'); v.advance(2000 + 50);
  assert.strictEqual(v.a.loads.length, 2); assert.strictEqual(v.a.loads[1].start, 640, 'resumes at the position reached');
  assert.strictEqual(v.a.overlap, false);
  v.a.up(); assert.strictEqual(v.e.state, 'playing'); assert.strictEqual(v.e.position(), 640);
  // a second stall resumes from the new place
  v.a.pos = 700; v.a.emit('time'); v.a.emit('waiting'); v.advance(12001); v.advance(4050);
  assert.strictEqual(v.a.loads[2].start, 700);
  // when the retries run out the failure reports the position it reached
  var f = rig({ dur: 7200, engine: { vodAttempts: 1 } });
  f.a.stop = function () { this.stops++; this.open = 0; this.dur = 0; this.pos = 0; };
  f.e.play({ id: 'm2', kind: 'movie', url: 'http://h/m2.mkv', alts: [] }); f.a.up(); f.a.pos = 900; f.a.emit('time'); f.a.pos = 931; f.a.emit('waiting'); f.advance(12001);
  assert.strictEqual(f.e.state, 'error'); assert.deepStrictEqual(f.log.progress.pop(), [931, 7200]);
  // live has no position to resume
  var l = rig(); l.e.play({ id: 'c', kind: 'live', url: 'http://h/live/u/p/1.m3u8', alts: [] }); l.a.up(); l.a.emit('waiting'); l.advance(25001); l.advance(2050);
  assert.strictEqual(l.a.loads[1].start, 0);
});

test('the retry budget is unchanged: a film still gets 3 attempts per source and 10 per play with the shorter stall timeout', function () {
  var v = rig({ dur: 7200 });
  v.e.play({ id: 'm1', kind: 'movie', url: 'http://h/m1.mkv', alts: [] }); v.a.up();
  for (var i = 0; i < 12 && v.e.state !== 'error'; i++) { v.a.emit('waiting'); v.advance(12001); v.advance(20); if (v.e.state === 'playing') v.a.up(); }
  assert.strictEqual(v.e.state, 'error'); assert.strictEqual(v.a.loads.length, 3, 'vodAttempts 3, first try included'); assert.ok(v.e.totalAttempts <= 10);
});

/* ---------- the buffering percentage (pure) ---------- */
test('bufferPercent: share of a 10 s target for HTML5, the platform\'s own number for AVPlay, nothing invented, never 100 while buffering', function () {
  assert.strictEqual(PC.BUFFER_TARGET_SEC, 10);
  assert.strictEqual(PC.bufferPercent({ ahead: 0 }), 0); assert.strictEqual(PC.bufferPercent({ ahead: 4 }), 40); assert.strictEqual(PC.bufferPercent({ ahead: 2.2 }), 20);
  assert.strictEqual(PC.bufferPercent({ ahead: 9.9 }), 99, 'rounded to 5 %, then capped below 100'); assert.strictEqual(PC.bufferPercent({ ahead: 25 }), 99);
  assert.strictEqual(PC.bufferPercent({ ahead: 5 }, 20), 25, 'another target'); assert.strictEqual(PC.bufferPercent({ ahead: 5 }, 0), 50, 'a bad target falls back to 10 s');
  assert.strictEqual(PC.bufferPercent({ pct: 37 }), 37); assert.strictEqual(PC.bufferPercent({ pct: 100 }), 99); assert.strictEqual(PC.bufferPercent({ pct: 0 }), 0);
  [null, undefined, {}, 5, 'x', [], { ahead: -1 }, { ahead: NaN }, { ahead: Infinity }, { ahead: '4' }, { pct: -1 }, { pct: NaN }, { pct: '40' }].forEach(function (v) { assert.strictEqual(PC.bufferPercent(v), -1, JSON.stringify(v)); });
});

test('engine.bufferInfo: only what the adapter really reports', function () {
  var r = rig();
  assert.strictEqual(r.e.bufferInfo(), null, 'no report: no number');
  r.a.bufferedAhead = function () { return 3.5; }; assert.deepStrictEqual(J(r.e.bufferInfo()), { ahead: 3.5 });
  r.a.bufferedAhead = function () { return -1; }; assert.strictEqual(r.e.bufferInfo(), null);
  r.a.bufferedAhead = function () { throw new Error('x'); }; assert.strictEqual(r.e.bufferInfo(), null);
  r.a.bufferingPercent = function () { return 62; }; assert.deepStrictEqual(J(r.e.bufferInfo()), { pct: 62 });
  r.a.bufferingPercent = function () { return -1; }; assert.strictEqual(r.e.bufferInfo(), null, 'AVPlay has not reported progress yet: unknown, not 0');
  r.a.bufferingPercent = function () { return 140; }; assert.strictEqual(r.e.bufferInfo(), null);
});

test('HTML5 adapter: bufferedAhead reads the range that holds the position; AVPlay adapter exposes its own progress', function () {
  var src = read('js/player/html5.js'), sb = { ITV: { util: require('../js/core/util.js') }, document: {}, window: {} };
  sb.root = sb; vm.createContext(sb); vm.runInContext(src.replace(/\}\)\(this\);\s*$/, '})(root);'), sb);
  var A = sb.ITV.Html5Adapter;
  function video(ranges, cur) { return { addEventListener: function () {}, getAttribute: function () { return null; }, currentTime: cur, buffered: { length: ranges.length, start: function (i) { return ranges[i][0]; }, end: function (i) { return ranges[i][1]; } } }; }
  assert.strictEqual(new A(video([[0, 30]], 10)).bufferedAhead(), 20);
  assert.strictEqual(new A(video([[0, 10], [20, 28]], 22)).bufferedAhead(), 6, 'the second range');
  assert.strictEqual(new A(video([[0, 10]], 10)).bufferedAhead(), 0, 'at the end of the range: nothing ahead');
  assert.strictEqual(new A(video([[0, 10]], 50)).bufferedAhead(), 0, 'no range holds the position');
  assert.strictEqual(new A(video([], 0)).bufferedAhead(), 0);
  assert.ok(Math.abs(new A(video([[100, 130]], 99.8)).bufferedAhead() - 30.2) < 1e-9, 'a seek landing just before the range');
  assert.strictEqual(new A({ addEventListener: function () {}, currentTime: 0 }).bufferedAhead(), -1, 'no buffered API: unknown');
  var av = read('js/player/avplay.js');
  assert.ok(/onbufferingprogress: function \(percent\)/.test(av) && /prototype\.bufferingPercent = function/.test(av));
});

/* ---------- Health ---------- */
test('Health: the effective live format drives the advice, a remembered HLS shows as a fact, the fallback counts as an unsupported ts, no secrets', function () {
  var st = S.makeStore(S.memoryLs()), h = new H.Health(st, { now: function () { return Date.UTC(2026, 5, 1); }, writeDelayMs: 0 });
  var xt = { id: 's1', type: 'xtream' };
  for (var i = 0; i < 3; i++) h.diag({ cls: 'unsupported', action: 'format-fallback', format: 'ts', live: true, kind: 'live', fmtFallback: false }, xt);
  assert.strictEqual(h.summary().play.unsupported.s1.ts, 3, 'a refused ts that fell back is still a refused ts');
  assert.strictEqual(h.summary().play.fails, 0, 'a fallback is not a failed play');
  var adv = function (liveFormat, extra) { return h.problems(Object.assign({ sources: [Object.assign({ id: 's1', type: 'xtream', liveFormat: liveFormat }, extra || {})], now: Date.UTC(2026, 5, 1) }, {})).map(function (p) { return p.code; }); };
  assert.ok(adv('ts').indexOf('liveFormat') >= 0, 'MPEG-TS keeps failing: the advice stands');
  assert.strictEqual(adv('m3u8').indexOf('liveFormat'), -1, 'the source now plays as HLS here: no advice to switch');
  assert.strictEqual(adv('m3u8').indexOf('liveHls'), -1);
  assert.deepStrictEqual(adv('m3u8', { hlsOnThisTv: true }).filter(function (c) { return c === 'liveHls'; }), ['liveHls']);
  var p = h.problems({ sources: [{ id: 's1', type: 'xtream', liveFormat: 'm3u8', hlsOnThisTv: true }], now: 1 }).filter(function (x) { return x.code === 'liveHls'; })[0];
  assert.strictEqual(p.sev, 'info'); assert.strictEqual(p.source, 's1'); assert.deepStrictEqual(p.params, {});
  assert.strictEqual(h.problems({ sources: [{ id: 's9', type: 'xtream', liveFormat: 'ts', hlsOnThisTv: true }], now: 1 }).filter(function (x) { return x.code === 'liveHls'; }).length, 1, 'even with no failures recorded');
  assert.strictEqual(h.problems({ sources: [{ id: 'm1', type: 'm3u', hlsOnThisTv: true }], now: 1 }).filter(function (x) { return x.code === 'liveHls'; }).length, 0);
  var rep = JSON.stringify(h.report({ sources: [{ id: 's1', type: 'xtream', name: 'My Provider', server: 'http://prov.example', user: 'alice', pass: 'Pa55', liveFormat: 'm3u8', hlsOnThisTv: true }], now: 1 }));
  ['prov.example', 'alice', 'Pa55', 'My Provider'].forEach(function (w) { assert.strictEqual(rep.indexOf(w), -1, w); });
  assert.ok(/"liveFormat":"hls"/.test(rep));
  // the app hands Health the format this TV really uses
  var app = read('js/app.js');
  assert.ok(/app\.sourcesForHealth = function/.test(app) && /o\.liveFormat = app\.liveFormatOf\(s\)/.test(app) && /hlsOnThisTv/.test(app));
  assert.ok(/app\.sourcesForHealth \? app\.sourcesForHealth\(\)/.test(read('js/ui/screen-health.js')) && /app\.sourcesForHealth \? app\.sourcesForHealth\(\)/.test(read('js/ui/screen-settings.js')));
});

/* ---------- text ---------- */
test('texts: English and Arabic exist for every new key; the percentage and the format names are placeholders / technical names', function () {
  ['player.bufferingPct', 'player.fmtFallback', 'player.fmtRemembered', 'err.triedBoth', 'health.p.liveHls', 'health.a.liveHls', 'form.liveAuto'].forEach(function (k) {
    ['en', 'ar'].forEach(function (lang) {
      I.setLang(lang); var s = I.t(k, { p: 40, s: 'Src' });
      assert.ok(s && s !== k && s.indexOf('{') < 0, lang + ' ' + k + ': ' + s);
    });
  });
  I.setLang('en'); assert.strictEqual(I.t('player.bufferingPct', { p: 40 }), 'Buffering 40%');
  I.setLang('ar'); assert.strictEqual(I.t('player.bufferingPct', { p: 40 }), 'جارٍ التحميل 40%'); I.setLang('en');
  var ar = read('js/ui/i18n.js');
  assert.ok(/'player.fmtFallback': 'لم يبدأ البث بصيغة MPEG-TS/.test(ar));
});

test('screen-settings: the live format control cycles Auto, HLS, MPEG-TS and stores Auto as empty', function () {
  var s = read('js/ui/screen-settings.js');
  assert.ok(/cur === 'm3u8' \? 'ts' : cur === 'ts' \? '' : 'm3u8'/.test(s) && /v\.liveFormat = el\.getAttribute\('data-live'\) \|\| ''/.test(s) && /t\('form\.liveAuto'\)/.test(s));
});

/* ---------- docs ---------- */
test('docs: the ledger, the evolution table and the device matrix record the lane, and the counts agree', function () {
  var mx = read('docs/TEST-MATRIX.md'), head = /Rows: (\d+) \((\d+) apply to LG webOS, (\d+) to Samsung Tizen/.exec(mx), ev = read('docs/EVOLUTION.md'), led = read('docs/LEDGER.md');
  assert.ok(head);
  assert.ok(ev.indexOf('(' + head[1] + ' rows; ' + head[2] + ' apply to LG webOS, ' + head[3] + ' to Samsung Tizen') >= 0, 'EVOLUTION quotes the TEST-MATRIX header');
  assert.ok(+head[1] >= 162 && +head[2] >= 161 && +head[3] >= 156, 'TV-PB-2 is counted: 162 rows, 161 for LG webOS, 156 for Samsung Tizen');
  assert.ok(/real-TV playback fixes added TV-PB-2/.test(mx.split('\n')[17]), 'the header names the row');
  var row = /^\| TV-PB-2 \|.*$/m.exec(mx);
  assert.ok(row && /pending \| pending \|$/.test(row[0]), 'a device row, nothing run');
  assert.ok(/R1 Real-TV playback fixes/.test(ev) && /IMPLEMENTED AND VERIFIED \(unit\); DEVICE VALIDATION REQUIRED \(TV-PB-2\)/.test(ev));
  assert.ok(/## Real-TV playback fixes \(R1/.test(led) && /Audit/.test(led));
});
