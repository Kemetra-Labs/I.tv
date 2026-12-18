/*
 * Xtream Codes compatible API client (player_api.php).
 * Providers differ: every field is treated as optional and every list may be missing or malformed.
 * Pure normalizers are exported for tests; network goes through an injected getJson(url, cb).
 */
(function (root) {
  'use strict';
  var U = (typeof module !== 'undefined' && module.exports) ? require('./util.js') : root.ITV.util;

  var OWN = Object.prototype.hasOwnProperty;
  function base(src) { return U.trimSlash(src.server); }
  function cred(src) { return 'username=' + encodeURIComponent(src.user) + '&password=' + encodeURIComponent(src.pass); }

  function apiUrl(src, action, params) {
    var url = base(src) + '/player_api.php?' + cred(src);
    if (action) url += '&action=' + action;
    if (params) for (var k in params) if (OWN.call(params, k)) url += '&' + k + '=' + encodeURIComponent(params[k]);
    return url;
  }

  var EXT_OK = /^(ts|m3u8|mp4|mkv|avi|mov|webm|m4v|mpg|mpeg|flv|wmv|3gp)$/i;
  function ext(e, fallback) { e = S(e || '').replace(/^\./, ''); return EXT_OK.test(e) ? e.toLowerCase() : fallback; }

  // Stream URLs contain credentials: never log or display them, never use them as ids.
  // Live: liveFormat 'm3u8' builds the HLS address, anything else (the viewer's 'ts', or '' = Auto) the MPEG-TS one. The
  // catalog keeps this address; which format a play really opens on this TV (Auto means HLS on webOS) is decided when it
  // starts, by js/core/livefmt.js, so a cached catalog needs no rebuild. Films and episodes use the provider's own
  // container_extension (m3u8 only when the provider says so) and are never rewritten.
  function streamUrl(src, kind, id, extension) {
    var folder = kind === 'movie' ? 'movie' : kind === 'episode' ? 'series' : 'live';
    var e = kind === 'live' ? (src.liveFormat === 'm3u8' ? 'm3u8' : 'ts') : ext(extension, 'mp4');
    return base(src) + '/' + folder + '/' + encodeURIComponent(src.user) + '/' + encodeURIComponent(src.pass) + '/' +
      encodeURIComponent(id) + '.' + e;
  }

  // Catch-up URL. start is a Date already shifted into the server's wall-clock time.
  function timeshiftUrl(src, streamId, startServerWall, durationMin) {
    var d = startServerWall;
    var stamp = d.getUTCFullYear() + '-' + U.pad2(d.getUTCMonth() + 1) + '-' + U.pad2(d.getUTCDate()) + ':' +
      U.pad2(d.getUTCHours()) + '-' + U.pad2(d.getUTCMinutes());
    return base(src) + '/timeshift/' + encodeURIComponent(src.user) + '/' + encodeURIComponent(src.pass) + '/' +
      Math.max(1, Math.round(durationMin)) + '/' + stamp + '/' + encodeURIComponent(streamId) + '.ts';
  }

  // Wall-clock time of an instant in the provider's time zone, as a Date whose UTC fields hold that wall time.
  // Uses Intl when the engine knows the zone; otherwise assumes the server runs on UTC.
  function serverWall(ms, tz) {
    if (tz) {
      try {
        var s = new Date(ms).toLocaleString('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
        var m = s.match(/(\d+)\/(\d+)\/(\d+),?\s+(\d+):(\d+):(\d+)/);
        if (m) return new Date(Date.UTC(+m[3], +m[1] - 1, +m[2], +m[4] % 24, +m[5], +m[6]));
      } catch (e) { /* unknown zone on this engine */ }
    }
    return new Date(ms);
  }

  // L1: provider JSON is hostile input. A parsed object may own a key named toString / valueOf / hasOwnProperty, which made
  // String(v), `v == 1` and v.hasOwnProperty(k) throw and abort the whole list; these helpers never throw.
  function S(v) { try { return String(v); } catch (e) { return ''; } }
  function one(v) { try { return v == 1; } catch (e) { return false; } }
  function num(v) { try { var n = parseFloat(v); return isFinite(n) ? n : 0; } catch (e) { return 0; } }
  function nonNeg(v) { try { return parseFloat(v) >= 0; } catch (e) { return false; } }
  function str(v) { return v == null ? '' : S(v).trim(); }
  function secs(v) { try { var n = parseInt(v, 10); return isFinite(n) && n > 0 ? n * 1000 : 0; } catch (e) { return 0; } } // unix seconds -> ms
  function arr(v) {
    if (Object.prototype.toString.call(v) === '[object Array]') return v;
    if (v && typeof v === 'object') { var out = []; for (var k in v) if (OWN.call(v, k)) out.push(v[k]); return out; }
    return [];
  }
  // A saved category name, or 'Uncategorized': an own entry only ("__proto__", "constructor" are not categories).
  function catName(cats, id) { var k = str(id); return OWN.call(cats, k) && typeof cats[k] === 'string' && cats[k] ? cats[k] : 'Uncategorized'; }

  function decodeB64(s) {
    s = str(s);
    if (!s) return '';
    try {
      if (typeof atob === 'function') return decodeURIComponent(escape(atob(s)));
      return Buffer.from(s, 'base64').toString('utf8');
    } catch (e) { return s; }
  }

  /* ---------- auth ---------- */

  function sent(v) { return v != null && S(v).trim() !== ''; }

  function normalizeAuth(json) {
    if (!json || typeof json !== 'object') return { ok: false, error: 'bad_response' };
    var u = json.user_info || {}, s = json.server_info || {};
    var auth = u.auth === 1 || u.auth === '1' || u.auth === true;
    var status = str(u.status) || (auth ? 'Active' : '');
    var info = {
      status: status,
      expDate: secs(u.exp_date),
      maxConnections: num(u.max_connections),
      activeConnections: num(u.active_cons),
      formats: arr(u.allowed_output_formats).map(str),
      serverTz: str(s.timezone),
      serverNow: secs(s.timestamp_now),
      https: str(s.server_protocol) === 'https',
      // Which account fields the panel actually sent (a missing field and a sent 0 look alike above, and a missing
      // status reads as Active once auth succeeded).
      // Subscription Center (js/core/subscription.js) uses this to say "not provided" instead of guessing.
      has: { exp: sent(u.exp_date), max: sent(u.max_connections), active: sent(u.active_cons) && nonNeg(u.active_cons), status: sent(u.status) }
    };
    if (!auth) return { ok: false, error: 'auth_failed', info: info };
    // The status text is the provider's: the error code is kept to a short word (letters, digits, underscores) so that a
    // long or address-like status never becomes a stored error string. 'Expired' / 'Banned' / 'Disabled' read as before.
    if (status && !/^active$/i.test(status)) return { ok: false, error: 'account_' + (status.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'other'), info: info };
    if (info.expDate && info.expDate < Date.now()) return { ok: false, error: 'account_expired', info: info };
    return { ok: true, info: info };
  }

  /* ---------- catalog normalizers ---------- */

  function catMap(list) {
    var m = {};
    arr(list).forEach(function (c) { if (c && c.category_id != null) m[str(c.category_id)] = str(c.category_name) || str(c.category_id); });
    return m;
  }

  function idFor(sourceId, kind, pid) { return sourceId + ':' + kind.charAt(0) + ':' + pid; }

  function normalizeLive(src, s, cats, idx) {
    if (!s || s.stream_id == null || typeof s.stream_id === 'object') return null; // an id is a scalar
    var pid = S(s.stream_id);
    return {
      id: idFor(src.id, 'live', pid), sourceId: src.id, pid: pid, kind: 'live',
      title: str(s.name) || ('#' + pid), group: catName(cats, s.category_id), groupId: str(s.category_id),
      logo: U.safeUrl(s.stream_icon), epgId: str(s.epg_channel_id), num: num(s.num) || idx + 1,
      added: secs(s.added), catchupDays: one(s.tv_archive) ? num(s.tv_archive_duration) : 0,
      adult: one(s.is_adult),
      url: streamUrl(src, 'live', pid)
    };
  }

  function normalizeVod(src, s, cats) {
    if (!s || s.stream_id == null || typeof s.stream_id === 'object') return null; // an id is a scalar
    var pid = S(s.stream_id);
    return {
      id: idFor(src.id, 'movie', pid), sourceId: src.id, pid: pid, kind: 'movie',
      title: str(s.name) || ('#' + pid), group: catName(cats, s.category_id), groupId: str(s.category_id),
      logo: U.safeUrl(s.stream_icon), added: secs(s.added), rating: num(s.rating_5based) ? num(s.rating_5based) * 2 : num(s.rating),
      ext: ext(s.container_extension, 'mp4'), year: yearOf(s.year || s.releaseDate || s.name),
      adult: one(s.is_adult), tmdb: tmdbId(s),
      url: streamUrl(src, 'movie', pid, s.container_extension)
    };
  }

  function normalizeSeries(src, s, cats) {
    if (!s || s.series_id == null || typeof s.series_id === 'object') return null;
    var pid = S(s.series_id);
    return {
      id: idFor(src.id, 'series', pid), sourceId: src.id, pid: pid, kind: 'series',
      title: str(s.name) || ('#' + pid), group: catName(cats, s.category_id), groupId: str(s.category_id),
      logo: U.safeUrl(s.cover), backdrop: U.safeUrl(arr(s.backdrop_path)[0]), plot: str(s.plot), genre: str(s.genre),
      cast: str(s.cast), director: str(s.director), rating: num(s.rating_5based) ? num(s.rating_5based) * 2 : num(s.rating),
      year: yearOf(s.releaseDate || s.release_date || s.year), added: secs(s.last_modified), tmdb: tmdbId(s)
    };
  }

  // Provider TMDB id (some panels send tmdb or tmdb_id): digits only, else ''.
  function tmdbId(s) { var v = str(s.tmdb != null && s.tmdb !== '' ? s.tmdb : s.tmdb_id); return /^\d{1,9}$/.test(v) && v !== '0' ? v : ''; }

  function yearOf(v) { var m = S(v || '').match(/\b(19|20)\d{2}\b/); return m ? parseInt(m[0], 10) : 0; }

  // get_vod_info -> extra details for a movie (never invents fields).
  function normalizeVodInfo(json) {
    var i = (json && json.info) || {};
    return {
      plot: str(i.plot || i.description), genre: str(i.genre), cast: str(i.cast || i.actors), director: str(i.director),
      year: yearOf(i.releasedate || i.release_date), duration: num(i.duration_secs) || 0,
      backdrop: U.safeUrl(arr(i.backdrop_path)[0]), poster: U.safeUrl(i.movie_image || i.cover_big),
      rating: num(i.rating), trailer: ''
    };
  }

  // get_series_info -> seasons with ordered episodes. Season/episode numbers come from the provider only.
  function normalizeSeriesInfo(src, seriesId, json) {
    json = json || {};
    var eps = json.episodes || {};
    var seasonMeta = Object.create(null);
    arr(json.seasons).forEach(function (s) {
      if (s && s.season_number != null) seasonMeta[str(s.season_number)] = { name: str(s.name), cover: U.safeUrl(s.cover) };
    });
    var seasons = [];
    var keys = [];
    for (var k in eps) if (OWN.call(eps, k)) keys.push(k);
    keys.sort(function (a, b) { return num(a) - num(b); });
    keys.forEach(function (k) {
      var list = arr(eps[k]).map(function (e) {
        if (!e || e.id == null || typeof e.id === 'object') return null;
        var info = e.info || {};
        var sn = e.season != null ? num(e.season) : num(k);
        return {
          id: idFor(src.id, 'episode', S(e.id)), sourceId: src.id, pid: S(e.id), kind: 'episode',
          seriesId: idFor(src.id, 'series', S(seriesId)), season: sn, episode: num(e.episode_num),
          title: str(e.title), plot: str(info.plot), duration: num(info.duration_secs) || 0,
          logo: U.safeUrl(info.movie_image), added: secs(e.added), ext: ext(e.container_extension, 'mp4'),
          url: streamUrl(src, 'episode', S(e.id), e.container_extension)
        };
      }).filter(Boolean);
      list.sort(function (a, b) { return (a.episode || 0) - (b.episode || 0); });
      var meta = seasonMeta[k] || {};
      seasons.push({ season: num(k), name: meta.name || '', cover: meta.cover || '', episodes: list });
    });
    var info = json.info || {};
    return {
      seasons: seasons,
      info: { plot: str(info.plot), genre: str(info.genre), cast: str(info.cast), director: str(info.director),
        backdrop: U.safeUrl(arr(info.backdrop_path)[0]), year: yearOf(info.releaseDate) }
    };
  }

  // get_short_epg / get_simple_data_table -> programmes (titles are base64 on most panels).
  function normalizeShortEpg(json) {
    return arr(json && json.epg_listings).map(function (p) {
      if (!p || typeof p !== 'object') return null;
      var start = secs(p.start_timestamp), stop = secs(p.stop_timestamp);
      if (!start || !stop) return null;
      return { start: start, stop: stop, title: decodeB64(p.title), desc: decodeB64(p.description), hasArchive: one(p.has_archive) };
    }).filter(Boolean).sort(function (a, b) { return a.start - b.start; });
  }

  /* ---------- network flow ---------- */

  // Loads the complete catalog: channels first, then movies, then series, one list at a time (big
  // panels send tens of MB per list, too much to hold twice at once on older TVs, and some panels
  // refuse parallel calls). Steps a provider does not support are recorded, not fatal.
  // partial(itemsSoFar, kind), when given, gets a copy of everything so far as soon as the live
  // list lands, and again when the movie list lands: the app shows channels, then movies, while
  // the series list is still downloading. The final list arrives through done().
  function loadCatalog(src, getJson, done, progress, partial) {
    // failed: kinds whose list request errored; degraded: kinds whose list arrived but whose category request failed (every
    // title would then read "Uncategorized", hiding the provider's adult category names). unsupported keeps its old meaning.
    var result = { items: [], info: null, unsupported: [], failed: [], degraded: [] };
    getJson(apiUrl(src), function (err, json) {
      if (err) return done(err);
      var auth = normalizeAuth(json);
      if (!auth.ok) { var e = new Error(auth.error); e.code = auth.error; if (auth.info) e.info = auth.info; return done(e); }
      result.info = auth.info;
      var steps = [
        ['live', 'get_live_categories', 'get_live_streams', normalizeLive],
        ['movie', 'get_vod_categories', 'get_vod_streams', normalizeVod],
        ['series', 'get_series_categories', 'get_series', normalizeSeries]
      ];
      var idx = 0;
      function next() {
        if (idx >= steps.length) return done(null, result);
        var st = steps[idx];
        if (progress) progress(st[0]);
        getJson(apiUrl(src, st[1]), function (e1, cats) {
          var map = e1 ? {} : catMap(cats);
          getJson(apiUrl(src, st[2]), function (e2, list) {
            if (!e2 && list && typeof list === 'object') {
              var rows = arr(list), out = [];
              for (var r = 0; r < rows.length; r++) { var it = st[3](src, rows[r], map, r); if (it) out.push(it); }
              for (var k = 0; k < out.length; k++) result.items.push(out[k]);
              if (e1) result.degraded.push(st[0]);
              if (idx < 2 && partial) partial(result.items.slice(), st[0]);
            } else { result.unsupported.push(st[0]); if (e2) result.failed.push(st[0]); }
            idx++;
            next();
          });
        });
      }
      next();
    });
  }

  var api = {
    apiUrl: apiUrl, streamUrl: streamUrl, timeshiftUrl: timeshiftUrl, serverWall: serverWall, normalizeAuth: normalizeAuth, catMap: catMap,
    normalizeLive: normalizeLive, normalizeVod: normalizeVod, normalizeSeries: normalizeSeries,
    normalizeVodInfo: normalizeVodInfo, normalizeSeriesInfo: normalizeSeriesInfo, normalizeShortEpg: normalizeShortEpg,
    decodeB64: decodeB64, loadCatalog: loadCatalog
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.xtream = api; }
})(this);
