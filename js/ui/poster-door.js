/* "The poster opens the door": DOM overlay for js/core/posterdoor.js.
 *
 * Pressing OK on a focused movie / series card captures that card's decoded
 * picture and geometry before navigation; once the detail page is entered, a
 * single overlay flies the picture from the card to the detail poster (film)
 * or the full-screen backdrop (series) while the rows underneath fade and
 * withdraw and the detail content rises in a short stagger. Back reverses
 * the journey to the card. The navigation itself is never delayed: the
 * detail page is entered, focused and key-ready in the same turn, and any
 * key, click, wheel or hover cancels the overlay instantly and is then
 * handled normally underneath. A hard timer removes the overlay even if no
 * input ever comes, so it can never be left stuck over the app.
 *
 * Modern visual tier only; Reduce motion, High contrast and the
 * compatibility tier keep the instant swap they have today. Transform and
 * opacity only; the picture is the card's already-decoded image, so nothing
 * is downloaded or decoded for the transition and the card may be
 * virtualized away underneath without breaking it.
 */
(function (root) {
  'use strict';
  var ITV = root.ITV, PD = ITV.posterdoor;

  var app = null;
  var pending = null;      // captured card, waiting for the detail page to enter
  var active = null;       // the running transition, or null
  var reverseSeed = null;  // where a Back reversal starts (set before app.back)
  var origins = [];        // forward journeys, for the Back reversal (capped)

  function hasClass(el, name) { return !!el && new RegExp('(^| )' + name + '( |$)').test(el.className || ''); }
  function addClass(el, name) { if (el && !hasClass(el, name)) el.className += ' ' + name; }
  // Whole class tokens only. A \b regex treated '-' as a word edge, so dropping 'door-under' from
  // 'screen door-under door-under-out' left 'screen-out': the screen lost its 'screen' class and
  // gained one more '-out' on every flight (found by the L2 soak's heap snapshots).
  function dropClass(el, name) {
    if (!el) return;
    var parts = String(el.className || '').split(/\s+/), keep = [];
    for (var i = 0; i < parts.length; i++) if (parts[i] && parts[i] !== name) keep.push(parts[i]);
    el.className = keep.join(' ');
  }
  function rect(el) {
    if (!el || !el.getBoundingClientRect) return null;
    var r = el.getBoundingClientRect();
    return PD.validRect({ x: r.left, y: r.top, w: r.width, h: r.height })
      ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
  }
  function gates(kind, hasPicture, autoplay) {
    if (!app) return false;
    var tier = 'compat';
    try { tier = app.visualCap().tier; } catch (e) { tier = 'compat'; }
    return PD.eligible({
      kind: kind, tier: tier,
      reduceMotion: !!(app.reducedMotion && app.reducedMotion()),
      highContrast: !!(app.lib && app.lib.theme && app.lib.theme() === 'contrast'),
      hasPicture: hasPicture, autoplay: autoplay
    });
  }
  // The decoded picture inside an artwork box, or '' while it is still a
  // placeholder: a door with no picture is just a coloured rectangle, so the
  // transition simply does not run until the poster has actually arrived.
  function pictureOf(art) {
    if (!art) return '';
    var img = art._img || (art.querySelector ? art.querySelector('img.art-img') : null);
    if (!img || !img.src || img.complete === false || !(img.naturalWidth > 0)) return '';
    return img.src;
  }
  function detailTarget(detailEl, kind) {
    if (!detailEl || !detailEl.querySelector) return null;
    return rect(detailEl.querySelector(kind === 'series' ? '.detail-bg' : '.detail-poster .art'));
  }
  function detailPicture(detailEl, kind) {
    if (!detailEl || !detailEl.querySelector) return '';
    if (kind !== 'series') return pictureOf(detailEl.querySelector('.detail-poster .art'));
    var layer = detailEl.querySelector('.detail-bg-layer.detail-bg-on');
    var bg = layer && layer.style ? layer.style.backgroundImage || '' : '';
    var m = /^url\(["']?(.*?)["']?\)$/.exec(bg);
    return m ? m[1] : '';
  }

  /* ---------------- capture (before navigation) ---------------- */

  // capture(item, opts): called by app.openItem just before it goes to the
  // detail page. Only the focused card itself may open the door: a title
  // opened programmatically (companion, reminder, hero button) has no card
  // under the viewer's finger and keeps the instant swap.
  function capture(item, opts) {
    pending = null;
    try {
      if (!item || !app || !app.top()) return false;
      var autoplay = !!(opts && opts.direct && item.kind === 'episode');
      var cur = app.top();
      if (!cur.el || !cur.el.querySelector) return false;
      var card = cur.el.querySelector('.card.focused');
      if (!card || card.getAttribute('data-item-id') !== item.id) return false;
      var art = card.querySelector('.art');
      var src = pictureOf(art), from = rect(art);
      if (!src || !from || !gates(item.kind, true, autoplay)) return false;
      pending = {
        cardId: item.id, kind: item.kind === 'episode' ? 'series' : item.kind,
        group: item._g || '', seriesId: item.seriesId || '',
        src: src, rect: from, screen: cur.name, at: Date.now()
      };
      return true;
    } catch (e) { pending = null; return false; }
  }

  /* ---------------- the overlay ---------------- */

  function cleanup(a) {
    if (!a) return;
    if (a.timer != null) clearTimeout(a.timer);
    if (a.raf != null && root.cancelAnimationFrame) root.cancelAnimationFrame(a.raf);
    if (a.el && a.el.parentNode) a.el.parentNode.removeChild(a.el);
    if (a.under) {
      dropClass(a.under.el, 'door-under'); dropClass(a.under.el, 'door-under-out');
      addClass(a.under.el, 'hidden');
    }
    if (a.detail) {
      dropClass(a.detail.el, 'door-entering'); dropClass(a.detail.el, 'door-in');
      dropClass(a.detail.el, 'door-leaving'); dropClass(a.detail.el, 'door-out');
      dropClass(a.detail.el, 'door-over');
      if (a.dir === 'reverse') addClass(a.detail.el, 'hidden');
    }
    if (a.returning) {
      dropClass(a.returning.el, 'door-returning'); dropClass(a.returning.el, 'door-returned');
    }
    if (active === a) active = null;
  }
  function cancel() { if (active) cleanup(active); }

  // start(dir, from, to, src, under, detail, returning): build the overlay at
  // the target rect, transformed back to the source rect, then release it.
  function start(dir, from, to, src, under, detail, returning) {
    cancel();
    var f = PD.flip(from, to);
    if (!f || !src || !detail) return false;
    var ms = dir === 'reverse' ? PD.REVERSE_MS : PD.DURATION_MS;
    var el = document.createElement('div');
    el.className = 'poster-door';
    el.setAttribute('aria-hidden', 'true');
    var inner = document.createElement('div');
    inner.className = 'poster-door-img';
    inner.style.backgroundImage = 'url("' + String(src).replace(/["\\\n\r]/g, '') + '")';
    el.appendChild(inner);
    el.style.left = to.x + 'px'; el.style.top = to.y + 'px';
    el.style.width = to.w + 'px'; el.style.height = to.h + 'px';
    var ease = 'cubic-bezier(.22,.61,.21,1)';
    el.style.webkitTransition = '-webkit-transform ' + ms + 'ms ' + ease + ', opacity 140ms ease ' + Math.max(0, ms - 140) + 'ms';
    el.style.transition = 'transform ' + ms + 'ms ' + ease + ', opacity 140ms ease ' + Math.max(0, ms - 140) + 'ms';
    inner.style.webkitTransition = '-webkit-transform ' + ms + 'ms ' + ease;
    inner.style.transition = 'transform ' + ms + 'ms ' + ease;
    el.style.webkitTransform = el.style.transform = PD.transform(f.outer);
    inner.style.webkitTransform = inner.style.transform = PD.transform(f.inner);
    el.style.opacity = '1';

    var a = { dir: dir, el: el, inner: inner, under: under, detail: detail, returning: returning,
      src: src, from: from, to: to, timer: null, raf: null };
    active = a;
    try {
      if (under) { dropClass(under.el, 'hidden'); addClass(under.el, 'door-under'); }
      if (dir === 'forward') addClass(detail.el, 'door-entering');
      else { dropClass(detail.el, 'hidden'); addClass(detail.el, 'door-over'); addClass(detail.el, 'door-leaving'); }
      if (returning) addClass(returning.el, 'door-returning');
      document.body.appendChild(el);
      void el.offsetWidth; // commit the starting frame before releasing it
      var release = function () {
        if (active !== a) return;
        a.raf = null;
        el.style.webkitTransform = el.style.transform = PD.transform(PD.IDENTITY);
        inner.style.webkitTransform = inner.style.transform = PD.transform(PD.IDENTITY);
        el.style.opacity = '0';
        if (under) addClass(under.el, 'door-under-out');
        if (dir === 'forward') addClass(detail.el, 'door-in');
        else addClass(detail.el, 'door-out');
        if (returning) addClass(returning.el, 'door-returned');
      };
      if (root.requestAnimationFrame) a.raf = root.requestAnimationFrame(release);
      else a.raf = setTimeout(release, 16);
      // The hard stop: whatever the compositor does, the overlay is gone.
      a.timer = setTimeout(function () { cleanup(a); }, ms + PD.CLEANUP_MS);
      return true;
    } catch (e) { cleanup(a); return false; }
  }

  /* ---------------- navigation hooks (js/app.js) ---------------- */

  function originFor(item) {
    if (!item) return null;
    for (var i = origins.length - 1; i >= 0; i--) {
      var o = origins[i];
      if (o.itemId === item.id || (o.group && item._g && o.group === item._g)) return o;
    }
    return null;
  }
  function dropOrigin(o) {
    var i = origins.indexOf(o);
    if (i >= 0) origins.splice(i, 1);
  }

  // afterGo(prev, cur, params): the detail page has entered and is focused;
  // fly the captured card into it. Anything else just drops the capture.
  function afterGo(prev, cur, params) {
    var p = pending;
    pending = null;
    try {
      if (!p || !cur || cur.name !== 'detail' || !prev || prev === cur) return false;
      if (!app || app.top() !== cur) return false; // entered and already left (autoplay)
      if (params && (params.autoplay || params.playNext)) return false;
      if (Date.now() - p.at > 2000) return false;
      var item = params && params.item;
      if (!item) return false;
      var same = item.id === p.cardId || item.id === p.seriesId || (p.group && item._g === p.group);
      if (!same || !gates(item.kind, true, false)) return false;
      var to = detailTarget(cur.el, item.kind);
      if (!to) return false;
      var origin = { itemId: item.id, cardId: p.cardId, group: item._g || p.group,
        kind: item.kind, screen: prev.name, rect: p.rect, src: p.src };
      if (!start('forward', p.rect, to, p.src, prev, cur, null)) return false;
      origins.push(origin);
      if (origins.length > 8) origins.shift();
      return true;
    } catch (e) { cancel(); return false; }
  }

  // beforeBack(cur, dest): remember where the reversal starts. An interrupted
  // forward motion already seeded this from the poster's current position.
  function beforeBack(cur, dest) {
    try {
      if (reverseSeed) return true;
      if (!cur || cur.name !== 'detail' || !dest || dest.name === 'detail' || dest.name === 'player') return false;
      var item = cur.params && cur.params.item;
      var origin = originFor(item);
      if (!item || !origin || origin.screen !== dest.name) return false;
      if (!gates(item.kind, true, false)) { dropOrigin(origin); return false; }
      var from = detailTarget(cur.el, item.kind);
      var src = origin.src || detailPicture(cur.el, item.kind);
      if (!from || !src) { dropOrigin(origin); return false; }
      reverseSeed = { rect: from, src: src, kind: item.kind, itemId: item.id,
        cardId: origin.cardId, origin: origin };
      return true;
    } catch (e) { reverseSeed = null; return false; }
  }

  // afterBack(cur, dest): dest has entered and restored its focus; fly the
  // poster back to its card (the focused card when it is the same title, else
  // the geometry captured on the way in -- the card may be virtualized away).
  function afterBack(cur, dest) {
    var seed = reverseSeed;
    reverseSeed = null;
    try {
      if (!seed || !cur || !dest || !app || app.top() !== dest) return false;
      var to = null;
      var card = dest.el && dest.el.querySelector ? dest.el.querySelector('.card.focused') : null;
      if (card && (card.getAttribute('data-item-id') === seed.cardId ||
          card.getAttribute('data-item-id') === seed.itemId)) to = rect(card.querySelector('.art'));
      if (!to && seed.origin) to = seed.origin.rect;
      if (!to) to = seed.rect; // nowhere to land: shrink in place and fade
      var ok = start('reverse', seed.rect, to, seed.src, null, cur, dest);
      if (seed.origin) dropOrigin(seed.origin);
      return ok;
    } catch (e) { cancel(); return false; }
  }

  /* ---------------- interruption ---------------- */

  // key(k): called at the top of key dispatch. The overlay never swallows a
  // key: it is removed in this same turn and dispatch continues underneath,
  // so OK / Back / arrows act immediately even mid-motion. Back during the
  // forward flight seeds the reversal from the poster's current position.
  function key(k) {
    if (!active) return false;
    var action = PD.keyAction(true, active.dir, k);
    if (action === 'reverse') {
      var cur = rect(active.el);
      var item = active.detail && active.detail.params && active.detail.params.item;
      var origin = originFor(item);
      if (cur && item && origin) {
        reverseSeed = { rect: cur, src: active.src, kind: item.kind, itemId: item.id,
          cardId: origin.cardId, origin: origin };
      }
    } else reverseSeed = null;
    cancel();
    return true;
  }

  ITV.posterDoor = {
    init: function (a) { app = a; },
    capture: capture,
    clearPending: function () { pending = null; },
    afterGo: afterGo,
    beforeBack: beforeBack,
    afterBack: afterBack,
    key: key,
    cancel: cancel,
    active: function () { return !!active; }
  };
})(this);
