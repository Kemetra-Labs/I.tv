// Subtitle helpers: SRT -> WebVTT conversion (robust to malformed input), appearance styles.
var assert = require('assert');
var S = require('../js/player/subs.js');
var test = require('node:test');

test('srtToVtt converts a normal file', function () {
  var srt = '﻿1\r\n00:00:01,000 --> 00:00:02,500\r\nHello\r\n<i>world</i>\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nأهلًا\r\n';
  assert.strictEqual(S.srtToVtt(srt), 'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHello\n<i>world</i>\n\n00:00:03.000 --> 00:00:04.000\nأهلًا\n');
});

test('srtToVtt survives malformed input', function () {
  assert.strictEqual(S.srtToVtt(''), 'WEBVTT\n');
  assert.strictEqual(S.srtToVtt(null), 'WEBVTT\n');
  assert.strictEqual(S.srtToVtt('garbage\nno timing here'), 'WEBVTT\n');
  var out = S.srtToVtt([
    '1', '00:00:01,000 --> 00:00:02,000', '', // no text: dropped
    '', '00:00:05,000 --> 00:00:04,000', 'backwards', // end before start: dropped
    '', '3', '00:61:00,000 --> 00:62:00,000', 'bad minutes', // invalid: dropped
    '', '1:02:03,4 --> 1:02:04', 'short forms', // hours without padding, one-digit ms, no ms
    '', '02:03,45 --> 02:04,000 X1:10 X2:20', '<font color="red">a</font> & b <script>x</script> --> c', // MM:SS, positions, tags
    '', '7', '00:00:09,000-->00:00:10,000', '{\\an8}top'
  ].join('\n'));
  var cues = out.split('\n\n').slice(1).map(function (c) { return c.trim(); }).filter(Boolean);
  assert.deepStrictEqual(cues, [
    '01:02:03.400 --> 01:02:04.000\nshort forms',
    '00:02:03.450 --> 00:02:04.000\n&lt;font color="red"&gt;a&lt;/font&gt; &amp; b &lt;script&gt;x&lt;/script&gt; --&gt; c',
    '00:00:09.000 --> 00:00:10.000\ntop'
  ]);
  // Already WebVTT: unchanged.
  assert.strictEqual(S.srtToVtt('WEBVTT\n\n00:01.000 --> 00:02.000\nx'), 'WEBVTT\n\n00:01.000 --> 00:02.000\nx');
  // Very large input stays linear (no catastrophic regex).
  var big = []; for (var i = 0; i < 5000; i++) big.push(i + '\n00:00:01,000 --> 00:00:02,000\nline ' + i + '\n');
  var t0 = Date.now(); var v = S.srtToVtt(big.join('\n'));
  assert(Date.now() - t0 < 1000); assert.strictEqual(v.split('-->').length - 1, 5000);
});

test('isSrt looks at the path only', function () {
  assert(S.isSrt('http://h/a/sub.SRT?x=1'));
  assert(!S.isSrt('http://h/a/sub.vtt'));
  assert(!S.isSrt('http://h/a.srt.php'));
});

test('subtitle style: defaults keep the old look, bad values fall back', function () {
  assert.deepStrictEqual(S.style({}), S.STYLE_DEFAULTS);
  assert.deepStrictEqual(S.style({ subSize: 'huge', subColor: 'yellow', subBg: 1 }), { subSize: 'm', subColor: 'yellow', subBg: 'shadow', subPos: 'bottom' });
  assert.strictEqual(S.cueCss({}), '', 'browser default kept');
  assert(S.isDefault(null));
  var css = S.cueCss({ subSize: 'l', subColor: 'yellow', subBg: 'box' });
  assert(/video::cue/.test(css) && /130%/.test(css) && /#ffe14d/.test(css) && /rgba\(0,0,0,0.75\)/.test(css));
  assert(!/var\(/.test(css), 'no CSS custom properties');
  assert.strictEqual(S.lineClass({}), 'player-subs sub-m sub-white sub-bg-shadow sub-bottom');
  assert.strictEqual(S.lineClass({ subPos: 'raised', subSize: 's' }), 'player-subs sub-s sub-white sub-bg-shadow sub-raised');
});
