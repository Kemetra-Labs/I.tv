// The Android companion (companion-android/) and its CI workflow must never end up in a TV package.
var test = require('node:test'), assert = require('assert');
var fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
var ROOT = path.join(__dirname, '..');


test('stage.sh copies only the TV app (no companion-android, Gradle or Kotlin files)', function () {
  var out = fs.mkdtempSync(path.join(os.tmpdir(), 'itv-stage-'));
  var dest = path.join(out, 'app');
  try {
    cp.execFileSync('sh', [path.join(ROOT, 'scripts', 'stage.sh'), dest], { stdio: 'pipe' });
    var top = fs.readdirSync(dest).sort();
    assert.deepStrictEqual(top, ['LICENSE', 'assets', 'css', 'index.html', 'js', 'sample']);
    var files = [];
    (function rec(d) {
      fs.readdirSync(d).forEach(function (f) {
        var p = path.join(d, f);
        if (fs.statSync(p).isDirectory()) rec(p); else files.push(path.relative(dest, p));
      });
    })(dest);
    files.forEach(function (f) {
      assert.ok(!/companion-android|\.kts?$|gradle|\.github/i.test(f), 'unexpected file in the TV package: ' + f);
    });
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('package scripts stage first; the legacy root ares-package script excludes the companion', function () {
  ['package-webos.sh', 'package-tizen.sh'].forEach(function (f) {
    var s = fs.readFileSync(path.join(ROOT, 'scripts', f), 'utf8');
    assert.ok(/scripts\/stage\.sh/.test(s), f + ' uses stage.sh');
    assert.ok(!/companion/.test(s), f + ' never mentions the companion');
  });
  var pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(/-e companion-android/.test(pkg.scripts.package), 'npm run package excludes companion-android');
  assert.ok(/-e \.github/.test(pkg.scripts.package), 'npm run package excludes .github');
});

test('the Tizen config does not reference companion files', function () {
  var cfg = fs.readFileSync(path.join(ROOT, 'tizen', 'config.xml'), 'utf8');
  assert.ok(!/companion/i.test(cfg));
});
