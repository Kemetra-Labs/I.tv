/*
 * XMLTV parser and guide index. Regex scanning instead of DOMParser: lower memory on TVs, works in Node.
 * Only programmes inside a time window (and, optionally, for wanted channels) are kept.
 */
(function (root) {
  'use strict';
  var U = (typeof module !== 'undefined' && module.exports) ? require('./util.js') : root.ITV.util;

  var ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function decode(s) {
    return String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#x?[0-9a-f]+|\w+);/gi, function (m, e) {
      if (e.charAt(0) === '#') {
        var c = e.charAt(1).toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        if (!isFinite(c) || c <= 0 || c >= 0x110000) return '';
        if (c < 0x10000) return String.fromCharCode(c);
        c -= 0x10000; // astral code point (e.g. emoji): ES5 needs the surrogate pair
        return String.fromCharCode(0xD800 + (c >> 10), 0xDC00 + (c & 0x3FF));
      }
      return ENT.hasOwnProperty(e) ? ENT[e] : m;
    }).trim();
  }

  function attr(tag, name) {
    var m = tag.match(new RegExp('\\s' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')'));
    return m ? decode(m[2] != null ? m[2] : m[3]) : '';
  }

  // "20240131201500 +0200" -> epoch ms. Missing offset means UTC (per XMLTV DTD).
  function parseTime(s) {
    var m = String(s || '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{2}):?(\d{2})?/);
    if (!m) {
      m = String(s || '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?$/);
      if (!m) return 0;
    }
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    if (m[7]) {
      var sign = m[7].charAt(0) === '-' ? -1 : 1;
      var off = (Math.abs(parseInt(m[7], 10)) * 60 + parseInt(m[8] || '0', 10)) * sign;
      t -= off * 60000;
    }
    return t;
  }

  // L1: a channel id that names a property every object has ("constructor", "toString", "__proto__", "hasOwnProperty") cannot
  // live on the plain maps below: it made parse() throw (list.push on Object.prototype's own member) or replaced the
  // map's prototype. Such guide channels (and their programmes) are skipped entirely; they get no guide data.
  var OBJ = Object.prototype;
  function has(map, k) { return OBJ.hasOwnProperty.call(map, k) && !!map[k]; }

  function firstTag(body, name) {
    var m = body.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>'));
    return m ? decode(m[1]) : '';
  }

  /*
   * parse(text, opts) -> { channels: {id: {name, icon}}, programmes: {id: [{start, stop, title, desc, category}]} }
   * opts.from/opts.to bound the time window; opts.wanted is an optional {id: true} filter;
   * opts.select(channels) can compute it after the <channel> list is read.
   */
  function parse(text, opts) {
    opts = opts || {};
    var now = opts.now || Date.now();
    var from = opts.from || now - 6 * 3600000, to = opts.to || now + 36 * 3600000;
    var wanted = opts.wanted || null;
    text = String(text || '');
    var out = { channels: {}, programmes: {}, count: 0 };

    // L1: an opening tag without its closing tag made every later opening tag rescan the rest of the text (a 200 KB
    // run of "<programme " took seconds, 800 KB a minute). Scanning stops at the last closing tag, and an opening tag
    // is at most 1024 characters, so each failed start costs a bounded amount: linear in the text.
    var chText = text.slice(0, text.lastIndexOf('</channel>') + 10);
    var chRe = /<channel\s([^>]{0,1024})>([\s\S]*?)<\/channel>/g, m;
    while ((m = chRe.exec(chText))) {
      var id = attr(' ' + m[1], 'id');
      if (!id || id in OBJ) continue;
      var icon = m[2].match(/<icon\s[^>]*src\s*=\s*"([^"]*)"/);
      out.channels[id] = { name: firstTag(m[2], 'display-name'), icon: icon ? U.safeUrl(decode(icon[1])) : '' };
    }

    if (opts.select) wanted = opts.select(out.channels);
    var pText = text.slice(0, text.lastIndexOf('</programme>') + 12);
    var pRe = /<programme\s([^>]{0,1024})>([\s\S]*?)<\/programme>/g;
    while ((m = pRe.exec(pText))) {
      var a = ' ' + m[1];
      var cid = attr(a, 'channel');
      if (!cid || cid in OBJ || (wanted && !wanted[cid])) continue;
      var start = parseTime(attr(a, 'start')), stop = parseTime(attr(a, 'stop'));
      if (!start) continue;
      if (!stop || stop < start) stop = start + 3600000; // L1: a stop before the start (a typo or a missing offset) is no length; same default as no stop
      if (stop < from || start > to) continue;
      var list = out.programmes[cid] || (out.programmes[cid] = []);
      list.push({ start: start, stop: stop, title: firstTag(m[2], 'title'), desc: firstTag(m[2], 'desc'), category: firstTag(m[2], 'category') });
      out.count++;
    }
    for (var k in out.programmes) if (out.programmes.hasOwnProperty(k)) out.programmes[k].sort(function (x, y) { return x.start - y.start; });
    return out;
  }

  /* ---------- guide index ---------- */

  function Guide(data) {
    this.channels = (data && data.channels) || {};
    this.programmes = (data && data.programmes) || {};
    this.byName = null;
    this.lowerIds = null;
    this._memo = null;
    this.updated = (data && data.updated) || 0;
    // Lane C3: guide channel ids the download was asked to keep programmes for (sources.loadEpg), so "not loaded yet" and "empty" can be told apart.
    this.extra = data && Object.prototype.toString.call(data.extra) === '[object Array]' ? data.extra : [];
  }

  /*
   * Guide <-> channel matching (round 7), strongest first, no fuzzy guessing:
   *   1 the channel's tvg-id / epg id as written, 2 the same id ignoring case,
   *   3 display-name = tvg-name or channel name (normalized), 4 the same with quality / country tags
   *   stripped on both sides ("BBC One HD" <-> "BBC One", "AR: MBC 1" <-> "MBC 1"), 5 the same with
   *   Arabic spelling folded (titles.searchKey: hamza forms, Persian letters, Arabic-Indic digits).
   * Results are remembered per channel id for this guide (zapping and list rendering ask often).
   */
  var CH = null, TT = null;
  function libs() {
    if (!CH) {
      var node = typeof module !== 'undefined' && module.exports;
      CH = node ? require('./channels.js') : root.ITV.channels;
      TT = node ? require('./titles.js') : root.ITV.titles;
    }
  }
  // Name keys for matching, strongest first ('' entries dropped, no duplicates).
  function nameKeys(name, n) {
    libs();
    var out = [], a = n != null ? n : U.normalize(name);
    var b = CH ? CH.nameKey(name) : '', c = TT ? TT.searchKey(b).split(TT.ALT_SEP)[0] : '';
    [a, b, c].forEach(function (k) { if (k && out.indexOf(k) < 0) out.push(k); });
    return out;
  }
  function itemKeys(item) {
    var keys = [];
    if (item.tvgName) keys = keys.concat(nameKeys(item.tvgName));
    libs();
    var a = item._n != null ? item._n : U.normalize(item.title), b = CH ? CH.stationKey(item) : '', c = TT ? TT.searchKey(b).split(TT.ALT_SEP)[0] : '';
    [a, b, c].forEach(function (k) { if (k && keys.indexOf(k) < 0) keys.push(k); });
    return keys;
  }
  // Country of a guide channel: a tag in its display-name ("DE: Sky Sports News"), else the country suffix of
  // its id ("SkySportsNews.uk"); '' when neither says. Only unambiguous suffixes ('.ar' is Argentina, not Arabic).
  var ID_CC = { uk: 'UK', gb: 'UK', us: 'US', de: 'DE', at: 'DE', fr: 'FR', es: 'ES', it: 'IT', tr: 'TR', pt: 'PT', nl: 'NL', ru: 'RU', pl: 'PL', 'in': 'IN', ir: 'FA',
    sa: 'AR', ae: 'AR', eg: 'AR', qa: 'AR', kw: 'AR', lb: 'AR', jo: 'AR', ma: 'AR', dz: 'AR', tn: 'AR', iq: 'AR', sy: 'AR', om: 'AR', bh: 'AR', ly: 'AR' };
  function guideCountry(id, name) {
    libs();
    var cc = CH ? CH.country({ title: String(name || ''), group: '' }) : '';
    if (cc) return cc;
    var m = /\.([a-z]{2})$/i.exec(String(id || ''));
    return m ? ID_CC[m[1].toLowerCase()] || '' : '';
  }
  Guide.prototype._index = function () {
    if (this.byName) return;
    var byName = Object.create(null), lower = Object.create(null), id;
    // Guide channels with programmes first, so an empty duplicate entry never wins a name.
    var ids = [];
    for (id in this.channels) if (this.channels.hasOwnProperty(id)) ids.push(id);
    for (var pass = 0; pass < 2; pass++) for (var i = 0; i < ids.length; i++) {
      id = ids[i];
      if (has(this.programmes, id) !== !pass) continue;
      var ks = nameKeys(this.channels[id].name);
      // Every guide channel of a name is kept (channels with programmes first), so a channel of another
      // country never hides the right one.
      for (var k = 0; k < ks.length; k++) { var bl = byName[ks[k]]; if (!bl) byName[ks[k]] = [id]; else if (bl.indexOf(id) < 0 && bl.length < 8) bl.push(id); }
    }
    for (id in this.programmes) if (this.programmes.hasOwnProperty(id)) { var l = String(id).toLowerCase(); if (!lower[l]) lower[l] = id; }
    this.byName = byName; this.lowerIds = lower;
  };
  // Lane C3: an optional hook (js/core/epgmap.js, the viewer's own manual matches). fn(item, guide) -> a guide channel
  // id with programmes, or '' to let the automatic matching below decide. Set again whenever the guide is replaced.
  Guide.prototype.setOverrides = function (fn) { this._ov = typeof fn === 'function' ? fn : null; this._memo = null; };
  Guide.prototype._resolve = function (item) {
    if (this._ov) {
      var o = '';
      try { o = this._ov(item, this); } catch (e) { o = ''; } // a faulty hook never breaks the automatic match
      if (o && Object.prototype.hasOwnProperty.call(this.programmes, o) && this.programmes[o] && this.programmes[o].length) return o;
    }
    if (item.epgId && has(this.programmes, item.epgId)) return item.epgId;
    this._index();
    if (item.epgId) { var li = this.lowerIds[String(item.epgId).trim().toLowerCase()]; if (li) return li; }
    var keys = itemKeys(item), cc = null;
    for (var i = 0; i < keys.length; i++) {
      var ids = this.byName[keys[i]];
      if (!ids) continue;
      for (var j = 0; j < ids.length; j++) {
        var hit = ids[j];
        if (!has(this.programmes, hit)) continue;
        // A name match never crosses countries: "DE: Sky Sports News" is not SkySportsNews.uk.
        if (cc === null) cc = CH ? CH.country(item) : '';
        if (cc && CH && !CH.sameAudience(cc, this._gcc(hit))) continue;
        return hit;
      }
    }
    return '';
  };
  Guide.prototype._gcc = function (id) {
    var m = this._gc || (this._gc = Object.create(null));
    if (m[id] === undefined) m[id] = guideCountry(id, this.channels[id] && this.channels[id].name);
    return m[id];
  };
  Guide.prototype.resolve = function (item) {
    if (!item) return '';
    if (item._ch) item = item._ch; // a programme card (On TV, Sports Center) stands for its channel
    var memo = this._memo || (this._memo = Object.create(null)), id = item.id;
    if (id && memo[id] !== undefined) return memo[id];
    var r = this._resolve(item);
    if (id) memo[id] = r;
    return r;
  };
  // Forget remembered matches (the channel list changed).
  Guide.prototype.clearMemo = function () { this._memo = null; };

  Guide.prototype.list = function (item) {
    var id = this.resolve(item);
    return id ? this.programmes[id] : [];
  };

  // Returns {now, next} (either may be null).
  Guide.prototype.nowNext = function (item, at) {
    var list = this.list(item);
    at = at || Date.now();
    var lo = 0, hi = list.length - 1, idx = -1;
    while (lo <= hi) { // last programme with start <= at
      var mid = (lo + hi) >> 1;
      if (list[mid].start <= at) { idx = mid; lo = mid + 1; } else hi = mid - 1;
    }
    var now = idx >= 0 && list[idx].stop > at ? list[idx] : null;
    var next = list[idx + 1] || null;
    return { now: now, next: next };
  };

  Guide.prototype.between = function (item, from, to) {
    return this.list(item).filter(function (p) { return p.stop > from && p.start < to; });
  };

  // Merge provider short-EPG data into the guide under a synthetic id.
  Guide.prototype.put = function (key, programmes) { this.programmes[key] = programmes; this.byName = null; this._memo = null; this._ends = null; };

  // Programmes whose title contains every word of q, airing between from and to, soonest first.
  // Returns [{key, prog}]; key is the guide channel id (map it to channels with resolve()).
  Guide.prototype.search = function (q, from, to, limit) {
    var words = U.normalize(q).split(' ').filter(Boolean), out = [];
    if (!words.length) return out;
    for (var key in this.programmes) if (this.programmes.hasOwnProperty(key)) {
      var list = this.programmes[key];
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (p.stop <= from || p.start >= to) continue;
        // Title and XMLTV category (round 7: "football" finds football programmes), normalized once per programme.
        if (p._n == null) p._n = U.normalize(p.title + (p.category ? ' ' + p.category : ''));
        var ok = true;
        for (var w = 0; w < words.length && ok; w++) if (p._n.indexOf(words[w]) < 0) ok = false;
        if (ok) out.push({ key: key, prog: p });
      }
    }
    out.sort(function (a, b) { return a.prog.start - b.prog.start; });
    return out.slice(0, limit || 50);
  };

  // When the guide's programmes run out (latest stop time; 0 for an empty guide). Computed once.
  Guide.prototype.endsAt = function () {
    if (this._ends != null) return this._ends;
    var end = 0;
    for (var k in this.programmes) if (this.programmes.hasOwnProperty(k)) { var l = this.programmes[k]; if (l.length && l[l.length - 1].stop > end) end = l[l.length - 1].stop; }
    return (this._ends = end);
  };

  Guide.prototype.isEmpty = function () { for (var k in this.programmes) if (this.programmes.hasOwnProperty(k)) return false; return true; };

  /*
   * Whether the guide should be fetched again (upkeep, every 15 min and on resume): it is older than
   * maxAgeMs, or it has programmes but they end within 3 hours; never more than once per retryMs.
   * s: {now, at (downloaded), tried (last attempt), maxAgeMs, retryMs, endsAt}
   */
  function refreshDue(s) {
    if (s.now - (s.tried || 0) <= s.retryMs) return false;
    if (s.now - (s.at || 0) > s.maxAgeMs) return true;
    return !!s.endsAt && s.endsAt - s.now < 3 * 3600000;
  }

  function progress(p, at) {
    if (!p) return 0;
    return U.clamp((at - p.start) / Math.max(1, p.stop - p.start), 0, 1);
  }

  var api = { parse: parse, parseTime: parseTime, decode: decode, Guide: Guide, progress: progress, refreshDue: refreshDue, nameKeys: nameKeys, itemKeys: itemKeys, guideCountry: guideCountry };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.xmltv = api; }
})(this);
