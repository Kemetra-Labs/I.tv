/* Live TV (categories, channels with now/next, single-connection preview) and the TV guide grid. */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, U = ITV.util, t = ITV.i18n.t;
  var PREVIEW_LTR = { x: 1236, y: 132, w: 612, h: 344 }, PREVIEW_RTL = { x: 72, y: 132, w: 612, h: 344 };
  var PREVIEW_DELAY = 900;

  function nowNextText(app, ch) {
    var nn = app.guide.nowNext(ch);
    return nn;
  }

  // Number entry shared by Live TV and the player. OK commits the typed number at once, Back cancels.
  var numPending = null;
  ITV.numberEntry = function (app, digit, onPick) {
    var box = document.getElementById('numEntry');
    var cur = box.className.indexOf('show') >= 0 ? box.textContent : '';
    if (cur.length >= 5) cur = '';
    box.textContent = cur + digit;
    box.className = 'num-entry show';
    clearTimeout(ITV.numberEntry.timer);
    numPending = function () {
      numPending = null;
      var n = parseInt(box.textContent, 10);
      box.className = 'num-entry';
      var list = app.visibleLive(), hit = null;
      for (var i = 0; i < list.length; i++) if (list[i].num === n) { hit = list[i]; break; }
      if (!hit) { app.toast(t('player.channelNotFound', { n: n })); return; }
      onPick(hit);
    };
    ITV.numberEntry.timer = setTimeout(function () { if (numPending) numPending(); }, 1400);
  };
  ITV.numberEntry.pending = function () { return !!numPending; };
  ITV.numberEntry.commit = function () { clearTimeout(ITV.numberEntry.timer); if (numPending) numPending(); };
  ITV.numberEntry.cancel = function () { clearTimeout(ITV.numberEntry.timer); numPending = null; document.getElementById('numEntry').className = 'num-entry'; };
  // Shared key handling for screens that accept channel numbers: true when the key was used.
  ITV.numberEntry.key = function (k) {
    if (!numPending) return false;
    if (k === 'OK') { ITV.numberEntry.commit(); return true; }
    if (k === 'BACK') { ITV.numberEntry.cancel(); return true; }
    return false;
  };

  // Own channel number for one channel: digits on the pad; the channel that had the number takes
  // this one's. Shared by Live TV (Sort & filter, on the focused channel) and the player controls,
  // so a favorite can be numbered from the list without playing it first.
  ITV.channelNumberDialog = function (app, ch, onDone) {
    UI.pin({ title: t('live.numberTitle', { c: ch.title }), reveal: true, maxLen: 4, submit: true, onEnter: function (code) {
      var n = parseInt(code, 10);
      if (!n) return t('live.numberBad');
      app.setChannelNumber(ch, n);
      setTimeout(function () { app.toast(t('live.numberSet', { n: n })); if (onDone) onDone(n); }, 0);
      return true;
    } });
  };

  // Programme details: one card for the player (Info) and the guide (OK on any programme).
  ITV.programmeCard = function (app, ch, prog, opts) {
    opts = opts || {};
    var now = Date.now(), items = [];
    var when = U.timeRange(prog.start, prog.stop) + '  \u00B7  ' + (ch.num ? ch.num + ' ' : '') + ch.title;
    var onNow = prog.start <= now && prog.stop > now;
    if (onNow && !opts.watching) items.push({ label: t('live.watchNow'), value: 'watch' });
    if (prog.start < now && app.canCatchup(ch, prog)) items.push({ label: '\u21BA ' + t('live.watchFromStart'), value: 'start' });
    if (prog.start > now) items.push({ label: app.lib.hasReminder(ch.id, prog.start) ? t('remind.cancel') : t('remind.set'), value: 'remind' });
    items.push({ label: t('common.close'), value: 'close' });
    UI.menu({ title: prog.title, text: when + '\n' + (prog.desc || t('live.noDesc')), items: items, focus: 0, tag: 'programme',
      onPick: function (it) {
        if (it.value === 'watch') app.play(ch, { context: opts.context || app.visibleLive() });
        else if (it.value === 'start') app.play(app.catchupItem(ch, prog), { restart: true });
        else if (it.value === 'remind') {
          var on = app.lib.toggleReminder(ch, prog);
          app.toast(on ? t('remind.added', { t: U.formatTime(prog.start) }) : t('remind.removed'));
          if (opts.onChange) opts.onChange();
        }
      } });
  };

  /* ---------------- own channel groups (round 7) ---------------- */
  // Shared by Live TV (Sort & filter) and the channel list over the video (red key).
  function newGroup(app, then) {
    if (app.lib.chGroups().length >= ITV.library.COLLECTIONS_MAX) { app.toast(ITV.i18n.plural('cg.max', ITV.library.COLLECTIONS_MAX)); return; }
    UI.prompt({ title: t('cg.name'), maxLen: ITV.library.COLLECTION_NAME_MAX, onDone: function (name) {
      var g = app.lib.createChGroup(name);
      if (g && then) then(g);
    } });
  }
  // The groups with a check on those holding the channel, and "New group".
  function groupPicker(app, ch, done) {
    var L = app.lib;
    var items = L.chGroups().map(function (g) { return { label: g.name, value: g.id, active: L.inChGroup(g.id, ch.id) }; });
    items.push({ label: t('cg.new'), value: '' });
    var toggle = function (g) {
      if (L.toggleInChGroup(g.id, ch.id)) app.toast(t('cg.added', { g: g.name }));
      else if (g.ids.length >= ITV.library.COLLECTION_ITEMS_MAX && !L.inChGroup(g.id, ch.id)) app.toast(ITV.i18n.plural('cg.full', ITV.library.COLLECTION_ITEMS_MAX));
      else app.toast(t('cg.removed', { g: g.name }));
      app.refreshScreens();
      if (done) done();
    };
    UI.menu({ title: t('cg.title') + '  \u00B7  ' + ch.title, items: items, onPick: function (it) {
      if (it.value) { toggle(L.chGroup(it.value)); return; }
      setTimeout(function () { newGroup(app, toggle); }, 0);
    } });
  }
  function groupActions(app, g, done) {
    UI.menu({ title: g.name, items: [{ label: t('cg.rename', { g: g.name }), value: 'rename' }, { label: t('cg.delete', { g: g.name }), value: 'delete' }],
      onPick: function (x) {
        setTimeout(function () {
          if (x.value === 'rename') UI.prompt({ title: t('cg.rename', { g: g.name }), value: g.name, maxLen: ITV.library.COLLECTION_NAME_MAX, onDone: function (name) {
            if (app.lib.renameChGroup(g.id, name)) { app.toast(t('cg.renamed')); app.refreshScreens(); if (done) done(); }
          } });
          else UI.confirm(t('cg.deleteConfirm', { g: g.name }), function () {
            app.lib.deleteChGroup(g.id); app.toast(t('cg.deleted')); app.refreshScreens(); if (done) done();
          }, t('common.remove'), { safe: true });
        }, 0);
      } });
  }
  ITV.chGroups = { picker: groupPicker, actions: groupActions, create: newGroup };

  /* ---------------- manual guide match (lane C3, js/core/epgmap.js) ---------------- */
  // Opt-in, local, per profile. Live TV > Sort & filter > "Guide match" on the focused channel: search the guide's channels by
  // display name, see what the guide really holds for one (now / next, or nothing), then choose to use it. Undo, back to
  // automatic and reset are always offered. Every step is a remote-navigable menu; each action shows exactly one toast.
  function epgLtr(s) { return '\u202a' + s + '\u202c'; }
  function epgLabel(c) {
    var parts = [c.name, epgLtr(c.id)];
    if (c.country) { var l = t('lang.' + c.country); parts.push(l === 'lang.' + c.country ? c.country : l); }
    if (c.quality) parts.push(ITV.titles.qualityLabel(c.quality));
    if (c.same) parts.push(ITV.i18n.plural('epg.same', c.same));
    if (!c.hasProgrammes) parts.push(t('epg.noProg'));
    return parts.join('  \u00B7  ');
  }
  function epgGuideReady(app) { return !!(app.guide && ITV.epgmap.hasChannels(app.guide)); }
  function epgNoGuide(app, ch) {
    var items = [];
    if (app.epgUrls && app.epgUrls.length && !app.guideLoading) items.push({ label: t('epg.refreshGuide'), value: 'refresh' });
    items.push({ label: t('epg.close'), value: 'close' });
    UI.menu({ title: t('epg.title', { c: ch.title }), text: t('epg.noGuide'), items: items, onPick: function (it) {
      if (it.value === 'refresh') { app.loadGuide(app.epgUrls, false, true); app.toast(t('epg.refreshing')); }
    } });
  }
  function epgErr(reason) {
    return t(reason === 'full' ? 'epg.err.full' : reason === 'adult_guide' ? 'epg.err.adult' : reason === 'no_guide' ? 'epg.err.gone' : reason === 'blocked' || reason === 'not_live' ? 'epg.err.blocked' : 'epg.err.other');
  }
  // Save the choice. One toast; the guide is fetched again only when the chosen channel's programmes are not loaded.
  function epgApply(app, ch, id, done) {
    var r = app.lib.epgMapSet(ch, id, app.epgOpts());
    if (!r.ok) { app.toast(epgErr(r.reason)); return; }
    app.epgUndo = { chId: ch.id, prev: r.prev, title: ch.title };
    var has = ITV.epgmap.preview(app.guide, id, Date.now(), { hideAdult: false }).hasProgrammes;
    var fetching = app.epgMapChanged(!has);
    app.toast(t(fetching ? 'epg.savedLoading' : 'epg.saved', { c: ch.title, g: r.rec.n }), fetching ? 4000 : 3200);
    if (done) done();
  }
  function epgPreview(app, ch, id, q, done) {
    var EM = ITV.epgmap, pv = EM.preview(app.guide, id, Date.now(), app.epgOpts());
    if (!pv.ok) { app.toast(t('epg.err.gone')); return; }
    var lines = [t('epg.pv.id', { id: epgLtr(id) })];
    if (pv.hidden) lines.push(t('epg.pv.hidden'));
    // "No programmes" only when the guide really answered for this channel; otherwise they are simply not loaded yet.
    else if (!pv.hasProgrammes) lines.push(pv.loaded ? t('epg.pv.none') : t(app.epgUrls && app.epgUrls.length ? 'epg.pv.later' : 'epg.pv.notLoaded'));
    else {
      lines.push(pv.now ? t('epg.pv.now', { t: pv.now.title || '-', r: U.timeRange(pv.now.start, pv.now.stop) }) : t('epg.pv.nothingNow'));
      if (pv.next) lines.push(t('epg.pv.next', { t: pv.next.title || '-', r: U.timeRange(pv.next.start, pv.next.stop) }));
    }
    if (!pv.hidden) lines.push(t('epg.pv.ask'));
    var items = [];
    if (!pv.hidden) items.push({ label: t('epg.use'), value: 'use' });
    items.push({ label: t('epg.back'), value: 'back' }, { label: t('epg.close'), value: 'close' });
    UI.menu({ title: pv.name, text: lines.join('\n'), items: items, focus: pv.hidden ? 0 : 1, tag: 'epgpreview', onPick: function (it) {
      if (it.value === 'use') epgApply(app, ch, id, done);
      else if (it.value === 'back') setTimeout(function () { epgResults(app, ch, q, done); }, 0);
    } });
  }
  function epgResults(app, ch, q, done) {
    var EM = ITV.epgmap, r = EM.search(app.guide, q, app.epgOpts()), items = [{ label: t('epg.searchAgain'), value: '' }];
    r.items.forEach(function (c) { items.push({ label: epgLabel(c), value: c.id }); });
    var title = t('epg.results', { q: q }), text = '';
    if (!r.items.length) text = U.normalize(q).replace(/\s/g, '').length < 2 ? t('epg.tooShort') : t('epg.noResults', { q: q });
    else if (r.more) text = t('epg.more');
    UI.menu({ title: title, text: text, items: items, focus: r.items.length ? 1 : 0, tag: 'epgresults', onPick: function (it) {
      if (!it.value) setTimeout(function () { epgAsk(app, ch, q, done); }, 0);
      else setTimeout(function () { epgPreview(app, ch, it.value, q, done); }, 0);
    } });
  }
  function epgAsk(app, ch, q, done) {
    if (!epgGuideReady(app)) { epgNoGuide(app, ch); return; }
    UI.prompt({ title: t('epg.searchTitle'), value: q || '', maxLen: ITV.epgmap.QUERY_MAX, onDone: function (v) {
      var s = String(v || '').trim();
      if (!s) return;
      setTimeout(function () { epgResults(app, ch, s, done); }, 0);
    } });
  }
  function epgMenu(app, ch, done) {
    if (!app.epgAllowed(ch)) { app.toast(t('epg.err.blocked')); return; }
    var EM = ITV.epgmap, L = app.lib, rec = EM.get(L.epgMap(), ch), text, items = [], u = app.epgUndo;
    if (rec) {
      var cs = EM.check(rec, app.guide, ch, app.epgOpts());
      text = cs === 'adult_guide' ? t('epg.cur.adult') : t(cs === 'ok' ? 'epg.cur.manual' : 'epg.cur.bad', { g: rec.n });
    }
    else {
      var gid = app.guide ? app.guide.resolve(ch) : '', gc = gid && Object.prototype.hasOwnProperty.call(app.guide.channels, gid) ? app.guide.channels[gid] : null;
      text = gid ? t('epg.cur.auto', { g: gc && gc.name ? gc.name : gid }) : t('epg.cur.none');
    }
    items.push({ label: t('epg.search'), value: 'search' });
    if (rec) items.push({ label: t('epg.auto'), value: 'auto' });
    if (u) items.push({ label: t('epg.undo', { c: u.title || '' }), value: 'undo' });
    if (L.epgMapCount()) items.push({ label: t('epg.reset'), value: 'reset' });
    items.push({ label: t('epg.close'), value: 'close' });
    UI.menu({ title: t('epg.title', { c: ch.title }), text: text, items: items, tag: 'epgmenu', onPick: function (it) {
      var x = it.value;
      if (x === 'search') setTimeout(function () { epgAsk(app, ch, '', done); }, 0);
      else if (x === 'auto') {
        var prev = L.epgMapRemove(ch.id);
        app.epgUndo = prev ? { chId: ch.id, prev: prev, title: ch.title } : u;
        app.epgMapChanged(false);
        app.toast(t('epg.autoDone', { c: ch.title }));
        if (done) done();
      } else if (x === 'undo') {
        var ok = L.epgMapRestore(u.chId, u.prev);
        if (ok) app.epgMapChanged(!!u.prev && !EM.preview(app.guide, u.prev.g, Date.now(), { hideAdult: false }).hasProgrammes);
        app.epgUndo = null;
        app.toast(ok ? t('epg.undone') : t('epg.err.other'));
        if (done) done();
      } else if (x === 'reset') setTimeout(function () { epgReset(app, done); }, 0);
    } });
  }
  function epgReset(app, done) {
    if (app.isKids && app.isKids()) { app.toast(t('epg.err.blocked')); return; }
    UI.confirm(t('epg.resetConfirm'), function () {
      app.lib.epgMapReset(); app.epgUndo = null; app.epgMapChanged(false);
      app.toast(t('epg.resetDone'));
      if (done) done();
    }, t('epg.resetYes'), { safe: true });
  }
  // Health Center: one manual match that no longer checks out. row: {chId, state, title, guideName, guideCurrent}.
  function epgReview(app, row, done) {
    var L = app.lib, ch = app.catalog.get(row.chId), items = [], title = row.title || t('epg.goneTitle');
    if (row.state === 'renamed') items.push({ label: t('epg.keep', { n: row.guideCurrent }), value: 'keep' });
    if ((row.state === 'no_programmes' || row.state === 'no_guide' || row.state === 'missing_guide') && app.epgUrls && app.epgUrls.length && !app.guideLoading) items.push({ label: t('epg.refreshGuide'), value: 'refresh' });
    if (ch && app.epgAllowed(ch)) items.push({ label: t('epg.choose'), value: 'choose' });
    items.push({ label: t('epg.remove'), value: 'remove' }, { label: t('epg.close'), value: 'close' });
    UI.menu({ title: t('epg.rv.title', { c: title }), text: t('epg.s.' + row.state, { g: row.guideName, n: row.guideCurrent }), items: items, tag: 'epgreview', onPick: function (it) {
      var x = it.value;
      if (x === 'keep') {
        if (L.epgMapAccept(row.chId, app.guide, app.epgOpts())) { app.epgMapChanged(false); app.toast(t('epg.keepDone', { n: row.guideCurrent })); }
        else app.toast(t('epg.err.keep'));
        if (done) done();
      } else if (x === 'refresh') { app.loadGuide(app.epgUrls, false, true); app.toast(t('epg.refreshing')); if (done) done(); }
      else if (x === 'choose') setTimeout(function () { epgAsk(app, ch, row.guideCurrent || row.guideName || '', done); }, 0);
      else if (x === 'remove') {
        var prev = L.epgMapRemove(row.chId);
        if (prev) app.epgUndo = { chId: row.chId, prev: prev, title: row.title || '' };
        app.epgMapChanged(false);
        app.toast(t('epg.autoDone', { c: title }));
        if (done) done();
      }
    } });
  }
  ITV.epgMapUI = { menu: epgMenu, review: epgReview, reset: epgReset };

  ITV.screens.live = function (app) {
    var el = D.h('div', 'scr scr-live');
    var catEl = D.h('div', 'live-cats');
    var chEl = D.h('div', 'live-channels');
    var side = D.h('div', 'live-side');
    var frame = D.h('div', 'live-preview');
    var frameMsg = D.h('div', 'live-preview-msg');
    frame.appendChild(frameMsg);
    var infoEl = D.h('div', 'live-info');
    side.appendChild(frame); side.appendChild(infoEl);
    side.appendChild(D.hintsFor('live'));
    var head = D.h('div', 'live-head');
    var headTitle = D.h('div', 'browse-title', t('nav.live'));
    var headSub = D.h('div', 'browse-sub');
    // Sort & filter and the channel groups (round 7): Up from the top of either list.
    var optBtn = D.h('div', 'btn live-opts', t('live.options'));
    // Beside the title, away from the top centre where toasts appear ("Added to <group>" after using it).
    var headRow = D.h('div', 'live-title-row');
    headRow.appendChild(headTitle); headRow.appendChild(optBtn);
    head.appendChild(headRow); head.appendChild(headSub);
    el.appendChild(head); el.appendChild(catEl); el.appendChild(chEl); el.appendChild(side);

    var zone = 'channels', previewTimer = null, previewing = null, cats = [], rowTick = null, query = '', queryCat = null;

    var catList = new UI.VList(catEl, {
      rowH: 72, height: 864,
      render: function (c) {
        var r = D.h('div', 'cat');
        r.appendChild(D.dirAuto(D.h('span', 'cat-name', c.name), c.name));
        r.appendChild(D.h('span', 'cat-count', String(c.count)));
        return r;
      },
      onFocus: function () { clearTimeout(fillTimer); fillTimer = setTimeout(function () { fillChannels(0); }, 150); },
      onSelect: function () { flushFill(); if (chList.items.length) setZone('channels'); }
    });
    var chList = new UI.VList(chEl, {
      rowH: 96, height: 864,
      render: function (ch, i, focused) {
        var r = D.h('div', 'chan');
        r.appendChild(D.h('span', 'chan-num', String(ch.num || '')));
        var logo = D.h('span', 'chan-logo');
        logo.appendChild(D.art(ch.logo, ch.title, 'art-logo', { priority: focused ? ITV.imgqueue.FOCUSED : ITV.imgqueue.NEXT }));
        r.appendChild(logo);
        var txt = D.h('span', 'chan-text');
        txt.appendChild(D.dirAuto(D.h('span', 'chan-name', ch.title), ch.title));
        var nn = nowNextText(app, ch);
        if (nn.now) {
          var now = D.h('span', 'chan-now', nn.now.title);
          D.dirAuto(now, nn.now.title);
          txt.appendChild(now);
          var bar = D.progressBar(ITV.xmltv.progress(nn.now, Date.now()));
          bar.className += ' chan-bar';
          txt.appendChild(bar);
        }
        r.appendChild(txt);
        if (srcCounts[ch.id]) r.appendChild(D.h('span', 'chan-srcs', ITV.i18n.plural('live.sources', srcCounts[ch.id])));
        if (favMark(ch)) r.appendChild(D.h('span', 'chan-fav', '★'));
        // Catch-up only where the source declares an archive (Xtream tv_archive, M3U catchup attributes).
        if (app.archiveDays(ch)) r.appendChild(D.h('span', 'chan-cu', t('live.cuMark')));
        return r;
      },
      onFocus: function (ch) { showInfo(ch); schedulePreview(ch); },
      onSelect: function (ch) { watch(ch); },
      empty: function () {
        var c = catList.current(), v = app.lib.liveView();
        if (query) return t('search.categoryNone', { q: query });
        if (c && c.id === 'fav') return t('live.noFavorites');
        if (c && c.cg) return t('cg.empty');
        return v.country || v.quality ? t('live.noFiltered') : t('live.noChannels');
      }
    });

    function buildCats(keepId) {
      var h = app.hidden(), live = app.catalog.kinds.live.filter(function (c) { return !ITV.catalog.isHidden(c, h); });
      hiddenNow = h;
      var favs = live.filter(function (c) { return app.lib.isFavorite(c.id); });
      var recent = app.lib.recentLiveIds().map(function (id) { return app.catalog.get(id); }).filter(Boolean);
      cats = [
        { id: 'all', name: t('live.all'), items: live, count: live.length, merge: true },
        { id: 'fav', name: t('live.favorites'), items: favs, count: favs.length }
      ];
      // The viewer's own channel groups (round 7), next to Favorites. Kept by id: hidden channels skipped.
      app.lib.chGroups().forEach(function (g) {
        var items = g.ids.map(function (id) { return app.catalog.get(id); }).filter(function (c) { return c && c.kind === 'live' && !app.isBlocked(c, h); });
        cats.push({ id: 'cg:' + g.id, cg: g.id, name: g.name, items: items, count: items.length });
      });
      cats.push({ id: 'recent', name: t('live.recent'), items: recent, count: recent.length, own: true });
      // Round 9: from this profile's watch time; listed only when there is some.
      var chNow = app.channelsNow(h).map(function (x) { return x.item; }), most = app.channelsMost(h).map(function (x) { return x.item; });
      if (chNow.length) cats.push({ id: 'now', name: t('live.channelsNow'), items: chNow, count: chNow.length, own: true });
      if (most.length) cats.push({ id: 'most', name: t('live.mostWatched'), items: most, count: most.length, own: true });
      cats = cats.concat(app.catalog.visibleGroups('live', h).map(function (g) { return { id: 'g:' + g.name, name: g.name, group: g.name, count: g.count, merge: true }; }));
      var want = keepId || app.store.get('liveCat', 'all'), idx = 0;
      for (var i = 0; i < cats.length; i++) if (cats[i].id === want) idx = i;
      catList.setItems(cats, idx);
    }
    var hiddenNow = null, fillTimer = null;
    // Category moves with a held key fill the channel list once the list settles.
    function flushFill() { if (fillTimer) fillChannels(0); }
    function channelsOf(c) { return !c ? [] : c.items || app.catalog.inGroup('live', c.group, hiddenNow); }
    // Round 7: filters (country / language, quality), sort and one entry per station, from this profile's
    // Live TV view. Lists with their own order (Recent, Your channels now, Most watched) keep it; lists kept
    // by id (Favorites, own groups) show every channel the viewer put there.
    var srcCounts = {}, srcMembers = {};
    // Favourite mark of a row: the channel, or any channel its merged entry stands for.
    function favMark(ch) {
      if (app.lib.isFavorite(ch.id)) return true;
      var m = srcMembers[ch.id];
      if (m) for (var i = 0; i < m.length; i++) if (app.lib.isFavorite(m[i].id)) return true;
      return false;
    }
    function viewOf(c, list) {
      var v = app.lib.liveView(), CH = ITV.channels;
      list = CH.filter(list, { country: v.country, quality: v.quality });
      if (!c || !c.own) list = CH.sort(list, v.sort, { minutes: minutesMap(), recent: app.lib.recentLiveIds() });
      srcCounts = {};
      srcMembers = {};
      if (c && c.merge) {
        // A member the viewer favourited or numbered stands in for its station, so the row shows their star
        // and their number (and YELLOW acts on that channel).
        var nums = app.lib.data.chnum || {};
        var res = CH.collapse(list, app.getAlts(), v.merge, v.altQuality, function (x) { return app.lib.isFavorite(x.id) ? 2 : nums.hasOwnProperty(x.id) ? 1 : 0; });
        list = res.list; srcCounts = res.counts; srcMembers = res.members || {};
      }
      return list;
    }
    function minutesMap() {
      if (app.lib.liveView().sort !== 'most') return null;
      var m = {}, e = ITV.chanstats.entries(app.lib.channelStats(), Date.now());
      for (var i = 0; i < e.length; i++) m[e[i].id] = e[i].total;
      return m;
    }
    function fillChannels(idx, keepChannelId) {
      clearTimeout(fillTimer); fillTimer = null;
      var c = catList.current();
      if (query && (!c || queryCat !== c.id)) { query = ''; queryCat = null; }
      var list = viewOf(c, channelsOf(c));
      if (query) {
        var only = {}; list.forEach(function (ch) { only[ch.id] = 1; });
        list = app.catalog.search(query, { kinds: { live: 1 }, hidden: hiddenNow, onlyIds: only, limit: 1000, translit: !!app.lib.pref('searchTranslit') });
      }
      if (keepChannelId) {
        var found = false;
        for (var i = 0; i < list.length; i++) if (list[i].id === keepChannelId) { idx = i; found = true; }
        // The channel stands inside a merged entry: focus that entry.
        var kc = !found && app.catalog.get(keepChannelId);
        if (kc && kc._alt) for (var j = 0; j < list.length; j++) if (list[j]._alt === kc._alt) { idx = j; break; }
      }
      chList.setItems(list, idx || 0);
      headSub.textContent = (c ? c.name + '  ·  ' : '') + (query ? t('search.categoryQuery', { q: query }) + '  ·  ' : '') + ITV.i18n.plural('common.channels', list.length);
      D.dirAuto(headSub, headSub.textContent);
      showInfo(chList.current());
    }

    function showInfo(ch) {
      D.clear(infoEl);
      if (!ch) return;
      infoEl.appendChild(D.dirAuto(D.h('div', 'li-name', (ch.num ? ch.num + '  ' : '') + ch.title), ch.title));
      var nn = app.guide.nowNext(ch);
      if (!nn.now && !nn.next) infoEl.appendChild(D.h('div', 'li-none', t('live.noGuide')));
      [['now', nn.now], ['next', nn.next]].forEach(function (p) {
        if (!p[1]) return;
        var b = D.h('div', 'li-prog');
        var tm = D.h('span', 'li-time', t('live.' + p[0]) + '  ' + U.timeRange(p[1].start, p[1].stop));
        // Reminder mark drawn in CSS: emoji alarm clocks are missing from many TV system fonts.
        if (app.lib.hasReminder(ch.id, p[1].start)) tm.appendChild(D.h('i', 'rem-mark'));
        b.appendChild(tm);
        b.appendChild(D.dirAuto(D.h('div', 'li-title', p[1].title), p[1].title));
        if (p[0] === 'now' && p[1].desc) b.appendChild(D.dirAuto(D.h('div', 'li-desc', p[1].desc), p[1].desc));
        infoEl.appendChild(b);
      });
      var cuDays = app.archiveDays(ch);
      if (cuDays) infoEl.appendChild(D.h('div', 'li-cu', ITV.i18n.plural('live.catchup', cuDays)));
      if (srcCounts[ch.id]) infoEl.appendChild(D.h('div', 'li-cu', t('live.sourcesInfo', { n: srcCounts[ch.id] })));
      var why = app.channelWhy(ch);
      if (why) infoEl.appendChild(D.h('div', 'li-why', why));
      infoEl.appendChild(D.dirAuto(D.h('div', 'li-group', ch.group), ch.group));
    }

    // Preview uses the one shared player, moved into the preview box: no second provider connection.
    function schedulePreview(ch) {
      clearTimeout(previewTimer);
      if (!app.lib.pref('preview')) { frameMsg.textContent = t('live.previewOff'); return; }
      if (previewing && ch && previewing.id === ch.id) return;
      frameMsg.textContent = '';
      previewTimer = setTimeout(function () {
        if (app.top() !== screen || !ch) return;
        previewing = ch;
        app.engine.setRect(ITV.i18n.rtl() ? PREVIEW_RTL : PREVIEW_LTR);
        // The station's sources too, so going full screen keeps Switch source and the backups (round 7).
        var ls = app.liveSources(ch);
        app.engine.play(ch, { force: true, preview: true, urls: ls ? ls.urls : null }); // a preview: not counted as a play (Health)
        frame.className = 'live-preview active';
      }, PREVIEW_DELAY);
    }
    function stopPreview() {
      clearTimeout(previewTimer);
      if (previewing) { app.engine.stop(); previewing = null; }
      frame.className = 'live-preview';
    }

    function watch(ch) {
      clearTimeout(previewTimer);
      app.play(ch, { context: chList.items }); // same item keeps playing: the player just goes full screen
    }

    function setZone(z) {
      if (z !== 'opts' && zone !== 'opts') optFrom = z;
      zone = z; catList.setFocused(z === 'cats'); chList.setFocused(z === 'channels');
      optBtn.className = 'btn live-opts' + (z === 'opts' ? ' focused' : '');
    }
    var optFrom = 'channels';
    function refill() { var k = chList.current(); buildCats(catList.current() && catList.current().id); fillChannels(0, k && k.id); }
    function setView(k, v) { app.lib.setPref(k, v); refill(); }
    function valueLabel(k, v) {
      if (k === 'country') { var l = t('lang.' + v); return l === 'lang.' + v ? v : l; }
      return ITV.titles.qualityLabel(v);
    }
    function pickMenu(title, items, cur, onPick) {
      setTimeout(function () { UI.menu({ title: title, items: items.map(function (x) { return { label: x.label, value: x.value, active: x.value === cur }; }), onPick: function (it) { onPick(it.value); } }); }, 0);
    }
    // Sort & filter: only filters the channels carry enough data for (ITV.channels.facets over every
    // visible channel); a filter already set can always be cleared.
    function optionsMenu() {
      var v = app.lib.liveView(), f = ITV.channels.facets(app.visibleLive()), items = [], ch = zone === 'opts' && optFrom === 'channels' || zone === 'channels' ? chList.current() : null;
      var c = catList.current();
      items.push({ label: t('search.inCategory', { c: c ? c.name : '' }), value: 'search' });
      if (query) items.push({ label: t('search.clearCategory'), value: 'clearsearch' });
      items.push({ label: t('common.sort', { s: t('lsort.' + v.sort) }), value: 'sort' });
      if (f.country || v.country) items.push({ label: t('live.country', { v: v.country ? valueLabel('country', v.country) : t('live.any') }), value: 'country' });
      if (f.quality || v.quality) items.push({ label: t('live.quality', { v: v.quality ? valueLabel('quality', v.quality) : t('live.any') }), value: 'quality' });
      if (v.country || v.quality) items.push({ label: t('live.clearFilters'), value: 'clear' });
      if (app.getAlts().count) {
        items.push({ label: t('live.merge', { v: t('merge.' + v.merge) }), value: 'merge' });
        items.push({ label: t('live.altQ', { v: v.altQuality ? ITV.titles.qualityLabel(v.altQuality) : t('altq.best') }), value: 'altq' });
      }
      if (ch) items.push({ label: t('cg.add', { c: ch.title }), value: 'group' });
      if (ch) items.push({ label: t('live.number') + (ch.num ? ' ' + ch.num : ''), value: 'number' });
      if (ch && app.epgAllowed(ch)) items.push({ label: t('epg.menu', { c: ch.title }), value: 'epg' });
      // In Favorites: number them 1, 2, 3… in the order shown, so the remote's digits reach them.
      if (c && c.id === 'fav' && channelsOf(c).length) items.push({ label: t('live.numberFavorites', { n: channelsOf(c).length }), value: 'numberFavs' });
      items.push({ label: t('cg.new'), value: 'new' });
      if (c && c.cg) { var g = app.lib.chGroup(c.cg); if (g) items.push({ label: t('cg.manage', { g: g.name }), value: 'manage' }); }
      UI.menu({ title: t('live.options'), items: items, onPick: function (it) {
        var x = it.value;
        if (x === 'search') setTimeout(askSearch, 0);
        else if (x === 'clearsearch') { query = ''; queryCat = null; fillChannels(0); }
        else if (x === 'sort') pickMenu(t('live.options'), ITV.library.LIVE_SORTS.map(function (s) { return { label: t('lsort.' + s), value: s }; }), v.sort, function (s) { setView('liveSort', s); });
        else if (x === 'country') pickMenu(t('live.countryTitle'), [{ label: t('live.any'), value: '' }].concat((f.country || []).map(function (o) { return { label: valueLabel('country', o.value) + '  (' + o.count + ')', value: o.value }; })), v.country, function (s) { setView('liveCountry', s); });
        else if (x === 'quality') pickMenu(t('live.qualityTitle'), [{ label: t('live.any'), value: 0 }].concat((f.quality || []).map(function (o) { return { label: valueLabel('quality', o.value) + '  (' + o.count + ')', value: o.value }; })), v.quality, function (s) { setView('liveQuality', s); });
        else if (x === 'clear') { app.lib.setPref('liveCountry', ''); app.lib.setPref('liveQuality', 0); refill(); }
        else if (x === 'merge') pickMenu(t('live.mergeTitle'), ITV.library.LIVE_MERGES.map(function (m) { return { label: t('merge.' + m), value: m }; }), v.merge, function (m) { setView('liveMerge', m); });
        else if (x === 'altq') pickMenu(t('live.altQTitle'), [0, 4, 3, 2, 1].map(function (q) { return { label: q ? ITV.titles.qualityLabel(q) : t('altq.best'), value: q }; }), v.altQuality, function (q) { app.lib.setPref('altQuality', q); });
        else if (x === 'group') setTimeout(function () { groupPicker(app, ch, refill); }, 0);
        else if (x === 'number') setTimeout(function () { ITV.channelNumberDialog(app, ch); }, 0);
        else if (x === 'epg') setTimeout(function () { epgMenu(app, ch, function () { chList.render(); showInfo(chList.current()); }); }, 0);
        else if (x === 'numberFavs') setTimeout(function () {
          // The favorites in the order this list shows them (the current sort), filters aside:
          // every favorite is numbered, not only the ones a country / quality filter lets through.
          var favs = ITV.channels.sort(channelsOf(c).slice(), v.sort, { minutes: minutesMap(), recent: app.lib.recentLiveIds() });
          UI.confirm(t('live.numberFavoritesConfirm', { n: favs.length }), function () {
            app.numberFavorites(favs);
            app.toast(t('live.numberFavoritesDone', { n: favs.length }));
          }, t('live.numberFavorites', { n: favs.length }), { safe: true });
        }, 0);
        else if (x === 'new') setTimeout(function () { newGroup(app, function (g) { if (ch) app.lib.toggleInChGroup(g.id, ch.id); app.toast(t('cg.created', { g: g.name })); refill(); }); }, 0);
        else if (x === 'manage') setTimeout(function () { groupActions(app, app.lib.chGroup(c.cg), function () { buildCats(app.lib.chGroup(c.cg) ? c.id : 'all'); fillChannels(0); }); }, 0);
      } });
    }

    function askSearch() {
      flushFill();
      var c = catList.current(); if (!c) return;
      UI.prompt({ title: t('search.inCategory', { c: c.name }), value: query, onDone: function (v) {
        query = String(v || '').trim(); queryCat = query ? c.id : null; fillChannels(0);
        if (chList.items.length) { setZone('channels'); schedulePreview(chList.current()); }
      } });
    }
    // The preview box shows the same connection states as the full-screen player.
    app.engine.on('state', function (st) {
      var E = app.engine;
      if (!previewing || E.item !== previewing || app.top() !== screen || st === 'error') return;
      frameMsg.textContent = UI.playStatus(E);
    });
    app.engine.on('error', function (code, item) {
      if (previewing && item === previewing && app.top() === screen) {
        var d = app.engine.lastDiag;
        frameMsg.textContent = d && d.capped ? ITV.i18n.plural('err.attempts', d.maxTotalAttempts) : t('err.' + code);
        frame.className = 'live-preview';
      }
    });

    var screen = {
      el: el, guideAware: true,
      enter: function (p, isBack) {
        if (!isBack) { query = ''; queryCat = null; }
        // Focus the channel being watched (after zapping in full screen) or, on a fresh visit, the last one watched.
        var E = app.engine, playing = E.item && E.item.kind === 'live' && E.state !== 'idle' ? E.item.id : null;
        if (!isBack || !cats.length) {
          var want = p.channelId || app.lib.recentLiveIds()[0];
          buildCats(); fillChannels(0, want);
          if (want && !(chList.current() && chList.current().id === want)) { buildCats('all'); fillChannels(0, want); }
          setZone(chList.items.length ? 'channels' : 'cats');
        } else {
          var keep = chList.current(), target = isBack && playing ? playing : keep && keep.id;
          buildCats(catList.current() && catList.current().id); fillChannels(chList.i, target);
          if (target && !(chList.current() && chList.current().id === target)) { buildCats('all'); fillChannels(0, target); }
          setZone(zone === 'cats' && !(isBack && playing) ? 'cats' : 'channels');
        }
        previewing = null;
        var cur = chList.current();
        if (app.engine.item && cur && app.engine.item.id === cur.id && app.engine.state !== 'idle' && app.engine.state !== 'error' && app.lib.pref('preview')) {
          // Already playing this channel (full screen, or the Home background): keep the same
          // stream in the preview box, with no reload and no second provider connection.
          previewing = cur; app.engine.setRect(ITV.i18n.rtl() ? PREVIEW_RTL : PREVIEW_LTR); frame.className = 'live-preview active';
        } else if (!app.lib.pref('preview') && app.engine.item && app.engine.item.kind === 'live' && app.engine.state !== 'idle') {
          app.engine.stop(); // handed over from Home, but preview is off: nothing plays behind the list
          frameMsg.textContent = t('live.previewOff');
        } else if (zone === 'channels') {
          // A different channel is still playing full-frame behind this screen (the Home
          // background): shrink it into the preview box at once; the preview replaces it
          // through the same engine when the focus settles.
          if (app.engine.item && app.engine.item.kind === 'live' && app.engine.state !== 'idle' && app.engine.state !== 'error') {
            previewing = app.engine.item;
            app.engine.setRect(ITV.i18n.rtl() ? PREVIEW_RTL : PREVIEW_LTR); frame.className = 'live-preview active';
          }
          schedulePreview(cur);
        }
        // Now titles and progress bars stay current while the list is on screen.
        clearInterval(rowTick); rowTick = setInterval(function () { if (app.top() === screen) chList.render(); }, 60000);
      },
      leave: function (next) {
        clearInterval(rowTick); rowTick = null;
        clearTimeout(previewTimer); clearTimeout(fillTimer); fillTimer = null;
        var c = catList.current(); if (c) app.store.set('liveCat', c.id);
        if (next === 'player') frame.className = 'live-preview';
        else if (next === 'home' && previewing && app.homeBgWanted() && !app.isBlocked(previewing)) {
          // The same stream keeps playing behind Home (one engine, no new connection).
          clearTimeout(previewTimer); previewing = null; frame.className = 'live-preview';
        } else stopPreview();
      },
      resumed: function () { previewing = null; if (zone === 'channels') schedulePreview(chList.current()); },
      // "Still watching?" went unanswered: stop the preview; focusing a channel starts it again.
      idleStop: stopPreview,
      dataChanged: function (guideOnly) { if (app.top() !== screen) return; if (guideOnly) { chList.render(); showInfo(chList.current()); } else { var k = chList.current(); buildCats(catList.current() && catList.current().id); fillChannels(0, k && k.id); } },
      focus: function () { setZone(zone); },
      blur: function () { catList.setFocused(false); chList.setFocused(false); optBtn.className = 'btn live-opts'; },
      // The channel list's titles and the focused index (read by the browser checks; never URLs).
      channelTitles: function () { return chList.items.map(function (c) { return c.title; }); },
      channelIndex: function () { return chList.i; },
      key: function (k) {
        if (k === 'GREEN') { askSearch(); return true; }
        if (k === 'BACK' && query && zone !== 'opts') { query = ''; queryCat = null; fillChannels(0); return true; }
        if (/^D\d$/.test(k)) { ITV.numberEntry(app, k.charAt(1), function (ch) { app.play(ch, { context: app.visibleLive() }); }); return true; }
        if (ITV.numberEntry.key(k)) return true;
        if (k === 'BLUE' || k === 'GUIDE') { stopPreview(); app.go('guide', { channels: chList.items, index: chList.i }); return true; }
        if (k === 'INFO' && chList.current()) { var nn = app.guide.nowNext(chList.current()); if (nn.now) ITV.programmeCard(app, chList.current(), nn.now, { context: chList.items }); else if (app.showKeyHelp) app.showKeyHelp(); return true; }
        if (k === 'RED' && zone === 'channels' && chList.current()) {
          // Red on a channel: remind me about its next programme.
          var cc = chList.current(), nx = app.guide.nowNext(cc).next;
          if (nx) { app.toast(app.lib.toggleReminder(cc, nx) ? t('remind.added', { t: U.formatTime(nx.start) }) : t('remind.removed')); showInfo(cc); }
          return true;
        }
        if (zone === 'opts') {
          if (k === 'OK') { optionsMenu(); return true; }
          if (k === 'DOWN' || k === 'BACK') { setZone(optFrom === 'cats' ? 'cats' : chList.items.length ? 'channels' : 'cats'); return true; }
          return true;
        }
        if (zone === 'cats') {
          if (k === 'UP' && catList.i === 0) { setZone('opts'); return true; }
          if (UI.hdir(k) > 0) { flushFill(); if (chList.items.length) { setZone('channels'); schedulePreview(chList.current()); } return true; }
          return catList.key(k);
        }
        var ch = chList.current();
        if (k === 'YELLOW' && ch) { app.toggleFavorite(ch); var c = catList.current(); if (c.id === 'fav') { buildCats('fav'); fillChannels(chList.i); } else chList.render(); return true; }
        if (chList.key(k)) return true;
        if (k === 'UP') { setZone('opts'); return true; }
        if (UI.hdir(k) < 0) { setZone('cats'); return true; }
        if (k === 'BACK') { stopPreview(); setZone('cats'); return true; }
        return false;
      },
      click: function (tg) {
        var n = tg; while (n && n !== el) { if (n === optBtn) { setZone('opts'); if (!UI.pointer.hovering) optionsMenu(); return true; } if (n === catEl) { setZone('cats'); return catList.click(tg); } if (n === chEl) { setZone('channels'); return chList.click(tg); } n = n.parentNode; }
      }
    };
    return screen;
  };

  /* ---------------- TV guide grid ---------------- */
  var PX_PER_MIN = 11, SPAN_MIN = 120, ROWS = 8, ROW_H = 92, SLOT = 30 * 60000;

  var GUIDE_PIP_LTR = { x: 1456, y: 24, w: 384, h: 216 }, GUIDE_PIP_RTL = { x: 80, y: 24, w: 384, h: 216 };
  ITV.screens.guide = function (app) {
    var el = D.h('div', 'scr scr-guide');
    var top = D.h('div', 'guide-top');
    var grid = D.h('div', 'guide-grid');
    // Opened from the player, the channel keeps playing in a small window in the top corner.
    var pipEl = D.h('div', 'guide-pip'), pip = false;
    el.appendChild(pipEl); el.appendChild(top); el.appendChild(grid);
    el.appendChild(D.hintsFor('guide'));
    var channels = [], ci = 0, focusTime = 0, winStart = 0, tick = null;

    function progs(ch) { return app.guide.list(ch); }
    function progAt(ch, time) {
      var list = progs(ch);
      for (var i = 0; i < list.length; i++) if (list[i].start <= time && list[i].stop > time) return list[i];
      return null;
    }
    function render() {
      D.clear(grid);
      var winEnd = winStart + SPAN_MIN * 60000;
      var axis = D.h('div', 'guide-axis');
      for (var s = winStart; s < winEnd; s += SLOT) {
        var tk = D.h('div', 'guide-tick', U.formatTime(s));
        tk.style[ITV.i18n.rtl() ? 'right' : 'left'] = (300 + (s - winStart) / 60000 * PX_PER_MIN) + 'px';
        axis.appendChild(tk);
      }
      grid.appendChild(axis);
      var now = Date.now();
      if (now >= winStart && now < winEnd) {
        var line = D.h('div', 'guide-now');
        line.style[ITV.i18n.rtl() ? 'right' : 'left'] = (300 + (now - winStart) / 60000 * PX_PER_MIN) + 'px';
        grid.appendChild(line);
      }
      var first = U.clamp(ci - 3, 0, Math.max(0, channels.length - ROWS));
      for (var r = first; r < Math.min(first + ROWS, channels.length); r++) {
        var ch = channels[r];
        var row = D.h('div', 'guide-row' + (r === ci ? ' current' : ''));
        row.style.top = (60 + (r - first) * ROW_H) + 'px';
        var name = D.h('div', 'guide-ch');
        name.appendChild(D.h('span', 'chan-num', String(ch.num || '')));
        name.appendChild(D.dirAuto(D.h('span', 'guide-ch-name', ch.title), ch.title));
        row.appendChild(name);
        var list = progs(ch), any = false;
        for (var i = 0; i < list.length; i++) {
          var p = list[i];
          if (p.stop <= winStart || p.start >= winEnd) continue;
          any = true;
          var a = Math.max(p.start, winStart), b = Math.min(p.stop, winEnd);
          var cell = D.h('div', 'guide-prog' + (r === ci && p.start <= focusTime && p.stop > focusTime ? ' focused' : '') + (p.stop < now ? ' past' : '') + (p.start <= now && p.stop > now ? ' live' : ''));
          cell.style[ITV.i18n.rtl() ? 'right' : 'left'] = (300 + (a - winStart) / 60000 * PX_PER_MIN) + 'px';
          cell.style.width = Math.max(4, (b - a) / 60000 * PX_PER_MIN - 8) + 'px';
          if (p.start > now && app.lib.hasReminder(ch.id, p.start)) cell.appendChild(D.h('i', 'rem-mark'));
          // Past programmes the archive still holds (declared by the source) carry a small catch-up mark.
          if (p.start < now && app.canCatchup(ch, p)) cell.appendChild(D.h('i', 'cu-mark', '\u21BA'));
          cell.appendChild(D.dirAuto(D.h('span', '', p.title), p.title));
          row.appendChild(cell);
        }
        if (!any) {
          var none = D.h('div', 'guide-prog none' + (r === ci ? ' focused' : ''), t('live.noGuide'));
          none.style[ITV.i18n.rtl() ? 'right' : 'left'] = '300px'; none.style.width = (SPAN_MIN * PX_PER_MIN - 8) + 'px';
          row.appendChild(none);
        }
        grid.appendChild(row);
      }
      renderTop();
    }
    function renderTop() {
      D.clear(top);
      var ch = channels[ci];
      if (!ch) return;
      var p = progAt(ch, focusTime);
      top.appendChild(D.dirAuto(D.h('div', 'guide-title', p ? p.title : ch.title), p ? p.title : ch.title));
      var metaParts = [];
      if (ch.num) metaParts.push(String(ch.num));
      metaParts.push(ch.title);
      if (p) metaParts.push(U.timeRange(p.start, p.stop));
      var metaEl = D.metaLine('guide-meta', metaParts);
      // Catch-up goes on the meta line so the header never grows into the time axis.
      if (p && p.stop < Date.now() && canCatchup(ch, p)) metaEl.appendChild(D.h('span', 'guide-cu', '   \u21BA ' + t('live.watchFromStart')));
      top.appendChild(metaEl);
      if (p && p.desc) top.appendChild(D.dirAuto(D.h('div', 'guide-desc', p.desc), p.desc));
    }
    function canCatchup(ch, p) { return app.canCatchup(ch, p); }
    function moveTime(dir) {
      var ch = channels[ci], p = progAt(ch, focusTime);
      if (dir > 0) focusTime = p ? p.stop : focusTime + SLOT;
      else if (dir < 0) focusTime = p ? p.start - 1 : focusTime - SLOT;
      var limLo = Date.now() - Math.max(app.archiveDays(ch), 0.25) * 86400000, limHi = Date.now() + 36 * 3600000;
      focusTime = U.clamp(focusTime, limLo, limHi);
      if (focusTime < winStart) winStart = Math.floor(focusTime / SLOT) * SLOT;
      if (focusTime >= winStart + SPAN_MIN * 60000) winStart = Math.floor(focusTime / SLOT) * SLOT - SLOT;
      render();
    }
    function select() {
      var ch = channels[ci]; if (!ch) return;
      var p = progAt(ch, focusTime), now = Date.now();
      // Past and future programmes open their details (catch-up, reminder); what's on now plays.
      if (p && (p.stop <= now || p.start > now)) { ITV.programmeCard(app, ch, p, { context: channels, onChange: render }); return; }
      app.play(ch, { context: channels });
    }
    function toNow() { focusTime = Date.now(); winStart = Math.floor(focusTime / SLOT) * SLOT; render(); }
    return {
      el: el, guideAware: true,
      // "Still watching?" went unanswered: close the corner window and the player under it.
      idleStop: function () {
        if (!pip) { app.engine.stop(); return; }
        app.back();
        if (app.top().name === 'player') app.back();
      },
      enter: function (params, isBack) {
        if (!isBack) { channels = params.channels || app.catalog.kinds.live; ci = params.index || 0; focusTime = Date.now(); winStart = Math.floor(focusTime / SLOT) * SLOT; }
        var E = app.engine;
        pip = !!(params && params.pip) && E.state !== 'idle' && E.state !== 'error';
        el.className = el.className.replace(/ ?\bpip\b/g, '') + (pip ? ' pip' : '');
        if (pip) E.setRect(ITV.i18n.rtl() ? GUIDE_PIP_RTL : GUIDE_PIP_LTR);
        render();
        // Keep the now line and past/live shading current while the guide stays open.
        clearInterval(tick); tick = setInterval(render, 60000);
      },
      leave: function (next) {
        clearInterval(tick); tick = null;
        // Back to the player (or a new channel from here) keeps the stream; anywhere else stops it.
        if (pip && next !== 'player') app.engine.stop();
        pip = false;
      },
      dataChanged: function () { if (app.top() && app.top().name === 'guide') render(); },
      key: function (k) {
        var d = UI.hdir(k);
        if (k === 'UP') { if (ci > 0) { ci--; render(); } return true; }
        if (k === 'DOWN') { if (ci < channels.length - 1) { ci++; render(); } return true; }
        if (k === 'CH_UP') { ci = Math.max(0, ci - ROWS); render(); return true; }
        if (k === 'CH_DOWN') { ci = Math.min(channels.length - 1, ci + ROWS); render(); return true; }
        if (d) { moveTime(d); return true; }
        if (k === 'OK') { select(); return true; }
        if (k === 'INFO') { var pi = channels[ci] && progAt(channels[ci], focusTime); if (pi) ITV.programmeCard(app, channels[ci], pi, { context: channels, onChange: render }); else if (app.showKeyHelp) app.showKeyHelp(); return true; }
        if (k === 'YELLOW' || k === 'D0') { toNow(); return true; }
        if (k === 'FF' || k === 'RW') { focusTime += (k === 'FF' ? 1 : -1) * 2 * 3600000; moveTime(0); return true; }
        if (k === 'BLUE' || k === 'GUIDE') { app.back(); return true; }
        return false;
      }
    };
  };
})(this);
