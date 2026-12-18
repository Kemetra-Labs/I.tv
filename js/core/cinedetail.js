/*
 * Cinematic detail page (lane F5). Pure and ES5: no DOM, no network, no clock.
 *
 * What it decides for the detail page and the Home hero:
 *  - badges(item, opts): the one clean row of facts -- quality, rating, year, length, genre,
 *    codec, language tags, provider category -- only what the item really carries. A fact the
 *    provider and TMDB both left out gets no badge; nothing is guessed, rounded into existence
 *    or borrowed from another title. Order is fixed, most identifying first, so a row that runs
 *    out of width clips the least useful badge, never the quality or the rating.
 *  - castRow(item, max): the people row, cast in billing order first and directors / creators
 *    after them (the Cast & crew menu keeps its own directors-first order, js/core/people.js).
 *    Each entry keeps its real photo and character / job when TMDB sent them, and the initial
 *    the circle falls back to when there is no photo.
 *  - logoFor(item, state) / photosFor(state): the display gates. The title's own TMDB logo
 *    replaces the text title except in High contrast, where a dark logo could vanish on black
 *    and the guaranteed-readable text title stays. Cast photos are the one heavier part (up to
 *    ten pictures), so they are modern-tier only; the compatibility tier keeps the same row
 *    with initial circles and downloads nothing extra. Reduce motion needs no gate: nothing
 *    here animates. Cinema mode dims badges and cast like the meta and credits it replaces,
 *    and keeps the logo at full strength, as it keeps the title.
 *  - Ken Burns (a slow backdrop drift) is deliberately NOT here: gate F3 requires device
 *    measurements from the owner's TV first (docs/EVOLUTION.md, TEST-MATRIX VC-4 / F3-1).
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var PEOPLE = isNode ? require('./people.js') : root.ITV.people;

  var CAST_MAX = 10;      // circles across the film page's row
  var CAST_MAX_SERIES = 8; // the series head is narrower (and may share the row with the ticket)
  var GENRE_MAX = 2;      // genre badges; the rest of a long genre list is not a badge row's job
  var BADGES_MAX = 9;

  /*
   * badges(item, opts) -> [{key, text}]
   * opts: {qualityLabel(q) -> '4K'|'', minutes(n) -> localized '148 min', genre: the genre text to
   * show (already localized by the caller, js/core/tmdb.js genreFor), langs: [localized language
   * tags]}. Every value is read off the item; an absent or unusable one is skipped.
   */
  function badges(item, opts) {
    var out = [];
    if (!item) return out;
    opts = opts || {};
    function add(key, text) {
      text = text == null ? '' : String(text).trim();
      if (text && out.length < BADGES_MAX) out.push({ key: key, text: text });
    }
    if (item._q && opts.qualityLabel) add('quality', opts.qualityLabel(item._q));
    var r = +item.rating;
    if (r > 0 && r <= 10) add('rating', '\u2605 ' + (Math.round(r * 10) / 10));
    var y = item.year || item._y;
    if (y && +y >= 1888 && +y <= 2100) add('year', String(Math.floor(+y)));
    // A length only where the item really carries one: the provider's duration, or a film's
    // TMDB runtime filling it (js/core/tmdb.js never fills a series' episode length into it).
    if (item.duration > 0 && opts.minutes) {
      add('duration', opts.minutes(Math.max(1, Math.round(item.duration / 60))));
    }
    var genre = String(opts.genre || '').split(/\s*[,/|]\s*/), gi;
    for (gi = 0; gi < genre.length && gi < GENRE_MAX; gi++) add('genre', genre[gi]);
    if (item._codec) add('codec', item._codec);
    var langs = opts.langs || [], li;
    for (li = 0; li < langs.length && li < 2; li++) add('lang', langs[li]);
    // The provider's category, only when it is not already the genre shown.
    if (item.group && item.group !== opts.genre) add('group', item.group);
    return out;
  }

  // The initial a photo-less circle shows: the first letter or digit of the name, as written.
  function initial(name) {
    var m = /[0-9A-Za-z\u00C0-\u024F\u0600-\u06FF]/.exec(String(name || ''));
    return m ? m[0].toUpperCase() : '?';
  }

  /*
   * castRow(item, max) -> [{name, id, role: 'cast'|'dir', character, job, photo, initial}]
   * Built from people.of (TMDB credits first, then the provider's own names, no name twice),
   * reordered cast-first for the row. character / job / photo are '' when nothing real backs them.
   */
  function castRow(item, max) {
    var people = PEOPLE ? PEOPLE.of(item) : [], cast = [], dir = [], i;
    for (i = 0; i < people.length; i++) (people[i].role === 'dir' ? dir : cast).push(people[i]);
    var all = cast.concat(dir), out = [];
    max = max > 0 ? max : CAST_MAX;
    for (i = 0; i < all.length && out.length < max; i++) {
      var p = all[i];
      out.push({ name: p.name, id: p.id || 0, role: p.role, character: p.character || '',
        job: p.job || '', photo: p.photo || '', initial: initial(p.name) });
    }
    return out;
  }

  // The logo URL to show, or '' for the text title: only a TMDB image the enrichment really
  // stored, and never in High contrast (see the header). state: {highContrast}.
  function logoFor(item, state) {
    var url = item && item.tmdbLogo;
    if (!url || (state && state.highContrast)) return '';
    return /^https:\/\/image\.tmdb\.org\/t\/p\/w500\/[\w\-.]+\.(png|jpe?g|webp)$/i.test(url) ? url : '';
  }

  // Cast photos download only on the modern tier; compat keeps initial circles.
  function photosFor(state) { return !!(state && state.tier === 'modern'); }

  var api = { badges: badges, castRow: castRow, initial: initial, logoFor: logoFor, photosFor: photosFor,
    CAST_MAX: CAST_MAX, CAST_MAX_SERIES: CAST_MAX_SERIES, GENRE_MAX: GENRE_MAX, BADGES_MAX: BADGES_MAX };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.cinedetail = api; }
})(this);
