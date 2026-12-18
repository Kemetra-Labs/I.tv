/* Home, Movies, Series, My List, Sports/Kids collections and Search. */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, U = ITV.util, t = ITV.i18n.t;
  ITV.screens = ITV.screens || {};

  // Shared hero area: shows details of the focused item above the rows. On Home the same
  // picture is also the whole screen's background (css: .scr-home.ambient-on stretches this
  // hero over the full frame, dimmed under the rows; js/core/homeart.js decides the timing).
  // Text updates at once; the picture only after focus settles and the new one has loaded,
  // then the two backdrop layers crossfade (opacity only), so a held arrow key never decodes
  // a backdrop per step and the screen never dips to black between titles on TV hardware.
  // The hidden layer is emptied once the fade is done, so only one full-screen picture is
  // kept rasterised at rest.
  function Hero(el, app) {
    var self = this;
    this.el = el; this.app = app;
    // Without artwork the backdrop is the Zezo T.V brand image (css: .hero-bg.brand-bg; none in High contrast).
    this.front = D.h('div', 'hero-bg brand-bg hero-bg-on');
    this.back = D.h('div', 'hero-bg');
    this.back.style.opacity = '0';
    el.appendChild(this.front);
    el.appendChild(this.back);
    el.appendChild(D.h('div', 'hero-shade'));
    this.box = null;
    this.clearTimer = null;
    this.art = new ITV.homeart.Scheduler({
      // Through the image queue at the focused tier (it is the focused title's picture),
      // with the backdrop size cap; the scheduler cancels it when focus moves on.
      load: function (url, done) {
        var gen = self.art.gen; // the scheduler bumps it just before each load
        return D.loadImage(url, ITV.imgqueue.FOCUSED, ITV.imgqueue.BACKDROP_MAX_PX, ITV.imgqueue.BACKDROP_MAX_EDGE,
          function (ok, img) {
            // Adaptive atmosphere: hand the decoded picture to its commit only, and only when the
            // load still matters (homeart's own generation / suspend check: a superseded or
            // suspended load holds no image) and the gate is open.
            var art = self.art, cur = gen === art.gen && !art.suspended;
            self._atmImg = ok && cur && self.atmState && ITV.atmosphere.enabled(self.atmState()) ? img : null;
            self._atmUrl = self._atmImg ? url : '';
            done(ok);
            self._atmImg = null; self._atmUrl = ''; // the commit (if any) has taken it by now
          });
      },
      onCommit: function (url) { self.swapBg(url); }
    });
    // Focus details (js/core/focusmeta.js): TMDB is asked about the title the focus rests on
    // (the viewer's own key; saved answers only in a private session), and the screen redraws
    // the hero when the answer changed it (this.onLanded, set by the screen).
    this.meta = new ITV.focusmeta.Controller({
      enrich: function (it, done) { if (app.enrich) app.enrich(it, done); },
      seriesOf: function (id) { return app.catalog ? app.catalog.get(id) : null; },
      onLanded: function (it) { if (self.onLanded) self.onLanded(it); }
    });
    this.atmState = null; // set by the Home screen only (js/core/atmosphere.js gates)
    this._atm = null;     // {url, d}: the decision applied, and the picture it is for
    this._atmTimer = null; // the deferred canvas read of the picture just committed
  }
  // Adaptive atmosphere (js/core/atmosphere.js, lane F2). The decoded picture the hero just
  // committed is drawn once into a 16x9 canvas and read back, after the crossfade (never in the
  // task that starts it); cross-origin provider art is tainted (no CORS on the load, by design),
  // the read throws a SecurityError, and the origin is remembered so it is never drawn again.
  // Modern tier only: the gate is checked before any canvas exists.
  var atmCanvas = null, atmTainted = {};
  function atmRead(img, url) {
    var A = ITV.atmosphere, origin = A.originOf(url);
    if (!img || atmTainted[origin]) return null;
    try {
      if (!atmCanvas) { atmCanvas = document.createElement('canvas'); atmCanvas.width = A.SAMPLE_W; atmCanvas.height = A.SAMPLE_H; }
      var ctx = atmCanvas.getContext && atmCanvas.getContext('2d');
      if (!ctx) return null;
      ctx.clearRect(0, 0, A.SAMPLE_W, A.SAMPLE_H);
      ctx.drawImage(img, 0, 0, A.SAMPLE_W, A.SAMPLE_H);
      return A.sample(ctx.getImageData(0, 0, A.SAMPLE_W, A.SAMPLE_H).data, A.SAMPLE_W, A.SAMPLE_H);
    } catch (e) {
      // Drop the canvas (a cross-origin draw taints it for good; the next readable picture gets
      // a clean one). Only a real taint (SecurityError) on a real origin is remembered: any
      // other failure (a broken decode, memory) may pass, and data: / relative art has no origin.
      atmCanvas = null;
      if (e && e.name === 'SecurityError' && origin) atmTainted[origin] = 1;
      return null;
    }
  }
  // Writes only what changes (the live background engine re-syncs often).
  Hero.prototype._atmApply = function (d) {
    var bg = d ? d.tint : '';
    if (this.el.style.backgroundColor !== bg) this.el.style.backgroundColor = bg;
    var was = this.el.className, c = was.replace(/ ?\batm-bright\b/g, '');
    if (d && d.bright) c += ' atm-bright';
    if (c !== was) this.el.className = c;
  };
  // Apply d (or nothing) for url and remember it. Nothing applied and nothing to apply: touch
  // nothing (the compatibility tier's path).
  Hero.prototype._atmSet = function (d, url) {
    if (d || this._atm || this.el.style.backgroundColor) this._atmApply(d);
    this._atm = d ? { url: url, d: d } : null;
    return d;
  };
  // A picture was committed (gen: the swap that shows it). What goes on screen at once is the
  // tint already there (the picture fading out has it) or, when there is none, the new
  // picture's fallback tint (no canvas); the canvas read runs once the crossfade is done, and
  // only if this swap is still the last one and its picture still shown.
  Hero.prototype.atmosphere = function (url, gen) {
    var self = this, A = ITV.atmosphere;
    var img = this._atmUrl === url ? this._atmImg : null;
    this._atmImg = null; this._atmUrl = '';
    clearTimeout(this._atmTimer); this._atmTimer = null;
    var st = this.atmState ? this.atmState() : null;
    if (!st || !url || !A.enabled(st)) return this._atmSet(null, '');
    var unread = !img || atmTainted[A.originOf(url)];
    if (unread || !this._atm) this._atmSet(A.decide(st, null, url), url);
    if (unread) return this._atm.d;
    this._atmTimer = setTimeout(function () {
      self._atmTimer = null;
      if (gen !== self.swapGen || self.art.current !== url) return;
      var s2 = self.atmState();
      if (!A.enabled(s2)) return; // a guard closed meanwhile: syncAtmosphere owns the screen
      self._atmSet(A.decide(s2, atmRead(img, url), url), url);
    }, ITV.homeart.FADE_MS + 80);
    return this._atm.d;
  };
  // A guard changed (live background, theme, cinema, tier, setting): clear (keeping the
  // decision) or re-apply, no canvas read. Re-opened on a picture with no decision of its own
  // yet (committed while the gate was closed, or while its read was pending): its fallback tint.
  Hero.prototype.syncAtmosphere = function () {
    var st = this.atmState ? this.atmState() : null, cur = this.art.current;
    if (!st || !cur || !ITV.atmosphere.enabled(st)) {
      if (this._atm || this.el.style.backgroundColor) this._atmApply(null);
      return;
    }
    if (!this._atm || this._atm.url !== cur) this._atmSet(ITV.atmosphere.decide(st, null, cur), cur);
    else this._atmApply(this._atm.d);
  };
  // Crossfade to a loaded picture ('' = brand backdrop): the hidden layer takes it and fades
  // in over the old one, which fades out and is then emptied.
  Hero.prototype.swapBg = function (url) {
    var self = this, old = this.front, next = this.back;
    clearTimeout(this.clearTimer);
    next.style.backgroundImage = url ? 'url("' + url.replace(/["\\\n\r]/g, '') + '")' : '';
    next.className = 'hero-bg hero-bg-on' + (url ? '' : ' brand-bg');
    old.className = old.className.replace(/ ?\bhero-bg-on\b/g, '');
    this.front = next; this.back = old;
    var gen = (this.swapGen = (this.swapGen || 0) + 1);
    if (this.atmState) this.atmosphere(url, gen);
    // Next frame, so the fade runs from the hidden layer's rendered opacity 0.
    setTimeout(function () { if (gen === self.swapGen) { next.style.opacity = ''; old.style.opacity = '0'; } }, 30);
    this.clearTimer = setTimeout(function () {
      if (self.back !== old) return; // a newer swap already reused it
      old.style.backgroundImage = '';
      old.className = 'hero-bg';
    }, ITV.homeart.FADE_MS + 80);
  };
  Hero.prototype.setBg = function (url) { this.art.show(url); };
  // The live channel background is the picture (Home only): load and decode no artwork
  // behind the video. Resuming brings back the focused title's picture.
  Hero.prototype.setSuspended = function (on) {
    if (on) this.art.suspend(); else this.art.resume();
    if (this.atmState) this.syncAtmosphere();
  };
  // Leaving the screen: nothing pending may load or fade while it is not shown. What is
  // shown stays, so coming back to the same title needs no reload.
  Hero.prototype.leave = function () {
    this.meta.stop();
    this.art.stop(); clearTimeout(this.clearTimer); this._atmImg = null; this._atmUrl = '';
    // A canvas read still waiting is dropped with its image; the picture keeps its own tint.
    if (this._atmTimer) { clearTimeout(this._atmTimer); this._atmTimer = null; this.syncAtmosphere(); }
    this.back.style.backgroundImage = ''; this.back.className = 'hero-bg'; this.back.style.opacity = '0';
  };
  Hero.prototype.show = function (item, note) {
    var app = this.app;
    if (this.box) { D.release(this.box); this.el.removeChild(this.box); this.box = null; }
    if (this.logo) { D.release(this.logo); this.el.removeChild(this.logo); this.logo = null; }
    this.currentItem = item || null; // what Ambient (js/core/ambient.js) would show
    if (this.focusMeta) this.meta.focus(item); // Home only (opts.focusMeta)
    if (!item) { this.setBg(''); return; }
    // An episode reads its series' story, backdrop and people where it has none of its own
    // (a copy: the catalog's episode is not changed).
    item = ITV.focusmeta.view(item, item.kind === 'episode' && item.seriesId && app.catalog ? app.catalog.get(item.seriesId) : null);
    this.setBg(ITV.homeart.artFor(item));
    var box = this.box = D.h('div', 'hero-text');
    // The kind is a label; the provider's category keeps its own case.
    var kind = D.h('div', 'hero-kind');
    kind.appendChild(D.h('span', 'hero-kind-k', note || t('kind.' + item.kind)));
    if (!note && item.group) kind.appendChild(D.h('span', 'hero-kind-g', '  ·  ' + item.group));
    D.dirAuto(kind, kind.textContent);
    box.appendChild(kind);
    var name = D.title(item);
    // The title's own TMDB logo instead of the text title (lane F5), when enrichment really
    // brought one and High contrast is off; the text title stands until it loads, and stays
    // when there is no logo, no key or TMDB is off. Channels keep their name (their logo is
    // the channel tile on the art side, below).
    var heroLogo = item.kind !== 'live' && ITV.cinedetail ? ITV.cinedetail.logoFor(item, {
      highContrast: /\btheme-contrast\b/.test((document.body && document.body.className) || '')
    }) : '';
    if (heroLogo) box.appendChild(D.titleLogo(heroLogo, name, 'hero-title-logo', { priority: ITV.imgqueue.NEXT }));
    else box.appendChild(D.dirAuto(D.h('div', 'hero-title', name), name));
    // TMDB's Arabic title under the provider's, once a detail visit enriched this title (the hero
    // itself never asks TMDB: no extra requests); Arabic UI only, only when it differs.
    var nameAr = ITV.tmdb ? ITV.tmdb.secondaryTitle(item, ITV.i18n.current(), name) : '';
    if (nameAr) box.appendChild(D.dirAuto(D.h('div', 'hero-title-ar', nameAr), nameAr));
    // year · genre · rating · quality (round 6: one meta line for every hero; Arabic genre in Arabic).
    var meta = item.kind === 'live' ? [] : ITV.featured.metaParts(item, ITV.titles.qualityLabel, ITV.i18n.current());
    if (item.kind === 'episode') meta.push(app.subtitleFor(item));
    if (item.kind === 'live') {
      // Labels in the UI's direction; each programme title and the time range are isolated runs, so an
      // Arabic line keeps "(14:30–16:00)" whole and on the right side of a Latin title.
      var nn = app.guide.nowNext(item), line = D.h('div', 'hero-meta');
      if (nn.now) {
        line.appendChild(document.createTextNode(t('live.now') + ': '));
        line.appendChild(D.iso(nn.now.title));
        line.appendChild(document.createTextNode(' '));
        line.appendChild(D.iso('(' + U.timeRange(nn.now.start, nn.now.stop) + ')', 'ltr'));
      }
      if (nn.next) {
        if (nn.now) line.appendChild(document.createTextNode('  \u00B7  '));
        line.appendChild(document.createTextNode(t('live.next') + ': '));
        line.appendChild(D.iso(nn.next.title));
      }
      if (item.unavailable) line.appendChild(document.createTextNode((line.firstChild ? '  \u00B7  ' : '') + t('detail.unavailable')));
      if (line.firstChild) box.appendChild(line);
    } else {
      if (item.unavailable) meta.push(t('detail.unavailable'));
      if (meta.length) box.appendChild(D.metaLine('hero-meta', meta));
    }
    var heroPlot = ITV.tmdb ? ITV.tmdb.plotFor(item, ITV.i18n.current()) : item.plot;
    if (heroPlot) box.appendChild(D.dirAuto(D.h('div', 'hero-plot', heroPlot), heroPlot));
    // Director and top cast, one line each, labels in the UI's language and names as written.
    var cr = ITV.focusmeta.credits(item);
    [['hero.director', cr.director], ['hero.cast', cr.cast]].forEach(function (c) {
      if (!c[1]) return;
      var line = D.h('div', 'hero-credits');
      line.appendChild(D.h('span', 'hero-credits-k', t(c[0]) + ' '));
      line.appendChild(D.iso(c[1]));
      box.appendChild(line);
    });
    this.el.appendChild(box);
    // Channels have no backdrop: their logo fills the art side of the hero instead.
    if (item.kind === 'live') {
      this.logo = D.h('div', 'hero-logo');
      // A programme card (Sports Center, Sports on now) shows its channel's logo / initials.
      this.logo.appendChild(D.art(item.logo, (item._ch || item).title, 'art-logo', { priority: ITV.imgqueue.FOCUSED }));
      this.el.appendChild(this.logo);
    }
    return box;
  };

  /*
   * Round 6: the featured spotlight (Home, reached with Up from the first row). Same text as a card's hero
   * plus the actions and a position marker; changing title crossfades (opacity only, cheap on TVs).
   */
  Hero.prototype.feature = function (entry, idx, n, fade) {
    var old = this.box;
    this.box = null;
    var box = this.show(entry.item, entry.note);
    if (!box) return null;
    box.className += ' hero-feat';
    // One-decision hero: the written reason is part of the card, above the actions.
    if (entry.decision) {
      box.className += ' hero-decision';
      if (entry.decision.reason) box.appendChild(D.dirAuto(D.h('div', 'hero-reason', entry.decision.reason), entry.decision.reason));
    }
    var actions = D.h('div', 'hero-actions');
    box.appendChild(actions);
    if (n > 1) {
      var dots = D.h('div', 'hero-dots');
      for (var i = 0; i < n; i++) dots.appendChild(D.h('span', 'hero-dot' + (i === idx ? ' on' : '')));
      box.appendChild(dots);
    }
    if (old && old !== box) {
      if (fade) {
        box.className += ' fading';
        old.className += ' fading';
        // Next frame: the new text fades in while the old one fades out, then the old one goes.
        setTimeout(function () { box.className = box.className.replace(/ fading/g, ''); }, 30);
        setTimeout(function () { D.release(old); if (old.parentNode) old.parentNode.removeChild(old); }, 420);
      } else if (old.parentNode) { D.release(old); old.parentNode.removeChild(old); }
    }
    return actions;
  };

  // Poster halo guards (js/core/posterhalo.js), read fresh on every focus render so a
  // Settings change (theme, cinema, Reduce motion, visual mode) applies on return with
  // no rebuild: modern tier only, never High contrast / cinema / Reduce motion, and
  // never over the live Home background (the screen element carries .live-bg then).
  function haloState(app, el) {
    return function () {
      var body = (document.body && document.body.className) || '';
      return {
        tier: app.visualCap ? app.visualCap().tier : 'compat',
        highContrast: /\btheme-contrast\b/.test(body),
        cinema: !!(app.lib && app.lib.pref('cinemaMode')),
        reducedMotion: /\breduce-motion\b/.test(body),
        liveBg: !!(el && /\blive-bg\b/.test(el.className || ''))
      };
    };
  }

  // The adaptive atmosphere's guards: the halo's, plus the surface's artwork itself.
  // Home reads its ambient-on class; the detail and Movies/Series surfaces pass
  // their own artwork-background preference check as surfaceOn.
  function atmStateFor(app, el, surfaceOn) {
    var guards = haloState(app, el);
    return function () {
      var g = guards();
      g.ambient = surfaceOn ? !!surfaceOn() : /\bambient-on\b/.test(el.className);
      return g;
    };
  }
  // The same tint for a surface that is not the Home hero (detail page, Movies /
  // Series browse): the decision (js/core/atmosphere.js) lands as the surface's
  // background colour under its dimmed artwork, with .atm-bright dimming a bright
  // picture further (css). commit(url, img, stillShown) mirrors Hero.atmosphere:
  // fallback tint at once, one deferred canvas read of the already-decoded picture
  // after the crossfade, dropped if the surface moved on. sync() re-applies or
  // clears when a guard changes; stop() drops a pending read on leave.
  function surfaceAtmosphere(el, stateFn) {
    var A = ITV.atmosphere, cur = null, timer = null;
    function apply(d) {
      var bg = d ? d.tint : '';
      if (el.style.backgroundColor !== bg) el.style.backgroundColor = bg;
      var was = el.className, c = was.replace(/ ?\batm-bright\b/g, '');
      if (d && d.bright) c += ' atm-bright';
      if (c !== was) el.className = c;
    }
    function set(d, url) {
      if (d || cur || el.style.backgroundColor) apply(d);
      cur = d ? { url: url, d: d } : null;
      return d;
    }
    return {
      commit: function (url, img, stillShown) {
        clearTimeout(timer); timer = null;
        var st = stateFn();
        if (!st || !url || !A.enabled(st)) return set(null, '');
        var unread = !img || atmTainted[A.originOf(url)];
        if (unread || !cur) set(A.decide(st, null, url), url);
        if (unread) return cur.d;
        timer = setTimeout(function () {
          timer = null;
          if (stillShown && !stillShown()) return;
          var s2 = stateFn();
          if (!A.enabled(s2)) return; // a guard closed meanwhile: sync() owns the surface
          set(A.decide(s2, atmRead(img, url), url), url);
        }, ITV.homeart.FADE_MS + 80);
        return cur.d;
      },
      sync: function (url) {
        var st = stateFn();
        if (!st || !url || !A.enabled(st)) { if (cur || el.style.backgroundColor) apply(null); return; }
        if (!cur || cur.url !== url) set(A.decide(st, null, url), url);
        else apply(cur.d);
      },
      stop: function () { clearTimeout(timer); timer = null; }
    };
  }
  // The real Hero and guards, for the stub-DOM test (test/atmosphere-hero.test.js).
  ITV.homeHero = { Hero: Hero, atmStateFor: atmStateFor };
  ITV.surfaceAtmosphere = surfaceAtmosphere;
  ITV.atmStateFor = atmStateFor;

  // Standard key actions on a focused card.
  function cardKey(app, k, item) {
    item = item && item._ch || item; // an "On TV" programme card acts on its channel
    if (item && item.kind === 'genre') return false; // a genre chip is not a title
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
    var hintsEl = D.hintsFor(opts.help || 'home', 'rows');
    var redHint = hintsEl.lastChild;
    el.appendChild(hintsEl);
    // ...and on a collection row it opens that collection's options.
    function syncHints(row) {
      redHint.style.display = row && (row.id === 'continue' || row.coll) ? '' : 'none';
      if (redHint.lastChild) redHint.lastChild.nodeValue = row && row.coll ? t('hint.options') : t('hint.remove');
    }
    var hero = new Hero(heroEl, app);
    hero.focusMeta = !!opts.focusMeta;
    // TMDB answered for the focused title: redraw it in place (the spotlight keeps its chosen button).
    hero.onLanded = function (item) {
      if (zone === 'hero') { if (feat[fIdx] && feat[fIdx].item === item) showFeature(false); }
      else if (rows.current() === item) { showHero(); rows.syncHalo(); } // the expanded card gains the landed story / backdrop too
    };
    // Home artwork background (opts.ambient, Home only): the hero picture stretched over
    // the whole screen behind the rows, dimmed (css .ambient-on). The class follows the
    // preference on every build, so turning it off in Settings restores the plain hero
    // on return; the picture itself is the hero's either way, loaded once.
    function syncAmbient() {
      var on = !!opts.ambient && ITV.homeart.enabled(app.lib && app.lib.pref('homeAmbientBg'), false);
      el.className = el.className.replace(/ ?\bambient-on\b/g, '') + (on ? ' ambient-on' : '');
      if (hero.atmState) hero.syncAtmosphere();
    }
    // Adaptive atmosphere (Home only): the halo's guards plus the artwork background itself.
    if (opts.ambient) hero.atmState = atmStateFor(app, el);
    // Round 6 spotlight (opts.featured, Home only): zone 'hero' while it has the focus.
    var zone = 'rows', feat = [], fIdx = 0, heroBtns = null, featFresh = false;
    var hintsHero = D.hintsFor(opts.help || 'home', 'hero');
    hintsHero.className += ' hidden';
    el.appendChild(hintsHero);
    // No idle rotation: while the spotlight has the focus its title and its chosen button stay
    // put (a surface must not move under the viewer's hand). The next title is one forward
    // press past the last action, by hand only.
    var heroBtnReset = false;
    function featureActions(entry) {
      var it = entry.item, L = app.lib, list = [], exact = entry.why === 'continue';
      var big = entry.decision ? 'btn-big' : null;
      var target = it.kind === 'movie' ? (exact ? it : app.versionFor(it)) : it;
      if (it.kind === 'live') {
        list.push({ label: t('decision.watchChannel'), primary: true, cls: big,
          action: function () { app.play(it, { context: app.visibleLive() }); } });
      } else if (it.kind === 'movie') {
        var pos = L.resumePosition(target.id);
        list.push({ label: pos ? t('common.resume') + ' ' + U.formatDuration(pos) : t('common.play'), primary: true, cls: big,
          action: function () { app.play(target, pos ? { askResume: true } : { restart: true }); } });
      } else if (it.kind === 'episode') {
        var ep = epLabel(it), epos = L.resumePosition(it.id);
        list.push({ label: (epos ? t('common.resume') : t('common.play')) + (ep ? ' ' + ep : ''), primary: true, cls: big, action: function () { app.openItem(it, { direct: true, askResume: true }); } });
      } else {
        var eps = app.catalog.episodesOf(it), tg = eps.length ? L.seriesTarget(eps) : null;
        var lbl = t('common.play');
        if (tg) {
          var e = epLabel(tg.episode);
          lbl = tg.resume ? t('common.resume') + ' ' + e : !tg.restart && eps.indexOf(tg.episode) > 0 ? t('feat.nextEp', { e: e }) : t('common.play') + ' ' + e;
        }
        list.push({ label: lbl, primary: true, cls: big, action: function () {
          if (tg && tg.episode.url) app.play(tg.episode, tg.resume ? { askResume: true } : { restart: true });
          else app.go('detail', { item: it, playNext: true });
        } });
      }
      // The two alternatives, named: choosing one makes it the decision (the old one
      // takes its place among the alternatives). Nothing moves by itself.
      if (entry.decision) feat.forEach(function (other, oi) {
        if (other === entry) return;
        list.push({ label: t('decision.orThis') + ' ' + (other.altTitle || D.title(other.item)), cls: 'btn-alt',
          action: function () { heroBtnReset = true; fIdx = oi; showFeature(true); } });
      });
      list.push({ label: t('feat.info'), action: function () {
        if (it.kind === 'live' && entry.decision && entry.decision.prog && ITV.programmeCard) {
          ITV.programmeCard(app, it, entry.decision.prog, { context: app.visibleLive(), onChange: function () { app.refreshScreens(); } });
        } else if (it.kind === 'episode' && it.seriesId && app.catalog.get(it.seriesId)) app.go('detail', { item: app.catalog.get(it.seriesId), episodeId: it.id });
        else app.openItem(it, exact ? { exact: true } : null);
      } });
      return list;
    }
    function showFeature(fade) {
      var entry = feat[fIdx];
      if (!entry) return;
      // Round 11: with Reduce motion the next title replaces the last one at once (no crossfade).
      var actionsEl = hero.feature(entry, fIdx, entry.decision ? 1 : feat.length, fade && !(app.reducedMotion && app.reducedMotion()));
      var keep = heroBtnReset ? 0 : heroBtns ? heroBtns.i : 0;
      heroBtnReset = false;
      heroBtns = new UI.Buttons(actionsEl);
      heroBtns.set(featureActions(entry));
      heroBtns.i = Math.min(keep, heroBtns.list.length - 1); // never reset the chosen button under the focus
      heroBtns.setFocused(zone === 'hero');
    }
    function setZone(z) {
      zone = feat.length ? z : 'rows';
      el.className = el.className.replace(/ ?\bhero-on\b/g, '') + (zone === 'hero' ? ' hero-on' : '');
      hintsEl.className = 'hints' + (zone === 'hero' ? ' hidden' : '');
      hintsHero.className = 'hints' + (zone === 'hero' ? '' : ' hidden');
      rows.setFocused(zone === 'rows' && s.focusedIn);
      if (zone === 'hero') { showFeature(false); }
      else { hero.show(rows.current(), rows.rows[rows.r] && rows.rows[rows.r].heroNote ? rows.rows[rows.r].heroNote(rows.current()) : null); syncHints(rows.rows[rows.r]); }
    }
    // Remote rhythm (js/core/rhythm.js): on the fast belt the hero stops
    // chasing passers-by -- no text rebuild, no backdrop settling per step.
    // It is shown once, for the title stopped on, when the belt settles.
    var heroDeferred = false;
    function showHero() {
      heroDeferred = false;
      var row = rows.rows[rows.r];
      hero.show(rows.current(), row && row.heroNote ? row.heroNote(rows.current()) : null);
    }
    var rows = new UI.Rows(rowsEl, {
      lib: app.lib, haloState: haloState(app, el),
      onFocus: function (item, row, meta) {
        syncHints(row);
        if (meta && meta.belt) { heroDeferred = true; return; }
        showHero();
      },
      onSettle: function () { if (heroDeferred && zone === 'rows') showHero(); },
      // Rows kept by id (row.exact) hold the very version the viewer picked: no other version stands in.
      onSelect: function (item, row) { app.openItem(item, row && row.exact ? { exact: true } : null); }
    });
    var s = {
      el: el, guideAware: true, focusedIn: true,
      enter: function (params, isBack) {
        s.focusedIn = true;
        if (!isBack) featFresh = true; // a new visit proposes the decision, not last time's alternative
        this.build(isBack);
        // A new visit starts on the rows; Back returns to where the viewer was.
        setZone(isBack ? zone : 'rows');
      },
      leave: function () { hero.leave(); rows.haloOff(); },
      // The spotlight's titles (read by the browser checks; ids only).
      featuredIds: function () { return feat.map(function (f) { return f.item.id; }); },
      // The shown decision's signal, or null on the plain spotlight (browser checks).
      decisionSignal: function () { return feat[fIdx] && feat[fIdx].decision ? feat[fIdx].decision.signal : null; },
      zone: function () { return zone; },
      helpVariant: function () { return zone === 'hero' ? 'hero' : 'rows'; },
      build: function (keep) {
        syncAmbient();
        var list = buildRows(app, s.params || {});
        if (opts.featured) {
          var was = feat[fIdx] && feat[fIdx].item;
          feat = opts.featured(app, list);
          fIdx = 0;
          // While the hero has the focus a rebuild keeps the shown title (no rotation
          // under the hand); a fresh visit starts on the decision itself.
          if (!(featFresh && feat.length && feat[0].decision)) for (var fi = 0; fi < feat.length; fi++) if (feat[fi].item === was) fIdx = fi;
          featFresh = false;
          if (!feat.length && zone === 'hero') zone = 'rows';
        }
        rows.setRows(list, keep);
        var empty = rows.isEmpty(), waiting = empty && (app.booting || app.loading) && !app.catalog.count();
        skeletonEl.className = 'skeleton' + (waiting ? '' : ' hidden');
        if (waiting) empty = false;
        emptyEl.className = 'empty-state' + (empty ? '' : ' hidden');
        emptyEl.textContent = empty ? (opts.empty ? opts.empty(app) : t('empty.noSource')) : '';
        if (zone === 'hero') setZone('hero');
        else {
          hero.show(rows.current(), rows.rows[rows.r] && rows.rows[rows.r].heroNote ? rows.rows[rows.r].heroNote(rows.current()) : null);
          syncHints(rows.rows[rows.r]);
        }
      },
      dataChanged: function () { if (!el.className.match(/hidden/)) this.build(true); },
      key: function (k) {
        if (zone === 'hero') {
          var cur = feat[fIdx] && feat[fIdx].item;
          if (k === 'DOWN') { if (!rows.isEmpty()) setZone('rows'); return true; }
          if (k === 'UP') return true;
          if ((k === 'YELLOW' || k === 'BLUE') && cur) { cardKey(app, k, cur); showFeature(false); return true; }
          if (heroBtns && heroBtns.key(k)) return true;
          // Decision hero: the alternatives are named buttons; past the last one the
          // card stays put. Plain spotlight: past the last action, the next title by hand.
          if (feat[fIdx] && feat[fIdx].decision) return UI.hdir(k) > 0;
          if (UI.hdir(k) > 0 && feat.length > 1) { fIdx = (fIdx + 1) % feat.length; showFeature(true); return true; }
          return UI.hdir(k) > 0;
        }
        if (rows.isEmpty()) { if (k === 'OK' && opts.emptyAction) { opts.emptyAction(app); return true; } return false; }
        if (k === 'UP' && rows.r === 0 && feat.length) { setZone('hero'); return true; }
        var item = rows.current();
        var r = cardKey(app, k, item);
        if (r) { rows.refreshCards(); hero.show(rows.current()); return true; }
        var row = rows.rows[rows.r];
        if (k === 'RED' && row && row.id === 'continue' && item) {
          app.lib.clearProgress(item.id); app.toast(t('toast.cwRemoved')); this.build(true); return true;
        }
        if (k === 'RED' && row && row.coll && item) { collectionOptions(app, row.coll, item, function () { s.build(true); }); return true; }
        return rows.key(k);
      },
      focus: function () { s.focusedIn = true; setZone(zone); },
      blur: function () { s.focusedIn = false; rows.setFocused(false); if (heroBtns) heroBtns.setFocused(false); },
      click: function (tg) {
        for (var n = tg; n && n !== el; n = n.parentNode) {
          if (/\bhero-actions\b/.test(n.className || '') && heroBtns) {
            if (zone !== 'hero') setZone('hero');
            return heroBtns.click(tg);
          }
        }
        if (zone === 'hero' && !UI.pointer.hovering) setZone('rows');
        else if (zone === 'hero') return true; // pointing at the rows does not leave the spotlight
        rows.click(tg);
      },
      // The live channel background wins over the artwork (Home wrapper, below).
      setArtSuspended: function (on) { hero.setSuspended(on); if (on) rows.haloOff(); else rows.syncHalo(); },
      // The rows on screen, by id (read by the browser checks; never contains URLs).
      rowIds: function () { return rows.rows.map(function (r) { return r.id; }); },
      // Ambient idle (js/core/ambient.js): the hero's title, its artwork, and the
      // one real sub-line (the programme on now, or the episode's own label).
      ambientInfo: function () {
        var it = hero.currentItem;
        if (!it || it.kind === 'genre') return null;
        var sub = '';
        if (it.kind === 'live' && app.guide) {
          var nn = app.guide.nowNext(it);
          if (nn && nn.now) sub = t('live.now') + ': ' + nn.now.title;
        } else if (it.kind === 'episode') sub = app.subtitleFor(it);
        return { art: ITV.homeart.artFor(it), title: D.title(it), sub: sub };
      }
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
  // Lists of movies and series show one card per group of versions.
  function shown(app, list) { return app.collapse(visible(app, list)); }
  // The first n visible titles of a long list, one per group of versions (stops early).
  function firstShown(app, list, n) {
    var h = app.hidden(), seen = {}, out = [];
    for (var i = 0; i < list.length && out.length < n; i++) {
      var it = list[i];
      if (ITV.catalog.isHidden(it, h)) continue;
      if (it._g) { if (seen[it._g]) continue; seen[it._g] = 1; it = app.versionFor(it); } // the group's chosen version (F1)
      out.push(it);
    }
    return out;
  }

  /* ---------------- custom collections (round 5) ---------------- */
  // Rows for the profile's collections (titles kept by id, so hidden titles are skipped).
  function collectionRows(app) {
    return app.lib.collections().map(function (c) {
      return { id: 'coll-' + c.id, coll: c.id, title: c.name, type: 'poster', exact: true, items: unblocked(app, byIds(app, c.ids)) };
    });
  }
  function newCollection(app, then) {
    if (app.lib.collections().length >= ITV.library.COLLECTIONS_MAX) { app.toast(ITV.i18n.plural('coll.max', ITV.library.COLLECTIONS_MAX)); return; }
    UI.prompt({ title: t('coll.name'), maxLen: ITV.library.COLLECTION_NAME_MAX, onDone: function (name) {
      var c = app.lib.createCollection(name);
      if (c && then) then(c);
    } });
  }
  // From a detail page: the collections with a check on those holding the title, and "New collection".
  function collectionPicker(app, item, done) {
    var L = app.lib;
    var items = L.collections().map(function (c) { return { label: c.name, value: c.id, active: L.inCollection(c.id, item.id) }; });
    items.push({ label: t('coll.new'), value: '' });
    var toggle = function (c) {
      var name = c.name;
      if (L.toggleInCollection(c.id, item.id)) app.toast(t('coll.added', { c: name }));
      else if (L.inCollection(c.id, item.id) || c.ids.length >= ITV.library.COLLECTION_ITEMS_MAX) app.toast(ITV.i18n.plural('coll.full', ITV.library.COLLECTION_ITEMS_MAX));
      else app.toast(t('coll.removed', { c: name }));
      app.refreshScreens();
      if (done) done();
    };
    UI.menu({ title: t('coll.title'), items: items, onPick: function (it) {
      if (it.value) { toggle(L.collection(it.value)); return; }
      setTimeout(function () { newCollection(app, toggle); }, 0);
    } });
  }
  function renameCollection(app, c, done) {
    UI.prompt({ title: t('coll.rename', { c: c.name }), value: c.name, maxLen: ITV.library.COLLECTION_NAME_MAX, onDone: function (name) {
      if (app.lib.renameCollection(c.id, name)) { app.toast(t('coll.renamed')); app.refreshScreens(); if (done) done(); }
    } });
  }
  function deleteCollection(app, c, done) {
    UI.confirm(t('coll.deleteConfirm', { c: c.name }), function () {
      app.lib.deleteCollection(c.id); app.toast(t('coll.deleted')); app.refreshScreens(); if (done) done();
    }, t('common.remove'), { safe: true });
  }
  // Red on a collection row (Home, My List): remove this title, rename or delete the collection.
  function collectionOptions(app, cid, item, done) {
    var c = app.lib.collection(cid);
    if (!c) return;
    UI.menu({ title: c.name, items: [
      { label: t('coll.removeFrom', { c: c.name }), value: 'remove' }, { label: t('coll.rename', { c: c.name }), value: 'rename' },
      { label: t('coll.delete', { c: c.name }), value: 'delete' }
    ], onPick: function (it) {
      if (it.value === 'remove') { app.lib.toggleInCollection(cid, item.id); app.toast(t('coll.removed', { c: c.name })); app.refreshScreens(); if (done) done(); }
      else if (it.value === 'rename') setTimeout(function () { renameCollection(app, c, done); }, 0);
      else setTimeout(function () { deleteCollection(app, c, done); }, 0);
    } });
  }
  // Settings: every collection, then rename or delete.
  function manageCollections(app, done) {
    var list = app.lib.collections();
    if (!list.length) { app.toast(t('coll.none')); return; }
    UI.menu({ title: t('set.collections'), items: list.map(function (c) { return { label: c.name + '  ·  ' + ITV.i18n.plural('coll.items', c.ids.length), value: c.id }; }),
      onPick: function (it) {
        var c = app.lib.collection(it.value);
        setTimeout(function () {
          UI.menu({ title: c.name, items: [{ label: t('coll.rename', { c: c.name }), value: 'rename' }, { label: t('coll.delete', { c: c.name }), value: 'delete' }],
            onPick: function (x) { setTimeout(function () { if (x.value === 'rename') renameCollection(app, c, done); else deleteCollection(app, c, done); }, 0); } });
        }, 0);
      } });
  }
  ITV.collections = { picker: collectionPicker, manage: manageCollections, options: collectionOptions, create: newCollection };

  /* ---------------- personalization rows (round 9) ---------------- */
  function chWhy(w) { return w && w.bucket ? t('why.chBucket.' + w.bucket) : t('why.chOften'); }
  function epLabel(e) { return e && e.season ? t('detail.epShort', { s: e.season, e: e.episode || '?' }) : ''; }
  // "Up next": the next episode of each series whose latest episode was finished. A series whose
  // episode list is not loaded yet (Xtream) shows the series; OK opens its page, which loads the list
  // and starts the episode to watch next.
  function upNextRow(app, P, rows) {
    var map = {}, items = [];
    P.series.forEach(function (a) {
      if (a.state !== 'done') return;
      var card = a.next || a.series;
      if (map[card.id]) return;
      map[card.id] = a; items.push(card);
    });
    rows.push({ id: 'upNext', title: t('row.upNext'), type: 'wide', items: unblocked(app, items),
      sub: function (it) {
        var a = map[it.id];
        if (a && !a.next) return (epLabel(a.last) ? t('upnext.after', { e: epLabel(a.last) }) : t('upnext.next'));
        return app.subtitleFor(it);
      },
      heroNote: function (it) { var a = map[it.id]; return a && a.last && epLabel(a.last) ? t('upnext.because', { e: epLabel(a.last) }) : t('row.upNext'); },
      onSelect: function (it) {
        var a = map[it.id];
        if (a && a.next) app.openItem(a.next, { direct: true, askResume: true });
        else if (a) app.go('detail', { item: a.series, playNext: true });
      } });
  }
  function personalRows(app, rows) {
    var P = app.personal(), L = app.lib;
    // Because you watched <title>: one row per recent title (at most two), each pick with its reasons.
    if (!L.isHomeRowHidden('because')) P.because.forEach(function (r, i) {
      var why = {};
      r.items.forEach(function (x) { why[x.item.id] = x.why; });
      rows.push({ id: 'because-' + i, title: t('row.becauseWatched', { t: D.title(r.seed) }), type: 'poster',
        items: unblocked(app, r.items.map(function (x) { return x.item; })),
        heroNote: function (it) { return app.whyText(why[it.id]) || null; } });
    });
    // Unfinished series: in progress, or with a next episode not started yet. A series already on a
    // card in Continue Watching or Up next (when those rows are shown) is not listed again.
    var ser = {}, onHome = {};
    rows.forEach(function (r) {
      if ((r.id !== 'continue' && r.id !== 'upNext') || L.isHomeRowHidden(r.id)) return;
      r.items.forEach(function (it) { onHome[it.kind === 'series' ? it.id : it.seriesId || ''] = 1; });
    });
    P.series.forEach(function (a) { ser[a.series.id] = a; });
    rows.push({ id: 'unfinished', title: t('row.unfinished'), type: 'poster',
      items: unblocked(app, P.series.filter(function (a) { return !onHome[a.series.id]; }).map(function (a) { return a.series; })),
      heroNote: function (it) {
        var a = ser[it.id];
        if (!a) return null;
        if (a.next) return t(a.resume ? 'unfinished.resume' : 'unfinished.next', { e: epLabel(a.next) });
        return epLabel(a.last) ? t('unfinished.last', { e: epLabel(a.last) }) : null;
      } });
    // Recommended genres: chips that open Movies or Series filtered to that genre.
    var gs = P.genres.map(function (g) { return { id: 'genre:' + g.kind + ':' + g.genre, kind: 'genre', title: g.genre, _genre: g }; });
    rows.push({ id: 'genres', title: t('row.genres'), type: 'chip', items: gs,
      render: function (it) {
        var c = D.h('div', 'card card-chip');
        c.appendChild(D.dirAuto(D.h('div', 'chip-name', it.title), it.title));
        c.appendChild(D.h('div', 'chip-kind', t(it._genre.kind === 'movie' ? 'nav.movies' : 'nav.series')));
        return c;
      },
      heroNote: function (it) {
        if (!it || !it._genre) return null;
        var n = it._genre.titles;
        return n === 1 ? t('why.genreRow1') : n === 2 ? t('why.genreRow2') : t('why.genreRow', { n: n });
      },
      onSelect: function (it) { app.go(it._genre.kind === 'movie' ? 'movies' : 'series', { genre: it._genre.genre }); } });
  }

  /* ---------------- More like this (round 9) ---------------- */
  // Opened from a movie or series page: similar titles with their reasons, the rest of its TMDB
  // collection (when TMDB enrichment found one) and the viewer's own collections holding it.
  ITV.screens.similar = function (app) {
    return rowsScreen(app, 'scr-similar', function (a, params) {
      var item = params.item, rows = [];
      if (!item) return rows;
      var name = D.title(item), sim = app.similarTo(item, 30), why = {};
      sim.forEach(function (x) { why[x.item.id] = x.why; });
      rows.push({ id: 'similar', title: t('row.moreLike', { t: name }), type: 'poster', items: unblocked(app, sim.map(function (x) { return x.item; })),
        heroNote: function (it) { return app.whyText(why[it.id]) || null; } });
      if (item.tmdbCollection && item.tmdbCollection.id) {
        rows.push({ id: 'tmdbColl', title: t('row.tmdbColl', { c: item.tmdbCollection.name || name }), type: 'poster',
          items: unblocked(app, ITV.recommend.sameCollection(app.catalog, item, { ok: app.recOk() })) });
      }
      app.lib.collectionsOf(item.id).forEach(function (c) {
        rows.push({ id: 'mine-' + c.id, title: t('row.alsoIn', { c: c.name }), type: 'poster',
          items: app.collapse(unblocked(app, byIds(app, c.ids)).filter(function (x) { return x !== item && !(item._g && x._g === item._g); })) });
      });
      return rows;
    }, { help: 'similar', empty: function () { return t('similar.none'); } });
  };

  /* ---------------- Collection / franchise (lane E1b) ---------------- */
  // Opened from a film page's "Part of <collection>": the films of THIS catalog in the same TMDB
  // collection, in release order (js/core/franchise.js), one card per version group, through the same
  // gate as the Cast & crew page. Parts TMDB lists that the catalog does not hold are only counted.
  ITV.screens.franchise = function (app) {
    var empty = 'franchise.none';
    return rowsScreen(app, 'scr-franchise', function (a, params) {
      var item = params.item, rows = [];
      // The parts the film page already had are reused; otherwise one (coalesced) request (js/core/franchise.js page()).
      var pg = ITV.franchise.page(a, params), r = pg.res;
      empty = pg.empty; // while the parts are pending: the loading note, never "none"
      if (!pg.show) return rows;
      var n = r.items.length, name = r.name || item.tmdbCollection.name || t('detail.franchiseNoName');
      var note = pg.wait ? t('franchise.loading') : r.extra > 0 ? t('franchise.extra', { c: r.extra }) : '';
      rows.push({ id: 'franchise', title: t('row.franchise', { c: name }), type: 'poster', items: unblocked(a, r.items),
        heroNote: function (it) { var i = r.items.indexOf(it); return i < 0 ? null : t('franchise.order', { i: i + 1, n: n }) + (note ? '  \u00B7  ' + note : ''); } });
      return rows;
    }, { help: 'franchise', empty: function () { return t(empty); } });
  };

  /* ---------------- Cast and crew (lane E1) ---------------- */
  // Opened from a title page's "Cast & crew": the titles of THIS catalog that involve one person
  // (js/core/people.js). With a TMDB person id and the viewer's key, the person's filmography is asked
  // once (one cached request) and matched to the catalog; credits the catalog does not hold are only
  // counted, never shown as cards. Nothing here plays; a card opens the title page like any row.
  ITV.screens.person = function (app) {
    var note = '';
    return rowsScreen(app, 'scr-person', function (a, params) {
      var rows = [], name = params.name || '';
      var fil = params._fil;
      if (!fil) {
        if (params.id && ITV.tmdb) {
          params._fil = fil = { state: 'wait' };
          app.personCredits(params.id, function (err, data) {
            params._fil = { state: err || !data ? 'none' : 'ok', data: data || null, code: err ? err.code : '' };
            app.refreshScreens();
          });
          fil = params._fil; // the answer may have come at once (no key): the nested rebuild already stored it
        } else params._fil = fil = { state: 'none', code: params.id ? 'off' : '' };
      }
      var r = a.personTitles({ name: name, id: params.id || 0, credits: fil.state === 'ok' && fil.data ? fil.data.credits : null });
      var why = r.why;
      var hero = function (it) { return why[it.id] === 'dir' ? t('person.dir', { n: name }) : t('person.cast', { n: name }); };
      rows.push({ id: 'pMovies', title: t('person.movies', { n: name }), type: 'poster', items: unblocked(a, a.collapse(r.movies)), heroNote: hero });
      rows.push({ id: 'pSeries', title: t('person.series', { n: name }), type: 'poster', items: unblocked(a, a.collapse(r.series)), heroNote: hero });
      note = fil.state === 'wait' ? t('person.loading') : r.extra > 0 ? t('person.extra', { n: name, c: r.extra }) : fil.state === 'none' && fil.code === 'off' ? t('person.noKey') : '';
      return rows;
    }, { help: 'person', empty: function () { return t('person.none') + (note ? ' ' + note : ''); } });
  };

  /* ---------------- Home ---------------- */
  // Round 6 order: what you are watching, then what we think you want, then what is on, then what is new,
  // then your own lists, then everything else.
  function homeRows(app) {
    var C = app.catalog, L = app.lib, rows = [];
    var sub = function (it) { return app.subtitleFor(it); };
    var cw = unblocked(app, app.continueItems());
    rows.push({ id: 'continue', title: t('row.continue'), type: 'wide', items: cw, sub: sub,
      onSelect: function (it) { app.openItem(it, { direct: true, askResume: true }); } });
    var P = app.personal();
    upNextRow(app, P, rows);
    // Because you watched…, Unfinished series and the genre chips (the chips are moved further down below).
    personalRows(app, rows); // reads the rows above to avoid listing a series twice
    var genres = null;
    rows = rows.filter(function (r) { if (r.id === 'genres') { genres = r; return false; } return true; });
    // Your channels now: watched at this time of day (round 9), with the reason in the hero.
    var chNow = P.channelsNow;
    rows.push({ id: 'chNow', title: t('row.channelsNow'), type: 'wide', items: unblocked(app, chNow.map(function (x) { return x.item; })), sub: sub,
      heroNote: function (it) { for (var i = 0; i < chNow.length; i++) if (chNow[i].item === it) return chWhy(chNow[i].why); return null; } });
    rows.push({ id: 'recentLive', title: t('row.recentLive'), type: 'wide', items: unblocked(app, byIds(app, L.recentLiveIds())).slice(0, 20), sub: sub });
    // Sports on now (round 7 Sports Center data, from the guide only), when there is any.
    if (!L.isHomeRowHidden('sportsLive') && app.guide && !app.guide.isEmpty()) {
      var sp = sportsLater(app);
      if (sp) rows.push({ id: 'sportsLive', title: t('row.sportsLive'), type: 'wide', items: sp.live.slice(0, 20).map(progCard),
        sub: function (it) { return U.timeRange(it._prog.start, it._prog.stop) + '  \u00B7  ' + it._ch.title; },
        heroNote: function (it) { return it && it._sport ? sportName(it._sport) : null; },
        onSelect: function (it) { ITV.programmeCard(app, it._ch, it._prog, { context: app.visibleLive(), onChange: function () { app.refreshScreens(); } }); } });
    }
    var favs = unblocked(app, byIds(app, L.favoriteIds()));
    rows.push({ id: 'favs', title: t('row.favorites'), type: 'wide', exact: true, items: favs, sub: sub });
    var sug = ITV.recommend.suggest(C, L, { limit: 20, hideAdult: L.pref('hideAdult') || app.isKids(), hidden: app.hidden() });
    rows.push({ id: 'suggest', title: t('row.suggest'), type: 'poster', items: app.collapse(unblocked(app, sug.map(function (s) { return s.item; }))),
      heroNote: function (it) { for (var i = 0; i < sug.length; i++) if (sug[i].item === it) return t('row.because', { g: sug[i].reason }); return null; } });
    // Top 10, honestly (creative-motion council idea 7; js/core/top10.js): huge rank numerals
    // and posters, ranked by one named source -- TMDB when ten candidates verified there, else
    // the provider's own rating, labelled either way. app.top10() answers null on weak
    // coverage (fewer than ten rated, dated, poster-carrying titles), and the row is absent:
    // no invented stars. The card is the usual poster card, shifted to make room for the
    // numeral at the reading start; the star badge sits on the art, clear of the quality tag.
    if (!L.isHomeRowHidden('top10')) {
      var t10 = app.top10();
      if (t10 && t10.entries.length) {
        var rankOf = {};
        t10.entries.forEach(function (e, i) { rankOf[e.item.id] = { n: i + 1, rating: e.rating }; });
        rows.push({ id: 'top10', type: 'top10', exact: true,
          title: t(t10.source === 'tmdb' ? 'row.top10Tmdb' : 'row.top10Provider'),
          items: t10.entries.map(function (e) { return e.item; }),
          heroNote: function (it) {
            var r = rankOf[it.id];
            return r ? t('top10.hero', { n: r.n, r: r.rating, src: t(t10.source === 'tmdb' ? 'top10.srcTmdb' : 'top10.srcProvider') }) : null;
          },
          render: function (it, c, priority) {
            var card = D.card(it, { lib: app.lib, priority: priority });
            card.className += ' card-top10';
            var rank = D.h('div', 'top10-rank', String(c + 1));
            rank.setAttribute('aria-hidden', 'true'); // the position is already aria-posinset
            card.insertBefore(rank, card.firstChild);
            card.appendChild(D.h('div', 'top10-rating', '\u2605 ' + rankOf[it.id].rating));
            return card;
          } });
      }
    }
    rows.push(newRow(app, 'newMovies', 'movie', 'row.recentMovies', 'row.firstSeenMovies'));
    rows.push(newRow(app, 'newSeries', 'series', 'row.recentSeries', 'row.firstSeenSeries'));
    rows.push({ id: 'watchlist', title: t('row.watchlist'), type: 'poster', exact: true, items: unblocked(app, byIds(app, L.watchlistIds())) });
    if (!L.isHomeRowHidden('collections')) rows = rows.concat(collectionRows(app));
    if (genres) rows.push(genres);
    ['sports', 'news', 'kids'].forEach(function (topic) {
      var live = visible(app, (C.topics[topic] || []).filter(function (it) { return it.kind === 'live'; })).slice(0, 40);
      rows.push({ id: 'topic-' + topic, title: t('topic.' + topic), type: 'wide', items: live, sub: sub });
    });
    rows.push({ id: 'movies', title: t('row.movies'), type: 'poster', items: firstShown(app, C.kinds.movie, 40) });
    rows.push({ id: 'series', title: t('row.series'), type: 'poster', items: firstShown(app, C.kinds.series, 40) });
    rows.push({ id: 'live', title: t('row.live'), type: 'wide', items: visible(app, C.kinds.live).slice(0, 40), sub: sub });
    rows = rows.filter(function (r) { return !L.isHomeRowHidden(r.id); });
    // Lane K: the viewer's own order, or (opt-in, no saved order) the time-of-day nudge. The daypart is
    // fixed per Home visit (see homeDaypart), so nothing moves while the viewer browses.
    return ITV.homeorder.apply(rows, { order: L.pref('homeOrder'), daypart: L.pref('homeContext') ? homeDaypart() : '' });
  }
  // Recently added (provider dates). Only a catalog whose provider sends no dates at all (M3U) lists instead what this
  // TV first saw at a whole refresh (lane G1b, js/core/catchanges.js), under that name, never as "new" or "recently
  // added". The choice reads the catalog, not this profile's view of it: a Kids or Hide adult profile that sees none
  // of the dated titles keeps Xtream's row as it was.
  function newRow(app, id, kind, titleKey, seenKey) {
    var dated = app.catalog.recentlyAdded(kind, 30), items = shown(app, dated);
    if (!dated.length && app.firstSeen) {
      var seen = unblocked(app, app.firstSeen(kind));
      if (app.isKids()) seen = seen.filter(function (it) { return !it.adult; });
      seen = app.collapse(seen).slice(0, 30);
      if (seen.length) return { id: id, title: t(seenKey), type: 'poster', items: seen, firstSeen: true };
    }
    return { id: id, title: t(titleKey), type: 'poster', items: items };
  }
  var homeDay = null;
  function homeDaypart() { if (homeDay === null) homeDay = ITV.homeorder.daypart(new Date().getHours()); return homeDay; }
  // The spotlight: a few titles from the rows Home shows (hidden rows give none), artwork first.
  var FEATURE_ROWS = [['continue', 'continue'], ['upNext', 'upNext'], ['because-0', 'because'], ['because-1', 'because'], ['suggest', 'suggest'],
    ['newMovies', 'new'], ['newSeries', 'new'], ['movies', ''], ['series', '']];
  function homeSpotlight(app, rows) {
    var byId = {};
    rows.forEach(function (r) { byId[r.id] = r; });
    var srcs = [];
    FEATURE_ROWS.forEach(function (f) { var r = byId[f[0]]; if (r && r.items && r.items.length) srcs.push({ items: r.items.slice(0, 12), why: r.firstSeen ? 'seen' : f[1], row: r }); });
    return ITV.featured.pick(srcs, { max: 5, ok: app.recOk() }).map(function (x) {
      var row = null;
      for (var i = 0; i < srcs.length; i++) if (srcs[i].why === x.why && srcs[i].items.indexOf(x.item) >= 0) { row = srcs[i].row; break; }
      x.note = row && row.heroNote ? row.heroNote(x.item) : null;
      if (!x.note) x.note = x.why === 'continue' ? t('row.continue') : x.why === 'upNext' ? t('row.upNext') : x.why === 'new' ? t('feat.new') : x.why === 'seen' ? t('chg.firstSeen') : t('feat.label');
      return x;
    });
  }
  // The written reason for a graded decision entry (js/core/decision.js). Every number in
  // it comes from the entry's facts; counted minutes go through the plural engine.
  function decisionReason(e) {
    var c = e.candidate, P = ITV.i18n.plural;
    if (e.signal === 'almostDone') return P('common.minLeft', e.minutes) + '  \u00B7  ' + t('decision.almost');
    if (e.signal === 'continue') return t('decision.continue') + (e.minutes ? '  \u00B7  ' + P('common.minLeft', e.minutes) : '');
    if (e.signal === 'nextEpisode') {
      var next = c.epLabel ? t('decision.nextEp', { e: c.epLabel }) : t('decision.nextEpPlain');
      return c.lastLabel ? t('upnext.because', { e: c.lastLabel }) + '  \u00B7  ' + next : next;
    }
    if (e.signal === 'newEpisode') return c.epLabel ? t('decision.newEp', { e: c.epLabel }) : t('decision.newEpPlain');
    if (e.signal === 'updatedFollowed') return t('decision.updated');
    if (e.signal === 'reminder') return e.minutes ? P('decision.reminderStarts', e.minutes, { p: c.prog.title }) : t('decision.reminderNow', { p: c.prog.title });
    if (e.signal === 'favSoon' || e.signal === 'favLater') return e.minutes ? P('decision.startsIn', e.minutes, { p: c.prog.title }) : t('decision.favNow', { p: c.prog.title });
    return c.note || t('feat.label'); // a spotlight alternative keeps its own reason
  }
  /*
   * One-decision hero: candidates from data Home already holds (progress, series
   * activity, followed series, reminders, favorite channels' guide), graded by
   * ITV.decision. No honest signal -> null, and the plain spotlight stands.
   */
  function homeDecision(app, spotlight) {
    var L = app.lib, C = app.catalog, ok = app.recOk(), now = Date.now(), cands = [];
    L.continueWatching().forEach(function (e) {
      var it = C.get(e.id), series = e.seriesId ? C.get(e.seriesId) : null;
      if (!it) it = series; // an episode not loaded yet: its series stands for it
      if (!it || !ok(it)) return;
      cands.push({ item: it, signal: 'continue', why: 'continue', posSec: e.pos,
        remainingSec: e.dur > e.pos ? e.dur - e.pos : 0, ts: e.ts, altTitle: series ? D.title(series) : null });
    });
    app.personal().series.forEach(function (a) {
      if (a.state !== 'done') return;
      var it = a.next || a.series;
      if (!ok(it)) return;
      cands.push({ item: it, signal: 'nextEpisode', why: 'upNext', ts: a.ts,
        epLabel: epLabel(a.next), lastLabel: epLabel(a.last), altTitle: D.title(a.series) });
    });
    // Followed series (favorites + watchlist): a new-episode claim only when the episode
    // list is loaded and the episode Play would open is the one that just arrived;
    // otherwise the honest claim is that the provider updated the series recently.
    var followed = {}, fids = L.favoriteIds().concat(L.watchlistIds());
    fids.forEach(function (id) {
      if (followed[id]) return;
      followed[id] = 1;
      var it = C.get(id);
      if (!it || it.kind !== 'series' || !ok(it) || !(it.added > 0)) return;
      if (now - it.added < 0 || now - it.added > ITV.decision.NEW_EPISODE_MS) return;
      var eps = C.episodesOf(it), tg = eps.length ? L.seriesTarget(eps) : null;
      if (tg && tg.restart) return; // every episode watched: nothing to propose
      if (tg && !tg.resume && tg.episode.added > 0 && now - tg.episode.added >= 0 &&
          now - tg.episode.added <= ITV.decision.NEW_EPISODE_MS) {
        cands.push({ item: it, signal: 'newEpisode', addedMs: tg.episode.added, epLabel: epLabel(tg.episode) });
      } else if (!tg || !tg.resume) {
        cands.push({ item: it, signal: 'updatedFollowed', addedMs: it.added });
      }
    });
    var rems = L.data.reminders;
    for (var k in rems) if (rems.hasOwnProperty(k)) {
      var ch = C.get(rems[k].chId);
      if (ch && ch.kind === 'live' && ok(ch) && rems[k].title) {
        cands.push({ item: ch, signal: 'reminder', start: rems[k].start, stop: rems[k].stop,
          prog: { start: rems[k].start, stop: rems[k].stop, title: rems[k].title } });
      }
    }
    // Favorite channels: the next programme, when the guide knows one soon. The scan is
    // capped; favorites are newest first, so the cap keeps the ones added last.
    var scanned = 0, favIds = L.favoriteIds();
    for (var i = 0; i < favIds.length && scanned < 80; i++) {
      var fav = C.get(favIds[i]);
      if (!fav || fav.kind !== 'live' || !ok(fav)) continue;
      scanned++;
      var nn = app.guide ? app.guide.nowNext(fav, now) : null;
      if (nn && nn.next && nn.next.title) cands.push({ item: fav, signal: 'favSoon', start: nn.next.start, stop: nn.next.stop, prog: nn.next });
    }
    spotlight.forEach(function (x, i) {
      cands.push({ item: x.item, signal: 'spotlight', rank: i, why: x.why, note: x.note });
    });
    var d = ITV.decision.decide(cands, { now: now, alternatives: 2 });
    if (!d) return null;
    return [d.main].concat(d.alternatives).map(function (e) {
      return { item: e.item, why: e.candidate.why || e.signal, note: t('decision.label'),
        altTitle: e.candidate.altTitle || null,
        decision: { signal: e.signal, reason: decisionReason(e), prog: e.candidate.prog || null } };
    });
  }
  function homeFeatured(app, rows) {
    var spotlight = homeSpotlight(app, rows);
    return homeDecision(app, spotlight) || spotlight;
  }
  ITV.screens.home = function (app) {
    var s = rowsScreen(app, 'scr-home', homeRows, { help: 'home', emptyAction: function () { app.go('settings'); }, featured: homeFeatured, ambient: true, focusMeta: true,
      empty: function () { return app.catalog.count() ? t('empty.homeHidden') : t('empty.noSource'); } });
    // Live Home background (Settings > Playback, off by default): the last channel plays behind
    // the rows through the one shared engine (js/core/homebg.js). The badge names it; clicking
    // the badge watches it full screen (the same stream, promoted, never a second connection).
    var badge = D.h('div', 'home-live-badge hidden');
    s.el.appendChild(badge);
    var bgChannel = null, liveOn = false;
    s.setLiveBg = function (ch, state) {
      bgChannel = ch;
      var on = !!ch && state !== 'error' && state !== 'idle' && state !== 'ended';
      liveOn = on;
      s.el.className = s.el.className.replace(/ ?\blive-bg\b/g, '') + (on ? ' live-bg' : '');
      // One background at a time: while the channel plays it is the picture and no artwork
      // is loaded or decoded behind it; when it stops (or fails) the focused title's
      // artwork returns. While Home is hidden nothing resumes: enter() decides on return.
      s.setArtSuspended(on || /\bhidden\b/.test(s.el.className));
      if (!ch) { badge.className = 'home-live-badge hidden'; badge.textContent = ''; return; }
      var status = state === 'error' ? t('home.liveBgError') : UI.playStatus(app.engine);
      badge.textContent = t('home.liveBgBadge', { name: ch.title }) + (status ? '  \u00B7  ' + status : '');
      D.dirAuto(badge, badge.textContent);
      badge.className = 'home-live-badge';
    };
    var enter0 = s.enter, leave0 = s.leave, data0 = s.dataChanged, click0 = s.click;
    s.enter = function (params, isBack) {
      if (!isBack) homeDay = null; // a new visit to Home reads the clock again; a return keeps the layout
      enter0.call(this, params, isBack); app.homeBgEnter();
      // Turning the live background off in Settings notifies nobody on return (nothing was
      // running), so the artwork's return is decided here, not only in setLiveBg.
      if (!liveOn) s.setArtSuspended(false);
    };
    s.leave = function (next) { leave0.call(this, next); app.homeBgLeave(next); };
    // Back from a suspension: the engine was released, so the background starts again here
    // (the player restores itself; Home has no other resumed hook).
    s.resumed = function () { app.homeBgEnter(); if (!liveOn) s.setArtSuspended(false); };
    // "Still watching?" unanswered: stop the background and keep it stopped on this visit.
    s.idleStop = function () { app.homeBgHold(); };
    s.dataChanged = function (guideOnly) { data0.call(this, guideOnly); app.homeBgSync(); if (!liveOn && !/\bhidden\b/.test(s.el.className)) s.setArtSuspended(false); };
    s.click = function (tg) {
      if (tg === badge && bgChannel) { app.play(bgChannel, { context: app.visibleLive() }); return; }
      click0.call(this, tg);
    };
    return s;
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
        { id: 'continue', title: t('row.continue'), type: 'wide', items: unblocked(app, app.continueItems()), sub: function (it) { return app.subtitleFor(it); },
          onSelect: function (it) { app.openItem(it, { direct: true, askResume: true }); } },
        { id: 'watchlist', title: t('row.watchlist'), type: 'poster', exact: true, items: unblocked(app, byIds(app, L.watchlistIds())) }
      ].concat(collectionRows(app), [
        { id: 'favLive', title: t('row.favorites') + ' · ' + t('nav.live'), type: 'wide', items: favs.filter(function (i) { return i.kind === 'live'; }), sub: function (it) { return app.subtitleFor(it); } },
        { id: 'favOther', title: t('row.favorites'), type: 'poster', exact: true, items: favs.filter(function (i) { return i.kind !== 'live'; }) },
        { id: 'history', title: t('row.history'), type: 'poster', exact: true, items: hist.slice(0, 60) }
      ]);
    }, { help: 'mylist', empty: function () { return t('mylist.empty'); } });
  };

  /* ---------------- Sports Center (round 7) ---------------- */
  // Built only from the guide: programmes on sports channels, or whose XMLTV category or title names a
  // sport (ITV.sports). No external sports data, scores or invented schedules. Without guide data the
  // Sports screen stays the plain collection of sports categories.
  // One collection per guide / catalog / hidden set, made with no sport and no limits; each sport's view is
  // filtered from it (ITV.sports.only), so a chip never makes a second pass over the guide.
  var SPORTS_TTL = 60000, NO_LIMIT = 1e9, sportsCache = null, sportsJob = null;
  function sportsKey(app) { return app.catalog.count() + '|' + JSON.stringify(app.hidden()); }
  function sportsSame(c, app, key) { return !!c && c.guide === app.guide && c.cat === app.catalog && c.key === key; }
  function sportsCollector(app, now) {
    var chans = app.visibleLive().map(function (ch) { return { ch: ch, sports: !!(ch.topics && ch.topics.indexOf('sports') >= 0) }; });
    return new ITV.sports.Collector(chans, function (ch) { var k = app.guide.resolve(ch); return k ? { key: k, list: app.guide.programmes[k] } : null; },
      { now: now, liveMax: NO_LIMIT, upcomingMax: NO_LIMIT });
  }
  // The Sports Center (a screen made for this data) builds it at once when it is missing or older than a minute.
  function sportsData(app, sport) {
    var key = sportsKey(app), now = Date.now(), c = sportsCache;
    if (!sportsSame(c, app, key) || now - c.at >= SPORTS_TTL) {
      if (sportsJob) { clearTimeout(sportsJob.timer); sportsJob = null; }
      var col = sportsCollector(app, now);
      col.step();
      c = sportsCache = { key: key, guide: app.guide, cat: app.catalog, at: now, val: col.result() };
    }
    return ITV.sports.only(c.val, sport);
  }
  function sportsSig(d) { return d ? d.live.slice(0, 20).map(function (e) { return e.ch.id + '@' + e.prog.start; }).join(',') : ''; }
  // Home never waits for it: it shows the last collection for this guide and catalog (none yet: no row) and,
  // when that is missing or older than a minute, builds a new one in small idle slices (paused while the
  // player is on top), then rebuilds Home if the row changed. A first Home build after a guide load
  // therefore classifies nothing on the key path.
  function sportsLater(app) {
    var key = sportsKey(app), now = Date.now(), c = sportsCache, same = sportsSame(c, app, key);
    if (!same || now - c.at >= SPORTS_TTL) sportsBuild(app, key, same ? sportsSig(ITV.sports.only(c.val, '')) : '');
    return same ? ITV.sports.only(c.val, '') : null;
  }
  function sportsBuild(app, key, sig) {
    if (sportsSame(sportsJob, app, key)) return;
    if (sportsJob) clearTimeout(sportsJob.timer);
    var col = null, job = sportsJob = { key: key, guide: app.guide, cat: app.catalog, timer: null };
    var step = function () {
      if (sportsJob !== job) return;
      if (app.guide !== job.guide || app.catalog !== job.cat) { sportsJob = null; return; }
      var top = app.top();
      if (top && top.name === 'player') { job.timer = setTimeout(step, 5000); return; }
      if (!col) col = sportsCollector(app, Date.now());
      var t0 = Date.now(), done = false;
      while (!done && Date.now() - t0 < 8) done = col.step(40);
      if (!done) { job.timer = setTimeout(step, 30); return; }
      sportsJob = null;
      sportsCache = { key: key, guide: job.guide, cat: job.cat, at: col.now, val: col.result() };
      if (sportsSig(ITV.sports.only(sportsCache.val, '')) !== sig && app.screens.home && app.screens.home.dataChanged) app.screens.home.dataChanged();
    };
    job.timer = setTimeout(step, 300);
  }
  // Final review (F2/UX-1): one channel can have several programmes in a row, and Rows keeps focus by id, so
  // each programme card has its own id (channel actions use _ch, never the card's id).
  function progId(ch, prog) { return ch.id + '@' + prog.start; }
  function progCard(e) { return { id: progId(e.ch, e.prog), kind: 'live', title: e.prog.title, logo: e.ch.logo, num: e.ch.num, group: e.ch.group, _ch: e.ch, _prog: e.prog, _sport: e.sport }; }
  function sportName(id) { return t('sport.' + id); }
  function sportsRows(app, params, rebuild) {
    if (!app.guide || app.guide.isEmpty()) return [];
    var all = sportsData(app, ''), d = params.sport ? sportsData(app, params.sport) : all, rows = [], now = Date.now();
    var focusChip = params._focusChip; params._focusChip = null;
    var chips = ITV.sports.chips(all.counts);
    if (!all.live.length && !all.upcoming.length) return [];
    var reminded = function (it) { return app.lib.hasReminder(it._ch.id, it._prog.start); };
    var sub = function (it) {
      var p = it._prog;
      return (p.start <= now ? U.timeRange(p.start, p.stop) : U.formatTime(p.start)) + '  \u00B7  ' + it._ch.title + (reminded(it) ? '  \u00B7  ' + t('sports.reminded') : '');
    };
    var note = function (it) { return it && it._sport ? sportName(it._sport) + (app.archiveDays(it._ch) ? '  \u00B7  ' + t('live.cuMark') : '') : null; };
    var open = function (it) { ITV.programmeCard(app, it._ch, it._prog, { context: app.visibleLive(), onChange: rebuild }); };
    if (chips.length > 1 || params.sport) {
      var items = chips.map(function (c) { return { id: 'sport:' + c.sport, kind: 'genre', title: sportName(c.sport), _chip: c.sport, _n: c.count }; });
      if (params.sport) items.unshift({ id: 'sport:', kind: 'genre', title: t('sports.all'), _chip: '' });
      rows.push({ id: 'sp-chips', title: t('sports.title'), type: 'chip', items: items,
        render: function (it) {
          var c = D.h('div', 'card card-chip' + (it._chip === (params.sport || '') && params.sport ? ' chip-on' : ''));
          c.appendChild(D.dirAuto(D.h('div', 'chip-name', it.title), it.title));
          if (it._n) c.appendChild(D.h('div', 'chip-kind', t('sports.progs', { n: ITV.i18n.formatCount(it._n) })));
          return c;
        },
        heroNote: function () { return t('sports.chipNote'); },
        // The chosen chip keeps the focus although an "All sports" chip comes or goes before it.
        focusId: focusChip != null ? 'sport:' + focusChip : null,
        onSelect: function (it) { params.sport = it._chip; params._focusChip = it._chip; rebuild(); } });
    }
    rows.push({ id: 'sp-live', title: t('sports.liveNow') + (params.sport ? '  \u00B7  ' + sportName(params.sport) : ''), type: 'wide', items: d.live.map(progCard), sub: sub, heroNote: note, onSelect: open });
    ITV.sports.byDay(d.upcoming, now).forEach(function (g) {
      rows.push({ id: 'sp-day' + g.day, title: t(g.day === 0 ? 'sports.today' : g.day === 1 ? 'sports.tomorrow' : 'sports.later'), type: 'wide', items: g.items.map(progCard), sub: sub, heroNote: note, onSelect: open });
    });
    var favs = app.visibleLive().filter(function (ch) { return ch.topics && ch.topics.indexOf('sports') >= 0 && app.lib.isFavorite(ch.id); });
    rows.push({ id: 'sp-fav', title: t('sports.favorites'), type: 'wide', items: favs, sub: function (it) { return app.subtitleFor(it); } });
    return rows;
  }

  // Lane I1: the door to "My teams & programmes" (js/ui/screen-sportsguide.js, loaded on first use). One chip, always present
  // on the Sports screen, so the feature is found where the Sports Center is; it says how many names are followed.
  function myTeamsRow(app) {
    var n = ITV.sportsguide ? ITV.sportsguide.count(app.lib.sgData()) : 0;
    return { id: 'sp-mine', title: t('spg.title'), type: 'chip', items: [{ id: 'sg:open', kind: 'genre', title: t('spg.title'), _n: n }],
      render: function (it) {
        var c = D.h('div', 'card card-chip');
        c.appendChild(D.dirAuto(D.h('div', 'chip-name', it.title), it.title));
        c.appendChild(D.dirAuto(D.h('div', 'chip-kind', it._n ? ITV.i18n.plural('spg.count', it._n) : t('spg.chipEmpty')), ''));
        return c;
      },
      heroNote: function () { return t('spg.entryNote'); },
      onSelect: function () { app.go('sportsguide'); } };
  }

  /* ---------------- Sports / Kids collections ---------------- */
  ITV.screens.collection = function (app) {
    var scr = rowsScreen(app, 'scr-collection', function (a, params) {
      var topic = params.topic, items = visible(app, app.catalog.topics[topic] || []);
      var rows = topic === 'sports' ? sportsRows(app, params, function () { scr.build(true); }) : [], groups = {}, order = [];
      if (topic === 'sports') rows.push(myTeamsRow(app)); // lane I1: after the Sports Center rows, before the provider's categories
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
    }, { help: 'collection' });
    // A new visit from the rail starts with every sport (a chip's choice is for that visit).
    var enter0 = scr.enter;
    scr.enter = function (params, isBack) { if (!isBack && params) params.sport = params.sport || ''; return enter0.call(this, params, isBack); };
    return scr;
  };

  /* ---------------- Movies / Series browse ---------------- */
  // Sort and filter choices come from ITV.catalog.facets: only what the current list has data for.
  // The same facets drive the live lens bar above the grid (creative council idea 3): one chip per
  // lens the current category has data for, OK cycles its value, lenses combine, the count beside
  // the chips is the grid's live size, and Back removes the last lens before it leaves the screen.
  var FILTERS = ITV.catalog.LENS_KEYS.slice();
  function filterValue(k, v) {
    if (k === 'lang') { var l = t('lang.' + v); return l === 'lang.' + v ? v : l; }
    if (k === 'res') return ITV.titles.qualityLabel(v);
    if (k === 'decade') return t('filter.decadeVal', { a: v, b: v + 9 });
    if (k === 'rating') return t('filter.ratingVal', { n: v });
    if (k === 'duration') return t('filter.duration.' + v);
    if (k === 'fresh' || k === 'unwatched') return t('filter.' + k);
    return String(v);
  }
  // A toggle lens names itself (New / Unwatched); the rest read "Genre: Action" / "Genre: Any".
  function lensLabel(k, v) {
    if (k === 'fresh' || k === 'unwatched') return t('filter.' + k);
    return t('filter.row', { k: t('filter.' + k), v: v ? filterValue(k, v) : t('filter.any') });
  }
  function browseScreen(app, kind) {
    var CAT = ITV.catalog;
    var el = D.h('div', 'scr scr-browse');
    // Artwork background (Movies / Series): the focused title's backdrop behind the
    // whole screen, dimmed under a shade, tinted by the adaptive atmosphere --
    // the Home treatment, on the grid screens. Modern tier and the artwork
    // background setting gate it (atmStateFor); the compatibility tier loads and
    // shows nothing here, exactly as before.
    var bgEl = D.h('div', 'browse-bg');
    var bgFront = D.h('div', 'browse-bg-layer browse-bg-on'), bgBack = D.h('div', 'browse-bg-layer');
    bgBack.style.opacity = '0';
    bgEl.appendChild(bgFront); bgEl.appendChild(bgBack);
    el.appendChild(bgEl);
    el.appendChild(D.h('div', 'browse-shade'));
    var head = D.h('div', 'browse-head');
    var title = D.h('div', 'browse-title', t(kind === 'movie' ? 'nav.movies' : 'nav.series'));
    var sub = D.h('div', 'browse-sub');
    // The visible way to sort and filter (Up from the top of the list or grid, or the red key).
    var optBtn = D.h('div', 'btn browse-opts');
    optBtn.appendChild(D.h('i', 'key key-red'));
    optBtn.appendChild(document.createTextNode(t('browse.options')));
    head.appendChild(title); head.appendChild(sub); head.appendChild(optBtn);
    var body = D.h('div', 'browse-body');
    var catEl = D.h('div', 'browse-cats');
    var lensEl = D.h('div', 'lens-bar');
    var lensTrack = D.h('div', 'lens-track');
    var lensCount = D.h('div', 'lens-count');
    lensEl.appendChild(lensTrack); lensEl.appendChild(lensCount);
    var gridWrap = D.h('div', 'browse-grid');
    var noneEl = D.h('div', 'browse-none hidden', t('filter.none'));
    body.appendChild(catEl); body.appendChild(lensEl); body.appendChild(gridWrap); body.appendChild(noneEl);
    el.appendChild(head); el.appendChild(body);
    el.appendChild(D.hintsFor(kind === 'movie' ? 'movies' : 'series'));
    // chipSaved: the viewer's own filters while a Home genre chip's filter is on (null otherwise). The chip's
    // filter is for that visit only: the next visit from the rail brings the viewer's filters back.
    var sort = 'default', filt = {}, zone = 'cats', prevZone = 'cats', groups = [], stale = false, chipSaved = null, query = '', queryGroup = null;
    // Lens bar state: the offered lens keys, the focused chip, switch-on order (Back pops the last
    // one), the viewer's saved order while a Home genre chip's filter is on, and the facets cache.
    var lensList = [], lensI = 0, lensHistory = [], chipSavedHistory = null, lensCache = null, lensShift = 0;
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
      cols: 5, cellW: 254, cellH: 468, lib: app.lib, haloState: haloState(app, el),
      // The artwork background follows the title stopped on, never passers-by on
      // the fast belt (the scheduler's settle delay is the second guard).
      onFocus: function (it, meta) { if (!(meta && meta.belt)) showArt(it); },
      onSettle: function (it) { showArt(it); },
      // Filtered by resolution or language, each card is the version that matched: it opens as shown.
      onSelect: function (it) { app.openItem(it, filt.res || filt.lang ? { exact: true } : null); }
    });
    // The background picture joins the hero's scheduler: focus settles, the picture
    // loads through the image queue at the focused tier with the backdrop cap, then
    // the two layers crossfade. The atmosphere tint rides the same commit.
    var bgState = atmStateFor(app, el, function () {
      return ITV.homeart.enabled(app.lib && app.lib.pref('homeAmbientBg'), false);
    });
    var bgAtm = surfaceAtmosphere(el, bgState);
    var bgClearTimer = null, bgSwapGen = 0, bgImg = null, bgImgUrl = '';
    var bgArt = new ITV.homeart.Scheduler({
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
        var old = bgFront, next = bgBack;
        clearTimeout(bgClearTimer);
        next.style.backgroundImage = url ? 'url("' + url.replace(/["\\\n\r]/g, '') + '")' : '';
        next.className = 'browse-bg-layer browse-bg-on';
        old.className = 'browse-bg-layer';
        bgFront = next; bgBack = old;
        var gen = ++bgSwapGen;
        bgAtm.commit(url, img, function () { return gen === bgSwapGen && bgArt.current === url; });
        setTimeout(function () { if (gen === bgSwapGen) { next.style.opacity = ''; old.style.opacity = '0'; } }, 30);
        bgClearTimer = setTimeout(function () {
          if (bgBack !== old) return;
          old.style.backgroundImage = '';
        }, ITV.homeart.FADE_MS + 80);
      }
    });
    function showArt(it) {
      var url = it ? ITV.homeart.artFor(it) : '';
      // Gate closed (compat tier, setting off, High contrast, cinema): load nothing.
      if (!ITV.atmosphere.enabled(bgState())) { bgArt.stop(); bgAtm.sync(''); return; }
      bgArt.show(url);
    }
    // Moving through categories with a held key only fills the grid once the list settles.
    var fillTimer = null, allCache = null;
    function scheduleFill() { clearTimeout(fillTimer); fillTimer = setTimeout(fill, 150); }
    function flushFill() { if (fillTimer) fill(); }
    function anyFilter() { for (var i = 0; i < FILTERS.length; i++) if (filt[FILTERS[i]]) return true; return false; }
    // Titles the viewer has started or finished, by id: watched marks, resume progress and history,
    // with an episode naming its series. Bounded maps (progress/history are capped), rebuilt per
    // fill so returning from a film is always current. A version group counts as started when any
    // of its versions was played: the card is that title, whichever copy stands for it.
    function lensOpts() {
      var set = Object.create(null), d = app.lib && app.lib.data, sig = '';
      if (d) {
        var id, it, wn = 0, wMax = 0, pn = 0, pMax = 0;
        for (id in d.watched) if (d.watched.hasOwnProperty(id)) {
          set[id] = 1; wn++; if (d.watched[id] > wMax) wMax = d.watched[id];
          it = app.catalog.get(id); if (it && it.seriesId) set[it.seriesId] = 1;
        }
        for (id in d.progress) if (d.progress.hasOwnProperty(id)) {
          set[id] = 1; pn++; if (d.progress[id].ts > pMax) pMax = d.progress[id].ts;
          if (d.progress[id].seriesId) set[d.progress[id].seriesId] = 1;
        }
        (d.history || []).forEach(function (h) { set[h.id] = 1; if (h.seriesId) set[h.seriesId] = 1; });
        // A cheap change signature for the caches (sizes + newest stamps), not the id list itself.
        sig = wn + ':' + wMax + '|' + pn + ':' + pMax + '|' + (d.history || []).length + ':' + ((d.history || [])[0] || {}).ts;
      }
      return { now: Date.now(), sig: sig, started: function (item) {
        if (set[item.id]) return true;
        if (!item._g) return false;
        var vs = app.catalog.variantsOf(item);
        for (var i = 0; i < vs.length; i++) if (set[vs[i].id]) return true;
        return false;
      } };
    }
    // One place switches a lens on/off, so the Back order (lensHistory) can never drift from filt.
    function noteLens(k, was) {
      var at = lensHistory.indexOf(k);
      if (!was && filt[k] && at < 0) lensHistory.push(k);
      if (was && !filt[k] && at >= 0) lensHistory.splice(at, 1);
    }
    function setFilter(k, v) {
      var was = !!filt[k];
      if (v === '' || v == null) delete filt[k]; else filt[k] = v;
      noteLens(k, was);
    }
    function clearFilters() { filt = {}; lensHistory = []; chipSaved = null; chipSavedHistory = null; }
    // The category's visible titles (provider order), before sorting and filtering.
    function baseList(g) { return !g ? [] : g.all ? visibleAll() : app.catalog.inGroup(kind, g.name, app.hidden()); }
    function shownList(g) {
      if (!g) return [];
      var o = lensOpts();
      var f = function (list) { return app.collapse(CAT.filter(CAT.sort(list, sort), filt, o), sort === 'quality'); };
      var list;
      if (!g.all) list = f(baseList(g));
      else list = null;
      if (list && query && queryGroup === g.name) {
        var only = {}; list.forEach(function (it) { only[it.id] = 1; });
        var kinds = {}; kinds[kind] = 1;
        return app.catalog.search(query, { kinds: kinds, hidden: app.hidden(), onlyIds: only, limit: 1000, translit: !!app.lib.pref('searchTranslit') });
      }
      if (list) return list;
      // The whole "All" list is reused until the catalog, hidden set, sort or filters change.
      // "New" moves with the day and "Unwatched" with the library: both belong in the cache key.
      var key = JSON.stringify(app.hidden()) + '|' + sort + '|' + JSON.stringify(filt) +
        (filt.fresh ? '|d' + Math.floor(o.now / 86400000) : '') + (filt.unwatched ? '|w' + o.sig : '');
      if (!allCache || allCache.catalog !== app.catalog || allCache.key !== key) allCache = { catalog: app.catalog, key: key, items: f(visibleAll()) };
      if (query && queryGroup === g.name) {
        var onlyAll = {}; allCache.items.forEach(function (it) { onlyAll[it.id] = 1; });
        var kindsAll = {}; kindsAll[kind] = 1;
        return app.catalog.search(query, { kinds: kindsAll, hidden: app.hidden(), onlyIds: onlyAll, limit: 1000, translit: !!app.lib.pref('searchTranslit') });
      }
      return allCache.items;
    }
    // keep (a background update of the same category): focus stays on the same title, else the same place.
    function fill(keep) {
      clearTimeout(fillTimer); fillTimer = null;
      var g = cats.current();
      if (query && (!g || queryGroup !== g.name)) { query = ''; queryGroup = null; }
      var items = shownList(g);
      if (keep === true) {
        var was = grid.current(), at = -1;
        if (was && was.id != null) for (var j = 0; j < items.length; j++) if (items[j].id === was.id) { at = j; break; }
        if (at >= 0) grid.i = at;
        grid.setItems(items, true);
      } else grid.setItems(items);
      showArt(grid.current());
      var parts = []; if (query) parts.push(t('search.categoryQuery', { q: query })); parts.push(ITV.i18n.plural('common.items', items.length), t('common.sort', { s: t('sort.' + sort) }));
      var fl = FILTERS.filter(function (k) { return filt[k]; }).map(function (k) { return filterValue(k, filt[k]); });
      if (fl.length) parts.push(t('filter.active', { f: fl.join(', ') }));
      sub.textContent = (g ? g.name + '  ·  ' : '') + parts.join('  ·  ');
      D.dirAuto(sub, sub.textContent);
      noneEl.textContent = query ? t('search.categoryNone', { q: query }) : t('filter.none');
      noneEl.className = 'browse-none' + (g && !items.length && (anyFilter() || query) ? '' : ' hidden');
      renderLens(items.length);
      // Nothing left in the grid (a lens combination with no match): focus never stays on an empty
      // grid. It goes to the lens bar, where OK cycles a lens onward and Back removes the last one;
      // with no lens bar, to Sort & filter (Clear filters); otherwise to the categories.
      if (zone === 'grid' && !items.length) setZone(lensList.length ? 'lens' : anyFilter() || query ? 'opts' : 'cats');
      if (zone === 'lens' && !lensList.length) setZone(items.length ? 'grid' : 'cats');
    }
    // The facets of the current category, cached: the bar is rebuilt on every fill, and a pass over
    // a 50k "All" list per keypress is exactly what an old TV must not do. The cache key carries
    // everything the facets read (catalog, category, hidden set, started set, day); entering the
    // screen drops it, so detail-page enrichment (genre/duration/rating) is picked up on return.
    function lensFacets(g, o) {
      var key = (g.all ? '*' : g.name) + '|' + JSON.stringify(app.hidden()) + '|' + o.sig + '|' + Math.floor(o.now / 86400000);
      if (!lensCache || lensCache.catalog !== app.catalog || lensCache.key !== key) {
        lensCache = { catalog: app.catalog, key: key, fc: CAT.facets(baseList(g), o) };
      }
      return lensCache.fc;
    }
    // Rebuild the chips for the current category: a lens the data supports, plus any lens already
    // on (its chip is the way to cycle it off even where this category has no data for it). With
    // no chips the bar hides and the grid takes its height back (css .lens-off).
    function renderLens(count) {
      var g = cats.current(), wasKey = lensList[lensI];
      var fc = g ? lensFacets(g, lensOpts()) : { filters: {} };
      lensList = FILTERS.filter(function (k) { return fc.filters[k] || filt[k]; });
      lensI = wasKey && lensList.indexOf(wasKey) >= 0 ? lensList.indexOf(wasKey) : Math.min(lensI, Math.max(0, lensList.length - 1));
      el.className = el.className.replace(/ ?\blens-off\b/g, '') + (lensList.length ? '' : ' lens-off');
      D.clear(lensTrack);
      lensList.forEach(function (k, i) {
        var chip = D.h('div', 'lens-chip' + (filt[k] ? ' lens-on' : '') + (zone === 'lens' && i === lensI ? ' focused' : ''));
        chip.appendChild(D.dirAuto(D.h('span', 'lens-chip-label', lensLabel(k, filt[k])), lensLabel(k, filt[k])));
        chip.setAttribute('data-lens', k);
        chip.setAttribute('aria-label', t('lens.aria', { k: t('filter.' + k), v: filt[k] ? filterValue(k, filt[k]) : t('filter.any') }));
        chip.setAttribute('aria-pressed', filt[k] ? 'true' : 'false');
        chip.setAttribute('aria-posinset', i + 1);
        chip.setAttribute('aria-setsize', lensList.length);
        lensTrack.appendChild(chip);
      });
      lensCount.textContent = ITV.i18n.plural('common.items', count);
      // Keep the focused chip in view when the chips overflow the bar (transform only).
      var chip = lensTrack.childNodes[lensI];
      if (chip && lensEl.clientWidth) {
        var room = lensEl.clientWidth - 210, x = chip.offsetLeft, w = chip.offsetWidth;
        if (x + lensShift < 0) lensShift = -x;
        if (x + w + lensShift > room) lensShift = room - (x + w);
        var over = Math.max(0, lensTrack.scrollWidth - room);
        lensShift = ITV.i18n.rtl() ? Math.max(0, Math.min(over, lensShift)) : Math.min(0, Math.max(-over, lensShift));
        lensTrack.style.transform = 'translate(' + lensShift + 'px,0)';
        lensTrack.style.webkitTransform = lensTrack.style.transform;
      }
    }
    // OK on a chip cycles that lens through the values this category offers (Any at both ends of
    // the cycle) and the grid follows at once; the focus stays on the chip.
    function cycleChip() {
      var k = lensList[lensI];
      if (!k) return;
      var g = cats.current(), fc = g ? lensFacets(g, lensOpts()) : { filters: {} };
      var vals = (fc.filters[k] || []).map(function (v) { return v.value; });
      if (!vals.length && filt[k]) vals = [filt[k]]; // no data here: OK still switches it off
      var was = !!filt[k];
      CAT.cycleLens(filt, k, vals);
      noteLens(k, was);
      chipSaved = null; chipSavedHistory = null; // the viewer chose these lenses: they stay
      fill(true);
    }
    function visibleAll(h) { h = h || app.hidden(); return app.catalog.kinds[kind].filter(function (it) { return !CAT.isHidden(it, h); }); }
    function setZone(z) {
      if (z === 'opts' && zone !== 'opts') prevZone = zone;
      zone = z; cats.setFocused(z === 'cats'); grid.setFocused(z === 'grid');
      optBtn.className = 'btn browse-opts' + (z === 'opts' ? ' focused' : '');
      // The chips carry the focus ring only in their zone (one .focused on screen, for the reader).
      for (var i = 0; i < lensTrack.childNodes.length; i++) {
        var chip = lensTrack.childNodes[i];
        chip.className = chip.className.replace(/ focused/g, '') + (z === 'lens' && i === lensI ? ' focused' : '');
      }
    }
    // Category counts as the grid shows them: one per group of versions (counted in one pass, only
    // when the catalog has versions).
    function countedGroups(h) {
      var C = app.catalog, all = visibleAll(h), vg = C.visibleGroups(kind, h);
      if (!C.variantGroups) return [{ name: t('row.all'), all: true, count: all.length }].concat(vg);
      var per = Object.create(null), seenAll = Object.create(null), nAll = 0;
      for (var i = 0; i < all.length; i++) {
        var it = all[i], g = it._g, gr = String(it.group), c = per[gr] || (per[gr] = { n: 0, seen: Object.create(null) });
        if (!g) { nAll++; c.n++; continue; }
        if (!seenAll[g]) { seenAll[g] = 1; nAll++; }
        if (!c.seen[g]) { c.seen[g] = 1; c.n++; }
      }
      return [{ name: t('row.all'), all: true, count: nAll }].concat(vg.map(function (x) {
        var c = per[String(x.name)];
        return { name: x.name, kind: x.kind, topics: x.topics, count: c ? c.n : 0 };
      }));
    }
    function build(keep) {
      var h = app.hidden();
      groups = countedGroups(h);
      var prev = cats.current();
      var idx = 0, same = false;
      if (keep && prev) for (var i = 0; i < groups.length; i++) if (groups[i].name === prev.name) { idx = i; same = true; }
      cats.setItems(groups, idx);
      fill(same);
    }
    // Options: Sort, then each filter the current category has enough data for, then Clear.
    function options() {
      flushFill();
      var fc = lensFacets(cats.current() || { name: '' }, lensOpts());
      var g = cats.current();
      var items = [{ label: t('search.inCategory', { c: g ? g.name : '' }), value: 'search' }];
      if (query) items.push({ label: t('search.clearCategory'), value: 'clearsearch' });
      items.push({ label: t('common.sort', { s: t('sort.' + sort) }), value: 'sort' });
      FILTERS.forEach(function (k) {
        if (fc.filters[k] || filt[k]) items.push({ label: t('filter.row', { k: t('filter.' + k), v: filt[k] ? filterValue(k, filt[k]) : t('filter.any') }), value: k });
      });
      if (anyFilter()) items.push({ label: t('filter.clear'), value: 'clear' });
      // Movie Night (lane E3, js/core/movienight.js): the last row, so no existing row moves. Movies only,
      // and only when the library has any (no row that leads to an empty answer).
      if (kind === 'movie' && ITV.movieNightUI && app.catalog.kinds.movie.length) items.push({ label: t('mn.entry'), value: 'movienight' });
      UI.menu({ title: t('browse.options'), items: items, onPick: function (it) {
        if (it.value === 'movienight') { setTimeout(function () { ITV.movieNightUI.open(app); }, 0); return; }
        if (it.value === 'search') { setTimeout(askSearch, 0); return; }
        if (it.value === 'clearsearch') { query = ''; queryGroup = null; fill(); return; }
        if (it.value === 'clear') { clearFilters(); fill(); return; }
        setTimeout(function () { it.value === 'sort' ? sortMenu(fc) : filterMenu(it.value, fc); }, 0);
      } });
    }
    function askSearch() {
      flushFill();
      var g = cats.current(); if (!g) return;
      UI.prompt({ title: t('search.inCategory', { c: g.name }), value: query, onDone: function (v) {
        query = String(v || '').trim(); queryGroup = query ? g.name : null; fill();
        if (grid.items.length) setZone('grid');
      } });
    }
    function sortMenu(fc) {
      var list = fc.sorts.slice();
      if (list.indexOf(sort) < 0) list.push(sort);
      UI.menu({ title: t('hint.sort'), items: list.map(function (s) { return { label: t('sort.' + s), value: s, active: s === sort }; }),
        onPick: function (it) { sort = it.value; fill(); } });
    }
    function filterMenu(k, fc) {
      var vals = (fc.filters[k] || []).map(function (v) { return { label: filterValue(k, v.value) + '  (' + v.count + ')', value: v.value, active: filt[k] === v.value }; });
      if (filt[k] && !vals.some(function (v) { return v.active; })) vals.unshift({ label: filterValue(k, filt[k]), value: filt[k], active: true });
      UI.menu({ title: t('filter.' + k), items: [{ label: t('filter.any'), value: '', active: !filt[k] }].concat(vals),
        onPick: function (it) {
          setFilter(k, it.value);
          chipSaved = null; chipSavedHistory = null; // the viewer chose these filters: they stay
          fill();
        } });
    }
    return {
      el: el,
      enter: function (p, isBack) {
        lensCache = null; // enrichment / watched state may have moved while this screen was away
        // A genre chip on Home (round 9) opens All with only that genre filter, for this visit: the viewer's
        // own filters are put aside and come back on the next visit without a chip.
        if (!isBack) { query = ''; queryGroup = null; }
        if (!isBack && p && p.genre) {
          if (!chipSaved) { chipSaved = filt; chipSavedHistory = lensHistory; }
          filt = { genre: p.genre }; lensHistory = ['genre']; delete p.genre; build(false); setZone(grid.items.length ? 'grid' : 'cats'); stale = false; return;
        }
        if (!isBack && chipSaved) { filt = chipSaved; lensHistory = chipSavedHistory || []; chipSaved = null; chipSavedHistory = null; }
        if (!isBack) { build(false); setZone('cats'); }
        else if (stale) { build(true); setZone(zone); }
        else { fill(true); setZone(zone); }
        stale = false;
      },
      leave: function () { grid.haloOff(); bgArt.stop(); bgAtm.stop(); clearTimeout(bgClearTimer); },
      // Ambient idle (js/core/ambient.js): the grid's title and its artwork.
      ambientInfo: function () {
        var it = grid.current();
        if (!it) return null;
        return { art: ITV.homeart.artFor(it), title: D.title(it), sub: '' };
      },
      // A hidden screen rebuilds when it is next entered; sorting 50k titles while invisible is wasted work.
      dataChanged: function () { lensCache = null; if (!el.className.match(/hidden/)) build(true); else stale = true; },
      focus: function () { setZone(zone); },
      blur: function () {
        cats.setFocused(false); grid.setFocused(false); optBtn.className = 'btn browse-opts';
        for (var i = 0; i < lensTrack.childNodes.length; i++) {
          lensTrack.childNodes[i].className = lensTrack.childNodes[i].className.replace(/ focused/g, '');
        }
      },
      key: function (k) {
        if (k === 'GREEN') { askSearch(); return true; }
        if (k === 'BACK' && query && zone !== 'opts') { query = ''; queryGroup = null; fill(); return true; }
        // Back removes the last lens before it leaves the screen (one step out at a time, like a
        // layer). From Sort & filter it first returns to where the viewer was, as before.
        if (k === 'BACK' && zone !== 'opts' && CAT.popLens(filt, lensHistory)) { chipSaved = null; chipSavedHistory = null; fill(true); return true; }
        if (k === 'RED') { options(); return true; }
        if (zone === 'opts') {
          if (k === 'OK') { options(); return true; }
          if (k === 'DOWN' || k === 'BACK') { setZone(prevZone === 'grid' && grid.items.length ? 'grid' : prevZone === 'lens' && lensList.length ? 'lens' : 'cats'); return true; }
          if (UI.hdir(k) < 0) { setZone('cats'); return false; } // on to the rail, like the list
          return true;
        }
        if (zone === 'lens') {
          var d = UI.hdir(k);
          if (d) {
            var next = lensI + d;
            if (next < 0) { setZone('cats'); return true; } // before the first chip: the categories
            if (next < lensList.length) { lensI = next; renderLens(grid.items.length); setZone('lens'); }
            return true;
          }
          if (k === 'OK') { cycleChip(); return true; }
          if (k === 'DOWN') { if (grid.items.length) setZone('grid'); return true; }
          if (k === 'UP') { setZone('opts'); return true; }
          if (k === 'BACK') { setZone(grid.items.length ? 'grid' : 'cats'); return true; }
          return false;
        }
        if (zone === 'cats') {
          if (UI.hdir(k) > 0) { flushFill(); if (grid.items.length) setZone('grid'); else if (lensList.length) setZone('lens'); return true; }
          if (k === 'UP' && cats.i === 0) { setZone('opts'); return true; }
          return cats.key(k);
        }
        var it = grid.current();
        if (cardKey(app, k, it)) { grid.setItems(grid.items, true); return true; }
        // Up from the first row reaches the lens bar (Sort & filter when no lens has data).
        if (k === 'UP' && grid.i < grid.cols) { setZone(lensList.length ? 'lens' : 'opts'); return true; }
        if (grid.key(k)) return true;
        if (UI.hdir(k) < 0 || k === 'BACK') { setZone('cats'); return true; }
        return k === 'UP';
      },
      click: function (tg) {
        var n = tg; while (n && n !== el) {
          if (n === optBtn) { if (UI.pointer.hovering) { setZone('opts'); return true; } setZone('opts'); options(); return true; }
          if (n.getAttribute && n.getAttribute('data-lens')) {
            lensI = lensList.indexOf(n.getAttribute('data-lens'));
            if (UI.pointer.hovering) { setZone('lens'); return true; }
            setZone('lens'); cycleChip(); return true;
          }
          if (n === catEl) { setZone('cats'); return cats.click(tg); } if (n === gridWrap) { setZone('grid'); return grid.click(tg); } n = n.parentNode;
        }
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
      out.push({ id: progId(ch, r.prog), kind: 'live', title: r.prog.title, logo: ch.logo, num: ch.num, _ch: ch, _prog: r.prog });
    });
    return out;
  }
  function onTvSub(it) {
    var p = it._prog, now = Date.now();
    return (p.start <= now ? t('hint.now') : U.formatTime(p.start)) + '  \u00B7  ' + it._ch.title;
  }

  ITV.screens.search = function (app) {
    // Lane G2: the metadata copies field matches read are folded in idle slices only after the first visit here.
    if (app.searchOpened) app.searchOpened();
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
    el.appendChild(D.hintsFor('search'));
    var zone = 'kb', stale = false;
    var rows = new UI.Rows(rowsEl, { lib: app.lib, haloState: haloState(app, el), onSelect: function (it) { app.openItem(it); } });
    var run = U.debounce(function (q) {
      // Typo tolerance is always on (ranked after exact matches); Arabic <-> Latin spelling is a setting.
      // Lane G2 (js/core/searchq.js): the title search stays first and unchanged; a query with words it can read
      // reliably (kind, genre, language, year, decade, "under 90 minutes") adds "Other matches", each with its reason.
      var lib = app.lib, I = ITV.i18n, SQ = ITV.searchq;
      var r = SQ.run(app.catalog, q, { limit: 300, hidden: app.hidden(), translit: !!lib.pref('searchTranslit'),
        prefer: function (g) { return lib.versionFor(g); }, maxYear: new Date().getFullYear() + 1 });
      var res = r.items.slice(0, r.titleCount), more = r.items.slice(r.titleCount);
      var why = function (map) { return function (it) { return SQ.whyText(map[it.id], I); }; };
      var said = r.understood.length ? SQ.understood(r.understood, I) : '';
      var onTv = onTvItems(app, q);
      var live = [], mov = [], ser = [];
      res.forEach(function (it) { (it.kind === 'live' ? live : it.kind === 'movie' ? mov : ser).push(it); });
      var list = [
        { id: 'l', title: t('nav.live'), type: 'wide', items: live, sub: function (it) { return app.subtitleFor(it); } },
        { id: 'm', title: t('nav.movies'), type: 'poster', items: mov },
        { id: 's', title: t('nav.series'), type: 'poster', items: ser },
        { id: 'x', title: said ? t('search.moreFor', { c: said }) : t('search.more'), type: 'poster', items: more, sub: why(r.why) }
      ];
      r.relax.forEach(function (x, i) {
        list.push({ id: 'r' + i, title: t('search.without', { c: SQ.conLabel(x.drop, I) }), type: 'poster', items: x.items, sub: why(x.why) });
      });
      list.push({ id: 'tv', title: t('search.onTv'), type: 'wide', items: onTv, sub: onTvSub,
        onSelect: function (it) { ITV.programmeCard(app, it._ch, it._prog, { context: app.visibleLive(), onChange: function () { rows.refreshCards(); } }); } });
      rows.setRows(list);
      var notes = [];
      if (r.unknownLen) notes.push(t('search.unknownLen', { c: I.plural('common.items', r.unknownLen) }));
      r.genreMissing.forEach(function (g) { notes.push(t('search.genreMissing', { c: g })); });
      var head;
      if (!q) head = t('search.hint');
      else if (r.items.length || onTv.length) head = said ? t('search.understood', { c: said }) : '';
      else if (said) head = t('search.noneAll', { c: said }) + (r.relax.length ? ' ' + t('search.tryWithout') : '');
      else head = t('search.none', { q: q });
      msg.textContent = q ? [head].concat(notes).filter(Boolean).join(' ') : head;
      D.dirAuto(msg, msg.textContent);
    }, 300);
    // EXPERIMENTAL voice search (Settings > Experimental, off by default): the Voice key exists only
    // where the engine offers speech recognition (js/core/voice.js); elsewhere it is simply absent.
    // One press, one phrase: the transcript replaces the field and runs the same search as typing,
    // then focus moves to the results like a companion submit.
    var voice = null;
    function voiceToggle() {
      if (voice && voice.listening) { voice.stop(); return; }
      voice = new ITV.voice.Session(root, {
        lang: ITV.voice.langFor(ITV.i18n.current()),
        onText: function (text) {
          kb.setText(text); field.textContent = kb.text; D.dirAuto(field, kb.text); run(kb.text);
          setTimeout(function () { if (!rows.isEmpty()) setZone('rows'); }, 400);
        },
        onError: function (kind) {
          app.toast(t(kind === 'denied' ? 'search.voiceDenied' : kind === 'none' ? 'search.voiceNone' : 'search.voiceFailed'));
        },
        onEnd: function () { kb.setVoiceBusy(false); }
      });
      if (voice.start()) kb.setVoiceBusy(true);
    }
    var kb = new UI.Keyboard(kbEl, { layout: ITV.i18n.current() === 'ar' ? 'ar' : 'en',
      voice: ITV.voice.shouldShow(app.lib.pref('voiceSearch'), root), onVoice: voiceToggle,
      onChange: function (txt) { field.textContent = txt; D.dirAuto(field, txt); run(txt); } });
    function setZone(z) { zone = z; kb.setFocused(z === 'kb'); rows.setFocused(z === 'rows'); }
    // Physical keyboards (desktop, some remotes) type directly.
    document.addEventListener('keypress', function (e) {
      if (zone !== 'kb' || el.className.match(/hidden/) || !e.charCode || e.charCode < 32) return;
      kb.setText(kb.text + String.fromCharCode(e.charCode)); field.textContent = kb.text; run(kb.text);
    });
    return {
      el: el, guideAware: true,
      enter: function (p, isBack) {
        // The experiment may have been switched since this screen was built: re-check on every entry.
        kb.o.voice = ITV.voice.shouldShow(app.lib.pref('voiceSearch'), root);
        if ((!isBack || stale) && kb.text) run(kb.text); stale = false; setZone(isBack && !rows.isEmpty() ? 'rows' : 'kb');
      },
      focus: function () { setZone(zone); },
      leave: function () { rows.haloOff(); },
      blur: function () { if (voice) voice.stop(); kb.setFocused(false); rows.setFocused(false); },
      dataChanged: function () { if (!el.className.match(/hidden/)) run(kb.text); else stale = true; },
      // Phone companion: the search field is this screen's text field; text from the phone replaces it (submit
      // moves to the results once they are there, like pressing Right after typing).
      companionField: function () {
        return { kind: 'search', secret: false, apply: function (s, submit) {
          kb.setText(String(s).slice(0, 200)); field.textContent = kb.text; D.dirAuto(field, kb.text); run(kb.text);
          if (zone !== 'kb') setZone('kb');
          if (submit) setTimeout(function () { if (!rows.isEmpty()) setZone('rows'); }, 400);
        } };
      },
      helpBlocked: function () { return !!(voice && voice.listening); },
      key: function (k) {
        // Back while listening only stops listening; it does not leave Search.
        if (k === 'BACK' && voice && voice.listening) { voice.stop(); return true; }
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
