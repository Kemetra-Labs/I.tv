/* M3U / M3U8 playlist parser and Xtream Codes URL helper. ES5 so it runs on older TV engines. */
(function (root) {
  'use strict';

  // Final review (TV-3): one compiled pattern per attribute name, and no copy of the line per lookup.
  var ATTR_RE = {};
  function attr(line, name) {
    var re = ATTR_RE[name] || (ATTR_RE[name] = new RegExp('(?:^|[\\s,])' + name + '="([^"]*)"', 'i'));
    var m = re.exec(line);
    return m ? m[1].trim() : '';
  }
  // Every catch-up attribute name holds one of these: entries without any (most) skip those lookups.
  var CATCHUP_HINT = /catchup|tvg-rec|timeshift/i;

  // Name is the text after the first comma that sits outside quoted attributes, so titles may
  // contain commas ("Crouching Tiger, Hidden Dragon").
  function titleOf(line) {
    var inQuote = false;
    for (var i = 0; i < line.length; i++) {
      var c = line.charAt(i);
      if (c === '"') inQuote = !inQuote;
      else if (c === ',' && !inQuote) return line.substring(i + 1).trim();
    }
    return '';
  }

  // An HLS media/master manifest is a single stream, not a channel list.
  function isHlsManifest(text) {
    return /#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE|PLAYLIST-TYPE|MEDIA:)/.test(String(text || '').slice(0, 20000));
  }

  // Guess the content kind from Xtream-style URL paths, which m3u_plus exports use.
  function kindOf(url) {
    if (/\/movie\/[^\/]+\/[^\/]+\/[^\/]+$/i.test(url)) return 'movie';
    if (/\/series\/[^\/]+\/[^\/]+\/[^\/]+$/i.test(url)) return 'episode';
    return 'live';
  }

  // A numeric attribute: the entry's own value whenever it gives one (an explicit 0 included: catchup-days="0"
  // turns a header default off), else `dflt`. `names` are tried in order; an unparsable value counts as absent.
  function numAttr(line, names, dflt, isFloat) {
    for (var i = 0; i < names.length; i++) {
      var v = attr(line, names[i]);
      if (v === '') continue;
      var n = isFloat ? parseFloat(v) : parseInt(v, 10);
      if (!isNaN(n)) return n;
    }
    return dflt;
  }

  function isStreamLine(line) {
    // Reject obviously unsafe schemes; keep http(s), rtmp/rtsp/udp (the platform may refuse them later).
    return /^(https?|rtmp|rtsp|udp|rtp):\/\//i.test(line) || /^[\w.\-\/]+\.(m3u8|ts|mp4|mkv)$/i.test(line);
  }

  /*
   * parseFull(text) -> { channels, epgUrl, skipped, manifest }
   * Each channel: { name, logo, group, tvgId, tvgName, chno, url, num, kind, catchup, catchupDays, catchupSource,
   *   timeshift, catchupCorrection }
   * Catch-up attributes on the #EXTM3U line (catchup, catchup-source, catchup-days, catchup-correction) are
   * defaults for every entry that does not give its own (the convention Kodi's pvr.iptvsimple follows).
   */
  function parseFull(text) {
    text = String(text || '');
    var out = { channels: [], epgUrl: '', skipped: 0, manifest: false };
    if (isHlsManifest(text)) { out.manifest = true; return out; }
    var lines = text.replace(/^﻿/, '').replace(/\r/g, '').split('\n');
    var pending = null, head = { catchup: '', catchupSource: '', catchupDays: 0, catchupCorrection: 0 };
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (line.indexOf('#EXTM3U') === 0) {
        out.epgUrl = attr(line, 'x-tvg-url') || attr(line, 'url-tvg') || out.epgUrl;
        head.catchup = attr(line, 'catchup') || attr(line, 'catchup-type') || head.catchup;
        head.catchupSource = attr(line, 'catchup-source') || head.catchupSource;
        head.catchupDays = numAttr(line, ['catchup-days'], head.catchupDays);
        head.catchupCorrection = numAttr(line, ['catchup-correction'], head.catchupCorrection, true);
      } else if (line.indexOf('#EXTINF') === 0) {
        if (pending) out.skipped++; // previous entry had no URL
        var cu = CATCHUP_HINT.test(line);
        pending = {
          name: titleOf(line) || attr(line, 'tvg-name'),
          logo: attr(line, 'tvg-logo'),
          group: attr(line, 'group-title'),
          tvgId: attr(line, 'tvg-id'),
          tvgName: attr(line, 'tvg-name'),
          chno: parseInt(attr(line, 'tvg-chno'), 10) || 0,
          catchup: cu ? attr(line, 'catchup') || attr(line, 'catchup-type') || head.catchup : head.catchup,
          catchupDays: cu ? numAttr(line, ['catchup-days', 'tvg-rec'], head.catchupDays || 0) : head.catchupDays || 0,
          catchupSource: cu ? attr(line, 'catchup-source') || head.catchupSource : head.catchupSource,
          // SIPTV-style `timeshift="N"`: shift mode with N days (used only when no catchup mode is given).
          timeshift: cu ? parseInt(attr(line, 'timeshift'), 10) || 0 : 0,
          catchupCorrection: cu ? numAttr(line, ['catchup-correction'], head.catchupCorrection || 0, true) : head.catchupCorrection || 0
        };
      } else if (line.indexOf('#EXTGRP:') === 0 && pending) {
        pending.group = pending.group || line.substring(8).trim();
      } else if (line.charAt(0) === '#') {
        continue;
      } else if (!isStreamLine(line)) {
        out.skipped++;
        pending = null;
      } else {
        var ch = pending || { name: '', logo: '', group: '', tvgId: '', tvgName: '', chno: 0, catchup: '', catchupDays: 0, catchupSource: '', timeshift: 0, catchupCorrection: 0 };
        ch.url = line;
        if (!ch.name) ch.name = line.split('?')[0].split('/').pop();
        if (!ch.name) ch.name = '#' + (out.channels.length + 1); // L1: an address ending in a slash left the name empty
        if (!ch.group) ch.group = 'Uncategorized';
        ch.kind = kindOf(line.split('?')[0]);
        ch.num = out.channels.length + 1;
        out.channels.push(ch);
        pending = null;
      }
    }
    if (pending) out.skipped++;
    return out;
  }

  function parse(text) { return parseFull(text).channels; }

  function trimSlash(s) { return String(s || '').replace(/\/+$/, ''); }

  function xtreamUrl(server, user, pass) {
    return trimSlash(server) + '/get.php?username=' + encodeURIComponent(user) +
      '&password=' + encodeURIComponent(pass) + '&type=m3u_plus&output=ts';
  }

  var api = { parse: parse, parseFull: parseFull, xtreamUrl: xtreamUrl, isHlsManifest: isHlsManifest, kindOf: kindOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.M3U = api; root.ITV = root.ITV || {}; root.ITV.m3u = api; }
})(this);
