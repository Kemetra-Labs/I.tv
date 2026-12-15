/*
 * Optional TMDB metadata (round 5). Off by default; the user brings their own TMDB key.
 *  - Sends only a cleaned title, a year and the kind (movie / tv) to api.themoviedb.org: never an IPTV
 *    URL, host, username, password or token. The TMDB key goes in the api_key parameter (v3 key) or an
 *    Authorization header (v4 read access token), and nowhere else (no logs, ids, exports).
 *  - Answers only on a clear match: the same normalized title (or original title) and the same year
 *    when a year is known; without a year, only when exactly one result has that title. No guessing.
 *  - Results are cached (cache.get/set: the app's IndexedDB Cache) for POS_TTL, misses for NEG_TTL.
 *  - At most one request every MIN_GAP ms (4 per second); a bounded queue; callers only ask for titles
 *    being opened, never the whole catalog.
 *  - 401 stops every request until the key changes; 429 pauses (Retry-After, else 60 s); a network
 *    failure answers 'network' and caches nothing. state(): 'ok' | 'auth' | 'rate' | 'offline'.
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
   * data: {id, poster, backdrop, plot, year, genre, rating, cast, collection: {id, name}|null, similar: [ids]}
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
    var fresh = function (e) { return e && e.ts && self.now() - e.ts < (e.miss ? NEG_TTL : POS_TTL); };
    var get = this.cache ? function (k, f) { self.cache.get(k, f); } : function (k, f) { f(null, null); };
    get(key, function (e, entry) {
      if (fresh(entry)) { self.stats.hits++; return cb(null, entry.miss ? null : entry.data); }
      if (cacheOnly) return cb(err('skipped'));
      var s = self.state();
      if (s === 'auth' || s === 'rate') return cb(err(s));
      self.search(q, function (e2, match) {
        if (e2) return cb(e2);
        if (!match) { self.stats.misses++; self.put(key, { ts: self.now(), miss: true }); return cb(null, null); }
        self.details(q, match, function (e3, data) {
          if (e3) return cb(e3);
          self.put(key, { ts: self.now(), data: data });
          cb(null, data);
        });
      });
    });
  };
  Client.prototype.put = function (key, val) { if (this.cache) this.cache.set(key, val, function () {}); };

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

  Client.prototype.details = function (q, match, cb) {
    var tv = q.kind === 'series';
    var path = (tv ? 'tv/' : 'movie/') + match.id + '?append_to_response=credits,similar&language=' + encodeURIComponent(this.lang);
    this.request(path, function (e, d) {
      if (e) return cb(e);
      d = d || {};
      var str = function (v) { return typeof v === 'string' ? v.trim() : ''; };
      var img = function (p, size) { p = str(p); return /^\/[\w\-.]+$/.test(p) ? IMG + size + p : ''; };
      var genres = (d.genres || []).map(function (g) { return g && str(g.name); }).filter(Boolean).join(', ');
      var cast = ((d.credits && d.credits.cast) || []).slice(0, 6).map(function (c) { return c && str(c.name); }).filter(Boolean).join(', ');
      var col = d.belongs_to_collection && typeof d.belongs_to_collection.id === 'number' ? { id: d.belongs_to_collection.id, name: str(d.belongs_to_collection.name) } : null;
      var similar = ((d.similar && d.similar.results) || []).slice(0, 10).map(function (r) { return r && r.id; }).filter(function (x) { return typeof x === 'number'; });
      cb(null, {
        id: match.id,
        poster: img(d.poster_path || match.poster_path, 'w342'),
        backdrop: img(d.backdrop_path || match.backdrop_path, 'w1280'),
        plot: str(d.overview || match.overview),
        year: yearOf(tv ? (d.first_air_date || match.first_air_date) : (d.release_date || match.release_date)),
        genre: genres,
        rating: d.vote_count >= 5 && d.vote_average > 0 ? Math.round(d.vote_average * 10) / 10 : 0,
        cast: cast,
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
  var FILL = [['poster', 'logo'], ['backdrop', 'backdrop'], ['plot', 'plot'], ['year', 'year'], ['genre', 'genre'], ['rating', 'rating'], ['cast', 'cast']];
  function fill(item, data) {
    var out = [];
    if (!item || !data) return out;
    for (var i = 0; i < FILL.length; i++) {
      var from = FILL[i][0], to = FILL[i][1];
      if (data[from] && !item[to]) { item[to] = data[from]; out.push(to); }
    }
    // Stored for later features ("More like this", collections): not shown yet.
    if (data.collection && !item.tmdbCollection) item.tmdbCollection = data.collection;
    if (data.similar && data.similar.length && !item.tmdbSimilar) item.tmdbSimilar = data.similar;
    if (!item.tmdb && data.id) item.tmdbId = data.id;
    return out;
  }

  var ATTRIBUTION = 'This product uses the TMDB API but is not endorsed or certified by TMDB.';
  var api = { Client: Client, keyType: keyType, fill: fill, cacheKey: cacheKey, ATTRIBUTION: ATTRIBUTION, MIN_GAP: MIN_GAP, QUEUE_MAX: QUEUE_MAX,
    POS_TTL: POS_TTL, NEG_TTL: NEG_TTL, API: API };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.tmdb = api; }
})(this);
