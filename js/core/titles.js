/*
 * Title intelligence (round 5), pure functions, Node-testable:
 *   searchKey   extra folding for search only (ids keep using U.normalize: they must never change)
 *   parse       base title, year, quality, codec and language tags from IPTV titles
 *   skeleton    Arabic <-> Latin transliteration skeleton (consonants only), for optional matching
 *   distance    bounded edit distance (optimal string alignment) for typo tolerance
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;

  /* ---------------- search key ---------------- */
  // Input: U.normalize output. Folds what U.normalize keeps apart (hamza on waw / ya, Persian and Urdu
  // letter forms, Arabic-Indic digits) and adds each word's form without the definite article ال, so a
  // query with or without the article finds the title. Plain ASCII comes back unchanged (same string).
  var NON_ASCII = /[^\x00-\x7f]/;
  // U.normalize decomposes (NFD) where the engine can, so hamza on waw / ya arrives as the base
  // letter plus a combining hamza (U+0654 / U+0655): dropping that mark folds both spellings.
  var FOLD = /[\u0654\u0655\u0624\u0626\u06a9\u06cc\u06d2\u0660-\u0669\u06f0-\u06f9]/g;
  var FOLD_MAP = { '\u0624': '\u0648', '\u0626': '\u064a', '\u06a9': '\u0643', '\u06cc': '\u064a', '\u06d2': '\u064a', '\u0654': '', '\u0655': '' };
  function foldChar(c) {
    var code = c.charCodeAt(0);
    if (code >= 0x660 && code <= 0x669) return String(code - 0x660);
    if (code >= 0x6f0 && code <= 0x6f9) return String(code - 0x6f0);
    return FOLD_MAP.hasOwnProperty(c) ? FOLD_MAP[c] : c;
  }
  var AL = 'ال';
  // Words of 4+ letters starting with ال: the article and 2+ letters.
  function stripArticle(w) { return w.length >= 4 && w.charAt(0) === 'ا' && w.charAt(1) === 'ل' ? w.slice(2) : ''; }
  var ALT_SEP = ' ~ '; // never in a query: U.normalize turns '~' into a space
  function searchKey(n) {
    n = String(n || '');
    if (!NON_ASCII.test(n)) return n;
    n = n.replace(FOLD, foldChar);
    if (n.indexOf(AL) < 0) return n;
    var words = n.split(' '), alts = [];
    for (var i = 0; i < words.length; i++) { var s = stripArticle(words[i]); if (s) alts.push(s); }
    return alts.length ? n + ALT_SEP + alts.join(' ') : n;
  }
  // A query word and its alternatives (the same word without ال).
  function queryWords(key) {
    var main = key.split(ALT_SEP)[0], words = main.split(' '), out = [];
    for (var i = 0; i < words.length; i++) {
      if (!words[i]) continue;
      var s = stripArticle(words[i]);
      out.push(s ? [words[i], s] : [words[i]]);
    }
    return out;
  }

  /* ---------------- bounded edit distance ---------------- */
  // Optimal string alignment distance (insert, delete, substitute, swap two neighbours), or max + 1
  // as soon as it must exceed max. Short words only: O(len * len) with an early exit per row.
  // Three reused rows: no allocation per comparison (the typo pass compares thousands of words).
  var R0 = [], R1 = [], R2 = [];
  function distance(a, b, max) {
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > max) return max + 1;
    if (a === b) return 0;
    var prev2 = R0, prev = R1, cur = R2, i, j, tmp;
    for (j = 0; j <= lb; j++) prev[j] = j;
    for (i = 1; i <= la; i++) {
      cur[0] = i;
      var rowMin = i, ca = a.charCodeAt(i - 1);
      for (j = 1; j <= lb; j++) {
        var cb = b.charCodeAt(j - 1), v = prev[j - 1] + (ca === cb ? 0 : 1);
        if (prev[j] + 1 < v) v = prev[j] + 1;
        if (cur[j - 1] + 1 < v) v = cur[j - 1] + 1;
        if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb && prev2[j - 2] + 1 < v) v = prev2[j - 2] + 1;
        cur[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return max + 1;
      tmp = prev2; prev2 = prev; prev = cur; cur = tmp;
    }
    return prev[lb] > max ? max + 1 : prev[lb];
  }
  // Typos allowed per word length: none below 4 letters, 1 for 4-6, 2 from 7.
  function allowedTypos(len) { return len < 4 ? 0 : len < 7 ? 1 : 2; }

  /* ---------------- transliteration skeleton ---------------- */
  // Both scripts reduce to the same consonant skeleton: vowels (and the letters that usually write
  // them: ا و ي ى ع ء) are dropped, digraphs fold (sh kh th dh gh), letters that sound alike share one
  // symbol, a word-final h / ة is dropped, doubled letters collapse and the article al / el / ال is 'l'.
  // 'mosalsal' and 'مسلسل' both give 'mslsl'; 'al jazeera' and 'الجزيرة' both give 'ljzr'.
  var AR_MAP = {
    'ب': 'b', 'پ': 'b', 'ت': 't', 'ث': 't', 'ج': 'j', 'ح': 'h', 'خ': 'k', 'د': 'd', 'ذ': 'd',
    'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 's', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'غ': 'j',
    'ف': 'f', 'ق': 'k', 'ك': 'k', 'ک': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'گ': 'j', 'چ': 's'
  };
  var LAT_MAP = { b: 'b', p: 'b', t: 't', j: 'j', g: 'j', h: 'h', k: 'k', q: 'k', d: 'd', r: 'r', z: 'z', s: 's', f: 'f', v: 'f', l: 'l', m: 'm', n: 'n', x: 'ks' };
  var ARABIC_LETTER = /[ء-يٱ-ۓ]/;
  function isArabic(s) { return ARABIC_LETTER.test(s); }
  function collapse(s) { var out = ''; for (var i = 0; i < s.length; i++) if (s.charAt(i) !== out.charAt(out.length - 1)) out += s.charAt(i); return out; }
  function latinWord(w) {
    if (w === 'al' || w === 'el') return 'l';
    w = w.replace(/sh|ch/g, 's').replace(/kh/g, 'k').replace(/th/g, 't').replace(/dh/g, 'd').replace(/gh/g, 'g').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k');
    w = w.replace(/h$/, '');
    var out = '';
    for (var i = 0; i < w.length; i++) { var m = LAT_MAP[w.charAt(i)]; if (m) out += m; }
    return out;
  }
  function arabicWord(w) {
    w = w.replace(/ه$/, ''); // final ة (normalized to ه) is a vowel
    var out = '';
    for (var i = 0; i < w.length; i++) { var m = AR_MAP[w.charAt(i)]; if (m) out += m; }
    return out;
  }
  // Input: U.normalize output (or a search key). Returns the skeleton without spaces.
  function skeleton(n) {
    var words = String(n || '').split(ALT_SEP)[0].split(' '), out = '';
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (!w) continue;
      out += isArabic(w) ? arabicWord(w) : /[a-z]/.test(w) ? latinWord(w) : '';
    }
    return collapse(out);
  }

  /* ---------------- IPTV title parsing ---------------- */
  // Country / language codes accepted as a prefix tag ("AR: ", "|AR| ", "[AR] ") or in brackets.
  var LANG_CODES = { AR: 1, EN: 1, FR: 1, DE: 1, ES: 1, IT: 1, TR: 1, PT: 1, NL: 1, RU: 1, HI: 1, FA: 1, UR: 1, KU: 1, PL: 1, SV: 1, NO: 1,
    DA: 1, FI: 1, EL: 1, HE: 1, JA: 1, KO: 1, ZH: 1, IN: 1, UK: 1, US: 1, IR: 1, MULTI: 1 };
  // Only these take the looser "EN - Title" form ('IT - Chapter Two' is a film, not Italian).
  var DASH_CODES = { AR: 1, EN: 1, FR: 1, DE: 1, ES: 1, TR: 1, MULTI: 1 };
  var QUALITY = { '4K': 4, 'UHD': 4, '2160P': 4, 'FHD': 3, '1080P': 3, '1080I': 3, 'HD': 2, '720P': 2, 'SD': 1, '480P': 1 };
  var QUALITY_LABEL = { 4: '4K', 3: 'FHD', 2: 'HD', 1: 'SD' };
  var B = '(^|[\\s\\-|(\\[.,_])', E = '(?=$|[\\s\\-|)\\].,_])';
  // Letters-only quality words are matched upper case only ("Hd" in a title is not a tag).
  var Q_RE = new RegExp(B + '(4[Kk]|UHD|2160[pP]|FHD|1080[pPiI]|HD|720[pP]|SD|480[pP]|HDR|HEVC|[hHxX]\\.?265)' + E, 'g');
  // Upper case only, like the quality words: "Subbed Feelings" is a title, "SUBBED" a tag.
  var TAG_RE = new RegExp(B + '(MULTI(?:[\\s\\-]?SUBS?)?|VOSTFR|DUBBED|SUBBED)' + E, 'g');
  var AR_TAG_RE = /(^|[\s\-|(\[.,_])(مدبلجة?|مترجمة?)(?=$|[\s\-|)\].,_])/g;
  var PREFIX_RES = [
    /^\|\s*([A-Za-z]{2,5})\s*\|\s*/,           // |AR| Title
    /^\[\s*([A-Za-z]{2,5})\s*\]\s*/,          // [AR] Title
    /^([A-Z]{2,5})\s*[:|]\s*/                  // AR: Title, AR | Title
  ];
  var DASH_RE = /^([A-Z]{2,5})\s+[-–]\s+/; // EN - Title
  var MULTI_SPACE = /\s\s|[\t\n\r]/;
  var PREFIX_START = /^[|\[A-Z]/, TAG_HINT = /MULTI|VOSTFR|DUBBED|SUBBED/, Q_HINT = /\d{3}[pPiI]|4[kK]|[HSUF]D|HEVC|HDR|[hHxX]\.?265/;
  // Something besides separators (any script: a title in Cyrillic still has a base).
  var HAS_TEXT = /[^\s\-\u2013|:.,_()\[\]]/;
  var BRACKET_RE = /[\[|]\s*([A-Za-z]{2,5})\s*[\]|]/g;

  function tagOf(word) {
    var w = String(word).toUpperCase().replace(/[\s\-]/g, '');
    if (/^MULTI/.test(w)) return 'MULTI';
    if (w === 'VOSTFR') return 'VOSTFR';
    if (w === 'DUBBED') return 'DUB';
    if (w === 'SUBBED') return 'SUB';
    return LANG_CODES[w] ? w : '';
  }
  var MAX_PARSE = 600; // characters of a title that parse() will read
  var NO_LANGS = [];
  function pushTag(r, tag) { if (!tag) return; if (r.langs === NO_LANGS) r.langs = []; if (r.langs.indexOf(tag) < 0) r.langs.push(tag); }

  // Separators left at the end of a title ("Title -", "Title (", "Title |").
  var END_SEP = ' -\u2013|:.,_([\t';
  function trimEnd(s) {
    var e = s.length;
    while (e > 0 && END_SEP.indexOf(s.charAt(e - 1)) >= 0) e--;
    var b = 0;
    while (b < e && s.charAt(b) === ' ') b++;
    return b || e < s.length ? s.slice(b, e) : s;
  }

  // parse(title, {maxYear}) -> {base, year, yearBare, quality (0-4), codec, hdr, langs: [], clean, tailYear}
  //   tailYear  true when the only change was a "(2019)" at the very end (lets callers reuse work)
  //   base   the title without tags, quality, codec and year ('' when nothing would be left)
  //   clean  what "Clean titles" shows: base, plus a bare trailing year kept as written (could be part of
  //          the name, as in "Death Race 2000"); falls back to the original title
  function parse(title, opts) {
    var orig = String(title == null ? '' : title), s = orig.trim(), s0;
    if (MULTI_SPACE.test(s)) s = s.replace(/\s+/g, ' ');
    s0 = s;
    var maxYear = (opts && opts.maxYear) || (new Date().getFullYear() + 1);
    // langs: one shared empty list until a tag is found (no garbage per title); callers only read it.
    var r = { base: '', year: 0, yearBare: false, quality: 0, codec: '', hdr: false, langs: NO_LANGS, clean: orig };
    if (!s) return r;
    // L1: a title the tail rules (trailing year, separators) scan once per position took tens of seconds at 100 KB. No real
    // title is this long; one that is gets no tags stripped and no base (it stays as written), at a fixed small cost.
    if (s.length > MAX_PARSE) return r;
    var dirty = false;
    // Prefix tags, up to three ("|AR| [MULTI] Title"). Most titles start with none of | [ or a capital.
    for (var n = 0; n < 3 && PREFIX_START.test(s); n++) {
      var hit = false;
      for (var p = 0; p < PREFIX_RES.length && !hit; p++) {
        var m = PREFIX_RES[p].exec(s), tg = m && tagOf(m[1]);
        if (tg && s.length > m[0].length) { pushTag(r, tg); s = s.slice(m[0].length); hit = true; dirty = true; }
      }
      if (!hit) {
        var d = DASH_RE.exec(s);
        if (d && DASH_CODES[d[1]] && s.length > d[0].length) { pushTag(r, tagOf(d[1])); s = s.slice(d[0].length); hit = true; dirty = true; }
      }
      if (!hit) break;
    }
    // Bracketed or piped codes elsewhere ("Title [AR]", "Title |EN|").
    if (s.indexOf('[') >= 0 || s.indexOf('|') >= 0) s = s.replace(BRACKET_RE, function (all, code) { var tg = tagOf(code); if (!tg) return all; pushTag(r, tg); dirty = true; return ' '; });
    if (TAG_HINT.test(s)) s = s.replace(TAG_RE, function (all, pre, word) { pushTag(r, tagOf(word)); dirty = true; return pre; });
    if (NON_ASCII.test(s)) s = s.replace(AR_TAG_RE, function (all, pre, word) { pushTag(r, word.charAt(1) === '\u062f' ? 'DUB' : 'SUB'); dirty = true; return pre; });
    if (Q_HINT.test(s)) s = s.replace(Q_RE, function (all, pre, word) {
      var w = word.toUpperCase();
      if (w === 'HDR') r.hdr = true;
      else if (w === 'HEVC' || /265$/.test(w)) r.codec = 'HEVC';
      else if (QUALITY[w] > r.quality) r.quality = QUALITY[w];
      dirty = true;
      return pre;
    });
    // Year: "(2019)" anywhere, else a trailing 2019.
    var y = /\(\s*((?:19|20)\d{2})\s*\)/.exec(s);
    if (y && +y[1] >= 1900 && +y[1] <= maxYear) {
      r.year = +y[1];
      // The common "Title (2019)": cut at the bracket; elsewhere in the title it leaves a gap to tidy.
      if (y.index + y[0].length === s.length) { s = s.slice(0, y.index); if (!dirty) r.tailYear = true; }
      else { s = s.slice(0, y.index) + ' ' + s.slice(y.index + y[0].length); dirty = true; }
    }
    var cleanTail = '';
    if (!r.year) {
      var ty = /[\s\-.]+((?:19|20)\d{2})[\s\-.|]*$/.exec(s);
      if (ty && +ty[1] >= 1900 && +ty[1] <= maxYear && HAS_TEXT.test(s.slice(0, ty.index))) {
        r.year = +ty[1]; r.yearBare = true; cleanTail = ty[1]; s = s.slice(0, ty.index);
      }
    }
    // Leftover empty brackets and separators (only when tags were taken out); then the ends.
    if (dirty) s = s.replace(/\(\s*\)|\[\s*\]|\|\s*\|/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-\u2013|:.,_]+/, '');
    s = trimEnd(s);
    if (!HAS_TEXT.test(s)) { r.base = ''; r.clean = orig; return r; }
    r.base = s;
    r.clean = cleanTail ? s + ' ' + cleanTail : s;
    return r;
  }
  function qualityLabel(q) { return QUALITY_LABEL[q] || ''; }

  var api = { searchKey: searchKey, queryWords: queryWords, distance: distance, allowedTypos: allowedTypos, skeleton: skeleton, isArabic: isArabic,
    parse: parse, qualityLabel: qualityLabel, ALT_SEP: ALT_SEP };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.titles = api; }
})(this);
