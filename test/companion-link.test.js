// Phone companion connection (js/core/companion-link.js) with a fake WebSocket and fake timers: off by default,
// address checks, the URL and subprotocol, reconnect backoff (2 s doubling to 60 s, with jitter), the connect
// timeout, no automatic reconnect after the close codes that need the user, oversize / binary frames, clean
// close on suspend and when turned off, revoke, and the pairing code shown only while the TV waits for a phone.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path'), vm = require('vm');
var C = require('../js/core/companion.js');
var S = require('../js/storage.js');

var src = fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'companion-link.js'), 'utf8');
function loadLink() {
  var ctx = { ITV: { companion: C }, Math: Math, Date: Date, Uint8Array: Uint8Array };
  vm.runInNewContext(src, ctx, { filename: 'companion-link.js' });
  return ctx.ITV.companionLink.Link;
}
var Link = loadLink();

function fakeTimers(clock) {
  var q = [], id = 0;
  var T = {
    setTimeout: function (fn, ms) { id++; q.push({ id: id, at: clock.t + (ms || 0), fn: fn }); return id; },
    clearTimeout: function (i) { q = q.filter(function (x) { return x.id !== i; }); },
    pending: function () { return q.slice(); },
    // Runs every timer due within ms, in time order (timers added while running are included).
    advance: function (ms) {
      var end = clock.t + ms;
      for (;;) {
        q.sort(function (a, b) { return a.at - b.at || a.id - b.id; });
        if (!q.length || q[0].at > end) break;
        var x = q.shift();
        clock.t = Math.max(clock.t, x.at);
        x.fn();
      }
      clock.t = end;
    }
  };
  return T;
}
function fakeWS(log) {
  function WS(url, proto) {
    this.url = url; this.proto = proto; this.readyState = 0; this.sent = []; this.closedWith = null;
    log.push(this);
  }
  WS.prototype.send = function (t) { this.sent.push(t); };
  WS.prototype.close = function (code) { this.closedWith = code === undefined ? 'none' : code; this.readyState = 3; };
  WS.prototype.open = function () { this.readyState = 1; if (this.onopen) this.onopen({}); };
  WS.prototype.serverClose = function (code) { this.readyState = 3; if (this.onclose) this.onclose({ code: code }); };
  return WS;
}
var PHONE = { id: 'aa'.repeat(16), name: 'Test phone', token: 'bb'.repeat(32), pairedAt: 1, lastSeen: 1, addr: '192.168.1.5:8765' };

function setup(opts) {
  opts = opts || {};
  var clock = { t: 1700000000000 }, T = fakeTimers(clock), sockets = [];
  var store = S.makeStore(S.memoryLs()), changes = 0;
  if (opts.data) store.set('companion', opts.data);
  var host = { op: function (t, p, reply) { reply(null); }, state: function () { return { screen: 'home', field: 'none', playing: '', kids: false }; } };
  var L = new Link({ store: store, host: host, WS: fakeWS(sockets), tvName: 'Test TV', now: function () { return clock.t; }, timers: T, onChange: function () { changes++; } });
  return { L: L, T: T, clock: clock, sockets: sockets, store: store, last: function () { return sockets[sockets.length - 1]; }, changes: function () { return changes; } };
}
function paired(extra) {
  var d = { on: true, addr: '192.168.1.5:8765', phones: [Object.assign({}, PHONE)] };
  for (var k in extra || {}) d[k] = extra[k];
  return d;
}

test('off by default: nothing connects; a public or malformed address is refused and not saved', function () {
  var h = setup();
  assert.strictEqual(h.L.enabled(), false);
  h.L.start();
  assert.strictEqual(h.L.status, 'off');
  assert.strictEqual(h.sockets.length, 0);
  assert.strictEqual(h.L.setAddress('8.8.8.8').error, 'public');
  assert.strictEqual(h.L.setAddress('192.168.1').ok, false);
  assert.strictEqual(h.L.address(), '');
  assert.strictEqual(h.L.setAddress('192.168.1.5').ok, true);
  assert.strictEqual(h.L.address(), '192.168.1.5:8765');
  assert.strictEqual(h.sockets.length, 0, 'saving an address while off does not connect');
  h.L.setEnabled(true);
  assert.strictEqual(h.L.status, 'connecting');
});

test('a paired phone: resumes at ws://addr/itv/v1 with subprotocol itv.v1 and sends the hello', function () {
  var h = setup({ data: paired() });
  h.L.start();
  var ws = h.last();
  assert.strictEqual(ws.url, 'ws://192.168.1.5:8765/itv/v1');
  assert.strictEqual(ws.proto, 'itv.v1');
  ws.open();
  assert.strictEqual(ws.sent.length, 1);
  var hello = JSON.parse(ws.sent[0]);
  assert.strictEqual(hello.t, 'hello');
  assert.ok(ws.sent[0].indexOf(PHONE.token) < 0, 'the token is never sent');
  assert.strictEqual(h.L.info().code, '', 'no code while resuming');
});

test('reconnect backoff: 2 s doubling to 60 s with 25 % jitter; a session that becomes active resets it', function () {
  var h = setup({ data: paired() });
  h.L.start();
  var delays = [];
  for (var i = 0; i < 8; i++) {
    var ws = h.last(), n = h.sockets.length;
    ws.serverClose(1006);
    assert.strictEqual(h.L.status, 'retry');
    var d = h.L.retryAt - h.clock.t;
    delays.push(d);
    h.T.advance(d - 1);
    assert.strictEqual(h.sockets.length, n, 'no reconnect before the delay');
    h.T.advance(1);
    assert.strictEqual(h.sockets.length, n + 1, 'reconnects after the delay');
  }
  var base = [2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000];
  delays.forEach(function (d, j) { assert.ok(d >= base[j] * 0.75 - 1 && d <= base[j] * 1.25 + 1, 'delay ' + j + ' = ' + d); });
  h.L.onSession('active', { phone: { id: PHONE.id, name: PHONE.name } });
  assert.strictEqual(h.L.attempt, 0);
  assert.strictEqual(h.L.status, 'connected');
});

test('connect timeout: a socket still connecting after 10 s is closed and retried', function () {
  var h = setup({ data: paired() });
  h.L.start();
  var ws = h.last();
  h.T.advance(9999);
  assert.strictEqual(ws.closedWith, null);
  h.T.advance(1);
  assert.notStrictEqual(ws.closedWith, null);
  assert.strictEqual(h.L.status, 'retry');
});

test('close codes that need the user stop reconnecting (4004 failed, 4008 version, 4011 expired, 4003 refused)', function () {
  [[4004, 'failed'], [4008, 'version'], [4011, 'expired'], [4003, 'refused']].forEach(function (c) {
    var h = setup({ data: paired() });
    h.L.start();
    h.last().open();
    h.last().serverClose(c[0]);
    assert.strictEqual(h.L.status, c[1], 'code ' + c[0]);
    var n = h.sockets.length;
    h.T.advance(600000);
    assert.strictEqual(h.sockets.length, n, 'no reconnect after ' + c[0]);
  });
  // 4007 busy (phone talks to another TV) and 4006 idle are retried.
  [[4007, 'busy'], [4006, 'retry'], [4009, 'retry']].forEach(function (c) {
    var h = setup({ data: paired() });
    h.L.start(); h.last().open(); h.last().serverClose(c[0]);
    assert.strictEqual(h.L.status, c[1]);
    h.T.advance(3000);
    assert.strictEqual(h.sockets.length, 2, 'reconnects after ' + c[0]);
  });
});

test('oversize or binary frames close the connection with 4000', function () {
  [new Array(C.LIMITS.MAX_MESSAGE_CHARS + 2).join('x'), new ArrayBuffer(8)].forEach(function (frame) {
    var h = setup({ data: paired() });
    h.L.start();
    var ws = h.last();
    ws.open();
    ws.onmessage({ data: frame });
    assert.strictEqual(ws.closedWith, 4000);
    ws.serverClose(4000);
    assert.strictEqual(h.L.status, 'retry');
  });
  assert.strictEqual(C.LIMITS.MAX_MESSAGE_CHARS, 16384);
});

test('suspend closes cleanly (1000) and stops every timer; resume reconnects at once', function () {
  var h = setup({ data: paired() });
  h.L.start();
  var ws = h.last();
  ws.open();
  h.L.suspend();
  assert.strictEqual(ws.closedWith, 1000);
  assert.strictEqual(ws.onclose, null, 'handlers detached');
  assert.strictEqual(h.L.status, 'paused');
  assert.strictEqual(h.T.pending().length, 0, 'no timer left while hidden');
  h.T.advance(600000);
  assert.strictEqual(h.sockets.length, 1);
  h.L.resume();
  assert.strictEqual(h.sockets.length, 2);
  // a retry timer pending at suspend does not fire later
  h.last().serverClose(1006);
  assert.ok(h.T.pending().length > 0);
  h.L.suspend();
  assert.strictEqual(h.T.pending().length, 0);
});

test('turning it off closes (1000), saves off and never reconnects', function () {
  var h = setup({ data: paired() });
  h.L.start();
  var ws = h.last();
  ws.open();
  h.L.setEnabled(false);
  assert.strictEqual(ws.closedWith, 1000);
  assert.strictEqual(h.L.status, 'off');
  assert.strictEqual(h.store.get('companion').on, false);
  assert.strictEqual(h.T.pending().length, 0);
  h.T.advance(600000);
  assert.strictEqual(h.sockets.length, 1);
});

test('revoke: the token is deleted, a live session ends with 4003 and the status says revoked', function () {
  var h = setup({ data: paired() });
  h.L.start();
  var ws = h.last();
  ws.open();
  h.L.status = 'connected'; h.L.session.phone = { id: PHONE.id };
  h.L.revoke(PHONE.id);
  assert.strictEqual(ws.closedWith, 4003);
  ws.serverClose(4003);
  assert.strictEqual(h.L.status, 'revoked');
  assert.strictEqual(h.L.phones().length, 0);
  assert.strictEqual(JSON.stringify(h.store.get('companion')).indexOf(PHONE.token), -1);
  h.T.advance(600000);
  assert.strictEqual(h.sockets.length, 1, 'no reconnect after revoke');
});

test('pairing: the X25519 key is computed in timer slices before the socket opens; the code shows only while waiting and is never stored', function () {
  var h = setup({ data: { on: true, addr: '10.0.0.7:9000', phones: [] } });
  h.L.start();
  assert.strictEqual(h.L.status, 'connecting');
  assert.strictEqual(h.sockets.length, 0, 'no socket before the key is ready');
  var slices = 0, set = h.T.setTimeout;
  h.T.setTimeout = function (fn, ms) { if (!ms) slices++; return set(fn, ms); };
  h.T.advance(0);
  h.T.setTimeout = set;
  assert.strictEqual(h.sockets.length, 1);
  assert.ok(slices > 10, 'computed in many slices (' + slices + ')');
  var ws = h.last();
  assert.strictEqual(ws.url, 'ws://10.0.0.7:9000/itv/v1');
  ws.open();
  assert.strictEqual(h.L.status, 'waiting');
  var code = h.L.info().code;
  assert.ok(/^\d{6}$/.test(code), code);
  assert.strictEqual(JSON.stringify(h.store.get('companion')).indexOf(code), -1, 'code not stored');
  ws.sent.forEach(function (t) { assert.strictEqual(t.indexOf(code), -1, 'code never sent'); });
  h.L.stop('off');
  assert.strictEqual(h.L.info().code, '');
});

test('pairing lock persisted: the TV waits for the lock to end instead of offering a code', function () {
  var h = setup({ data: { on: true, addr: '10.0.0.7:9000', phones: [], fails: 5, lockUntil: 1700000000000 + 30000 } });
  h.L.start();
  assert.strictEqual(h.L.status, 'locked');
  assert.strictEqual(h.sockets.length, 0);
  assert.ok(h.L.info().lockIn > 29000);
  h.T.advance(30200);
  assert.strictEqual(h.L.status, 'connecting');
  h.L.stop('off');
});

test('the phone\'s own pairing lock (pair_locked from the phone): the TV counts down its retry time, then offers a code again', function () {
  [[45, 45000], [null, 60000]].forEach(function (c) {
    var h = setup({ data: { on: true, addr: '10.0.0.7:9000', phones: [] } });
    h.L.start();
    h.T.advance(0); // the X25519 key, in slices
    var ws = h.last();
    ws.open();
    assert.strictEqual(h.L.status, 'waiting');
    var p = { code: 'pair_locked' };
    if (c[0] != null) p.retry = c[0];
    ws.onmessage({ data: C.handshake('error', p) });
    assert.strictEqual(ws.closedWith, 4005);
    ws.serverClose(4005);
    assert.strictEqual(h.L.status, 'locked');
    var lockIn = h.L.info().lockIn;
    assert.ok(lockIn > c[1] - 1000 && lockIn <= c[1], 'counts down the phone\'s lock, not "1 s" (' + lockIn + ')');
    assert.strictEqual(h.store.get('companion').lockUntil || 0, 0, 'the phone\'s lock is not the TV\'s persisted lock');
    var n = h.sockets.length;
    h.T.advance(c[1] - 2000);
    assert.strictEqual(h.L.status, 'locked');
    assert.ok(h.L.info().lockIn > 0 && h.L.info().lockIn <= 2000);
    assert.strictEqual(h.sockets.length, n, 'no attempt while the phone is locked');
    h.T.advance(2500);
    assert.strictEqual(h.L.status, 'connecting', 'tries again once the phone\'s lock has ended');
    h.T.advance(0);
    assert.strictEqual(h.sockets.length, n + 1);
    h.L.stop('off');
  });
});
