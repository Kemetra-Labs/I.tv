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
    alts: { groups: {}, count: 0 },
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
  if (ITV.posterDoor) ITV.posterDoor.init(app); // "the poster opens the door" (js/ui/poster-door.js)

  // Health Center recorder (js/core/health.js). Diagnostics must never break the app: every call goes
  // through hz(), which does nothing without a recorder and swallows any error.
  app.health = null;
  function hz(method) {
    var h = app.health;
    if (!h || typeof h[method] !== 'function') return undefined;
    try { return h[method].apply(h, Array.prototype.slice.call(arguments, 1)); } catch (e) { return undefined; }
  }
  app.hz = hz;

  /* ---------------- visual capability: classify + measure, raise nothing ----------------
     UX council idea 5 with its strict timing (js/core/visualcap.js): the modern/compat
     tier is detected from the engine and can be forced in Settings > Display, but every
     artwork ceiling stays exactly as it was in both tiers until a real-device session
     produces numbers. Measurement runs once on the first session that browses (60 s
     window) and again on demand from the Health Center (30 s); results are stored
     locally in the Health record and shown there. Diagnostics never break input:
     every entry point is guarded and the frame loop only runs around arrow keys. */
  var visualSampler = null;
  function nowMs() { return root.performance && root.performance.now ? root.performance.now() : Date.now(); }
  app.visualCap = function () {
    var info = P.info();
    return ITV.visualcap.resolve({ ua: info.ua, override: app.lib ? app.lib.pref('visualMode') : 'auto' });
  };
  app.visualCeilings = function () { return ITV.visualcap.ceilings(app.visualCap().tier); };
  app.measureVisual = function (trigger, done) {
    try {
      if (visualSampler && visualSampler.active) return false;
      var cap = app.visualCap();
      visualSampler = new ITV.visualcap.Sampler({
        now: nowMs,
        raf: root.requestAnimationFrame ? function (f) { return root.requestAnimationFrame(f); } : null,
        durationMs: trigger === 'manual' ? 30000 : 60000,
        onDone: function (r) {
          // A first window with almost no browsing proves nothing and is not stored,
          // so the next launch measures again; a manual run always stores its result.
          if (trigger === 'manual' || ITV.visualcap.enough(r)) {
            hz('visualResult', U.extend({}, r, cap));
            hz('flush');
          }
          if (done) done(r);
        }
      });
      return visualSampler.start(trigger);
    } catch (e) { visualSampler = null; return false; }
  };
  app.visualMeasuring = function () { return !!(visualSampler && visualSampler.active); };
  // Artwork loads report their decoded size here (js/ui/dom.js, hero in screens-browse.js);
  // outside a measurement window this is one boolean check.
  ITV.visualNoteImage = function (w, h) {
    if (visualSampler && visualSampler.active) { try { visualSampler.noteImage(w, h); } catch (e) { /* ignore */ } }
  };
  function visualKey(k, t0) {
    if (!visualSampler || !visualSampler.active) return;
    if (k !== 'LEFT' && k !== 'RIGHT' && k !== 'UP' && k !== 'DOWN') return;
    try { visualSampler.noteArrow(); visualSampler.noteKey(t0); } catch (e) { /* ignore */ }
  }

  /* ---------------- toast & busy overlay ---------------- */
  var toastTimer;
  app.toast = function (msg, ms) {
    var el = $('toast');
    el.textContent = msg;
    D.dirAuto(el, msg);
    // On Live TV the top centre holds the header and its Sort & filter button: the toast sits above the
    // preview box instead (empty space on that side), so it never hides the control just used.
    var top = app.top(), side = top && top.name === 'live' ? ' toast-side' : '';
    el.className = 'toast show' + side;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast' + side; }, ms || 2800);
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
    rail.appendChild(D.h('div', 'rail-bg')); // the sliding panel behind the icons (css: transform only)
    // Zezo T.V: the mark always, the wordmark beside it when the rail opens (our own SVG files, as <img>).
    var brand = D.h('div', 'rail-brand');
    brand.appendChild(ITV.brand.img('mark', 'rail-mark'));
    brand.appendChild(ITV.brand.img('word', 'rail-word'));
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
      it.setAttribute('aria-posinset', i + 1); it.setAttribute('aria-setsize', items.length);
      rail.appendChild(it);
    }
    rail.setAttribute('aria-label', t('a11y.nav'));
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

  /* Rarely used modules load on first use (final review TV-6: less script to parse on every start, which
     is slow on Chromium 38/47). Each script is a plain <script> added in order; no build step. Health
     recording (js/core/health.js) stays in index.html: it runs from the start. */
  var LAZY = { transfer: ['js/core/transfer.js', 'js/ui/screen-transfer.js'], health: ['js/ui/screen-health.js', 'js/core/displayfacts.js'], insights: ['js/ui/screen-insights.js'], sportsguide: ['js/ui/screen-sportsguide.js'] };
  var lazyState = {};
  // need(name, cb(err)): cb runs once the module's scripts ran (at once when they already have).
  app.need = function (name, cb) {
    var st = lazyState[name];
    if (st === 'ok') { cb(null); return; }
    if (st && st.length) { st.push(cb); return; }
    if (!LAZY[name]) { cb(new Error('unknown module')); return; }
    var waiting = lazyState[name] = [cb], files = LAZY[name], i = 0;
    var finish = function (err) {
      lazyState[name] = err ? null : 'ok'; // a failed load may be tried again
      if (err) app.toast(t('common.loadFailed'));
      for (var k = 0; k < waiting.length; k++) waiting[k](err);
    };
    (function next() {
      if (i >= files.length) { finish(null); return; }
      var el = document.createElement('script');
      el.src = files[i++];
      el.onload = next;
      el.onerror = function () { finish(new Error('load')); };
      document.body.appendChild(el);
    })();
  };
  function lazyFor(screenName) { return !ITV.screens[screenName] && LAZY.hasOwnProperty(screenName) ? screenName : ''; }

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
    if (app.isPrivate()) syncPrivateBadge();
    app.a11yPoke(); // the focused item changed with the screen (spoken focus + reading bar)
  }

  // go(name, params): push a screen. Root destinations replace the stack (one level, like a TV app),
  // except overlays (Search from the Green key), which Back closes to return where you were.
  app.go = function (name, params) {
    // A running poster-door flight never survives a navigation it did not start.
    if (ITV.posterDoor) { ITV.posterDoor.cancel(); if (name !== 'detail') ITV.posterDoor.clearPending(); }
    // Phone companion: while a phone operation runs, settings, setup and profile screens stay closed (do it on the TV).
    if (app.companionActing && ITV.companion && ITV.companion.Ops.PROTECTED[name]) { app.companionRefused = 'screen'; app.toast(t('cp.onTv')); return; }
    // A Kids profile opens Settings only with the PIN (when one is set).
    if (name === 'settings' && app.isKids() && !(params && params.pinned) && app.lib.hasPin()) {
      app.requirePin(function () { app.go('settings', U.extend(U.extend({}, params || {}), { pinned: true })); });
      return;
    }
    var lz = lazyFor(name);
    if (lz) { app.need(lz, function (err) { if (!err) app.go(name, params); }); return; }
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
    // The detail page is entered and focused already; the poster flies over it.
    if (ITV.posterDoor) ITV.posterDoor.afterGo(prev, s, params);
  };

  app.back = function () {
    if (UI.modalOpen()) { UI.closeModal(); return; }
    var cur = app.top();
    if (app.stack.length > 1) {
      var dest = app.stack[app.stack.length - 2];
      if (ITV.posterDoor) ITV.posterDoor.beforeBack(cur, dest);
      app.stack.pop();
      cur.el.className += ' hidden';
      if (cur.leave) cur.leave(app.top().name);
      show(app.top(), app.top().params, true);
      // Focus is restored already; the poster flies back to its card over it.
      if (ITV.posterDoor) ITV.posterDoor.afterBack(cur, dest);
      return;
    }
    if (cur && cur.name !== 'home' && app.catalog.count()) { app.go('home'); return; }
    if (app.zone !== 'rail' && cur && cur.root) { focusRail(); return; }
    UI.confirm(t('exit.confirm'), function () { app.engine.stop(); app.lib.flush(); P.exit(); }, null, { safe: true }); // stop first: it reports the last progress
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

  /* Live Home background (js/core/homebg.js): the last channel behind Home, through the same
     one engine as preview and full screen, so it never opens a second provider connection.
     Off by default (it spends that connection, with sound, on the first screen); a private
     session never starts it, and a hidden / adult / Kids-blocked channel never plays there. */
  var homeBg = null;
  app.homeBgWanted = function () { return !!(app.lib && app.lib.pref('homeLiveBg') && !app.isPrivate()); };
  app.homeBgEnter = function () { if (homeBg) homeBg.enter(); };
  app.homeBgLeave = function (next) { if (homeBg) homeBg.leave(next); };
  app.homeBgSync = function () { if (homeBg && app.top() && app.top().name === 'home') homeBg.sync(); };
  app.homeBgHold = function () { if (homeBg) homeBg.hold(); };
  function initHomeBg() {
    homeBg = new ITV.homebg.Controller({
      engine: app.engine,
      enabled: app.homeBgWanted,
      // The most recent channel still in the catalog; if it is blocked, homebg plays nothing
      // (it does not fall back to an older channel the viewer did not ask for).
      lastChannel: function () {
        var ids = app.lib.recentLiveIds();
        for (var i = 0; i < ids.length; i++) { var ch = app.catalog.get(ids[i]); if (ch && ch.kind === 'live') return ch; }
        return null;
      },
      blocked: function (ch) { return !ch || !app.catalog.get(ch.id) || app.isBlocked(ch); },
      sources: function (ch) { var ls = app.liveSources(ch); return ls ? ls.urls : null; },
      onChange: function (ch, state) { var s = app.screens.home; if (s && s.setLiveBg) s.setLiveBg(ch, state); }
    });
    app.engine.on('state', function () { homeBg.stateChanged(); });
  }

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
    // A viewer-initiated open of a started film/episode asks first: resume (with the point and
    // what is left) or start over. Auto-next, catch-up, explicit restart/startAt and
    // companion-initiated play never ask (they do not pass askResume).
    if (opts.askResume && !opts.restart && opts.startAt == null && !opts.catchup && (item.kind === 'movie' || item.kind === 'episode')) {
      var rpos = app.lib.resumePosition(item.id), prog = app.lib.progressOf(item.id);
      if (rpos > 10) {
        var left = prog && prog.dur > rpos ? Math.max(1, Math.round((prog.dur - rpos) / 60)) : 0;
        var rlabel = left ? I18N.plural('resume.from', left, { t: U.formatDuration(rpos) }) : t('resume.fromNoLeft', { t: U.formatDuration(rpos) });
        var rtitle = item.kind === 'episode' ? app.subtitleFor(item) + (item.title ? ' · ' + item.title : '') : item.title;
        UI.menu({ title: rtitle, focus: 0, items: [
          { label: rlabel, value: 'resume' }, { label: t('common.restart'), value: 'restart' }, { label: t('common.cancel'), value: 'cancel' }
        ], onPick: function (it) {
          if (it.value === 'resume') app.play(item, U.extend(U.extend({}, opts), { askResume: false, startAt: rpos }));
          else if (it.value === 'restart') app.play(item, U.extend(U.extend({}, opts), { askResume: false, restart: true }));
        } });
        return;
      }
    }
    var startAt = opts.startAt != null ? opts.startAt : (opts.restart ? 0 : app.lib.resumePosition(item.id));
    app.lib.addHistory(item);
    app.notePlayedVersion(item);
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
      if (series) { if (ITV.posterDoor) ITV.posterDoor.capture(item, opts); return app.go('detail', { item: series, episodeId: item.id, autoplay: !!(opts && opts.direct && !item.url), askResume: !!(opts && opts.askResume) }); }
    }
    if (item.unavailable) { app.toast(t('detail.unavailable')); return; }
    if (item.kind === 'live') return app.play(item, opts);
    if (item.kind === 'episode') return app.play(item, opts);
    // A card standing for a group of versions (grids, rows, search: one card per group) opens the version
    // chosen last time (when it is still visible). A card that already is one exact version opens that
    // version: Continue Watching (direct, the copy with the resume point), lists kept by id (favorites,
    // My List, history, the viewer's collections; opts.exact) and grids filtered by resolution (exact).
    var exact = opts && (opts.exact || opts.direct);
    if (ITV.posterDoor) ITV.posterDoor.capture(item, opts);
    app.go('detail', { item: exact ? item : app.versionFor(item) });
  };

  /* Quality versions (round 5): the catalog groups them; the choice is remembered per group. */
  app.versionsOf = function (item) {
    var h = app.hidden();
    return app.catalog.variantsOf(item).filter(function (v) { return !app.isBlocked(v, h); });
  };
  app.versionFor = function (item) {
    if (!item || !item._g) return item;
    var id = app.lib.versionFor(item._g);
    if (!id || id === item.id) return item;
    var v = app.catalog.get(id);
    return v && v._g === item._g && !app.isBlocked(v) ? v : item;
  };
  // Final review (F1): playing a version (from a filtered grid, Favorites, My List, a collection, Continue
  // Watching) remembers it for its group, like the Versions menu, so the group card shows its progress.
  app.notePlayedVersion = function (item) {
    if (!item) return;
    var it = item.kind === 'episode' && item.seriesId ? app.catalog.get(item.seriesId) : item;
    if (it && it._g && (it.kind === 'movie' || it.kind === 'series')) app.lib.playedVersion(it._g, it.id);
  };
  // Grids and rows: one card per group (after hidden titles are filtered out). The card is the group's
  // chosen version when the list holds it (so a filtered grid never shows a version outside its filter);
  // firstOnly: the list's own first version (a list sorted by quality shows the best one, as sorted).
  app.collapse = function (list, firstOnly) {
    var lib = app.lib;
    return app.catalog.collapse(list, firstOnly ? null : function (g) { return lib.versionFor(g); });
  };

  /* TMDB metadata (round 5): optional, off by default, the user's own key, kept on this TV only
     ('tmdb' in the store, outside every profile and outside the settings backup code). */
  app.tmdbConf = function () { var c = app.store.get('tmdb', null); return c && typeof c === 'object' ? { on: !!c.on, key: String(c.key || '') } : { on: false, key: '' }; };
  app.setTmdbConf = function (c) { app.store.set('tmdb', { on: !!c.on, key: String(c.key || '') }); app._tmdb = null; };
  // TMDB answers live in the IndexedDB cache; their keys are listed (newest last, at most TMDB_KEEP) so
  // Settings can clear them and the oldest answers leave first.
  var TMDB_KEEP = 1000;
  var tmdbCache = {
    get: function (k, cb) { app.cache.get(k, cb); },
    set: function (k, v, cb) {
      // A private session keeps no trace: neither the answer nor its key (which names the title) is saved.
      if (app.isPrivate()) { if (cb) cb(null); return; }
      app.cache.set(k, v, cb);
      var keys = app.store.get('tmdbKeys', []) || [];
      var i = keys.indexOf(k);
      if (i >= 0) keys.splice(i, 1);
      keys.push(k);
      while (keys.length > TMDB_KEEP) app.cache.remove(keys.shift());
      app.store.set('tmdbKeys', keys);
    }
  };
  function tmdbClient() {
    var c = app.tmdbConf();
    if (!c.on || !c.key || !ITV.tmdb) return null;
    if (!app._tmdb || app._tmdb.key !== c.key) app._tmdb = new ITV.tmdb.Client({ key: c.key, cache: tmdbCache, lang: I18N.current() === 'ar' ? 'ar' : 'en-US' });
    return app._tmdb;
  }
  app.tmdbState = function () { var cl = tmdbClient(); return cl ? cl.state() : 'off'; };
  // Fills only what the provider left empty, for a title being opened. done(changed).
  // In a private session only answers already saved are used: nothing is sent and nothing is written
  // (the answer cache and its key list would show which titles were opened).
  app.enrich = function (item, done) {
    var cl = tmdbClient();
    if (!cl || !item || (item.kind !== 'movie' && item.kind !== 'series') || item._tmdbDone) return;
    var p = ITV.titles.parse(item.title);
    item._tmdbDone = true;
    cl.lookup({ kind: item.kind, title: p.base || item.title, year: p.year || item.year || 0 }, function (err, data) {
      // Every failure but a title TMDB cannot be asked about is tried again on the next visit: a network
      // failure, a dropped request, a 429 pause (lookup answers 'rate' until it ends), a refused key
      // (until the key is fixed) and a private session (not asked at all).
      if (err) { if (err.code !== 'bad') item._tmdbDone = false; return; }
      var tid = item.tmdb || item.tmdbId, coll = item.tmdbCollection;
      var filled = ITV.tmdb.fill(item, data);
      // TMDB ids and collections arrive after the recommendation index was built: add this title to it.
      if (((item.tmdb || item.tmdbId) !== tid || item.tmdbCollection !== coll) && app.catalog.get(item.id) === item) ITV.recommend.indexLate(app.catalog, item);
      // A collection id alone also redraws the page: it can add the "Part of ..." button (lane E1b).
      if (done) done(filled.length > 0 || item.tmdbCollection !== coll);
    }, { cacheOnly: app.isPrivate() });
  };

  // Arabic episode synopses (Arabic UI only): one TMDB season request fills ep.plotAr for the season
  // being viewed; the provider's English plot stays underneath and shows again if TMDB has no Arabic
  // overview for that episode. Needs the series' TMDB id (the provider's, or the one enrich found) and
  // the user's own key; without either nothing is sent and nothing changes. done(changed).
  app.enrichEpisodes = function (series, season, episodes, done) {
    var cl = tmdbClient();
    if (!cl || !series || I18N.current() !== 'ar' || !episodes || !episodes.length) return;
    var id = series.tmdb || series.tmdbId;
    if (!id) return; // enrich() may still be finding it; the detail page asks again when it lands
    series._tmdbSeasonPlots = series._tmdbSeasonPlots || {};
    series._tmdbSeasonBusy = series._tmdbSeasonBusy || {};
    var kept = series._tmdbSeasonPlots[season];
    if (kept) { if (done) done(ITV.tmdb.applySeason(episodes, kept) > 0); return; }
    if (series._tmdbSeasonBusy[season]) return;
    series._tmdbSeasonBusy[season] = true;
    cl.season(id, season, function (err, data) {
      delete series._tmdbSeasonBusy[season];
      if (err || !data) return; // tried again on the next visit; provider plots stay meanwhile
      series._tmdbSeasonPlots[season] = data.plots || {};
      if (done) done(ITV.tmdb.applySeason(episodes, data.plots) > 0);
    }, { cacheOnly: app.isPrivate() });
  };

  /*
   * Cast and crew discovery (lane E1, js/core/people.js). personCredits asks TMDB for one person's
   * filmography (the viewer's own key; a private session reads saved answers only, like enrich()).
   * personTitles answers from the viewer's catalog only, through the same gate Home uses plus the
   * showcase rule of the Top 10 (adult-named categories are refused even with Hide adult off).
   */
  app.personCredits = function (pid, done) {
    var cl = tmdbClient();
    if (!cl) return done({ code: 'off' });
    cl.person(pid, done, { cacheOnly: app.isPrivate() });
  };
  app.personTitles = function (person) {
    if (!ITV.people || !app.catalog) return { movies: [], series: [], why: {}, extra: 0 };
    var ok = app.recOk();
    return ITV.people.titlesFor(app.catalog.kinds.movie.concat(app.catalog.kinds.series), person, {
      ok: function (it) { return ok(it) && !ADULT_GROUP.test(it.group || ''); },
      titleKey: function (it) { return ITV.catalog.titleKey(it).title; },
      pick: function (g) { return app.lib.versionFor(g); } // the version the viewer chose stands for its group
    });
  };
  // The viewer's gate as a string (hidden categories, Hide adult, a Kids profile): a cached answer made
  // under another gate is recomputed (the detail page's "Part of ..." button).
  app.gateSig = function () { return JSON.stringify(app.hidden()); };

  /*
   * Collections / franchises (lane E1b, js/core/franchise.js). collectionParts asks TMDB for the films of
   * the collection of a film the viewer opened (the viewer's own key; one cached request; a private
   * session reads saved answers only, like enrich()). franchiseOf answers from the viewer's catalog only,
   * through the same gate as the Cast & crew page (Home's rules plus the Top 10 adult-category rule).
   */
  app.collectionParts = function (coll, done) {
    var cl = tmdbClient();
    if (!cl || !coll || !coll.id) return done({ code: 'off' });
    cl.collection(coll.id, done, { cacheOnly: app.isPrivate() });
  };
  app.franchiseOf = function (item, parts) {
    if (!ITV.franchise || !app.catalog || !item) return { id: 0, name: '', items: [], extra: 0 };
    var ok = app.recOk();
    return ITV.franchise.of(app.catalog.kinds.movie, item, parts, {
      ok: function (it) { return ok(it) && !ADULT_GROUP.test(it.group || ''); },
      titleKey: function (it) { return ITV.catalog.titleKey(it).title; },
      pick: function (g) { return app.lib.versionFor(g); } // the version the viewer chose stands for its group
    });
  };
  // The viewer's gate as a string (hidden categories, Hide adult, a Kids profile): a cached answer made
  // under another gate is recomputed (the detail page's "Part of ..." button).
  app.gateSig = function () { return JSON.stringify(app.hidden()); };

  /*
   * The honest Top 10 (js/core/top10.js): Home asks, this answers from a cache and, when the
   * user brought a TMDB key, verifies at most POOL (30) provider-rated candidates in the
   * background -- never the catalog. The row shows at once by the provider's rating, labelled
   * as such; if ten or more verify on TMDB (vote_count >= 5) it re-ranks by TMDB alone and
   * relabels, refreshing Home once. Fewer than ten eligible titles: null, and no row.
   * Adult-named categories are refused even when "Hide adult" is off (the row is a showcase,
   * not the library), on top of the hidden / Kids / blocked rules recOk already applies.
   * A private session reads saved TMDB answers only, exactly like enrich(). The cache is keyed
   * by the catalog object, the visibility rules, the key (hashed, never shown) and the language,
   * so a refresh, a hidden-category change or a fixed key recomputes and nothing loops.
   */
  var top10Cache = { cat: null, sig: '', val: null };
  var ADULT_GROUP = /(\b(adult|xxx|porn)|18\+|\u0644\u0644\u0643\u0628\u0627\u0631)/i;
  app.top10 = function () {
    if (!ITV.top10 || !app.catalog) return null;
    var conf = app.tmdbConf(), cl = tmdbClient();
    var sig = JSON.stringify(app.hidden()) + '|' + (cl ? U.hash(conf.key) : 'off') + '|' +
      I18N.current() + '|' + (app.isPrivate() ? 'priv' : '');
    if (top10Cache.cat === app.catalog && top10Cache.sig === sig) return top10Cache.val;
    var ok = app.recOk();
    var pool = ITV.top10.candidates(app.catalog.kinds.movie.concat(app.catalog.kinds.series), {
      ok: function (it) { return ok(it) && !ADULT_GROUP.test(it.group || ''); }
    });
    var top = ITV.top10.providerTop(pool);
    var entry = { cat: app.catalog, sig: sig, val: top.length ? { entries: top, source: 'provider' } : null };
    top10Cache = entry;
    if (!entry.val || !cl) return entry.val;
    // Verify the pool a few at a time: the TMDB queue holds QUEUE_MAX requests and drops the
    // oldest, so thirty lookups at once would drop their own answers. Four in flight, each a
    // search then a details request, stays far under it; cached answers cost no quota.
    var found = {}, next = 0, flying = 0, stopped = false, finished = false;
    var finish = function () {
      if (finished || top10Cache !== entry) return;
      finished = true; // a newer catalog or rule set owns the row now
      var verified = ITV.top10.verifiedTop(pool, found);
      if (!verified.length) return; // not ten verified: the provider row stands, unmixed
      entry.val = { entries: verified, source: 'tmdb' };
      refreshScreens();
    };
    var pump = function () {
      while (!stopped && flying < 4 && next < pool.length) {
        (function (e) {
          flying++;
          var p = ITV.titles.parse(e.item.title);
          cl.lookup({ kind: e.item.kind, title: p.base || e.item.title, year: p.year || e.year },
            function (err, data) {
              flying--;
              if (err && (err.code === 'auth' || err.code === 'rate')) stopped = true; // a refused key or a 429 ends the batch
              else if (!err && data && data.rating > 0) {
                // Answers cached before voteCount was stored carry none; a stored rating above
                // zero already proves five votes (tmdb.js has always zeroed thinner averages).
                found[e.item.id] = { rating: data.rating, voteCount: data.voteCount == null ? ITV.top10.MIN_VOTES : data.voteCount };
              }
              if (stopped || next >= pool.length) { if (!flying) finish(); }
              else pump();
            }, { cacheOnly: app.isPrivate() });
        })(pool[next++]);
      }
      if (!flying) finish();
    };
    pump();
    return entry.val;
  };

  // The search word index is built in small slices while nothing else runs, so the first search with
  // a typo does not pause the TV (about 85 ms at 100,000 titles on a desktop CPU, far more on a TV).
  var prepTimer = null;
  function prepareSearch() {
    var c = app.catalog;
    clearTimeout(prepTimer);
    var step = function () {
      if (app.catalog !== c) return;
      var top = app.top();
      if (top && top.name === 'player') { prepTimer = setTimeout(step, 10000); return; }
      // Then the folded cast / director / description copies the Search screen's field matches read (lane G2): 800
      // titles a slice (about 4 ms on a desktop CPU when every title carries cast and director). Only once the
      // Search screen has been opened (app.searchUsed): a viewer who never searches never pays their memory.
      if (!c.prepareSearch(3000) || (app.searchUsed && ITV.searchq && !ITV.searchq.prepare(c, 800))) prepTimer = setTimeout(step, 60);
    };
    prepTimer = setTimeout(step, 3000);
  }
  // The Search screen calls this when it first opens: from then on (this catalog and the next ones) the idle
  // slices also fold the metadata copies.
  app.searchOpened = function () {
    if (app.searchUsed) return;
    app.searchUsed = true;
    if (app.catalog) prepareSearch();
  };

  /* Catch-up (Xtream archive only, and only when the channel advertises it). */
  // Fingerprint of what a source's stream URLs are built from (never stored or shown).
  app.sourceSig = function (src) { return U.hash([src.type, src.server || src.url || '', src.user || '', src.pass || '', src.liveFormat || ''].join('|')); };
  app.sourceOf = function (item) {
    for (var i = 0; i < app.sources.length; i++) if (app.sources[i].id === item.sourceId) return app.sources[i];
    return null;
  };
  // Episode lists of a series. M3U series carry them already; Xtream series load them on demand
  // (get_series_info), once per catalog. cb(loaded): true when this call attached the list from the
  // provider (the detail page then redraws its information), false when there was nothing to load or
  // the request failed. Used by the detail page and the player's episodes panel.
  app.needsSeriesInfo = function (series) {
    var src = series && app.sourceOf(series);
    return !!(src && src.type === 'xtream' && series.pid && !(series.seasons && series._details));
  };
  // The list was just answered by the provider: saved episode entries whose id is not in it move to the episode with the
  // same season and episode number, only when that pair is unique (js/core/identity.js planEpisodes). Never breaks loading.
  function relinkSeriesEpisodes(series) {
    try { app.lib.relinkEpisodes(series, app.catalog.episodesOf(series)); } catch (e) { /* identity repair never breaks a series */ }
  }
  app.loadSeriesInfo = function (series, cb) {
    if (!app.needsSeriesInfo(series)) { if (cb) cb(false); return; }
    var src = app.sourceOf(series), XT = ITV.xtream;
    ITV.sources.getJson(XT.apiUrl(src, 'get_series_info', { series_id: series.pid }), function (err, json) {
      if (err) { if (cb) cb(false); return; }
      var res = XT.normalizeSeriesInfo(src, series.pid, json);
      app.catalog.attachSeasons(series, res.seasons);
      relinkSeriesEpisodes(series); // saved episode entries follow episodes the provider renumbered (identity audit)
      series._sig = app.sourceSig(src);
      ['plot', 'genre', 'cast', 'director', 'backdrop', 'year'].forEach(function (k) { if (res.info[k] && !series[k]) series[k] = res.info[k]; });
      series._details = true;
      if (cb) cb(true);
    });
  };
  // Archive capability (round 7): only what the source declares. Xtream: tv_archive with a duration
  // (catchupDays, Xtream stream id); M3U: catchup / catchup-source / timeshift with days > 0 (ITV.catchup.info).
  // Returns {type: 'xtream' | 'm3u', days} or null. Nothing is ever simulated.
  app.archive = function (ch) {
    if (!ch || ch.kind !== 'live') return null;
    var src = app.sourceOf(ch);
    if (!src) return null;
    if (src.type === 'xtream') return ch.catchupDays > 0 && ch.pid ? { type: 'xtream', days: ch.catchupDays } : null;
    var c = ITV.catchup.info(ch);
    return c ? { type: 'm3u', days: c.days } : null;
  };
  app.archiveDays = function (ch) { var a = app.archive(ch); return a ? a.days : 0; };
  app.canCatchup = function (ch, prog) {
    var a = app.archive(ch);
    return !!a && !!prog && prog.start < Date.now() && prog.start > Date.now() - a.days * 86400000;
  };
  // Archive URL from `from` to `to` (ms). Xtream: the provider's timeshift path in its time zone; M3U:
  // the playlist's template (ITV.catchup). DEVICE VALIDATION REQUIRED: provider archives differ.
  function archiveUrl(ch, from, to) {
    var a = app.archive(ch), src = app.sourceOf(ch);
    if (!a) return '';
    if (a.type === 'm3u') return ITV.catchup.url(ch, from, to, { now: Date.now() });
    var st = app.status[src.id], tz = st && st.info ? st.info.serverTz : '';
    return ITV.xtream.timeshiftUrl(src, ch.pid, ITV.xtream.serverWall(from, tz), Math.max(1, (to - from) / 60000));
  }
  app.catchupItem = function (ch, prog) {
    var end = Math.min(prog.stop, Date.now());
    var a = app.archive(ch), url = archiveUrl(ch, prog.start, a && a.type === 'm3u' ? prog.stop : end);
    return { id: ch.id + ':cu:' + prog.start, kind: 'catchup', title: ch.title + ' \u00B7 ' + prog.title, logo: ch.logo, url: url, group: ch.group, catchupOf: ch.id };
  };

  // Same-station groups (ITV.channels.alternatives) for the current catalog: about 4 us per channel on a
  // desktop CPU (title parsing and three linking passes). Built in small slices (about 8 ms each, any screen)
  // starting 1.5 s after a catalog build, so a zap or a key never waits for them; at once only when Live TV
  // needs them before the slices are done (the slices' work so far is kept).
  var EMPTY_ALTS = { groups: {}, count: 0 }, altsCat = null, altsTimer = null, altsJob = null;
  app.getAlts = function () {
    if (altsCat !== app.catalog) {
      var a0 = Date.now();
      clearTimeout(altsTimer);
      if (!altsJob || altsJob.cat !== app.catalog) altsJob = { cat: app.catalog, job: new ITV.channels.AltJob(app.catalog.kinds.live), ms: 0 };
      altsJob.job.step();
      app.alts = altsJob.job.result();
      altsCat = app.catalog;
      if (app.perf) { app.perf.altsMs = altsJob.ms + Date.now() - a0; app.perf.altGroups = app.alts.count; app.perf.altsSync = true; }
      altsJob = null;
    }
    return app.alts;
  };
  var ALT_SLICE_MS = 8, ALT_SLICE_UNITS = 50;
  function prepareAlts() {
    app.alts = EMPTY_ALTS; altsCat = null;
    clearTimeout(altsTimer);
    var c = app.catalog;
    altsJob = { cat: c, job: new ITV.channels.AltJob(c.kinds.live), ms: 0, slices: 0, longest: 0 };
    var step = function () {
      var j = altsJob;
      if (!j || j.cat !== c || app.catalog !== c || altsCat === c) return;
      // Final review (TV-4): not under the full-screen player (a channel starting is where every ms counts),
      // like the search index, recommendations and Sports; getAlts() still finishes it at once when needed.
      var top = app.top();
      if (top && top.name === 'player') { altsTimer = setTimeout(step, 10000); return; }
      var t0 = Date.now(), done = false;
      while (!done && Date.now() - t0 < ALT_SLICE_MS) done = j.job.step(ALT_SLICE_UNITS);
      var took = Date.now() - t0;
      j.ms += took; j.slices++; j.longest = Math.max(j.longest, took);
      if (!done) { altsTimer = setTimeout(step, 20); return; }
      app.alts = j.job.result(); altsCat = c; altsJob = null;
      if (app.perf) { app.perf.altsMs = j.ms; app.perf.altGroups = app.alts.count; app.perf.altsSlices = j.slices; app.perf.altsLongestSlice = j.longest; app.perf.altsSync = false; }
      if (app.alts.count) refreshScreens();
    };
    altsTimer = setTimeout(step, 1500);
  }

  // Backup sources of a live channel (round 7): the channel's own backup URLs (alts), then the other
  // channels of its station group in the preferred-quality order. {urls, labels}; labels name the channel
  // and its quality, never a URL. Hidden channels are left out.
  app.liveSources = function (ch) {
    if (!ch || ch.kind !== 'live' || !ch.url) return null;
    var CH = ITV.channels, view = app.lib.liveView(), pref = view.altQuality, h = app.hidden();
    // Never computed here: a zap or a start-up channel does not wait for the groups (ready 1.5 s after a load).
    var alts = altsCat === app.catalog ? app.alts : null, g = alts && ch._alt ? alts.groups[ch._alt] : null;
    // Other channels are backups only on the evidence the merge setting accepts ('List every copy' keeps the
    // strict evidence): a name-only match ("EVENT 01" in two PPV categories) never starts another channel.
    if (g && !CH.merges(g, view.merge === 'all' ? 'all' : 'strict')) alts = null;
    var others = CH.order(ch, alts, pref, function (x) { return x.url && !app.isBlocked(x, h); });
    if (!others.length) return null;
    var urls = [], labels = [], levels = [];
    function add(x, own) {
      var list = [x.url].concat(x.alts || []);
      for (var i = 0; i < list.length; i++) if (list[i] && urls.indexOf(list[i]) < 0) {
        var q = ITV.titles.qualityLabel(CH.quality(x)), s = app.sourceOf(x), multi = app.sources.length > 1;
        labels.push(x.title + (q && x.title.indexOf(q) < 0 ? '  \u00B7  ' + q : '') + (multi && s ? '  \u00B7  ' + s.name : '') + (i ? '  \u00B7  ' + t('player.backup') : ''));
        urls.push(list[i]);
        levels.push(CH.quality(x)); // known quality per URL, for auto quality (autoq.js)
      }
    }
    add(ch, true);
    for (var j = 0; j < others.length; j++) add(others[j]);
    // Lane C1: backups that worked on this TV go first. The chosen source (index 0) never moves, and a list
    // with no learned evidence keeps its order. Labels and levels follow their URLs.
    if (app.lib.pref('smartSources') !== false && urls.length > 2) {
      var r = ITV.streamlearn.rank(app.lib.sourceStats(), urls, Date.now());
      if (r.moved) {
        var l2 = [], q2 = [];
        for (var k = 0; k < r.order.length; k++) { l2.push(labels[r.order[k]]); q2.push(levels[r.order[k]]); }
        return { urls: r.urls, labels: l2, levels: q2 };
      }
    }
    return { urls: urls, labels: labels, levels: levels };
  };

  // A film's quality ladder for the player (autoq.movieLadder over its version group):
  // same language tags and codec only, one copy per level. Null when the provider gave
  // no real ladder — the film then plays exactly as before. Episodes get none: series
  // versions would need the same episode mapped across copies, which the catalog does
  // not prove, so auto quality honestly does not touch them.
  app.movieLadder = function (item) {
    if (!item || item.kind !== 'movie') return null;
    return ITV.autoq.movieLadder(item, app.versionsOf(item));
  };
  // The quality options every full-screen play carries (Settings > Playback).
  app.qualityOpts = function (levels) {
    if (!levels) return null;
    var floor = app.lib.pref('autoQualityFloor');
    return { levels: levels, auto: app.lib.pref('autoQuality') !== false,
      floor: [1, 2, 3].indexOf(floor) >= 0 ? floor : 2 };
  };

  // Own channel numbers; lists and zapping follow at once.
  function applyNumbers() {
    app.catalog.renumber(app.lib.data.chnum);
    if (app.liveContext) app.liveContext = app.liveContext.slice().sort(function (a, b) { return (a.num || 1e9) - (b.num || 1e9) || a._ord - b._ord; });
    app.refreshScreens();
  }
  // One channel's own number (swaps with the channel that had it).
  app.setChannelNumber = function (ch, n) {
    app.lib.setChannelNumber(ch, n, app.catalog.kinds.live);
    applyNumbers();
  };
  // The favorite channels, in the order given, become channels 1, 2, 3… (the channels that had
  // those numbers take the favorites' old numbers).
  app.numberFavorites = function (channels) {
    app.lib.setChannelNumbers(channels, app.catalog.kinds.live, 1);
    applyNumbers();
  };
  app.resetChannelNumbers = function () {
    app.lib.resetChannelNumbers();
    applyNumbers();
  };

  /* Pause and rewind live TV, on channels whose provider keeps an archive (Xtream catch-up). */
  var TIMESHIFT_BACK = 30 * 60000; // without a guide, the window starts 30 minutes back
  app.canTimeshift = function (ch) { return !!app.archive(ch); };
  // {item, startAt}: the archive from the programme's start (or 30 min back) up to now, opened at `at`.
  app.timeshiftAt = function (ch, at) {
    var now = Date.now(), prog = app.guide.nowNext(ch, at).now, days = app.archiveDays(ch);
    var from = prog && prog.start > now - days * 86400000 ? prog.start : Math.min(at, now) - TIMESHIFT_BACK;
    from = Math.floor(from / 60000) * 60000;
    var url = archiveUrl(ch, from, from + (Math.ceil((now - from) / 60000) + 1) * 60000);
    return {
      item: { id: ch.id + ':ts:' + from, kind: 'catchup', title: ch.title, logo: ch.logo, url: url, group: ch.group, catchupOf: ch.id, liveOf: ch, tsFrom: from },
      startAt: Math.max(0, Math.round((at - from) / 1000))
    };
  };

  app.toggleFavorite = function (item) {
    if (!item || item.unavailable) return;
    app.lib.noteIdentity(item);
    app.toast(app.lib.toggleFavorite(item.id) ? t('toast.favAdded') : t('toast.favRemoved'));
  };
  app.toggleWatchlist = function (item) {
    if (!item || item.unavailable || item.kind === 'live') return app.toggleFavorite(item);
    var target = item.kind === 'episode' ? (app.catalog.get(item.seriesId) || item) : item;
    app.lib.noteIdentity(target);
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
      app.engine.stop(); app.lib.flush(); // stop first: it reports the last progress, which the flush must then write
      app.store.set('profileId', id);
      root.location.reload();
    };
    var leavingKids = app.isKids() && app.profile && id !== app.profile.id;
    if (!trusted && app.lib.hasPin() && adultTarget && (leavingKids || (startup && anyKids))) app.requirePin(go); else go();
  };

  // Live channels the user can see: zapping and number entry never reach hidden or adult ones.
  app.visibleLive = function () { var h = app.hidden(); return app.catalog.kinds.live.filter(function (c) { return !ITV.catalog.isHidden(c, h); }); };

  /* ---------------- personalization (round 9) ---------------- */
  // Local, explainable rows for Home, the detail page and Live TV. Computed when a screen asks (Home or
  // a detail page being entered, never during full-screen playback) and cached per catalog, library
  // change count, visibility rules and time-of-day bucket; nothing here is sent anywhere.
  var REC = ITV.recommend, CS = ITV.chanstats, PERSONAL_TTL = 10 * 60000;
  var personalCache = { cat: null, rev: -1, sig: '', bucket: -1, at: 0, val: null };
  app.recOk = function (h) { h = h || app.hidden(); return function (it) { return !!it && !it.unavailable && !app.isBlocked(it, h); }; };
  app.personal = function () {
    var h = app.hidden(), sig = JSON.stringify(h), now = Date.now(), b = CS.bucketOf(now), L = app.lib, C = app.catalog;
    var pc = personalCache;
    if (pc.val && pc.cat === C && pc.rev === L.rev && pc.sig === sig && pc.bucket === b && now - pc.at < PERSONAL_TTL) return pc.val;
    var t0 = Date.now(), ok = app.recOk(h), val = { because: [], genres: [], series: [], channelsNow: [], pending: false };
    try {
      if (C.count()) {
        // Similar titles and genres need the catalog's index, built in idle slices; until it is ready
        // those rows wait (Home refreshes when it is), so opening Home never stalls on a big catalog.
        if (REC.ready(C)) {
          var ci = REC.collectionsInfo(C, L.collections());
          val.because = REC.because(C, L, { max: 2, limit: 20, ok: ok, userColl: ci.userColl, userLists: ci.userLists });
          val.genres = REC.genres(C, L, { limit: 8, ok: ok, now: now });
        } else if (L.history().length || L.favoriteIds().length || L.watchlistIds().length) { val.pending = true; prepareRecs(0); }
        val.series = REC.seriesActivity(C, L, { ok: ok, limit: 20 });
        val.channelsNow = app.channelsNow(h, now);
      }
    } catch (e) { /* a recommendation must never break Home */ }
    val.ms = Date.now() - t0;
    app.perf = app.perf || {};
    app.perf.personalMs = val.ms;
    personalCache = { cat: C, rev: L.rev, sig: sig, bucket: b, at: now, val: val };
    return val;
  };
  // Channels this profile watches at this time of day: [{item, why: {bucket, minutes}}].
  app.channelsNow = function (h, now) {
    h = h || app.hidden(); now = now || Date.now();
    var C = app.catalog;
    return CS.now(app.lib.channelStats(), now, { limit: 20, ok: function (id) { var ch = C.get(id); return !!ch && ch.kind === 'live' && !app.isBlocked(ch, h); } })
      .map(function (e) { return { item: C.get(e.id), why: CS.reason(e) }; });
  };
  // Live TV "Most watched": channels by watch time (all times of day).
  app.channelsMost = function (h) {
    h = h || app.hidden();
    var C = app.catalog;
    return CS.most(app.lib.channelStats(), Date.now(), { ok: function (id) { var ch = C.get(id); return !!ch && ch.kind === 'live' && !app.isBlocked(ch, h); } })
      .map(function (e) { return { item: C.get(e.id), why: CS.reason(e) }; });
  };
  // "You often watch this in the evening" for a channel, or '' without enough watching.
  app.channelWhy = function (ch) {
    if (!ch) return '';
    var list = CS.entries(app.lib.channelStats(), Date.now());
    for (var i = 0; i < list.length; i++) if (list[i].id === ch.id && list[i].total >= 3) {
      var r = CS.reason(list[i]);
      return r.bucket ? t('why.chBucket.' + r.bucket) : t('why.chOften');
    }
    return '';
  };
  // Titles like `item` for its "More like this" page: [{item, why}].
  app.similarTo = function (item, limit) {
    if (!item) return [];
    var ci = REC.collectionsInfo(app.catalog, app.lib.collections());
    try { return REC.similar(app.catalog, item, { ok: app.recOk(), limit: limit || 30, userColl: ci.userColl, userLists: ci.userLists }); } catch (e) { return []; }
  };
  // Explanation of a pick, from its strongest reasons ("Same genre: Drama · Directed by …").
  app.whyText = function (why) {
    var parts = [];
    for (var i = 0; i < (why || []).length && parts.length < 2; i++) {
      var w = why[i];
      if (w.k === 'year' && parts.length) continue; // a close year only explains when nothing stronger does
      parts.push(t('why.' + w.k, { v: w.v }));
    }
    return parts.join('  ·  ');
  };

  // The recommendation index is built in slices while nothing plays full screen (like the search index).
  // A pending step belongs to one catalog (recCat): a new catalog (refresh after a cache restore, the
  // full list after a partial one) replaces it, so its index is always built.
  var recTimer = null, recCat = null, recWaiters = [];
  function prepareRecs(delay) {
    var c = app.catalog;
    if (REC.ready(c)) { recsReady(c); return; }
    if (recTimer && delay && recCat === c) return;
    clearTimeout(recTimer);
    recCat = c;
    var step = function () {
      recTimer = null;
      if (app.catalog !== c) return;
      if (REC.ready(c)) { recsReady(c); return; }
      var top = app.top();
      if (top && top.name === 'player') { recTimer = setTimeout(step, 10000); return; }
      if (!REC.prepare(c, 1500)) { recTimer = setTimeout(step, 60); return; }
      recsReady(c);
    };
    recTimer = setTimeout(step, delay || 0);
  }
  function recsReady(c) {
    // Ready: rows that were waiting for it appear (only the screen on view rebuilds).
    if (personalCache.val && personalCache.val.pending) { personalCache.val = null; refreshScreens(); }
    var w = recWaiters; recWaiters = [];
    for (var i = 0; i < w.length; i++) if (w[i].c === c) { try { w[i].fn(); } catch (e) { /* a waiting screen must not stop the others */ } }
  }
  app.prepareRecs = prepareRecs;
  app.recsReady = function () { return REC.ready(app.catalog); };
  // fn() once the similarity index of the current catalog is complete; starts its idle build now
  // (slices, never one long pause). Used by the detail page to add "More like this" when it can.
  // A later call with the same key replaces the earlier one (a screen waits once).
  app.whenRecsReady = function (fn, key) {
    var c = app.catalog;
    if (REC.ready(c)) { fn(); return; }
    recWaiters = recWaiters.filter(function (w) { return w.c === c && (!key || w.key !== key); });
    recWaiters.push({ c: c, fn: fn, key: key || '' });
    prepareRecs(0);
  };

  // One minute of live watching is added per minute while a channel plays full screen (or in the
  // guide's corner window). Previews while browsing do not count. Nothing is added in a private session.
  app.chanTick = function () {
    var E = app.engine, top = app.top(), it = E && E.item;
    if (!it || E.state !== 'playing' || !top || (top.name !== 'player' && top.name !== 'guide')) return false;
    var ch = it.kind === 'live' ? it : it.liveOf && it.liveOf.kind === 'live' ? it.liveOf : null; // live pause/rewind counts for its channel
    if (!ch) return false;
    return app.lib.addChannelMinutes(ch.id, 1, Date.now());
  };

  // Private session: while on, nothing is added to history, progress, channel time or recommendations.
  // Kept in memory only: it ends when turned off or when the app restarts (switching profile restarts).
  app.isPrivate = function () { return !!(app.lib && app.lib.privateSession); };
  app.setPrivate = function (on) {
    if (on) app.lib.flush(); // what was watched before stays; nothing after this is kept
    app.lib.setPrivate(on);
    syncPrivateBadge();
    app.toast(t(on ? 'private.on' : 'private.off'), 4000);
    refreshScreens();
  };
  function syncPrivateBadge() {
    var el = $('privBadge');
    if (!el) {
      el = D.h('div', 'priv-badge hidden', t('private.badge'));
      el.id = 'privBadge';
      document.body.appendChild(el);
    }
    var top = app.top();
    // Over full-screen video the badge would cover the picture: the player shows it in its own controls.
    el.className = 'priv-badge' + (app.isPrivate() && !(top && top.name === 'player') ? '' : ' hidden');
  }
  app.syncPrivateBadge = syncPrivateBadge;
  // Settings > Reset recommendations: clears the signals (and, when asked, history and Continue Watching).
  app.resetRecommendations = function (alsoHistory) {
    app.lib.resetRecommendations(alsoHistory);
    personalCache.val = null;
    app.toast(t(alsoHistory ? 'recs.resetAll' : 'recs.resetDone'));
    refreshScreens();
  };

  /* ---------------- data loading ---------------- */

  function saveSources() { app.store.set('sources', app.sources); }
  app.saveSources = saveSources;

  // Final review (TV-2): the version groups of a full load are saved ('vgroups') with the saved copies
  // they come from (each source's snapshot time and count), so a start from those copies skips grouping.
  function groupsSig(res) {
    var parts = [String(res.items.length)];
    if (!app.sources.length) return '';
    for (var i = 0; i < app.sources.length; i++) {
      var st = res.status[app.sources[i].id];
      if (!st || !st.snapTs) return '';
      parts.push(app.sources[i].id + ':' + st.snapTs + ':' + st.count);
    }
    return parts.join('|');
  }
  /*
   * Progressive catalog loading. A catalog is built by ITV.catalog.BuildJob in ~8 ms slices (the
   * AltJob pattern), so a 50k+ catalog never freezes an old TV in one synchronous pass, and it is
   * published in stages: live channels first, then live + movies, then everything. Each stage is
   * its own whole catalog object, so caches keyed by catalog identity (search index,
   * recommendations, alternatives, personal rows) stay valid, and the final stage is built from
   * the full item list in its original order: the end result is the catalog the old synchronous
   * build produced. A newer build supersedes an unfinished one (buildSeq): a partial stage whose
   * download was overtaken by the next stage is simply dropped.
   * opts: {groups, carried, showProgress}. showProgress drives the busy overlay with a percentage
   * (before anything is published, or a manual refresh); once content is on screen the remaining
   * stages build in the background with longer yields and stage toasts report progress.
   * done() runs only if this build is the one published.
   */
  var buildSeq = 0, BUILD_SLICE_MS = 8, BUILD_SLICE_UNITS = 50;
  function buildCatalogAsync(items, opts, done) {
    opts = opts || {};
    var seq = ++buildSeq;
    var job = new ITV.catalog.BuildJob(items, opts.groups ? { groups: opts.groups } : null);
    var cpuMs = 0;
    function publish() {
      app.catalog = job.catalog;
      (opts.carried || []).forEach(function (sr) {
        var cur = app.catalog.get(sr.id), src = cur && app.sourceOf(cur);
        // Only while the source's server and login are unchanged: the episode URLs embed them.
        if (!cur || cur.seasons || !src || app.sourceSig(src) !== sr._sig) return;
        ['plot', 'genre', 'cast', 'director', 'backdrop', 'year'].forEach(function (k) { if (sr[k] && !cur[k]) cur[k] = sr[k]; });
        app.catalog.attachSeasons(cur, sr.seasons);
        cur._sig = sr._sig; // _details stays unset, so opening the series fetches the current list
      });
      if (app.lib.channelNumberCount()) app.catalog.renumber(app.lib.data.chnum);
      // Round 7: guide matches are remembered per channel list; channels that are the same station
      // (alternatives) are worked out shortly after, off the start-up path (app.getAlts).
      if (app.guide && app.guide.clearMemo) app.guide.clearMemo();
      app.perf = { catalogMs: cpuMs, items: app.catalog.count(), groupsRestored: !!app.catalog.groupsRestored };
      if (app.catalog.groupsRestored) app.groupsRestores = (app.groupsRestores || 0) + 1; // starts that reused the saved version groups (TV-2)
      prepareAlts();
      migrateV1();
      prepareSearch();
      prepareRecs(4000);
      refreshScreens();
      if (done) done();
    }
    var step = function () {
      if (seq !== buildSeq) return; // superseded by a newer stage or refresh
      var t0 = Date.now(), finished = false;
      while (!finished && Date.now() - t0 < BUILD_SLICE_MS) finished = job.step(BUILD_SLICE_UNITS);
      cpuMs += Date.now() - t0;
      if (finished) { publish(); return; }
      if (opts.showProgress) {
        if (job.phase === 'grouping') app.busy(true, t('setup.grouping'));
        else app.busy(true, t('setup.building', { n: job.total ? Math.floor(job.processed * 100 / job.total) : 100 }));
      }
      // Foreground (overlay up, nothing usable yet): yield just enough for a frame and a key.
      // Background (content on screen): the AltJob cadence, so browsing and playback win.
      setTimeout(step, opts.showProgress ? 0 : 20);
    };
    step(); // a small catalog finishes in this first slice, as the synchronous build did
  }
  // Series episode lists loaded on demand (Xtream), kept across a refresh and its stages.
  function carriedSeries() {
    var loaded = [];
    if (app.catalog && app.catalog.kinds) {
      app.catalog.kinds.series.forEach(function (sr) { if (sr._details && sr.seasons && sr._sig) loaded.push(sr); });
    }
    return loaded;
  }
  // The stages of a one-shot item list (saved catalog, M3U): cumulative subsets in the original
  // relative order, skipping a stage that adds nothing. The last stage is the full list itself.
  function catalogStages(items) {
    var counts = { live: 0, movie: 0, series: 0, episode: 0 }, i;
    for (i = 0; i < items.length; i++) if (counts.hasOwnProperty(items[i].kind)) counts[items[i].kind]++;
    var stages = [];
    if (counts.live && (counts.movie || counts.series || counts.episode)) {
      stages.push({ kind: 'live', items: items.filter(function (it) { return it.kind === 'live'; }) });
    }
    if (counts.movie && (counts.series || counts.episode)) {
      stages.push({ kind: 'movie', items: items.filter(function (it) { return it.kind === 'live' || it.kind === 'movie'; }) });
    }
    stages.push({ kind: 'series', items: items });
    return stages;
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

  /* ---------------- Subscription Center (lane C2; js/core/subscription.js) ----------------
     Remembers what each source's own account answer said during a refresh that already happens (no extra
     request, no polling), and shows an optional local expiry reminder. TV-wide, because sources are. */
  var subState = null;
  app.subState = function () {
    if (!subState) subState = ITV.subscription.clean(app.store.get('subs', null));
    return subState;
  };
  function subTrack(res, cacheOnly) {
    try {
      var SUB = ITV.subscription, st = app.subState(), now = Date.now(), changed = false;
      if (!cacheOnly) app.sources.forEach(function (s) { if (SUB.record(st, s, res.status[s.id], now)) changed = true; });
      if (SUB.prune(st, app.sources)) changed = true;
      if (changed) app.store.set('subs', st);
    } catch (e) { /* the Subscription Center never breaks a refresh */ }
  }
  // One reminder per call, the most urgent. Called AFTER the refresh's own toast (one toast element: the
  // "titles loaded" toast would replace it) and never while booting, on "Who's watching?", in a Kids profile or
  // over the full-screen player: it stays due, and nothing is marked until it is actually shown.
  app.subRemind = function () {
    try {
      var SUB = ITV.subscription, st = app.subState(), tp = app.top();
      if (app.booting || (tp && (tp.name === 'player' || tp.name === 'profiles'))) return;
      if (app.lib.pref('expiryReminder') === false || app.isKids()) return;
      var d = SUB.due(st, app.sources, Date.now());
      if (!d.length) return;
      if (SUB.markShown(st, d[0].id, d[0].rank)) app.store.set('subs', st);
      app.toast(SUB.reminderText(d[0], { t: t, plural: I18N.plural }), 7000);
    } catch (e) { /* never breaks a refresh */ }
  };

  // refresh({cacheOnly, quiet, forceGuide}, done). forceGuide: fetch the guide now even if the saved
  // copy is recent (a failed fetch still falls back to the saved copy; it is never deleted first).
  app.refresh = function (opts, done) {
    opts = opts || {};
    // A request made while another load runs is done right after it (the latest request wins).
    if (app.loading) { app.pendingRefresh = { opts: opts, done: done }; if (!opts.quiet) app.busy(true, t('setup.loading')); return; }
    app.loading = true;
    if (!opts.quiet) app.busy(true, t('setup.loading'));
    var loadStart = Date.now();
    var hadCatalog = app.catalog.count() > 0; // a refresh keeps the old catalog until the new one is whole
    var prevCat = hadCatalog ? app.catalog : null; // the lists held before this refresh, for catalog changes (lane G1b)
    var carried = carriedSeries();
    var published = false; // a stage of this load is on screen
    function stageToast(kind) {
      if (opts.quiet && !opts.cacheOnly) return;
      if (kind === 'live') app.toast(t('toast.moreLoading'), 4000);
      else if (kind === 'movie') app.toast(t('toast.moviesReady'), 4000);
    }
    if (!opts.cacheOnly) app.sources.forEach(function (s) { hz('sourceAttempt', s); });
    ITV.sources.loadAll(app.sources, app.cache, {
      cacheOnly: opts.cacheOnly,
      progress: function (s, step) { if (!opts.quiet && !published && !hadCatalog) app.busy(true, t('setup.loadingStep', { s: s.name, k: step === 'start' ? '…' : t('nav.' + (step === 'live' ? 'live' : step === 'movie' ? 'movies' : 'series')) })); },
      // First load (nothing to show yet): open with the channels, then add the movies, while the
      // series still download. Each stage builds in slices and publishes whole.
      partial: !opts.cacheOnly && !hadCatalog ? function (items, kind) {
        buildCatalogAsync(items, { showProgress: !published }, function () {
          published = true;
          app.busy(false); app.goHomeFromSetup(); stageToast(kind);
        });
      } : null
    }, function (err, res) {
      var sig = groupsSig(res);
      // A start from the saved copies: read the saved version groups first (a full load groups afresh).
      if (sig && opts.cacheOnly) app.cache.get('vgroups', function (e, snap) { var hit = !!(snap && snap.sig === sig); finish(res, hit ? snap.groups : null, hit ? '' : sig); });
      else finish(res, null, sig);
    });
    // saveSig: save this build's version groups under it (empty: they are saved already).
    function finish(res, groups, saveSig) {
      var loadMs = Date.now() - loadStart;
      app.status = res.status;
      app.epgUrls = res.epgUrls;
      var now = Date.now();
      app.sources.forEach(function (s) { var st = res.status[s.id]; if (st && st.ok) s.lastRefresh = now; });
      saveSources();
      // Nothing published yet and nothing to keep: a one-shot list (saved catalog, M3U) still
      // opens in stages, live first. Otherwise the full list builds (in slices) behind whatever
      // is on screen and publishes whole; app.loading stays true until then, so a refresh asked
      // for meanwhile queues as before and the cache / guide / done order is unchanged.
      var stages = !published && !hadCatalog && res.items.length ? catalogStages(res.items) : [{ kind: 'series', items: res.items }];
      (function nextStage(i) {
        var stage = stages[i], last = i === stages.length - 1;
        buildCatalogAsync(stage.items, {
          groups: last ? groups : null,
          carried: last ? carried : null,
          showProgress: !published && (!opts.quiet || !hadCatalog)
        }, function () {
          if (!last) {
            published = true;
            app.busy(false); app.goHomeFromSetup(); stageToast(stage.kind);
            nextStage(i + 1);
            return;
          }
          app.loading = false;
          app.busy(false);
          if (saveSig) app.cache.set('vgroups', { sig: saveSig, groups: app.catalog.variantSnapshot() });
          // Reading the saved catalog vs a full network refresh; the build itself is timed separately.
          hz('timing', opts.cacheOnly ? 'cacheRestore' : 'networkLoad', loadMs);
          hz('timing', 'catalogBuild', app.perf.catalogMs);
          if (!opts.cacheOnly) app.sources.forEach(function (s) { hz('sourceResult', s, res.status[s.id]); });
          subTrack(res, !!opts.cacheOnly);
          if (!opts.cacheOnly) reconcileIdentity(res);
          if (!opts.cacheOnly) catalogChanges(prevCat, app.catalog, res); // without a previous catalog: the starting point
          loadGuide(res.epgUrls, !!opts.cacheOnly, !!opts.forceGuide && !opts.cacheOnly);
          if (!opts.quiet && !opts.cacheOnly) app.toast(I18N.plural('toast.loaded', app.catalog.count()));
          app.subRemind();
          if (done) done(res);
          refreshScreens();
          setTimeout(maybeTips, 600);
          var next = app.pendingRefresh;
          if (next) { app.pendingRefresh = null; app.refresh(next.opts, next.done); }
        });
      })(0);
    }
  };

  // Identity repair (lane G1; js/core/identity.js), after a whole network refresh only: saved entries follow a title whose
  // id changed when provider metadata proves it is the same one. Needs each source's whole answer, so nothing is moved
  // from a source or kind that failed, came partial, or was read from the saved copy. Never deletes, never breaks a refresh.
  function reconcileIdentity(res) {
    try {
      var h = app.hidden(), present = {};
      app.sources.forEach(function (s) { present[s.id] = 1; });
      var r = app.lib.reconcileIdentity(app.catalog, {
        present: function (sid) { return !!present[sid]; },
        fresh: wholeKind(res),
        allowed: function (it) { return !app.isBlocked(it, h) && !(app.isKids() && it.adult); }
      });
      // A moved own channel number applies to the catalog now, not at the next refresh.
      if (r && r.changed && r.changed.indexOf('chnum') >= 0) app.catalog.renumber(app.lib.data.chnum);
    } catch (e) { /* identity repair never breaks a refresh */ }
  }

  // Did this refresh answer the kind of this source whole (not failed, partial, unsupported, carried, nor the saved copy)?
  function wholeKind(res) {
    return function (sid, kind) {
      var st = res.status[sid];
      if (!st || !st.ok || st.fromCache) return false;
      var bad = [].concat(st.unsupported || [], st.failed || [], st.degraded || [], st.carried || []);
      return bad.indexOf(kind) < 0;
    };
  }
  // Does the source not offer this kind at all (an Xtream provider without series)? Then there is nothing to compare
  // and nothing went wrong: the catalog changes say nothing about it.
  function naKind(res) {
    return function (sid, kind) {
      var st = res.status[sid];
      if (!st || !st.ok || st.fromCache) return false;
      var bad = [].concat(st.failed || [], st.degraded || [], st.carried || []);
      return (st.unsupported || []).indexOf(kind) >= 0 && bad.indexOf(kind) < 0;
    };
  }

  // Catalog changes (lane G1b; js/core/catchanges.js): the lists held before this network refresh against the new ones,
  // for the sources and kinds answered whole. A small device-wide state in the cache (catalog facts, no viewing data);
  // each profile's gates apply where it is shown (Health Center, Home). Never breaks a refresh, never deletes a title.
  var chgState = null;
  app.catChanges = function () { return chgState; };
  function loadChanges(then) {
    if (chgState) return then && then();
    app.cache.get('catchg', function (e, v) { if (!chgState) chgState = ITV.catchanges.clean(v); if (then) then(); });
  }
  app.loadCatChanges = loadChanges;
  function catalogChanges(prevCat, curCat, res) {
    // After the refresh has published (its done callback and screens first): the compare never delays them.
    setTimeout(function () { loadChanges(function () {
      try {
        var r = ITV.catchanges.run(chgState, prevCat, curCat, { now: Date.now(), whole: wholeKind(res), na: naKind(res),
          sources: app.sources.map(function (s) { return { id: s.id, fp: ITV.sources.fingerprint(s) }; }) });
        if (r.changed) app.cache.set('catchg', chgState); // a refused write keeps the state in memory; the next refresh saves it
        // The screens drew before the compare ran (Home's first-seen row, the Health Center): show what it found.
        if (r.shown) changeScreens();
      } catch (e) { /* catalog changes never break a refresh */ }
    }); }, 0);
  }
  // The only screens that show catalog changes: Home (first-seen row) and the Health Center.
  function changeScreens() {
    ['home', 'health'].forEach(function (n) { var s = app.screens[n]; if (s && s.dataChanged) s.dataChanged(); });
  }
  // Does every kind carry provider dates (Catalog.recentlyAdded needs 3)? Then Home never shows first seen.
  function providerDated() {
    return ['movie', 'series'].every(function (kind) {
      var list = app.catalog.kinds[kind] || [], n = 0;
      for (var i = 0; i < list.length && n < 3; i++) if (list[i].added > 0) n++;
      return n >= 3;
    });
  }
  // Shown gates for one profile: what it may see now (the same gate as Home), and a title that left the catalog by its
  // saved category and adult flag (catchanges.goneAllowed; never in a Kids profile).
  app.catChangesSummary = function () {
    if (!chgState) return null;
    var h = app.hidden(), hs = ITV.catchanges.hiddenHashes(h), kids = app.isKids(), hideAdult = kids || !!app.lib.pref('hideAdult'), d = app.lib.data;
    return ITV.catchanges.summary(chgState, { now: Date.now(), named: 5,
      get: function (id) { return app.catalog.get(id) || null; },
      allowed: function (it) { return !app.isBlocked(it, h) && !(kids && it.adult); },
      allowedGone: function (g) { return ITV.catchanges.goneAllowed(g, h, kids, hideAdult, hs); },
      saved: function (id) { return [d.favorites, d.watchlist, d.progress, d.watched].some(function (m) { return Object.prototype.hasOwnProperty.call(m, id) && !!m[id]; }); } });
  };
  // Films / series first seen on this TV (newest first) that this profile may see; [] before any comparison.
  app.firstSeen = function (kind) {
    if (!chgState) return [];
    return ITV.catchanges.firstSeen(chgState, kind, Date.now()).map(function (id) { return app.catalog.get(id); }).filter(Boolean);
  };

  // After adding a source: Home, unless the viewer already moved on (a first load opens early).
  app.goHomeFromSetup = function () { var tp = app.top(); if (!tp || tp.name === 'welcome' || tp.name === 'source') app.go('home'); };

  // Health Center guide statistics (TV-5): every live channel is resolved against the guide, in 8 ms slices
  // after a quiet moment, never under the full-screen player; the Health Center finishes it when opened.
  var gsJob = null, gsTimer = null;
  function prepareGuideStats(guide) {
    clearTimeout(gsTimer); gsJob = null;
    if (!app.health || !ITV.health.GuideStatsJob) return;
    var j = gsJob = { guide: guide, cat: app.catalog, job: new ITV.health.GuideStatsJob(guide, app.catalog) };
    var step = function () {
      if (gsJob !== j) return;
      if (app.guide !== j.guide || app.catalog !== j.cat) { gsJob = null; return; } // a newer load counts again
      var top = app.top();
      if (top && top.name === 'player') { gsTimer = setTimeout(step, 10000); return; }
      var t0 = Date.now(), done = false;
      while (!done && Date.now() - t0 < 8) done = j.job.step(50);
      if (!done) { gsTimer = setTimeout(step, 30); return; }
      gsJob = null;
      hz('guideStatsDone', j.job.result());
    };
    gsTimer = setTimeout(step, 2500);
  }
  app.finishGuideStats = function () {
    var j = gsJob;
    if (!j) return;
    clearTimeout(gsTimer); gsJob = null;
    if (app.guide !== j.guide || app.catalog !== j.cat) return;
    try { j.job.step(Infinity); hz('guideStatsDone', j.job.result()); } catch (e) { /* diagnostics never break the app */ }
  };

  // force: ignore the saved copy's age (Refresh guide / Refresh now); the saved copy stays the fallback.
  function loadGuide(urls, cacheFirst, force) {
    if (!urls.length) { app.guide = new ITV.xmltv.Guide(null); app.guideKey = ''; return; }
    app.guideLoading = true; app.guideTried = Date.now();
    var g0 = Date.now(), key = urls.join('|');
    ITV.sources.loadEpg(urls, app.catalog, app.cache, force ? 0 : cacheFirst ? 24 * 3600000 : 6 * 3600000, function (err, guide, fromCache, info) {
      app.guideLoading = false;
      bindGuide(guide);
      // A failed fetch still returns the cached or an empty guide: only a real load counts as fresh.
      if (guide) {
        // Never trade a working guide for an empty one from a failed fetch of the same guide links.
        if (err && app.guide && app.guideKey === key && !hasProgrammes(guide) && hasProgrammes(app.guide)) guide = app.guide;
        else { app.guide = guide; app.guideKey = key; }
        // The guide's age is when it was downloaded: a copy read from the saved cache keeps its own date
        // (round 7 fix: it counted as fresh, so a day-old saved guide waited another 12 h for upkeep).
        if (!err) app.guideAt = fromCache && info && info.updated ? info.updated : Date.now();
        if (!fromCache) hz('timing', 'guideLoad', Date.now() - g0);
        // Final review (TV-5): the match counts are worked out in idle slices (prepareGuideStats), not here.
        hz('guideResult', info || { ok: !err, error: err && err.code }, null);
        prepareGuideStats(guide);
        refreshScreens(true);
      }
      // Lane C3: a manual match was made while this download ran with the older id list. One follow-up, only when the
      // loaded guide still lacks a wanted guide channel and the TV is online (never a loop: the flag is cleared first).
      if (app.guideRefetch) {
        app.guideRefetch = false;
        if (app.guide && app.lib && app.epgUrls && app.epgUrls.length && P.online() && ITV.epgmap.uncovered(app.lib.epgMap(), app.guide).length) loadGuide(app.epgUrls, false, true);
      }
    }, app.lib ? ITV.epgmap.wantedIds(app.lib.epgMap()) : []);
  }
  app.loadGuide = loadGuide;

  /* ---------------- manual guide matches (lane C3, js/core/epgmap.js) ---------------- */
  // Opt-in and per profile. The automatic matching stays the default: an override only decides for its own channel and
  // only while the guide channel is still there, still has its name and has programmes (otherwise the automatic match
  // is used and Health Center lists the override as unresolved).
  // Hash of the source's host, never the host: a mapping stops applying if its source now points at another provider.
  app.epgProvider = function (ch) {
    var src = ch && app.sourceOf(ch);
    return src ? U.hash('p|' + String(ITV.sources.hostOf(src.type === 'xtream' ? src.server : src.url) || '').toLowerCase()) : '';
  };
  // Mapping is for a live channel the viewer can see: never hidden, adult or Kids-blocked, never in a Kids profile.
  // h: the app.hidden() map when the caller already has it (one per call, not one per mapped channel).
  app.epgAllowed = function (ch, h) { return !!ch && ch.kind === 'live' && !app.isKids() && !!app.catalog.get(ch.id) && !app.isBlocked(ch, h); };
  function epgHide() { return !!app.lib.pref('hideAdult') || app.isKids(); }
  app.epgOpts = function () { return { guide: app.guide, allowed: app.epgAllowed, provider: app.epgProvider, hideAdult: epgHide() }; };
  // The hook the guide calls for every channel it resolves. The gate and the adult rule are decided here, at apply time
  // (a match saved earlier stops applying when Hide adult or a Kids profile begins). The hidden map is worked out once
  // per guide memo (a new memo starts whenever the guide, the lists or the visibility rules change).
  var epgHid = { memo: null, h: null };
  app.epgResolve = function (item, guide) {
    var memo = guide && guide._memo || null, h;
    if (memo && epgHid.memo === memo) h = epgHid.h;
    else { h = app.hidden(); epgHid = { memo: memo, h: h }; }
    return ITV.epgmap.resolve(app.lib.epgMap(), guide, item, { provider: app.epgProvider, allowed: function (ch) { return app.epgAllowed(ch, h); }, hideAdult: epgHide() });
  };
  // Every manual match against this guide and these lists (Health Center); hidden / adult / Kids-blocked channels are not
  // listed. Worked out once per guide, list, library change and visibility rule: Health redraws reuse it.
  var epgRep = null;
  app.epgReport = function () {
    var hide = epgHide(), key = app.guide, c = epgRep;
    if (c && c.guide === key && c.cat === app.catalog && c.rev === app.lib.rev && c.hide === hide && c.src === app.sources) return c.val;
    var h = app.hidden();
    var val = ITV.epgmap.report(app.lib.epgMap(), app.guide, function (id) { return app.catalog.get(id) || null; },
      { allowed: function (ch) { return app.epgAllowed(ch, h); }, provider: app.epgProvider, hideAdult: hide });
    epgRep = { guide: key, cat: app.catalog, rev: app.lib.rev, hide: hide, src: app.sources, val: val };
    return val;
  };
  // A Kids profile has no manual matches to show or fix.
  app.epgUnresolved = function () { return app.lib.epgMapCount() && !app.isKids() ? ITV.epgmap.unresolved(app.epgReport()) : 0; };
  function bindGuide(g) { if (g && g.setOverrides) g.setOverrides(app.lib && app.lib.epgMapCount() ? app.epgResolve : null); return g; }
  // The overrides changed: a new Guide over the same loaded data (a new identity drops every cached match: Live TV rows,
  // On TV search, Sports Center, Health counts). reload: also fetch the guide again, so the programmes of a newly chosen
  // guide channel are kept (the saved guide only holds channels the automatic matching wanted).
  app.epgMapChanged = function (reload) {
    var old = app.guide;
    if (old) {
      var g = new ITV.xmltv.Guide(old);
      app.guide = bindGuide(g);
      prepareGuideStats(g);
    }
    var want = !!(reload && app.epgUrls && app.epgUrls.length), fetching = want && !app.guideLoading;
    if (fetching) loadGuide(app.epgUrls, false, true);
    // A download is already running with the older id list: when it ends, loadGuide fetches once more if still needed.
    else if (want && P.online()) { app.guideRefetch = true; fetching = true; }
    refreshScreens(true);
    return fetching;
  };
  function hasProgrammes(g) { for (var k in g.programmes) if (g.programmes.hasOwnProperty(k)) return true; return false; }

  function refreshScreens(guideOnly) {
    // Visibility rules (Hide adult, hidden categories) may have changed: manual guide matches are decided again.
    if (!guideOnly && app.insightsGate) app.insightsGate();
    if (!guideOnly && app.guide && app.guide.clearMemo && app.lib && app.lib.epgMapCount()) app.guide.clearMemo();
    for (var k in app.screens) if (app.screens.hasOwnProperty(k) && app.screens[k].dataChanged) {
      if (!guideOnly || app.screens[k].guideAware) app.screens[k].dataChanged(guideOnly);
    }
    renderRail();
    app.a11yPoke();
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
    // Any key while the launch intro is up only skips it (js/ui/brand.js).
    if (app.intro && app.intro.key()) { e.preventDefault(); e.stopPropagation(); app.lastInput = Date.now(); return; }
    var k = P.keyOf(e);
    if (!k) return;
    app.lastInput = Date.now();
    // The first key only wakes the screen from the screensaver.
    if (saverOn) { hideSaver(); e.preventDefault(); e.stopPropagation(); return; }
    var t0 = nowMs();
    var handled = dispatch(k);
    visualKey(k, t0);
    if (handled) { e.preventDefault(); e.stopPropagation(); }
    app.a11yPoke();
  }

  // A logical key from the phone companion takes the same path as the remote (intro, screensaver, dispatch).
  app.remoteKey = function (k) {
    app.lastInput = Date.now();
    // The last physical key may have been a digit or Backspace typed into a dialog; this key is not typing.
    if (UI.resetTyped) UI.resetTyped();
    if (app.intro && app.intro.key()) return true;
    if (saverOn) { hideSaver(); return true; }
    var handled = dispatch(k);
    app.a11yPoke();
    return handled;
  };

  // The key contract, frozen (docs/LEDGER.md "Back and colour-key contract"): a dialog layer
  // takes every key first, then the player, then the rail, then the screen (its zones first),
  // then Back, then the rail again from a root screen's start edge, then Green for Search.
  // Back itself walks one step out at a time: layer -> zone -> screen -> rail / Home -> exit.
  // The INFO panel, "What can I do here?": generated from the one hint registry
  // (js/core/keyhelp.js) -- where you are, what the colours do here, and where
  // Back goes. It is a plain menu dialog, so Back / OK on Close dismisses it
  // and focus returns to the screen untouched underneath.
  app.showKeyHelp = function (name) {
    var cur = app.top();
    name = name || (cur && cur.name);
    var KH = ITV.keyhelp;
    if (!KH || !KH.entry(name)) return false;
    var variant = cur && cur.name === name && cur.helpVariant ? cur.helpVariant() : '';
    var title = name === 'collection' && cur && cur.params && cur.params.topic
      ? t('topic.' + cur.params.topic) : t(KH.titleKey(name));
    var items = KH.panelHints(name, variant).map(function (x) {
      return { label: t('help.key.' + x[0]) + ' \u2014 ' + t(x[1]), value: x[0] };
    });
    items.push({ label: t('common.close'), value: 'close' });
    UI.menu({ title: t('help.title'), tag: 'keyhelp',
      text: t('help.where', { s: title }) + '\n' + t('help.backLine', { s: t(KH.backKey(name)) }),
      items: items, focus: items.length - 1 });
    return true;
  };
  function dispatch(k) {
    // Mid-flight keys act at once underneath: the overlay is removed first,
    // then this same key is handled normally below (Back seeds the reversal).
    if (ITV.posterDoor) ITV.posterDoor.key(k);
    if (UI.modalOpen()) {
      // INFO already owns the programme card (Live TV, guide, live player):
      // pressing it again while that card is open asks what else can be done here.
      var mi = k === 'INFO' && UI.modalInfo ? UI.modalInfo() : null;
      if (mi && mi.tag === 'programme') { UI.closeModal(); return app.showKeyHelp(); }
      return UI.modalKey(k);
    }
    var cur = app.top();
    if (!cur) return false;
    if (k === 'INFO') {
      if (app.zone === 'rail' && cur.root) return app.showKeyHelp('rail');
      // Only where INFO was unhandled: Live TV / guide / player keep their own
      // INFO (programme card, OSD) -- see js/core/keyhelp.js info modes.
      if (ITV.keyhelp && ITV.keyhelp.infoMode(cur.name) === 'panel' &&
          !(cur.helpBlocked && cur.helpBlocked())) return app.showKeyHelp();
    }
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
    if (ITV.posterDoor) ITV.posterDoor.cancel();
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
    if (ITV.posterDoor) ITV.posterDoor.cancel();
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

  function onWheel(e) { if (ITV.posterDoor) ITV.posterDoor.cancel(); var n = Date.now(); if (n - lastWheel < 150) return; lastWheel = n; dispatch(e.deltaY > 0 ? 'DOWN' : 'UP'); app.a11yPoke(); }

  /* ---------------- parental PIN ---------------- */
  // requirePin(fn): runs fn at once without a PIN, or after the right PIN. One unlock lasts 5 minutes.
  var PIN_UNLOCK_MS = 5 * 60000, PIN_TRIES = 5, PIN_LOCK_MS = 60000;
  app.requirePin = function (fn) {
    // Nothing behind the PIN is done for the phone companion: it answers pin_required and the TV shows no PIN dialog.
    if (app.companionActing && app.lib.hasPin()) { app.companionRefused = 'pin'; return; }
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
      app.engine.stop(); app.lib.flush(); P.exit();
    }, minutes * 60000);
  };
  app.sleepLeft = function () { return app.sleepAt ? Math.max(1, Math.round((app.sleepAt - Date.now()) / 60000)) : 0; };

  /* ---------------- comfort: text size, screensaver, "Still watching?", remote tips ---------------- */
  app.lastInput = Date.now();
  // Final review (F4): after settings arrive from outside (a settings backup code, a transfer code), make
  // every stored setting take effect now, as the individual Settings rows do.
  app.applyPrefs = function () {
    app.applyTheme(); app.applyMotion(); app.applySpeech(); app.applyTextSize(); app.applySubStyle(); app.applyEngineOptions(); app.homeBgSync(); app.applyReadBar(); app.applyVisualTier();
    ITV.dom.cleanTitles = !!app.lib.pref('cleanTitles');
  };
  app.applyTextSize = function () {
    document.body.className = document.body.className.replace(/ ?\btext-large\b/g, '') + (app.lib.pref('textSize') === 'large' ? ' text-large' : '');
  };
  // Round 6: colour theme as a body class (true black needs none; Midnight and High contrast override colours).
  app.applyTheme = function () {
    var th = app.lib.theme();
    document.body.className = document.body.className.replace(/ ?\btheme-\w+/g, '') + (th !== 'oled' ? ' theme-' + th : '');
  };

  /* ---------------- Round 11: accessibility (reduce motion, spoken focus) ---------------- */
  var A11Y = ITV.a11y, announcer = null, modalSaid = null;
  // Reduce motion: the setting, or the system preference where the engine reports one.
  app.reducedMotion = function () {
    return A11Y.reducedMotion(app.lib && app.lib.pref('reduceMotion'), root.matchMedia ? function (q) { return root.matchMedia(q); } : null);
  };
  app.applyMotion = function () {
    document.body.className = document.body.className.replace(/ ?\breduce-motion\b/g, '') + (app.reducedMotion() ? ' reduce-motion' : '');
  };
  // The modern visual tier as a body class: the CSS twin of the JS gates for
  // the loading shine (skeleton pulse, poster blur-up; js/core/favart.js).
  // Compat carries no class and pays nothing for either effect.
  app.applyVisualTier = function () {
    var modern = false;
    try { modern = app.visualCap().tier === 'modern'; } catch (e) { modern = false; }
    document.body.className = document.body.className.replace(/ ?\bvisual-modern\b/g, '') + (modern ? ' visual-modern' : '');
  };
  // The element that has the remote's focus: a dialog's item, the open rail's item, or the top screen's.
  function focusedEl() {
    if (saverOn) return null;
    if (UI.modalOpen()) { var m = document.querySelector('.modal'); return m ? m.querySelector('.focused') : null; }
    var cur = app.top();
    if (!cur) return null;
    if (app.zone === 'rail' && cur.root) return $('rail').querySelector('.focused');
    return cur.el && cur.el.querySelector ? cur.el.querySelector('.focused') : null;
  }
  function focusedText() {
    var el = focusedEl();
    if (!el) return '';
    var txt = A11Y.labelOf(el), m = UI.modalOpen() ? document.querySelector('.modal') : null;
    // A dialog says its title once, with the first item that has the focus.
    if (m && m !== modalSaid) {
      modalSaid = m;
      var title = m.querySelector('.modal-title');
      if (title && title.textContent) txt = A11Y.clean(title.textContent) + '. ' + txt;
    }
    if (!m) modalSaid = null;
    return txt;
  }
  app.focusedText = focusedText; // read by the browser checks
  app.applySpeech = function () {
    var on = app.lib.pref('a11ySpeak') !== false;
    if (announcer) announcer.setOn(on);
    var live = $('a11yLive');
    if (live && !on) live.textContent = '';
  };
  // Focus reading bar (pref focusReadBar, off by default): the visible twin of the Announcer.
  // It updates at once on every poke (the spoken text still waits for focus to settle), shows the
  // focused item's full labelOf text with its position, and touches no layout: one fixed bar
  // above the hints, pointer-transparent. Hidden in the player, in cinema mode, under any dialog
  // (a secret field is never echoed big) and on the screensaver (A11Y.readBarVisible).
  function syncReadBar() {
    var bar = $('focusReadBar');
    if (!bar) return;
    var cur = app.top();
    var on = A11Y.readBarVisible({ pref: !!(app.lib && app.lib.pref('focusReadBar')), screen: cur && cur.name,
      modal: UI.modalOpen(), saver: saverOn,
      cinema: !!(cur && cur.el && /(^| )cinema( |$)/.test(cur.el.className || '')) });
    var el = on ? focusedEl() : null;
    var text = el ? A11Y.labelOf(el, 1000) : '';
    if (!text) { bar.className = 'focus-readbar hidden'; return; }
    var pos = A11Y.positionOf(el);
    $('focusReadText').textContent = text;
    var posEl = $('focusReadPos');
    posEl.textContent = pos ? t('a11y.position', { n: pos.n, total: pos.total }) : '';
    posEl.style.display = pos ? '' : 'none';
    D.dirAuto(bar, text);
    bar.className = 'focus-readbar';
  }
  app.applyReadBar = syncReadBar;
  // Called after keys, pointer moves and background updates: speaks once focus has settled.
  app.a11yPoke = function () { if (announcer) announcer.poke(); syncReadBar(); };
  function initA11y() {
    var live = $('a11yLive');
    if (!live) return;
    announcer = new A11Y.Announcer({ read: focusedText, write: function (text) { live.textContent = text; } });
    app.applySpeech();
  }

  // Screensaver (OLED care): after the chosen idle time anywhere but a playing video, a dark screen
  // with a clock that moves every minute. Any key or pointer move wakes it, and the waking key is
  // not executed (onKey / remoteKey above). Ambient (js/core/ambient.js) is its richer form on
  // browsing / detail screens: after three idle minutes, the current title's artwork crossfades
  // in dim behind the clock, its name and the one real sub-line (next episode / programme on
  // now). Every gate lives in the pure module; where Ambient may not run, the plain saver keeps
  // its own chosen time exactly as before.
  var saverOn = false, saverEl = null, ambientOn = false, saverClock = null, saverInfo = null;
  var ambientFrames = [], ambientStep = 0, ambientSince = 0;
  // Favorites artwork for the launch collage and the Ambient rotation
  // (js/core/favart.js decides; this only resolves). Local catalog only --
  // at launch that is the saved catalog the cache refresh just read, so no
  // network is ever waited on. The viewer gate applies exactly as on Home:
  // hidden, adult-hidden and Kids-blocked favorites never lend artwork.
  app.favArtEntries = function (size) {
    var out = [];
    if (!app.lib || !ITV.homeart) return out;
    var ids = app.lib.favoriteIds(), h = app.hidden();
    for (var i = 0; i < ids.length && out.length < 24; i++) {
      var it = app.catalog.get(ids[i]);
      if (!it || it.kind === 'live' || it.kind === 'genre' || app.isBlocked(it, h)) continue;
      var art = ITV.homeart.artFor(it);
      if (art) out.push({ art: U.artUrl(art, size || 'w1280'), title: D.title(it), sub: '' });
    }
    return out;
  };
  function buildSaver() {
    saverEl = D.h('div', 'saver');
    var bgA = D.h('div', 'saver-bg saver-bg-on'), bgB = D.h('div', 'saver-bg');
    bgB.style.opacity = '0';
    saverEl.appendChild(bgA); saverEl.appendChild(bgB);
    saverEl.appendChild(D.h('div', 'saver-shade'));
    saverInfo = D.h('div', 'saver-info');
    saverClock = D.h('div', 'saver-clock');
    saverInfo.appendChild(saverClock);
    saverInfo.appendChild(D.h('div', 'saver-title'));
    saverInfo.appendChild(D.h('div', 'saver-sub'));
    saverEl.appendChild(saverInfo);
    document.body.appendChild(saverEl);
    saverEl.addEventListener('mousemove', function () { app.lastInput = Date.now(); hideSaver(); });
    saverEl.addEventListener('click', function (e) {
      app.lastInput = Date.now(); hideSaver();
      if (e && e.stopPropagation) e.stopPropagation(); // the waking click selects nothing underneath
    });
  }
  function showSaver() {
    if (!saverEl) buildSaver();
    ambientOn = false;
    saverOn = true; saverEl.className = 'saver show'; moveSaver();
  }
  function showAmbient(info) {
    if (!saverEl) buildSaver();
    ambientOn = true;
    saverOn = true; saverEl.className = 'saver show ambient';
    saverInfo.style.left = ''; saverInfo.style.top = ''; // the plain saver's random spot must not pin Ambient
    // The current title first, then the viewer's favorites (lane F7): one
    // frame, or no valid favorite, keeps the single picture exactly as before.
    ambientFrames = ITV.favart ? ITV.favart.frames(info, app.favArtEntries('w1280')) : [info];
    ambientStep = 0;
    ambientSince = Date.now();
    setAmbientFrame(ambientFrames[0] || info);
    moveSaver();
  }
  // One Ambient frame: clock block text plus the artwork crossfade (opacity
  // only, slow in CSS). The current title's URL is the one its screen already
  // loaded; a favorite's backdrop is the hero's w1280 URL, so both come from
  // the browser cache in the common case and nothing new is requested by URL.
  function setAmbientFrame(info) {
    var title = saverInfo.childNodes[1], sub = saverInfo.childNodes[2];
    title.textContent = info.title || '';
    D.dirAuto(title, info.title || '');
    sub.textContent = info.sub || '';
    D.dirAuto(sub, info.sub || '');
    var front = saverEl.childNodes[0], back = saverEl.childNodes[1];
    if (info.art) {
      back.style.backgroundImage = 'url("' + info.art.replace(/["\\\n\r]/g, '') + '")';
      back.className = 'saver-bg saver-bg-on';
      front.className = 'saver-bg';
      saverEl.insertBefore(back, front);
      setTimeout(function () { if (ambientOn) { back.style.opacity = ''; front.style.opacity = '0'; } }, 30);
    }
  }
  function moveSaver() {
    if (!saverOn) return;
    saverClock.textContent = U.formatTime(Date.now());
    if (ambientOn) {
      // Favorites rotation (lane F7): a slow crossfade to the next frame
      // every ROTATE_MS, on checkIdle's own cadence -- no extra timer. Every
      // entry gate was asked before Ambient showed; while it is up, keys and
      // clicks only wake it, so nothing can open under the rotation.
      if (ITV.favart && ITV.favart.canRotate(ambientFrames) &&
          Date.now() - ambientSince >= ITV.favart.ROTATE_MS) {
        ambientSince = Date.now();
        ambientStep++;
        setAmbientFrame(ITV.favart.frameAt(ambientFrames, ambientStep));
      }
      // Burn-in care: the whole block steps a few pixels each minute (pure offsets).
      var sh = ITV.ambient.shift(Math.floor(Date.now() / 60000));
      saverInfo.style.transform = 'translate(' + sh.x + 'px,' + sh.y + 'px)';
      saverInfo.style.webkitTransform = saverInfo.style.transform;
      return;
    }
    saverInfo.style.transform = ''; saverInfo.style.webkitTransform = '';
    saverInfo.style.left = (120 + Math.floor(Math.random() * 1380)) + 'px';
    saverInfo.style.top = (100 + Math.floor(Math.random() * 760)) + 'px';
  }
  function hideSaver() {
    saverOn = false; ambientOn = false; ambientFrames = [];
    if (saverEl) {
      saverEl.className = 'saver';
      saverEl.childNodes[0].style.backgroundImage = '';
      saverEl.childNodes[1].style.backgroundImage = '';
    }
  }
  app.saverShown = function () { return saverOn; };
  app.ambientShown = function () { return ambientOn; };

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
    // Ambient first (three minutes, browsing / detail only, every gate in the
    // pure module); the plain saver below keeps its chosen time everywhere else.
    var top = app.top();
    if (ITV.ambient && top && top.ambientInfo && ITV.ambient.eligible({
      pref: app.lib.pref('ambientIdle'),
      tier: app.visualCap ? app.visualCap().tier : 'compat',
      reducedMotion: app.reducedMotion(),
      highContrast: /\btheme-contrast\b/.test(document.body.className || ''),
      cinema: !!app.lib.pref('cinemaMode'),
      playing: playing, modal: UI.modalOpen(), screen: top.name, idleMs: idle
    })) {
      var info = null;
      try { info = ITV.ambient.cleanInfo(top.ambientInfo()); } catch (e) { info = null; }
      if (info) { showAmbient(info); return; }
    }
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
    }, t('remind.switch'), { noLabel: t('remind.dismiss'), onNo: done, safe: true }); // Dismiss focused first: a stray OK must never switch channel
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
    // Stale (older than the refresh interval, at most 12 h) or running out within 3 hours (round 7).
    var hours = app.lib.pref('refreshHours'), maxAge = hours > 0 ? Math.min(GUIDE_MAX_AGE, hours * 3600000) : GUIDE_MAX_AGE;
    if (app.epgUrls && app.epgUrls.length && !app.guideLoading && ITV.xmltv.refreshDue({ now: now, at: app.guideAt || 0, tried: app.guideTried || 0,
      maxAgeMs: maxAge, retryMs: GUIDE_RETRY, endsAt: app.guide && app.guide.endsAt ? app.guide.endsAt() : 0 })) loadGuide(app.epgUrls, false, true);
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
    app.lib.resolveSeries = function (id) { return app.catalog ? app.catalog.get(id) : null; };
    app.lib.pruneInsights(Date.now()); // retention bound for the optional viewing insights (a no-op while there are none)
    I18N.setLang(app.lib.pref('lang') || I18N.detect());
    D.cleanTitles = !!app.lib.pref('cleanTitles');
    document.body.className = 'platform-' + P.name;

    // Retry count and start timeout come from Settings > Playback; the engine validates them again.
    // Real-TV fix R1 (js/core/livefmt.js): which live format an Xtream source gets on THIS TV. Auto means HLS on webOS (its HTML5
    // player refuses live MPEG-TS as "unsupported"); a viewer's explicit HLS stays HLS; MPEG-TS that the TV refuses falls back once to
    // HLS (webOS only, decided by the engine) and the source is remembered here as needing HLS. That memory is a per-TV fact kept
    // under its own store key (hashed source fingerprint only): not in a profile, a transfer code, a settings backup or the companion.
    var LF = ITV.livefmt;
    app.devFmt = new LF.Device(app.store);
    var liveFmtCtx = { webos: P.name === 'webos', hls: function (src) { return !!(src && app.devFmt.needs(ITV.sources.fingerprint(src))); } };
    // The format a source's live channels start in on this TV ('ts' | 'm3u8'), for Health and diagnostics.
    app.liveFormatOf = function (src) { return LF.effective(src, liveFmtCtx); };
    // Sources as Health reads them: the same records with the live format this TV really uses (an Auto source on webOS is HLS).
    app.sourcesForHealth = function () {
      return (app.sources || []).map(function (s) {
        if (!s || s.type !== 'xtream') return s;
        var o = U.extend({}, s); o.liveFormat = app.liveFormatOf(s); o.hlsOnThisTv = app.devFmt.needs(ITV.sources.fingerprint(s)); return o;
      });
    };
    app.engine = new ITV.player.Engine(P.createAdapter($('video'), $('avplay')), U.extend({ isOnline: P.online,
      urlFor: function (url) { return LF.resolve(url, app.sources, liveFmtCtx); },
      altFormat: function (url) { return LF.alternate(url, app.sources, liveFmtCtx); } }, app.lib.engineOptions()));
    app.engine.on('format', function (d) {
      var E = app.engine;
      if (d.action === 'fallback') { if (!E.preview) app.toast(t('player.fmtFallback'), 5000); return; }
      // The HLS picture came up where MPEG-TS was refused: remember it for this source on this TV (once), and say so.
      var src = LF.sourceOfUrl(E.urls[E.urlIdx], app.sources);
      if (src && app.devFmt.mark(ITV.sources.fingerprint(src), Date.now()) && !E.preview) app.toast(t('player.fmtRemembered'), 5000);
    });
    app.engine.setAspect(app.lib.pref('aspect'));
    initHomeBg();
    app.applySubStyle();
    // Offline: the engine waits for the network instead of spending its retries.
    P.onNetwork(function (on) { app.engine.setOnline(on); });
    app.engine.on('progress', function (pos, dur) { if (app.engine.item) app.lib.saveProgress(app.engine.item, pos, dur); });
    // Lane E2 (My Entertainment Insights, js/core/insights.js): optional and off by default. Counts only real playback seen
    // in the engine's own time ticks while a title plays full screen (or in the guide's corner): never a preview, the Home
    // background, a pause, buffering, an error, a private session, hidden or adult content. The description of the item
    // is made once per item. Pending seconds are handed over when the play stops, pauses, stalls, suspends or the app exits
    // (engine.stop() runs before lib.flush() there), so the last seconds reach storage.
    var insights = new ITV.insights.Watcher({ lib: app.lib, engine: app.engine, top: function () { return app.top(); }, now: function () { return Date.now(); },
      kids: function () { return app.isKids(); }, blocked: function (x) { return app.isBlocked(x); }, series: function (id) { return app.catalog.get(id); } });
    app.engine.on('time', function (pos) { insights.time(pos); });
    app.engine.on('state', function (s) { insights.state(s); });
    app.engine.on('load', function () { insights.load(); });
    app.insightsFlush = function () { insights.flush(); };
    app.insightsGate = function () { insights.gateChanged(); }; // Hide adult / hidden categories changed: describe the playing item again
    // Health Center: failures, reconnects and network waits from the engine's 'diag' events; start
    // latency from a new load to the first picture (retries and network waits included); buffering.
    // Each play's clock starts at the engine's 'load' (ITV.health.StartTracker); Live TV previews give a
    // latency sample but are not counted as plays.
    var starts = null;
    try { starts = new ITV.health.StartTracker(); } catch (e) { starts = null; }
    function startSample(r) { if (r) hz('started', r.ms, r.kind, r.play); }
    app.engine.on('diag', function (d) { var it = app.engine.item; hz('diag', d, it ? app.sourceOf(it) : null); });
    // Auto quality never changes in silence: every step (and the floor holding, and a
    // manual pin) is toasted with the quality it landed on.
    app.engine.on('quality', function (d) {
      var q = d && ITV.titles.qualityLabel(d.q);
      if (!q) return;
      var key = d.action === 'down' ? 'quality.down' : d.action === 'up' ? 'quality.up'
        : d.action === 'floor' ? 'quality.floor' : d.action === 'manual' ? 'quality.manual' : 'quality.autoOn';
      app.toast(t(key, { q: q }), d.action === 'floor' ? 6000 : 4000);
    });
    app.engine.on('load', function (item, info) { if (starts) { try { startSample(starts.load(item ? item.kind : '', info)); } catch (e) { /* ignore */ } } });
    // Lane C1 evidence: only the engine's own live session events (stale callbacks never reach here), the source
    // that is actually playing, and never a Live TV preview. Offline waits are not evidence.
    var okSeen = {};  // sources that already counted a first picture in this play (a flapping source must not collect one per reconnect)
    function learn(type) {
      var E = app.engine;
      if (!E.item || E.preview || !E.live || !E.urls || !E.urls[E.urlIdx]) return;
      if (type === 'ok') { if (okSeen[E.urlIdx]) return; okSeen[E.urlIdx] = 1; }
      app.lib.recordSource(E.urls[E.urlIdx], type, Date.now());
    }
    app.engine.on('diag', function (d) { if (d && (d.action === 'next-source' || d.action === 'fail') && d.cls !== 'offline' && !d.capped) learn('bad'); });
    // A new play starts a new count. A preview promoted to full screen is already playing: that picture counts now.
    app.engine.on('load', function (item, info) {
      if (info && info.again) return;
      if (info && info.promoted) { if (app.engine.state === 'playing') learn('ok'); return; }
      okSeen = {};
    });
    var lastLearn = '';
    app.engine.on('state', function (s) {
      // A first picture counts once per source and play; a stall only while playing and online.
      if (s === 'buffering' && lastLearn === 'playing') { if (P.online()) learn('stall'); }
      else if (s === 'playing' && lastLearn !== 'playing' && lastLearn !== 'buffering' && lastLearn !== 'paused') learn('ok');
      lastLearn = s;
      if (starts) { try { startSample(starts.state(s)); } catch (e) { /* ignore */ } }
      if (s === 'buffering') hz('buffering');
    });

    document.addEventListener('keydown', onKey, true);
    document.addEventListener('click', onClick);
    document.addEventListener('wheel', onWheel);
    document.addEventListener('mouseover', onOver);
    // Pointer clicks and hovers can move focus too (listeners added after the app's own, so they run after them).
    document.addEventListener('click', function () { app.a11yPoke(); });
    document.addEventListener('mouseover', function () { if (UI.pointer.recent()) app.a11yPoke(); });
    // Phone companion (off by default): connects only while the app is in the foreground.
    try { if (ITV.companionUI) ITV.companionUI.attach(app); } catch (e) { app.companion = null; }
    P.lifecycle(function () {
      if (ITV.posterDoor) ITV.posterDoor.cancel();
      app.engine.suspend();
      app.lib.flush();
      hz('flush');
      if (app.companion) app.companion.suspend();
    }, function () {
      if (app.companion) app.companion.resume();
      // Final review (F3): the 'online' event may have been missed while the app was hidden: resync.
      app.engine.setOnline(P.online());
      var cur = app.top();
      // Restore only a title that still exists (a catch-up or timeshift item has its channel instead).
      if (cur && cur.name === 'player' && !app.engine.restore(function (it) { return !!(it && it.url && (app.catalog.get(it.id) || (it.catchupOf && app.catalog.get(it.catchupOf)) || it.kind === 'episode')); }) &&
          app.engine.state === 'idle' && app.top() === cur) app.back();
      else if (cur && cur.resumed) cur.resumed();
      setTimeout(function () { checkReminders(); upkeep(); }, 3000);
    });
    root.addEventListener('beforeunload', function () { app.insightsFlush(); app.lib.flush(); hz('flush'); if (app.companion) app.companion.suspend(); });
    tickClock();
    setInterval(checkReminders, 20000);
    setInterval(checkIdle, 30000);
    setInterval(app.chanTick, 60000);
    document.addEventListener('mousemove', function () { app.lastInput = Date.now(); });
    app.applyTextSize();
    app.applyTheme();
    app.applyMotion();
    app.applyVisualTier();
    // First session with no stored measurement: measure while the viewer browses.
    try { if (!app.health || !app.health.d.visual) app.measureVisual('first'); } catch (e) { /* ignore */ }
    initA11y();
    startIntro();
    setInterval(upkeep, 15 * 60000);
    // Update notice (js/core/update.js): one quiet check a few seconds after boot, never blocking
    // startup and silent on any failure. The toast waits while the full-screen player is on top.
    setTimeout(function () {
      try {
        ITV.update.check({ current: VERSION, enabled: app.lib.pref('updateCheck') !== false }, function (r) {
          if (!r) return;
          var tries = 0, show = function () {
            var top = app.top();
            if (top && top.name === 'player' && ++tries <= 10) { setTimeout(show, 60000); return; }
            app.toast(t('update.available', { v: r.version }), 12000);
          };
          show();
        });
      } catch (e) { /* the check must never break boot */ }
    }, 8000);

    // Sources (migrating the v1.0 single-source setting).
    app.sources = app.store.get('sources', null);
    if (!app.sources) {
      app.sources = ITV.sources.migrateLegacy(app.store.get('source', null));
      saveSources();
      app.store.remove('source');
    }
    if (!app.sources.length) { app.go('welcome'); introReady(); return; }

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
    else introReady(); // "Who's watching?" is ready at once
    app.refresh({ cacheOnly: true, quiet: true }, function (res) {
      app.booting = false;
      loadChanges(function () { if (chgState.ch.length && !providerDated()) changeScreens(); }); // Home's "first seen on this TV" (lane G1b)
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
      setTimeout(app.subRemind, 1500); // due reminders wait for the first calm moment (not booting, not over the player)
      introReady(); // Home has the saved catalog (or its outlines when there is none): the intro may end
    });
  }

  // Launch intro (js/ui/brand.js): the light sweeps across the stage from index.html, or the stage goes at once
  // when it was already shown in this session (profile switch, language change) or boot came too late for it
  // (INTRO.LATE_MS). It ends when the first screen is ready, at the latest after ITV.brand.INTRO.CAP_MS, or on
  // any key. In full mode it holds a first screen that is ready sooner until INTRO.MIN_MS (0.9 s) plus the fade:
  // an accepted startup cost (docs/LEDGER.md, BR-3); Reduce motion adds none.
  function startIntro() {
    try {
      // "Who's watching?" is about to ask: no profile's favorites on the stage.
      app._introPicking = PROF.list(app.store).length > 1 && !sessionFlag();
      app.intro = new ITV.brand.Intro(document.getElementById('intro'), { reduceMotion: app.reducedMotion() });
      app.intro.start();
    } catch (e) {
      var el = document.getElementById('intro');
      if (el && el.parentNode) el.parentNode.removeChild(el);
      app.intro = null;
    }
  }
  // Zezo identity (lane F7): when the saved catalog is in, the launch stage
  // may wear a collage of this profile's favorite backdrops behind the logo.
  // Offered once, only while the stage is still up, through the one image
  // queue at the off-screen tier; a tile that arrives late simply never
  // shows. It never holds intro.ready(): the stage fades on its own clock,
  // and with no valid favorites the plain glow stage is the fallback.
  var introCollageTried = false;
  function introCollage() {
    if (introCollageTried || !app.intro || !app.intro.active() || !ITV.favart) return;
    introCollageTried = true;
    if (!ITV.favart.collageAllowed({
      tier: app.visualCap ? app.visualCap().tier : 'compat',
      highContrast: /\btheme-contrast\b/.test(document.body.className || ''),
      picking: !!app._introPicking, privateSession: app.isPrivate()
    })) return;
    var tiles = ITV.favart.collage(app.favArtEntries('w780'), Math.floor(Date.now() / 86400000));
    var stage = document.getElementById('intro');
    if (!tiles.length || !stage) return;
    var wall = D.h('div', 'intro-collage');
    wall.setAttribute('aria-hidden', 'true');
    stage.insertBefore(wall, stage.firstChild);
    tiles.forEach(function (tile) {
      var cell = D.h('div', 'intro-tile');
      wall.appendChild(cell);
      var cancel = D.loadImage(tile.art, ITV.imgqueue.OFFSCREEN,
        ITV.imgqueue.SLOT_MAX_PX, ITV.imgqueue.SLOT_MAX_EDGE, function (ok) {
          if (ok && app.intro && app.intro.active()) {
            cell.style.backgroundImage = 'url("' + tile.art.replace(/["\\\n\r]/g, '') + '")';
            cell.className = 'intro-tile intro-tile-on';
          }
        });
      // The stage is gone by its cap whatever happens; a still-waiting tile
      // load must not compete with Home's first posters after that.
      setTimeout(function () { cancel(); }, ITV.brand.INTRO.CAP_MS + ITV.brand.INTRO.FADE_MS);
    });
  }
  function introReady() {
    try { introCollage(); } catch (e) { /* the plain stage stands */ }
    if (app.intro) { try { app.intro.ready(); } catch (e) { /* the cap still ends it */ } }
  }

  document.addEventListener('DOMContentLoaded', boot);
})(this);
