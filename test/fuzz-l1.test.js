// Lane L1: fault injection and adversarial inputs. Small, seeded, deterministic property tests (a tiny PRNG below, fixed seeds,
// bounded sizes and iteration counts: the whole file runs in a few seconds; there is no random CI run).
//
// Areas: M3U, XMLTV, Xtream normalizers, title identity, transfer codes, the companion wire protocol (JS side), Library load.
// Properties checked everywhere they apply:
//   - nothing throws on any input (a hostile provider, a corrupt store, a truncated download),
//   - bounded work (a time budget per adversarial input; the budgets are generous, a quadratic scan misses them by 10x or more),
//   - no prototype pollution ("__proto__", "constructor", "hasOwnProperty" as ids, keys and category names),
//   - no credentials in text that is meant to be redacted,
//   - output invariants (finite numbers, strings where strings are promised, unique ids where uniqueness is claimed).
// Every defect the fuzzing found is kept as a named "L1-n" regression test with the minimized input. See docs/EVOLUTION.md (L row).
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path'), vm = require('vm'), zlib = require('zlib');
var M3U = require('../js/m3u.js');
var U = require('../js/core/util.js');
var XMLTV = require('../js/core/xmltv.js');
var XT = require('../js/core/xtream.js');
var T = require('../js/core/titles.js');
var CAT = require('../js/core/catalog.js');
var TR = require('../js/core/transfer.js');
var C = require('../js/core/companion.js');
var L = require('../js/core/library.js');
var H = require('../js/core/health.js');
var S = require('../js/storage.js');

/* ---------------- harness ---------------- */

// mulberry32: tiny, seeded, the same sequence on every machine.
function rng(seed) {
  var a = seed >>> 0;
  var next = function () {
    a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next: next,
    ri: function (n) { return Math.floor(next() * n); },
    pick: function (list) { return list[Math.floor(next() * list.length)]; },
    chance: function (n) { return Math.floor(next() * n) === 0; }
  };
}
function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

var PROTO_NAMES = Object.getOwnPropertyNames(Object.prototype).sort(cmp).join(',');
function noPollution() {
  assert.strictEqual(({}).polluted, undefined);
  assert.strictEqual(Object.getOwnPropertyNames(Object.prototype).sort(cmp).join(','), PROTO_NAMES, 'Object.prototype changed');
  assert.strictEqual([].polluted, undefined);
}
// Runs fn and fails when it took longer than ms. The budgets are about 10x what a linear scan needs on a slow CI machine.
function within(ms, label, fn) {
  var t0 = Date.now(), r = fn(), took = Date.now() - t0;
  assert(took < ms, label + ' took ' + took + ' ms (budget ' + ms + ' ms)');
  return r;
}
var RESERVED = ['__proto__', 'constructor', 'prototype', 'hasOwnProperty', 'toString', 'valueOf', 'isPrototypeOf', '__defineGetter__'];
// An own data property, also for '__proto__' (what JSON.parse makes of such a key).
function own(o, k, v) { Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }); return o; }
// A JSON-like value full of hostile shapes: reserved names as keys, objects shadowing toString / valueOf, odd scalars.
var HOSTILE_KEYS = RESERVED.concat(['id', 'name', 'title', 'stream_id', 'series_id', 'category_id', 'category_name', 'user_info', 'server_info', 'auth', 'status',
  'exp_date', 'episodes', 'seasons', 'info', 'epg_listings', 'start_timestamp', 'stop_timestamp', 'season_number', 'episode_num', 'num', 'added', 'tv_archive',
  'tv_archive_duration', 'backdrop_path', 'container_extension', 'tmdb', 'year', 'rating', 'rating_5based', 'allowed_output_formats', 'timestamp_now',
  'max_connections', 'active_cons', 'description', 'movie_image', 'cover', 'is_adult', 'has_archive', 'duration_secs', '0', '1', '2']);
function hostileScalar(r) {
  switch (r.ri(14)) {
    case 0: return null;
    case 1: return true;
    case 2: return false;
    case 3: return r.ri(5) - 1;
    case 4: return 1e308;
    case 5: return '';
    case 6: return String(r.ri(100000));
    case 7: return r.pick(HOSTILE_KEYS);
    case 8: return 'http://USERNAME:PASSWORD@h/live/USERNAME/PASSWORD/1.ts';
    case 9: return r.pick(['-1', 'NaN', '1e400', '0x10', '\u0669\u0669', '\ud800', 'a\u0000b', '  ', '20240101000000 +0200', '99999999999999999999']);
    case 10: return new Array(1 + r.ri(40)).join('x');
    case 11: return r.ri(1e9) * 1000;
    case 12: return own(own({}, 'toString', null), 'valueOf', 5); // String(v) and v == 1 throw on this
    default: return r.pick([NaN, Infinity, -0, 0.5]);
  }
}
function hostileValue(r, depth) {
  var k = r.ri(depth <= 0 ? 1 : 6), i;
  if (k < 3 || depth <= 0) return hostileScalar(r);
  if (k === 3) { var a = []; for (i = r.ri(4); i > 0; i--) a.push(hostileValue(r, depth - 1)); return a; }
  var o = {};
  for (i = r.ri(5); i > 0; i--) own(o, r.pick(HOSTILE_KEYS), hostileValue(r, depth - 1));
  return o;
}
function isFiniteNum(v) { return typeof v === 'number' && isFinite(v); }

/* ---------------- M3U ---------------- */

var M3U_TOKENS = ['#EXTM3U', '#EXTINF:-1', '#EXTINF:0 ', '#EXTGRP:', 'tvg-id="', 'tvg-name="', 'group-title="', 'catchup-days="', 'catchup="', 'tvg-chno="', 'tvg-logo="', '"', ',', ' ', '\n', '\r\n',
  'http://USER:PASS@h/live/U/P/1.ts', 'http://h/movie/U/P/2.mkv', 'http://h/series/U/P/3.mp4?x=1', 'rtmp://h/app', 'javascript:alert(1)', 'file:///etc/passwd', '#', '\ufeff', 'S01E02', ' S02E10 ',
  '__proto__', 'constructor', 'toString', '.ts', '/', '=', 'x', '\u0000', '\ud800', '4K', '(2019)'];
var M3U_FILL = ['a', 'NaN', '1e999', '-5', '99999999999999999999', 'Show S01E01', '__proto__', '', 'مسلسل S03E04'];

test('L1 M3U: random playlists never throw, keep their invariants and build a sane catalog', function () {
  var r = rng(0x4d33), kinds = { live: 1, movie: 1, episode: 1 };
  within(4000, 'm3u fuzz', function () {
    for (var n = 0; n < 500; n++) {
      var s = '', i;
      for (i = r.ri(60); i > 0; i--) s += r.pick(M3U_TOKENS) + (r.chance(3) ? r.pick(M3U_FILL) : '');
      var out = M3U.parseFull(s);
      assert.strictEqual(typeof out.skipped, 'number');
      var seen = {};
      out.channels.forEach(function (c, ix) {
        assert(typeof c.name === 'string' && c.name !== '' && typeof c.url === 'string' && typeof c.group === 'string' && c.group !== '', JSON.stringify(c));
        assert(/^(https?|rtmp|rtsp|udp|rtp):\/\//i.test(c.url) || /\.(m3u8|ts|mp4|mkv)$/i.test(c.url), 'unsafe scheme kept: ' + c.url);
        assert(kinds[c.kind], 'kind ' + c.kind);
        [c.num, c.chno, c.catchupDays, c.catchupCorrection, c.timeshift].forEach(function (v) { assert(isFiniteNum(v), 'number ' + v + ' in ' + JSON.stringify(c)); });
        assert.strictEqual(c.num, ix + 1);
        assert(!seen[c.num]); seen[c.num] = 1;
      });
      // The same text parsed twice is the same result (no hidden state between calls).
      assert.deepStrictEqual(M3U.parseFull(s), out);
      var items = CAT.fromM3u({ id: 's1' }, out.channels), cat = new CAT.Catalog(items);
      var valid = items.filter(function (it) { return it && it.id && cat.kinds[it.kind]; }).length;
      assert.strictEqual(cat.items.length + cat.duplicates, valid, 'every item is either kept or counted as a duplicate');
      cat.items.forEach(function (it) { assert.strictEqual(cat.get(it.id), it); assert.strictEqual(typeof it.group, 'string'); });
    }
  });
  noPollution();
});

test('L1 M3U: category names and ids that are Object.prototype members stay plain data', function () {
  var text = RESERVED.map(function (g, i) {
    return '#EXTINF:-1 tvg-id="' + g + '" group-title="' + g + '",' + g + ' ' + i + '\nhttp://h/live/u/p/' + i + '.ts';
  }).join('\n');
  var out = M3U.parseFull(text);
  assert.strictEqual(out.channels.length, RESERVED.length);
  var cat = new CAT.Catalog(CAT.fromM3u({ id: 's1' }, out.channels));
  assert.strictEqual(cat.items.length, RESERVED.length);
  RESERVED.forEach(function (g) {
    assert(cat.groups.live.some(function (x) { return x.name === g; }), 'group ' + g);
    assert.strictEqual(cat.byGroup['live|' + g].length, 1);
  });
  // A lookup of an id that is not in the catalog never answers with a member of Object.prototype.
  RESERVED.forEach(function (id) { assert.strictEqual(cat.get(id), null, 'get(' + id + ')'); });
  noPollution();
});

test('L1 M3U: adversarial text is parsed in bounded time', function () {
  var big = 300000, n;
  var inputs = {
    quotes: '#EXTINF:-1 ' + new Array(big).join('"') + ',x\nhttp://a/b',
    extinfNoUrl: new Array(big / 20).join('#EXTINF:-1 tvg-id="a",x\n'),
    openAttrs: '#EXTINF:-1 ' + new Array(big / 8).join('tvg-id="') + '\nhttp://a/b',
    commas: '#EXTINF:-1 ' + new Array(big).join(',') + '\nhttp://a/b',
    spaces: '#EXTINF:-1 tvg-id="' + new Array(big).join(' ') + '\nhttp://a/b',
    catchupHints: new Array(big / 40).join('#EXTINF:-1 catchup-days="1" catchup="x",y\nhttp://a/b\n'),
    crOnly: new Array(big / 10).join('#EXTINF\r'),
    longTitle: '#EXTINF:-1,' + new Array(100000).join('HD ') + '\nhttp://a/b'
  };
  within(5000, 'adversarial playlists', function () {
    for (var k in inputs) if (Object.prototype.hasOwnProperty.call(inputs, k)) {
      var t0 = Date.now(), o = M3U.parseFull(inputs[k]);
      assert(Date.now() - t0 < 1000, k + ' took ' + (Date.now() - t0) + ' ms');
      var cat = new CAT.Catalog(CAT.fromM3u({ id: 's' }, o.channels));
      assert(cat.items.length <= o.channels.length);
    }
  });
  // A big honest playlist stays linear too (20k entries, series grouping included).
  var s = '';
  for (n = 0; n < 20000; n++) s += '#EXTINF:-1 tvg-id="a' + (n % 50) + '" group-title="g' + (n % 7) + '",Show S01E' + (n % 30) + '\nhttp://h/series/u/p/' + n + '.mp4\n';
  within(3000, '20k entries', function () { var o = M3U.parseFull(s); return new CAT.Catalog(CAT.fromM3u({ id: 's' }, o.channels)); });
});

/* ---------------- XMLTV ---------------- */

var XML_TOKENS = ['<tv>', '</tv>', '<channel id="a">', "<channel id='b'>", '<channel id="__proto__">', '</channel>', '<display-name>', '</display-name>', '<icon src="http://x/y.png"/>',
  '<icon src="javascript:1"/>', '<programme start="20300101000000 +0100" stop="20300101010000" channel="a">', '<programme start="2030" channel="b">',
  '<programme start="20300101000000" stop="20291231000000" channel="a">', '<programme start="20300101000000" channel="constructor">', '</programme>', '<title>', '</title>', '<desc>',
  '</desc>', '<category>', '</category>', '&amp;', '&#0;', '&#x110000;', '&#xD800;', '&#99999999999;', '<![CDATA[', ']]>', '&', '<', '>', '"', '__proto__', 'constructor', '\u0000'];
var WIDE = { from: 1, to: 4e12 }; // the window of the test guide: every 2030 programme falls inside

function checkGuideData(out) {
  assert.strictEqual(Object.getPrototypeOf(out.channels), Object.prototype);
  assert.strictEqual(Object.getPrototypeOf(out.programmes), Object.prototype);
  var count = 0;
  Object.keys(out.channels).forEach(function (id) {
    var c = out.channels[id];
    assert(typeof c.name === 'string' && typeof c.icon === 'string');
    assert(c.icon === '' || /^(https?:\/\/|data:image\/)/i.test(c.icon), 'icon ' + c.icon);
  });
  Object.keys(out.programmes).forEach(function (id) {
    var list = out.programmes[id];
    assert(Array.isArray(list) && list.length > 0);
    list.forEach(function (p, i) {
      assert(isFiniteNum(p.start) && isFiniteNum(p.stop), 'finite times');
      assert(p.stop >= p.start, 'no negative length: ' + p.start + ' -> ' + p.stop);
      assert(typeof p.title === 'string' && typeof p.desc === 'string' && typeof p.category === 'string');
      if (i) assert(list[i - 1].start <= p.start, 'sorted');
      count++;
    });
  });
  assert.strictEqual(out.count, count);
}

test('L1 XMLTV: random markup never throws and the guide it makes is well formed', function () {
  var r = rng(0x584d), items = [{ id: 'c1', epgId: 'a', title: 'Alpha HD', tvgName: 'Alpha' }, { id: 'c2', epgId: 'constructor', title: 'Zed' },
    { id: 'c3', epgId: '__proto__', title: 'toString', tvgName: 'valueOf' }, { id: 'c4', epgId: '', title: '' }];
  within(5000, 'xmltv fuzz', function () {
    for (var n = 0; n < 600; n++) {
      var s = '', i;
      for (i = r.ri(40); i > 0; i--) s += r.pick(XML_TOKENS) + (r.chance(4) ? r.pick(['x', 'Alpha', 'a', '2030']) : '');
      var out = XMLTV.parse(s, WIDE);
      checkGuideData(out);
      var g = new XMLTV.Guide(out);
      items.forEach(function (it) {
        var nn = g.nowNext(it, 1893456000000);
        assert(nn && 'now' in nn && 'next' in nn);
        assert(Array.isArray(g.list(it)) && Array.isArray(g.between(it, 0, 4e12)));
      });
      assert(Array.isArray(g.search('a', 0, 4e12)) && isFiniteNum(g.endsAt()));
    }
  });
  noPollution();
});

test('L1-1 XMLTV: an opening tag with no closing tag does not make the parse quadratic', function () {
  // Minimized: '<programme ' repeated. Before the fix every start rescanned the rest of the text:
  // 200 KB took about 3.5 s, 400 KB 13 s, 800 KB a minute. Same for '<channel '.
  var good = '<channel id="ok"><display-name>Ok</display-name></channel><programme start="20300101000000" stop="20300101010000" channel="ok"><title>T</title></programme>';
  var junk = {
    programmeNoGt: new Array(30000).join('<programme '),
    channelNoGt: new Array(30000).join('<channel '),
    programmeNoClose: new Array(7000).join('<programme start="20300101000000" channel="a">'),
    channelNoClose: new Array(20000).join('<channel id="a">')
  };
  Object.keys(junk).forEach(function (k) {
    var text = good + junk[k]; // a truncated or damaged tail after valid entries: the valid entries are still read
    var out = within(1500, k, function () { return XMLTV.parse(text, WIDE); });
    assert.strictEqual(out.count, 1, k + ': the valid programme before the junk');
    assert.strictEqual(out.channels.ok.name, 'Ok');
    checkGuideData(out);
  });
});

test('L1-2 XMLTV: a channel id that is an Object.prototype member no longer aborts the guide', function () {
  // Minimized: channel="constructor" made list.push fail on Object.prototype's own member, so the whole guide load threw;
  // id="__proto__" replaced the prototype of the channel map.
  RESERVED.forEach(function (id) {
    var text = '<channel id="' + id + '"><display-name>X</display-name></channel><channel id="good"><display-name>Good</display-name></channel>' +
      '<programme start="20300101000000" stop="20300101010000" channel="' + id + '"><title>t</title></programme>' +
      '<programme start="20300101000000" stop="20300101010000" channel="good"><title>g</title></programme>';
    var out = XMLTV.parse(text, WIDE);
    checkGuideData(out);
    assert.deepStrictEqual(Object.keys(out.programmes).sort(cmp), id in Object.prototype ? ['good'] : [id, 'good'].sort(cmp), id);
    assert.strictEqual(out.channels.good.name, 'Good');
    assert.strictEqual(out.channels.name, undefined, id + ': nothing inherited by the channel map');
    // The playlist side: a channel whose tvg-id is such a word never resolves to a function.
    var g = new XMLTV.Guide(out);
    if (!(id in Object.prototype)) return; // 'prototype' is an ordinary id: the guide really has it
    assert.strictEqual(g.resolve({ id: 'c', epgId: id, title: 'Nothing here' }), '', id);
    assert.deepStrictEqual(g.list({ id: 'c', epgId: id, title: 'Nothing here' }), []);
    assert.deepStrictEqual(g.nowNext({ id: 'c', epgId: id, title: 'Nothing here' }, 1893456000000), { now: null, next: null });
  });
  // Also when the saved guide (an older build) holds such a channel: lookups still answer with arrays.
  var saved = new XMLTV.Guide({ channels: { constructor: { name: 'Old', icon: '' } }, programmes: {} });
  assert.deepStrictEqual(saved.list({ id: 'c', epgId: 'constructor', title: 'Old' }), []);
  noPollution();
});

test('L1-3 XMLTV: a programme that stops before it starts is given the default length', function () {
  // Minimized: start 20300101000000, stop 20291231000000 gave a negative length that sorted into the schedule.
  var out = XMLTV.parse('<programme start="20300101000000" stop="20291231000000" channel="a"><title>T</title></programme>', WIDE);
  var p = out.programmes.a[0];
  assert.strictEqual(p.stop - p.start, 3600000);
  var same = XMLTV.parse('<programme start="20300101000000" stop="20300101000000" channel="a"><title>T</title></programme>', WIDE).programmes.a[0];
  assert.strictEqual(same.stop, same.start, 'a zero length stays as the provider wrote it');
});

/* ---------------- Xtream ---------------- */

var SRC = { id: 's1', server: 'http://h.example:8080', user: 'USERNAME1', pass: 'PASSWORD1' };

test('L1 Xtream: hostile JSON never throws in any normalizer and the output keeps its types', function () {
  var r = rng(0x5854);
  within(5000, 'xtream fuzz', function () {
    for (var n = 0; n < 2500; n++) {
      var j = hostileValue(r, 4), j2 = hostileValue(r, 3), cats = XT.catMap(j);
      assert.strictEqual(Object.getPrototypeOf(cats), Object.prototype);
      Object.keys(cats).forEach(function (k) { assert.strictEqual(typeof cats[k], 'string'); });
      var a = XT.normalizeAuth(j);
      assert.strictEqual(typeof a.ok, 'boolean');
      if (!a.ok) assert(/^(bad_response|auth_failed|account_[a-z0-9_]{0,24})$/.test(a.error), 'error code ' + a.error);
      if (a.info) {
        ['expDate', 'maxConnections', 'activeConnections', 'serverNow'].forEach(function (k) { assert(isFiniteNum(a.info[k]), k); });
        ['exp', 'max', 'active', 'status'].forEach(function (k) { assert.strictEqual(typeof a.info.has[k], 'boolean', 'has.' + k); });
        assert(Array.isArray(a.info.formats));
      }
      var rowItems = [XT.normalizeLive(SRC, j, cats, 3), XT.normalizeVod(SRC, j, cats), XT.normalizeSeries(SRC, j, cats)];
      rowItems.forEach(function (it) {
        if (!it) return;
        ['id', 'pid', 'title', 'group', 'groupId', 'logo'].forEach(function (k) { if (k in it) assert.strictEqual(typeof it[k], 'string', k + ' of ' + JSON.stringify(it)); });
        ['added', 'num', 'year', 'rating', 'catchupDays'].forEach(function (k) { if (k in it) assert(isFiniteNum(it[k]), k + ' ' + it[k]); });
        if ('adult' in it) assert.strictEqual(typeof it.adult, 'boolean');
        assert(it.id.indexOf(SRC.id + ':') === 0 && it.group !== '', it.id);
        if (it.url) assert(U.redact(it.url).indexOf('PASSWORD1') < 0 && U.redact(it.url).indexOf('USERNAME1') < 0, 'redact keeps credentials out');
      });
      var vi = XT.normalizeVodInfo(j);
      ['year', 'duration', 'rating'].forEach(function (k) { assert(isFiniteNum(vi[k]), 'vodinfo ' + k); });
      var si = XT.normalizeSeriesInfo(SRC, hostileScalar(r), j2), seen = {};
      assert(Array.isArray(si.seasons));
      si.seasons.forEach(function (s) {
        assert(isFiniteNum(s.season) && Array.isArray(s.episodes));
        s.episodes.forEach(function (e) {
          assert(isFiniteNum(e.season) && isFiniteNum(e.episode) && isFiniteNum(e.duration) && isFiniteNum(e.added), 'episode numbers');
          assert.strictEqual(typeof e.id, 'string'); assert.strictEqual(typeof e.title, 'string');
          seen[e.id] = 1;
        });
      });
      XT.normalizeShortEpg(j).forEach(function (p) { assert(isFiniteNum(p.start) && isFiniteNum(p.stop) && p.start > 0 && p.stop > 0); });
    }
  });
  noPollution();
});

test('L1-4 Xtream: provider JSON with own keys named hasOwnProperty / toString / __proto__ does not abort the list', function () {
  // Minimized: JSON.parse('{"hasOwnProperty":1}') used as a list made arr() throw (v.hasOwnProperty is not a function).
  var shadow = JSON.parse('{"hasOwnProperty":{"category_id":"1","category_name":"Own"},"toString":{"category_id":"2","category_name":"Two"}}');
  assert.deepStrictEqual(XT.catMap(shadow), { 1: 'Own', 2: 'Two' });
  assert.deepStrictEqual(XT.normalizeShortEpg({ epg_listings: JSON.parse('{"hasOwnProperty":{"start_timestamp":"100","stop_timestamp":"200","title":"VA=="}}') }).length, 1);
  var info = XT.normalizeSeriesInfo(SRC, 7, JSON.parse('{"episodes":{"hasOwnProperty":[{"id":5,"episode_num":1}],"1":[{"id":6}]},"seasons":{"hasOwnProperty":{"season_number":1}}}'));
  assert.strictEqual(info.seasons.length, 2);
  assert.strictEqual(XT.normalizeAuth(JSON.parse('{"user_info":{"auth":1,"allowed_output_formats":{"hasOwnProperty":"ts"}}}')).ok, true);
  // A value that cannot be turned into text (an own toString that is not a function) reads as missing, never throws.
  var hostile = JSON.parse('{"stream_id":{"toString":null},"name":{"toString":1},"category_id":{"valueOf":2},"is_adult":{"valueOf":3},"tv_archive":{"toString":4}}');
  assert.strictEqual(XT.normalizeLive(SRC, hostile, {}, 0), null, 'an id is a scalar');
  var okId = XT.normalizeLive(SRC, { stream_id: 9, name: hostile.name, category_id: hostile.category_id, is_adult: hostile.is_adult, tv_archive: hostile.tv_archive, stream_icon: hostile.name }, {}, 0);
  assert.strictEqual(okId.title, '#9'); assert.strictEqual(okId.group, 'Uncategorized'); assert.strictEqual(okId.adult, false); assert.strictEqual(okId.logo, '');
  assert.deepStrictEqual(XT.normalizeShortEpg({ epg_listings: [null, 5, 'x', [], { start_timestamp: 1, stop_timestamp: 2 }] }).length, 1, 'rows that are not objects are skipped');
  noPollution();
});

test('L1-5 Xtream: a category id that is an Object.prototype member is "Uncategorized", never a function', function () {
  // Minimized: category_id "constructor" / "__proto__" made group the Object function / Object.prototype.
  var cats = XT.catMap([{ category_id: '1', category_name: 'News' }, { category_id: '__proto__', category_name: 'P' }, { category_id: 'toString', category_name: 'S' }]);
  RESERVED.forEach(function (id) {
    [XT.normalizeLive(SRC, { stream_id: 1, category_id: id, name: 'x' }, cats, 0), XT.normalizeVod(SRC, { stream_id: 1, category_id: id, name: 'x' }, cats),
      XT.normalizeSeries(SRC, { series_id: 1, category_id: id, name: 'x' }, cats)].forEach(function (it) {
      assert.strictEqual(typeof it.group, 'string', id);
      if (id !== 'toString') assert.strictEqual(it.group, 'Uncategorized', id);
    });
  });
  assert.strictEqual(XT.normalizeLive(SRC, { stream_id: 1, category_id: '1', name: 'x' }, cats, 0).group, 'News', 'normal categories are unchanged');
  assert.strictEqual(XT.normalizeLive(SRC, { stream_id: 1, category_id: 'toString', name: 'x' }, cats, 0).group, 'S', 'a real category with that name still works');
  // Season names too: an episodes key of "constructor" is not a season called "Object".
  var info = XT.normalizeSeriesInfo(SRC, 1, JSON.parse('{"episodes":{"constructor":[{"id":1}]},"seasons":[]}'));
  assert.strictEqual(info.seasons[0].name, '');
  noPollution();
});

test('L1-6 Xtream: the account status becomes a short error code, never a stored provider text', function () {
  var long = new Array(5000).join('x') + ' http://USER:PASS@h/x';
  var e = XT.normalizeAuth({ user_info: { auth: 1, status: long } }).error;
  assert(/^account_[a-z0-9_]{1,24}$/.test(e), e);
  assert.strictEqual(XT.normalizeAuth({ user_info: { auth: 1, status: 'Expired' } }).error, 'account_expired');
  assert.strictEqual(XT.normalizeAuth({ user_info: { auth: 1, status: 'Banned' } }).error, 'account_banned');
  assert.strictEqual(XT.normalizeAuth({ user_info: { auth: 1, status: '---' } }).error, 'account_other');
  assert.strictEqual(XT.normalizeAuth({ user_info: { auth: 1, status: 'Not Active' } }).error, 'account_not_active');
});

// A deterministic fake provider: every endpoint answers from a scripted behaviour.
function fakeProvider(r) {
  var log = [], behaviours = {};
  ['get_live_categories', 'get_live_streams', 'get_vod_categories', 'get_vod_streams', 'get_series_categories', 'get_series'].forEach(function (a) {
    behaviours[a] = r.pick(['ok', 'ok', 'hostile', 'error', 'scalar', 'nul', 'dups', 'empty']);
  });
  function rows(kind, dups) {
    var list = [], n = 1 + r.ri(6);
    for (var i = 0; i < n; i++) {
      var o = { name: 'T' + i, category_id: String(r.ri(3)) };
      o[kind === 'series' ? 'series_id' : 'stream_id'] = dups ? 7 : 100 + i;
      list.push(o);
    }
    return list;
  }
  return {
    log: log, behaviours: behaviours,
    getJson: function (url, cb) {
      var m = /action=([a-z_]+)/.exec(url), action = m ? m[1] : '';
      log.push(action);
      if (!action) return cb(null, { user_info: { auth: 1, status: 'Active', exp_date: '4102444800', max_connections: '2' }, server_info: { timestamp_now: '1700000000' } });
      var b = behaviours[action], kind = action.indexOf('live') > 0 ? 'live' : action.indexOf('vod') > 0 ? 'vod' : 'series';
      if (b === 'error') return cb(new Error('network http://USERNAME1:PASSWORD1@h'));
      if (b === 'scalar') return cb(null, r.pick([5, 'x', true]));
      if (b === 'nul') return cb(null, null);
      if (b === 'empty') return cb(null, []);
      if (/categories/.test(action)) return cb(null, [{ category_id: '0', category_name: 'Zero' }, { category_id: 1, category_name: 'One' }, null, { category_id: '__proto__', category_name: 'P' }]);
      if (b === 'hostile') return cb(null, [hostileValue(r, 2), null, rows(kind)[0], hostileValue(r, 2)]);
      cb(null, rows(kind, b === 'dups'));
    }
  };
}

test('L1 Xtream: loadCatalog against a faulty provider answers once and keeps its bookkeeping consistent', function () {
  var r = rng(0x4c43);
  within(4000, 'loadCatalog fuzz', function () {
    for (var n = 0; n < 300; n++) {
      var p = fakeProvider(r), calls = 0, result = null, error = null, partials = 0;
      XT.loadCatalog(SRC, p.getJson, function (err, res) { calls++; error = err; result = res; }, null, function (items, kind) {
        partials++; assert(Array.isArray(items) && (kind === 'live' || kind === 'movie'));
      });
      assert.strictEqual(calls, 1, 'done is called exactly once');
      assert.strictEqual(error, null);
      assert(partials <= 2);
      assert.strictEqual(p.log.length, 1 + 6, 'one auth call and two requests per kind, nothing else');
      ['unsupported', 'failed', 'degraded'].forEach(function (k) { result[k].forEach(function (kind) { assert(kind === 'live' || kind === 'movie' || kind === 'series'); }); });
      result.failed.forEach(function (k) { assert(result.unsupported.indexOf(k) >= 0, 'failed is a subset of unsupported'); });
      var cat = new CAT.Catalog(result.items);
      assert.strictEqual(cat.items.length + cat.duplicates, result.items.length, 'duplicate provider ids are counted, never lost silently');
      cat.items.forEach(function (it) { assert.strictEqual(cat.get(it.id), it); assert.strictEqual(typeof it.group, 'string'); });
    }
  });
  // Errors and bad logins stop the load at the first call and never reach the lists.
  var seen = 0;
  XT.loadCatalog(SRC, function (url, cb) { seen++; cb(new Error('down')); }, function (err) { assert(err); assert.strictEqual(seen, 1); });
  [null, 'x', 5, [], { user_info: { auth: 0 } }, { user_info: { auth: 1, status: 'Disabled' } }].forEach(function (body) {
    var got = null;
    XT.loadCatalog(SRC, function (url, cb) { cb(null, body); }, function (err) { got = err; });
    assert(got && typeof got.code === 'string' && !/USER|PASS/.test(got.message));
  });
  noPollution();
});

test('L1 credentials: redaction removes the login from every address the app builds', function () {
  var r = rng(0x5245), AL = 'abcdefghijklmnopqrstuvwxyz0123456789._-~!*()$,;=+%@:/ ?&#\'"<>';
  function tok(n) { var s = ''; for (var i = 0; i < n; i++) s += AL.charAt(r.ri(AL.length)); return s; }
  within(3000, 'redaction fuzz', function () {
    for (var n = 0; n < 1500; n++) {
      var user = 'USR' + tok(4 + r.ri(8)), pass = 'PWD' + tok(4 + r.ri(8)), enc = [encodeURIComponent(user), encodeURIComponent(pass)];
      var src = { id: 's', server: r.pick(['http://h.example', 'https://h.example:8080/base', 'http://' + enc[0] + ':' + enc[1] + '@h']), user: user, pass: pass };
      var urls = [XT.apiUrl(src, 'get_live_streams'), XT.streamUrl(src, 'live', '12'), XT.streamUrl(src, 'movie', '12', 'mkv'),
        XT.streamUrl(src, 'episode', '12'), XT.timeshiftUrl(src, 12, new Date(0), 60), M3U.xtreamUrl(src.server, user, pass)];
      urls.forEach(function (u, ix) {
        var text = 'failed to load ' + u + ' (status 403)', red = U.redact(text), hs = H.sanitize(text, 500);
        [user, pass].concat(enc).forEach(function (c) {
          assert(red.indexOf(c) < 0, 'redact leaked ' + c + ' from form ' + ix + ': ' + red);
          assert(hs.indexOf(c) < 0, 'Health.sanitize leaked ' + c + ' from form ' + ix);
        });
      });
    }
  });
});

test('L1-7 Health export: sanitizing a copy keeps a "__proto__" key from replacing the copy\'s prototype', function () {
  var o = H.sanitizeDeep(JSON.parse('{"__proto__":{"a":"b"},"x":"http://USER:PASS@h/live/USER/PASS/1.ts"}'));
  assert.strictEqual(Object.getPrototypeOf(o), Object.prototype);
  assert.strictEqual(o.a, undefined);
  assert(JSON.stringify(o).indexOf('PASS') < 0 && JSON.stringify(o).indexOf('USER') < 0);
  var r = rng(0x4845), forms = ['http://USR1:PWD1@h.example/x', 'http://h.example/live/USR1/PWD1/12.ts', 'http://h.example/get.php?username=USR1&password=PWD1', 'oops USR1:PWD1@h.example',
    'rtmp://10.0.0.5:1935/app/USR1?pass=PWD1#f', 'https://h.example/series/USR1/PWD1/9.mkv?token=PWD1'];
  for (var n = 0; n < 400; n++) {
    var f = r.pick(forms), q = {};
    var v = r.pick([f, [f], { a: f }, { a: { b: [f] } }, own(q, f, 1), new Array(r.ri(90)).join('x') + f]);
    var out = JSON.stringify(H.sanitizeDeep(v));
    assert(out.indexOf('USR1') < 0 && out.indexOf('PWD1') < 0, out);
  }
  noPollution();
});

/* ---------------- titles and identity ---------------- */

var TITLE_PIECES = ['[AR]', '|EN|', '4K', 'HD', '(2019)', '2020', ' - ', 'MULTI-SUBS', 'مدبلج', 'ال', 'S01E02', '\u0000', '<', '\ud83d\ude00', '\ud800', ' ', '__proto__', 'constructor',
  'x265', '|', '[', ']', '(', ')', '.', 'AR:', 'Movie', 'بيت', 'Zz', '\u202e', '1999', '3000'];
function junkTitle(r) { var s = ''; for (var i = r.ri(9); i > 0; i--) s += r.pick(TITLE_PIECES) + (r.chance(2) ? '' : r.pick(['a', ' ', 'Foo', 'ab'])); return s; }

test('L1 titles: parsing and title keys of random titles keep their invariants', function () {
  var r = rng(0x5449), maxYear = new Date().getFullYear() + 1;
  within(5000, 'titles fuzz', function () {
    for (var n = 0; n < 6000; n++) {
      var t = junkTitle(r), p = T.parse(t);
      assert(typeof p.base === 'string' && typeof p.clean === 'string');
      assert(p.year === 0 || (p.year >= 1900 && p.year <= maxYear), 'year ' + p.year);
      assert(p.quality >= 0 && p.quality <= 4 && Math.floor(p.quality) === p.quality);
      assert(Array.isArray(p.langs) && p.langs.every(function (x) { return typeof x === 'string'; }) && new Set(p.langs).size === p.langs.length);
      assert.deepStrictEqual(T.parse(t), p, 'parse is deterministic');
      var norm = U.normalize(t);
      assert.strictEqual(typeof norm, 'string');
      assert.strictEqual(typeof T.searchKey(norm), 'string'); assert.strictEqual(typeof T.skeleton(norm), 'string');
      ['movie', 'series'].forEach(function (kind) {
        var item = { kind: kind, title: t, year: r.chance(2) ? 1990 + r.ri(30) : undefined, tmdb: r.pick(['', '123', 'x', undefined]) };
        var a = CAT.titleKey(item), b = CAT.titleKey({ kind: kind, title: t, year: item.year, tmdb: item.tmdb });
        assert.deepStrictEqual(a, b, 'the title key depends on the item only');
        assert(typeof a.title === 'string' && typeof a.tmdb === 'string' && typeof a.lang === 'string' && isFiniteNum(a.q));
        assert(a.title === '' || a.title.length >= 7, 'a key is a base of 2+ letters, a space and the year');
        assert(a.tmdb === '' || /^\d+$/.test(a.tmdb) || a.tmdb === 'x', 'tmdb key ' + a.tmdb);
      });
      var w1 = norm.split(' ')[0] || '', w2 = (U.normalize(junkTitle(r)).split(' ')[0]) || '', max = r.ri(4), d = T.distance(w1, w2, max);
      assert(d >= 0 && d <= max + 1, 'distance bound');
      assert.strictEqual(T.distance(w1, w1, max), 0);
      assert.strictEqual(T.distance(w2, w1, max), d, 'distance is symmetric');
    }
  });
  ['live', 'episode', undefined, null].forEach(function (kind) { assert.deepStrictEqual(CAT.titleKey({ kind: kind, title: 'A (2019)' }), { title: '', tmdb: '', q: 0, lang: '' }); });
  assert.deepStrictEqual(CAT.titleKey(null), { title: '', tmdb: '', q: 0, lang: '' });
  noPollution();
});

test('L1-8 titles: a very long title is read in bounded time, and ordinary titles parse as before', function () {
  // Minimized: '- ' repeated 100,000 times took 45 s in parse(); '.' x 200,000 took 41 s; 'HD ' x 66,000 took 4 s (the trailing-year scan
  // restarted at every separator). Every live channel name also goes through parse() (channels.js), so one hostile name froze the catalog build.
  ['- ', '.', 'HD ', '4K ', '[AR]', '|AR| ', 'x265 ', '\u0645\u062f\u0628\u0644\u062c '].forEach(function (unit) {
    var title = new Array(Math.ceil(100000 / unit.length) + 1).join(unit);
    var p = within(300, 'parse ' + JSON.stringify(unit), function () { return T.parse(title); });
    assert.strictEqual(p.base, ''); assert.strictEqual(p.clean, title);
  });
  var items = [];
  for (var i = 0; i < 30; i++) items.push({ id: 's:m:' + i, sourceId: 's', kind: i % 2 ? 'movie' : 'live', title: new Array(40000).join('HD ') + i, group: 'g' });
  within(2000, 'catalog of 30 hostile titles', function () { return new CAT.Catalog(items); });
  assert.deepStrictEqual([T.parse('Movie (2019) 4K').base, T.parse('Movie (2019) 4K').year, T.parse('Movie (2019) 4K').quality], ['Movie', 2019, 4]);
  var edge = new Array(60).join('Movie ') + '(2019)'; // 366 characters: still parsed
  assert.strictEqual(T.parse(edge).year, 2019);
});

/* ---------------- transfer codes ---------------- */

var NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
function lib(store, id) { var l = new L.Library(store || S.makeStore(S.memoryLs()), id || 'a'); clearTimeout(l.timer); return l; }
function decodeSync(code, env) {
  var res = null, calls = 0;
  TR.decode(code, function (err, x) { calls++; res = { err: err, x: x }; }, NOW, env || {}); // {}: no CompressionStream, so no asynchronous branch
  assert.strictEqual(calls, 1, 'decode answers exactly once');
  return res;
}
function rawCode(json) { return 'ITV1P' + U.hash(json) + TR.b32(TR.utf8(json)); }
var ERR_CODES = { format: 1, version: 1, checksum: 1, size: 1, corrupt: 1, type: 1, gzip_unsupported: 1 };
function sampleLibrary(r) {
  var a = lib(), i, kinds = ['l', 'm', 'e'];
  function id(k) { return 's' + r.ri(3) + 'abc:' + (k || r.pick(kinds)) + ':' + r.ri(5000); }
  for (i = r.ri(40); i > 0; i--) a.data.favorites[id()] = NOW - r.ri(1e8);
  for (i = r.ri(40); i > 0; i--) a.data.watchlist[id('m')] = NOW - r.ri(1e8);
  for (i = r.ri(40); i > 0; i--) a.data.watched[id('m')] = NOW - r.ri(1e8);
  for (i = r.ri(20); i > 0; i--) a.data.progress[id('m')] = { pos: 100 + r.ri(100), dur: 300 + r.ri(5000), ts: NOW - r.ri(1e8), kind: 'movie', seriesId: '', title: 'T' + i, logo: '', season: 0, episode: 0 };
  for (i = r.ri(5); i > 0; i--) a.data.collections.push({ id: 'c' + i, name: 'List ' + i, ids: [id('m'), id('m')], ts: NOW - r.ri(1e8) });
  for (i = r.ri(30); i > 0; i--) a.data.chnum[id('l')] = 1 + r.ri(900);
  for (i = r.ri(30); i > 0; i--) a.data.history.push({ id: id('m'), kind: 'movie', ts: NOW - r.ri(1e8), group: 'G', seriesId: '', season: 0, episode: 0 });
  if (r.chance(2)) a.data.prefs.autoNext = false;
  return a;
}
var ALL_PARTS = { fav: true, list: true, coll: true, groups: true, prog: true, chnum: true, prefs: true, hist: true };

test('L1 transfer: a built code decodes back to what was built', function () {
  var r = rng(0x5452);
  for (var n = 0; n < 60; n++) {
    var a = sampleLibrary(r), payload = TR.build(a, ALL_PARTS, NOW), code = null;
    TR.encode(payload, {}, function (err, c) { assert.ifError(err); code = c; }, {});
    var res = decodeSync(code);
    assert.ifError(res.err);
    var s = TR.summary(res.x);
    assert.strictEqual(s.fav, Object.keys(a.data.favorites).length);
    assert.strictEqual(s.list, Object.keys(a.data.watchlist).length);
    assert.strictEqual(s.coll, a.data.collections.length);
    assert.strictEqual(res.x.hist.length, a.data.history.length);
  }
});

test('L1 transfer: damaged codes (truncated, corrupt, shuffled, oversized) are refused cleanly or decode to valid data', function () {
  var r = rng(0x5443), a = sampleLibrary(rng(11)), code = null;
  a.data.favorites['s1abc:m:1'] = NOW - 1000; // never an empty profile
  TR.encode(TR.build(a, ALL_PARTS, NOW), {}, function (err, c) { code = c; }, {});
  var B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', counts = {};
  within(4000, 'damaged codes', function () {
    for (var n = 0; n < 700; n++) {
      var t = code, p = r.ri(t.length);
      switch (r.ri(9)) {
        case 0: t = t.slice(0, p); break;
        case 1: t = t.slice(0, p) + r.pick(B32.split('')) + t.slice(p + 1); break;
        case 2: t = t.slice(0, p) + t.slice(p + 1 + r.ri(20)); break;
        case 3: t = t.slice(0, p) + r.pick(B32.split('')) + t.slice(p); break;
        case 4: t = r.pick(['', 'ITV1', 'ITV1P', 'ITV1P00000000', 'ITV1Z00000000AAAA', 'ITV2P', 'XYZ']) + (r.chance(2) ? t.slice(13) : ''); break;
        case 5: t = t.toLowerCase().replace(/(.{4})/g, '$1 \n'); break;
        case 6: t = t.slice(0, 13) + t.slice(13 + p % 50) + t.slice(13, 13 + p % 50); break;
        case 7: var junk = []; for (var k = r.ri(30); k > 0; k--) junk.push(String.fromCharCode(r.ri(65536))); t = junk.join(''); break;
        default: t = t + new Array(1 + r.ri(100)).join(r.pick(['0', ' ', 'Z', '\u0000']));
      }
      var res = decodeSync(t);
      if (res.err) { assert(ERR_CODES[res.err.code], 'error code ' + res.err.code); counts[res.err.code] = (counts[res.err.code] || 0) + 1; }
      else { assert.strictEqual(res.x.v, 1); assert(isFiniteNum(res.x.t)); } // (a lucky checksum match, or whitespace-only damage: the data is still validated)
    }
  });
  assert(Object.keys(counts).length >= 3, 'the mutations reach several different refusals: ' + JSON.stringify(counts));
  [undefined, null, 5, {}, [], true].forEach(function (v) { assert.strictEqual(decodeSync(v).err.code, 'format'); });
  noPollution();
});

test('L1 transfer: hand-made payloads that pass the checksum are validated; decoded data merges into a library without pollution', function () {
  var r = rng(0x5450), a = sampleLibrary(rng(5)), base = JSON.parse(JSON.stringify(TR.build(a, ALL_PARTS, NOW))), refused = 0, accepted = 0;
  function walk(o, path) { // every array / object slot of the payload, to pick a place to damage
    var out = [];
    if (o && typeof o === 'object') Object.keys(o).forEach(function (k) { var p = path.concat([k]); out.push(p); out = out.concat(walk(o[k], p)); });
    return out;
  }
  var slots = walk(base, []);
  function at(o, path) { for (var i = 0; i < path.length - 1; i++) o = o[path[i]]; return o; }
  function bad() {
    return r.pick([null, 5, -1, 1.5, 1e12, '', 'x', 'x'.repeat(500), '__proto__', 'constructor', '|__proto__', '|constructor', [], {}, [null], true, NaN, '0|a', '1|a:m:1', '|http://u:p@h/x',
      JSON.parse('{"__proto__":{"polluted":1}}'), JSON.parse('{"constructor":{"prototype":{"polluted":1}}}')]);
  }
  within(6000, 'payload fuzz', function () {
    for (var n = 0; n < 500; n++) {
      var o = JSON.parse(JSON.stringify(base));
      for (var m = 1 + r.ri(3); m > 0; m--) { var p = r.pick(slots), holder = at(o, p); if (holder && typeof holder === 'object') holder[p[p.length - 1]] = bad(); }
      if (r.chance(8)) own(o, '__proto__', { polluted: 1 });
      if (r.chance(8)) { o.s = {}; own(o.s, r.pick(RESERVED), r.pick([1, 'x', true, {}])); }
      var res = decodeSync(rawCode(JSON.stringify(o)));
      if (res.err) { refused++; assert(ERR_CODES[res.err.code], res.err.code); continue; }
      accepted++;
      var x = res.x, target = lib(S.makeStore(S.memoryLs()), 'b');
      TR.merge(target, x, { parts: ALL_PARTS });
      Object.keys(target.data.favorites).concat(Object.keys(target.data.watchlist), Object.keys(target.data.chnum)).forEach(function (id) { assert(TR.idOk(id), 'id ' + id); });
      Object.keys(target.data.favorites).forEach(function (id) { assert(isFiniteNum(target.data.favorites[id]) && target.data.favorites[id] >= 0); });
      Object.keys(target.data.progress).forEach(function (id) { var e = target.data.progress[id]; assert(isFiniteNum(e.pos) && isFiniteNum(e.dur) && e.pos <= e.dur && isFiniteNum(e.ts)); });
      assert.strictEqual(Object.getPrototypeOf(target.data.prefs), Object.prototype);
      assert.strictEqual(Object.getPrototypeOf(target.data.favorites), Object.prototype);
      RESERVED.forEach(function (k) { assert(!Object.prototype.hasOwnProperty.call(target.data.prefs, k), 'prefs key ' + k); });
    }
  });
  assert(refused > 100 && accepted > 5, 'both outcomes are exercised: ' + refused + ' refused, ' + accepted + ' accepted');
  noPollution();
});

test('L1 transfer: reserved names, wrong versions and oversized or truncated gzip codes', async function () {
  var t = Math.floor(NOW / 1000);
  function obj(o) { o.v = 1; o.t = t; return rawCode(JSON.stringify(o)); }
  RESERVED.forEach(function (k) {
    var s = {}; own(s, k, 1);
    assert.strictEqual(decodeSync(obj({ s: s })).err.code, 'type', 'settings key ' + k);
    assert.strictEqual(decodeSync(obj({ hd: ['live|' + k + '\u0001'] })).err.code, 'type', 'hidden ' + k);
    assert.strictEqual(decodeSync(obj({ f: ['|' + k, 1] })).err.code, 'type', 'id ' + k);
    assert.strictEqual(decodeSync(obj({ c: [[k, 1, ['|' + k]]] })).err.code, 'type', 'collection id ' + k);
  });
  assert.strictEqual(decodeSync(rawCode('{"v":1,"t":5,"__proto__":{"polluted":1}}')).err, null, 'an own __proto__ key alone is only data and is ignored');
  noPollution();
  ['{"v":0,"t":1}', '{"v":2,"t":1}', '{"v":"1","t":1}', '{"v":1.5,"t":1}', '{"t":1}'].forEach(function (j) {
    var c = decodeSync(rawCode(j)).err; assert(c && (c.code === 'version' || c.code === 'type'), j);
  });
  // Oversize: refused before any work.
  within(500, 'oversize', function () {
    assert.strictEqual(decodeSync('ITV1P00000000' + new Array(TR.LIMITS.code + 10).join('A')).err.code, 'size');
    assert.strictEqual(decodeSync(new Array(TR.LIMITS.code * 2 + 10).join(' ')).err.code, 'size');
    assert.strictEqual(decodeSync(rawCode('{"v":1,"t":1,"f":["|x","' + new Array(TR.LIMITS.json).join('1') + '"]}')).err.code, 'size');
    assert.strictEqual(decodeSync('ITV1Z00000000AAAAAAAA').err.code, 'gzip_unsupported');
  });
  // Real gzip: a bomb (5 MB of zeros in a few KB) is stopped at the size limit; a truncated and a corrupt stream are 'corrupt'.
  var env = global, canGz = TR.canGzip(env);
  if (!canGz) return;
  function z(bytes, sum) { return 'ITV1Z' + (sum || '00000000') + TR.b32(Array.prototype.slice.call(bytes)); }
  function decodeAsync(code) { return new Promise(function (res) { TR.decode(code, function (err, x) { res({ err: err, x: x }); }, NOW, env); }); }
  var t0 = Date.now();
  var bomb = await decodeAsync(z(zlib.gzipSync(Buffer.alloc(5000000))));
  assert.strictEqual(bomb.err.code, 'size'); assert(Date.now() - t0 < 4000, 'bomb stopped in ' + (Date.now() - t0) + ' ms');
  var good = zlib.gzipSync(Buffer.from(JSON.stringify({ v: 1, t: t, f: [] })));
  assert.strictEqual((await decodeAsync(z(good.slice(0, good.length - 6)))).err.code, 'corrupt');
  var flipped = Buffer.from(good); flipped[flipped.length - 9] ^= 0xff;
  assert(['corrupt', 'checksum'].indexOf((await decodeAsync(z(flipped))).err.code) >= 0);
  assert.strictEqual((await decodeAsync(z(Buffer.from('not gzip at all')))).err.code, 'corrupt');
  assert.strictEqual((await decodeAsync(z(good, U.hash(JSON.stringify({ v: 1, t: t, f: [] })).toUpperCase()))).err, null, 'a good gzip code still decodes');
});

/* ---------------- companion wire protocol (JS side) ---------------- */

var VEC = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'COMPANION-PROTOCOL-VECTORS.json'), 'utf8'));
var RES = VEC.resume, TOKEN = C.unhex(RES.inputs.token), RSID = RES.sid, PI = VEC.pairing.inputs;

function session(log) {
  var h = { sent: [], closed: null, ops: 0 }, t = 1700000000000;
  h.s = new C.Session({
    tvId: PI.tvId, tvName: PI.tvName, mode: 'resume', now: function () { return t; }, nT: RES.inputs.nT,
    phone: { id: PI.phoneId, name: PI.phoneName, token: TOKEN }, random: function (n) { return C.randomBytes(n); },
    codes: { current: function () { return { code: PI.code, left: 1 }; }, rotate: function () {} },
    data: { lockedFor: function () { return 0; }, fail: function () {}, success: function () {} },
    mul: function (a, b, cb) { cb(C.scalarMult(a, b)); },
    send: function (x) { h.sent.push(x); },
    close: function (code) { if (!h.closed) h.closed = code; },
    host: { op: function (type, p, reply) { h.ops++; if (log) log.push([type, p]); reply(null); }, state: function () { return { screen: 'home', field: 'none', playing: '', kids: false }; } },
    on: function () {}
  });
  return h;
}
function mutateWire(r, text) {
  var p = r.ri(text.length + 1);
  switch (r.ri(7)) {
    case 0: return text.slice(0, p);
    case 1: return text.slice(0, p) + String.fromCharCode(r.ri(128)) + text.slice(p + 1);
    case 2: return text + r.pick(['}', ']', '"', '\\', '\u0000', '\ud800']);
    case 3: return text.slice(0, p) + r.pick(['__proto__', 'constructor', '{"__proto__":{"x":1}}', '"t":"hello"', '\\ud800', '1e999', '-0', '\u202e']) + text.slice(p);
    case 4: return new Array(1 + r.ri(40)).join('[') + text;
    case 5: return text.replace(/"c":\d+/, '"c":' + r.pick(['-1', '1.5', '1e9', '1000000001', '"1"', 'null', 'true']));
    default: return r.pick(['', '{}', '[]', 'null', '{"t":"hello"}', new Array(20000).join('a')]);
  }
}

test('L1 companion: random and damaged frames never throw out of the session and never run an operation without a valid MAC', function () {
  var r = rng(0x434f), msgs = [RES.messages[0].text, RES.messages[1].text, RES.messages[3].text];
  within(8000, 'session fuzz', function () {
    for (var n = 0; n < 500; n++) {
      var h = session();
      h.s.start();
      for (var k = r.ri(6); k >= 0; k--) h.s.receive(mutateWire(r, r.pick(msgs)));
      h.s.tick();
      assert.strictEqual(h.ops, 0, 'no operation without an authenticated frame');
      if (h.closed !== null) assert(h.closed === 1000 || (h.closed >= 4000 && h.closed <= 4011), 'close code ' + h.closed);
    }
  });
  // Authenticated session, every frame carries a VALID MAC but a hostile payload: schemas decide, nothing throws, only valid operations run.
  var HK = ['k', 'id', 'on', 's', 'submit', 'q', 'x'].concat(RESERVED), TYPES = ['key', 'text', 'search', 'play', 'fav', 'mylist', 'get', 'hb', 'auth', 'zzz', 'state', 'hello', 'pc', 'res'];
  function payload(depth) {
    var k = r.ri(depth <= 0 ? 3 : 6), o, i;
    if (k === 0) return r.pick([null, true, 0, -1, 1.5, 1e30, '', 'a', 'UP', 'x'.repeat(2000), '\u202e', '\ud800', 'http://u:p@h/']);
    if (k === 1) return r.ri(1000);
    if (k === 2) return r.pick(HK);
    if (k === 3) { o = []; for (i = r.ri(3); i > 0; i--) o.push(payload(depth - 1)); return o; }
    o = {}; for (i = r.ri(4); i > 0; i--) own(o, r.pick(HK), payload(depth - 1)); return o;
  }
  within(8000, 'authenticated hostile payloads', function () {
    for (var n = 0; n < 300; n++) {
      var log = [], h = session(log);
      h.s.start(); h.s.receive(RES.messages[1].text); h.s.receive(RES.messages[3].text);
      assert.strictEqual(h.s.st, 'active');
      for (var c = 1; c <= 6; c++) {
        var type = r.pick(TYPES), body = payload(3), p = JSON.stringify(body);
        var frame = JSON.stringify({ t: type, c: c, p: p, m: C.mac(TOKEN, RSID, 'P', c, type, p) });
        h.s.receive(frame);
      }
      log.forEach(function (op) { assert.strictEqual(C.checkOp(op[0], op[1]), null, 'an operation ran with an invalid payload: ' + JSON.stringify(op)); });
      // A wrong MAC never runs anything.
      var h2 = session(); h2.s.start(); h2.s.receive(RES.messages[1].text); h2.s.receive(RES.messages[3].text);
      h2.s.receive(JSON.stringify({ t: 'key', c: 1, p: '{"k":"OK"}', m: new Array(65).join('0') }));
      assert.strictEqual(h2.ops, 0); assert.strictEqual(h2.closed, 4001);
    }
  });
  noPollution();
});

test('L1 companion: the strict JSON reader and envelope decoder refuse hostile text with a close code, nothing else', function () {
  var r = rng(0x4a53), ok = 0, refused = 0;
  function tryParse(s, depth, max) { try { return { v: C.parseJson(s, depth, max) }; } catch (e) { assert(e && typeof e.close === 'number', 'only protocol errors escape: ' + e); return { e: e }; } }
  within(4000, 'parseJson fuzz', function () {
    for (var n = 0; n < 3000; n++) {
      var s = JSON.stringify(r.pick([0, 'a', { a: 1 }, [1, [2, [3, [4]]]], { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } }, { x: [1, 'b', null] }, null]));
      if (r.chance(3)) s = mutateWire(r, s);
      var res = tryParse(s, 6, 15000);
      if (res.e) refused++; else ok++;
      try { C.decode(mutateWire(r, r.pick(RES.messages).text)); } catch (e) { assert(e && typeof e.close === 'number', 'decode escapes only with a close code: ' + e); }
    }
  });
  assert(ok > 100 && refused > 100, ok + ' parsed, ' + refused + ' refused');
  // Specific hostile shapes.
  var o = C.parseJson('{"__proto__":{"polluted":1},"constructor":2}', 6, 1000);
  assert.strictEqual(Object.getPrototypeOf(o), null); assert.strictEqual(o.polluted, undefined); assert.strictEqual(({}).polluted, undefined);
  assert.strictEqual(Object.keys(o).sort(cmp).join(), '__proto__,constructor');
  assert.strictEqual(tryParse('{"a":1,"a":2}', 6, 1000).e.close, 4000, 'duplicate key');
  assert.strictEqual(tryParse(new Array(8).join('[') + new Array(8).join(']'), 6, 1000).e.close, 4000, 'too deep');
  assert.strictEqual(tryParse('"\\ud800"', 6, 1000).e.close, 4000, 'lone surrogate');
  assert.strictEqual(tryParse('"' + new Array(2000).join('a') + '"', 6, 1000).e.close, 4000, 'too long');
  assert.strictEqual(tryParse(5, 6, 1000).e.close, 4000, 'not text');
  within(500, 'deep nesting', function () { assert(tryParse(new Array(100000).join('['), 6, 200000).e); });
  noPollution();
});

test('L1 companion: stored pairing data, addresses and outbound text stay valid under hostile input', function () {
  var r = rng(0x4344);
  var HEX32 = new Array(33).join('a'), HEX64 = new Array(65).join('b');
  function badPhone() { return r.pick([null, 5, 'x', [], { id: HEX32 }, { id: HEX32, token: HEX64, name: '' }, { id: HEX32, token: HEX64, name: 'ok', pairedAt: 'x', lastSeen: 1.5, addr: 5 },
    { id: 'zz', token: HEX64, name: 'ok' }, { id: HEX32, token: HEX64, name: '\u202e' }, { id: HEX32, token: HEX64, name: new Array(100).join('n') }]); }
  within(3000, 'cleanData fuzz', function () {
    for (var n = 0; n < 1500; n++) {
      var phones = []; for (var i = r.ri(14); i > 0; i--) phones.push(r.chance(3) ? badPhone() : { id: r.pick([HEX32, new Array(33).join('c'), new Array(33).join('d')]), token: HEX64, name: 'Phone ' + i, pairedAt: 5, lastSeen: 6, addr: '1.2.3.4:5' });
      var v = r.pick([null, 5, 'x', [], { phones: phones }, { phones: phones, on: 'yes', addr: 5, tvId: 'nope', fails: -1, lockUntil: 'x' }, { phones: 'x', fails: 1e9 }]);
      var d = C.cleanData(v);
      assert(Array.isArray(d.phones) && d.phones.length <= 8);
      assert(typeof d.on === 'boolean' && typeof d.addr === 'string' && isFiniteNum(d.fails) && isFiniteNum(d.lockUntil) && (d.tvId === '' || C.isHex(d.tvId, 32)));
      var ids = {};
      d.phones.forEach(function (p) { assert(C.isHex(p.id, 32) && C.isHex(p.token, 64) && !ids[p.id]); ids[p.id] = 1; assert(typeof p.name === 'string' && p.name.length >= 1 && p.name.length <= 40); });
    }
  });
  // A store that holds anything under the companion key still yields a usable Data object.
  [null, 5, 'x', '{bad', [], { phones: [null] }].forEach(function (v) {
    var store = S.makeStore(S.memoryLs()); store.set('companion', v);
    var d = new C.Data(store); assert.deepStrictEqual(d.phones ? d.phones() : [], []);
  });
  ['', null, undefined, 'x', '999.1.1.1', '8.8.8.8', '10.0.0.1:0', '10.0.0.1:99999', '010.0.0.1', '192.168.1.1:08', 'localhost:', '\u0000', '1.2.3', '10.0.0.0.1', '192.168.1.5:8765\n'].forEach(function (s) {
    var a = C.parseAddress(s); assert.strictEqual(typeof a.ok, 'boolean');
    if (a.ok) assert(/^[\d.a-z]+:\d{1,5}$/.test(a.text) && a.port >= 1 && a.port <= 65535, a.text);
  });
  // Outbound text: never an address, never over the limit, no repeated ids.
  var titles = ['http://USER:PASS@h/x', 'rtmp://h/live', 'Movie https://h', 'ftp:x', 'a'.repeat(500), 'ok\u0000\u202etext', '\ud800', 'normal title', '   '];
  titles.forEach(function (t) {
    var c = C.clip(t, 200);
    assert(c.length <= 200 && c.indexOf('://') < 0 && !/\b(?:https?|rtmp|rtsp|udp|ftp):/i.test(c) && C.cleanText(c), JSON.stringify(c));
  });
  for (var n = 0; n < 200; n++) {
    var items = []; for (var i = r.ri(50); i > 0; i--) items.push(r.chance(4) ? hostileScalar(r) : { id: r.pick(['a', 'b', 'c', 'x y', '__proto__', 'constructor', 'http://h', 's:m:' + r.ri(40)]), k: r.pick(['live', 'movie', 'series', 'episode', 'bad']), title: r.pick(titles), y: r.pick([2000, 1800, 'x', 2020]), img: r.pick(['', 'https://image.tmdb.org/t/p/w300/abc.jpg', 'http://x/y.jpg']) });
    var pl = C.resultsPayload(r.pick(['q', 'http://u:p@h', '', 'a'.repeat(300)]), items), seen = {};
    assert(pl.items.length <= C.LIMITS.RESULTS_MAX && JSON.stringify(pl).length <= C.LIMITS.MAX_PAYLOAD_CHARS);
    pl.items.forEach(function (it) { assert(C.idOk(it.id) && !seen[it.id] && it.title && it.title.indexOf('://') < 0); seen[it.id] = 1; if (it.img) assert(C.imgOk(it.img)); });
    assert(pl.q.indexOf('://') < 0 && pl.q.length <= C.LIMITS.QUERY_MAX);
  }
});

// The link (WebSocket client) with the fake socket / timers of test/companion-link.test.js: frames of any shape never throw out of onmessage.
test('L1 companion link: hostile frames close the connection with 4000 and never throw', function () {
  var src = fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'companion-link.js'), 'utf8'), ctx = { ITV: { companion: C }, Math: Math, Date: Date, Uint8Array: Uint8Array };
  vm.runInNewContext(src, ctx, { filename: 'companion-link.js' });
  var Link = ctx.ITV.companionLink.Link, r = rng(0x4c4b);
  var PHONE = { id: 'aa'.repeat(16), name: 'Test phone', token: 'bb'.repeat(32), pairedAt: 1, lastSeen: 1, addr: '192.168.1.5:8765' };
  var frames = [5, null, undefined, {}, [], new Uint8Array(4), true, '', '{}', '[]', 'null', '{"t":"x"}', new Array(C.LIMITS.MAX_MESSAGE_CHARS + 2).join('a'), '\u0000', '{"__proto__":{}}'];
  for (var n = 0; n < 40; n++) {
    var clock = { t: 1700000000000 }, timers = [], sockets = [];
    function WS(u, p) { this.readyState = 0; this.closedWith = null; sockets.push(this); }
    WS.prototype.send = function () {}; WS.prototype.close = function (code) { this.closedWith = code; this.readyState = 3; };
    var store = S.makeStore(S.memoryLs()); store.set('companion', { on: true, addr: '192.168.1.5:8765', tvId: 'cc'.repeat(16), phones: [PHONE], fails: 0, lockUntil: 0 });
    var link = new Link({ store: store, host: { op: function (t, p, reply) { reply(null); }, state: function () { return {}; } }, WS: WS, tvName: 'TV', now: function () { return clock.t; },
      timers: { setTimeout: function (fn) { timers.push(fn); return timers.length; }, clearTimeout: function () {} }, onChange: function () {} });
    link.start();
    var ws = sockets[sockets.length - 1]; assert(ws, 'a socket was opened');
    ws.onopen({});
    var f = r.pick(frames);
    assert.doesNotThrow(function () { ws.onmessage({ data: f }); });
    if (typeof f !== 'string' || f.length > C.LIMITS.MAX_MESSAGE_CHARS) assert.strictEqual(ws.closedWith, 4000, 'a binary or oversized frame closes with 4000');
    assert.doesNotThrow(function () { ws.onclose({ code: r.pick([1000, 1006, 4000, 4003, 4005, 4008, 9999, undefined]) }); });
    link.stop();
  }
});

/* ---------------- Library: corrupt data, quota, privacy ---------------- */

function seededStore(map) {
  var ls = S.memoryLs();
  Object.keys(map).forEach(function (k) { ls.setItem('itv.' + k, typeof map[k] === 'string' && map[k].indexOf('RAW:') === 0 ? map[k].slice(4) : JSON.stringify(map[k])); });
  return S.makeStore(ls);
}
var MOVIE = { id: 'sA:m:1', kind: 'movie', title: 'Film', group: 'Action' }, EP = { id: 'sA:e:1', kind: 'episode', seriesId: 'sA:s:1', season: 1, episode: 1, title: 'E1' };
function exerciseLibrary(l) {
  l.isFavorite('x'); l.favoriteIds(); l.inWatchlist('x'); l.watchlistIds(); l.isWatched('x'); l.isHidden('movie', 'g');
  l.progressOf('x'); l.resumePosition('x'); l.percent('x'); l.continueWatching(); l.posterPercent(MOVIE); l.posterPercent(EP);
  l.history(); l.recentLiveIds(); l.previousLiveId('x'); l.collections(); l.chGroups(); l.hasReminder('x', 1); l.dueReminders(NOW); l.pruneReminders(NOW);
  l.hasPin(); l.checkPin('1'); l.channelNumberCount(); l.reminderCount(); l.exportPrefs();
  l.saveProgress(MOVIE, 600, 6000); l.markWatched(EP, true); l.toggleFavorite('sA:l:9'); l.toggleWatchlist('sA:m:9'); l.toggleHidden('movie', 'g');
  l.addHistory(MOVIE); l.addHistory({ id: 'sA:l:1', kind: 'live', title: 'C', group: 'g' }); l.createCollection('A');
  l.flush();
}

test('L1 library: a container of the wrong type or a bad entry in saved data never breaks the library, and valid neighbours survive', function () {
  var r = rng(0x4c49);
  var KEYS = ['favorites', 'watchlist', 'progress', 'watched', 'history', 'recentLive', 'hidden', 'reminders', 'chnum', 'collections', 'versions', 'chstats', 'sstats', 'epgmap', 'recs',
    'tprefs', 'ident', 'chgroups', 'prefs'];
  var BAD = [null, 'str', 5, true, [], {}, [1, 2], { a: null }, { a: 5 }, { a: 'x' }, { a: {} }, [null], ['x', null], JSON.parse('{"__proto__":{"pinHash":"x","theme":"evil"}}'), { constructor: 1 }, 'RAW:{corrupt', 'RAW:'];
  within(6000, 'corrupt library fuzz', function () {
    for (var n = 0; n < 700; n++) {
      var map = {}, used = [];
      for (var k = 1 + r.ri(4); k > 0; k--) { var key = r.pick(KEYS); map['p.default.' + key] = r.pick(BAD); used.push(key); }
      if (r.chance(4)) map.pinHash = 'abc123';
      var l = new L.Library(seededStore(map), 'default'); clearTimeout(l.timer);
      assert.doesNotThrow(function () { exerciseLibrary(l); }, 'with corrupt ' + used.join());
      assert.strictEqual(Object.getPrototypeOf(l.data.prefs), Object.prototype);
      assert.notStrictEqual(l.data.prefs.theme, 'evil'); assert.notStrictEqual(l.data.prefs.pinHash, 'x');
      clearTimeout(l.timer);
    }
  });
  noPollution();
});

test('L1-9 library: one bad entry in a saved container no longer takes the favorites, progress and history with it', function () {
  // Minimized: favorites saved as `null`, history as `5`, a progress entry `true`: isFavorite / addHistory / saveProgress /
  // continueWatching threw for the whole session, and a valid saved position or favorite beside the bad value was unusable.
  var good = { pos: 600, dur: 6000, ts: NOW - 5000, kind: 'movie', seriesId: '', title: 'Film', logo: '', season: 0, episode: 0 };
  var store = seededStore({
    'p.default.favorites': { 'sA:m:1': NOW - 100, 'sA:m:2': null, 'sA:m:3': { a: 1 }, 'sA:m:4': 'x' },
    'p.default.watchlist': null, 'p.default.watched': 5,
    'p.default.progress': { 'sA:m:1': good, 'sA:m:2': true, 'sA:m:3': null, 'sA:m:4': { pos: 'x', dur: 5, ts: 1 }, 'sA:m:5': { pos: 1, dur: 2, ts: NaN } },
    'p.default.history': [{ id: 'sA:m:1', kind: 'movie', ts: NOW - 10, group: 'g', seriesId: '' }, null, 5, { id: 7 }, { id: 'sA:m:2', kind: 'movie', ts: NOW - 20, group: 'g', seriesId: '' }],
    'p.default.recentLive': ['sA:l:1', 5, null, 'sA:l:2'],
    'p.default.reminders': { 'c|1': { chId: 'c', start: 1, stop: 2, title: 't', chTitle: 'c' }, 'c|2': null },
    'p.default.hidden': { 'movie|Adult': 1, 'movie|X': null },
    'p.default.prefs': { autoNext: 'yes', refreshHours: 'x', theme: 5, hideAdult: false, futureSetting: 'kept' }
  });
  var l = new L.Library(store, 'default'); clearTimeout(l.timer);
  assert(l.isFavorite('sA:m:1') && l.isFavorite('sA:m:4'), 'valid favorites kept (a truthy primitive is a time as before)');
  assert(!l.isFavorite('sA:m:2') && !l.isFavorite('sA:m:3'));
  assert.deepStrictEqual(l.watchlistIds(), []); assert(!l.isWatched('x'));
  assert.strictEqual(l.resumePosition('sA:m:1'), 600, 'the valid saved position survives its bad neighbours');
  assert.deepStrictEqual(l.continueWatching().map(function (e) { return e.id; }), ['sA:m:1']);
  assert.deepStrictEqual(l.history().map(function (h) { return h.id; }), ['sA:m:1', 'sA:m:2']);
  assert.deepStrictEqual(l.recentLiveIds(), ['sA:l:1', 'sA:l:2']);
  assert.strictEqual(l.hasReminder('c', 1), true); assert.strictEqual(l.hasReminder('c', 2), false);
  assert(l.isHidden('movie', 'Adult') && !l.isHidden('movie', 'X'));
  assert.strictEqual(l.data.prefs.autoNext, true, 'a wrong-typed setting falls back to its default');
  assert.strictEqual(l.data.prefs.refreshHours, 24); assert.strictEqual(l.data.prefs.theme, L.DEFAULT_PREFS.theme);
  assert.strictEqual(l.data.prefs.hideAdult, false, 'a valid setting is kept');
  assert.strictEqual(l.data.prefs.futureSetting, 'kept', 'a setting from a newer build is carried');
  assert.doesNotThrow(function () { exerciseLibrary(l); });
  // The prototype of a saved object cannot reach a setting or the PIN.
  var evil = new L.Library(seededStore({ 'p.default.prefs': JSON.parse('{"__proto__":{"pinHash":"x","theme":"evil"}}'), 'p.default.favorites': JSON.parse('{"__proto__":{"sA:m:1":5}}') }), 'default');
  clearTimeout(evil.timer);
  assert.strictEqual(evil.data.prefs.pinHash, ''); assert.strictEqual(evil.hasPin(), false); assert(!evil.isFavorite('sA:m:1'));
  assert.strictEqual(U.extend({}, JSON.parse('{"__proto__":{"a":1},"b":2}')).a, undefined, 'U.extend does not set a prototype');
  noPollution();
});

test('L1 library: a store that refuses writes (quota) loses nothing in memory and writes the change once space returns', function () {
  var ls = S.memoryLs(), full = true, writes = 0;
  var quotaLs = { getItem: function (k) { return ls.getItem(k); }, removeItem: function (k) { ls.removeItem(k); }, key: function (i) { return ls.key(i); }, get length() { return ls.length; },
    setItem: function (k, v) { writes++; if (full) throw new Error('QuotaExceededError'); ls.setItem(k, v); } };
  var store = S.makeStore(quotaLs), l = new L.Library(store, 'default'); clearTimeout(l.timer);
  assert.doesNotThrow(function () { l.toggleFavorite('sA:m:1'); l.toggleWatchlist('sA:m:2'); l.saveProgress(MOVIE, 600, 6000, true); l.markWatched(EP, true); l.addHistory(MOVIE); l.flush(); });
  assert(writes > 0 && ls.getItem('itv.p.default.favorites') === null, 'nothing reached the store');
  assert(l.isFavorite('sA:m:1') && l.inWatchlist('sA:m:2') && l.resumePosition(MOVIE.id) === 600 && l.isWatched(EP.id) && l.history().length === 1, 'the session still has everything');
  full = false;
  l.flush();
  clearTimeout(l.timer);
  var back = new L.Library(S.makeStore(ls), 'default'); clearTimeout(back.timer);
  assert(back.isFavorite('sA:m:1') && back.inWatchlist('sA:m:2') && back.resumePosition(MOVIE.id) === 600 && back.isWatched(EP.id) && back.history().length === 1,
    'a refused write is retried on the next flush instead of being forgotten');
  // The PIN and privacy settings are not touched by any of this.
  l.setPin('1234'); assert(l.checkPin('1234') && !l.checkPin('0000'));
  assert.strictEqual(new L.Library(S.makeStore(ls), 'default').hasPin(), true);
  // A store whose reads fail behaves like an empty one; a PIN stays checkable through a profile whose data is corrupt.
  var broken = S.makeStore({ getItem: function () { throw new Error('SecurityError'); }, setItem: function () { throw new Error('x'); }, removeItem: function () {}, key: function () { return null; }, length: 0 });
  var lb = new L.Library(broken, 'default'); clearTimeout(lb.timer);
  assert.doesNotThrow(function () { exerciseLibrary(lb); });
  var withPin = seededStore({ pinHash: U.hash('itv-pin|4321'), 'p.default.favorites': 'RAW:{corrupt', 'p.default.prefs': 5, 'p.default.progress': [1, 2] });
  var lp = new L.Library(withPin, 'default'); clearTimeout(lp.timer);
  assert(lp.hasPin() && lp.checkPin('4321') && !lp.checkPin('1111'), 'the parental PIN does not depend on the profile data being valid');
  assert.strictEqual(lp.privateSession, false);
  noPollution();
});

test('L1 catalog: an unknown id (including Object.prototype member names) is never answered with a member', function () {
  var cat = new CAT.Catalog([{ id: 's:l:1', sourceId: 's', kind: 'live', title: 'A', group: 'g' }]);
  RESERVED.concat(['', 'nope', 's:l:2']).forEach(function (id) { assert.strictEqual(cat.get(id), null, 'get(' + JSON.stringify(id) + ')'); });
  assert.strictEqual(cat.get('s:l:1').title, 'A');
  noPollution();
});

test('L1 end: nothing leaked into Object.prototype across the whole file', function () { noPollution(); });
