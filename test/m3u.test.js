// Run with: node test/m3u.test.js
var assert = require('assert');
var M3U = require('../js/m3u.js');

var text = [
  '#EXTM3U x-tvg-url="http://epg"',
  '#EXTINF:-1 tvg-id="a" tvg-name="Alpha" tvg-logo="http://l/a.png" group-title="News, World",Alpha HD',
  'http://s/1.m3u8',
  '',
  '#EXTINF:-1,Beta',
  '#EXTGRP:Sports',
  'http://s/2.ts',
  'http://s/bare.ts'
].join('\r\n');

var ch = M3U.parse(text);
assert.strictEqual(ch.length, 3);
assert.deepStrictEqual([ch[0].name, ch[0].group, ch[0].logo, ch[0].num], ['Alpha HD', 'News, World', 'http://l/a.png', 1]);
assert.deepStrictEqual([ch[1].name, ch[1].group, ch[1].url], ['Beta', 'Sports', 'http://s/2.ts']);
assert.deepStrictEqual([ch[2].name, ch[2].group], ['bare.ts', 'Uncategorized']);
assert.strictEqual(M3U.parse('').length, 0);
assert.strictEqual(M3U.xtreamUrl('http://h:80/', 'u s', 'p&w'),
  'http://h:80/get.php?username=u%20s&password=p%26w&type=m3u_plus&output=ts');
console.log('m3u tests passed');
