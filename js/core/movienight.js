/*
 * Movie Night (lane E3): an OPTIONAL, remote-driven proposal of what to watch tonight. The viewer
 * picks the time they have and a mood; this module answers with one film, two alternatives and the
 * real reason for each, from metadata the TV already holds. Pure functions (no DOM, no network, no
 * storage, no clock of its own, no randomness), tested in Node. It extends the one-decision hero
 * (js/core/decision.js) and tonight's ticket (js/core/ticket.js) instead of repeating them:
 *   - the same eligibility gates: the caller's ok(item) is app.recOk() (hidden categories, Kids,
 *     unavailable, a hidden series), one entry per version group, and a title already watched is
 *     never proposed again (on any of its versions);
 *   - the same honesty rules: a number with no source is omitted, never invented. A length the
 *     provider did not send is UNKNOWN: it is shown as unknown, never estimated from the genre, the
 *     year or other titles, and such a title never claims to fit a time window;
 *   - the same finish-time arithmetic (ticket.finishAt) and meta line (featured.metaParts).
 *
 * What it adds over the Home recommendations: the viewer states the constraint (time and mood) and
 * the answer is filtered by it, with the reason and the real remaining length written out; Home
 * proposes from history without asking, and its rows say nothing about how long a title takes.
 *
 * A mood is a label for REAL genre tags, nothing more: each mood lists genre words (English and
 * Arabic spellings) that are matched, as whole words, against the title's own genre tags (the
 * provider's, and the Arabic genre TMDB enrichment may have added). A title with no genre tag
 * matches no mood; a mood no title matches gives an honest empty state, never a fallback pick.
 *
 * Ranking is declared (the reason is always shown, so the order must be explainable):
 *   tier 0  resumable, remaining time known (and it fits the window when one is chosen)
 *   tier 1  not started, length known (and it fits)
 *   tier 2  resumable, remaining time unknown
 *   tier 3  not started, length unknown
 * Inside a tier: most recent activity, more matching tags, rating (rated before unrated, higher
 * first), newer year, newer arrival, the smaller slack in the window, then the normalized title,
 * the id and the catalog position. Every step is explicit, so the same inputs give the same order.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;
  var CAT = isNode ? require('./catalog.js') : root.ITV.catalog;
  var TKT = isNode ? require('./ticket.js') : root.ITV.ticket;
  var FEAT = isNode ? require('./featured.js') : root.ITV.featured;
  var TT = isNode ? require('./titles.js') : root.ITV.titles;

  // The times offered (minutes). 0 = any length (unknown lengths included).
  var TIMES = [30, 60, 90, 120, 180];
  var MOODS = ['laugh', 'thrill', 'feel', 'curious', 'family', 'escape'];
  // Genre words per mood, as the providers and TMDB write them. Matched whole-word after the app's
  // normal folding (case, Arabic diacritics / alef / ta marbuta), so "Action & Adventure" carries
  // both "action" and "adventure". Words that would claim too much (science, war, music) are left out.
  // 'family' is a label for animation / kids / family TAGS only: it is not a rating and says nothing
  // about suitability for children (its label, mn.mood.family, is worded that way on purpose).
  var WORDS = {
    laugh: ['comedy', 'comedies', 'sitcom', 'كوميدي', 'كوميديا', 'كوميدية', 'فكاهي'],
    thrill: ['thriller', 'suspense', 'action', 'horror', 'crime', 'mystery', 'إثارة', 'تشويق', 'أكشن', 'اكشن', 'حركة', 'رعب', 'جريمة', 'غموض'],
    feel: ['drama', 'melodrama', 'romance', 'romantic', 'دراما', 'ميلودراما', 'رومانسي', 'رومانسية', 'عاطفي'],
    curious: ['documentary', 'docuseries', 'history', 'historical', 'biography', 'biographical', 'وثائقي', 'وثائقية', 'تاريخ', 'تاريخي', 'تاريخية', 'سيرة'],
    family: ['family', 'animation', 'animated', 'kids', 'children', 'cartoon', 'عائلي', 'عائلية', 'عائلة', 'أنيميشن', 'رسوم متحركة', 'أطفال', 'كرتون'],
    escape: ['fantasy', 'science fiction', 'sci-fi', 'adventure', 'خيال علمي', 'فانتازيا', 'خيال', 'مغامرة', 'مغامرات']
  };
  var FOLDED = {};
  MOODS.forEach(function (m) { FOLDED[m] = WORDS[m].map(function (w) { return U.normalize(w); }); });

  // A length outside this range is a provider bug (milliseconds sent as seconds, a placeholder 0 or 1),
  // not a film: it is treated as unknown rather than believed or "corrected".
  var MIN_SEC = 60, MAX_SEC = 12 * 3600;
  var LIMIT_DEFAULT = 8;
  // The same adult-name rule Home's Top 10 applies (app.top10): this is a "tonight" showcase, not
  // the library, so adult-named categories and provider-flagged titles are refused even when
  // "Hide adult" is off.
  var ADULT_GROUP = /(\b(adult|xxx|porn)|18\+|\u0644\u0644\u0643\u0628\u0627\u0631)/i;

  function sane(v) {
    v = +v;
    return v >= MIN_SEC && v <= MAX_SEC ? v : 0; // NaN, 0, negatives, absurd values: unknown
  }
  function posNum(v) { v = +v; return v > 0 && v < Infinity ? v : 0; }

  /* ---------------- genre tags and moods ---------------- */

  // Tags of one title: [{k folded, v as written, src 'p' provider | 'a' arabic}], parsed once per
  // distinct genre text (a catalog repeats a few thousand strings across tens of thousands of titles).
  function tagsFor(it, memo) {
    var g = typeof it.genre === 'string' ? it.genre : '', ga = typeof it.genreAr === 'string' ? it.genreAr : '';
    ga = ga.replace(/[\u060C;]/g, ','); // the Arabic comma and a semicolon separate tags too
    if (!g && !ga) return null;
    var ck = g + '\u0001' + ga, c = memo[ck];
    if (c) return c;
    var tags = [], i, gs;
    gs = g ? CAT.genresOf({ genre: g }) : [];
    for (i = 0; i < gs.length; i++) tags.push({ k: U.normalize(gs[i]), v: gs[i], src: 'p' });
    gs = ga ? CAT.genresOf({ genre: ga }) : [];
    for (i = 0; i < gs.length; i++) tags.push({ k: U.normalize(gs[i]), v: gs[i], src: 'a' });
    var moods = {};
    for (var m = 0; m < MOODS.length; m++) {
      var hit = [];
      for (i = 0; i < tags.length; i++) if (tags[i].k && matchesWords(tags[i].k, FOLDED[MOODS[m]])) hit.push(tags[i]);
      if (hit.length) moods[MOODS[m]] = hit;
    }
    c = memo[ck] = { tags: tags, moods: moods };
    return c;
  }
  // The tags a title is listed under for a language: when it has both spellings (provider and TMDB's
  // Arabic genre) only the viewer's own; otherwise whatever it has. The genre chooser counts and
  // matches with this same rule, so a count and its result always agree.
  function listed(tags, lang) {
    var want = lang === 'ar' ? 'a' : 'p', mine = [], i;
    for (i = 0; i < tags.length; i++) if (tags[i].src === want) mine.push(tags[i]);
    return mine.length ? mine : tags;
  }
  function matchesWords(folded, words) {
    var padded = ' ' + folded + ' ';
    for (var i = 0; i < words.length; i++) if (words[i] && padded.indexOf(' ' + words[i] + ' ') >= 0) return true;
    return false;
  }
  // The tags to write down, preferring the viewer's language when the title has both spellings.
  function shownTags(hit, lang) {
    var want = lang === 'ar' ? 'a' : 'p', pref = [], rest = [];
    for (var i = 0; i < hit.length; i++) (hit[i].src === want ? pref : rest).push(hit[i]);
    var list = pref.length ? pref : rest, out = [], seen = {};
    for (i = 0; i < list.length && out.length < 2; i++) if (!seen[list[i].k]) { seen[list[i].k] = 1; out.push(list[i].v); }
    return out;
  }

  /* ---------------- one title, one entry ---------------- */

  // Where a title stands for the viewer: resumable (with the remaining length, when it can be
  // known), or fresh (with its length when the provider sent one). The played length wins over the
  // provider's (the ticket's rule); a saved position at or past the end is stale and is not a resume.
  function standing(it, p) {
    var pos = p ? posNum(p.pos) : 0, pdur = p ? sane(p.dur) : 0, idur = sane(it.duration);
    var dur = pdur || idur, src = pdur ? 'played' : idur ? 'provider' : '';
    if (pos > 0) {
      if (dur && pos < dur) return { resume: true, pos: pos, ts: posNum(p.ts), durSec: dur, remSec: dur - pos, known: true, source: src };
      if (!dur) return { resume: true, pos: pos, ts: posNum(p.ts), durSec: 0, remSec: 0, known: false, source: '' };
      // pos >= dur: stale or finished-looking progress. Not a resume; the length stays whatever is stated.
      var d2 = idur || pdur;
      return { resume: false, pos: 0, ts: 0, durSec: d2, remSec: d2, known: !!d2, source: idur ? 'provider' : pdur ? 'played' : '' };
    }
    return { resume: false, pos: 0, ts: 0, durSec: idur, remSec: idur, known: !!idur, source: idur ? 'provider' : '' };
  }

  function ratingOf(it) { var r = +it.rating; return r > 0 && r <= 10 ? r : 0; }

  /*
   * scan(items, lib, opts) -> a snapshot of the ELIGIBLE titles: kind movie, the caller's gate
   * (hidden, Kids, unavailable), not adult, not watched (the title or any version of it), one per
   * version group. The group's representative is the version the viewer started (latest progress),
   * else the version they chose for that group (opts.prefer(groupId) -> item id), else the first one
   * in list order. The snapshot holds only references (reps, their catalog positions) and the counts,
   * so one pass can serve the survey, the proposal and every alternative pick of a menu session:
   * pass it back as opts.scan. It is valid for one catalog array and one library revision (fresh()),
   * and propose / survey quietly rescan when it is not, so a stale snapshot can never be answered from.
   */
  function scan(items, lib, opts) {
    opts = opts || {};
    var ok = opts.ok || function () { return true; };
    var variantsOf = opts.variantsOf || null, prefer = opts.prefer || null;
    var seen = Object.create(null), groups = Object.create(null), order = [];
    var counts = { movies: 0, eligible: 0 }, list = items || [], i;
    var reps = [], ats = [];
    for (i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || it.kind !== 'movie' || it.id == null || seen[it.id]) continue; // duplicates by id: first one wins
      seen[it.id] = 1;
      counts.movies++;
      if (it.unavailable || it.adult || ADULT_GROUP.test(it.group || '') || !ok(it)) continue;
      if (it._g) {
        var gr = groups[it._g];
        if (!gr) { gr = groups[it._g] = { members: [], at: i }; order.push(gr); }
        gr.members.push(it);
      } else order.push({ members: [it], at: i });
    }
    for (i = 0; i < order.length; i++) {
      var members = order[i].members, at = order[i].at, rep;
      if (watchedAny(members, lib, variantsOf)) continue;
      rep = null;
      var bestTs = -1, m;
      for (m = 0; m < members.length; m++) {
        var pr = lib.progressOf(members[m].id), pt = pr && posNum(pr.pos) ? posNum(pr.ts) : -1;
        if (pt > bestTs) { bestTs = pt; rep = members[m]; }
      }
      if (!rep && prefer && members.length > 1 && members[0]._g) {
        var want = prefer(members[0]._g);
        for (m = 0; m < members.length; m++) if (want != null && String(members[m].id) === String(want)) rep = members[m];
      }
      if (!rep) rep = members[0];
      counts.eligible++;
      reps.push(rep); ats.push(at);
    }
    return { items: items, rev: lib ? lib.rev : undefined, counts: counts, reps: reps, ats: ats, memo: {} };
  }
  // A snapshot answers only for the very catalog array and library revision it was taken from.
  function fresh(snap, items, lib) {
    return !!snap && snap.items === items && snap.rev === (lib ? lib.rev : undefined);
  }
  // Visit the snapshot's titles in their fixed order: fn(rep, standing, tagInfo, catalogPosition).
  function each(snap, lib, fn) {
    for (var i = 0; i < snap.reps.length; i++) {
      var rep = snap.reps[i];
      fn(rep, standing(rep, lib.progressOf(rep.id)), tagsFor(rep, snap.memo), snap.ats[i]);
    }
    return { movies: snap.counts.movies, eligible: snap.counts.eligible };
  }
  function snapshotFor(items, lib, opts) {
    return fresh(opts.scan, items, lib) ? opts.scan : scan(items, lib, opts);
  }
  function watchedAny(members, lib, variantsOf) {
    var m, v, vs;
    for (m = 0; m < members.length; m++) {
      if (lib.isWatched(members[m].id)) return true;
      if (variantsOf && members[m]._g) {
        vs = variantsOf(members[m]) || [];
        for (v = 0; v < vs.length; v++) if (vs[v] && lib.isWatched(vs[v].id)) return true;
      }
    }
    return false;
  }

  /* ---------------- ordering ---------------- */

  function cmpStr(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function titleKey(e) { if (e.tk == null) e.tk = U.normalize(e.item.title || ''); return e.tk; }
  // The numeric part of the order, on bare values, so a candidate that already loses here is
  // rejected without building its entry. 0 = the numbers tie and the title / id / position decide.
  function cmpNums(tier, ts, matched, rating, year, added, slack, w) {
    return tier - w.tier ||
      w.ts - ts ||
      w.matched - matched ||
      (w.rating > 0 ? 1 : 0) - (rating > 0 ? 1 : 0) || w.rating - rating ||
      w.year - year ||
      w.added - added ||
      slack - w.slack;
  }
  // Total order: never returns 0 for two different entries (the catalog position ends it).
  function compare(a, b) {
    return cmpNums(a.tier, a.ts, a.matched, a.rating, a.year, a.added, a.slack, b) ||
      cmpStr(titleKey(a), titleKey(b)) ||
      cmpStr(String(a.item.id), String(b.item.id)) ||
      a.seq - b.seq;
  }

  /*
   * propose(items, lib, opts) -> {
   *   main, alternatives (up to 2), ranked (up to opts.limit, best first: main is ranked[0]),
   *   empty: null | 'catalog' | 'none' | 'mood' | 'genre' | 'time',
   *   counts: {movies, eligible, matched, candidates, unknown}, shortestSec
   * }
   * items: the catalog's movies (app.catalog.kinds.movie). lib: {isWatched(id), progressOf(id)}.
   * opts: { scan (a snapshot from scan(), reused when fresh), ok(item), variantsOf(item), prefer(groupId), mood (a MOODS key or ''), genre (a tag as
   *   written, or ''), minutes (0 = any length), lang ('ar' | 'en'), limit, knownOnly }.
   * Entry: { item, tier, resume, posSec, ts, remainingSec (0 = unknown), durationSec, known,
   *   source ('played' | 'provider' | ''), tags (as written, <= 2), matched, fits (true | false | null) }.
   */
  function propose(items, lib, opts) {
    opts = opts || {};
    var mood = MOODS.indexOf(opts.mood) >= 0 ? opts.mood : '', genreK = opts.genre ? U.normalize(opts.genre) : '';
    var minutes = +opts.minutes > 0 ? Math.floor(+opts.minutes) : 0, limit = opts.limit > 0 ? Math.floor(opts.limit) : LIMIT_DEFAULT;
    var top = [], matched = 0, candidates = 0, unknown = 0, shortest = 0;
    var snap = snapshotFor(items, lib, opts);
    var counts = each(snap, lib, function (it, st, info, at) {
      var hit = [], i;
      if (mood || genreK) {
        if (!info) return;
        if (mood) { hit = info.moods[mood] || []; if (!hit.length) return; }
        if (genreK) {
          var gh = [];
          var lt = listed(info.tags, opts.lang);
          for (i = 0; i < lt.length; i++) if (lt[i].k === genreK) gh.push(lt[i]);
          if (!gh.length) return;
          if (!mood) hit = gh;
        }
      }
      matched++;
      var fits = null, slack = 0;
      if (st.known) {
        var min = Math.ceil(st.remSec / 60);
        if (!shortest || st.remSec < shortest) shortest = st.remSec;
        if (minutes) { if (min > minutes) return; fits = true; slack = minutes * 60 - st.remSec; }
      } else {
        if (opts.knownOnly) return;
        unknown++;
      }
      candidates++;
      // A bounded top-K (insertion): ranking a 50,000-film catalog never sorts all of it, and the
      // entry object is built only for a title that can still enter the top: once the list is full a
      // candidate that loses on the numbers alone (tier, activity, tags, rating, year, arrival, slack)
      // is dropped from bare values. Only a numeric tie (rare) falls through to the title tie-breaks.
      var tier = (st.known ? 0 : 2) + (st.resume ? 0 : 1), rating = ratingOf(it), year = CAT.yearOf(it) || 0, added = it.added > 0 ? +it.added : 0;
      if (top.length >= limit && cmpNums(tier, st.ts, hit.length, rating, year, added, slack, top[top.length - 1]) > 0) return;
      var e = { item: it, tier: tier, resume: st.resume, posSec: st.pos, ts: st.ts,
        remainingSec: st.known ? st.remSec : 0, durationSec: st.durSec, known: st.known, source: st.source,
        tags: shownTags(hit, opts.lang), matched: hit.length, fits: fits, slack: slack,
        rating: rating, year: year, added: added, seq: at, tk: null };
      if (top.length >= limit && compare(e, top[top.length - 1]) >= 0) return;
      var p = top.length;
      while (p > 0 && compare(e, top[p - 1]) < 0) p--;
      top.splice(p, 0, e);
      if (top.length > limit) top.pop();
    });
    var empty = null;
    if (!counts.movies) empty = 'catalog';
    else if (!counts.eligible) empty = 'none';
    else if (!matched) empty = mood ? 'mood' : 'genre';
    else if (!candidates) empty = 'time';
    // The sort is a no-op on an already ordered list; it pins the contract (explicit comparator).
    top.sort(compare);
    return { main: top[0] || null, alternatives: top.slice(1, 3), ranked: top, empty: empty, shortestSec: shortest,
      counts: { movies: counts.movies, eligible: counts.eligible, matched: matched, candidates: candidates, unknown: unknown } };
  }

  /*
   * What the eligible catalog holds, for the chooser: how many titles each mood has (a title can
   * count for several) and the real genre tags with their counts (most first, then by tag).
   * { eligible, moods: {key: n}, genres: [{tag, count}] }.
   */
  function survey(items, lib, opts) {
    opts = opts || {};
    var moods = {}, gc = {}, gorder = [], limit = opts.genreLimit > 0 ? opts.genreLimit : 12;
    MOODS.forEach(function (m) { moods[m] = 0; });
    var counts = each(snapshotFor(items, lib, opts), lib, function (it, st, info) {
      if (!info) return;
      for (var m = 0; m < MOODS.length; m++) if (info.moods[MOODS[m]]) moods[MOODS[m]]++;
      var seenHere = {}, lt = listed(info.tags, opts.lang);
      for (var i = 0; i < lt.length; i++) {
        var tg = lt[i];
        if (!tg.k || seenHere[tg.k]) continue;
        seenHere[tg.k] = 1;
        if (!gc[tg.k]) { gc[tg.k] = { tag: tg.v, count: 0, k: tg.k }; gorder.push(tg.k); }
        gc[tg.k].count++;
      }
    });
    var genres = gorder.map(function (k) { return gc[k]; });
    genres.sort(function (a, b) { return b.count - a.count || cmpStr(a.k, b.k); });
    return { eligible: counts.eligible, moods: moods,
      genres: genres.slice(0, limit).map(function (g) { return { tag: g.tag, count: g.count }; }) };
  }

  /* ---------------- the words (display rows; no DOM) ---------------- */

  function minutesText(sec, I) { return I.plural('ticket.minutes', Math.max(1, Math.ceil(sec / 60))); }

  /*
   * describe(entry, o) -> { title, lines: [text...], alt: short text for an alternatives row }.
   * o: { i18n, now, clock24, lang, minutes, mood, genre, titleOf(item) }. Every number comes from
   * the entry's facts; nothing is added for a fact that is missing.
   */
  function describe(e, o) {
    var I = o.i18n, lines = [], it = e.item;
    var meta = FEAT.metaParts(it, TT.qualityLabel, o.lang);
    if (meta.length) lines.push(meta.join('  \u00B7  '));
    if (e.resume) {
      lines.push(I.t('decision.continue') + '  \u00B7  ' + (e.known ? I.plural('common.minLeft', Math.max(1, Math.ceil(e.remainingSec / 60))) : I.t('mn.leftUnknown')));
    } else lines.push(I.t('mn.fresh'));
    if (e.tags.length && (o.mood || o.genre)) lines.push(I.t('mn.tag', { g: e.tags.join(', ') }));
    if (e.known) {
      var fin = TKT.finishAt(+o.now, e.remainingSec, o.clock24, I);
      // The card is built once and does not tick: it names the moment it was built for ("if you start at").
      var ends = I.t('mn.ends', { s: TKT.clockText(+o.now, o.clock24, I), t: fin.text }) + (fin.note ? '  \u00B7  ' + fin.note : '');
      lines.push(e.resume ? ends : I.t('mn.length', { v: minutesText(e.durationSec, I) }) + '  \u00B7  ' + ends);
    } else lines.push(I.t('mn.lenUnknown'));
    if (o.minutes) lines.push(e.known ? I.t('mn.fits') : I.t('mn.fitsUnknown'));
    var title = o.titleOf ? o.titleOf(it) : it.title;
    var alt = title + '  \u00B7  ' + (e.known ? (e.resume ? I.plural('common.minLeft', Math.max(1, Math.ceil(e.remainingSec / 60))) : minutesText(e.durationSec, I)) : I.t('mn.altUnknown'));
    return { title: title, lines: lines, alt: alt };
  }

  // The honest empty state: one sentence saying which constraint left nothing.
  function emptyText(r, o) {
    var I = o.i18n;
    if (r.empty === 'catalog') return I.t('mn.empty.catalog');
    if (r.empty === 'none') return I.t('mn.empty.none');
    if (r.empty === 'mood') return I.t('mn.empty.mood', { m: I.t('mn.mood.' + o.mood) });
    if (r.empty === 'genre') return I.t('mn.empty.genre', { g: o.genre });
    if (r.empty === 'time') {
      var t = I.t('mn.time.' + o.minutes);
      return r.shortestSec ? I.t('mn.empty.timeShort', { t: t, s: minutesText(r.shortestSec, I) }) : I.t('mn.empty.time', { t: t });
    }
    return '';
  }

  var api = { scan: scan, fresh: fresh, propose: propose, survey: survey, describe: describe, emptyText: emptyText, compare: compare, standing: standing,
    shownTags: shownTags, TIMES: TIMES, MOODS: MOODS, WORDS: WORDS, MIN_SEC: MIN_SEC, MAX_SEC: MAX_SEC, LIMIT_DEFAULT: LIMIT_DEFAULT };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.movienight = api; }
})(this);
