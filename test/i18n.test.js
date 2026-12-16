var assert = require('assert');
var I = require('../js/ui/i18n.js');
var test = require('node:test');

test('i18n', function () {
  var en = I.strings.en, ar = I.strings.ar;
  var missing = Object.keys(en).filter(function (k) { return !ar.hasOwnProperty(k); });
  assert.deepStrictEqual(missing, [], 'Arabic translation missing: ' + missing.join(', '));
  Object.keys(en).forEach(function (k) {
    var ve = (en[k].match(/\{\w+\}/g) || []).sort().join(), va = (ar[k].match(/\{\w+\}/g) || []).sort().join();
    assert.strictEqual(va, ve, 'placeholders differ for ' + k);
  });
  I.setLang('ar');
  // Counted nouns go through plural(): 5 takes the few form (this used to pin the wrong '5 عنوان').
  assert.strictEqual(I.plural('common.items', 5), '5 عناوين');
  assert(I.rtl());
  I.setLang('xx');
  assert.strictEqual(I.current(), 'en');
  assert.strictEqual(I.t('no.such.key'), 'no.such.key');
  console.log('i18n tests passed');
});

// Review fix (F4): every source error code the code can produce has a message; unknown ones fall back.
test('source error messages never show a raw key', function () {
  var I = require('../js/ui/i18n.js');
  var fs = require('fs'), path = require('path');
  var codes = {};
  ['js/core/sources.js', 'js/core/xtream.js', 'js/core/health.js'].forEach(function (f) {
    var src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), re = /error:\s*'([a-z_]+)'|httpError\('([a-z_]+)'\)/g, m;
    while ((m = re.exec(src))) codes[m[1] || m[2]] = true;
  });
  ['en', 'ar'].forEach(function (l) {
    I.setLang(l);
    Object.keys(codes).concat(['account_inactive', 'account_trial', 'other', '', 'zz_new', 'a b']).forEach(function (c) {
      var s = I.srcError(c);
      assert(s && !/^src\./.test(s), l + ' ' + c + ' -> ' + s);
    });
    assert.strictEqual(I.srcError('auth_failed'), I.t('src.auth_failed'));
    assert.strictEqual(I.srcError('account_inactive'), I.t('src.account_other'));
    // Units (F5) exist and differ in Arabic.
    assert(/\{n\}/.test(I.t('unit.s')) && /\{n\}/.test(I.t('unit.ms')));
  });
  I.setLang('ar');
  assert(/ث/.test(I.t('unit.s', { n: 2 })));
  I.setLang('en');
});

// Review fix (R5 F6): counted strings use the language's plural forms.
test('plural forms for counts (collections)', function () {
  var I = require('../js/ui/i18n.js');
  I.setLang('en');
  assert.strictEqual(I.plural('coll.items', 1), '1 title');
  assert.strictEqual(I.plural('coll.items', 2), '2 titles');
  assert.strictEqual(I.plural('coll.items', 12), '12 titles');
  I.setLang('ar');
  assert.strictEqual(I.plural('coll.items', 1), 'عنوان واحد');
  assert.strictEqual(I.plural('coll.items', 2), 'عنوانان');
  assert.strictEqual(I.plural('coll.items', 3), '3 عناوين');
  assert.strictEqual(I.plural('coll.items', 10), '10 عناوين');
  assert.strictEqual(I.plural('coll.items', 11), '11 عنوانًا');
  assert.strictEqual(I.plural('coll.items', 100), '100 عنوان');
  assert.strictEqual(I.plural('coll.items', 103), '103 عناوين');
  assert.strictEqual(I.plural('coll.items', 0), '0 عنوان');
  // The empty Collections row has its own word (not the TMDB key's "Not set").
  assert.notStrictEqual(I.t('set.collectionsNone'), I.t('set.tmdbKeyNone'));
  I.setLang('en');
  assert.notStrictEqual(I.t('set.collectionsNone'), I.t('set.tmdbKeyNone'));
  // Two counts in one value: a label for each, no number agreement to get wrong.
  assert.strictEqual(I.t('set.versionsVal', { g: 1, n: 2 }), 'Titles: 1 · extra versions: 2');
  // Arabic keys match English ones both ways.
  assert.deepStrictEqual(Object.keys(I.strings.ar).filter(function (k) { return !I.strings.en.hasOwnProperty(k); }), []);
});
