// UX/UI council recommendation 3 (everyday Arabic): counted nouns use the CLDR plural engine
// everywhere, large counters are grouped, meta lines keep a fixed reading order with isolated
// parts, and each search-keyboard layout reads in its own script's direction (ؤ / ئ included).
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var I = require('../js/ui/i18n.js');
var U = require('../js/core/util.js');
var T = require('../js/core/titles.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }
function jsFiles(dir) {
  return fs.readdirSync(path.join(__dirname, '..', dir)).filter(function (f) { return /\.js$/.test(f); })
    .map(function (f) { return dir + '/' + f; });
}

// Every key whose noun agrees with its count. Adding a counted string means adding it here,
// giving it .one/.two/.few/.many in both languages, and calling plural() for it.
var COUNTED = ['common.items', 'common.channels', 'common.minLeft', 'resume.from', 'toast.loaded',
  'live.catchup', 'live.sources', 'detail.episodesCount', 'set.hours', 'set.guideCount',
  'src.okChannels', 'coll.items', 'coll.full', 'coll.max', 'cg.full', 'cg.max', 'err.attempts',
  'health.p.guideOld', 'health.p.playNetwork', 'health.p.playOffline',
  'xfer.n.fav', 'xfer.n.list', 'xfer.n.coll', 'xfer.n.groups', 'xfer.n.prog', 'xfer.n.chnum',
  'xfer.n.prefs', 'xfer.n.hist', 'decision.startsIn', 'decision.reminderStarts',
  'ticket.minutes', 'ticket.hours', 'ticket.episodesLeft', 'ticket.daysLater',
  'sub.daysLeft', 'sub.hoursLeft', 'sub.conn', 'sub.toastDays', 'sub.toastHours', 'epg.same', 'health.p.epgMap', 'ins.min', 'ins.days', 'spg.count', 'spg.max', 'spg.chMore', 'spg.hiddenN'];

test('every counted key has all plural forms in both languages', function () {
  COUNTED.forEach(function (k) {
    ['one', 'two', 'few', 'many'].forEach(function (f) {
      assert(I.strings.en.hasOwnProperty(k + '.' + f), 'en missing ' + k + '.' + f);
      assert(I.strings.ar.hasOwnProperty(k + '.' + f), 'ar missing ' + k + '.' + f);
    });
  });
});

test('no counted key is called through plain t() anywhere in js/', function () {
  var files = jsFiles('js').concat(jsFiles('js/ui')).concat(jsFiles('js/core'));
  files.forEach(function (f) {
    var src = read(f);
    COUNTED.forEach(function (k) {
      assert(src.indexOf("t('" + k + "'") < 0, f + ' calls t() for counted key ' + k + ' (use plural())');
    });
  });
});

test('Arabic counters agree with the number (the daily wrong forms are gone)', function () {
  I.setLang('ar');
  assert.strictEqual(I.plural('common.items', 1), 'عنوان واحد');
  assert.strictEqual(I.plural('common.items', 2), 'عنوانان');
  assert.strictEqual(I.plural('common.items', 3), '3 عناوين');
  assert.strictEqual(I.plural('common.items', 11), '11 عنوانًا');
  assert.strictEqual(I.plural('common.items', 100), '100 عنوان');
  assert.strictEqual(I.plural('common.channels', 2), 'قناتان');
  assert.strictEqual(I.plural('common.channels', 5), '5 قنوات');
  assert.strictEqual(I.plural('live.catchup', 1), 'إعادة المشاهدة: يوم واحد');
  assert.strictEqual(I.plural('live.catchup', 2), 'إعادة المشاهدة: يومان');
  assert.strictEqual(I.plural('live.catchup', 7), 'إعادة المشاهدة: 7 أيام');
  assert.strictEqual(I.plural('detail.episodesCount', 1), 'حلقة واحدة');
  assert.strictEqual(I.plural('detail.episodesCount', 12), '12 حلقةً');
  assert.strictEqual(I.plural('common.minLeft', 2), 'متبقٍ دقيقتان');
  assert.strictEqual(I.plural('common.minLeft', 45), 'متبقٍ 45 دقيقةً');
  assert.strictEqual(I.plural('resume.from', 3, { t: '12:30' }), 'استئناف من 12:30 · متبقٍ 3 دقائق');
  assert.strictEqual(I.plural('set.hours', 6), '6 ساعات');
  assert.strictEqual(I.plural('toast.loaded', 2), 'تم تحميل عنوانين');
  assert.strictEqual(I.plural('err.attempts', 10).indexOf('بعد 10 محاولات اتصال') > 0, true);
  I.setLang('en');
  assert.strictEqual(I.plural('common.items', 1), '1 title');
  assert.strictEqual(I.plural('live.catchup', 1), 'Catch-up: 1 day');
  assert.strictEqual(I.plural('detail.episodesCount', 1), '1 episode');
  assert.strictEqual(I.plural('set.hours', 1), '1 hour');
});

test('large counters carry thousands separators, small ones do not', function () {
  assert.strictEqual(I.formatCount(0), '0');
  assert.strictEqual(I.formatCount(999), '999');
  assert.strictEqual(I.formatCount(1000), '1,000');
  assert.strictEqual(I.formatCount(50000), '50,000');
  assert.strictEqual(I.formatCount(1234567), '1,234,567');
  I.setLang('ar');
  assert.strictEqual(I.plural('common.items', 50000), '50,000 عنوان');
  assert.strictEqual(I.plural('common.channels', 12345), '12,345 قناةً');
  I.setLang('en');
  assert.strictEqual(I.plural('toast.loaded', 50000), '50,000 titles loaded');
});

test('meta lines: fixed UI reading order, each part isolated, no dir=auto on the joined line', function () {
  var dom = read('js/ui/dom.js');
  assert(/function metaLine\(cls, parts\)/.test(dom));
  assert(/el\.appendChild\(iso\(String\(p\)\)\)/.test(dom));
  assert(dom.indexOf('metaLine: metaLine') > 0);
  // Hero, episode rows, synopsis, player episodes and the guide header all use it. The detail
  // page's facts are badges now (lane F5): each badge text is its own isolated run, so the row
  // keeps the UI reading order the same way.
  assert(read('js/ui/screens-browse.js').indexOf("D.metaLine('hero-meta', meta)") > 0);
  var detail = read('js/ui/screen-detail.js');
  assert(detail.indexOf('el2.appendChild(D.iso(b.text))') > 0);
  assert(detail.indexOf("D.metaLine('ep-meta', meta)") > 0);
  assert(detail.indexOf("D.metaLine('syn-meta', meta)") > 0);
  assert(read('js/ui/screen-player.js').indexOf("D.metaLine('epp-meta', meta)") > 0);
  assert(read('js/ui/screen-live.js').indexOf("D.metaLine('guide-meta', metaParts)") > 0);
  // The old joined-string form (direction flips with the provider genre's language) is gone.
  jsFiles('js/ui').forEach(function (f) {
    assert(read(f).indexOf('meta.join(') < 0, f + ' still joins a meta line into one string');
  });
});

test('search keyboard: ؤ / ئ present, each layout in its own direction, arrows follow the eye', function () {
  var comp = read('js/ui/components.js');
  var m = comp.match(/ar: \[([^\]]+)\]/);
  assert(m, 'Arabic layout found');
  assert(m[1].indexOf('ؤ') > 0 && m[1].indexOf('ئ') > 0, 'ؤ and ئ are on the Arabic keyboard');
  // No Arabic row is wider than the seven-key rows the Search panel was sized for.
  m[1].match(/'[^']*'/g).forEach(function (row) {
    assert(row.length - 2 <= 7, 'Arabic keyboard row too wide: ' + row);
  });
  assert(/this\.el\.setAttribute\('dir', this\.layout === 'ar' \? 'rtl' : 'ltr'\)/.test(comp));
  assert(/\(this\.layout === 'ar' \? -1 : 1\)/.test(comp), 'Left/Right follow the layout direction');
  // Typing ؤ / ئ finds the و / ي spelling and the reverse (searchKey folding, titles.js).
  assert.strictEqual(T.searchKey(U.normalize('مؤمن')), T.searchKey(U.normalize('مومن')));
  assert.strictEqual(T.searchKey(U.normalize('رئيس')), T.searchKey(U.normalize('رييس')));
  assert.strictEqual(T.searchKey(U.normalize('مسؤول')), T.searchKey(U.normalize('مسوول')));
});
