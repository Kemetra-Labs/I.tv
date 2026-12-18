/*
 * Live stream format policy for Xtream sources (real-TV fix R1). Pure: no DOM, no clock, no network, no randomness.
 *
 * Why: on LG webOS (HTML5 video) a live `/live/user/pass/id.ts` address is refused as "unsupported", while the same
 * channel as `/live/user/pass/id.m3u8` plays. Samsung AVPlay plays MPEG-TS. The source setting `liveFormat` used to be
 * saved as 'ts' by every save, so "the default" and "the viewer chose TS" looked the same.
 *
 * Rules (the same address is only ever rewritten for a live Xtream URL this app built, never guessed for anything else):
 *   source.liveFormat   ''  (absent)  = Auto: MPEG-TS everywhere except webOS, where HLS (m3u8) is asked for
 *                       'm3u8'         = the viewer chose HLS: always HLS
 *                       'ts'           = MPEG-TS. Saved sources made before this change carry 'ts' whether or not the
 *                                        viewer chose it (indistinguishable), so it is kept and, on webOS only, a play
 *                                        that ends as "unsupported" falls back ONCE to HLS (see alternate()) and the TV
 *                                        remembers that this source needs HLS here (Device below)
 *   device flag         the engine fell back to HLS for this source on this TV and the picture came up: a source
 *                       marked this way is asked for HLS first (Auto and 'ts'; an explicit 'm3u8' already is)
 *
 * resolve(url) / alternate(url) are given to the engine as `urlFor` / `altFormat`; the engine calls them only for a live
 * play. The source of an address is found by its own credentials prefix (host + user + password in the path), so a backup
 * channel from another configured source is judged by that source, and an address that matches no Xtream source is left
 * alone. Nothing is probed: the HLS address is the same channel id with another extension, tried only after a refusal.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var XT = isNode ? require('./xtream.js') : root.ITV.xtream;

  var LIVE = /^(.*\/live\/[^\/?#]+\/[^\/?#]+\/[^\/?#]+)\.(ts|m3u8)$/i;
  var DEVICE_MAX = 12;       // sources remembered per TV; the oldest leave first
  var KEY_RE = /^[0-9a-z]{1,16}$/;

  function parts(url) {
    var m = LIVE.exec(String(url || ''));
    return m ? { base: m[1], ext: m[2].toLowerCase() } : null;
  }

  // The viewer's saved setting: 'ts' | 'm3u8' | 'auto' (absent, empty or anything else).
  function choice(src) {
    var f = src && src.liveFormat;
    return f === 'm3u8' ? 'm3u8' : f === 'ts' ? 'ts' : 'auto';
  }

  // Which configured Xtream source an address belongs to (its live prefix: host, user and password), or null.
  function sourceFor(url, sources) {
    url = String(url || '');
    var list = sources || [], best = null, bestLen = -1;
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (!s || s.type !== 'xtream' || !s.server || !s.user) continue;
      var probe;
      try { probe = XT.streamUrl(s, 'live', 'x'); } catch (e) { continue; }
      var prefix = probe.replace(/x\.(ts|m3u8)$/, '');
      if (url.indexOf(prefix) === 0 && prefix.length > bestLen) { best = s; bestLen = prefix.length; }
    }
    return best;
  }

  // ctx: {webos: bool, hls(src): bool (the device flag)}. 'ts' | 'm3u8'
  function effective(src, ctx) {
    ctx = ctx || {};
    var c = choice(src), flagged = false;
    try { flagged = !!(ctx.hls && ctx.hls(src)); } catch (e) { flagged = false; }
    if (c === 'm3u8') return 'm3u8';
    if (c === 'ts') return flagged ? 'm3u8' : 'ts';
    return ctx.webos === true || flagged ? 'm3u8' : 'ts';
  }

  // The address to open: the same channel in the format this source should use on this TV. Anything that is not a live
  // Xtream address of a configured source comes back unchanged.
  function resolve(url, sources, ctx) {
    var p = parts(url);
    if (!p) return url;
    var src = sourceFor(url, sources);
    if (!src) return url;
    var want = effective(src, ctx);
    return p.ext === want ? url : p.base + '.' + want;
  }

  // The one fallback: on webOS, a live Xtream .ts address (the one just tried) has an HLS twin. '' otherwise (Tizen,
  // browser, HLS already, not an Xtream address). Never the other way round, so a fallback cannot ping-pong.
  function alternate(url, sources, ctx) {
    if (!ctx || ctx.webos !== true) return '';
    var p = parts(url);
    if (!p || p.ext !== 'ts' || !sourceFor(url, sources)) return '';
    return p.base + '.m3u8';
  }

  // The source of an address, for the device flag: null unless the address is a live Xtream one.
  function sourceOfUrl(url, sources) { return parts(url) ? sourceFor(url, sources) : null; }

  /*
   * Device flag: which sources this TV needs HLS for. Kept under one store key, outside every profile, outside transfer
   * codes, settings backups and the phone companion (it is a fact about this TV and this provider, not a preference).
   * Entries are keyed by the source's hashed fingerprint (ITV.sources.fingerprint: type + host + user, never the raw
   * values) and hold the time it was recorded. Bounded; unreadable data reads as empty.
   */
  var STORE_KEY = 'devfmt';
  function clean(v) {
    var out = {};
    if (!v || typeof v !== 'object' || Object.prototype.toString.call(v) === '[object Array]') return out;
    var keys = Object.keys(v).filter(function (k) { return KEY_RE.test(k) && typeof v[k] === 'number' && isFinite(v[k]) && v[k] >= 0; });
    keys.sort(function (a, b) { return v[a] - v[b] || (a < b ? -1 : a > b ? 1 : 0); });
    for (var i = Math.max(0, keys.length - DEVICE_MAX); i < keys.length; i++) out[keys[i]] = v[keys[i]];
    return out;
  }
  function Device(store) { this.store = store; this.m = clean(store ? store.get(STORE_KEY, null) : null); }
  Device.prototype.needs = function (fp) { return typeof fp === 'string' && Object.prototype.hasOwnProperty.call(this.m, fp); };
  Device.prototype.mark = function (fp, now) {
    if (typeof fp !== 'string' || !KEY_RE.test(fp)) return false;
    var had = this.needs(fp);
    this.m[fp] = isFinite(+now) && +now >= 0 ? +now : 0;
    this.m = clean(this.m);
    if (this.store) this.store.set(STORE_KEY, this.m);
    return !had;
  };
  Device.prototype.clear = function (fp) {
    if (!this.needs(fp)) return false;
    delete this.m[fp];
    if (this.store) { if (Object.keys(this.m).length) this.store.set(STORE_KEY, this.m); else this.store.remove(STORE_KEY); }
    return true;
  };
  Device.prototype.size = function () { return Object.keys(this.m).length; };

  var api = { parts: parts, choice: choice, sourceFor: sourceFor, sourceOfUrl: sourceOfUrl, effective: effective, resolve: resolve, alternate: alternate,
    Device: Device, clean: clean, STORE_KEY: STORE_KEY, DEVICE_MAX: DEVICE_MAX };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.livefmt = api; }
})(this);
