/* DOM helpers and content cards. All text goes through textContent: provider metadata is never parsed as HTML. */
(function (root) {
  'use strict';
  var ITV = root.ITV, U = ITV.util;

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
  var PALETTE = ['#3b2a4f', '#24384f', '#4a2b2b', '#2b4a3b', '#4a412b', '#2b3f4a', '#432b4a', '#2f2f46'];

  function initials(title) {
    var words = String(title || '?').replace(/[^\w؀-ۿ ]+/g, ' ').trim().split(/\s+/);
    // A number is kept whole ("Channel 17" -> "C17"), so numbered channels never share a tile.
    var w2 = words[1] ? (/^\d+$/.test(words[1]) ? words[1].slice(0, 3) : words[1].charAt(0)) : '';
    return ((words[0] || '?').charAt(0) + w2).toUpperCase();
  }

  // Artwork with a graceful placeholder: colored tile with initials until (or unless) the image loads.
  function art(url, title, cls) {
    var box = h('div', 'art ' + (cls || ''));
    box.style.backgroundColor = PALETTE[parseInt(U.hash(title || '').slice(0, 2), 16) % PALETTE.length];
    var ph = h('div', 'art-ph', initials(title));
    box.appendChild(ph);
    url = U.safeUrl(url);
    if (url && !badImg.get(url)) {
      var img = new Image(), noted = false;
      img.className = 'art-img';
      var note = function () { if (!noted && ITV.visualNoteImage) { noted = true; ITV.visualNoteImage(img.naturalWidth, img.naturalHeight); } };
      img.onload = function () { if (img.parentNode !== box) box.appendChild(img); ph.style.display = 'none'; note(); };
      img.onerror = function () { badImg.set(url, 1); };
      img.src = url;
      // Already decoded (browser cache): show it now instead of flashing the placeholder for a frame.
      if (img.complete && img.naturalWidth) { box.appendChild(img); ph.style.display = 'none'; note(); }
      box._img = img;
    }
    return box;
  }

  // Stop artwork downloads for cards scrolled out of view, so the posters you stop on load first.
  function release(el) {
    var arts = el.getElementsByClassName ? el.getElementsByClassName('art') : [];
    for (var i = 0; i < arts.length; i++) {
      var img = arts[i]._img;
      if (!img) continue;
      arts[i]._img = null;
      img.onload = img.onerror = null;
      if (!img.complete) img.src = 'data:,';
    }
  }

  function progressBar(pct) {
    var bar = h('div', 'pbar');
    var fill = h('div', 'pbar-fill');
    fill.style.width = Math.round(U.clamp(pct, 0, 1) * 100) + '%';
    bar.appendChild(fill);
    return bar;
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
   * card(item, {wide, lib, subtitle, progress})
   * wide: 16:9 landscape (channels, continue watching); otherwise 2:3 poster.
   * progress: a ratio to show, or null/undefined to read the title's own from lib
   * (lib.posterPercent: film, episode, or a series' latest started episode), so every
   * poster of a started title carries its bar without each row opting in.
   */
  function card(item, o) {
    o = o || {};
    var el = h('div', 'card ' + (o.wide ? 'card-wide' : 'card-poster') + (item.kind === 'live' ? ' card-live' : ''));
    // TMDB artwork is fetched at card size (w342 posters, w780 wide) instead of the full original.
    // Round 6: a wide card of a movie or episode shows its backdrop when there is one (a poster cropped to 16:9 is mostly blur).
    var src = o.wide && item.kind !== 'live' && item.backdrop ? item.backdrop : item.logo || item._fallbackLogo || item.backdrop;
    if (item.kind !== 'live') src = U.artUrl(src, src === item.backdrop || o.wide ? 'w780' : 'w342');
    var name = title(item);
    var a = art(src, name, item.kind === 'live' ? 'art-logo' : '');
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
      if (x[0] === 'ok' || x[0] === 'back') k.textContent = ITV.i18n.t('hint.' + x[0]);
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

  ITV.dom = { cleanTitles: false, title: title, h: h, clear: clear, art: art, card: card, progressBar: progressBar, dirAuto: dirAuto, iso: iso, metaLine: metaLine, hints: hints, initials: initials, release: release };
})(this);
