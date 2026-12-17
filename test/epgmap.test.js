// Lane C3, manual guide matching (js/core/epgmap.js): opt-in per-channel overrides on top of the unchanged automatic
// matching. Safe search / preview, undo, reset, source-scoped ids, no silent cross-provider match, nothing for
// hidden / adult / Kids-blocked channels, persistence per profile, removed / renamed / ambiguous cases, corrupt data,
// prototype keys, privacy, the guide hook, the guide download keeping a chosen channel's programmes, and wiring guards.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var EM = require('../js/core/epgmap.js');
var X = require('../js/core/xmltv.js');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');
var I = require('../js/ui/i18n.js');

var NOW = Date.UTC(2026, 11, 17, 20, 0, 0);
var MIN = 60000;
function prog(title, fromMin, toMin, category) { return { start: NOW + fromMin * MIN, stop: NOW + toMin * MIN, title: title, desc: '', category: category || '' }; }
// spec: { id: [name, programmes | null] }
function mkGuide(spec) {
  var d = { channels: {}, programmes: {}, updated: NOW };
  Object.keys(spec).forEach(function (id) {
    d.channels[id] = { name: spec[id][0], icon: '' };
    if (spec[id][1]) d.programmes[id] = spec[id][1];
  });
  return new X.Guide(d);
}
function live(n, extra) {
  var o = { id: 's1:l:' + n, sourceId: 's1', kind: 'live', title: 'Channel ' + n, group: 'News', epgId: '', url: 'http://h/live/u/p/' + n + '.ts' };
  for (var k in extra || {}) o[k] = extra[k];
  return o;
}
function opts(guide, extra) {
  var o = { guide: guide, allowed: function () { return true; }, provider: function () { return 'p1'; }, now: NOW };
  for (var k in extra || {}) o[k] = extra[k];
  return o;
}
var BASE = function () {
  return mkGuide({
    'news.uk': ['BBC News', [prog('Headlines', -10, 20), prog('Weather', 20, 30)]],
    'bbc1.uk': ['BBC One HD', [prog('Quiz', -5, 55)]],
    'bbc1': ['BBC One', [prog('Quiz', -5, 55)]],
    'bbc1.de': ['DE: BBC One', null],
    'mbc1': ['MBC 1', [prog('Drama', 0, 60)]],
    'noprog': ['Silent', null]
  });
};

test('set records the guide\'s own name, the channel\'s source and provider hash, and get returns it only for that channel', function () {
  var st = EM.empty(), g = BASE(), ch = live(1);
  var r = EM.set(st, ch, 'news.uk', opts(g));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.prev, null);
  var rec = EM.get(st, ch);
  assert.deepStrictEqual([rec.g, rec.n, rec.s, rec.p, rec.t], ['news.uk', 'BBC News', 's1', 'p1', 'Channel 1']);
  assert.strictEqual(EM.get(st, live(2)), null, 'another channel has none');
  assert.strictEqual(EM.get(st, { id: ch.id, sourceId: 's2' }), null, 'another source never reads it');
  assert.strictEqual(EM.count(st), 1);
  assert.deepStrictEqual(EM.wantedIds(st), ['news.uk']);
});

test('only a live channel the caller allows can be mapped (fail closed: hidden, adult, Kids-blocked, no gate at all)', function () {
  var st = EM.empty(), g = BASE();
  assert.strictEqual(EM.set(st, live(1), 'news.uk', { guide: g }).reason, 'blocked', 'no allowed() at all: refused');
  assert.strictEqual(EM.set(st, live(1), 'news.uk', opts(g, { allowed: function () { return false; } })).reason, 'blocked');
  assert.strictEqual(EM.set(st, live(1), 'news.uk', opts(g, { allowed: 'yes' })).reason, 'blocked', 'a non-function is no gate');
  assert.strictEqual(EM.set(st, live(1, { kind: 'movie' }), 'news.uk', opts(g)).reason, 'not_live');
  assert.strictEqual(EM.set(st, live(1, { sourceId: 's2' }), 'news.uk', opts(g)).reason, 'not_live', 'id must carry its own source');
  assert.strictEqual(EM.set(st, live(1, { sourceId: '' }), 'news.uk', opts(g)).reason, 'not_live');
  assert.strictEqual(EM.set(st, null, 'news.uk', opts(g)).reason, 'not_live');
  var seen = [];
  assert.strictEqual(EM.set(st, live(3, { group: 'XXX Adult' }), 'news.uk', opts(g, { allowed: function (c) { seen.push(c.id); return !/adult/i.test(c.group); } })).reason, 'blocked');
  assert.deepStrictEqual(seen, ['s1:l:3']);
  assert.strictEqual(EM.count(st), 0, 'nothing was written by any refusal');
});

test('adult-named guide channels are not offered, previewed or accepted while adult content is hidden', function () {
  var g = mkGuide({ 'a.x': ['XXX Night', [prog('Show', -5, 30)]], 'a.y': ['Evening Movies', [prog('Late 18+ film', -5, 30)]], 'a.z': ['Night News', [prog('News', -5, 30, 'adult')]], 'ok': ['Night Calm', [prog('Calm', -5, 30)]] });
  var found = EM.search(g, 'night', {}).items.map(function (i) { return i.id; });
  assert.deepStrictEqual(found.sort(), ['a.z', 'ok'].sort(), 'the XXX-named channel is left out');
  assert.strictEqual(EM.search(g, 'xxx night', { hideAdult: false }).items.length, 1, 'only when adult is not hidden');
  var st = EM.empty();
  assert.strictEqual(EM.set(st, live(1), 'a.x', opts(g)).reason, 'adult_guide');
  assert.strictEqual(EM.set(st, live(1), 'a.x', opts(g, { hideAdult: false })).ok, true, 'a viewer who shows adult content may');
  var pv = EM.preview(g, 'a.x', NOW, {});
  assert.deepStrictEqual([pv.ok, pv.hidden, pv.now, pv.next], [true, true, null, null]);
  var pv2 = EM.preview(g, 'a.y', NOW, {}), pv3 = EM.preview(g, 'a.z', NOW, {});
  assert.strictEqual(pv2.hidden && pv2.now === null, true, 'an adult programme title hides the preview');
  assert.strictEqual(pv3.hidden && pv3.now === null, true, 'an adult programme category hides the preview');
  assert.strictEqual(EM.preview(g, 'a.x', NOW, { hideAdult: false }).now.title, 'Show');
  assert.strictEqual(EM.preview(g, 'ok', NOW, {}).now.title, 'Calm');
});

test('the guide channel must exist in the guide as an own entry; ids are never addresses', function () {
  var st = EM.empty(), g = BASE();
  assert.strictEqual(EM.set(st, live(1), 'gone.id', opts(g)).reason, 'no_guide');
  assert.strictEqual(EM.set(st, live(1), '', opts(g)).reason, 'bad_id');
  assert.strictEqual(EM.set(st, live(1), 42, opts(g)).reason, 'bad_id');
  assert.strictEqual(EM.set(st, live(1), 'x'.repeat(161), opts(g)).reason, 'bad_id');
  assert.strictEqual(EM.set(st, live(1), 'bad\nid', opts(g)).reason, 'bad_id');
  assert.strictEqual(EM.set(st, live(1), 'toString', opts(g)).reason, 'no_guide', 'inherited names are not channels');
  assert.strictEqual(EM.set(st, live(1), 'news.uk', { allowed: function () { return true; } }).reason, 'no_guide', 'no guide at all');
  var g2 = mkGuide({ 'http://user:pw@host/live.xml': ['Leaky', [prog('x', 0, 5)]], 'ok': ['  Name\twith\nbreaks  ', [prog('x', 0, 5)]] });
  assert.strictEqual(EM.set(st, live(1), 'http://user:pw@host/live.xml', opts(g2)).reason, 'bad_id', 'an address is refused as an id');
  EM.set(st, live(2), 'ok', opts(g2));
  assert.strictEqual(EM.get(st, live(2)).n, 'Name with breaks', 'display text is one clean line');
  assert.ok(!/http|pw|host/.test(JSON.stringify(st)));
});

test('apply, replace (undo restores the earlier one), remove (undo restores), reset', function () {
  var st = EM.empty(), g = BASE(), ch = live(1);
  var a = EM.set(st, ch, 'news.uk', opts(g));
  var b = EM.set(st, ch, 'mbc1', opts(g, { now: NOW + 5 }));
  assert.strictEqual(b.prev.g, 'news.uk');
  assert.strictEqual(EM.get(st, ch).g, 'mbc1');
  assert.strictEqual(EM.restore(st, ch.id, b.prev), true, 'undo of a replacement');
  assert.strictEqual(EM.get(st, ch).g, 'news.uk');
  assert.strictEqual(EM.restore(st, ch.id, a.prev), true, 'undo of the first match removes it');
  assert.strictEqual(EM.get(st, ch), null);
  EM.set(st, ch, 'mbc1', opts(g));
  var gone = EM.remove(st, ch.id);
  assert.strictEqual(gone.g, 'mbc1');
  assert.strictEqual(EM.remove(st, ch.id), null, 'removing twice is harmless');
  assert.strictEqual(EM.restore(st, ch.id, gone), true);
  assert.strictEqual(EM.get(st, ch).g, 'mbc1');
  EM.set(st, live(2), 'news.uk', opts(g));
  assert.strictEqual(EM.reset(st), 2);
  assert.strictEqual(EM.count(st), 0);
  assert.strictEqual(EM.restore(st, ch.id, { g: 'x', n: 'y', s: 'other', p: '', t: '', ts: 1 }), false, 'a record of another source is not restored');
});

test('the same guide channel can serve two live channels (HD and SD); a guide channel with duplicate names is told apart by id', function () {
  var g = mkGuide({ 'bbc1.uk': ['BBC One', [prog('A', -5, 30)]], 'bbc1.de': ['BBC One', [prog('B', -5, 30)]], 'BBC1.UK': ['BBC One', null], 'bbc1.xx': ['BBC One HD', [prog('C', -5, 30)]] });
  var r = EM.search(g, 'bbc one', {});
  // names written exactly like the query first (programmes first, then by id), the tag-stripped HD variant after them
  assert.deepStrictEqual(r.items.map(function (i) { return i.id; }), ['bbc1.de', 'bbc1.uk', 'BBC1.UK', 'bbc1.xx']);
  assert.strictEqual(r.items[0].same, 2, 'two other guide channels carry the same name');
  assert.strictEqual(r.items[3].same, 0);
  assert.strictEqual(r.items[2].hasProgrammes, false);
  var st = EM.empty();
  assert.strictEqual(EM.set(st, live(1), 'bbc1.uk', opts(g)).ok, true);
  assert.strictEqual(EM.set(st, live(2), 'bbc1.uk', opts(g)).ok, true);
  assert.strictEqual(EM.resolve(st, g, live(1), opts(g)), 'bbc1.uk');
  assert.strictEqual(EM.resolve(st, g, live(2), opts(g)), 'bbc1.uk');
  // ids that differ only by case are different channels: the exact one is stored and used
  EM.set(st, live(3), 'BBC1.UK', opts(g));
  assert.strictEqual(EM.get(st, live(3)).g, 'BBC1.UK');
  assert.strictEqual(EM.resolve(st, g, live(3), opts(g)), '', 'the upper-case duplicate has no programmes: automatic matching decides');
});

test('country and quality variants: listed separately with their country and quality, never merged or guessed', function () {
  var g = BASE();
  var r = EM.search(g, 'bbc one', {}), by = {};
  r.items.forEach(function (i) { by[i.id] = i; });
  assert.deepStrictEqual(Object.keys(by).sort(), ['bbc1', 'bbc1.de', 'bbc1.uk']);
  assert.strictEqual(by['bbc1.uk'].quality > 0, true, 'HD tag read from the guide name');
  assert.strictEqual(by['bbc1'].quality, 0);
  assert.strictEqual(by['bbc1.de'].country, 'DE', 'country tag read from the guide name');
  assert.strictEqual(r.items[0].id, 'bbc1', 'the plain name is the exact match and comes first');
  assert.strictEqual(EM.search(g, 'bbc', {}).items.length, 4, 'BBC News too');
  assert.strictEqual(EM.search(g, 'one bbc', {}).items.length, 3, 'word order does not matter');
  assert.strictEqual(EM.search(g, 'zzzz', {}).items.length, 0);
});

test('search: by display name only, min 2 letters, bounded, deterministic, Arabic spellings fold, odd queries are harmless', function () {
  var spec = {}, i;
  for (i = 0; i < 60; i++) spec['c' + i] = ['Sports ' + (100 + i), i % 2 ? [prog('x', 0, 5)] : null];
  spec.ar1 = ['قناة المؤمنين', [prog('ب', 0, 5)]]; spec.ar2 = ['MBC مصر', null]; spec['id-only-bbc'] = ['', [prog('x', 0, 5)]];
  var g = mkGuide(spec);
  var r = EM.search(g, 'sports', {});
  assert.strictEqual(r.items.length, EM.RESULTS_MAX);
  assert.strictEqual(r.total, 60);
  assert.strictEqual(r.more, true);
  assert.strictEqual(r.items[0].hasProgrammes, true, 'channels with programmes first');
  assert.deepStrictEqual(EM.search(g, 'sports', {}).items.map(function (x) { return x.id; }), r.items.map(function (x) { return x.id; }), 'same answer every time');
  assert.strictEqual(EM.search(g, 'sports', { limit: 5 }).items.length, 5);
  assert.strictEqual(EM.search(g, 's', {}).items.length, 0, 'one letter is not a search');
  assert.strictEqual(EM.search(g, '', {}).items.length, 0);
  assert.strictEqual(EM.search(g, null, {}).items.length, 0);
  assert.strictEqual(EM.search(g, 'bbc', {}).items.length, 0, 'ids are not searched, and a nameless channel is not a result');
  assert.strictEqual(EM.search(g, 'المومنين', {}).items.length, 1, 'hamza forms fold');
  assert.strictEqual(EM.search(g, '__proto__', {}).items.length, 0);
  assert.strictEqual(EM.search(g, 'constructor', {}).items.length, 0);
  assert.strictEqual(EM.search(g, '<b>sports</b>', {}).items.length, 0, 'markup is just letters (every word must match)');
  assert.strictEqual(EM.search(g, 'x'.repeat(5000), {}).items.length, 0);
  assert.deepStrictEqual(EM.search(null, 'sports', {}), { items: [], total: 0, more: false });
  assert.deepStrictEqual(EM.search({ channels: [] }, 'sports', {}).items, []);
});

test('preview shows only what the guide holds: now, next, nothing; never another channel\'s programmes', function () {
  var g = BASE();
  var p = EM.preview(g, 'news.uk', NOW, {});
  assert.strictEqual(p.now.title, 'Headlines');
  assert.strictEqual(p.next.title, 'Weather');
  assert.strictEqual(p.programmes, 2);
  var gap = EM.preview(g, 'news.uk', NOW + 25 * MIN, {});
  assert.strictEqual(gap.now.title, 'Weather');
  assert.strictEqual(gap.next, null);
  var after = EM.preview(g, 'news.uk', NOW + 99 * MIN, {});
  assert.deepStrictEqual([after.now, after.next], [null, null], 'past the last programme: nothing invented');
  var empty = EM.preview(g, 'noprog', NOW, {});
  assert.deepStrictEqual([empty.ok, empty.hasProgrammes, empty.now, empty.next], [true, false, null, null]);
  assert.strictEqual(EM.preview(g, 'bbc1.de', NOW, {}).hasProgrammes, false);
  assert.strictEqual(EM.preview(g, 'missing', NOW, {}).ok, false);
  assert.strictEqual(EM.preview(g, '__proto__', NOW, {}).ok, false);
  assert.strictEqual(EM.preview(null, 'news.uk', NOW, {}).ok, false);
  var between = mkGuide({ k: ['K', [prog('A', -60, -30), prog('B', 30, 60)]] });
  var pb = EM.preview(between, 'k', NOW, {});
  assert.strictEqual(pb.now, null);
  assert.strictEqual(pb.next.title, 'B');
});

test('check / resolve: an override applies only while it still checks out; otherwise the automatic match decides', function () {
  var st = EM.empty(), g = BASE(), ch = live(1);
  EM.set(st, ch, 'news.uk', opts(g));
  var o = opts(g);
  assert.strictEqual(EM.check(EM.get(st, ch), g, ch, o), 'ok');
  assert.strictEqual(EM.resolve(st, g, ch, o), 'news.uk');
  // removed from the guide
  var gone = mkGuide({ 'mbc1': ['MBC 1', [prog('Drama', 0, 60)]] });
  assert.strictEqual(EM.check(EM.get(st, ch), gone, ch, o), 'missing_guide');
  assert.strictEqual(EM.resolve(st, gone, ch, o), '');
  // renamed (same id, different station) is NOT applied until the viewer accepts it
  var ren = mkGuide({ 'news.uk': ['Sky News', [prog('Other', 0, 60)]] });
  assert.strictEqual(EM.check(EM.get(st, ch), ren, ch, o), 'renamed');
  assert.strictEqual(EM.resolve(st, ren, ch, o), '');
  assert.strictEqual(EM.accept(st, ch.id, ren), true);
  assert.strictEqual(EM.get(st, ch).n, 'Sky News');
  assert.strictEqual(EM.resolve(st, ren, ch, o), 'news.uk');
  // a cosmetic change (case, punctuation, spacing) is not a rename
  EM.set(st, ch, 'news.uk', opts(g));
  var cos = mkGuide({ 'news.uk': ['  bbc  NEWS! ', [prog('H', 0, 60)]] });
  assert.strictEqual(EM.check(EM.get(st, ch), cos, ch, o), 'ok');
  // present but without programmes (not loaded / empty): not applied
  var np = mkGuide({ 'news.uk': ['BBC News', null] });
  assert.strictEqual(EM.check(EM.get(st, ch), np, ch, o), 'no_programmes');
  // no guide loaded at all
  assert.strictEqual(EM.check(EM.get(st, ch), mkGuide({}), ch, o), 'no_guide');
  assert.strictEqual(EM.check(EM.get(st, ch), null, ch, o), 'no_guide');
  // another provider behind the same source id
  assert.strictEqual(EM.check(EM.get(st, ch), g, ch, opts(g, { provider: function () { return 'other' } })), 'other_provider');
  assert.strictEqual(EM.resolve(st, g, ch, opts(g, { provider: function () { return 'other' } })), '');
  assert.strictEqual(EM.accept(st, 'nope', g), false);
  assert.strictEqual(EM.accept(st, ch.id, gone), false);
  assert.strictEqual(EM.resolve(st, g, live(9), o), '', 'a channel with no override');
  assert.strictEqual(EM.resolve(null, g, ch, o), '');
});

test('the Guide hook: an override wins for its channel, the automatic matching is untouched everywhere else', function () {
  var g = mkGuide({
    'bbc1.uk': ['BBC One', [prog('Auto quiz', -5, 55)]],
    'other.id': ['Totally Other', [prog('Manual show', -5, 55)]],
    'zz': ['ZZ', null]
  });
  var a = live(1, { title: 'BBC One HD', epgId: '' }), b = live(2, { title: 'Nothing Like It' });
  assert.strictEqual(g.nowNext(a, NOW).now.title, 'Auto quiz', 'automatic by name, as before');
  assert.strictEqual(g.nowNext(b, NOW).now, null);
  var st = EM.empty();
  EM.set(st, a, 'other.id', opts(g)); EM.set(st, b, 'other.id', opts(g));
  g.setOverrides(function (item, guide) { return EM.resolve(st, guide, item, { provider: function () { return 'p1'; }, allowed: function () { return true; } }); });
  assert.strictEqual(g.nowNext(a, NOW).now.title, 'Manual show', 'the override wins over the automatic name match');
  assert.strictEqual(g.nowNext(b, NOW).now.title, 'Manual show', 'and gives a channel the automatic matching could not match');
  assert.strictEqual(g.resolve({ _ch: b }), 'other.id', 'a programme card stands for its channel');
  assert.strictEqual(g.nowNext(live(3, { title: 'BBC One' }), NOW).now.title, 'Auto quiz', 'other channels still match automatically');
  EM.remove(st, a.id);
  g.clearMemo();
  assert.strictEqual(g.nowNext(a, NOW).now.title, 'Auto quiz', 'removing the override returns to the automatic match');
  // a hook that returns junk, throws, or names a channel with no programmes never breaks matching
  [function () { return 'zz'; }, function () { return '__proto__'; }, function () { throw new Error('x'); }, function () { return 7; }, function () { return 'missing'; }].forEach(function (fn) {
    g.setOverrides(fn);
    assert.strictEqual(g.nowNext(a, NOW).now.title, 'Auto quiz');
  });
  g.setOverrides(null);
  assert.strictEqual(g.nowNext(b, NOW).now, null, 'hook off: exactly the old behaviour');
  assert.strictEqual(g.search('manual', NOW - 1, NOW + 100 * MIN, 5).length, 1, 'guide search is unaffected');
});

test('report: unresolved overrides for Health Center; hidden channels never listed; removed channels show a safe title', function () {
  var g = BASE(), st = EM.empty(), o = opts(g);
  var chans = { 's1:l:1': live(1), 's1:l:2': live(2), 's1:l:3': live(3, { group: 'XXX' }), 's1:l:5': live(5) };
  EM.set(st, chans['s1:l:1'], 'news.uk', o);
  EM.set(st, chans['s1:l:2'], 'noprog', o);
  EM.set(st, chans['s1:l:3'], 'mbc1', o);
  EM.set(st, chans['s1:l:5'], 'mbc1', o);
  EM.set(st, live(4, { title: 'Old Channel' }), 'mbc1', o);
  EM.set(st, live(6, { title: 'XXX After Dark' }), 'mbc1', o);
  var lookup = function (id) { return chans[id] || null; };
  var ro = { allowed: function (c) { return !/xxx/i.test(c.group); }, provider: function () { return 'p1'; } };
  var rep = EM.report(st, g, lookup, ro);
  var by = {};
  rep.rows.forEach(function (r) { by[r.chId] = r; });
  assert.strictEqual(by['s1:l:1'].state, 'ok');
  assert.strictEqual(by['s1:l:2'].state, 'no_programmes');
  assert.strictEqual(by['s1:l:3'], undefined, 'an adult/hidden channel is not listed');
  assert.strictEqual(rep.hidden, 1);
  assert.strictEqual(by['s1:l:4'].state, 'channel_gone');
  assert.strictEqual(by['s1:l:4'].title, 'Old Channel');
  assert.strictEqual(by['s1:l:6'].state, 'channel_gone');
  assert.strictEqual(by['s1:l:6'].title, '', 'a removed channel whose title reads as adult shows no title');
  assert.strictEqual(EM.unresolved(rep), 3);
  var none = EM.report(st, null, lookup, ro);
  assert.strictEqual(EM.unresolved(none), 2, 'no guide loaded: not counted as broken (only the removed channels are)');
  assert.strictEqual(EM.report(st, g, lookup, {}).rows.length, 2, 'with no allowed() gate no live channel is listed (only the removed ones)');
  assert.deepStrictEqual(EM.report(EM.empty(), g, lookup, ro), { rows: [], hidden: 0 });
});

test('clean: corrupt, hostile and oversized saved data never reaches the app', function () {
  var good = { g: 'news.uk', n: 'BBC News', s: 's1', p: 'p1', t: 'Ch', ts: 5 };
  [null, undefined, 7, 'x', [], true, { v: 1 }, { m: 3 }, { m: [] }, { m: null }].forEach(function (bad) { assert.deepStrictEqual(EM.clean(bad), EM.empty()); });
  var c = EM.clean({ v: 1, m: {
    'c:s1:l:1': good,
    's1:l:2': good,                                     // no prefix
    'c:': good,                                         // empty id
    'c:s1:l:3': { g: '', n: 'x', s: 's1', p: '', t: '', ts: 1 },
    'c:s1:l:4': { g: 'a', n: 5, s: 's1', p: '', t: '', ts: 1 },
    'c:s1:l:5': { g: 'a', n: 'x', s: 's2', p: '', t: '', ts: 1 },   // id not in its own source
    'c:s1:l:6': { g: 'http://u:p@h/x', n: 'x', s: 's1', p: '', t: '', ts: 1 },
    'c:s1:l:7': [1, 2],
    'c:s1:l:8': 'str',
    'c:s1:l:9': { g: 'ok', n: 'x\n\u0000y', s: 's1', p: 'p'.repeat(40), t: 't'.repeat(200), ts: 'zz' }
  } });
  assert.deepStrictEqual(Object.keys(c.m).sort(), ['c:s1:l:1', 'c:s1:l:9']);
  assert.strictEqual(c.m['c:s1:l:9'].n, 'x y');
  assert.strictEqual(c.m['c:s1:l:9'].p.length, 16);
  assert.strictEqual(c.m['c:s1:l:9'].t.length, 60);
  assert.strictEqual(c.m['c:s1:l:9'].ts, 0);
  assert.ok(!('extra' in c.m['c:s1:l:1']), 'only the known fields are kept');
  var big = { v: 1, m: {} }, i;
  for (i = 0; i < EM.MAX + 40; i++) big.m['c:s1:l:' + i] = { g: 'g' + i, n: 'n', s: 's1', p: '', t: '', ts: i + 1 };
  var cb = EM.clean(big);
  assert.strictEqual(EM.count(cb), EM.MAX);
  assert.ok(cb.m['c:s1:l:' + (EM.MAX + 39)] && !cb.m['c:s1:l:0'], 'the newest are kept');
  var st = EM.empty(), g = mkGuide({ g: ['G', [prog('x', 0, 9)]] });
  for (i = 0; i < EM.MAX; i++) assert.strictEqual(EM.set(st, live(i), 'g', opts(g)).ok, true);
  assert.strictEqual(EM.set(st, live(9999), 'g', opts(g)).reason, 'full');
  assert.strictEqual(EM.set(st, live(0), 'g', opts(g)).ok, true, 'replacing an existing one is allowed when full');
  assert.strictEqual(EM.restore(st, 's1:l:9999', { g: 'g', n: 'G', s: 's1', p: '', t: '', ts: 1 }), false, 'undo cannot exceed the bound either');
});

test('prototype keys are plain data', function () {
  var parsed = JSON.parse('{"v":1,"m":{"__proto__":{"g":"x","n":"y","s":"s1","p":"","t":"","ts":1},"c:__proto__":{"g":"x","n":"y","s":"__proto__","p":"","t":"","ts":1},"c:__proto__:l:1":{"g":"__proto__","n":"P","s":"__proto__","p":"","t":"","ts":3},"c:constructor":{"g":"a","n":"b","s":"constructor","p":"","t":"","ts":1}}}');
  var c = EM.clean(parsed);
  assert.deepStrictEqual(Object.keys(c.m), ['c:__proto__:l:1']);
  assert.strictEqual({}.g, undefined, 'Object.prototype untouched');
  assert.strictEqual(c.g, undefined);
  var gj = new X.Guide(JSON.parse('{"channels":{"__proto__":{"name":"Proto Channel"},"constructor":{"name":"Ctor"},"ok":{"name":"OK"}},"programmes":{"__proto__":[{"start":' + NOW + ',"stop":' + (NOW + 600000) + ',"title":"T","desc":"","category":""}]}}'));
  var ch = { id: '__proto__:l:1', sourceId: '__proto__', kind: 'live', title: 'Proto', group: '' };
  var st = EM.empty();
  var r = EM.set(st, ch, '__proto__', { guide: gj, allowed: function () { return true; } });
  assert.strictEqual(r.ok, true, 'a real own guide channel called __proto__ is just a name');
  assert.strictEqual(EM.get(st, ch).g, '__proto__');
  assert.strictEqual(EM.resolve(st, gj, ch, { allowed: function () { return true; } }), '__proto__');
  assert.strictEqual({}.g, undefined);
  assert.strictEqual(Object.keys(st.m).length, 1);
  assert.strictEqual(EM.set(st, live(1), 'constructor', { guide: gj, allowed: function () { return true; } }).ok, true);
  assert.strictEqual(EM.set(EM.empty(), live(1), '__proto__', { guide: mkGuide({ a: ['A', null] }), allowed: function () { return true; } }).reason, 'no_guide', 'not own: not a channel');
  assert.strictEqual(EM.get(st, { id: '__proto__', sourceId: 's' }), null);
  assert.strictEqual(EM.remove(st, '__proto__'), null);
  assert.deepStrictEqual(EM.search(gj, 'proto', {}).items.map(function (i) { return i.id; }), ['__proto__']);
});

test('library: persists through refresh and restart, per profile, cleaned on load, removed with the profile, private session keeps explicit choices', function () {
  var store = S.makeStore(S.memoryLs()), g = BASE(), ch = live(1);
  store.set('p.old.history', []);
  assert.strictEqual(new L.Library(store, 'old').epgMapCount(), 0, 'old data has no key');
  assert.ok(L.PROFILE_KEYS.indexOf('epgmap') >= 0, 'covered when a profile is removed');
  var a = new L.Library(store, 'a'), b = new L.Library(store, 'b');
  var r = a.epgMapSet(ch, 'news.uk', opts(g));
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(store.get('p.a.epgmap', null) && Object.keys(store.get('p.a.epgmap').m), ['c:s1:l:1'], 'written at once, not batched');
  // refresh: the catalog is rebuilt with the same stable ids -> the same channel finds its match; a restart reads it back
  var again = new L.Library(store, 'a');
  assert.strictEqual(EM.resolve(again.epgMap(), g, live(1), opts(g)), 'news.uk');
  assert.strictEqual(b.epgMapCount(), 0, 'another profile has none');
  assert.strictEqual(new L.Library(store, 'b').epgMapCount(), 0);
  // refusals write nothing
  var before = JSON.stringify(store.get('p.a.epgmap'));
  assert.strictEqual(a.epgMapSet(live(2, { group: 'Adult' }), 'news.uk', opts(g, { allowed: function () { return false; } })).ok, false);
  assert.strictEqual(JSON.stringify(store.get('p.a.epgmap')), before);
  // undo through the library
  var r2 = a.epgMapSet(ch, 'mbc1', opts(g));
  assert.strictEqual(a.epgMapRestore(ch.id, r2.prev), true);
  assert.strictEqual(new L.Library(store, 'a').epgMap().m['c:s1:l:1'].g, 'news.uk');
  assert.strictEqual(a.epgMapRemove(ch.id).g, 'news.uk');
  assert.strictEqual(a.epgMapRemove(ch.id), null);
  assert.strictEqual(new L.Library(store, 'a').epgMapCount(), 0);
  a.epgMapSet(ch, 'news.uk', opts(g)); a.epgMapSet(live(2), 'mbc1', opts(g));
  assert.strictEqual(a.epgMapReset(), 2);
  assert.strictEqual(a.epgMapReset(), 0);
  assert.strictEqual(new L.Library(store, 'a').epgMapCount(), 0, 'reset persisted');
  // a private session still keeps an explicit choice (it is a setting, not history)
  a.setPrivate(true);
  assert.strictEqual(a.epgMapSet(ch, 'news.uk', opts(g)).ok, true);
  assert.strictEqual(new L.Library(store, 'a').epgMapCount(), 1);
  // corrupt saved data is cleaned on load, never thrown
  store.set('p.c.epgmap', { v: 1, m: { 'c:s1:l:1': { g: 'news.uk', n: 'BBC News', s: 's1', p: '', t: '', ts: 1 }, 'c:bad': 5 } });
  assert.strictEqual(new L.Library(store, 'c').epgMapCount(), 1);
  store.set('p.d.epgmap', 'garbage');
  assert.strictEqual(new L.Library(store, 'd').epgMapCount(), 0);
  // profile removal deletes the key
  L.profiles.put(store, { id: 'zz', name: 'Z', kids: false });
  var z = new L.Library(store, 'zz'); z.epgMapSet(ch, 'news.uk', opts(g));
  assert.ok(store.get('p.zz.epgmap', null));
  L.profiles.save(store, [{ id: 'a', name: '', kids: false }, { id: 'zz', name: 'Z', kids: false }]);
  L.profiles.remove(store, 'zz');
  assert.strictEqual(store.get('p.zz.epgmap', null), null);
});

test('privacy: what is saved holds no address, login, programme or description', function () {
  var store = S.makeStore(S.memoryLs()), g = mkGuide({ 'news.uk': ['BBC News', [{ start: NOW - MIN, stop: NOW + MIN, title: 'Secret Programme', desc: 'Long secret description', category: '' }]] });
  var lib = new L.Library(store, 'p'), ch = live(1, { url: 'http://user:pass@provider.example/live/u/p/1.ts', logo: 'http://logo.example/x.png' });
  lib.epgMapSet(ch, 'news.uk', opts(g, { provider: function () { return 'a1b2c3d4'; } }));
  var json = JSON.stringify(store.get('p.p.epgmap'));
  assert.ok(!/http|pass|provider\.example|logo|Secret|description|user/.test(json), json);
  assert.deepStrictEqual(Object.keys(store.get('p.p.epgmap').m['c:s1:l:1']).sort(), ['g', 'n', 'p', 's', 't', 'ts']);
});

test('sources.loadEpg keeps the programmes of a manually chosen guide channel and does not reuse a saved guide made without them', function () {
  var routes = {};
  global.XMLHttpRequest = function () {};
  global.XMLHttpRequest.prototype.open = function (m, url) { this.url = url; };
  global.XMLHttpRequest.prototype.abort = function () {};
  var hits = 0;
  global.XMLHttpRequest.prototype.send = function () {
    var self = this; hits++;
    setTimeout(function () { var r = routes[self.url]; if (!r) { self.onerror(); return; } self.status = 200; self.responseText = r; self.onload(); }, 1);
  };
  var SRC = require('../js/core/sources.js'), CAT = require('../js/core/catalog.js');
  var f = function (d) { return d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000'; }, n = Date.now();
  var st = f(new Date(n - 600000)), sp = f(new Date(n + 3000000));
  routes['https://epg.example/g.xml'] = '<tv><channel id="mine"><display-name>Mine</display-name></channel><channel id="chosen"><display-name>Totally Different Name</display-name></channel>' +
    '<programme start="' + st + '" stop="' + sp + '" channel="mine"><title>A</title></programme><programme start="' + st + '" stop="' + sp + '" channel="chosen"><title>B</title></programme></tv>';
  var cat = new CAT.Catalog([{ id: 's1:l:1', sourceId: 's1', kind: 'live', title: 'Mine', group: 'G', epgId: 'mine', url: 'http://h/1.ts' }]);
  var cache = new S.Cache('epgmap' + Math.random());
  function load(extra, age) {
    return new Promise(function (resolve) { SRC.loadEpg(['https://epg.example/g.xml'], cat, cache, age, function (err, guide, fromCache) { resolve({ guide: guide, fromCache: fromCache }); }, extra); });
  }
  return load(undefined, 3600000).then(function (r) {
    assert.ok(r.guide.programmes.mine && !r.guide.programmes.chosen, 'automatic matching alone drops the unmatched channel\'s programmes');
    assert.ok(r.guide.channels.chosen, 'but its name is there to search');
    return load(undefined, 3600000);
  }).then(function (r) {
    assert.strictEqual(r.fromCache, true, 'no extras: the saved copy is reused as before');
    var before = hits;
    return load(['chosen'], 3600000).then(function (r2) {
      assert.strictEqual(hits > before, true, 'a saved copy made without the chosen channel is not reused');
      assert.strictEqual(r2.guide.programmes.chosen[0].title, 'B');
      assert.ok(r2.guide.programmes.mine);
      var b2 = hits;
      return load(['chosen'], 3600000).then(function (r3) {
        assert.strictEqual(r3.fromCache, true, 'now it was made with it: reused');
        assert.strictEqual(hits, b2);
        return load([], 3600000).then(function (r4) { assert.strictEqual(r4.fromCache, true); });
      });
    });
  });
});

test('wiring: script is loaded before the library, i18n keys exist in both languages, toasts never follow each other, Kids and blocked channels never see the entry', function () {
  var root = path.join(__dirname, '..');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var iEm = html.indexOf('js/core/epgmap.js'), iLib = html.indexOf('js/core/library.js'), iXml = html.indexOf('js/core/xmltv.js');
  assert.ok(iXml > 0 && iEm > iXml && iEm < iLib, 'epgmap.js after xmltv.js and before library.js');
  var live = fs.readFileSync(path.join(root, 'js/ui/screen-live.js'), 'utf8'), health = fs.readFileSync(path.join(root, 'js/ui/screen-health.js'), 'utf8'), app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  var used = {};
  [live, health].forEach(function (src) {
    var re = /\b(?:t|plural)\('((?:epg|health\.epg|health\.p\.epgMap|health\.a\.epgMap)[\w.]*)'/g, m;
    while ((m = re.exec(src))) if (m[1].charAt(m[1].length - 1) !== '.') used[m[1]] = true; // 'epg.s.' + state is listed below
  });
  ['epg.s.missing_guide', 'epg.s.renamed', 'epg.s.no_programmes', 'epg.s.no_guide', 'epg.s.other_provider', 'epg.s.channel_gone'].forEach(function (k) { used[k] = true; }); // built as 'epg.s.' + state
  assert.ok(Object.keys(used).length > 40);
  Object.keys(used).forEach(function (k) {
    assert.ok(I.strings.en.hasOwnProperty(k), 'en missing ' + k);
    assert.ok(I.strings.ar.hasOwnProperty(k), 'ar missing ' + k);
  });
  var region = live.slice(live.indexOf('manual guide match (lane C3'), live.indexOf('ITV.screens.live = function'));
  assert.ok(region.length > 2000);
  // every toast is the last thing its branch does: no toast statement is directly followed by another one, and none is
  // issued inside a callback that is itself followed by a refresh that toasts (the app's refresh paths do not toast)
  assert.ok(!/app\.toast\([^;]*\);\s*(?:if \([^)]*\) )?app\.toast\(/.test(region), 'two toasts in a row would hide the first');
  assert.ok(!/app\.toast\([^;]*\);\s*app\.(?:epgMapChanged|refresh|loadGuide)\(/.test(region), 'no toast right before an action that could toast');
  var epgFn = app.slice(app.indexOf('app.epgMapChanged = function'), app.indexOf('app.epgReport = function'));
  assert.ok(epgFn.indexOf('toast') < 0, 'the guide change path itself never toasts');
  // the entry is offered only for an allowed channel; the helper refuses Kids profiles, blocked and unknown channels
  assert.ok(/ch && app\.epgAllowed\(ch\)\) items\.push\(\{ label: t\('epg\.menu'/.test(live));
  assert.ok(/app\.epgAllowed = function \(ch, h\) \{ return !!ch && ch\.kind === 'live' && !app\.isKids\(\) && !!app\.catalog\.get\(ch\.id\) && !app\.isBlocked\(ch, h\); \}/.test(app));
  assert.ok(/if \(!app\.epgAllowed\(ch\)\) \{ app\.toast\(t\('epg\.err\.blocked'\)\); return; \}/.test(live), 'the menu re-checks');
  // the manual id list rides along with every guide download
  assert.ok(/ITV\.epgmap\.wantedIds\(app\.lib\.epgMap\(\)\)/.test(app));
});

// The screen's menus run against stubbed dialogs: the real screen-live.js code, driven the way the remote drives it.
test('flow: search, preview, use, undo, back to automatic, reset, review; exactly one toast per action; blocked and adult never offered', function () {
  var vm = require('vm'), CH = require('../js/core/channels.js'), TT = require('../js/core/titles.js'), U = require('../js/core/util.js');
  var queue = [], toasts = [], dialogs = [];
  var ui = {
    menu: function (o) { dialogs.push({ kind: 'menu', o: o }); },
    prompt: function (o) { dialogs.push({ kind: 'prompt', o: o }); },
    confirm: function (text, yes, label, o) { dialogs.push({ kind: 'confirm', text: text, yes: yes }); }
  };
  // The screen code reads the clock (Date.now) for the preview; the test guide is built around NOW, so the sandbox clock is NOW too
  // (with the real clock this flow passed only within 30 minutes of NOW and failed on every later run).
  function FakeDate() { var a = [null].concat([].slice.call(arguments)); return a.length > 1 ? new (Function.prototype.bind.apply(Date, a))() : new Date(NOW); }
  FakeDate.now = function () { return NOW; }; FakeDate.UTC = Date.UTC; FakeDate.parse = Date.parse;
  var sandbox = { ITV: { dom: {}, ui: ui, util: U, i18n: I, screens: {}, titles: TT, channels: CH, xmltv: X, epgmap: EM }, document: {}, Date: FakeDate, setTimeout: function (fn) { queue.push(fn); return 0; }, clearTimeout: function () {}, console: console };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/ui/screen-live.js'), 'utf8'), sandbox);
  var UIX = sandbox.ITV.epgMapUI;
  assert.ok(UIX && typeof UIX.menu === 'function' && typeof UIX.review === 'function' && typeof UIX.reset === 'function');
  function flush() { while (queue.length) queue.shift()(); }
  function last() { return dialogs[dialogs.length - 1]; }
  function vals() { return JSON.stringify(last().o.items.map(function (x) { return x.value; })); }
  function pick(value) { var d = last(), it = null; d.o.items.forEach(function (x) { if (x.value === value) it = x; }); assert.ok(it, 'no item ' + value + ' in ' + JSON.stringify(d.o.items.map(function (x) { return x.value; }))); d.o.onPick(it); flush(); }

  var store = S.makeStore(S.memoryLs()), lib = new L.Library(store, 'flow');
  var guide = mkGuide({ 'news.uk': ['BBC News', [prog('Headlines', -10, 20)]], 'mbc1': ['MBC 1', null], 'x.a': ['XXX Late News', [prog('Z', -5, 5)]] });
  var ch1 = live(1, { title: 'My News' }), blocked = live(2, { group: 'Adult' });
  var catalog = { get: function (id) { return id === ch1.id ? ch1 : id === blocked.id ? blocked : null; } };
  var app = { lib: lib, guide: guide, epgUrls: ['https://epg.example/x.xml'], guideLoading: false, catalog: catalog, loads: 0, changed: [], epgUndo: null,
    toast: function (m) { toasts.push(m); },
    epgAllowed: function (c) { return !!c && c.kind === 'live' && !/adult/i.test(c.group) && !!catalog.get(c.id); },
    epgProvider: function () { return 'p1'; },
    epgOpts: function () { return { guide: app.guide, allowed: app.epgAllowed, provider: app.epgProvider, hideAdult: true }; },
    loadGuide: function () { app.loads++; },
    epgMapChanged: function (reload) {
      var g = new X.Guide(app.guide);
      g.setOverrides(lib.epgMapCount() ? function (item, gg) { return EM.resolve(lib.epgMap(), gg, item, { provider: app.epgProvider, allowed: app.epgAllowed, hideAdult: true }); } : null);
      app.guide = g; app.changed.push(!!reload);
      return !!(reload && app.epgUrls.length && !app.guideLoading);
    } };
  I.setLang('en');

  // a blocked channel: one toast, no dialog
  UIX.menu(app, blocked, null); flush();
  assert.strictEqual(dialogs.length, 0); assert.deepStrictEqual(toasts, [I.t('epg.err.blocked')]);
  toasts.length = 0;

  // open: only search (no match yet), close
  var refreshed = 0;
  UIX.menu(app, ch1, function () { refreshed++; }); flush();
  assert.strictEqual(vals(), JSON.stringify(['search', 'close']));
  assert.ok(/No guide channel is matched/.test(last().o.text));
  pick('search');
  assert.strictEqual(last().kind, 'prompt');
  last().o.onDone('news'); flush();
  var res = last().o;
  assert.ok(res.items.length >= 2);
  var labels = res.items.map(function (x) { return x.label; }).join('|');
  assert.ok(/BBC News/.test(labels) && /news\.uk/.test(labels));
  assert.ok(!/XXX/.test(labels), 'adult-named guide channel not offered');
  pick('news.uk');
  var pv = last().o;
  assert.strictEqual(pv.title, 'BBC News');
  assert.ok(/Headlines/.test(pv.text) && /news\.uk/.test(pv.text));
  assert.ok(pv.items.some(function (x) { return x.value === 'use'; }) && pv.items.some(function (x) { return x.value === 'back'; }));
  assert.strictEqual(lib.epgMapCount(), 0, 'nothing is saved before the viewer says use');
  pick('use');
  assert.strictEqual(lib.epgMapCount(), 1);
  assert.strictEqual(toasts.length, 1, 'one toast: ' + JSON.stringify(toasts));
  assert.ok(/My News/.test(toasts[0]) && /BBC News/.test(toasts[0]) && !/Loading/.test(toasts[0]), 'programmes already loaded: no reload');
  assert.deepStrictEqual(app.changed, [false]);
  assert.strictEqual(refreshed, 1);
  assert.strictEqual(app.guide.nowNext(ch1, NOW).now.title, 'Headlines');
  assert.strictEqual(app.epgUndo.chId, ch1.id);
  toasts.length = 0;

  // a guide channel whose programmes are not loaded: saved, guide refresh requested, still one toast
  UIX.menu(app, ch1, null); flush();
  assert.strictEqual(vals(), JSON.stringify(['search', 'auto', 'undo', 'reset', 'close']));
  assert.ok(/Matched by you/.test(last().o.text));
  pick('search'); last().o.onDone('mbc'); flush(); pick('mbc1');
  assert.ok(/not loaded on this TV yet/.test(last().o.text) && /refreshes the guide/.test(last().o.text) && !/no programmes/.test(last().o.text), 'preview says only that they are not loaded yet');
  pick('use');
  assert.strictEqual(toasts.length, 1); assert.ok(/Loading/.test(toasts[0]));
  assert.deepStrictEqual(app.changed.slice(-1), [true], 'the guide is fetched again for the new channel');
  toasts.length = 0;

  // undo restores the earlier match: one toast
  UIX.menu(app, ch1, null); flush();
  assert.ok(/cannot be used right now/.test(last().o.text), 'saved, but its programmes are not in the guide yet: the menu says so and the automatic match is used');
  pick('undo');
  assert.deepStrictEqual(toasts, [I.t('epg.undone')]);
  assert.strictEqual(lib.epgMap().m['c:' + ch1.id].g, 'news.uk');
  toasts.length = 0;

  // back to automatic
  UIX.menu(app, ch1, null); flush(); pick('auto');
  assert.strictEqual(toasts.length, 1); assert.strictEqual(lib.epgMapCount(), 0);
  assert.strictEqual(app.guide.nowNext(ch1, NOW).now, null, 'the automatic match (none here) is back');
  toasts.length = 0;
  UIX.menu(app, ch1, null); flush(); pick('undo');
  assert.strictEqual(lib.epgMapCount(), 1, 'undo of the removal');
  toasts.length = 0;

  // no guide loaded: the search explains and offers a refresh, not a dead end
  var keep = app.guide; app.guide = new X.Guide(null);
  UIX.menu(app, ch1, null); flush(); pick('search');
  assert.strictEqual(last().kind, 'menu'); assert.ok(/No guide is loaded/.test(last().o.text));
  assert.strictEqual(vals(), JSON.stringify(['refresh', 'close']));
  pick('refresh'); assert.strictEqual(app.loads, 1);
  assert.deepStrictEqual(toasts, [I.t('epg.refreshing')], 'the refresh from the no-guide menu says so, once');
  toasts.length = 0;
  app.guide = keep;

  // reset all: asks first (safe), then one toast
  // a Kids profile never gets the reset (Health Center hides the row too)
  app.isKids = function () { return true; };
  var nd = dialogs.length; UIX.reset(app, function () {});
  assert.strictEqual(dialogs.length, nd, 'no confirmation in a Kids profile'); assert.deepStrictEqual(toasts, [I.t('epg.err.blocked')]);
  toasts.length = 0; app.isKids = function () { return false; };
  UIX.menu(app, ch1, null); flush(); pick('reset');
  assert.strictEqual(last().kind, 'confirm');
  assert.strictEqual(lib.epgMapCount(), 1, 'nothing before the confirmation');
  last().yes();
  assert.strictEqual(lib.epgMapCount(), 0); assert.deepStrictEqual(toasts, [I.t('epg.resetDone')]);
  toasts.length = 0;

  // Health Center review of a renamed guide channel: keep (one toast), and of a removed channel: remove (one toast)
  lib.epgMapSet(ch1, 'news.uk', app.epgOpts());
  app.guide = mkGuide({ 'news.uk': ['Sky News', [prog('Other', -5, 5)]] });
  var rep = app.guide && EM.report(lib.epgMap(), app.guide, function (id) { return catalog.get(id); }, { allowed: app.epgAllowed, provider: app.epgProvider, hideAdult: true });
  assert.strictEqual(rep.rows[0].state, 'renamed');
  var doneN = 0;
  UIX.review(app, rep.rows[0], function () { doneN++; }); flush();
  assert.strictEqual(vals(), JSON.stringify(['keep', 'choose', 'remove', 'close']));
  assert.ok(/now called "Sky News"/.test(last().o.text));
  pick('keep');
  assert.strictEqual(toasts.length, 1); assert.strictEqual(doneN, 1);
  assert.strictEqual(EM.resolve(lib.epgMap(), app.guide, ch1, { provider: app.epgProvider, allowed: app.epgAllowed, hideAdult: true }), 'news.uk');
  toasts.length = 0;
  // a Keep that cannot be done (the match is gone, or the renamed channel reads as adult) says so, once, and changes nothing
  UIX.review(app, { chId: 's1:l:404', state: 'renamed', title: 'X', guideName: 'a', guideCurrent: 'b' }, function () {}); flush();
  pick('keep');
  assert.deepStrictEqual(toasts, [I.t('epg.err.keep')]);
  toasts.length = 0;
  var adultRen = mkGuide({ 'news.uk': ['XXX Sky News', [prog('Other', -5, 5)]] });
  var keepG = app.guide; app.guide = adultRen;
  UIX.review(app, { chId: ch1.id, state: 'renamed', title: 'My News', guideName: 'Sky News', guideCurrent: 'XXX Sky News' }, function () {}); flush();
  pick('keep');
  assert.deepStrictEqual(toasts, [I.t('epg.err.keep')]);
  assert.strictEqual(lib.epgMap().m['c:' + ch1.id].n, 'Sky News', 'the adult-looking name was not adopted');
  app.guide = keepG; toasts.length = 0;
  // a refresh offered by the review says so, once
  var loadsBefore = app.loads;
  UIX.review(app, { chId: ch1.id, state: 'no_programmes', title: 'My News', guideName: 'Sky News', guideCurrent: 'Sky News' }, function () {}); flush();
  pick('refresh');
  assert.strictEqual(app.loads, loadsBefore + 1); assert.deepStrictEqual(toasts, [I.t('epg.refreshing')]);
  toasts.length = 0;
  lib.epgMapSet(live(7, { title: 'Gone' }), 'news.uk', { guide: app.guide, allowed: function () { return true; }, provider: app.epgProvider });
  var rep2 = EM.report(lib.epgMap(), app.guide, function (id) { return catalog.get(id); }, { allowed: app.epgAllowed, provider: app.epgProvider, hideAdult: true });
  var goneRow = rep2.rows.filter(function (r) { return r.state === 'channel_gone'; })[0];
  UIX.review(app, goneRow, function () {}); flush();
  assert.strictEqual(vals(), JSON.stringify(['remove', 'close']), 'a removed channel can only be cleaned up');
  pick('remove');
  assert.strictEqual(toasts.length, 1);
  assert.strictEqual(lib.epgMapCount(), 1);
});


/* ---------- review round: gate and adult rule at apply time, preview wording, rename after truncation, load follow-up, shared copy ---------- */

test('apply time: a saved match stops applying (and is not listed) when the gate or Hide adult begins; accept refuses an adult-looking rename', function () {
  var g = mkGuide({ 'news.uk': ['BBC News', [prog('H', -5, 30)]], 'x.1': ['XXX Night', [prog('Z', -5, 30)]] });
  var st = EM.empty(), ch = live(1), ch2 = live(2);
  assert.strictEqual(EM.set(st, ch, 'news.uk', opts(g)).ok, true);
  assert.strictEqual(EM.set(st, ch2, 'x.1', opts(g, { hideAdult: false })).ok, true, 'saved while adult was not hidden');
  var o = opts(g, { hideAdult: false });
  assert.strictEqual(EM.resolve(st, g, ch2, o), 'x.1', 'adult not hidden: applies');
  // Hide adult turned on later: the adult-named guide channel no longer applies and is not listed anywhere
  var on = opts(g, { hideAdult: true }), chans = { 's1:l:1': ch, 's1:l:2': ch2 };
  assert.strictEqual(EM.resolve(st, g, ch2, on), '');
  assert.strictEqual(EM.check(EM.get(st, ch2), g, ch2, on), 'adult_guide');
  assert.strictEqual(EM.resolve(st, g, ch2, { allowed: o.allowed, provider: o.provider }), '', 'hideAdult defaults to on');
  var rep = EM.report(st, g, function (id) { return chans[id] || null; }, on);
  assert.deepStrictEqual(rep.rows.map(function (r) { return r.chId; }), ['s1:l:1']);
  assert.strictEqual(rep.hidden, 1);
  assert.ok(!/XXX/.test(JSON.stringify(rep)), 'no adult guide name in the report');
  var gone = EM.report(st, g, function () { return null; }, on);
  assert.ok(!/XXX/.test(JSON.stringify(gone)), 'not even for a channel that left the lists');
  assert.strictEqual(EM.report(st, g, function (id) { return chans[id] || null; }, opts(g, { hideAdult: false })).rows.length, 2, 'adult not hidden: listed');
  // the channel becomes hidden / Kids-blocked after the match was saved
  assert.strictEqual(EM.resolve(st, g, ch, opts(g, { allowed: function () { return false; } })), '');
  assert.strictEqual(EM.check(EM.get(st, ch), g, ch, opts(g, { allowed: function () { return false; } })), 'blocked');
  assert.strictEqual(EM.resolve(st, g, ch, { provider: o.provider }), '', 'no gate: nothing applies (fail closed)');
  assert.strictEqual(EM.resolve(st, g, ch, o), 'news.uk', 'allowed and not adult: applies');
  var kids = EM.report(st, g, function (id) { return chans[id] || null; }, opts(g, { allowed: function () { return false; } }));
  assert.deepStrictEqual([kids.rows.length, kids.hidden], [0, 2], 'a Kids profile (nothing allowed) lists no live channel');
  // Keep on a renamed guide channel that now reads as adult
  var ren = mkGuide({ 'news.uk': ['XXX BBC News', [prog('H', -5, 30)]] });
  assert.strictEqual(EM.accept(st, ch.id, ren, { hideAdult: true }), false);
  assert.strictEqual(EM.accept(st, ch.id, ren), false, 'hiding adult is the default');
  assert.strictEqual(EM.get(st, ch).n, 'BBC News', 'nothing adopted');
  assert.strictEqual(EM.accept(st, ch.id, ren, { hideAdult: false }), true);
});

test('a very long guide name is compared after the same cleanup and cut, so it is not flagged renamed forever', function () {
  var long = new Array(40).join('Very Long Name ') + ' \u0001 end';
  var g = mkGuide({ 'l.1': [long, [prog('A', -5, 30)]] }), st = EM.empty(), ch = live(1), o = opts(g);
  assert.strictEqual(EM.set(st, ch, 'l.1', o).ok, true);
  assert.ok(EM.get(st, ch).n.length <= 100);
  assert.strictEqual(EM.check(EM.get(st, ch), g, ch, o), 'ok');
  assert.strictEqual(EM.resolve(st, g, ch, o), 'l.1');
  assert.strictEqual(EM.check(EM.get(st, ch), mkGuide({ 'l.1': [long.replace('Very', 'Quite'), [prog('A', -5, 30)]] }), ch, o), 'renamed', 'a real change is still a rename');
  // after a reload through clean() the stored name is cut the same way
  var again = EM.clean(JSON.parse(JSON.stringify(st)));
  assert.strictEqual(EM.check(EM.get(again, ch), g, ch, o), 'ok');
});

test('preview: "not loaded yet" is told apart from "known empty"; uncovered lists wanted ids the guide was not made with', function () {
  var g = mkGuide({ a: ['A', null], b: ['B', [prog('x', -5, 5)]] });
  var p = EM.preview(g, 'a', NOW, {});
  assert.deepStrictEqual([p.hasProgrammes, p.loaded], [false, false], 'a channel the saved programme set does not hold is simply not loaded');
  assert.strictEqual(EM.preview(g, 'b', NOW, {}).loaded, true);
  g.extra = ['a'];
  assert.strictEqual(EM.preview(g, 'a', NOW, {}).loaded, true, 'the download asked for it and it still has none: known empty');
  var g2 = mkGuide({ a: ['A', null] }); g2.programmes.a = [];
  assert.strictEqual(EM.preview(g2, 'a', NOW, {}).loaded, true, 'an empty programme list the guide holds');
  assert.strictEqual(EM.preview(g, 'a', NOW, { hideAdult: true }).hasProgrammes, false);
  // uncovered
  var st = EM.empty();
  EM.set(st, live(1), 'a', opts(g)); EM.set(st, live(2), 'b', opts(g));
  var g3 = mkGuide({ a: ['A', null], b: ['B', [prog('x', -5, 5)]] });
  assert.deepStrictEqual(EM.uncovered(st, g3), ['a'], 'b has programmes, a was never asked for');
  g3.extra = ['a'];
  assert.deepStrictEqual(EM.uncovered(st, g3), []);
  assert.deepStrictEqual(EM.uncovered(st, null), ['a', 'b']);
  assert.deepStrictEqual(EM.uncovered(EM.empty(), g3), []);
});

test('preview wording: only "not loaded yet" when not loaded, "no programmes" only when known empty (EN and AR, screen code)', function () {
  var vm = require('vm'), CH = require('../js/core/channels.js'), TT = require('../js/core/titles.js'), U = require('../js/core/util.js');
  var dialogs = [], queue = [];
  var ui = { menu: function (o) { dialogs.push(o); }, prompt: function (o) { dialogs.push(o); }, confirm: function () {} };
  // The screen code reads the clock (Date.now) for the preview; the test guide is built around NOW, so the sandbox clock is NOW too
  // (with the real clock this flow passed only within 30 minutes of NOW and failed on every later run).
  function FakeDate() { var a = [null].concat([].slice.call(arguments)); return a.length > 1 ? new (Function.prototype.bind.apply(Date, a))() : new Date(NOW); }
  FakeDate.now = function () { return NOW; }; FakeDate.UTC = Date.UTC; FakeDate.parse = Date.parse;
  var sandbox = { ITV: { dom: {}, ui: ui, util: U, i18n: I, screens: {}, titles: TT, channels: CH, xmltv: X, epgmap: EM }, document: {}, Date: FakeDate, setTimeout: function (fn) { queue.push(fn); return 0; }, clearTimeout: function () {}, console: console };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/ui/screen-live.js'), 'utf8'), sandbox);
  var store = S.makeStore(S.memoryLs()), lib = new L.Library(store, 'pvw'), ch = live(1);
  function run(guide, urls) {
    var app = { lib: lib, guide: guide, epgUrls: urls, toast: function () {}, epgAllowed: function () { return true; }, epgProvider: function () { return 'p1'; },
      epgOpts: function () { return { guide: guide, allowed: app.epgAllowed, provider: app.epgProvider, hideAdult: true }; }, loadGuide: function () {}, epgMapChanged: function () { return false; } };
    dialogs.length = 0; queue.length = 0;
    sandbox.ITV.epgMapUI.menu(app, ch, null);
    dialogs.pop().onPick({ value: 'search' }); queue.shift()();
    dialogs.pop().onDone('sky'); queue.shift()();
    dialogs.pop().onPick({ value: 'sky.1' }); queue.shift()();
    return dialogs.pop().text;
  }
  ['en', 'ar'].forEach(function (lang) {
    I.setLang(lang);
    var notLoaded = mkGuide({ 'sky.1': ['Sky One', null] });
    var tx = run(notLoaded, ['https://epg.example/x.xml']);
    assert.ok(tx.indexOf(I.t('epg.pv.later')) >= 0 && tx.indexOf(I.t('epg.pv.none')) < 0, lang + ': not loaded yet, never "no programmes": ' + tx);
    tx = run(notLoaded, []);
    assert.ok(tx.indexOf(I.t('epg.pv.notLoaded')) >= 0 && tx.indexOf(I.t('epg.pv.none')) < 0 && tx.indexOf(I.t('epg.pv.later')) < 0, lang + ': no link, only not loaded: ' + tx);
    var empty = mkGuide({ 'sky.1': ['Sky One', null] }); empty.extra = ['sky.1'];
    tx = run(empty, ['https://epg.example/x.xml']);
    assert.ok(tx.indexOf(I.t('epg.pv.none')) >= 0 && tx.indexOf(I.t('epg.pv.later')) < 0 && tx.indexOf(I.t('epg.pv.notLoaded')) < 0, lang + ': known empty: ' + tx);
  });
  I.setLang('en');
  assert.notStrictEqual(I.strings.en['epg.pv.notLoaded'], I.strings.ar['epg.pv.notLoaded']);
});

test('sources.loadEpg: a copy that already holds an id serves it; profiles with different matches share one copy (union recorded)', function () {
  var routes = {}, hits = 0;
  global.XMLHttpRequest = function () {};
  global.XMLHttpRequest.prototype.open = function (m, url) { this.url = url; };
  global.XMLHttpRequest.prototype.abort = function () {};
  global.XMLHttpRequest.prototype.send = function () {
    var self = this; hits++;
    setTimeout(function () { var r = routes[self.url]; if (!r) { self.onerror(); return; } self.status = 200; self.responseText = r; self.onload(); }, 1);
  };
  var SRC = require('../js/core/sources.js'), CAT = require('../js/core/catalog.js');
  var f = function (d) { return d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000'; }, n = Date.now();
  var st = f(new Date(n - 600000)), sp = f(new Date(n + 3000000));
  function pr(c) { return '<programme start="' + st + '" stop="' + sp + '" channel="' + c + '"><title>T ' + c + '</title></programme>'; }
  routes['https://epg.example/u.xml'] = '<tv><channel id="mine"><display-name>Mine</display-name></channel><channel id="pa"><display-name>Alpha</display-name></channel><channel id="pb"><display-name>Beta</display-name></channel>' + pr('mine') + pr('pa') + pr('pb') + '</tv>';
  var cat = new CAT.Catalog([{ id: 's1:l:1', sourceId: 's1', kind: 'live', title: 'Mine', group: 'G', epgId: 'mine', url: 'http://h/1.ts' }]);
  var cache = new S.Cache('epgunion' + Math.random());
  function load(extra) { return new Promise(function (resolve) { SRC.loadEpg(['https://epg.example/u.xml'], cat, cache, 3600000, function (err, guide, fromCache) { resolve({ guide: guide, fromCache: fromCache }); }, extra); }); }
  return load(['pa']).then(function (r) {
    assert.deepStrictEqual(r.guide.extra, ['pa']);
    var h0 = hits;
    return load(['pb']).then(function (r2) {
      assert.strictEqual(r2.fromCache, false, 'the second profile\'s id is new: one download');
      assert.deepStrictEqual(r2.guide.extra.sort(), ['pa', 'pb'], 'the record is the union');
      assert.ok(r2.guide.programmes.pa && r2.guide.programmes.pb, 'both profiles\' programmes are kept');
      var h1 = hits;
      return load(['pa']).then(function (r3) {
        assert.strictEqual(r3.fromCache, true, 'the first profile\'s copy was not invalidated by the second');
        return load(['pb']).then(function (r4) {
          assert.strictEqual(r4.fromCache, true);
          return load(['pa', 'pb']).then(function (r5) {
            assert.strictEqual(r5.fromCache, true); assert.strictEqual(hits, h1, 'no download on later starts or profile switches');
            assert.ok(h1 > h0);
          });
        });
      });
    });
  }).then(function () {
    // a saved copy with no record of extras but already holding the programmes serves the id (older copies)
    var c2 = new S.Cache('epgold' + Math.random()), progs = { mine: [{ start: n - 1000, stop: n + 1000, title: 'x', desc: '', category: '' }], pa: [{ start: n - 1000, stop: n + 1000, title: 'y', desc: '', category: '' }] };
    return new Promise(function (resolve) {
      c2.set('epg', { channels: { mine: { name: 'Mine' }, pa: { name: 'Alpha' } }, programmes: progs, updated: Date.now(), key: 'https://epg.example/u.xml' }, function () {
        var before = hits;
        SRC.loadEpg(['https://epg.example/u.xml'], cat, c2, 3600000, function (err, guide, fromCache) { assert.strictEqual(fromCache, true); assert.strictEqual(hits, before); resolve(); }, ['pa']);
      });
    });
  });
});

test('wiring: one follow-up guide load when a match is made during a load, memoized report, Kids hides the Health rows, adult rule re-applied', function () {
  var root = path.join(__dirname, '..');
  var app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8'), health = fs.readFileSync(path.join(root, 'js/ui/screen-health.js'), 'utf8'), live = fs.readFileSync(path.join(root, 'js/ui/screen-live.js'), 'utf8');
  var mc = app.slice(app.indexOf('app.epgMapChanged = function'), app.indexOf('function hasProgrammes(g)'));
  assert.ok(/!app\.guideLoading/.test(mc) && /app\.guideRefetch = true/.test(mc) && /P\.online\(\)/.test(mc), 'queued only while a load runs, and only online');
  var lg = app.slice(app.indexOf('function loadGuide('), app.indexOf('app.loadGuide = loadGuide'));
  var at = lg.indexOf('if (app.guideRefetch)');
  assert.ok(at > lg.indexOf('refreshScreens(true)'), 'after the finished load is applied');
  var blk = lg.slice(at);
  assert.ok(blk.indexOf('app.guideRefetch = false') < blk.indexOf('loadGuide(app.epgUrls'), 'the flag is cleared before the single follow-up: no loop');
  assert.ok(/P\.online\(\)/.test(blk) && /epgmap\.uncovered\(/.test(blk), 'never offline, only while a wanted id is still not covered');
  assert.strictEqual(blk.split('app.guideRefetch = true').length, 1, 'the follow-up never queues itself');
  // the hook and the report decide at apply time and compute the hidden map once
  var rs = app.slice(app.indexOf('app.epgResolve = function'), app.indexOf('app.epgUnresolved'));
  assert.ok(/allowed: function \(ch\) \{ return app\.epgAllowed\(ch, h\); \}/.test(rs) && /hideAdult: epgHide\(\)/.test(rs));
  assert.strictEqual((rs.match(/app\.hidden\(\)/g) || []).length, 2, 'once for the hook (per guide memo), once for the report');
  assert.ok(/epgRep = \{/.test(rs) && /c\.guide === key/.test(rs) && /c\.rev === app\.lib\.rev/.test(rs), 'report memoized per guide and library revision');
  assert.ok(/app\.epgUnresolved = function \(\) \{ return app\.lib\.epgMapCount\(\) && !app\.isKids\(\)/.test(app));
  assert.ok(/if \(app\.lib\.epgMapCount\(\) && !app\.isKids\(\)\) \{\s*out\.push\(\{ label: t\('health\.epgManual'\)/.test(health), 'Kids: no manual-matches row, no reset action');
  assert.ok(/epgmap\.accept|epgMapAccept\(row\.chId, app\.guide, app\.epgOpts\(\)\)/.test(live));
});
