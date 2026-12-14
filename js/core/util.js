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
  function normalize(s) {
    s = String(s || '').toLowerCase();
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
      .replace(/([?&](?:username|password|user|pass|token|auth|key)=)[^&\s#]*/gi, '$1***')
      .replace(/(\/(?:live|movie|series|timeshift)\/)[^\/\s]+\/[^\/\s]+\//gi, '$1***/***/');
  }

  function isHttpUrl(s) { return /^https?:\/\/[^\s]+$/i.test(String(s || '')); }

  // Accept only http(s) URLs (or data:image for logos). Anything else becomes ''.
  function safeUrl(s, allowRelative) {
    s = String(s || '').trim();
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
      if (src) for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) target[k] = src[k];
    }
    return target;
  }

  // Bounded exponential backoff: attempt 0 -> base, doubling, capped.
  function backoff(attempt, base, cap) { return Math.min(cap, base * Math.pow(2, attempt)); }

  // Simple LRU map with a size bound.
  function LRU(max) { this.max = max; this.map = {}; this.keys = []; }
  LRU.prototype.get = function (k) {
    if (!Object.prototype.hasOwnProperty.call(this.map, k)) return undefined;
    var i = this.keys.indexOf(k); this.keys.splice(i, 1); this.keys.push(k);
    return this.map[k];
  };
  LRU.prototype.set = function (k, v) {
    if (Object.prototype.hasOwnProperty.call(this.map, k)) this.keys.splice(this.keys.indexOf(k), 1);
    this.map[k] = v; this.keys.push(k);
    while (this.keys.length > this.max) delete this.map[this.keys.shift()];
  };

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
