/*
 * Phone companion connection (TV side): one WebSocket client to ws://<phone address>/itv/v1, driven by the
 * protocol session in js/core/companion.js. Off by default (Settings > Phone companion).
 *
 * - Connects only while the setting is on and the app is in the foreground; closes cleanly on suspend / hide
 *   and when the setting is turned off; reconnects with exponential backoff (2 s doubling to 60 s, with
 *   jitter), never on its own after the close codes that need the user (protocol section 6).
 * - Never blocks the UI thread: messages are small, X25519 runs in slices, timers are coarse (500 ms tick).
 * - Messages over 16,384 characters or binary frames close the connection (4000).
 * Pairing data lives in the store key 'companion' for the whole TV (not per profile); operations always act
 * on the current profile (js/core/companion.js Ops).
 */
(function (root) {
  'use strict';
  var ITV = root.ITV, C = ITV.companion, CL = C.CLOSE;
  var BACKOFF_BASE = 2000, BACKOFF_CAP = 60000, CONNECT_TIMEOUT = 10000, TICK_MS = 500;

  // o: {store, host (C.Ops), WS (WebSocket constructor), tvName, now(), onChange(), timers: {setTimeout, clearTimeout}}
  function Link(o) {
    this.o = o;
    this.now = o.now || function () { return Date.now(); };
    this.T = o.timers || root;
    this.data = new C.Data(o.store);
    this.codes = new C.Codes(this.now);
    this.status = 'off';
    this.mode = '';
    this.phoneName = '';
    this.ws = null; this.session = null;
    this.attempt = 0; this.retryAt = 0; this.retryTimer = null; this.tickTimer = null; this.connectTimer = null;
    this.suspended = false; this.forcePair = false; this.localClose = 0; this.gen = 0;
    this.phoneLockUntil = 0; // the phone refused pairing (pair_locked) until then; not persisted
  }
  Link.prototype.changed = function () { if (this.o.onChange) { try { this.o.onChange(); } catch (e) { /* the UI must not break the link */ } } };
  Link.prototype.setStatus = function (s, name) { this.status = s; if (name != null) this.phoneName = name; this.changed(); };
  Link.prototype.enabled = function () { return this.data.d.on; };
  Link.prototype.address = function () { return this.data.d.addr; };
  Link.prototype.phones = function () { return this.data.d.phones.slice(); };
  Link.prototype.connectedPhoneId = function () { return this.status === 'connected' && this.session && this.session.phone ? this.session.phone.id : ''; };
  // What Settings shows. Never the token; the code only while the TV waits for a phone to pair.
  Link.prototype.info = function () {
    var n = this.now(), out = { status: this.status, phone: this.phoneName, retryIn: 0, lockIn: 0, code: '', codeLeft: 0 };
    if (this.status === 'retry') out.retryIn = Math.max(0, this.retryAt - n);
    out.lockIn = Math.max(this.data.lockedFor(n), this.phoneLockUntil - n, 0);
    if (this.mode === 'pair' && (this.status === 'connecting' || this.status === 'waiting' || this.status === 'code')) {
      var c = this.codes.current();
      out.code = c.code; out.codeLeft = c.left;
    }
    return out;
  };

  Link.prototype.setEnabled = function (on) {
    this.data.d.on = !!on; this.data.save();
    if (on) { this.attempt = 0; this.start(); } else this.stop('off');
  };
  // Returns parseAddress()'s result; a valid address is saved and used at once.
  Link.prototype.setAddress = function (text) {
    var r = C.parseAddress(text);
    if (!r.ok) return r;
    this.data.d.addr = r.text; this.data.save();
    this.attempt = 0;
    if (this.enabled()) this.start();
    return r;
  };
  Link.prototype.pairNew = function () { this.forcePair = true; this.attempt = 0; this.start(); };
  // Revoke: the phone's token is deleted; an open session with it ends (4003). The phone must pair again.
  Link.prototype.revoke = function (id) {
    var live = this.connectedPhoneId() === id || (this.session && this.session.phone && this.session.phone.id === id);
    this.data.removePhone(id);
    if (live) { this.revoked = true; this.closeLocal(CL.UNKNOWN_PAIRING, 'revoked'); }
    this.changed();
  };
  Link.prototype.suspend = function () {
    this.suspended = true;
    this.teardown(CL.NORMAL, 'suspend');
    this.clearTimers();
    if (this.enabled()) this.setStatus('paused');
  };
  Link.prototype.resume = function () {
    if (!this.suspended) return;
    this.suspended = false; this.attempt = 0;
    if (this.enabled()) this.start();
  };
  Link.prototype.stop = function (status) {
    this.teardown(CL.NORMAL, 'stopped');
    this.clearTimers();
    this.setStatus(status || 'off');
  };
  Link.prototype.clearTimers = function () {
    var T = this.T;
    if (this.retryTimer) T.clearTimeout(this.retryTimer);
    if (this.tickTimer) T.clearTimeout(this.tickTimer);
    if (this.connectTimer) T.clearTimeout(this.connectTimer);
    this.retryTimer = this.tickTimer = this.connectTimer = null;
  };
  // Closes the socket without reconnect bookkeeping (stop, suspend, a new connection replacing it).
  Link.prototype.teardown = function (code, reason) {
    this.gen++;
    var ws = this.ws, s = this.session;
    this.ws = null; this.session = null;
    if (s) s.transportClosed(code);
    if (ws) { try { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; ws.close(code, reason); } catch (e) { /* already closed */ } }
  };
  // The TV ends the connection on purpose (revoke, protocol error found by the session): onclose decides what next.
  Link.prototype.closeLocal = function (code, reason) {
    this.localClose = code;
    if (this.session) this.session.transportClosed(code);
    if (this.ws) { try { this.ws.close(code, reason || ''); } catch (e) { this.afterClose(code); } } else this.afterClose(code);
  };

  Link.prototype.start = function () {
    this.revoked = false;
    this.teardown(CL.NORMAL, 'restart');
    this.clearTimers();
    if (!this.enabled()) return this.setStatus('off');
    if (this.suspended) return this.setStatus('paused');
    if (!C.hasRandom()) return this.setStatus('norandom');
    var addr = C.parseAddress(this.address());
    if (!addr.ok) return this.setStatus('noaddr');
    var phone = this.forcePair ? null : this.data.resumePhone(addr.text);
    if (phone) { this.open(addr, 'resume', phone, null, null); return; }
    var lock = this.data.lockedFor(this.now());
    if (lock > 0) {
      // Pairing is locked after 5 failures (persisted): wait for the lock to end, then offer a code again.
      this.setStatus('locked');
      var self = this;
      this.retryTimer = this.T.setTimeout(function () { self.retryTimer = null; self.start(); }, lock + 200);
      this.tick();
      return;
    }
    // A fresh X25519 key for this pairing attempt, computed in slices before the socket opens.
    var self2 = this, gen = ++this.gen, sk = C.randomBytes(32), BASE = new Uint8Array(32);
    BASE[0] = 9;
    this.mode = 'pair';
    this.setStatus('connecting');
    C.scalarMultAsync(sk, BASE, function (fn) { self2.T.setTimeout(fn, 0); }, function (pk) {
      if (gen !== self2.gen) { for (var i = 0; i < 32; i++) sk[i] = 0; return; }
      self2.open(addr, 'pair', null, sk, C.hex(pk));
    });
  };

  Link.prototype.open = function (addr, mode, phone, sk, pkT) {
    var self = this, o = this.o, gen = ++this.gen, ws;
    this.mode = mode; this.localClose = 0;
    this.setStatus('connecting', phone ? phone.name : '');
    try {
      ws = new o.WS('ws://' + addr.host + ':' + addr.port + C.LIMITS.PATH, C.LIMITS.SUBPROTOCOL);
    } catch (e) { this.retry(); return; }
    try { ws.binaryType = 'arraybuffer'; } catch (e2) { /* old engines */ }
    this.ws = ws;
    this.connectTimer = this.T.setTimeout(function () {
      self.connectTimer = null;
      if (gen === self.gen && self.ws === ws && ws.readyState === 0) { try { ws.close(); } catch (e) { /* ignore */ } self.afterClose(1006); }
    }, CONNECT_TIMEOUT);
    ws.onopen = function () {
      if (gen !== self.gen) return;
      if (self.connectTimer) { self.T.clearTimeout(self.connectTimer); self.connectTimer = null; }
      self.session = new C.Session({
        tvId: self.data.tvId(), tvName: o.tvName || 'Zezo T.V', mode: mode,
        phone: phone ? { id: phone.id, name: phone.name, token: C.unhex(phone.token) } : null,
        sk: sk, pkT: pkT, codes: self.codes, data: self.data, now: self.now, random: C.randomBytes,
        mul: function (a, b, cb) { C.scalarMultAsync(a, b, function (fn) { self.T.setTimeout(fn, 0); }, cb); },
        send: function (text) { if (self.ws === ws) ws.send(text); },
        close: function (code, reason) { self.closeLocal(code, reason); },
        host: o.host,
        on: function (ev, info) { self.onSession(ev, info, sk); }
      });
      self.setStatus(mode === 'pair' ? 'waiting' : 'connecting');
      self.session.start();
      self.tick();
    };
    ws.onmessage = function (e) {
      if (gen !== self.gen || !self.session) return;
      if (typeof e.data !== 'string' || e.data.length > C.LIMITS.MAX_MESSAGE_CHARS) { self.closeLocal(CL.BAD_MESSAGE, 'bad frame'); return; }
      self.session.receive(e.data);
    };
    ws.onerror = function () { /* onclose follows */ };
    ws.onclose = function (e) {
      if (gen !== self.gen) return;
      self.afterClose(self.localClose || (e && e.code) || 1006);
    };
  };

  Link.prototype.onSession = function (ev, info, sk) {
    var n = this.now();
    if (ev === 'phone') this.setStatus('code', info.name);
    else if (ev === 'rounds') this.setStatus('pairing');
    else if (ev === 'paired') {
      var addr = C.parseAddress(this.address());
      this.data.putPhone({ id: info.phone.id, name: info.phone.name, token: info.phone.token, pairedAt: n, lastSeen: n, addr: addr.ok ? addr.text : '' });
      this.forcePair = false;
      if (sk) for (var i = 0; i < sk.length; i++) sk[i] = 0; // the ephemeral key is not needed any more
    } else if (ev === 'active') {
      this.attempt = 0;
      var p = this.data.phone(info.phone.id);
      if (p) { p.lastSeen = n; p.name = info.phone.name; this.data.save(); } // the name was checked by the session
      this.setStatus('connected', info.phone.name);
    } else if (ev === 'failed' && info.phone && info.code === CL.PAIR_LOCKED) {
      this.phoneLockUntil = n + Math.max(1000, info.retry || C.LIMITS.PAIR_LOCK_MS);
    }
  };

  var HALT = {};
  HALT[CL.UNKNOWN_PAIRING] = 'refused'; HALT[CL.PAIR_FAILED] = 'failed'; HALT[CL.PAIR_LOCKED] = 'locked';
  HALT[CL.BAD_VERSION] = 'version'; HALT[CL.PAIR_EXPIRED] = 'expired';
  Link.prototype.afterClose = function (code) {
    var s = this.session;
    if (s) s.transportClosed(code);
    this.gen++;
    this.ws = null; this.session = null;
    if (this.connectTimer) { this.T.clearTimeout(this.connectTimer); this.connectTimer = null; }
    if (this.tickTimer) { this.T.clearTimeout(this.tickTimer); this.tickTimer = null; }
    if (!this.enabled() || this.suspended) return;
    if (C.NO_AUTO[code]) {
      if (code === CL.PAIR_LOCKED && this.data.lockedFor(this.now()) > 0) { this.start(); return; }
      var phoneWait = code === CL.PAIR_LOCKED ? this.phoneLockUntil - this.now() : 0;
      if (phoneWait > 0) {
        // The phone's own lock (5 wrong codes typed on the phone): count down its retry time, then offer a code again.
        var self = this; // forcePair is kept: the retry pairs again, as the user asked
        this.setStatus('locked');
        this.retryTimer = this.T.setTimeout(function () { self.retryTimer = null; self.start(); }, phoneWait + 200);
        this.tick();
        return;
      }
      this.forcePair = false;
      this.setStatus(this.revoked ? 'revoked' : HALT[code] || 'failed');
      this.revoked = false;
      return;
    }
    this.retry(code === CL.BUSY ? 'busy' : '');
  };
  Link.prototype.retry = function (why) {
    var self = this, delay = Math.min(BACKOFF_CAP, BACKOFF_BASE * Math.pow(2, this.attempt));
    delay = Math.round(delay * (0.75 + Math.random() * 0.5)); // jitter (not security-relevant)
    this.attempt = Math.min(this.attempt + 1, 10);
    this.retryAt = this.now() + delay;
    this.ws = null; this.session = null;
    this.setStatus(why === 'busy' ? 'busy' : 'retry');
    if (this.retryTimer) this.T.clearTimeout(this.retryTimer);
    this.retryTimer = this.T.setTimeout(function () { self.retryTimer = null; self.start(); }, delay);
    this.tick();
  };
  // Session timers (handshake, pairing, idle, heartbeat, state changes) and the Settings countdowns.
  Link.prototype.tick = function () {
    var self = this;
    if (this.tickTimer) this.T.clearTimeout(this.tickTimer);
    this.tickTimer = null;
    if (this.session) this.session.tick();
    var visible = this.status === 'retry' || this.status === 'busy' || this.status === 'locked' || this.info().code;
    if (visible) this.changed();
    if (this.session || visible) this.tickTimer = this.T.setTimeout(function () { self.tickTimer = null; self.tick(); }, TICK_MS);
  };

  ITV.companionLink = { Link: Link };
})(this);
