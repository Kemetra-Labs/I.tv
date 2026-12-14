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

  // Remember artwork that failed so we do not request it again (bounded).
  var badImg = new U.LRU(800);
  var PALETTE = ['#3b2a4f', '#24384f', '#4a2b2b', '#2b4a3b', '#4a412b', '#2b3f4a', '#432b4a', '#2f2f46'];

  function initials(title) {
    var words = String(title || '?').replace(/[^\w؀-ۿ ]+/g, ' ').trim().split(/\s+/);
    return ((words[0] || '?').charAt(0) + (words[1] ? words[1].charAt(0) : '')).toUpperCase();
  }

  // Artwork with a graceful placeholder: colored tile with initials until (or unless) the image loads.
  function art(url, title, cls) {
    var box = h('div', 'art ' + (cls || ''));
    box.style.backgroundColor = PALETTE[parseInt(U.hash(title || '').slice(0, 2), 16) % PALETTE.length];
    var ph = h('div', 'art-ph', initials(title));
    box.appendChild(ph);
    url = U.safeUrl(url);
    if (url && !badImg.get(url)) {
      var img = new Image();
      img.className = 'art-img';
      img.onload = function () { if (img.parentNode !== box) box.appendChild(img); ph.style.display = 'none'; };
      img.onerror = function () { badImg.set(url, 1); };
      img.src = url;
    }
    return box;
  }

  function progressBar(pct) {
    var bar = h('div', 'pbar');
    var fill = h('div', 'pbar-fill');
    fill.style.width = Math.round(U.clamp(pct, 0, 1) * 100) + '%';
    bar.appendChild(fill);
    return bar;
  }

  /*
   * card(item, {wide, lib, subtitle, progress})
   * wide: 16:9 landscape (channels, continue watching); otherwise 2:3 poster.
   */
  function card(item, o) {
    o = o || {};
    var el = h('div', 'card ' + (o.wide ? 'card-wide' : 'card-poster') + (item.kind === 'live' ? ' card-live' : ''));
    el.appendChild(art(item.logo || item._fallbackLogo || item.backdrop, item.title, item.kind === 'live' ? 'art-logo' : ''));
    var lib = o.lib;
    if (lib) {
      var badges = h('div', 'badges');
      if (lib.isFavorite(item.id)) badges.appendChild(h('span', 'badge fav', '★'));
      if (lib.isWatched && lib.isWatched(item.id)) badges.appendChild(h('span', 'badge done', '✓'));
      if (badges.firstChild) el.appendChild(badges);
    }
    if (item.kind === 'live' && item.num) el.appendChild(h('div', 'card-num', String(item.num)));
    var pct = o.progress != null ? o.progress : 0;
    if (pct > 0 && pct < 1) el.appendChild(progressBar(pct));
    var cap = h('div', 'card-cap');
    cap.appendChild(dirAuto(h('div', 'card-title', item.title), item.title));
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
      s.appendChild(k);
      if (x[1]) s.appendChild(document.createTextNode(x[1]));
      box.appendChild(s);
    });
    return box;
  }

  ITV.dom = { h: h, clear: clear, art: art, card: card, progressBar: progressBar, dirAuto: dirAuto, hints: hints, initials: initials };
})(this);
