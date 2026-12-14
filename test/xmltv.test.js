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
