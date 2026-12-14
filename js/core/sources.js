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
      s.liveFormat = input.liveFormat === 'm3u8' ? 'm3u8' : 'ts';
      s.name = s.name || hostOf(s.server);
    } else return { ok: false, error: 'invalid_type' };
    s.epgUrl = String(input.epgUrl || '').trim();
    if (s.epgUrl && !U.isHttpUrl(s.epgUrl)) return { ok: false, error: 'invalid_epg' };
    return { ok: true, source: s };
  }

  function hostOf(url) { var m = String(url).match(/^https?:\/\/(?:[^\/@?#]*@)?([^\/:?#]+)/i); return m ? m[1] : 'Playlist'; }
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
          info: res.info, unsupported: res.unsupported, skipped: 0 });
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
   * loadAll(sources, cache, opts, cb): network first, cached copy if the network fails.
   * cb(null, {items, epgUrls, status: {sourceId: {ok, error, fromCache, count, info}}})
   */
  function loadAll(sources, cache, opts, cb) {
    opts = opts || {};
    var out = { items: [], epgUrls: [], status: {} };
    var i = 0;
    (function next() {
      if (i >= sources.length) return cb(null, out);
      var s = sources[i++];
      var key = 'cat.' + s.id;
      function useCache(err) {
        cache.get(key, function (e, snap) {
          var st = { ok: false, error: err ? (err.code || 'network') : 'none', fromCache: !!snap, count: 0 };
          if (snap && snap.items) {
            out.items = out.items.concat(snap.items);
            if (snap.epgUrl) out.epgUrls.push(snap.epgUrl);
            st.count = snap.items.length; st.cachedAt = snap.ts;
          }
          out.status[s.id] = st;
          next();
        });
      }
      if (opts.cacheOnly) return useCache(null);
      if (opts.progress) opts.progress(s, 'start');
      loadSource(s, function (err, res) {
        if (err) return useCache(err);
        var items = CAT.serialize(res.items);
        out.items = out.items.concat(items);
        if (res.epgUrl) out.epgUrls.push(res.epgUrl);
        out.status[s.id] = { ok: true, count: items.length, info: res.info, unsupported: res.unsupported, skipped: res.skipped };
        cache.set(key, { ts: Date.now(), items: items, epgUrl: res.epgUrl }, function () { next(); });
      }, function (step) { if (opts.progress) opts.progress(s, step); },
      // A first load can show the channels while movies and series are still downloading.
      opts.partial ? function (live) { opts.partial(out.items.concat(CAT.serialize(live))); } : null);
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

  // Downloads guides (first that works per URL), keeps only channels present in the catalog.
  function loadEpg(urls, catalog, cache, maxAgeMs, cb) {
    // Keep only guide channels that match a catalog channel by id or exact normalized name.
    function select(channels) {
      var wanted = {}, names = {};
      catalog.kinds.live.forEach(function (it) {
        if (it.epgId) wanted[it.epgId] = true;
        names[U.normalize(it.tvgName || '')] = true; names[U.normalize(it.title)] = true;
      });
      delete names[''];
      for (var id in channels) if (channels.hasOwnProperty(id) && names[U.normalize(channels[id].name)]) wanted[id] = true;
      return wanted;
    }
    // Keep past programmes as far back as the longest catch-up archive (max 7 days), else 6 hours.
    var cuDays = 0;
    catalog.kinds.live.forEach(function (it) { if (it.catchupDays > cuDays) cuDays = it.catchupDays; });
    var from = Date.now() - (cuDays ? Math.min(7, cuDays) * 86400000 : 6 * 3600000);
    cache.get('epg', function (e, snap) {
      if (snap && snap.updated && Date.now() - snap.updated < maxAgeMs && snap.key === urls.join('|')) return cb(null, new XMLTV.Guide(snap), true);
      var merged = { channels: {}, programmes: {}, updated: Date.now(), key: urls.join('|') };
      var i = 0, got = false;
      (function next() {
        if (i >= urls.length) {
          if (!got) return cb(snap ? null : httpError('epg_unavailable'), snap ? new XMLTV.Guide(snap) : new XMLTV.Guide(null), true);
          cache.set('epg', merged);
          return cb(null, new XMLTV.Guide(merged), false);
        }
        var url = urls[i++];
        if (/\.gz($|\?)/i.test(url)) return next(); // compressed guides are not supported by older TV engines
        getText(url, { timeout: 90000 }, function (err, text) {
          if (!err && text) {
            var g = XMLTV.parse(text, { select: select, from: from });
            for (var c in g.channels) if (g.channels.hasOwnProperty(c) && !merged.channels[c]) merged.channels[c] = g.channels[c];
            for (var p in g.programmes) if (g.programmes.hasOwnProperty(p) && !merged.programmes[p]) merged.programmes[p] = g.programmes[p];
            got = got || g.count > 0;
          }
          next();
        });
      })();
    });
  }

  var api = { getText: getText, getJson: getJson, validate: validate, migrateLegacy: migrateLegacy, loadSource: loadSource,
    loadAll: loadAll, test: test, loadEpg: loadEpg, insecure: insecure, hostOf: hostOf };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.sources = api; }
})(this);
