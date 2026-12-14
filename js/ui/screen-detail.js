/* Movie and series detail pages: artwork, information, play/resume, My List, seasons and episodes. */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, U = ITV.util, t = ITV.i18n.t;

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
    // Yellow marks an episode watched in the episode list and favorites the title elsewhere: the hint follows.
    var hintsFav = D.hints([['ok', t('common.play')], ['yellow', t('hint.fav')], ['blue', t('hint.list')], ['back', '']]);
    var hintsEp = D.hints([['ok', t('common.play')], ['yellow', t('hint.watched')], ['blue', t('hint.list')], ['back', '']]);
    hintsEp.className += ' hidden';
    el.appendChild(hintsFav); el.appendChild(hintsEp);

    var item = null, seasons = [], sIdx = 0, zone = 'buttons', reqId = 0, leftTo = '';
    var buttons = new UI.Buttons(btnEl);
    var seasonBtns = new UI.Buttons(seasonEl, { sticky: true });
    var eps = new UI.VList(epEl, {
      rowH: 112, height: 448,
      render: function (ep) {
        var r = D.h('div', 'ep');
        var num = D.h('div', 'ep-num', String(ep.episode || ''));
        var txt = D.h('div', 'ep-text');
        var ttl = ep.title || t('detail.episode', { n: ep.episode });
        txt.appendChild(D.dirAuto(D.h('div', 'ep-title', ttl), ttl));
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
        if (k === 'YELLOW' && ep) { app.lib.markWatched(ep, !app.lib.isWatched(ep.id)); eps.render(); renderButtons(true); return true; }
        return false;
      },
      empty: function () { return t('detail.noEpisodes'); }
    });

    function setZone(z) {
      zone = z;
      buttons.setFocused(z === 'buttons'); seasonBtns.setFocused(z === 'seasons'); eps.setFocused(z === 'eps');
      hintsFav.className = 'hints' + (z === 'eps' ? ' hidden' : ''); hintsEp.className = 'hints' + (z === 'eps' ? '' : ' hidden');
    }

    function renderInfo() {
      D.clear(info); D.clear(poster);
      poster.appendChild(D.art(item.logo, item.title, 'art-poster'));
      var url = U.safeUrl(item.backdrop ? U.artUrl(item.backdrop, 'w1280') : U.artUrl(item.logo, 'w780'));
      bg.style.backgroundImage = url ? 'url("' + url.replace(/["\\\n\r]/g, '') + '")' : 'none';
      info.appendChild(D.dirAuto(D.h('div', 'detail-title', item.title), item.title));
      var meta = [];
      if (item.year) meta.push(item.year);
      if (item.rating) meta.push('★ ' + (Math.round(item.rating * 10) / 10));
      if (item.duration) meta.push(t('common.minutes', { n: Math.round(item.duration / 60) }));
      if (item.genre) meta.push(item.genre);
      meta.push(item.group);
      info.appendChild(D.dirAuto(D.h('div', 'detail-meta', meta.join('  ·  ')), meta.join(' ')));
      if (item.unavailable) info.appendChild(D.h('div', 'detail-warn', t('detail.unavailable')));
      if (item.plot) info.appendChild(D.dirAuto(D.h('div', 'detail-plot', item.plot), item.plot));
      if (item.cast) info.appendChild(D.dirAuto(D.h('div', 'detail-credits', item.cast), item.cast));
      if (item.director) info.appendChild(D.dirAuto(D.h('div', 'detail-credits', item.director), item.director));
      var pct = item.kind === 'movie' ? app.lib.percent(item.id) : 0;
      if (pct > 0 && pct < 1) info.appendChild(D.progressBar(pct));
    }

    function allEpisodes() { return app.catalog.episodesOf(item); }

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
        var target = L.seriesTarget(allEpisodes());
        if (target) {
          var ep = target.episode, lbl = (target.resume ? t('common.resume') : t('common.play')) + ' ' + t('detail.epShort', { s: ep.season, e: ep.episode });
          list.push({ label: lbl, primary: true, action: function () { app.play(ep, target.resume ? {} : { restart: true }); } });
        }
      }
      list.push({ label: L.inWatchlist(item.id) ? '✓ ' + t('common.inList') : '+ ' + t('common.addList'), action: function () { app.toggleWatchlist(item); renderButtons(true); } });
      list.push({ label: (L.isFavorite(item.id) ? '★ ' : '☆ ') + t('common.favorite'), action: function () { app.toggleFavorite(item); renderButtons(true); } });
      buttons.set(list, keep);
      buttons.setFocused(zone === 'buttons');
    }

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
    function showEpisodes(focusId) {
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

    // Xtream details load on demand; M3U items already carry everything they have.
    function loadDetails(params) {
      var src = null;
      for (var i = 0; i < app.sources.length; i++) if (app.sources[i].id === item.sourceId) src = app.sources[i];
      if (!src || src.type !== 'xtream' || !item.pid) { if (item.kind === 'series') { renderSeasons(params.episodeId); autoplay(params); } return; }
      var my = ++reqId, XT = ITV.xtream;
      if (item.kind === 'movie' && !item._details) {
        ITV.sources.getJson(XT.apiUrl(src, 'get_vod_info', { vod_id: item.pid }), function (err, json) {
          if (my !== reqId || err) return;
          var d = XT.normalizeVodInfo(json);
          ['plot', 'genre', 'cast', 'director', 'year', 'duration', 'backdrop', 'rating'].forEach(function (k) { if (d[k] && !item[k]) item[k] = d[k]; });
          item._details = true; renderInfo();
        });
      }
      if (item.kind === 'series') {
        if (item.seasons && item._details) { renderSeasons(params.episodeId); autoplay(params); return; }
        epEl.className = 'detail-episodes loading';
        ITV.sources.getJson(XT.apiUrl(src, 'get_series_info', { series_id: item.pid }), function (err, json) {
          if (my !== reqId) return;
          epEl.className = 'detail-episodes';
          if (!err) {
            var res = XT.normalizeSeriesInfo(src, item.pid, json);
            app.catalog.attachSeasons(item, res.seasons);
            item._sig = app.sourceSig(src);
            ['plot', 'genre', 'cast', 'director', 'backdrop', 'year'].forEach(function (k) { if (res.info[k] && !item[k]) item[k] = res.info[k]; });
            item._details = true;
            renderInfo();
          }
          renderSeasons(params.episodeId);
          renderButtons(true);
          autoplay(params);
        });
      }
    }

    return {
      el: el,
      enter: function (params, isBack) {
        if (isBack) {
          renderInfo(); renderButtons(true);
          // A request cancelled when we left (e.g. to search) is started again.
          if (!item._details && (item.kind === 'movie' || epEl.className.indexOf('loading') >= 0)) loadDetails({});
          // Back from playing: focus the episode to watch next (auto-next may have moved on).
          else if (item.kind === 'series' && seasons.length && leftTo === 'player') renderSeasons();
          else if (item.kind === 'series') eps.render();
          setZone(zone); return;
        }
        item = params.item;
        el.className = el.className.replace(/ ?is-\w+/g, '') + ' is-' + item.kind;
        seasonEl.style.display = epEl.style.display = item.kind === 'series' ? '' : 'none';
        seasons = []; sIdx = 0; seasonBtns.set([]); epEl.className = 'detail-episodes';
        D.clear(seasonEl); eps.setItems([]);
        renderInfo();
        renderButtons(false);
        setZone(params.episodeId ? 'eps' : 'buttons');
        loadDetails(params);
      },
      leave: function (next) { reqId++; leftTo = next; },
      focus: function () { setZone(zone); },
      key: function (k) {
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
          if (n === btnEl) { setZone('buttons'); return buttons.click(tg); }
          if (n === seasonEl) { setZone('seasons'); return seasonBtns.click(tg); }
          if (n === epEl) { setZone('eps'); return eps.click(tg); }
          n = n.parentNode;
        }
      }
    };
  };
})(this);
