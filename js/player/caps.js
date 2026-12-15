/*
 * Playback capability report: what the active platform itself says it can play. Nothing is invented:
 * canPlayType answers are kept exactly ('probably' | 'maybe' | ''), APIs are reported as present or not.
 * Caveats (see docs/PLATFORMS.md):
 *  - canPlayType describes the HTML5 <video> pipeline. On Tizen I.tv plays through AVPlay, whose
 *    format support is not queryable this way; `avplay` only says the API object exists.
 *  - 'maybe' is the browser being unsure, not a promise; real streams still need DEVICE VALIDATION.
 * Used by Settings > About and by diagnostics (ITV.caps.probe()).
 */
(function (root) {
  'use strict';

  var TYPES = [
    ['hls', 'application/vnd.apple.mpegurl'],
    ['hlsX', 'application/x-mpegURL'],
    ['mp4h264', 'video/mp4; codecs="avc1.640028, mp4a.40.2"'],
    ['hevc', 'video/mp4; codecs="hev1.1.6.L120.90"'],
    ['vp9', 'video/webm; codecs="vp9"'],
    ['av1', 'video/mp4; codecs="av01.0.08M.08"'],
    ['ac3', 'audio/mp4; codecs="ac-3"'],
    ['eac3', 'audio/mp4; codecs="ec-3"'],
    ['ts', 'video/mp2t'],
    ['webm', 'video/webm'],
    ['mkv', 'video/x-matroska']
  ];
  // Short labels for the About screen (technical names, the same in every language).
  var LABELS = { hls: 'HLS', hlsX: 'HLS', mp4h264: 'MP4/H.264', hevc: 'HEVC', vp9: 'VP9', av1: 'AV1', ac3: 'AC-3', eac3: 'E-AC-3', ts: 'MPEG-TS', webm: 'WebM', mkv: 'MKV' };

  var cached = null;

  // env (tests): { video, platform: {name, engine}, avplay: bool }
  function probe(env) {
    if (cached && !env) return cached;
    env = env || {};
    var v = env.video;
    if (!v && typeof document !== 'undefined') { try { v = document.createElement('video'); } catch (e) { v = null; } }
    var types = {};
    for (var i = 0; i < TYPES.length; i++) {
      var r = '';
      try { r = v && v.canPlayType ? String(v.canPlayType(TYPES[i][1]) || '') : ''; } catch (e) { r = ''; }
      types[TYPES[i][0]] = r === 'probably' || r === 'maybe' ? r : '';
    }
    var pi = env.platform || (root.ITV && root.ITV.platform && root.ITV.platform.info ? root.ITV.platform.info() : { name: 'unknown', engine: '?' });
    var out = {
      platform: pi.name, engine: pi.engine,
      types: types,
      audioTracksApi: !!(v && 'audioTracks' in v),
      textTracksApi: !!(v && 'textTracks' in v),
      mse: !!(root.MediaSource || root.WebKitMediaSource),
      avplay: env.avplay != null ? !!env.avplay : !!(root.webapis && root.webapis.avplay)
    };
    if (!env.video) cached = out;
    return out;
  }

  // Labels of the formats the platform answers 'probably' or 'maybe' for (HLS listed once).
  function playable(report) {
    var out = [], seen = {};
    for (var i = 0; i < TYPES.length; i++) {
      var k = TYPES[i][0];
      if (report.types[k] && !seen[LABELS[k]]) { seen[LABELS[k]] = 1; out.push(LABELS[k]); }
    }
    return out;
  }

  var api = { probe: probe, playable: playable, TYPES: TYPES, LABELS: LABELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.caps = api; }
})(this);
