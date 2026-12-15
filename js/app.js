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

  // Health Center recorder (js/core/health.js). Diagnostics must never break the app: every call goes
  // through hz(), which does nothing without a recorder and swallows any error.
  app.health = null;
  function hz(method) {
    var h = app.health;
    if (!h || typeof h[method] !== 'function') return undefined;
    try { return h[method].apply(h, Array.prototype.slice.call(arguments, 1)); } catch (e) { return undefined; }
  }
  app.hz = hz;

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
    return list.concat(['search', 'mylist', 'settings', 'profiles']);
  }
  // Rail icons as inline SVG (24x24 paths): the same look on every TV, with no missing-glyph boxes in system fonts.
  var ICONS = {
    home: 'M12 3l9 7.5V21h-6.5v-6h-5v6H3V10.5z',
    live: 'M3 7h18v12H3zM5 9v8h14V9zM8 2l4 4 4-4 1.4 1.4L14.8 6H12z',
    movies: 'M4 4h16v16H4zM6 6v2h2V6zm10 0v2h2V6zM6 11v2h2v-2zm10 0v2h2v-2zM6 16v2h2v-2zm10 0v2h2v-2zM10 6v12h4V6z',
    series: 'M3 5h14v11H3zM5 7v7h10V7zM19 8h2v11H6v-2h13z',
    sports: 'M12 2a10 10 0 100 20 10 10 0 000-20zm0 3.2l2.9 2.1-1.1 3.4h-3.6L9.1 7.3zM5 9.4l2.4.7.9 3.6-2 2.4-2-.4A8 8 0 015 9.4zm14 0a8 8 0 01.7 6.3l-2 .4-2-2.4.9-3.6zM9.7 16.3h4.6l1.3 2.5a8 8 0 01-7.2 0z',
    kids: 'M12 2a6 6 0 016 6c0 4-3.5 7-6 8-2.5-1-6-4-6-8a6 6 0 016-6zm-1 15h2l1 5h-4z',
    search: 'M10 3a7 7 0 015.6 11.2l5.6 5.6-1.4 1.4-5.6-5.6A7 7 0 1110 3zm0 2a5 5 0 100 10 5 5 0 000-10z',
    mylist: 'M12 21l-1.4-1.3C5.4 15 2 12 2 8.3 2 5.3 4.4 3 7.4 3c1.7 0 3.4.8 4.6 2.1C13.2 3.8 14.9 3 16.6 3 19.6 3 22 5.3 22 8.3c0 3.7-3.4 6.7-8.6 11.4z',
    profiles: 'M12 3a4.5 4.5 0 110 9 4.5 4.5 0 010-9zm0 11c4.4 0 8 2.2 8 5v2H4v-2c0-2.8 3.6-5 8-5z',
    settings: 'M19.4 13a7.6 7.6 0 000-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 00-1.7-1L15 3h-4l-.3 2.9a7.4 7.4 0 00-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 000 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 001.7 1L11 21h4l.3-2.9a7.4 7.4 0 001.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 110-7 3.5 3.5 0 010 7z'
  };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  function icon(id) {
    var svg = document.createElementNS(SVG_NS, 'svg'), path = document.createElementNS(SVG_NS, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '36'); svg.setAttribute('height', '36');
    path.setAttribute('d', ICONS[id] || ICONS.home); path.setAttribute('fill', 'currentColor');
    svg.appendChild(path);
    return svg;
  }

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
      var ic = D.h('span', 'rail-icon'); ic.appendChild(icon(id)); it.appendChild(ic);
      var label = id === 'profiles' ? app.profileName(app.profile) : t('nav.' + id);
      it.appendChild(D.dirAuto(D.h('span', 'rail-label', label), label));
      it.setAttribute('data-i', i);
      rail.appendChild(it);
    }
    rail.className = 'rail' + (app.zone === 'rail' ? ' open' : '') + (app.top() && app.top().root ? '' : ' hidden');
    var clock = D.h('div', 'rail-clock', U.formatTime(Date.now()));
    rail.appendChild(clock);
    // A scrim dims the screen behind the open rail, so its labels never mix with the content.
    $('railScrim').className = 'rail-scrim' + (app.zone === 'rail' && app.top() && app.top().root ? ' show' : '');
  }
  // Moving inside the open rail only moves the focus class; the rail is rebuilt on screen changes only.
  function moveRailFocus() {
    var els = $('rail').querySelectorAll('.rail-item');
    for (var i = 0; i < els.length; i++) {
      var on = i === app.railIdx, has = / focused/.test(els[i].className);
      if (on !== has) els[i].className = on ? els[i].className + ' focused' : els[i].className.replace(/ focused/g, '');
    }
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

  // go(name, params): push a screen. Root destinations replace the stack (one level, like a TV app),
  // except overlays (Search from the Green key), which Back closes to return where you were.
  app.go = function (name, params) {
    // A Kids profile opens Settings only with the PIN (when one is set).
    if (name === 'settings' && app.isKids() && !(params && params.pinned) && app.lib.hasPin()) {
      app.requirePin(function () { app.go('settings', U.extend(U.extend({}, params || {}), { pinned: true })); });
      return;
    }
    var s = screen(name);
    var prev = app.top();
    if (s.root && !(params && params.overlay)) app.stack = [];
    else {
      // Screens are single instances: going to one already in the stack returns to it
      // (player -> guide -> player) instead of stacking a second, stale copy.
      var at = app.stack.indexOf(s);
      // Opening a result from the Search overlay starts a fresh path from Search (as before overlays),
      // rather than cutting back to an earlier copy of the screen and dropping the results.
      if (at >= 0 && prev && prev.params && prev.params.overlay && app.stack.indexOf(prev) > at) app.stack = [prev];
      else if (at >= 0) app.stack.length = at;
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
    UI.confirm(t('exit.confirm'), function () { app.lib.flush(); app.engine.stop(); P.exit(); }, null, { safe: true });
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
    if (k === 'UP' || k === 'DOWN') { app.railIdx = U.clamp(app.railIdx + (k === 'DOWN' ? 1 : -1), 0, items.length - 1); moveRailFocus(); return true; }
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

  // Subtitle look from prefs: ::cue rules on HTML5, the player's own line elsewhere (screen-player).
  app.applySubStyle = function () {
    var st = ITV.subs.style(app.lib.data.prefs);
    if (app.engine) app.engine.setSubtitleStyle(st);
    if (app.onSubStyle) app.onSubStyle(st);
  };
  app.applyEngineOptions = function () { if (app.engine) app.engine.setOptions(app.lib.engineOptions()); };

  // play(item, {startAt, context: [channels], restart})
  app.play = function (item, opts) {
    opts = opts || {};
    if (!item || !item.url) { app.toast(t('detail.unavailable')); return; }
    // A hidden or adult title reached some other way (a reminder, a link, an old list) needs the PIN.
    if (!opts.pinned && app.lib.hasPin() && app.isBlocked(item)) {
      app.requirePin(function () { app.play(item, U.extend(U.extend({}, opts), { pinned: true })); });
      return;
    }
    if (item.kind === 'live') {
      // Zapping and the channel list never reach hidden channels, even from a list kept from earlier.
      var h = app.hidden();
      app.liveContext = (opts.context || app.liveContext || app.visibleLive()).filter(function (c) { return c === item || !app.isBlocked(c, h); });
    }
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

  // Own channel number (swaps with the channel that had it); lists and zapping follow at once.
  app.setChannelNumber = function (ch, n) {
    app.lib.setChannelNumber(ch, n, app.catalog.kinds.live);
    app.catalog.renumber(app.lib.data.chnum);
    if (app.liveContext) app.liveContext = app.liveContext.slice().sort(function (a, b) { return (a.num || 1e9) - (b.num || 1e9) || a._ord - b._ord; });
    app.refreshScreens();
  };
  app.resetChannelNumbers = function () {
    app.lib.resetChannelNumbers(); app.catalog.renumber({});
    if (app.liveContext) app.liveContext = app.liveContext.slice().sort(function (a, b) { return (a.num || 1e9) - (b.num || 1e9) || a._ord - b._ord; });
    app.refreshScreens();
  };

  /* Pause and rewind live TV, on channels whose provider keeps an archive (Xtream catch-up). */
  var TIMESHIFT_BACK = 30 * 60000; // without a guide, the window starts 30 minutes back
  app.canTimeshift = function (ch) {
    if (!ch || ch.kind !== 'live' || !ch.catchupDays || !ch.pid) return false;
    var src = app.sourceOf(ch);
    return !!src && src.type === 'xtream';
  };
  // {item, startAt}: the archive from the programme's start (or 30 min back) up to now, opened at `at`.
  app.timeshiftAt = function (ch, at) {
    var now = Date.now(), prog = app.guide.nowNext(ch, at).now;
    var from = prog && prog.start > now - ch.catchupDays * 86400000 ? prog.start : Math.min(at, now) - TIMESHIFT_BACK;
    from = Math.floor(from / 60000) * 60000;
    var src = app.sourceOf(ch), st = app.status[src.id], tz = st && st.info ? st.info.serverTz : '';
    var url = ITV.xtream.timeshiftUrl(src, ch.pid, ITV.xtream.serverWall(from, tz), Math.max(1, Math.ceil((now - from) / 60000) + 1));
    return {
      item: { id: ch.id + ':ts:' + from, kind: 'catchup', title: ch.title, logo: ch.logo, url: url, group: ch.group, catchupOf: ch.id, liveOf: ch, tsFrom: from },
      startAt: Math.max(0, Math.round((at - from) / 1000))
    };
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
    var h = app.lib.data.hidden, kids = app.isKids();
    if (!kids && !app.lib.pref('hideAdult')) return h;
    var out = U.extend({}, h);
    // A Kids profile sees only categories whose names read as children's content.
    if (kids) ['live', 'movie', 'series'].forEach(function (k) {
      app.catalog.groups[k].forEach(function (g) { if (!g.topics || g.topics.indexOf('kids') < 0) out[k + '|' + g.name] = 1; });
    });
    ['live', 'movie', 'series'].forEach(function (k) {
      app.catalog.groups[k].forEach(function (g) { if (/(\b(adult|xxx|porn)|18\+|\u0644\u0644\u0643\u0628\u0627\u0631)/i.test(g.name)) out[k + '|' + g.name] = 1; });
    });
    U.extend(out, app.catalog.adultGroups);
    out.__adult = 1;
    return out;
  };
  app.isHidden = function (it, h) { return ITV.catalog.isHidden(it, h || app.hidden()); };
  // Hidden itself, or an episode of a hidden series (Continue Watching keeps episodes by id).
  app.isBlocked = function (it, h) {
    h = h || app.hidden();
    return !!it && (ITV.catalog.isHidden(it, h) || !!(it.seriesId && ITV.catalog.isHidden(app.catalog.get(it.seriesId), h)));
  };
  /* ---------------- profiles ---------------- */
  var PROF = ITV.library.profiles;
  app.profile = null;
  app.isKids = function () { return !!(app.profile && app.profile.kids); };
  app.profileName = function (p) { return p && p.name ? p.name : t('profile.main'); };
  function sessionFlag(v) {
    try { if (v != null) root.sessionStorage.setItem('itv.picked', v); return root.sessionStorage.getItem('itv.picked'); } catch (e) { return null; }
  }
  // Switching profile reloads I.tv: every screen is rebuilt with that profile's lists and language.
  // Leaving a Kids profile needs the PIN.
  // From the startup picker, entering a grown-up profile also needs the PIN when a Kids profile
  // exists: otherwise the Kids lock would hold only if every adult switched back before closing.
  // trusted: no PIN (removing the current profile, which already needed it).
  app.switchProfile = function (id, then, startup, trusted) {
    var target = PROF.get(app.store, id), list = PROF.list(app.store), anyKids = false;
    for (var i = 0; i < list.length; i++) if (list[i].kids) anyKids = true;
    var adultTarget = !(target && target.kids);
    var go = function () {
      sessionFlag('1');
      if (app.profile && id === app.profile.id) { if (then) then(); return; }
      app.lib.flush(); app.engine.stop();
      app.store.set('profileId', id);
      root.location.reload();
    };
    var leavingKids = app.isKids() && app.profile && id !== app.profile.id;
    if (!trusted && app.lib.hasPin() && adultTarget && (leavingKids || (startup && anyKids))) app.requirePin(go); else go();
  };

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
    if (app.lib.channelNumberCount()) app.catalog.renumber(app.lib.data.chnum);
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

  // refresh({cacheOnly, quiet, forceGuide}, done). forceGuide: fetch the guide now even if the saved
  // copy is recent (a failed fetch still falls back to the saved copy; it is never deleted first).
  app.refresh = function (opts, done) {
    opts = opts || {};
    // A request made while another load runs is done right after it (the latest request wins).
    if (app.loading) { app.pendingRefresh = { opts: opts, done: done }; if (!opts.quiet) app.busy(true, t('setup.loading')); return; }
    app.loading = true;
    if (!opts.quiet) app.busy(true, t('setup.loading'));
    var loadStart = Date.now();
    if (!opts.cacheOnly) app.sources.forEach(function (s) { hz('sourceAttempt', s); });
    ITV.sources.loadAll(app.sources, app.cache, {
      cacheOnly: opts.cacheOnly,
      progress: function (s, step) { if (!opts.quiet && !app.catalog.count()) app.busy(true, t('setup.loadingStep', { s: s.name, k: step === 'start' ? '…' : t('nav.' + (step === 'live' ? 'live' : step === 'movie' ? 'movies' : 'series')) })); },
      // First load (nothing to show yet): open with the channels while movies and series still download.
      partial: !opts.cacheOnly && !app.catalog.count() ? function (items) {
        if (app.catalog.count()) return;
        buildCatalog(items); app.busy(false); refreshScreens(); app.goHomeFromSetup();
        if (!opts.quiet) app.toast(t('toast.moreLoading'), 4000);
      } : null
    }, function (err, res) {
      app.loading = false;
      app.busy(false);
      var loadMs = Date.now() - loadStart;
      app.status = res.status;
      app.epgUrls = res.epgUrls;
      var now = Date.now();
      app.sources.forEach(function (s) { var st = res.status[s.id]; if (st && st.ok) s.lastRefresh = now; });
      saveSources();
      buildCatalog(res.items);
      // Reading the saved catalog vs a full network refresh; the build itself is timed separately.
      hz('timing', opts.cacheOnly ? 'cacheRestore' : 'networkLoad', loadMs);
      hz('timing', 'catalogBuild', app.perf.catalogMs);
      if (!opts.cacheOnly) app.sources.forEach(function (s) { hz('sourceResult', s, res.status[s.id]); });
      loadGuide(res.epgUrls, !!opts.cacheOnly, !!opts.forceGuide && !opts.cacheOnly);
      if (!opts.quiet && !opts.cacheOnly) app.toast(t('toast.loaded', { n: app.catalog.count() }));
      if (done) done(res);
      refreshScreens();
      setTimeout(maybeTips, 600);
      var next = app.pendingRefresh;
      if (next) { app.pendingRefresh = null; app.refresh(next.opts, next.done); }
    });
  };

  // After adding a source: Home, unless the viewer already moved on (a first load opens early).
  app.goHomeFromSetup = function () { var tp = app.top(); if (!tp || tp.name === 'welcome' || tp.name === 'source') app.go('home'); };

  // force: ignore the saved copy's age (Refresh guide / Refresh now); the saved copy stays the fallback.
  function loadGuide(urls, cacheFirst, force) {
    if (!urls.length) { app.guide = new ITV.xmltv.Guide(null); app.guideKey = ''; return; }
    app.guideLoading = true; app.guideTried = Date.now();
    var g0 = Date.now(), key = urls.join('|');
    ITV.sources.loadEpg(urls, app.catalog, app.cache, force ? 0 : cacheFirst ? 24 * 3600000 : 6 * 3600000, function (err, guide, fromCache, info) {
      app.guideLoading = false;
      // A failed fetch still returns the cached or an empty guide: only a real load counts as fresh.
      if (guide) {
        // Never trade a working guide for an empty one from a failed fetch of the same guide links.
        if (err && app.guide && app.guideKey === key && !hasProgrammes(guide) && hasProgrammes(app.guide)) guide = app.guide;
        else { app.guide = guide; app.guideKey = key; }
        if (!err) app.guideAt = Date.now();
        if (!fromCache) hz('timing', 'guideLoad', Date.now() - g0);
        var gs = null;
        try { if (app.health) gs = ITV.health.guideStats(guide, app.catalog); } catch (e) { gs = null; }
        hz('guideResult', info || { ok: !err, error: err && err.code }, gs);
        refreshScreens(true);
      }
    });
  }
  app.loadGuide = loadGuide;
  function hasProgrammes(g) { for (var k in g.programmes) if (g.programmes.hasOwnProperty(k)) return true; return false; }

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
    app.lastInput = Date.now();
    // The first key only wakes the screen from the screensaver.
    if (saverOn) { hideSaver(); e.preventDefault(); e.stopPropagation(); return; }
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
    if (k === 'GREEN' && cur.name !== 'search' && cur.name !== 'source') { app.go('search', { overlay: true }); return true; }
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

  // One step per 150 ms: a free-spinning wheel must not zap through a dozen channels.
  var lastWheel = 0;
  // Magic Remote pointer: hovering moves focus (rail included); a click then selects.
  var overAt = { x: -1, y: -1 };
  function onOver(e) {
    if (!UI.pointer.recent() || UI.modalOpen()) return;
    if (e.clientX === overAt.x && e.clientY === overAt.y) return;
    overAt.x = e.clientX; overAt.y = e.clientY;
    var tgt = e.target, rail = $('rail'), n = tgt;
    while (n && n !== document.body) {
      if (n === rail) {
        var x = tgt; while (x && x !== rail && !(x.getAttribute && x.getAttribute('data-i'))) x = x.parentNode;
        if (x && x !== rail && app.top() && app.top().root) {
          app.railIdx = +x.getAttribute('data-i');
          if (app.zone !== 'rail') { app.zone = 'rail'; var c = app.top(); if (c && c.blur) c.blur(); renderRail(); } else moveRailFocus();
        }
        return;
      }
      n = n.parentNode;
    }
    var cur = app.top();
    if (!cur || !cur.click || cur.name === 'player' || cur.name === 'source') return;
    if (app.zone === 'rail') focusContent();
    UI.pointer.hovering = true;
    try { cur.click(tgt); } finally { UI.pointer.hovering = false; }
  }

  function onWheel(e) { var n = Date.now(); if (n - lastWheel < 150) return; lastWheel = n; dispatch(e.deltaY > 0 ? 'DOWN' : 'UP'); }

  /* ---------------- parental PIN ---------------- */
  // requirePin(fn): runs fn at once without a PIN, or after the right PIN. One unlock lasts 5 minutes.
  var PIN_UNLOCK_MS = 5 * 60000, PIN_TRIES = 5, PIN_LOCK_MS = 60000;
  app.requirePin = function (fn) {
    if (!app.lib.hasPin() || Date.now() - (app.pinOkAt || 0) < PIN_UNLOCK_MS) return fn();
    UI.pin({ title: t('pin.enter'), onEnter: function (code) {
      var now = Date.now();
      // The lock survives a restart, so closing the app does not reset the count of wrong tries.
      if (now < (app.store.get('pinLock') || 0)) return t('pin.locked');
      if (!app.lib.checkPin(code)) {
        var fails = (app.store.get('pinFails') || 0) + 1; // kept across restarts, like the lock
        if (fails >= PIN_TRIES) { app.store.set('pinFails', 0); app.store.set('pinLock', now + PIN_LOCK_MS); return t('pin.locked'); }
        app.store.set('pinFails', fails);
        return false;
      }
      app.store.set('pinFails', 0);
      app.pinOkAt = now;
      setTimeout(fn, 0);
      return true;
    } });
  };

  // New PIN: entered twice. Setting one also hides adult categories, which is what it protects.
  app.newPin = function (done) {
    var first = '';
    UI.pin({ title: t('pin.new'), onEnter: function (code) {
      first = code;
      setTimeout(function () {
        UI.pin({ title: t('pin.confirm'), onEnter: function (again) {
          if (again !== first) { setTimeout(function () { app.toast(t('pin.mismatch')); }, 0); return true; }
          app.lib.setPin(first); app.lib.setPref('hideAdult', true); app.pinOkAt = Date.now();
          app.toast(t('pin.set')); app.refreshScreens();
          if (done) setTimeout(done, 0);
          return true;
        } });
      }, 0);
      return true;
    } });
  };

  /* ---------------- sleep timer ---------------- */
  // Stops playback and closes the app at the chosen time; a minute before, offers to keep watching.
  var sleepTimers = {};
  app.sleepAt = 0;
  app.setSleep = function (minutes) {
    clearTimeout(sleepTimers.warn); clearTimeout(sleepTimers.end);
    app.sleepAt = minutes ? Date.now() + minutes * 60000 : 0;
    if (!minutes) return;
    sleepTimers.warn = setTimeout(function () {
      if (UI.modalOpen()) { app.toast(t('sleep.soon')); return; } // never replace a dialog in use
      UI.confirm(t('sleep.soon'), function () { app.setSleep(0); app.toast(t('sleep.cancelled')); }, t('sleep.keep'));
    }, Math.max(0, minutes * 60000 - 60000));
    sleepTimers.end = setTimeout(function () {
      app.sleepAt = 0;
      if (UI.modalOpen()) UI.closeModal();
      app.lib.flush(); app.engine.stop(); P.exit();
    }, minutes * 60000);
  };
  app.sleepLeft = function () { return app.sleepAt ? Math.max(1, Math.round((app.sleepAt - Date.now()) / 60000)) : 0; };

  /* ---------------- comfort: text size, screensaver, "Still watching?", remote tips ---------------- */
  app.lastInput = Date.now();
  app.applyTextSize = function () {
    document.body.className = document.body.className.replace(/ ?\btext-large\b/g, '') + (app.lib.pref('textSize') === 'large' ? ' text-large' : '');
  };

  // Screensaver (OLED care): after the chosen idle time anywhere but a playing video, a dark screen
  // with a clock that moves every minute. Any key or pointer move wakes it.
  var saverOn = false, saverEl = null;
  function showSaver() {
    if (!saverEl) {
      saverEl = D.h('div', 'saver');
      saverEl.appendChild(D.h('div', 'saver-clock'));
      document.body.appendChild(saverEl);
      saverEl.addEventListener('mousemove', function () { app.lastInput = Date.now(); hideSaver(); });
    }
    saverOn = true; saverEl.className = 'saver show'; moveSaver();
  }
  function moveSaver() {
    if (!saverOn) return;
    var c = saverEl.firstChild;
    c.textContent = U.formatTime(Date.now());
    c.style.left = (120 + Math.floor(Math.random() * 1380)) + 'px';
    c.style.top = (100 + Math.floor(Math.random() * 760)) + 'px';
  }
  function hideSaver() { saverOn = false; if (saverEl) saverEl.className = 'saver'; }
  app.saverShown = function () { return saverOn; };

  // "Still watching?": after hours of playback with no key pressed, ask; no answer in a minute stops.
  var stillAsked = 0;
  function checkIdle() {
    var now = Date.now(), idle = now - app.lastInput, E = app.engine;
    // Any stream that is playing counts: the full-screen player, the Live TV preview, the guide's corner.
    var playing = !!E && (E.state === 'playing' || E.state === 'buffering');
    if (saverOn) { moveSaver(); return; }
    // A key pressed since the question (in it or in a dialog that replaced it) means someone is there.
    if (stillAsked && app.lastInput > stillAsked) stillAsked = 0;
    var hours = app.lib.pref('stillHours');
    if (playing && hours && idle > hours * 3600000 && !stillAsked && !UI.modalOpen()) {
      stillAsked = now;
      var keep = function () { stillAsked = 0; app.lastInput = Date.now(); };
      // Back answers "keep watching": only an explicit Stop, or no answer at all, stops playback.
      UI.menu({ title: t('still.ask'), focus: 0, items: [{ label: t('still.keep'), value: 1 }, { label: t('still.stop'), value: 0 }],
        onPick: function (it) { if (it.value) keep(); else stopIdle(); }, onClose: keep });
      return;
    }
    if (stillAsked && now - stillAsked > 60000) { stopIdle(); return; }
    var mins = app.lib.pref('saverMin');
    if (!playing && mins && idle > mins * 60000 && !UI.modalOpen()) showSaver();
  }
  function stopIdle() {
    stillAsked = 0;
    if (UI.modalOpen()) UI.closeModal();
    var top = app.top();
    if (top && top.idleStop) top.idleStop(); // a preview or the guide's corner window
    else if (top && top.name === 'player') app.back();
    else if (app.engine) app.engine.stop();
  }
  app.checkIdle = checkIdle;

  // A few tips about the remote, once per profile after the first catalog loads (Settings > Display repeats them).
  var TIPS = 4;
  app.showTips = function (page) {
    page = page || 0;
    var last = page === TIPS - 1;
    UI.menu({ title: t('tips.' + page + '.title') + '   ' + (page + 1) + '/' + TIPS, text: t('tips.' + page + '.text'), focus: 0,
      items: [{ label: last ? t('tips.done') : t('tips.next'), value: 'next' }, { label: t('tips.skip'), value: 'skip' }],
      onPick: function (it) {
        if (it.value === 'next' && !last) { setTimeout(function () { app.showTips(page + 1); }, 0); return; }
        app.lib.setPref('tipsSeen', true);
      }, onClose: function () { app.lib.setPref('tipsSeen', true); } });
  };
  function maybeTips() {
    var top = app.top();
    if (app.lib.pref('tipsSeen') || !app.catalog.count() || UI.modalOpen() || !top || top.name !== 'home') return;
    app.showTips(0);
  }
  app.maybeTips = maybeTips;

  /* ---------------- reminders & background upkeep ---------------- */
  // Offer to switch when a reminded programme starts (checked every 20 s and on resume).
  function checkReminders() {
    // One prompt at a time, and never under the loading overlay; a waiting one shows on the next tick.
    if (!app.lib || UI.modalOpen() || /show/.test($('busy').className)) return;
    var now = Date.now();
    app.lib.pruneReminders(now);
    var due = app.lib.dueReminders(now)[0];
    if (!due) return;
    var ch = app.catalog.get(due.chId), E = app.engine;
    var done = function () { app.lib.removeReminder(due.chId, due.start); };
    if (ch && E.item && E.item.id === ch.id && E.state !== 'idle') { done(); return; } // already watching it
    if (!ch || app.isHidden(ch)) { done(); app.toast(t('remind.now', { p: due.title, c: due.chTitle }), 6000); return; }
    // Removed only when the viewer answers: a prompt closed by something else (a film ending) comes back.
    UI.confirm(t('remind.now', { p: due.title, c: due.chTitle }), function () {
      done();
      var top = app.top();
      app.liveContext = app.visibleLive();
      if (top && top.name === 'player' && top.switchTo) top.switchTo(ch);
      else app.play(ch, { context: app.liveContext });
    }, t('remind.switch'), { noLabel: t('remind.dismiss'), onNo: done });
  }
  app.checkReminders = checkReminders;

  // TVs keep apps suspended for days: refresh the catalog on schedule and the guide before it runs out,
  // but never while something is playing full screen (parsing a big list would stall the video).
  var GUIDE_MAX_AGE = 12 * 3600000, GUIDE_RETRY = 3600000;
  function upkeep() {
    if (app.loading || !app.sources.length || !app.catalog.count()) return;
    var top = app.top();
    if (top && top.name === 'player') return;
    if (autoRefreshDue()) { app.refresh({ quiet: true }); return; }
    // guideTried also limits retries of a guide that keeps failing to one per GUIDE_RETRY.
    var now = Date.now();
    if (app.epgUrls && app.epgUrls.length && !app.guideLoading && now - (app.guideAt || 0) > GUIDE_MAX_AGE && now - (app.guideTried || 0) > GUIDE_RETRY) loadGuide(app.epgUrls, false);
  }
  app.upkeep = upkeep;

  function tickClock() {
    var c = document.querySelector('.rail-clock');
    if (c && !/hidden/.test($('rail').className)) c.textContent = U.formatTime(Date.now());
    setTimeout(tickClock, 60000 - Date.now() % 60000 + 50);
  }

  /* ---------------- boot ---------------- */
  function boot() {
    var bootAt = Date.now();
    try { app.health = new ITV.health.Health(app.store); } catch (e) { app.health = null; }
    try { var pt = root.performance && root.performance.timing; if (pt && pt.navigationStart) hz('timing', 'scripts', bootAt - pt.navigationStart); } catch (e) { /* no timing API */ }
    P.registerKeys();
    var plist = PROF.list(app.store);
    app.profile = PROF.get(app.store, app.store.get('profileId', plist[0].id)) || plist[0];
    app.lib = new ITV.library.Library(app.store, app.profile.id);
    I18N.setLang(app.lib.pref('lang') || I18N.detect());
    document.body.className = 'platform-' + P.name;

    // Retry count and start timeout come from Settings > Playback; the engine validates them again.
    app.engine = new ITV.player.Engine(P.createAdapter($('video'), $('avplay')), U.extend({ isOnline: P.online }, app.lib.engineOptions()));
    app.engine.setAspect(app.lib.pref('aspect'));
    app.applySubStyle();
    // Offline: the engine waits for the network instead of spending its retries.
    P.onNetwork(function (on) { app.engine.setOnline(on); });
    app.engine.on('progress', function (pos, dur) { if (app.engine.item) app.lib.saveProgress(app.engine.item, pos, dur); });
    // Health Center: failures, reconnects and network waits from the engine's 'diag' events; start
    // latency from a new load to the first picture (retries and network waits included); buffering.
    // Each play's clock starts at the engine's 'load' (ITV.health.StartTracker); Live TV previews give a
    // latency sample but are not counted as plays.
    var starts = null;
    try { starts = new ITV.health.StartTracker(); } catch (e) { starts = null; }
    function startSample(r) { if (r) hz('started', r.ms, r.kind, r.play); }
    app.engine.on('diag', function (d) { var it = app.engine.item; hz('diag', d, it ? app.sourceOf(it) : null); });
    app.engine.on('load', function (item, info) { if (starts) { try { startSample(starts.load(item ? item.kind : '', info)); } catch (e) { /* ignore */ } } });
    app.engine.on('state', function (s) {
      if (starts) { try { startSample(starts.state(s)); } catch (e) { /* ignore */ } }
      if (s === 'buffering') hz('buffering');
    });

    document.addEventListener('keydown', onKey, true);
    document.addEventListener('click', onClick);
    document.addEventListener('wheel', onWheel);
    document.addEventListener('mouseover', onOver);
    P.lifecycle(function () {
      app.engine.suspend();
      app.lib.flush();
      hz('flush');
    }, function () {
      var cur = app.top();
      // Restore only a title that still exists (a catch-up or timeshift item has its channel instead).
      if (cur && cur.name === 'player' && !app.engine.restore(function (it) { return !!(it && it.url && (app.catalog.get(it.id) || (it.catchupOf && app.catalog.get(it.catchupOf)) || it.kind === 'episode')); }) &&
          app.engine.state === 'idle' && app.top() === cur) app.back();
      else if (cur && cur.resumed) cur.resumed();
      setTimeout(function () { checkReminders(); upkeep(); }, 3000);
    });
    root.addEventListener('beforeunload', function () { app.lib.flush(); hz('flush'); });
    tickClock();
    setInterval(checkReminders, 20000);
    setInterval(checkIdle, 30000);
    document.addEventListener('mousemove', function () { app.lastInput = Date.now(); });
    app.applyTextSize();
    setInterval(upkeep, 15 * 60000);

    // Sources (migrating the v1.0 single-source setting).
    app.sources = app.store.get('sources', null);
    if (!app.sources) {
      app.sources = ITV.sources.migrateLegacy(app.store.get('source', null));
      saveSources();
      app.store.remove('source');
    }
    if (!app.sources.length) { app.go('welcome'); return; }

    // Home (or "Who's watching?") opens at once with card outlines while the saved catalog is read,
    // then refreshes from the network if it is stale.
    var picking = PROF.list(app.store).length > 1 && !sessionFlag();
    var startupPicked = false, startupSteps = null;
    // The startup picker kept the current profile: go Home and run the startup steps.
    app.startupKept = function () {
      startupPicked = true;
      if (app.screens.profiles) app.screens.profiles.params = {}; // opened later from the rail, it is a normal screen
      app.go('home');
      var s = startupSteps; startupSteps = null;
      if (s) s();
    };
    app.booting = true;
    app.go(picking ? 'profiles' : 'home', picking ? { startup: true } : null);
    if (!picking) hz('timing', 'bootToHome', Date.now() - bootAt);
    app.refresh({ cacheOnly: true, quiet: true }, function (res) {
      app.booting = false;
      var anyCache = false;
      for (var k in res.status) if (res.status.hasOwnProperty(k) && res.status[k].count) anyCache = true;
      if (anyCache && !picking) hz('timing', 'bootToContent', Date.now() - bootAt);
      var steps = function () {
        // "Play last channel" at startup: Back from the player lands on Home. A due catalog refresh then
        // waits for the player to close (upkeep), so it never stalls the channel that is starting.
        var last = anyCache && app.lib.pref('startup') === 'last' ? app.catalog.get(app.lib.recentLiveIds()[0]) : null;
        if (last && !app.isHidden(last)) { app.play(last, { context: app.visibleLive() }); return; }
        if (!anyCache) app.refresh({});
        else if (autoRefreshDue()) app.refresh({ quiet: true });
      };
      // With "Who's watching?" open, these run once the viewer keeps this profile (another one reloads).
      if (picking && !startupPicked) { if (anyCache) startupSteps = steps; else app.refresh({}); return; }
      steps();
    });
  }

  document.addEventListener('DOMContentLoaded', boot);
})(this);
