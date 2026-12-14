// Runs every test file. Usage: node test/run.js
var fs = require('fs'), path = require('path');
var files = fs.readdirSync(__dirname).filter(function (f) { return /\.test\.js$/.test(f); }).sort();
var failed = 0, i = 0;
function next() {
  if (i >= files.length) {
    console.log(failed ? '\n' + failed + ' test file(s) failed' : '\nall ' + files.length + ' test files passed');
    process.exit(failed ? 1 : 0);
  }
  var f = files[i++];
  try {
    var r = require(path.join(__dirname, f));
    if (r && typeof r.then === 'function') r.then(next, function (e) { failed++; console.error('FAIL ' + f + '\n', e); next(); });
    else next();
  } catch (e) { failed++; console.error('FAIL ' + f + '\n', e); next(); }
}
next();
