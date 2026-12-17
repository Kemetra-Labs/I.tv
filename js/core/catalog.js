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
  // The evidence grouping uses, for the identity layer (js/core/identity.js): the title key ('kind' not included: the
  // caller knows it) and the provider TMDB key. '' when the title does not carry enough (a base and a year).
  function titleKey(it) {
    if (!it || (it.kind !== 'movie' && it.kind !== 'series')) return { title: '', tmdb: '', q: 0, lang: '' };
    if (it._n == null) it._n = U.normalize(it.title); // a title key of 1 means "the normalized title as is"
    var m = titleMeta(it, new Date().getFullYear() + 1);
    return { title: m.title, tmdb: it.tmdb ? String(it.tmdb) : '', q: it._q || 0, lang: it._lang ? it._lang.join(',') : '' };
  }

  /*
   * Quality versions: titles are grouped only with sufficient evidence, never on the title alone:
   *  - the same provider TMDB id (same kind), or
   *  - the same normalized base title AND the same year, both present (same kind).
   * A title bucket whose members carry two different TMDB ids is not merged by title (the ids say they
   * differ). Every title keeps its own id; the group only decides what grids show once.
   */
  /*
   * The grouping pass as a job (like channels.AltJob): step(budget) does about budget units of work
   * and returns true when done, so the app can spread a huge catalog's build over time slices
   * instead of freezing an old TV in one synchronous pass. step() with no budget does it all at
   * once and gives exactly the groups the old one-pass buildVariants gave: same scan order, same
   * buckets, same group ids (roots in position order, '_' suffixes in that order).
   * Phases: 0 scan candidates (TMDB links at once, title keys into buckets), 1 link each bucket
   * unless its TMDB ids conflict, 2 collect members per root, 3 name and assign each group.
   */
  function VariantJob(cat, cand) {
    this.cat = cat; this.cand = cand; this.n = cand.length;
    this.phase = 0; this.x = 0;
    this.firstT = { movie: Object.create(null), series: Object.create(null) };
    this.firstM = { movie: Object.create(null), series: Object.create(null) };
    this.parent = []; this.linked = false; // sparse union-find: parent[a] >= 0 only for a non-root
    this.buckets = []; this.bucketOrder = [];
    this.b = 0; this.bx = 0; this.bStage = 0; this.bTm = ''; this.bConflict = false;
    this.members = []; this.order = [];
    this.o = 0; this.ox = 0; this.oStage = 0; this.oKey = ''; this.oGid = ''; this.oGroup = null;
  }
  VariantJob.prototype.rootOf = function (a) {
    var parent = this.parent, r = a;
    while (parent[r] >= 0) r = parent[r];
    while (parent[a] >= 0) { var nx = parent[a]; parent[a] = r; a = nx; }
    return r;
  };
  VariantJob.prototype.union = function (a, b) {
    a = this.rootOf(a); b = this.rootOf(b);
    if (a !== b) { if (a < b) this.parent[b] = a; else this.parent[a] = b; this.linked = true; }
  };
  VariantJob.prototype.step = function (budget) {
    var left = budget > 0 ? budget : Infinity, cand = this.cand, n = this.n;
    while (this.phase < 4 && left > 0) {
      if (this.phase === 0) {
        var end = Math.min(n, this.x + left);
        left -= end - this.x;
        for (; this.x < end; this.x++) {
          var c = cand[this.x], kind = c.it.kind, f;
          if (c.tmdb) { var fm = this.firstM[kind]; f = fm[c.tmdb]; if (f === undefined) fm[c.tmdb] = this.x; else this.union(f, this.x); }
          if (c.title) {
            var ft = this.firstT[kind]; f = ft[c.title];
            if (f === undefined) ft[c.title] = this.x;
            else {
              if (!this.buckets[f]) { this.buckets[f] = [f]; this.bucketOrder.push(f); }
              this.buckets[f].push(this.x);
            }
          }
        }
        if (this.x >= n) { this.phase = 1; this.firstT = this.firstM = null; }
      } else if (this.phase === 1) {
        if (this.b >= this.bucketOrder.length) { this.phase = this.linked ? 2 : 4; this.x = 0; continue; }
        var list = this.buckets[this.bucketOrder[this.b]];
        if (this.bStage === 0) {
          // A bucket whose titles carry two different TMDB ids is not merged by title.
          while (left > 0 && this.bx < list.length && !this.bConflict) {
            var tm = cand[list[this.bx++]].tmdb; left--;
            if (!tm) continue;
            if (!this.bTm) this.bTm = tm; else if (tm !== this.bTm) this.bConflict = true;
          }
          if (this.bConflict || this.bx >= list.length) { this.bStage = 1; this.bx = 1; }
        } else {
          if (!this.bConflict) while (left > 0 && this.bx < list.length) { this.union(list[0], list[this.bx++]); left--; }
          if (this.bConflict || this.bx >= list.length) {
            this.b++; this.bx = 0; this.bStage = 0; this.bTm = ''; this.bConflict = false;
          }
        }
      } else if (this.phase === 2) {
        var end2 = Math.min(n, this.x + left);
        left -= end2 - this.x;
        for (; this.x < end2; this.x++) {
          if (!(this.parent[this.x] >= 0)) continue; // a root (listed with its first member) or never linked
          var r = this.rootOf(this.x);
          if (!this.members[r]) { this.members[r] = [r]; this.order.push(r); }
          this.members[r].push(this.x);
        }
        if (this.x >= n) {
          // Members in position order, the root first; groups in the order of their roots (ids that
          // collide get their '_' suffix in that order, as before). Sorting the group roots is the
          // one unsliced step left: one entry per group, not per title.
          this.order.sort(function (a, z) { return a - z; });
          this.phase = 3; this.buckets = null; this.bucketOrder = null;
        }
      } else {
        if (this.o >= this.order.length) { this.phase = 4; continue; }
        var m = this.members[this.order[this.o]];
        if (this.oStage === 0) {
          // A stable id from the evidence (the smallest TMDB key, else the title key), not from positions.
          while (left > 0 && this.ox < m.length) {
            var tm2 = cand[m[this.ox++]].tmdb; left--;
            if (tm2 && (!this.oKey || tm2 < this.oKey)) this.oKey = tm2;
          }
          if (this.ox >= m.length) {
            var key = (this.oKey || cand[m[0]].title);
            key = cand[m[0]].it.kind + '|' + key;
            this.oGid = 'v' + U.hash(key);
            while (this.cat.variants[this.oGid]) this.oGid += '_';
            this.oGroup = []; this.oStage = 1; this.ox = 0;
          }
        } else {
          while (left > 0 && this.ox < m.length) {
            var it = cand[m[this.ox++]].it; left--;
            it._g = this.oGid; this.oGroup.push(it);
          }
          if (this.ox >= m.length) {
            this.cat.variants[this.oGid] = this.oGroup;
            this.cat.variantGroups++; this.cat.variantExtra += this.oGroup.length - 1;
            this.o++; this.ox = 0; this.oStage = 0; this.oKey = ''; this.oGid = ''; this.oGroup = null;
          }
        }
      }
    }
    return this.phase >= 4;
  };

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
  // The saved-groups header fits this build (same grouping / title-parser versions and year limit).
  function groupsHeaderOk(snap, maxYear) {
    return !!snap && snap.v === VARIANT_V && snap.pm === META_V && snap.y === maxYear && snap.list instanceof Array;
  }

  function emptyCatalog() {
    var cat = Object.create(Catalog.prototype);
    cat.items = [];
    cat.byId = Object.create(null); // L1: get('constructor') / get('toString') must not answer with Object.prototype's members
    cat.kinds = { live: [], movie: [], series: [], episode: [] };
    cat.groups = { live: [], movie: [], series: [] };
    cat.topics = {};
    cat.duplicates = 0;
    cat.variants = Object.create(null); // variant group id -> its titles (round 5: quality versions)
    cat.variantGroups = 0; cat.variantExtra = 0;
    cat.byGroup = {};      // 'kind|group' -> items, so category lists don't rescan the catalog
    cat.adultGroups = {};  // 'kind|group' -> 1 when every title in it is flagged adult by the provider
    cat.adultCount = {};
    cat.groupsRestored = false;
    return cat;
  }

  /*
   * Building a catalog as a job, for the same reason as VariantJob: step(budget) does about budget
   * units (items normalized, saved groups applied, candidates collected, grouping units) and
   * returns true when the catalog is complete. The app steps it in ~8 ms slices and publishes a
   * stage (live, then live + movies, then everything) only when that stage's job is done, so the
   * published catalog is always whole and caches keyed by catalog identity stay valid. step() with
   * no budget builds at once, in the input order, with the same result as the old constructor.
   * job.processed / job.total count input items; job.phase is 'items', 'grouping' or 'done'.
   * opts.groups: a variantSnapshot() of this very item set (see above).
   */
  function BuildJob(items, opts) {
    this.catalog = emptyCatalog();
    this.items = items || [];
    this.total = this.items.length;
    this.processed = 0;
    this.phase = 'items';
    this.maxYear = new Date().getFullYear() + 1;
    this.snap = opts && opts.groups;
    // Null-prototype maps: a category named '__proto__' or 'constructor' stays plain data.
    this.groupSeen = { live: Object.create(null), movie: Object.create(null), series: Object.create(null) };
    this.adultCount = {};
    this.vcand = [];
    this.variantJob = null;
    this.gIdx = 0; this.gMember = 0; this.gList = null; this.gGroup = null; this.gSet = [];
    this.vx = 0;
  }
  BuildJob.prototype.addItem = function (it) {
    var cat = this.catalog;
    if (!it || !it.id || !cat.kinds[it.kind]) return;
    var prev = cat.byId[it.id];
    if (prev) {
      // Same identity twice: keep the first, remember other URLs as fallbacks.
      cat.duplicates++;
      if (it.url && it.url !== prev.url) (prev.alts || (prev.alts = [])).indexOf(it.url) < 0 && prev.alts.push(it.url);
      return;
    }
    it._n = U.normalize(it.title);
    it._s = T.searchKey(it._n); // the same string for plain ASCII titles: no extra memory
    // Item objects are reused across staged builds (live, then live + movies, then all): a version
    // group from an earlier stage must not leak into this one (saved groups check for a clean _g).
    if (it._g) it._g = undefined;
    cat.byId[it.id] = it;
    cat.items.push(it);
    if (it.kind === 'movie' || it.kind === 'series') {
      if (this.snap) parseMeta(it, this.maxYear); else this.vcand.push(titleMeta(it, this.maxYear));
    }
    it._ord = cat.kinds[it.kind].length; // playlist position, the tie-break when numbers repeat
    cat.kinds[it.kind].push(it);
    if (it.kind !== 'episode') {
      var gk = it.kind, seen = this.groupSeen[gk];
      // One lookup per title: the group record carries its 'kind|group' key and item list, so no key
      // string is built per title (measured: about a fifth of the build time at 100k entries).
      var rec = seen[it.group];
      if (!rec) {
        var key = gk + '|' + it.group, g = { name: it.group, kind: gk, count: 0, topics: topicsOf(it.group) };
        cat.groups[gk].push(g);
        rec = seen[it.group] = { g: g, key: key, list: cat.byGroup[key] = [] };
      }
      rec.g.count++;
      rec.list.push(it);
      if (it.adult) this.adultCount[rec.key] = (this.adultCount[rec.key] || 0) + 1;
      var tp = it.topics = rec.g.topics;
      for (var t = 0; t < tp.length; t++) (cat.topics[tp[t]] || (cat.topics[tp[t]] = [])).push(it);
    }
    if (it.seasons) cat.attachSeasons(it, it.seasons);
  };
  // One saved group entry at a time; false (with everything rolled back) when the snapshot does
  // not fit this item set exactly, so grouping runs instead. Budget counts group members.
  BuildJob.prototype.applyGroupsStep = function (budget) {
    var cat = this.catalog, snap = this.snap, left = budget;
    while (left > 0) {
      if (!this.gList) {
        if (this.gIdx >= snap.list.length) { cat.groupsRestored = true; return 'done'; }
        var e = snap.list[this.gIdx];
        var kl = e instanceof Array && (e[1] === 'movie' || e[1] === 'series') ? cat.kinds[e[1]] : null;
        if (!kl || typeof e[0] !== 'string' || e.length < 4 || cat.variants[e[0]]) return this.groupsFailed();
        this.gList = kl; this.gGroup = []; this.gMember = 2;
      }
      var entry = snap.list[this.gIdx];
      while (left > 0 && this.gMember < entry.length) {
        var it = this.gList[entry[this.gMember++]]; left--;
        if (!it || it._g) return this.groupsFailed();
        it._g = entry[0]; this.gSet.push(it); this.gGroup.push(it);
      }
      if (this.gMember >= entry.length) {
        cat.variants[entry[0]] = this.gGroup;
        cat.variantGroups++; cat.variantExtra += this.gGroup.length - 1;
        this.gIdx++; this.gList = null; this.gGroup = null;
      }
    }
    return 'more';
  };
  BuildJob.prototype.groupsFailed = function () {
    var cat = this.catalog;
    for (var i = 0; i < this.gSet.length; i++) this.gSet[i]._g = undefined;
    cat.variants = Object.create(null); cat.variantGroups = 0; cat.variantExtra = 0;
    cat.groupsRestored = false;
    this.gSet = []; this.gList = null; this.gGroup = null;
    return 'failed';
  };
  BuildJob.prototype.step = function (budget) {
    var left = budget > 0 ? budget : Infinity, cat = this.catalog;
    while (left > 0 && this.phase !== 'done') {
      if (this.phase === 'items') {
        var end = Math.min(this.total, this.processed + left);
        left -= end - this.processed;
        while (this.processed < end) this.addItem(this.items[this.processed++]);
        if (this.processed < this.total) break;
        cat.adultCount = this.adultCount;
        for (var ak in this.adultCount) {
          if (this.adultCount.hasOwnProperty(ak) && cat.byGroup[ak] && this.adultCount[ak] === cat.byGroup[ak].length) cat.adultGroups[ak] = 1;
        }
        this.phase = 'grouping';
        this.groupStage = this.snap && groupsHeaderOk(this.snap, this.maxYear) ? 'saved' : this.snap ? 'collect' : 'variants';
      } else if (this.groupStage === 'saved') {
        var r = this.applyGroupsStep(left);
        if (r === 'done') { this.phase = 'done'; break; }
        if (r === 'failed') { this.groupStage = 'collect'; continue; }
        break; // budget spent inside the saved groups
      } else if (this.groupStage === 'collect') {
        // The saved groups did not fit: collect the grouping candidates from the built items.
        var items = cat.items, end2 = Math.min(items.length, this.vx + left);
        left -= end2 - this.vx;
        for (; this.vx < end2; this.vx++) {
          var vi = items[this.vx];
          if (vi.kind === 'movie' || vi.kind === 'series') this.vcand.push(titleMeta(vi, this.maxYear));
        }
        if (this.vx < items.length) break;
        this.groupStage = 'variants';
      } else {
        if (!this.variantJob) this.variantJob = new VariantJob(cat, this.vcand);
        if (this.variantJob.step(left)) this.phase = 'done';
        break; // the variant job spent the budget (or finished)
      }
    }
    return this.phase === 'done';
  };

  // opts.groups: a variantSnapshot() of this very item set (see above).
  function Catalog(items, opts) {
    var job = new BuildJob(items, opts);
    job.step();
    return job.catalog;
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
   * opts.why (an object, optional): filled with id -> 'title' | 'typo' | 'translit', the pass that found each
   * result (lane G2 explains results with it; nothing is computed when it is absent).
   */
  Catalog.prototype.search = function (q, opts) {
    opts = opts || {};
    var n = T.searchKey(U.normalize(q));
    if (!n) return [];
    var limit = opts.limit || 200, kinds = opts.kinds || { live: 1, movie: 1, series: 1 };
    var hidden = opts.hidden, onlyIds = opts.onlyIds || null;
    var main = n.split(T.ALT_SEP)[0], qw = T.queryWords(n);
    if (!qw.length) return [];
    var prefix = [], other = [], items = this.items;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!kinds[it.kind]) continue;
      if (hidden && isHidden(it, hidden)) continue;
      if (onlyIds && !onlyIds[it.id]) continue;
      var key = it._s != null ? it._s : it._n;
      if (!matchAll(key, qw)) continue;
      if (key.indexOf(main) === 0) prefix.push(it); else other.push(it);
      if (prefix.length >= limit) break;
    }
    var out = prefix.concat(other).slice(0, limit), why = opts.why || null, k;
    if (why) for (k = 0; k < out.length; k++) why[out[k].id] = 'title';
    var more;
    if (out.length < limit && opts.fuzzy !== false) {
      more = this._fuzzy(qw, kinds, hidden, limit - out.length, onlyIds);
      if (why) for (k = 0; k < more.length; k++) why[more[k].id] = 'typo';
      out = out.concat(more);
    }
    if (out.length < limit && opts.translit) {
      more = this._translit(main, kinds, hidden, limit - out.length, out, onlyIds);
      if (why) for (k = 0; k < more.length; k++) why[more[k].id] = 'translit';
      out = out.concat(more);
    }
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
  Catalog.prototype._fuzzy = function (qw, kinds, hidden, room, onlyIds) {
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
      if (!kinds[it.kind] || (hidden && isHidden(it, hidden)) || (onlyIds && !onlyIds[it.id])) continue;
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
  Catalog.prototype._translit = function (main, kinds, hidden, room, already, onlyIds) {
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
      if (this._skel.ar[j] === qAr || seen[it.id] || !kinds[it.kind] || (hidden && isHidden(it, hidden)) || (onlyIds && !onlyIds[it.id])) continue;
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
   * FACET_MIN titles and FACET_SHARE of the list) and it has two or more values. The live lens bar
   * (creative council idea 3) reads the same facets: genre / decade / language / quality from the
   * fields above, plus rating 7+, duration, new and unwatched. A lens whose data covers too little
   * of the list is not offered at all -- never a chip that silently hides most of the grid on the
   * strength of a field the provider mostly did not send. Duration is the honest example: list
   * payloads carry none (a film's arrives with its detail info, a series' with its episodes), so
   * that lens stays hidden until enough titles actually carry one.
   * opts: {now (ms, for "new"), started(item) -> the viewer has started/finished it (for
   * "unwatched"; local library data, complete by construction, so no coverage share applies --
   * the lens is offered only when it would actually remove something and leave something)}.
   */
  var FACET_MIN = 4, FACET_SHARE = 0.2;
  var LENS_KEYS = ['genre', 'decade', 'lang', 'res', 'rating', 'duration', 'fresh', 'unwatched'];
  var RATING_MIN = 7, FRESH_MS = 30 * 86400000;
  function genresOf(it) {
    if (!it.genre) return [];
    var out = [], parts = String(it.genre).split(/\s*[,\/|]\s*/);
    for (var i = 0; i < parts.length; i++) { var g = parts[i].trim(); if (g && g.length <= 30 && out.indexOf(g) < 0) out.push(g); }
    return out;
  }
  // Seconds the provider stated: a film's own, else a series' first episode's (its typical episode
  // length). 0 when nobody stated one -- never estimated from the title or the year.
  function durationOf(it) {
    if (!it) return 0;
    if (it.duration > 0) return it.duration;
    var seasons = it.seasons || [];
    for (var s = 0; s < seasons.length; s++) {
      var eps = seasons[s].episodes || [];
      for (var e = 0; e < eps.length && e < 3; e++) if (eps[e].duration > 0) return eps[e].duration;
      if (eps.length) return 0; // episodes are loaded and carry none: later seasons will not either
    }
    return 0;
  }
  function durationBucket(it) {
    var d = durationOf(it);
    return !d ? '' : d < 3600 ? 'short' : d <= 7200 ? 'mid' : 'long';
  }
  // Added within the last 30 days (a day of provider clock skew forgiven; a date far in the
  // future is not evidence of newness). added is ms (xtream.secs); 0 = the provider gave none.
  function isFresh(it, now) {
    var a = it && it.added;
    return a > 0 && a >= now - FRESH_MS && a <= now + 86400000;
  }
  function facets(list, opts) {
    opts = opts || {};
    var now = opts.now || Date.now(), started = opts.started;
    var n = list.length, cnt = { year: 0, rating: 0, added: 0, quality: 0, genre: 0, lang: 0, duration: 0 };
    var genres = Object.create(null), langs = Object.create(null), res = Object.create(null), decades = Object.create(null);
    var durations = Object.create(null), cards = Object.create(null);
    var top = Object.create(null), fresh = Object.create(null), unstarted = Object.create(null), anyStarted = Object.create(null);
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
    // A version group is started when any of its versions was: the card is that title, whichever
    // copy stands for it (the screen's predicate already knows; the core does not rely on it).
    var startedGroups = Object.create(null), startedFlags = null;
    if (started) {
      startedFlags = [];
      for (var si = 0; si < n; si++) {
        startedFlags[si] = !!started(list[si]);
        if (startedFlags[si] && list[si]._g) startedGroups[list[si]._g] = 1;
      }
    }
    for (var i = 0; i < n; i++) {
      var it = list[i], y = yearOf(it);
      bump(cards, 1, it, 'c');
      if (y) { cnt.year++; bump(decades, Math.floor(y / 10) * 10, it, 'd'); }
      if (it.rating > 0) { cnt.rating++; if (it.rating >= RATING_MIN) bump(top, RATING_MIN, it, 't'); }
      if (it.added > 0) { cnt.added++; if (isFresh(it, now)) bump(fresh, 1, it, 'f'); }
      if (it._q) { cnt.quality++; bump(res, it._q, it, 'r'); }
      var bucket = durationBucket(it);
      if (bucket) { cnt.duration++; bump(durations, bucket, it, 'u'); }
      var gs = genresOf(it);
      if (gs.length) { cnt.genre++; for (var g = 0; g < gs.length; g++) bump(genres, gs[g], it, 'g'); }
      if (it._lang) { cnt.lang++; for (var l = 0; l < it._lang.length; l++) bump(langs, it._lang[l], it, 'l'); }
      if (started) { var was = startedFlags[i] || (it._g && startedGroups[it._g]); bump(was ? anyStarted : unstarted, 1, it, was ? 's' : 'w'); }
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
    var filters = {}, cardCount = cards[1] || 0;
    var gv = values(genres).sort(function (a, b) { return b.count - a.count || (a.value < b.value ? -1 : 1); }).slice(0, 30);
    if (enough(cnt.genre) && gv.length >= 2) filters.genre = gv;
    var lv = values(langs).sort(function (a, b) { return b.count - a.count; });
    if (enough(cnt.lang) && lv.length >= 2) filters.lang = lv;
    var rv = values(res, true).sort(function (a, b) { return b.value - a.value; });
    if (enough(cnt.quality) && rv.length >= 2) filters.res = rv;
    var dv = values(decades, true).sort(function (a, b) { return b.value - a.value; });
    if (enough(cnt.year) && dv.length >= 2) filters.decade = dv;
    // Toggle lenses: one value each, offered only when the field is reliable AND switching the
    // lens on would change the grid (it leaves at least one card and removes at least one).
    if (enough(cnt.rating) && top[RATING_MIN] > 0 && top[RATING_MIN] < cardCount) {
      filters.rating = [{ value: RATING_MIN, count: top[RATING_MIN] }];
    }
    var uv = ['short', 'mid', 'long'].filter(function (b) { return durations[b]; })
      .map(function (b) { return { value: b, count: durations[b] }; });
    if (enough(cnt.duration) && uv.length >= 2) filters.duration = uv;
    if (enough(cnt.added) && fresh[1] > 0 && fresh[1] < cardCount) filters.fresh = [{ value: 1, count: fresh[1] }];
    if (started && anyStarted[1] > 0 && unstarted[1] > 0) filters.unwatched = [{ value: 1, count: unstarted[1] }];
    return { sorts: sorts, filters: filters };
  }
  // f: {genre, lang, res (1-4), decade (e.g. 1990), rating (minimum), duration (bucket),
  // fresh: 1, unwatched: 1}; empty fields do not filter. Lenses combine: every set field must pass.
  // opts as in facets (now / started); without opts.started an unwatched lens cannot be judged and
  // is ignored rather than guessed.
  function filter(list, f, opts) {
    if (!f || !(f.genre || f.lang || f.res || f.decade || f.rating || f.duration || f.fresh || f.unwatched)) return list;
    opts = opts || {};
    var now = opts.now || Date.now(), started = opts.started;
    var startedGroups = Object.create(null);
    if (f.unwatched && started) {
      for (var si = 0; si < list.length; si++) if (list[si]._g && started(list[si])) startedGroups[list[si]._g] = 1;
    }
    return list.filter(function (it) {
      if (f.genre && genresOf(it).indexOf(f.genre) < 0) return false;
      if (f.lang && !(it._lang && it._lang.indexOf(f.lang) >= 0)) return false;
      if (f.res && it._q !== f.res) return false;
      if (f.decade) { var y = yearOf(it); if (!y || y < f.decade || y > f.decade + 9) return false; }
      if (f.rating && !(it.rating >= f.rating)) return false;
      if (f.duration && durationBucket(it) !== f.duration) return false;
      if (f.fresh && !isFresh(it, now)) return false;
      if (f.unwatched && started && (started(it) || (it._g && startedGroups[it._g]))) return false;
      return true;
    });
  }
  // One OK press on a lens chip: Any -> first value -> ... -> last value -> Any. Mutates filt and
  // returns the new value ('' when the lens turned off). A current value the list no longer offers
  // (coverage moved under it) turns off first, so a chip is always an escape from its own lens.
  function cycleLens(filt, key, values) {
    var cur = filt[key], idx = -1;
    for (var i = 0; i < values.length; i++) if (values[i] === cur) idx = i;
    var next = !cur ? values[0] : idx >= 0 && idx < values.length - 1 ? values[idx + 1] : '';
    if (next === '' || next == null) { delete filt[key]; return ''; }
    filt[key] = next;
    return next;
  }
  // Back removes the last lens the viewer switched on (history: lens keys in switch-on order,
  // maintained by the screen; stale entries are skipped). Without a usable history entry it
  // removes the last active lens in bar order. Returns the removed key, or null when none is on.
  function popLens(filt, history) {
    while (history && history.length) {
      var k = history.pop();
      if (filt[k]) { delete filt[k]; return k; }
    }
    for (var i = LENS_KEYS.length - 1; i >= 0; i--) {
      if (filt[LENS_KEYS[i]]) { var key = LENS_KEYS[i]; delete filt[key]; return key; }
    }
    return null;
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

  var api = { Catalog: Catalog, BuildJob: BuildJob, isHidden: isHidden, fromM3u: fromM3u, titleKey: titleKey, topicsOf: topicsOf, sort: sort, serialize: serialize,
    facets: facets, filter: filter, yearOf: yearOf, genresOf: genresOf, durationOf: durationOf, durationBucket: durationBucket, isFresh: isFresh,
    cycleLens: cycleLens, popLens: popLens, LENS_KEYS: LENS_KEYS.slice(), RATING_MIN: RATING_MIN, FRESH_MS: FRESH_MS, FACET_MIN: FACET_MIN, FACET_SHARE: FACET_SHARE, TOPICS: TOPICS.map(function (t) { return t[0]; }) };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.catalog = api; }
})(this);
