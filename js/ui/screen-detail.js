/* Movie and series detail pages: artwork, information, play/resume, My List, seasons and episodes. */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, U = ITV.util, t = ITV.i18n.t, CIN = ITV.cinema;

  ITV.screens.detail = function (app) {
    var el = D.h('div', 'scr scr-detail');
    var bg = D.h('div', 'detail-bg'); var shade = D.h('div', 'detail-shade');
    var head = D.h('div', 'detail-head');
    var poster = D.h('div', 'detail-poster');
    var info = D.h('div', 'detail-info');
    head.appendChild(poster); head.appendChild(info);
    var btnEl = D.h('div', 'detail-buttons');
    var seasonEl = D.h('div', 'detail-seasons');
    var epEl = D.h('div', 'detail-episodes');
    el.appendChild(bg); el.appendChild(shade); el.appendChild(head); el.appendChild(btnEl); el.appendChild(seasonEl); el.appendChild(epEl);
    // Cinema mode badge: the visible state, with the way out in its text. Shown only while on.
    var cinemaBadge = D.h('div', 'cinema-badge hidden');
    cinemaBadge.appendChild(D.h('i', 'key key-red'));
    cinemaBadge.appendChild(document.createTextNode(t('cinema.label')));
    el.appendChild(cinemaBadge);
    // Yellow marks an episode watched in the episode list and favorites the title elsewhere: the hint follows.
    var hintsFav = D.hints([['ok', t('common.play')], ['yellow', t('hint.fav')], ['blue', t('hint.list')], ['red', t('hint.cinema')], ['back', '']]);
    var hintsEp = D.hints([['ok', t('common.play')], ['yellow', t('hint.watched')], ['blue', t('hint.list')], ['red', t('hint.cinema')], ['back', '']]);
    hintsEp.className += ' hidden';
    el.appendChild(hintsFav); el.appendChild(hintsEp);

    var item = null, seasons = [], sIdx = 0, zone = 'buttons', reqId = 0, leftTo = '', nextEpId = '';
    var buttons = new UI.Buttons(btnEl);
    var seasonBtns = new UI.Buttons(seasonEl, { sticky: true });
    var eps = new UI.VList(epEl, {
      rowH: 112, height: 448,
      render: function (ep) {
        // Round 6: the episode to watch next is marked; a still from the provider is shown when there is one.
        var isNext = nextEpId && ep.id === nextEpId;
        var r = D.h('div', 'ep' + (isNext ? ' ep-next' : '') + (ep.logo ? ' ep-thumbed' : ''));
        if (ep.logo) { var th = D.h('div', 'ep-thumb'); th.appendChild(D.art(U.artUrl(ep.logo, 'w300'), ep.title || '', '')); r.appendChild(th); }
        var num = D.h('div', 'ep-num', String(ep.episode || ''));
        var txt = D.h('div', 'ep-text');
        var ttl = ep.title || t('detail.episode', { n: ep.episode });
        var tl = D.dirAuto(D.h('div', 'ep-title', ttl), ttl);
        if (isNext) { var tag = D.h('span', 'ep-tag', t('detail.upNextTag')); tl.insertBefore(tag, tl.firstChild); }
        txt.appendChild(tl);
        var meta = [];
        if (ep.duration) meta.push(t('common.minutes', { n: Math.round(ep.duration / 60) }));
        var p = app.lib.progressOf(ep.id);
        if (p) meta.push(t('common.minLeft', { n: Math.max(1, Math.round((p.dur - p.pos) / 60)) }));
        if (ep.plot) meta.push(ep.plot);
        if (meta.length) txt.appendChild(D.dirAuto(D.h('div', 'ep-meta', meta.join(' · ')), meta.join(' ')));
        r.appendChild(num); r.appendChild(txt);
        if (app.lib.isWatched(ep.id)) r.appendChild(D.h('div', 'ep-done', '✓'));
        var pct = app.lib.percent(ep.id);
        if (pct > 0 && pct < 1) r.appendChild(D.progressBar(pct));
        return r;
      },
      onSelect: function (ep) { app.play(ep); },
      onKey: function (k, ep) {
        if (k === 'YELLOW' && ep) { app.lib.markWatched(ep, !app.lib.isWatched(ep.id)); updateNext(); eps.render(); renderButtons(true); return true; }
        return false;
      },
      empty: function () { return t('detail.noEpisodes'); }
    });

    function setZone(z) {
      zone = z;
      buttons.setFocused(z === 'buttons'); seasonBtns.setFocused(z === 'seasons'); eps.setFocused(z === 'eps');
      hintsFav.className = 'hints' + (z === 'eps' ? ' hidden' : ''); hintsEp.className = 'hints' + (z === 'eps' ? '' : ' hidden');
    }

    // Cinema mode: dim everything but the artwork, the poster, the title and whatever has the
    // focus (css/app.css). Only the class and the badge change here: focus, zones and keys are
    // untouched, so navigation works exactly as before, just quieter around the content.
    function syncCinema() {
      var on = CIN.active(app.lib.pref('cinemaMode'), 'detail', item && item.kind);
      el.className = CIN.className(el.className, on);
      cinemaBadge.className = 'cinema-badge' + (on ? '' : ' hidden');
      return on;
    }
    function toggleCinema() {
      app.lib.setPref('cinemaMode', CIN.toggle(app.lib.pref('cinemaMode')));
      app.toast(t(syncCinema() ? 'cinema.on' : 'cinema.off'));
    }

    function renderInfo() {
      D.clear(info); D.clear(poster);
      var name = D.title(item);
      poster.appendChild(D.art(item.logo, name, 'art-poster'));
      var url = U.safeUrl(item.backdrop ? U.artUrl(item.backdrop, 'w1280') : U.artUrl(item.logo, 'w780'));
      bg.style.backgroundImage = url ? 'url("' + url.replace(/["\\\n\r]/g, '') + '")' : 'none';
      info.appendChild(D.dirAuto(D.h('div', 'detail-title', name), name));
      var meta = [];
      if (item.year || item._y) meta.push(item.year || item._y);
      var vl = versionLabel(item, true);
      if (vl) meta.push(vl);
      if (item.rating) meta.push('★ ' + (Math.round(item.rating * 10) / 10));
      if (item.duration) meta.push(t('common.minutes', { n: Math.round(item.duration / 60) }));
      if (item.genre) meta.push(item.genre);
      if (item.group && item.group !== item.genre) meta.push(item.group);
      info.appendChild(D.dirAuto(D.h('div', 'detail-meta', meta.join('  ·  ')), meta.join(' ')));
      if (item.unavailable) info.appendChild(D.h('div', 'detail-warn', t('detail.unavailable')));
      if (item.plot) info.appendChild(D.dirAuto(D.h('div', 'detail-plot', item.plot), item.plot));
      if (item.cast) info.appendChild(D.dirAuto(D.h('div', 'detail-credits', item.cast), item.cast));
      if (item.director) info.appendChild(D.dirAuto(D.h('div', 'detail-credits', item.director), item.director));
      var pct = item.kind === 'movie' ? app.lib.percent(item.id) : 0;
      if (pct > 0 && pct < 1) info.appendChild(D.progressBar(pct));
    }

    function allEpisodes() { return app.catalog.episodesOf(item); }

    // "4K · HEVC · AR · Source name · Category" (only parts that exist; text from the provider stays text).
    function versionLabel(v, short) {
      var parts = [];
      if (v._q) parts.push(ITV.titles.qualityLabel(v._q));
      if (v._codec) parts.push(v._codec);
      (v._lang || []).forEach(function (l) { var x = t('lang.' + l); parts.push(x === 'lang.' + l ? l : x); });
      if (short) return parts.join(' · ');
      if (!parts.length) parts.push(t('detail.versionDefault'));
      var src = app.sourceOf(v);
      if (src && app.sources.length > 1) parts.push(src.name);
      if (v.group) parts.push(v.group);
      return parts.join('  ·  ');
    }
    function chooseVersion() {
      var vs = app.versionsOf(item);
      UI.menu({ title: t('detail.versionsTitle'), items: vs.map(function (v) { return { label: versionLabel(v), value: v.id, active: v === item }; }),
        onPick: function (it) {
          var v = app.catalog.get(it.value);
          if (!v || !item._g) return;
          app.lib.setVersion(item._g, v.id);
          if (v !== item) {
            var top = app.top();
            if (top && top.params) top.params = { item: v }; // Back from the player returns to this version
            app.toast(t('detail.versionPicked')); open({ item: v });
          }
        } });
    }

    function renderButtons(keep) {
      var list = [], L = app.lib;
      if (item.kind === 'movie') {
        var pos = L.resumePosition(item.id);
        if (pos) {
          list.push({ label: t('common.resume') + ' ' + U.formatDuration(pos), primary: true, action: function () { app.play(item, { startAt: pos }); } });
          list.push({ label: t('common.restart'), action: function () { app.play(item, { restart: true }); } });
        } else list.push({ label: t('common.play'), primary: true, action: function () { app.play(item, { restart: true }); } });
        list.push({ label: L.isWatched(item.id) ? t('common.markUnwatched') : t('common.markWatched'), action: function () { L.markWatched(item, !L.isWatched(item.id)); renderButtons(true); renderInfo(); } });
      } else {
        var all = allEpisodes(), target = L.seriesTarget(all);
        nextEpId = target && !target.restart && (target.resume || all.indexOf(target.episode) > 0) ? target.episode.id : '';
        if (target) {
          var ep = target.episode, short = t('detail.epShort', { s: ep.season, e: ep.episode }), rpos = target.resume ? L.resumePosition(ep.id) : 0;
          // Resume S1 E2 · 12:34 / Next episode S1 E3 (after a finished one) / Play S1 E1.
          var lbl = target.resume ? t('common.resume') + ' ' + short + (rpos ? ' \u00B7 ' + U.formatDuration(rpos) : '')
            : !target.restart && all.indexOf(ep) > 0 ? t('feat.nextEp', { e: short }) : t('common.play') + ' ' + short;
          list.push({ label: lbl, primary: true, action: function () { app.play(ep, target.resume ? {} : { restart: true }); } });
        }
      }
      // Versions: only when another visible version exists (hidden or adult versions never appear).
      var vs = app.versionsOf(item);
      if (vs.length > 1) list.push({ label: t('detail.versions', { n: vs.length }), action: chooseVersion });
      list.push({ label: L.inWatchlist(item.id) ? '✓ ' + t('common.inList') : '+ ' + t('common.addList'), action: function () { app.toggleWatchlist(item); renderButtons(true); } });
      list.push({ label: (L.isFavorite(item.id) ? '★ ' : '☆ ') + t('common.favorite'), action: function () { app.toggleFavorite(item); renderButtons(true); } });
      list.push({ label: (L.collectionsOf(item.id).length ? '✓ ' : '+ ') + t('detail.collections'), action: function () { ITV.collections.picker(app, item, function () { renderButtons(true); }); } });
      // More like this (round 9): only when there is something to show.
      if (similarCount() > 0) list.push({ label: t('detail.moreLike'), action: function () { app.go('similar', { item: item }); } });
      buttons.set(list, keep);
      buttons.setFocused(zone === 'buttons');
    }

    // Similar titles are scored once per title and metadata (details and TMDB can add genres later).
    // Never on the way in: the page shows first, and the button is added once the count is known. The
    // similarity index is never built in one go here; until its idle build is done the button waits for
    // it (a long pause on a big catalog, on a TV, just to decide whether to show a button).
    var simCache = { item: null, cat: null, sig: '', n: 0 }, simTimer = null;
    function similarCount() {
      if (item.unavailable || (item.kind !== 'movie' && item.kind !== 'series')) return 0;
      var sig = [item.genre || '', item.cast || '', item.director || '', item.tmdbCollection ? item.tmdbCollection.id : '', L().collectionsOf(item.id).length].join('|');
      if (simCache.item === item && simCache.cat === app.catalog && simCache.sig === sig) return simCache.n;
      var it = item;
      var later = function () {
        if (it !== item || /hidden/.test(el.className)) return; // another title, or the page was left
        clearTimeout(simTimer);
        simTimer = setTimeout(function () {
          simTimer = null;
          if (it !== item || /hidden/.test(el.className) || !app.recsReady()) return;
          var had = simCache.item === it && simCache.cat === app.catalog && simCache.n > 0;
          simCache = { item: it, cat: app.catalog, sig: sig, n: app.similarTo(it, 30).length };
          if ((simCache.n > 0) !== had) renderButtons(true);
        }, 0);
      };
      if (app.recsReady()) later(); else app.whenRecsReady(later, 'detail');
      // Metadata changed (details, TMDB): the button stays as it was until the new count is known.
      return simCache.item === item && simCache.cat === app.catalog ? simCache.n : 0;
    }
    function L() { return app.lib; }

    function renderSeasons(focusEpisodeId) {
      seasons = item.seasons || [];
      sIdx = 0;
      if (!focusEpisodeId) {
        var target = app.lib.seriesTarget(allEpisodes());
        if (target) focusEpisodeId = target.episode.id;
      }
      for (var s = 0; s < seasons.length; s++) {
        for (var e = 0; e < seasons[s].episodes.length; e++) if (seasons[s].episodes[e].id === focusEpisodeId) sIdx = s;
      }
      seasonBtns.set(seasons.map(function (se, i) {
        return { label: se.name || t('detail.season', { n: se.season }), action: function () { sIdx = i; showEpisodes(); setZone('eps'); } };
      }));
      seasonBtns.i = sIdx; seasonBtns.render();
      showEpisodes(focusEpisodeId);
    }
    function updateNext() {
      // Only once the viewer has started the series: a new series has nothing "next" yet.
      var all = item && item.kind === 'series' ? allEpisodes() : [], tg = all.length ? app.lib.seriesTarget(all) : null;
      nextEpId = tg && !tg.restart && (tg.resume || all.indexOf(tg.episode) > 0) ? tg.episode.id : '';
    }
    function showEpisodes(focusId) {
      updateNext();
      var list = seasons[sIdx] ? seasons[sIdx].episodes : [];
      var idx = 0;
      for (var i = 0; i < list.length; i++) if (list[i].id === focusId) idx = i;
      eps.setItems(list, idx);
    }

    // Continue Watching on an episode that was not yet loaded: start it once the list is in.
    function autoplay(params) {
      if (!params.autoplay) return;
      params.autoplay = false;
      var ep = app.catalog.get(params.episodeId);
      if (ep && ep.url) app.play(ep);
      else app.toast(t('detail.unavailable'));
    }

    // "Up next" on a series whose episodes were not loaded: start the episode to watch next once they are.
    function playNext(params) {
      if (!params.playNext) return;
      params.playNext = false;
      var eps = allEpisodes();
      if (!eps.length) return; // the list did not load: the page says so
      var tg = app.lib.seriesTarget(eps);
      if (!tg || tg.restart) { app.toast(t('upnext.allWatched')); return; }
      if (tg.episode.url) app.play(tg.episode, tg.resume ? {} : { restart: true });
      else app.toast(t('detail.unavailable'));
    }

    // TMDB (optional, Settings > Library & metadata) runs after the provider's own details, and fills only
    // what is still empty: the provider always wins.
    function enrich() {
      var my = reqId, it = item;
      app.enrich(it, function (changed) { if (changed && my === reqId && it === item) renderInfo(); });
    }

    // Xtream details load on demand; M3U items already carry everything they have.
    function loadDetails(params) {
      var src = null;
      for (var i = 0; i < app.sources.length; i++) if (app.sources[i].id === item.sourceId) src = app.sources[i];
      if (!src || src.type !== 'xtream' || !item.pid) { enrich(); if (item.kind === 'series') { renderSeasons(params.episodeId); autoplay(params); playNext(params); } return; }
      var my = ++reqId, XT = ITV.xtream;
      if (item.kind === 'movie' && item._details) enrich();
      if (item.kind === 'movie' && !item._details) {
        ITV.sources.getJson(XT.apiUrl(src, 'get_vod_info', { vod_id: item.pid }), function (err, json) {
          if (my !== reqId) return;
          if (!err) {
            var d = XT.normalizeVodInfo(json);
            ['plot', 'genre', 'cast', 'director', 'year', 'duration', 'backdrop', 'rating'].forEach(function (k) { if (d[k] && !item[k]) item[k] = d[k]; });
            item._details = true; renderInfo(); renderButtons(true);
          }
          enrich();
        });
      }
      if (item.kind === 'series') {
        if (item.seasons && item._details) { enrich(); renderSeasons(params.episodeId); autoplay(params); playNext(params); return; }
        epEl.className = 'detail-episodes loading';
        // The request itself is shared with the player's episodes panel (app.loadSeriesInfo).
        app.loadSeriesInfo(item, function (loaded) {
          if (my !== reqId) return;
          epEl.className = 'detail-episodes';
          if (loaded) renderInfo();
          renderSeasons(params.episodeId);
          renderButtons(true);
          autoplay(params);
          playNext(params);
          enrich();
        });
      }
    }

    function open(params) {
      item = params.item;
      el.className = el.className.replace(/ ?is-\w+/g, '') + ' is-' + item.kind;
      seasonEl.style.display = epEl.style.display = item.kind === 'series' ? '' : 'none';
      seasons = []; sIdx = 0; seasonBtns.set([]); epEl.className = 'detail-episodes';
      D.clear(seasonEl); eps.setItems([]);
      syncCinema();
      renderInfo();
      renderButtons(false);
      setZone(params.episodeId ? 'eps' : 'buttons');
      reqId++;
      loadDetails(params);
    }

    return {
      el: el,
      enter: function (params, isBack) {
        if (isBack) {
          syncCinema();
          renderInfo(); renderButtons(true);
          // A request cancelled when we left (e.g. to search) is started again.
          if (!item._details && (item.kind === 'movie' || epEl.className.indexOf('loading') >= 0)) loadDetails({});
          // Back from playing: focus the episode to watch next (auto-next may have moved on).
          else if (item.kind === 'series' && seasons.length && leftTo === 'player') renderSeasons();
          else if (item.kind === 'series') { updateNext(); eps.render(); }
          setZone(zone); return;
        }
        open(params);
      },
      leave: function (next) { reqId++; leftTo = next; },
      focus: function () { setZone(zone); },
      key: function (k) {
        if (k === CIN.KEY) { toggleCinema(); return true; }
        if (k === 'YELLOW' && zone !== 'eps') { app.toggleFavorite(item); renderButtons(true); return true; }
        if (k === 'BLUE') { app.toggleWatchlist(item); renderButtons(true); return true; }
        var isSeries = item.kind === 'series' && seasons.length;
        if (zone === 'buttons') {
          if (k === 'DOWN' && isSeries) { setZone(seasons.length > 1 ? 'seasons' : 'eps'); return true; }
          return buttons.key(k) || k === 'LEFT' || k === 'RIGHT';
        }
        if (zone === 'seasons') {
          if (k === 'UP') { setZone('buttons'); return true; }
          if (k === 'DOWN') { setZone('eps'); return true; }
          var before = seasonBtns.i;
          var r = seasonBtns.key(k);
          if (seasonBtns.i !== before) { sIdx = seasonBtns.i; showEpisodes(); }
          return r || k === 'LEFT' || k === 'RIGHT';
        }
        if (k === 'UP' && eps.i === 0) { setZone(seasons.length > 1 ? 'seasons' : 'buttons'); return true; }
        return eps.key(k) || k === 'LEFT' || k === 'RIGHT';
      },
      click: function (tg) {
        var n = tg; while (n && n !== el) {
          if (n === cinemaBadge) { toggleCinema(); return true; }
          if (n === btnEl) { setZone('buttons'); return buttons.click(tg); }
          if (n === seasonEl) { setZone('seasons'); return seasonBtns.click(tg); }
          if (n === epEl) { setZone('eps'); return eps.click(tg); }
          n = n.parentNode;
        }
      }
    };
  };
})(this);
