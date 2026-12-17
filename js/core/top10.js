/*
 * "Top 10, honestly" (creative-motion council idea 7): a Home row of huge rank numerals and
 * posters, only when the ratings behind it are real. Pure functions (no DOM, no network),
 * tested in Node; js/app.js owns the TMDB lookups and the cache.
 *
 * The honesty rules, in order:
 *  - Candidates come from the provider's own rating, cleaned: a finite number in (0, 10]
 *    (a 0, a missing value, an 85 on some other scale or junk text is not a rating and is
 *    never rescaled or invented), a known year and a poster. Movies and series only;
 *    adult-flagged, unavailable and whatever opts.ok refuses (hidden categories, a Kids
 *    profile, blocked series) never enter. One entry per version group (the best-rated
 *    copy stands for the work; its detail page lists the other versions) and one per
 *    provider TMDB id.
 *  - At most POOL (30) candidates are ever enriched from TMDB, with the user's own key:
 *    never the whole catalog, so the quota and the privacy cost stay bounded.
 *  - The row ranks by ONE source, never a mix: when at least SIZE (10) candidates verify
 *    on TMDB (vote_count >= MIN_VOTES, a real vote_average), the row is those ten by the
 *    TMDB rating and is labelled TMDB. Otherwise it is the provider's own top ten, as
 *    sent, and is labelled as the provider's rating. Comparing a TMDB 8.4 against a
 *    provider 8.4 in one list would pretend the two numbers mean the same thing.
 *  - Weak coverage hides the row: fewer than ten eligible titles (an M3U list, a provider
 *    without ratings) means no row at all, never a short "Top 10" padded with unrated
 *    titles or invented stars.
 */
(function (root) {
  'use strict';
  var SIZE = 10, POOL = 30, MIN_VOTES = 5;

  // A rating we may print: finite, above zero, on the 0-10 scale both sources use.
  // Rounded to one decimal, which is also the sort key: what is shown is what ranked it.
  function cleanRating(v) {
    var n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? +v : NaN);
    if (!isFinite(n) || n <= 0 || n > 10) return 0;
    return Math.round(n * 10) / 10;
  }
  function yearOf(it) {
    var y = Math.floor(+(it && (it._y || it.year)) || 0);
    return y >= 1888 && y <= 2100 ? y : 0;
  }
  function eligible(it, ok) {
    return !!it && (it.kind === 'movie' || it.kind === 'series') && !it.unavailable && !it.adult &&
      cleanRating(it.rating) > 0 && yearOf(it) > 0 &&
      typeof it.logo === 'string' && it.logo.trim() !== '' && (!ok || ok(it));
  }
  // Deterministic order: rating, then the newer work, then title and id (never input order,
  // so the row does not reshuffle between two catalog loads of the same titles).
  function byRank(a, b) {
    return b.rating - a.rating || b.year - a.year ||
      (String(a.item.title || '') < String(b.item.title || '') ? -1 : String(a.item.title || '') > String(b.item.title || '') ? 1 : 0) ||
      (String(a.item.id) < String(b.item.id) ? -1 : String(a.item.id) > String(b.item.id) ? 1 : 0);
  }
  // The better copy of one work: higher rating, then higher parsed quality, then newer.
  function better(a, b) {
    return a.rating !== b.rating ? a.rating > b.rating
      : (a.item._q || 0) !== (b.item._q || 0) ? (a.item._q || 0) > (b.item._q || 0)
      : (a.item.added || 0) > (b.item.added || 0);
  }

  /*
   * candidates(items, opts {ok, pool}): the cleaned, deduplicated pool to enrich and rank,
   * best first, at most opts.pool (default POOL). Entries: {item, rating, year} where
   * rating is the provider's, cleaned. Scanning is one pass; only the eligible subset sorts.
   */
  function candidates(items, opts) {
    opts = opts || {};
    var pool = opts.pool > 0 ? Math.floor(opts.pool) : POOL;
    var byGroup = {}, list = [];
    (items || []).forEach(function (it) {
      if (!eligible(it, opts.ok)) return;
      var e = { item: it, rating: cleanRating(it.rating), year: yearOf(it) };
      var key = it._g ? 'g:' + it._g : 'id:' + it.id;
      var held = byGroup[key];
      if (!held) { byGroup[key] = e; list.push(e); }
      else if (better(e, held)) { list[list.indexOf(held)] = e; byGroup[key] = e; }
    });
    list.sort(byRank);
    // The same work under two groups (two sources, no shared version group) still shows once.
    var seenTmdb = {}, out = [];
    for (var i = 0; i < list.length && out.length < pool; i++) {
      var tid = list[i].item.tmdb || list[i].item.tmdbId;
      var tk = tid ? list[i].item.kind + '|tmdb|' + tid : '';
      if (tk && seenTmdb[tk]) continue;
      if (tk) seenTmdb[tk] = 1;
      out.push(list[i]);
    }
    return out;
  }

  // The provider's own top ten, as sent. Fewer than ten candidates: no row ([]).
  function providerTop(pool) {
    if (!pool || pool.length < SIZE) return [];
    return pool.slice(0, SIZE).map(function (e) {
      return { item: e.item, rating: e.rating, year: e.year, source: 'provider' };
    });
  }

  /*
   * verifiedTop(pool, found): found maps item id -> {rating, voteCount} from TMDB.
   * Only a vote_count of MIN_VOTES or more verifies (js/core/tmdb.js already zeroes the
   * rating below that; the count is checked again here so a stale or foreign answer can
   * never sneak a thin rating in). Ten verified or the answer is [] and the caller keeps
   * the provider row: sources are never mixed in one ranking.
   */
  function verifiedTop(pool, found) {
    var out = [];
    (pool || []).forEach(function (e) {
      var f = found && found[e.item.id];
      if (!f || !(+f.voteCount >= MIN_VOTES)) return;
      var r = cleanRating(f.rating);
      if (!r) return;
      out.push({ item: e.item, rating: r, year: e.year, source: 'tmdb',
        providerRating: e.rating, voteCount: Math.floor(+f.voteCount) });
    });
    if (out.length < SIZE) return [];
    out.sort(function (a, b) { return b.rating - a.rating || b.voteCount - a.voteCount || byRank(a, b); });
    return out.slice(0, SIZE);
  }

  var api = { candidates: candidates, providerTop: providerTop, verifiedTop: verifiedTop,
    cleanRating: cleanRating, yearOf: yearOf, eligible: eligible,
    SIZE: SIZE, POOL: POOL, MIN_VOTES: MIN_VOTES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.top10 = api; }
})(this);
