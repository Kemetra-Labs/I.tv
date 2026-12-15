// Round 7: live channel intelligence (js/core/channels.js), guide matching (js/core/xmltv.js), channel groups
// and Live TV view settings (js/core/library.js).
var assert = require('assert');
var test = require('node:test');
var CH = require('../js/core/channels.js');
var X = require('../js/core/xmltv.js');
var CAT = require('../js/core/catalog.js');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');

var n = 0;
function c(title, o) { var x = { id: 's:l:' + (++n), kind: 'live', title: title, group: (o && o.group) || 'G', url: 'http://h.example/' + n }; for (var k in o) x[k] = o[k]; return x; }

test('station key strips quality and country tags; quality and country come from tags and categories', function () {
  assert.strictEqual(CH.stationKey(c('BBC One HD')), 'bbc one');
  assert.strictEqual(CH.stationKey(c('UK: BBC One FHD')), 'bbc one');
  assert.strictEqual(CH.stationKey(c('bbc one hd')), 'bbc one');  // lower-case tag at the end of a channel name
  assert.strictEqual(CH.stationKey(c('HD')), '');                 // nothing left: no evidence
  assert.strictEqual(CH.quality(c('Sky 4K')), 4);
  assert.strictEqual(CH.quality(c('Sky FHD')), 3);
  assert.strictEqual(CH.quality(c('Sky')), 0);
  assert.strictEqual(CH.country(c('AR: MBC 1')), 'AR');
  assert.strictEqual(CH.country(c('MBC 1', { group: 'AR | General' })), 'AR');
  assert.strictEqual(CH.country(c('MBC 1', { group: 'Arabic Channels' })), 'AR');
  assert.strictEqual(CH.country(c('MBC 1', { group: 'قنوات عربية' })), 'AR');
  assert.strictEqual(CH.country(c('TF1', { group: 'France' })), 'FR');
  assert.strictEqual(CH.country(c('Movies 24', { group: 'Movies' })), '');
  assert.strictEqual(CH.country(c('Subbed Channel MULTI')), ''); // MULTI / DUB / SUB are not countries
});

test('alternatives: same tvg-id, same name, same name without tags; never different tvg-ids or countries', function () {
  var list = [
    c('beIN Sports 1 HD', { epgId: 'bein1' }), c('beIN Sports 1 SD', { epgId: 'BEIN1' }),        // id (any case)
    c('Arena FHD'), c('Arena SD'),                                                              // name without tags
    c('News 24'), c('News 24'),                                                                 // exact name
    c('Sky Match', { epgId: 'sky.uk' }), c('Sky Match', { epgId: 'sky.de' }),                  // different ids: never
    c('UK: Talk HD'), c('DE: Talk HD'),                                                         // different countries: never
    c('Plain'),
    // Chain through a channel without id must not join two ids: A(id x) ~ B(no id) ~ C(id y)
    c('Chain', { epgId: 'x' }), c('Chain HD'), c('Chain SD', { epgId: 'y' })
  ];
  var CAT0 = new CAT.Catalog(list); // gives _n like the app
  var a = CH.alternatives(CAT0.kinds.live), g = function (i) { return list[i]._alt ? a.groups[list[i]._alt] : null; };
  assert.ok(g(0) && list[0]._alt === list[1]._alt && g(0).ev === 'id');
  assert.ok(g(2) && list[2]._alt === list[3]._alt && g(2).ev === 'name');
  assert.ok(g(4) && list[4]._alt === list[5]._alt && g(4).ev === 'exact');
  assert.ok(!(list[6]._alt && list[6]._alt === list[7]._alt), 'different tvg-ids are never merged');
  assert.ok(!(list[8]._alt && list[8]._alt === list[9]._alt), 'different countries are never merged');
  assert.strictEqual(list[10]._alt, undefined);
  assert.ok(!(list[11]._alt && list[11]._alt === list[13]._alt), 'no chain across two tvg-ids');
  // Every channel keeps its own id.
  assert.notStrictEqual(list[0].id, list[1].id);
});

test('collapse: one entry per accepted group, preferred quality stands in; order of backups', function () {
  var list = [c('Arena SD'), c('Other'), c('Arena FHD'), c('Arena HD'), c('Box', { epgId: 'b' }), c('Box 4K', { epgId: 'b' })];
  var cat = new CAT.Catalog(list), a = CH.alternatives(cat.kinds.live);
  var strict = CH.collapse(list, a, 'strict', 0);
  assert.deepStrictEqual(strict.list.map(function (x) { return x.title; }), ['Arena SD', 'Other', 'Arena FHD', 'Arena HD', 'Box 4K']); // name-only group kept apart
  assert.strictEqual(strict.counts[list[5].id], 2);
  var all = CH.collapse(list, a, 'all', 0);
  assert.deepStrictEqual(all.list.map(function (x) { return x.title; }), ['Arena FHD', 'Other', 'Box 4K']); // best quality, at the first member's place
  assert.strictEqual(all.counts[list[2].id], 3);
  var pref = CH.collapse(list, a, 'all', 2); // HD preferred
  assert.strictEqual(pref.list[0].title, 'Arena HD');
  assert.deepStrictEqual(CH.collapse(list, a, 'off', 0).list, list);
  assert.deepStrictEqual(CH.order(list[0], a, 0).map(function (x) { return x.title; }), ['Arena FHD', 'Arena HD']);
  assert.deepStrictEqual(CH.order(list[2], a, 1).map(function (x) { return x.title; }), ['Arena SD', 'Arena HD']);
  assert.deepStrictEqual(CH.order(list[1], a, 0), []);
  assert.deepStrictEqual(CH.order(list[0], a, 0, function (x) { return x.title !== 'Arena FHD'; }).map(function (x) { return x.title; }), ['Arena HD']);
});

test('filters are offered only with enough data; filter and sort', function () {
  var few = [c('AR: One'), c('FR: Two'), c('Three'), c('Four'), c('Five'), c('Six'), c('Seven'), c('Eight'), c('Nine'), c('Ten'), c('Eleven')];
  assert.deepStrictEqual(CH.facets(few), {}); // 2 of 11 carry a country: not enough
  var many = [c('AR: One HD'), c('AR: Two SD'), c('FR: Three HD'), c('FR: Four FHD'), c('Five'), c('Six')];
  var f = CH.facets(many);
  assert.deepStrictEqual(f.country.map(function (x) { return x.value; }).sort(), ['AR', 'FR']);
  assert.deepStrictEqual(f.quality.map(function (x) { return x.value; }), [3, 2, 1]);
  assert.deepStrictEqual(CH.filter(many, { country: 'FR' }).map(function (x) { return x.title; }), ['FR: Three HD', 'FR: Four FHD']);
  assert.deepStrictEqual(CH.filter(many, { quality: 2 }).map(function (x) { return x.title; }), ['AR: One HD', 'FR: Three HD']);
  assert.strictEqual(CH.filter(many, {}), many);
  var cat = new CAT.Catalog(many);
  var L0 = cat.kinds.live;
  assert.deepStrictEqual(CH.sort(L0, 'name').map(function (x) { return x.title; }), ['AR: One HD', 'AR: Two SD', 'Five', 'FR: Four FHD', 'FR: Three HD', 'Six']);
  assert.deepStrictEqual(CH.sort(L0, 'most', { minutes: (function () { var m = {}; m[L0[4].id] = 9; m[L0[1].id] = 3; return m; })() }).map(function (x) { return x.title; }).slice(0, 3), ['Five', 'AR: Two SD', 'AR: One HD']);
  assert.deepStrictEqual(CH.sort(L0, 'recent', { recent: [L0[5].id, L0[2].id] }).map(function (x) { return x.title; }).slice(0, 3), ['Six', 'FR: Three HD', 'AR: One HD']);
  assert.strictEqual(CH.sort(L0, 'number'), L0);
});

test('guide matching: id in any case, tvg-name, names without tags, Arabic folding; never a guess', function () {
  var g = new X.Guide({ channels: { 'BBC1.uk': { name: 'BBC One' }, mbc: { name: 'إم بي سي ١' }, empty: { name: 'Sky News' }, sky: { name: 'Sky News' } },
    programmes: { 'BBC1.uk': [{ start: 1, stop: 2, title: 'a' }], mbc: [{ start: 1, stop: 2, title: 'b' }], sky: [{ start: 1, stop: 2, title: 'c' }] } });
  assert.strictEqual(g.resolve({ id: 1, epgId: 'bbc1.UK', title: 'x' }), 'BBC1.uk');
  assert.strictEqual(g.resolve({ id: 2, title: 'BBC One HD' }), 'BBC1.uk');
  assert.strictEqual(g.resolve({ id: 3, title: 'UK: BBC One FHD' }), 'BBC1.uk');
  assert.strictEqual(g.resolve({ id: 4, title: 'إم بي سي 1' }), 'mbc');
  assert.strictEqual(g.resolve({ id: 5, title: 'Whatever', tvgName: 'Sky News' }), 'sky'); // the entry with programmes wins
  assert.strictEqual(g.resolve({ id: 6, title: 'BBC Two' }), '');
  assert.strictEqual(g.resolve({ id: 7, epgId: 'unknown', title: 'Other' }), '');
  // Remembered per channel id; a programme card resolves as its channel.
  assert.strictEqual(g.resolve({ id: 2, title: 'changed' }), 'BBC1.uk');
  assert.strictEqual(g.resolve({ id: 'card', title: 'Programme', _ch: { id: 8, title: 'BBC One' } }), 'BBC1.uk');
  g.clearMemo();
  assert.strictEqual(g.resolve({ id: 2, title: 'changed' }), '');
});

test('guide refresh is due when stale or running out, never more than once per retry period', function () {
  var H = 3600000, now = 100 * H;
  var s = function (o) { var b = { now: now, at: now - H, tried: now - 2 * H, maxAgeMs: 12 * H, retryMs: H, endsAt: now + 24 * H }; for (var k in o) b[k] = o[k]; return X.refreshDue(b); };
  assert.strictEqual(s({}), false);
  assert.strictEqual(s({ at: now - 13 * H }), true);
  assert.strictEqual(s({ at: now - 13 * H, tried: now - 10 * 60000 }), false);
  assert.strictEqual(s({ endsAt: now + 2 * H }), true);
  assert.strictEqual(s({ endsAt: 0 }), false);
  var g = new X.Guide({ channels: {}, programmes: { a: [{ start: 1, stop: 5 }, { start: 5, stop: 9 }], b: [{ start: 2, stop: 7 }] } });
  assert.strictEqual(g.endsAt(), 9);
});

test('channel groups per profile and Live TV view settings (backward compatible)', function () {
  var store = S.makeStore(S.memoryLs());
  var lib = new L.Library(store, 'p1');
  assert.deepStrictEqual(lib.chGroups(), []);              // old data has no key
  assert.deepStrictEqual(lib.liveView(), { sort: 'number', country: '', quality: 0, merge: 'strict', altQuality: 0 });
  var g = lib.createChGroup('  Match   Night ');
  assert.strictEqual(g.name, 'Match Night');
  assert.strictEqual(lib.toggleInChGroup(g.id, 's:l:1'), true);
  assert.strictEqual(lib.inChGroup(g.id, 's:l:1'), true);
  assert.deepStrictEqual(lib.chGroupsOf('s:l:1').map(function (x) { return x.name; }), ['Match Night']);
  assert.strictEqual(lib.renameChGroup(g.id, 'Derby'), true);
  var again = new L.Library(store, 'p1');
  assert.strictEqual(again.chGroups()[0].name, 'Derby');
  assert.deepStrictEqual(again.chGroups()[0].ids, ['s:l:1']);
  assert.strictEqual(again.toggleInChGroup(g.id, 's:l:1'), false);
  assert.strictEqual(again.deleteChGroup(g.id), true);
  assert.strictEqual(new L.Library(store, 'p1').chGroups().length, 0);
  // Malformed saved data and out-of-range settings fall back to the defaults.
  store.set('p.p2.chgroups', [{ id: 5 }, 'x', { id: 'g1', name: 'Ok', ids: ['a', 3] }]);
  store.set('p.p2.prefs', { liveSort: 'weird', liveQuality: 9, liveCountry: '<b>', liveMerge: 'all', altQuality: 3 });
  var p2 = new L.Library(store, 'p2');
  assert.deepStrictEqual(p2.chGroups(), [{ id: 'g1', name: 'Ok', ids: ['a'], ts: 0 }]);
  assert.deepStrictEqual(p2.liveView(), { sort: 'number', country: '', quality: 0, merge: 'all', altQuality: 3 });
  assert.ok(L.PROFILE_KEYS.indexOf('chgroups') >= 0);
  // Zapping writes no storage at once: recent channels are batched and flushed.
  var lib3 = new L.Library(store, 'p3');
  lib3.addHistory({ id: 's:l:9', kind: 'live' });
  assert.strictEqual(store.get('p.p3.recentLive', null), null);
  assert.strictEqual(lib3.previousLiveId('x'), 's:l:9');
  lib3.flush();
  assert.deepStrictEqual(store.get('p.p3.recentLive', null), ['s:l:9']);
  [lib, again, p2, lib3].forEach(function (x) { clearTimeout(x.timer); });
});
