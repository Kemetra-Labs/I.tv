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
  assert.strictEqual(I.t('common.items', { n: 5 }), '5 عنوان');
  assert(I.rtl());
  I.setLang('xx');
  assert.strictEqual(I.current(), 'en');
  assert.strictEqual(I.t('no.such.key'), 'no.such.key');
  console.log('i18n tests passed');
});
