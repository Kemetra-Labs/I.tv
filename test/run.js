// Runs every test file in its own Node process (node:test files and plain assert scripts alike).
// Usage: node test/run.js
var fs = require('fs'), path = require('path'), cp = require('child_process');
var files = fs.readdirSync(__dirname).filter(function (f) { return /\.test\.js$/.test(f); }).sort();
var failed = [];
files.forEach(function (f) {
  var r = cp.spawnSync(process.execPath, [path.join(__dirname, f)], { stdio: 'inherit' });
  if (r.status !== 0) failed.push(f);
});
console.log(failed.length ? '\nFAILED: ' + failed.join(', ') : '\nall ' + files.length + ' test files passed');
process.exit(failed.length ? 1 : 0);
