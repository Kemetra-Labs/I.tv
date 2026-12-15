/*
 * Structured catalog built from one or more sources.
 * Items keep their provider category (group). Topical sections (Sports, Kids...) are derived from the
 * category name with a bounded keyword list; anything unmatched simply stays in its kind's section.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;
  var T = isNode ? require('./titles.js') : root.ITV.titles;

  var TOPICS = [
    ['sports', /\b(sports?|football|soccer|futbol|nba|nfl|nhl|mlb|f1|formula|ufc|wwe|boxing|tennis|golf|cricket|rugby|bein|ssc|espn|eurosport|dazn|motor)\b|رياض|كرة|كوره/i],
    ['kids', /\b(kids?|child(ren)?|cartoons?|anim(e|ation|é)s?|enfants?|junior|jr|toons?|nick|disney|baby|family)\b|اطفال|أطفال|كرتون|اسرة|أسرة/i],
    ['news', /\b(news|info|noticias|nachrichten|actualit[eé]s?|cnn|bbc news|sky news|al ?jazeera|arabiya)\b|اخبار|أخبار|إخبار/i],
    ['music', /\b(music|musique|musica|mtv|hits|radio|songs?|clips?)\b|اغاني|أغاني|موسيق|طرب/i],
    ['docs', /\b(docs?|documentar(y|ies|ies)|documentaire|nat ?geo|national geographic|discovery|history|science|nature|wild)\b|وثائق|وثائقي/i]
  ];

  function topicsOf(group) {
    var out = [];
    for (var i = 0; i < TOPICS.length; i++) if (TOPICS[i][1].test(group || '')) out.push(TOPICS[i][0]);
    return out;
  }

  var EP_RE = /^(.*?)[\s._\-|:]*\bS(\d{1,2})\s*[._\-]?\s*E(\d{1,4})\b/i;

  // Convert parsed M3U channels into catalog items for one source.
  function fromM3u(source, channels) {
    var items = [];
    var series = {};
    // A playlist has a few hundred categories for tens of thousands of entries: normalize each once.
    var groupN = Object.create(null);
    function normGroup(g) { var v = groupN[g]; return v != null ? v : (groupN[g] = U.normalize(g)); }
    for (var i = 0; i < channels.length; i++) {
      var c = channels[i];
      var kind = c.kind || 'live';
      var key = (c.tvgId ? 'i:' + c.tvgId + '|' : '') + U.normalize(c.name) + '|' + (kind === 'live' && !c.tvgId ? normGroup(c.group || '') : '');
      var it = {
        id: source.id + ':' + kind.charAt(0) + ':' + U.hash(key), sourceId: source.id, kind: kind,
        title: c.name, group: c.group, logo: U.safeUrl(c.logo), epgId: c.tvgId, tvgName: c.tvgName,
        num: c.chno || c.num, url: c.url, catchupDays: c.catchupDays || 0, catchup: c.catchup || '', catchupSource: c.catchupSource || '',
        timeshift: c.timeshift || 0, catchupCorrection: c.catchupCorrection || 0
      };
      if (kind === 'episode') {
        var m = EP_RE.exec(c.name);
        if (!m || !U.normalize(m[1])) { it.kind = 'movie'; it.id = source.id + ':m:' + U.hash(key); items.push(it); continue; }
        var sname = m[1].trim();
        var sid = source.id + ':s:' + U.hash(U.normalize(sname));
        if (!series[sid]) {
          series[sid] = { id: sid, sourceId: source.id, kind: 'series', title: sname, group: c.group, logo: it.logo, seasonsMap: {} };
          items.push(series[sid]);
        }
        it.seriesId = sid; it.season = parseInt(m[2], 10); it.episode = parseInt(m[3], 10);
        var sm = series[sid].seasonsMap;
        (sm[it.season] || (sm[it.season] = [])).push(it);
        continue; // episodes live inside their series
      }
      items.push(it);
    }
    // Freeze local series into the same shape the Xtream series-info normalizer returns.
    for (var k in series) if (series.hasOwnProperty(k)) {
      var s = series[k], seasons = [];
      for (var sn in s.seasonsMap) if (s.seasonsMap.hasOwnProperty(sn)) {
        seasons.push({ season: +sn, name: '', episodes: s.seasonsMap[sn].sort(function (a, b) { return a.episode - b.episode; }) });
      }
      seasons.sort(function (a, b) { return a.season - b.season; });
      s.seasons = seasons;
      delete s.seasonsMap;
    }
    return items;
  }

  /* ---------------- title metadata and quality versions (round 5) ---------------- */
  // Parsed once per movie / series: quality (_q 1-4), codec (_codec), language tags (_lang), year
  // written in the title (_y) and the normalized base title (_bk: 1 means "the normalized title as is",
  // i.e. "Title (2019)"). A network load saves these with the catalog (serialize), so a start from the
  // saved catalog does not parse every title again; _pm records the parser version that wrote them.
  var META_V = 1;
  function parseMeta(it, maxYear) {
    if (it._pm === META_V) return;
    var p = T.parse(it.title, { maxYear: maxYear });
    if (it._pm !== undefined) { delete it._q; delete it._codec; delete it._lang; delete it._y; delete it._bk; } // another parser's fields
    it._pm = META_V;
    if (p.quality) it._q = p.quality;
    if (p.codec) it._codec = p.codec;
    if (p.langs.length) it._lang = p.langs;
    if (p.year) it._y = p.year;
    if ((p.year || it.year) && p.base) {
      var n = it._n != null ? it._n : U.normalize(it.title), tail = ' ' + p.year;
      it._bk = p.tailYear && n.length > tail.length && n.slice(-tail.length) === tail ? 1 : U.normalize(p.base);
    }
  }
  // What grouping needs: the title key (kind, normalized base, year) and the provider TMDB key.
  function titleMeta(it, maxYear) {
    parseMeta(it, maxYear);
    var year = it._y || it.year || 0, tk = '';
    if (year && it._bk) {
      var b = it._bk === 1 ? it._n : it._bk + ' ' + year; // 'inception 2010' either way
      if (b.length >= 7) tk = b;                             // a base of 2+ letters, a space and the year
    }
    // Keys are compared within one kind (buildVariants keeps a map per kind): a movie never joins a series.
    return { it: it, title: tk, tmdb: it.tmdb ? 'tmdb|' + it.tmdb : '' };
  }
  function yearOf(it) { return (it && (it._y || it.year)) || 0; }

  /*
   * Quality versions: titles are grouped only with sufficient evidence, never on the title alone:
   *  - the same provider TMDB id (same kind), or
   *  - the same normalized base title AND the same year, both present (same kind).
   * A title bucket whose members carry two different TMDB ids is not merged by title (the ids say they
   * differ). Every title keeps its own id; the group only decides what grids show once.
   */
  function buildVariants(cat, cand) {
    // One pass over the titles. Most share their keys with nobody, so each key only records its first
    // position (one map per kind and field: a movie never joins a series, and no 'kind|key' string is
    // built per title). A TMDB key seen again links the two titles at once; a title key seen again
    // starts a bucket (keyed by its first position), linked once it is complete, because a bucket
    // whose titles carry two different TMDB ids is not merged. Union-find over positions in a plain
    // array; the root of a group is always its first position.
    var n = cand.length, firstT = { movie: Object.create(null), series: Object.create(null) },
      firstM = { movie: Object.create(null), series: Object.create(null) }, parent = null, buckets = null, bucketOrder = [], i, x;
    function find(a) { var r = a; while (parent[r] >= 0) r = parent[r]; while (parent[a] >= 0) { var nx = parent[a]; parent[a] = r; a = nx; } return r; }
    function union(a, b) {
      if (!parent) { parent = new Array(n); for (var z = 0; z < n; z++) parent[z] = -1; }
      a = find(a); b = find(b);
      if (a !== b) { if (a < b) parent[b] = a; else parent[a] = b; }
    }
    for (x = 0; x < n; x++) {
      var c = cand[x], kind = c.it.kind, f;
      if (c.tmdb) { var fm = firstM[kind]; f = fm[c.tmdb]; if (f === undefined) fm[c.tmdb] = x; else union(f, x); }
      if (c.title) {
        var ft = firstT[kind]; f = ft[c.title];
        if (f === undefined) ft[c.title] = x;
        else {
          buckets = buckets || [];
          if (!buckets[f]) { buckets[f] = [f]; bucketOrder.push(f); }
          buckets[f].push(x);
        }
      }
    }
    for (var b = 0; b < bucketOrder.length; b++) {
      var list = buckets[bucketOrder[b]], tm0 = '', conflict = false;
      for (i = 0; i < list.length && !conflict; i++) {
        var tm = cand[list[i]].tmdb;
        if (!tm) continue;
        if (!tm0) tm0 = tm; else if (tm !== tm0) conflict = true; // conflicting TMDB ids: different titles that share a name and year
      }
      if (conflict) continue;
      for (i = 1; i < list.length; i++) union(list[0], list[i]);
    }
    if (!parent) return;
    // Members in position order, the root first; groups in the order of their roots (ids that collide
    // get their '_' suffix in that order, as before).
    var members = [], order = [];
    for (x = 0; x < n; x++) {
      if (parent[x] < 0) continue; // a root (listed with its first member) or a title never linked
      var r = find(x);
      if (!members[r]) { members[r] = [r]; order.push(r); }
      members[r].push(x);
    }
    order.sort(function (a, z) { return a - z; });
    for (var o = 0; o < order.length; o++) {
      var m = members[order[o]];
      // A stable id from the evidence (the smallest TMDB key, else the title key), not from positions.
      var key = '';
      for (i = 0; i < m.length; i++) if (cand[m[i]].tmdb && (!key || cand[m[i]].tmdb < key)) key = cand[m[i]].tmdb;
      if (!key) key = cand[m[0]].title;
      key = cand[m[0]].it.kind + '|' + key;
      var gid = 'v' + U.hash(key), g = [];
      while (cat.variants[gid]) gid += '_';
      for (i = 0; i < m.length; i++) { cand[m[i]].it._g = gid; g.push(cand[m[i]].it); }
      cat.variants[gid] = g;
      cat.variantGroups++; cat.variantExtra += g.length - 1;
    }
  }

  /*
   * Saved version groups (final review TV-2): grouping costs about a third of a catalog build on lists with
   * many versions per title, and every start rebuilds the catalog from the saved copy. The app saves
   * variantSnapshot() next to the saved catalog and passes it back (opts.groups) only when the item set is
   * the very one it was made from (same saved sources); the snapshot also records the grouping and title
   * parser versions and the year limit. Anything that does not fit exactly is ignored: groups are rebuilt.
   * Format: {v, pm, y, list: [[groupId, 'movie'|'series', position, position, ...], ...]} (positions in
   * kinds[kind], catalog order).
   */
  var VARIANT_V = 1;
  function applyGroups(cat, snap, maxYear) {
    if (!snap || snap.v !== VARIANT_V || snap.pm !== META_V || snap.y !== maxYear || !(snap.list instanceof Array)) return false;
    var set = [], ok = true, i, j;
    for (i = 0; i < snap.list.length && ok; i++) {
      var e = snap.list[i], kl = e instanceof Array && (e[1] === 'movie' || e[1] === 'series') ? cat.kinds[e[1]] : null;
      if (!kl || typeof e[0] !== 'string' || e.length < 4 || cat.variants[e[0]]) { ok = false; break; }
      var g = [];
      for (j = 2; j < e.length; j++) {
        var it = kl[e[j]];
        if (!it || it._g) { ok = false; break; }
        it._g = e[0]; set.push(it); g.push(it);
      }
      if (ok) { cat.variants[e[0]] = g; cat.variantGroups++; cat.variantExtra += g.length - 1; }
    }
    if (ok) return true;
    for (i = 0; i < set.length; i++) delete set[i]._g;
    cat.variants = Object.create(null); cat.variantGroups = 0; cat.variantExtra = 0;
    return false;
  }

  // opts.groups: a variantSnapshot() of this very item set (see above).
  function Catalog(items, opts) {
    this.items = [];
    this.byId = {};
    this.kinds = { live: [], movie: [], series: [], episode: [] };
    this.groups = { live: [], movie: [], series: [] };
    this.topics = {};
    this.duplicates = 0;
    this.variants = Object.create(null); // variant group id -> its titles (round 5: quality versions)
    this.variantGroups = 0; this.variantExtra = 0;
    this.byGroup = {};      // 'kind|group' -> items, so category lists don't rescan the catalog
    this.adultGroups = {};  // 'kind|group' -> 1 when every title in it is flagged adult by the provider
    // Null-prototype maps: a category named '__proto__' or 'constructor' stays plain data.
    var groupSeen = { live: Object.create(null), movie: Object.create(null), series: Object.create(null) }, adultCount = {};
    var vcand = [], maxYear = new Date().getFullYear() + 1, snap = opts && opts.groups;
    for (var i = 0; i < (items || []).length; i++) {
      var it = items[i];
      if (!it || !it.id || !this.kinds[it.kind]) continue;
      var prev = this.byId[it.id];
      if (prev) {
        // Same identity twice: keep the first, remember other URLs as fallbacks.
        this.duplicates++;
        if (it.url && it.url !== prev.url) (prev.alts || (prev.alts = [])).indexOf(it.url) < 0 && prev.alts.push(it.url);
        continue;
      }
      it._n = U.normalize(it.title);
      it._s = T.searchKey(it._n); // the same string for plain ASCII titles: no extra memory
      this.byId[it.id] = it;
      this.items.push(it);
      if (it.kind === 'movie' || it.kind === 'series') { if (snap) parseMeta(it, maxYear); else vcand.push(titleMeta(it, maxYear)); }
      it._ord = this.kinds[it.kind].length; // playlist position, the tie-break when numbers repeat
      this.kinds[it.kind].push(it);
      if (it.kind !== 'episode') {
        var gk = it.kind, seen = groupSeen[gk];
        // One lookup per title: the group record carries its 'kind|group' key and item list, so no key
        // string is built per title (measured: about a fifth of the build time at 100k entries).
        var rec = seen[it.group];
        if (!rec) {
          var key = gk + '|' + it.group, g = { name: it.group, kind: gk, count: 0, topics: topicsOf(it.group) };
          this.groups[gk].push(g);
          rec = seen[it.group] = { g: g, key: key, list: this.byGroup[key] = [] };
        }
        rec.g.count++;
        rec.list.push(it);
        if (it.adult) adultCount[rec.key] = (adultCount[rec.key] || 0) + 1;
        var tp = it.topics = rec.g.topics;
        for (var t = 0; t < tp.length; t++) (this.topics[tp[t]] || (this.topics[tp[t]] = [])).push(it);
      }
      if (it.seasons) this.attachSeasons(it, it.seasons);
    }
    this.adultCount = adultCount;
    this.groupsRestored = !!snap && applyGroups(this, snap, maxYear);
    if (snap && !this.groupsRestored) {
      for (i = 0; i < this.items.length; i++) { var vi = this.items[i]; if (vi.kind === 'movie' || vi.kind === 'series') vcand.push(titleMeta(vi, maxYear)); }
    }
    if (!this.groupsRestored) buildVariants(this, vcand);
    for (var ak in adultCount) if (adultCount.hasOwnProperty(ak) && this.byGroup[ak] && adultCount[ak] === this.byGroup[ak].length) this.adultGroups[ak] = 1;
  }

  // The version groups in the saved form opts.groups takes (see applyGroups); null when there are none.
  Catalog.prototype.variantSnapshot = function () {
    if (!this.variantGroups) return null;
    var list = [];
    for (var gid in this.variants) {
      var g = this.variants[gid], e = [gid, g[0].kind];
      for (var i = 0; i < g.length; i++) e.push(g[i]._ord);
      list.push(e);
    }
    return { v: VARIANT_V, pm: META_V, y: new Date().getFullYear() + 1, list: list };
  };

  // Own channel numbers: map {channelId: number}. Channels keep their provider number otherwise, and
  // channel lists (all, and per category) follow the numbers. Sorting is stable by playlist position.
  Catalog.prototype.renumber = function (map) {
    map = map || {};
    var byNum = function (a, b) { return (a.num || 1e9) - (b.num || 1e9) || a._ord - b._ord; };
    var live = this.kinds.live;
    for (var i = 0; i < live.length; i++) {
      var c = live[i];
      if (c._num0 === undefined) c._num0 = c.num;
      c.num = map.hasOwnProperty(c.id) ? map[c.id] : c._num0;
    }
    live.sort(byNum);
    for (var k in this.byGroup) if (this.byGroup.hasOwnProperty(k) && k.indexOf('live|') === 0) this.byGroup[k].sort(byNum);
  };

  // Register a series' episodes (from M3U grouping or a lazily loaded Xtream series-info call).
  Catalog.prototype.attachSeasons = function (series, seasons) {
    series.seasons = seasons;
    for (var s = 0; s < seasons.length; s++) {
      var eps = seasons[s].episodes;
      for (var e = 0; e < eps.length; e++) {
        var ep = eps[e];
        ep.seriesId = series.id;
        if (!ep.logo) ep._fallbackLogo = series.logo;
        var known = this.byId[ep.id];
        if (known && known !== ep) {
          // Same episode loaded again: refresh it in place (new URL or title) so references stay valid.
          for (var f in ep) if (ep.hasOwnProperty(f) && f !== '_n') known[f] = ep[f];
          known._n = U.normalize(known.title);
          eps[e] = known; continue;
        }
        if (known) continue;
        ep._n = U.normalize(ep.title);
        this.byId[ep.id] = ep;
        this.kinds.episode.push(ep);
      }
    }
  };

  // Flat ordered episode list of a series (season, then episode order).
  Catalog.prototype.episodesOf = function (series) {
    var out = [];
    var seasons = (series && series.seasons) || [];
    for (var s = 0; s < seasons.length; s++) out = out.concat(seasons[s].episodes);
    return out;
  };

  Catalog.prototype.get = function (id) { return this.byId[id] || null; };
  Catalog.prototype.count = function (kind) { return kind ? this.kinds[kind].length : this.items.length; };

  // Every version of a title (itself included), in catalog order.
  Catalog.prototype.variantsOf = function (it) { return (it && it._g && this.variants[it._g]) || (it ? [it] : []); };
  // One entry per version group, the first one the list holds (lists are filtered before this, so a
  // hidden version never stands in for the group). prefer(groupId) -> item id (optional): the group's
  // chosen version takes the group's place when the list holds it (final review F1).
  Catalog.prototype.collapse = function (list, prefer) {
    if (!this.variantGroups) return list;
    var seen = Object.create(null), out = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i], g = it._g;
      if (g) {
        var s = seen[g];
        if (s) { if (s.want && it.id === s.want) { out[s.pos] = it; s.want = ''; } continue; }
        var want = prefer ? prefer(g) : '';
        seen[g] = { pos: out.length, want: want && want !== it.id ? want : '' };
      }
      out.push(it);
    }
    return out;
  };

  // Whether a title is hidden by the user's hidden categories, or (hidden.__adult) by the provider's adult flag.
  function isHidden(it, hidden) {
    if (!hidden || !it) return false;
    return !!(hidden[(it.kind === 'episode' ? 'series' : it.kind) + '|' + it.group] || (hidden.__adult && it.adult));
  }

  Catalog.prototype.inGroup = function (kind, group, hidden) {
    var list = group == null ? (this.kinds[kind] || []) : (this.byGroup[kind + '|' + group] || []);
    return hidden ? list.filter(function (it) { return !isHidden(it, hidden); }) : list.slice();
  };

  Catalog.prototype.visibleGroups = function (kind, hidden) {
    var adult = this.adultCount;
    var list = this.groups[kind].filter(function (g) { return !hidden || !hidden[kind + '|' + g.name]; });
    if (!hidden || !hidden.__adult) return list;
    // With adult titles hidden, counts leave them out (a copy, so the shared group stays intact).
    return list.map(function (g) {
      var n = adult[kind + '|' + g.name] || 0;
      return n ? { name: g.name, kind: g.kind, count: g.count - n, topics: g.topics } : g;
    }).filter(function (g) { return g.count > 0; });
  };

  /*
   * Search. Exact pass: every query word is a substring of the title's search key (U.normalize plus
   * T.searchKey folding; a word with the article ال also matches without it); prefix matches first.
   * Then, only while there is room under the limit:
   *  - typo pass (opts.fuzzy !== false): words of 4+ letters may differ by 1 edit (2 from 7 letters),
   *    against the catalog's distinct words with the same first letter (a lazily built word index);
   *  - transliteration pass (opts.translit): the query's consonant skeleton inside the skeleton of a
   *    title written in the other script (Latin query -> Arabic titles and the reverse).
   * Each pass ranks below the one before it.
   */
  Catalog.prototype.search = function (q, opts) {
    opts = opts || {};
    var n = T.searchKey(U.normalize(q));
    if (!n) return [];
    var limit = opts.limit || 200, kinds = opts.kinds || { live: 1, movie: 1, series: 1 };
    var hidden = opts.hidden;
    var main = n.split(T.ALT_SEP)[0], qw = T.queryWords(n);
    if (!qw.length) return [];
    var prefix = [], other = [], items = this.items;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!kinds[it.kind]) continue;
      if (hidden && isHidden(it, hidden)) continue;
      var key = it._s != null ? it._s : it._n;
      if (!matchAll(key, qw)) continue;
      if (key.indexOf(main) === 0) prefix.push(it); else other.push(it);
      if (prefix.length >= limit) break;
    }
    var out = prefix.concat(other).slice(0, limit);
    if (out.length < limit && opts.fuzzy !== false) out = out.concat(this._fuzzy(qw, kinds, hidden, limit - out.length));
    if (out.length < limit && opts.translit) out = out.concat(this._translit(main, kinds, hidden, limit - out.length, out));
    return out;
  };
  function wordIn(key, alts) { return key.indexOf(alts[0]) >= 0 || (alts.length > 1 && key.indexOf(alts[1]) >= 0); }
  function matchAll(key, qw) {
    for (var w = 0; w < qw.length; w++) if (!wordIn(key, qw[w])) return false;
    return true;
  }
  var HAS_DIGIT = /\d/;
  // Distinct words of the catalog's titles (3+ letters, no digits) -> positions of the titles holding
  // them, and the words by first letter. Built in slices while the app is idle (prepareSearch), or at
  // once by the first typo search that needs it; then kept with the catalog.
  Catalog.prototype._words = function (budget) {
    var st = this._wordIdx || (this._wordIdx = { post: Object.create(null), byFirst: Object.create(null), pos: 0, done: false });
    if (st.done) return st;
    var post = st.post, byFirst = st.byFirst, items = this.items;
    var end = budget ? Math.min(items.length, st.pos + budget) : items.length;
    for (var i = st.pos; i < end; i++) {
      var key = items[i]._s != null ? items[i]._s : items[i]._n, toks = key.split(' ');
      for (var j = 0; j < toks.length; j++) {
        var tok = toks[j];
        if (tok.length < 3 || HAS_DIGIT.test(tok)) continue;
        var l = post[tok];
        if (!l) { l = post[tok] = []; var f = tok.charAt(0); (byFirst[f] || (byFirst[f] = [])).push(tok); }
        if (l[l.length - 1] !== i) l.push(i);
      }
    }
    st.pos = end;
    st.done = end >= items.length;
    return st;
  };
  // One idle slice of the word index; true when it is complete.
  Catalog.prototype.prepareSearch = function (budget) { return this._words(budget || 5000).done; };
  // Typo pass. Only titles that fail the exact pass on some word are returned.
  Catalog.prototype._fuzzy = function (qw, kinds, hidden, room) {
    var near = [], any = false, w, i;
    for (w = 0; w < qw.length; w++) {
      var word = qw[w][qw[w].length - 1]; // without the article: the form most titles share
      var d = T.allowedTypos(word.length), m = null;
      if (d && !HAS_DIGIT.test(word)) {
        var idx = this._words(), list = idx.byFirst[word.charAt(0)] || [];
        for (i = 0; i < list.length; i++) {
          var tok = list[i], dd = d + 1;
          if (tok.indexOf(word) >= 0) continue; // an exact match, found by the exact pass
          if (Math.abs(tok.length - word.length) <= d) dd = T.distance(word, tok, d);
          // A word still being typed: compare with the start of longer words (ranked a little lower).
          var rank = dd;
          if (dd > d && word.length >= 5 && tok.length > word.length) { dd = T.distance(word, tok.slice(0, word.length), d); rank = dd + 0.5; }
          if (dd <= d) (m || (m = Object.create(null)))[tok] = rank;
        }
      }
      near.push(m);
      if (m) any = true;
    }
    if (!any) return [];
    var post = this._words().post, cand = Object.create(null), order = [];
    for (w = 0; w < near.length; w++) if (near[w]) for (var t in near[w]) {
      var pl = post[t];
      for (i = 0; i < pl.length; i++) if (!cand[pl[i]]) { cand[pl[i]] = 1; order.push(pl[i]); }
    }
    order.sort(function (a, b) { return a - b; });
    var res = [];
    for (i = 0; i < order.length; i++) {
      var it = this.items[order[i]];
      if (!kinds[it.kind] || (hidden && isHidden(it, hidden))) continue;
      var key = it._s != null ? it._s : it._n, score = 0, ok = true, typo = false, toks = null;
      for (w = 0; w < qw.length && ok; w++) {
        if (wordIn(key, qw[w])) continue;
        if (!near[w]) { ok = false; break; }
        toks = toks || key.split(' ');
        var best = 9;
        for (var j = 0; j < toks.length; j++) { var v = near[w][toks[j]]; if (v != null && v < best) best = v; }
        if (best === 9) ok = false; else { score += best; typo = true; }
      }
      if (ok && typo) res.push({ it: it, s: score, i: order[i] });
    }
    res.sort(function (a, b) { return a.s - b.s || a.i - b.i; });
    var out = [];
    for (i = 0; i < res.length && out.length < room; i++) out.push(res[i].it);
    return out;
  };
  // Transliteration pass: consonant skeletons per title, built on first use.
  Catalog.prototype._translit = function (main, kinds, hidden, room, already) {
    var qs = T.skeleton(main);
    if (qs.length < 3) return [];
    var qAr = T.isArabic(main), items = this.items;
    if (!this._skel) {
      var sk = [], ar = [];
      for (var i = 0; i < items.length; i++) { sk.push(T.skeleton(items[i]._n)); ar.push(T.isArabic(items[i]._n)); }
      this._skel = { sk: sk, ar: ar };
    }
    var seen = Object.create(null), out = [];
    for (var a = 0; a < already.length; a++) seen[already[a].id] = 1;
    for (var j = 0; j < items.length && out.length < room; j++) {
      var it = items[j];
      if (this._skel.ar[j] === qAr || seen[it.id] || !kinds[it.kind] || (hidden && isHidden(it, hidden))) continue;
      if (this._skel.sk[j].indexOf(qs) >= 0) out.push(it);
    }
    return out;
  };

  var SORTS = {
    'default': null,
    'title': function (a, b) { return a._n < b._n ? -1 : a._n > b._n ? 1 : 0; },
    'added': function (a, b) { return (b.added || 0) - (a.added || 0); },
    'rating': function (a, b) { return (b.rating || 0) - (a.rating || 0); },
    'year': function (a, b) { return yearOf(b) - yearOf(a); },
    'quality': function (a, b) { return (b._q || 0) - (a._q || 0); }
  };

  function sort(list, by) {
    var fn = SORTS[by];
    if (!fn) return list;
    // Stable on every engine (older V8 sorts long arrays unstably): ties keep the list's order.
    var tagged = list.map(function (it, i) { return { it: it, i: i }; });
    tagged.sort(function (a, b) { return fn(a.it, b.it) || a.i - b.i; });
    return tagged.map(function (x) { return x.it; });
  }

  /*
   * Sort and filter choices for a list (Movies / Series grids). A sort is offered when at least two
   * titles carry its field; a filter when enough titles carry the field to be reliable (at least
   * FACET_MIN titles and FACET_SHARE of the list) and it has two or more values.
   */
  var FACET_MIN = 4, FACET_SHARE = 0.2;
  function genresOf(it) {
    if (!it.genre) return [];
    var out = [], parts = String(it.genre).split(/\s*[,\/|]\s*/);
    for (var i = 0; i < parts.length; i++) { var g = parts[i].trim(); if (g && g.length <= 30 && out.indexOf(g) < 0) out.push(g); }
    return out;
  }
  function facets(list) {
    var n = list.length, cnt = { year: 0, rating: 0, added: 0, quality: 0, genre: 0, lang: 0 };
    var genres = Object.create(null), langs = Object.create(null), res = Object.create(null), decades = Object.create(null);
    // A value counts the cards it leaves (grids show one card per group of versions): a group counts
    // once per value, however many of its versions carry it.
    var seenG = null;
    function bump(map, v, it, tag) {
      if (it._g) {
        var sk = tag + v + '\u0001' + it._g;
        if ((seenG || (seenG = Object.create(null)))[sk]) return;
        seenG[sk] = 1;
      }
      map[v] = (map[v] || 0) + 1;
    }
    for (var i = 0; i < n; i++) {
      var it = list[i], y = yearOf(it);
      if (y) { cnt.year++; bump(decades, Math.floor(y / 10) * 10, it, 'd'); }
      if (it.rating > 0) cnt.rating++;
      if (it.added > 0) cnt.added++;
      if (it._q) { cnt.quality++; bump(res, it._q, it, 'r'); }
      var gs = genresOf(it);
      if (gs.length) { cnt.genre++; for (var g = 0; g < gs.length; g++) bump(genres, gs[g], it, 'g'); }
      if (it._lang) { cnt.lang++; for (var l = 0; l < it._lang.length; l++) bump(langs, it._lang[l], it, 'l'); }
    }
    var sorts = ['default'];
    if (n > 1) sorts.push('title');
    ['added', 'rating', 'year', 'quality'].forEach(function (k) { if (cnt[k] >= 2) sorts.push(k); });
    var enough = function (c) { return c >= FACET_MIN && c >= n * FACET_SHARE; };
    function values(map, numeric) {
      var out = [];
      for (var k in map) out.push({ value: numeric ? +k : k, count: map[k] });
      return out;
    }
    var filters = {};
    var gv = values(genres).sort(function (a, b) { return b.count - a.count || (a.value < b.value ? -1 : 1); }).slice(0, 30);
    if (enough(cnt.genre) && gv.length >= 2) filters.genre = gv;
    var lv = values(langs).sort(function (a, b) { return b.count - a.count; });
    if (enough(cnt.lang) && lv.length >= 2) filters.lang = lv;
    var rv = values(res, true).sort(function (a, b) { return b.value - a.value; });
    if (enough(cnt.quality) && rv.length >= 2) filters.res = rv;
    var dv = values(decades, true).sort(function (a, b) { return b.value - a.value; });
    if (enough(cnt.year) && dv.length >= 2) filters.decade = dv;
    return { sorts: sorts, filters: filters };
  }
  // f: {genre, lang, res (1-4), decade (e.g. 1990)}; empty fields do not filter.
  function filter(list, f) {
    if (!f || !(f.genre || f.lang || f.res || f.decade)) return list;
    return list.filter(function (it) {
      if (f.genre && genresOf(it).indexOf(f.genre) < 0) return false;
      if (f.lang && !(it._lang && it._lang.indexOf(f.lang) >= 0)) return false;
      if (f.res && it._q !== f.res) return false;
      if (f.decade) { var y = yearOf(it); if (!y || y < f.decade || y > f.decade + 9) return false; }
      return true;
    });
  }

  // Recently added only when the provider actually gave timestamps.
  Catalog.prototype.recentlyAdded = function (kind, limit) {
    var withDate = this.kinds[kind].filter(function (it) { return it.added > 0; });
    if (withDate.length < 3) return [];
    return sort(withDate, 'added').slice(0, limit || 30);
  };

  // Keep only what is needed to rebuild the catalog from cache.
  var KEEP = ['id', 'sourceId', 'pid', 'kind', 'title', 'group', 'groupId', 'logo', 'backdrop', 'epgId', 'tvgName', 'num', 'url', 'alts',
    'added', 'rating', 'year', 'plot', 'genre', 'cast', 'director', 'ext', 'catchupDays', 'catchup', 'catchupSource', 'timeshift', 'catchupCorrection', 'seriesId',
    'season', 'episode', 'duration', 'seasons', 'adult', 'tmdb', '_pm', '_q', '_codec', '_lang', '_y', '_bk'];
  function serialize(items) {
    var maxYear = new Date().getFullYear() + 1;
    return items.map(function (it) {
      if (it.kind === 'movie' || it.kind === 'series') parseMeta(it, maxYear);
      var o = {};
      for (var i = 0; i < KEEP.length; i++) { var v = it[KEEP[i]]; if (v !== undefined && v !== '' && v !== 0) o[KEEP[i]] = v; }
      if (o.seasons) o.seasons = o.seasons.map(function (s) { return { season: s.season, name: s.name, episodes: serialize(s.episodes) }; });
      return o;
    });
  }

  var api = { Catalog: Catalog, isHidden: isHidden, fromM3u: fromM3u, topicsOf: topicsOf, sort: sort, serialize: serialize,
    facets: facets, filter: filter, yearOf: yearOf, genresOf: genresOf, FACET_MIN: FACET_MIN, FACET_SHARE: FACET_SHARE, TOPICS: TOPICS.map(function (t) { return t[0]; }) };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.catalog = api; }
})(this);
