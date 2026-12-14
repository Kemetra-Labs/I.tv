// Core performance on synthetic catalogs. Usage: node test/perf.js  (Node on a desktop/server CPU: not TV numbers)
var M3U = require('../js/m3u.js'), CAT = require('../js/core/catalog.js'), XMLTV = require('../js/core/xmltv.js');
var generate = require('./fixtures/generate.js');
function ms(fn) { var t = process.hrtime(); var r = fn(); var d = process.hrtime(t); return { ms: d[0] * 1e3 + d[1] / 1e6, r: r }; }
function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.floor(a.length / 2)]; }
var rows = [];
[1000, 10000, 50000].forEach(function (n) {
  var g = generate(n, { epgChannels: Math.min(1000, Math.round(n * 0.3)) });
  var parse = ms(function () { return M3U.parse(g.m3u); });
  var items = ms(function () { return CAT.fromM3u({ id: 'sX' }, parse.r); });
  var build = ms(function () { return new CAT.Catalog(items.r); });
  var cat = build.r;
  var qs = ['channel 1', 'movie 4', 'show', 'قناة', 'فيلم 12', 'zzz-none', 'ch', 'news', 'show 3 s01', 'm'];
  var times = qs.map(function (q) { return ms(function () { return cat.search(q, { limit: 300 }); }).ms; });
  var ser = ms(function () { return JSON.stringify(CAT.serialize(cat.items)); });
  var restore = ms(function () { return new CAT.Catalog(JSON.parse(ser.r)); });
  var epg = ms(function () { return XMLTV.parse(g.xml, {}); });
  rows.push({ entries: n, m3uKB: Math.round(g.m3u.length / 1024), parseMs: +parse.ms.toFixed(1), toItemsMs: +items.ms.toFixed(1), catalogMs: +build.ms.toFixed(1),
    searchMedianMs: +median(times).toFixed(2), searchMaxMs: +Math.max.apply(null, times).toFixed(2), cacheKB: Math.round(ser.r.length / 1024),
    cacheRestoreMs: +restore.ms.toFixed(1), epgProgrammes: epg.r.count, epgKB: Math.round(g.xml.length / 1024), epgParseMs: +epg.ms.toFixed(1),
    heapMB: Math.round(process.memoryUsage().heapUsed / 1048576) });
});
console.table(rows);
