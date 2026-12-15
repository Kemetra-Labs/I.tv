// Core performance on synthetic catalogs. Usage: node test/perf.js  (Node on a desktop/server CPU: not TV numbers)
// Columns: M3U parse, M3U -> items, catalog build, search (Latin and Arabic queries; typingPerKeyMs = average
// per letter while typing a word, Latin and Arabic), cache size, warm restore
// (JSON.parse + build in this process) and cold restore (the same in a fresh Node process: no JIT warm-up,
// closer to a TV start), XMLTV parse, heap.
var M3U = require('../js/m3u.js'), CAT = require('../js/core/catalog.js'), XMLTV = require('../js/core/xmltv.js');
var fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
function ms(fn) { var t = process.hrtime(); var r = fn(); var d = process.hrtime(t); return { ms: d[0] * 1e3 + d[1] / 1e6, r: r }; }
function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.floor(a.length / 2)]; }

// Child mode: time a cold rebuild from a serialized catalog file.
if (process.argv[2] === '--cold') {
  var text = fs.readFileSync(process.argv[3], 'utf8');
  var cold = ms(function () { return new CAT.Catalog(JSON.parse(text)); });
  process.stdout.write(String(cold.ms));
  process.exit(0);
}

var generate = require('./fixtures/generate.js');
var SIZES = [1000, 10000, 50000, 100000];
var LATIN = ['channel 1', 'movie 4', 'show', 'zzz-none', 'ch', 'news', 'show 3 s01', 'm'];
var ARABIC = ['قناة', 'فيلم 12', 'قناه 15', 'مسلسلات', 'أفلام', 'نشرة الأخبار', 'قن', 'فيلم ٤'];
var rows = [];
SIZES.forEach(function (n) {
  var g = generate(n, { epgChannels: Math.min(1000, Math.round(n * 0.3)) });
  var parse = ms(function () { return M3U.parse(g.m3u); });
  var items = ms(function () { return CAT.fromM3u({ id: 'sX' }, parse.r); });
  var build = ms(function () { return new CAT.Catalog(items.r); });
  var cat = build.r;
  var lat = LATIN.map(function (q) { return ms(function () { return cat.search(q, { limit: 300 }); }).ms; });
  var ar = ARABIC.map(function (q) { return ms(function () { return cat.search(q, { limit: 300 }); }).ms; });
  // Typing on the TV keyboard: one search per letter, as the Search screen does (Latin and Arabic words).
  var typing = ['channel 12', 'قناة 15', 'فيلم'].map(function (word) {
    var c2 = new CAT.Catalog(CAT.serialize(cat.items));
    var total = 0;
    for (var i = 1; i <= word.length; i++) total += ms(function () { return c2.search(word.slice(0, i), { limit: 300 }); }).ms;
    return total / word.length;
  });
  var ser = ms(function () { return JSON.stringify(CAT.serialize(cat.items)); });
  var restore = ms(function () { return new CAT.Catalog(JSON.parse(ser.r)); });
  var file = path.join(os.tmpdir(), 'itv-perf-' + n + '.json');
  fs.writeFileSync(file, ser.r);
  var colds = [0, 1, 2].map(function () { return +cp.execFileSync(process.execPath, [__filename, '--cold', file]).toString(); });
  fs.unlinkSync(file);
  var epg = ms(function () { return XMLTV.parse(g.xml, {}); });
  rows.push({ entries: n, m3uKB: Math.round(g.m3u.length / 1024), parseMs: +parse.ms.toFixed(1), toItemsMs: +items.ms.toFixed(1), catalogMs: +build.ms.toFixed(1),
    searchMedianMs: +median(lat).toFixed(2), searchMaxMs: +Math.max.apply(null, lat).toFixed(2), searchArMedianMs: +median(ar).toFixed(2), searchArMaxMs: +Math.max.apply(null, ar).toFixed(2),
    typingPerKeyMs: +median(typing).toFixed(2),
    cacheKB: Math.round(ser.r.length / 1024), cacheRestoreMs: +restore.ms.toFixed(1), coldRestoreMs: +median(colds).toFixed(1),
    epgProgrammes: epg.r.count, epgKB: Math.round(g.xml.length / 1024), epgParseMs: +epg.ms.toFixed(1),
    heapMB: Math.round(process.memoryUsage().heapUsed / 1048576) });
});
if (process.env.PERF_JSON) console.log(JSON.stringify(rows)); else console.table(rows);
