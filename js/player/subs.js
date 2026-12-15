/*
 * Subtitle helpers (pure, no DOM): SRT -> WebVTT conversion, appearance styles.
 *
 * Appearance prefs (library prefs, all strings): subSize s|m|l, subColor white|yellow,
 * subBg none|shadow|box, subPos bottom|raised. The defaults (m, white, shadow, bottom) are exactly
 * what I.tv showed before these settings existed, so with defaults nothing changes:
 *  - HTML5 keeps the browser's own ::cue look (no stylesheet is injected),
 *  - the app-rendered line (AVPlay's onsubtitlechange text) keeps its 40 px white shadowed text.
 */
(function (root) {
  'use strict';

  var STYLE_DEFAULTS = { subSize: 'm', subColor: 'white', subBg: 'shadow', subPos: 'bottom' };
  var CHOICES = { subSize: ['s', 'm', 'l'], subColor: ['white', 'yellow'], subBg: ['none', 'shadow', 'box'], subPos: ['bottom', 'raised'] };

  // Unknown or missing values fall back to the default (old saved data, hand-edited backups).
  function style(prefs) {
    var out = {};
    prefs = prefs || {};
    for (var k in STYLE_DEFAULTS) if (STYLE_DEFAULTS.hasOwnProperty(k)) out[k] = CHOICES[k].indexOf(prefs[k]) >= 0 ? prefs[k] : STYLE_DEFAULTS[k];
    return out;
  }
  function isDefault(s) {
    s = style(s);
    for (var k in STYLE_DEFAULTS) if (STYLE_DEFAULTS.hasOwnProperty(k) && s[k] !== STYLE_DEFAULTS[k]) return false;
    return true;
  }

  // ::cue rules for HTML5 text tracks. '' when the style is the default (browser look kept).
  // Position is not a ::cue property; the HTML5 adapter moves cues with cue.line instead.
  function cueCss(s) {
    s = style(s);
    if (isDefault(s)) return '';
    var size = { s: '80%', m: '100%', l: '130%' }[s.subSize];
    var color = s.subColor === 'yellow' ? '#ffe14d' : '#ffffff';
    var bg = s.subBg === 'box' ? 'rgba(0,0,0,0.75)' : 'transparent';
    var shadow = s.subBg === 'shadow' ? '0 2px 4px #000, 0 0 8px #000' : 'none';
    return 'video::cue { font-size: ' + size + '; color: ' + color + '; background-color: ' + bg + '; text-shadow: ' + shadow + '; }';
  }

  // CSS classes for the app-rendered subtitle line (see .player-subs in app.css).
  function lineClass(s) {
    s = style(s);
    return 'player-subs sub-' + s.subSize + ' sub-' + s.subColor + ' sub-bg-' + s.subBg + ' sub-' + s.subPos;
  }

  /* ---------- SRT -> WebVTT ---------- */
  var TIME = /^\s*((?:\d{1,2}:)?\d{1,2}:\d{1,2}(?:[,.]\d{1,3})?)\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{1,2}(?:[,.]\d{1,3})?)/;

  function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
  // "1:02:03,4" / "02:03,450" / "00:00:01" -> "01:02:03.400"
  function vttTime(s) {
    var parts = s.replace(',', '.').split(':'), sec = parts.pop(), m = parts.pop() || '0', h = parts.pop() || '0';
    var sp = sec.split('.'), ms = (sp[1] || '0');
    ms = (ms + '00').slice(0, 3);
    var mm = parseInt(m, 10), ss = parseInt(sp[0], 10);
    if (isNaN(mm) || isNaN(ss) || mm > 59 || ss > 59) return '';
    return pad(parseInt(h, 10) || 0, 2) + ':' + pad(mm, 2) + ':' + pad(ss, 2) + '.' + ms;
  }
  // Keep the tags WebVTT understands (<i>, <b>, <u>); escape everything else so a cue can never
  // break the file. Provider text is untrusted, but this only ever becomes cue text, never HTML.
  function cueText(line) {
    return String(line)
      .replace(/\{\\[^}]*\}/g, '')               // ASS override codes such as {\an8}
      .replace(/&/g, '&amp;')
      .replace(/<(\/?)([ibu])>/gi, '\u0001$1$2\u0002')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/\u0001/g, '<').replace(/\u0002/g, '>')
      .replace(/-->/g, '→');
  }

  function srtToVtt(text) {
    text = String(text == null ? '' : text).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    if (/^WEBVTT/.test(text)) return text;
    var blocks = text.split(/\n[ \t]*\n+/), out = ['WEBVTT', ''];
    for (var b = 0; b < blocks.length; b++) {
      var lines = blocks[b].split('\n'), at = -1, m = null;
      for (var i = 0; i < lines.length && i < 3; i++) { m = TIME.exec(lines[i]); if (m) { at = i; break; } }
      if (at < 0) continue; // a block with no timing line: skipped, never guessed
      var a = vttTime(m[1]), z = vttTime(m[2]);
      if (!a || !z || z <= a) continue;
      var body = [];
      for (var j = at + 1; j < lines.length; j++) if (/\S/.test(lines[j])) body.push(cueText(lines[j]));
      if (!body.length) continue;
      out.push(a + ' --> ' + z);
      out.push(body.join('\n'));
      out.push('');
    }
    return out.join('\n');
  }

  // "sub.srt?x=1" -> true. The URL itself is never stored or shown.
  function isSrt(url) { return /\.srt$/i.test(String(url || '').split(/[?#]/)[0]); }

  var api = { STYLE_DEFAULTS: STYLE_DEFAULTS, CHOICES: CHOICES, style: style, isDefault: isDefault, cueCss: cueCss, lineClass: lineClass, srtToVtt: srtToVtt, isSrt: isSrt, vttTime: vttTime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.subs = api; }
})(this);
