/*
 * HTML5 <video> adapter (LG webOS native pipeline and desktop browsers).
 * webOS plays HLS and MPEG-TS through <video>; desktop Chrome/Firefox cannot play HLS without extra
 * libraries, so browser results say nothing about TV playback.
 */
(function (root) {
  'use strict';
  var U = root.ITV.util;

  function Html5Adapter(video) {
    this.v = video;
    this.onEvent = function () {};
    this.extTrack = null;
    this.early4 = 0; this.early4Url = '';
    var self = this;
    function fwd(type) { return function () { self.onEvent(type); }; }
    video.addEventListener('playing', function () { self.early4 = 0; self.onEvent('playing'); });
    video.addEventListener('waiting', fwd('waiting'));
    video.addEventListener('stalled', fwd('waiting'));
    video.addEventListener('pause', fwd('paused'));
    video.addEventListener('ended', fwd('ended'));
    video.addEventListener('timeupdate', fwd('time'));
    video.addEventListener('loadedmetadata', function () {
      if (self.startAt > 0 && isFinite(video.duration)) { try { video.currentTime = self.startAt; } catch (e) { /* ignore */ } }
      self.startAt = 0;
      self.onEvent('ready');
      self.onEvent('tracks');
    });
    video.addEventListener('error', function () {
      if (!video.getAttribute('src') || video.getAttribute('src') !== self.url) return; // our own reset or an old source
      var c = video.error ? video.error.code : 0;
      // 2 network, 3 decode, 4 source not supported. Chromium also reports refused connections and
      // 403/5xx answers as 4 (common while an IPTV server still holds the previous connection), so
      // a 4 before any metadata arrived is retried as a network error; only a decode error (3) or a
      // 4 after metadata is treated as a format the TV cannot play.
      // Two in a row for the same URL are enough benefit of the doubt: the third is unsupported.
      var early4 = c === 4 && video.readyState === 0;
      if (early4) self.early4 = self.early4Url === self.url ? self.early4 + 1 : 1;
      self.early4Url = self.url;
      self.onEvent('error', c === 3 || (c === 4 && (!early4 || self.early4 > 2)) ? 'unsupported' : 'network');
    });
    if (video.audioTracks && video.audioTracks.addEventListener) {
      video.audioTracks.addEventListener('addtrack', fwd('tracks'));
    }
    if (video.textTracks && video.textTracks.addEventListener) {
      video.textTracks.addEventListener('addtrack', fwd('tracks'));
    }
  }

  Html5Adapter.prototype.load = function (url, startSec) {
    this.stop();
    this.startAt = startSec || 0;
    this.url = url;
    this.v.src = url;
    var p = this.v.play();
    if (p && p.catch) p.catch(function () { /* failures arrive through the 'error' event */ });
  };
  Html5Adapter.prototype.play = function () { var p = this.v.play(); if (p && p.catch) p.catch(function () {}); };
  Html5Adapter.prototype.pause = function () { this.v.pause(); };
  Html5Adapter.prototype.seek = function (sec) { try { this.v.currentTime = sec; } catch (e) { /* not seekable */ } };
  Html5Adapter.prototype.stop = function () {
    var v = this.v;
    try { v.pause(); } catch (e) { /* ignore */ }
    if (this.extTrack && this.extTrack.parentNode) this.extTrack.parentNode.removeChild(this.extTrack);
    this.extTrack = null;
    if (v.getAttribute('src')) {
      v.removeAttribute('src');
      try { v.load(); } catch (e) { /* releases the decoder and network connection */ }
    }
  };
  Html5Adapter.prototype.position = function () { return this.v.currentTime || 0; };
  Html5Adapter.prototype.duration = function () { var d = this.v.duration; return isFinite(d) ? d : 0; };
  Html5Adapter.prototype.paused = function () { return this.v.paused; };

  function label(t, i, kindWord) { return t.label || (t.language ? t.language.toUpperCase() : kindWord + ' ' + (i + 1)); }

  Html5Adapter.prototype.audioTracks = function () {
    var at = this.v.audioTracks, out = [];
    if (!at) return out;
    for (var i = 0; i < at.length; i++) out.push({ index: i, lang: at[i].language || '', label: label(at[i], i, 'Audio'), active: !!at[i].enabled });
    return out;
  };
  Html5Adapter.prototype.selectAudio = function (idx) {
    var at = this.v.audioTracks;
    if (!at) return;
    for (var i = 0; i < at.length; i++) at[i].enabled = i === idx;
  };
  Html5Adapter.prototype.textTracks = function () {
    var tt = this.v.textTracks, out = [];
    if (!tt) return out;
    for (var i = 0; i < tt.length; i++) {
      if (tt[i].kind !== 'subtitles' && tt[i].kind !== 'captions') continue;
      out.push({ index: i, lang: tt[i].language || '', label: label(tt[i], i, 'Subtitles'), active: tt[i].mode === 'showing' });
    }
    return out;
  };
  Html5Adapter.prototype.selectText = function (idx) {
    var tt = this.v.textTracks;
    if (!tt) return;
    for (var i = 0; i < tt.length; i++) tt[i].mode = i === idx ? 'showing' : 'disabled';
  };
  // External WebVTT subtitles (http/https only).
  Html5Adapter.prototype.addExternalSubtitle = function (url, lang) {
    if (!U.isHttpUrl(url)) return false;
    var t = document.createElement('track');
    t.kind = 'subtitles'; t.src = url; t.srclang = lang || 'und'; t.label = (lang || 'External').toUpperCase();
    this.v.appendChild(t);
    this.extTrack = t;
    return true;
  };
  Html5Adapter.prototype.setAspect = function (mode) {
    this.v.style.objectFit = mode === 'cover' ? 'cover' : mode === 'fill' ? 'fill' : 'contain';
  };
  // rect: {x, y, w, h} in 1920x1080 space, or null for full screen. Moving the element keeps the stream.
  Html5Adapter.prototype.setRect = function (r) {
    var s = this.v.style;
    if (!r) { s.left = '0px'; s.top = '0px'; s.width = '1920px'; s.height = '1080px'; return; }
    s.left = r.x + 'px'; s.top = r.y + 'px'; s.width = r.w + 'px'; s.height = r.h + 'px';
  };
  Html5Adapter.prototype.setMuted = function (m) { this.v.muted = !!m; };

  root.ITV.Html5Adapter = Html5Adapter;
})(this);
