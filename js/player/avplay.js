/*
 * Samsung Tizen AVPlay adapter (webapis.avplay). AVPlay plays HLS, MPEG-TS and MP4 on Samsung TVs with
 * hardware decoding and exposes audio/subtitle tracks. Times are milliseconds in the API, seconds here.
 * Reference: developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html
 * DEVICE VALIDATION REQUIRED: written against the documented API, not yet run on a Samsung TV.
 */
(function (root) {
  'use strict';

  function AvplayAdapter(objectEl) {
    this.el = objectEl;            // <object type="application/avplayer">
    this.av = root.webapis.avplay;
    this.onEvent = function () {};
    this.pos = 0;
    this.isPaused = false;
    this.rect = null;
    this.aspect = 'contain';
    this.loadId = 0;
    this.session = null; // engine session of the current load, echoed with every event
  }

  // AVPlayError names from the API reference (onerror). Only the error name is kept, never a URL.
  // NOT_SUPPORTED_FILE / NOT_SUPPORTED_FORMAT -> unsupported; INVALID_URI -> unavailable (does not
  // get better with retries); everything else (CONNECTION_FAILED, GENEREIC, ...) -> network.
  AvplayAdapter.classify = function (type) {
    var t = String(type || '').replace(/[^\w]/g, '').slice(0, 60);
    var cls = /UNSUPPORTED|NOT_SUPPORTED|CODEC|FORMAT/i.test(t) ? 'unsupported' : /INVALID_URI/i.test(t) ? 'unavailable' : 'network';
    return { cls: cls, detail: { avplayError: t || 'UNKNOWN' } };
  };

  AvplayAdapter.isAvailable = function () { return !!(root.webapis && root.webapis.avplay); };

  AvplayAdapter.prototype._state = function () { try { return this.av.getState(); } catch (e) { return 'NONE'; } };

  AvplayAdapter.prototype._applyRect = function () {
    var r = this.rect || { x: 0, y: 0, w: 1920, h: 1080 };
    var s = this.el.style;
    s.left = r.x + 'px'; s.top = r.y + 'px'; s.width = r.w + 'px'; s.height = r.h + 'px';
    var st = this._state();
    if (st === 'NONE') return;
    // AVPlay always uses a 1920x1080 coordinate space, independent of the app resolution.
    var k = 1920 / (window.innerWidth || 1920);
    try { this.av.setDisplayRect(Math.round(r.x * k), Math.round(r.y * k), Math.round(r.w * k), Math.round(r.h * k)); } catch (e) { /* ignore */ }
  };

  AvplayAdapter.prototype.load = function (url, startSec, session) {
    var self = this, id = ++this.loadId;
    this.stop();
    this.session = session == null ? null : session;
    this.pos = 0;
    this.isPaused = false;
    var av = this.av;
    try {
      av.open(url);
      av.setListener({
        onbufferingstart: function () { if (id === self.loadId) { self.bufPct = -1; self.onEvent('waiting', null, session); } },
        // AVPlay reports its own buffering progress (0-100) between start and complete. Kept for the player's indicator; DEVICE
        // VALIDATION REQUIRED (written from the API reference).
        onbufferingprogress: function (percent) { if (id === self.loadId) { var n = Number(percent); self.bufPct = isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : -1; } },
        onbufferingcomplete: function () { if (id === self.loadId) { self.bufPct = -1; if (!self.isPaused) self.onEvent('playing', null, session); } },
        oncurrentplaytime: function (ms) { if (id === self.loadId) { if (!self.seeking) self.pos = ms / 1000; self.onEvent('time', null, session); } },
        onstreamcompleted: function () { if (id === self.loadId) self.onEvent('ended', null, session); },
        onerror: function (type) {
          if (id !== self.loadId) return;
          self.onEvent('error', AvplayAdapter.classify(type), session);
        },
        onsubtitlechange: function (duration, text) { if (id === self.loadId) self.onEvent('subtitle', { text: text, ms: duration }, session); },
        onevent: function () {}
      });
      this._applyRect();
      this.setAspect(this.aspect);
      av.prepareAsync(function () {
        if (id !== self.loadId) return;
        try {
          if (startSec > 0) av.seekTo(Math.floor(startSec * 1000));
          self._applyRect();
          av.play();
          self.onEvent('ready', null, session);
          self.onEvent('tracks', null, session);
          self.onEvent('playing', null, session);
        } catch (e) { self.onEvent('error', { cls: 'network', detail: { avplayError: 'PLAY_' + String((e && e.name) || 'Error') } }, session); }
      }, function (err) {
        if (id === self.loadId) self.onEvent('error', AvplayAdapter.classify(err && err.name ? String(err.name) : 'PREPARE_FAILED'), session); /* name only: a message could hold the URL */
      });
    } catch (e) {
      this.onEvent('error', { cls: 'network', detail: { avplayError: 'OPEN_' + String((e && e.name) || 'Error') } }, session);
    }
  };

  // AVPlay's own buffering progress, 0-100, or -1 when it has not reported one for the buffering in progress.
  AvplayAdapter.prototype.bufferingPercent = function () { return typeof this.bufPct === 'number' ? this.bufPct : -1; };

  AvplayAdapter.prototype.play = function () {
    try { this.av.play(); this.isPaused = false; this.onEvent('playing', null, this.session); } catch (e) { /* wrong state */ }
  };
  AvplayAdapter.prototype.pause = function () {
    try { this.av.pause(); this.isPaused = true; this.onEvent('paused', null, this.session); } catch (e) { /* wrong state */ }
  };
  // One seek at a time. AVPlay reports the new position only when seekTo's success callback (or the
  // next oncurrentplaytime) arrives, and a seekTo issued while another is still in flight may be refused
  // (InvalidStateError) or dropped. So: position() answers the requested target at once (the player's
  // FF / RW ramp and Go to time build on it), and a seek asked for while one is in flight is queued; only
  // the latest queued target is sent once the first one completes or fails. SEEK_GUARD_MS frees the queue
  // if neither callback ever comes. DEVICE VALIDATION REQUIRED: the in-flight behaviour of seekTo and the
  // play-time events during a seek are taken from the API reference, not measured on a Samsung TV.
  var SEEK_GUARD_MS = 5000;
  AvplayAdapter.SEEK_GUARD_MS = SEEK_GUARD_MS;
  AvplayAdapter.prototype.seek = function (sec) {
    this.pos = sec;
    if (this.seeking) { this.seekQueued = sec; return; }
    this._seekNow(sec);
  };
  AvplayAdapter.prototype._seekNow = function (sec) {
    var self = this, id = this.loadId, seekId = (this.seekId = (this.seekId || 0) + 1), finished = false;
    this.seeking = true; this.seekQueued = null; this.pos = sec;
    function done(ok) {
      if (finished) return;
      finished = true;
      clearTimeout(self.seekGuard);
      if (id !== self.loadId || seekId !== self.seekId) return;
      self.seeking = false;
      var q = self.seekQueued;
      if (q != null) self._seekNow(q);
      else if (ok) self.pos = sec;
    }
    clearTimeout(this.seekGuard);
    this.seekGuard = setTimeout(function () { done(false); }, SEEK_GUARD_MS);
    try { this.av.seekTo(Math.floor(sec * 1000), function () { done(true); }, function () { done(false); }); } catch (e) { done(false); /* not seekable */ }
  };
  AvplayAdapter.prototype.stop = function () {
    this.loadId++;
    this.session = null; // late events after a stop belong to no load
    this.seeking = false; this.seekQueued = null; clearTimeout(this.seekGuard);
    this.bufPct = -1;
    var st = this._state();
    try { if (st !== 'NONE' && st !== 'IDLE') this.av.stop(); } catch (e) { /* ignore */ }
    try { if (st !== 'NONE') this.av.close(); } catch (e) { /* ignore */ }
  };
  AvplayAdapter.prototype.position = function () { return this.pos; };
  AvplayAdapter.prototype.duration = function () {
    try { var d = this.av.getDuration(); return d > 0 ? d / 1000 : 0; } catch (e) { return 0; }
  };
  AvplayAdapter.prototype.paused = function () { return this.isPaused; };

  AvplayAdapter.prototype._tracks = function (type) {
    var out = [];
    try {
      var all = this.av.getTotalTrackInfo() || [];
      var cur = null;
      try { cur = this.av.getCurrentStreamInfo() || []; } catch (e) { cur = []; }
      for (var i = 0; i < all.length; i++) {
        if (all[i].type !== type) continue;
        var info = {};
        try { info = JSON.parse(all[i].extra_info || '{}'); } catch (e) { info = {}; }
        var lang = info.language || info.track_lang || '';
        var active = false;
        for (var c = 0; c < cur.length; c++) if (cur[c].type === type && cur[c].index === all[i].index) active = true;
        // fourCC is only reported for some audio streams; a track without it simply has no codec to match on.
        var codec = type === 'AUDIO' && info.fourCC ? String(info.fourCC).replace(/[^\w.\-]/g, '').slice(0, 12) : '';
        out.push({ index: all[i].index, lang: lang, codec: codec, label: lang ? String(lang).toUpperCase() : type + ' ' + (out.length + 1), active: active });
      }
    } catch (e) { /* not ready */ }
    return out;
  };
  AvplayAdapter.prototype.audioTracks = function () { return this._tracks('AUDIO'); };
  AvplayAdapter.prototype.textTracks = function () { return this._tracks('TEXT'); };
  AvplayAdapter.prototype.selectAudio = function (idx) { this.av.setSelectTrack('AUDIO', idx); };
  AvplayAdapter.prototype.selectText = function (idx) {
    if (idx < 0) { this.av.setSilentSubtitle(true); return; }
    this.av.setSilentSubtitle(false);
    this.av.setSelectTrack('TEXT', idx);
  };
  // DEFERRED on Tizen: setExternalSubtitlePath only takes an absolute local file path (API reference),
  // so a remote file would first have to be saved to the TV's storage.
  AvplayAdapter.prototype.addExternalSubtitle = function () { return false; };
  // Subtitle timing is NOT offered on Tizen: setSubtitlePosition(ms) is documented for external
  // subtitles only, and I.tv adds none there. Embedded-track timing has no documented API.
  AvplayAdapter.prototype.canSubtitleDelay = function () { return false; };

  // getCurrentStreamInfo(): VIDEO extra_info is a JSON string, e.g.
  // {"fourCC":"H264","Width":"1920","Height":"1080","Bit_rate":"477000"} (API reference example; the
  // prose says height/width/fourCC, so both spellings are read). DEVICE VALIDATION REQUIRED.
  AvplayAdapter.prototype.streamInfo = function () {
    var out = {}, cur;
    try { cur = this.av.getCurrentStreamInfo() || []; } catch (e) { return out; }
    function num(v) { var n = parseInt(String(v == null ? '' : v).replace(/\s+/g, ''), 10); return n > 0 ? n : 0; }
    for (var i = 0; i < cur.length; i++) {
      var x = {};
      try { x = JSON.parse(cur[i].extra_info || '{}') || {}; } catch (e) { x = {}; }
      if (cur[i].type === 'VIDEO') {
        var w = num(x.Width || x.width), h = num(x.Height || x.height), b = num(x.Bit_rate || x.bit_rate);
        if (w && h) { out.width = w; out.height = h; }
        if (b) out.bitrate = b;
        if (x.fourCC) out.codec = String(x.fourCC).replace(/[^\w.\-]/g, '').slice(0, 12);
      } else if (cur[i].type === 'AUDIO' && x.fourCC) out.audioCodec = String(x.fourCC).replace(/[^\w.\-]/g, '').slice(0, 12);
    }
    return out;
  };
  AvplayAdapter.prototype.setAspect = function (mode) {
    this.aspect = mode;
    var m = mode === 'fill' ? 'PLAYER_DISPLAY_MODE_FULL_SCREEN' : mode === 'cover' ? 'PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO' : 'PLAYER_DISPLAY_MODE_LETTER_BOX';
    try { this.av.setDisplayMethod(m); } catch (e) { /* not in this state */ }
  };
  AvplayAdapter.prototype.setRect = function (r) { this.rect = r; this._applyRect(); };
  AvplayAdapter.prototype.setMuted = function () { /* AVPlay has no per-player mute; preview keeps sound */ };

  root.ITV.AvplayAdapter = AvplayAdapter;
})(this);
