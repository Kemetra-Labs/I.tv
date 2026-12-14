/*
 * Persistence.
 * - Store: small JSON values in localStorage (settings, library). Survives app and TV restarts on
 *   webOS and Tizen. localStorage is NOT encrypted: provider credentials saved here are readable by
 *   anyone with developer access to the TV. The UI says so.
 * - Cache: large catalog/EPG snapshots in IndexedDB when available (falls back to memory only).
 */
(function (root) {
  'use strict';
  var PREFIX = 'itv.';

  function makeStore(ls) {
    return {
      get: function (key, fallback) {
        try {
          var v = ls.getItem(PREFIX + key);
          return v === null ? fallback : JSON.parse(v);
        } catch (e) { return fallback; }
      },
      set: function (key, value) {
        try { ls.setItem(PREFIX + key, JSON.stringify(value)); return true; } catch (e) { return false; /* quota */ }
      },
      remove: function (key) { try { ls.removeItem(PREFIX + key); } catch (e) { /* ignore */ } },
      clearAll: function () {
        var keys = [];
        for (var i = 0; i < ls.length; i++) { var k = ls.key(i); if (k && k.indexOf(PREFIX) === 0) keys.push(k); }
        keys.forEach(function (k) { ls.removeItem(k); });
      }
    };
  }

  function memoryLs() {
    var m = {};
    return {
      getItem: function (k) { return m.hasOwnProperty(k) ? m[k] : null; },
      setItem: function (k, v) { m[k] = String(v); },
      removeItem: function (k) { delete m[k]; },
      key: function (i) { return Object.keys(m)[i]; },
      get length() { return Object.keys(m).length; }
    };
  }

  /* IndexedDB key/value cache. All methods are async with node-style callbacks. */
  function Cache(name) {
    this.name = name || 'itv-cache';
    this.mem = {};
    this.db = null;
    this.failed = !(root.indexedDB);
  }
  Cache.prototype._open = function (cb) {
    var self = this;
    if (this.db || this.failed) return cb(this.db);
    var done = false;
    function finish(db) { if (done) return; done = true; if (db) self.db = db; cb(db); }
    // Some TV builds never answer the open request: this call goes on in memory after 10 s, but a
    // late success still becomes the cache for everything after it.
    setTimeout(function () { finish(null); }, 10000);
    try {
      var req = root.indexedDB.open(this.name, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('kv'); };
      req.onsuccess = function () { if (done) { self.db = req.result; return; } finish(req.result); };
      req.onerror = function () { self.failed = true; finish(null); };
      req.onblocked = function () { finish(null); };
    } catch (e) { self.failed = true; finish(null); }
  };
  Cache.prototype.get = function (key, cb) {
    var self = this;
    if (this.mem.hasOwnProperty(key)) return cb(null, this.mem[key]);
    this._open(function (db) {
      if (!db) return cb(null, null);
      try {
        var once1 = false, tx = db.transaction('kv', 'readonly'), r = tx.objectStore('kv').get(key);
        var reply = function (err, v) { if (once1) return; once1 = true; cb(err, v); };
        r.onsuccess = function () { reply(null, r.result || null); };
        r.onerror = function () { reply(r.error || new Error('cache read')); };
        tx.onabort = function () { reply(tx.error || new Error('cache read')); };
      } catch (e) { cb(e); }
    });
    return self;
  };
  // Callers wait on these callbacks, so each one fires exactly once, including when a transaction
  // aborts (a quota failure at commit fires only 'abort').
  function once(cb) { var done = false; return function (err) { if (done) return; done = true; cb(err || null); }; }
  Cache.prototype.set = function (key, value, cb) {
    cb = once(cb || function () {});
    var self = this;
    this._open(function (db) {
      if (!db) { self.mem[key] = value; return cb(null); }
      try {
        var tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(value, key);
        tx.oncomplete = function () { cb(null); };
        tx.onerror = tx.onabort = function () { self.mem[key] = value; cb(tx.error || new Error('cache write')); };
      } catch (e) { self.mem[key] = value; cb(e); }
    });
  };
  Cache.prototype.remove = function (key, cb) {
    cb = once(cb || function () {});
    delete this.mem[key];
    this._open(function (db) {
      if (!db) return cb(null);
      try {
        var tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv')['delete'](key);
        tx.oncomplete = function () { cb(null); };
        tx.onerror = tx.onabort = function () { cb(tx.error || new Error('cache remove')); };
      } catch (e) { cb(e); }
    });
  };
  Cache.prototype.clear = function (cb) {
    cb = once(cb || function () {});
    this.mem = {};
    this._open(function (db) {
      if (!db) return cb(null);
      try { var tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').clear(); tx.oncomplete = function () { cb(null); }; tx.onerror = tx.onabort = function () { cb(tx.error || new Error('cache clear')); }; } catch (e) { cb(e); }
    });
  };

  var hasLs = false;
  try { hasLs = typeof localStorage !== 'undefined' && !!localStorage; } catch (e) { hasLs = false; }
  var api = { makeStore: makeStore, memoryLs: memoryLs, Cache: Cache };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.Store = makeStore(hasLs ? localStorage : memoryLs());
  root.ITV = root.ITV || {};
  root.ITV.storage = api;
  root.ITV.store = root.Store;
})(this);
