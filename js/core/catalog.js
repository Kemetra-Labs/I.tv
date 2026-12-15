/*
 * Structured catalog built from one or more sources.
 * Items keep their provider category (group). Topical sections (Sports, Kids...) are derived from the
 * category name with a bounded keyword list; anything unmatched simply stays in its kind's section.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;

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
        num: c.chno || c.num, url: c.url, catchupDays: c.catchupDays || 0, catchup: c.catchup || '', catchupSource: c.catchupSource || ''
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

  function Catalog(items) {
    this.items = [];
    this.byId = {};
    this.kinds = { live: [], movie: [], series: [], episode: [] };
    this.groups = { live: [], movie: [], series: [] };
    this.topics = {};
    this.duplicates = 0;
    this.byGroup = {};      // 'kind|group' -> items, so category lists don't rescan the catalog
    this.adultGroups = {};  // 'kind|group' -> 1 when every title in it is flagged adult by the provider
    // Null-prototype maps: a category named '__proto__' or 'constructor' stays plain data.
    var groupSeen = { live: Object.create(null), movie: Object.create(null), series: Object.create(null) }, adultCount = {};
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
      this.byId[it.id] = it;
      this.items.push(it);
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
    for (var ak in adultCount) if (adultCount.hasOwnProperty(ak) && this.byGroup[ak] && adultCount[ak] === this.byGroup[ak].length) this.adultGroups[ak] = 1;
  }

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

  /* Search: normalized substring match on titles, prefix matches ranked first. */
  Catalog.prototype.search = function (q, opts) {
    opts = opts || {};
    var n = U.normalize(q);
    if (!n) return [];
    var limit = opts.limit || 200, kinds = opts.kinds || { live: 1, movie: 1, series: 1 };
    var hidden = opts.hidden;
    var words = n.split(' ');
    var prefix = [], other = [];
    for (var i = 0; i < this.items.length; i++) {
      var it = this.items[i];
      if (!kinds[it.kind]) continue;
      if (hidden && isHidden(it, hidden)) continue;
      var ok = true;
      for (var w = 0; w < words.length; w++) if (it._n.indexOf(words[w]) < 0) { ok = false; break; }
      if (!ok) continue;
      if (it._n.indexOf(n) === 0) prefix.push(it); else other.push(it);
      if (prefix.length >= limit) break;
    }
    return prefix.concat(other).slice(0, limit);
  };

  var SORTS = {
    'default': null,
    'title': function (a, b) { return a._n < b._n ? -1 : a._n > b._n ? 1 : 0; },
    'added': function (a, b) { return (b.added || 0) - (a.added || 0); },
    'rating': function (a, b) { return (b.rating || 0) - (a.rating || 0); },
    'year': function (a, b) { return (b.year || 0) - (a.year || 0); }
  };

  function sort(list, by) {
    var fn = SORTS[by];
    return fn ? list.slice().sort(fn) : list;
  }

  // Recently added only when the provider actually gave timestamps.
  Catalog.prototype.recentlyAdded = function (kind, limit) {
    var withDate = this.kinds[kind].filter(function (it) { return it.added > 0; });
    if (withDate.length < 3) return [];
    return sort(withDate, 'added').slice(0, limit || 30);
  };

  // Keep only what is needed to rebuild the catalog from cache.
  var KEEP = ['id', 'sourceId', 'pid', 'kind', 'title', 'group', 'groupId', 'logo', 'backdrop', 'epgId', 'tvgName', 'num', 'url', 'alts',
    'added', 'rating', 'year', 'plot', 'genre', 'cast', 'director', 'ext', 'catchupDays', 'catchup', 'catchupSource', 'seriesId',
    'season', 'episode', 'duration', 'seasons', 'adult'];
  function serialize(items) {
    return items.map(function (it) {
      var o = {};
      for (var i = 0; i < KEEP.length; i++) { var v = it[KEEP[i]]; if (v !== undefined && v !== '' && v !== 0) o[KEEP[i]] = v; }
      if (o.seasons) o.seasons = o.seasons.map(function (s) { return { season: s.season, name: s.name, episodes: serialize(s.episodes) }; });
      return o;
    });
  }

  var api = { Catalog: Catalog, isHidden: isHidden, fromM3u: fromM3u, topicsOf: topicsOf, sort: sort, serialize: serialize, TOPICS: TOPICS.map(function (t) { return t[0]; }) };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.catalog = api; }
})(this);
