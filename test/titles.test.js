// Round 5: search normalization, title parsing, transliteration skeletons, typo distance.
var assert = require('assert');
var test = require('node:test');
var T = require('../js/core/titles.js'), U = require('../js/core/util.js');
var CAT = require('../js/core/catalog.js'), M3U = require('../js/m3u.js');

function key(s) { return T.searchKey(U.normalize(s)); }

test('ids and U.normalize are unchanged (values recorded from the round 4/8 code)', function () {
  // U.normalize is what ids are built from: its output must stay exactly the same.
  assert.deepStrictEqual(['الجزيرة مباشر', 'مؤسسة الإعلام ٤', 'AR: فيلم رئيس (2019) 4K', 'کتاب ی', 'Inception (2010) FHD'].map(U.normalize),
    ['الجزيره مباشر', 'مؤسسه الاعلام ٤',
      'ar فيلم رئيس 2019 4k', 'کتاب ی', 'inception 2010 fhd']);
  var text = ['#EXTM3U', '#EXTINF:-1 group-title="أخبار",الجزيرة مباشر', 'http://h/1.ts', '#EXTINF:-1 tvg-id="x1" group-title="News",مؤسسة الإعلام ٤', 'http://h/2.ts',
    '#EXTINF:-1 group-title="أفلام",AR: فيلم رئيس (2019) 4K', 'http://h/m/3.mp4', '#EXTINF:-1 group-title="Series",کتاب ی S01E02', 'http://h/s/4.mp4',
    '#EXTINF:-1 group-title="VOD",Inception (2010) FHD', 'http://h/m/5.mp4'].join('\n');
  var ids = CAT.fromM3u({ id: 'sA' }, M3U.parse(text)).map(function (i) { return i.id; });
  assert.deepStrictEqual(ids, ['sA:l:4877103c', 'sA:l:27311bf0', 'sA:l:f6419255', 'sA:l:8a3b192d', 'sA:l:9a95a32c']);
  // The catalog keeps _n = U.normalize(title) (guide name matching and A-Z sorting use it).
  var cat = new CAT.Catalog(CAT.fromM3u({ id: 'sA' }, M3U.parse(text)));
  cat.items.forEach(function (it) { assert.strictEqual(it._n, U.normalize(it.title)); });
});

test('search key: Arabic folding, digits, article alternative; ASCII untouched', function () {
  assert.strictEqual(key('مؤسسة'), key('موسسة'));             // hamza on waw
  assert.strictEqual(key('رئيس'), key('رييس'));               // hamza on ya
  assert.strictEqual(key('کتاب'), key('كتاب'));               // Persian kaf
  assert.strictEqual(key('ی'), key('ي'));                     // Persian / Urdu ya
  assert.strictEqual(key('فيلم ٤٢'), 'فيلم 42');               // Arabic-Indic digits
  assert.strictEqual(key('فيلم ۴۲'), 'فيلم 42');               // Extended (Persian) digits
  assert.strictEqual(key('أحمد'), key('احمد'));               // alef forms (already in U.normalize)
  var k = key('الجزيرة الوثائقية');
  assert(k.indexOf('الجزيره') === 0 && k.indexOf(' جزيره') > 0 && k.indexOf(' ' + key('وثائقية')) > 0, k);
  assert.strictEqual(key('Al Jazeera HD'), 'al jazeera hd');
  var ascii = U.normalize('Plain Title 2');
  assert.strictEqual(T.searchKey(ascii), ascii);
  assert.strictEqual(key('ال'), 'ال');                          // too short to be article + word
  assert.deepStrictEqual(T.queryWords(key('الجزيرة نت')), [['الجزيره', 'جزيره'], ['نت']]);
});

test('bounded edit distance', function () {
  assert.strictEqual(T.distance('matrix', 'matrix', 1), 0);
  assert.strictEqual(T.distance('matirx', 'matrix', 1), 1);    // swapped neighbours
  assert.strictEqual(T.distance('incepton', 'inception', 2), 1);
  assert.strictEqual(T.distance('abcd', 'wxyz', 1), 2);          // max + 1 once over
  assert.strictEqual(T.distance('short', 'muchlongerword', 2), 3);
  assert.strictEqual(T.distance('مسلسل', 'مسلسال', 1), 1);
  assert.deepStrictEqual([3, 4, 6, 7, 12].map(T.allowedTypos), [0, 1, 1, 2, 2]);
});

test('transliteration skeleton: the same for both scripts', function () {
  function sk(s) { return T.skeleton(U.normalize(s)); }
  assert.strictEqual(sk('mosalsal'), sk('مسلسل'));
  assert.strictEqual(sk('Al Jazeera'), sk('الجزيرة'));
  assert.strictEqual(sk('aljazeera'), sk('الجزيرة'));
  assert.strictEqual(sk('Mohamed'), sk('محمد'));
  assert.strictEqual(sk('Rotana Cinema'), sk('روتانا سينما'));
  assert.notStrictEqual(sk('mosalsal'), sk('فيلم'));
  assert.strictEqual(T.isArabic('مسلسل'), true);
  assert.strictEqual(T.isArabic('mosalsal'), false);
});

test('title parsing: tags, quality, codec, year, language', function () {
  var p = T.parse('AR: Inception (2010) 4K', { maxYear: 2027 });
  assert.deepStrictEqual([p.base, p.year, p.quality, p.langs], ['Inception', 2010, 4, ['AR']]);
  p = T.parse('|EN| The Matrix 1999 FHD', { maxYear: 2027 });
  assert.deepStrictEqual([p.base, p.year, p.yearBare, p.quality, p.langs, p.clean], ['The Matrix', 1999, true, 3, ['EN'], 'The Matrix 1999']);
  p = T.parse('[AR] Dune HEVC 2160p', { maxYear: 2027 });
  assert.deepStrictEqual([p.base, p.codec, p.quality, p.langs], ['Dune', 'HEVC', 4, ['AR']]);
  p = T.parse('EN - Dune (2021) x265 720p');
  assert.deepStrictEqual([p.base, p.year, p.codec, p.quality, p.langs], ['Dune', 2021, 'HEVC', 2, ['EN']]);
  p = T.parse('Movie (2019) [MULTI]');
  assert.deepStrictEqual([p.base, p.langs], ['Movie', ['MULTI']]);
  p = T.parse('Title VOSTFR 480p');
  assert.deepStrictEqual([p.base, p.langs, p.quality], ['Title', ['VOSTFR'], 1]);
  p = T.parse('UHD Planet Earth II (2016)');
  assert.deepStrictEqual([p.base, p.quality, p.year], ['Planet Earth II', 4, 2016]);
  p = T.parse('Movie Title | SD |');
  assert.deepStrictEqual([p.base, p.quality], ['Movie Title', 1]);
  p = T.parse('Some Film (2018) HDR 4K');
  assert.deepStrictEqual([p.base, p.hdr, p.quality], ['Some Film', true, 4]);
  p = T.parse('Some Film 1080i');
  assert.strictEqual(p.quality, 3);
  p = T.parse('US: News HD');
  assert.deepStrictEqual([p.base, p.langs, p.quality], ['News', ['US'], 2]);
  p = T.parse('|AR| [MULTI] Film');
  assert.deepStrictEqual([p.base, p.langs], ['Film', ['AR', 'MULTI']]);
});

test('title parsing: Arabic titles', function () {
  var p = T.parse('فيلم الرسالة 1976 مدبلج', { maxYear: 2027 });
  assert.deepStrictEqual([p.base, p.year, p.langs], ['فيلم الرسالة', 1976, ['DUB']]);
  p = T.parse('مسلسل الهيبة مترجم HD');
  assert.deepStrictEqual([p.base, p.quality, p.langs], ['مسلسل الهيبة', 2, ['SUB']]);
  p = T.parse('AR: باب الحارة (2006) FHD مدبلجة');
  assert.deepStrictEqual([p.base, p.year, p.quality, p.langs], ['باب الحارة', 2006, 3, ['AR', 'DUB']]);
  p = T.parse('مترجمون بلا حدود'); // merely starts with the letters of مترجم
  assert.deepStrictEqual([p.base, p.langs], ['مترجمون بلا حدود', []]);
  p = T.parse('الهدف (٢٠١٩)'); // Arabic-Indic digits are not read as a year (nothing invented)
  assert.strictEqual(p.year, 0);
});

test('title parsing: titles that merely contain these letters stay whole', function () {
  [['IT - Chapter Two', 'IT - Chapter Two'], ['Hd Movie', 'Hd Movie'], ['Shd hdtv', 'Shd hdtv'], ['UFC 300: Main Card', 'UFC 300: Main Card'],
    ['Blade Runner 2049', 'Blade Runner 2049'], ['2012', '2012'], ['Multiverse', 'Multiverse'], ['Subbed Feelings', 'Subbed Feelings'],
    ['The 4Kids Show', 'The 4Kids Show'], ['SDF Rescue', 'SDF Rescue'], ['Hevcster', 'Hevcster'], ['Arrival', 'Arrival'], ['ENVY', 'ENVY'],
    ['TV: The Series', 'TV: The Series'], ['Mission: Impossible', 'Mission: Impossible']].forEach(function (c) {
    var p = T.parse(c[0], { maxYear: 2027 });
    assert.strictEqual(p.clean, c[1], c[0] + ' -> ' + JSON.stringify(p));
    assert.strictEqual(p.quality, 0, c[0]);
    assert.deepStrictEqual(p.langs, [], c[0]);
  });
  var p = T.parse('IT (2017)');
  assert.deepStrictEqual([p.base, p.year, p.langs], ['IT', 2017, []]);
  p = T.parse('1917 (2019)');
  assert.deepStrictEqual([p.base, p.year], ['1917', 2019]);
  p = T.parse('4K');           // nothing left: no base, the display title is kept
  assert.deepStrictEqual([p.base, p.clean], ['', '4K']);
  p = T.parse('');
  assert.strictEqual(p.base, '');
  p = T.parse(null);
  assert.strictEqual(p.clean, '');
  p = T.parse('Future Film (2099)', { maxYear: 2027 }); // beyond next year: not a year
  assert.strictEqual(p.year, 0);
  assert.strictEqual(T.qualityLabel(4), '4K');
  assert.strictEqual(T.qualityLabel(0), '');
});
