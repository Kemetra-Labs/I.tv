// Oldest-platform gate, manifest half: js/platform.js listens for webOS `webOSRelaunch`
// (launched again from the launcher while running), but webOS only delivers that event when
// appinfo.json sets `handlesRelaunch: true` (docs/PLATFORMS.md, app lifecycle). The field was
// missing, so the relaunch path was dead. These tests pin the manifest field and the handler.
var assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
var test = require('node:test');
var ROOT = path.join(__dirname, '..');

test('appinfo.json: handlesRelaunch is set so webOS delivers webOSRelaunch', function () {
  var app = JSON.parse(fs.readFileSync(path.join(ROOT, 'appinfo.json'), 'utf8'));
  assert.strictEqual(app.handlesRelaunch, true,
    'appinfo.json must set handlesRelaunch: true, otherwise the webOSRelaunch listener in js/platform.js never fires');
  assert.strictEqual(app.disableBackHistoryAPI, true, 'Back key handling stays with the app');
  ['id', 'title', 'type', 'main', 'icon', 'version'].forEach(function (field) {
    assert(app[field], 'appinfo.json required field missing: ' + field);
  });
  assert(fs.existsSync(path.join(ROOT, app.main)), 'appinfo main exists: ' + app.main);
  assert(fs.existsSync(path.join(ROOT, app.icon)), 'appinfo icon exists: ' + app.icon);
});

test('platform lifecycle: webOSRelaunch activates the app and reports foreground', function () {
  var docListeners = {}, rootListeners = {}, activated = 0;
  var sandbox = {
    ITV: {},
    navigator: { userAgent: 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 Chrome/38.0 Safari/537.36', onLine: true },
    PalmSystem: { activate: function () { activated++; } },
    document: {
      hidden: false,
      addEventListener: function (name, fn) { docListeners[name] = fn; }
    },
    addEventListener: function (name, fn) { rootListeners[name] = fn; }
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'platform.js'), 'utf8'), sandbox);
  var platform = sandbox.ITV.platform;
  assert.strictEqual(platform.name, 'webos');
  assert.strictEqual(platform.isWebos, true);

  var backgrounds = 0, foregrounds = 0;
  platform.lifecycle(function () { backgrounds++; }, function () { foregrounds++; });
  assert.strictEqual(typeof docListeners.webOSRelaunch, 'function', 'webOSRelaunch listener registered');
  assert.strictEqual(typeof docListeners.visibilitychange, 'function', 'visibilitychange listener registered');
  assert.strictEqual(typeof rootListeners.pagehide, 'function', 'pagehide listener registered');

  docListeners.webOSRelaunch();
  assert.strictEqual(activated, 1, 'relaunch calls PalmSystem.activate()');
  assert.strictEqual(foregrounds, 1, 'relaunch reports foreground');
  assert.strictEqual(backgrounds, 0);

  sandbox.document.hidden = true;
  docListeners.visibilitychange();
  assert.strictEqual(backgrounds, 1, 'hidden reports background');
  sandbox.document.hidden = false;
  docListeners.visibilitychange();
  assert.strictEqual(foregrounds, 2, 'visible again reports foreground');
});

test('official test path runs the whole suite, ES5 guard included', function () {
  var pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.scripts.test, 'node test/run.js',
    'npm test must run every test file (test/run.js discovers *.test.js), not a single file');
  assert.strictEqual(pkg.scripts['test:all'], 'node test/run.js');
  assert(!pkg.dependencies && !pkg.devDependencies,
    'no dependencies: the ES5 guard is built in, not an installed tool');
});
