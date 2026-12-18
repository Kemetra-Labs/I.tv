/*
 * Health Center (Settings > Health Center): what works and what does not, from the local diagnostics
 * recorder (js/core/health.js), with one action per problem, and a sanitized report shown on screen
 * (TVs have no clipboard; desktop browsers can also download it).
 * Zones: 'btns' (Refresh now, Clear diagnostics) · 'sec' (sections) · 'rows' · 'panel' (report text).
 * Source names are shown here because they are the user's own, on their own TV; the report never has them.
 */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, U = ITV.util, I18N = ITV.i18n, t = I18N.t;
  var SECTIONS = ['sources', 'guide', 'playback', 'app', 'report'];
  var CLASSES = ['network', 'timeout', 'unsupported', 'unavailable', 'init', 'offline'];

  function ago(ms) {
    if (!ms) return t('health.never');
    var m = Math.max(0, Math.round((Date.now() - ms) / 60000));
    if (m < 1) return t('health.justNow');
    if (m < 60) return t('health.minAgo', { n: m });
    if (m < 48 * 60) return t('health.hAgo', { n: Math.round(m / 60) });
    // Arabic counts: 2 -> dual, 3-10 -> plural, 11+ -> singular accusative (English is the same for all).
    var d = Math.round(m / 1440);
    return t(d === 2 ? 'health.dAgo2' : d <= 10 ? 'health.dAgoFew' : 'health.dAgo', { n: d });
  }
  // Latin numbers and units stay left-to-right inside Arabic text (LRE … PDF, like U.timeRange).
  function ltr(s) { return '‪' + s + '‬'; }
  // Units come from i18n (Arabic has its own); only the number is kept left-to-right.
  function unit(k, n) { return t('unit.' + k, { n: ltr(String(n)) }); }
  function dur(ms) { return ms >= 10000 ? unit('s', Math.round(ms / 1000)) : ms >= 1000 ? unit('s', (ms / 1000).toFixed(1)) : unit('ms', Math.round(ms)); }
  function bytes(n) { return n >= 1073741824 ? unit('gb', (n / 1073741824).toFixed(1)) : n >= 1048576 ? unit('mb', (n / 1048576).toFixed(1)) : unit('kb', Math.max(1, Math.round(n / 1024))); }
  function yesNo(b) { return b ? t('common.yes') : t('common.no'); }
  function typeName(s) { return s.type === 'xtream' ? 'Xtream' : s.type === 'demo' ? 'Demo' : 'M3U'; }

  ITV.screens.health = function (app) {
    var P = ITV.platform;
    var el = D.h('div', 'scr scr-settings scr-health');
    var head = D.h('div', 'browse-title', t('health.title'));
    var btnEl = D.h('div', 'health-actions');
    var secEl = D.h('div', 'set-sections'), rowsEl = D.h('div', 'set-rows');
    var panel = D.h('div', 'health-report');
    panel.setAttribute('dir', 'ltr');
    el.appendChild(head); el.appendChild(btnEl); el.appendChild(secEl); el.appendChild(rowsEl); el.appendChild(panel);
    var zone = 'sec', viewing = false, measuring = false;

    var buttons = new UI.Buttons(btnEl);
    var sections = new UI.VList(secEl, {
      rowH: 84, height: 840,
      render: function (s) {
        var n = countFor(s);
        var e = D.h('div', 'set-sec', t('health.' + s));
        if (n) e.appendChild(D.h('span', 'health-badge', String(n)));
        return e;
      },
      onFocus: function () { fill(0); },
      onSelect: function () { if (rows.items.length) setZone('rows'); }
    });
    // Rows here can carry a two-line note (a problem and what to do about it): taller than Settings rows.
    var rows = new UI.VList(rowsEl, {
      rowH: 140, height: 860,
      render: function (r) {
        var noValue = r.value == null || r.value === '';
        var e = D.h('div', 'set-row' + (r.info ? ' info' : '') + (r.sev ? ' problem sev-' + r.sev : '') + (noValue ? ' wide' : ''));
        e.appendChild(D.dirAuto(D.h('span', 'set-label', r.label), r.label));
        if (!noValue) e.appendChild(D.dirAuto(D.h('span', 'set-value', String(r.value)), String(r.value)));
        if (r.note) e.appendChild(D.dirAuto(D.h('div', 'set-note', r.note), r.note));
        return e;
      },
      onSelect: function (r) { if (r.action) r.action(); }
    });

    // Lane F3: read-only Display facts (js/core/displayfacts.js, loaded with this screen). Collected once per
    // visit (the async platform answers redraw when they land); nothing is stored and nothing changes.
    var dfacts = null;
    function readDisplayFacts() {
      var DF = ITV.displayfacts;
      if (!DF) return;
      dfacts = DF.collectAsync({ root: root, ceilings: app.visualCeilings ? app.visualCeilings() : null }, function (f) { dfacts = f; redraw(); });
    }
    function displayRows(out) {
      if (!dfacts) return;
      out.push({ label: t('health.df'), note: t('health.dfNote'), info: true });
      ITV.displayfacts.describe(dfacts).forEach(function (d) {
        var v = d.value;
        var asyncKey = d.key === 'webosUhd' || d.key === 'webosUhd8K' || d.key === 'tizenDisplay';
        var text = v === true ? t('common.yes') : v === false ? t('common.no')
          : v === null ? (dfacts.pending && asyncKey ? t('health.dfChecking') : t('health.dfNone')) : ltr(v);
        out.push({ label: t('health.df.' + d.key), value: text, info: true });
      });
    }
    function H() { if (app.finishGuideStats) app.finishGuideStats(); return app.health || null; } // counts still pending are done now (TV-5)
    function ctx() {
      var caps = {};
      try { caps = ITV.caps.probe(); } catch (e) { caps = {}; }
      return { version: app.version, platform: P.info(), caps: caps, gzip: ITV.sources.gzipSupport(),
        sources: app.sourcesForHealth ? app.sourcesForHealth() : app.sources, epgUrls: (app.epgUrls || []).length, guideAt: app.guideAt || 0, now: Date.now(), tmdb: app.tmdbState ? app.tmdbState() : 'off',
        visual: app.visualCap ? app.visualCap() : null, epgUnresolved: app.epgUnresolved ? app.epgUnresolved() : 0 };
    }
    function problems() { var h = H(); return (h && h.problems(ctx())) || []; }
    function countFor(sec) {
      var n = 0, list = problems();
      for (var i = 0; i < list.length; i++) if (list[i].section === sec && list[i].sev !== 'info') n++;
      return n;
    }
    function sourceById(id) { for (var i = 0; i < app.sources.length; i++) if (app.sources[i].id === id) return app.sources[i]; return null; }
    function editSource(s) { if (s && s.type !== 'demo') app.requirePin(function () { app.go('source', { source: s }); }); }

    // The saved guide is never deleted first: if the guide host is down, the working guide stays.
    function refreshNow() {
      if (!app.sources.length) { app.toast(t('health.noSources')); return; }
      app.refresh({ forceGuide: true }, function () { measureCache(true); redraw(); });
    }
    function refreshGuide() {
      if (!app.epgUrls || !app.epgUrls.length || app.guideLoading) return;
      app.loadGuide(app.epgUrls, false, true);
      redraw();
    }
    function resetEpgMap() { if (ITV.epgMapUI) ITV.epgMapUI.reset(app, redraw); }
    function clearAll() {
      UI.confirm(t('health.clearConfirm'), function () {
        var h = H(); if (h) h.clear();
        app.toast(t('health.cleared'));
        measureCache(true);
        redraw();
      }, t('health.clear'), { safe: true });
    }

    // Storage: the engine's own estimate where it has one, else what I.tv itself wrote (approximate).
    function measureCache(force) {
      var h = H();
      if (!h || measuring) return;
      var c = h.d.cache;
      if (!force && c && Date.now() - c.at < 60000) return;
      measuring = true;
      var HL = ITV.health, approx = { method: 'approx', localBytes: 0, catalogBytes: 0, guideBytes: 0 };
      try { approx.localBytes = root.localStorage ? HL.localBytes(root.localStorage) : 0; } catch (e) { approx.localBytes = 0; }
      approx.catalogBytes = HL.approxBytes(app.catalog.items, 300);
      var gl = [], pr = app.guide.programmes;
      for (var k in pr) if (pr.hasOwnProperty(k)) gl.push(pr[k]);
      approx.guideBytes = HL.approxBytes(gl, 100);
      HL.estimate(root.navigator, function (est) {
        measuring = false;
        if (est) { approx.method = 'estimate'; approx.usage = est.usage; approx.quota = est.quota; }
        h.cacheUsage(approx);
        if (app.top() && app.top().name === 'health') redraw();
      });
    }

    function problemRow(p) {
      var r = { sev: p.sev, label: '', note: '' }, src = p.source ? sourceById(p.source) : null, sname = src ? src.name : '';
      switch (p.code) {
        case 'srcAuth': r.label = t('health.p.srcAuth', { s: sname }); r.note = I18N.srcError(p.params.e) + '  ' + t('health.a.checkLogin'); r.action = function () { editSource(src); }; break;
        case 'srcFailing': r.label = t('health.p.srcFailing', { s: sname }); r.note = I18N.srcError(p.params.e) + '  ' + t('health.a.refresh'); r.action = refreshNow; break;
        case 'srcCached': r.label = t('health.p.srcCached', { s: sname }); r.note = I18N.srcError(p.params.e) + '  ' + t('health.a.refresh'); r.action = refreshNow; break;
        case 'guideGz': r.label = t('health.p.guideGz'); r.note = t('health.a.guideGz'); break;
        case 'guideOld': r.label = I18N.plural('health.p.guideOld', p.params.h, { h: p.params.h }); r.note = t('health.a.refreshGuide'); r.action = refreshGuide; break;
        case 'guideMissing': r.label = t('health.p.guideMissing'); r.note = t('health.a.refreshGuide'); r.action = refreshGuide; break;
        case 'epgMap': r.label = I18N.plural('health.p.epgMap', p.params.n); r.note = t('health.a.epgMap'); break;
        case 'guideMatch': r.label = t('health.p.guideMatch', { p: p.params.p }); r.note = t('health.a.guideMatch'); break;
        case 'liveHls': r.label = t('health.p.liveHls', { s: sname }); r.note = t('health.a.liveHls'); r.action = function () { editSource(src); }; break;
        case 'liveFormat': r.label = t('health.p.liveFormat', { s: sname, c: p.params.c, n: p.params.n }); r.note = t('health.a.liveFormat', { f: p.params.f }); r.action = function () { editSource(src); }; break;
        case 'playNetwork': r.label = I18N.plural('health.p.playNetwork', p.params.n); r.note = t('health.a.playNetwork'); break;
        case 'playOffline': r.label = I18N.plural('health.p.playOffline', p.params.n); r.note = t('health.a.playOffline'); break;
        case 'slowStart': r.label = t('health.p.slowStart', { s: p.params.s }); r.note = t('health.a.slowStart'); break;
        case 'storageFull': r.label = t('health.p.storageFull', { p: p.params.p }); r.note = t('health.a.storageFull'); break;
        case 'tmdbAuth': r.label = t('health.p.tmdbAuth'); r.note = t('health.a.tmdbAuth'); r.action = function () { app.go('settings', { section: 'library', focus: 'tmdbKey', returnTo: 'health' }); }; break;
        case 'tmdbRate': r.label = t('health.p.tmdbRate'); r.note = t('health.a.tmdbRate'); break;
        case 'tmdbOffline': r.label = t('health.p.tmdbOffline'); r.note = t('health.a.tmdbOffline'); break;
        default: return null;
      }
      return r;
    }

    // Lane G1b: catalog changes at the last whole refresh (js/core/catchanges.js), gated for this profile by the app.
    function changeRows(out) {
      var c = app.catChangesSummary ? app.catChangesSummary() : null;
      if (!c) { if (app.loadCatChanges) app.loadCatChanges(function () { if (app.catChanges()) redraw(); }); return; }
      out.push({ label: t('chg.title'), value: c.at ? ago(c.at) : t('chg.notYet'), note: t(c.at ? 'chg.note' : 'chg.notYetNote'), info: true });
      [['n', 'chg.firstSeen'], ['b', 'chg.back'], ['u', 'chg.updated'], ['v', 'chg.version'], ['g', 'chg.gone']].forEach(function (x) {
        var n = c.counts[x[0]];
        if (n) out.push({ label: t(x[1]), value: ltr(I18N.formatCount(n) + ((x[0] === 'g' ? c.goneCapped : c.capped) ? '+' : '')), note: x[0] === 'g' ? t('chg.goneNote') : null, info: true });
      });
      c.savedBack.forEach(function (it) { out.push({ label: t('chg.savedBack', { t: it.title }), info: true }); });
      c.savedGone.forEach(function (g) { out.push({ label: t('chg.savedGone', { t: g.t }), note: t('chg.goneNote'), info: true }); });
      c.skipped.forEach(function (k) {
        var src = sourceById(k.sid);
        if (src) out.push({ label: t(k.w === 'suspect' ? 'chg.suspect' : k.w === 'arrivals' ? 'chg.arrivals' : 'chg.partial', { s: src.name, k: t('chg.kind.' + k.kind) }), info: true });
      });
    }
    function build(sec) {
      var h = H(), out = [];
      if (!h) return [{ label: t('health.unavailable'), info: true }];
      var s = h.summary(), probs = problems().filter(function (p) { return p.section === sec; });
      var srcProbs = {};
      probs.forEach(function (p) { if (sec === 'sources' && p.source) srcProbs[p.source] = p; else { var r = problemRow(p); if (r) out.push(r); } });
      if (sec === 'sources') {
        if (!app.sources.length) out.push({ label: t('health.noSources'), info: true });
        app.sources.forEach(function (src) {
          var r = s.sources[src.id] || {}, st = app.status[src.id] || {};
          var failing = r.lastError && r.lastErrorAt >= r.lastSuccess;
          var state = failing ? (r.fromCache ? t('health.cached') : t('health.failing')) : r.lastSuccess || st.ok ? t('health.ok') : st.fromCache ? t('health.cached') : t('health.unknown');
          var k = r.kinds || {}, n = (k.live || 0) + (k.movie || 0) + (k.series || 0);
          out.push({ label: src.name + '  ·  ' + typeName(src), value: state, info: !srcProbs[src.id],
            note: t('health.srcNote', { a: ago(r.lastAttempt), s: ago(r.lastSuccess || src.lastRefresh) }) + (n ? ' · ' + t('health.kinds', { l: I18N.formatCount(k.live || 0), m: I18N.formatCount(k.movie || 0), s: I18N.formatCount(k.series || 0) }) : ''),
            action: srcProbs[src.id] ? problemRow(srcProbs[src.id]).action : null });
          if (srcProbs[src.id]) out.push(problemRow(srcProbs[src.id]));
        });
        if (app.sources.length) changeRows(out);
      } else if (sec === 'guide') {
        var g = s.guide, urls = (app.epgUrls || []).length;
        if (!urls) out.push({ label: t('health.guideNoLink'), info: true });
        var at = Math.max(app.guideAt || 0, (g && g.at) || 0);
        out.push({ label: t('health.guideStatus'), value: app.guideLoading ? t('health.guideLoading') : at ? t('health.guideLoaded', { a: ago(at) }) : t('health.guideNotLoaded'), info: true });
        if (g) {
          out.push({ label: t('health.programmes'), value: ltr(I18N.formatCount(g.programmes)), info: true });
          out.push({ label: t('health.guideChannels'), value: ltr(I18N.formatCount(g.channels)), info: true });
          if (g.withEpgId || g.byName) out.push({ label: t('health.matched'), value: (I18N.rtl() ? '\u200F' : '') + t('health.matchedVal', { m: I18N.formatCount(g.matched), n: I18N.formatCount(g.withEpgId), p: g.withEpgId ? Math.round(100 * g.matched / g.withEpgId) : 0 }),
            note: t('health.matchedNote', { b: I18N.formatCount(g.byName) }), info: true });
          if (g.gzRead) out.push({ label: t('health.gzRead'), value: ltr(I18N.formatCount(g.gzRead)), info: true });
        }
        if (urls) out.push({ label: '↻ ' + t('health.refreshGuide'), action: refreshGuide });
        // Lane C3: the viewer's own guide matches. Only the ones that no longer check out get a row of their own.
        if (app.lib.epgMapCount() && !app.isKids()) {
          out.push({ label: t('health.epgManual'), value: t('health.epgManualVal', { n: ltr(I18N.formatCount(app.lib.epgMapCount())) }), note: t('health.epgManualNote'), info: true, action: resetEpgMap });
          app.epgReport().rows.forEach(function (row) {
            if (row.state === 'ok') return;
            out.push({ label: row.title || t('epg.goneTitle'), sev: 'warn', note: t('epg.s.' + row.state, { g: row.guideName, n: row.guideCurrent }),
              action: function () { ITV.epgMapUI.review(app, row, redraw); } });
          });
        }
      } else if (sec === 'playback') {
        var any = false;
        CLASSES.forEach(function (c) { if (s.play.fail[c]) { any = true; out.push({ label: t('health.cls.' + c), value: ltr(String(s.play.fail[c])), info: true }); } });
        if (!any) out.push({ label: t('health.noFailures'), info: true });
        out.push({ label: t('health.reconnects'), value: ltr(String(s.play.retries)), info: true });
        out.push({ label: t('health.switches'), value: ltr(String(s.play.nextSource)), info: true });
        out.push({ label: t('health.waits'), value: ltr(String(s.play.offlineWaits)), info: true });
        out.push({ label: t('health.buffering'), value: ltr(String(s.play.buffering)), info: true });
        out.push({ label: t('health.startMedian'), value: s.play.latencyN ? dur(s.play.latencyMedian) : t('health.notMeasured'),
          note: s.play.latencyN ? t('health.startNote', { n: s.play.latencyN }) : '', info: true });
        var wf = 0, wr = 0; s.days.forEach(function (d) { wf += d.fails; wr += d.retries; });
        out.push({ label: t('health.week'), value: t('health.weekVal', { f: wf, r: wr }), info: true });
      } else if (sec === 'app') {
        var pi = P.info(), caps = {};
        try { caps = ITV.caps.probe(); } catch (e) { caps = { types: {} }; }
        out.push({ label: t('health.version'), value: ITV.brand.NAME + ' ' + app.version, info: true });
        out.push({ label: t('health.platform'), value: ltr(pi.name + (pi.engine !== '?' ? ' · Chromium ' + pi.engine : '')), info: true });
        out.push({ label: t('health.player'), value: caps.avplay && P.isTizen ? t('health.playerAvplay') : t('health.playerHtml5'), info: true });
        var fm = ITV.caps.playable(caps);
        out.push({ label: t('set.caps'), value: fm.length ? '' : t('set.capsNone'), note: fm.length ? ltr(fm.join(' · ')) : '', info: true });
        out.push({ label: t('health.apis'), note: t('health.apisVal', { a: yesNo(caps.audioTracksApi), t: yesNo(caps.textTracksApi), m: yesNo(caps.mse) }), info: true });
        out.push({ label: t('health.gzip'), value: ITV.sources.gzipSupport() ? t('health.gzipYes') : t('health.gzipNo'), info: true });
        // Visual capability: detected/forced tier plus the last stored measurement.
        // Classification only -- no artwork ceiling has moved (js/core/visualcap.js).
        var vc = app.visualCap ? app.visualCap() : { tier: 'compat', detected: 'compat', override: 'auto', engine: 0 };
        out.push({ label: t('health.visualTier'),
          value: (vc.override === 'auto' ? t('visual.auto') + ' (' + t('visual.' + vc.tier) + ')' : t('visual.' + vc.override)) +
            (vc.engine ? ' · Chromium ' + vc.engine : ''), info: true });
        var vm = s.visual;
        if (!vm) out.push({ label: t('health.visualNone'), info: true });
        else {
          out.push({ label: t('health.visualKey'), info: true,
            value: vm.keyN ? t('health.visualKeyVal', { median: vm.keyMedian, p95: vm.keyP95, n: vm.keyN }) : t('health.notMeasured') });
          out.push({ label: t('health.visualFrames'), info: true,
            value: t('health.visualFramesVal', { dropped: vm.dropped, frames: vm.frames, longest: vm.longestFrame }) });
          out.push({ label: t('health.visualImages'), info: true, note: t('health.visualImagesNote'),
            value: t('health.visualImagesVal', { n: vm.images, w: vm.maxImageW, h: vm.maxImageH,
              mp: (vm.imagePixels / 1000000).toFixed(1) }) });
        }
        out.push({ label: t('health.visualMeasure'), note: t('health.visualMeasureNote'), action: function () {
          if (app.measureVisual && app.measureVisual('manual', function () {
            app.toast(t('health.visualDone'), 5000);
            redraw();
          })) app.toast(t('health.visualStarted'), 6000);
          else if (app.visualMeasuring && app.visualMeasuring()) app.toast(t('health.visualStarted'), 6000);
        } });
        displayRows(out);
        [['bootToHome', 'health.tHome'], ['bootToContent', 'health.tContent'], ['cacheRestore', 'health.tRestore'], ['catalogBuild', 'health.tBuild'],
          ['networkLoad', 'health.tNetwork'], ['guideLoad', 'health.tGuide'], ['scripts', 'health.tScripts']].forEach(function (x) {
          var tm = s.timings[x[0]];
          if (tm) out.push({ label: t(x[1]), value: dur(tm.last), note: tm.n > 1 ? t('health.timingNote', { m: dur(tm.median), n: tm.n }) : '', info: true });
        });
        var c = s.cache;
        if (!c) out.push({ label: t('health.storage'), value: t('health.measuring'), info: true });
        else {
          if (c.method === 'estimate') out.push({ label: t('health.storage'), info: true,
            // Each size stays left-to-right; a leading RLM keeps the Arabic sentence right-to-left (the value is dir=auto).
            value: c.quota ? (I18N.rtl() ? '\u200F' : '') + t('health.storageVal', { u: bytes(c.usage), q: bytes(c.quota) }) : bytes(c.usage) });
          out.push({ label: t('health.storageLocal'), value: bytes(c.localBytes), info: true });
          if (c.catalogBytes) out.push({ label: t('health.storageCatalog'), value: '≈ ' + bytes(c.catalogBytes), info: true });
          if (c.guideBytes) out.push({ label: t('health.storageGuide'), value: '≈ ' + bytes(c.guideBytes), info: true });
        }
        // Duplicate versions in the catalog (movies / series grouped on evidence; see js/core/catalog.js).
        out.push({ label: t('health.versions'), value: app.catalog.variantGroups ? t('set.versionsVal', { g: I18N.formatCount(app.catalog.variantGroups), n: I18N.formatCount(app.catalog.variantExtra) }) : '0', info: true });
        if (s.since) out.push({ label: t('health.since', { d: ltr(new Date(s.since).getFullYear() + '-' + U.pad2(new Date(s.since).getMonth() + 1) + '-' + U.pad2(new Date(s.since).getDate())) }), info: true });
      } else if (sec === 'report') {
        out.push({ label: t('health.viewing'), value: viewing ? t('common.on') : t('common.off'), note: t('health.viewingNote'), action: function () { viewing = !viewing; fill(rows.i); } });
        if (canDownload()) out.push({ label: t('health.download'), action: download });
        out.push({ label: t('health.reportNote'), info: true });
      }
      if (!out.length) out.push({ label: t('health.nothing'), info: true });
      return out;
    }

    function reportText() { var h = H(); return h ? JSON.stringify(h.report(ctx(), { viewing: viewing }), null, 2) : ''; }
    // Downloading a file only makes sense in a desktop browser; TV web apps have no download manager.
    function canDownload() {
      return P.name === 'browser' && typeof root.Blob === 'function' && !!(root.URL && root.URL.createObjectURL) && 'download' in document.createElement('a');
    }
    function download() {
      try {
        var blob = new root.Blob([reportText()], { type: 'application/json' }), url = root.URL.createObjectURL(blob);
        var a = document.createElement('a'); a.href = url; a.download = 'itv-diagnostics.json';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(function () { root.URL.revokeObjectURL(url); }, 1000);
        app.toast(t('health.downloaded'));
      } catch (e) { /* nothing to do: the report stays on screen */ }
    }

    function fill(keepIdx) {
      var sec = sections.current();
      el.className = el.className.replace(/ ?\bshow-report\b/g, '') + (sec === 'report' ? ' show-report' : '');
      rows.visible = sec === 'report' ? 3 : app.lib.pref('textSize') === 'large' ? 5 : 6;
      rows.setItems(build(sec), keepIdx);
      if (sec === 'report') { var top = panel.scrollTop; panel.textContent = reportText(); panel.scrollTop = top; }
      else panel.textContent = '';
    }
    function redraw() {
      if (!(app.top() && app.top().name === 'health')) return;
      buttons.set(buttons.list, true);
      sections.setItems(SECTIONS, sections.i);
      fill(rows.i);
      setZone(zone);
    }
    function setZone(z) {
      if (z === 'panel' && sections.current() !== 'report') z = 'rows';
      zone = z;
      buttons.setFocused(z === 'btns'); sections.setFocused(z === 'sec'); rows.setFocused(z === 'rows');
      panel.className = 'health-report' + (z === 'panel' ? ' focused' : '');
    }
    function scroll(d) { panel.scrollTop = Math.max(0, panel.scrollTop + d * 240); }

    return {
      el: el,
      guideAware: true,
      enter: function (p, isBack) {
        // Refresh now only when there is something to refresh (Sources says how to add one).
        var btns = [{ label: t('health.clear'), action: clearAll }];
        if (app.sources.length) btns.unshift({ label: '↻ ' + t('health.refreshNow'), action: refreshNow });
        buttons.set(btns);
        if (app.hz) app.hz('catalogCounts', app.catalog, app.sources); // titles per source and kind, counted only here
        if (!isBack) { sections.setItems(SECTIONS, 0); fill(0); setZone('sec'); panel.scrollTop = 0; }
        else { fill(rows.i); setZone(zone); }
        measureCache(false);
        if (!isBack) readDisplayFacts();
      },
      dataChanged: function () { redraw(); },
      focus: function () { setZone(zone); },
      blur: function () { buttons.setFocused(false); sections.setFocused(false); rows.setFocused(false); },
      key: function (k) {
        var d = UI.hdir(k);
        if (zone === 'btns') {
          if (k === 'DOWN' || k === 'BACK') { setZone('sec'); return true; }
          if (buttons.key(k)) return true;
          return k === 'UP' || k === 'LEFT' || k === 'RIGHT';
        }
        if (zone === 'sec') {
          if (k === 'UP' && sections.i === 0) { setZone('btns'); return true; }
          if (d > 0) { if (rows.items.length) setZone('rows'); return true; }
          return sections.key(k);
        }
        if (zone === 'panel') {
          if (k === 'UP') { if (panel.scrollTop <= 0) setZone('rows'); else scroll(-1); return true; }
          if (k === 'DOWN') { scroll(1); return true; }
          if (k === 'CH_UP' || k === 'CH_DOWN') { scroll(k === 'CH_DOWN' ? 3 : -3); return true; }
          if (d < 0 || k === 'BACK') { setZone('sec'); return true; }
          return true;
        }
        // rows
        if (k === 'UP' && rows.i === 0) { setZone('btns'); return true; }
        if (k === 'DOWN' && rows.i >= rows.items.length - 1 && sections.current() === 'report') { setZone('panel'); return true; }
        if (rows.key(k)) return true;
        if (d < 0 || k === 'BACK') { setZone('sec'); return true; }
        return k === 'UP' || k === 'DOWN';
      },
      click: function (tg) {
        var n = tg;
        while (n && n !== el) {
          if (n === btnEl) { setZone('btns'); return buttons.click(tg); }
          if (n === secEl) { setZone('sec'); return sections.click(tg); }
          if (n === rowsEl) { setZone('rows'); return rows.click(tg); }
          if (n === panel) { setZone('panel'); return true; }
          n = n.parentNode;
        }
      }
    };
  };
})(this);
