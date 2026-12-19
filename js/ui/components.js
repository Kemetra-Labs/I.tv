/*
 * Remote-friendly building blocks. Each keeps its own focus index and renders only what is visible,
 * so a 50,000-item category costs the same DOM as a 20-item one.
 * key(k) returns true when handled; false lets the parent move focus elsewhere (e.g. to the nav rail).
 */
(function (root) {
  'use strict';
  var ITV = root.ITV, U = ITV.util, D = ITV.dom, IQ = ITV.imgqueue, RH = ITV.rhythm, PH = ITV.posterhalo, FC = ITV.focuscard;
  function rtl() { return ITV.i18n.rtl(); }
  // Set while a pointer hover (Magic Remote) is dispatched: click() then only moves focus, so one
  // press on the focused item selects it, as LG's pointer convention expects.
  var pointer = { hovering: false, moved: 0, x: -1, y: -1 };
  // A hover counts only right after the pointer really moved: Chromium also fires mouseover when
  // content scrolls under a resting (or hidden) pointer, which must not steal remote focus.
  pointer.recent = function () { return Date.now() - pointer.moved < 1500; };
  if (typeof document !== 'undefined') document.addEventListener('mousemove', function (e) {
    if (e.clientX === pointer.x && e.clientY === pointer.y) return;
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.moved = Date.now();
  }, true);
  function selectOrFocus(self) { return pointer.hovering ? true : self.key('OK'); }
  // +1 / -1 for the horizontal direction a key means, respecting RTL layouts.
  function hdir(k) { if (k !== 'LEFT' && k !== 'RIGHT') return 0; var d = k === 'RIGHT' ? 1 : -1; return rtl() ? -d : d; }

  /* ---------------- Chase scrolling («إيقاع الريموت», js/core/rhythm.js) ----------------
   * Logical focus is immediate: key() moves the index and the focus ring in the same
   * press, exactly as before. Only the visual offset (a strip, a track) chases its
   * target on one rAF loop per component, with exponential damping: re-targeting
   * moves the goal, nothing queues, and the offset can never overshoot. Calm presses
   * glide with a heavy tau; rapid presses / key repeat become a fast belt -- the
   * container gains .belt (css drops the card zoom), artwork for passing cards is
   * demoted to the off-screen tier, and onFocus carries meta.belt so the hero stops
   * chasing passers-by. When the belt ends and the offset has settled, onSettle
   * fires once: decorations and artwork tiers come back and the hero is shown for
   * the title the viewer actually stopped on. Rebuilds, pointer clicks and Reduce
   * motion snap instantly (content never slides under a resting pointer), as does
   * an engine without rAF. */
  var rafFn = root.requestAnimationFrame || root.webkitRequestAnimationFrame || null;
  var cancelRafFn = root.cancelAnimationFrame || root.webkitCancelAnimationFrame || null;
  function reducedMotion(o) {
    if (o && o.reducedMotion) return !!o.reducedMotion();
    return typeof document !== 'undefined' && !!document.body &&
      /\breduce-motion\b/.test(document.body.className || '');
  }
  function setTransform(el, x, y) {
    var v = 'translate(' + (Math.round(x * 100) / 100) + 'px,' + (Math.round(y * 100) / 100) + 'px)';
    el.style.transform = v;
    el.style.webkitTransform = v;
  }
  function ChaseDriver(el, opts, onSettle) {
    this.el = el; this.o = opts || {}; this.onSettle = onSettle;
    this.rhythm = new RH.Rhythm();
    this.channels = [];
    this.meta = { mode: 'calm', belt: false, tau: RH.CALM_TAU_MS, interval: 0, streak: 0 };
    this.rafId = null; this.lastT = 0; this.timer = null; this.wasBelt = false;
  }
  ChaseDriver.prototype.channel = function (apply) {
    var ch = { chase: new RH.Chase(0), apply: apply, applied: null };
    this.channels.push(ch);
    return ch;
  };
  ChaseDriver.prototype.drop = function (ch) {
    var i = this.channels.indexOf(ch);
    if (i >= 0) this.channels.splice(i, 1);
  };
  ChaseDriver.prototype.instant = function () { return !rafFn || reducedMotion(this.o); };
  ChaseDriver.prototype.belt = function () { return !this.instant() && this.rhythm.beltAt(Date.now()); };
  ChaseDriver.prototype.setBeltClass = function (on) {
    this.el.className = this.el.className.replace(/ ?\bbelt\b/g, '') + (on ? ' belt' : '');
  };
  // One successful focus move. Returns the meta handed to onFocus.
  ChaseDriver.prototype.press = function (dirKey) {
    if (this.instant()) { this.reset(); return this.meta; }
    this.meta = this.rhythm.note(Date.now(), dirKey);
    if (this.meta.belt) this.wasBelt = true;
    this.setBeltClass(this.meta.belt);
    this.armSettle();
    return this.meta;
  };
  ChaseDriver.prototype.move = function (ch, target, instant) {
    if (instant || this.instant()) {
      ch.chase.snap(target);
      if (ch.applied !== ch.chase.pos) { ch.applied = ch.chase.pos; ch.apply(ch.chase.pos); }
      return;
    }
    ch.chase.retarget(target, this.rhythm.tau);
    if (!ch.chase.settled()) this.startLoop();
  };
  ChaseDriver.prototype.allSettled = function () {
    for (var i = 0; i < this.channels.length; i++) if (!this.channels[i].chase.settled()) return false;
    return true;
  };
  ChaseDriver.prototype.startLoop = function () {
    if (this.rafId != null || !rafFn) return;
    var self = this;
    var step = function (t) {
      self.rafId = null;
      var now = typeof t === 'number' ? t : Date.now();
      var dt = self.lastT ? now - self.lastT : 1000 / 60;
      self.lastT = now;
      for (var i = 0; i < self.channels.length; i++) {
        var ch = self.channels[i];
        if (ch.chase.settled()) continue;
        ch.chase.step(dt);
        if (ch.applied !== ch.chase.pos) { ch.applied = ch.chase.pos; ch.apply(ch.chase.pos); }
      }
      if (!self.allSettled()) { self.rafId = rafFn.call(root, step); return; }
      self.lastT = 0;
      self.maybeSettle();
    };
    this.rafId = rafFn.call(root, step);
  };
  // The belt is over when presses stop AND the offset has landed; whichever
  // happens second fires onSettle, exactly once per belt.
  ChaseDriver.prototype.armSettle = function () {
    if (!this.wasBelt) return;
    if (this.timer != null) clearTimeout(this.timer);
    var self = this;
    var wait = Math.max(30, RH.BELT_EXIT_MS + 20 - (Date.now() - this.rhythm.last));
    this.timer = setTimeout(function () { self.timer = null; self.maybeSettle(); }, wait);
  };
  ChaseDriver.prototype.maybeSettle = function () {
    if (!this.wasBelt) return;
    if (this.rhythm.beltAt(Date.now())) { this.armSettle(); return; }
    if (!this.allSettled()) {
      if (this.timer != null) clearTimeout(this.timer);
      var self = this;
      this.timer = setTimeout(function () { self.timer = null; self.maybeSettle(); }, 50);
      return;
    }
    this.wasBelt = false;
    this.setBeltClass(false);
    this.rhythm.reset();
    this.meta = { mode: 'calm', belt: false, tau: RH.CALM_TAU_MS, interval: 0, streak: 0 };
    if (this.onSettle) this.onSettle();
  };
  // A rebuild / pointer jump / Reduce motion: no chase, no belt, no settle
  // callback (the caller shows the current title itself).
  ChaseDriver.prototype.reset = function () {
    if (this.rafId != null && cancelRafFn) cancelRafFn.call(root, this.rafId);
    this.rafId = null; this.lastT = 0;
    if (this.timer != null) clearTimeout(this.timer);
    this.timer = null;
    this.wasBelt = false;
    this.rhythm.reset();
    this.meta = { mode: 'calm', belt: false, tau: RH.CALM_TAU_MS, interval: 0, streak: 0 };
    this.setBeltClass(false);
  };
  /* ---------------- Poster halo wiring (js/core/posterhalo.js) ---------------- */
  // One controller per Rows / Grid. opts.haloState() reports the guards (modern tier,
  // High contrast, cinema, Reduce motion, live background); without it there is no halo
  // at all, so a component built without the wiring stays exactly as it was. A guard
  // read must never break navigation: any failure simply means no halo.
  function makeHalo(opts) {
    if (!PH || !opts || !opts.haloState) return null;
    return new PH.Controller({
      show: function (card) { D.showHalo(card); },
      hide: function (card, now) { D.hideHalo(card, now); },
      ready: function (card) { return D.haloReady(card); }
    });
  }
  function haloAllowed(opts, item, card) {
    if (!item || !card || !card._haloArt || !PH.eligibleKind(item.kind)) return false;
    try { return PH.enabled(opts.haloState()); } catch (e) { return false; }
  }

  /* ---------------- Expanding focus card wiring (js/core/focuscard.js) ----------------
   * One controller per Rows / Grid, beside the halo and on the same guards
   * (opts.haloState), plus the belt and any open dialog. The halo glows first
   * (400 ms); the expansion settles later (550 ms) and replaces the halo on that
   * card while it is open (show fades the halo out, syncHalo keeps it off the
   * expanded key), so one card never carries two decorative rasters. Collapse is
   * immediate on any focus move, belt, dialog, blur or leave. The payload is
   * {key, card, item, origin, neighbors: [{card, px}], sig}; content is read fresh
   * at show time from the item (provider fields or existing enrichment only), and
   * a content change under a shown expansion (Focus Preview landed) redraws the
   * panel in place. Every Rows / Grid registers here so opening a dialog can
   * collapse whatever is expanded behind it; closing one re-syncs the resting
   * card, which re-settles like a fresh rest. */
  var expanders = [];
  function eachExpander(method) { expanders.forEach(function (e) { e[method](); }); }
  function collapseExpansions() { eachExpander('expandOff'); }
  function resyncExpansions() { eachExpander('syncHalo'); }
  function expandContent(item) {
    if (!FC || !item) return null;
    var plot = ITV.tmdb ? ITV.tmdb.plotFor(item, ITV.i18n.current()) : item.plot;
    return FC.content(item, plot);
  }
  function expandAllowed(owner, item, card, type) {
    if (!FC || !item || !card || (type !== 'poster' && type !== 'wide')) return false;
    if (!expandContent(item)) return false; // nothing real to show: never grow an empty panel
    try {
      var st = owner.o.haloState();
      st.belt = owner.motion.belt();
      st.modal = isOpen();
      return FC.enabled(st);
    } catch (e) { return false; }
  }
  function makeExpand(owner) {
    if (!FC || !owner.o.haloState) return null;
    return new FC.Controller({
      show: function (p) {
        D.showExpand(p.card, expandContent(p.item), p.origin, D.title(p.item));
        p.neighbors.forEach(function (n) { D.shiftCard(n.card, n.px); });
        // The expansion replaces the halo on this card while it is open.
        if (owner.halo) owner.halo.focus(p.key, p.card, false);
      },
      hide: function (p) {
        D.hideExpand(p.card);
        p.neighbors.forEach(function (n) { D.shiftCard(n.card, null); });
      }
    });
  }
  // Neighbour payloads around a focused index: cardsOf(idx) -> card or null,
  // sameLine(idx) keeps grid neighbours in the focused row.
  function neighborPayloads(cardsOf, focusIdx, sameLine) {
    if (!FC) return [];
    var out = [];
    [-2, -1, 1, 2].forEach(function (d) {
      var idx = focusIdx + d, card = sameLine(idx) ? cardsOf(idx) : null;
      if (card) out.push({ card: card, px: (d < 0 ? -1 : 1) * FC.shiftFor(d) * (rtl() ? -1 : 1) });
    });
    return out;
  }
  // One payload object per (key, card): re-renders hand the controller the same
  // object, so a shown expansion is kept, never transferred per render. A rebuilt
  // card is a new payload, which the controller transfers onto at once.
  function stablePayload(owner, key, card, item, origin, neighbors) {
    var p = owner._ep;
    if (!p || p.key !== key || p.card !== card) p = owner._ep = { key: key, card: card };
    p.item = item; p.origin = origin; p.neighbors = neighbors; p.sig = contentSig(item);
    return p;
  }
  function contentSig(item) {
    var c = expandContent(item);
    return c ? c.backdrop + '|' + c.rating + '|' + c.year + '|' + c.plot : '';
  }
  // Shared sync tail: hand the focused card to the expansion controller, then to
  // the halo (kept off the expanded key). A shown expansion whose content changed
  // under it (enrichment landed) redraws its panel without re-settling.
  function syncDecor(owner, key, payload, allowed, haloOk) {
    if (owner.expand) {
      var was = owner.expand.shown(key);
      owner.expand.focus(key, payload, allowed);
      if (was && owner.expand.shown(key) && payload.sig !== owner._expandSig) {
        D.showExpand(payload.card, expandContent(payload.item), payload.origin, D.title(payload.item));
      }
      owner._expandSig = payload.sig;
    }
    if (owner.halo) owner.halo.focus(key, payload.card, haloOk && !(owner.expand && owner.expand.shown(key)));
  }
  // The whole sync, shared by Rows and Grid: readiness, payload, both controllers.
  function syncDecorFor(owner, key, item, card, type, col, cols, neighbors) {
    if (!decorReady(owner, item, card)) return;
    var payload = stablePayload(owner, key, card, item,
      FC ? FC.originFor(col, cols, rtl()) : 'center', FC ? neighbors : []);
    syncDecor(owner, key, payload, expandAllowed(owner, item, card, type), haloAllowed(owner.o, item, card));
  }
  // One halo + one expanding-card controller per Rows / Grid, registered for
  // dialog collapse; the shared sync head and the shared off switches.
  function attachDecor(owner) {
    owner.halo = makeHalo(owner.o);
    owner.expand = makeExpand(owner);
    if (owner.expand) expanders.push(owner);
  }
  function decorReady(owner, item, card) {
    if (!owner.halo && !owner.expand) return false;
    if (!owner.focused || !item || !card) { owner.haloOff(); return false; }
    return true;
  }
  function decorOff() { if (this.halo) this.halo.off(); this.expandOff(); }
  function expandOff() { if (this.expand) this.expand.off(); }

  /* ---------------- Rows: vertical stack of horizontal card strips ---------------- */
  // 'chip': short text tiles (round 9: recommended genres). 'top10': huge rank numeral + poster
  // (creative-motion council idea 7; the card itself is drawn by the row's render, screens-browse).
  var ROW_H = { poster: 540, wide: 400, chip: 190, top10: 540 };
  var PITCH = { poster: 272, wide: 420, chip: 340, top10: 384 };
  var WIN_BEFORE = 4, WIN_AFTER = 9;

  function Rows(el, opts) {
    this.el = el;
    this.o = opts || {};
    this.rows = [];
    this.r = 0;
    this.focused = false;
    this.track = D.h('div', 'rows-track');
    el.appendChild(this.track);
    this.rowEls = {};
    var self = this;
    this.motion = new ChaseDriver(el, this.o, function () {
      self.render(true); // artwork tiers come back for the title stopped on
      if (self.o.onSettle) self.o.onSettle(self.current(), self.rows[self.r]);
    });
    this.trackCh = this.motion.channel(function (y) { setTransform(self.track, 0, y); });
    attachDecor(this);
  }
  Rows.prototype.dropRowEls = function () {
    for (var k in this.rowEls) if (this.rowEls.hasOwnProperty(k)) this.motion.drop(this.rowEls[k].ch);
    this.rowEls = {};
  };
  // After the focused row renders: tell the halo and the expanding card where
  // focus rests (idempotent, so re-renders and background rebuilds never restart
  // either settle).
  Rows.prototype.syncHalo = function () {
    var row = this.rows[this.r], re = this.rowEls[this.r];
    var item = row && row.items[row.c], card = re && re.cards[row.c];
    if (!item || !card) { decorReady(this, item, card); return; }
    syncDecorFor(this, row.id + '|' + item.id, item, card, row.type || 'poster', row.c, row.items.length,
      neighborPayloads(function (idx) { return re.cards[idx] || null; }, row.c, function () { return true; }));
  };
  // Leave / live background: both decorations off at once.
  Rows.prototype.haloOff = decorOff;
  Rows.prototype.expandOff = expandOff;

  // rows: [{id, title, items, type:'poster'|'wide', sub(item), progress(item) (optional override; cards read
  // their own progress from lib by default), onSelect(item, i), onKey(k, item, i), focusId}]
  Rows.prototype.setRows = function (rows, keepFocus) {
    var prevId = this.rows[this.r] && this.rows[this.r].id, prevC = {}, prevR = this.r, found = false;
    // Round 11: a background update keeps focus on the same title (by id) when its row still has it.
    var prevItem = keepFocus ? this.current() : null, prevItemId = prevItem && prevItem.id;
    this.rows.forEach(function (r) { prevC[r.id] = r.c; });
    this.rows = rows.filter(function (r) { return r.items && r.items.length; });
    this.r = 0;
    for (var i = 0; i < this.rows.length; i++) {
      var row = this.rows[i];
      row.c = keepFocus && prevC[row.id] != null ? U.clamp(prevC[row.id], 0, row.items.length - 1) : 0;
      if (keepFocus && row.id === prevId) {
        this.r = i; found = true;
        if (prevItemId != null) for (var m = 0; m < row.items.length; m++) if (row.items[m] && row.items[m].id === prevItemId) { row.c = m; break; }
      }
      // A row may name the card to focus (its items moved: e.g. a chip row that gained an "All" chip).
      if (row.focusId != null) for (var f = 0; f < row.items.length; f++) if (row.items[f] && row.items[f].id === row.focusId) { row.c = f; break; }
    }
    // The focused row went away (e.g. Home's Sports row, rebuilt in the background): stay at the same height,
    // not the top, and remember it: when it comes back before the viewer moves, the focus returns to it.
    var lost = this.lost;
    if (keepFocus && !found && prevId != null) {
      if (this.rows.length) this.r = U.clamp(prevR, 0, this.rows.length - 1);
      this.lost = { id: lost ? lost.id : prevId, item: lost ? lost.item : prevItemId };
    } else if (keepFocus && lost) {
      // Still away (another background build first): keep waiting for it.
      for (var q = 0; q < this.rows.length; q++) if (this.rows[q].id === lost.id) {
        this.r = q; this.lost = null;
        for (var n = 0; lost.item != null && n < this.rows[q].items.length; n++) if (this.rows[q].items[n] && this.rows[q].items[n].id === lost.item) { this.rows[q].c = n; break; }
        break;
      }
    } else this.lost = null;
    var top = 0;
    for (var j = 0; j < this.rows.length; j++) { this.rows[j].top = top; top += ROW_H[this.rows[j].type || 'poster']; }
    D.release(this.track); // waiting artwork of the old rows never starts
    D.clear(this.track);
    this.dropRowEls();
    this.motion.reset(); // a rebuild teleports: no chase across different rows
    this.render(true);
  };

  Rows.prototype.isEmpty = function () { return !this.rows.length; };
  Rows.prototype.current = function () { var row = this.rows[this.r]; return row ? row.items[row.c] : null; };

  // instant: snap the offsets (rebuild, pointer, focus returning); otherwise
  // they chase the logical focus (see ChaseDriver). 2D transforms only: a GPU
  // layer exists only while the chase runs (3D ones kept ~30 layers alive).
  Rows.prototype.render = function (instant) {
    var lo = Math.max(0, this.r - 1), hi = Math.min(this.rows.length - 1, this.r + 3);
    for (var key in this.rowEls) if (this.rowEls.hasOwnProperty(key)) {
      var idx = +key;
      if (idx < lo || idx > hi) { D.release(this.rowEls[key].el); this.track.removeChild(this.rowEls[key].el); this.motion.drop(this.rowEls[key].ch); delete this.rowEls[key]; }
    }
    for (var i = lo; i <= hi; i++) this.renderRow(i, instant);
    var row = this.rows[this.r];
    this.motion.move(this.trackCh, row ? -row.top : 0, instant);
  };

  // Artwork tier for a card (js/core/imgqueue.js): the focused card and the visible span of
  // the focused and next rows first, the cards just past the edges next, the rest of the
  // virtualized window last. Recomputed on every render, so waiting loads follow focus.
  Rows.prototype.artPriority = function (i, c, sc, type) {
    // On the belt every passing card is off-screen tier: no artwork settling
    // is started for titles the viewer is only flying past. The settle
    // re-render promotes the title actually stopped on.
    if (this.motion.belt()) return IQ.OFFSCREEN;
    var vis = type === 'wide' || type === 'top10' ? 4 : type === 'chip' ? 5 : 6; // cards across the 1920 frame
    if (i === this.r && c === this.rows[i].c) return IQ.FOCUSED;
    if ((i === this.r || i === this.r + 1) && c >= sc && c < sc + vis) return IQ.FOCUSED;
    if (i >= this.r - 1 && i <= this.r + 2 && c >= sc - 2 && c < sc + vis + 2) return IQ.NEXT;
    return IQ.OFFSCREEN;
  };

  Rows.prototype.renderRow = function (i, instant) {
    var row = this.rows[i], type = row.type || 'poster', pitch = PITCH[type];
    var re = this.rowEls[i], fresh = !re;
    if (!re) {
      var el = D.h('div', 'row row-' + type);
      el.style.top = row.top + 'px';
      el.appendChild(D.dirAuto(D.h('div', 'row-title', row.title), row.title));
      var strip = D.h('div', 'strip');
      el.appendChild(strip);
      this.track.appendChild(el);
      re = this.rowEls[i] = { el: el, strip: strip, cards: {} };
      re.ch = this.motion.channel(function (x) { setTransform(strip, x, 0); });
    }
    var sc = row.sc != null ? row.sc : Math.max(0, row.c - 1); // a pointer focus keeps the strip where it is
    var lo = Math.max(0, Math.min(row.c, sc) - WIN_BEFORE), hi = Math.min(row.items.length - 1, Math.max(row.c, sc + 1) + WIN_AFTER);
    for (var k in re.cards) if (re.cards.hasOwnProperty(k) && (+k < lo || +k > hi)) { D.release(re.cards[k]); re.strip.removeChild(re.cards[k]); delete re.cards[k]; }
    var side = rtl() ? 'right' : 'left';
    for (var c = lo; c <= hi; c++) {
      if (!re.cards[c]) {
        var item = row.items[c];
        var card = row.render ? row.render(item, c, this.artPriority(i, c, sc, type)) : D.card(item, { wide: type === 'wide', lib: this.o.lib, subtitle: row.sub ? row.sub(item) : '', progress: row.progress ? row.progress(item) : null, priority: this.artPriority(i, c, sc, type) });
        card.style[side] = (c * pitch) + 'px';
        card.setAttribute('data-c', c);
        // The true place in the row (the drawn window is smaller): the reading bar / screen readers.
        card.setAttribute('aria-posinset', c + 1); card.setAttribute('aria-setsize', row.items.length);
        re.cards[c] = card;
        re.strip.appendChild(card);
      }
      D.setArtPriority(re.cards[c], this.artPriority(i, c, sc, type));
      re.cards[c].className = re.cards[c].className.replace(/ focused/g, '') + (this.focused && i === this.r && c === row.c ? ' focused' : '');
    }
    // RTL: cards anchor to the right and the strip chases a positive offset;
    // the sign lives in the target, the damping itself is direction-blind.
    var shift = sc * pitch * (rtl() ? 1 : -1);
    this.motion.move(re.ch, shift, instant || fresh); // a row entering the window starts landed
    re.el.className = 'row row-' + type + (i === this.r && this.focused ? ' row-active' : '');
    if (i === this.r) this.syncHalo();
  };

  Rows.prototype.setFocused = function (f) { this.focused = f; if (this.rows.length) this.render(true); else this.haloOff(); };

  Rows.prototype.key = function (k) {
    this.lost = null; // the viewer moved: a row that comes back later does not take the focus
    var row = this.rows[this.r];
    if (!row) return false;
    var d = hdir(k);
    if (d) {
      var c = row.c + d;
      if (c < 0 || c >= row.items.length) return d < 0 ? false : true;
      row.c = c; row.sc = null; this.motion.press(k); this.renderRow(this.r); this.notify();
      return true;
    }
    if (k === 'UP' || k === 'DOWN') {
      var r = this.r + (k === 'DOWN' ? 1 : -1);
      if (r < 0 || r >= this.rows.length) return k === 'DOWN';
      this.r = r; this.motion.press(k); this.render(); this.notify();
      return true;
    }
    var item = row.items[row.c];
    if (row.onKey && row.onKey(k, item, row.c)) return true;
    if (k === 'OK' && row.onSelect) { row.onSelect(item, row.c); return true; }
    if (k === 'OK' && this.o.onSelect) { this.o.onSelect(item, row); return true; }
    return false;
  };

  Rows.prototype.notify = function () { if (this.o.onFocus) this.o.onFocus(this.current(), this.rows[this.r], this.motion.meta); };
  Rows.prototype.refreshCards = function () { D.release(this.track); this.track.innerHTML = ''; this.dropRowEls(); this.motion.reset(); this.render(true); };

  // Pointer (Magic Remote / mouse): click a card to focus it, click again to select.
  Rows.prototype.click = function (target) {
    this.lost = null;
    while (target && target !== this.el && !(target.getAttribute && target.getAttribute('data-c'))) target = target.parentNode;
    if (!target || target === this.el || !target.getAttribute) return false;
    var c = +target.getAttribute('data-c');
    for (var i in this.rowEls) if (this.rowEls.hasOwnProperty(i) && this.rowEls[i].cards[c] === target) {
      var row = this.rows[+i];
      if (+i === this.r && row.c === c) return selectOrFocus(this);
      // Hovering never scrolls: moving the content under a still pointer would focus another card.
      if (pointer.hovering && +i !== this.r) return true;
      if (row.sc == null) row.sc = Math.max(0, row.c - 1);
      this.r = +i; row.c = c; this.motion.reset(); this.render(true); this.notify(); // pointing never slides content
      return true;
    }
    return false;
  };

  /* ---------------- Grid: virtualized poster grid ---------------- */
  function Grid(el, opts) {
    this.el = el;
    this.o = opts || {};
    this.cols = this.o.cols || 6;
    this.cellW = this.o.cellW || 262; this.cellH = this.o.cellH || 470;
    this.items = [];
    this.i = 0;
    this.focused = false;
    this.track = D.h('div', 'grid-track');
    el.appendChild(this.track);
    this.cells = {};
    this.visibleRows = this.o.visibleRows || 2;
    var self = this;
    this.motion = new ChaseDriver(el, this.o, function () {
      self.render(true); // artwork tiers come back for the title stopped on
      if (self.o.onSettle) self.o.onSettle(self.current());
    });
    this.trackCh = this.motion.channel(function (y) { setTransform(self.track, 0, y); });
    attachDecor(this);
  }
  Grid.prototype.syncHalo = function () {
    var item = this.items[this.i], card = this.cells[this.i], self = this;
    if (!item || !card) { decorReady(this, item, card); return; }
    syncDecorFor(this, 'grid|' + item.id, item, card, this.o.wide ? 'wide' : 'poster', this.i % this.cols, this.cols,
      neighborPayloads(function (idx) { return self.cells[idx] || null; }, this.i,
        function (idx) { return idx >= 0 && Math.floor(idx / self.cols) === Math.floor(self.i / self.cols); }));
  };
  Grid.prototype.haloOff = decorOff;
  Grid.prototype.expandOff = expandOff;
  Grid.prototype.setItems = function (items, keep) {
    this.items = items || [];
    this.i = keep ? U.clamp(this.i, 0, Math.max(0, this.items.length - 1)) : 0;
    D.release(this.track);
    D.clear(this.track); this.cells = {};
    this.motion.reset(); // a new list teleports: no chase across categories
    this.render(true);
  };
  Grid.prototype.current = function () { return this.items[this.i] || null; };
  // Artwork tier: focused cell and the visible rows first, the rows just past them next.
  Grid.prototype.artPriority = function (idx) {
    if (this.motion.belt()) return IQ.OFFSCREEN; // passing titles start no artwork settling
    if (idx === this.i) return IQ.FOCUSED;
    var row = Math.floor(this.i / this.cols), cellRow = Math.floor(idx / this.cols);
    if (cellRow >= row && cellRow < row + this.visibleRows) return IQ.FOCUSED;
    if (cellRow === row - 1 || cellRow === row + this.visibleRows) return IQ.NEXT;
    return IQ.OFFSCREEN;
  };
  Grid.prototype.render = function (instant) {
    var row = Math.floor(this.i / this.cols);
    var firstRow = Math.max(0, row - 1);
    var lo = Math.max(0, (firstRow - 1) * this.cols), hi = Math.min(this.items.length - 1, (row + this.visibleRows + 1) * this.cols - 1);
    for (var k in this.cells) if (this.cells.hasOwnProperty(k) && (+k < lo || +k > hi)) { D.release(this.cells[k]); this.track.removeChild(this.cells[k]); delete this.cells[k]; }
    var side = rtl() ? 'right' : 'left';
    for (var i = lo; i <= hi; i++) {
      if (!this.cells[i]) {
        var it = this.items[i];
        var c = this.o.render ? this.o.render(it, i) : D.card(it, { lib: this.o.lib, wide: this.o.wide, progress: this.o.progress ? this.o.progress(it) : null, subtitle: this.o.sub ? this.o.sub(it) : '', priority: this.artPriority(i) });
        c.style[side] = ((i % this.cols) * this.cellW) + 'px';
        c.style.top = (Math.floor(i / this.cols) * this.cellH) + 'px';
        c.setAttribute('data-i', i);
        c.setAttribute('aria-posinset', i + 1); c.setAttribute('aria-setsize', this.items.length);
        this.cells[i] = c; this.track.appendChild(c);
      }
      D.setArtPriority(this.cells[i], this.artPriority(i));
      this.cells[i].className = this.cells[i].className.replace(/ focused/g, '') + (this.focused && i === this.i ? ' focused' : '');
    }
    var y = Math.max(0, row - 1) * this.cellH;
    this.motion.move(this.trackCh, -y, instant);
    this.syncHalo();
  };
  Grid.prototype.setFocused = function (f) { this.focused = f; this.render(true); };
  Grid.prototype.key = function (k) {
    var n = this.items.length;
    if (!n) return false;
    var d = hdir(k), col = this.i % this.cols;
    if (d) {
      if ((d < 0 && col === 0) || (d > 0 && (col === this.cols - 1 || this.i === n - 1))) return d > 0;
      this.i += d; this.motion.press(k); this.render(); this.notify(); return true;
    }
    if (k === 'UP') { if (this.i < this.cols) return false; this.i -= this.cols; this.motion.press(k); this.render(); this.notify(); return true; }
    if (k === 'DOWN') {
      if (Math.floor(this.i / this.cols) === Math.floor((n - 1) / this.cols)) return true;
      this.i = Math.min(n - 1, this.i + this.cols); this.motion.press(k); this.render(); this.notify(); return true;
    }
    if (k === 'CH_DOWN' || k === 'CH_UP') {
      this.i = U.clamp(this.i + (k === 'CH_DOWN' ? 3 : -3) * this.cols, 0, n - 1); this.motion.press(k); this.render(); this.notify(); return true;
    }
    if (this.o.onKey && this.o.onKey(k, this.items[this.i], this.i)) return true;
    if (k === 'OK' && this.o.onSelect) { this.o.onSelect(this.items[this.i], this.i); return true; }
    return false;
  };
  Grid.prototype.notify = function () { if (this.o.onFocus) this.o.onFocus(this.current(), this.motion.meta); };
  Grid.prototype.click = function (t) {
    while (t && t !== this.el && !(t.getAttribute && t.getAttribute('data-i'))) t = t.parentNode;
    if (!t || t === this.el || !t.getAttribute) return false;
    var i = +t.getAttribute('data-i');
    if (i === this.i) return selectOrFocus(this);
    var top = function (g, n) { return Math.max(0, Math.floor(n / g.cols) - 1); };
    if (pointer.hovering && top(this, i) !== top(this, this.i)) return true; // hovering never scrolls
    this.i = i; this.motion.reset(); this.render(true); this.notify(); return true; // pointing never slides content
  };

  /* ---------------- VList: windowed vertical list ---------------- */
  function VList(el, opts) {
    this.el = el;
    this.o = opts || {};
    this.rowH = this.o.rowH || 84;
    this.visible = this.o.visible || Math.floor((this.o.height || 800) / this.rowH);
    this.items = [];
    this.i = 0;
    this.focused = false;
    this.el.className += ' vlist';
  }
  VList.prototype.setItems = function (items, idx) {
    this.hold = null;
    this.items = items || [];
    this.i = U.clamp(idx || 0, 0, Math.max(0, this.items.length - 1));
    this.render();
  };
  VList.prototype.current = function () { return this.items[this.i] || null; };
  VList.prototype.windowStart = function () {
    // A pointer focus keeps the rows where they are while the focus stays inside them.
    if (this.hold != null && this.i >= this.hold && this.i < this.hold + this.visible) return this.hold;
    this.hold = null;
    return U.clamp(this.i - Math.floor(this.visible / 2), 0, Math.max(0, this.items.length - this.visible));
  };
  VList.prototype.render = function () {
    D.release(this.el); // thumbs of rows leaving the window stop loading
    D.clear(this.el);
    this.drawn = null;
    if (!this.items.length) { if (this.o.empty) this.el.appendChild(D.h('div', 'empty', this.o.empty())); return; }
    var start = this.windowStart();
    this.drawn = { start: start, items: this.items };
    var end = Math.min(start + this.visible, this.items.length);
    for (var i = start; i < end; i++) {
      var row = this.o.render(this.items[i], i, i === this.i);
      row.className += ' vrow' + (i === this.i ? (this.focused ? ' focused' : ' selected') : '');
      row.setAttribute('data-i', i);
      D.setArtPriority(row, i === this.i ? IQ.FOCUSED : IQ.NEXT);
      row.setAttribute('aria-posinset', i + 1); row.setAttribute('aria-setsize', this.items.length);
      this.el.appendChild(row);
    }
    if (this.items.length > this.visible) {
      var sb = D.h('div', 'scrollbar'), th = D.h('div', 'scrollbar-thumb');
      th.style.height = Math.max(4, Math.round(100 * this.visible / this.items.length)) + '%';
      th.style.top = Math.round(100 * start / this.items.length) + '%';
      sb.appendChild(th); this.el.appendChild(sb);
    }
  };
  VList.prototype.setFocused = function (f) {
    if (this.focused === f && this.drawn && this.drawn.items === this.items) return; // nothing to redraw
    this.focused = f; this.render();
  };
  // Moving inside the visible window only moves the focus class: rebuilding every row per key press
  // made each logo fall back to its placeholder until the image decoded again.
  VList.prototype.focusTo = function (i) {
    var prev = this.i, dr = this.drawn;
    this.i = i;
    if (!dr || dr.items !== this.items || dr.start !== this.windowStart()) { this.render(); return; }
    var a = this.el.querySelector('[data-i="' + prev + '"]'), b = this.el.querySelector('[data-i="' + i + '"]');
    if (!a || !b) { this.render(); return; }
    a.className = a.className.replace(/ (focused|selected)\b/g, '');
    b.className = b.className.replace(/ (focused|selected)\b/g, '') + (this.focused ? ' focused' : ' selected');
    D.setArtPriority(a, IQ.NEXT);
    D.setArtPriority(b, IQ.FOCUSED);
  };
  VList.prototype.move = function (d) {
    if (!this.items.length) return;
    this.hold = null;
    var i = U.clamp(this.i + d, 0, this.items.length - 1);
    if (i === this.i) return;
    this.focusTo(i); if (this.o.onFocus) this.o.onFocus(this.current(), this.i);
  };
  VList.prototype.key = function (k) {
    if (k === 'UP') { if (this.i === 0) return this.o.wrapUp ? false : !!this.o.stopAtTop; this.move(-1); return true; }
    if (k === 'DOWN') { if (this.i >= this.items.length - 1) return true; this.move(1); return true; }
    if (k === 'CH_UP') { this.move(-this.visible); return true; }
    if (k === 'CH_DOWN') { this.move(this.visible); return true; }
    var it = this.items[this.i];
    if (this.o.onKey && this.o.onKey(k, it, this.i)) return true;
    if (k === 'OK' && it && this.o.onSelect) { this.o.onSelect(it, this.i); return true; }
    return false;
  };
  VList.prototype.click = function (t) {
    while (t && t !== this.el && !(t.getAttribute && t.getAttribute('data-i'))) t = t.parentNode;
    if (!t || t === this.el || !t.getAttribute) return false;
    var i = +t.getAttribute('data-i');
    if (i === this.i) return selectOrFocus(this);
    if (this.drawn) this.hold = this.drawn.start; // pointing never scrolls the list under the pointer
    this.focusTo(i); if (this.o.onFocus) this.o.onFocus(this.current(), this.i); return true;
  };

  /* ---------------- Buttons: a row (or column) of actions ---------------- */
  // The chosen button always stays inside the container: when the buttons overflow it (a long
  // seasons column, more detail actions than fit, the player's controls row), the ones outside
  // the visible window are not drawn and the rest reflow to the start (js/core/focusview.js).
  // This replaces the slide the player used to do for its own row, on both axes and in RTL.
  function Buttons(el, opts) { this.el = el; this.o = opts || {}; this.list = []; this.i = 0; this.focused = false; this.winLo = 0; }
  // list: [{label, action, icon}]
  Buttons.prototype.set = function (list, keep) {
    this.list = list;
    if (!keep) { this.i = 0; this.winLo = 0; }
    this.i = U.clamp(this.i, 0, Math.max(0, list.length - 1)); this.render();
  };
  Buttons.prototype.render = function () {
    D.clear(this.el);
    var els = [];
    for (var i = 0; i < this.list.length; i++) {
      // sticky: the chosen button stays marked after focus leaves the row (season pills).
      var on = i === this.i, cls = this.focused && on ? ' focused' : (!this.focused && on && this.o.sticky ? ' selected' : '');
      var b = D.h('div', 'btn' + (this.list[i].primary ? ' btn-primary' : '') + (this.list[i].cls ? ' ' + this.list[i].cls : '') + cls, this.list[i].label);
      b.setAttribute('data-i', i);
      b.setAttribute('aria-posinset', i + 1); b.setAttribute('aria-setsize', this.list.length);
      // act: a fixed name for the control (player controls), independent of the label's language.
      if (this.list[i].act) b.setAttribute('data-act', this.list[i].act);
      this.el.appendChild(b);
      els.push(b);
    }
    this.keepInView(els);
  };
  // Measure in flow coordinates (start edge first, so an Arabic row measures like an English
  // one), ask focusview for the visible window, hide the buttons outside it, and mark each cut
  // edge with how many buttons lie beyond it. A container that is not laid out (its screen is
  // hidden) shows everything; the next render fixes the window.
  // Only the container and the first button need a viewport rect (for the start padding); the
  // rest are offset reads, which ignore the focused button's scale, so the window cannot shift
  // just because the ring grew. Offsets share one offsetParent, so their differences are the
  // flow positions whichever ancestor that is.
  var MORE_ROOM = 96;
  Buttons.prototype.keepInView = function (els) {
    if (els.length < 2 || !this.el.getBoundingClientRect) return;
    var c = this.el.getBoundingClientRect();
    if (!c.width || !c.height) return;
    var r0 = els[0].getBoundingClientRect();
    var column = els[1].offsetTop > els[0].offsetTop + els[0].offsetHeight / 2; // stacked: the seasons column
    var pos = [], sizes = [], k, b;
    for (k = 0; k < els.length; k++) {
      b = els[k];
      if (column) { pos.push(b.offsetTop - els[0].offsetTop); sizes.push(b.offsetHeight); }
      else if (rtl()) { pos.push((els[0].offsetLeft + els[0].offsetWidth) - (b.offsetLeft + b.offsetWidth)); sizes.push(b.offsetWidth); }
      else { pos.push(b.offsetLeft - els[0].offsetLeft); sizes.push(b.offsetWidth); }
    }
    // The first button's inset from the container's start edge is the padding on that side.
    var pad = Math.max(0, column ? r0.top - c.top : rtl() ? c.right - r0.right : r0.left - c.left);
    // 8px for the focus ring's shadow, so the ring itself stays inside the container.
    var limit = (column ? c.height : c.width) - 2 * pad - 8;
    // A cut row keeps room for its edge chips (MORE_ROOM, wider than "+12 ›" at the large text
    // size), and the first drawn button steps in from the start edge when one is cut there, so
    // no chip covers a label (only when the window kept that room: a button too wide for it is
    // shown as before, not pushed past the edge). The seasons column's chips sit centred above / below it: unchanged.
    var win = column ? ITV.focusview.windowSlice(pos, sizes, limit, this.i, this.winLo)
      : ITV.focusview.windowWithRoom(pos, sizes, limit, this.i, this.winLo, MORE_ROOM);
    this.winLo = win.lo;
    for (k = 0; k < els.length; k++) if (k < win.lo || k > win.hi) els[k].style.display = 'none';
    var more = ITV.focusview.more(win, els.length);
    if (!column && win.room && more.before && els[win.lo]) els[win.lo].style[rtl() ? 'marginRight' : 'marginLeft'] = MORE_ROOM + 'px';
    this.moreMark(column, more);
  };
  // "‹ +2" / "+3 ›" at a cut edge (▲ / ▼ for the seasons column): the focus staying visible is
  // not enough if nothing says more buttons exist beyond the edge. The chip overlays the edge
  // corner, never takes the pointer, and carries no words, so it needs no translation.
  Buttons.prototype.moreMark = function (column, more) {
    if (!more.before && !more.after) return;
    // The chips are positioned against the container; a static one becomes the anchor (an
    // already-positioned container, like the detail rows, keeps its own positioning).
    if (typeof getComputedStyle !== 'undefined' && getComputedStyle(this.el).position === 'static') {
      this.el.style.position = 'relative';
    }
    var self = this;
    function chip(side, n) {
      var label = column ? (side === 'start' ? '▲ +' + n : '+' + n + ' ▼')
        : side === 'start' ? (rtl() ? '+' + n + ' ›' : '‹ +' + n)
        : (rtl() ? '‹ +' + n : '+' + n + ' ›');
      var el = D.h('div', 'btn-more btn-more-' + side + (column ? ' btn-more-col' : ''), label);
      el.setAttribute('aria-hidden', 'true');
      self.el.appendChild(el);
    }
    if (more.before) chip('start', more.before);
    if (more.after) chip('end', more.after);
  };
  Buttons.prototype.setFocused = function (f) { this.focused = f; this.render(); };
  Buttons.prototype.key = function (k) {
    var d = hdir(k);
    if (d) { var i = this.i + d; if (i < 0 || i >= this.list.length) return false; this.i = i; this.render(); return true; }
    if (k === 'OK' && this.list[this.i]) { this.list[this.i].action(); return true; }
    return false;
  };
  Buttons.prototype.click = function (t) {
    var i = t && t.getAttribute && t.getAttribute('data-i');
    if (i == null) return false;
    if (pointer.hovering) { if (this.i !== +i) { this.i = +i; this.render(); } return true; }
    this.i = +i; this.render(); return this.key('OK');
  };

  /* ---------------- Modal menu / confirm dialog ---------------- */
  // ITV.ui.menu({title, items:[{label, value, active}], onPick(item), onClose()})
  var modal = null;
  // Round 11: every dialog layer is an ARIA dialog named by its title (an attribute: never parsed as HTML).
  function dialogLayer(title) {
    var layer = D.h('div', 'modal');
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    if (title) layer.setAttribute('aria-label', String(title));
    return layer;
  }
  function menu(opts) {
    close();
    var layer = dialogLayer(opts.title);
    var box = D.h('div', 'modal-box');
    if (opts.title) box.appendChild(D.dirAuto(D.h('div', 'modal-title', opts.title), opts.title));
    if (opts.text) box.appendChild(D.dirAuto(D.h('div', 'modal-text', opts.text), opts.text));
    var listEl = D.h('div', 'modal-list');
    box.appendChild(listEl);
    layer.appendChild(box);
    document.body.appendChild(layer);
    var startIdx = 0;
    for (var i = 0; i < opts.items.length; i++) if (opts.items[i].active) startIdx = i;
    if (opts.focus != null) startIdx = U.clamp(opts.focus, 0, Math.max(0, opts.items.length - 1));
    var list = new VList(listEl, {
      rowH: 80, visible: Math.min(8, opts.items.length || 1),
      render: function (it) {
        var r = D.h('div', 'mitem');
        r.appendChild(D.dirAuto(D.h('span', 'mitem-label', it.label), it.label));
        if (it.active) r.appendChild(D.h('span', 'mitem-check', '✓'));
        return r;
      },
      onSelect: function (it) { close(); if (opts.onPick) opts.onPick(it); },
      empty: function () { return opts.emptyText || ''; }
    });
    list.focused = true;
    list.setItems(opts.items, startIdx);
    modal = { layer: layer, list: list, opts: opts, kind: 'menu', tag: opts.tag || '' };
    collapseExpansions(); // a dialog never opens over an expanded card
    layer.addEventListener('click', function (e) { if (e.target === layer) { close(); if (opts.onClose) opts.onClose(); } else list.click(e.target); });
    layer.addEventListener('mouseover', function (e) { if (pointer.recent() && e.target !== layer) { pointer.hovering = true; try { list.click(e.target); } finally { pointer.hovering = false; } } });
  }

  /* ---------------- PIN entry ---------------- */
  // pin({title, onEnter(pin) -> true to close | false to retry, onCancel}): four digits from the
  // number keys or an on-screen pad (for remotes without numbers). Digits are shown as dots.
  var PAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'del'];
  function pin(opts) {
    close();
    // reveal: show the digits (channel numbers); maxLen: up to this many; submit: an OK key on the pad.
    var t = ITV.i18n.t, entered = '', at = 0, MAX = opts.maxLen || 4, KEYS = opts.submit ? PAD.concat(['ok']) : PAD;
    var layer = dialogLayer(opts.title);
    var box = D.h('div', 'modal-box pin-box');
    box.appendChild(D.dirAuto(D.h('div', 'modal-title', opts.title), opts.title));
    var dots = D.h('div', 'pin-dots'), msg = D.h('div', 'pin-msg'), pad = D.h('div', 'pin-pad');
    box.appendChild(dots); box.appendChild(msg); box.appendChild(pad);
    layer.appendChild(box);
    document.body.appendChild(layer);
    function draw() {
      D.clear(dots);
      if (opts.reveal) dots.appendChild(D.h('span', 'pin-digits', entered || '–'));
      else for (var i = 0; i < MAX; i++) dots.appendChild(D.h('span', 'pin-dot' + (i < entered.length ? ' on' : '')));
      D.clear(pad);
      for (var j = 0; j < KEYS.length; j++) {
        var k = D.h('div', 'pin-key' + (j === at ? ' focused' : ''), KEYS[j] === 'del' ? t('search.del') : KEYS[j] === 'ok' ? t('common.ok') : KEYS[j]);
        k.setAttribute('data-p', j);
        pad.appendChild(k);
      }
    }
    function add(d) {
      if (d === 'del') { entered = entered.slice(0, -1); draw(); return; }
      if (d === 'ok') { if (entered) submit(); return; }
      if (entered.length >= MAX) return;
      entered += d; msg.textContent = ''; draw();
      if (entered.length === MAX) submit();
    }
    function submit() {
      var code = entered;
      setTimeout(function () {
        if (!modal || modal.layer !== layer) return;
        var res = opts.onEnter(code); // false: wrong, try again; a string: show it and stay
        if (res === false || typeof res === 'string') { entered = ''; msg.textContent = typeof res === 'string' ? res : opts.wrongText || t('pin.wrong'); D.dirAuto(msg, msg.textContent); draw(); }
        else close();
      }, 120);
    }
    var self = { layer: layer, kind: 'pin', opts: { onClose: opts.onCancel }, key: function (k) {
      if (/^D\d$/.test(k)) { add(k.charAt(1)); return true; }
      var d = k === 'RIGHT' ? 1 : k === 'LEFT' ? -1 : 0; // the pad reads 1–0 left to right in every language
      if (d) { at = U.clamp(at + d, 0, KEYS.length - 1); draw(); return true; }
      if (k === 'OK') { add(KEYS[at]); return true; }
      if (k === 'RED' || k === 'BLUE') { add('del'); return true; }
      return true;
    } };
    modal = self;
    collapseExpansions();
    layer.addEventListener('click', function (e) {
      if (e.target === layer) { close(); if (opts.onCancel) opts.onCancel(); return; }
      var p = e.target.getAttribute && e.target.getAttribute('data-p');
      if (p != null) { at = +p; add(KEYS[at]); }
    });
    draw();
  }
  /* ---------------- Go to time (player) ---------------- */
  // timeEntry({title, value, max, hours, onChange(sec | null), onEnter(sec) -> true to close | a message,
  // onCancel}): hours (when shown), minutes and seconds fields that read left to right in every language,
  // typed with the number keys or the keypad below them (remotes without digits). Left / Right move
  // between fields (or keys on the pad), Down goes to the pad and Up back, OK goes to the time, Back cancels.
  // A bar under the fields previews the target inside the video (max: its length in seconds, 0 = unknown).
  function timeEntry(opts) {
    close();
    var t = ITV.i18n.t, PC = ITV.playctl, max = opts.max || 0, cur = opts.current || 0;
    var f = PC.clockFields(opts.value || 0), order = opts.hours ? [0, 1, 2] : [1, 2];
    var at = order.indexOf(1), fresh = true, zone = 'fields', padAt = 0, KEYS = PAD.concat(['ok']);
    var layer = dialogLayer(opts.title);
    var box = D.h('div', 'modal-box pin-box te-box');
    box.appendChild(D.dirAuto(D.h('div', 'modal-title', opts.title), opts.title));
    var row = D.h('div', 'te-fields'), bar = D.h('div', 'te-bar'), fill = D.h('div', 'te-fill'), mark = D.h('div', 'te-mark');
    var prev = D.h('div', 'te-preview'), msg = D.h('div', 'pin-msg'), pad = D.h('div', 'pin-pad'), note = D.h('div', 'te-note', t('goto.note'));
    bar.appendChild(fill); bar.appendChild(mark);
    box.appendChild(row); box.appendChild(bar); box.appendChild(prev); box.appendChild(msg); box.appendChild(pad); box.appendChild(note);
    D.dirAuto(note, note.textContent);
    layer.appendChild(box);
    document.body.appendChild(layer);
    var LBL = [t('goto.h'), t('goto.m'), t('goto.s')];
    function result() { return PC.fieldsToSec(f[0], f[1], f[2], max); }
    function draw() {
      D.clear(row);
      for (var i = 0; i < order.length; i++) {
        if (i) row.appendChild(D.h('span', 'te-sep', ':'));
        var fi = order[i], cell = D.h('span', 'te-cell');
        // Minutes and seconds show two digits, except the field being typed into.
        var typing = i === at && !fresh, txt = f[fi] === '' ? '--' : fi && f[fi].length < 2 && !typing ? '0' + f[fi] : f[fi];
        var v = D.h('span', 'te-field' + (i === at ? (zone === 'fields' ? ' focused' : ' selected') : ''), txt);
        v.setAttribute('data-f', i);
        cell.appendChild(v); cell.appendChild(D.h('span', 'te-unit', LBL[fi]));
        row.appendChild(cell);
      }
      D.clear(pad);
      for (var j = 0; j < KEYS.length; j++) {
        var k = D.h('div', 'pin-key' + (zone === 'pad' && j === padAt ? ' focused' : ''), KEYS[j] === 'del' ? t('search.del') : KEYS[j] === 'ok' ? t('common.ok') : KEYS[j]);
        k.setAttribute('data-p', j);
        pad.appendChild(k);
      }
      var r = result();
      fill.style.width = max ? Math.round(100 * U.clamp(cur / max, 0, 1)) + '%' : '0';
      if (r.sec != null && max) { mark.style.display = 'block'; mark.style.left = Math.round(100 * r.sec / max) + '%'; } else mark.style.display = 'none';
      prev.textContent = r.sec != null ? '‪' + U.formatDuration(r.sec) + (max ? ' / ' + U.formatDuration(max) : '') + '‬' : '';
      if (opts.onChange) opts.onChange(r.sec != null ? r.sec : null);
    }
    function move(d) { at = U.clamp(at + d, 0, order.length - 1); fresh = true; }
    function type(d) {
      var fi = order[at];
      // The first digit in a field clears the smaller fields after it (minute 5 from 3:47 is 5:00).
      f = PC.typeInto(f, fi, d, fresh); fresh = false; msg.textContent = '';
      if (f[fi].length >= 2 && at < order.length - 1) move(1);
      draw();
    }
    function del() { var fi = order[at]; f[fi] = fresh ? '' : f[fi].slice(0, -1); fresh = false; msg.textContent = ''; draw(); }
    function submit() {
      var r = result();
      // Refused: the message stays and the next digit starts the focused field again.
      if (r.error) { fresh = true; draw(); msg.textContent = t('goto.err.' + r.error, { d: U.formatDuration(max) }); D.dirAuto(msg, msg.textContent); return; }
      var res = opts.onEnter(r.sec);
      if (typeof res === 'string') { msg.textContent = res; D.dirAuto(msg, res); return; }
      close();
    }
    function padKey(j) { var v = KEYS[j]; if (v === 'del') del(); else if (v === 'ok') submit(); else type(v); }
    var self = { layer: layer, opts: { onClose: opts.onCancel }, key: function (k) {
      if (/^D\d$/.test(k)) { type(k.charAt(1)); return true; }
      // The fields and the pad read left to right in every language, like the physical arrows.
      var d = k === 'RIGHT' ? 1 : k === 'LEFT' ? -1 : 0;
      if (d) { if (zone === 'pad') padAt = U.clamp(padAt + d, 0, KEYS.length - 1); else move(d); draw(); return true; }
      if (k === 'DOWN' && zone === 'fields') { zone = 'pad'; draw(); return true; }
      if (k === 'UP' && zone === 'pad') { zone = 'fields'; draw(); return true; }
      if (k === 'OK') { if (zone === 'pad') padKey(padAt); else submit(); return true; }
      if (k === 'RED') { del(); return true; }
      return true;
    } };
    modal = self;
    collapseExpansions();
    layer.addEventListener('click', function (e) {
      if (e.target === layer) { close(); if (opts.onCancel) opts.onCancel(); return; }
      var p = e.target.getAttribute && e.target.getAttribute('data-p'), fl = e.target.getAttribute && e.target.getAttribute('data-f');
      if (p != null) { zone = 'pad'; padAt = +p; padKey(padAt); }
      else if (fl != null) { zone = 'fields'; at = +fl; fresh = true; draw(); }
    });
    draw();
    return self;
  }

  // confirm(text, onYes, yesLabel, opts): opts.safe focuses Cancel first (exit, reset, delete),
  // so a stray extra OK press never confirms a destructive choice.
  function confirm(text, onYes, yesLabel, opts) {
    var t = ITV.i18n.t; opts = opts || {};
    menu({ title: text, text: opts.text, focus: opts.safe ? 1 : 0, tag: opts.tag,
      items: [{ label: yesLabel || t('common.yes'), value: 1 }, { label: opts.noLabel || t('common.cancel'), value: 0 }],
      onPick: function (it) { if (it.value) onYes(); else if (opts.onNo) opts.onNo(); }, onClose: opts.onNo });
  }
  function close() { if (modal) { document.body.removeChild(modal.layer); modal = null; resyncExpansions(); } }
  function modalKey(k) {
    if (!modal) return false;
    // A text dialog takes physical-keyboard letters and Backspace as typing, not as colour keys or Back:
    // a letter is left unhandled so its keypress reaches the dialog; Backspace deletes.
    if (modal.typing && typedKey) { if (typedKey !== 8) return false; modal.typing(); return true; }
    if (k === 'BACK') { var o = modal.opts; close(); if (o.onClose) o.onClose(); return true; }
    if (modal.key) return modal.key(k);
    modal.list.key(k);
    return true; // modal swallows every key
  }
  function isOpen() { return !!modal; }
  // What the open dialog is, for the phone companion (js/ui/companion-ui.js): kind 'menu' | 'pin' | 'prompt' | 'other',
  // a menu's tag, and for a text prompt whether it holds a secret plus setText / submit / text / reopen.
  function modalInfo() {
    if (!modal) return null;
    return { kind: modal.kind || 'other', tag: modal.tag || '', secret: !!modal.secret, setText: modal.setText, submit: modal.submit, text: modal.text, reopen: modal.reopen };
  }
  // Desktop and USB keyboards: R G Y B also map to the colour keys, Space to play/pause and Backspace to Back. The last key
  // down is recorded before the app sees it (window capture runs first) so a text dialog can tell typing
  // from the remote. Remote colour keys (403-406) and Back (461, 10009) never count as typing.
  var typedKey = 0;
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('keydown', function (e) {
    var c = e.keyCode;
    // 190 (full stop) also types: a desktop keyboard's '.' in an address prompt is not the FF key.
    typedKey = !e.ctrlKey && !e.altKey && !e.metaKey && ((c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 8 || c === 32 || c === 190) ? c : 0;
  }, true);
  // A key that did not come from this keyboard (the phone companion's remote keys) is never typing: forget the
  // last physical key so a text dialog handles it as navigation instead of dropping it or deleting a character.
  function resetTyped() { typedKey = 0; }

  /* ---------------- On-screen keyboard ---------------- */
  var LAYOUTS = {
    en: ['abcdefg', 'hijklmn', 'opqrstu', 'vwxyz12', '3456789', '0.-\'&:'],
    // ؤ / ئ included (search folding already treats them as و / ي, js/core/titles.js searchKey);
    // seven keys a row, so no row runs wider than the Search panel.
    ar: ['ابتثجحخ', 'دذرزسشص', 'ضطظعغفق', 'كلمنهوي', 'ءةىأإآؤ', 'ئ123456', '7890'],
    // Keys and tokens (TMDB): letters, digits and the symbols a key can hold; Caps switches case.
    key: ['abcdefghij', 'klmnopqrst', 'uvwxyz0123', '456789._-'],
    // Round 10 transfer codes (Crockford base32): digits, the 22 letters a code body can hold (no l, o, u)
    // and the i of the 'ITV1' header (in the body an i reads as 1). test/transfer.test.js checks that
    // every character of a code is on this layout.
    code: ['0123456789', 'abcdefghij', 'kmnpqrstvw', 'xyz'],
    // Phone companion: the phone's address (IPv4 and port), e.g. 192.168.1.20:8765.
    ip: ['123', '456', '789', '.0:']
  };
  // opts: {layout, layouts: ['en', 'ar'] (the language key cycles them), caps: show a Caps key,
  //        done: label of a Done key (onDone), space: false to leave out Space,
  //        voice: show a Voice key (onVoice; EXPERIMENTAL voice search, Search screen only)}
  function Keyboard(el, opts) {
    this.el = el; this.o = opts || {}; this.layout = this.o.layout || 'en'; this.r = 0; this.c = 0; this.text = ''; this.focused = false;
    this.layouts = this.o.layouts || ['en', 'ar']; this.upper = false;
  }
  Keyboard.prototype.rows = function () {
    var t = ITV.i18n.t, up = this.upper;
    var rows = LAYOUTS[this.layout].map(function (s) { return (up ? s.toUpperCase() : s).split(''); });
    var last = [];
    if (this.o.space !== false) last.push({ k: 'space', l: t('search.space') });
    last.push({ k: 'del', l: t('search.del') }, { k: 'clear', l: this.clearArmed ? t('kb.clearAgain') : t('search.clear') });
    if (this.o.voice) last.push({ k: 'voice', l: this.voiceBusy ? t('search.listening') : t('search.voice') });
    if (this.layouts.length > 1) last.push({ k: 'lang', l: t('search.lang') });
    if (this.o.caps) last.push({ k: 'caps', l: t('kb.caps') });
    if (this.o.done) last.push({ k: 'done', l: this.o.done });
    rows.push(last);
    return rows;
  };
  Keyboard.prototype.render = function () {
    // Each layout reads in its own script's direction, whatever the UI language: Latin layouts
    // left to right (as the Latin code prompts and the PIN pad already are), Arabic right to
    // left. Mirroring the English alphabet inside an Arabic UI only made it unfindable.
    this.el.setAttribute('dir', this.layout === 'ar' ? 'rtl' : 'ltr');
    D.clear(this.el);
    var rows = this.rows();
    this.r = U.clamp(this.r, 0, rows.length - 1); this.c = U.clamp(this.c, 0, rows[this.r].length - 1);
    for (var r = 0; r < rows.length; r++) {
      var re = D.h('div', 'kb-row');
      for (var c = 0; c < rows[r].length; c++) {
        var key = rows[r][c];
        var ke = D.h('div', 'kb-key' + (typeof key === 'object' ? ' kb-wide' : '') +
          (typeof key === 'object' && key.k === 'voice' && this.voiceBusy ? ' voice-busy' : '') +
          (this.focused && r === this.r && c === this.c ? ' focused' : ''), typeof key === 'object' ? key.l : key);
        ke.setAttribute('data-r', r); ke.setAttribute('data-c', c);
        re.appendChild(ke);
      }
      this.el.appendChild(re);
    }
  };
  Keyboard.prototype.setFocused = function (f) { this.focused = f; this.render(); };
  Keyboard.prototype.press = function () {
    var key = this.rows()[this.r][this.c], isClear = typeof key === 'object' && key.k === 'clear';
    if (this.clearArmed && !isClear) { this.clearArmed = false; this.render(); }
    if (typeof key === 'object') {
      if (key.k === 'space') this.text += ' ';
      else if (key.k === 'del') this.text = this.text.slice(0, -1);
      else if (key.k === 'clear') {
        // safeClear (long transfer codes): the first OK asks 'Press again to clear', the second clears.
        if (this.o.safeClear && this.text && !this.clearArmed) { this.clearArmed = true; this.render(); return; }
        if (this.clearArmed) { this.clearArmed = false; this.render(); }
        this.text = '';
      }
      else if (key.k === 'voice') { if (this.o.onVoice) this.o.onVoice(); return; }
      else if (key.k === 'lang') { var i = this.layouts.indexOf(this.layout); this.layout = this.layouts[(i + 1) % this.layouts.length]; this.render(); return; }
      else if (key.k === 'caps') { this.upper = !this.upper; this.render(); return; }
      else if (key.k === 'done') { if (this.o.onDone) this.o.onDone(this.text); return; }
    } else {
      if (this.o.maxLen && this.text.length >= this.o.maxLen) return;
      this.text += key;
    }
    if (this.o.onChange) this.o.onChange(this.text);
  };
  Keyboard.prototype.key = function (k) {
    if (this.clearArmed && k !== 'OK') { this.clearArmed = false; this.render(); }
    var rows = this.rows();
    // Left / Right move the focus the way the eye sees it on this layout (see render): on the
    // Arabic layout Right steps to the previous key, on Latin layouts to the next.
    var d = (k === 'RIGHT' ? 1 : k === 'LEFT' ? -1 : 0) * (this.layout === 'ar' ? -1 : 1);
    if (d) { var c = this.c + d; if (c < 0 || c >= rows[this.r].length) return false; this.c = c; this.render(); return true; }
    if (k === 'UP') { if (this.r === 0) return false; this.r--; this.c = Math.min(this.c, rows[this.r].length - 1); this.render(); return true; }
    if (k === 'DOWN') { if (this.r === rows.length - 1) return false; this.r++; this.c = Math.min(this.c, rows[this.r].length - 1); this.render(); return true; }
    if (k === 'OK') { this.press(); return true; }
    if (k === 'BLUE' || k === 'RED') { this.text = this.text.slice(0, -1); if (this.o.onChange) this.o.onChange(this.text); return true; }
    return false;
  };
  Keyboard.prototype.click = function (t) {
    if (!t.getAttribute || t.getAttribute('data-r') == null) return false;
    this.r = +t.getAttribute('data-r'); this.c = +t.getAttribute('data-c');
    if (!pointer.hovering) this.press();
    this.render(); return true;
  };
  Keyboard.prototype.setText = function (s) { this.text = s; };
  // While recognition runs the Voice key says so; the Search screen owns the session.
  Keyboard.prototype.setVoiceBusy = function (b) { this.voiceBusy = !!b; this.render(); };

  /* ---------------- Text entry dialog (on-screen keyboard) ---------------- */
  // prompt({title, value, note, layout, layouts, caps, maxLen, onDone(text), onCancel}): the remote types
  // on the app's keyboard; a physical keyboard types directly. Done (or the green key) finishes.
  // Round 10: cls adds a class to the box (e.g. 'prompt-code': a wrapping field for long codes);
  // paste: true accepts pasted text (desktop browsers and keyboards that paste), cut at maxLen.
  // Round 10 review: ltr: true lays the keyboard and field out left to right in Arabic too (Latin codes);
  // format(text) -> what the field shows (e.g. numbered lines of four-character groups); safeClear: Clear
  // asks to be pressed twice. onCancel(text) gets the text typed so far.
  function prompt(opts) {
    close();
    var t = ITV.i18n.t;
    var layer = dialogLayer(opts.title);
    var box = D.h('div', 'modal-box prompt-box' + (opts.cls ? ' ' + opts.cls : ''));
    box.appendChild(D.dirAuto(D.h('div', 'modal-title', opts.title), opts.title));
    var field = D.h('div', 'prompt-field');
    box.appendChild(field);
    if (opts.note) box.appendChild(D.dirAuto(D.h('div', 'modal-text', opts.note), opts.note));
    var kbEl = D.h('div', 'kb prompt-kb');
    if (opts.ltr) kbEl.setAttribute('dir', 'ltr');
    box.appendChild(kbEl);
    layer.appendChild(box);
    document.body.appendChild(layer);
    function show(txt) {
      var shown = opts.format && txt ? opts.format(txt) : txt;
      field.textContent = shown || '\u00a0';
      if (opts.ltr) field.setAttribute('dir', 'ltr'); else D.dirAuto(field, txt);
      if (opts.cls) field.scrollTop = field.scrollHeight;
    }
    function finish(txt) { if (!modal || modal.layer !== layer) return; detach(); close(); if (opts.onDone) opts.onDone(txt); }
    var kb = new Keyboard(kbEl, { layout: opts.layout || (ITV.i18n.current() === 'ar' ? 'ar' : 'en'), layouts: opts.layouts, caps: opts.caps,
      maxLen: opts.maxLen, done: t('common.done'), onChange: show, onDone: finish, safeClear: !!opts.safeClear, space: opts.space });
    kb.text = String(opts.value || '');
    show(kb.text);
    kb.focused = true; kb.render();
    function onPress(e) {
      if (!e.charCode || e.charCode < 32) return;
      if (opts.maxLen && kb.text.length >= opts.maxLen) return;
      kb.text += String.fromCharCode(e.charCode); show(kb.text);
    }
    function onPaste(e) {
      var d = e.clipboardData || root.clipboardData, txt = '';
      try { txt = d ? String(d.getData('text') || d.getData('Text') || '') : ''; } catch (x) { txt = ''; }
      if (!txt) return;
      if (e.preventDefault) e.preventDefault();
      kb.text = (kb.text + txt).slice(0, opts.maxLen || 1000000); show(kb.text);
    }
    function detach() { document.removeEventListener('keypress', onPress); if (opts.paste) document.removeEventListener('paste', onPaste); }
    document.addEventListener('keypress', onPress);
    if (opts.paste) document.addEventListener('paste', onPaste);
    collapseExpansions();
    modal = { layer: layer, opts: { onClose: function () { detach(); if (opts.onCancel) opts.onCancel(kb.text); } },
      // Phone companion: kind, secret (opts.secret: a key or password), text from the phone, Done from the phone,
      // and reopen(text) to bring the dialog back after the companion's own question replaced it for a moment.
      kind: 'prompt', secret: !!opts.secret,
      setText: function (s) { kb.text = opts.maxLen ? String(s).slice(0, opts.maxLen) : String(s); show(kb.text); },
      submit: function () { finish(kb.text); }, text: function () { return kb.text; },
      reopen: function (txt) { prompt(U.extend(U.extend({}, opts), { value: txt })); },
      typing: function () { kb.text = kb.text.slice(0, -1); show(kb.text); }, key: function (k) {
      if (k === 'GREEN') { finish(kb.text); return true; }
      kb.key(k);
      return true;
    } };
    layer.addEventListener('click', function (e) {
      if (e.target === layer) { detach(); close(); if (opts.onCancel) opts.onCancel(kb.text); return; }
      kb.click(e.target);
    });
  }

  // One wording for the playback state everywhere (full-screen player and the Live TV preview):
  // connecting / buffering / reconnecting (n of m) / waiting for the network / switching source.
  function playStatus(E) {
    var t = ITV.i18n.t, s = E.state, m = E.maxRetries();
    if (s === 'offline') return t('player.waitingNetwork');
    if ((s === 'loading' || s === 'retrying') && E.switching && !E.attempt) return t('player.switching');
    if (s === 'retrying' || (s === 'loading' && E.attempt)) return t('player.reconnecting', { n: E.attempt, m: m });
    if (s === 'loading') return t('player.connecting');
    if (s === 'buffering') return t('player.buffering');
    if (s === 'paused') return t('player.paused');
    return '';
  }

  ITV.ui = { playStatus: playStatus, Rows: Rows, Grid: Grid, VList: VList, Buttons: Buttons, Keyboard: Keyboard, menu: menu, confirm: confirm, pin: pin, prompt: prompt, pointer: pointer,
    timeEntry: timeEntry, closeModal: close, modalKey: modalKey, resetTyped: resetTyped, modalOpen: isOpen, modalInfo: modalInfo, hdir: hdir, KB_LAYOUTS: LAYOUTS };
})(this);
