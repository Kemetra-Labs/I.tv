/*
 * Live channel intelligence (round 7), pure and Node-testable:
 *   stationKey / exactKey  names for matching (quality and country tags stripped / as written, normalized)
 *   quality / country      from channel-name tags and provider category names (titles.js-style parsing)
 *   facets / filter        country-language and quality filters, offered only when enough channels carry them
 *   sort                   provider order / number, name, most watched, recently watched
 *   alternatives           channels that are the same station (same tvg-id, same exact name, or the same
 *                          name once quality/country tags are stripped), within a source or across sources.
 *                          Different tvg-ids are never merged, nor channels whose countries differ, nor a
 *                          channel and its "+1" / "+2" timeshift feed (even with one tvg-id). The same exact
 *                          name counts as strong ('exact') evidence only inside one provider category: across
 *                          categories ("EVENT 01" in two PPV groups) it is only name evidence ('all' mode). Every
 *                          channel keeps its own id: groups only decide what a list shows once and which
 *                          backup URLs the player may use.
 *   collapse / order       one entry per group (preferred quality first) and the backup order.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;
  var T = isNode ? require('./titles.js') : root.ITV.titles;

  // Lower-case quality words left at either end of a channel name ("bbc one hd"); the title parser already
  // took the upper-case tags out anywhere in the name.
  var QW = { hd: 1, fhd: 1, uhd: 1, sd: 1, '4k': 1, hevc: 1, h265: 1, h264: 1, '1080p': 1, '1080i': 1, '720p': 1, '2160p': 1, '480p': 1, hdr: 1, '50fps': 1, '60fps': 1 };
  var NOT_COUNTRY = { DUB: 1, SUB: 1, MULTI: 1, VOSTFR: 1 };
  // Tags that name the same audience as another code: one filter entry each (Hindi -> India, Iran -> Persian).
  var SAME_AS = { HI: 'IN', IR: 'FA' };
  // Country / language words in category names (bounded list, English, Arabic and a few native spellings).
  var GROUP_WORDS = [
    ['AR', /\b(arabic|arab|arabia)\b|عرب/i], ['EN', /\benglish\b/i], ['UK', /\b(uk|united kingdom|british|britain)\b/i], ['US', /\b(usa|united states|american)\b/i],
    ['FR', /\b(french|france|fran[cç]ais)\b|فرنس/i], ['DE', /\b(german|germany|deutsch(land)?)\b|الماني|ألماني/i], ['ES', /\b(spanish|spain|espa[nñ]a|espa[nñ]ol)\b|اسبان|إسبان/i],
    ['IT', /\b(italian|italy|italia)\b|ايطال|إيطال/i], ['TR', /\b(turkish|turkey|t[uü]rk(iye)?)\b|ترك/i], ['PT', /\b(portuguese|portugal)\b/i], ['NL', /\b(dutch|netherlands|nederland)\b/i],
    ['RU', /\b(russian|russia)\b/i], ['IN', /\b(india|indian|hindi)\b|هند/i], ['FA', /\b(persian|farsi|iran)\b|فارس|ايران|إيران/i], ['KU', /\b(kurdish|kurdistan)\b|كرد/i], ['PL', /\b(polish|poland|polska)\b/i]
  ];
  var FACET_MIN = 4, FACET_SHARE = 0.2;
  // A timeshift feed of a station: "Channel 4 +1", "Film4 +2h", "[+1]". Hours 1-48.
  var SHIFT_RE = /(?:^|[\s(\[|])\+\s?(\d{1,2})\s?(?:h|hr|hrs|hours?)?(?=$|[\s)\]|:])/i;

  function parsed(ch) {
    if (ch._lp === undefined) {
      var p = T.parse(ch.title);
      ch._lp = 1;
      ch._lq = p.quality || 0;
      var cc = '';
      for (var i = 0; i < p.langs.length && !cc; i++) if (!NOT_COUNTRY[p.langs[i]]) cc = p.langs[i];
      ch._lc = SAME_AS[cc] || cc;
      ch._lb = p.base || '';
      var sh = SHIFT_RE.exec(String(ch.title || ''));
      ch._ls = sh ? +sh[1] : 0;
    }
    return ch;
  }
  // Normalized name as written (catalog items carry it as _n).
  function exactKey(ch) { return ch._n != null ? ch._n : U.normalize(ch.title); }
  // Name with quality and country tags stripped, normalized ('' when too short to be evidence).
  function stationKey(ch) {
    if (ch._sk != null) return ch._sk;
    parsed(ch);
    var w = U.normalize(ch._lb || ch.title).split(' ');
    while (w.length && QW[w[w.length - 1]]) w.pop();
    while (w.length && QW[w[0]]) w.shift();
    var k = w.join(' ');
    return (ch._sk = k.replace(/\s/g, '').length >= 2 ? k : '');
  }
  function nameKey(name) { return stationKey({ title: String(name || '') }); }
  function quality(ch) { return parsed(ch)._lq; }
  // Hours of a "+N" timeshift feed, 0 for the station itself.
  function shift(ch) { return parsed(ch)._ls; }
  var groupCountry = Object.create(null);
  function countryOfGroup(g) {
    g = String(g || '');
    if (groupCountry[g] !== undefined) return groupCountry[g];
    var p = T.parse(g), cc = '';
    for (var i = 0; i < p.langs.length && !cc; i++) if (!NOT_COUNTRY[p.langs[i]]) cc = SAME_AS[p.langs[i]] || p.langs[i];
    for (var j = 0; j < GROUP_WORDS.length && !cc; j++) if (GROUP_WORDS[j][1].test(g)) cc = GROUP_WORDS[j][0];
    return (groupCountry[g] = cc);
  }
  // Country or language code from the channel name's tag, else from its category name; '' when neither says.
  function country(ch) { return parsed(ch)._lc || countryOfGroup(ch.group); }
  // Whether two country / language codes can be the same audience ('' is unknown and fits anything;
  // EN fits UK and US).
  function sameAudience(a, b) {
    if (!a || !b || a === b) return true;
    return (a === 'EN' && (b === 'UK' || b === 'US')) || (b === 'EN' && (a === 'UK' || a === 'US'));
  }

  /* ---------------- filters ---------------- */
  function facets(list) {
    var n = list.length, cc = Object.create(null), qq = Object.create(null), nc = 0, nq = 0;
    for (var i = 0; i < n; i++) {
      var c = country(list[i]), q = quality(list[i]);
      if (c) { nc++; cc[c] = (cc[c] || 0) + 1; }
      if (q) { nq++; qq[q] = (qq[q] || 0) + 1; }
    }
    var enough = function (k) { return k >= FACET_MIN && k >= n * FACET_SHARE; };
    var out = {};
    var cv = []; for (var a in cc) cv.push({ value: a, count: cc[a] });
    cv.sort(function (x, y) { return y.count - x.count || (x.value < y.value ? -1 : 1); });
    if (enough(nc) && cv.length >= 2) out.country = cv.slice(0, 30);
    var qv = []; for (var b in qq) qv.push({ value: +b, count: qq[b] });
    qv.sort(function (x, y) { return y.value - x.value; });
    if (enough(nq) && qv.length >= 2) out.quality = qv;
    return out;
  }
  // f: {country: code, quality: 1-4}; empty fields do not filter.
  function filter(list, f) {
    if (!f || !(f.country || f.quality)) return list;
    return list.filter(function (ch) {
      if (f.country && country(ch) !== f.country) return false;
      if (f.quality && quality(ch) !== +f.quality) return false;
      return true;
    });
  }

  /* ---------------- sorting ---------------- */
  // by: 'number' (the list as given: provider order or own numbers), 'name', 'most' (ctx.minutes {id: n}),
  // 'recent' (ctx.recent [ids, newest first]). Channels without data keep their order after the others.
  var SORTS = ['number', 'name', 'most', 'recent'];
  function sort(list, by, ctx) {
    ctx = ctx || {};
    if (by !== 'name' && by !== 'most' && by !== 'recent') return list;
    var rank = null;
    if (by === 'recent') { rank = Object.create(null); (ctx.recent || []).forEach(function (id, i) { if (rank[id] === undefined) rank[id] = i; }); }
    var tagged = list.map(function (ch, i) { return { ch: ch, i: i }; });
    tagged.sort(function (a, b) {
      if (by === 'name') { var x = exactKey(a.ch), y = exactKey(b.ch); return x < y ? -1 : x > y ? 1 : a.i - b.i; }
      if (by === 'most') { var ma = (ctx.minutes || {})[a.ch.id] || 0, mb = (ctx.minutes || {})[b.ch.id] || 0; return mb - ma || a.i - b.i; }
      var ra = rank[a.ch.id], rb = rank[b.ch.id];
      if (ra === undefined && rb === undefined) return a.i - b.i;
      if (ra === undefined) return 1;
      if (rb === undefined) return -1;
      return ra - rb;
    });
    return tagged.map(function (x) { return x.ch; });
  }

  /* ---------------- alternatives (same station) ---------------- */
  var EV_RANK = { id: 0, exact: 1, name: 2 };
  /*
   * alternatives(live) -> {groups: {gid: {ev, items}}, count}; sets ch._alt = gid on members.
   * Links, strongest first: same tvg-id (case-insensitive), same normalized name in the same provider
   * category, same station key (which also joins equal names across categories). A link is refused when
   * the two groups carry different tvg-ids, different countries or different "+N" timeshifts. A group's
   * evidence (ev) is its weakest link ('id' < 'exact' < 'name').
   */
  // The same work in steps, so the app can build it in idle slices (title parsing is most of the cost):
  // job.step(n) does about n channel units and returns true when done; job.result() is alternatives()'s answer.
  function AltJob(live) {
    var n = live.length;
    this.live = live; this.n = n; this.phase = 0; this.x = 0; this.first = null;
    this.parent = new Array(n); this.epg = new Array(n); this.own = new Array(n); this.cty = new Array(n); this.ev = new Array(n); this.sh = new Array(n);
    this.members = []; this.order = []; this.groups = Object.create(null); this.count = 0;
  }
  var ALT_EV = ['id', 'exact', 'name'];
  function exactPassKey(ch) { var k = exactKey(ch); return k.replace(/\s/g, '').length >= 2 ? k + '\u0001' + String(ch.group || '').toLowerCase() : ''; }
  AltJob.prototype.root = function (a) { var parent = this.parent; while (parent[a] >= 0) a = parent[a]; return a; };
  AltJob.prototype.link = function (a, b, level) {
    var epg = this.epg, cty = this.cty, sh = this.sh, ev = this.ev;
    a = this.root(a); b = this.root(b);
    if (a === b) return;
    if (epg[a] && epg[b] && epg[a] !== epg[b]) return; // never merge different tvg-ids
    if (cty[a] && cty[b] && cty[a] !== cty[b]) return; // nor stations of different countries
    if (sh[a] !== sh[b]) return;                       // nor a station and its +N timeshift feed
    if (b < a) { var t = a; a = b; b = t; }
    this.parent[b] = a;
    epg[a] = epg[a] || epg[b]; cty[a] = cty[a] || cty[b];
    ev[a] = Math.max(ev[a], ev[b], level);
  };
  AltJob.prototype.step = function (budget) {
    var live = this.live, n = this.n, left = budget > 0 ? budget : Infinity;
    while (this.phase < 6 && left > 0) {
      var x = this.x, end = Math.min(this.phase === 5 ? this.order.length : n, x + left);
      left -= end - x;
      if (this.phase === 0) {
        for (; x < end; x++) {
          var ch = live[x];
          this.parent[x] = -1; this.own[x] = this.epg[x] = ch.epgId ? String(ch.epgId).trim().toLowerCase() : ''; this.cty[x] = country(ch); this.ev[x] = -1;
          this.sh[x] = shift(ch); stationKey(ch);
          if (ch._alt) ch._alt = undefined; // no delete: it would turn every channel object into a slow dictionary
        }
      } else if (this.phase <= 3) {
        // 1: same tvg-id; 2: exact name within one provider category (generic names such as "EVENT 01" or
        // "NBA 01" are different channels in different PPV groups); 3: station key (equal names across
        // categories too, as name-only evidence).
        var first = this.first || (this.first = Object.create(null)), level = this.phase - 1;
        for (; x < end; x++) {
          var k = level === 0 ? this.own[x] : level === 1 ? exactPassKey(live[x]) : stationKey(live[x]);
          if (!k) continue;
          if (first[k] === undefined) first[k] = x; else this.link(first[k], x, level);
        }
      } else if (this.phase === 4) {
        for (; x < end; x++) {
          if (this.parent[x] < 0) continue; // a root (listed with its first member) or a channel never linked
          var r = this.root(x);
          if (!this.members[r]) { this.members[r] = [live[r]]; this.order.push(r); }
          this.members[r].push(live[x]);
        }
        if (x >= n) this.order.sort(function (a, z) { return a - z; });
      } else {
        for (; x < end; x++) {
          var o = this.order[x], m = this.members[o], gid = 'a' + U.hash(m[0].id);
          while (this.groups[gid]) gid += '_';
          this.groups[gid] = { ev: ALT_EV[Math.max(0, this.ev[o])], items: m };
          for (var j = 0; j < m.length; j++) m[j]._alt = gid;
          this.count++;
        }
      }
      this.x = x;
      if (x >= (this.phase === 5 ? this.order.length : n)) { this.phase++; this.x = 0; this.first = null; }
    }
    return this.phase >= 6;
  };
  AltJob.prototype.result = function () { return { groups: this.groups, count: this.count }; };
  function alternatives(live) {
    var job = new AltJob(live);
    job.step();
    return job.result();
  }

  // Rank of a channel for the preferred quality (0 = best first); lower is better.
  function qRank(ch, pref) {
    var q = quality(ch);
    if (!pref) return q ? 5 - q : 9;
    return q === pref ? 0 : q ? 1 + Math.abs(q - pref) : 9;
  }
  // Whether a group's evidence is enough for the merge setting: 'off', 'strict' (tvg-id or exact name), 'all'.
  function merges(g, mode) { return !!g && mode !== 'off' && (mode === 'all' || EV_RANK[g.ev] <= 1); }
  /*
   * collapse(list, alts, mode, pref, pin) -> {list, counts: {id: n}, members: {id: [channels]}}: one entry per
   * group whose evidence the mode accepts, at the position of its first member, standing in: the member the
   * viewer marked most (pin(ch) -> number, higher first: e.g. 2 favourite, 1 own channel number), then the
   * member with the preferred quality. counts holds how many members of
   * the list each entry stands for and members lists them (only for entries standing for 2+).
   */
  function collapse(list, alts, mode, pref, pin) {
    var counts = {}, groupOf = {};
    if (!alts || !alts.count || mode === 'off') return { list: list, counts: counts, members: groupOf };
    var members = Object.create(null), out = [], pos = Object.create(null);
    for (var i = 0; i < list.length; i++) {
      var ch = list[i], g = ch._alt && alts.groups[ch._alt];
      if (!merges(g, mode)) { out.push(ch); continue; }
      if (!members[ch._alt]) { members[ch._alt] = []; pos[ch._alt] = out.length; out.push(ch); }
      members[ch._alt].push(ch);
    }
    for (var gid in members) {
      var m = members[gid];
      if (m.length < 2) continue;
      var best = m[0], bestPin = pin ? +pin(best) || 0 : 0;
      for (var k = 1; k < m.length; k++) {
        var kp = pin ? +pin(m[k]) || 0 : 0;
        if (kp > bestPin || (kp === bestPin && qRank(m[k], pref) < qRank(best, pref))) { best = m[k]; bestPin = kp; }
      }
      out[pos[gid]] = best;
      counts[best.id] = m.length;
      groupOf[best.id] = m;
    }
    return { list: out, counts: counts, members: groupOf };
  }
  // The channel's alternatives (itself excluded) in backup order: preferred quality first, then list order.
  function order(ch, alts, pref, ok) {
    var g = ch && ch._alt && alts && alts.groups[ch._alt];
    if (!g) return [];
    var rest = g.items.filter(function (x) { return x !== ch && (!ok || ok(x)); });
    var tagged = rest.map(function (x, i) { return { x: x, i: i, r: qRank(x, pref) }; });
    tagged.sort(function (a, b) { return a.r - b.r || a.i - b.i; });
    return tagged.map(function (t) { return t.x; });
  }

  var api = { exactKey: exactKey, stationKey: stationKey, nameKey: nameKey, quality: quality, shift: shift, sameAudience: sameAudience, country: country, countryOfGroup: countryOfGroup,
    facets: facets, filter: filter, sort: sort, SORTS: SORTS, alternatives: alternatives, AltJob: AltJob, collapse: collapse, order: order, merges: merges,
    FACET_MIN: FACET_MIN, FACET_SHARE: FACET_SHARE };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.channels = api; }
})(this);
