var assert = require('assert');
var X = require('../js/core/xmltv.js');
var test = require('node:test');

test('xmltv', function () {
  assert.strictEqual(X.parseTime('20240131201500 +0200'), Date.UTC(2024, 0, 31, 18, 15, 0));
  assert.strictEqual(X.parseTime('20240131201500 -0130'), Date.UTC(2024, 0, 31, 21, 45, 0));
  assert.strictEqual(X.parseTime('20240131201500'), Date.UTC(2024, 0, 31, 20, 15, 0));
  assert.strictEqual(X.parseTime('garbage'), 0);
  assert.strictEqual(X.decode('Tom &amp; Jerry &#x41;&#66; <![CDATA[<b>]]>'), 'Tom & Jerry AB <b>');

  var now = Date.UTC(2024, 0, 31, 18, 30);
  var xml = '<?xml version="1.0"?><tv>' +
    '<channel id="news.ar"><display-name lang="ar">قناة الأخبار</display-name><icon src="http://i/x.png"/></channel>' +
    '<channel id="other"><display-name>Other</display-name></channel>' +
    '<programme start="20240131200000 +0200" stop="20240131210000 +0200" channel="news.ar"><title>Bulletin</title><desc>Evening &amp; news</desc></programme>' +
    '<programme start="20240131210000 +0200" stop="20240131220000 +0200" channel="news.ar"><title>Talk</title></programme>' +
    '<programme start="20240101000000 +0000" stop="20240101010000 +0000" channel="news.ar"><title>Old</title></programme>' +
    '<programme start="20240131200000 +0200" stop="20240131210000 +0200" channel="other"><title>X</title></programme>' +
    '</tv>';
  var g = X.parse(xml, { now: now, wanted: { 'news.ar': true } });
  assert.strictEqual(g.count, 2); // old programme outside window, other channel filtered
  assert.strictEqual(g.channels['news.ar'].icon, 'http://i/x.png');
  var guide = new X.Guide(g);
  var nn = guide.nowNext({ epgId: 'news.ar' }, now);
  assert.strictEqual(nn.now.title, 'Bulletin'); assert.strictEqual(nn.now.desc, 'Evening & news'); assert.strictEqual(nn.next.title, 'Talk');
  // name fallback (exact normalized), no id
  assert.strictEqual(guide.nowNext({ title: 'قناة الاخبار' }, now).now.title, 'Bulletin');
  // no fuzzy guessing
  assert.strictEqual(guide.nowNext({ title: 'Totally different' }, now).now, null);
  // gap between programmes -> now null, next set
  assert.strictEqual(guide.nowNext({ epgId: 'news.ar' }, Date.UTC(2024, 0, 31, 17, 0)).next.title, 'Bulletin');
  assert(Math.abs(X.progress(nn.now, now) - 0.5) < 1e-9);
  assert.strictEqual(X.parse('not xml').count, 0);
  // Astral code points (emoji) decode to a surrogate pair
  assert.strictEqual(X.decode('Goal &#x1F3C6;!'), 'Goal \uD83C\uDFC6!');
  assert.strictEqual(X.decode('&#128250;'), '\uD83D\uDCFA');
  console.log('xmltv tests passed');
});

test('guide search', function () {
  var t0 = Date.UTC(2024, 0, 31, 18, 0), H = 3600000;
  var g = new X.Guide({ channels: { a: { name: 'Sport' }, b: { name: 'News' } }, programmes: {
    a: [{ start: t0, stop: t0 + H, title: 'Real Madrid v Barcelona' }, { start: t0 + H, stop: t0 + 2 * H, title: 'Match of the Day' }],
    b: [{ start: t0 - 2 * H, stop: t0 - H, title: 'Morning News' }, { start: t0 + 30 * 60000, stop: t0 + H, title: 'نشرة الأخبار' }]
  } });
  // Every word must match, case and accents ignored; ended programmes are outside the window.
  assert.deepStrictEqual(g.search('real BARCELONA', t0, t0 + 24 * H).map(function (r) { return r.key; }), ['a']);
  assert.strictEqual(g.search('news', t0, t0 + 24 * H).length, 0);
  assert.strictEqual(g.search('news', t0 - 3 * H, t0 + 24 * H)[0].prog.title, 'Morning News');
  // Arabic normalization (alef variants)
  assert.strictEqual(g.search('الاخبار', t0, t0 + 24 * H)[0].key, 'b');
  // Soonest first, limited
  var all = g.search('a', t0 - 3 * H, t0 + 24 * H);
  for (var i = 1; i < all.length; i++) assert(all[i - 1].prog.start <= all[i].prog.start);
  assert.strictEqual(g.search('a', t0 - 3 * H, t0 + 24 * H, 1).length, 1);
  assert.strictEqual(g.search('   ', t0, t0 + H).length, 0);
});
