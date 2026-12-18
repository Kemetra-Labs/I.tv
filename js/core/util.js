/* Shared helpers. ES5 only: runs on old TV browser engines (Chromium 38+) and in Node for tests. */
(function (root) {
  'use strict';

  // FNV-1a 32-bit hash, hex. Used to build stable, non-secret content ids.
  function hash(str) {
    var h = 0x811c9dc5;
    str = String(str);
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('0000000' + h.toString(16)).slice(-8);
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // Lowercase, strip Latin accents and Arabic diacritics, unify Arabic letter variants.
  // Plain ASCII (most Latin titles) needs none of the Arabic or accent steps: same result, about half
  // the work (measured in test/perf.js; normalize runs once per title on every catalog build).
  var NON_ASCII = /[^\x00-\x7f]/, NON_WORD = /[^\w]+/g;
  function normalize(s) {
    s = String(s || '');
    if (!NON_ASCII.test(s)) return s.toLowerCase().replace(NON_WORD, ' ').trim();
    s = s.toLowerCase();
    s = s.replace(/[ً-ٰٟـ]/g, '');           // harakat, tatweel
    s = s.replace(/[آأإٱ]/g, 'ا');       // alef variants -> alef
    s = s.replace(/ى/g, 'ي').replace(/ة/g, 'ه'); // alef maqsura, ta marbuta
    if (s.normalize) s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return s.replace(/[^\w؀-ۿ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // Remove credentials from anything that might be logged or shown.
  function redact(text) {
    return String(text == null ? '' : text)
      .replace(/(\/\/)[^\/\s:@]+:[^\/\s@]+@/g, '$1***:***@')
      .replace(/([?&][\w-]*(?:username|password|user|pass|token|auth|key|secret)[\w-]*=)[^&\s#]*/gi, '$1***')
      .replace(/(\/(?:live|movie|series|timeshift)\/)[^\/\s]+\/[^\/\s]+\//gi, '$1***/***/');
  }

  function isHttpUrl(s) { return /^https?:\/\/[^\s]+$/i.test(String(s || '')); }

  // Accept only http(s) URLs (or data:image for logos). Anything else becomes ''.
  function safeUrl(s, allowRelative) {
    try { s = String(s || '').trim(); } catch (e) { return ''; } // an object whose own toString is not a function (hostile JSON)
    if (!s) return '';
    if (isHttpUrl(s)) return s;
    if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(s)) return s;
    if (allowRelative && /^[\w.\-\/]+$/.test(s) && s.indexOf('..') < 0) return s;
    return '';
  }

  function trimSlash(s) { return String(s || '').replace(/\/+$/, ''); }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function formatTime(ms) { var d = new Date(ms); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }

  function formatDuration(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ':' + pad2(m) : m) + ':' + pad2(s);
  }

  function debounce(fn, ms) {
    var t;
    return function () {
      var self = this, args = arguments;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  function extend(target) {
    for (var i = 1; i < arguments.length; i++) {
      var src = arguments[i];
      if (src) for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k) && k !== '__proto__') target[k] = src[k]; // '__proto__' would replace target's prototype
    }
    return target;
  }

  // Bounded exponential backoff: attempt 0 -> base, doubling, capped.
  function backoff(attempt, base, cap) { return Math.min(cap, base * Math.pow(2, attempt)); }

  // LRU map with a size bound. A doubly linked list keeps get/set O(1): the old key array paid an
  // indexOf + splice over up to `max` keys on every hit.
  function LRU(max) { this.max = max; this.map = {}; this.size = 0; this.head = null; this.tail = null; }
  LRU.prototype._unlink = function (n) {
    if (n.prev) n.prev.next = n.next; else this.head = n.next;
    if (n.next) n.next.prev = n.prev; else this.tail = n.prev;
    n.prev = n.next = null;
  };
  LRU.prototype._push = function (n) { n.prev = this.tail; n.next = null; if (this.tail) this.tail.next = n; else this.head = n; this.tail = n; };
  LRU.prototype.get = function (k) {
    k = '$' + k; // prefixed: keys like '__proto__' or 'hasOwnProperty' stay plain data
    var n = this.map[k];
    if (!n || !Object.prototype.hasOwnProperty.call(this.map, k)) return undefined;
    if (n !== this.tail) { this._unlink(n); this._push(n); }
    return n.v;
  };
  LRU.prototype.set = function (k, v) {
    k = '$' + k;
    var n = Object.prototype.hasOwnProperty.call(this.map, k) ? this.map[k] : null;
    if (n) { n.v = v; if (n !== this.tail) { this._unlink(n); this._push(n); } return; }
    n = { k: k, v: v, prev: null, next: null };
    this.map[k] = n; this._push(n); this.size++;
    while (this.size > this.max && this.head) { var old = this.head; this._unlink(old); delete this.map[old.k]; this.size--; }
  };
  LRU.prototype.keys = function () { var out = [], n = this.head; while (n) { out.push(n.k.slice(1)); n = n.next; } return out; };

  // Text direction for mixed Arabic/Latin titles.
  function isRtlText(s) { return /^[^A-Za-z]*[֐-ࣿ]/.test(String(s || '')); }
  // Ask TMDB for an image near the size shown instead of the provider's (often 'original', ~2000 px)
  // link: decoding full-size posters costs a TV tens of MB each. Other hosts are left alone.
  function artUrl(url, size) {
    if (!url || !size) return url;
    return String(url).replace(/^(https?:\/\/image\.tmdb\.org\/t\/p\/)(original|w(\d+))\//, function (m, base, cur, n) {
      return n && +n <= +size.slice(1) ? m : base + size + '/'; // only ever smaller, never upscaled
    });
  }

  // "08:00–09:00" kept left-to-right inside Arabic text, so the range never reads backwards.
  // LRE … PDF rather than the newer isolates: old TV engines render unknown isolate marks as boxes.
  function timeRange(a, b) { return '\u202A' + formatTime(a) + '\u2013' + formatTime(b) + '\u202C'; }

  var api = {
    hash: hash, clamp: clamp, normalize: normalize, redact: redact, isHttpUrl: isHttpUrl, safeUrl: safeUrl,
    trimSlash: trimSlash, pad2: pad2, formatTime: formatTime, formatDuration: formatDuration, debounce: debounce,
    extend: extend, backoff: backoff, LRU: LRU, isRtlText: isRtlText, timeRange: timeRange, artUrl: artUrl
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.util = api; }
})(this);
