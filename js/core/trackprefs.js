/*
 * Viewing preferences per series and per live channel (lane H1): the audio language, the subtitle language (or
 * off) and the picture aspect the viewer chose to remember for the episodes of one series or for one live channel.
 * Local, per profile, bounded. Pure functions, so Node tests drive them.
 *
 * What is stored is never a track number. A track is described by what is stable about it: its language code
 * (ar and ara are the same language; a region or script tag is dropped), its role (normal, audio description,
 * commentary, closed captions) and its codec when the platform reports one. Resolving looks for a track of the
 * playing stream that fits that description; when none does the result is "none" and the caller keeps the profile
 * defaults. A track that was not found is never invented.
 *
 * A scope is a series or a channel, stored under a 32-bit FNV-1a hash of its id (never the id text, never a URL,
 * never a title). State: {v: 1, e: {key: {t, a, s, p}}}; at most MAX entries (the least recently written leave
 * first); a hash collision would only blend two scopes' choices, and a choice only applies to a track that fits.
 * Whether the viewer is in a private session is the caller's concern (Library never writes then).
 */
(function (root) {
  'use strict';

  var MAX = 200;
  var ASPECTS = ['contain', 'cover', 'fill'];
  var KINDS = ['', 'desc', 'comm', 'cc'];
  // ISO 639-2 (both the B and T forms) to ISO 639-1 for the languages a TV provider is likely to send.
  var ISO3 = {
    ara: 'ar', eng: 'en', fra: 'fr', fre: 'fr', deu: 'de', ger: 'de', spa: 'es', ita: 'it', tur: 'tr', por: 'pt',
    rus: 'ru', fas: 'fa', per: 'fa', urd: 'ur', hin: 'hi', heb: 'he', kur: 'ku', ell: 'el', gre: 'el', nld: 'nl',
    dut: 'nl', pol: 'pl', ron: 'ro', rum: 'ro', ukr: 'uk', zho: 'zh', chi: 'zh', jpn: 'ja', kor: 'ko', swe: 'sv',
    dan: 'da', nor: 'no', fin: 'fi', ces: 'cs', cze: 'cs', hun: 'hu', bul: 'bg', srp: 'sr', hrv: 'hr', alb: 'sq',
    sqi: 'sq', hye: 'hy', arm: 'hy', aze: 'az', ben: 'bn', tam: 'ta', tel: 'te', tha: 'th', vie: 'vi', ind: 'id',
    msa: 'ms', may: 'ms', amh: 'am', som: 'so', swa: 'sw'
  };
  // Codes that say "no language known": nothing stable to remember or to match.
  var NO_LANG = { und: 1, unk: 1, mis: 1, mul: 1, zxx: 1, qaa: 1, none: 1, '': 1 };

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function empty() { return { v: 1, e: {} }; }

  function hash(s) {
    var h = 0x811c9dc5;
    s = String(s == null ? '' : s);
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
    return ('00000000' + h.toString(16)).slice(-8);
  }

  // 'ar', 'ara', 'ar-EG', 'AR_eg', 'zh-Hans' -> 'ar' / 'ar' / 'ar' / 'ar' / 'zh'; '' for no usable language.
  function lang(x) {
    if (typeof x !== 'string') return '';
    var p = x.toLowerCase().replace(/^\s+|\s+$/g, '').split(/[-_]/)[0];
    if (!/^[a-z]{2,3}$/.test(p) || own(NO_LANG, p)) return '';
    return p.length === 3 && own(ISO3, p) ? ISO3[p] : p;
  }

  // Role of a track: 'desc' (audio description), 'comm' (commentary), 'cc' (closed captions), '' (normal).
  // Reads the HTML5 kind words an adapter passes through; anything else is a normal track.
  function kindOf(raw) {
    var k = String(raw == null ? '' : raw).toLowerCase();
    if (k === 'main-desc' || k === 'description' || k === 'descriptions') return 'desc';
    if (k === 'commentary') return 'comm';
    if (k === 'captions') return 'cc';
    return '';
  }
  function codecOf(x) { return String(x == null ? '' : x).toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 12); }

  // The stable description of one engine track ({lang, kind, codec}), or null when it has no usable language.
  function describe(track) {
    if (!track || typeof track !== 'object') return null;
    var l = lang(track.lang);
    if (!l) return null;
    return { l: l, k: kindOf(track.kind), c: codecOf(track.codec) };
  }

  function cleanDesc(d) {
    if (!d || typeof d !== 'object') return null;
    var l = lang(d.l);
    if (!l || String(d.l) !== l) return null; // stored form is already canonical
    var k = KINDS.indexOf(d.k) >= 0 ? d.k : '';
    return { l: l, k: k, c: codecOf(d.c) };
  }
  function cleanSub(s) { return s === 'off' ? 'off' : cleanDesc(s); }

  function cleanEntry(e) {
    if (!e || typeof e !== 'object') return null;
    var r = { t: +e.t > 0 ? +e.t : 0, a: cleanDesc(e.a), s: cleanSub(e.s), p: ASPECTS.indexOf(e.p) >= 0 ? e.p : null };
    return r.a || r.s || r.p ? r : null;
  }

  function trim(st) {
    var keys = Object.keys(st.e);
    if (keys.length <= MAX) return;
    keys.sort(function (a, b) { return st.e[a].t - st.e[b].t || (a < b ? -1 : 1); });
    for (var i = 0; i < keys.length - MAX; i++) delete st.e[keys[i]];
  }

  // Saved data is checked on load: unknown or malformed keys and values are dropped, the bound is enforced.
  function clean(d) {
    var out = empty();
    if (!d || typeof d !== 'object' || !d.e || typeof d.e !== 'object') return out;
    for (var k in d.e) {
      if (!own(d.e, k) || !/^[sc][0-9a-f]{8}$/.test(k)) continue;
      var e = cleanEntry(d.e[k]);
      if (e) out.e[k] = e;
    }
    trim(out);
    return out;
  }

  // The scope of a played item, as a storage key, or '' when it has none (films, catch-up, anything else).
  function scope(item) {
    if (!item || typeof item !== 'object') return '';
    if (item.kind === 'episode' && item.seriesId != null && item.seriesId !== '') return 's' + hash(item.seriesId);
    if (item.kind === 'live' && item.id != null && item.id !== '') return 'c' + hash(item.id);
    return '';
  }
  function scopeKind(item) { var k = scope(item); return k ? (k.charAt(0) === 's' ? 'series' : 'channel') : ''; }

  function get(st, key) {
    if (!st || !st.e || typeof key !== 'string' || !own(st.e, key)) return null;
    return st.e[key];
  }

  // field: 'audio' | 'sub' | 'aspect'. value: audio and sub take a track description (see describe), sub also 'off',
  // aspect takes an aspect name. Returns true when something was stored.
  function set(st, key, field, value, now) {
    if (!/^[sc][0-9a-f]{8}$/.test(String(key))) return false;
    var v;
    if (field === 'audio') v = cleanDesc(value);
    else if (field === 'sub') v = cleanSub(value);
    else if (field === 'aspect') v = ASPECTS.indexOf(value) >= 0 ? value : null;
    else return false;
    if (!v) return false;
    var e = own(st.e, key) ? st.e[key] : (st.e[key] = { t: 0, a: null, s: null, p: null });
    if (field === 'audio') e.a = v; else if (field === 'sub') e.s = v; else e.p = v;
    e.t = +now > 0 ? +now : 1;
    trim(st);
    return true;
  }

  function reset(st, key) {
    if (!own(st.e, key)) return false;
    delete st.e[key];
    return true;
  }

  function special(k) { return k === 'desc' || k === 'comm'; }
  // A track whose adapter reports no role at all (AVPlay: its track info carries language and sometimes a codec, never
  // a role) has kind null / undefined; HTML5 tracks always carry a kind string ('' for a plain one).
  function roleUnknown(tr) { return !tr || tr.kind == null; }
  /*
   * Which track of a playing stream fits a remembered description. Same language is required. An audio description
   * or commentary track is only a match for a description of the same role (and a normal one never matches them);
   * among the rest the exact role scores higher, then the same codec (when both are known); ties go to the first in
   * the list, EXCEPT when the tied tracks cannot be told apart because the platform reports no role (AVPlay): then
   * a first-in-list pick could be the audio description or the commentary, so nothing fits and the caller keeps the
   * profile defaults. Returns the engine's own track object (its current index is for applying it now, never for
   * storing), or null when no track fits.
   */
  function match(tracks, d) {
    d = cleanDesc(d);
    if (!d || !tracks || !tracks.length) return null;
    var best = null, bestScore = -1, tied = 0, tiedBlind = false;
    for (var i = 0; i < tracks.length; i++) {
      var td = describe(tracks[i]);
      if (!td || td.l !== d.l) continue;
      if ((special(td.k) || special(d.k)) && td.k !== d.k) continue;
      var score = (td.k === d.k ? 2 : 0) + (td.c && d.c && td.c === d.c ? 1 : 0);
      if (score > bestScore) { best = tracks[i]; bestScore = score; tied = 1; tiedBlind = roleUnknown(tracks[i]); }
      else if (score === bestScore) { tied++; if (roleUnknown(tracks[i])) tiedBlind = true; }
    }
    return tied > 1 && tiedBlind ? null : best;
  }

  /*
   * What to apply for a remembered entry. skip: {audio, sub} fields not to touch (already chosen by the viewer in
   * this play, or already applied). Returns {audio: track|null, sub: track|'off'|null, aspect: name|null}; null means
   * "leave it as it is" (profile defaults stand).
   */
  function resolve(entry, audioTracks, textTracks, skip) {
    var out = { audio: null, sub: null, aspect: null };
    if (!entry) return out;
    skip = skip || {};
    if (entry.a && !skip.audio) out.audio = match(audioTracks, entry.a);
    if (entry.s && !skip.sub) out.sub = entry.s === 'off' ? 'off' : match(textTracks, entry.s);
    if (entry.p && !skip.aspect) out.aspect = entry.p;
    return out;
  }

  var api = { empty: empty, clean: clean, hash: hash, lang: lang, describe: describe, scope: scope, scopeKind: scopeKind,
    get: get, set: set, reset: reset, match: match, resolve: resolve, MAX: MAX, ASPECTS: ASPECTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.trackprefs = api; }
})(typeof window !== 'undefined' ? window : this);
