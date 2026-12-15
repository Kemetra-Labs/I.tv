// The app must run on Chromium 38 (webOS 3.x) and 47 (Tizen 2017): guard against newer syntax and APIs.
var assert = require('assert'), fs = require('fs'), path = require('path');
var test = require('node:test');

test('es5', function () {
  var root = path.join(__dirname, '..', 'js');
  function walk(d) { return fs.readdirSync(d).reduce(function (a, f) { var p = path.join(d, f); return a.concat(fs.statSync(p).isDirectory() ? walk(p) : /\.js$/.test(f) ? [p] : []); }, []); }
  var rules = [
    [/=>/, 'arrow function'], [/(^|[^\w.])(let|const)\s/, 'let/const'], [/`/, 'template literal'], [/(^|\W)class\s+\w+/, 'class'],
    [/\.includes\(/, 'Array/String.includes (Chr 47)'], [/\.find(Index)?\(/, 'Array.find (Chr 45)'], [/Object\.(assign|values|entries)\(/, 'Object.assign/values/entries'],
    [/\.closest\(/, 'Element.closest (Chr 41)'], [/\.padStart\(|\.padEnd\(/, 'padStart/End'], [/\basync\s+function|\bawait\s/, 'async/await'],
    [/\.\.\.\w/, 'spread'], [/new\s+(Map|Set|WeakMap|Promise)\b/, 'Map/Set/Promise'], [/\bfetch\(/, 'fetch (Chr 42)'], [/\.forEach\(\s*\w+\s*=>/, 'arrow']
  ];
  var bad = [];
  walk(root).forEach(function (f) {
    fs.readFileSync(f, 'utf8').split('\n').forEach(function (line, i) {
      var code = line.replace(/\/\/.*$/, '').replace(/'(?:[^'\\]|\\.)*'/g, "''").replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\/(?:[^\/\\\n]|\\.)+\/[gimy]*/g, '/x/');
      if (/^\s*\*/.test(code)) return;
      rules.forEach(function (r) { if (r[0].test(code)) bad.push(path.relative(root, f) + ':' + (i + 1) + ' ' + r[1] + ': ' + line.trim().slice(0, 80)); });
    });
  });
  assert.deepStrictEqual(bad, [], '\n' + bad.join('\n'));
  console.log('es5 compatibility scan passed');
});

// Final review (TV-1): ES5 strict mode makes a duplicate key in an object literal an early SyntaxError, and V8 kept
// that check until about Chromium 42, so on webOS 3 (Chromium 38) one duplicate stops a whole file from loading.
// The line scan above cannot see it: parse every file as ES5 with acorn when it is available (not a dependency),
// and always run a dependency-free duplicate scan over the string tables, where duplicates are most likely.
test('es5 parse: no strict-mode duplicate keys', function () {
  var root = path.join(__dirname, '..', 'js');
  function walk(d) { return fs.readdirSync(d).reduce(function (a, f) { var p = path.join(d, f); return a.concat(fs.statSync(p).isDirectory() ? walk(p) : /\.js$/.test(f) ? [p] : []); }, []); }
  var src = fs.readFileSync(path.join(root, 'ui', 'i18n.js'), 'utf8');
  ['en', 'ar'].forEach(function (lang) {
    var start = src.indexOf('\n    ' + lang + ': {'), end = src.indexOf('\n    }', start);
    assert(start > 0 && end > start, 'string table ' + lang + ' not found');
    var seen = {}, dup = [], re = /'([\w.-]+)'\s*:/g, m, block = src.slice(start, end);
    while ((m = re.exec(block))) { if (seen[m[1]]) dup.push(m[1]); seen[m[1]] = true; }
    assert.deepStrictEqual(dup, [], 'duplicate ' + lang + ' keys (SyntaxError on Chromium 38): ' + dup.join(', '));
  });
  var acorn = null;
  [function () { return require('acorn'); }, function () { return require('/opt/node-tools/node_modules/acorn'); }].some(function (f) {
    try { acorn = f(); return true; } catch (e) { return false; }
  });
  if (!acorn) { console.log('acorn not available: ES5 parse check skipped (duplicate key scan of i18n.js ran)'); return; }
  var bad = [];
  walk(root).concat([path.join(__dirname, '..', 'sw.js')].filter(fs.existsSync)).forEach(function (f) {
    try { acorn.parse(fs.readFileSync(f, 'utf8'), { ecmaVersion: 5, sourceType: 'script' }); } catch (e) { bad.push(path.relative(root, f) + ': ' + e.message); }
  });
  assert.deepStrictEqual(bad, [], '\n' + bad.join('\n'));
  console.log('es5 parse check passed');
});
