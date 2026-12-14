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
