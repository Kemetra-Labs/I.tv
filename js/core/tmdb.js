/*
 * Optional TMDB metadata (round 5). Off by default; the user brings their own TMDB key.
 *  - Sends only a cleaned title, a year and the kind (movie / tv) to api.themoviedb.org: never an IPTV
 *    URL, host, username, password or token. The TMDB key goes in the api_key parameter (v3 key) or an
 *    Authorization header (v4 read access token), and nowhere else (no logs, ids, exports).
 *  - Arabic synopses: with an Arabic UI the client already asks TMDB in Arabic (language=ar); a plot
 *    that really is Arabic is kept apart (item.plotAr / ep.plotAr) and shown instead of the provider's
 *    English one. No Arabic overview from TMDB means the provider's plot stays, exactly as sent: no
 *    machine translation is invented here. Episode plots come one season at a time (tv/{id}/season/{n}).
 *  - Arabic title and genre ride the same language=ar answer (the localized title/name and genre
 *    names are already in it): kept apart (item.titleAr / item.genreAr) and shown under / instead of
 *    the provider's in an Arabic UI only. No extra request; TMDB off or keyless changes nothing, and
 *    answers cached before this carry no title, so they simply show no secondary line until refreshed.
 *  - Answers only on a clear match: the same normalized title (or original title) and the same year
 *    when a year is known; without a year, only when exactly one result has that title. No guessing.
 *  - Results are cached (cache.get/set: the app's IndexedDB Cache) for POS_TTL, misses for NEG_TTL.
 *  - At most one request every MIN_GAP ms (4 per second); a bounded queue; callers only ask for titles
 *    being opened, or the one title the focus has rested on (js/core/focusmeta.js), never the whole catalog.
 *  - 401 stops every request until the key changes; 429 pauses (Retry-After, else 60 s); a network
 *    failure answers 'network' and caches nothing. state(): 'ok' | 'auth' | 'rate' | 'offline'.
 *  - Cast and crew (lane E1): the same details answer carries the credits, so the top cast and the
 *    directors (the creators of a series) are kept with their TMDB person ids (data.people, no extra
 *    request). person(id) asks for one person's filmography (one request, cached, rate limited, only
 *    for a person the viewer opened) and keeps a bounded list of {kind, id, title, year, role}. The
 *    app shows only what the viewer's own catalog holds; the rest is a count, never a card.
 *  - Collections (lane E1b): belongs_to_collection rides the same details answer (bounded id and
 *    name). collection(id) asks for one collection's films (one request, cached, rate limited, only
 *    for a film the viewer opened) so the ones the viewer's catalog holds can be listed in order.
 *  - Cinematic detail (lane F5): the same details request also appends images (the title's own
 *    logo, Arabic first, then English, then language-less; include_image_language asks for exactly
 *    those three) and the credits now keep each person's profile picture and character / job, and a
 *    film's runtime. Still one details request, the same cache, queue and rate limit; no key, TMDB
 *    off or a title without a logo simply keeps the text title.
 * XHR only (fetch is missing on the oldest TV engines). Node tests inject a fake XHR.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;

  var API = 'https://api.themoviedb.org/3/', IMG = 'https://image.tmdb.org/t/p/';
  var POS_TTL = 30 * 86400000, NEG_TTL = 7 * 86400000, MIN_GAP = 250, QUEUE_MAX = 12, RATE_PAUSE = 60000, TIMEOUT = 15000;
  var KEY_RE = /^[A-Za-z0-9._\-]{16,400}$/;

  // 'v3' (32 hex characters), 'v4' (a long read access token, a JWT with dots), or '' when not valid.
  function keyType(key) {
    key = String(key || '').trim();
    if (!KEY_RE.test(key)) return '';
    return /^[0-9a-f]{32}$/i.test(key) ? 'v3' : key.indexOf('.') > 0 && key.length > 80 ? 'v4' : '';
  }

  function Client(opts) {
    opts = opts || {};
    this.key = String(opts.key || '').trim();
    this.type = keyType(this.key);
    this.cache = opts.cache;
    this.lang = opts.lang || 'en-US';
    this.xhr = opts.xhr || function () { return new XMLHttpRequest(); };
    this.now = opts.now || function () { return Date.now(); };
    this.later = opts.setTimeout || function (fn, ms) { return setTimeout(fn, ms); };
    this.queue = [];
    this.lastAt = -Infinity;
    this.timer = null;
    this.st = this.type ? 'ok' : 'auth';
    this.pausedUntil = 0;
    this.stats = { requests: 0, hits: 0, misses: 0, errors: 0 };
  }

  Client.prototype.state = function () {
    if (this.st === 'rate' && this.now() >= this.pausedUntil) this.st = 'ok';
    return this.st;
  };

  // Cache key: kind, normalized title, year, language. The hash keeps keys short; titles are not secret.
  function cacheKey(q, lang) { return 'tmdb.' + q.kind + '.' + U.hash(U.normalize(q.title) + '|' + (q.year || 0) + '|' + lang); }

  /*
   * lookup({kind: 'movie'|'series', title, year}, cb(err, data|null), opts)
   * data: {id, title, poster, backdrop, logo, plot, year, genre, rating, voteCount, runtime, cast,
   *        director, people, collection: {id, name}|null, similar: [ids]}
   * logo is the title's own TMDB logo at w500 ('' when TMDB has none we may show); runtime is a
   * film's length in minutes (0 when TMDB does not say; a series' episode length is never claimed).
   * rating is 0 unless vote_count >= 5 (a thin average is not printed); voteCount rides along so
   * callers that rank by it (the honest Top 10, js/core/top10.js) can check the count themselves.
   * err.code: 'auth' | 'rate' | 'network' | 'http' | 'dropped' | 'bad' | 'skipped'
   * opts.cacheOnly: answer from the cache only, never send a request and never write the cache (a private
   * session); a title not in the cache answers 'skipped'.
   */
  Client.prototype.lookup = function (q, cb, opts) {
    var cacheOnly = !!(opts && opts.cacheOnly);
    var self = this;
    q = { kind: q && q.kind === 'series' ? 'series' : 'movie', title: String((q && q.title) || '').trim(), year: (q && +q.year) || 0 };
    if (!q.title || !U.normalize(q.title)) return cb(err('bad'));
    var key = cacheKey(q, this.lang);
    var fresh = function (e) { return e && typeof e.ts === 'number' && self.now() - e.ts < (e.miss ? NEG_TTL : POS_TTL); };
    var get = this.cache ? function (k, f) { self.cache.get(k, f); } : function (k, f) { f(null, null); };
    get(key, function (e, entry) {
      // An answer saved before the credits were kept has no `people`, and one saved before the
      // cinematic detail lane has no `logo` key at all (a title TMDB has no logo for saves logo: '',
      // so it is not asked again): either is asked again once (a private session, a refused key or a
      // rate pause keeps serving the saved answer as it was).
      var old = fresh(entry) && !entry.miss && entry.data && (!entry.data.people || !('logo' in entry.data));
      if (fresh(entry) && !(old && !cacheOnly && self.state() === 'ok')) { self.stats.hits++; return cb(null, entry.miss ? null : entry.data); }
      if (cacheOnly) return cb(err('skipped'));
      var s = self.state();
      if (s === 'auth' || s === 'rate') return cb(err(s));
      self.search(q, function (e2, match) {
        if (e2) return old ? cb(null, entry.data) : cb(e2); // the saved answer still serves when a refresh for credits fails
        if (!match) { self.stats.misses++; self.put(key, { ts: self.now(), miss: true }); return cb(null, null); }
        self.details(q, match, function (e3, data) {
          if (e3) return old ? cb(null, entry.data) : cb(e3);
          self.put(key, { ts: self.now(), data: data });
          cb(null, data);
        });
      });
    });
  };
  Client.prototype.put = function (key, val) { if (this.cache) this.cache.set(key, val, function () {}); };

  // Arabic script present (not just a title or a name inside English text: a real share of letters).
  function hasArabic(s) {
    s = String(s || '');
    var ar = (s.match(/[\u0600-\u06FF]/g) || []).length;
    return ar >= 8 && ar * 2 >= (s.match(/[A-Za-z]/g) || []).length;
  }
  // The plot to show: the Arabic TMDB one in an Arabic UI, else the provider's own.
  function plotFor(item, lang) {
    if (!item) return '';
    return lang === 'ar' && item.plotAr ? item.plotAr : (item.plot || '');
  }
  // A short label (title, genre) that really is Arabic: a few Arabic letters are enough here,
  // unlike a plot, and a localized title may keep a Latin franchise name beside the Arabic part.
  function arabicLabel(s) { return ((String(s || '').match(/[\u0600-\u06FF]/g) || []).length) >= 3; }
  // The quiet Arabic line under the provider's title: Arabic UI only, and only when it differs
  // from the title already shown (the provider may itself list the Arabic name).
  function secondaryTitle(item, lang, shown) {
    if (!item || lang !== 'ar' || !item.titleAr) return '';
    return U.normalize(item.titleAr) === U.normalize(shown || item.title || '') ? '' : item.titleAr;
  }
  // The genre to show: TMDB's Arabic names in an Arabic UI when it gave them, else the provider's.
  function genreFor(item, lang) {
    if (!item) return '';
    return lang === 'ar' && item.genreAr ? item.genreAr : (item.genre || '');
  }

  /*
   * season(id, season, cb(err, data|null), opts): episode plots of one season in the client's language,
   * data = {plots: {episodeNumber: plot}}. One request per season, cached like lookup (the language is
   * in the key, so Arabic and English answers never mix). An answer with no Arabic plot at all in an
   * Arabic UI is kept only for NEG_TTL: a translation may appear later.
   */
  Client.prototype.season = function (id, season, cb, opts) {
    var cacheOnly = !!(opts && opts.cacheOnly);
    var self = this;
    id = String(id || ''); season = Math.floor(+season);
    if (!/^\d{1,9}$/.test(id) || id === '0' || !(season >= 0 && season <= 999)) return cb(err('bad'));
    var key = 'tmdb.s.' + U.hash(id + '|' + season + '|' + this.lang);
    var fresh = function (e) { return e && typeof e.ts === 'number' && self.now() - e.ts < (e.miss ? NEG_TTL : POS_TTL); };
    var get = this.cache ? function (k, f) { self.cache.get(k, f); } : function (k, f) { f(null, null); };
    get(key, function (e, entry) {
      if (fresh(entry)) { self.stats.hits++; return cb(null, entry.data || null); }
      if (cacheOnly) return cb(err('skipped'));
      var s = self.state();
      if (s === 'auth' || s === 'rate') return cb(err(s));
      self.request('tv/' + id + '/season/' + season + '?language=' + encodeURIComponent(self.lang), function (e2, json) {
        if (e2) return cb(e2);
        var plots = {}, anyAr = false, list = (json && Object.prototype.toString.call(json.episodes) === '[object Array]') ? json.episodes : [];
        for (var i = 0; i < list.length; i++) {
          var ep = list[i];
          if (!ep || typeof ep.episode_number !== 'number') continue;
          var p = typeof ep.overview === 'string' ? ep.overview.trim() : '';
          if (p) { plots[ep.episode_number] = p; if (hasArabic(p)) anyAr = true; }
        }
        var data = list.length || json ? { plots: plots } : null;
        self.put(key, { ts: self.now(), data: data, miss: !data || (self.lang === 'ar' && !anyAr) });
        if (!data) self.stats.misses++;
        cb(null, data);
      });
    });
  };

  // Attach Arabic episode plots (ep.plotAr); provider plots are never overwritten. Returns how many changed.
  function applySeason(episodes, plots) {
    var n = 0;
    if (!episodes || !plots) return 0;
    for (var i = 0; i < episodes.length; i++) {
      var ep = episodes[i], p = ep && plots[ep.episode];
      if (p && hasArabic(p) && ep.plotAr !== p) { ep.plotAr = p; n++; }
    }
    return n;
  }

  function err(code, status) { var e = new Error('tmdb ' + code); e.code = code; e.status = status || 0; return e; }
  function yearOf(s) { var m = /^(\d{4})/.exec(String(s || '')); return m ? +m[1] : 0; }

  // Search, then pick a result only on a clear match.
  Client.prototype.search = function (q, cb) {
    var tv = q.kind === 'series';
    var path = (tv ? 'search/tv' : 'search/movie') + '?query=' + encodeURIComponent(q.title) + '&include_adult=false&language=' + encodeURIComponent(this.lang) +
      (q.year ? (tv ? '&first_air_date_year=' : '&year=') + q.year : '');
    this.request(path, function (e, json) {
      if (e) return cb(e);
      var list = (json && Object.prototype.toString.call(json.results) === '[object Array]') ? json.results : [];
      var want = U.normalize(q.title), hits = [];
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        if (!r || typeof r.id !== 'number') continue;
        var names = [r.title, r.original_title, r.name, r.original_name];
        var same = false;
        for (var n = 0; n < names.length; n++) if (names[n] && U.normalize(names[n]) === want) same = true;
        if (!same) continue;
        var y = yearOf(tv ? r.first_air_date : r.release_date);
        if (q.year && y !== q.year) continue;
        hits.push(r);
      }
      cb(null, hits.length === 1 || (q.year && hits.length) ? hits[0] : null);
    });
  };

  // Top cast and directors with TMDB person ids, from the credits already in the details answer.
  // Bounded (8 cast, 3 directors), names cut at 80 characters, ids must be plain positive integers.
  // Cinematic detail (lane F5): each person also keeps what the same answer really carries -- the
  // profile picture (w185, only a plain TMDB path), a cast member's character and a director's /
  // creator's job -- each only when present, so an answer without them keeps the old shape.
  function imgPath(p, size) {
    p = typeof p === 'string' ? p.trim() : '';
    return /^\/[\w\-.]+$/.test(p) ? IMG + size + p : '';
  }
  function personRef(c, str, extra) {
    var name = c && str(c.name).slice(0, 80);
    if (!name || typeof c.id !== 'number' || c.id <= 0 || c.id % 1 !== 0 || c.id >= 1e9) return null;
    var r = { id: c.id, name: name }, photo = imgPath(c.profile_path, 'w185');
    if (photo) r.photo = photo;
    if (extra) for (var k in extra) if (extra[k]) r[k] = extra[k];
    return r;
  }
  function peopleOf(d, tv) {
    var str = function (v) { return typeof v === 'string' ? v.trim() : ''; };
    var cast = [], dir = [], seen = {}, i, r;
    var list = function (v) { return Object.prototype.toString.call(v) === '[object Array]' ? v : []; };
    var cr = d.credits || {};
    var crew = list(cr.crew);
    for (i = 0; i < crew.length && dir.length < 3; i++) {
      if (crew[i] && crew[i].job === 'Director' && (r = personRef(crew[i], str, { job: 'director' })) && !seen[r.id]) { seen[r.id] = 1; dir.push(r); }
    }
    if (tv) {
      var by = list(d.created_by);
      for (i = 0; i < by.length && dir.length < 3; i++) if ((r = personRef(by[i], str, { job: 'creator' })) && !seen[r.id]) { seen[r.id] = 1; dir.push(r); }
    }
    var cl = list(cr.cast);
    for (i = 0; i < cl.length && cast.length < 8; i++) {
      if ((r = personRef(cl[i], str, { character: str(cl[i] && cl[i].character).slice(0, 60) })) && !seen[r.id]) { seen[r.id] = 1; cast.push(r); }
    }
    return { cast: cast, dir: dir };
  }

  /*
   * The title's own logo from images.logos (lane F5): Arabic first, then English, then a logo with
   * no language; a logo in any other language is never shown. Inside one language the best-voted
   * wins (vote average, then vote count, then the wider file, then the path, so the choice is
   * deterministic whatever order TMDB sent). Only a plain TMDB raster path counts: an SVG logo is
   * skipped (the oldest TV engines cannot be trusted with it, and TMDB serves it at original size
   * only), as is a file too small to read on a TV (it is fetched at w500 whatever its own size).
   * '' when nothing qualifies:
   * the text title stays, exactly as before.
   */
  var LOGO_LANGS = { ar: 0, en: 1, '': 2 };
  function pickLogo(logos) {
    var list = Object.prototype.toString.call(logos) === '[object Array]' ? logos : [], best = null, bestKey = null;
    for (var i = 0; i < list.length; i++) {
      var l = list[i];
      if (!l || typeof l.file_path !== 'string') continue;
      var lang = l['iso_639_1'] == null ? '' : String(l['iso_639_1']).toLowerCase();
      if (!(lang in LOGO_LANGS)) continue;
      if (!/^\/[\w\-.]+\.(png|jpe?g|webp)$/i.test(l.file_path.trim())) continue;
      var w = +l.width || 0, h = +l.height || 0;
      if ((w && w < 120) || (h && h < 24)) continue;
      var key = [LOGO_LANGS[lang], -(+l.vote_average || 0), -(+l.vote_count || 0), -w, l.file_path];
      if (!bestKey || keyLess(key, bestKey)) { best = l; bestKey = key; }
    }
    return best ? imgPath(best.file_path, 'w500') : '';
  }
  function keyLess(a, b) {
    for (var i = 0; i < a.length; i++) { if (a[i] < b[i]) return true; if (a[i] > b[i]) return false; }
    return false;
  }

  /*
   * person(id, cb(err, data|null), opts): one person's filmography. data = {id, name, credits: [{kind:
   * 'movie'|'series', id, title, year, role: 'director'|'cast'}]}, at most CREDITS_MAX, most popular
   * first, adult credits dropped. One request (details + combined_credits), cached like lookup.
   */
  var CREDITS_MAX = 150;
  // The common front of person() and collection(): a valid id, one cache entry per id and language,
  // a fresh entry answers, cacheOnly stops there, a refused or rate-limited key answers its state.
  // send(key, id) runs only when a request may be sent.
  Client.prototype.cachedById = function (prefix, id, cb, opts, send) {
    var cacheOnly = !!(opts && opts.cacheOnly);
    var self = this;
    id = String(id || '');
    if (!/^\d{1,9}$/.test(id) || id === '0') return cb(err('bad'));
    var key = prefix + U.hash(id + '|' + this.lang);
    var fresh = function (e) { return e && typeof e.ts === 'number' && self.now() - e.ts < (e.miss ? NEG_TTL : POS_TTL); };
    var get = this.cache ? function (k, f) { self.cache.get(k, f); } : function (k, f) { f(null, null); };
    get(key, function (e, entry) {
      if (fresh(entry)) { self.stats.hits++; return cb(null, entry.miss ? null : entry.data); }
      if (cacheOnly) return cb(err('skipped'));
      var s = self.state();
      if (s === 'auth' || s === 'rate') return cb(err(s));
      send(key, id);
    });
  };
  Client.prototype.person = function (id, cb, opts) {
    var self = this;
    this.cachedById('tmdb.p.', id, cb, opts, function (key, id) {
      self.request('person/' + id + '?append_to_response=combined_credits&language=' + encodeURIComponent(self.lang), function (e2, d) {
        if (e2) return cb(e2);
        if (!d || typeof d !== 'object') { self.stats.misses++; self.put(key, { ts: self.now(), miss: true }); return cb(null, null); }
        var data = { id: +id, name: typeof d.name === 'string' ? d.name.trim().slice(0, 80) : '', credits: creditsOf(d.combined_credits) };
        self.put(key, { ts: self.now(), data: data });
        cb(null, data);
      });
    });
  };
  function validId(v) { return typeof v === 'number' && v > 0 && v % 1 === 0 && v < 1e9; }

  /*
   * collection(id, cb(err, data|null), opts): the films of one TMDB collection (a franchise), for lane
   * E1b. data = {id, name, parts: [{id, title, orig, year, date}]}, at most PARTS_MAX, adult parts
   * dropped, in TMDB's order (the app orders by release date). One request, cached like person() and
   * asked only for the collection of a film the viewer opened; opts.cacheOnly as in lookup.
   */
  var PARTS_MAX = 40;
  Client.prototype.collection = function (id, cb, opts) {
    var self = this;
    this.cachedById('tmdb.c.', id, cb, opts, function (key, id) {
      // At most one request per collection in flight: a second asker (the collection page opened while
      // the film page's request is pending) waits for the same answer.
      var waiting = self.collWait || (self.collWait = Object.create(null));
      if (waiting[key]) { waiting[key].push(cb); return; }
      waiting[key] = [cb];
      var answer = function (e3, v) {
        var list = waiting[key] || [];
        delete waiting[key];
        for (var i = 0; i < list.length; i++) list[i](e3, v);
      };
      self.request('collection/' + id + '?language=' + encodeURIComponent(self.lang), function (e2, d) {
        if (e2) return answer(e2);
        if (!d || typeof d !== 'object') { self.stats.misses++; self.put(key, { ts: self.now(), miss: true }); return answer(null, null); }
        var data = { id: +id, name: typeof d.name === 'string' ? d.name.trim().slice(0, 120) : '', parts: partsOf(d.parts) };
        self.put(key, { ts: self.now(), data: data });
        answer(null, data);
      });
    });
  };
  function partsOf(list) {
    var out = [], seen = {};
    if (Object.prototype.toString.call(list) !== '[object Array]') return out;
    var str = function (v) { return typeof v === 'string' ? v.trim().slice(0, 120) : ''; };
    for (var i = 0; i < list.length && out.length < PARTS_MAX; i++) {
      var p = list[i];
      if (!p || p.adult === true || !validId(p.id) || seen[p.id]) continue;
      var title = str(p.title), orig = str(p.original_title), date = /^\d{4}-\d{2}-\d{2}$/.test(p.release_date || '') ? p.release_date : '';
      if (!title && !orig) continue;
      seen[p.id] = 1;
      out.push({ id: p.id, title: title || orig, orig: orig && orig !== title ? orig : '', year: yearOf(date), date: date });
    }
    return out;
  }
  function creditsOf(cc) {
    var out = [], byKey = {}, list = function (v) { return Object.prototype.toString.call(v) === '[object Array]' ? v : []; };
    cc = cc || {};
    function add(c, role) {
      if (!c || c.adult === true || typeof c.id !== 'number' || c.id <= 0) return;
      var kind = c.media_type === 'tv' ? 'series' : c.media_type === 'movie' ? 'movie' : '';
      var title = typeof (c.title || c.name) === 'string' ? (c.title || c.name).trim().slice(0, 120) : '';
      if (!kind || !title) return;
      var k = kind + '|' + c.id, cur = byKey[k];
      if (cur) { if (role === 'director') cur.role = 'director'; return; }
      byKey[k] = { kind: kind, id: c.id, title: title, year: yearOf(kind === 'series' ? c.first_air_date : c.release_date), role: role, pop: +c.popularity || 0 };
      out.push(byKey[k]);
    }
    list(cc.crew).forEach(function (c) { if (c && c.job === 'Director') add(c, 'director'); });
    list(cc.cast).forEach(function (c) { add(c, 'cast'); });
    out.sort(function (a, b) { return (b.pop - a.pop) || (b.year - a.year) || (a.id - b.id); });
    return out.slice(0, CREDITS_MAX).map(function (c) { return { kind: c.kind, id: c.id, title: c.title, year: c.year, role: c.role }; });
  }

  Client.prototype.details = function (q, match, cb) {
    var tv = q.kind === 'series';
    // One request, as before: credits and similar, plus images for the title's own logo (lane F5).
    // include_image_language names exactly the logo languages pickLogo may show, so the answer does
    // not grow with every language TMDB holds; the localized fields still follow `language`.
    var path = (tv ? 'tv/' : 'movie/') + match.id + '?append_to_response=credits,similar,images' +
      '&include_image_language=ar,en,null&language=' + encodeURIComponent(this.lang);
    this.request(path, function (e, d) {
      if (e) return cb(e);
      d = d || {};
      var str = function (v) { return typeof v === 'string' ? v.trim() : ''; };
      var img = imgPath;
      var genres = (d.genres || []).map(function (g) { return g && str(g.name); }).filter(Boolean).join(', ');
      var cast = ((d.credits && d.credits.cast) || []).slice(0, 6).map(function (c) { return c && str(c.name); }).filter(Boolean).join(', ');
      var people = peopleOf(d, tv);
      // A collection (franchise) is kept only with a plain positive integer id; its name is cut at 120 characters.
      var bc = d.belongs_to_collection, col = bc && validId(bc.id) ? { id: bc.id, name: str(bc.name).slice(0, 120) } : null;
      var similar = ((d.similar && d.similar.results) || []).slice(0, 10).map(function (r) { return r && r.id; }).filter(function (x) { return typeof x === 'number'; });
      cb(null, {
        id: match.id,
        // The localized title/name from the same answer (Arabic with language=ar); fill() keeps
        // it apart only when it really is Arabic, so an English answer changes nothing.
        title: str(d.title || d.name || match.title || match.name),
        poster: img(d.poster_path || match.poster_path, 'w342'),
        backdrop: img(d.backdrop_path || match.backdrop_path, 'w1280'),
        logo: pickLogo(d.images && d.images.logos),
        plot: str(d.overview || match.overview),
        year: yearOf(tv ? (d.first_air_date || match.first_air_date) : (d.release_date || match.release_date)),
        genre: genres,
        rating: d.vote_count >= 5 && d.vote_average > 0 ? Math.round(d.vote_average * 10) / 10 : 0,
        voteCount: typeof d.vote_count === 'number' && d.vote_count > 0 ? Math.floor(d.vote_count) : 0,
        // A film's length in minutes from the same answer; a series' episode_run_time is not the
        // series' length, so it is never claimed as one.
        runtime: !tv && typeof d.runtime === 'number' && d.runtime > 0 && d.runtime < 10000 ? Math.round(d.runtime) : 0,
        cast: cast,
        director: people.dir.map(function (p) { return p.name; }).join(', '),
        people: people,
        collection: col,
        similar: similar
      });
    });
  };

  /* ---------- rate-limited requests ---------- */
  Client.prototype.request = function (path, cb) {
    if (this.queue.length >= QUEUE_MAX) { var old = this.queue.shift(); old.cb(err('dropped')); } // the oldest title is off screen by now
    this.queue.push({ path: path, cb: cb });
    this.pump();
  };
  Client.prototype.pump = function () {
    var self = this;
    if (this.timer || !this.queue.length) return;
    var s = this.state();
    if (s === 'auth' || s === 'rate') { this.fail(s); return; }
    var wait = this.lastAt + MIN_GAP - this.now();
    if (wait > 0) { this.timer = this.later(function () { self.timer = null; self.pump(); }, wait); return; }
    var job = this.queue.shift();
    this.lastAt = this.now();
    this.send(job.path, function (e, json) {
      job.cb(e, json);
      self.pump();
    });
    if (this.queue.length) this.pump();
  };
  // Everything waiting fails with the same reason (a 401 or 429 stops the queue).
  Client.prototype.fail = function (code) {
    var q = this.queue; this.queue = [];
    for (var i = 0; i < q.length; i++) q[i].cb(err(code));
  };
  Client.prototype.send = function (path, cb) {
    var self = this, x, done = false;
    function finish(e, v) { if (done) return; done = true; cb(e, v); }
    if (!this.type) { this.st = 'auth'; return finish(err('auth')); }
    var url = API + path + (this.type === 'v3' ? '&api_key=' + encodeURIComponent(this.key) : '');
    this.stats.requests++;
    try {
      x = this.xhr();
      x.open('GET', url, true);
      if (this.type === 'v4') x.setRequestHeader('Authorization', 'Bearer ' + this.key);
      x.setRequestHeader('Accept', 'application/json');
      x.timeout = TIMEOUT;
    } catch (e) { self.stats.errors++; return finish(err('network')); }
    x.onload = function () {
      var st = x.status;
      if (st === 401) { self.st = 'auth'; self.stats.errors++; return finish(err('auth', st)); }
      if (st === 429) {
        var ra = parseInt(x.getResponseHeader ? x.getResponseHeader('Retry-After') : '', 10);
        self.st = 'rate'; self.pausedUntil = self.now() + (ra > 0 && ra < 3600 ? ra * 1000 : RATE_PAUSE);
        self.stats.errors++;
        return finish(err('rate', st));
      }
      if (st === 404) return finish(null, null);
      if (st < 200 || st >= 300) { self.stats.errors++; return finish(err('http', st)); }
      var json;
      try { json = JSON.parse(x.responseText); } catch (e) { self.stats.errors++; return finish(err('http', st)); }
      if (self.st === 'offline') self.st = 'ok';
      finish(null, json);
    };
    x.onerror = x.ontimeout = function () { self.st = 'offline'; self.stats.errors++; finish(err('network')); };
    try { x.send(); } catch (e) { self.st = 'offline'; finish(err('network')); }
  };

  // Fill only what the provider left empty. Returns the names of the fields that were filled.
  var FILL = [['poster', 'logo'], ['backdrop', 'backdrop'], ['year', 'year'], ['genre', 'genre'], ['rating', 'rating'], ['cast', 'cast'], ['director', 'director']];
  function fill(item, data) {
    var out = [];
    if (!item || !data) return out;
    for (var i = 0; i < FILL.length; i++) {
      var from = FILL[i][0], to = FILL[i][1];
      if (data[from] && !item[to]) { item[to] = data[from]; out.push(to); }
    }
    // The plot: an Arabic TMDB overview is kept apart and wins on screen in an Arabic UI (plotFor);
    // the provider's plot is left untouched underneath. A non-Arabic overview only fills an empty plot,
    // as before, so an English UI (or a title with no Arabic overview) is unchanged.
    if (data.plot && hasArabic(data.plot) && item.plotAr !== data.plot) { item.plotAr = data.plot; out.push('plotAr'); }
    if (data.plot && !item.plot) { item.plot = data.plot; out.push('plot'); }
    // Arabic title / genre from the same answer, kept apart like plotAr: the provider's title
    // stays the headline and its genre stays what filters and recommendations read.
    if (data.title && arabicLabel(data.title) && item.titleAr !== data.title) { item.titleAr = data.title; out.push('titleAr'); }
    if (data.genre && arabicLabel(data.genre) && item.genreAr !== data.genre) { item.genreAr = data.genre; out.push('genreAr'); }
    // Used by "More like this" and the collection page (lane E1b, js/core/franchise.js).
    if (data.collection && !item.tmdbCollection) item.tmdbCollection = data.collection;
    if (data.similar && data.similar.length && !item.tmdbSimilar) item.tmdbSimilar = data.similar;
    // The title's own logo (lane F5), kept apart from item.logo (the provider's poster): the detail
    // page and the hero show it instead of the text title, and only when TMDB really has one.
    if (data.logo && item.tmdbLogo !== data.logo) { item.tmdbLogo = data.logo; out.push('tmdbLogo'); }
    // A film's length the provider did not send (seconds, like every other duration in the app).
    if (data.runtime && !item.duration) { item.duration = data.runtime * 60; out.push('duration'); }
    // Cast and directors with their TMDB person ids (js/core/people.js): the way to a person's page.
    // A newer answer replaces an older one without pictures / characters, so the cast row can fill in.
    if (data.people && (data.people.cast.length || data.people.dir.length) &&
        JSON.stringify(item.tmdbPeople || null) !== JSON.stringify(data.people)) { item.tmdbPeople = data.people; out.push('tmdbPeople'); }
    if (!item.tmdb && data.id) item.tmdbId = data.id;
    return out;
  }

  var ATTRIBUTION = 'This product uses the TMDB API but is not endorsed or certified by TMDB.';
  var api = { Client: Client, keyType: keyType, fill: fill, cacheKey: cacheKey, pickLogo: pickLogo, hasArabic: hasArabic, arabicLabel: arabicLabel, plotFor: plotFor,
    secondaryTitle: secondaryTitle, genreFor: genreFor, applySeason: applySeason,
    ATTRIBUTION: ATTRIBUTION, MIN_GAP: MIN_GAP, QUEUE_MAX: QUEUE_MAX,
    CREDITS_MAX: CREDITS_MAX, PARTS_MAX: PARTS_MAX, POS_TTL: POS_TTL, NEG_TTL: NEG_TTL, API: API };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.tmdb = api; }
})(this);
