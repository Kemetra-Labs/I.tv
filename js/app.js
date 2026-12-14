/*
 * I.tv application shell: boot, data loading, navigation stack, nav rail, key dispatch, playback glue.
 * ES5 for older TV engines (webOS 3+ / Chromium 38, Tizen 2017+ / Chromium 47).
 */
(function (root) {
  'use strict';
  var ITV = root.ITV, U = ITV.util, D = ITV.dom, UI = ITV.ui, I18N = ITV.i18n, t = I18N.t;
  var P = ITV.platform;
  var VERSION = '1.0.0'; // keep in step with appinfo.json and tizen/config.xml
  var $ = function (id) { return document.getElementById(id); };

  var app = {
    version: VERSION,
    t: t,
    store: root.Store,
    cache: new ITV.storage.Cache('itv-cache'),
    lib: null,
    catalog: new ITV.catalog.Catalog([]),
    guide: new ITV.xmltv.Guide(null),
    sources: [],
    status: {},
    engine: null,
    stack: [],
    screens: {},
    zone: 'content',   // 'rail' | 'content'
    railIdx: 0,
    loading: false,
    liveContext: null  // channel list the player zaps through
  };
  ITV.app = app;

  /* ---------------- toast & busy overlay ---------------- */
  var toastTimer;
  app.toast = function (msg, ms) {
    var el = $('toast');
    el.textContent = msg;
    D.dirAuto(el, msg);
    el.className = 'toast show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, ms || 2800);
  };
  app.busy = function (on, text) {
    $('busy').className = on ? 'busy show' : 'busy';
    if (text) $('busyText').textContent = text;
  };

  /* ---------------- navigation ---------------- */
  var ROOTS = ['home', 'live', 'movies', 'series', 'search', 'mylist', 'settings'];

  function railItems() {
    var list = ROOTS.slice(0, 4);
    if (app.catalog.topics.sports && app.catalog.topics.sports.length) list.push('sports');
    if (app.catalog.topics.kids && app.catalog.topics.kids.length) list.push('kids');
    return list.concat(['search', 'mylist', 'settings']);
  }
  var ICONS = { home: '⌂', live: '◉', movies: '▣', series: '▤', sports: '⚽', kids: '★', search: '⌕', mylist: '♡', settings: '⚙' };

  function renderRail() {
    var rail = $('rail');
    D.clear(rail);
    var brand = D.h('div', 'rail-brand');
    brand.appendChild(document.createTextNode('I'));
    brand.appendChild(D.h('span', '', '.'));
    brand.appendChild(document.createTextNode('tv'));
    rail.appendChild(brand);
    var items = railItems();
    var cur = app.top() ? app.top().name : '';
    for (var i = 0; i < items.length; i++) {
      var id = items[i];
      var it = D.h('div', 'rail-item' + (app.zone === 'rail' && i === app.railIdx ? ' focused' : '') + (railId(cur, app.top()) === id ? ' current' : ''));
      it.appendChild(D.h('span', 'rail-icon', ICONS[id] || '•'));
      it.appendChild(D.h('span', 'rail-label', t('nav.' + id)));
      it.setAttribute('data-i', i);
      rail.appendChild(it);
    }
    rail.className = 'rail' + (app.zone === 'rail' ? ' open' : '') + (app.top() && app.top().root ? '' : ' hidden');
    var clock = D.h('div', 'rail-clock', U.formatTime(Date.now()));
    rail.appendChild(clock);
  }
  function railId(name, scr) { return name === 'collection' && scr && scr.params ? scr.params.topic : name; }

  app.top = function () { return app.stack[app.stack.length - 1] || null; };

  function screen(name) {
    if (!app.screens[name]) {
      var s = ITV.screens[name](app);
      s.name = name;
      s.root = ROOTS.indexOf(name) >= 0 || name === 'collection';
      s.el.className += ' screen hidden';
      $('stage').appendChild(s.el);
      app.screens[name] = s;
    }
    return app.screens[name];
  }

  function show(s, params, isBack) {
    var prev = app.top();
    if (prev && prev !== s) { prev.el.className = prev.el.className.replace(/ ?\bhidden\b/g, '') + ' hidden'; if (prev.leave) prev.leave(s.name); }
    s.el.className = s.el.className.replace(/ ?\bhidden\b/g, '');
    s.params = params || s.params || {};
    app.zone = 'content';
    s.enter(s.params, !!isBack);
    renderRail();
  }

  // go(name, params): push a screen. Root destinations replace the stack (one level, like a TV app).
  app.go = function (name, params) {
    var s = screen(name);
    var prev = app.top();
    if (s.root) app.stack = [];
    else {
      // Screens are single instances: going to one already in the stack returns to it
      // (player -> guide -> player) instead of stacking a second, stale copy.
      var at = app.stack.indexOf(s);
      if (at >= 0) app.stack.length = at;
    }
    app.stack.push(s);
    if (prev && prev !== s) { prev.el.className = prev.el.className.replace(/ ?\bhidden\b/g, '') + ' hidden'; if (prev.leave) prev.leave(name); }
    show(s, params, false);
  };

  app.back = function () {
    if (UI.modalOpen()) { UI.closeModal(); return; }
    var cur = app.top();
    if (app.stack.length > 1) {
      app.stack.pop();
      cur.el.className += ' hidden';
      if (cur.leave) cur.leave(app.top().name);
      show(app.top(), app.top().params, true);
      return;
    }
    if (cur && cur.name !== 'home' && app.catalog.count()) { app.go('home'); return; }
    if (app.zone !== 'rail' && cur && cur.root) { focusRail(); return; }
    UI.confirm(t('exit.confirm'), function () { app.lib.flush(); app.engine.stop(); P.exit(); });
  };

  function focusRail() {
    var items = railItems(), cur = app.top();
    app.railIdx = Math.max(0, items.indexOf(railId(cur ? cur.name : 'home', cur)));
    app.zone = 'rail';
    if (cur && cur.blur) cur.blur();
    renderRail();
  }
  function focusContent() {
    app.zone = 'content';
    var cur = app.top();
    if (cur && cur.focus) cur.focus();
    renderRail();
  }
  app.focusRail = focusRail;

  function railKey(k) {
    var items = railItems(), d = UI.hdir(k);
    if (k === 'UP') app.railIdx = Math.max(0, app.railIdx - 1);
    else if (k === 'DOWN') app.railIdx = Math.min(items.length - 1, app.railIdx + 1);
    else if (k === 'OK' || d > 0) {
      var id = items[app.railIdx], cur = app.top();
      if (railId(cur ? cur.name : '', cur) === id) { focusContent(); return true; }
      if (id === 'sports' || id === 'kids') app.go('collection', { topic: id });
      else app.go(id);
      return true;
    } else if (k === 'BACK') {
      // Back from the rail of the home screen asks to exit; elsewhere it returns to the content.
      var top = app.top();
      if (app.stack.length <= 1 && (!top || top.name === 'home' || !app.catalog.count())) app.back();
      else if (top && top.root && top.name !== 'home') app.go('home');
      else focusContent();
      return true;
    }
    else return false;
    renderRail();
    return true;
  }

  /* ---------------- playback glue ---------------- */

  // play(item, {startAt, context: [channels], restart})
  app.play = function (item, opts) {
    opts = opts || {};
    if (!item || !item.url) { app.toast(t('detail.unavailable')); return; }
    if (item.kind === 'live') app.liveContext = opts.context || app.liveContext || app.visibleLive();
    var startAt = opts.startAt != null ? opts.startAt : (opts.restart ? 0 : app.lib.resumePosition(item.id));
    app.lib.addHistory(item);
    app.go('player', { item: item, startAt: startAt, urls: opts.urls, catchup: opts.catchup });
  };

  // openItem: what OK on a card does.
  app.openItem = function (item, opts) {
    if (!item) return;
    if (item.kind === 'episode') {
      var series = app.catalog.get(item.seriesId);
      if (opts && opts.direct && item.url) return app.play(item, opts);
      // Xtream episodes only exist once the series info is loaded; the detail page loads it and
      // (for Continue Watching) then starts the episode.
      if (series) return app.go('detail', { item: series, episodeId: item.id, autoplay: !!(opts && opts.direct && !item.url) });
    }
    if (item.unavailable) { app.toast(t('detail.unavailable')); return; }
    if (item.kind === 'live') return app.play(item, opts);
    if (item.kind === 'episode') return app.play(item, opts);
    app.go('detail', { item: item });
  };

  /* Catch-up (Xtream archive only, and only when the channel advertises it). */
  // Fingerprint of what a source's stream URLs are built from (never stored or shown).
  app.sourceSig = function (src) { return U.hash([src.type, src.server || src.url || '', src.user || '', src.pass || '', src.liveFormat || ''].join('|')); };
  app.sourceOf = function (item) {
    for (var i = 0; i < app.sources.length; i++) if (app.sources[i].id === item.sourceId) return app.sources[i];
    return null;
  };
  app.canCatchup = function (ch, prog) {
    if (!ch || !prog || !ch.catchupDays || !ch.pid) return false;
    var src = app.sourceOf(ch);
    return !!src && src.type === 'xtream' && prog.start < Date.now() && prog.start > Date.now() - ch.catchupDays * 86400000;
  };
  app.catchupItem = function (ch, prog) {
    var src = app.sourceOf(ch), st = app.status[src.id], tz = st && st.info ? st.info.serverTz : '';
    var end = Math.min(prog.stop, Date.now());
    var url = ITV.xtream.timeshiftUrl(src, ch.pid, ITV.xtream.serverWall(prog.start, tz), Math.max(1, (end - prog.start) / 60000));
    return { id: ch.id + ':cu:' + prog.start, kind: 'catchup', title: ch.title + ' \u00B7 ' + prog.title, logo: ch.logo, url: url, group: ch.group, catchupOf: ch.id };
  };

  app.toggleFavorite = function (item) {
    if (!item || item.unavailable) return;
    app.toast(app.lib.toggleFavorite(item.id) ? t('toast.favAdded') : t('toast.favRemoved'));
  };
  app.toggleWatchlist = function (item) {
    if (!item || item.unavailable || item.kind === 'live') return app.toggleFavorite(item);
    var target = item.kind === 'episode' ? (app.catalog.get(item.seriesId) || item) : item;
    app.toast(app.lib.toggleWatchlist(target.id) ? t('toast.listAdded') : t('toast.listRemoved'));
  };

  // Continue-watching entries resolved against the current catalog (missing ones flagged unavailable).
  app.continueItems = function () {
    return app.lib.continueWatching().map(function (e) {
      var it = app.catalog.get(e.id);
      if (it) return it;
      // An episode whose series is still listed is resolvable (its episode list loads on demand).
      var resolvable = e.kind === 'episode' && e.seriesId && app.catalog.get(e.seriesId);
      return { id: e.id, kind: e.kind, title: e.title, logo: e.logo, unavailable: !resolvable, seriesId: e.seriesId };
    });
  };
  app.subtitleFor = function (item) {
    if (item.kind === 'episode') {
      var s = app.catalog.get(item.seriesId);
      return t('detail.epShort', { s: item.season || '?', e: item.episode || '?' }) + (s ? ' · ' + s.title : '');
    }
    if (item.kind === 'live') {
      var nn = app.guide.nowNext(item);
      return nn.now ? nn.now.title : (item.group || '');
    }
    if (item.year) return String(item.year);
    return '';
  };

  // Hidden categories, plus (when "Hide adult" is on) adult-named categories, categories whose
  // titles the provider all flags as adult, and the __adult marker that hides single flagged titles.
  app.hidden = function () {
    var h = app.lib.data.hidden;
    if (!app.lib.pref('hideAdult')) return h;
    var out = U.extend({}, h);
    ['live', 'movie', 'series'].forEach(function (k) {
      app.catalog.groups[k].forEach(function (g) { if (/(\b(adult|xxx|porn)|18\+|\u0644\u0644\u0643\u0628\u0627\u0631)/i.test(g.name)) out[k + '|' + g.name] = 1; });
    });
    U.extend(out, app.catalog.adultGroups);
    out.__adult = 1;
    return out;
  };
  app.isHidden = function (it, h) { return ITV.catalog.isHidden(it, h || app.hidden()); };
  // Live channels the user can see: zapping and number entry never reach hidden or adult ones.
  app.visibleLive = function () { var h = app.hidden(); return app.catalog.kinds.live.filter(function (c) { return !ITV.catalog.isHidden(c, h); }); };

  /* ---------------- data loading ---------------- */

  function saveSources() { app.store.set('sources', app.sources); }
  app.saveSources = saveSources;

  function buildCatalog(items) {
    var t0 = Date.now(), old = app.catalog, loaded = [];
    // Keep series episode lists that were loaded on demand (Xtream) across a refresh.
    if (old && old.kinds) old.kinds.series.forEach(function (sr) { if (sr._details && sr.seasons && sr._sig) loaded.push(sr); });
    app.catalog = new ITV.catalog.Catalog(items);
    loaded.forEach(function (sr) {
      var cur = app.catalog.get(sr.id), src = cur && app.sourceOf(cur);
      // Only while the source's server and login are unchanged: the episode URLs embed them.
      if (!cur || cur.seasons || !src || app.sourceSig(src) !== sr._sig) return;
      ['plot', 'genre', 'cast', 'director', 'backdrop', 'year'].forEach(function (k) { if (sr[k] && !cur[k]) cur[k] = sr[k]; });
      app.catalog.attachSeasons(cur, sr.seasons);
      cur._sig = sr._sig; // _details stays unset, so opening the series fetches the current list
    });
    app.perf = { catalogMs: Date.now() - t0, items: app.catalog.count() };
    migrateV1();
  }

  // v1.0 stored favorites/recent channels by stream URL. Map them to stable ids once.
  function migrateV1() {
    var oldFav = app.store.get('favorites', null), oldRecent = app.store.get('recent', null);
    if (!oldFav && !oldRecent) return;
    var byUrl = {};
    app.catalog.kinds.live.forEach(function (c) { byUrl[c.url] = c.id; });
    (oldFav || []).forEach(function (u) { if (byUrl[u]) app.lib.data.favorites[byUrl[u]] = Date.now(); });
    app.lib.data.recentLive = (oldRecent || []).map(function (u) { return byUrl[u]; }).filter(Boolean).concat(app.lib.data.recentLive).slice(0, 30);
    app.lib.touch('favorites'); app.lib.touch('recentLive'); app.lib.flush();
    app.store.remove('favorites'); app.store.remove('recent');
  }

  // refresh({cacheOnly, quiet}, done)
  app.refresh = function (opts, done) {
    opts = opts || {};
    // A request made while another load runs is done right after it (the latest request wins).
    if (app.loading) { app.pendingRefresh = { opts: opts, done: done }; if (!opts.quiet) app.busy(true, t('setup.loading')); return; }
    app.loading = true;
    if (!opts.quiet) app.busy(true, t('setup.loading'));
    ITV.sources.loadAll(app.sources, app.cache, {
      cacheOnly: opts.cacheOnly,
      progress: function (s, step) { if (!opts.quiet) app.busy(true, t('setup.loadingStep', { s: s.name, k: step === 'start' ? '…' : t('nav.' + (step === 'live' ? 'live' : step === 'movie' ? 'movies' : 'series')) })); }
    }, function (err, res) {
      app.loading = false;
      app.busy(false);
      app.status = res.status;
      var now = Date.now();
      app.sources.forEach(function (s) { var st = res.status[s.id]; if (st && st.ok) s.lastRefresh = now; });
      saveSources();
      buildCatalog(res.items);
      loadGuide(res.epgUrls, !!opts.cacheOnly);
      if (!opts.quiet && !opts.cacheOnly) app.toast(t('toast.loaded', { n: app.catalog.count() }));
      if (done) done(res);
      refreshScreens();
      var next = app.pendingRefresh;
      if (next) { app.pendingRefresh = null; app.refresh(next.opts, next.done); }
    });
  };

  function loadGuide(urls, cacheFirst) {
    if (!urls.length) { app.guide = new ITV.xmltv.Guide(null); return; }
    ITV.sources.loadEpg(urls, app.catalog, app.cache, cacheFirst ? 24 * 3600000 : 6 * 3600000, function (err, guide) {
      if (guide) { app.guide = guide; refreshScreens(true); }
    });
  }
  app.loadGuide = loadGuide;

  function refreshScreens(guideOnly) {
    for (var k in app.screens) if (app.screens.hasOwnProperty(k) && app.screens[k].dataChanged) {
      if (!guideOnly || app.screens[k].guideAware) app.screens[k].dataChanged(guideOnly);
    }
    renderRail();
  }
  app.refreshScreens = refreshScreens;

  function autoRefreshDue() {
    var hours = app.lib.pref('refreshHours');
    if (!hours) return false;
    var oldest = Infinity;
    app.sources.forEach(function (s) { oldest = Math.min(oldest, s.lastRefresh || 0); });
    return Date.now() - oldest > hours * 3600000;
  }

  /* ---------------- input ---------------- */
  function onKey(e) {
    var k = P.keyOf(e);
    if (!k) return;
    var handled = dispatch(k);
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  function dispatch(k) {
    if (UI.modalOpen()) return UI.modalKey(k);
    var cur = app.top();
    if (!cur) return false;
    if (cur.name === 'player') { if (!cur.key(k)) { if (k === 'BACK') app.back(); } return true; }
    if (app.zone === 'rail') return railKey(k);
    if (cur.key(k)) return true;
    // While a text field has focus, unhandled LEFT/RIGHT move its cursor.
    var ae = document.activeElement;
    if ((k === 'LEFT' || k === 'RIGHT') && ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return false;
    if (k === 'BACK') { app.back(); return true; }
    if (cur.root && UI.hdir(k) < 0) { focusRail(); return true; }
    if (k === 'GREEN' && cur.name !== 'search' && cur.name !== 'source') { app.go('search'); return true; }
    return k === 'UP' || k === 'DOWN' || k === 'LEFT' || k === 'RIGHT';
  }
  app.dispatch = dispatch;

  function onClick(e) {
    var tgt = e.target;
    if (UI.modalOpen()) return;
    var rail = $('rail');
    var n = tgt;
    while (n && n !== document.body) {
      if (n === rail) {
        var x = tgt; while (x && x !== rail && !x.getAttribute('data-i')) x = x.parentNode;
        if (x && x !== rail) { app.zone = 'rail'; app.railIdx = +x.getAttribute('data-i'); railKey('OK'); }
        return;
      }
      n = n.parentNode;
    }
    var cur = app.top();
    if (cur && cur.click) { if (app.zone === 'rail') focusContent(); cur.click(tgt); }
  }

  function onWheel(e) { dispatch(e.deltaY > 0 ? 'DOWN' : 'UP'); }

  /* ---------------- boot ---------------- */
  function boot() {
    P.registerKeys();
    app.lib = new ITV.library.Library(app.store, 'default');
    I18N.setLang(app.lib.pref('lang') || I18N.detect());
    document.body.className = 'platform-' + P.name;

    app.engine = new ITV.player.Engine(P.createAdapter($('video'), $('avplay')));
    app.engine.setAspect(app.lib.pref('aspect'));
    app.engine.on('progress', function (pos, dur) { if (app.engine.item) app.lib.saveProgress(app.engine.item, pos, dur); });

    document.addEventListener('keydown', onKey, true);
    document.addEventListener('click', onClick);
    document.addEventListener('wheel', onWheel);
    P.lifecycle(function () {
      app.engine.suspend();
      app.lib.flush();
    }, function () {
      var cur = app.top();
      if (cur && cur.name === 'player') app.engine.restore();
      else if (cur && cur.resumed) cur.resumed();
    });
    root.addEventListener('beforeunload', function () { app.lib.flush(); });
    setInterval(function () { var c = document.querySelector('.rail-clock'); if (c) c.textContent = U.formatTime(Date.now()); }, 20000);

    // Sources (migrating the v1.0 single-source setting).
    app.sources = app.store.get('sources', null);
    if (!app.sources) {
      app.sources = ITV.sources.migrateLegacy(app.store.get('source', null));
      saveSources();
      app.store.remove('source');
    }
    if (!app.sources.length) { app.go('welcome'); return; }

    // Show the cached catalog immediately, then refresh from the network if it is stale.
    app.refresh({ cacheOnly: true, quiet: true }, function (res) {
      var anyCache = false;
      for (var k in res.status) if (res.status.hasOwnProperty(k) && res.status[k].count) anyCache = true;
      app.go('home');
      if (!anyCache) app.refresh({});
      else if (autoRefreshDue()) app.refresh({ quiet: true });
    });
  }

  document.addEventListener('DOMContentLoaded', boot);
})(this);
