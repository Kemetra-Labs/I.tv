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

    var chRe = /<channel\s([^>]*)>([\s\S]*?)<\/channel>/g, m;
    while ((m = chRe.exec(text))) {
      var id = attr(' ' + m[1], 'id');
      if (!id) continue;
      var icon = m[2].match(/<icon\s[^>]*src\s*=\s*"([^"]*)"/);
      out.channels[id] = { name: firstTag(m[2], 'display-name'), icon: icon ? U.safeUrl(decode(icon[1])) : '' };
    }

    if (opts.select) wanted = opts.select(out.channels);
    var pRe = /<programme\s([^>]*)>([\s\S]*?)<\/programme>/g;
    while ((m = pRe.exec(text))) {
      var a = ' ' + m[1];
      var cid = attr(a, 'channel');
      if (!cid || (wanted && !wanted[cid])) continue;
      var start = parseTime(attr(a, 'start')), stop = parseTime(attr(a, 'stop'));
      if (!start) continue;
      if (!stop) stop = start + 3600000;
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
    this.updated = (data && data.updated) || 0;
  }

  // Exact id first, then an exact normalized display-name match. No fuzzy guessing.
  Guide.prototype.resolve = function (item) {
    if (!item) return '';
    if (item.epgId && this.programmes[item.epgId]) return item.epgId;
    if (!this.byName) {
      this.byName = {};
      for (var id in this.channels) if (this.channels.hasOwnProperty(id)) {
        var n = U.normalize(this.channels[id].name);
        if (n && !this.byName[n]) this.byName[n] = id;
      }
    }
    // Catalog items carry their normalized title (_n): no normalize work per call for the title.
    var a = item.tvgName ? this.byName[U.normalize(item.tvgName)] : '';
    if (a && this.programmes[a]) return a;
    var b = this.byName[item._n != null ? item._n : U.normalize(item.title)];
    if (b && this.programmes[b]) return b;
    return '';
  };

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
  Guide.prototype.put = function (key, programmes) { this.programmes[key] = programmes; this.byName = null; };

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
        if (p._n == null) p._n = U.normalize(p.title); // normalized once per programme, on first search
        var ok = true;
        for (var w = 0; w < words.length && ok; w++) if (p._n.indexOf(words[w]) < 0) ok = false;
        if (ok) out.push({ key: key, prog: p });
      }
    }
    out.sort(function (a, b) { return a.prog.start - b.prog.start; });
    return out.slice(0, limit || 50);
  };

  Guide.prototype.isEmpty = function () { for (var k in this.programmes) if (this.programmes.hasOwnProperty(k)) return false; return true; };

  function progress(p, at) {
    if (!p) return 0;
    return U.clamp((at - p.start) / Math.max(1, p.stop - p.start), 0, 1);
  }

  var api = { parse: parse, parseTime: parseTime, decode: decode, Guide: Guide, progress: progress };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.xmltv = api; }
})(this);
