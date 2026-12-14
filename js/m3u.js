/* M3U / M3U8 playlist parser and Xtream Codes URL helper. ES5 so it runs on older TV engines. */
(function (root) {
  'use strict';

  function attr(line, name) {
    var re = new RegExp('[\\s,]' + name + '="([^"]*)"', 'i');
    var m = (' ' + line).match(re);
    return m ? m[1].trim() : '';
  }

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

  function isStreamLine(line) {
    // Reject obviously unsafe schemes; keep http(s), rtmp/rtsp/udp (the platform may refuse them later).
    return /^(https?|rtmp|rtsp|udp|rtp):\/\//i.test(line) || /^[\w.\-\/]+\.(m3u8|ts|mp4|mkv)$/i.test(line);
  }

  /*
   * parseFull(text) -> { channels, epgUrl, skipped, manifest }
   * Each channel: { name, logo, group, tvgId, tvgName, chno, url, num, kind, catchup, catchupDays, catchupSource }
   */
  function parseFull(text) {
    text = String(text || '');
    var out = { channels: [], epgUrl: '', skipped: 0, manifest: false };
    if (isHlsManifest(text)) { out.manifest = true; return out; }
    var lines = text.replace(/^﻿/, '').replace(/\r/g, '').split('\n');
    var pending = null;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (line.indexOf('#EXTM3U') === 0) {
        out.epgUrl = attr(line, 'x-tvg-url') || attr(line, 'url-tvg') || out.epgUrl;
      } else if (line.indexOf('#EXTINF') === 0) {
        if (pending) out.skipped++; // previous entry had no URL
        pending = {
          name: titleOf(line) || attr(line, 'tvg-name'),
          logo: attr(line, 'tvg-logo'),
          group: attr(line, 'group-title'),
          tvgId: attr(line, 'tvg-id'),
          tvgName: attr(line, 'tvg-name'),
          chno: parseInt(attr(line, 'tvg-chno'), 10) || 0,
          catchup: attr(line, 'catchup') || attr(line, 'catchup-type'),
          catchupDays: parseInt(attr(line, 'catchup-days') || attr(line, 'tvg-rec'), 10) || 0,
          catchupSource: attr(line, 'catchup-source')
        };
      } else if (line.indexOf('#EXTGRP:') === 0 && pending) {
        pending.group = pending.group || line.substring(8).trim();
      } else if (line.charAt(0) === '#') {
        continue;
      } else if (!isStreamLine(line)) {
        out.skipped++;
        pending = null;
      } else {
        var ch = pending || { name: '', logo: '', group: '', tvgId: '', tvgName: '', chno: 0, catchup: '', catchupDays: 0, catchupSource: '' };
        ch.url = line;
        if (!ch.name) ch.name = line.split('?')[0].split('/').pop();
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
