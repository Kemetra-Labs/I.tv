// Local test server for the optional browser checks: serves the app and a fixtures folder on
// 127.0.0.1:8099. Usage: node test/e2e/serve.js <fixtures-dir>   (fixtures served under /fx/)
// Only files found at startup are served: request paths are looked up in that list and never
// joined onto the file system, and the fixtures folder must lie in the temp dir or this repo.
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const repo = path.resolve(__dirname, '..', '..');

function inside(dir, parent) { return dir === parent || dir.startsWith(parent + path.sep); }
function fixturesDir(arg) {
  const dir = fs.realpathSync(path.resolve(arg || path.join(os.tmpdir(), 'fx')));
  if (!inside(dir, fs.realpathSync(os.tmpdir())) && !inside(dir, repo)) throw new Error('fixtures folder must be under ' + os.tmpdir() + ' or ' + repo);
  return dir;
}
function walk(dir, prefix, out) {
  if (!fs.existsSync(dir)) return out;
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (d) {
    const full = path.join(dir, d.name), url = prefix + '/' + d.name;
    if (d.isDirectory()) walk(full, url, out);
    else if (d.isFile()) out.set(url, full);
  });
  return out;
}

const files = new Map();
files.set('/', path.join(repo, 'index.html'));
files.set('/index.html', path.join(repo, 'index.html'));
['css', 'js', 'assets', 'sample'].forEach(function (d) { walk(path.join(repo, d), '/' + d, files); });
walk(fixturesDir(process.argv[2]), '/fx', files);

const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.m3u': 'audio/x-mpegurl', '.xml': 'application/xml', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.json': 'application/json', '.webm': 'video/webm' };
http.createServer(function (req, res) {
  let key;
  try { key = decodeURIComponent(req.url.split('?')[0]); } catch (e) { key = ''; }
  const file = files.get(key);
  if (!file) { res.writeHead(404); return res.end(); }
  const size = fs.statSync(file).size;
  const h = { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Accept-Ranges': 'bytes' };
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (m) {
    const s = m[1] ? Number(m[1]) : 0, en = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    h['Content-Range'] = 'bytes ' + s + '-' + en + '/' + size; h['Content-Length'] = en - s + 1;
    res.writeHead(206, h); fs.createReadStream(file, { start: s, end: en }).pipe(res);
  } else { h['Content-Length'] = size; res.writeHead(200, h); fs.createReadStream(file).pipe(res); }
}).listen(8099, '127.0.0.1', function () { console.log('listening on 127.0.0.1:8099 (' + files.size + ' files)'); });
