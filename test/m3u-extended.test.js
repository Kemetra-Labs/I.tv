var assert = require('assert');
var M3U = require('../js/m3u.js');
var test = require('node:test');

test('m3u-extended', function () {
  var text = [
    '﻿#EXTM3U url-tvg="https://epg.example/guide.xml"',
    '#EXTINF:-1 tvg-id="news.ar" tvg-name="Arabic News" tvg-chno="7" catchup="default" catchup-days="3" group-title="أخبار",قناة الأخبار',
    'http://example.com/live/u/p/1.ts',
    '#EXTINF:-1 group-title="Movies",Some Film (2020)',
    'http://example.com/movie/u/p/55.mkv',
    '#EXTINF:-1 group-title="Shows",Show Name S01 E02',
    'http://example.com/series/u/p/77.mp4',
    '#EXTINF:-1,Missing url entry',
    '#EXTINF:-1,Script entry',
    'javascript:alert(1)',
    '#EXTVLCOPT:http-user-agent=x',
    '#EXTINF:-1 tvg-logo="http://l/x.png",Weird "quoted, name"',
    'https://example.com/hls/x.m3u8?token=abc'
  ].join('\n');

  var r = M3U.parseFull(text);
  assert.strictEqual(r.epgUrl, 'https://epg.example/guide.xml');
  assert.strictEqual(r.channels.length, 4);
  assert.strictEqual(r.skipped, 2); // entry without URL + javascript: URL
  var c = r.channels[0];
  assert.deepStrictEqual([c.name, c.group, c.tvgId, c.chno, c.catchupDays, c.kind], ['قناة الأخبار', 'أخبار', 'news.ar', 7, 3, 'live']);
  assert.strictEqual(r.channels[1].kind, 'movie');
  assert.strictEqual(r.channels[2].kind, 'episode');
  assert.strictEqual(r.channels[3].kind, 'live');

  // An HLS media manifest is recognized and not parsed as a channel list
  var hls = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nlow/index.m3u8\n';
  assert.strictEqual(M3U.parseFull(hls).manifest, true);
  assert.strictEqual(M3U.parseFull(hls).channels.length, 0);

  // Titles keep their commas (the separator is the first comma outside quoted attributes)
  var commas = M3U.parse('#EXTM3U\n#EXTINF:-1 tvg-name="A, B" group-title="Movies",Crouching Tiger, Hidden Dragon\nhttp://h/m.mp4\n');
  assert.strictEqual(commas[0].name, 'Crouching Tiger, Hidden Dragon');

  // Garbage input never throws
  assert.strictEqual(M3U.parse(null).length, 0);
  assert.strictEqual(M3U.parse('<html>not a playlist</html>').length, 0);
  console.log('m3u extended tests passed');
});
