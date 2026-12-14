/* Home, Movies, Series, My List, Sports/Kids collections and Search. */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, U = ITV.util, t = ITV.i18n.t;
  ITV.screens = ITV.screens || {};

  // Shared hero area: shows details of the focused item above the rows.
  // The backdrop layer persists; text updates at once and the image only after focus settles,
  // so a held arrow key does not decode a 1280 px backdrop per step on TV hardware.
  var HERO_BG_DELAY = 250;
  function Hero(el, app) {
    this.el = el; this.app = app; this.url = ''; this.pending = null; this.timer = null;
    this.bg = D.h('div', 'hero-bg');
    el.appendChild(this.bg);
    el.appendChild(D.h('div', 'hero-shade'));
    this.box = null;
  }
  Hero.prototype.setBg = function (url) {
    var self = this;
    clearTimeout(this.timer); this.pending = null;
    // Back on the item whose backdrop is already set (before a pending one loaded): just show it again.
    if (url === this.url) { this.bg.style.opacity = ''; return; }
    this.bg.style.opacity = '0';
    this.pending = url;
    this.timer = setTimeout(function () {
      self.pending = null;
      self.url = url;
      self.bg.style.backgroundImage = url ? 'url("' + url.replace(/["\\\n\r]/g, '') + '")' : 'none';
      self.bg.style.opacity = '';
    }, url ? HERO_BG_DELAY : 0);
  };
  Hero.prototype.show = function (item, note) {
    var app = this.app;
    if (this.box) { this.el.removeChild(this.box); this.box = null; }
    if (this.logo) { this.el.removeChild(this.logo); this.logo = null; }
    if (!item) { this.setBg(''); return; }
    this.setBg(U.safeUrl(item.backdrop ? U.artUrl(item.backdrop, 'w1280') : item.kind !== 'live' ? U.artUrl(item.logo, 'w780') : '') || '');
    var box = this.box = D.h('div', 'hero-text');
    // The kind is a label; the provider's category keeps its own case.
    var kind = D.h('div', 'hero-kind');
    kind.appendChild(D.h('span', 'hero-kind-k', note || t('kind.' + item.kind)));
    if (!note && item.group) kind.appendChild(D.h('span', 'hero-kind-g', '  ·  ' + item.group));
    D.dirAuto(kind, kind.textContent);
    box.appendChild(kind);
    box.appendChild(D.dirAuto(D.h('div', 'hero-title', item.title), item.title));
    var meta = [];
    if (item.year) meta.push(item.year);
    if (item.rating) meta.push('★ ' + (Math.round(item.rating * 10) / 10));
    if (item.genre) meta.push(item.genre);
    if (item.kind === 'episode') meta.push(app.subtitleFor(item));
    if (item.kind === 'live') {
      var nn = app.guide.nowNext(item);
      if (nn.now) meta.push(t('live.now') + ': ' + nn.now.title + ' (' + U.timeRange(nn.now.start, nn.now.stop) + ')');
      if (nn.next) meta.push(t('live.next') + ': ' + nn.next.title);
    }
    if (item.unavailable) meta.push(t('detail.unavailable'));
    if (meta.length) box.appendChild(D.dirAuto(D.h('div', 'hero-meta', meta.join('   ·   ')), meta.join(' ')));
    if (item.plot) box.appendChild(D.dirAuto(D.h('div', 'hero-plot', item.plot), item.plot));
    this.el.appendChild(box);
    // Channels have no backdrop: their logo fills the art side of the hero instead.
    if (item.kind === 'live') {
      this.logo = D.h('div', 'hero-logo');
      this.logo.appendChild(D.art(item.logo, item.title, 'art-logo'));
      this.el.appendChild(this.logo);
    }
  };

  // Standard key actions on a focused card.
  function cardKey(app, k, item) {
    item = item && item._ch || item; // an "On TV" programme card acts on its channel
    if (k === 'YELLOW') { app.toggleFavorite(item); return 'refresh'; }
    if (k === 'BLUE') { app.toggleWatchlist(item); return 'refresh'; }
    return false;
  }

  /* ---------------- generic rows screen ---------------- */
  function rowsScreen(app, cls, buildRows, opts) {
    opts = opts || {};
    var el = D.h('div', 'scr scr-rows ' + cls);
    var heroEl = D.h('div', 'hero');
    var rowsEl = D.h('div', 'rows');
    var emptyEl = D.h('div', 'empty-state hidden');
    // Card outlines while the catalog is still being read, instead of an empty screen or a spinner.
    var skeletonEl = D.h('div', 'skeleton hidden');
    for (var sr = 0; sr < 2; sr++) {
      var srow = D.h('div', 'skel-row');
      srow.appendChild(D.h('div', 'skel-title'));
      for (var sc = 0; sc < 6; sc++) srow.appendChild(D.h('div', 'skel-card' + (sr ? ' skel-poster' : '')));
      skeletonEl.appendChild(srow);
    }
    el.appendChild(heroEl); el.appendChild(rowsEl); el.appendChild(emptyEl); el.appendChild(skeletonEl);
    // Red removes a Continue Watching entry: its hint shows only while that row is focused.
    var hintsEl = D.hints([['ok', t('common.play')], ['yellow', t('hint.fav')], ['blue', t('hint.list')], ['green', t('hint.search')], ['red', t('hint.remove')]]);
    var redHint = hintsEl.lastChild;
    el.appendChild(hintsEl);
    function syncHints(row) { redHint.style.display = row && row.id === 'continue' ? '' : 'none'; }
    var hero = new Hero(heroEl, app);
    var rows = new UI.Rows(rowsEl, {
      lib: app.lib,
      onFocus: function (item, row) { hero.show(item, row && row.heroNote ? row.heroNote(item) : null); syncHints(row); },
      onSelect: function (item) { app.openItem(item); }
    });
    var s = {
      el: el, guideAware: true,
      enter: function (params, isBack) { this.build(isBack); rows.setFocused(true); },
      build: function (keep) {
        var list = buildRows(app, s.params || {});
        rows.setRows(list, keep);
        var empty = rows.isEmpty(), waiting = empty && (app.booting || app.loading) && !app.catalog.count();
        skeletonEl.className = 'skeleton' + (waiting ? '' : ' hidden');
        if (waiting) empty = false;
        emptyEl.className = 'empty-state' + (empty ? '' : ' hidden');
        emptyEl.textContent = empty ? (opts.empty ? opts.empty(app) : t('empty.noSource')) : '';
        hero.show(rows.current(), rows.rows[rows.r] && rows.rows[rows.r].heroNote ? rows.rows[rows.r].heroNote(rows.current()) : null);
        syncHints(rows.rows[rows.r]);
      },
      dataChanged: function () { if (!el.className.match(/hidden/)) this.build(true); },
      key: function (k) {
        if (rows.isEmpty()) { if (k === 'OK' && opts.emptyAction) { opts.emptyAction(app); return true; } return false; }
        var item = rows.current();
        var r = cardKey(app, k, item);
        if (r) { rows.refreshCards(); hero.show(rows.current()); return true; }
        var row = rows.rows[rows.r];
        if (k === 'RED' && row && row.id === 'continue' && item) {
          app.lib.clearProgress(item.id); app.toast(t('toast.cwRemoved')); this.build(true); return true;
        }
        return rows.key(k);
      },
      focus: function () { rows.setFocused(true); },
      blur: function () { rows.setFocused(false); },
      click: function (tg) { rows.click(tg); }
    };
    return s;
  }

  function byIds(app, ids) { return ids.map(function (id) { return app.catalog.get(id); }).filter(Boolean); }
  function visible(app, list) {
    var h = app.hidden();
    return list.filter(function (it) { return !ITV.catalog.isHidden(it, h); });
  }
  // Lists kept by id (favorites, history, Continue Watching) skip hidden titles and hidden series.
  function unblocked(app, list) {
    var h = app.hidden();
    return list.filter(function (it) { return !app.isBlocked(it, h); });
  }
  function progressFn(app) { return function (it) { return app.lib.percent(it.id); }; }

  /* ---------------- Home ---------------- */
  function homeRows(app) {
    var C = app.catalog, L = app.lib, rows = [];
    var sub = function (it) { return app.subtitleFor(it); };
    var cw = unblocked(app, app.continueItems());
    rows.push({ id: 'continue', title: t('row.continue'), type: 'wide', items: cw, progress: progressFn(app), sub: sub,
      onSelect: function (it) { app.openItem(it, { direct: true }); } });
    rows.push({ id: 'recentLive', title: t('row.recentLive'), type: 'wide', items: unblocked(app, byIds(app, L.recentLiveIds())).slice(0, 20), sub: sub });
    var favs = unblocked(app, byIds(app, L.favoriteIds()));
    rows.push({ id: 'favs', title: t('row.favorites'), type: 'wide', items: favs, sub: sub });
    var sug = ITV.recommend.suggest(C, L, { limit: 20, hideAdult: L.pref('hideAdult') || app.isKids(), hidden: app.hidden() });
    rows.push({ id: 'suggest', title: t('row.suggest'), type: 'poster', items: unblocked(app, sug.map(function (s) { return s.item; })),
      heroNote: function (it) { for (var i = 0; i < sug.length; i++) if (sug[i].item === it) return t('row.because', { g: sug[i].reason }); return null; } });
    rows.push({ id: 'watchlist', title: t('row.watchlist'), type: 'poster', items: unblocked(app, byIds(app, L.watchlistIds())) });
    rows.push({ id: 'newMovies', title: t('row.recentMovies'), type: 'poster', items: visible(app, C.recentlyAdded('movie', 30)) });
    rows.push({ id: 'newSeries', title: t('row.recentSeries'), type: 'poster', items: visible(app, C.recentlyAdded('series', 30)) });
    ['sports', 'news', 'kids'].forEach(function (topic) {
      var live = visible(app, (C.topics[topic] || []).filter(function (it) { return it.kind === 'live'; })).slice(0, 40);
      rows.push({ id: 'topic-' + topic, title: t('topic.' + topic), type: 'wide', items: live, sub: sub });
    });
    rows.push({ id: 'movies', title: t('row.movies'), type: 'poster', items: visible(app, C.kinds.movie).slice(0, 40) });
    rows.push({ id: 'series', title: t('row.series'), type: 'poster', items: visible(app, C.kinds.series).slice(0, 40) });
    rows.push({ id: 'live', title: t('row.live'), type: 'wide', items: visible(app, C.kinds.live).slice(0, 40), sub: sub });
    return rows.filter(function (r) { return !L.isHomeRowHidden(r.id); });
  }
  ITV.screens.home = function (app) {
    return rowsScreen(app, 'scr-home', homeRows, { emptyAction: function () { app.go('settings'); },
      empty: function () { return app.catalog.count() ? t('empty.homeHidden') : t('empty.noSource'); } });
  };

  /* ---------------- My List ---------------- */
  ITV.screens.mylist = function (app) {
    return rowsScreen(app, 'scr-mylist', function () {
      var L = app.lib, favs = unblocked(app, byIds(app, L.favoriteIds()));
      var hist = [], seen = {};
      L.history().forEach(function (h) {
        var it = app.catalog.get(h.kind === 'episode' && h.seriesId ? h.seriesId : h.id);
        if (it && !seen[it.id]) { seen[it.id] = 1; hist.push(it); }
      });
      hist = unblocked(app, hist);
      return [
        { id: 'continue', title: t('row.continue'), type: 'wide', items: unblocked(app, app.continueItems()), progress: progressFn(app), sub: function (it) { return app.subtitleFor(it); },
          onSelect: function (it) { app.openItem(it, { direct: true }); } },
        { id: 'watchlist', title: t('row.watchlist'), type: 'poster', items: unblocked(app, byIds(app, L.watchlistIds())) },
        { id: 'favLive', title: t('row.favorites') + ' · ' + t('nav.live'), type: 'wide', items: favs.filter(function (i) { return i.kind === 'live'; }), sub: function (it) { return app.subtitleFor(it); } },
        { id: 'favOther', title: t('row.favorites'), type: 'poster', items: favs.filter(function (i) { return i.kind !== 'live'; }) },
        { id: 'history', title: t('row.history'), type: 'poster', items: hist.slice(0, 60) }
      ];
    }, { empty: function () { return t('mylist.empty'); } });
  };

  /* ---------------- Sports / Kids collections ---------------- */
  ITV.screens.collection = function (app) {
    return rowsScreen(app, 'scr-collection', function (a, params) {
      var topic = params.topic, items = visible(app, app.catalog.topics[topic] || []);
      var rows = [], groups = {}, order = [];
      items.forEach(function (it) {
        var key = it.kind + '|' + it.group;
        if (!groups[key]) { groups[key] = []; order.push(key); }
        groups[key].push(it);
      });
      order.forEach(function (key) {
        var kind = key.split('|')[0];
        rows.push({ id: key, title: groups[key][0].group, type: kind === 'live' ? 'wide' : 'poster', items: groups[key],
          sub: kind === 'live' ? function (it) { return app.subtitleFor(it); } : null });
      });
      return rows;
    });
  };

  /* ---------------- Movies / Series browse ---------------- */
  var SORTS = ['default', 'title', 'added', 'rating', 'year'];
  function browseScreen(app, kind) {
    var el = D.h('div', 'scr scr-browse');
    var head = D.h('div', 'browse-head');
    var title = D.h('div', 'browse-title', t(kind === 'movie' ? 'nav.movies' : 'nav.series'));
    var sub = D.h('div', 'browse-sub');
    head.appendChild(title); head.appendChild(sub);
    var body = D.h('div', 'browse-body');
    var catEl = D.h('div', 'browse-cats');
    var gridWrap = D.h('div', 'browse-grid');
    body.appendChild(catEl); body.appendChild(gridWrap);
    el.appendChild(head); el.appendChild(body);
    el.appendChild(D.hints([['ok', t('common.play')], ['green', t('hint.search')], ['red', t('hint.sort')], ['yellow', t('hint.fav')], ['blue', t('hint.list')]]));
    var sort = 'default', zone = 'cats', groups = [], stale = false;
    var cats = new UI.VList(catEl, {
      rowH: 76, height: 820,
      render: function (g) {
        var r = D.h('div', 'cat');
        r.appendChild(D.dirAuto(D.h('span', 'cat-name', g.name), g.name));
        r.appendChild(D.h('span', 'cat-count', String(g.count)));
        return r;
      },
      onFocus: function () { scheduleFill(); },
      onSelect: function () { flushFill(); setZone('grid'); },
      empty: function () { return t('empty.noSource'); }
    });
    var grid = new UI.Grid(gridWrap, {
      cols: 5, cellW: 254, cellH: 468, lib: app.lib, progress: function (it) { return app.lib.percent(it.id); },
      onSelect: function (it) { app.openItem(it); }
    });
    // Moving through categories with a held key only fills the grid once the list settles.
    var fillTimer = null, allCache = null;
    function scheduleFill() { clearTimeout(fillTimer); fillTimer = setTimeout(fill, 150); }
    function flushFill() { if (fillTimer) fill(); }
    function sortedAll() {
      // The sorted "All" list is reused until the catalog, hidden set or sort order changes.
      var h = app.hidden(), key = JSON.stringify(h) + '|' + sort;
      if (!allCache || allCache.catalog !== app.catalog || allCache.key !== key) {
        allCache = { catalog: app.catalog, key: key, items: ITV.catalog.sort(visibleAll(h), sort) };
      }
      return allCache.items;
    }
    function fill() {
      clearTimeout(fillTimer); fillTimer = null;
      var g = cats.current();
      var items = !g ? [] : g.all ? sortedAll() : ITV.catalog.sort(app.catalog.inGroup(kind, g.name, app.hidden()), sort);
      grid.setItems(items);
      sub.textContent = (g ? g.name + '  ·  ' : '') + t('common.items', { n: items.length }) + '  ·  ' + t('common.sort', { s: t('sort.' + sort) });
      D.dirAuto(sub, sub.textContent);
    }
    function visibleAll(h) { h = h || app.hidden(); return app.catalog.kinds[kind].filter(function (it) { return !ITV.catalog.isHidden(it, h); }); }
    function setZone(z) { zone = z; cats.setFocused(z === 'cats'); grid.setFocused(z === 'grid'); }
    function build(keep) {
      var h = app.hidden();
      groups = [{ name: t('row.all'), all: true, count: visibleAll(h).length }].concat(app.catalog.visibleGroups(kind, h));
      var prev = cats.current();
      var idx = 0;
      if (keep && prev) for (var i = 0; i < groups.length; i++) if (groups[i].name === prev.name) idx = i;
      cats.setItems(groups, idx);
      fill();
    }
    return {
      el: el,
      enter: function (p, isBack) {
        if (!isBack) { build(false); setZone('cats'); }
        else if (stale) { build(true); setZone(zone); }
        else { grid.render(); setZone(zone); }
        stale = false;
      },
      // A hidden screen rebuilds when it is next entered; sorting 50k titles while invisible is wasted work.
      dataChanged: function () { if (!el.className.match(/hidden/)) build(true); else stale = true; },
      focus: function () { setZone(zone); }, blur: function () { cats.setFocused(false); grid.setFocused(false); },
      key: function (k) {
        if (k === 'RED') {
          UI.menu({ title: t('hint.sort'), items: SORTS.map(function (s) { return { label: t('sort.' + s), value: s, active: s === sort }; }),
            onPick: function (it) { sort = it.value; fill(); } });
          return true;
        }
        if (zone === 'cats') {
          if (UI.hdir(k) > 0) { flushFill(); if (grid.items.length) setZone('grid'); return true; }
          return cats.key(k);
        }
        var it = grid.current();
        if (cardKey(app, k, it)) { grid.setItems(grid.items, true); return true; }
        if (grid.key(k)) return true;
        if (UI.hdir(k) < 0 || k === 'BACK') { setZone('cats'); return true; }
        return k === 'UP';
      },
      click: function (tg) {
        var n = tg; while (n && n !== el) { if (n === catEl) { setZone('cats'); return cats.click(tg); } if (n === gridWrap) { setZone('grid'); return grid.click(tg); } n = n.parentNode; }
      }
    };
  }
  ITV.screens.movies = function (app) { return browseScreen(app, 'movie'); };
  ITV.screens.series = function (app) { return browseScreen(app, 'series'); };

  /* ---------------- Search ---------------- */
  // Guide channel id -> visible channel, built once per guide and channel list.
  var guideIndex = { guide: null, live: null, sig: '', map: null };
  function channelsByGuideKey(app) {
    var live = app.catalog.kinds.live, h = app.hidden(), sig = JSON.stringify(h);
    if (guideIndex.guide !== app.guide || guideIndex.live !== live || guideIndex.sig !== sig) {
      var map = {};
      live.forEach(function (ch) {
        if (ITV.catalog.isHidden(ch, h)) return;
        var key = app.guide.resolve(ch);
        if (key && !map[key]) map[key] = ch;
      });
      guideIndex = { guide: app.guide, live: live, sig: sig, map: map };
    }
    return guideIndex.map;
  }
  // Programmes on now or in the next 24 hours whose title matches q, as cards for their channels.
  function onTvItems(app, q) {
    if (!q || !app.guide || app.guide.isEmpty()) return [];
    var now = Date.now(), map = channelsByGuideKey(app), out = [];
    app.guide.search(q, now, now + 24 * 3600000, 80).forEach(function (r) {
      var ch = map[r.key];
      if (!ch || out.length >= 30) return;
      out.push({ id: ch.id, kind: 'live', title: r.prog.title, logo: ch.logo, num: ch.num, _ch: ch, _prog: r.prog });
    });
    return out;
  }
  function onTvSub(it) {
    var p = it._prog, now = Date.now();
    return (p.start <= now ? t('hint.now') : U.formatTime(p.start)) + '  \u00B7  ' + it._ch.title;
  }

  ITV.screens.search = function (app) {
    var el = D.h('div', 'scr scr-search');
    var left = D.h('div', 'search-left');
    var field = D.h('div', 'search-field');
    var kbEl = D.h('div', 'kb');
    left.appendChild(D.h('div', 'browse-title', t('search.title')));
    left.appendChild(field); left.appendChild(kbEl);
    var right = D.h('div', 'search-right');
    var msg = D.h('div', 'search-msg', t('search.hint'));
    var rowsEl = D.h('div', 'rows');
    right.appendChild(msg); right.appendChild(rowsEl);
    el.appendChild(left); el.appendChild(right);
    el.appendChild(D.hints([['ok', t('common.ok')], ['red', t('hint.delete')], ['back', '']]));
    var zone = 'kb', stale = false;
    var rows = new UI.Rows(rowsEl, { lib: app.lib, onSelect: function (it) { app.openItem(it); } });
    var run = U.debounce(function (q) {
      var res = app.catalog.search(q, { limit: 300, hidden: app.hidden() });
      var onTv = onTvItems(app, q);
      var live = [], mov = [], ser = [];
      res.forEach(function (it) { (it.kind === 'live' ? live : it.kind === 'movie' ? mov : ser).push(it); });
      rows.setRows([
        { id: 'l', title: t('nav.live'), type: 'wide', items: live, sub: function (it) { return app.subtitleFor(it); } },
        { id: 'm', title: t('nav.movies'), type: 'poster', items: mov },
        { id: 's', title: t('nav.series'), type: 'poster', items: ser },
        { id: 'tv', title: t('search.onTv'), type: 'wide', items: onTv, sub: onTvSub,
          onSelect: function (it) { ITV.programmeCard(app, it._ch, it._prog, { context: app.visibleLive(), onChange: function () { rows.refreshCards(); } }); } }
      ]);
      msg.textContent = !q ? t('search.hint') : res.length || onTv.length ? '' : t('search.none', { q: q });
      D.dirAuto(msg, msg.textContent);
    }, 300);
    var kb = new UI.Keyboard(kbEl, { layout: ITV.i18n.current() === 'ar' ? 'ar' : 'en', onChange: function (txt) { field.textContent = txt; D.dirAuto(field, txt); run(txt); } });
    function setZone(z) { zone = z; kb.setFocused(z === 'kb'); rows.setFocused(z === 'rows'); }
    // Physical keyboards (desktop, some remotes) type directly.
    document.addEventListener('keypress', function (e) {
      if (zone !== 'kb' || el.className.match(/hidden/) || !e.charCode || e.charCode < 32) return;
      kb.setText(kb.text + String.fromCharCode(e.charCode)); field.textContent = kb.text; run(kb.text);
    });
    return {
      el: el, guideAware: true,
      enter: function (p, isBack) { if ((!isBack || stale) && kb.text) run(kb.text); stale = false; setZone(isBack && !rows.isEmpty() ? 'rows' : 'kb'); },
      focus: function () { setZone(zone); }, blur: function () { kb.setFocused(false); rows.setFocused(false); },
      dataChanged: function () { if (!el.className.match(/hidden/)) run(kb.text); else stale = true; },
      key: function (k) {
        if (zone === 'kb') {
          if (kb.key(k)) return true;
          if (UI.hdir(k) > 0 && !rows.isEmpty()) { setZone('rows'); return true; }
          return false;
        }
        if (cardKey(app, k, rows.current())) { rows.refreshCards(); return true; }
        if (rows.key(k)) return true;
        if (UI.hdir(k) < 0 || k === 'UP' || k === 'BACK') { setZone('kb'); return true; }
        return false;
      },
      click: function (tg) {
        var n = tg; while (n && n !== el) { if (n === kbEl) { setZone('kb'); return kb.click(tg); } if (n === rowsEl) { setZone('rows'); return rows.click(tg); } n = n.parentNode; }
      }
    };
  };
})(this);
