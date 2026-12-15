// Round 7: Sports Center data (js/core/sports.js): bounded EN/AR sport detection, live/upcoming split,
// day grouping and chips only for sports present in the guide.
var assert = require('assert');
var test = require('node:test');
var SP = require('../js/core/sports.js');

var H = 3600000, NOW = new Date(2026, 5, 10, 18, 0, 0).getTime();
function p(title, cat, from, to) { return { title: title, category: cat || '', start: NOW + from * H, stop: NOW + to * H }; }

test('sport detection from category and title, English and Arabic', function () {
  assert.strictEqual(SP.classify(p('Arsenal v Chelsea', 'Football')), 'football');
  assert.strictEqual(SP.classify(p('Premier League Live')), 'football');
  assert.strictEqual(SP.classify(p('NFL: Bears at Packers')), 'usfootball');
  assert.strictEqual(SP.classify(p('American Football Tonight')), 'usfootball');
  assert.strictEqual(SP.classify(p('NBA Finals')), 'basketball');
  assert.strictEqual(SP.classify(p('Wimbledon Highlights')), 'tennis');
  assert.strictEqual(SP.classify(p('Formula 1: Monaco Grand Prix')), 'motorsport');
  assert.strictEqual(SP.classify(p('UFC Fight Night')), 'fight');
  assert.strictEqual(SP.classify(p('مباراة كرة القدم: الهلال والنصر')), 'football');
  assert.strictEqual(SP.classify(p('نهائي كرة السلة')), 'basketball');
  assert.strictEqual(SP.classify(p('بطولة التنس')), 'tennis');
  assert.strictEqual(SP.classify(p('ملاكمة: نزال العام')), 'fight');
  assert.strictEqual(SP.classify(p('Rugby World Cup Final')), 'rugby');
  assert.strictEqual(SP.classify(p('الدوري الأمريكي لكرة السلة')), 'basketball');
  assert.strictEqual(SP.classify(p('Weekend Review', 'Sports')), 'other');  // generic word in <category>
  assert.strictEqual(SP.classify(p('Weekend Review', 'رياضة')), 'other');
});

test('negative cases: no sport words, generic words in titles, non-sports categories', function () {
  assert.strictEqual(SP.classify(p('Cooking Show', 'Lifestyle')), '');
  assert.strictEqual(SP.classify(p('Alien vs Predator', 'Movie')), '');   // "vs" in a title is not sport
  assert.strictEqual(SP.classify(p('Sports Bar Comedy', 'Comedy')), '');  // generic word only counts in <category>
  assert.strictEqual(SP.classify(p('كرة الثلج', 'دراما')), '');            // "ball" alone is not a sport
  assert.strictEqual(SP.classify(p('تنسيق الحدائق')), '');                // 'tennis' inside another word
  assert.strictEqual(SP.classify(p('الدوري الاسترالي للطهي')), '');        // 'rally' inside 'Australian'
  assert.strictEqual(SP.classify(null), '');
  // On a sports channel every programme counts (an unnamed sport).
  assert.strictEqual(SP.classify(p('Studio Talk'), true), 'other');
});

test('collect: live now vs next 24 hours, one read per guide feed, sport filter, counts', function () {
  var sportsCh = { id: 'a', num: 1 }, general = { id: 'b', num: 2 }, dup = { id: 'c', num: 3 };
  var lists = {
    a: [p('Arsenal v Chelsea', 'Football', -0.5, 1), p('Studio Talk', '', 1, 2), p('NBA Night', '', 3, 5), p('Old match', 'Football', -3, -2), p('Far away', 'Football', 30, 31)],
    b: [p('Cooking', 'Lifestyle', -0.2, 0.8), p('Matchday', 'Football', 2, 3)]
  };
  var chans = [{ ch: sportsCh, sports: true }, { ch: general, sports: false }, { ch: dup, sports: true }];
  var keyOf = function (ch) { return ch.id === 'c' ? { key: 'a', list: lists.a } : { key: ch.id, list: lists[ch.id] }; };
  var d = SP.collect(chans, keyOf, { now: NOW });
  assert.deepStrictEqual(d.live.map(function (e) { return e.prog.title + '|' + e.sport; }), ['Arsenal v Chelsea|football']);
  assert.deepStrictEqual(d.upcoming.map(function (e) { return e.prog.title + '|' + e.sport; }), ['Studio Talk|other', 'Matchday|football', 'NBA Night|basketball']);
  assert.deepStrictEqual(d.counts, { football: 2, other: 1, basketball: 1 });
  var only = SP.collect(chans, keyOf, { now: NOW, sport: 'football' });
  assert.deepStrictEqual(only.upcoming.map(function (e) { return e.prog.title; }), ['Matchday']);
  assert.deepStrictEqual(only.counts, d.counts); // counts are for every sport (the chips)
  assert.deepStrictEqual(SP.chips(d.counts).map(function (x) { return x.sport; }), ['football', 'basketball', 'other']);
  assert.deepStrictEqual(SP.chips({}), []);
});

test('upcoming grouped by the local day', function () {
  var late = new Date(2026, 5, 10, 23, 0, 0).getTime();
  var e = [{ prog: { start: late + 0.5 * H } }, { prog: { start: late + 2 * H } }, { prog: { start: late + 20 * H } }];
  var g = SP.byDay(e, late);
  assert.deepStrictEqual(g.map(function (x) { return x.day + ':' + x.items.length; }), ['0:1', '1:2']);
});
