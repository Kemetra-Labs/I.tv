/*
 * Source management: M3U links, Xtream Codes accounts, XMLTV guides. Loads each source independently
 * (one failing provider never hides the others), caches catalogs, and reports diagnostics with
 * credentials redacted.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;
  var M3U = isNode ? require('../m3u.js') : root.M3U;
  var XT = isNode ? require('./xtream.js') : root.ITV.xtream;
  var CAT = isNode ? require('./catalog.js') : root.ITV.catalog;
  var XMLTV = isNode ? require('./xmltv.js') : root.ITV.xmltv;

  var MAX_TEXT = 80 * 1024 * 1024; // refuse absurdly large downloads
  var GZ_RE = /\.gz($|\?)/i;

  /* ---------- HTTP (XHR: available on every TV engine) ---------- */
  function getText(url, opts, cb) {
    opts = opts || {};
    var xhr = new XMLHttpRequest();
    var done = false;
    function finish(err, text) { if (done) return; done = true; cb(err, text); }
    try { xhr.open('GET', url, true); } catch (e) { finish(httpError('bad_url')); return { abort: function () {} }; }
    xhr.timeout = opts.timeout || 45000;
    xhr.onload = function () {
      var ok = (xhr.status >= 200 && xhr.status < 300) || (xhr.status === 0 && xhr.responseText); // 0: packaged file
      if (!ok) return finish(httpError(xhr.status === 401 || xhr.status === 403 ? 'forbidden' : xhr.status === 404 ? 'not_found' : 'http', xhr.status));
      if (xhr.responseText && xhr.responseText.length > MAX_TEXT) return finish(httpError('too_large'));
      finish(null, xhr.responseText);
    };
    xhr.onerror = function () { finish(httpError('network')); };
    xhr.ontimeout = function () { finish(httpError('timeout')); };
    xhr.send();
    return { abort: function () { if (!done) { done = true; try { xhr.abort(); } catch (e) { /* ignore */ } } } };
  }

  /* ---------- compressed guides (.xml.gz) ---------- */
  // The global object in a browser (window) and in Node (tests). `root` is module.exports under Node.
  function globalObj() {
    if (typeof self !== 'undefined') return self;
    if (typeof global !== 'undefined') return global;
    return root;
  }
  var gzEnv = null; // tests can swap the environment (setGzipEnv)
  /*
   * Can this engine decompress gzip? Six checks, any of which fails on the Chromium 38-79 engines of
   * most supported TVs (DecompressionStream arrived in Chromium 80):
   *   1 DecompressionStream  2 Response with a readable body  3 ReadableStream.pipeThrough
   *   4 TextDecoder  5 Uint8Array/ArrayBuffer  6 the 'gzip' format is accepted
   * Without all six, .gz guides are skipped and the Health Center says why.
   */
  function gzipSupport(env) {
    env = env || gzEnv || globalObj();
    try {
      if (typeof env.DecompressionStream !== 'function') return false;
      if (typeof env.Response !== 'function') return false;
      if (typeof env.ReadableStream !== 'function' || typeof env.ReadableStream.prototype.pipeThrough !== 'function') return false;
      if (typeof env.TextDecoder !== 'function') return false;
      if (typeof env.Uint8Array !== 'function' || typeof env.ArrayBuffer !== 'function') return false;
      var probe = new env.DecompressionStream('gzip');
      return !!probe;
    } catch (e) { return false; }
  }
  function setGzipEnv(env) { gzEnv = env || null; }

  // Bytes -> text, decompressing when they start with the gzip magic number. A server that sends
  // Content-Encoding: gzip has already had its bytes decompressed by the engine: those are used as is.
  // The decompressed text is capped at MAX_TEXT (a small .gz can expand enormously).
  function gunzipText(buf, cb, env) {
    env = env || gzEnv || globalObj();
    var done = false;
    function finish(err, text) { if (done) return; done = true; cb(err, text); }
    try {
      var bytes = new env.Uint8Array(buf);
      var dec = new env.TextDecoder('utf-8');
      if (!(bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b)) {
        if (bytes.length > MAX_TEXT) return finish(httpError('too_large'));
        return finish(null, dec.decode(bytes));
      }
      var reader = new env.Response(bytes).body.pipeThrough(new env.DecompressionStream('gzip')).getReader();
      var parts = [], total = 0;
      var pump = function () {
        reader.read().then(function (r) {
          if (done) return;
          if (r.done) { parts.push(dec.decode()); return finish(null, parts.join('')); }
          total += r.value.length;
          if (total > MAX_TEXT) { try { reader.cancel(); } catch (e) { /* ignore */ } return finish(httpError('too_large')); }
          parts.push(dec.decode(r.value, { stream: true }));
          pump();
        }, function () { finish(httpError('bad_gzip')); });
      };
      pump();
    } catch (e) { finish(httpError('bad_gzip')); }
  }

  // GET as bytes (XHR responseType 'arraybuffer'), then gunzipText.
  function getGzText(url, opts, cb) {
    opts = opts || {};
    var xhr = new XMLHttpRequest(), done = false;
    function finish(err, text) { if (done) return; done = true; cb(err, text); }
    try { xhr.open('GET', url, true); xhr.responseType = 'arraybuffer'; } catch (e) { finish(httpError('bad_url')); return; }
    xhr.timeout = opts.timeout || 90000;
    xhr.onload = function () {
      var buf = xhr.response;
      var ok = (xhr.status >= 200 && xhr.status < 300) || (xhr.status === 0 && buf && buf.byteLength);
      if (!ok) return finish(httpError(xhr.status === 401 || xhr.status === 403 ? 'forbidden' : xhr.status === 404 ? 'not_found' : 'http', xhr.status));
      if (!buf || typeof buf.byteLength !== 'number') return finish(httpError('gzip_unsupported'));
      if (buf.byteLength > MAX_TEXT) return finish(httpError('too_large'));
      gunzipText(buf, finish);
    };
    xhr.onerror = function () { finish(httpError('network')); };
    xhr.ontimeout = function () { finish(httpError('timeout')); };
    xhr.send();
  }

  function httpError(code, status) { var e = new Error(code + (status ? ' ' + status : '')); e.code = code; e.status = status || 0; return e; }

  function getJson(url, cb) {
    return getText(url, { timeout: 60000 }, function (err, text) {
      if (err) return cb(err);
      var json;
      try { json = JSON.parse(text); } catch (e) { return cb(httpError('bad_json')); }
      cb(null, json);
    });
  }

  /* ---------- source records ---------- */

  function newId() { return 's' + U.hash(String(Date.now()) + Math.random()).slice(0, 6); }

  // Validate user input. Returns {ok, error, source}.
  function validate(input) {
    var s = { id: input.id || newId(), type: input.type, name: U.normalize(input.name) ? String(input.name).trim().slice(0, 60) : '' };
    if (s.type === 'demo') { s.name = s.name || 'Demo'; s.url = 'sample/demo.m3u'; return { ok: true, source: s }; }
    if (s.type === 'm3u') {
      s.url = String(input.url || '').trim();
      if (!U.isHttpUrl(s.url)) return { ok: false, error: 'invalid_url' };
      s.name = s.name || hostOf(s.url);
    } else if (s.type === 'xtream') {
      s.server = U.trimSlash(String(input.server || '').trim());
      if (s.server && !/^https?:\/\//i.test(s.server)) s.server = 'http://' + s.server;
      if (!U.isHttpUrl(s.server) || /[?#]/.test(s.server)) return { ok: false, error: 'invalid_server' };
      s.user = String(input.user || '').trim();
      s.pass = String(input.pass || '');
      if (!s.user || !s.pass) return { ok: false, error: 'missing_credentials' };
      // '' = Auto (stored only when the viewer did not choose; js/core/livefmt.js): MPEG-TS everywhere except webOS, which asks
      // for HLS. 'ts' and 'm3u8' are the viewer's own pick. Sources saved before Auto existed carry 'ts' either way.
      s.liveFormat = input.liveFormat === 'm3u8' ? 'm3u8' : input.liveFormat === 'ts' ? 'ts' : '';
      s.name = s.name || hostOf(s.server);
    } else return { ok: false, error: 'invalid_type' };
    s.epgUrl = String(input.epgUrl || '').trim();
    if (s.epgUrl && !U.isHttpUrl(s.epgUrl)) return { ok: false, error: 'invalid_epg' };
    return { ok: true, source: s };
  }

  function hostOf(url) { var m = String(url).match(/^https?:\/\/(?:[^\/@?#]*@)?([^\/:?#]+)/i); return m ? m[1] : 'Playlist'; }
  // A short hash of WHICH account a saved copy came from: type + server host (with port) + user. Never the raw values.
  // Editing a source keeps its id, so the id alone does not say whether a saved copy still belongs to the same server.
  function fingerprint(s) {
    if (!s) return '';
    var raw = String(s.type === 'xtream' ? s.server || '' : s.url || '').toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^[^\/@?#]*@/, '').replace(/[\/?#].*$/, '');
    return U.hash([s.type || '', raw, String(s.user || '')].join('|'));
  }
  function insecure(s) { return /^http:/i.test(s.type === 'xtream' ? s.server : s.url || ''); }

  // Old v1.0 single-source setting -> new list.
  function migrateLegacy(old) {
    if (!old || !old.mode) return [];
    var v = validate({ type: old.mode === 'demo' ? 'demo' : old.mode, url: old.url, server: old.server, user: old.user, pass: old.pass });
    return v.ok ? [v.source] : [];
  }

  /* ---------- loading ---------- */

  // cb(err, {items, epgUrl, info, unsupported, skipped})
  function loadSource(s, cb, progress, partial) {
    if (s.type === 'xtream') {
      XT.loadCatalog(s, getJson, function (err, res) {
        if (err) return cb(err);
        cb(null, { items: res.items, epgUrl: s.epgUrl || (U.trimSlash(s.server) + '/xmltv.php?username=' + encodeURIComponent(s.user) + '&password=' + encodeURIComponent(s.pass)),
          info: res.info, unsupported: res.unsupported, failed: res.failed || [], degraded: res.degraded || [], skipped: 0 });
      }, progress, partial);
      return;
    }
    getText(s.url, { timeout: 60000 }, function (err, text) {
      if (err) return cb(err);
      var parsed = M3U.parseFull(text);
      if (parsed.manifest) {
        // The link is a single HLS stream, not a playlist: offer it as one channel.
        parsed.channels = [{ name: s.name || 'Stream', url: s.url, group: 'Uncategorized', kind: 'live', num: 1, logo: '', tvgId: '' }];
      }
      if (!parsed.channels.length) return cb(httpError('empty_playlist'));
      cb(null, { items: CAT.fromM3u(s, parsed.channels), epgUrl: s.epgUrl || U.safeUrl(parsed.epgUrl), info: null, unsupported: [], skipped: parsed.skipped });
    });
  }

  /*
   * Partial refresh guard (identity audit). A provider answering a list request with an error, or answering a list
   * but failing the category request, used to replace the saved copy: the kind vanished, or every title read
   * "Uncategorized" (so category-name rules such as the adult filter stopped matching). Now the saved copy of such a
   * kind is kept, for at most CARRY_MAX consecutive refreshes, and the next good answer replaces it. Nothing is
   * carried when there is no saved copy of that kind (the new list is used as it is). A saved copy is carried only when
   * its fingerprint (hash of type + server host + user) matches the source now: an edited source keeps its id, and the
   * old server's titles must never show under the new one. A copy saved before fingerprints existed is not carried.
   * Returns {items, carried, count}.
   */
  var CARRY_MAX = 3, KIND_ORDER = ['live', 'movie', 'series'];
  function carryKinds(fresh, snap, bad, fp) {
    var old = snap && fp && snap.fp === fp && isArr(snap.items) ? snap.items : [], prev = snap && snap.carry && typeof snap.carry === 'object' ? snap.carry : {};
    var carried = [], count = {}, byKind = { live: [], movie: [], series: [], other: [] }, i, k;
    for (i = 0; i < fresh.length; i++) (byKind[fresh[i].kind] || byKind.other).push(fresh[i]);
    for (i = 0; i < bad.length; i++) {
      k = bad[i];
      if (!byKind.hasOwnProperty(k) || carried.indexOf(k) >= 0 || (+prev[k] || 0) >= CARRY_MAX) continue;
      var kept = old.filter(function (it) { return it && it.kind === k; });
      if (!kept.length) continue;
      byKind[k] = kept; carried.push(k); count[k] = (+prev[k] || 0) + 1;
    }
    var items = [];
    for (i = 0; i < KIND_ORDER.length; i++) items = items.concat(byKind[KIND_ORDER[i]]);
    return { items: items.concat(byKind.other), carried: carried, count: count };
  }

  /*
   * loadAll(sources, cache, opts, cb): network first, cached copy if the network fails.
   * cb(null, {items, epgUrls, status: {sourceId: {ok, error, fromCache, count, info, snapTs}}})
   */
  function loadAll(sources, cache, opts, cb) {
    opts = opts || {};
    var out = { items: [], epgUrls: [], status: {} };
    var i = 0;
    // A loaded source: its items (serialized, possibly with carried kinds), status and saved copy.
    function keep(s, key, res, items, carried, carryCount, next) {
      var ts = Date.now();
      out.items = out.items.concat(items);
      if (res.epgUrl) out.epgUrls.push(res.epgUrl);
      // snapTs: which saved copy the items are (final review TV-2: saved version groups are tied to it).
      // failed / degraded / carried: kinds whose answer was not whole (identity audit): nothing is re-linked from them.
      var st = { ok: true, count: items.length, info: res.info, unsupported: res.unsupported, skipped: res.skipped, snapTs: ts };
      if (res.failed && res.failed.length) st.failed = res.failed;
      if (res.degraded && res.degraded.length) st.degraded = res.degraded;
      if (carried && carried.length) st.carried = carried;
      out.status[s.id] = st;
      var snap = { ts: ts, items: items, epgUrl: res.epgUrl, fp: fingerprint(s) };
      if (carryCount && carried && carried.length) snap.carry = carryCount;
      cache.set(key, snap, function () { next(); });
    }
    (function next() {
      if (i >= sources.length) return cb(null, out);
      var s = sources[i++];
      var key = 'cat.' + s.id;
      function useCache(err) {
        cache.get(key, function (e, snap) {
          var st = { ok: false, error: err ? (err.code || 'network') : 'none', fromCache: !!snap, count: 0 };
          // A provider that answered but refused the account (expired, disabled) still sent its account fields.
          if (err && err.info) st.info = err.info;
          if (snap && snap.items) {
            out.items = out.items.concat(snap.items);
            if (snap.epgUrl) out.epgUrls.push(snap.epgUrl);
            st.count = snap.items.length; st.cachedAt = snap.ts; st.snapTs = snap.ts;
          }
          out.status[s.id] = st;
          next();
        });
      }
      if (opts.cacheOnly) return useCache(null);
      if (opts.progress) opts.progress(s, 'start');
      loadSource(s, function (err, res) {
        if (err) return useCache(err);
        var bad = (res.failed || []).concat(res.degraded || []);
        // A list that failed (or came without its categories) must not replace a good saved one (identity audit).
        if (!bad.length) return keep(s, key, res, CAT.serialize(res.items), null, null, next);
        cache.get(key, function (e, snap) {
          var fresh = CAT.serialize(res.items), merged = carryKinds(fresh, snap, bad, fingerprint(s));
          keep(s, key, res, merged.items, merged.carried, merged.count, next);
        });
      }, function (step) { if (opts.progress) opts.progress(s, step); },
      // A first load can show the channels, then the movies, while the rest still downloads.
      // items: everything completed so far (earlier sources whole, this one up to `kind`).
      opts.partial ? function (items, kind) { opts.partial(out.items.concat(CAT.serialize(items)), kind); } : null);
    })();
  }

  // Connection test for the setup screen. cb({ok, error, detail})
  function test(s, cb) {
    if (s.type === 'xtream') {
      getJson(XT.apiUrl(s), function (err, json) {
        if (err) return cb({ ok: false, error: err.code });
        var a = XT.normalizeAuth(json);
        cb({ ok: a.ok, error: a.error, detail: a.info });
      });
      return;
    }
    getText(s.url, { timeout: 30000 }, function (err, text) {
      if (err) return cb({ ok: false, error: err.code });
      var p = M3U.parseFull(text);
      if (p.manifest) return cb({ ok: true, detail: { channels: 1, manifest: true } });
      cb(p.channels.length ? { ok: true, detail: { channels: p.channels.length, skipped: p.skipped } } : { ok: false, error: 'empty_playlist' });
    });
  }

  /* ---------- EPG ---------- */

  var EXTRA_MAX = 600; // ids a saved guide records as asked for (the union over profiles, newest requests first)
  function isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  // Whether a saved guide can serve every id of `extra`: it was made asking for it, or it already holds its programmes
  // (a copy without them would lack those programmes).
  function covers(snap, extra) {
    if (!extra.length) return true;
    var saved = snap && snap.extra, progs = snap && snap.programmes && typeof snap.programmes === 'object' ? snap.programmes : null;
    for (var i = 0; i < extra.length; i++) {
      if (isArr(saved) && saved.indexOf(extra[i]) >= 0) continue;
      if (progs && Object.prototype.hasOwnProperty.call(progs, extra[i]) && progs[extra[i]] && progs[extra[i]].length) continue;
      return false;
    }
    return true;
  }
  // This request's ids first, then the ones the saved copy was already made with (so profiles with different manual
  // matches do not keep invalidating each other's copy), bounded and deduplicated.
  function unionExtra(extra, saved) {
    var out = [], seen = Object.create(null), src = extra.concat(isArr(saved) ? saved : []);
    for (var i = 0; i < src.length && out.length < EXTRA_MAX; i++) {
      var id = src[i];
      if (typeof id !== 'string' || !id || id.length > 160 || seen[id]) continue;
      seen[id] = 1; out.push(id);
    }
    return out;
  }

  // Downloads guides (first that works per URL), keeps only channels present in the catalog.
  function loadEpg(urls, catalog, cache, maxAgeMs, cb, extra) {
    // extra (lane C3): guide channel ids the viewer matched by hand. Their programmes are kept even when the automatic
    // matching would not have wanted them, and a saved copy made without them is not reused.
    extra = extra && extra.length ? extra : [];
    var union = extra; // set below: this request's ids plus the saved copy's, when its guide links are the same
    // Keep only guide channels that match a catalog channel: by id (any case) or by one of the name keys
    // the guide matches with (XMLTV.itemKeys / nameKeys: as written, tags stripped, Arabic folded).
    function select(channels) {
      var wanted = {}, ids = Object.create(null), names = Object.create(null);
      for (var x = 0; x < union.length; x++) wanted[union[x]] = true;
      catalog.kinds.live.forEach(function (it) {
        if (it.epgId) { wanted[it.epgId] = true; ids[String(it.epgId).trim().toLowerCase()] = true; }
        var ks = XMLTV.itemKeys(it);
        for (var k = 0; k < ks.length; k++) names[ks[k]] = true;
      });
      for (var id in channels) if (channels.hasOwnProperty(id)) {
        if (ids[id.toLowerCase()]) { wanted[id] = true; continue; }
        var nk = XMLTV.nameKeys(channels[id].name);
        for (var j = 0; j < nk.length; j++) if (names[nk[j]]) { wanted[id] = true; break; }
      }
      return wanted;
    }
    // Keep past programmes as far back as the longest catch-up archive (max 7 days), else 6 hours.
    var cuDays = 0;
    catalog.kinds.live.forEach(function (it) { var d = Math.max(it.catchupDays || 0, it.timeshift || 0); if (d > cuDays) cuDays = d; });
    var from = Date.now() - (cuDays ? Math.min(7, cuDays) * 86400000 : 6 * 3600000);
    // info (4th callback argument, for the Health Center): {ok, fromCache, urls, gzRead, gzSkipped,
    // errors: [codes]}. Never holds a URL.
    var info = { ok: false, fromCache: false, urls: urls.length, gzRead: 0, gzSkipped: 0, errors: [] };
    cache.get('epg', function (e, snap) {
      if (snap && snap.updated && Date.now() - snap.updated < maxAgeMs && snap.key === urls.join('|') && covers(snap, extra)) {
        info.ok = true; info.fromCache = true; info.updated = snap.updated;
        return cb(null, new XMLTV.Guide(snap), true, info);
      }
      // A fetch keeps the programmes of every id it records, so the record is the union of the saved copy's ids (same
      // guide links only) and this request's: no profile's matches are dropped by another profile's download.
      union = unionExtra(extra, snap && snap.key === urls.join('|') ? snap.extra : null);
      var merged = { channels: {}, programmes: {}, updated: Date.now(), key: urls.join('|'), extra: union };
      var i = 0, got = false;
      (function next() {
        if (i >= urls.length) {
          if (!got) {
            info.ok = !!snap; info.fromCache = !!snap; if (snap) info.updated = snap.updated;
            // The Health Center names why, never 'other': the first fetch error, else only compressed guides that this TV
            // cannot read, else guides that downloaded but held no programme for a channel of this catalog.
            if (!snap) info.error = info.errors.length ? info.errors[0] : (info.gzSkipped && info.gzSkipped >= urls.length ? 'epg_gz_skipped' : 'no_programmes');
            return cb(snap ? null : httpError('epg_unavailable'), snap ? new XMLTV.Guide(snap) : new XMLTV.Guide(null), true, info);
          }
          info.ok = true;
          cache.set('epg', merged);
          return cb(null, new XMLTV.Guide(merged), false, info);
        }
        var url = urls[i++];
        function take(err, text) {
          if (err) { if (info.errors.length < 10) info.errors.push(err.code || 'network'); }
          else if (text) {
            var g = XMLTV.parse(text, { select: select, from: from });
            for (var c in g.channels) if (g.channels.hasOwnProperty(c) && !merged.channels[c]) merged.channels[c] = g.channels[c];
            for (var p in g.programmes) if (g.programmes.hasOwnProperty(p) && !merged.programmes[p]) merged.programmes[p] = g.programmes[p];
            got = got || g.count > 0;
          }
          next();
        }
        if (GZ_RE.test(url)) {
          // Older TV engines cannot decompress: skipped, and counted so the Health Center can say so.
          if (!gzipSupport()) { info.gzSkipped++; return next(); }
          return getGzText(url, { timeout: 90000 }, function (err, text) { if (!err) info.gzRead++; take(err, text); });
        }
        getText(url, { timeout: 90000 }, take);
      })();
    });
  }

  var api = { getText: getText, getJson: getJson, validate: validate, migrateLegacy: migrateLegacy, loadSource: loadSource,
    loadAll: loadAll, fingerprint: fingerprint, carryKinds: carryKinds, test: test, loadEpg: loadEpg, insecure: insecure, hostOf: hostOf,
    gzipSupport: gzipSupport, setGzipEnv: setGzipEnv, gunzipText: gunzipText, getGzText: getGzText };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.sources = api; }
})(this);
