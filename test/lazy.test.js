// Final review (TV-6): rarely used modules load on first use (app.need in js/app.js). Every script in js/ is
// either in index.html or in a LAZY list, never both, and every listed file exists.
var assert = require('assert'), fs = require('fs'), path = require('path');
var test = require('node:test');

test('every script is loaded once: by index.html or on first use', function () {
  var root = path.join(__dirname, '..');
  function walk(d) { return fs.readdirSync(d).reduce(function (a, f) { var p = path.join(d, f); return a.concat(fs.statSync(p).isDirectory() ? walk(p) : /\.js$/.test(f) ? [p] : []); }, []); }
  var all = walk(path.join(root, 'js')).map(function (p) { return path.relative(root, p).split(path.sep).join('/'); }).sort();
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  var eager = [], m, re = /<script src="(js\/[^"]+)"/g;
  while ((m = re.exec(html))) eager.push(m[1]);
  var app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  var lazyBlock = /var LAZY = (\{[^;]*\});/.exec(app);
  assert(lazyBlock, 'LAZY list in js/app.js');
  var lazyMap = JSON.parse(lazyBlock[1].replace(/'/g, '"').replace(/(\w+):/g, '"$1":'));
  var lazy = [];
  Object.keys(lazyMap).forEach(function (k) { lazy = lazy.concat(lazyMap[k]); });
  lazy.forEach(function (f) { assert(eager.indexOf(f) < 0, f + ' is both eager and lazy'); assert(fs.existsSync(path.join(root, f)), f + ' missing'); });
  assert.deepStrictEqual(eager.concat(lazy).sort(), all);
  // Core health recording must start with the app.
  assert(eager.indexOf('js/core/health.js') >= 0);
  // A lazy module is never used at load time by an eager one (only from actions / app.need callbacks).
  ['js/ui/screen-settings.js'].forEach(function (f) {
    var src = fs.readFileSync(path.join(root, f), 'utf8');
    (src.match(/ITV\.transferUI\.\w+/g) || []).forEach(function () { assert(/app\.need\('transfer'/.test(src)); });
  });
});
