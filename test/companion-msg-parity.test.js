// Fast guard for the Android build: every Msg the logic module can show must be mapped in Ui.res and have
// English and Arabic strings. A missing branch is a Kotlin compile error that only the slow Android CI would catch.
var test = require('node:test'), assert = require('assert');
var fs = require('fs'), path = require('path');
var A = path.join(__dirname, '..', 'companion-android');
function read(p) { return fs.readFileSync(path.join(A, p), 'utf8'); }

var session = read('logic/src/main/kotlin/com/kemetralabs/itv/companion/logic/Session.kt');
var enumBody = session.slice(session.indexOf('enum class Msg('), session.indexOf('companion object'));
var msgs = []; var re = /([A-Z][A-Z_]+)\("([a-z_]+)"\)/g, m;
while ((m = re.exec(enumBody))) msgs.push({ name: m[1], res: m[2] });

test('Msg enum was parsed', function () { assert.ok(msgs.length >= 27); });

test('Ui.res maps every Msg, including SECRET_BLOCKED', function () {
  var ui = read('app/src/main/kotlin/com/kemetralabs/itv/companion/app/Ui.kt');
  msgs.forEach(function (x) {
    assert.ok(ui.indexOf('Msg.' + x.name + ' -> R.string.' + x.res) >= 0, 'Ui.res misses ' + x.name);
  });
});

test('every Msg string exists in English and Arabic', function () {
  ['values', 'values-ar'].forEach(function (d) {
    var xml = read('app/src/main/res/' + d + '/strings.xml');
    msgs.forEach(function (x) { assert.ok(xml.indexOf('name="' + x.res + '"') >= 0, d + ' misses ' + x.res); });
  });
});
