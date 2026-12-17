/*
 * Phone companion, TV side (docs/COMPANION-PROTOCOL.md, version 1). ES5, no dependencies.
 *
 * The phone (Android app in companion-android/) listens on the LAN; the TV connects to it (a TV web app cannot
 * listen). This file holds everything that is not the WebSocket itself (js/core/companion-link.js) or the
 * screens (js/ui/companion-ui.js):
 *   - SHA-256, HMAC-SHA256 and X25519 (a TweetNaCl port, like the Kotlin side) in pure ES5. crypto.subtle is not
 *     used: it is missing on Chromium 38 and on file:// pages. Random bytes come only from crypto.getRandomValues;
 *     without it the companion refuses to start (fail closed, no Math.random fallback).
 *   - a strict JSON reader (duplicate keys, depth, size, lone surrogates), the envelope, MACs and counters;
 *   - exact schemas for every inbound message, the inbound rate limit, the pairing code and the persisted lockout;
 *   - the TV session state machine (pairing and resume) and Ops: inbound operations dispatched to the app's own
 *     paths (remote keys, the focused text field, search, play, favorites, My List) under the current profile's
 *     rules (Kids, hidden titles, the PIN).
 * Never sent, logged or shown: tokens, codes after use, sources, URLs, logins, the PIN, the TMDB key, health data,
 * viewing history. Status only ever names a phone (the name the user gave it) and a close code.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  var L = {
    VERSION: 1, PATH: '/itv/v1', SUBPROTOCOL: 'itv.v1', DEFAULT_PORT: 8765,
    MAX_MESSAGE_CHARS: 16384, MAX_PAYLOAD_CHARS: 15000, MAX_DEPTH: 6,
    NAME_MAX: 40, ID_MAX: 200, TEXT_MAX: 1024, QUERY_MAX: 100, TITLE_MAX: 200, RESULTS_MAX: 30, IMG_MAX: 300,
    COUNTER_MAX: 1000000000,
    CODE_VALID_MS: 120000, PAIR_TRIES: 5, PAIR_LOCK_MS: 60000,
    HELLO_TIMEOUT_MS: 10000, AUTH_TIMEOUT_MS: 10000, PAIR_TOTAL_MS: 180000, PAIR_STEP_MS: 30000,
    IDLE_MS: 90000, HEARTBEAT_MS: 30000, MAX_PHONES: 8
  };
  var CLOSE = {
    NORMAL: 1000, BAD_MESSAGE: 4000, BAD_MAC: 4001, BAD_COUNTER: 4002, UNKNOWN_PAIRING: 4003, PAIR_FAILED: 4004,
    PAIR_LOCKED: 4005, IDLE: 4006, BUSY: 4007, BAD_VERSION: 4008, RATE_ABUSE: 4009, HANDSHAKE_TIMEOUT: 4010, PAIR_EXPIRED: 4011
  };
  // After these the TV does not reconnect on its own: the user has to act (protocol section 6).
  var NO_AUTO = { 4003: 1, 4004: 1, 4005: 1, 4008: 1, 4011: 1 };
  var KEYS = ['UP', 'DOWN', 'LEFT', 'RIGHT', 'OK', 'BACK', 'HOME', 'PLAY_PAUSE', 'PLAY', 'PAUSE', 'STOP', 'FF', 'RW', 'NEXT', 'PREV',
    'CH_UP', 'CH_DOWN', 'INFO', 'GUIDE', 'RED', 'GREEN', 'YELLOW', 'BLUE', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9'];
  var SCREENS = ['home', 'live', 'guide', 'movies', 'series', 'search', 'mylist', 'sports', 'detail', 'player', 'settings', 'profiles', 'other'];
  var HANDSHAKE_ERRORS = ['bad_version', 'bad_message', 'unknown_pairing', 'pair_locked', 'pair_failed', 'pair_expired', 'busy'];
  var RES_CODES = ['bad_request', 'unknown_op', 'rate_limited', 'not_found', 'kids_blocked', 'pin_required', 'no_field', 'confirm_on_tv',
    'declined', 'busy', 'unsupported', 'failed', 'secret_blocked'];
  // A list, not an object literal: in a literal, '__proto__' sets the prototype instead of making a key.
  var RESERVED = ['__proto__', 'constructor', 'prototype', 'hasOwnProperty', '__defineGetter__', '__defineSetter__',
    '__lookupGetter__', '__lookupSetter__', 'toString', 'valueOf'];

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function inList(list, v) { return list.indexOf(v) >= 0; }
  function isInt(v) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v; }
  function PErr(close, why) { var e = new Error(why); e.close = close; return e; }

  /* ---------------- bytes, hex, UTF-8 ---------------- */
  var HEXC = '0123456789abcdef';
  function hex(b) { var s = ''; for (var i = 0; i < b.length; i++) s += HEXC.charAt(b[i] >> 4) + HEXC.charAt(b[i] & 15); return s; }
  function isHex(s, n) { return typeof s === 'string' && s.length === n && /^[0-9a-f]*$/.test(s); }
  function unhex(s) {
    if (typeof s !== 'string' || s.length % 2 || !/^[0-9a-f]*$/.test(s)) throw new Error('hex');
    var out = new Uint8Array(s.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(s.substr(2 * i, 2), 16);
    return out;
  }
  // UTF-8 like Java's String.getBytes(UTF_8) (the Kotlin side): a lone surrogate becomes '?'.
  function utf8(s) {
    s = String(s);
    var out = [], i, c, d;
    for (i = 0; i < s.length; i++) {
      c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && (d = s.charCodeAt(i + 1)) >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++;
        out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      } else if (c >= 0xd800 && c <= 0xdfff) out.push(63);
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return new Uint8Array(out);
  }
  function concat(a, b) { var o = new Uint8Array(a.length + b.length), i; for (i = 0; i < a.length; i++) o[i] = a[i]; for (i = 0; i < b.length; i++) o[a.length + i] = b[i]; return o; }
  // Equal-length strings compared without an early exit (MACs, commitments).
  function safeEq(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    var d = 0;
    for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
  }

  /* ---------------- SHA-256 and HMAC-SHA256 (FIPS 180-4, RFC 2104) ---------------- */
  var K256 = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
    0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
    0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70,
    0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  function sha256(bytes) {
    var n = bytes.length, len = ((n + 9 + 63) >> 6) << 6, m = new Uint8Array(len), i, j, t;
    for (i = 0; i < n; i++) m[i] = bytes[i];
    m[n] = 0x80;
    var hi = Math.floor(n / 0x20000000), lo = (n * 8) >>> 0;
    m[len - 8] = hi >>> 24; m[len - 7] = (hi >>> 16) & 255; m[len - 6] = (hi >>> 8) & 255; m[len - 5] = hi & 255;
    m[len - 4] = lo >>> 24; m[len - 3] = (lo >>> 16) & 255; m[len - 2] = (lo >>> 8) & 255; m[len - 1] = lo & 255;
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], W = new Array(64);
    for (j = 0; j < len; j += 64) {
      for (t = 0; t < 16; t++) W[t] = (m[j + 4 * t] << 24) | (m[j + 4 * t + 1] << 16) | (m[j + 4 * t + 2] << 8) | m[j + 4 * t + 3];
      for (t = 16; t < 64; t++) {
        var x = W[t - 15], y = W[t - 2];
        var s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        var s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (t = 0; t < 64; t++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var t1 = (h + S1 + ((e & f) ^ (~e & g)) + K256[t] + W[t]) | 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var out = new Uint8Array(32);
    for (i = 0; i < 8; i++) { out[4 * i] = H[i] >>> 24; out[4 * i + 1] = (H[i] >>> 16) & 255; out[4 * i + 2] = (H[i] >>> 8) & 255; out[4 * i + 3] = H[i] & 255; }
    return out;
  }
  function hmac(key, msg) {
    if (!key.length) throw new Error('empty key'); // as the Kotlin side; the protocol never uses one
    if (key.length > 64) key = sha256(key);
    var ip = new Uint8Array(64), op = new Uint8Array(64);
    for (var i = 0; i < 64; i++) { var k = i < key.length ? key[i] : 0; ip[i] = k ^ 0x36; op[i] = k ^ 0x5c; }
    return sha256(concat(op, sha256(concat(ip, msg))));
  }
  function sha256Hex(s) { return hex(sha256(utf8(s))); }
  function hmacHex(key, s) { return hex(hmac(key, utf8(s))); }

  /* ---------------- X25519 (RFC 7748): TweetNaCl crypto_scalarmult, public domain ---------------- */
  // Field elements: 16 limbs of 16 bits in a Float64Array (exact in doubles). The ladder runs in slices
  // (job.step) so pairing never holds the TV's UI thread for the whole multiplication.
  function gf(init) { var r = new Float64Array(16); if (init) for (var i = 0; i < init.length; i++) r[i] = init[i]; return r; }
  var C121665 = gf([0xdb41, 1]);
  function car(o) {
    var c = 1, v;
    for (var i = 0; i < 16; i++) { v = o[i] + c + 65535; c = Math.floor(v / 65536); o[i] = v - c * 65536; }
    o[0] += c - 1 + 37 * (c - 1);
  }
  function sel(p, q, b) {
    var t, c = ~(b - 1);
    for (var i = 0; i < 16; i++) { t = c & (p[i] ^ q[i]); p[i] ^= t; q[i] ^= t; }
  }
  function pack(o, n) {
    var i, j, b, m = gf(), t = gf();
    for (i = 0; i < 16; i++) t[i] = n[i];
    car(t); car(t); car(t);
    for (j = 0; j < 2; j++) {
      m[0] = t[0] - 0xffed;
      for (i = 1; i < 15; i++) { m[i] = t[i] - 0xffff - ((m[i - 1] >> 16) & 1); m[i - 1] &= 0xffff; }
      m[15] = t[15] - 0x7fff - ((m[14] >> 16) & 1);
      b = (m[15] >> 16) & 1;
      m[14] &= 0xffff;
      sel(t, m, 1 - b);
    }
    for (i = 0; i < 16; i++) { o[2 * i] = t[i] & 0xff; o[2 * i + 1] = (t[i] >> 8) & 0xff; }
  }
  function unpack(o, n) { for (var i = 0; i < 16; i++) o[i] = n[2 * i] + (n[2 * i + 1] << 8); o[15] &= 0x7fff; }
  function fA(o, a, b) { for (var i = 0; i < 16; i++) o[i] = a[i] + b[i]; }
  function fZ(o, a, b) { for (var i = 0; i < 16; i++) o[i] = a[i] - b[i]; }
  var mt = new Float64Array(31);
  function fM(o, a, b) {
    var i, j, t = mt;
    for (i = 0; i < 31; i++) t[i] = 0;
    for (i = 0; i < 16; i++) for (j = 0; j < 16; j++) t[i + j] += a[i] * b[j];
    for (i = 0; i < 15; i++) t[i] += 38 * t[i + 16];
    for (i = 0; i < 16; i++) o[i] = t[i];
    car(o); car(o);
  }
  // job = X25519Job(n, p): step(units) -> true when done; result() -> Uint8Array(32). 255 ladder steps + 254 inversion steps.
  function X25519Job(n, p) {
    if (!n || !p || n.length !== 32 || p.length !== 32) throw new Error('x25519 input');
    var z = new Uint8Array(32), i;
    for (i = 0; i < 31; i++) z[i] = n[i];
    z[31] = (n[31] & 127) | 64; z[0] &= 248;
    this.z = z; this.x = gf(); unpack(this.x, p);
    this.a = gf([1]); this.b = gf(); this.c = gf(); this.d = gf([1]); this.e = gf(); this.f = gf();
    for (i = 0; i < 16; i++) this.b[i] = this.x[i];
    this.i = 254; this.inv = null; this.ia = 253; this.out = null;
  }
  X25519Job.prototype.step = function (units) {
    var a = this.a, b = this.b, c = this.c, d = this.d, e = this.e, f = this.f, x = this.x;
    while (units-- > 0 && !this.out) {
      if (this.i >= 0) {
        var r = (this.z[this.i >>> 3] >>> (this.i & 7)) & 1;
        sel(a, b, r); sel(c, d, r);
        fA(e, a, c); fZ(a, a, c); fA(c, b, d); fZ(b, b, d);
        fM(d, e, e); fM(f, a, a);
        fM(a, c, a); fM(c, b, e);
        fA(e, a, c); fZ(a, a, c);
        fM(b, a, a); fZ(c, d, f);
        fM(a, c, C121665);
        fA(a, a, d); fM(c, c, a);
        fM(a, d, f); fM(d, b, x);
        fM(b, e, e);
        sel(a, b, r); sel(c, d, r);
        this.i--;
        if (this.i < 0) { this.inv = gf(); for (var k = 0; k < 16; k++) this.inv[k] = c[k]; }
      } else if (this.ia >= 0) {
        fM(this.inv, this.inv, this.inv);
        if (this.ia !== 2 && this.ia !== 4) fM(this.inv, this.inv, c);
        this.ia--;
      } else {
        fM(a, a, this.inv);
        this.out = new Uint8Array(32);
        pack(this.out, a);
      }
    }
    return !!this.out;
  };
  X25519Job.prototype.result = function () { return this.out; };
  var BASE = new Uint8Array(32); BASE[0] = 9;
  function scalarMult(n, p) { var j = new X25519Job(n, p); j.step(1e9); return j.result(); }
  function x25519Public(sk) { return scalarMult(sk, BASE); }
  function isZero(b) { var acc = 0; for (var i = 0; i < b.length; i++) acc |= b[i]; return acc === 0; }
  // Runs a multiplication in slices of `units` with defer(fn) between them (setTimeout on the TV); cb(result).
  function scalarMultAsync(n, p, defer, cb, units) {
    var job = new X25519Job(n, p);
    (function go() { if (job.step(units || 24)) cb(job.result()); else defer(go); })();
  }

  /* ---------------- secure random ---------------- */
  var nodeCrypto = null;
  if (isNode) { try { nodeCrypto = require('crypto').webcrypto; } catch (e) { nodeCrypto = null; } }
  function rng() {
    var c = (root && (root.crypto || root.msCrypto)) || nodeCrypto;
    return c && typeof c.getRandomValues === 'function' ? c : null;
  }
  function hasRandom() { return !!rng(); }
  // Fails closed: without crypto.getRandomValues there is no pairing, no ids and no codes.
  function randomBytes(n) {
    var c = rng();
    if (!c) throw new Error('no_random');
    var b = new Uint8Array(n);
    c.getRandomValues(b);
    return b;
  }
  function randomHex(n) { return hex(randomBytes(n)); }
  // Uniform 000000-999999 (rejection sampling from 24 bits, no modulo bias), as the Kotlin side.
  function randomCode() {
    for (;;) {
      var b = randomBytes(3), v = (b[0] << 16) | (b[1] << 8) | b[2];
      if (v < 16000000) { var s = String(v % 1000000); while (s.length < 6) s = '0' + s; return s; }
    }
  }

  /* ---------------- strict JSON ---------------- */
  // Objects come back with a null prototype (a "__proto__" key is an ordinary key, never a prototype), numbers
  // with a fraction or exponent as {f: value} (never accepted where the protocol wants an integer).
  function Flt(v) { this.f = v; }
  function parseJson(s, maxDepth, maxChars) {
    if (typeof s !== 'string') throw PErr(CLOSE.BAD_MESSAGE, 'not text');
    if (s.length > maxChars) throw PErr(CLOSE.BAD_MESSAGE, 'too long');
    var pos = 0;
    function fail(w) { throw PErr(CLOSE.BAD_MESSAGE, 'json: ' + w); }
    function ws() { var ch; while (pos < s.length && ((ch = s.charAt(pos)) === ' ' || ch === '\t' || ch === '\n' || ch === '\r')) pos++; }
    function value(depth) {
      if (pos >= s.length) fail('end');
      var ch = s.charAt(pos);
      if (ch === '{') return obj(depth + 1);
      if (ch === '[') return arr(depth + 1);
      if (ch === '"') return str();
      if (ch === 't') return lit('true', true);
      if (ch === 'f') return lit('false', false);
      if (ch === 'n') return lit('null', null);
      if (ch === '-' || (ch >= '0' && ch <= '9')) return num();
      return fail('char');
    }
    function lit(w, v) { if (s.substr(pos, w.length) !== w) fail('literal'); pos += w.length; return v; }
    function obj(depth) {
      if (depth > maxDepth) fail('deep');
      pos++;
      var m = Object.create(null);
      ws();
      if (s.charAt(pos) === '}') { pos++; return m; }
      for (;;) {
        ws();
        if (s.charAt(pos) !== '"') fail('key');
        var k = str();
        if (own(m, k)) fail('duplicate key');
        ws();
        if (s.charAt(pos) !== ':') fail('colon');
        pos++; ws();
        m[k] = value(depth);
        ws();
        var ch = s.charAt(pos);
        if (ch === ',') { pos++; continue; }
        if (ch === '}') { pos++; return m; }
        fail('object');
      }
    }
    function arr(depth) {
      if (depth > maxDepth) fail('deep');
      pos++;
      var l = [];
      ws();
      if (s.charAt(pos) === ']') { pos++; return l; }
      for (;;) {
        ws();
        l.push(value(depth));
        ws();
        var ch = s.charAt(pos);
        if (ch === ',') { pos++; continue; }
        if (ch === ']') { pos++; return l; }
        fail('array');
      }
    }
    function hex4() {
      var h = s.substr(pos, 4);
      if (!/^[0-9a-fA-F]{4}$/.test(h)) fail('escape');
      pos += 4;
      return parseInt(h, 16);
    }
    function str() {
      pos++;
      var out = '', start = pos, ch, c;
      for (;;) {
        if (pos >= s.length) fail('string');
        ch = s.charAt(pos); c = s.charCodeAt(pos);
        if (ch === '"') { out += s.substring(start, pos); pos++; return out; }
        if (c < 0x20) fail('control');
        if (ch !== '\\') { pos++; continue; }
        out += s.substring(start, pos);
        pos++;
        if (pos >= s.length) fail('escape');
        ch = s.charAt(pos++);
        if (ch === '"' || ch === '\\' || ch === '/') out += ch;
        else if (ch === 'b') out += '\b';
        else if (ch === 'f') out += '\f';
        else if (ch === 'n') out += '\n';
        else if (ch === 'r') out += '\r';
        else if (ch === 't') out += '\t';
        else if (ch === 'u') {
          var cp = hex4();
          if (cp >= 0xd800 && cp <= 0xdbff) {
            if (s.charAt(pos) !== '\\' || s.charAt(pos + 1) !== 'u') fail('surrogate');
            pos += 2;
            var lo = hex4();
            if (lo < 0xdc00 || lo > 0xdfff) fail('surrogate');
            out += String.fromCharCode(cp, lo);
          } else if (cp >= 0xdc00 && cp <= 0xdfff) fail('surrogate');
          else out += String.fromCharCode(cp);
        } else fail('escape');
        start = pos;
      }
    }
    function num() {
      var start = pos, integer = true;
      if (s.charAt(pos) === '-') pos++;
      var ch = s.charAt(pos);
      if (ch === '0') pos++;
      else if (ch >= '1' && ch <= '9') { while (pos < s.length && /[0-9]/.test(s.charAt(pos))) pos++; }
      else fail('number');
      if (s.charAt(pos) === '.') {
        integer = false; pos++;
        if (!/[0-9]/.test(s.charAt(pos))) fail('number');
        while (pos < s.length && /[0-9]/.test(s.charAt(pos))) pos++;
      }
      ch = s.charAt(pos);
      if (ch === 'e' || ch === 'E') {
        integer = false; pos++;
        ch = s.charAt(pos);
        if (ch === '+' || ch === '-') pos++;
        if (!/[0-9]/.test(s.charAt(pos))) fail('number');
        while (pos < s.length && /[0-9]/.test(s.charAt(pos))) pos++;
      }
      var tok = s.substring(start, pos);
      if (tok.length > 24) fail('number');
      var v = +tok;
      if (!isFinite(v)) fail('number');
      // An integer token that fits a signed 64-bit integer is an integer (as Kotlin's Long); others are not.
      var digits = tok.replace('-', '');
      if (integer && (digits.length < 19 || (digits.length === 19 && digits <= '9223372036854775807'))) return v;
      return new Flt(v);
    }
    ws();
    var v = value(0);
    ws();
    if (pos !== s.length) fail('trailing');
    return v;
  }
  function isObj(v) { return v !== null && typeof v === 'object' && !(v instanceof Flt) && Object.prototype.toString.call(v) !== '[object Array]'; }
  function isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }

  /* ---------------- value checks ---------------- */
  var BAD_TEXT = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/;
  var LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(^|[^\ud800-\udbff])[\udc00-\udfff]/;
  function cleanText(s) { return typeof s === 'string' && !BAD_TEXT.test(s) && !LONE.test(s); }
  function blank(s) { return /^\s*$/.test(s); }
  function str(v, min, max) { return typeof v === 'string' && v.length >= min && v.length <= max && cleanText(v); }
  function nameOk(v) { return str(v, 1, L.NAME_MAX) && !blank(v); }
  // Same rule as js/core/transfer.js idOk(), plus clean text: never a URL, no whitespace, quotes, angle brackets, backslash.
  function idOk(v) {
    return typeof v === 'string' && v.length > 0 && v.length <= L.ID_MAX && RESERVED.indexOf(v) < 0 &&
      !/[\s\x00-\x1f\x7f"'<>\\`]/.test(v) && v.indexOf('://') < 0 && cleanText(v);
  }
  var IMG_RE = /^https:\/\/image\.tmdb\.org\/t\/p\/w[0-9]{2,3}\/[A-Za-z0-9_-]{1,64}\.(jpg|png)$/;
  function imgOk(v) { return typeof v === 'string' && v.length <= L.IMG_MAX && IMG_RE.test(v); }
  function intIn(v, a, b) { return isInt(v) && v >= a && v <= b; }

  /* ---------------- envelope ---------------- */
  var HANDSHAKE = { hello: 1, pc: 1, pt: 1, pr: 1, error: 1 };
  var ENV_KEYS = { t: 1, c: 1, p: 1, m: 1 };
  // Strict decode of one message. Throws an Error with .close (the close code to use).
  function decode(text) {
    if (typeof text !== 'string') throw PErr(CLOSE.BAD_MESSAGE, 'binary');
    if (text.length > L.MAX_MESSAGE_CHARS) throw PErr(CLOSE.BAD_MESSAGE, 'message too big');
    var o = parseJson(text, 2, L.MAX_MESSAGE_CHARS);
    if (!isObj(o)) throw PErr(CLOSE.BAD_MESSAGE, 'envelope: not an object');
    for (var k in o) if (!own(ENV_KEYS, k)) throw PErr(CLOSE.BAD_MESSAGE, 'envelope: unknown key');
    var t = o.t, c = o.c, p = o.p, m = o.m;
    if (typeof t !== 'string' || !/^[a-z_]{1,16}$/.test(t)) throw PErr(CLOSE.BAD_MESSAGE, 'envelope: type');
    if (!isInt(c)) throw PErr(CLOSE.BAD_MESSAGE, 'envelope: counter');
    if (c < 0 || c > L.COUNTER_MAX) throw PErr(CLOSE.BAD_COUNTER, 'envelope: counter range');
    if (typeof p !== 'string') throw PErr(CLOSE.BAD_MESSAGE, 'envelope: payload must be a string');
    if (p.length > L.MAX_PAYLOAD_CHARS) throw PErr(CLOSE.BAD_MESSAGE, 'payload too big');
    if (c === 0) {
      if (own(o, 'm')) throw PErr(CLOSE.BAD_MESSAGE, 'handshake with MAC');
      if (!own(HANDSHAKE, t)) throw PErr(CLOSE.BAD_MESSAGE, 'unauthenticated ' + t);
    } else {
      if (!isHex(m, 64)) throw PErr(CLOSE.BAD_MESSAGE, 'envelope: MAC');
      if (own(HANDSHAKE, t)) throw PErr(CLOSE.BAD_MESSAGE, 'handshake type with counter');
    }
    var payload = parseJson(p, L.MAX_DEPTH, L.MAX_PAYLOAD_CHARS);
    if (!isObj(payload)) throw PErr(CLOSE.BAD_MESSAGE, 'payload: not an object');
    return { t: t, c: c, p: p, m: c ? m : null, payload: payload };
  }
  function handshake(t, payload) { return JSON.stringify({ t: t, c: 0, p: JSON.stringify(payload) }); }
  function macInput(sid, dir, c, t, p) { return 'itv1|' + sid + '|' + dir + '|' + c + '|' + t + '|' + p; }
  function mac(token, sid, dir, c, t, p) { return hmacHex(token, macInput(sid, dir, c, t, p)); }
  function authenticated(token, sid, dir, c, t, payload) {
    var p = JSON.stringify(payload);
    if (p.length > L.MAX_PAYLOAD_CHARS) throw new Error('payload too big');
    return JSON.stringify({ t: t, c: c, p: p, m: mac(token, sid, dir, c, t, p) });
  }
  function verify(token, sid, dir, e) { return !!e.m && safeEq(mac(token, sid, dir, e.c, e.t, e.p), e.m); }

  /* ---------------- pairing math (protocol 3.2) ---------------- */
  function sid(nT, nP) { return sha256Hex('itv-sid-v1|' + nT + '|' + nP).substring(0, 32); }
  function h0(tvId, phoneId, pkT, pkP, nT, nP) { return sha256Hex('itv-pair-v1|' + tvId + '|' + phoneId + '|' + pkT + '|' + pkP + '|' + nT + '|' + nP); }
  function commit(side, i, digit, h, rHex) { return hmacHex(unhex(rHex), 'itv-pair-v1|commit|' + side + '|' + i + '|' + digit + '|' + h); }
  function deriveToken(shared, h, code) { return hmac(shared, utf8('itv-pair-v1|token|' + h + '|' + code)); }

  /* ---------------- schemas (messages the phone sends) ---------------- */
  function keys(p, req, opt) {
    var i;
    for (i = 0; i < req.length; i++) if (!own(p, req[i])) return 'missing ' + req[i];
    for (var k in p) if (req.indexOf(k) < 0 && (!opt || opt.indexOf(k) < 0)) return 'unexpected key';
    return null;
  }
  // Handshake payloads from the phone. Returns null when valid, else a short reason.
  function checkHandshake(t, p) {
    var e;
    if (t === 'hello') {
      if (!isInt(p.v)) return 'bad v';
      if (p.mode === 'pair') e = keys(p, ['v', 'mode', 'tv', 'phone', 'name', 'pk', 'n']);
      else if (p.mode === 'resume') e = keys(p, ['v', 'mode', 'tv', 'phone', 'name', 'n']);
      else return 'bad mode';
      if (e) return e;
      if (!isHex(p.tv, 32) || !isHex(p.phone, 32)) return 'bad id';
      if (!nameOk(p.name)) return 'bad name';
      if (!isHex(p.n, 32)) return 'bad nonce';
      if (p.mode === 'pair' && !isHex(p.pk, 64)) return 'bad public key';
      return null;
    }
    if (t === 'pc') return keys(p, ['i', 'c']) || (intIn(p.i, 0, 5) && isHex(p.c, 64) ? null : 'bad pc');
    if (t === 'pr') return keys(p, ['i', 'r']) || (intIn(p.i, 0, 5) && isHex(p.r, 32) ? null : 'bad pr');
    if (t === 'error') {
      e = keys(p, ['code'], ['retry', 'max']);
      if (e) return e;
      if (!inList(HANDSHAKE_ERRORS, p.code)) return 'bad error code';
      if (own(p, 'retry') && !intIn(p.retry, 0, 3600)) return 'bad retry';
      if (own(p, 'max') && !intIn(p.max, 1, 1000)) return 'bad max';
      return null;
    }
    return 'unexpected ' + t; // 'pt' only goes TV to phone
  }
  // Operation payloads from the phone (authenticated). 'unknown_op' for a type this version does not define.
  function checkOp(t, p) {
    if (t === 'auth' || t === 'get' || t === 'hb') return keys(p, []);
    if (t === 'key') return keys(p, ['k']) || (inList(KEYS, p.k) ? null : 'key not allowed');
    if (t === 'text') return keys(p, ['s'], ['submit']) || (!str(p.s, 0, L.TEXT_MAX) ? 'bad text' : own(p, 'submit') && typeof p.submit !== 'boolean' ? 'bad submit' : null);
    if (t === 'search') return keys(p, ['q']) || (str(p.q, 1, L.QUERY_MAX) && !blank(p.q) ? null : 'bad query');
    if (t === 'play') return keys(p, ['id']) || (idOk(p.id) ? null : 'bad id');
    if (t === 'fav' || t === 'mylist') return keys(p, ['id', 'on']) || (idOk(p.id) && typeof p.on === 'boolean' ? null : 'bad id/on');
    return 'unknown_op';
  }

  /* ---------------- outbound payloads (TV to phone) ---------------- */
  // Provider text made safe for the wire: no controls / bidi overrides / lone surrogates, at most `max`
  // characters, and never anything that looks like an address (a title could be a URL in a bad playlist).
  function clip(s, max) {
    s = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ')
      .replace(/[\ud800-\udbff](?![\udc00-\udfff])/g, '').replace(/(^|[^\ud800-\udbff])[\udc00-\udfff]/g, '$1')
      .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    if (s.length > max) s = s.slice(0, max).replace(/[\ud800-\udbff]$/, '');
    if (/:\/\/|^\w+:\/\//.test(s) || /\b(?:https?|rtmp|rtsp|udp|ftp)\:/i.test(s)) return '';
    return s;
  }
  // results payload: at most RESULTS_MAX unique, valid items and never over the payload limit.
  function resultsPayload(q, items) {
    var out = [], seen = Object.create(null);
    for (var i = 0; i < items.length && out.length < L.RESULTS_MAX; i++) {
      var it = items[i];
      if (!it || !idOk(it.id) || seen[it.id] || !inList(['live', 'movie', 'series', 'episode'], it.k)) continue;
      var title = clip(it.title, L.TITLE_MAX);
      if (!title) continue;
      var o = { id: it.id, k: it.k, title: title };
      if (intIn(it.y, 1900, 2100)) o.y = it.y;
      if (imgOk(it.img)) o.img = it.img;
      seen[it.id] = 1;
      out.push(o);
    }
    var p = { q: clip(q, L.QUERY_MAX), items: out };
    while (JSON.stringify(p).length > L.MAX_PAYLOAD_CHARS && out.length) out.pop();
    return p;
  }

  /* ---------------- rate limits (protocol section 7) ---------------- */
  var CLASSES = { key: [20, 10], text: [3, 1], act: [5, 1], misc: [5, 1] };
  function classOf(t) { return t === 'key' ? 'key' : t === 'text' || t === 'search' ? 'text' : t === 'play' || t === 'fav' || t === 'mylist' ? 'act' : 'misc'; }
  function RateLimiter(now) { this.now = now; this.b = {}; this.drops = []; }
  RateLimiter.prototype.take = function (t) {
    var cls = classOf(t), cfg = CLASSES[cls], n = this.now(), b = this.b[cls];
    if (!b) b = this.b[cls] = { tokens: cfg[0], at: n };
    if (n > b.at) { b.tokens = Math.min(cfg[0], b.tokens + (n - b.at) * cfg[1] / 1000); b.at = n; }
    if (b.tokens >= 1) { b.tokens -= 1; return true; }
    this.drops.push(n);
    while (this.drops.length && n - this.drops[0] > 10000) this.drops.shift();
    return false;
  };
  RateLimiter.prototype.abusive = function () { return this.drops.length > 50; };

  /* ---------------- persisted TV data (one per TV, outside every profile) ---------------- */
  // Store key 'companion': {on, addr, tvId, phones: [{id, name, token, pairedAt, lastSeen, addr}], fails, lockUntil}.
  // Every field has a default, so a TV that never used the companion (or older data) loads cleanly.
  var STORE_KEY = 'companion';
  function cleanData(v) {
    var d = { on: false, addr: '', tvId: '', phones: [], fails: 0, lockUntil: 0 };
    if (!v || typeof v !== 'object') return d;
    d.on = v.on === true;
    d.addr = typeof v.addr === 'string' && v.addr.length <= 40 ? v.addr : '';
    d.tvId = isHex(v.tvId, 32) ? v.tvId : '';
    d.fails = intIn(v.fails, 0, 100) ? v.fails : 0;
    d.lockUntil = isInt(v.lockUntil) && v.lockUntil > 0 ? v.lockUntil : 0;
    if (isArr(v.phones)) v.phones.forEach(function (p) {
      if (!p || !isHex(p.id, 32) || !isHex(p.token, 64) || !nameOk(p.name) || d.phones.length >= L.MAX_PHONES) return;
      for (var i = 0; i < d.phones.length; i++) if (d.phones[i].id === p.id) return;
      d.phones.push({ id: p.id, name: p.name, token: p.token, pairedAt: isInt(p.pairedAt) ? p.pairedAt : 0, lastSeen: isInt(p.lastSeen) ? p.lastSeen : 0,
        addr: typeof p.addr === 'string' && p.addr.length <= 40 ? p.addr : '' });
    });
    return d;
  }
  function Data(store) { this.store = store; this.d = cleanData(store.get(STORE_KEY, null)); }
  Data.prototype.save = function () { this.store.set(STORE_KEY, this.d); };
  Data.prototype.tvId = function () { if (!this.d.tvId) { this.d.tvId = randomHex(16); this.save(); } return this.d.tvId; };
  Data.prototype.phone = function (id) { for (var i = 0; i < this.d.phones.length; i++) if (this.d.phones[i].id === id) return this.d.phones[i]; return null; };
  Data.prototype.putPhone = function (p) {
    var list = this.d.phones.filter(function (x) { return x.id !== p.id; });
    list.unshift(p);
    // Oldest (least recently seen) phones go first when the list is full.
    if (list.length > L.MAX_PHONES) list = list.slice(0, 1).concat(list.slice(1).sort(function (a, b) { return b.lastSeen - a.lastSeen; }).slice(0, L.MAX_PHONES - 1));
    this.d.phones = list; this.save();
  };
  Data.prototype.removePhone = function (id) { this.d.phones = this.d.phones.filter(function (x) { return x.id !== id; }); this.save(); };
  // The phone to resume with at this address: the last one seen there, else the last one seen anywhere.
  Data.prototype.resumePhone = function (addr) {
    var best = null, any = null;
    this.d.phones.forEach(function (p) {
      if (p.addr === addr && (!best || p.lastSeen > best.lastSeen)) best = p;
      if (!any || p.lastSeen > any.lastSeen) any = p;
    });
    return best || any;
  };
  // Pairing lockout, persisted so a restart does not reset it: 5 failures lock pairing for 60 s.
  Data.prototype.lockedFor = function (now) { return Math.max(0, this.d.lockUntil - now); };
  Data.prototype.fail = function (now) {
    this.d.fails++;
    if (this.d.fails >= L.PAIR_TRIES) { this.d.fails = 0; this.d.lockUntil = now + L.PAIR_LOCK_MS; }
    this.save();
  };
  Data.prototype.success = function () { if (this.d.fails) { this.d.fails = 0; this.save(); } };

  // The 6-digit code on the TV: a new one every 2 minutes and after every pairing attempt (single use).
  function Codes(now, gen) { this.now = now; this.gen = gen || randomCode; this.code = ''; this.until = 0; }
  Codes.prototype.current = function () {
    var n = this.now();
    if (!this.code || n >= this.until) { this.code = this.gen(); this.until = n + L.CODE_VALID_MS; }
    return { code: this.code, left: this.until - n };
  };
  Codes.prototype.rotate = function () { this.code = ''; };

  /* ---------------- phone address ---------------- */
  // "IP:port" typed on the TV. IPv4 private LAN ranges only (10/8, 172.16/12, 192.168/16, link-local 169.254/16)
  // and the loopback (127/8, "localhost") for tests. Returns {ok, host, port} or {ok: false, error: format|public|port}.
  function parseAddress(s) {
    s = String(s == null ? '' : s).replace(/\s+/g, '');
    var m = /^((?:\d{1,3}\.){3}\d{1,3}|localhost)(?::(\d{1,5}))?$/i.exec(s);
    if (!m) return { ok: false, error: 'format' };
    var host = m[1].toLowerCase(), port = m[2] ? +m[2] : L.DEFAULT_PORT;
    if (m[2] && (/^0\d/.test(m[2]) || port < 1 || port > 65535)) return { ok: false, error: 'port' };
    if (host !== 'localhost') {
      var o = host.split('.');
      for (var i = 0; i < 4; i++) if (+o[i] > 255 || (o[i].length > 1 && o[i].charAt(0) === '0')) return { ok: false, error: 'format' };
      var a = +o[0], b = +o[1];
      var priv = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a === 127;
      if (!priv) return { ok: false, error: 'public' };
      if (+o[3] === 255 || (a !== 127 && +o[3] === 0)) return { ok: false, error: 'format' }; // broadcast / network address
    }
    return { ok: true, host: host, port: port, text: host + ':' + port };
  }

  /* ---------------- TV session (one WebSocket connection) ---------------- */
  // o: {tvId, tvName, mode: 'pair'|'resume', phone: {id, name, token: Uint8Array} (resume), sk: Uint8Array and
  //     pkT: hex (pair), nT, rT: [6 hex] (tests), codes: Codes, data: Data, now(), random(n), mul(sk, pk, cb),
  //     send(text), close(code, reason), host: Ops-like {op(t, p, reply, ctx), state()}, on(event, info)}
  // Events: 'phone' {name} (pairing hello), 'rounds', 'paired' {phone}, 'active' {phone}, 'failed' {code}, 'closed'.
  function Session(o) {
    this.o = o;
    this.st = 'new';
    this.out = 0; this.inc = 0;
    this.nT = o.nT || hex(o.random(16));
    this.limiter = new RateLimiter(o.now);
    this.lastRx = this.lastTx = this.startedAt = o.now();
    this.stateText = '';
    this.round = 0; this.cp = []; this.rT = o.rT || null; this.code = '';
    this.phone = null; this.token = null; this.sid = '';
  }
  Session.prototype.emit = function (ev, info) { if (this.o.on) this.o.on(ev, info || {}); };
  Session.prototype.sendRaw = function (text) { this.lastTx = this.o.now(); this.o.send(text); };
  Session.prototype.start = function () {
    var o = this.o;
    this.st = 'hello';
    this.startedAt = this.lastRx = o.now();
    if (o.mode === 'resume') this.sendRaw(handshake('hello', { v: L.VERSION, mode: 'resume', tv: o.tvId, phone: o.phone.id, name: o.tvName, n: this.nT }));
    else this.sendRaw(handshake('hello', { v: L.VERSION, mode: 'pair', tv: o.tvId, name: o.tvName, pk: o.pkT, n: this.nT }));
  };
  Session.prototype.pairingStarted = function () { return this.o.mode === 'pair' && (this.st === 'rounds' || this.st === 'derive' || this.st === 'auth'); };
  // Ends the attempt locally: error message (handshake) and close. A pairing attempt that ends this way counts as a failure.
  Session.prototype.end = function (close, errCode, extra) {
    if (this.st === 'closed') return;
    if (errCode) { var p = { code: errCode }; if (extra) for (var k in extra) if (own(extra, k)) p[k] = extra[k]; try { this.sendRaw(handshake('error', p)); } catch (e) { /* closing anyway */ } }
    this.finishAttempt(close);
    this.st = 'closed';
    this.o.close(close, errCode || '');
    this.emit('failed', { code: close });
  };
  Session.prototype.finishAttempt = function (close) {
    if (this.o.mode !== 'pair') return;
    var counted = this.pairingStarted() || close === CLOSE.PAIR_FAILED;
    if (counted && this.st !== 'active') this.o.data.fail(this.o.now());
    if (this.code || counted) this.o.codes.rotate(); // a code is used once, whatever the outcome
    this.code = '';
  };
  // The phone closed the socket (or it dropped).
  Session.prototype.transportClosed = function (code) {
    if (this.st === 'closed') return;
    this.finishAttempt(code);
    this.st = 'closed';
    this.emit('closed', { code: code });
  };
  Session.prototype.receive = function (text) {
    if (this.st === 'closed') return;
    this.lastRx = this.o.now();
    var e;
    try { e = decode(text); } catch (err) { this.end(err.close || CLOSE.BAD_MESSAGE, null); return; }
    try {
      if (e.c === 0) this.onHandshake(e); else this.onAuthenticated(e);
    } catch (err2) { this.end(err2.close || CLOSE.BAD_MESSAGE, null); }
  };
  Session.prototype.onHandshake = function (e) {
    var o = this.o, p = e.payload;
    if (this.st === 'active' || ((this.st === 'auth' || this.st === 'derive') && e.t !== 'error')) throw PErr(CLOSE.BAD_MESSAGE, 'handshake after hello');
    // The version is checked before anything else so a newer phone gets a clean answer.
    if (e.t === 'hello' && isInt(p.v) && p.v !== L.VERSION) { this.end(CLOSE.BAD_VERSION, 'bad_version', { max: L.VERSION }); return; }
    var bad = checkHandshake(e.t, p);
    if (bad) { this.end(CLOSE.BAD_MESSAGE, 'bad_message'); return; }
    if (e.t === 'error') {
      // The phone refused; it closes next. Its pair_failed is a failed attempt for this TV too.
      if (p.code === 'pair_failed' && this.o.mode === 'pair' && this.st === 'code') this.st = 'rounds'; // counts as a failed attempt
      // pair_locked carries how long the phone stays locked (seconds); the link waits that long, then retries.
      var retryMs = p.code === 'pair_locked' ? (own(p, 'retry') ? p.retry * 1000 : L.PAIR_LOCK_MS) : 0;
      this.emit('phoneError', { code: p.code, retry: retryMs });
      var close = { unknown_pairing: CLOSE.UNKNOWN_PAIRING, pair_failed: CLOSE.PAIR_FAILED, pair_locked: CLOSE.PAIR_LOCKED, pair_expired: CLOSE.PAIR_EXPIRED,
        bad_version: CLOSE.BAD_VERSION, busy: CLOSE.BUSY }[p.code] || CLOSE.BAD_MESSAGE;
      this.finishAttempt(close);
      this.st = 'closed';
      o.close(close, 'phone: ' + p.code);
      this.emit('failed', { code: close, phone: true, retry: retryMs });
      return;
    }
    if (e.t === 'hello') {
      if (this.st !== 'hello' || p.mode !== o.mode || p.tv !== o.tvId) throw PErr(CLOSE.BAD_MESSAGE, 'hello');
      if (o.mode === 'resume' && p.phone !== o.phone.id) throw PErr(CLOSE.BAD_MESSAGE, 'other phone');
      this.sid = sid(this.nT, p.n);
      if (o.mode === 'resume') {
        this.phone = { id: o.phone.id, name: p.name };
        this.token = o.phone.token;
        this.st = 'auth'; this.authAt = o.now();
        this.sendAuth('auth', {});
        return;
      }
      var left = o.data.lockedFor(o.now());
      if (left > 0) { this.end(CLOSE.PAIR_LOCKED, 'pair_locked', { retry: Math.min(3600, Math.ceil(left / 1000)) }); return; }
      this.phone = { id: p.phone, name: p.name };
      this.pkP = p.pk;
      this.h0 = h0(o.tvId, p.phone, o.pkT, p.pk, this.nT, p.n);
      this.st = 'code'; this.helloAt = o.now();
      this.emit('phone', { name: p.name });
      return;
    }
    if (o.mode !== 'pair' || (this.st !== 'code' && this.st !== 'rounds')) throw PErr(CLOSE.BAD_MESSAGE, 'unexpected ' + e.t);
    var i = p.i;
    if (e.t === 'pc') {
      if (i !== this.round || this.cp[i]) throw PErr(CLOSE.BAD_MESSAGE, 'pc order');
      if (i === 0) {
        // The code shown when the first commitment arrived is the one used for this attempt.
        this.code = o.codes.current().code;
        this.st = 'rounds';
        this.emit('rounds');
      }
      this.cp[i] = p.c;
      this.stepAt = o.now();
      var r = this.rT ? this.rT[i] : hex(o.random(16));
      this.sendRaw(handshake('pt', { i: i, c: commit('T', i, this.code.charAt(i), this.h0, r), r: r }));
      return;
    }
    // pr
    if (this.st !== 'rounds' || i !== this.round || !this.cp[i]) throw PErr(CLOSE.BAD_MESSAGE, 'pr order');
    this.stepAt = o.now();
    if (!safeEq(commit('P', i, this.code.charAt(i), this.h0, p.r), this.cp[i])) { this.end(CLOSE.PAIR_FAILED, 'pair_failed'); return; }
    this.round++;
    if (this.round < 6) return;
    this.st = 'derive';
    var self = this, pk;
    try { pk = unhex(this.pkP); } catch (x) { this.end(CLOSE.PAIR_FAILED, 'pair_failed'); return; }
    o.mul(o.sk, pk, function (shared) {
      if (self.st !== 'derive') return;
      if (!shared || isZero(shared)) { self.end(CLOSE.PAIR_FAILED, 'pair_failed'); return; } // low-order key
      self.token = deriveToken(shared, self.h0, self.code);
      for (var k = 0; k < shared.length; k++) shared[k] = 0;
      self.st = 'auth'; self.authAt = o.now();
      self.sendAuth('auth', {});
    });
  };
  Session.prototype.sendAuth = function (t, payload) {
    if (this.out >= L.COUNTER_MAX) { this.end(CLOSE.BAD_COUNTER, null); return 0; }
    var c = ++this.out;
    this.sendRaw(authenticated(this.token, this.sid, 'T', c, t, payload));
    return c;
  };
  Session.prototype.onAuthenticated = function (e) {
    var o = this.o;
    if (!this.token || (this.st !== 'auth' && this.st !== 'active')) throw PErr(CLOSE.BAD_MESSAGE, 'unexpected authenticated message');
    // MAC first (constant time), then the counter: exactly last + 1.
    if (!verify(this.token, this.sid, 'P', e)) {
      if (this.st === 'auth' && o.mode === 'pair') { this.end(CLOSE.PAIR_FAILED, 'pair_failed'); return; }
      throw PErr(CLOSE.BAD_MAC, 'bad mac');
    }
    if (e.c !== this.inc + 1) throw PErr(CLOSE.BAD_COUNTER, 'counter');
    this.inc = e.c;
    if (this.st === 'auth') {
      if (e.t !== 'auth' || checkOp('auth', e.payload)) throw PErr(CLOSE.BAD_MESSAGE, 'first message must be auth');
      this.st = 'active';
      var tok = this.token;
      if (o.mode === 'pair') {
        o.data.success();
        this.finishAttempt(0);
        this.emit('paired', { phone: { id: this.phone.id, name: this.phone.name, token: hex(tok) } });
      }
      this.emit('active', { phone: this.phone });
      this.sendState(true);
      return;
    }
    if (e.t === 'auth') throw PErr(CLOSE.BAD_MESSAGE, 'second auth');
    // Counted against the limits only now (MAC and counter verified).
    if (!this.limiter.take(e.t)) {
      if (this.limiter.abusive()) { this.end(CLOSE.RATE_ABUSE, null); return; }
      if (e.t !== 'hb') this.res(e.c, 'rate_limited');
      return;
    }
    var bad = checkOp(e.t, e.payload);
    if (bad) { this.res(e.c, bad === 'unknown_op' ? 'unknown_op' : 'bad_request'); return; }
    if (e.t === 'hb') return;
    if (e.t === 'get') { this.sendState(true); return; }
    var self = this, to = e.c, answered = 0;
    var reply = function (code, extra) {
      if (self.st !== 'active') return;
      if (answered) return; // one answer per operation
      answered = code || 'ok';
      self.res(to, code || null);
      if (!code && extra && extra.results) self.sendAuth('results', resultsPayload(extra.results.q, extra.results.items));
      self.sendState(false);
    };
    try { o.host.op(e.t, e.payload, reply, { phone: this.phone }); } catch (err) { reply('failed'); }
  };
  Session.prototype.res = function (to, code) {
    var p = { to: to, ok: !code };
    if (code) p.code = inList(RES_CODES, code) ? code : 'failed';
    this.sendAuth('res', p);
  };
  // TV state to the phone: right after authentication, then on change (checked by tick, at most 4 a second).
  Session.prototype.sendState = function (force) {
    if (this.st !== 'active' || !this.o.host.state) return;
    var s = this.o.host.state();
    var p = { screen: inList(SCREENS, s.screen) ? s.screen : 'other', field: inList(['none', 'text', 'search', 'number', 'password'], s.field) ? s.field : 'none',
      playing: clip(s.playing, L.TITLE_MAX), kids: !!s.kids };
    var txt = JSON.stringify(p), n = this.o.now();
    if (!force && (txt === this.stateText || n - (this.stateAt || 0) < 250)) return;
    this.stateText = txt; this.stateAt = n;
    this.sendAuth('state', p);
  };
  // Timers: call about once a second. Returns nothing; ends the session when a limit passed.
  Session.prototype.tick = function () {
    if (this.st === 'closed') return;
    var n = this.o.now();
    if (this.st === 'hello' && n - this.startedAt > L.HELLO_TIMEOUT_MS) return this.end(CLOSE.HANDSHAKE_TIMEOUT, null);
    if ((this.st === 'code' || this.st === 'rounds' || this.st === 'derive') && n - this.helloAt > L.PAIR_TOTAL_MS) return this.end(CLOSE.PAIR_EXPIRED, 'pair_expired');
    if (this.st === 'rounds' && n - this.stepAt > L.PAIR_STEP_MS) return this.end(CLOSE.PAIR_EXPIRED, 'pair_expired');
    if (this.st === 'auth' && n - this.authAt > L.AUTH_TIMEOUT_MS) return this.end(CLOSE.HANDSHAKE_TIMEOUT, null);
    if (this.st !== 'active') return;
    if (n - this.lastRx > L.IDLE_MS) return this.end(CLOSE.IDLE, null);
    this.sendState(false);
    // The phone only answers: it sends hb in reply to ours. So hb goes out after 30 s without sending anything,
    // and also after 30 s without hearing from the phone (repeated every 30 s while it stays silent), even when
    // state messages keep lastTx fresh; otherwise a TV user browsing would end a healthy session at IDLE_MS.
    if (n - this.lastTx >= L.HEARTBEAT_MS || n - Math.max(this.lastRx, this.hbAt || 0) >= L.HEARTBEAT_MS) {
      this.hbAt = n;
      this.sendAuth('hb', {});
    }
  };

  /* ---------------- Ops: phone operations on the app ---------------- */
  // app: the app shell (js/app.js); ui: the screen adapter from js/ui/companion-ui.js:
  //   ui.modal() -> '' | 'pin' | 'prompt' | 'menu'
  //   ui.target() -> null | {kind: 'search'|'prompt'|'input'|'pin', secret, apply(text, submit)}
  //   ui.field() -> 'none'|'text'|'search'|'number'|'password'
  //   ui.toast(key, vars)
  // Screens a phone may not act on (setup, profiles, settings): only Back and Home there, and text into a field
  // the TV user focused (never submitted from the phone). Profiles and the setup screens refuse everything.
  // Fields a phone may never type into: the link is signed, not encrypted, so secret text would cross the
  // Wi-Fi in clear and a confirmation after it arrived would be too late. Subscription fields count as secret
  // even when they are not password inputs: the username is half a login and M3U / EPG links commonly carry
  // the username and password inside the link itself. The source name and the server address stay typeable.
  var SECRET_INPUTS = { f_user: 1, f_url: 1, f_epgUrl: 1 };
  function secretField(id, type) { return type === 'password' || own(SECRET_INPUTS, id); }
  var NO_OPS = { profiles: 1, profileEdit: 1, welcome: 1 };
  var NO_KEYS = { settings: 1, source: 1, transfer: 1, health: 1 };
  var SCREEN_OF = { home: 'home', live: 'live', guide: 'guide', movies: 'movies', series: 'series', search: 'search', mylist: 'mylist',
    detail: 'detail', player: 'player', settings: 'settings', profiles: 'profiles', profileEdit: 'profiles' };
  function Ops(app, ui) { this.app = app; this.ui = ui; }
  Ops.PROTECTED = { settings: 1, source: 1, transfer: 1, health: 1, profiles: 1, profileEdit: 1, welcome: 1, insights: 1, sportsguide: 1 };
  Ops.prototype.topName = function () { var t = this.app.top(); return t ? t.name : ''; };
  // Runs fn as the phone: app.go refuses protected screens and app.requirePin refuses (no PIN dialog) while it runs.
  Ops.prototype.act = function (fn) {
    var app = this.app;
    app.companionActing = true; app.companionRefused = '';
    try { fn(); } finally { app.companionActing = false; }
    var r = app.companionRefused; app.companionRefused = '';
    return r === 'pin' ? 'pin_required' : r ? 'busy' : null;
  };
  // An id from the phone, resolved in this TV's catalog under the current profile's rules.
  Ops.prototype.resolve = function (id) {
    var app = this.app, it = app.catalog.get(id);
    if (!it || it.unavailable || it.id !== id) return { code: 'not_found' };
    if (app.isBlocked(it)) return { code: app.isKids() ? 'kids_blocked' : app.lib.hasPin() ? 'pin_required' : 'not_found' };
    return { item: it };
  };
  Ops.prototype.op = function (t, p, reply, ctx) {
    var app = this.app, ui = this.ui, name = this.topName(), self = this;
    if (own(NO_OPS, name)) return reply('busy');
    var modal = ui.modal();
    if (t === 'key') {
      if (modal === 'pin') return reply('pin_required');
      // Keys could spell a secret out letter by letter on the TV keyboard: only Back (leaving) is allowed.
      var kt = ui.target();
      if (kt && kt.secret && p.k !== 'BACK') { ui.toast('cp.secretBlocked'); return reply('secret_blocked'); }
      if (own(NO_KEYS, name) && p.k !== 'BACK' && p.k !== 'HOME') { ui.toast('cp.onTv'); return reply('busy'); }
      if (p.k === 'HOME') {
        if (modal || !app.catalog.count()) return reply('busy');
        return reply(this.act(function () { app.go('home'); }));
      }
      return reply(this.act(function () { app.remoteKey(p.k); }));
    }
    if (t === 'text') {
      var tg = ui.target();
      if (!tg) return reply('no_field');
      if (tg.kind === 'pin') return reply('pin_required');
      // Secret text is refused outright, before anything is applied: it already crossed the Wi-Fi in clear
      // to get here, so the phone refuses first and this is the defensive second lock (secretField above).
      if (tg.secret) { ui.toast('cp.secretBlocked'); return reply('secret_blocked'); }
      if (p.submit && own(Ops.PROTECTED, name)) { ui.toast('cp.onTv'); return reply('busy'); }
      return reply(this.act(function () { tg.apply(p.s, !!p.submit); }));
    }
    if (t === 'search') return reply(null, { results: { q: p.q, items: this.search(p.q) } });
    var r = this.resolve(p.id);
    if (r.code) return reply(r.code);
    var it = r.item;
    if (t === 'play') {
      if (modal) return reply('busy');
      return reply(this.act(function () { self.play(it); }));
    }
    // fav / mylist: one change in the current profile's library (the TV owns the data; the phone sends no lists).
    var lib = app.lib, target = it, list = t === 'fav' ? 'fav' : 'list';
    if (t === 'mylist') {
      if (it.kind === 'live') list = 'fav'; // channels live in Favorites, as the yellow button on a channel does
      else if (it.kind === 'episode') { target = app.catalog.get(it.seriesId) || it; if (app.isBlocked(target)) return reply(app.isKids() ? 'kids_blocked' : 'not_found'); }
    }
    var has = list === 'fav' ? lib.isFavorite(target.id) : lib.inWatchlist(target.id);
    if (has !== p.on) {
      if (list === 'fav') lib.toggleFavorite(target.id); else lib.toggleWatchlist(target.id);
      ui.toast(list === 'fav' ? (p.on ? 'toast.favAdded' : 'toast.favRemoved') : (p.on ? 'toast.listAdded' : 'toast.listRemoved'));
      if (app.refreshScreens) app.refreshScreens();
    }
    return reply(null);
  };
  Ops.prototype.play = function (it) {
    var app = this.app, top = app.top();
    if (it.kind === 'live') {
      app.liveContext = app.visibleLive();
      if (top && top.name === 'player' && top.switchTo) top.switchTo(it);
      else app.play(it, { context: app.liveContext });
    } else if (it.kind === 'series' || (it.kind === 'episode' && !it.url)) app.openItem(it, { direct: true, exact: true });
    else app.play(it);
  };
  // Search for the phone: the TV's own search with the current profile's hidden rules (Kids included).
  Ops.prototype.search = function (q) {
    var app = this.app, h = app.hidden(), list;
    try { list = app.catalog.search(q, { limit: 120, hidden: h, translit: !!app.lib.pref('searchTranslit') }); } catch (e) { list = []; }
    if (app.collapse) list = app.collapse(list);
    var out = [];
    for (var i = 0; i < list.length && out.length < L.RESULTS_MAX * 2; i++) {
      var it = list[i];
      if (!it || it.unavailable || app.isBlocked(it, h)) continue;
      out.push({ id: it.id, k: it.kind, title: it.title, y: it.year ? +it.year : 0, img: it.poster || it.logo || '' });
    }
    return out;
  };
  Ops.prototype.state = function () {
    var app = this.app, name = this.topName(), top = app.top(), E = app.engine, playing = '';
    var screen = own(SCREEN_OF, name) ? SCREEN_OF[name] : 'other';
    if (name === 'collection' && top && top.params && top.params.topic === 'sports') screen = 'sports';
    if (E && E.item && E.state && E.state !== 'idle') playing = E.item.title || '';
    return { screen: screen, field: this.ui.field(), playing: playing, kids: !!(app.isKids && app.isKids()) };
  };

  var api = {
    LIMITS: L, CLOSE: CLOSE, NO_AUTO: NO_AUTO, KEYS: KEYS,
    hex: hex, unhex: unhex, isHex: isHex, utf8: utf8, sha256: sha256, hmac: hmac, sha256Hex: sha256Hex, hmacHex: hmacHex, safeEq: safeEq,
    X25519Job: X25519Job, scalarMult: scalarMult, scalarMultAsync: scalarMultAsync, x25519Public: x25519Public, isZero: isZero,
    hasRandom: hasRandom, randomBytes: randomBytes, randomHex: randomHex, randomCode: randomCode,
    parseJson: parseJson, decode: decode, handshake: handshake, macInput: macInput, mac: mac, authenticated: authenticated, verify: verify,
    sid: sid, h0: h0, commit: commit, deriveToken: deriveToken,
    checkHandshake: checkHandshake, checkOp: checkOp, cleanText: cleanText, idOk: idOk, imgOk: imgOk, clip: clip, resultsPayload: resultsPayload,
    RateLimiter: RateLimiter, Data: Data, cleanData: cleanData, STORE_KEY: STORE_KEY, Codes: Codes, parseAddress: parseAddress,
    Session: Session, Ops: Ops, secretField: secretField
  };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.companion = api; }
})(this);
