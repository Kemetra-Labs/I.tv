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
    this.session = null; // engine session of the current load, echoed with every event
    this.extTrack = null;
    this.early4 = 0; this.early4Url = '';
    var self = this;
    function fwd(type) { return function () { self.onEvent(type, null, self.session); }; }
    video.addEventListener('playing', function () { self.early4 = 0; self.onEvent('playing', null, self.session); });
    video.addEventListener('waiting', fwd('waiting'));
    video.addEventListener('stalled', fwd('waiting'));
    video.addEventListener('pause', fwd('paused'));
    video.addEventListener('ended', fwd('ended'));
    // timeupdate also catches subtitle cues that arrived since the last check (see _checkCues).
    video.addEventListener('timeupdate', function () { self._checkCues(); self.onEvent('time', null, self.session); });
    video.addEventListener('loadedmetadata', function () {
      if (self.startAt > 0 && isFinite(video.duration)) { try { video.currentTime = self.startAt; } catch (e) { /* ignore */ } }
      self.startAt = 0;
      self.onEvent('ready', null, self.session);
      self.onEvent('tracks', null, self.session);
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
      // Raw detail for diagnostics: MediaError code and the element's readyState / networkState.
      self.onEvent('error', { cls: c === 3 || (c === 4 && (!early4 || self.early4 > 2)) ? 'unsupported' : 'network',
        detail: { mediaError: c, readyState: video.readyState, networkState: video.networkState } }, self.session);
    });
    if (video.audioTracks && video.audioTracks.addEventListener) {
      video.audioTracks.addEventListener('addtrack', fwd('tracks'));
    }
    if (video.textTracks && video.textTracks.addEventListener) {
      video.textTracks.addEventListener('addtrack', fwd('tracks'));
      // A track switched on (mode change) gets the current delay and position. TextTrackList 'change'
      // fires on mode changes only, not when cues are added: cues that arrive later (segmented or
      // in-band captions) are caught by _checkCues on timeupdate, external files by their 'load'.
      video.textTracks.addEventListener('change', function () { self._applyCues(); });
    }
    this.subDelay = 0;
    this.subPos = 'bottom';
    this.blobUrl = '';
    this.xhr = null;
    this.styleEl = null;
  }

  Html5Adapter.prototype.load = function (url, startSec, session) {
    this.stop(); // events from the old source still carry its session and are dropped by the engine
    this.session = session == null ? null : session;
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
    this.session = null; // late events after a stop belong to no load
    try { v.pause(); } catch (e) { /* ignore */ }
    if (this.extTrack && this.extTrack.parentNode) this.extTrack.parentNode.removeChild(this.extTrack);
    this.extTrack = null;
    this.cuesTouched = false; this.cueTrack = null; this.cueN = 0;
    if (this.xhr) { try { this.xhr.abort(); } catch (e) { /* ignore */ } this.xhr = null; }
    if (this.blobUrl) { try { root.URL.revokeObjectURL(this.blobUrl); } catch (e) { /* ignore */ } this.blobUrl = ''; }
    if (v.getAttribute('src')) {
      v.removeAttribute('src');
      try { v.load(); } catch (e) { /* releases the decoder and network connection */ }
    }
  };
  Html5Adapter.prototype.position = function () { return this.v.currentTime || 0; };
  Html5Adapter.prototype.duration = function () { var d = this.v.duration; return isFinite(d) ? d : 0; };
  Html5Adapter.prototype.paused = function () { return this.v.paused; };
  // Seconds of video buffered ahead of the playing position (HTMLMediaElement.buffered), or -1 when the element does not say.
  // The range that holds the position counts (a small gap at its start is tolerated: currentTime can sit just before a
  // range's start while a seek lands); no range there means nothing is buffered ahead, 0.
  Html5Adapter.prototype.bufferedAhead = function () {
    try {
      var b = this.v.buffered, t = this.v.currentTime || 0;
      if (!b || typeof b.length !== 'number') return -1;
      for (var i = 0; i < b.length; i++) if (b.start(i) <= t + 0.5 && b.end(i) >= t) return Math.max(0, b.end(i) - t);
      return 0;
    } catch (e) { return -1; }
  };

  function label(t, i, kindWord) { return t.label || (t.language ? t.language.toUpperCase() : kindWord + ' ' + (i + 1)); }

  Html5Adapter.prototype.audioTracks = function () {
    var at = this.v.audioTracks, out = [];
    if (!at) return out;
    for (var i = 0; i < at.length; i++) out.push({ index: i, lang: at[i].language || '', label: label(at[i], i, 'Audio'), kind: at[i].kind || '', active: !!at[i].enabled });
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
      out.push({ index: i, lang: tt[i].language || '', label: label(tt[i], i, 'Subtitles'), kind: tt[i].kind, active: tt[i].mode === 'showing' });
    }
    return out;
  };
  Html5Adapter.prototype.selectText = function (idx) {
    var tt = this.v.textTracks;
    if (!tt) return;
    for (var i = 0; i < tt.length; i++) tt[i].mode = i === idx ? 'showing' : 'disabled';
    this._applyCues();
  };
  // External subtitles (http/https only): WebVTT directly; SRT is downloaded and converted to WebVTT
  // (ITV.subs.srtToVtt). A cross-origin SRT needs the server to allow CORS, or the download fails
  // and no track is added. No source I.tv supports supplies subtitle URLs today (see LEDGER).
  Html5Adapter.prototype.addExternalSubtitle = function (url, lang) {
    if (!U.isHttpUrl(url)) return false;
    var self = this, S = root.ITV.subs;
    function attach(src) {
      var t = document.createElement('track');
      t.kind = 'subtitles'; t.src = src; t.srclang = lang || 'und'; t.label = (lang || 'External').toUpperCase();
      t.addEventListener('load', function () { self._applyCues(); });
      self.v.appendChild(t);
      self.extTrack = t;
    }
    if (!S || !S.isSrt(url)) { attach(url); return true; }
    if (typeof XMLHttpRequest === 'undefined') return false;
    var x = new XMLHttpRequest(), loadedFor = this.url;
    this.xhr = x;
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      if (self.xhr === x) self.xhr = null;
      if (self.url !== loadedFor || x.status < 200 || x.status >= 300) return; // another stream, or failed
      var vtt = S.srtToVtt(x.responseText);
      var src = '';
      try {
        if (root.Blob && root.URL && root.URL.createObjectURL) { src = root.URL.createObjectURL(new root.Blob([vtt], { type: 'text/vtt' })); self.blobUrl = src; }
      } catch (e) { src = ''; }
      if (!src) src = 'data:text/vtt;charset=utf-8,' + encodeURIComponent(vtt);
      attach(src);
    };
    try { x.open('GET', url, true); x.send(); } catch (e) { this.xhr = null; return false; }
    return true;
  };

  /* ---------- subtitle timing and look ---------- */
  // Cue times can only be shifted where the cues are reachable: a subtitle track that is showing
  // and has loaded cues. Original times are kept on the cue so repeated changes never drift.
  Html5Adapter.prototype._showingTrack = function () {
    var tt = this.v.textTracks;
    if (!tt) return null;
    for (var i = 0; i < tt.length; i++) if ((tt[i].kind === 'subtitles' || tt[i].kind === 'captions') && tt[i].mode === 'showing') return tt[i];
    return null;
  };
  Html5Adapter.prototype.canSubtitleDelay = function () {
    var t = this._showingTrack();
    return !!(t && t.cues && t.cues.length);
  };
  // Only a user setting changes cues: with no delay and the 'bottom' position, provider cues keep
  // their own timing and placement (cue.line is never written then). Original values are kept on the
  // cue (itvStart / itvEnd / itvLine) so repeated changes never drift and 'bottom' restores the
  // provider's line exactly. The string 'auto' is never written: on Chromium 38 / 47 VTTCue.line is
  // still a long (auto reads as -1) and assigning 'auto' turns into 0, the top line.
  Html5Adapter.prototype._neutral = function () { return !this.subDelay && this.subPos !== 'raised'; };
  Html5Adapter.prototype._applyCues = function () {
    var t = this._showingTrack();
    this.cueTrack = t; this.cueN = t && t.cues ? t.cues.length : 0;
    if (!t || !t.cues) return;
    // Once anything was changed, keep visiting (a return to the defaults restores the originals,
    // also on another track that was shifted while it was showing).
    if (this._neutral() && !this.cuesTouched) return;
    var d = this.subDelay, raised = this.subPos === 'raised';
    for (var i = 0; i < t.cues.length; i++) {
      var c = t.cues[i];
      if (c.itvStart == null) { c.itvStart = c.startTime; c.itvEnd = c.endTime; if ('line' in c) c.itvLine = c.line; }
      var s = Math.max(0, c.itvStart + d), e = Math.max(s, c.itvEnd + d);
      try { if (c.startTime !== s) c.startTime = s; if (c.endTime !== e) c.endTime = e; } catch (err) { /* read-only on this engine */ }
      if (!('line' in c)) continue;
      var line = raised ? -4 : c.itvLine;
      try { if (line != null && c.line !== line) c.line = line; } catch (err) { /* ignore */ }
    }
    this.cuesTouched = true;
  };
  // Called on timeupdate: when the showing track gained cues (HLS WebVTT segments, in-band captions)
  // or another track is showing, apply the current delay and position to them too. Cheap when nothing
  // changed (a length and two flags), and skipped entirely while the settings are the defaults.
  Html5Adapter.prototype._checkCues = function () {
    if (this._neutral() && !this.cuesTouched) return;
    var t = this._showingTrack(), cs = t && t.cues, n = cs ? cs.length : 0;
    if (t === this.cueTrack && n === this.cueN && (!n || (cs[0].itvStart != null && cs[n - 1].itvStart != null))) return;
    this._applyCues();
  };
  Html5Adapter.prototype.setSubtitleDelay = function (sec) { this.subDelay = Number(sec) || 0; this._applyCues(); };
  // style: {subSize, subColor, subBg, subPos} (see js/player/subs.js). ::cue rules are only injected
  // when the style differs from the default, so the browser's own look stays otherwise.
  Html5Adapter.prototype.setSubtitleStyle = function (st) {
    var S = root.ITV.subs;
    if (!S) return;
    st = S.style(st);
    this.subPos = st.subPos;
    var css = S.cueCss(st);
    if (!this.styleEl) {
      if (!css) return;
      this.styleEl = document.createElement('style');
      document.head.appendChild(this.styleEl);
    }
    this.styleEl.textContent = css;
    this._applyCues();
  };

  // What the element reports: decoded picture size only. Codec and bitrate are not exposed by
  // HTMLVideoElement, so they are left out rather than guessed.
  Html5Adapter.prototype.streamInfo = function () {
    var v = this.v, o = {};
    if (v.videoWidth > 0 && v.videoHeight > 0) { o.width = v.videoWidth; o.height = v.videoHeight; }
    return o;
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
