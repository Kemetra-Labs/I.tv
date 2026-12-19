/* DOM helpers and content cards. All text goes through textContent: provider metadata is never parsed as HTML. */
(function (root) {
  'use strict';
  var ITV = root.ITV, U = ITV.util, IQ = ITV.imgqueue, PH = ITV.posterhalo;

  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null && text !== '') e.textContent = text;
    return e;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  // Let the browser pick each title's direction (mixed Arabic/Latin metadata); alignment follows the UI language.
  function dirAuto(el) { el.setAttribute('dir', 'auto'); return el; }
  // An isolated run inside a line of the UI's direction: provider text (dir auto) or numbers / times (dir ltr),
  // so brackets and digits around it keep their place in Arabic lines (CSS .iso: unicode-bidi isolate).
  function iso(text, dir) { var e = h('span', 'iso', text); e.setAttribute('dir', dir || 'auto'); return e; }
  // A meta line (year · genre · rating · duration): the line itself keeps the UI's direction and
  // reading order, and each part is an isolated run, so a Latin provider genre and an Arabic one
  // sit in the same places instead of the whole line flipping with the first strong character
  // (dir=auto on the joined string did that). Empty parts are skipped.
  function metaLine(cls, parts) {
    var el = h('div', cls), first = true;
    (parts || []).forEach(function (p) {
      if (p == null || p === '') return;
      if (!first) el.appendChild(document.createTextNode('  \u00b7  '));
      el.appendChild(iso(String(p)));
      first = false;
    });
    return el;
  }

  // Remember artwork that failed so we do not request it again (bounded).
  var badImg = new U.LRU(800);
  // Remember artwork refused as absurdly large for its slot (url -> {px, edge}), so a
  // raw provider cover_big is decoded at most once per session, not once per card. The same
  // URL may still serve a bigger slot (backdrop) whose cap it fits.
  var bigImg = new U.LRU(400);
  // One queue for every picture in the app (js/core/imgqueue.js): focused / visible first,
  // then next, then off-screen, at most MAX_CONCURRENT decodes in flight.
  var imgQ = new IQ.Queue({ max: IQ.MAX_CONCURRENT });
  var MAX_DATA_URL = 1500000; // an inline logo larger than ~1 MB is not a logo; refuse it
  var PALETTE = ['#3b2a4f', '#24384f', '#4a2b2b', '#2b4a3b', '#4a412b', '#2b3f4a', '#432b4a', '#2f2f46'];

  function initials(title) {
    var words = String(title || '?').replace(/[^\w؀-ۿ ]+/g, ' ').trim().split(/\s+/);
    // A number is kept whole ("Channel 17" -> "C17"), so numbered channels never share a tile.
    var w2 = words[1] ? (/^\d+$/.test(words[1]) ? words[1].slice(0, 3) : words[1].charAt(0)) : '';
    return ((words[0] || '?').charAt(0) + w2).toUpperCase();
  }

  /*
   * Load one picture through the priority queue. done(ok, img) fires once; the returned
   * cancel() drops a waiting job before it starts or aborts a running one and frees its
   * slot at once. A picture decoded larger than the slot cap (maxPx / maxEdge) answers
   * ok=false and is remembered, so it is never decoded again for a slot it cannot serve.
   */
  function loadImage(url, priority, maxPx, maxEdge, done) {
    url = U.safeUrl(url);
    var noop = function () {};
    noop.setPriority = function () { return false; };
    if (!url || badImg.get(url) || (url.indexOf('data:') === 0 && url.length > MAX_DATA_URL)) {
      if (url) badImg.set(url, 1);
      done(false, null);
      return noop;
    }
    var known = bigImg.get(url);
    if (known && (known.px > maxPx || known.edge > maxEdge)) { done(false, null); return noop; }
    var img = new Image(), settled = false;
    var job = imgQ.enqueue(priority, function (finish) {
      var end = function (ok) {
        if (settled) return;
        settled = true;
        finish();
        done(ok, ok ? img : null);
      };
      img.onload = function () {
        var px = (img.naturalWidth || 0) * (img.naturalHeight || 0);
        if (IQ.tooBig(img.naturalWidth, img.naturalHeight, maxPx, maxEdge)) {
          if (px) bigImg.set(url, { px: px, edge: Math.max(img.naturalWidth, img.naturalHeight) });
          img.src = 'data:,'; // drop the oversize raster; the placeholder stays
          end(false);
          return;
        }
        if (ITV.visualNoteImage) ITV.visualNoteImage(img.naturalWidth, img.naturalHeight);
        end(true);
      };
      img.onerror = function () { badImg.set(url, 1); end(false); };
      img.src = url;
      // Already decoded (browser cache): answer now instead of holding the slot a frame.
      if (img.complete && img.naturalWidth) img.onload();
      else if (img.complete) img.onerror();
      return function () { // cancelled while running: abort the download, free the slot
        settled = true;
        img.onload = img.onerror = null;
        if (!img.complete) img.src = 'data:,';
      };
    });
    var cancel = function () { job.cancel(); };
    cancel.setPriority = function (p) { return job.setPriority(p); };
    return cancel;
  }

  // Artwork with a graceful placeholder: colored tile with initials until (or unless) the image loads.
  // While it loads the box carries .art-loading (the card-shaped skeleton pulse, modern tier
  // only in CSS); when the picture lands it fades in soft and sharpens (.art-on, blur-up).
  // The box never changes size, so nothing shifts; compat / Reduce motion see the still swap.
  function art(url, title, cls, opts) {
    opts = opts || {};
    var box = h('div', 'art ' + (cls || ''));
    box.style.backgroundColor = PALETTE[parseInt(U.hash(title || '').slice(0, 2), 16) % PALETTE.length];
    var ph = h('div', 'art-ph', initials(title));
    box.appendChild(ph);
    if (url) { addClass(box, 'art-loading'); queueArt(box, ph, U.safeUrl(url), opts); }
    return box;
  }

  // Queued artwork load (image priority): the queue decides when the download starts and
  // whether the decoded picture is inside the size cap; the placeholder stays until it lands.
  function queueArt(box, ph, url, opts) {
    if (!url) return;
    var answered = false;
    box._job = loadImage(url, opts.priority == null ? IQ.NEXT : opts.priority,
      opts.backdrop ? IQ.BACKDROP_MAX_PX : IQ.SLOT_MAX_PX,
      opts.backdrop ? IQ.BACKDROP_MAX_EDGE : IQ.SLOT_MAX_EDGE,
      function (ok, img) {
        answered = true;
        box._job = null;
        removeClass(box, 'art-loading');
        if (!ok || !img) return; // the initials placeholder stays, still
        img.className = 'art-img';
        if (img.parentNode !== box) box.appendChild(img);
        box._img = img;
        // Next frame, so the blur-up runs from the rendered soft state; the
        // placeholder hides once the picture has landed over it.
        setTimeout(function () {
          if (box._img !== img) return; // released or replaced meanwhile
          addClass(box, 'art-on');
          ph.style.display = 'none';
        }, 30);
      });
    if (answered) box._job = null;
  }

  /*
   * A title's own logo (lane F5, js/core/cinedetail.js decides whether one may show): the picture
   * loads through the same queue and size cap as every other artwork, contained in its box (never
   * cropped or stretched, aligned to the reading start and the box's foot by CSS). The text title
   * stands in the box until the logo really arrives, and stays if it never does -- a failed or
   * refused logo can never leave a title-less page. The name is always present for a screen
   * reader (the picture itself is decorative beside it). Nothing animates: Reduce motion and the
   * compatibility tier see the same still swap.
   */
  function titleLogo(url, name, cls, opts) {
    opts = opts || {};
    var box = h('div', 'title-logo ' + (cls || ''));
    var sr = h('span', 'sr-only', name);
    box.appendChild(sr);
    var fallback = dirAuto(h('div', 'title-logo-text', name));
    fallback.setAttribute('aria-hidden', 'true');
    box.appendChild(fallback);
    if (url) {
      var answered = false;
      box._job = loadImage(url, opts.priority == null ? IQ.NEXT : opts.priority, IQ.SLOT_MAX_PX, IQ.SLOT_MAX_EDGE,
        function (ok, img) {
          answered = true;
          box._job = null;
          if (!ok || !img) return; // the text title stays
          img.className = 'title-logo-img';
          img.alt = '';
          img.setAttribute('aria-hidden', 'true');
          box.appendChild(img);
          box._img = img;
          fallback.style.display = 'none';
          box.className += ' title-logo-on';
        });
      if (answered) box._job = null;
    }
    return box;
  }

  // Re-tier every waiting picture under el (focus moved): running loads are untouched.
  function setArtPriority(el, priority) {
    if (!el) return;
    if (el._job) el._job.setPriority(priority);
    var arts = el.getElementsByClassName ? el.getElementsByClassName('art') : [];
    for (var i = 0; i < arts.length; i++) if (arts[i]._job) arts[i]._job.setPriority(priority);
  }

  // Shared card-decoration plumbing (poster halo + expanding focus card): one
  // class toggle, one timer slot, one next-frame fade-in, one safe background
  // url, one detach, one release sweep -- so the two decorations cannot drift.
  function addClass(el, cls) { if (!new RegExp('\\b' + cls + '\\b').test(el.className)) el.className += ' ' + cls; }
  function removeClass(el, cls) { el.className = el.className.replace(new RegExp(' ?\\b' + cls + '\\b', 'g'), ''); }
  function clearTimer(card, prop) { if (card[prop] != null) { clearTimeout(card[prop]); card[prop] = null; } }
  // Next frame, so the fade runs from the rendered opacity 0 (as the hero layers do).
  function fadeIn(card, timerProp, elProp, el, onClass) {
    card[timerProp] = setTimeout(function () {
      card[timerProp] = null;
      if (card[elProp] === el) el.className = onClass;
    }, 30);
  }
  function bgUrl(url) { return 'url("' + url.replace(/["\\\n\r]/g, '') + '")'; }
  function detachDecor(card, elProp, el) {
    card[elProp] = null;
    el.style.backgroundImage = '';
    if (el.parentNode) el.parentNode.removeChild(el);
  }
  // Every decoration of this kind under el leaves with its card (or is dropped).
  function sweepDecor(el, cls, elProp, hide) {
    var found = el.getElementsByClassName ? el.getElementsByClassName(cls) : [];
    for (var i = found.length - 1; i >= 0; i--) {
      var owner = found[i].parentNode;
      if (owner && owner[elProp] === found[i]) hide(owner);
      else if (found[i].parentNode) found[i].parentNode.removeChild(found[i]);
    }
  }

  // Stop artwork downloads for cards scrolled out of view, so the posters you stop on load first.
  // Waiting jobs are dropped before they start; running ones are aborted and free their slot.
  function release(el) {
    if (!el) return;
    // A card leaving the window takes its poster halo with it: no timer, no raster kept.
    if (el._haloEl) hideHalo(el, true);
    // ...and its expanded panel, backdrop load included.
    if (el._expandEl) hideExpand(el);
    sweepDecor(el, 'card-expand', '_expandEl', hideExpand);
    var shifted = el.getElementsByClassName ? el.getElementsByClassName('card-shifted') : [];
    for (var si = shifted.length - 1; si >= 0; si--) shiftCard(shifted[si], null);
    sweepDecor(el, 'card-halo', '_haloEl', function (owner) { hideHalo(owner, true); });
    var arts = el.getElementsByClassName ? el.getElementsByClassName('art') : [];
    var logos = el.getElementsByClassName ? el.getElementsByClassName('title-logo') : [];
    var list = [];
    if (el._job || el._img) list.push(el);
    for (var i = 0; i < arts.length; i++) list.push(arts[i]);
    for (var li = 0; li < logos.length; li++) if (list.indexOf(logos[li]) < 0) list.push(logos[li]);
    for (var j = 0; j < list.length; j++) {
      var box = list[j];
      if (box._job) { var c = box._job; box._job = null; c(); }
      var img = box._img;
      if (!img) continue;
      box._img = null;
      img.onload = img.onerror = null;
      if (!img.complete) img.src = 'data:,';
    }
  }

  /*
   * Poster halo (js/core/posterhalo.js decides when; this only draws). One extra element
   * on the one focused card, behind its artwork: the card's own picture again, enlarged
   * by CSS and capped at low opacity with a feathered mask, so the title glows in its
   * own colours. The background is the exact URL the card already loaded (stored on the
   * card by card() below) and is only set once that picture has arrived, so the halo
   * downloads nothing, decodes no second size, and never retries a failed poster.
   * Decorative only: aria-hidden, pointer-transparent (CSS), removed after the fade.
   */
  function haloReady(card) { return !!(card && card._haloArt && card._artBox && card._artBox._img); }
  function showHalo(card) {
    if (!haloReady(card)) return false;
    var el = card._haloEl;
    clearTimer(card, '_haloTimer');
    if (!el) {
      el = card._haloEl = h('div', 'card-halo');
      el.setAttribute('aria-hidden', 'true');
      el.style.backgroundImage = bgUrl(card._haloArt);
      card.insertBefore(el, card.firstChild);
      fadeIn(card, '_haloTimer', '_haloEl', el, 'card-halo card-halo-on');
    } else el.className = 'card-halo card-halo-on';
    return true;
  }
  function hideHalo(card, now) {
    if (!card || !card._haloEl) return false;
    var el = card._haloEl;
    clearTimer(card, '_haloTimer');
    el.className = 'card-halo';
    if (now) { detachDecor(card, '_haloEl', el); return true; }
    // Let the fade finish, then empty and remove it: at rest no halo raster is kept.
    card._haloTimer = setTimeout(function () {
      card._haloTimer = null;
      if (card._haloEl !== el) return; // shown again meanwhile
      detachDecor(card, '_haloEl', el);
    }, (PH ? PH.FADE_MS : 450) + 80);
    return true;
  }

  function progressBar(pct) {
    var bar = h('div', 'pbar');
    var fill = h('div', 'pbar-fill');
    fill.style.width = Math.round(U.clamp(pct, 0, 1) * 100) + '%';
    bar.appendChild(fill);
    return bar;
  }

  /*
   * Expanding focus card (js/core/focuscard.js decides when; this only draws). The
   * card grows by CSS transform (class + origin) and one panel fades in over its
   * lower art and caption: the title's backdrop (the hero's exact w1280 URL, loaded
   * through the queue at the focused tier, so it is the picture the hero / grid
   * background already holds), the real rating and year, and two lines of story.
   * The panel is absolute and pointer-transparent: no layout moves, clicks and keys
   * never see it, and a screen reader keeps the hero's announcement (aria-hidden).
   * Neighbours glide away by inline transform (shiftCard) and dim; shiftCard(card, null)
   * puts them back. Collapse removes the panel at once; the card glides back by
   * the ordinary focus transition.
   */
  function showExpand(card, content, origin, name) {
    if (!card || !content) return false;
    hideExpand(card);
    var panel = h('div', 'card-expand');
    panel.setAttribute('aria-hidden', 'true');
    if (name) panel.appendChild(dirAuto(h('div', 'card-expand-title', name), name));
    var meta = [];
    if (content.rating) meta.push(content.rating);
    if (content.year) meta.push(content.year);
    if (meta.length) panel.appendChild(metaLine('card-expand-meta', meta));
    if (content.plot) panel.appendChild(dirAuto(h('div', 'card-expand-plot', content.plot), content.plot));
    card._expandEl = panel;
    card.appendChild(panel);
    if (origin) { card.style.transformOrigin = origin; card.style.webkitTransformOrigin = origin; }
    addClass(card, 'card-expanded');
    fadeIn(card, '_expandTimer', '_expandEl', panel, 'card-expand card-expand-on');
    if (content.backdrop) {
      var url = U.safeUrl(U.artUrl(content.backdrop, 'w1280'));
      if (url) {
        var answered = false;
        card._expandJob = loadImage(url, IQ.FOCUSED, IQ.BACKDROP_MAX_PX, IQ.BACKDROP_MAX_EDGE, function (ok) {
          answered = true;
          card._expandJob = null;
          if (ok && card._expandEl === panel) {
            panel.style.backgroundImage = 'linear-gradient(0deg, rgba(5,6,10,.94) 30%, rgba(5,6,10,.55) 72%, rgba(5,6,10,.12)), ' + bgUrl(url);
          }
        });
        if (answered) card._expandJob = null;
      }
    }
    return true;
  }
  function hideExpand(card) {
    if (!card || !card._expandEl) return false;
    var panel = card._expandEl;
    clearTimer(card, '_expandTimer');
    if (card._expandJob) { var cancel = card._expandJob; card._expandJob = null; cancel(); }
    removeClass(card, 'card-expanded');
    card.style.transformOrigin = ''; card.style.webkitTransformOrigin = '';
    detachDecor(card, '_expandEl', panel);
    return true;
  }
  // A neighbour gliding away from the expanded card (signed px from the wiring);
  // px null puts it back.
  function shiftCard(card, px) {
    if (!card) return;
    var v = px == null ? '' : 'translate(' + px + 'px,0)';
    card.style.transform = v; card.style.webkitTransform = v;
    if (px == null) removeClass(card, 'card-shifted'); else addClass(card, 'card-shifted');
  }


  // The title to show: the provider's title, or (Settings > Library & metadata > Clean titles) the same
  // title without tags, quality and a bracketed year, for movies and series. The playlist is unchanged.
  function title(item) {
    if (!item) return '';
    if (!ITV.dom.cleanTitles || (item.kind !== 'movie' && item.kind !== 'series') || !ITV.titles) return item.title;
    if (item._cleanOf !== item.title) { item._clean = ITV.titles.parse(item.title).clean || item.title; item._cleanOf = item.title; }
    return item._clean;
  }

  /*
   * card(item, {wide, lib, subtitle, progress, priority})
   * wide: 16:9 landscape (channels, continue watching); otherwise 2:3 poster.
   * progress: a ratio to show, or null/undefined to read the title's own from lib
   * (lib.posterPercent: film, episode, or a series' latest started episode), so every
   * poster of a started title carries its bar without each row opting in.
   */
  function card(item, o) {
    o = o || {};
    var el = h('div', 'card ' + (o.wide ? 'card-wide' : 'card-poster') + (item.kind === 'live' ? ' card-live' : ''));
    el.setAttribute('data-item-id', item.id); // the poster-door transition checks the focused card is this title
    // TMDB artwork is fetched at card size (w342 posters, w780 wide) instead of the full original.
    // Round 6: a wide card of a movie or episode shows its backdrop when there is one (a poster cropped to 16:9 is mostly blur).
    var src = o.wide && item.kind !== 'live' && item.backdrop ? item.backdrop : item.logo || item._fallbackLogo || item.backdrop;
    if (item.kind !== 'live') src = U.artUrl(src, src === item.backdrop || o.wide ? 'w780' : 'w342');
    var name = title(item);
    var a = art(src, name, item.kind === 'live' ? 'art-logo' : '', { priority: o.priority });
    el._artBox = a;
    // The halo reuses this exact URL (never a second size or download); live logos and
    // chips get none (js/core/posterhalo.js eligibleKind).
    el._haloArt = PH && PH.eligibleKind(item.kind) ? (U.safeUrl(src) || '') : '';
    // Wide channel tiles without a logo show the channel's name (the number already has its badge).
    if (item.kind === 'live' && o.wide && a.firstChild) { a.firstChild.textContent = item.title; a.firstChild.className += ' art-ph-name'; dirAuto(a.firstChild); }
    el.appendChild(a);
    var lib = o.lib;
    if (lib) {
      var badges = h('div', 'badges');
      var bid = (item._ch || item).id; // a programme card shows its channel's star
      if (lib.isFavorite(bid)) badges.appendChild(h('span', 'badge fav', '★'));
      if (lib.isWatched && lib.isWatched(bid)) badges.appendChild(h('span', 'badge done', '✓'));
      if (badges.firstChild) el.appendChild(badges);
    }
    if (item.kind === 'live' && item.num) el.appendChild(h('div', 'card-num', String(item.num)));
    // Round 6: quality tag on movie and series art (HD and better; parsed from the provider's title).
    else if (item._q >= 2 && item.kind !== 'live' && ITV.titles) el.appendChild(h('div', 'qbadge', ITV.titles.qualityLabel(item._q)));
    var pct = o.progress != null ? o.progress : (lib && lib.posterPercent ? lib.posterPercent(item) : 0);
    // A just-started title still shows a visible sliver (15 s of a long film rounds to 0%).
    if (pct > 0 && pct < 1) el.appendChild(progressBar(Math.max(pct, 0.03)));
    var cap = h('div', 'card-cap');
    cap.appendChild(dirAuto(h('div', 'card-title', name), name));
    if (o.subtitle) cap.appendChild(dirAuto(h('div', 'card-sub', o.subtitle), o.subtitle));
    el.appendChild(cap);
    return el;
  }

  function hints(list) {
    var box = h('div', 'hints');
    list.forEach(function (x) {
      var s = h('span', 'hint');
      var k = h('i', 'key key-' + x[0]);
      if (x[0] === 'ok' || x[0] === 'back' || x[0] === 'info') k.textContent = ITV.i18n.t('hint.' + x[0]);
      // Arrow pairs (round 6, player hints), kept left to right inside Arabic text.
      else if (x[0] === 'lr' || x[0] === 'ud') k.textContent = x[0] === 'lr' ? '\u202A\u25C0 \u25B6\u202C' : '\u202A\u25B2 \u25BC\u202C';
      // Channel up / down keys (player controls PR: they change episode while an episode plays).
      else if (x[0] === 'ch') k.textContent = '\u202ACH \u25B2\u25BC\u202C';
      s.appendChild(k);
      if (x[1]) s.appendChild(document.createTextNode(x[1]));
      box.appendChild(s);
    });
    return box;
  }

  // A hint bar from the one registry (js/core/keyhelp.js): the same entries the
  // INFO panel reads, so a bar and the panel can never disagree. Labels in the
  // registry are i18n keys; an empty label stays empty (the Back chip speaks).
  function hintsFor(name, variant) {
    var list = ITV.keyhelp ? ITV.keyhelp.barHints(name, variant) : [];
    return hints(list.map(function (x) { return [x[0], x[1] ? ITV.i18n.t(x[1]) : '']; }));
  }

  ITV.dom = { cleanTitles: false, title: title, h: h, clear: clear, art: art, titleLogo: titleLogo, card: card, progressBar: progressBar, dirAuto: dirAuto, iso: iso, metaLine: metaLine, hints: hints, hintsFor: hintsFor, initials: initials, release: release, haloReady: haloReady, showHalo: showHalo, hideHalo: hideHalo, showExpand: showExpand, hideExpand: hideExpand, shiftCard: shiftCard, loadImage: loadImage, setArtPriority: setArtPriority, imgQueue: imgQ };
})(this);
