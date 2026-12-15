// Review fixes on rounds 7 and 6: catch-up parsing and URL safety, station merging, merged-entry stand-ins,
// country-safe guide matching, sports classification, sliced builders and the engine's source list.
var assert = require('assert');
var test = require('node:test');
var M3U = require('../js/m3u.js');
var CU = require('../js/core/catchup.js');
var CH = require('../js/core/channels.js');
var X = require('../js/core/xmltv.js');
var CAT = require('../js/core/catalog.js');
var SP = require('../js/core/sports.js');
var P = require('../js/player/engine.js');

test('R7-CU-1: an entry\'s own catchup-days="0" / catchup-correction="0" overrides the #EXTM3U defaults', function () {
  var r = M3U.parseFull('#EXTM3U catchup="shift" catchup-days="7" catchup-correction="2"\n' +
    '#EXTINF:-1 catchup-days="0" catchup-correction="0",NoArchive\nhttp://h.example/a.ts\n' +
    '#EXTINF:-1,Inherits\nhttp://h.example/b.ts\n' +
    '#EXTINF:-1 catchup-days="3",Own\nhttp://h.example/c.ts\n' +
    '#EXTINF:-1 catchup-days="x" tvg-rec="2",RecFallback\nhttp://h.example/d.ts\n');
  var c = r.channels;
  assert.strictEqual(c[0].catchupDays, 0);
  assert.strictEqual(c[0].catchupCorrection, 0);
  assert.strictEqual(CU.info(c[0]), null, 'no archive offered for an entry that turned it off');
  assert.strictEqual(CU.url(c[0], 1e12, 1e12 + 3600000), '');
  assert.strictEqual(c[1].catchupDays, 7);
  assert.strictEqual(c[1].catchupCorrection, 2);
  assert.deepStrictEqual(CU.info(c[1]) && CU.info(c[1]).days, 7);
  assert.strictEqual(c[2].catchupDays, 3);
  assert.strictEqual(c[3].catchupDays, 2, 'an unparsable catchup-days counts as absent: tvg-rec is used');
});

test('R7-CU-2: catchup-source must give a stream URL scheme; otherwise no archive at all', function () {
  function ch(src, mode) { return { url: 'http://h.example/live/1.ts', catchup: mode || 'default', catchupSource: src, catchupDays: 1 }; }
  ['file:///opt/usr/x.ts?s={utc}', 'data:video/mp4;base64,AAAA', 'javascript:alert(1)//{utc}', 'JaVaScRiPt:x', 'content://x/{utc}', '//evil.example/{utc}']
    .forEach(function (s) {
      assert.strictEqual(CU.info(ch(s)), null, s);
      assert.strictEqual(CU.template(ch(s)), '', s);
      assert.strictEqual(CU.url(ch(s), 1e12, 1e12 + 60000), '', s);
    });
  // xc / fs with an explicit source follow the same rule
  assert.strictEqual(CU.info(ch('file:///x/{utc}', 'xc')), null);
  assert.strictEqual(CU.info(ch('file:///x/{utc}', 'fs')), null);
  // allowed: the stream schemes playlist lines may use
  assert.ok(CU.info(ch('http://h.example/a?s={utc}')));
  assert.ok(CU.info(ch('https://h.example/a?s={utc}')));
  assert.ok(CU.info(ch('rtsp://h.example/a?s={utc}')));
  assert.ok(/^http:\/\/h\.example\/a\?s=\d+$/.test(CU.url(ch('http://h.example/a?s={utc}'), 1e12, 1e12 + 60000)));
  // append / shift build on the (already checked) stream URL
  assert.ok(CU.info(ch('?utc={utc}', 'append')));
  assert.ok(CU.info({ url: 'http://h.example/live/1.ts', catchup: 'shift', catchupDays: 2 }));
  assert.strictEqual(CU.safe('mms://x'), false);
});

test('R7-ALT-1: generic names in different categories and +N timeshift feeds are not one station in strict mode', function () {
  var n = 0;
  function c(title, o) { var x = { id: 's:l:' + (++n), kind: 'live', title: title, group: 'G', url: 'http://h.example/' + n }; for (var k in o) x[k] = o[k]; return x; }
  var list = [
    c('EVENT 01', { group: 'DAZN PPV' }), c('EVENT 01', { group: 'FITE TV' }),        // generic name, two categories
    c('NBA 01', { group: 'NBA Pass' }), c('NBA 01', { group: 'NBA League' }),
    c('Channel 4', { epgId: 'Channel4.uk' }), c('Channel 4 +1', { epgId: 'Channel4.uk' }), c('Channel 4 +1'), // +1 feed
    c('Film4 +2h'), c('Film4'),
    c('News 24', { group: 'News' }), c('News 24', { group: 'News' })                 // same name, same category
  ];
  new CAT.Catalog(list);
  var a = CH.alternatives(list), g = function (i) { return list[i]._alt ? a.groups[list[i]._alt] : null; };
  var strict = CH.collapse(list, a, 'strict', 0).list;
  assert.ok(strict.indexOf(list[0]) >= 0 && strict.indexOf(list[1]) >= 0, 'both PPV events stay listed');
  assert.ok(strict.indexOf(list[2]) >= 0 && strict.indexOf(list[3]) >= 0);
  assert.ok(!g(0) || g(0).ev === 'name', 'across categories an equal name is name-only evidence');
  assert.strictEqual(CH.shift(list[5]), 1);
  assert.strictEqual(CH.shift(list[7]), 2);
  assert.strictEqual(CH.shift(list[4]), 0);
  assert.ok(!(list[4]._alt && list[4]._alt === list[5]._alt), 'Channel 4 and Channel 4 +1 are different stations even with one tvg-id');
  assert.ok(list[5]._alt && list[5]._alt === list[6]._alt, 'two copies of the +1 feed are one station');
  assert.ok(!(list[7]._alt && list[7]._alt === list[8]._alt));
  assert.ok(g(9) && list[9]._alt === list[10]._alt && g(9).ev === 'exact');
  assert.strictEqual(strict.indexOf(list[10]), -1, 'same name in one category still merges');
  // Backups (app.liveSources) only use groups the strict evidence accepts: the other event is never one.
  assert.strictEqual(CH.merges(g(0), 'strict'), false);
  assert.strictEqual(CH.order(list[4], a, 0).indexOf(list[5]), -1, 'never the +1 feed');
});

test('R7-ALT-2: the viewer\'s favourite / numbered member stands in for a merged entry; members are reported', function () {
  var list = [
    { id: 'sd', kind: 'live', title: 'Box SD', group: 'G', url: 'u1', epgId: 'box' },
    { id: 'hd', kind: 'live', title: 'Box HD', group: 'G', url: 'u2', epgId: 'box' },
    { id: 'fhd', kind: 'live', title: 'Box FHD', group: 'G', url: 'u3', epgId: 'box' }
  ];
  new CAT.Catalog(list);
  var a = CH.alternatives(list);
  assert.strictEqual(CH.collapse(list, a, 'strict', 0).list[0].id, 'fhd', 'no marks: best quality');
  var fav = { sd: 2 }, num = { hd: 1 };
  var r = CH.collapse(list, a, 'strict', 0, function (x) { return fav[x.id] || 0; });
  assert.strictEqual(r.list[0].id, 'sd');
  assert.strictEqual(r.counts.sd, 3);
  assert.deepStrictEqual(r.members.sd.map(function (x) { return x.id; }), ['sd', 'hd', 'fhd']);
  r = CH.collapse(list, a, 'strict', 0, function (x) { return num[x.id] || 0; });
  assert.strictEqual(r.list[0].id, 'hd', 'own number');
  r = CH.collapse(list, a, 'strict', 0, function (x) { return fav[x.id] || num[x.id] || 0; });
  assert.strictEqual(r.list[0].id, 'sd', 'a favourite wins over a number');
});

test('R7-EPG-1: name matching never assigns another country\'s guide', function () {
  var progs = { 'SkySportsNews.uk': [{ start: 1, stop: 2 }], 'BBC1.uk': [{ start: 1, stop: 2 }], mbc1: [{ start: 1, stop: 2 }] };
  var g = new X.Guide({ channels: { 'SkySportsNews.uk': { name: 'Sky Sports News' }, 'BBC1.uk': { name: 'BBC One' }, mbc1: { name: 'MBC 1' } }, programmes: progs });
  assert.strictEqual(g.resolve({ id: 1, title: 'DE: Sky Sports News', group: 'Germany' }), '');
  assert.strictEqual(g.resolve({ id: 2, title: 'Sky Sports News', group: 'Germany' }), '', 'country from the category');
  assert.strictEqual(g.resolve({ id: 3, title: 'UK: Sky Sports News HD' }), 'SkySportsNews.uk');
  assert.strictEqual(g.resolve({ id: 4, title: 'EN: BBC One' }), 'BBC1.uk', 'English fits the UK');
  assert.strictEqual(g.resolve({ id: 5, title: 'AR: MBC 1' }), 'mbc1', 'an id without a country suffix still matches');
  assert.strictEqual(g.resolve({ id: 6, title: 'Sky Sports News' }), 'SkySportsNews.uk', 'no country on the channel: name match');
  // With both countries in the guide, each channel gets its own.
  var g2 = new X.Guide({ channels: { 'SkySportsNews.uk': { name: 'Sky Sports News' }, 'SkySportsNews.de': { name: 'Sky Sports News' } },
    programmes: { 'SkySportsNews.uk': [{ start: 1, stop: 2 }], 'SkySportsNews.de': [{ start: 3, stop: 4 }] } });
  assert.strictEqual(g2.resolve({ id: 7, title: 'DE: Sky Sports News' }), 'SkySportsNews.de');
  assert.strictEqual(g2.resolve({ id: 8, title: 'UK: Sky Sports News' }), 'SkySportsNews.uk');
  // A country tag in the guide's display-name counts too.
  var g3 = new X.Guide({ channels: { x1: { name: 'FR: Canal Sport' } }, programmes: { x1: [{ start: 1, stop: 2 }] } });
  assert.strictEqual(g3.resolve({ id: 9, title: 'DE: Canal Sport' }), '');
  assert.strictEqual(g3.resolve({ id: 10, title: 'Canal Sport', group: 'France' }), 'x1');
  assert.strictEqual(X.guideCountry('a.gb', 'A'), 'UK');
  assert.strictEqual(X.guideCountry('a.ar', 'A'), '', '.ar is Argentina, not Arabic: unknown');
});

test('F7: one country / language entry for synonyms (HI -> IN, IR -> FA)', function () {
  assert.strictEqual(CH.country({ title: '[HI] Star Plus' }), 'IN');
  assert.strictEqual(CH.country({ title: 'Star Plus', group: 'Indian' }), 'IN');
  assert.strictEqual(CH.country({ title: 'IR: Manoto' }), 'FA');
  assert.strictEqual(CH.country({ title: 'Manoto', group: 'Persian' }), 'FA');
});

test('F4 (sports): title words do not make news, music or documentaries sport', function () {
  function p(t, c) { return { title: t, category: c || '' }; }
  assert.strictEqual(SP.classify(p('Election Rally: Live Coverage', 'News')), '');
  assert.strictEqual(SP.classify(p('The F1 Visa Explained', 'Documentary')), '');
  assert.strictEqual(SP.classify(p('Grand Prix of Eurovision', 'Music')), '');
  assert.strictEqual(SP.classify(p('Election Rally')), '', 'ambiguous word alone, no category');
  assert.strictEqual(SP.classify(p('Monaco Grand Prix', 'Motorsport')), 'motorsport');
  assert.strictEqual(SP.classify(p('Rally Finland', 'Sport')), 'motorsport', 'generic sports category: the title names the sport');
  assert.strictEqual(SP.classify(p('Formula 1: Monaco Grand Prix')), 'motorsport');
  assert.strictEqual(SP.classify(p('F1 Preview', 'News'), true), 'motorsport', 'on a sports channel the title counts');
  assert.strictEqual(SP.classify(p('Premier League Review', 'News')), '');
  assert.strictEqual(SP.classify(p('Premier League Review', 'News'), true), 'football');
  assert.strictEqual(SP.classify(p('Premier League Live')), 'football');
});

test('F1/F6 (sports): the Collector in steps equals collect(); one sport is filtered from the full collection', function () {
  var now = 1e12, H = 3600000, chans = [], progs = {};
  var titles = ['NBA Finals', 'Premier League Live', 'Wimbledon Final', 'Cooking Show', 'UFC 300', 'La Liga'];
  for (var i = 0; i < 30; i++) {
    progs['k' + i] = [];
    for (var j = 0; j < 6; j++) progs['k' + i].push({ start: now + (j - 1) * H + i * 60000, stop: now + j * H + i * 60000, title: titles[(i + j) % 6] });
    chans.push({ ch: { id: 'c' + i, num: i + 1 }, sports: i % 4 === 0 });
  }
  var listOf = function (ch) { var k = 'k' + ch.id.slice(1); return { key: k, list: progs[k] }; };
  var one = SP.collect(chans, listOf, { now: now, liveMax: 1e9, upcomingMax: 1e9 });
  var col = new SP.Collector(chans, listOf, { now: now, liveMax: 1e9, upcomingMax: 1e9 }), steps = 0;
  while (!col.step(4)) steps++;
  var sliced = col.result();
  assert.ok(steps >= 7);
  var sig = function (d) { return d.live.concat(d.upcoming).map(function (e) { return e.ch.id + e.prog.start; }).join(); };
  assert.strictEqual(sig(sliced), sig(one));
  assert.deepStrictEqual(sliced.counts, one.counts);
  var bb = SP.collect(chans, listOf, { now: now, sport: 'basketball' });
  var fil = SP.only(one, 'basketball');
  assert.strictEqual(sig(fil), sig(bb));
  assert.deepStrictEqual(fil.counts, bb.counts);
  assert.strictEqual(SP.only(one, '').live.length, Math.min(40, one.live.length));
});

test('F4 (perf): AltJob in small steps gives the same groups as alternatives()', function () {
  function mk() {
    var out = [], Q = ['HD', 'SD', 'FHD', ''];
    for (var i = 0; i < 400; i++) { var g = Math.floor(i / 4); out.push({ id: 'l' + i, kind: 'live', title: (g % 3 ? '' : 'UK: ') + 'Station ' + g + ' ' + Q[i % 4], group: 'G' + (g % 7), url: 'u' + i, epgId: g % 2 ? 'st' + g : '' }); }
    new CAT.Catalog(out);
    return out;
  }
  var a = mk(), b = mk();
  var whole = CH.alternatives(a);
  var job = new CH.AltJob(b), steps = 0;
  while (!job.step(7)) steps++;
  var part = job.result();
  assert.ok(steps > 100);
  assert.strictEqual(part.count, whole.count);
  assert.deepStrictEqual(Object.keys(part.groups).sort(), Object.keys(whole.groups).sort());
  for (var gid in whole.groups) {
    assert.deepStrictEqual(part.groups[gid].items.map(function (x) { return x.id; }), whole.groups[gid].items.map(function (x) { return x.id; }));
    assert.strictEqual(part.groups[gid].ev, whole.groups[gid].ev);
  }
});

test('F1 (UX): a repeated play of the playing channel takes its new source list without restarting', function () {
  function A() { this.loads = []; this.onEvent = function () {}; }
  A.prototype.load = function (u) { this.loads.push(u); }; A.prototype.play = function () { this.onEvent('playing'); };
  A.prototype.stop = function () {}; A.prototype.pause = function () {}; A.prototype.seek = function () {};
  A.prototype.position = function () { return 0; }; A.prototype.duration = function () { return 0; }; A.prototype.paused = function () { return false; };
  A.prototype.setRect = function () {}; A.prototype.setAspect = function () {};
  var a = new A(), e = new P.Engine(a, { startTimeoutMs: 100000, progressEveryMs: 0 }), promoted = 0;
  e.on('load', function (it, info) { if (info && info.promoted) promoted++; });
  var ch = { id: 'c1', kind: 'live', url: 'hd' };
  e.play(ch, { force: true, preview: true }); // the Live preview, started with one URL
  a.onEvent('playing');
  assert.deepStrictEqual(e.urls, ['hd']);
  assert.strictEqual(e.play(ch, { urls: ['hd', 'sd'] }), false); // full screen: same stream
  assert.deepStrictEqual(e.urls, ['hd', 'sd']);
  assert.strictEqual(e.urlIdx, 0);
  assert.strictEqual(promoted, 1);
  assert.strictEqual(a.loads.length, 1, 'no reconnect');
  // Playing the second source: it keeps its place in a new list, or goes first when missing.
  e.switchSource(1); a.onEvent('playing');
  e.play(ch, { urls: ['hd', 'sd', 'fhd'] });
  assert.strictEqual(e.urls[e.urlIdx], 'sd');
  e.play(ch, { urls: ['fhd'] });
  assert.deepStrictEqual(e.urls, ['sd', 'fhd']);
  assert.strictEqual(e.urlIdx, 0);
  e.stop();
});
