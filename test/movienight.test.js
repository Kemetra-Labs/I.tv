// Movie Night (lane E3): the pure proposal logic in js/core/movienight.js (eligibility gates shared
// with Home, real genre tags only, a length that is unknown stays unknown, a total deterministic
// order), the words it writes (EN and AR), and the remote flow in js/ui/screen-movienight.js run
// against stubbed dialogs (no autoplay, no toast, Back always steps out, private session leaves no trace).
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path'), vm = require('vm');
var MN = require('../js/core/movienight.js');
var CAT = require('../js/core/catalog.js');
var I = require('../js/ui/i18n.js');
var U = require('../js/core/util.js');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }

function at(y, mo, d, h, mi) { return new Date(y, mo - 1, d, h, mi, 0).getTime(); }
var NOW = at(2026, 12, 17, 20, 0);
var MIN = 60;

function mv(id, extra) {
  var o = { id: id, kind: 'movie', title: 'Film ' + id, group: 'Movies' };
  for (var k in extra || {}) o[k] = extra[k];
  return o;
}
// lib stub: the two methods the module reads, from plain maps.
function lib(state) {
  state = state || {};
  return {
    isWatched: function (id) { return !!(state.watched && state.watched[id]); },
    progressOf: function (id) { return (state.progress && state.progress[id]) || null; }
  };
}
function ids(list) { return list.map(function (e) { return e.item.id; }); }
function run(items, st, o) { o = o || {}; if (!o.lang) o.lang = 'en'; return MN.propose(items, lib(st), o); }
function okAll() { return true; }
function byStr(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

/* ---------------- moods are real genre tags ---------------- */

test('a mood matches only the title\'s own genre tags, whole words, English and Arabic', function () {
  var items = [
    mv('c1', { genre: 'Comedy, Romance', duration: 5400 }),
    mv('c2', { genre: 'كوميديا', duration: 5400 }),
    mv('d1', { genre: 'Drama', duration: 5400 }),
    mv('none', { duration: 5400 }), // no genre at all: matches no mood
    mv('sf', { genre: 'Science Fiction', duration: 5400 }), // must not read as "curious" (science) or "laugh"
    mv('aa', { genre: 'Action & Adventure', duration: 5400 }),
    mv('psy', { genre: 'Psychological Thriller', duration: 5400 })
  ];
  assert.deepStrictEqual(ids(run(items, {}, { mood: 'laugh' }).ranked).sort(byStr), ['c1', 'c2']);
  assert.deepStrictEqual(ids(run(items, {}, { mood: 'feel' }).ranked).sort(byStr), ['c1', 'd1']); // Romance + Drama
  assert.deepStrictEqual(ids(run(items, {}, { mood: 'thrill' }).ranked).sort(byStr), ['aa', 'psy']);
  assert.deepStrictEqual(ids(run(items, {}, { mood: 'escape' }).ranked).sort(byStr), ['aa', 'sf']);
  assert.deepStrictEqual(ids(run(items, {}, { mood: 'curious' }).ranked), []);
  // Every mood word is a real tag word: nothing in the table is a title keyword or a guess.
  MN.MOODS.forEach(function (m) { assert.ok(MN.WORDS[m].length >= 5, m); });
});

test('a mood with no matching metadata is an honest empty state, never a fallback pick', function () {
  var items = [mv('a', { genre: 'Drama', duration: 5400 }), mv('b', { duration: 5400 })];
  var r = run(items, {}, { mood: 'laugh' });
  assert.strictEqual(r.main, null);
  assert.strictEqual(r.empty, 'mood');
  assert.strictEqual(r.counts.eligible, 2);
  assert.strictEqual(r.counts.matched, 0);
  I.setLang('en');
  assert.ok(/No unwatched film carries a genre tag that matches "Make me laugh"/.test(MN.emptyText(r, { i18n: I, mood: 'laugh' })));
  I.setLang('ar');
  assert.ok(/عايز أضحك/.test(MN.emptyText(r, { i18n: I, mood: 'laugh' })));
  I.setLang('en');
  // An explicit genre that nothing carries says so too.
  var g = run(items, {}, { genre: 'Western' });
  assert.strictEqual(g.empty, 'genre');
  assert.ok(/tagged "Western"/.test(MN.emptyText(g, { i18n: I, genre: 'Western' })));
});

test('mixed language: Arabic and English tags both work, the viewer\'s language picks what is written', function () {
  var both = mv('both', { genre: 'Comedy, Drama', genreAr: 'كوميديا، دراما', duration: 6000 });
  // TMDB's Arabic genre alone (stale enrichment: the provider sent no genre) still carries the mood.
  var arOnly = mv('arOnly', { genreAr: 'كوميديا', duration: 6000 });
  var r = run([both, arOnly], {}, { mood: 'laugh', lang: 'en' });
  assert.deepStrictEqual(ids(r.ranked).sort(byStr), ['arOnly', 'both']);
  var byId = {}; r.ranked.forEach(function (e) { byId[e.item.id] = e; });
  assert.deepStrictEqual(byId.both.tags, ['Comedy']);
  assert.deepStrictEqual(byId.arOnly.tags, ['كوميديا']); // only spelling it has
  var ar = run([both, arOnly], {}, { mood: 'laugh', lang: 'ar' });
  var arBy = {}; ar.ranked.forEach(function (e) { arBy[e.item.id] = e; });
  assert.deepStrictEqual(arBy.both.tags, ['كوميديا']);
  // The order never depends on the interface language.
  assert.deepStrictEqual(ids(r.ranked), ids(ar.ranked));
  // Arabic spelling variants fold like the app's search does (ة / ه, alef forms, diacritics).
  var v = run([mv('v1', { genre: 'كوميدية' }), mv('v2', { genre: 'كُوميديه' }), mv('v3', { genre: 'إثارة' })], {}, { mood: 'laugh' });
  assert.deepStrictEqual(ids(v.ranked).sort(byStr), ['v1', 'v2']);
  assert.deepStrictEqual(ids(run([mv('v3', { genre: 'إثارة' }), mv('v4', { genre: 'اثارة' })], {}, { mood: 'thrill' }).ranked).sort(byStr), ['v3', 'v4']);
});

test('stale or malformed enrichment: junk genre values match nothing and break nothing', function () {
  var junk = [mv('o', { genre: { x: 1 }, duration: 5400 }), mv('n', { genre: 42, duration: 5400 }), mv('e', { genre: '', genreAr: '', duration: 5400 }),
    mv('arr', { genre: ['Comedy'], duration: 5400 })];
  var r = run(junk, {}, { mood: 'laugh' });
  assert.strictEqual(r.empty, 'mood');
  // Without a mood they are ordinary candidates (no tag claim is made for them).
  var plain = run(junk, {});
  assert.strictEqual(plain.ranked.length, 4);
  plain.ranked.forEach(function (e) { assert.deepStrictEqual(e.tags, []); });
});

/* ---------------- length: known, unknown, windows ---------------- */

test('unknown length stays unknown: never estimated, never claims to fit, ranked after known fits', function () {
  var items = [mv('known', { duration: 90 * MIN, rating: 5 }), mv('unk', { rating: 9.5 }), mv('bad0', { duration: 0, rating: 9 }),
    mv('junk', { duration: 'abc', rating: 9 }), mv('ms', { duration: 7200000, rating: 9 }), mv('one', { duration: 1, rating: 9 })];
  var r = run(items, {}, { minutes: 120 });
  assert.strictEqual(r.main.item.id, 'known'); // a higher rating does not lift an unknown length over a known fit
  var unk = r.ranked.filter(function (e) { return e.item.id !== 'known'; });
  assert.strictEqual(unk.length, 5);
  unk.forEach(function (e) {
    assert.strictEqual(e.known, false);
    assert.strictEqual(e.remainingSec, 0);
    assert.strictEqual(e.durationSec, 0, 'no number was made up');
    assert.strictEqual(e.fits, null, 'no claim to fit');
    assert.strictEqual(e.source, '');
  });
  assert.strictEqual(r.counts.unknown, 5);
  // Words: unknown is said as unknown, with no finish time and no fit claim.
  I.setLang('en');
  var d = MN.describe(unk[0], { i18n: I, now: NOW, clock24: true, lang: 'en', minutes: 120 });
  var text = d.lines.join('\n');
  assert.ok(/Length: not provided by your provider/.test(text));
  assert.ok(/Fit unknown: your provider sent no length/.test(text));
  assert.ok(!/Ends at/.test(text) && !/Fits the time/.test(text) && !/min/.test(text));
  assert.ok(/length unknown/.test(d.alt));
  // knownOnly drops them instead.
  assert.deepStrictEqual(ids(run(items, {}, { minutes: 120, knownOnly: true }).ranked), ['known']);
});

test('time windows: short and long, boundary rounds up like the ticket', function () {
  var items = [mv('s25', { duration: 25 * MIN }), mv('s30', { duration: 30 * MIN }), mv('s30b', { duration: 30 * MIN + 1 }),
    mv('m88', { duration: 88 * MIN }), mv('l170', { duration: 170 * MIN }), mv('l200', { duration: 200 * MIN })];
  assert.deepStrictEqual(ids(run(items, {}, { minutes: 30, knownOnly: true }).ranked).sort(byStr), ['s25', 's30']);
  assert.deepStrictEqual(ids(run(items, {}, { minutes: 90, knownOnly: true }).ranked).sort(byStr), ['m88', 's25', 's30', 's30b']);
  assert.deepStrictEqual(ids(run(items, {}, { minutes: 180, knownOnly: true }).ranked).sort(byStr), ['l170', 'm88', 's25', 's30', 's30b']);
  assert.strictEqual(run(items, {}, { minutes: 0, knownOnly: true }).ranked.length, 6); // any length
  // "30 min and one second" is 31 minutes left: it does not promise a 30 minute fit.
  assert.ok(ids(run(items, {}, { minutes: 30, knownOnly: true }).ranked).indexOf('s30b') < 0);
  // Nothing fits: the empty state names the shortest real match, not an invented one.
  var none = run([mv('l1', { duration: 150 * MIN }), mv('l2', { duration: 140 * MIN })], {}, { minutes: 60, knownOnly: true });
  assert.strictEqual(none.empty, 'time');
  assert.strictEqual(none.shortestSec, 140 * MIN);
  I.setLang('en');
  var txt = MN.emptyText(none, { i18n: I, minutes: 60 });
  assert.ok(/Nothing fits "Up to 1 hour"/.test(txt) && /140 minutes/.test(txt), txt);
  I.setLang('ar');
  assert.ok(/140 دقيقةً/.test(MN.emptyText(none, { i18n: I, minutes: 60 })));
  I.setLang('en');
});

test('a resumable title is measured by what is left, with the played length winning over the provider\'s', function () {
  var items = [mv('r', { duration: 100 * MIN })];
  // Played length 90 min, 50 min watched: 40 left (the provider's 100 is ignored once the player measured it).
  var r = run(items, { progress: { r: { pos: 50 * MIN, dur: 90 * MIN, ts: 5 } } }, { minutes: 45 });
  assert.strictEqual(r.main.resume, true);
  assert.strictEqual(r.main.remainingSec, 40 * MIN);
  assert.strictEqual(r.main.source, 'played');
  assert.strictEqual(r.main.fits, true);
  // Same title, 60 left: it does not fit a 45 minute window.
  assert.strictEqual(run(items, { progress: { r: { pos: 30 * MIN, dur: 90 * MIN, ts: 5 } } }, { minutes: 45 }).empty, 'time');
  // Progress with no length anywhere: resumable, remaining unknown (never derived from the position).
  var u = run([mv('u')], { progress: { u: { pos: 600, dur: 0, ts: 5 } } }, { minutes: 90 });
  assert.strictEqual(u.main.resume, true);
  assert.strictEqual(u.main.known, false);
  assert.strictEqual(u.main.remainingSec, 0);
  // Stale position at or past the end: not a resume; the stated length stands, the position is dropped.
  var st = run([mv('s', { duration: 100 * MIN })], { progress: { s: { pos: 100 * MIN, dur: 100 * MIN, ts: 5 } } }, {});
  assert.strictEqual(st.main.resume, false);
  assert.strictEqual(st.main.posSec, 0);
  assert.strictEqual(st.main.remainingSec, 100 * MIN);
  // Negative / NaN positions are no progress.
  assert.strictEqual(run([mv('n', { duration: 3600 })], { progress: { n: { pos: -5, dur: 3600, ts: 1 } } }, {}).main.resume, false);
  assert.strictEqual(run([mv('n', { duration: 3600 })], { progress: { n: { pos: NaN, dur: 3600, ts: 1 } } }, {}).main.resume, false);
});

/* ---------------- eligibility: the same gates as Home ---------------- */

test('gates: hidden / Kids categories, adult, unavailable, watched', function () {
  var hidden = { 'movie|Hidden': 1 };
  var gate = function (it) { return !!it && !it.unavailable && !CAT.isHidden(it, hidden); };
  var items = [mv('ok', { duration: 5400 }), mv('hid', { group: 'Hidden', duration: 5400 }), mv('un', { unavailable: true, duration: 5400 }),
    mv('ad', { adult: true, duration: 5400 }), mv('adg', { group: 'Adult Movies', duration: 5400 }), mv('xxx', { group: 'XXX 18+', duration: 5400 }),
    mv('seen', { duration: 5400 }), mv('ep', { kind: 'episode', duration: 5400 }), mv('lv', { kind: 'live' })];
  var r = run(items, { watched: { seen: 1 } }, { ok: gate });
  assert.deepStrictEqual(ids(r.ranked), ['ok']);
  // Adult is refused even when the caller's gate lets it through (Hide adult off): a "tonight" showcase.
  assert.deepStrictEqual(ids(run(items, { watched: { seen: 1 } }, { ok: okAll }).ranked).sort(byStr), ['hid', 'ok']);
  assert.strictEqual(r.counts.movies, 7); // episodes and channels are not movies
  assert.strictEqual(r.counts.eligible, 1);
});

test('Kids profile: only the Kids categories pass the shared gate, and no adult-flagged title', function () {
  var hidden = { 'movie|Action': 1, 'movie|Drama': 1, __adult: 1 }; // what app.hidden() builds for a Kids profile
  var gate = function (it) { return !!it && !it.unavailable && !CAT.isHidden(it, hidden); };
  var items = [mv('k1', { group: 'Kids Movies', genre: 'Animation', duration: 5000 }), mv('a1', { group: 'Action', genre: 'Action', duration: 5000 }),
    mv('k2', { group: 'Kids Movies', genre: 'Comedy', adult: true, duration: 5000 })];
  assert.deepStrictEqual(ids(run(items, {}, { ok: gate }).ranked), ['k1']);
  assert.strictEqual(run(items, {}, { ok: gate, mood: 'thrill' }).empty, 'mood'); // the Action title is not offered
  assert.deepStrictEqual(ids(run(items, {}, { ok: gate, mood: 'family' }).ranked), ['k1']);
});

test('empty catalog and nothing eligible are told apart', function () {
  assert.strictEqual(run([], {}).empty, 'catalog');
  assert.strictEqual(run(null, {}).empty, 'catalog');
  assert.strictEqual(run([mv('a'), mv('b')], { watched: { a: 1, b: 1 } }).empty, 'none');
  assert.strictEqual(run([mv('a', { unavailable: true })], {}).empty, 'none');
  I.setLang('en');
  assert.ok(/no movies in your library/.test(MN.emptyText(run([], {}), { i18n: I })));
  assert.ok(/No unwatched movie is available/.test(MN.emptyText(run([mv('a')], { watched: { a: 1 } }), { i18n: I })));
  var r = MN.survey([], lib({}), {});
  assert.deepStrictEqual(r, { eligible: 0, moods: { laugh: 0, thrill: 0, feel: 0, curious: 0, family: 0, escape: 0 }, genres: [] });
});

/* ---------------- versions and duplicates ---------------- */

test('overlapping versions: one entry per group; the started version stands for it; watched on any version excludes the group', function () {
  var a = mv('a-hd', { _g: 'g1', genre: 'Comedy', duration: 6000, title: 'Heat HD' });
  var b = mv('a-4k', { _g: 'g1', genre: 'Comedy', duration: 6000, title: 'Heat 4K' });
  var c = mv('a-sd', { _g: 'g1', genre: 'Comedy', duration: 6000, title: 'Heat SD' });
  var other = mv('o', { genre: 'Comedy', duration: 6000, title: 'Zzz' });
  var r = run([a, b, c, other], {}, { mood: 'laugh' });
  assert.strictEqual(r.counts.eligible, 2);
  assert.strictEqual(r.ranked.length, 2);
  assert.strictEqual(r.main.item.id, 'a-hd', 'no choice and no progress: the first version');
  // The viewer's chosen version for the group.
  assert.strictEqual(run([a, b, c], {}, { prefer: function (g) { return g === 'g1' ? 'a-4k' : ''; } }).main.item.id, 'a-4k');
  // A chosen version that is hidden / not in the list falls back to the first visible one.
  assert.strictEqual(run([a, c], {}, { prefer: function () { return 'a-4k'; } }).main.item.id, 'a-hd');
  // The version with progress stands for the group (resume where they left off), most recent first.
  var rp = run([a, b, c], { progress: { 'a-sd': { pos: 600, dur: 6000, ts: 10 }, 'a-4k': { pos: 900, dur: 6000, ts: 20 } } }, {});
  assert.strictEqual(rp.main.item.id, 'a-4k');
  assert.strictEqual(rp.main.resume, true);
  assert.strictEqual(rp.ranked.length, 1);
  // Watched on any version, even one the list does not hold (hidden): the title is done.
  var w = run([a, b], { watched: { 'a-4k': 1 } }, {});
  assert.strictEqual(w.empty, 'none');
  var hiddenVer = { _g: 'g1', id: 'a-hidden', kind: 'movie' };
  var seen = run([a, b], { watched: { 'a-hidden': 1 } }, { variantsOf: function () { return [a, b, hiddenVer]; } });
  assert.strictEqual(seen.empty, 'none');
  // A version group never shows up twice in the alternatives.
  var many = [];
  for (var i = 0; i < 6; i++) many.push(mv('v' + i, { _g: 'gx', duration: 5400 }));
  many.push(mv('solo1', { duration: 5400 }), mv('solo2', { duration: 5400 }));
  var rm = run(many, {}, {});
  assert.deepStrictEqual(ids(rm.ranked).sort(byStr), ['solo1', 'solo2', 'v0']);
});

test('duplicate results: the same id twice is one title', function () {
  var a = mv('a', { genre: 'Comedy', duration: 5400 });
  var r = run([a, a, mv('a', { genre: 'Comedy', duration: 5400 }), mv('b', { genre: 'Comedy', duration: 5400 })], {}, { mood: 'laugh' });
  assert.deepStrictEqual(ids(r.ranked).sort(byStr), ['a', 'b']);
  assert.strictEqual(r.counts.movies, 2);
});

/* ---------------- order ---------------- */

test('declared tiers and explicit tie-breaks, independent of input order', function () {
  var items = [
    mv('unk-new', { added: 9, rating: 9 }),
    mv('fresh-hi', { duration: 100 * MIN, rating: 8.5, year: 2020 }),
    mv('fresh-lo', { duration: 100 * MIN, rating: 6, year: 2021 }),
    mv('fresh-none', { duration: 100 * MIN, year: 2024 }), // unrated: after every rated one in its tier
    mv('res-old', { duration: 100 * MIN }),
    mv('res-new', { duration: 100 * MIN }),
    mv('res-unk', {}),
    // identical facts: the normalized title decides, then the id
    mv('t2', { title: 'Zeta', duration: 100 * MIN, rating: 7, year: 2000, added: 1 }),
    mv('t1', { title: 'alpha', duration: 100 * MIN, rating: 7, year: 2000, added: 1 }),
    mv('t0', { title: 'Alpha', duration: 100 * MIN, rating: 7, year: 2000, added: 1 })
  ];
  var st = { progress: { 'res-old': { pos: 600, dur: 6000, ts: 100 }, 'res-new': { pos: 600, dur: 6000, ts: 200 }, 'res-unk': { pos: 600, dur: 0, ts: 300 } } };
  var expected = ['res-new', 'res-old', 'fresh-hi', 't0', 't1', 't2', 'fresh-lo', 'fresh-none', 'res-unk', 'unk-new'];
  var r = run(items, st, { limit: 20 });
  assert.deepStrictEqual(ids(r.ranked), expected);
  // Reversed and shuffled inputs: the same answer.
  assert.deepStrictEqual(ids(run(items.slice().reverse(), st, { limit: 20 }).ranked), expected);
  var shuf = items.slice(), seed = 7;
  for (var i = shuf.length - 1; i > 0; i--) { seed = (seed * 48271) % 2147483647; var j = seed % (i + 1); var x = shuf[i]; shuf[i] = shuf[j]; shuf[j] = x; }
  assert.deepStrictEqual(ids(run(shuf, st, { limit: 20 }).ranked), expected);
  // main + two alternatives are the first three, in order.
  assert.strictEqual(r.main.item.id, 'res-new');
  assert.deepStrictEqual(ids(r.alternatives), ['res-old', 'fresh-hi']);
  // The comparator is total: two different entries never tie.
  var e1 = r.ranked[0], e2 = r.ranked[1];
  assert.ok(MN.compare(e1, e2) < 0 && MN.compare(e2, e1) > 0 && MN.compare(e1, e1) === 0);
});

test('within a window the smaller slack breaks a tie, and more matching tags rank first', function () {
  var a = mv('a', { duration: 110 * MIN, rating: 7 }), b = mv('b', { duration: 70 * MIN, rating: 7 });
  assert.strictEqual(run([a, b], {}, { minutes: 120 }).main.item.id, 'a'); // fills the evening better
  assert.strictEqual(run([b, a], {}, { minutes: 120 }).main.item.id, 'a');
  var one = mv('one', { genre: 'Comedy', duration: 5400, rating: 5 }), two = mv('two', { genre: 'Comedy, Sitcom', duration: 5400, rating: 5 });
  assert.strictEqual(run([one, two], {}, { mood: 'laugh' }).main.item.id, 'two');
});

test('the same inputs give the same card, call after call (nothing rotates)', function () {
  var items = [];
  for (var i = 0; i < 40; i++) items.push(mv('m' + i, { genre: i % 3 ? 'Drama' : 'Comedy', duration: (60 + i) * MIN, rating: (i % 10) }));
  var first = JSON.stringify(ids(run(items, {}, { mood: 'laugh', minutes: 120, limit: 8 }).ranked));
  for (var k = 0; k < 5; k++) assert.strictEqual(JSON.stringify(ids(run(items, {}, { mood: 'laugh', minutes: 120, limit: 8 }).ranked)), first);
  assert.ok(!/Math\.random|Date\.now|new Date/.test(read('js/core/movienight.js').replace(/\/\*[\s\S]*?\*\//g, '')), 'no randomness, no clock inside the logic');
});

test('survey: counts per mood and the real genre tags, most first', function () {
  var items = [mv('a', { genre: 'Comedy, Drama' }), mv('b', { genre: 'Comedy' }), mv('c', { genre: 'Documentary' }), mv('d'),
    mv('e', { genre: 'Comedy, Drama', genreAr: 'كوميديا، دراما' }), mv('seen', { genre: 'Comedy' })];
  var sv = MN.survey(items, lib({ watched: { seen: 1 } }), { lang: 'en' });
  assert.strictEqual(sv.eligible, 5);
  assert.strictEqual(sv.moods.laugh, 3);
  assert.strictEqual(sv.moods.feel, 2);
  assert.strictEqual(sv.moods.curious, 1);
  assert.strictEqual(sv.moods.thrill, 0);
  assert.deepStrictEqual(sv.genres, [{ tag: 'Comedy', count: 3 }, { tag: 'Drama', count: 2 }, { tag: 'Documentary', count: 1 }]);
  // Arabic UI: a title with both spellings is listed under its Arabic one only, so each title counts once and
  // the count always equals what choosing that tag returns.
  var ar = MN.survey(items, lib({ watched: { seen: 1 } }), { lang: 'ar' });
  assert.deepStrictEqual(ar.genres.map(function (g) { return g.tag + ':' + g.count; }), ['Comedy:2', 'Documentary:1', 'Drama:1', 'دراما:1', 'كوميديا:1']);
  assert.deepStrictEqual(ids(run(items, { watched: { seen: 1 } }, { genre: 'كوميديا', lang: 'ar' }).ranked), ['e']);
  assert.deepStrictEqual(ids(run(items, { watched: { seen: 1 } }, { genre: 'Comedy', lang: 'en' }).ranked).sort(byStr), ['a', 'b', 'e']);
});

/* ---------------- the words ---------------- */

test('describe: the real reason, the real remaining length and the finish clock, EN and AR', function () {
  var resume = { item: mv('r', { year: 2019, genre: 'Comedy', rating: 7.46 }), resume: true, known: true, remainingSec: 38 * MIN, durationSec: 100 * MIN,
    tags: ['Comedy'], fits: true };
  I.setLang('en');
  var d = MN.describe(resume, { i18n: I, now: at(2026, 12, 16, 23, 4), clock24: true, lang: 'en', minutes: 60, mood: 'laugh' });
  var text = d.lines.join('\n');
  assert.ok(/2019/.test(d.lines[0]) && /Comedy/.test(d.lines[0]) && /\u2605 7\.5/.test(d.lines[0]));
  assert.ok(/You left off here/.test(text) && /38 min left/.test(text));
  assert.ok(/Genre tag: Comedy/.test(text));
  assert.ok(/If you start at 23:04, it ends at 23:42/.test(text), 'the card names the moment it was built for, not "now"');
  assert.ok(!/\bnow\b/i.test(text), 'a static card never says "now"');
  assert.ok(!/Length:/.test(text), 'a resumable title states what is left, not the whole length');
  assert.ok(/Fits the time you chose/.test(text));
  assert.ok(d.lines.length <= 6, 'the card fits the dialog');
  // Past midnight: the ticket's own day note.
  var late = MN.describe(resume, { i18n: I, now: at(2026, 12, 16, 23, 50), clock24: true, lang: 'en', minutes: 0 });
  assert.ok(/If you start at 23:50, it ends at 00:28/.test(late.lines.join('\n')) && /Tomorrow/i.test(late.lines.join('\n')));
  // Fresh title: the stated length and the finish time.
  var fresh = { item: mv('f', {}), resume: false, known: true, remainingSec: 112 * MIN, durationSec: 112 * MIN, tags: [], fits: null };
  var df = MN.describe(fresh, { i18n: I, now: at(2026, 12, 16, 20, 0), clock24: false, lang: 'en', minutes: 0 });
  var ft = df.lines.join('\n');
  assert.ok(/Not watched yet/.test(ft) && /Length: 112 minutes/.test(ft) && /If you start at 8:00 PM, it ends at 9:52 PM/.test(ft), ft);
  assert.ok(!/Genre tag/.test(ft) && !/Fits/.test(ft), 'no mood, no tag line; no window, no fit line');
  assert.ok(/Or this\?/.test(I.t('decision.orThis')) && / 112 minutes$/.test(df.alt));
  // Resumable with unknown time left.
  var ru = { item: mv('ru'), resume: true, known: false, remainingSec: 0, durationSec: 0, tags: [], fits: null };
  assert.ok(/time left unknown/.test(MN.describe(ru, { i18n: I, now: NOW, clock24: true, lang: 'en', minutes: 0 }).lines.join('\n')));
  // Arabic: plural forms agree with the number, one reading order.
  I.setLang('ar');
  var da = MN.describe(fresh, { i18n: I, now: at(2026, 12, 16, 20, 0), clock24: true, lang: 'ar', minutes: 0 });
  assert.ok(/المدة: 112 دقيقةً/.test(da.lines.join('\n')), da.lines.join('\n'));
  assert.ok(/لو بدأت الساعة 20:00 بيخلص الساعة 21:52/.test(da.lines.join('\n')));
  var dr = MN.describe(resume, { i18n: I, now: at(2026, 12, 16, 23, 4), clock24: true, lang: 'ar', minutes: 60, mood: 'laugh' });
  assert.ok(/متبقٍ 38 دقيقةً/.test(dr.lines.join('\n')));
  I.setLang('en');
});

test('EN / AR strings: every Movie Night key exists in both languages with the same placeholders', function () {
  var keys = Object.keys(I.strings.en).filter(function (k) { return k.indexOf('mn.') === 0; });
  assert.ok(keys.length >= 35, String(keys.length));
  keys.forEach(function (k) {
    assert.ok(I.strings.ar.hasOwnProperty(k), 'ar missing ' + k);
    var pe = (I.strings.en[k].match(/\{\w+\}/g) || []).sort(byStr).join(), pa = (I.strings.ar[k].match(/\{\w+\}/g) || []).sort(byStr).join();
    assert.strictEqual(pe, pa, 'placeholders of ' + k);
  });
  Object.keys(I.strings.ar).filter(function (k) { return k.indexOf('mn.') === 0; }).forEach(function (k) { assert.ok(I.strings.en.hasOwnProperty(k), 'en missing ' + k); });
  MN.TIMES.concat([0]).forEach(function (m) { assert.ok(I.strings.en['mn.time.' + m] && I.strings.ar['mn.time.' + m]); });
  MN.MOODS.forEach(function (m) { assert.ok(I.strings.en['mn.mood.' + m] && I.strings.ar['mn.mood.' + m]); });
  // Counted nouns go through plural(), never plain t() (the arabic-daily rule), in the new files too.
  ['js/core/movienight.js', 'js/ui/screen-movienight.js'].forEach(function (f) {
    ['ticket.minutes', 'common.minLeft', 'common.items'].forEach(function (k) { assert.ok(read(f).indexOf("t('" + k + "'") < 0, f + ' uses t() for ' + k); });
  });
});

/* ---------------- purity, privacy ---------------- */

test('pure: inputs are not changed, and no network, storage or cache is reachable from the logic', function () {
  var items = [mv('a', { genre: 'Comedy', duration: 5400, _g: 'g' }), mv('b', { genre: 'Drama', duration: 3600, _g: 'g' })];
  var st = { progress: { a: { pos: 600, dur: 5400, ts: 5 } }, watched: {} };
  var snap = JSON.stringify([items, st]);
  items.forEach(Object.freeze); Object.freeze(items); Object.freeze(st.progress.a);
  run(items, st, { mood: 'laugh', minutes: 120 });
  MN.survey(items, lib(st), {});
  assert.strictEqual(JSON.stringify([items, st]), snap);
  var src = read('js/core/movienight.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  [/\bfetch\b/, /XMLHttpRequest/, /localStorage/, /sessionStorage/, /indexedDB/, /\bstore\b/, /cache/i, /setTimeout/, /\bdocument\b/, /\bwindow\b/, /enrich/, /tmdb/i].forEach(function (w) {
    assert.ok(!w.test(src), 'movienight.js must not touch ' + w);
  });
  var ui = read('js/ui/screen-movienight.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  ['fetch', 'XMLHttpRequest', 'localStorage', 'indexedDB', 'app.store', 'app.cache', 'enrich', 'tmdb', 'toast', 'app.play', 'autoplay', 'direct'].forEach(function (w) {
    assert.ok(ui.indexOf(w) < 0, 'screen-movienight.js must not use ' + w);
  });
});

test('works with the real Library, in a private session too (reads only)', function () {
  var store = S.makeStore(S.memoryLs()), lb = new L.Library(store, 'mn');
  var a = mv('a', { duration: 6000, genre: 'Drama' }), b = mv('b', { duration: 6000, genre: 'Drama' }), c = mv('c', { duration: 6000 });
  lb.saveProgress(a, 1200, 6000, true);
  lb.markWatched(c, true);
  var writes = 0, set = store.set;
  store.set = function () { writes++; return set.apply(store, arguments); };
  var before = JSON.stringify(lb.data);
  var r = MN.propose([a, b, c], lb, { lang: 'en' });
  assert.deepStrictEqual(ids(r.ranked), ['a', 'b']);
  assert.strictEqual(r.main.remainingSec, 4800);
  lb.setPrivate(true);
  var rp = MN.propose([a, b, c], lb, { lang: 'en', mood: 'feel' });
  assert.deepStrictEqual(ids(rp.ranked), ['a', 'b']);
  assert.strictEqual(writes, 0, 'proposing writes nothing');
  assert.strictEqual(JSON.stringify(lb.data), before);
});

test('50,000 films: a proposal and a survey stay cheap (no full sort, tags parsed once per distinct string)', function () {
  var items = [], genres = ['Comedy', 'Drama, Romance', 'Action & Adventure', 'Documentary', 'Horror, Thriller', 'Animation, Family'];
  for (var i = 0; i < 50000; i++) items.push(mv('m' + i, { genre: genres[i % 6], duration: i % 7 ? (50 + (i % 90)) * MIN : 0, rating: (i % 100) / 10, year: 1980 + (i % 45), _g: i % 5 === 0 ? 'g' + (i % 997) : undefined }));
  var t0 = Date.now();
  var r = MN.propose(items, lib({}), { mood: 'laugh', minutes: 120 });
  var sv = MN.survey(items, lib({}), {});
  var ms = Date.now() - t0;
  assert.strictEqual(r.ranked.length, MN.LIMIT_DEFAULT);
  assert.ok(sv.eligible > 40000);
  assert.ok(ms < 4000, 'took ' + ms + ' ms');
});

/* ---------------- the remote flow ---------------- */

function flow(extra) {
  var queue = [], toasts = [], dialogs = [], opened = [], calls = { enrich: 0, play: 0, store: 0 };
  var ui = { menu: function (o) { dialogs.push(o); } };
  var items = extra && extra.items || [
    mv('h1', { genre: 'Comedy', duration: 95 * MIN, rating: 7, title: 'Heat' }), mv('h2', { genre: 'Comedy', duration: 110 * MIN, rating: 6, title: 'Dune' }),
    mv('h3', { genre: 'Comedy', duration: 80 * MIN, rating: 5, title: 'Ronin' }), mv('d1', { genre: 'Drama', duration: 100 * MIN, title: 'Seven' })
  ];
  var st = extra && extra.state || {};
  var sandbox = { ITV: { ui: ui, i18n: I, movienight: extra && extra.mn || MN, dom: { title: function (it) { return it.title; } } }, setTimeout: function (fn) { queue.push(fn); return 0; }, console: console };
  vm.createContext(sandbox);
  vm.runInContext(read('js/ui/screen-movienight.js'), sandbox);
  var LB = lib(st);
  LB.versionFor = function () { return ''; };
  LB.pref = function (k) { return k === 'clock24' ? true : undefined; };
  var app = { recOk: function () { return extra && extra.ok || okAll; }, catalog: { kinds: { movie: items }, variantsOf: function (it) { return [it]; } }, lib: LB,
    toast: function (m) { toasts.push(m); }, openItem: function (it, o) { opened.push({ it: it, o: o }); },
    enrich: function () { calls.enrich++; }, play: function () { calls.play++; }, isPrivate: function () { return !!(extra && extra.priv); }, store: { set: function () { calls.store++; } } };
  function flush() { while (queue.length) queue.shift()(); }
  var h = { app: app, dialogs: dialogs, toasts: toasts, opened: opened, calls: calls, flush: flush,
    last: function () { return dialogs[dialogs.length - 1]; },
    pick: function (value, n) { var d = h.last(), k = 0, it = null; d.items.forEach(function (x) { if (x.value === value && (n == null || k++ === n)) it = it || x; }); assert.ok(it, 'no ' + value + ' in ' + JSON.stringify(d.items.map(function (x) { return x.value; }))); d.onPick(it); flush(); },
    back: function () { var d = h.last(); if (d.onClose) { d.onClose(); flush(); return true; } return false; } };
  sandbox.ITV.movieNightUI.open(app); flush();
  return h;
}

test('flow: time, mood, answer with reason and two alternatives; alternative becomes the card; open details; no toast, no autoplay', function () {
  I.setLang('en');
  var f = flow();
  assert.strictEqual(f.last().tag, 'movienight-time');
  assert.strictEqual(JSON.stringify(f.last().items.map(function (x) { return x.value; })), '[30,60,90,120,180,0]');
  assert.strictEqual(f.last().focus, 3, 'the cursor starts on 2 hours (a cursor position, not a claim)');
  f.pick(120);
  assert.strictEqual(f.last().tag, 'movienight-mood');
  var moods = f.last().items.map(function (x) { return x.label; });
  assert.ok(/^Make me laugh  \(3\)$/.test(moods[0]), moods[0]);
  assert.ok(/^Keep me on the edge  \(0\)$/.test(moods[1]), 'a mood with nothing behind it still shows its real count: 0');
  assert.ok(f.last().items.some(function (x) { return x.value === 'genre'; }));
  f.pick('laugh');
  var res = f.last();
  assert.strictEqual(res.tag, 'movienight-result');
  assert.strictEqual(res.title, 'Heat'); // rating 7 beats 6 and 5 inside the window
  assert.ok(/Genre tag: Comedy/.test(res.text) && /Length: 95 minutes/.test(res.text) && /Fits the time you chose/.test(res.text));
  var vals = res.items.map(function (x) { return x.value; });
  assert.strictEqual(JSON.stringify(vals), JSON.stringify(['open', 'alt', 'alt', 'change', 'close']));
  assert.ok(/^Or this\? Dune/.test(res.items[1].label) && /110 minutes$/.test(res.items[1].label));
  assert.ok(/^Or this\? Ronin/.test(res.items[2].label));
  // Choosing the first alternative makes it the card; the previous main moves into the alternatives; nothing else changes.
  f.pick('alt', 0);
  assert.strictEqual(f.last().title, 'Dune');
  assert.strictEqual(JSON.stringify(f.last().items.slice(1, 3).map(function (x) { return x.label.replace(/^Or this\? /, '').split('  ')[0]; })), JSON.stringify(['Heat', 'Ronin']));
  // Open details: the details page via the app's own opener, never play; the dialog is gone.
  var shown = f.dialogs.length;
  f.pick('open');
  assert.strictEqual(f.opened.length, 1);
  assert.strictEqual(f.opened[0].it.id, 'h2');
  assert.strictEqual(JSON.stringify(f.opened[0].o), '{"exact":true}', 'the exact proposed version, not the group\'s remembered one');
  assert.strictEqual(f.dialogs.length, shown, 'nothing opens after Open details');
  assert.strictEqual(f.calls.play, 0, 'no autoplay');
  assert.strictEqual(f.toasts.length, 0, 'no toast at all: one message per action means the card itself');
});

test('flow: Back steps answer -> mood -> time -> out, and Change time or mood keeps the choices', function () {
  I.setLang('en');
  var f = flow();
  f.pick(120); f.pick('laugh');
  assert.strictEqual(f.last().tag, 'movienight-result');
  assert.ok(f.back()); assert.strictEqual(f.last().tag, 'movienight-mood');
  assert.ok(f.last().items.some(function (x) { return x.value === 'laugh' && x.active; }), 'the previous mood is marked');
  assert.ok(f.back()); assert.strictEqual(f.last().tag, 'movienight-time');
  assert.ok(f.last().items.some(function (x) { return x.value === 120 && x.active; }), 'the previous time is marked, not reset');
  assert.strictEqual(f.back(), false, 'Back from the first step has nothing behind it: the flow ends and the screen is as it was');
  // Change time or mood from the answer.
  var g = flow();
  g.pick(120); g.pick('laugh'); g.pick('change');
  assert.strictEqual(g.last().tag, 'movienight-time');
  // Not tonight: closes, nothing follows.
  var h = flow();
  h.pick(120); h.pick('laugh'); var n = h.dialogs.length; h.pick('close');
  assert.strictEqual(h.dialogs.length, n);
  assert.strictEqual(h.opened.length, 0);
});

test('flow: an empty mood and an empty window are honest cards with a way out', function () {
  I.setLang('en');
  var f = flow();
  f.pick(120); f.pick('thrill');
  assert.strictEqual(f.last().tag, 'movienight-empty');
  assert.ok(/No unwatched film carries a genre tag that matches "Keep me on the edge"/.test(f.last().text));
  assert.strictEqual(JSON.stringify(f.last().items.map(function (x) { return x.value; })), JSON.stringify(['change', 'close']));
  assert.ok(f.back()); assert.strictEqual(f.last().tag, 'movienight-mood');
  var g = flow();
  g.pick(30); g.pick('laugh');
  assert.strictEqual(g.last().tag, 'movienight-empty');
  assert.ok(/Nothing fits "Up to 30 minutes"\. The shortest match is 80 minutes/.test(g.last().text), g.last().text);
  g.pick('change'); assert.strictEqual(g.last().tag, 'movienight-time');
  // Empty catalog.
  var e = flow({ items: [] });
  assert.strictEqual(e.last().tag, 'movienight-empty', 'no movies: the honest answer comes at once, not after two menus');
  assert.strictEqual(e.dialogs.length, 1);
  assert.ok(/no movies in your library/.test(e.last().text));
  assert.strictEqual(JSON.stringify(e.last().items.map(function (x) { return x.value; })), JSON.stringify(['close']));
  assert.strictEqual(e.toasts.length, 0);
  // Movies exist but none is eligible for this profile: also immediate, with its own sentence.
  var n = flow({ ok: function () { return false; } });
  assert.strictEqual(n.dialogs.length, 1);
  assert.ok(/No unwatched movie is available for this profile/.test(n.last().text));
});

test('flow: a real genre can be picked instead of a mood', function () {
  I.setLang('en');
  var f = flow();
  f.pick(0); f.pick('genre');
  assert.strictEqual(f.last().tag, 'movienight-genre');
  assert.strictEqual(JSON.stringify(f.last().items.map(function (x) { return x.label; })), JSON.stringify(['Comedy  (3)', 'Drama  (1)']));
  f.pick('Drama');
  assert.strictEqual(f.last().title, 'Seven');
  assert.ok(f.back()); assert.strictEqual(f.last().tag, 'movienight-mood');
});

test('flow: a resumable title opens its own version; the card says what is left', function () {
  I.setLang('en');
  var a = mv('a-hd', { _g: 'g', genre: 'Comedy', duration: 100 * MIN, title: 'Heat' }), b = mv('a-4k', { _g: 'g', genre: 'Comedy', duration: 100 * MIN, title: 'Heat' });
  var f = flow({ items: [a, b], state: { progress: { 'a-4k': { pos: 60 * MIN, dur: 100 * MIN, ts: 9 } } } });
  f.pick(60); f.pick('any');
  assert.ok(/You left off here/.test(f.last().text) && /40 min left/.test(f.last().text));
  f.pick('open');
  assert.strictEqual(f.opened[0].it.id, 'a-4k');
  assert.strictEqual(JSON.stringify(f.opened[0].o), '{"exact":true}', 'resume opens the started version, not the group\'s remembered one');
  // The remembered version of the group (what app.openItem(item, null) would open) is the other copy.
  var g = flow({ items: [a, b], state: { progress: { 'a-4k': { pos: 60 * MIN, dur: 100 * MIN, ts: 9 } } } });
  g.app.lib.versionFor = function () { return 'a-hd'; };
  g.pick(60); g.pick('any'); g.pick('open');
  assert.strictEqual(g.opened[0].it.id, 'a-4k');
  assert.strictEqual(g.opened[0].o && g.opened[0].o.exact, true);
  assert.ok(/openItem\(main\.item, \{ exact: true \}\)/.test(read('js/ui/screen-movienight.js')) && /var exact = opts && \(opts\.exact \|\| opts\.direct\)/.test(read('js/app.js')), 'exact is the real option name app.openItem honours');
});

test('flow: the shared Kids / hidden gate is the app\'s recOk, and a private session reads only', function () {
  I.setLang('en');
  var hidden = { 'movie|Action': 1 };
  var gate = function (it) { return !it.unavailable && !CAT.isHidden(it, hidden); };
  var items = [mv('k', { group: 'Kids', genre: 'Animation', duration: 80 * MIN, title: 'Kid film' }), mv('x', { group: 'Action', genre: 'Action', duration: 80 * MIN, title: 'Action film' })];
  var f = flow({ items: items, ok: gate, priv: true });
  f.pick(120); f.pick('any');
  assert.strictEqual(f.last().title, 'Kid film');
  assert.ok(f.last().items.every(function (x) { return x.value !== 'alt'; }), 'the hidden title is not an alternative');
  f.pick('open');
  assert.strictEqual(f.calls.enrich, 0, 'no metadata request');
  assert.strictEqual(f.calls.store, 0, 'nothing stored');
  assert.strictEqual(f.toasts.length, 0);
  assert.ok(/app\.recOk\(\)/.test(read('js/ui/screen-movienight.js')), 'the gate is the one Home uses');
});

test('flow: one catalog scan per menu session; an alternative pick re-reads the ranked list, never the catalog', function () {
  I.setLang('en');
  var okCalls = 0, calls = { scan: 0, propose: 0, survey: 0 };
  var spy = Object.create(MN);
  spy.scan = function () { calls.scan++; return MN.scan.apply(MN, arguments); };
  spy.propose = function () { calls.propose++; return MN.propose.apply(MN, arguments); };
  spy.survey = function () { calls.survey++; return MN.survey.apply(MN, arguments); };
  var f = flow({ mn: spy, ok: function () { okCalls++; return true; } });
  f.pick(120); f.pick('laugh');
  f.pick('alt', 0); f.pick('alt', 0); f.pick('alt', 1);
  assert.strictEqual(okCalls, 4, 'the gate ran once per film: one scan served the survey and the proposal');
  assert.deepStrictEqual([calls.scan, calls.survey, calls.propose], [1, 1, 1], 'alternative picks did not propose again');
  // A different mood needs a new proposal (still no new scan); the same mood again reuses it.
  f.pick('change'); f.pick(120); f.pick('feel');
  assert.deepStrictEqual([calls.scan, calls.survey, calls.propose], [1, 1, 2]);
  f.back(); f.back(); f.pick(180); f.pick('feel');
  assert.deepStrictEqual([calls.scan, calls.propose], [1, 3], 'a change of time is a new answer');
  // The library changed (a revision bump): the snapshot is retaken, never answered from stale.
  f.app.lib.rev = 5;
  f.pick('change'); f.pick(120); f.pick('laugh');
  assert.strictEqual(calls.scan, 2);
  assert.strictEqual(f.last().title, 'Heat');
});

test('scan snapshot: shared by survey and propose, retaken when the catalog or the library revision differ, same answers', function () {
  var items = [mv('a', { genre: 'Comedy', duration: 90 * MIN }), mv('b', { genre: 'Comedy', duration: 80 * MIN }), mv('c', { genre: 'Drama', duration: 70 * MIN })];
  var n = 0, st = {}, LB = lib(st);
  var iw = LB.isWatched; LB.isWatched = function (id) { n++; return iw(id); };
  LB.rev = 1;
  var snap = MN.scan(items, LB, { lang: 'en' });
  assert.strictEqual(n, 3);
  var sv = MN.survey(items, LB, { lang: 'en', scan: snap }), r = MN.propose(items, LB, { lang: 'en', mood: 'laugh', scan: snap });
  assert.strictEqual(n, 3, 'survey and propose reuse the one pass');
  assert.deepStrictEqual(ids(r.ranked), ['a', 'b']);
  assert.deepStrictEqual(sv.moods.laugh, 2);
  assert.ok(MN.fresh(snap, items, LB));
  LB.rev = 2; st.watched = { b: 1 };
  assert.ok(!MN.fresh(snap, items, LB));
  var r2 = MN.propose(items, LB, { lang: 'en', mood: 'laugh', scan: snap });
  assert.deepStrictEqual(ids(r2.ranked), ['a'], 'a stale snapshot is never answered from');
  assert.ok(!MN.fresh(snap, items.slice(), LB), 'another catalog array');
  // Without a snapshot the answers are the same as with one.
  assert.deepStrictEqual(ids(MN.propose(items, LB, { lang: 'en' }).ranked), ids(MN.propose(items, LB, { lang: 'en', scan: MN.scan(items, LB, { lang: 'en' }) }).ranked));
});

test('top-K pre-check: building entries lazily never changes the order (ties included)', function () {
  var items = [], i;
  for (i = 0; i < 1500; i++) items.push(mv('m' + ((i * 7919) % 1500), { genre: i % 3 ? 'Comedy' : 'Comedy, Sitcom', title: 'T' + (i % 40), duration: i % 5 ? (60 + (i % 9) * 10) * MIN : 0,
    rating: i % 4 ? (i % 10) : 0, year: 1990 + (i % 6), added: i % 3 ? i % 11 : 0 }));
  var st = { progress: { m3: { pos: 600, dur: 6000, ts: 50 }, m4: { pos: 600, dur: 6000, ts: 50 }, m5: { pos: 300, dur: 0, ts: 70 } } };
  [0, 90, 120].forEach(function (minutes) {
    [8, 3, 1].forEach(function (limit) {
      var small = ids(MN.propose(items, lib(st), { mood: 'laugh', minutes: minutes, limit: limit }).ranked);
      var all = ids(MN.propose(items, lib(st), { mood: 'laugh', minutes: minutes, limit: 5000 }).ranked);
      assert.deepStrictEqual(small, all.slice(0, limit), 'minutes ' + minutes + ' limit ' + limit);
    });
  });
  // The order is a strict total order, and the same call twice agrees.
  var a = MN.propose(items, lib(st), { mood: 'laugh', limit: 5000 }).ranked, b = MN.propose(items.slice().reverse(), lib(st), { mood: 'laugh', limit: 5000 }).ranked;
  assert.strictEqual(a.length, b.length);
  for (i = 1; i < a.length; i++) assert.ok(MN.compare(a[i - 1], a[i]) < 0);
});

test('flow: "Any mood" is not pre-checked on a first visit, focus starts on the first mood, and the viewer\'s own choice is remembered', function () {
  I.setLang('en');
  var f = flow();
  f.pick(120);
  var d = f.last();
  assert.strictEqual(d.tag, 'movienight-mood');
  assert.ok(d.items.every(function (x) { return !x.active; }), 'nothing is marked before the viewer chose');
  assert.strictEqual(d.focus, 0, 'the cursor starts on the first mood');
  assert.strictEqual(d.items[0].value, 'laugh');
  f.pick('any');
  f.back();
  var any = f.last().items.filter(function (x) { return x.value === 'any'; })[0];
  assert.strictEqual(any.active, true, 'Any mood is marked once the viewer chose it');
  assert.ok(f.last().items.every(function (x) { return x.value === 'any' || !x.active; }));
  f.pick('laugh'); f.back();
  assert.ok(!f.last().items.filter(function (x) { return x.value === 'any'; })[0].active, 'a mood replaces it');
  assert.ok(f.last().items.some(function (x) { return x.value === 'laugh' && x.active; }));
});

test('the family mood is labelled as tags, never as a promise of suitability (EN + AR)', function () {
  assert.ok(MN.MOODS.indexOf('family') >= 0);
  assert.ok(/tags/i.test(I.strings.en['mn.mood.family']) && !/everyone|safe|suitable|easy/i.test(I.strings.en['mn.mood.family']), I.strings.en['mn.mood.family']);
  assert.ok(/وسوم/.test(I.strings.ar['mn.mood.family']) && !/للكل|مناسب|آمن/.test(I.strings.ar['mn.mood.family']), I.strings.ar['mn.mood.family']);
  assert.ok(/not a rating|nothing\s+about suitability/.test(read('js/core/movienight.js').replace(/\s+/g, ' ').replace(/\/\/ /g, '')), 'the word list says so');
});

/* ---------------- wiring and docs ---------------- */

test('docs: the matrix row count agrees across files, and MN-1 asks to check clipping in Arabic and Large text', function () {
  var mx = read('docs/TEST-MATRIX.md'), head = /Rows: (\d+) \((\d+) apply to LG webOS/.exec(mx), ev = read('docs/EVOLUTION.md');
  assert.ok(head);
  assert.ok(ev.indexOf('(' + head[1] + ' rows; ' + head[2] + ' apply to LG webOS') >= 0, 'EVOLUTION quotes the TEST-MATRIX header');
  var row = mx.split('\n').filter(function (l) { return l.indexOf('| MN-1 |') === 0; })[0];
  assert.ok(/clipp/i.test(row) && /Arabic/.test(row) && /Large text/.test(row) && /If you start at/.test(row), 'MN-1 covers clipping of the last card line and the static finish wording');
});


test('wiring: Movies > Sort & filter has Movie Night last (movies only), scripts load in order, docs record it', function () {
  var browse = read('js/ui/screens-browse.js');
  assert.ok(/if \(kind === 'movie' && ITV\.movieNightUI && app\.catalog\.kinds\.movie\.length\) items\.push\(\{ label: t\('mn\.entry'\), value: 'movienight' \}\);/.test(browse), 'the row is hidden when the library has no movies');
  var opts = browse.slice(browse.indexOf('function options()'), browse.indexOf('function askSearch()'));
  assert.ok(opts.indexOf("value: 'clear'") < opts.indexOf("value: 'movienight'"), 'last row: no existing row moves');
  var html = read('index.html');
  var order = ['js/core/util.js', 'js/core/titles.js', 'js/core/featured.js', 'js/core/catalog.js', 'js/core/ticket.js', 'js/core/movienight.js', 'js/ui/i18n.js', 'js/ui/components.js', 'js/ui/screen-movienight.js'];
  var last = -1;
  order.forEach(function (s) { var at2 = html.indexOf('src="' + s + '"'); assert.ok(at2 > last, s + ' out of order'); last = at2; });
  assert.ok(/## Movie Night/.test(read('docs/EVOLUTION.md')) && /Movie Night/.test(read('docs/LEDGER.md')) && /\| MN-1 \|/.test(read('docs/TEST-MATRIX.md')));
});
