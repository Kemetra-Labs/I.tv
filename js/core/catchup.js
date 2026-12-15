/*
 * M3U catch-up templates (round 7), pure and Node-testable. Implements the de-facto IPTV convention
 * documented by Kodi's pvr.iptvsimple (and followed by most IPTV players):
 *   catchup="default"  catchup-source is the whole URL template
 *   catchup="append"   catchup-source is appended to the channel's stream URL
 *   catchup="shift"    ?utc={utc}&lutc={lutc} appended to the stream URL (SIPTV style); also used when
 *                      only a `timeshift` attribute is present
 *   catchup="flussonic" / "flussonic-hls" / "flussonic-ts" / "fs"
 *                      built from the stream URL: .../mpegts -> .../timeshift_abs-{utc}.ts;
 *                      .../index.m3u8 -> .../archive-{utc}-{duration}.m3u8;
 *                      .../<name>.m3u8 (mono, video, ...) -> .../<name>-{utc}-{duration}.m3u8
 *   catchup="xc"       Xtream-style path from http://host[/live]/user/pass/id[.ext]:
 *                      http://host/timeshift/user/pass/{duration:60}/{Y}-{m}-{d}:{H}-{M}/id.ext
 *   An explicit catchup-source always wins for every mode (default/append semantics by mode).
 * Placeholders: {utc} {start} ${start}, {utcend} {end} ${end}, {lutc} ${now} {timestamp} ${timestamp},
 * {duration} ${duration} (seconds), {duration:X} (seconds / X), {offset:X} ((now - start) / X),
 * {Y} {m} {d} {H} {M} {S} (start time), and formatted stamps {utc:FMT} ${start:FMT} {utcend:FMT}
 * ${end:FMT} {lutc:FMT} ${now:FMT} ${timestamp:FMT}, where FMT uses the letters Y m d H M S
 * (a leading % per letter is also accepted).
 * Wall-clock fields ({Y}... and FMT) use the TV's local time, as Kodi does, shifted by
 * catchup-correction (hours) when the playlist gives one. Unix stamps are always UTC seconds.
 * A channel is archive-capable only when the playlist declares it: a known mode (or a catchup-source)
 * AND catchup-days (or timeshift / tvg-rec) above 0. Nothing is ever simulated.
 * DEVICE VALIDATION REQUIRED: provider archives differ; URL shapes follow the convention above.
 */
(function (root) {
  'use strict';

  var MODES = { 'default': 'default', append: 'append', shift: 'shift', flussonic: 'fs', 'flussonic-hls': 'fs', 'flussonic-ts': 'fs', fs: 'fs', xc: 'xc' };

  function pad(n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; }

  // Archive URLs may use the schemes a playlist stream line may use (m3u.js isStreamLine), or none at all
  // (a relative path). Anything else (file:, data:, javascript:, ...) from catchup-source is refused.
  var SAFE_SCHEME = /^(https?|rtmp|rtsp|udp|rtp):\/\//i, ANY_SCHEME = /^[a-z][a-z0-9+.\-]*:/i;
  function safe(u) { u = String(u || ''); return SAFE_SCHEME.test(u) || (!!u && !ANY_SCHEME.test(u) && u.indexOf('//') !== 0); }

  // The channel's declared catch-up, or null (also when its archive URL would not be a safe stream URL).
  // ch: {url, catchup, catchupSource, catchupDays, timeshift}
  function info(ch) {
    var c = declared(ch);
    return c && safe(build(ch, c)) ? c : null;
  }
  function declared(ch) {
    if (!ch || !ch.url) return null;
    var raw = String(ch.catchup || '').toLowerCase().trim(), src = String(ch.catchupSource || '').trim();
    var mode = raw ? MODES[raw] : '';
    if (raw && !mode) return null;                    // an unknown mode (vod, plugin modes): not supported
    if (!mode) mode = src ? 'default' : ch.timeshift > 0 ? 'shift' : '';
    if (!mode) return null;
    var days = +ch.catchupDays > 0 ? +ch.catchupDays : +ch.timeshift > 0 ? +ch.timeshift : 0;
    if (!(days > 0)) return null;
    if ((mode === 'default' || mode === 'append') && !src) {
      if (mode === 'default') return null;            // default needs a template
      mode = 'shift';                                 // append without a source: the standard query
    }
    if (mode === 'fs' && !src && !fsTemplate(ch.url)) return null;
    if (mode === 'xc' && !src && !xcTemplate(ch.url)) return null;
    return { mode: mode, days: Math.min(days, 365), source: src, correction: +ch.catchupCorrection || 0 };
  }

  function addQuery(url, q) { return url + (url.indexOf('?') >= 0 ? '&' : '?') + q; }

  // Flussonic: host / channel path / (mpegts | name.m3u8) [?query]
  var FS_RE = /^(https?:\/\/[^\/]+)\/(.+)\/([^\/]*?)(mpegts|\.m3u8)(\?.*)?$/i;
  function fsTemplate(url) {
    var m = FS_RE.exec(String(url || ''));
    if (!m) return '';
    var q = m[5] || '';
    if (m[4].toLowerCase() === 'mpegts') return m[1] + '/' + m[2] + '/timeshift_abs-{utc}.ts' + q;
    var list = m[3] || 'index';
    return m[1] + '/' + m[2] + '/' + (list === 'index' ? 'archive' : list) + '-{utc}-{duration}.m3u8' + q;
  }
  // Xtream codes: host [/live] / user / pass / id [.ext]
  var XC_RE = /^(https?:\/\/[^\/]+)\/(?:live\/)?([^\/]+)\/([^\/]+)\/([^\/\.?]+)(\.[a-z0-9]+)?(\?.*)?$/i;
  function xcTemplate(url) {
    var m = XC_RE.exec(String(url || ''));
    if (!m) return '';
    var ext = (m[5] || '.ts').toLowerCase();
    if (ext === '.m3u') ext = '.m3u8';
    return m[1] + '/timeshift/' + m[2] + '/' + m[3] + '/{duration:60}/{Y}-{m}-{d}:{H}-{M}/' + m[4] + ext + (m[6] || '');
  }

  // The template for a channel (still with placeholders), or ''.
  function template(ch) {
    var c = info(ch);
    return c ? build(ch, c) : '';
  }
  function build(ch, c) {
    if (c.mode === 'default') return c.source;
    if (c.mode === 'append') return ch.url + c.source;
    if (c.source) return c.mode === 'shift' ? ch.url + c.source : c.source; // an explicit source wins
    if (c.mode === 'shift') return addQuery(ch.url, 'utc={utc}&lutc={lutc}');
    if (c.mode === 'fs') return fsTemplate(ch.url);
    return xcTemplate(ch.url);
  }

  // Wall-clock fields of an instant: local time of the TV unless opts.tzOffsetMin (minutes east of UTC) is given.
  function wall(ms, opts) {
    var d = new Date(ms);
    if (opts && typeof opts.tzOffsetMin === 'number') {
      d = new Date(ms + opts.tzOffsetMin * 60000);
      return { Y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), H: d.getUTCHours(), M: d.getUTCMinutes(), S: d.getUTCSeconds() };
    }
    return { Y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), H: d.getHours(), M: d.getMinutes(), S: d.getSeconds() };
  }
  function fmt(ms, f, opts) {
    var w = wall(ms, opts);
    return String(f).replace(/%?([YmdHMS])/g, function (a, c) { return c === 'Y' ? pad(w.Y, 4) : pad(w[c]); });
  }

  /*
   * expand(tpl, startMs, endMs, opts) -> URL. opts: {now (ms), correctionHours, tzOffsetMin}.
   * Unknown placeholders are left as written.
   */
  function expand(tpl, start, end, opts) {
    opts = opts || {};
    var corr = (+opts.correctionHours || 0) * 3600000;
    var now = (opts.now || Date.now()) + corr;
    start += corr; end += corr;
    var s = Math.floor(start / 1000), e = Math.floor(end / 1000), n = Math.floor(now / 1000), dur = Math.max(0, e - s);
    var unix = { utc: s, start: s, utcend: e, end: e, lutc: n, now: n, timestamp: n };
    var at = { utc: start, start: start, utcend: end, end: end, lutc: now, now: now, timestamp: now };
    var w = wall(start, opts);
    return String(tpl).replace(/\$?\{([a-z]+|[YmdHMS])(?::([^}]*))?\}/g, function (all, name, arg) {
      if (name.length === 1 && /[YmdHMS]/.test(name) && arg == null) return name === 'Y' ? pad(w.Y, 4) : pad(w[name]);
      if (name === 'duration') return arg ? String(Math.floor(dur / Math.max(1, parseInt(arg, 10) || 1))) : String(dur);
      if (name === 'offset') return String(Math.floor((n - s) / Math.max(1, parseInt(arg, 10) || 1)));
      if (unix.hasOwnProperty(name)) return arg ? fmt(at[name], arg, opts) : String(unix[name]);
      return all;
    });
  }

  // Archive URL for a programme (or a timeshift window) of a declared channel; '' when not capable.
  function url(ch, start, end, opts) {
    var tpl = template(ch);
    if (!tpl) return '';
    var c = info(ch);
    opts = opts || {};
    var out = expand(tpl, start, end, { now: opts.now, tzOffsetMin: opts.tzOffsetMin, correctionHours: opts.correctionHours != null ? opts.correctionHours : c.correction });
    return safe(out) ? out : '';
  }

  var api = { info: info, template: template, expand: expand, url: url, safe: safe, fsTemplate: fsTemplate, xcTemplate: xcTemplate, MODES: MODES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.catchup = api; }
})(this);
