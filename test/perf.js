// Core performance on synthetic catalogs. Usage: node test/perf.js  (Node on a desktop/server CPU: not TV numbers)
// Round 5 adds: typo queries (typo*), transliteration (translit*, built on first use: the max includes that),
// and a catalog with a realistic vocabulary (vocab*: word index build, exact and typo queries).
// Columns: M3U parse, M3U -> items, catalog build, search (Latin and Arabic queries; typingPerKeyMs = average
// per letter while typing a word, Latin and Arabic), cache size, warm restore
// (JSON.parse + build in this process) and cold restore (the same in a fresh Node process: no JIT warm-up,
// closer to a TV start), XMLTV parse, heap.
// Round 9 (rec*): on the realistic-vocabulary catalog with provider-style genre / director / cast on every title
// (a worst case: M3U lists carry none, Xtream VOD lists usually only genre): the recommendation index (built in
// idle slices in the app; timed whole here), Home's personal rows (2 "Because you watched" seeds + genres) and
// one "More like this".
// Lane G2 (searchq.js, what the Search screen now calls): p50 / p95 over 3 runs of each query. base* = Catalog.search alone
// (the title search, the old Search screen path) on the plain + Arabic + typo queries; g2Plain* = SQ.run on the same queries
// (title search plus the metadata pass); g2Struct* = structured queries ("arabic action films", "movies under 90 minutes"...);
// on the rich catalog (genre / cast / director on every title, the worst case): g2PrepareMs = folding every title's cast /
// director once (SQ.prepare; the app does it in idle slices of 3,000 titles after the catalog, like the word index),
// g2Rich* = person and structured queries after it.
// dupCatalogMs / dupVariantGroups: catalog build on a duplicate-heavy movie list (see dupTitles).
// Final review (TV-2): dupColdRestoreMs = cold restore of that list from its saved copy (what every TV start does),
// dupColdRestoreSavedMs = the same with the saved version groups (app.js 'vgroups'), which skips the grouping pass.
// Round 7: altsMs (same-station groups over the live channels, done after every catalog build), guideMatchMs (first
// guide lookup of every live channel: the name index and per-channel matching), sportsMs (Sports Center data over
// every live channel, programmes classified on first use).
// Lane G1b: catalog changes after a refresh, run once the refresh has published, over the films / series as one
// source: catChangesMs (0.3% left, at most 300, 1% arrived, at most CH_MAX: every arrival classified), catChanges24Ms
// (24% arrived, under the quarter guard: renumbering paired, then refused by the CH_MAX first-seen limb),
// catChurn30Ms (30% left and 30% arrived: refused by the quarter guard), catChangesKB (the saved change state, bounded).
var M3U = require('../js/m3u.js'), CAT = require('../js/core/catalog.js'), XMLTV = require('../js/core/xmltv.js');
var CHN = require('../js/core/channels.js'), SPO = require('../js/core/sports.js');
var SQ = require('../js/core/searchq.js');
var CHG = require('../js/core/catchanges.js');
var REC = require('../js/core/recommend.js'), LIB = require('../js/core/library.js'), STO = require('../js/storage.js');
var fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
function ms(fn) { var t = process.hrtime(); var r = fn(); var d = process.hrtime(t); return { ms: d[0] * 1e3 + d[1] / 1e6, r: r }; }
function pct(a, p) { a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.min(a.length - 1, Math.floor(a.length * p))]; }
function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.floor(a.length / 2)]; }

// Child mode: time a cold rebuild from a serialized catalog file.
if (process.argv[2] === '--cold') {
  var text = fs.readFileSync(process.argv[3], 'utf8'), gtext = process.argv[4] ? fs.readFileSync(process.argv[4], 'utf8') : '';
  var cold = ms(function () { return new CAT.Catalog(JSON.parse(text), gtext ? { groups: JSON.parse(gtext) } : null); });
  process.stdout.write(String(cold.ms));
  process.exit(0);
}

var generate = require('./fixtures/generate.js');
var SIZES = [1000, 10000, 50000, 100000];
var LATIN = ['channel 1', 'movie 4', 'show', 'zzz-none', 'ch', 'news', 'show 3 s01', 'm'];
var ARABIC = ['قناة', 'فيلم 12', 'قناه 15', 'مسلسلات', 'أفلام', 'نشرة الأخبار', 'قن', 'فيلم ٤'];
// Round 5: queries with typos (the typo pass runs after the exact pass) and transliteration.
var TYPO = ['chanel 12', 'moive 4', 'shwo 3', 'documentry', 'قنات 15', 'فلم 12'];
var TRANSLIT = ['qanat', 'film', 'mosalsalat'];
// Realistic vocabulary for the typo pass: titles of 2-4 pseudo-words from ~20,000 distinct words, so the
// word index and the per-first-letter scan are as large as a real catalog's (the synthetic playlist has
// only a handful of distinct words).
function vocabTitles(n) {
  var syl = ['ka', 'ri', 'mo', 'ne', 'ta', 'lu', 'sa', 'vi', 'do', 'pe', 'gra', 'ston', 'bel', 'mar', 'tin', 'or', 'an', 'el', 'cho', 'bri'], seed = 7;
  function rnd(m) { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % m; }
  var words = [];
  for (var w = 0; w < 20000; w++) { var x = ''; for (var k = 0, len = 2 + rnd(3); k < len; k++) x += syl[rnd(syl.length)]; words.push(x); }
  var out = [];
  for (var i = 0; i < n; i++) {
    var t = [];
    for (var j = 0, c = 2 + rnd(3); j < c; j++) t.push(words[rnd(words.length)]);
    out.push({ id: 'v:m:' + i, kind: 'movie', title: t.join(' ') + ' (' + (1960 + rnd(64)) + ')', group: 'G' + rnd(40), url: 'u' });
  }
  return { items: out, words: words };
}
// Review fix (round 5 grouping): the synthetic playlist has no duplicate versions (variantGroups 0), so the
// grouping pass was never timed. dup*: n movies, one third extra versions of another title in IPTV style
// ("Film N 4K (Y)", "|EN| Film N (Y)", "AR: …", some with a provider TMDB id): n/3 groups.
// Live channels sharing stations: 5 copies per station (quality / country variants), a third without tvg-id.
function dupLive(n) {
  var Q = ['HD', 'SD', 'FHD', '4K', ''], C = ['UK: ', 'DE: ', '', 'AR: '], out = [];
  for (var i = 0; i < n; i++) {
    var g = Math.floor(i / 5);
    out.push({ id: 'd:l:' + i, kind: 'live', title: C[g % 4] + 'Station ' + g + ' ' + Q[i % 5], group: 'Group ' + (g % 50), url: 'http://h.example/' + i, epgId: g % 3 ? 'st' + g : '' });
  }
  return out;
}
function dupTitles(n) {
  var out = [], tags = ['4K', 'FHD', '|EN|', 'HD', 'AR:'];
  for (var i = 0; i < n; i++) {
    var base = Math.floor(i / 3) * 3, v = i % 3, y = 1960 + base % 60, t;
    if (v === 0) t = 'Film ' + base + ' (' + y + ')';
    else if (v === 1) t = 'Film ' + base + ' ' + tags[base % 2] + ' (' + y + ')';
    else t = (base % 4 ? tags[2] + ' ' : tags[4] + ' ') + 'Film ' + base + ' (' + y + ')';
    var it = { id: 'd:m:' + i, kind: 'movie', title: t, group: 'G' + (i % 40), url: 'u' };
    if (v === 2 && base % 5 === 0) it.tmdb = String(9000 + base);
    out.push(it);
  }
  return out;
}
var rows = [];
SIZES.forEach(function (n) {
  var g = generate(n, { epgChannels: Math.min(1000, Math.round(n * 0.3)) });
  var parse = ms(function () { return M3U.parse(g.m3u); });
  var items = ms(function () { return CAT.fromM3u({ id: 'sX' }, parse.r); });
  var build = ms(function () { return new CAT.Catalog(items.r); });
  var cat = build.r;
  // The app builds the search word index in idle slices after the catalog (app.js prepareSearch); timed
  // here in one go, before the queries, as the app has it ready by the time someone types.
  var wordIdx = ms(function () { return cat.prepareSearch(1e9); });
  var lat = LATIN.map(function (q) { return ms(function () { return cat.search(q, { limit: 300 }); }).ms; });
  var ar = ARABIC.map(function (q) { return ms(function () { return cat.search(q, { limit: 300 }); }).ms; });
  // Typing on the TV keyboard: one search per letter, as the Search screen does (Latin and Arabic words).
  var typing = ['channel 12', 'قناة 15', 'فيلم'].map(function (word) {
    var c2 = new CAT.Catalog(CAT.serialize(cat.items));
    c2.prepareSearch(1e9);
    var total = 0;
    for (var i = 1; i <= word.length; i++) total += ms(function () { return c2.search(word.slice(0, i), { limit: 300 }); }).ms;
    return total / word.length;
  });
  // Typo pass on the synthetic catalog.
  var typo = TYPO.map(function (q) { return ms(function () { return cat.search(q, { limit: 300 }); }).ms; });
  var tl = TRANSLIT.map(function (q) { return ms(function () { return cat.search(q, { limit: 300, translit: true }); }).ms; });
  // Realistic vocabulary: word index build, then exact and typo queries.
  var vt = vocabTitles(n), vc = new CAT.Catalog(vt.items);
  var wi = ms(function () { return vc.prepareSearch(1e9); });
  var vq = [vt.words[5], vt.words[77] + ' ' + vt.words[78].slice(0, 3), vt.words[123], vt.words[999], vt.words[4321]];
  var vExact = vq.map(function (q) { return ms(function () { return vc.search(q, { limit: 300 }); }).ms; });
  // One letter changed in the middle of the word (a typo the exact pass cannot find).
  var vTypo = vq.map(function (q) { var w = q.split(' ')[0], m = Math.floor(w.length / 2); var bad = w.slice(0, m) + (w.charAt(m) === 'x' ? 'y' : 'x') + w.slice(m + 1);
    return ms(function () { return vc.search(bad, { limit: 300 }); }).ms; });
  var PLAIN = LATIN.concat(ARABIC, TYPO), STRUCT = ['arabic action films', 'movies under 90 minutes', 'films 2019', 'أفلام عربية 2005', '90s movies', 'افلام اقل من ساعتين'];
  function times(qs, fn) { var out = []; for (var rep = 0; rep < 3; rep++) qs.forEach(function (q) { out.push(ms(function () { return fn(q); }).ms); }); return out; }
  var baseT = times(PLAIN, function (q) { return cat.search(q, { limit: 300 }); });
  var g2Plain = times(PLAIN, function (q) { return SQ.run(cat, q, { limit: 300 }); });
  var g2Struct = times(STRUCT, function (q) { return SQ.run(cat, q, { limit: 300 }); });

  var GEN = ['Drama', 'Crime', 'Comedy', 'Action', 'Horror', 'Romance', 'Thriller', 'Family', 'Documentary', 'Animation', 'Sci-Fi', 'War'];
  var ritems = vt.items.map(function (it, i) {
    return { id: it.id, kind: 'movie', title: it.title, group: it.group, url: 'u', genre: GEN[i % 12] + ', ' + GEN[(i * 7 + 3) % 12],
      director: vt.words[(i * 13) % 3000] + ' ' + vt.words[(i * 17) % 3000], cast: [1, 2, 3, 4].map(function (k) { return vt.words[(i * k * 31) % 9000] + ' ' + vt.words[(i * k + 5) % 9000]; }).join(', ') };
  });
  var rc = new CAT.Catalog(ritems);
  var RICH = [vt.words[(13 * 5) % 3000], vt.words[(31 * 7) % 9000] + ' ' + vt.words[12 % 9000].slice(0, 3), 'action 1999', 'drama films under 90 minutes', 'thriller 1980s', 'comedy ' + vt.words[42]];
  var richPrep = ms(function () { return SQ.prepare(rc, 1e9); });
  var g2Rich = times(RICH, function (q) { return SQ.run(rc, q, { limit: 300 }); });
  var recIdx = ms(function () { return REC.index(rc); });
  var rlib = new LIB.Library(STO.makeStore(STO.memoryLs()), 'perf');
  [3, 70, 400].forEach(function (k) { var m = rc.kinds.movie[k % rc.kinds.movie.length]; rlib.addHistory(m); rlib.markWatched(m, true); });
  var recHome = ms(function () { return [REC.because(rc, rlib, { max: 2 }), REC.genres(rc, rlib, {}), REC.seriesActivity(rc, rlib, {})]; });
  var recSim = ms(function () { return REC.similar(rc, rc.kinds.movie[11], { limit: 30 }); });
  clearTimeout(rlib.timer);
  // Catalog build with many duplicate versions (median of 3: the grouping pass is what this measures).
  var dups = [0, 1, 2].map(function () { var d = dupTitles(n); return ms(function () { return new CAT.Catalog(d); }); });
  var ser = ms(function () { return JSON.stringify(CAT.serialize(cat.items)); });
  var restore = ms(function () { return new CAT.Catalog(JSON.parse(ser.r)); });
  var file = path.join(os.tmpdir(), 'itv-perf-' + n + '.json');
  fs.writeFileSync(file, ser.r);
  var colds = [0, 1, 2].map(function () { return +cp.execFileSync(process.execPath, [__filename, '--cold', file]).toString(); });
  fs.unlinkSync(file);
  var dcat = new CAT.Catalog(dupTitles(n)), dfile = path.join(os.tmpdir(), 'itv-perf-dup-' + n + '.json'), gfile = path.join(os.tmpdir(), 'itv-perf-dupg-' + n + '.json');
  fs.writeFileSync(dfile, JSON.stringify(CAT.serialize(dcat.items))); fs.writeFileSync(gfile, JSON.stringify(dcat.variantSnapshot()));
  var dcolds = [0, 1, 2].map(function () { return +cp.execFileSync(process.execPath, [__filename, '--cold', dfile]).toString(); });
  var dcoldsG = [0, 1, 2].map(function () { return +cp.execFileSync(process.execPath, [__filename, '--cold', dfile, gfile]).toString(); });
  fs.unlinkSync(dfile); fs.unlinkSync(gfile);
  // Lane G1b: catalog changes after a refresh. The films / series of the catalog as one source's previous list, then
  // three refreshes of it: ordinary churn (0.3% left, at most 300, and 1% arrived, at most CH_MAX), 24% arrived (under
  // the quarter guard, refused by the CH_MAX first-seen limb), and 30% churn (refused by the quarter guard).
  var chPrev = [];
  cat.items.forEach(function (it) {
    if (it.kind === 'movie' || it.kind === 'series') chPrev.push({ id: 'sX:' + it.id, sourceId: 'sX', kind: it.kind, title: it.title, group: it.group, url: 'u', added: it.added });
  });
  var chPrevCat = new CAT.Catalog(CAT.serialize(chPrev));
  function chgCase(leave, arrive) {
    var cur = chPrev.slice(leave);
    for (var ci = 0; ci < arrive; ci++) cur.push({ id: 'sX:m:new' + ci, sourceId: 'sX', kind: 'movie', title: 'Arrival ' + ci + ' (2026)', group: 'G', url: 'u' });
    var curCat = new CAT.Catalog(CAT.serialize(cur)), st = CHG.empty();
    st.fp.sX = 'f'; st.seen['sX|movie'] = st.seen['sX|series'] = 1;
    var r = ms(function () { return CHG.run(st, chPrevCat, curCat, { now: Date.now(), sources: [{ id: 'sX', fp: 'f' }], whole: function () { return true; } }); });
    return { ms: r.ms, st: st };
  }
  var chg = chgCase(Math.min(300, Math.floor(chPrev.length * 0.003)), Math.min(CHG.CH_MAX, Math.floor(chPrev.length / 100)));
  var chgBig = chgCase(Math.min(300, Math.floor(chPrev.length * 0.003)), Math.floor(chPrev.length * 0.24));
  var chg30 = chgCase(Math.floor(chPrev.length * 0.3), Math.floor(chPrev.length * 0.3));
  var chgKB = Math.round(JSON.stringify(chg.st).length / 1024);
  chPrevCat = chPrev = null; // not kept: the heap column stays comparable with earlier rounds
  var epg = ms(function () { return XMLTV.parse(g.xml, {}); });
  var live = cat.kinds.live;
  var guide = new XMLTV.Guide(epg.r);
  // Guide matching first, on channels nothing has parsed yet (the real first sweep after a catalog build
  // or a guide load); then again with the per-channel caches warm (after alternatives).
  var gm = ms(function () { var k = 0; for (var i = 0; i < live.length; i++) if (guide.resolve(live[i])) k++; return k; });
  var alts = ms(function () { return CHN.alternatives(live); });
  guide.clearMemo();
  var gmWarm = ms(function () { var k = 0; for (var i = 0; i < live.length; i++) if (guide.resolve(live[i])) k++; return k; });
  // Alternatives on a merge-heavy list (5 copies per station: quality and country variants, a third without
  // tvg-id) and the idle steps of the app's AltJob (50 units per step, as js/app.js): p99 and max (the max is
  // usually a GC pause).
  var dl = dupLive(live.length), dalts = ms(function () { return CHN.alternatives(dl); });
  var dl2 = dupLive(live.length), job = new CHN.AltJob(dl2), slices = [];
  for (var done = false; !done;) { var s0 = process.hrtime.bigint(); done = job.step(50); slices.push(Number(process.hrtime.bigint() - s0) / 1e6); }
  slices.sort(function (a, b) { return a - b; });
  var sliceMax = slices[slices.length - 1], sliceP99 = slices[Math.floor(slices.length * 0.99)];
  var spCh = live.map(function (c) { return { ch: c, sports: !!(c.topics && c.topics.indexOf('sports') >= 0) }; });
  var spOf = function (c) { var k = guide.resolve(c); return k ? { key: k, list: guide.programmes[k] } : null; };
  var sp = ms(function () { return SPO.collect(spCh, spOf, {}); });
  var spWarm = ms(function () { return SPO.collect(spCh, spOf, {}); });
  rows.push({ entries: n, m3uKB: Math.round(g.m3u.length / 1024), parseMs: +parse.ms.toFixed(1), toItemsMs: +items.ms.toFixed(1), catalogMs: +build.ms.toFixed(1),
    searchMedianMs: +median(lat).toFixed(2), searchMaxMs: +Math.max.apply(null, lat).toFixed(2), searchArMedianMs: +median(ar).toFixed(2), searchArMaxMs: +Math.max.apply(null, ar).toFixed(2),
    typingPerKeyMs: +median(typing).toFixed(2),
    baseP50Ms: +pct(baseT, 0.5).toFixed(2), baseP95Ms: +pct(baseT, 0.95).toFixed(2), g2PlainP50Ms: +pct(g2Plain, 0.5).toFixed(2), g2PlainP95Ms: +pct(g2Plain, 0.95).toFixed(2),
    g2StructP50Ms: +pct(g2Struct, 0.5).toFixed(2), g2StructP95Ms: +pct(g2Struct, 0.95).toFixed(2), g2PrepareMs: +richPrep.ms.toFixed(1),
    g2RichP50Ms: +pct(g2Rich, 0.5).toFixed(2), g2RichP95Ms: +pct(g2Rich, 0.95).toFixed(2),
    wordIndexMs: +wordIdx.ms.toFixed(1), typoMedianMs: +median(typo).toFixed(2), typoMaxMs: +Math.max.apply(null, typo).toFixed(2), translitMedianMs: +median(tl).toFixed(2),
    translitMaxMs: +Math.max.apply(null, tl).toFixed(2), vocabWordIndexMs: +wi.ms.toFixed(1), vocabExactMedianMs: +median(vExact).toFixed(2),
    vocabTypoMedianMs: +median(vTypo).toFixed(2), vocabTypoMaxMs: +Math.max.apply(null, vTypo).toFixed(2), variantGroups: cat.variantGroups,
    dupCatalogMs: +median(dups.map(function (d) { return d.ms; })).toFixed(1), dupVariantGroups: dups[0].r.variantGroups,
    dupColdRestoreMs: +median(dcolds).toFixed(1), dupColdRestoreSavedMs: +median(dcoldsG).toFixed(1),
    recIndexMs: +recIdx.ms.toFixed(1), recHomeMs: +recHome.ms.toFixed(1), recBecauseRows: recHome.r[0].length, recSimilarMs: +recSim.ms.toFixed(1),
    cacheKB: Math.round(ser.r.length / 1024), cacheRestoreMs: +restore.ms.toFixed(1), coldRestoreMs: +median(colds).toFixed(1),
    liveChannels: live.length, altsMs: +alts.ms.toFixed(1), altGroups: alts.r.count, altsDupMs: +dalts.ms.toFixed(1), altDupGroups: dalts.r.count, altStepP99Ms: +sliceP99.toFixed(2), altStepMaxMs: +sliceMax.toFixed(2),
    guideMatchMs: +gm.ms.toFixed(1), guideMatchWarmMs: +gmWarm.ms.toFixed(1), guideMatched: gm.r, sportsMs: +sp.ms.toFixed(1), sportsWarmMs: +spWarm.ms.toFixed(1),
    catChangesMs: +chg.ms.toFixed(1), catChanges24Ms: +chgBig.ms.toFixed(1), catChurn30Ms: +chg30.ms.toFixed(1), catChangesKB: chgKB,
    epgProgrammes: epg.r.count, epgKB: Math.round(g.xml.length / 1024), epgParseMs: +epg.ms.toFixed(1),
    heapMB: Math.round(process.memoryUsage().heapUsed / 1048576) });
});
if (process.env.PERF_JSON) console.log(JSON.stringify(rows)); else console.table(rows);
