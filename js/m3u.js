/* M3U / M3U8 playlist parser and Xtream Codes URL helper. ES5 so it runs on older webOS. */
(function (root) {
  'use strict';

  function attr(line, name) {
    var re = new RegExp(name + '="([^"]*)"', 'i');
    var m = line.match(re);
    return m ? m[1] : '';
  }

  // Name is the text after the last comma that sits outside quotes.
  function titleOf(line) {
    var inQuote = false, idx = -1;
    for (var i = 0; i < line.length; i++) {
      var c = line.charAt(i);
      if (c === '"') inQuote = !inQuote;
      else if (c === ',' && !inQuote) idx = i;
    }
    return idx >= 0 ? line.substring(idx + 1).trim() : '';
  }

  function parse(text) {
    var lines = String(text || '').replace(/\r/g, '').split('\n');
    var channels = [];
    var pending = null;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (line.indexOf('#EXTINF') === 0) {
        pending = {
          name: titleOf(line) || attr(line, 'tvg-name'),
          logo: attr(line, 'tvg-logo'),
          group: attr(line, 'group-title'),
          tvgId: attr(line, 'tvg-id')
        };
      } else if (line.indexOf('#EXTGRP:') === 0 && pending) {
        pending.group = pending.group || line.substring(8).trim();
      } else if (line.charAt(0) === '#') {
        continue;
      } else {
        var ch = pending || { name: '', logo: '', group: '', tvgId: '' };
        ch.url = line;
        if (!ch.name) ch.name = line.split('/').pop();
        if (!ch.group) ch.group = 'Uncategorized';
        ch.num = channels.length + 1;
        channels.push(ch);
        pending = null;
      }
    }
    return channels;
  }

  function trimSlash(s) { return String(s || '').replace(/\/+$/, ''); }

  function xtreamUrl(server, user, pass) {
    return trimSlash(server) + '/get.php?username=' + encodeURIComponent(user) +
      '&password=' + encodeURIComponent(pass) + '&type=m3u_plus&output=ts';
  }

  var api = { parse: parse, xtreamUrl: xtreamUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.M3U = api;
})(this);
