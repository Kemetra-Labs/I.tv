/* Movie and series detail pages: artwork, information, play/resume, My List, seasons and episodes.
 * Cinematic detail (lane F5, js/core/cinedetail.js): the title's own TMDB logo instead of the
 * text title, one row of fact badges, and a cast row of photo circles with names and real
 * characters / jobs. Every part falls back cleanly -- no logo, no key or TMDB off keeps the text
 * title; no photo keeps an initial circle; a missing fact gets no badge. The row is never
 * focusable: buttons, seasons and episodes keep the exact key paths they had, and Cast & crew
 * still opens the same menu. No Ken Burns: gate F3 wants device measurements first. */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, U = ITV.util, t = ITV.i18n.t, CIN = ITV.cinema, TKT = ITV.ticket, JR = ITV.journey, CD = ITV.cinedetail;

  ITV.screens.detail = function (app) {
    var el = D.h('div', 'scr scr-detail');
    // Backdrop: two layers inside the dimmed .detail-bg frame, crossfading like the hero
    // (js/ui/screens-browse.js). The frame keeps the geometry and dimming (series full
    // screen, cinema, high contrast); the layers only fade.
    var bg = D.h('div', 'detail-bg');
    var bgFront = D.h('div', 'detail-bg-layer detail-bg-on'), bgBack = D.h('div', 'detail-bg-layer');
    bgBack.style.opacity = '0';
    bg.appendChild(bgFront); bg.appendChild(bgBack);
    var shade = D.h('div', 'detail-shade');
    var head = D.h('div', 'detail-head');
    var poster = D.h('div', 'detail-poster');
    var info = D.h('div', 'detail-info');
    head.appendChild(poster); head.appendChild(info);
    // Tonight's ticket: a cinema stub on the end side, perforated on its reading-start edge.
    // Static and never focusable: it answers, the buttons below act. Hidden until the pure
    // formatter (js/core/ticket.js) has a commitment row with a real source behind it.
    var ticketEl = D.h('div', 'detail-ticket hidden');
    ticketEl.setAttribute('role', 'group');
    var btnEl = D.h('div', 'detail-buttons');
    var seasonEl = D.h('div', 'detail-seasons');
    var synEl = D.h('div', 'detail-synopsis hidden');
    var epEl = D.h('div', 'detail-episodes');
    el.appendChild(bg); el.appendChild(shade); el.appendChild(head); el.appendChild(ticketEl); el.appendChild(btnEl); el.appendChild(seasonEl); el.appendChild(synEl); el.appendChild(epEl);
    // Cinema mode badge: the visible state, with the way out in its text. Shown only while on.
    var cinemaBadge = D.h('div', 'cinema-badge hidden');
    cinemaBadge.appendChild(D.h('i', 'key key-red'));
    cinemaBadge.appendChild(document.createTextNode(t('cinema.label')));
    el.appendChild(cinemaBadge);
    // Yellow marks an episode watched in the episode list and favorites the title elsewhere: the hint follows.
    var hintsFav = D.hintsFor('detail', 'fav');
    var hintsEp = D.hintsFor('detail', 'eps');
    hintsEp.className += ' hidden';
    el.appendChild(hintsFav); el.appendChild(hintsEp);

    var item = null, seasons = [], sIdx = 0, zone = 'buttons', reqId = 0, leftTo = '', nextEpId = '';
    var buttons = new UI.Buttons(btnEl);
    var seasonBtns = new UI.Buttons(seasonEl, { sticky: true });
    var eps = new UI.VList(epEl, {
      rowH: 104, height: 416,
      render: function (ep, idx, focused) {
        // Round 6: the episode to watch next is marked; a still from the provider is shown when there is one.
        var isNext = nextEpId && ep.id === nextEpId;
        var r = D.h('div', 'ep ep-thumbed' + (isNext ? ' ep-next' : ''));
        // Episode still when the provider sends one, else the series poster, else a clean placeholder.
        var th = D.h('div', 'ep-thumb');
        th.appendChild(D.art(U.artUrl(ep.logo || ep._fallbackLogo || (item && item.logo), 'w300'), ep.title || '', '', { priority: focused ? ITV.imgqueue.FOCUSED : ITV.imgqueue.NEXT }));
        r.appendChild(th);
        var num = D.h('div', 'ep-num', String(ep.episode || ''));
        var txt = D.h('div', 'ep-text');
        var ttl = ep.title || t('detail.episode', { n: ep.episode });
        var tl = D.dirAuto(D.h('div', 'ep-title', ttl), ttl);
        if (isNext) { var tag = D.h('span', 'ep-tag', t('detail.upNextTag')); tl.insertBefore(tag, tl.firstChild); }
        txt.appendChild(tl);
        var meta = [];
        if (ep.duration) meta.push(t('common.minutes', { n: Math.round(ep.duration / 60) }));
        var p = app.lib.progressOf(ep.id);
        if (p) meta.push(ITV.i18n.plural('common.minLeft', Math.max(1, Math.round((p.dur - p.pos) / 60))));
        if (meta.length) txt.appendChild(D.metaLine('ep-meta', meta));
        r.appendChild(num); r.appendChild(txt);
        if (app.lib.isWatched(ep.id)) r.appendChild(D.h('div', 'ep-done', '✓ ' + t('detail.watched')));
        var pct = app.lib.percent(ep.id);
        if (pct > 0 && pct < 1) r.appendChild(D.progressBar(pct));
        return r;
      },
      onFocus: function (ep) { showSynopsis(ep); },
      onSelect: function (ep) { app.play(ep, { askResume: true }); },
      onKey: function (k, ep) {
        if (k === 'YELLOW' && ep) { app.lib.markWatched(ep, !app.lib.isWatched(ep.id)); updateNext(); eps.render(); renderButtons(true); refreshJourney(); return true; }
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
      if (bgAtm) bgAtm.sync(bgArt.current); // cinema closes the atmosphere gate
      return on;
    }
    function toggleCinema() {
      app.lib.setPref('cinemaMode', CIN.toggle(app.lib.pref('cinemaMode')));
      app.toast(t(syncCinema() ? 'cinema.on' : 'cinema.off'));
    }

    // The detail backdrop joins the hero's scheduler (js/core/homeart.js): the picture is
    // loaded before it is shown and crossfades in, so opening a title never pops a
    // half-decoded backdrop over the text, and a backdrop that arrives late (provider
    // details, TMDB) fades over the old one instead of replacing it in one frame. A page
    // open is deliberate, so there is no focus-settle delay; the load still goes through
    // the image queue at the focused tier with the backdrop size cap, and leaving the
    // page cancels it.
    var bgClearTimer = null, bgSwapGen = 0;
    function swapBg(url) {
      var old = bgFront, next = bgBack;
      clearTimeout(bgClearTimer);
      next.style.backgroundImage = url ? 'url("' + url.replace(/["\\\n\r]/g, '') + '")' : '';
      next.className = 'detail-bg-layer detail-bg-on';
      old.className = 'detail-bg-layer';
      bgFront = next; bgBack = old;
      var gen = ++bgSwapGen;
      setTimeout(function () { if (gen === bgSwapGen) { next.style.opacity = ''; old.style.opacity = '0'; } }, 30);
      bgClearTimer = setTimeout(function () {
        if (bgBack !== old) return; // a newer swap already reused it
        old.style.backgroundImage = '';
      }, ITV.homeart.FADE_MS + 80);
    }
    // Adaptive atmosphere on the detail page (js/core/atmosphere.js, the Home
    // treatment): the screen's background colour under the dimmed backdrop
    // becomes the picture's dark tint, and a bright backdrop dims further
    // (.atm-bright, css). Same gates as Home: modern tier, the artwork
    // background setting, never High contrast or cinema. The decoded picture
    // the scheduler already loaded is the only thing read; no new request.
    var bgAtm = ITV.surfaceAtmosphere(el, ITV.atmStateFor(app, el, function () {
      return ITV.homeart.enabled(app.lib && app.lib.pref('homeAmbientBg'), false);
    }));
    var bgImg = null, bgImgUrl = '';
    var bgArt = new ITV.homeart.Scheduler({
      settleMs: 0,
      load: function (url, done) {
        var gen = bgArt.gen;
        return D.loadImage(url, ITV.imgqueue.FOCUSED, ITV.imgqueue.BACKDROP_MAX_PX, ITV.imgqueue.BACKDROP_MAX_EDGE,
          function (ok, img) {
            bgImg = ok && gen === bgArt.gen && !bgArt.suspended ? img : null;
            bgImgUrl = bgImg ? url : '';
            done(ok);
            bgImg = null; bgImgUrl = '';
          });
      },
      onCommit: function (url) {
        var img = bgImgUrl === url ? bgImg : null;
        swapBg(url);
        var gen = bgSwapGen;
        bgAtm.commit(url, img, function () { return gen === bgSwapGen && bgArt.current === url; });
      }
    });

    // Gather only what is already on the TV (provider duration / episode list, local progress
    // and watched flags, quality and language parsed from the title) and let the formatter
    // decide what may be shown. No request is made for the ticket; when details or episodes
    // arrive through the normal load, renderInfo / renderButtons call this again.
    function renderTicket() {
      if (!item || !TKT) return;
      var L = app.lib, langs = (item._lang || []).map(function (l) {
        var x = t('lang.' + l); return x === 'lang.' + l ? l : x;
      });
      var o = { kind: item.kind, now: Date.now(), clock24: L.pref('clock24') !== false,
        i18n: ITV.i18n, quality: item._q ? ITV.titles.qualityLabel(item._q) : '', languages: langs };
      if (item.kind === 'movie') {
        o.durationSec = item.duration || 0;
        o.progress = L.progressOf(item.id);
      } else if (item.kind === 'series') {
        var all = allEpisodes();
        o.episodes = all.map(function (ep) {
          return { duration: ep.duration || 0, watched: L.isWatched(ep.id), progress: L.progressOf(ep.id) };
        });
        var tg = all.length ? L.seriesTarget(all) : null;
        if (tg && !tg.restart) {
          o.target = { label: t('detail.epShort', { s: tg.episode.season, e: tg.episode.episode }),
            resume: !!tg.resume, pos: tg.resume ? L.resumePosition(tg.episode.id) : 0,
            started: !!tg.resume || all.indexOf(tg.episode) > 0 };
        }
      }
      var built = TKT.build(o);
      D.clear(ticketEl);
      el.className = el.className.replace(/ ?has-ticket/g, '') + (built ? ' has-ticket' : '');
      ticketEl.className = 'detail-ticket' + (built ? '' : ' hidden');
      if (!built) return;
      ticketEl.setAttribute('aria-label', t('ticket.title'));
      ticketEl.appendChild(D.h('div', 'ticket-title', t('ticket.title')));
      built.rows.forEach(function (r) {
        var row = D.h('div', 'ticket-row ticket-' + r.key);
        if (r.label) row.appendChild(D.h('div', 'ticket-label', r.label));
        var val = D.h('div', r.big ? 'ticket-big' : r.key === 'remaining' ? 'ticket-mid' : 'ticket-value', r.value);
        if (r.key === 'finish' || (r.key === 'resume' && item.kind === 'movie')) val.setAttribute('dir', 'ltr');
        row.appendChild(val);
        if (r.sub) row.appendChild(D.h('div', 'ticket-sub', r.sub));
        ticketEl.appendChild(row);
      });
    }
    // The finish time is a wall clock: refresh it while the page is open so it never goes
    // stale under a viewer who sits deciding. One cheap re-render, no network, stopped on leave.
    var ticketTimer = null;
    function startTicketTimer() {
      stopTicketTimer();
      ticketTimer = setInterval(renderTicket, 30000);
    }
    function stopTicketTimer() {
      if (ticketTimer) { clearInterval(ticketTimer); ticketTimer = null; }
    }

    // The display state the cinematic gates read (js/core/cinedetail.js): the visual tier and
    // High contrast, fresh on every render so a Settings change applies on return.
    function cineState() {
      return { tier: app.visualCap ? app.visualCap().tier : 'compat',
        highContrast: /\btheme-contrast\b/.test((document.body && document.body.className) || '') };
    }
    // A person's line under their circle: their real character, else their real job, else the
    // plain Cast / Director label. Nothing here is invented for a provider-only name.
    function roleLabel(p) {
      if (p.character) return p.character;
      if (p.job === 'creator') return t('people.creator');
      return t(p.role === 'dir' ? 'people.dir' : 'people.cast');
    }
    // The cast row: photo circles (modern tier; initial circles otherwise, and whenever TMDB
    // sent no picture) with the name and role under each. Static and never focusable, so the
    // buttons / seasons / episodes key paths and the Cast & crew menu are exactly as before.
    // A film's row sits in the empty lower half of its page (css); a series' compact row stays
    // in the head where the plain credits lines were.
    function castRowEl() {
      if (!CD) return null;
      var row = CD.castRow(item, item.kind === 'series' ? CD.CAST_MAX_SERIES : CD.CAST_MAX);
      if (!row.length) return null;
      var photos = CD.photosFor(cineState());
      var wrap = D.h('div', 'detail-cast');
      wrap.setAttribute('role', 'group');
      wrap.setAttribute('aria-label', t('detail.people'));
      if (item.kind !== 'series') wrap.appendChild(D.h('div', 'detail-cast-title', t('detail.people')));
      var strip = D.h('div', 'detail-cast-strip');
      row.forEach(function (p) {
        var cell = D.h('div', 'cast-cell');
        if (photos && p.photo) {
          var art = D.art(p.photo, p.name, 'cast-photo', { priority: ITV.imgqueue.NEXT });
          if (art.firstChild) art.firstChild.textContent = p.initial; // one letter until / unless it loads
          cell.appendChild(art);
        } else {
          cell.appendChild(D.h('div', 'cast-photo cast-initial', p.initial));
        }
        cell.appendChild(D.dirAuto(D.h('div', 'cast-name', p.name)));
        cell.appendChild(D.dirAuto(D.h('div', 'cast-role', roleLabel(p))));
        strip.appendChild(cell);
      });
      wrap.appendChild(strip);
      return wrap;
    }

    function renderInfo() {
      D.release(info); D.clear(info); D.release(poster); D.clear(poster);
      var name = D.title(item);
      // The poster is fetched near its shown size, like the cards (300 px wide here), not
      // at the provider's raw size. A series page hides the poster (the backdrop is the
      // picture), so its artwork is not loaded at all.
      if (item.kind !== 'series') poster.appendChild(D.art(U.artUrl(item.logo, 'w500'), name, 'art-poster', { priority: ITV.imgqueue.FOCUSED }));
      var url = U.safeUrl(item.backdrop ? U.artUrl(item.backdrop, 'w1280') : U.artUrl(item.logo, item.kind === 'series' ? 'w1280' : 'w780'));
      bgArt.show(url);
      // The title's own TMDB logo instead of the text title (lane F5); the text title stands
      // until the logo loads and stays when there is none, no key, TMDB is off or High
      // contrast is on. The provider's title stays the name a screen reader hears.
      var logo = CD ? CD.logoFor(item, cineState()) : '';
      if (logo) info.appendChild(D.titleLogo(logo, name, 'detail-title-logo', { priority: ITV.imgqueue.FOCUSED }));
      else info.appendChild(D.dirAuto(D.h('div', 'detail-title', name), name));
      // The provider's title stays the headline; TMDB's Arabic title (same language=ar answer,
      // js/core/tmdb.js) sits under it, quieter, only in an Arabic UI and only when it differs.
      var nameAr = ITV.tmdb ? ITV.tmdb.secondaryTitle(item, ITV.i18n.current(), name) : '';
      if (nameAr) info.appendChild(D.dirAuto(D.h('div', 'detail-title-ar', nameAr), nameAr));
      // One clean row of fact badges (quality, rating, year, length, genre, codec, language,
      // category): only facts the item really carries, no badge for a missing one.
      var genre = ITV.tmdb ? ITV.tmdb.genreFor(item, ITV.i18n.current()) : item.genre;
      var langs = (item._lang || []).map(function (l) {
        var x = t('lang.' + l); return x === 'lang.' + l ? l : x;
      });
      var badgeList = CD ? CD.badges(item, { qualityLabel: ITV.titles.qualityLabel,
        minutes: function (n) { return t('common.minutes', { n: n }); }, genre: genre, langs: langs }) : [];
      if (badgeList.length) {
        var badgesEl = D.h('div', 'detail-badges');
        badgeList.forEach(function (b) {
          var el2 = D.h('span', 'detail-badge detail-badge-' + b.key);
          el2.appendChild(D.iso(b.text));
          badgesEl.appendChild(el2);
        });
        info.appendChild(badgesEl);
      }
      if (item.unavailable) info.appendChild(D.h('div', 'detail-warn', t('detail.unavailable')));
      var plot = ITV.tmdb ? ITV.tmdb.plotFor(item, ITV.i18n.current()) : item.plot;
      if (plot) info.appendChild(D.dirAuto(D.h('div', 'detail-plot', plot), plot));
      // The cast row replaces the plain cast / director lines; with nobody to show, those
      // lines are the fallback exactly as before.
      var castEl = castRowEl();
      el.className = el.className.replace(/ ?has-cast/g, '') + (castEl ? ' has-cast' : '');
      if (castEl) info.appendChild(castEl);
      else {
        if (item.cast) info.appendChild(D.dirAuto(D.h('div', 'detail-credits', item.cast), item.cast));
        if (item.director) info.appendChild(D.dirAuto(D.h('div', 'detail-credits', item.director), item.director));
      }
      var pct = item.kind === 'movie' ? app.lib.percent(item.id) : 0;
      if (pct > 0 && pct < 1) info.appendChild(D.progressBar(pct));
      info.appendChild(journeyEl); renderJourney();
      renderTicket();
    }

    function allEpisodes() { return app.catalog.episodesOf(item); }

    // Series Journey (lane F1, js/core/journey.js): the line under the meta and the season pills. Only
    // what the loaded episode lists hold; no request, no total the provider did not send.
    var journeyEl = D.h('div', 'detail-journey hidden');
    function journeyNow() {
      if (!JR || !item || item.kind !== 'series' || !seasons.length) return null;
      var all = allEpisodes();
      return JR.build(seasons, app.lib, all.length ? app.lib.seriesTarget(all) : null);
    }
    function renderJourney() {
      D.clear(journeyEl);
      var j = journeyNow();
      journeyEl.className = 'detail-journey' + (j ? '' : ' hidden');
      if (!j) return;
      var P = ITV.i18n.plural, parts = [P('journey.seasons', j.seasons.length)];
      parts.push(j.watched ? P('journey.watchedOf', j.total, { w: ITV.i18n.formatCount(j.watched) }) : P('journey.listed', j.total));
      if (j.currentIndex >= 0 && j.seasons.length > 1 && !j.restart) parts.push(t('journey.at', { s: j.seasons[j.currentIndex].season, m: j.seasons.length }));
      if (j.doneSeasons) parts.push(t('journey.doneSeasons', { n: j.doneSeasons }));
      var gaps = 0, known = false;
      j.seasons.forEach(function (r) { if (r.gaps) { known = true; gaps += r.gaps.length; } });
      if (known && gaps) parts.push(P('journey.gaps', gaps));
      journeyEl.appendChild(D.metaLine('journey-parts', parts));
    }
    function seasonItems() {
      var j = journeyNow();
      return seasons.map(function (se, i) {
        var r = j ? j.seasons[i] : null, base = se.name || t('detail.season', { n: se.season });
        var tail = ITV.i18n.plural('detail.episodesCount', se.episodes.length);
        if (r && r.state === 'part' && r.watched) tail = t('journey.pillPart', { w: r.watched, n: r.total });
        else if (r && r.state === 'done') tail += ' \u00B7 \u2713 ' + t('detail.watched');
        return { label: base + ' \u00B7 ' + tail, cls: r ? 'season-' + r.state : '', action: function () { sIdx = i; showEpisodes(); setZone('eps'); } };
      });
    }
    function refreshJourney() {
      if (!item || item.kind !== 'series' || !seasons.length) return;
      renderJourney();
      var keep = seasonBtns.i; seasonBtns.set(seasonItems(), true); seasonBtns.i = keep; seasonBtns.render();
    }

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

    function choosePerson() {
      var ppl = ITV.people.of(item);
      if (!ppl.length) return;
      // The same names in the same order as before, each with its real character or job when
      // TMDB sent one (lane F5); navigation and the person page are unchanged.
      UI.menu({ title: t('people.title'), items: ppl.map(function (p, i) {
          var sub = p.character || (p.job === 'creator' ? t('people.creator') : p.role === 'dir' ? t('people.dir') : '');
          return { label: p.name + (sub ? ' \u00B7 ' + sub : ''), value: i };
        }),
        onPick: function (it) { var p = ppl[it.value]; if (p) app.go('person', { name: p.name, id: p.id }); } });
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
          list.push({ label: lbl, primary: true, action: function () { app.play(ep, target.resume ? { askResume: true } : { restart: true }); } });
          // Fast action: while resuming one episode, jump to the listed episode after it (nothing is fetched).
          var nx = JR ? JR.nextAction(JR.build(seasons, L, target), target, L) : null;
          if (nx) list.push({ label: t('feat.nextEp', { e: t('detail.epShort', { s: nx.season, e: nx.episode }) }), action: function () { app.play(nx, { restart: true }); } });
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
      // Cast & crew (lane E1): only when the page has a name to open (TMDB credits or the provider's own text).
      if (ITV.people && ITV.people.of(item).length) list.push({ label: t('detail.people'), action: choosePerson });
      // Part of <collection> (lane E1b): only when the catalog holds this film and at least one other of its collection.
      var fr = franchise();
      if (fr) list.push({ label: t('detail.franchise', { c: fr.name || t('detail.franchiseNoName') }), action: function () { app.go('franchise', { item: item, parts: frState.item === item ? frState.parts : null }); } });
      buttons.set(list, keep);
      buttons.setFocused(zone === 'buttons');
      renderTicket(); // watched / progress changes move the remaining count with the buttons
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

    // The film's TMDB collection in this catalog (lane E1b). The collection's parts are asked once per
    // page (the viewer's key, one cached request, saved answers only in a private session); without them
    // the films enrichment already tied to the collection still count. The catalog is scanned once per
    // title, catalog and answer, never on the way in: the button is added when the result is known.
    var frState = { item: null, cid: 0, asked: false, parts: null, cat: null, sig: null, res: null, timer: null };
    function franchise() {
      var c = item.tmdbCollection;
      if (!ITV.franchise || item.kind !== 'movie' || item.unavailable || !c || !c.id) return null;
      if (frState.item !== item || frState.cid !== c.id) {
        clearTimeout(frState.timer);
        frState = { item: item, cid: c.id, asked: false, parts: null, cat: null, sig: null, res: null, timer: null };
      }
      var st = frState, it = item;
      var redraw = function () {
        clearTimeout(st.timer);
        st.timer = setTimeout(function () {
          st.timer = null;
          if (st !== frState || it !== item || /hidden/.test(el.className)) return;
          var had = ITV.franchise.worthShowing(st.res);
          st.res = app.franchiseOf(it, st.parts); st.cat = app.catalog; st.sig = app.gateSig();
          if (ITV.franchise.worthShowing(st.res) !== had) renderButtons(true);
        }, 0);
      };
      if (!st.asked) {
        st.asked = true;
        app.collectionParts(c, function (err, data) {
          if (st !== frState) return;
          st.parts = !err && data ? data.parts : null;
          redraw();
        });
      } else if (!st.timer && ITV.franchise.stale(st, app.catalog, app.gateSig())) redraw(); // another catalog, or Hide adult / hidden categories changed
      return ITV.franchise.worthShowing(st.res) ? st.res : null;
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
      seasonBtns.set(seasonItems());
      seasonBtns.i = sIdx; seasonBtns.render();
      renderJourney();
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
      showSynopsis(list[idx] || null);
      maybeArabicPlots();
    }
    // Arabic episode synopses: ask once the season choice settles (350 ms), so flipping through
    // seasons on an old TV sends nothing; the answer redraws the focused episode's synopsis only.
    var arTimer = null;
    function maybeArabicPlots() {
      clearTimeout(arTimer);
      if (!item || item.kind !== 'series' || ITV.i18n.current() !== 'ar' || !seasons[sIdx]) return;
      var it = item, se = seasons[sIdx], my = reqId;
      arTimer = setTimeout(function () {
        arTimer = null;
        if (it !== item || my !== reqId || seasons[sIdx] !== se) return;
        app.enrichEpisodes(it, se.season, se.episodes, function (changed) {
          if (changed && it === item && seasons[sIdx] === se) showSynopsis(eps.current());
        });
      }, 350);
    }
    // The focused episode's synopsis, in the middle column between seasons and episodes.
    // No provider synopsis: show the episode's own facts (number, duration, date) instead of
    // inventing one or leaving a broken gap.
    function showSynopsis(ep) {
      D.clear(synEl);
      if (!ep || !item || item.kind !== 'series') { synEl.className = 'detail-synopsis hidden'; return; }
      synEl.className = 'detail-synopsis';
      var ttl = ep.title || t('detail.episode', { n: ep.episode });
      synEl.appendChild(D.dirAuto(D.h('div', 'syn-title', t('detail.epShort', { s: ep.season, e: ep.episode }) + ' · ' + ttl), ttl));
      var meta = [];
      if (ep.duration) meta.push(t('common.minutes', { n: Math.round(ep.duration / 60) }));
      if (ep.added) { var d = new Date(ep.added * 1000); meta.push(d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2)); }
      var p = app.lib.progressOf(ep.id);
      if (p) meta.push(ITV.i18n.plural('common.minLeft', Math.max(1, Math.round((p.dur - p.pos) / 60))));
      if (app.lib.isWatched(ep.id)) meta.push('✓ ' + t('detail.watched'));
      if (meta.length) synEl.appendChild(D.metaLine('syn-meta', meta));
      var own = ITV.tmdb ? ITV.tmdb.plotFor(ep, ITV.i18n.current()) : ep.plot;
      var plot = own || t('detail.noPlot');
      synEl.appendChild(D.dirAuto(D.h('div', 'syn-plot' + (own ? '' : ' syn-none'), plot), plot));
    }

    // Continue Watching on an episode that was not yet loaded: start it once the list is in.
    function autoplay(params) {
      if (!params.autoplay) return;
      params.autoplay = false;
      var ep = app.catalog.get(params.episodeId);
      if (ep && ep.url) app.play(ep, { askResume: !!params.askResume });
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
      if (tg.episode.url) app.play(tg.episode, tg.resume ? { askResume: true } : { restart: true });
      else app.toast(t('detail.unavailable'));
    }

    // TMDB (optional, Settings > Library & metadata) runs after the provider's own details and fills
    // what is still empty; the one exception is an Arabic synopsis, which is shown instead of the
    // provider's English one in an Arabic UI (the provider text itself is never overwritten).
    function enrich() {
      var my = reqId, it = item;
      app.enrich(it, function (changed) {
        if (my !== reqId || it !== item) return;
        if (changed) { renderInfo(); renderButtons(true); } // TMDB credits can add the Cast & crew button
        maybeArabicPlots(); // the TMDB id may have just arrived with the series lookup
      });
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
      // A new visit recomputes the "Part of ..." answer (the gate may have changed since); TMDB's parts are kept.
      frState.res = null; frState.cat = null; frState.sig = null;
      el.className = el.className.replace(/ ?is-\w+/g, '') + ' is-' + item.kind;
      seasonEl.style.display = epEl.style.display = item.kind === 'series' ? '' : 'none';
      synEl.className = 'detail-synopsis hidden';
      seasons = []; sIdx = 0; seasonBtns.set([]); epEl.className = 'detail-episodes';
      D.clear(seasonEl); eps.setItems([]);
      bgAtm.sync(''); // a new title never wears the previous title's tint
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
        startTicketTimer();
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
      leave: function (next) { reqId++; leftTo = next; bgArt.stop(); bgAtm.stop(); clearTimeout(bgClearTimer); stopTicketTimer(); },
      helpVariant: function () { return zone === 'eps' ? 'eps' : 'fav'; },
      // Ambient idle (js/core/ambient.js): this title, its backdrop, and the
      // episode to watch next when the loaded list really has one.
      ambientInfo: function () {
        if (!item) return null;
        var sub = '';
        if (item.kind === 'series') {
          var all = allEpisodes();
          var tg = all.length ? app.lib.seriesTarget(all) : null;
          if (tg && !tg.restart) sub = t('detail.upNextTag') + ' ' +
            t('detail.epShort', { s: tg.episode.season, e: tg.episode.episode }) +
            (tg.episode.title ? ' · ' + tg.episode.title : '');
        }
        return { art: bgArt.current || ITV.homeart.artFor(item), title: D.title(item), sub: sub };
      },
      focus: function () { setZone(zone); },
      key: function (k) {
        if (k === CIN.KEY) { toggleCinema(); return true; }
        if (k === 'YELLOW' && zone !== 'eps') { app.toggleFavorite(item); renderButtons(true); return true; }
        if (k === 'BLUE') { app.toggleWatchlist(item); renderButtons(true); return true; }
        var isSeries = item.kind === 'series' && seasons.length;
        if (zone === 'buttons') {
          if (k === 'DOWN' && isSeries) { setZone('seasons'); return true; }
          return buttons.key(k) || k === 'LEFT' || k === 'RIGHT';
        }
        if (zone === 'seasons') {
          // Seasons are a vertical column: Up/Down move between seasons (Up past the first
          // returns to the actions), the horizontal key toward the episodes crosses over.
          if (k === 'UP' || k === 'DOWN') {
            var ni = seasonBtns.i + (k === 'DOWN' ? 1 : -1);
            if (ni < 0) { setZone('buttons'); return true; }
            if (ni < seasons.length) { seasonBtns.i = ni; seasonBtns.render(); sIdx = ni; showEpisodes(); }
            return true;
          }
          if (UI.hdir(k) > 0) { if (eps.items.length) setZone('eps'); return true; }
          if (k === 'OK') { if (eps.items.length) setZone('eps'); return true; }
          return k === 'LEFT' || k === 'RIGHT';
        }
        if (UI.hdir(k) < 0) { setZone('seasons'); return true; }
        if (k === 'UP' && eps.i === 0) { setZone('buttons'); return true; }
        return eps.key(k) || k === 'LEFT' || k === 'RIGHT';
      },
      click: function (tg) {
        var n = tg; while (n && n !== el) {
          if (n === cinemaBadge) { toggleCinema(); return true; }
          if (n === btnEl) { setZone('buttons'); return buttons.click(tg); }
          if (n === seasonEl) { setZone('seasons'); return seasonBtns.click(tg); }
          if (n === epEl) { setZone('eps'); return eps.click(tg); }
          if (n === synEl) return true;
          n = n.parentNode;
        }
      }
    };
  };
})(this);
