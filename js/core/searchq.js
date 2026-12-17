/*
 * Search intelligence without an external AI service (lane G2). Pure and deterministic, Node-testable.
 *
 * What it adds on top of Catalog.search (which stays the title search, unchanged and always first):
 *  - parse(q): a small, deterministic reader of the query that recognises ONLY tokens it can read
 *    reliably, in English and Arabic: a kind (film / movie / فيلم / أفلام, series / مسلسل / مسلسلات),
 *    a genre word from a fixed bilingual lexicon (action / أكشن ...), a language or version word
 *    (arabic / عربي, turkish / تركي, dubbed / مدبلج, subtitled / مترجم), a 4-digit year, a decade
 *    (90s, 1990s, nineties, التسعينات / تسعينات) and a length limit ("under 90 minutes", "less than 2 hours",
 *    "under an hour and a half", "أقل من 90 دقيقة", "أقل من ساعتين", "أقل من ساعة ونصف"; a length followed by
 *    length words it cannot read is not read at all). Every other word stays a word to find. Nothing else is
 *    understood: this is not general natural-language understanding and does not claim to be.
 *  - run(catalog, q, opts): the title search first (exact, then typo, then transliteration, as
 *    today), then "other matches": titles that satisfy the recognised constraints, and titles whose
 *    remaining words are found in metadata the item ALREADY carries (TMDB's Arabic title, cast,
 *    director, description). Nothing is fetched, guessed or estimated: a title without a genre tag
 *    has no genre, one whose length the provider did not send is left out of a length limit (and the
 *    answer says how many were left out), a genre word no title in the list carries is searched as a
 *    plain word instead (and the answer says so).
 *  - a reason for every result (title match, close spelling, genre, year, cast ...), deterministic
 *    order (title passes first, then tiers, then catalog order), one result per version group, and
 *    when nothing matches every constraint, which single constraint to drop to get results (one bounded pass).
 *
 * Visibility is the caller's hidden map (hidden categories, Kids, adult), applied exactly as
 * Catalog.search applies it (CAT.isHidden), plus the same kinds / onlyIds filters.
 * No clock, no randomness, no network, no storage. Per-item caches (_sq) are plain derived copies of
 * the item's own fields, rebuilt when a field changes (a detail page that fills cast or genre later).
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;
  var T = isNode ? require('./titles.js') : root.ITV.titles;
  var CAT = isNode ? require('./catalog.js') : root.ITV.catalog;

  function key(s) { return T.searchKey(U.normalize(s)).split(T.ALT_SEP)[0]; }
  function keyFull(s) { return T.searchKey(U.normalize(s)); }

  /* ---------------- lexicons ---------------- */
  // Genre id -> words as providers and TMDB write them (English and Arabic). Phrases are matched before
  // single words, so "science fiction" / "خيال علمي" is sci-fi, not fantasy.
  var GENRES = {
    action: ['action', 'أكشن', 'اكشن'],
    adventure: ['adventure', 'adventures', 'مغامرة', 'مغامرات'],
    animation: ['animation', 'animated', 'أنيميشن', 'انيميشن', 'رسوم متحركة', 'كرتون'],
    comedy: ['comedy', 'comedies', 'كوميدي', 'كوميديا', 'كوميدية'],
    crime: ['crime', 'جريمة', 'جرائم'],
    documentary: ['documentary', 'documentaries', 'وثائقي', 'وثائقية'],
    drama: ['drama', 'dramas', 'دراما', 'درامي'],
    family: ['family', 'عائلي', 'عائلية', 'عائلة'],
    fantasy: ['fantasy', 'فانتازيا', 'خيال'],
    history: ['history', 'historical', 'تاريخي', 'تاريخية'],
    horror: ['horror', 'رعب'],
    music: ['music', 'musical', 'موسيقي', 'موسيقية'],
    mystery: ['mystery', 'غموض'],
    romance: ['romance', 'romantic', 'رومانسي', 'رومانسية', 'رومانس'],
    scifi: ['science fiction', 'sci fi', 'scifi', 'خيال علمي'],
    thriller: ['thriller', 'thrillers', 'suspense', 'إثارة', 'تشويق'],
    war: ['war', 'حرب', 'حربي'],
    western: ['western', 'ويسترن'],
    biography: ['biography', 'biographical', 'سيرة ذاتية']
  };
  // Language / version words -> the title tags T.parse reads ("AR:", "|EN|", "مدبلج", ...).
  var LANGS = {
    AR: ['arabic', 'عربي', 'عربية', 'العربية'],
    EN: ['english', 'انجليزي', 'إنجليزي', 'انجليزية', 'إنجليزية'],
    FR: ['french', 'فرنسي', 'فرنسية'],
    TR: ['turkish', 'تركي', 'تركية'],
    DE: ['german', 'ألماني', 'ألمانية'],
    ES: ['spanish', 'إسباني', 'إسبانية'],
    HI: ['hindi', 'indian', 'هندي', 'هندية'],
    KO: ['korean', 'كوري', 'كورية'],
    DUB: ['dubbed', 'مدبلج', 'مدبلجة'],
    SUB: ['subtitled', 'مترجم', 'مترجمة']
  };
  // T.parse writes India as IN or HI depending on the tag: both mean the same here.
  var LANG_ALSO = { HI: ['IN'] };
  var KINDS = {
    movie: ['film', 'films', 'movie', 'movies', 'فيلم', 'فلم', 'أفلام', 'افلام'],
    series: ['series', 'tv series', 'tv show', 'tv shows', 'مسلسل', 'مسلسلات']
  };
  // Decades as words: Arabic as written in speech ("أفلام التسعينات", with or without ال) and English ("nineties").
  var DECADES_W = {
    1960: ['الستينات', 'الستينيات', 'ستينات', 'ستينيات', 'sixties'],
    1970: ['السبعينات', 'السبعينيات', 'سبعينات', 'سبعينيات', 'seventies'],
    1980: ['الثمانينات', 'الثمانينيات', 'ثمانينات', 'ثمانينيات', 'eighties'],
    1990: ['التسعينات', 'التسعينيات', 'تسعينات', 'تسعينيات', 'nineties'] };
  // Linking words dropped only when the query has a recognised constraint ("films from 2019",
  // "films with tom hanks"); a plain query keeps every word.
  var LINKS = ['in', 'from', 'of', 'the', 'a', 'an', 'and', 'with', 'by', 'for', 'about', 'في', 'من', 'و', 'عن', 'مع', 'سنة', 'عام'];
  // Words too common to say anything about a description.
  var STOP = ['that', 'this', 'with', 'from', 'they', 'their', 'there', 'when', 'what', 'will', 'have', 'into', 'about', 'after', 'before',
    'which', 'while', 'where', 'were', 'been', 'more', 'than', 'them', 'then', 'only', 'over', 'other', 'some', 'film', 'movie', 'story', 'series',
    'التي', 'الذي', 'الذين', 'هذا', 'هذه', 'ذلك', 'بعد', 'قبل', 'حيث', 'عندما', 'التى', 'فيلم', 'مسلسل', 'قصة'];

  // Folded word lists: phrase (space-joined folded words) -> id.
  function lexicon(map) {
    var out = { one: Object.create(null), two: Object.create(null) };
    for (var id in map) if (map.hasOwnProperty(id)) {
      for (var i = 0; i < map[id].length; i++) {
        var k = key(map[id][i]);
        if (!k) continue;
        (k.indexOf(' ') > 0 ? out.two : out.one)[k] = id;
      }
    }
    return out;
  }
  var GEN = lexicon(GENRES), LNG = lexicon(LANGS), KND = lexicon(KINDS), DEC = lexicon(DECADES_W);
  function setOf(list) { var o = Object.create(null); for (var i = 0; i < list.length; i++) o[key(list[i])] = 1; return o; }
  var LINK = setOf(LINKS), STOPW = setOf(STOP);
  var GENRE_WORDS = Object.keys(GEN.one);
  // Folded language words padded for a whole-word test inside a category name.
  function padWord(w) { return ' ' + key(w) + ' '; }
  var LANG_PAD = {};
  for (var lc in LANGS) if (LANGS.hasOwnProperty(lc)) LANG_PAD[lc] = LANGS[lc].map(padWord);

  // A word and its form without the article ال (T.queryWords): the first form that is in the table.
  function lookup(table, w) {
    if (table[w]) return table[w];
    var a = T.queryWords(w)[0];
    return a && a.length > 1 && table[a[1]] ? table[a[1]] : '';
  }
  // A genre word typed with one slip ("documentry", "thriler"): only for 7+ letters, the same first letter,
  // exactly one candidate, and only when the word is not itself a word of the catalog's titles (titleWords: the
  // catalog's title word index, Catalog._wordIdx.post). Without that index nothing is read as a slip: "auction",
  // "mastery" or "comely" are real words, never Action / Mystery / Comedy by a slip.
  function nearGenre(w, titleWords) {
    if (!titleWords || w.length < 7 || /\d/.test(w) || titleWords[w]) return '';
    var found = '', n = 0;
    for (var i = 0; i < GENRE_WORDS.length; i++) {
      var g = GENRE_WORDS[i];
      if (g.length < 6 || g.charAt(0) !== w.charAt(0)) continue;
      if (T.distance(w, g, 1) <= 1 && found !== GEN.one[g]) { found = GEN.one[g]; n++; }
    }
    return n === 1 ? found : '';
  }

  /* ---------------- query parsing ---------------- */
  var DUR_EN = /(^| )(under|less than|below|shorter than|at most|up to|max)( (\d{1,3}|an|a|one))?( and a half)? ?(minutes|minute|mins|min|m|hours|hour|hrs|hr|h)(?= |$)/;
  var DUR_AR = /(^| )(اقل من|تحت|اقصر من|حتي)( (\d{1,3}))? ?(دقيقه|دقائق|دقايق|د|ساعه|ساعات|ساعتين)(?= |$)/;
  // What may follow an hour: "and a half", "and a quarter", "30 minutes"; "ونصف" / "ونص", "وربع", "إلا ربع", "و30 دقيقة".
  var HOUR_EN = [[/^( and)? (a )?half(?= |$)/, 30], [/^( and)? (a )?quarter(?= |$)/, 15], [/^( and)? (\d{1,2}) ?(minutes|minute|mins|min|m)(?= |$)/, 0]];
  var HOUR_AR = [[/^ (و ?)?(نصف|نص)(?= |$)/, 30], [/^ (و ?)?ربع(?= |$)/, 15], [/^ الا ربع(?= |$)/, -15], [/^ (و ?)?(\d{1,2}) ?(دقيقه|دقائق|دقايق|د)(?= |$)/, 0]];
  // After a length, words that still talk about a length but were not read: the length is then not read at all
  // (left as words) rather than read wrong ("under an hour and a third" is never "under 60 minutes").
  var LEN_REST_EN = /^ (and )?(a |an )?(half|quarter|third|\d{1,3} ?(minutes|minute|mins|min|m|hours|hour|hrs|hr|h)|minutes|minute|mins|min|hours|hour|hrs|hr)(?= |$)/;
  var LEN_REST_AR = /^ (و ?|الا )?(نصف|نص|ربع|ثلث|\d{1,3}|دقيقه|دقائق|دقايق|ساعه|ساعات|ساعتين)(?= |$)/;
  // A length limit in the folded query -> {at, end, mins} or null (nothing read, or something read only in part).
  function readLength(main) {
    var m = DUR_EN.exec(main), mins = 0, hour = false, more = HOUR_EN, rest = LEN_REST_EN;
    if (m) {
      // A number, or "an" / "a" / "one" ("under an hour"); without either there is nothing to read.
      var n = m[4] ? (/^\d+$/.test(m[4]) ? +m[4] : 1) : 0;
      hour = /^h/.test(m[6]);
      if (m[5] && !hour) return null; // "90 and a half minutes"
      mins = hour ? n * 60 + (m[5] && n ? 30 : 0) : n;
    } else if ((m = DUR_AR.exec(main))) {
      var na = m[4] ? +m[4] : 0, ua = m[5];
      more = HOUR_AR; rest = LEN_REST_AR;
      hour = ua === 'ساعه' || ua === 'ساعات' || ua === 'ساعتين';
      if (ua === 'ساعتين') mins = na ? 0 : 120; // "أقل من ساعتين" (the dual is already the number)
      else if (hour) mins = (na || 1) * 60;
      else mins = na;
    } else return null;
    if (!mins) return null;
    var end = m.index + m[0].length, tail = main.slice(end);
    if (hour) {
      for (var i = 0; i < more.length; i++) {
        var x = more[i][0].exec(tail);
        if (!x) continue;
        var add = more[i][1] || +x[2];
        if (!more[i][1] && add >= 60) return null;
        mins += add; end += x[0].length; tail = main.slice(end);
        break;
      }
      // "under 1 hour 30" (no unit): a number right after an hour is part of the length, unread.
      if (/^ \d{1,2}(?= |$)/.test(tail)) return null;
    }
    if (rest.test(tail)) return null;
    return mins >= 1 && mins <= 600 ? { at: m.index + m[1].length, end: end, mins: mins } : null;
  }
  /*
   * parse(q, {maxYear}) -> {
   *   raw, key (folded query), structured (true when a constraint was recognised),
   *   kind: '' | 'movie' | 'series', genres: [{id, word}], langs: [{code, word}], year, decade, maxMin,
   *   words: [the words left to find], cons: [{k, v, word}] (each recognised constraint, in query order)
   * }
   */
  function parse(q, opts) {
    var maxYear = (opts && opts.maxYear) || 2100;
    var r = { raw: String(q == null ? '' : q), key: '', structured: false, kind: '', genres: [], langs: [], year: 0, decade: 0, maxMin: 0, words: [], cons: [] };
    var main = key(r.raw);
    r.key = main;
    if (!main) return r;
    main = main.replace(/(^| )(\d0) s(?= |$)/g, '$1$2s'); // "90's" folds to "90 s"
    var len = readLength(main);
    if (len) {
      r.maxMin = len.mins;
      main = main.slice(0, len.at) + ' \u0001 ' + main.slice(len.end);
    }
    var toks = main.split(' '), links = [], order = [];
    for (var i = 0; i < toks.length; i++) {
      var w = toks[i];
      if (!w) continue;
      if (w === '\u0001') { order.push({ k: 'under', v: r.maxMin }); continue; }
      var two = i + 1 < toks.length && toks[i + 1] && toks[i + 1] !== '\u0001' ? w + ' ' + toks[i + 1] : '', id;
      if (two && (id = GEN.two[two]) && !hasGenre(r, id)) { r.genres.push({ id: id, word: two }); order.push({ k: 'genre', v: id, word: two }); i++; continue; }
      if (two && (id = KND.two[two]) && !r.kind) { r.kind = id; order.push({ k: 'kind', v: id, word: two }); i++; continue; }
      if (/^(19|20)\d\d$/.test(w) && +w <= maxYear && !r.year && !r.decade) { r.year = +w; order.push({ k: 'year', v: r.year, word: w }); continue; }
      var dm = /^((19|20)?(\d)0)s$/.exec(w);
      if (dm && !r.year && !r.decade) {
        r.decade = dm[2] ? +dm[1] : (+dm[3] <= 2 ? 2000 : 1900) + (+dm[3]) * 10;
        order.push({ k: 'decade', v: r.decade, word: w }); continue;
      }
      if ((id = lookup(DEC.one, w)) && !r.year && !r.decade) { r.decade = +id; order.push({ k: 'decade', v: r.decade, word: w }); continue; }
      if ((id = lookup(KND.one, w)) && !r.kind) { r.kind = id; order.push({ k: 'kind', v: id, word: w }); continue; }
      if ((id = lookup(LNG.one, w)) && !hasLang(r, id)) { r.langs.push({ code: id, word: w }); order.push({ k: 'lang', v: id, word: w }); continue; }
      if (((id = lookup(GEN.one, w)) || (id = nearGenre(w, opts && opts.titleWords))) && !hasGenre(r, id)) { r.genres.push({ id: id, word: w }); order.push({ k: 'genre', v: id, word: w }); continue; }
      if (LINK[w]) { links.push(w); continue; }
      r.words.push(w);
    }
    r.structured = !!(r.genres.length || r.langs.length || r.year || r.decade || r.maxMin || (r.kind && r.words.length));
    if (!r.structured) {
      // Nothing reliable was read: the query is words only, as typed (a lone "movies" stays a title word).
      r.kind = ''; r.genres = []; r.langs = []; r.words = r.key.split(' ').filter(Boolean); r.cons = [];
      return r;
    }
    if (r.words.length) order.push({ k: 'words', v: r.words.join(' ') });
    r.cons = order;
    return r;
  }
  function hasGenre(r, id) { for (var i = 0; i < r.genres.length; i++) if (r.genres[i].id === id) return true; return false; }
  function hasLang(r, id) { for (var i = 0; i < r.langs.length; i++) if (r.langs[i].code === id) return true; return false; }

  /* ---------------- per-item metadata (derived, cached on the item) ---------------- */
  var tagMemo = Object.create(null), tagMemoN = 0;
  // Genre ids of a genre text -> {id: tag as written}. Memoised per distinct text (a catalog repeats a few
  // thousand genre strings), bounded.
  function genreIds(text) {
    var c = tagMemo[text];
    if (c) return c;
    if (tagMemoN > 5000) { tagMemo = Object.create(null); tagMemoN = 0; }
    c = Object.create(null);
    var tags = CAT.genresOf({ genre: text.replace(/[\u060C;&]/g, ',') });
    for (var t = 0; t < tags.length; t++) {
      var ws = key(tags[t]).split(' ');
      for (var i = 0; i < ws.length; i++) {
        var id = ws[i + 1] && GEN.two[ws[i] + ' ' + ws[i + 1]];
        if (id) { if (!c[id]) c[id] = tags[t]; i++; continue; }
        id = lookup(GEN.one, ws[i]);
        if (id && !c[id]) c[id] = tags[t];
      }
    }
    tagMemo[text] = c; tagMemoN++;
    return c;
  }
  function genresOfItem(it) {
    var g = typeof it.genre === 'string' ? it.genre : '', ga = typeof it.genreAr === 'string' ? it.genreAr : '';
    if (!g && !ga) return null;
    return genreIds(ga ? g + ',' + ga : g);
  }
  var groupMemo = Object.create(null), groupMemoN = 0;
  function groupKey(name) {
    var c = groupMemo[name];
    if (c != null) return c;
    if (groupMemoN > 5000) { groupMemo = Object.create(null); groupMemoN = 0; }
    groupMemoN++;
    return (groupMemo[name] = ' ' + keyFull(name).replace(T.ALT_SEP, ' ') + ' ');
  }
  // Names of a cast / director text, as written (for the reason shown) and folded in one pass: separators become
  // " _ " (U.normalize keeps "_", a word character), so the whole field is folded once and split afterwards.
  var NAME_SEP = /\s*[,\u060C;\/|]\s*/;
  // The matching name as the provider wrote it (folded one by one, only for a title that matched).
  function asWritten(raw, sw) {
    var list = String(raw).split(NAME_SEP);
    for (var i = 0; i < list.length; i++) if (wordsIn(' ' + key(list[i]) + ' ', sw)) return list[i].trim();
    return '';
  }
  function foldNames(s) { return ' ' + key(String(s).slice(0, 1000).split(NAME_SEP).join(' _ ')) + ' '; }
  // Folded copies of the fields search reads, rebuilt only when the field itself changed (compared by reference
  // to the item's own strings: nothing is concatenated or copied to find out).
  // Description matching reads the first PLOT_CHARS characters of each description (English and Arabic), cut at a
  // word boundary: enough for what a description is about, and a bounded copy per title.
  var PLOT_CHARS = 500;
  function clip(s) {
    s = String(s);
    if (s.length <= PLOT_CHARS) return s;
    var c = s.slice(0, PLOT_CHARS), sp = c.lastIndexOf(' ');
    return sp > 0 ? c.slice(0, sp) : c;
  }
  function fields(it) {
    var c = it._sq;
    if (!c) c = it._sq = { c: null, cn: '', d: null, dn: '', a: null, an: '', p: null, pa: null, pn: '' };
    if (c.c !== (it.cast || '')) { c.c = it.cast || ''; c.cn = c.c ? foldNames(c.c) : ''; }
    if (c.d !== (it.director || '')) { c.d = it.director || ''; c.dn = c.d ? foldNames(c.d) : ''; }
    if (c.a !== (it.titleAr || '')) { c.a = it.titleAr || ''; c.an = c.a ? keyFull(c.a) : ''; }
    var p0 = it.plot || '', p1 = it.plotAr || '';
    if (c.p !== p0 || c.pa !== p1) {
      c.p = p0; c.pa = p1;
      var s = p0 && p1 ? clip(p0) + ' ' + clip(p1) : clip(p0 || p1);
      c.pn = s ? ' ' + keyFull(s).replace(T.ALT_SEP, ' ') + ' ' : '';
    }
    return c;
  }
  function hasMeta(it) { return !!(it.cast || it.director || it.titleAr || it.plot || it.plotAr); }
  function wordsIn(k, qw) {
    for (var w = 0; w < qw.length; w++) if (k.indexOf(qw[w][0]) < 0 && !(qw[w].length > 1 && k.indexOf(qw[w][1]) >= 0)) return false;
    return true;
  }
  // Every word starts a word of the title key k (sw: pad(qw, ' ', '')), without building ' ' + k for each title.
  function startsIn(k, qw, sw) {
    for (var w = 0; w < qw.length; w++) {
      var f = qw[w], s = sw[w];
      if (k.lastIndexOf(f[0], 0) !== 0 && k.indexOf(s[0]) < 0 && !(f.length > 1 && (k.lastIndexOf(f[1], 0) === 0 || k.indexOf(s[1]) >= 0))) return false;
    }
    return true;
  }
  // pad(qw, ' ', '') -> each word form with a space before (a word start), pad(qw, ' ', ' ') -> a whole word.
  function pad(qw, a, b) { return qw.map(function (f) { return f.map(function (x) { return a + x + b; }); }); }
  // Every word starts a word of ONE name ("tom han" finds Tom Hanks; "ali" does not find Khalil). sw: pad(qw, ' ', '').
  // Returns the folded name (scan() looks up the name as written only for the hits it returns), or null. A quick test
  // on the whole field first: most titles fail it at once.
  function nameHas(folded, sw) {
    if (!folded || !wordsIn(folded, sw)) return null;
    var parts = folded.split(' _ ');
    for (var i = 0; i < parts.length; i++) if (wordsIn(' ' + parts[i] + ' ', sw)) return parts[i];
    return null;
  }
  // Whole words of 4+ letters that say something, all of them in the description. ww: pad(qw, ' ', ' ').
  function plotHas(pn, ww) { return !!pn && wordsIn(pn, ww); }
  function plotWordsOk(qw) {
    if (!qw.length) return false;
    for (var w = 0; w < qw.length; w++) { var x = qw[w][qw[w].length - 1]; if (x.length < 4 || STOPW[qw[w][0]] || STOPW[x] || /^\d+$/.test(x)) return false; }
    return true;
  }
  var MIN_SEC = 60, MAX_SEC = 12 * 3600;
  function knownLength(it) { var d = +CAT.durationOf(it); return d >= MIN_SEC && d <= MAX_SEC ? d : 0; }
  function langHit(it, code) {
    var codes = [code].concat(LANG_ALSO[code] || []), i;
    if (it._lang) for (i = 0; i < codes.length; i++) if (it._lang.indexOf(codes[i]) >= 0) return { k: 'lang', v: code };
    // The provider's own category name ("Arabic Movies", "أفلام عربية"): shown as the reason.
    var gk = groupKey(it.group || ''), words = LANG_PAD[code];
    for (i = 0; i < words.length; i++) if (gk.indexOf(words[i]) >= 0) return { k: 'cat', v: it.group };
    return null;
  }
  function genresOk(gm, genres) { for (var i = 0; i < genres.length; i++) if (!gm[genres[i].id]) return false; return true; }
  function langsOk(it, langs) { for (var i = 0; i < langs.length; i++) if (!langHit(it, langs[i].code)) return false; return true; }
  function yearOk(y, p) { return !!y && (!p.year || y === p.year) && (!p.decade || Math.floor(y / 10) * 10 === p.decade); }
  // A film or series the caller lets this viewer see (the same gates as Catalog.search).
  function visible(it, o) {
    var kd = it.kind;
    return (kd === 'movie' || kd === 'series') && !!o.kinds[kd] && !(o.hidden && CAT.isHidden(it, o.hidden)) && !(o.onlyIds && !o.onlyIds[it.id]);
  }

  /* ---------------- the field scan ---------------- */
  // The words left to find, folded once per query.
  function wordCtx(words) {
    var qw = words.length ? T.queryWords(words.join(' ')) : [];
    return { words: words, qw: qw, sw: pad(qw, ' ', ''), ww: pad(qw, ' ', ' '), plotOk: plotWordsOk(qw), mk: '', mv: null };
  }
  // The query's words in one title -> its tier (1 title words / Arabic title, 2 cast / director, 3 description), or 0.
  // Sets ctx.mk / ctx.mv to the reason. In a structured query each word must START a word of the title (the title
  // search already found titles holding the words anywhere), so "films ali" does not rank Khalil above Ali's cast.
  function wordHit(it, ctx, plain) {
    var tk = it._s != null ? it._s : it._n, mv;
    ctx.mk = ''; ctx.mv = null;
    if (!plain && tk && startsIn(tk, ctx.qw, ctx.sw)) { ctx.mk = 'words'; return 1; }
    if (!hasMeta(it)) return 0;
    var f = fields(it);
    if (f.an && wordsIn(f.an, ctx.qw)) { ctx.mk = 'alias'; ctx.mv = it.titleAr; return 1; }
    if ((mv = nameHas(f.cn, ctx.sw))) { ctx.mk = 'cast'; ctx.mv = mv; return 2; }
    if ((mv = nameHas(f.dn, ctx.sw))) { ctx.mk = 'director'; ctx.mv = mv; return 2; }
    if (ctx.plotOk && plotHas(f.pn, ctx.ww)) { ctx.mk = 'plot'; ctx.mv = ctx.words.join(' '); return 3; }
    return 0;
  }
  // The reasons of one hit for the constraints of q (written only for hits).
  function reasons(it, q, ctx, gm, y, len) {
    var why = [], i;
    if (q.words.length && ctx.mk) why.push(ctx.mv == null ? { k: ctx.mk } : { k: ctx.mk, v: ctx.mv });
    for (i = 0; i < q.genres.length; i++) why.push({ k: 'genre', v: gm[q.genres[i].id] });
    if (y && (q.year || q.decade)) why.push({ k: 'year', v: y });
    for (i = 0; i < q.langs.length; i++) why.push(langHit(it, q.langs[i].code));
    if (len && q.maxMin) why.push({ k: 'length', v: Math.round(len / 60) });
    return why;
  }
  // Hits sorted (tier, then catalog order); the cast / director name as the provider wrote it for those shown.
  function finish(hits, sw, show) {
    hits.sort(function (a, b) { return a.tier - b.tier || a.i - b.i; });
    for (var h = 0; h < hits.length && h < (show || 400); h++) {
      var w0 = hits[h].why[0];
      if (w0 && (w0.k === 'cast' || w0.k === 'director')) w0.v = asWritten(w0.k === 'cast' ? hits[h].it.cast : hits[h].it.director, sw) || w0.v;
    }
    return hits;
  }
  // One pass over the visible films and series. p: a parse() result.
  // Returns {hits: [{it, why, tier, i}], unknownLen, seen: {genreId: label}}.
  // cap: at most that many hits per tier (each tier keeps catalog order, so the head of the list is the same), and stop
  // once the first tier is full, except with a length limit, whose count of unknown lengths covers the whole list.
  // show: how many hits need their reasons complete (the rest are never shown).
  // unknownLen counts version groups (one film in three versions is one title left out), not list entries.
  function scan(cat, p, o, plain, cap, show) {
    var items = cat.items, ctx = wordCtx(p.words), hits = [], seen = Object.create(null), unknownG = Object.create(null), hitG = Object.create(null);
    var needG = p.genres.length, per = [0, 0, 0, 0], unknownLen = 0, gm, len, y, tier, gid;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!visible(it, o)) continue;
      // A plain query looks only at metadata: most list items carry none, and are skipped without a copy.
      if (plain && !hasMeta(it)) continue;
      // Every test first, without allocating; the reasons are written only for a hit.
      gm = null;
      if (needG) {
        gm = genresOfItem(it);
        if (!gm) continue;
        for (gid in gm) if (!seen[gid]) seen[gid] = gm[gid];
        if (!genresOk(gm, p.genres)) continue;
      }
      if (p.kind && it.kind !== p.kind) continue;
      y = 0;
      if (p.year || p.decade) { y = CAT.yearOf(it); if (!yearOk(y, p)) continue; }
      if (!langsOk(it, p.langs)) continue;
      tier = 1;
      if (ctx.qw.length && !(tier = wordHit(it, ctx, plain))) continue;
      len = 0;
      if (p.maxMin) {
        len = knownLength(it);
        // A title with no other version counts at once; versions of one group count once (a map only for them).
        if (!len) { if (!it._g) unknownLen++; else unknownG[it._g] = 1; continue; }
        if (len > p.maxMin * 60) continue;
        if (it._g) hitG[it._g] = 1;
      }
      // Hits of one tier keep catalog order, so past `cap` of a tier the rest would never be shown.
      if (cap && per[tier] >= cap) continue;
      per[tier]++;
      hits.push({ it: it, why: reasons(it, p, ctx, gm, y, len), tier: tier, i: i });
      if (tier === 1 && cap && per[1] >= cap && !p.maxMin) break; // nothing later can rank higher
    }
    // A group with a version of known length that fits is not "left out".
    for (gid in unknownG) if (!hitG[gid]) unknownLen++;
    return { hits: finish(hits, ctx.sw, show), unknownLen: unknownLen, seen: seen };
  }
  function without(p, idx) {
    var c = p.cons[idx], q = { kind: p.kind, genres: p.genres, langs: p.langs, year: p.year, decade: p.decade, maxMin: p.maxMin, words: p.words, cons: [] };
    if (c.k === 'kind') q.kind = '';
    else if (c.k === 'genre') q.genres = p.genres.filter(function (g) { return g.id !== c.v; });
    else if (c.k === 'lang') q.langs = p.langs.filter(function (l) { return l.code !== c.v; });
    else if (c.k === 'year') q.year = 0;
    else if (c.k === 'decade') q.decade = 0;
    else if (c.k === 'under') q.maxMin = 0;
    else if (c.k === 'words') q.words = [];
    for (var i = 0; i < p.cons.length; i++) if (i !== idx) q.cons.push(p.cons[i]);
    return q;
  }
  // Something is left to look for (a lone kind lists every film: that is the Movies screen, not a search).
  function meaningful(q) { return !!(q.genres.length || q.langs.length || q.year || q.decade || q.maxMin || q.words.length); }

  /*
   * The "Without ..." lists, all in ONE pass over the catalog (not one pass per constraint): each visible title is
   * tested against the constraints, cheapest first, and stops at its second failure; a title that fails exactly one
   * goes to that constraint's list. Bounded: only the first RELAX_CONS constraints are offered for dropping (the
   * others must hold), each list keeps at most `cap` hits per tier, the pass stops once every list is full, and it
   * looks at no more than `budget` visible titles.
   */
  var RELAX_CONS = 6, RELAX_BUDGET = 150000;
  function relaxScan(cat, p, o, cap, show, budget) {
    var cons = p.cons, n = Math.min(cons.length, RELAX_CONS), qs = [], lists = [], per = [], full = [], open = 0, c, wc = -1;
    for (c = 0; c < cons.length; c++) if (cons[c].k === 'words') wc = c;
    for (c = 0; c < n; c++) {
      var q = without(p, c);
      qs.push(meaningful(q) ? q : null);
      lists.push([]); per.push([0, 0, 0, 0]); full.push(!qs[c]);
      if (qs[c]) open++;
    }
    if (!open) return [];
    var items = cat.items, ctx = wordCtx(p.words), looked = 0, fail, nf, gm, y, len, tier, ok;
    for (var i = 0; i < items.length && open; i++) {
      var it = items[i];
      if (!visible(it, o)) continue;
      if (++looked > budget) break;
      fail = -1; nf = 0; gm = undefined; y = undefined; len = undefined;
      for (c = 0; c < cons.length && nf < 2; c++) {
        var k = cons[c].k, v = cons[c].v;
        if (k === 'words') continue; // the costliest, last
        if (k === 'kind') ok = it.kind === v;
        else if (k === 'genre') { if (gm === undefined) gm = genresOfItem(it); ok = !!(gm && gm[v]); }
        else if (k === 'lang') ok = !!langHit(it, v);
        else if (k === 'year' || k === 'decade') { if (y === undefined) y = CAT.yearOf(it) || 0; ok = !!y && (k === 'year' ? y === v : Math.floor(y / 10) * 10 === v); }
        else if (k === 'under') { if (len === undefined) len = knownLength(it); ok = !!len && len <= v * 60; }
        else ok = true;
        if (!ok) { nf += c < n ? 1 : 2; fail = c; }
      }
      if (nf > 1 || (nf === 1 && (!qs[fail] || full[fail]))) continue;
      tier = 1;
      if (wc >= 0) {
        tier = wordHit(it, ctx, false);
        if (!tier) {
          if (nf || wc >= n || !qs[wc] || full[wc]) continue;
          fail = wc; tier = 1; ctx.mk = '';
        }
      }
      if (fail < 0) continue; // fits everything: not a relaxed answer (only reached past the main list's caps)
      if (per[fail][tier] >= cap) continue;
      per[fail][tier]++;
      lists[fail].push({ it: it, why: reasons(it, qs[fail], ctx, gm, y, len), tier: tier, i: i });
      if (tier === 1 && per[fail][1] >= cap) { full[fail] = true; open--; }
    }
    var out = [];
    for (c = 0; c < n; c++) if (lists[c].length) out.push({ c: c, hits: finish(lists[c], ctx.sw, show) });
    return out;
  }

  /*
   * run(catalog, q, opts) -> {
   *   parsed, items (one per version group, title matches first), why: {id: [{k, v}]},
   *   titleCount (how many of items came from the title search), understood: [cons] (empty for a plain query),
   *   unknownLen (version groups left out of a length limit because their length is unknown),
   *   genreMissing: [words read as a genre that no visible title carries; searched as words instead],
   *   relax: [] | [{drop: con, items, why}] (only when nothing matched: one entry per constraint whose removal finds something)
   * }
   * opts: {kinds, hidden, onlyIds, limit (300), translit, fuzzy, prefer(groupId) -> preferred version id, maxYear, relaxLimit (20),
   *   relaxBudget (150,000 titles)}
   */
  function run(cat, q, opts) {
    var o = opts || {}, limit = o.limit || 300;
    var kinds = o.kinds || { live: 1, movie: 1, series: 1 };
    var so = { kinds: kinds, hidden: o.hidden, onlyIds: o.onlyIds || null };
    // A genre word with one slip is read only against the title word index (built in idle slices by prepareSearch).
    var wi = cat._wordIdx;
    var p = parse(q, { maxYear: o.maxYear, titleWords: wi && wi.done ? wi.post : null });
    var out = { parsed: p, items: [], why: Object.create(null), titleCount: 0, understood: [], unknownLen: 0, genreMissing: [], relax: [] };
    if (!p.key) return out;
    var tw = Object.create(null); // ids are provider data: '__proto__' stays a plain key
    var title = cat.search(q, { limit: limit, kinds: kinds, hidden: o.hidden, onlyIds: o.onlyIds, translit: !!o.translit, fuzzy: o.fuzzy, why: tw });
    var plain = !p.structured, sc = null, hits = [];
    // Field matches: a structured query, or a plain one of 3+ characters (cast, director, Arabic title, description).
    // (A plain query whose title matches already fill the list has no room for them: skipped.)
    if (!plain || (p.key.replace(/ /g, '').length >= 3 && title.length < limit)) {
      sc = scan(cat, p, so, plain, limit * 2, limit);
      // A genre word no visible title carries is not a genre here: look for it as a word instead (one more pass, once).
      var miss = p.genres.filter(function (g) { return !sc.seen[g.id]; });
      if (miss.length) {
        var seen0 = sc.seen, words = p.words.slice();
        miss.forEach(function (g) { words.push(g.word); out.genreMissing.push(g.word); });
        var cons = p.cons.filter(function (c) { return c.k !== 'words' && !(c.k === 'genre' && !seen0[c.v]); });
        cons.push({ k: 'words', v: words.join(' ') });
        p = { raw: p.raw, key: p.key, structured: cons.length > 1, kind: p.kind, genres: p.genres.filter(function (g) { return seen0[g.id]; }), langs: p.langs,
          year: p.year, decade: p.decade, maxMin: p.maxMin, words: words, cons: cons };
        // Only words are left: a plain query after all (the title search above already looked for them).
        if (!p.structured) { p.kind = ''; p.cons = []; plain = true; }
        out.parsed = p;
        sc = scan(cat, p, so, plain, limit * 2, limit);
        sc.seen = seen0;
      }
      if (!plain && !meaningful(p)) sc = { hits: [], unknownLen: 0, seen: sc.seen };
      hits = sc.hits;
      out.unknownLen = sc.unknownLen;
      // The tag as the catalog writes it names the genre in "Understood as".
      p.cons.forEach(function (c) { if (c.k === 'genre' && sc.seen[c.v]) c.label = sc.seen[c.v]; });
    }
    if (!plain) out.understood = p.cons;
    var all = [], whyAll = Object.create(null), byGroup = Object.create(null), i, it;
    for (i = 0; i < title.length; i++) {
      it = title[i];
      whyAll[it.id] = [{ k: tw[it.id] || 'title' }];
      all.push(it);
    }
    var seenId = Object.create(null);
    for (i = 0; i < all.length; i++) seenId[all[i].id] = 1;
    for (i = 0; i < hits.length && all.length < limit; i++) {
      it = hits[i].it;
      if (seenId[it.id]) continue;
      seenId[it.id] = 1;
      whyAll[it.id] = hits[i].why;
      all.push(it);
    }
    for (i = 0; i < all.length; i++) { var g = all[i]._g; if (g && !byGroup[g]) byGroup[g] = whyAll[all[i].id]; }
    var titleIds = Object.create(null);
    for (i = 0; i < title.length; i++) titleIds[title[i]._g || title[i].id] = 1;
    var items = cat.collapse(all, o.prefer || null);
    for (i = 0; i < items.length; i++) {
      it = items[i];
      out.why[it.id] = whyAll[it.id] || (it._g && byGroup[it._g]) || [];
      if (titleIds[it._g || it.id]) out.titleCount++;
    }
    out.items = items;
    // Nothing at all: which single constraint, dropped, finds something (one bounded pass for all of them).
    if (!items.length && !plain && p.cons.length > 1) {
      var rl = o.relaxLimit || 20;
      relaxScan(cat, p, so, rl * 3, rl * 3, o.relaxBudget || RELAX_BUDGET).forEach(function (x) {
        var r = { drop: p.cons[x.c], items: [], why: Object.create(null) }, list = [], whyR = Object.create(null), j;
        for (j = 0; j < x.hits.length; j++) { list.push(x.hits[j].it); whyR[x.hits[j].it.id] = x.hits[j].why; }
        list = cat.collapse(list, o.prefer || null).slice(0, rl);
        for (j = 0; j < list.length; j++) r.why[list[j].id] = whyR[list[j].id] || (list[j]._g && groupWhy(x.hits, list[j]._g)) || [];
        r.items = list;
        out.relax.push(r);
      });
    }
    return out;
  }
  function groupWhy(hits, g) { for (var i = 0; i < hits.length; i++) if (hits[i].it._g === g) return hits[i].why; return null; }

  /* ---------------- words for the screen ---------------- */
  // One constraint as the viewer reads it. I: the i18n api ({t}).
  function conLabel(c, I) {
    var t = I.t;
    if (c.k === 'kind') return t(c.v === 'series' ? 'search.c.series' : 'search.c.movie');
    if (c.k === 'genre') return t('search.c.genre', { v: c.label || c.word });
    if (c.k === 'year') return t('search.c.year', { v: c.v });
    if (c.k === 'decade') return t('search.c.decade', { v: c.v });
    if (c.k === 'under') return t('search.c.under', { v: t('common.minutes', { n: c.v }) });
    if (c.k === 'lang') { var l = t('lang.' + c.v); return t('search.c.lang', { v: l === 'lang.' + c.v ? c.v : l }); }
    if (c.k === 'words') return t('search.c.words', { v: c.v });
    return '';
  }
  function understood(cons, I) { return cons.map(function (c) { return conLabel(c, I); }).filter(Boolean).join(' \u00B7 '); }
  // Why one result is here, short enough for a card's second line.
  function whyText(list, I) {
    var t = I.t, out = [];
    for (var i = 0; i < (list || []).length && out.length < 3; i++) {
      var w = list[i];
      if (w.k === 'title' || w.k === 'words') out.push(t('search.why.title'));
      else if (w.k === 'typo') out.push(t('search.why.typo'));
      else if (w.k === 'translit') out.push(t('search.why.translit'));
      else if (w.k === 'alias') out.push(t('search.why.alias', { v: w.v }));
      else if (w.k === 'cast') out.push(t('search.why.cast', { v: w.v }));
      else if (w.k === 'director') out.push(t('search.why.director', { v: w.v }));
      else if (w.k === 'plot') out.push(t('search.why.plot', { v: w.v }));
      else if (w.k === 'genre') out.push(t('search.why.genre', { v: w.v }));
      else if (w.k === 'year') out.push(String(w.v));
      else if (w.k === 'lang') { var l = t('lang.' + w.v); out.push(l === 'lang.' + w.v ? w.v : l); }
      else if (w.k === 'cat') out.push(t('search.why.cat', { v: w.v }));
      else if (w.k === 'length') out.push(t('common.minutes', { n: w.v }));
    }
    return out.join(' \u00B7 ');
  }

  /*
   * prepare(catalog, budget) -> true when done: folds the metadata copies of up to `budget` titles per call, so the
   * app can do it in idle slices after a catalog build (like Catalog.prepareSearch) instead of in the first query
   * (measured: about 0.5 s at 100,000 titles that all carry cast and director, on a desktop CPU). Bounded by the
   * catalog itself (one small object per title that carries such metadata; descriptions folded only up to their first
   * 500 characters), dropped with the catalog, never stored. The app starts it only once the Search screen was opened.
   */
  function prepare(cat, budget) {
    var items = cat.items, pos = cat._sqPos || 0, end = Math.min(items.length, pos + (budget || 3000));
    for (var i = pos; i < end; i++) { var it = items[i]; if ((it.kind === 'movie' || it.kind === 'series') && hasMeta(it)) fields(it); }
    cat._sqPos = end;
    return end >= items.length;
  }

  var api = { parse: parse, run: run, prepare: prepare, conLabel: conLabel, understood: understood, whyText: whyText, GENRES: GENRES, LANGS: LANGS };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.searchq = api; }
})(this);
