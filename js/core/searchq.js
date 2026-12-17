/*
 * Search intelligence without an external AI service (lane G2). Pure and deterministic, Node-testable.
 *
 * What it adds on top of Catalog.search (which stays the title search, unchanged and always first):
 *  - parse(q): a small, deterministic reader of the query that recognises ONLY tokens it can read
 *    reliably, in English and Arabic: a kind (film / movie / فيلم / أفلام, series / مسلسل / مسلسلات),
 *    a genre word from a fixed bilingual lexicon (action / أكشن ...), a language or version word
 *    (arabic / عربي, turkish / تركي, dubbed / مدبلج, subtitled / مترجم), a 4-digit year, a decade
 *    (90s, 1990s, التسعينات) and a length limit ("under 90 minutes", "less than 2 hours",
 *    "أقل من 90 دقيقة", "أقل من ساعتين"). Every other word stays a word to find. Nothing else is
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
 *    when nothing matches every constraint, which single constraint to drop to get results.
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
    action: ['action', 'أكشن', 'اكشن', 'حركة'],
    adventure: ['adventure', 'adventures', 'مغامرة', 'مغامرات'],
    animation: ['animation', 'animated', 'أنيميشن', 'انيميشن', 'رسوم متحركة', 'كرتون'],
    comedy: ['comedy', 'comedies', 'كوميدي', 'كوميديا', 'كوميدية'],
    crime: ['crime', 'جريمة', 'جرائم'],
    documentary: ['documentary', 'documentaries', 'وثائقي', 'وثائقية'],
    drama: ['drama', 'dramas', 'دراما', 'درامي'],
    family: ['family', 'عائلي', 'عائلية'],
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
  // Arabic decades as written in speech ("أفلام التسعينات").
  var DECADES_AR = { 1960: ['الستينات', 'الستينيات'], 1970: ['السبعينات', 'السبعينيات'], 1980: ['الثمانينات', 'الثمانينيات'],
    1990: ['التسعينات', 'التسعينيات'] };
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
  var GEN = lexicon(GENRES), LNG = lexicon(LANGS), KND = lexicon(KINDS), DEC = lexicon(DECADES_AR);
  function setOf(list) { var o = Object.create(null); for (var i = 0; i < list.length; i++) o[key(list[i])] = 1; return o; }
  var LINK = setOf(LINKS), STOPW = setOf(STOP);
  var GENRE_WORDS = Object.keys(GEN.one);
  // Folded language words padded for a whole-word test inside a category name.
  var LANG_PAD = {};
  for (var lc in LANGS) if (LANGS.hasOwnProperty(lc)) LANG_PAD[lc] = LANGS[lc].map(function (w) { return ' ' + key(w) + ' '; });

  // A word and its form without the article ال (T.queryWords): the first form that is in the table.
  function lookup(table, w) {
    if (table[w]) return table[w];
    var a = T.queryWords(w)[0];
    return a && a.length > 1 && table[a[1]] ? table[a[1]] : '';
  }
  // A genre word typed with one slip ("documentry", "thriler"): only for 6+ letters, the same first letter
  // and exactly one candidate, so a short title word never turns into a genre.
  function nearGenre(w) {
    if (w.length < 6 || /\d/.test(w)) return '';
    var found = '', n = 0;
    for (var i = 0; i < GENRE_WORDS.length; i++) {
      var g = GENRE_WORDS[i];
      if (g.length < 6 || g.charAt(0) !== w.charAt(0)) continue;
      if (T.distance(w, g, 1) <= 1 && found !== GEN.one[g]) { found = GEN.one[g]; n++; }
    }
    return n === 1 ? found : '';
  }

  /* ---------------- query parsing ---------------- */
  var DUR_EN = /(^| )(under|less than|below|shorter than|at most|up to|max)( (\d{1,3}|an|a|one))? ?(minutes|minute|mins|min|m|hours|hour|hrs|hr|h)(?= |$)/;
  var DUR_AR = /(^| )(اقل من|تحت|اقصر من|حتي)( (\d{1,3}))? ?(دقيقه|دقائق|دقايق|د|ساعه|ساعات|ساعتين)(?= |$)/;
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
    var lenAt = -1, m = DUR_EN.exec(main), mins = 0;
    if (m) {
      // A number, or "an" / "a" / "one" ("under an hour"); without either there is nothing to read.
      var n = m[4] ? (/^\d+$/.test(m[4]) ? +m[4] : 1) : 0, unit = m[5];
      mins = /^h/.test(unit) ? n * 60 : n;
    } else if ((m = DUR_AR.exec(main))) {
      var na = m[4] ? +m[4] : 0, ua = m[5];
      if (ua === 'ساعتين') mins = na ? 0 : 120; // "أقل من ساعتين" (the dual is already the number)
      else if (ua === 'ساعه' || ua === 'ساعات') mins = (na || 1) * 60;
      else mins = na;
    }
    if (m && mins >= 1 && mins <= 600) {
      r.maxMin = mins;
      lenAt = m.index + m[1].length;
      main = main.slice(0, lenAt) + ' \u0001 ' + main.slice(m.index + m[0].length);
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
      if (((id = lookup(GEN.one, w)) || (id = nearGenre(w))) && !hasGenre(r, id)) { r.genres.push({ id: id, word: w }); order.push({ k: 'genre', v: id, word: w }); continue; }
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
  // Folded copies of the fields search reads, rebuilt only when the field itself changed.
  function fields(it) {
    var c = it._sq;
    if (!c) c = it._sq = { c: null, cn: '', d: null, dn: '', a: null, an: '', p: null, pn: '' };
    if (c.c !== (it.cast || '')) { c.c = it.cast || ''; c.cn = c.c ? foldNames(c.c) : ''; }
    if (c.d !== (it.director || '')) { c.d = it.director || ''; c.dn = c.d ? foldNames(c.d) : ''; }
    if (c.a !== (it.titleAr || '')) { c.a = it.titleAr || ''; c.an = c.a ? keyFull(c.a) : ''; }
    var p = it.plotAr ? it.plot + ' ' + it.plotAr : it.plot || '';
    if (c.p !== p) { c.p = p; c.pn = p ? ' ' + keyFull(String(p).slice(0, 2000)).replace(T.ALT_SEP, ' ') + ' ' : ''; }
    return c;
  }
  function hasMeta(it) { return !!(it.cast || it.director || it.titleAr || it.plot || it.plotAr); }
  function wordsIn(k, qw) {
    for (var w = 0; w < qw.length; w++) if (k.indexOf(qw[w][0]) < 0 && !(qw[w].length > 1 && k.indexOf(qw[w][1]) >= 0)) return false;
    return true;
  }
  // pad(qw, ' ', '') -> each word form with a space before (a word start), pad(qw, ' ', ' ') -> a whole word.
  function pad(qw, a, b) { return qw.map(function (f) { return f.map(function (x) { return a + x + b; }); }); }
  // Every word starts a word of ONE name ("tom han" finds Tom Hanks; "ali" does not find Khalil). sw: pad(qw, ' ', '').
  // Returns the folded name (scan() looks up the name as written only for the hits it returns), or null. A quick test
  // on the whole field first: most titles fail it at once.
  function nameHas(folded, raw, sw, qw) {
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

  /* ---------------- the field scan ---------------- */
  // One pass over the visible films and series. p: a parse() result (or a copy with one constraint dropped).
  // Returns {hits: [{it, why, tier, i}], unknownLen, seen: {genreId: label}}.
  // cap: at most that many hits per tier (each tier keeps catalog order, so the head of the list is the same), and stop
  // once the first tier is full, except with a length limit, whose count of unknown lengths covers the whole list.
  // show: how many hits need their reasons complete (the rest are never shown).
  function scan(cat, p, o, plain, cap, show) {
    var items = cat.items, kinds = o.kinds, hidden = o.hidden, only = o.onlyIds;
    var qw = p.words.length ? T.queryWords(p.words.join(' ')) : [], sw = pad(qw, ' ', ''), ww = pad(qw, ' ', ' ');
    var plotOk = plotWordsOk(qw), hits = [], unknownLen = 0, seen = Object.create(null), gi;
    var needG = p.genres.length, nl = p.langs.length, per = [0, 0, 0, 0], gm, len, y, mk, mv, f;
    for (var i = 0; i < items.length; i++) {
      var it = items[i], kd = it.kind;
      if ((kd !== 'movie' && kd !== 'series') || !kinds[kd]) continue;
      if (hidden && CAT.isHidden(it, hidden)) continue;
      if (only && !only[it.id]) continue;
      // A plain query looks only at metadata: most list items carry none, and are skipped without a copy.
      if (plain && !hasMeta(it)) continue;
      // Every test first, without allocating; the reasons are written only for a hit.
      if (needG) {
        gm = genresOfItem(it);
        if (!gm) continue;
        for (var gid in gm) if (!seen[gid]) seen[gid] = gm[gid];
        for (gi = 0; gi < needG && gm[p.genres[gi].id]; gi++) {}
        if (gi < needG) continue;
      }
      if (p.kind && kd !== p.kind) continue;
      y = 0;
      if (p.year || p.decade) {
        y = CAT.yearOf(it);
        if (!y || (p.year && y !== p.year) || (p.decade && Math.floor(y / 10) * 10 !== p.decade)) continue;
      }
      for (gi = 0; gi < nl && langHit(it, p.langs[gi].code); gi++) {}
      if (gi < nl) continue;
      var tier = 1;
      mk = ''; mv = null;
      if (qw.length) {
        var tk = it._s != null ? it._s : it._n;
        if (!plain && tk && wordsIn(tk, qw)) mk = 'words';
        else {
          f = hasMeta(it) ? fields(it) : null;
          if (!f) continue;
          if (f.an && wordsIn(f.an, qw)) { mk = 'alias'; mv = it.titleAr; }
          else if ((mv = nameHas(f.cn, f.c, sw, qw))) { mk = 'cast'; tier = 2; }
          else if ((mv = nameHas(f.dn, f.d, sw, qw))) { mk = 'director'; tier = 2; }
          else if (plotOk && plotHas(f.pn, ww)) { mk = 'plot'; mv = p.words.join(' '); tier = 3; }
          else continue;
        }
      }
      len = 0;
      if (p.maxMin) {
        len = knownLength(it);
        if (!len) { unknownLen++; continue; }
        if (len > p.maxMin * 60) continue;
      }
      // Hits of one tier keep catalog order, so past `cap` of a tier the rest would never be shown.
      if (cap && per[tier] >= cap) continue;
      per[tier]++;
      var why = [];
      if (mk) why.push(mv == null ? { k: mk } : { k: mk, v: mv });
      for (gi = 0; gi < needG; gi++) why.push({ k: 'genre', v: gm[p.genres[gi].id] });
      if (y) why.push({ k: 'year', v: y });
      for (gi = 0; gi < nl; gi++) why.push(langHit(it, p.langs[gi].code));
      if (len) why.push({ k: 'length', v: Math.round(len / 60) });
      hits.push({ it: it, why: why, tier: tier, i: i });
      if (tier === 1 && cap && per[1] >= cap && !p.maxMin) break; // nothing later can rank higher
    }
    hits.sort(function (a, b) { return a.tier - b.tier || a.i - b.i; });
    // The name as the provider wrote it, for the hits that can be shown (folding names one by one costs).
    for (var h = 0; h < hits.length && h < (show || 400); h++) {
      var w0 = hits[h].why[0];
      if (w0 && (w0.k === 'cast' || w0.k === 'director')) w0.v = asWritten(w0.k === 'cast' ? hits[h].it.cast : hits[h].it.director, sw) || w0.v;
    }
    return { hits: hits, unknownLen: unknownLen, seen: seen };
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
   * run(catalog, q, opts) -> {
   *   parsed, items (one per version group, title matches first), why: {id: [{k, v}]},
   *   titleCount (how many of items came from the title search), understood: [cons] (empty for a plain query),
   *   unknownLen (titles left out of a length limit because their length is unknown),
   *   genreMissing: [words read as a genre that no visible title carries; searched as words instead],
   *   relax: [] | [{drop: con, items, why}] (only when nothing matched: one entry per constraint whose removal finds something)
   * }
   * opts: {kinds, hidden, onlyIds, limit (300), translit, fuzzy, prefer(groupId) -> preferred version id, maxYear, relaxLimit (20)}
   */
  function run(cat, q, opts) {
    var o = opts || {}, limit = o.limit || 300;
    var kinds = o.kinds || { live: 1, movie: 1, series: 1 };
    var so = { kinds: kinds, hidden: o.hidden, onlyIds: o.onlyIds || null };
    var p = parse(q, { maxYear: o.maxYear });
    var out = { parsed: p, items: [], why: Object.create(null), titleCount: 0, understood: [], unknownLen: 0, genreMissing: [], relax: [] };
    if (!p.key) return out;
    var tw = Object.create(null); // ids are provider data: '__proto__' stays a plain key
    var title = cat.search(q, { limit: limit, kinds: kinds, hidden: o.hidden, onlyIds: o.onlyIds, translit: !!o.translit, fuzzy: o.fuzzy, why: tw });
    var plain = !p.structured, sc = null, hits = [];
    // Field matches: a structured query, or a plain one of 3+ characters (cast, director, Arabic title, description).
    // (A plain query whose title matches already fill the list has no room for them: skipped.)
    if (!plain || (p.key.replace(/ /g, '').length >= 3 && title.length < limit)) {
      sc = scan(cat, p, so, plain, limit * 2, limit);
      // A genre word no visible title carries is not a genre here: look for it as a word instead.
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
    // Nothing at all: which single constraint, dropped, finds something.
    if (!items.length && !plain && p.cons.length > 1) {
      var rl = o.relaxLimit || 20;
      for (var c = 0; c < p.cons.length; c++) {
        var q2 = without(p, c);
        if (!meaningful(q2)) continue;
        var s2 = scan(cat, q2, so, false, rl * 3, rl * 3);
        if (!s2.hits.length) continue;
        var r = { drop: p.cons[c], items: [], why: Object.create(null) }, list = [];
        for (i = 0; i < s2.hits.length; i++) list.push(s2.hits[i].it);
        var whyR = Object.create(null);
        for (i = 0; i < s2.hits.length; i++) whyR[s2.hits[i].it.id] = s2.hits[i].why;
        list = cat.collapse(list, o.prefer || null).slice(0, rl);
        for (i = 0; i < list.length; i++) r.why[list[i].id] = whyR[list[i].id] || (list[i]._g && groupWhy(s2.hits, list[i]._g)) || [];
        r.items = list;
        out.relax.push(r);
      }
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
   * catalog itself (one small object per title that carries such metadata), dropped with the catalog, never stored.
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
