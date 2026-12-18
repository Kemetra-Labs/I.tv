var assert = require('assert');
var U = require('../js/core/util.js');
var test = require('node:test');

test('util', function () {
  assert.strictEqual(U.hash('abc'), U.hash('abc'));
  assert.notStrictEqual(U.hash('abc'), U.hash('abd'));
  assert.strictEqual(U.hash('x').length, 8);

  // Arabic normalization: diacritics, alef variants, ta marbuta
  assert.strictEqual(U.normalize('أخبار'), U.normalize('اخبار'));
  assert.strictEqual(U.normalize('قناةُ'), U.normalize('قناه'));
  assert.strictEqual(U.normalize('  Ça  Va! '), 'ca va');

  // Redaction of credentials in every form providers use
  var r = U.redact('http://h:8080/get.php?username=bob&password=s3cret&type=m3u');
  assert(r.indexOf('bob') < 0 && r.indexOf('s3cret') < 0, r);
  assert(U.redact('http://h/live/bob/s3cret/12.ts').indexOf('s3cret') < 0);
  assert(U.redact('http://bob:s3cret@h/x').indexOf('s3cret') < 0);
  assert(U.redact('http://h/movie/bob/s3cret/9.mkv').indexOf('bob') < 0);

  // URL safety
  assert.strictEqual(U.safeUrl('javascript:alert(1)'), '');
  assert.strictEqual(U.safeUrl(' https://a/b.png '), 'https://a/b.png');
  assert.strictEqual(U.safeUrl('data:text/html;base64,xx'), '');
  assert.strictEqual(U.safeUrl('sample/demo.m3u', true), 'sample/demo.m3u');
  assert.strictEqual(U.safeUrl('../etc/passwd', true), '');

  assert.strictEqual(U.formatDuration(3725), '1:02:05');
  assert.strictEqual(U.formatDuration(65), '1:05');
  assert.strictEqual(U.backoff(0, 1000, 15000), 1000);
  assert.strictEqual(U.backoff(10, 1000, 15000), 15000);

  var l = new U.LRU(2); l.set('a', 1); l.set('b', 2); l.get('a'); l.set('c', 3);
  assert.strictEqual(l.get('b'), undefined); assert.strictEqual(l.get('a'), 1);

  assert(U.isRtlText('قناة الأخبار HD'));
  assert(!U.isRtlText('BBC عربي'));
  console.log('util tests passed');
});

test('artUrl', function () {
  assert.strictEqual(U.artUrl('https://image.tmdb.org/t/p/original/abc.jpg', 'w342'), 'https://image.tmdb.org/t/p/w342/abc.jpg');
  assert.strictEqual(U.artUrl('http://image.tmdb.org/t/p/w1280/x.png', 'w780'), 'http://image.tmdb.org/t/p/w780/x.png');
  assert.strictEqual(U.artUrl('https://example.com/t/p/original/abc.jpg', 'w342'), 'https://example.com/t/p/original/abc.jpg');
  assert.strictEqual(U.artUrl('', 'w342'), '');
  assert.strictEqual(U.artUrl('https://image.tmdb.org/t/p/original/abc.jpg', ''), 'https://image.tmdb.org/t/p/original/abc.jpg');
  assert.strictEqual(U.artUrl('https://image.tmdb.org/t/p/w185/s.jpg', 'w342'), 'https://image.tmdb.org/t/p/w185/s.jpg'); // never upscaled
});

test('redact masks key-like query names (api_key, apikey, access_token, client_secret) as well as the plain ones', function () {
  assert.strictEqual(U.redact('http://h/x?api_key=AAA&q=1'), 'http://h/x?api_key=***&q=1');
  assert.strictEqual(U.redact('http://h/x?a=1&apikey=BBB'), 'http://h/x?a=1&apikey=***');
  assert.strictEqual(U.redact('?access_token=CCC&page=2'), '?access_token=***&page=2');
  assert.strictEqual(U.redact('&client_secret=DDD'), '&client_secret=***');
  assert.strictEqual(U.redact('http://h/x?username=u&password=p'), 'http://h/x?username=***&password=***');
  assert.strictEqual(U.redact('http://h/x?page=2&sort=name'), 'http://h/x?page=2&sort=name', 'other parameters are untouched');
});
