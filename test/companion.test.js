// Phone companion, TV side (js/core/companion.js): the protocol test vectors shared with the Kotlin tests
// (docs/COMPANION-PROTOCOL-VECTORS.json), envelope / MAC / counters, strict validation of hostile input,
// rate limits, the persisted pairing lockout, address validation and the Kids / PIN rules of operations.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path'), vm = require('vm');
var C = require('../js/core/companion.js');
var S = require('../js/storage.js');
var V = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'COMPANION-PROTOCOL-VECTORS.json'), 'utf8'));
var P = V.pairing, I = P.inputs;

function memStore() { return S.makeStore(S.memoryLs()); }
function clock(t) { var c = { t: t || 1700000000000 }; c.now = function () { return c.t; }; return c; }
var HOME_STATE = { screen: 'home', field: 'none', playing: '', kids: false };
function okHost(log) {
  return { op: function (t, p, reply) { if (log) log.push([t, p]); reply(null); }, state: function () { return HOME_STATE; } };
}
// A session plus what it sent and how it closed.
function harness(opts) {
  var h = { sent: [], closed: null, events: [] };
  var o = {
    tvId: I.tvId, tvName: I.tvName, mode: 'pair', now: (opts.clock || clock()).now,
    random: function (n) { return C.randomBytes(n); },
    codes: opts.codes || { current: function () { return { code: I.code, left: 1 }; }, rotate: function () { h.rotated = (h.rotated || 0) + 1; } },
    data: opts.data || { lockedFor: function () { return 0; }, fail: function () { h.fails = (h.fails || 0) + 1; }, success: function () { h.ok = true; } },
    mul: function (a, b, cb) { cb(C.scalarMult(a, b)); },
    send: function (t) { h.sent.push(t); },
    close: function (code, reason) { if (!h.closed) h.closed = code; },
    host: opts.host || okHost(),
    on: function (ev, info) { h.events.push([ev, info]); }
  };
  for (var k in opts) if (opts.hasOwnProperty(k) && k !== 'clock') o[k] = opts[k];
  h.s = new C.Session(o);
  return h;
}
function pairSession(opts) {
  opts = opts || {};
  var sk = C.unhex(I.skT);
  return harness(Object.assign({ sk: sk, pkT: C.hex(C.x25519Public(sk)), nT: I.nT, rT: I.rT }, opts));
}
// Plays the pairing transcript (phone side from the vectors) into a TV session; returns the harness.
function playPairing(h, upTo) {
  var msgs = P.messages.slice(0, upTo || P.messages.length);
  h.s.start();
  msgs.forEach(function (m, i) {
    if (m.from === 'P') h.s.receive(m.text);
    else assert.strictEqual(h.sent.shift(), m.text, 'TV message ' + i + ' differs');
  });
  return h;
}
function resumeSession(opts) {
  opts = opts || {};
  return harness(Object.assign({ mode: 'resume', nT: V.resume.inputs.nT, phone: { id: I.phoneId, name: I.phoneName, token: C.unhex(V.resume.inputs.token) } }, opts));
}
// Resume session authenticated; the TV's state message is dropped.
function activeResume(opts) {
  var h = resumeSession(opts), R = V.resume.messages;
  h.s.start(); h.s.receive(R[1].text); h.s.receive(R[3].text);
  assert.strictEqual(h.s.st, 'active');
  h.sent.length = 0;
  return h;
}
var TOKEN = C.unhex(V.resume.inputs.token), RSID = V.resume.sid;
function phoneMsg(c, t, payload) { return C.authenticated(TOKEN, RSID, 'P', c, t, payload); }
function phoneRaw(c, t, p) { return JSON.stringify({ t: t, c: c, p: p, m: C.mac(TOKEN, RSID, 'P', c, t, p) }); }
function lastRes(h) {
  for (var i = h.sent.length - 1; i >= 0; i--) { var e = JSON.parse(h.sent[i]); if (e.t === 'res') return JSON.parse(e.p); }
  return null;
}
function resList(h) { return h.sent.map(function (x) { return JSON.parse(x); }).filter(function (e) { return e.t === 'res'; }).map(function (e) { return JSON.parse(e.p); }); }

/* ---------------- test vectors ---------------- */

test('vectors: SHA-256 and HMAC-SHA256 (macInput, mac, exact wire text)', function () {
  V.sha256.forEach(function (v) { assert.strictEqual(C.sha256Hex(v.in), v.out); });
  // FIPS 180-4 two-block message and RFC 4231 case 2 (key shorter than the block), as extra checks.
  assert.strictEqual(C.sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  assert.strictEqual(C.hmacHex(C.utf8('Jefe'), 'what do ya want for nothing?'), '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
  V.hmac.forEach(function (v) {
    var tok = C.unhex(v.token);
    assert.strictEqual(C.macInput(v.sid, v.dir, v.c, v.t, v.p), v.macInput);
    assert.strictEqual(C.mac(tok, v.sid, v.dir, v.c, v.t, v.p), v.mac);
    assert.strictEqual(C.authenticated(tok, v.sid, v.dir, v.c, v.t, JSON.parse(v.p)), v.wire);
    var e = C.decode(v.wire);
    assert.ok(C.verify(tok, v.sid, v.dir, e));
    assert.ok(!C.verify(tok, v.sid, v.dir === 'P' ? 'T' : 'P', e), 'a MAC never verifies in the other direction');
  });
});

test('vectors: X25519 (RFC 7748 keys), h0, sid, commitments, shared secret and token', function () {
  var skT = C.unhex(I.skT), skP = C.unhex(I.skP);
  assert.strictEqual(C.hex(C.x25519Public(skT)), P.pkT);
  assert.strictEqual(C.hex(C.x25519Public(skP)), P.pkP);
  assert.strictEqual(C.hex(C.scalarMult(skT, C.unhex(P.pkP))), P.shared);
  assert.strictEqual(C.hex(C.scalarMult(skP, C.unhex(P.pkT))), P.shared);
  assert.strictEqual(C.h0(I.tvId, I.phoneId, P.pkT, P.pkP, I.nT, I.nP), P.h0);
  assert.strictEqual(C.sid(I.nT, I.nP), P.sid);
  for (var i = 0; i < 6; i++) {
    assert.strictEqual(C.commit('T', i, I.code.charAt(i), P.h0, I.rT[i]), P.commitsT[i]);
    assert.strictEqual(C.commit('P', i, I.code.charAt(i), P.h0, I.rP[i]), P.commitsP[i]);
  }
  assert.strictEqual(C.hex(C.deriveToken(C.unhex(P.shared), P.h0, I.code)), P.token);
  // The sliced (non-blocking) multiplication gives the same result.
  var queue = [], got = null;
  C.scalarMultAsync(skT, C.unhex(P.pkP), function (fn) { queue.push(fn); }, function (r) { got = r; }, 16);
  var slices = 0;
  while (queue.length) { queue.shift()(); slices++; }
  assert.strictEqual(C.hex(got), P.shared);
  assert.ok(slices > 20, 'the multiplication runs in many short slices (' + slices + ')');
  // A low-order point gives an all-zero shared secret, which pairing refuses.
  assert.ok(C.isZero(C.scalarMult(skT, new Uint8Array(32))));
});

test('vectors: the TV session reproduces the whole pairing transcript byte for byte', function () {
  var log = [], h = pairSession({ host: okHost(log) });
  playPairing(h);
  assert.deepStrictEqual(h.sent, []);
  assert.strictEqual(h.closed, null);
  assert.strictEqual(h.s.st, 'active');
  var paired = h.events.filter(function (e) { return e[0] === 'paired'; })[0];
  assert.ok(paired, 'paired event');
  assert.strictEqual(paired[1].phone.token, P.token);
  assert.strictEqual(paired[1].phone.id, I.phoneId);
  assert.strictEqual(paired[1].phone.name, I.phoneName);
  assert.deepStrictEqual(log, [['key', Object.assign(Object.create(null), { k: 'OK' })]]);
  assert.ok(h.ok, 'a successful pairing resets the failure count');
  assert.strictEqual(h.rotated, 1, 'the code is used once');
  assert.ok(!h.fails);
});

test('vectors: the TV session reproduces the whole resume transcript byte for byte (state after auth, answers)', function () {
  var R = V.resume.messages, log = [];
  var h = resumeSession({ host: { op: function (t, p, reply) { log.push(t); reply(null, { results: { q: 'news', items: [
    { id: 's1:live:101', k: 'live', title: 'News 24' }, { id: 's1:movie:7', k: 'movie', title: 'Breaking News', y: 2019 }] } }); }, state: function () { return HOME_STATE; } } });
  assert.strictEqual(C.sid(V.resume.inputs.nT, V.resume.inputs.nP), V.resume.sid);
  // Every TV message of the vector, in order, exactly as this session emits it (protocol section 10).
  h.s.start();
  R.forEach(function (m, i) {
    if (m.from === 'P') h.s.receive(m.text);
    else assert.strictEqual(h.sent.shift(), m.text, 'TV message ' + i + ' differs');
  });
  assert.deepStrictEqual(h.sent, [], 'no TV message beyond the transcript');
  assert.strictEqual(h.closed, null);
  assert.strictEqual(h.s.st, 'active');
  assert.deepStrictEqual(log, ['search']);
  assert.strictEqual(JSON.parse(R[4].text).t, 'state', 'the state message follows authentication (protocol 5.2)');
});

test('vectors: every reject envelope closes with its code; badMac closes 4001', function () {
  V.reject.forEach(function (r) {
    assert.throws(function () { C.decode(r.text); }, function (e) { return e.close === r.close; }, r.why);
    var h = activeResume();
    h.s.receive(r.text);
    assert.strictEqual(h.closed, r.close, r.why);
  });
  var h = activeResume();
  h.s.receive(V.resume.messages[5].text); // the phone's counter 2
  assert.strictEqual(h.closed, null);
  h.s.receive(V.badMac.text);
  assert.strictEqual(h.closed, V.badMac.close);
});

/* ---------------- envelope, counters, replay ---------------- */

test('replay, reordering, gaps and a forged MAC are rejected', function () {
  var h = activeResume();
  var m2 = phoneMsg(2, 'key', { k: 'UP' });
  h.s.receive(m2);
  assert.strictEqual(lastRes(h).ok, true);
  h.s.receive(m2); // the same message again
  assert.strictEqual(h.closed, 4002);

  h = activeResume();
  h.s.receive(phoneMsg(3, 'key', { k: 'UP' })); // skips 2
  assert.strictEqual(h.closed, 4002);

  h = activeResume();
  h.s.receive(phoneMsg(2, 'key', { k: 'UP' }));
  h.s.receive(phoneMsg(2, 'key', { k: 'DOWN' })); // lower / equal counter with a valid MAC
  assert.strictEqual(h.closed, 4002);

  h = activeResume();
  var forged = JSON.parse(phoneMsg(2, 'key', { k: 'OK' }));
  forged.p = '{"k":"BACK"}'; // payload changed, MAC kept
  h.s.receive(JSON.stringify(forged));
  assert.strictEqual(h.closed, 4001);

  h = activeResume();
  var other = C.authenticated(C.unhex(V.hmac[0].token), RSID, 'P', 2, 'key', { k: 'OK' }); // another phone's token
  h.s.receive(other);
  assert.strictEqual(h.closed, 4001);

  // A message signed for the other direction (reflected back to the TV) fails its MAC.
  h = activeResume();
  h.s.receive(C.authenticated(TOKEN, RSID, 'T', 2, 'key', { k: 'OK' }));
  assert.strictEqual(h.closed, 4001);

  // A second auth, or a handshake message after authentication, closes 4000.
  h = activeResume();
  h.s.receive(phoneMsg(2, 'auth', {}));
  assert.strictEqual(h.closed, 4000);
  h = activeResume();
  h.s.receive(C.handshake('pc', { i: 0, c: P.commitsP[0] }));
  assert.strictEqual(h.closed, 4000);
});

test('strict JSON: duplicates, depth, numbers, surrogates, controls, __proto__ never pollutes', function () {
  function rejects(s, max) { assert.throws(function () { C.parseJson(s, max || 6, 16384); }, function (e) { return e.close === 4000; }, s); }
  rejects('{"a":1,"a":2}');
  rejects('{"a":{"b":1,"b":1}}');
  rejects('{"a":[[[[[[1]]]]]]}');
  rejects('{"a":"\\ud800"}');
  rejects('{"a":"\\udc00x"}');
  rejects('{"a":"x\u0001"}');
  rejects('{"a":01}');
  rejects('{"a":1}x');
  rejects('{"a":tru}');
  rejects("{'a':1}");
  rejects('{"a":1,}');
  rejects('{"a":"\\x41"}');
  var o = C.parseJson('{"__proto__":{"polluted":1},"constructor":{"prototype":{"p2":1}}}', 6, 16384);
  assert.strictEqual(({}).polluted, undefined);
  assert.strictEqual(({}).p2, undefined);
  assert.strictEqual(Object.getPrototypeOf(o), null);
  assert.ok(Object.prototype.hasOwnProperty.call(o, '__proto__'));
  // Integers stay integers; fractions and exponents never pass an integer check.
  var n = C.parseJson('{"a":5,"b":5.0,"c":5e0,"d":-0,"e":12345678901234567890}', 6, 16384);
  assert.strictEqual(n.a, 5);
  assert.strictEqual(typeof n.b, 'object');
  assert.strictEqual(typeof n.c, 'object');
  assert.strictEqual(typeof n.e, 'object');
  assert.strictEqual(C.parseJson('{"s":"\\ud83d\\ude00 \\u0645"}', 6, 100).s, '\ud83d\ude00 \u0645');
});

test('hostile operations: wrong types, extra or __proto__ keys, bad ids, oversize, controls -> bad_request / close', function () {
  var c = 2;
  var cases = [
    ['key', '{"k":"VOLUME_UP"}'], ['key', '{"k":1}'], ['key', '{"k":"OK","x":1}'], ['key', '{"__proto__":{"k":"OK"}}'], ['key', '{}'],
    ['text', '{"s":5}'], ['text', '{"s":"a","submit":"yes"}'], ['text', '{"s":"a\\u0007"}'], ['text', '{"s":"a\\u202e"}'],
    ['search', '{"q":""}'], ['search', '{"q":"   "}'], ['search', '{"q":"' + new Array(102).join('x') + '"}'],
    ['play', '{"id":"http://evil/stream.m3u8"}'], ['play', '{"id":"__proto__"}'], ['play', '{"id":"constructor"}'], ['play', '{"id":"a b"}'],
    ['play', '{"id":"' + new Array(202).join('x') + '"}'], ['play', '{"id":"s1:m:1","url":"http://x"}'], ['play', '{"id":["s1:m:1"]}'],
    ['fav', '{"id":"s1:m:1","on":1}'], ['fav', '{"id":"s1:m:1"}'], ['mylist', '{"id":"s1:m:1","on":"true"}'],
    ['get', '{"x":1}'], ['text', '{"s":"' + new Array(1026).join('x') + '"}']
  ];
  var log = [], h = activeResume({ host: okHost(log) });
  cases.forEach(function (k) {
    h.s.receive(phoneRaw(c, k[0], k[1]));
    var r = lastRes(h);
    assert.ok(r && r.to === c && r.ok === false && r.code === 'bad_request', k[0] + ' ' + k[1] + ' -> ' + JSON.stringify(r));
    c++;
    h.s.limiter = new C.RateLimiter(function () { return 0; }); // keep the limits out of this test
  });
  assert.deepStrictEqual(log, [], 'nothing invalid reached the app');
  // Disallowed types are answered unknown_op (TV-to-phone types and anything new).
  ['volume', 'state', 'results', 'res', 'power', 'source'].forEach(function (t) {
    h.s.receive(phoneRaw(c, t, '{}'));
    assert.strictEqual(lastRes(h).code, 'unknown_op', t);
    c++;
    h.s.limiter = new C.RateLimiter(function () { return 0; });
  });
  assert.strictEqual(h.closed, null);
  // Oversize payload and message: closed, never parsed.
  h.s.receive(phoneRaw(c, 'text', JSON.stringify({ s: new Array(15002).join('x') })));
  assert.strictEqual(h.closed, 4000);
  h = activeResume();
  h.s.receive(new Array(16390).join(' '));
  assert.strictEqual(h.closed, 4000);
  h = activeResume();
  h.s.receive(phoneRaw(2, 'key', '{"k":"OK","k":"BACK"}')); // duplicate key inside a validly signed payload
  assert.strictEqual(h.closed, 4000);
  h = activeResume();
  h.s.receive('{"t":"key","c":2,"p":"{}","m":"' + new Array(65).join('0') + '","__proto__":1}');
  assert.strictEqual(h.closed, 4000);
});

test('handshake checks: version first, wrong tv id, unknown phone in resume, out-of-order rounds', function () {
  var h = pairSession();
  h.s.start(); h.sent.length = 0;
  h.s.receive(C.handshake('hello', { v: 2, mode: 'pair', tv: I.tvId, phone: I.phoneId, name: 'x', pk: P.pkP, n: I.nP }));
  assert.strictEqual(h.closed, 4008);
  assert.strictEqual(JSON.parse(JSON.parse(h.sent[0]).p).code, 'bad_version');

  h = pairSession(); h.s.start();
  h.s.receive(C.handshake('hello', { v: 1, mode: 'pair', tv: new Array(33).join('a'), phone: I.phoneId, name: 'x', pk: P.pkP, n: I.nP }));
  assert.strictEqual(h.closed, 4000);

  h = pairSession(); h.s.start();
  h.s.receive(C.handshake('hello', { v: 1, mode: 'pair', tv: I.tvId, phone: I.phoneId, name: 'x\u202e', pk: P.pkP, n: I.nP }));
  assert.strictEqual(h.closed, 4000);

  h = resumeSession(); h.s.start();
  h.s.receive(C.handshake('hello', { v: 1, mode: 'resume', tv: I.tvId, phone: new Array(33).join('b'), name: 'x', n: I.nP }));
  assert.strictEqual(h.closed, 4000);

  h = pairSession(); h.s.start();
  h.s.receive(P.messages[1].text);
  h.s.receive(C.handshake('pr', { i: 0, r: I.rP[0] })); // reveal before commit
  assert.strictEqual(h.closed, 4000);

  h = pairSession(); h.s.start();
  h.s.receive(P.messages[1].text);
  h.s.receive(C.handshake('pc', { i: 1, c: P.commitsP[1] })); // skips round 0
  assert.strictEqual(h.closed, 4000);

  // The phone's error ends the attempt with the matching close code.
  h = resumeSession(); h.s.start();
  h.s.receive(C.handshake('error', { code: 'unknown_pairing' }));
  assert.strictEqual(h.closed, 4003);
});

test('wrong code: one digit off fails the attempt (4004), counts a failure and burns the code', function () {
  var h = pairSession({ codes: { current: function () { return { code: '493028', left: 1 }; }, rotate: function () { h.rotated = (h.rotated || 0) + 1; } } });
  h.s.start(); h.sent.length = 0;
  P.messages.slice(1).every(function (m) { if (m.from === 'P') h.s.receive(m.text); return !h.closed; });
  assert.strictEqual(h.closed, 4004);
  var last = JSON.parse(h.sent[h.sent.length - 1]);
  assert.deepStrictEqual([last.t, JSON.parse(last.p).code], ['error', 'pair_failed']);
  assert.strictEqual(h.fails, 1);
  assert.strictEqual(h.rotated, 1);
  // The code never appears in anything the TV sent (only commitments and random reveals).
  h.sent.forEach(function (x) { assert.ok(x.indexOf('493028') < 0); });
});

test('a pairing dropped during the rounds counts as a failure; before the rounds it does not', function () {
  var h = pairSession();
  h.s.start(); h.s.receive(P.messages[1].text); h.s.receive(P.messages[2].text);
  h.s.transportClosed(1006);
  assert.strictEqual(h.fails, 1);
  h = pairSession();
  h.s.start(); h.s.receive(P.messages[1].text);
  h.s.transportClosed(1000);
  assert.ok(!h.fails);
});

/* ---------------- lockout, codes, persistence ---------------- */

test('5 wrong pairings lock pairing for 60 s, persisted across a restart; a locked TV answers pair_locked', function () {
  var store = memStore(), ck = clock();
  var d = new C.Data(store);
  for (var i = 0; i < 4; i++) d.fail(ck.now());
  assert.strictEqual(d.lockedFor(ck.now()), 0);
  d.fail(ck.now());
  assert.strictEqual(d.lockedFor(ck.now()), 60000);
  var d2 = new C.Data(store); // the TV restarted
  ck.t += 20000;
  assert.strictEqual(d2.lockedFor(ck.now()), 40000);
  var h = pairSession({ data: d2, clock: ck });
  h.s.start(); h.sent.length = 0;
  h.s.receive(P.messages[1].text);
  assert.strictEqual(h.closed, 4005);
  var err = JSON.parse(JSON.parse(h.sent[0]).p);
  assert.deepStrictEqual([err.code, err.retry], ['pair_locked', 40]);
  ck.t += 40001;
  assert.strictEqual(d2.lockedFor(ck.now()), 0);
  // A success clears the count of failures.
  d2.fail(ck.now()); d2.success();
  assert.strictEqual(new C.Data(store).d.fails, 0);
});

test('pairing code: 6 digits, a new one every 2 minutes and after use', function () {
  var ck = clock(), n = 0, codes = new C.Codes(ck.now, function () { return String(100000 + (n++)); });
  var a = codes.current();
  assert.strictEqual(a.code, '100000'); assert.strictEqual(a.left, 120000);
  ck.t += 119000;
  assert.strictEqual(codes.current().code, '100000');
  ck.t += 1000;
  assert.strictEqual(codes.current().code, '100001');
  codes.rotate();
  assert.strictEqual(codes.current().code, '100002');
  for (var i = 0; i < 200; i++) assert.ok(/^\d{6}$/.test(C.randomCode()));
});

test('stored data: defaults for missing or junk values; per TV, never per profile', function () {
  assert.deepStrictEqual(C.cleanData(null), { on: false, addr: '', tvId: '', phones: [], fails: 0, lockUntil: 0 });
  var junk = C.cleanData({ on: 'yes', addr: 5, tvId: 'XYZ', fails: -3, lockUntil: 'soon', phones: [
    null, { id: 'a', token: 'b', name: 'x' }, { id: new Array(33).join('a'), token: new Array(65).join('f'), name: 'Pixel', lastSeen: 3, addr: '192.168.1.2:8765' },
    { id: new Array(33).join('a'), token: new Array(65).join('e'), name: 'dup' }, { id: new Array(33).join('c'), token: new Array(65).join('f'), name: '\u202e' }] });
  assert.strictEqual(junk.on, false); assert.strictEqual(junk.addr, ''); assert.strictEqual(junk.tvId, ''); assert.strictEqual(junk.fails, 0); assert.strictEqual(junk.lockUntil, 0);
  assert.strictEqual(junk.phones.length, 1);
  assert.strictEqual(junk.phones[0].name, 'Pixel');
  var store = memStore(), d = new C.Data(store);
  var id = d.tvId();
  assert.ok(C.isHex(id, 32));
  assert.strictEqual(new C.Data(store).tvId(), id, 'the TV id is created once');
  d.putPhone({ id: new Array(33).join('1'), name: 'One', token: new Array(65).join('a'), pairedAt: 1, lastSeen: 1, addr: '10.0.0.2:8765' });
  d.putPhone({ id: new Array(33).join('2'), name: 'Two', token: new Array(65).join('b'), pairedAt: 2, lastSeen: 2, addr: '10.0.0.3:8765' });
  assert.strictEqual(d.resumePhone('10.0.0.2:8765').name, 'One');
  assert.strictEqual(d.resumePhone('10.0.0.9:8765').name, 'Two');
  d.removePhone(new Array(33).join('2'));
  assert.deepStrictEqual(new C.Data(store).d.phones.map(function (p) { return p.name; }), ['One']);
  assert.strictEqual(C.STORE_KEY, 'companion');
  assert.ok(!/^p\./.test(C.STORE_KEY), 'not a profile key');
});

/* ---------------- rate limit and timers ---------------- */

test('inbound rate limit: 20 keys at once, then 10 per second; a flood closes 4009', function () {
  var ck = clock(), h = activeResume({ clock: ck }), c = 2;
  for (var i = 0; i < 25; i++) h.s.receive(phoneMsg(c++, 'key', { k: 'DOWN' }));
  var res = resList(h);
  assert.strictEqual(res.filter(function (r) { return r.ok; }).length, 20);
  assert.strictEqual(res.filter(function (r) { return r.code === 'rate_limited'; }).length, 5);
  h.sent.length = 0;
  ck.t += 1000;
  for (i = 0; i < 12; i++) h.s.receive(phoneMsg(c++, 'key', { k: 'DOWN' }));
  res = resList(h);
  assert.strictEqual(res.filter(function (r) { return r.ok; }).length, 10);
  // Text and search share 3 at once, 1 per second.
  h = activeResume({ clock: ck }); c = 2;
  for (i = 0; i < 5; i++) h.s.receive(phoneMsg(c++, 'search', { q: 'news' }));
  assert.strictEqual(resList(h).filter(function (r) { return r.ok; }).length, 3);
  // More than 50 dropped in 10 s: closed.
  h = activeResume({ clock: ck }); c = 2;
  for (i = 0; i < 80 && !h.closed; i++) h.s.receive(phoneMsg(c++, 'play', { id: 's1:m:1' }));
  assert.strictEqual(h.closed, 4009);
});

test('timers: hello 10 s (4010), auth 10 s, idle 90 s (4006), heartbeat after 30 s quiet', function () {
  var ck = clock(), h = resumeSession({ clock: ck });
  h.s.start(); ck.t += 10001; h.s.tick();
  assert.strictEqual(h.closed, 4010);
  ck = clock(); h = activeResume({ clock: ck });
  ck.t += 30000; h.s.tick();
  assert.strictEqual(JSON.parse(h.sent[h.sent.length - 1]).t, 'hb');
  ck.t += 60001; h.s.tick();
  assert.strictEqual(h.closed, 4006);
  // The phone's heartbeat answer keeps the session open and is not answered.
  ck = clock(); h = activeResume({ clock: ck });
  ck.t += 80000; h.s.receive(phoneMsg(2, 'hb', {})); ck.t += 80000; h.s.tick();
  assert.strictEqual(h.closed, null);
  assert.ok(!resList(h).length);
  // Review finding: state messages sent at least every 30 s (the TV user browsing) used to keep lastTx fresh, so
  // no hb went out, the phone (which only answers) stayed silent and a healthy session ended 4006 at 90 s.
  // Now hb also goes out after 30 s without hearing from the phone, and the phone's answer keeps it open.
  var screens = ['home', 'live', 'movies', 'series'], si = 0, pc = 2, hbs = 0;
  ck = clock(); h = activeResume({ clock: ck, host: { op: function (t, p, reply) { reply(null); }, state: function () { return { screen: screens[si], field: 'none', playing: '', kids: false }; } } });
  for (var sec = 1; sec <= 300; sec++) {
    ck.t += 1000;
    if (sec % 20 === 0) si = (si + 1) % screens.length;
    h.s.tick();
    while (h.sent.length) {
      var e = JSON.parse(h.sent.shift());
      if (e.t === 'hb') { hbs++; h.s.receive(phoneMsg(pc++, 'hb', {})); } // a live phone answers every hb
    }
  }
  assert.strictEqual(h.closed, null, 'a healthy session with frequent state changes stays open');
  assert.ok(hbs >= 9 && hbs <= 11, 'about one hb per 30 s of phone silence (' + hbs + ')');
  // The same with a phone that has gone silent: still closed at 90 s, after 30 s-spaced hb (not one per tick).
  si = 0; hbs = 0;
  ck = clock(); h = activeResume({ clock: ck, host: { op: function (t, p, reply) { reply(null); }, state: function () { return { screen: screens[si], field: 'none', playing: '', kids: false }; } } });
  for (sec = 1; sec <= 95 && !h.closed; sec++) {
    ck.t += 1000;
    if (sec % 20 === 0) si = (si + 1) % screens.length;
    h.s.tick();
    hbs += h.sent.filter(function (x) { return JSON.parse(x).t === 'hb'; }).length; h.sent.length = 0;
  }
  assert.strictEqual(h.closed, 4006);
  assert.ok(hbs >= 2 && hbs <= 3, 'hb every 30 s while silent (' + hbs + ')');
  // Pairing: 30 s between round messages.
  ck = clock(); h = pairSession({ clock: ck });
  h.s.start(); h.s.receive(P.messages[1].text); h.s.receive(P.messages[2].text);
  ck.t += 30001; h.s.tick();
  assert.strictEqual(h.closed, 4011);
  assert.strictEqual(h.fails, 1);
});

/* ---------------- address ---------------- */

test('phone address: private LAN ranges and localhost only', function () {
  [['192.168.1.20:8765', '192.168.1.20:8765'], ['10.0.0.5', '10.0.0.5:8765'], ['172.16.0.9:9000', '172.16.0.9:9000'], ['172.31.255.1:1', '172.31.255.1:1'],
    ['169.254.10.10:8765', '169.254.10.10:8765'], ['127.0.0.1:8099', '127.0.0.1:8099'], ['localhost:8765', 'localhost:8765'], [' 192.168.0.2 : 8765 ', '192.168.0.2:8765']
  ].forEach(function (c) { var r = C.parseAddress(c[0]); assert.ok(r.ok, c[0]); assert.strictEqual(r.text, c[1]); });
  [['8.8.8.8:53', 'public'], ['172.32.0.1', 'public'], ['172.15.0.1', 'public'], ['100.64.0.1', 'public'], ['192.169.1.1', 'public'], ['1.2.3.4', 'public'],
    ['192.168.1.300', 'format'], ['192.168.1', 'format'], ['phone.local:8765', 'format'], ['http://192.168.1.2:8765', 'format'], ['', 'format'],
    ['192.168.1.255:8765', 'format'], ['192.168.01.2', 'format'], ['[::1]:8765', 'format'], ['192.168.1.2:0', 'port'], ['192.168.1.2:65536', 'port'],
    ['192.168.1.2:080', 'port'], ['192.168.1.2:abc', 'format'], ['0.0.0.0', 'public']
  ].forEach(function (c) { var r = C.parseAddress(c[0]); assert.ok(!r.ok, c[0]); assert.strictEqual(r.error, c[1], c[0]); });
});

/* ---------------- operations on the app (profile, Kids, PIN) ---------------- */

function fakeApp(o) {
  o = o || {};
  var items = {
    's1:m:1': { id: 's1:m:1', kind: 'movie', title: 'Big Film', year: 2001, url: 'http://prov/movie/u/p/1.mp4', poster: 'https://image.tmdb.org/t/p/w342/abc.jpg' },
    's1:m:2': { id: 's1:m:2', kind: 'movie', title: 'Grown-up Film', year: 1999, url: 'http://prov/movie/u/p/2.mp4', hidden: true, logo: 'http://prov/logo.png' },
    's1:l:5': { id: 's1:l:5', kind: 'live', title: 'Kids TV', url: 'http://prov/live/u/p/5.ts' },
    's1:s:9': { id: 's1:s:9', kind: 'series', title: 'Show' },
    's1:e:91': { id: 's1:e:91', kind: 'episode', title: 'Show S01E01', seriesId: 's1:s:9', url: 'http://prov/series/u/p/91.mp4' }
  };
  var lib = { fav: {}, list: {}, pin: !!o.pin,
    isFavorite: function (id) { return !!this.fav[id]; }, toggleFavorite: function (id) { if (this.fav[id]) delete this.fav[id]; else this.fav[id] = 1; return !!this.fav[id]; },
    inWatchlist: function (id) { return !!this.list[id]; }, toggleWatchlist: function (id) { if (this.list[id]) delete this.list[id]; else this.list[id] = 1; return !!this.list[id]; },
    hasPin: function () { return this.pin; }, pref: function () { return false; } };
  var app = {
    calls: [], toasts: [], lib: lib, kids: !!o.kids, topName: o.top || 'home', engine: { item: null, state: 'idle' },
    top: function () { return { name: app.topName, params: {} }; },
    catalog: { get: function (id) { return Object.prototype.hasOwnProperty.call(items, id) ? items[id] : null; }, count: function () { return 5; },
      search: function (q, opt) { return Object.keys(items).map(function (k) { return items[k]; }).filter(function (it) { return it.kind !== 'episode' && !(opt.hidden.all && it.hidden); }); } },
    isKids: function () { return app.kids; },
    hidden: function () { return { all: 1 }; },
    isBlocked: function (it) { return !!it.hidden; },
    collapse: function (l) { return l; },
    visibleLive: function () { return [items['s1:l:5']]; },
    play: function (it, opts) { app.calls.push(['play', it.id]); app.requirePin(function () {}); },
    openItem: function (it) { app.calls.push(['open', it.id]); },
    go: function (name) { if (app.companionActing && C.Ops.PROTECTED[name]) { app.companionRefused = 'screen'; return; } app.calls.push(['go', name]); },
    requirePin: function (fn) { if (app.companionActing && lib.hasPin() && o.pinNeeded) { app.companionRefused = 'pin'; return; } fn(); },
    remoteKey: function (k) { app.calls.push(['key', k]); if (k === 'OK' && o.okOpens) app.go(o.okOpens); return true; },
    refreshScreens: function () { app.calls.push(['refresh']); }
  };
  return app;
}
function fakeUi(o) {
  o = o || {};
  var ui = { modalKind: o.modal || '', applied: [],
    modal: function () { return ui.modalKind; },
    target: function () {
      if (o.field === 'none' || !o.field) return null;
      if (o.field === 'pin') return { kind: 'pin', secret: true };
      return { kind: o.field === 'search' ? 'search' : 'input', secret: o.field === 'password', apply: function (s, submit) { ui.applied.push([s, submit]); } };
    },
    field: function () { return o.field || 'none'; },
    toast: function (k) { ui.lastToast = k; }
  };
  return ui;
}
function runOp(app, ui, t, p) {
  var answers = [];
  new C.Ops(app, ui).op(t, p, function (code, extra) { answers.push(code === null || code === undefined ? (extra ? extra : 'ok') : code); }, { phone: { name: 'Pixel 8' } });
  return answers;
}

test('Kids profile: hidden titles are refused for play, favorites and My List, and left out of search', function () {
  var app = fakeApp({ kids: true }), ui = fakeUi();
  assert.deepStrictEqual(runOp(app, ui, 'play', { id: 's1:m:2' }), ['kids_blocked']);
  assert.deepStrictEqual(runOp(app, ui, 'fav', { id: 's1:m:2', on: true }), ['kids_blocked']);
  assert.deepStrictEqual(runOp(app, ui, 'mylist', { id: 's1:m:2', on: true }), ['kids_blocked']);
  assert.deepStrictEqual(app.calls, []);
  assert.deepStrictEqual(app.lib.fav, {});
  var res = runOp(app, ui, 'search', { q: 'film' })[0].results;
  var payload = C.resultsPayload(res.q, res.items);
  assert.deepStrictEqual(payload.items.map(function (i) { return i.id; }), ['s1:m:1', 's1:l:5', 's1:s:9']);
  // Allowed titles still play on the Kids profile.
  assert.deepStrictEqual(runOp(app, ui, 'play', { id: 's1:l:5' }), ['ok']);
  assert.deepStrictEqual(app.calls[0], ['play', 's1:l:5']);
});

test('adult profile: hidden titles need the PIN on the TV (pin_required) or stay hidden (not_found); unknown ids not_found', function () {
  var app = fakeApp({ pin: true }), ui = fakeUi();
  assert.deepStrictEqual(runOp(app, ui, 'play', { id: 's1:m:2' }), ['pin_required']);
  app = fakeApp({ pin: false });
  assert.deepStrictEqual(runOp(app, ui, 'play', { id: 's1:m:2' }), ['not_found']);
  assert.deepStrictEqual(runOp(app, ui, 'play', { id: 's1:m:404' }), ['not_found']);
  assert.deepStrictEqual(runOp(app, ui, 'fav', { id: 'nope:x:1', on: true }), ['not_found']);
  assert.deepStrictEqual(app.calls, []);
});

test('play, favorites and My List act on the current profile through the app\'s own paths', function () {
  var app = fakeApp(), ui = fakeUi();
  assert.deepStrictEqual(runOp(app, ui, 'play', { id: 's1:m:1' }), ['ok']);
  assert.deepStrictEqual(runOp(app, ui, 'play', { id: 's1:s:9' }), ['ok']);
  assert.deepStrictEqual(app.calls.slice(0, 2), [['play', 's1:m:1'], ['open', 's1:s:9']]);
  assert.deepStrictEqual(runOp(app, ui, 'fav', { id: 's1:m:1', on: true }), ['ok']);
  assert.ok(app.lib.isFavorite('s1:m:1'));
  assert.deepStrictEqual(runOp(app, ui, 'fav', { id: 's1:m:1', on: true }), ['ok']); // idempotent
  assert.ok(app.lib.isFavorite('s1:m:1'));
  assert.deepStrictEqual(runOp(app, ui, 'fav', { id: 's1:m:1', on: false }), ['ok']);
  assert.ok(!app.lib.isFavorite('s1:m:1'));
  runOp(app, ui, 'mylist', { id: 's1:e:91', on: true }); // an episode adds its series
  assert.deepStrictEqual(app.lib.list, { 's1:s:9': 1 });
  runOp(app, ui, 'mylist', { id: 's1:l:5', on: true }); // a channel goes to Favorites
  assert.ok(app.lib.isFavorite('s1:l:5'));
  // A dialog on the TV: play waits (busy).
  ui.modalKind = 'menu';
  assert.deepStrictEqual(runOp(app, ui, 'play', { id: 's1:m:1' }), ['busy']);
  // The PIN asked by the normal play path is refused for the phone (no PIN dialog on the TV).
  app = fakeApp({ pin: true, pinNeeded: true });
  assert.deepStrictEqual(runOp(app, fakeUi(), 'play', { id: 's1:m:1' }), ['pin_required']);
});

test('keys: the remote path; settings, setup and profiles stay on the TV; PIN and secret fields refuse', function () {
  var app = fakeApp(), ui = fakeUi();
  assert.deepStrictEqual(runOp(app, ui, 'key', { k: 'DOWN' }), ['ok']);
  assert.deepStrictEqual(app.calls[0], ['key', 'DOWN']);
  assert.deepStrictEqual(runOp(app, ui, 'key', { k: 'HOME' }), ['ok']);
  assert.deepStrictEqual(app.calls[1], ['go', 'home']);
  // A key that would open Settings is refused (the screen stays where it was).
  app = fakeApp({ okOpens: 'settings' });
  assert.deepStrictEqual(runOp(app, ui, 'key', { k: 'OK' }), ['busy']);
  assert.ok(!app.calls.some(function (c) { return c[0] === 'go'; }));
  app = fakeApp({ top: 'settings' });
  assert.deepStrictEqual(runOp(app, ui, 'key', { k: 'OK' }), ['busy']);
  assert.deepStrictEqual(runOp(app, ui, 'key', { k: 'BACK' }), ['ok']);
  app = fakeApp({ top: 'profiles' });
  ['key', 'play', 'fav', 'text', 'search'].forEach(function (t) {
    assert.deepStrictEqual(runOp(app, ui, t, t === 'key' ? { k: 'OK' } : t === 'text' ? { s: 'a' } : t === 'search' ? { q: 'a' } : { id: 's1:m:1', on: true }), ['busy'], t);
  });
  assert.deepStrictEqual(app.calls, []);
  app = fakeApp();
  assert.deepStrictEqual(runOp(app, fakeUi({ modal: 'pin' }), 'key', { k: 'D1' }), ['pin_required']);
  // Keys may not spell a secret out on the TV keyboard either; only Back (leaving the field) works.
  var secretUi = fakeUi({ field: 'password' });
  assert.deepStrictEqual(runOp(app, secretUi, 'key', { k: 'OK' }), ['secret_blocked']);
  assert.strictEqual(secretUi.lastToast, 'cp.secretBlocked');
  assert.deepStrictEqual(runOp(app, secretUi, 'key', { k: 'D1' }), ['secret_blocked']);
  assert.deepStrictEqual(runOp(app, secretUi, 'key', { k: 'BACK' }), ['ok']);
  assert.deepStrictEqual(app.calls, [['key', 'BACK']]); // the refused keys never reached the app
});

test('text: into the focused field only; secret text is refused, never confirmed after the fact', function () {
  var app = fakeApp();
  assert.deepStrictEqual(runOp(app, fakeUi({ field: 'none' }), 'text', { s: 'abc' }), ['no_field']);
  assert.deepStrictEqual(runOp(app, fakeUi({ field: 'pin' }), 'text', { s: '1234' }), ['pin_required']);
  var ui = fakeUi({ field: 'search' });
  assert.deepStrictEqual(runOp(app, ui, 'text', { s: 'news', submit: true }), ['ok']);
  assert.deepStrictEqual(ui.applied, [['news', true]]);
  // A secret field (password, subscription details, a secret prompt): one refusal, nothing applied, and the
  // TV user is told why. There is no Allow path: the text already crossed the Wi-Fi in clear to arrive.
  ui = fakeUi({ field: 'password' });
  assert.deepStrictEqual(runOp(app, ui, 'text', { s: 'secret' }), ['secret_blocked']);
  assert.deepStrictEqual(runOp(app, ui, 'text', { s: 'secret', submit: true }), ['secret_blocked']);
  assert.deepStrictEqual(ui.applied, []);
  assert.strictEqual(ui.lastToast, 'cp.secretBlocked');
  // Non-secret work carries on around the refusal: search, play and keys still answer ok.
  assert.ok(runOp(app, fakeUi(), 'search', { q: 'film' })[0].results);
  assert.deepStrictEqual(runOp(app, fakeUi(), 'play', { id: 's1:m:1' }), ['ok']);
  assert.deepStrictEqual(runOp(app, fakeUi(), 'key', { k: 'DOWN' }), ['ok']);
  // On a settings screen text may go into the field the TV user chose, but never with submit.
  app = fakeApp({ top: 'source' });
  ui = fakeUi({ field: 'text' });
  assert.deepStrictEqual(runOp(app, ui, 'text', { s: 'x', submit: true }), ['busy']);
  assert.deepStrictEqual(runOp(app, ui, 'text', { s: 'x' }), ['ok']);
});

test('secretField: password and subscription fields are secret; name and server stay typeable', function () {
  assert.strictEqual(C.secretField('f_pass', 'password'), true);
  assert.strictEqual(C.secretField('anything', 'password'), true);
  // The username is half a login; M3U and EPG links commonly carry the login inside the link.
  assert.strictEqual(C.secretField('f_user', 'text'), true);
  assert.strictEqual(C.secretField('f_url', 'url'), true);
  assert.strictEqual(C.secretField('f_epgUrl', 'url'), true);
  assert.strictEqual(C.secretField('f_name', 'text'), false);
  assert.strictEqual(C.secretField('f_server', 'url'), false);
  assert.strictEqual(C.secretField('', 'text'), false);
  assert.strictEqual(C.secretField(undefined, undefined), false);
});

test('session: a refused secret text gets exactly one res (secret_blocked); a second answer is ignored', function () {
  var answer = null, h = activeResume({ host: { op: function (t, p, reply) { answer = reply; reply('secret_blocked'); }, state: function () { return HOME_STATE; } } });
  h.s.receive(phoneMsg(2, 'text', { s: 'pw' }));
  assert.deepStrictEqual(resList(h), [{ to: 2, ok: false, code: 'secret_blocked' }]);
  answer(null); // a second answer to the same operation never goes out
  assert.deepStrictEqual(resList(h), [{ to: 2, ok: false, code: 'secret_blocked' }]);
});

test('TV messages never carry URLs, logins or secrets: results and state are filtered', function () {
  var p = C.resultsPayload('q', [
    { id: 's1:m:1', k: 'movie', title: 'Fine', y: 2001, img: 'https://image.tmdb.org/t/p/w342/abc.jpg' },
    { id: 's1:m:2', k: 'movie', title: 'Logo from the provider', img: 'http://prov.example/u/p/logo.png' },
    { id: 's1:m:3', k: 'movie', title: 'http://prov.example/live/user/pass/1.ts' },
    { id: 'http://x/y', k: 'movie', title: 'Bad id' },
    { id: 's1:m:4', k: 'movie', title: 'Bidi \u202e trick\u0007', y: 99999 },
    { id: 's1:m:1', k: 'movie', title: 'Duplicate' },
    { id: 's1:m:5', k: 'radio', title: 'Unknown kind' }
  ]);
  assert.deepStrictEqual(p.items, [
    { id: 's1:m:1', k: 'movie', title: 'Fine', y: 2001, img: 'https://image.tmdb.org/t/p/w342/abc.jpg' },
    { id: 's1:m:2', k: 'movie', title: 'Logo from the provider' },
    { id: 's1:m:4', k: 'movie', title: 'Bidi trick' }
  ]);
  // At most 30 items, never over the payload limit.
  var many = [];
  for (var i = 0; i < 100; i++) many.push({ id: 's1:m:' + i + new Array(150).join('x'), k: 'movie', title: new Array(200).join('t'), img: 'https://image.tmdb.org/t/p/w342/' + new Array(60).join('a') + '.jpg' });
  var big = C.resultsPayload('q', many);
  assert.ok(big.items.length <= 30);
  assert.ok(JSON.stringify(big).length <= 15000);
  // state: the title only (no URL), field and screen from fixed lists.
  var h = activeResume({ host: { op: function () {}, state: function () { return { screen: 'nowhere', field: 'secret', playing: 'rtsp://cam/1', kids: 1 }; } } });
  h.s.receive(phoneMsg(2, 'get', {}));
  var st = JSON.parse(JSON.parse(h.sent[0]).p);
  assert.deepStrictEqual(st, { screen: 'other', field: 'none', playing: '', kids: true });
});

test('fail closed without a secure random source', function () {
  var src = fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'companion.js'), 'utf8');
  var box = {};
  vm.runInNewContext(src, box);
  var K = box.ITV.companion;
  assert.strictEqual(K.hasRandom(), false);
  assert.throws(function () { K.randomBytes(16); }, /no_random/);
  assert.throws(function () { K.randomCode(); }, /no_random/);
  assert.strictEqual(C.hasRandom(), true);
});

test('index.html loads the companion files in dependency order', function () {
  var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  var order = ['js/core/util.js', 'js/core/companion.js', 'js/core/companion-link.js', 'js/player/engine.js', 'js/platform.js', 'js/ui/components.js', 'js/ui/companion-ui.js', 'js/app.js'];
  var at = order.map(function (f) { return html.indexOf('<script src="' + f + '"'); });
  at.forEach(function (n, i) { assert.ok(n > 0, order[i]); if (i) assert.ok(n > at[i - 1], order[i] + ' after ' + order[i - 1]); });
});
