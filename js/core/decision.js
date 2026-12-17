/*
 * One-decision hero (creative council idea 2, 2026-12-16): instead of a spotlight that
 * cycles five titles, Home proposes ONE title with a written reason, a big Play and two
 * alternatives ("Or this?"). Pure functions (no DOM), tested in Node.
 *
 * decide(candidates, opts) -> null | { main, alternatives }
 * Each candidate is { item, signal, ...facts } assembled by the caller from data the app
 * already holds; nothing here invents a fact. A candidate whose facts do not support its
 * claim is dropped, never repaired: a programme that starts in two hours is not "soon",
 * an episode added last month is not "new", a title with no progress is not "continue".
 * 'spotlight' candidates (the old featured picks) may fill the alternatives but can
 * never be the decision: without an honest signal the caller keeps the old spotlight.
 *
 * Declared priority (the reason is always shown, so the order must be explainable):
 *   0 reminder        a programme the viewer asked to be reminded about, within the hour
 *   1 favSoon         a programme on a favorite channel starting within 30 minutes
 *   2 almostDone      started, 30 minutes or less left (finish it tonight)
 *   3 nextEpisode     the previous episode was finished and the next one is ready
 *   4 newEpisode      a followed series whose next unwatched episode arrived within 14 days
 *   5 continue        started, most recent first
 *   6 updatedFollowed a followed series the provider updated within 14 days (episodes
 *                     not loaded, so no new-episode claim is made)
 *   7 favLater        a favorite-channel programme 31-60 minutes away: alternative only
 *                     in practice, because anything above outranks waiting for it
 *   8 spotlight       filler for the alternatives, never the main decision
 * Inside a tier: soonest start, fewest minutes left, newest arrival, most recent
 * activity, in that order of relevance per signal. One entry per title (and per series
 * and per version group): the strongest claim about a title is the one shown.
 */
(function (root) {
  'use strict';

  var REMINDER_WINDOW_MS = 60 * 60000;
  var FAV_SOON_MS = 30 * 60000;
  var FAV_LATER_MS = 60 * 60000;
  var ALMOST_DONE_SEC = 30 * 60;
  var NEW_EPISODE_MS = 14 * 86400000;
  var KINDS = { movie: 1, series: 1, episode: 1, live: 1 };

  // Validate one candidate and grade it, or return null when its facts do not hold.
  // The graded entry keeps the caller's candidate (for programme/episode details) and
  // adds the numbers the reason text needs, computed once here so the UI never re-derives.
  function grade(c, now) {
    if (!c || !c.item || !KINDS[c.item.kind] || c.item.unavailable) return null;
    var it = c.item, e = { item: it, signal: c.signal, candidate: c, tier: 99, rank: 0, minutes: 0 };
    if (c.signal === 'reminder' || c.signal === 'favSoon') {
      if (it.kind !== 'live' || !(c.start > 0)) return null;
      var inMs = c.start - now;
      // Already running counts only while it is still on (a reminder that just fired);
      // a programme that ended is not a decision.
      if (inMs <= 0 && !(c.stop > now)) return null;
      if (c.signal === 'reminder') {
        if (inMs > REMINDER_WINDOW_MS) return null;
        e.tier = 0;
      } else if (inMs <= FAV_SOON_MS) e.tier = 1;
      else if (inMs <= FAV_LATER_MS) { e.tier = 7; e.signal = 'favLater'; }
      else return null;
      e.minutes = Math.max(0, Math.ceil(inMs / 60000));
      e.rank = c.start;
      return e;
    }
    if (it.kind === 'live') return null; // every other signal is about a title
    if (c.signal === 'almostDone' || c.signal === 'continue') {
      if (!(c.posSec > 0)) return null; // never started: not "continue"
      var left = c.remainingSec > 0 ? c.remainingSec : 0;
      if (c.signal === 'almostDone') {
        if (!left || left > ALMOST_DONE_SEC) return null;
        e.tier = 2; e.rank = left; // fewest minutes first, then most recent below
      } else {
        // A nearly-finished title passed as plain continue is still nearly finished.
        if (left && left <= ALMOST_DONE_SEC) { e.signal = 'almostDone'; e.tier = 2; e.rank = left; }
        else { e.tier = 5; e.rank = -(c.ts || 0); }
      }
      e.minutes = left ? Math.max(1, Math.ceil(left / 60)) : 0;
      e.ts = c.ts || 0;
      return e;
    }
    if (c.signal === 'nextEpisode') {
      if (it.kind !== 'episode' && it.kind !== 'series') return null;
      e.tier = 3; e.rank = -(c.ts || 0); e.ts = c.ts || 0;
      return e;
    }
    if (c.signal === 'newEpisode' || c.signal === 'updatedFollowed') {
      if (it.kind !== 'series' || !(c.addedMs > 0)) return null;
      var age = now - c.addedMs;
      if (age < 0 || age > NEW_EPISODE_MS) return null; // future or stale: no claim
      e.tier = c.signal === 'newEpisode' ? 4 : 6;
      e.rank = -c.addedMs;
      e.ageDays = Math.floor(age / 86400000);
      return e;
    }
    if (c.signal === 'spotlight') { e.tier = 8; e.rank = c.rank || 0; return e; }
    return null;
  }

  function keysOf(it) {
    var keys = [it.id];
    if (it._g) keys.push('g:' + it._g);
    if (it.kind === 'episode' && it.seriesId) keys.push(it.seriesId);
    return keys;
  }

  // opts: { now, alternatives } (default 2). Returns null when no honest signal exists,
  // so the caller falls back to the current spotlight unchanged.
  function decide(candidates, opts) {
    opts = opts || {};
    var now = opts.now || Date.now();
    var graded = [];
    for (var i = 0; i < (candidates || []).length; i++) {
      var e = grade(candidates[i], now);
      if (e) { e.seq = i; graded.push(e); }
    }
    graded.sort(function (a, b) {
      return a.tier - b.tier || a.rank - b.rank || (b.ts || 0) - (a.ts || 0) || a.seq - b.seq;
    });
    var seen = {}, picked = [];
    for (i = 0; i < graded.length && picked.length < 1 + (opts.alternatives == null ? 2 : opts.alternatives); i++) {
      var keys = keysOf(graded[i].item), dup = false;
      for (var k = 0; k < keys.length; k++) if (seen[keys[k]]) dup = true;
      if (dup) continue;
      for (k = 0; k < keys.length; k++) seen[keys[k]] = 1;
      picked.push(graded[i]);
    }
    if (!picked.length || picked[0].tier >= 8) return null; // no signal: spotlight stays
    return { main: picked[0], alternatives: picked.slice(1) };
  }

  var api = { decide: decide, grade: grade,
    REMINDER_WINDOW_MS: REMINDER_WINDOW_MS, FAV_SOON_MS: FAV_SOON_MS, FAV_LATER_MS: FAV_LATER_MS,
    ALMOST_DONE_SEC: ALMOST_DONE_SEC, NEW_EPISODE_MS: NEW_EPISODE_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.decision = api; }
})(this);
