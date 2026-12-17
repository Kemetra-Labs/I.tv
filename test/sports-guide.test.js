// Lane I1: My teams & programmes (js/core/sportsguide.js) and its wiring: conservative whole-word matching in English
// and Arabic, confidence labels, ambiguous / same-name / country / sport cases, the local-day and DST boundaries,
// stale or missing guides, duplicate channels, corrections, reminders, hostile saved data, per-profile storage, privacy
// walls and the docs. The clock is injected everywhere (nothing reads the real one); the zone is fixed below.
process.env.TZ = 'America/New_York';
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path'), cp = require('child_process');
var SG = require('../js/core/sportsguide.js');
var SP = require('../js/core/sports.js');
var U = require('../js/core/util.js');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');
var T = require('../js/core/transfer.js');
var CAT = require('../js/core/catalog.js');
var CH = require('../js/core/channels.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }
function at(y, mo, d, h, mi, s) { return new Date(y, mo - 1, d, h || 0, mi || 0, s || 0).getTime(); }
var H = 3600000, NOW = at(2026, 6, 10, 18, 0);

/* ---------------- a small world ---------------- */
function prog(title, start, stop, extra) { var p = { title: title, start: start, stop: stop, category: '', desc: '' }; for (var k in (extra || {})) p[k] = extra[k]; return p; }
// feeds: {feedKey: [programmes]}; channels: [{id, feed, sports, num, sourceId}] -> builder options.
function world(feeds, chans, o) {
  var byId = {}, list = chans.map(function (c) { var ch = { id: c.id, title: c.title || c.id, num: c.num || 0, sourceId: c.sourceId || 's1', kind: 'live' }; byId[c.id] = c; return { ch: ch, sports: !!c.sports }; });
  var opts = { channels: list, listOf: function (ch) { var f = byId[ch.id].feed; return f ? { key: f, list: feeds[f] || [] } : null; }, now: NOW, day: 0 };
  for (var k in (o || {})) opts[k] = o[k];
  return opts;
}
function run(names, feeds, chans, o) {
  var opts = world(feeds, chans, o);
  opts.entries = SG.entries({ e: names.map(function (n) { return { n: n }; }) }); opts.prefs = (o && o.prefs) || { x: [], c: [] };
  return SG.build(opts);
}
function one(name, title, extra, onSports) {
  var res = run([name], { f: [prog(title, NOW + H, NOW + 2 * H, extra)] }, [{ id: 'c1', feed: 'f', sports: onSports }]);
  var r = res.rows.concat(res.maybe)[0];
  return r ? { level: r.level, why: r.why, where: res.rows.length ? 'rows' : 'maybe' } : null;
}

test('classify: short, general and ambiguous names are weak; curated names are known; plain names are normal', function () {
  function w(n) { var c = SG.classify(n); return c ? c.weak + (c.group ? '|' + c.group.id : '') : null; }
  assert.strictEqual(w('AB'), 'short'); assert.strictEqual(w('12'), 'short'); assert.strictEqual(w('  '), null); assert.strictEqual(w('!!!'), null);
  assert.strictEqual(w('News'), 'generic'); assert.strictEqual(w('The League'), 'generic'); assert.strictEqual(w('أخبار'), 'generic'); assert.strictEqual(w('كرة القدم'), 'generic');
  assert.strictEqual(w('Al Ahly'), 'ambiguous'); assert.strictEqual(w('Al-Ahli'), 'ambiguous'); assert.strictEqual(w('الأهلي'), 'ambiguous'); assert.strictEqual(w('نادي الهلال'), 'ambiguous');
  assert.strictEqual(w('United'), 'ambiguous'); assert.strictEqual(w('Real'), 'ambiguous'); assert.strictEqual(w('City FC'), 'ambiguous');
  assert.strictEqual(w('Arsenal'), '|arsenal'); assert.strictEqual(w('ارسنال'), '|arsenal'); assert.strictEqual(w('Man Utd'), '|manutd'); assert.strictEqual(w('مانشستر يونايتد'), '|manutd');
  assert.strictEqual(w('Premier League'), '|premier'); assert.strictEqual(w('الدوري الإنجليزي'), '|premier'); assert.strictEqual(w('الأهلي المصري'), '|ahly-eg');
  assert.strictEqual(w('Friends'), ''); assert.strictEqual(w('Ali Baba'), ''); assert.strictEqual(w('كلام نواعم'), '');
  assert.strictEqual(w('Hilal Studios'), '', 'two words: not a bare club name');
});

test('whole words only: a name is never found inside another word, in English or Arabic', function () {
  assert.strictEqual(one('Alibaba', 'Alibaba and the Forty Thieves').level, 'exact');
  assert.strictEqual(one('Alibaba', 'Alibabas Resurrection'), null, 'a name is not inside a longer word');
  assert.strictEqual(one('Ali', 'Alien Resurrection'), null, '"ali" is not inside "Alien"');
  assert.strictEqual(one('Friends', 'Friendship Day'), null);
  assert.strictEqual(one('Friends', 'Friends: The Reunion').level, 'exact');
  assert.strictEqual(one('Dune', 'Dunes of the Sahara'), null);
  assert.strictEqual(one('Dune', 'Dune (2021)').level, 'exact', 'punctuation does not matter');
  assert.strictEqual(one('Dune', 'dune').level, 'exact', 'case does not matter');
  assert.strictEqual(one('Café', 'Cafe Society').level, 'exact', 'Latin accents fold');
  assert.strictEqual(one('Salah', 'Salahuddin'), null);
  // Arabic: letter variants, ta marbuta and the article fold; a longer word never matches.
  assert.strictEqual(one('إسماعيلي', 'مباراة الإسماعيلي والمصري', { category: 'كرة القدم' }).level, 'exact', 'alef variants and the article');
  assert.strictEqual(one('مدرسة', 'مدرسه المشاغبين').level, 'exact', 'ta marbuta and ha');
  assert.strictEqual(one('الزمالك', 'الأهلي والزمالك', { category: 'كرة القدم' }).level, 'exact', 'the conjunction + article: wal-');
  assert.strictEqual(one('زمالك', 'مباراة الزمالكاوي'), null, 'a longer word is not the name');
  assert.strictEqual(one('كلام', 'كلام نواعم').level, 'exact');
  assert.strictEqual(one('نواعم', 'كلامنواعم'), null);
});

test('confidence: exact, alias, unknown; aliases cross scripts and spellings', function () {
  assert.deepStrictEqual(one('Arsenal', 'Arsenal v Chelsea', { category: 'Football' }), { level: 'exact', why: '', where: 'rows' });
  assert.strictEqual(one('Man Utd', 'Manchester United v Chelsea', { category: 'Football' }).level, 'alias');
  assert.strictEqual(one('مانشستر يونايتد', 'Manchester United v Arsenal', { category: 'Football' }).level, 'alias');
  assert.strictEqual(one('Spurs', 'Tottenham Hotspur v Everton', { category: 'Football' }).level, 'alias');
  assert.strictEqual(one('Champions League', 'UEFA Champions League: Group stage', { category: 'Football' }).level, 'exact');
  assert.strictEqual(one('دوري ابطال اوروبا', 'Champions League Live', { category: 'Football' }).level, 'alias');
  assert.strictEqual(one('Formula 1', 'Formula 1: Monaco Grand Prix').level, 'exact', 'Formula 1 names its own sport');
  assert.strictEqual(one('NBA', 'NBA Finals Game 4').level, 'exact');
  // The name is not found at all: nothing, never a guess.
  assert.strictEqual(one('Arsenal', 'Chelsea v Spurs', { category: 'Football' }), null);
  assert.strictEqual(one('Man Utd', 'Manchester City v Liverpool', { category: 'Football' }), null, 'a different club is never an alias');
});

test('ambiguous names: a bare "Al Ahly" / "الأهلي" is never matched for sure; the qualified name is', function () {
  assert.deepStrictEqual(one('Al Ahly', 'Al Ahly v Zamalek', { category: 'Football' }), { level: 'unknown', why: 'ambiguous', where: 'maybe' });
  assert.deepStrictEqual(one('الأهلي', 'مباراة الأهلي والزمالك', { category: 'كرة القدم' }), { level: 'unknown', why: 'ambiguous', where: 'maybe' });
  assert.deepStrictEqual(one('Al Hilal', 'Al-Hilal v Al-Nassr', { category: 'Football' }), { level: 'unknown', why: 'ambiguous', where: 'maybe' });
  assert.deepStrictEqual(one('United', 'United v City', { category: 'Football' }), { level: 'unknown', why: 'ambiguous', where: 'maybe' });
  assert.deepStrictEqual(one('الأهلي المصري', 'الأهلي المصري × الزمالك', { category: 'كرة القدم' }), { level: 'exact', why: '', where: 'rows' });
  assert.strictEqual(one('الأهلي المصري', 'الأهلي × الزمالك', { category: 'كرة القدم' }), null, 'the unqualified title is not guessed to be the qualified club');
  assert.deepStrictEqual(one('AB', 'AB Show'), { level: 'unknown', why: 'short', where: 'maybe' });
  assert.deepStrictEqual(one('News', 'Evening News'), { level: 'unknown', why: 'generic', where: 'maybe' });
  assert.deepStrictEqual(one('أخبار', 'نشرة أخبار الصباح'), { level: 'unknown', why: 'generic', where: 'maybe' });
});

test('same name in two sports, and a name with no sports evidence, is unknown', function () {
  assert.deepStrictEqual(one('Real Madrid', 'Real Madrid v Barcelona', { category: 'Football' }), { level: 'exact', why: '', where: 'rows' });
  assert.deepStrictEqual(one('Real Madrid', 'Real Madrid v Barcelona', { category: 'Basketball' }), { level: 'unknown', why: 'sport', where: 'maybe' }, 'the basketball club of the same name');
  assert.deepStrictEqual(one('Barcelona', 'Barcelona: A City Guide', { category: 'Travel' }), { level: 'unknown', why: 'nosport', where: 'maybe' }, 'a city documentary');
  assert.deepStrictEqual(one('Barcelona', 'Barcelona v Sevilla', { category: 'Documentary' }), { level: 'unknown', why: 'nosport', where: 'maybe' });
  assert.deepStrictEqual(one('Barcelona', 'Barcelona v Sevilla', {}, true), { level: 'unknown', why: 'nosport', where: 'maybe' }, 'a sports channel alone is not evidence that a club name is the club');
  assert.deepStrictEqual(one('Barcelona', 'Barcelona v Sevilla'), { level: 'unknown', why: 'nosport', where: 'maybe' }, 'no category, no sports channel');
  assert.deepStrictEqual(one('Formula 1', 'Formula 1 Fantasy Show', { category: 'Gaming' }), { level: 'unknown', why: 'nosport', where: 'maybe' }, 'a gaming show that names the sport');
  assert.strictEqual(one('World Cup', 'Rugby World Cup Final').level, 'unknown', 'a rugby World Cup is not the football one');
  assert.strictEqual(one('World Cup', 'Rugby World Cup Final').why, 'sport');
  assert.strictEqual(one('World Cup', 'FIFA World Cup: Semi-final', { category: 'Football' }).level, 'exact');
});

test('same name in two countries: another country or confederation in the title is unknown', function () {
  assert.deepStrictEqual(one('Premier League', 'Premier League: Arsenal v Spurs', { category: 'Football' }), { level: 'exact', why: '', where: 'rows' });
  assert.deepStrictEqual(one('Premier League', 'English Premier League Review', { category: 'Football' }), { level: 'exact', why: '', where: 'rows' });
  assert.deepStrictEqual(one('Premier League', 'Russian Premier League: Spartak v Zenit', { category: 'Football' }), { level: 'unknown', why: 'country', where: 'maybe' });
  assert.deepStrictEqual(one('Premier League', 'الدوري الروسي الممتاز Premier League', { category: 'كرة القدم' }), { level: 'unknown', why: 'country', where: 'maybe' });
  assert.deepStrictEqual(one('Serie A', 'Brazilian Serie A: Flamengo v Palmeiras', { category: 'Football' }), { level: 'unknown', why: 'country', where: 'maybe' });
  assert.deepStrictEqual(one('Bundesliga', 'Austrian Bundesliga', { category: 'Football' }), { level: 'unknown', why: 'country', where: 'maybe' });
  assert.deepStrictEqual(one('Champions League', 'CAF Champions League: Final', { category: 'Football' }), { level: 'unknown', why: 'country', where: 'maybe' });
  assert.deepStrictEqual(one('Champions League', 'UEFA Champions League', { category: 'Football' }), { level: 'exact', why: '', where: 'rows' });
  // A plain competition name the viewer typed gets the same rule.
  assert.deepStrictEqual(one('Local Cup', 'Greek Local Cup Final'), { level: 'unknown', why: 'country', where: 'maybe' });
  // The language of the channel is NOT used: an Arabic channel showing the Premier League is fine.
  var res = run(['Premier League'], { f: [prog('Premier League: Live', NOW + H, NOW + 2 * H, { category: 'Football' })] }, [{ id: 'c1', title: 'beIN Sports 1 AR', feed: 'f' }]);
  assert.strictEqual(res.rows.length, 1);
});

test('a name found only in the description is unknown; the title wins when it has the name', function () {
  assert.deepStrictEqual(one('Arsenal', 'Premier League Live', { category: 'Football', desc: 'Arsenal host Chelsea at the Emirates.' }), { level: 'unknown', why: 'desc', where: 'maybe' });
  assert.deepStrictEqual(one('Arsenal', 'Arsenal v Chelsea', { category: 'Football', desc: 'Arsenal host Chelsea.' }), { level: 'exact', why: '', where: 'rows' });
  assert.strictEqual(one('Dune', 'Film of the Week', { desc: 'The film Dune is shown.' }).why, 'desc');
  assert.strictEqual(one('Dune', 'Film of the Week', { desc: 'Sand dunes everywhere.' }), null, 'whole words in the description too');
  // A weak name found only in the description keeps its own reason.
  assert.strictEqual(one('Al Ahly', 'Match Night', { category: 'Football', desc: 'Al Ahly play tonight.' }).why, 'ambiguous');
});

test('corrections: "not this" hides one name + title everywhere, "yes" promotes an unknown match, the latest wins, both lists are bounded', function () {
  var feeds = { f: [prog('Arsenal v Chelsea', NOW + H, NOW + 2 * H, { category: 'Football' }), prog('Arsenal v Spurs', NOW + 3 * H, NOW + 4 * H, { category: 'Football' }), prog('Al Ahly v Zamalek', NOW + 5 * H, NOW + 6 * H, { category: 'Football' })] };
  var ch = [{ id: 'c1', feed: 'f' }], base = run(['Arsenal', 'Al Ahly'], feeds, ch);
  assert.deepStrictEqual(base.rows.map(function (r) { return r.title; }), ['Arsenal v Chelsea', 'Arsenal v Spurs']);
  assert.deepStrictEqual(base.maybe.map(function (r) { return r.title; }), ['Al Ahly v Zamalek']);
  var d = SG.empty(); SG.add(d, 'Arsenal'); SG.add(d, 'Al Ahly');
  var ent = SG.entries(d), arsenal = ent[0], ahly = ent[1];
  var kA = SG.correctionKey(arsenal, SG.canon('Arsenal v Chelsea')), kH = SG.correctionKey(ahly, SG.canon('Al Ahly v Zamalek'));
  assert.strictEqual(SG.dismiss(d, kA), true);
  var hid = SG.build(world(feeds, ch, { entries: d }));
  assert.deepStrictEqual(hid.rows.map(function (r) { return r.title; }), ['Arsenal v Spurs']); assert.strictEqual(hid.hidden, 1);
  assert.strictEqual(SG.confirm(d, kH), true);
  var conf = SG.build(world(feeds, ch, { entries: d }));
  assert.deepStrictEqual(conf.rows.map(function (r) { return r.title + '|' + r.level; }), ['Arsenal v Spurs|exact', 'Al Ahly v Zamalek|confirmed'], 'a confirmed match joins the list and can be reminded');
  assert.strictEqual(conf.maybe.length, 0);
  // The latest correction wins: confirm after dismiss, dismiss after confirm.
  SG.confirm(d, kA); assert.strictEqual(d.x.indexOf(kA), -1); assert.ok(d.c.indexOf(kA) >= 0);
  SG.dismiss(d, kA); assert.strictEqual(d.c.indexOf(kA), -1); assert.ok(d.x.indexOf(kA) >= 0);
  assert.strictEqual(SG.dismiss(d, 'nothex'), false); assert.strictEqual(SG.confirm(d, 5), false);
  // Bounds: the newest stay.
  var many = SG.empty(), i;
  for (i = 0; i < 300; i++) SG.dismiss(many, U.hash('x' + i)); for (i = 0; i < 300; i++) SG.confirm(many, U.hash('c' + i));
  assert.strictEqual(many.x.length, SG.X_MAX); assert.strictEqual(many.c.length, SG.C_MAX);
  assert.strictEqual(many.x[many.x.length - 1], U.hash('x299')); assert.strictEqual(many.c[many.c.length - 1], U.hash('c299'));
  // Resetting forgets corrections only; the names stay.
  assert.ok(SG.resetCorrections(d) > 0); assert.strictEqual(d.x.length + d.c.length, 0); assert.strictEqual(SG.count(d), 2);
  assert.ok(SG.reset(d) > 0); assert.strictEqual(SG.count(d), 0);
});

test('names: bounded, de-duplicated by folded text, empty and over-long handled', function () {
  var d = SG.empty();
  assert.strictEqual(SG.add(d, '   ').reason, 'empty'); assert.strictEqual(SG.add(d, '***').reason, 'empty');
  assert.strictEqual(SG.add(d, 'Arsenal').ok, true);
  assert.strictEqual(SG.add(d, ' ARSENAL ').reason, 'dup'); assert.strictEqual(SG.add(d, 'arsenal fc').ok, true, 'a different folded text is a different name');
  assert.strictEqual(SG.add(d, 'Al Ahly').weak, 'ambiguous'); assert.strictEqual(SG.add(d, 'Friends').weak, '');
  for (var i = 0; i < 40; i++) SG.add(d, 'Show number ' + i + ' xyz');
  assert.strictEqual(d.e.length, SG.MAX_ENTRIES); assert.strictEqual(SG.add(d, 'One more').reason, 'full');
  var long = SG.empty(); SG.add(long, new Array(200).join('word '));
  assert.ok(long.e[0].n.length <= SG.NAME_MAX);
  var ctl = SG.empty(); SG.add(ctl, 'Foo\u0000\n\u202EBar'); assert.strictEqual(ctl.e[0].n, 'Foo Bar');
  assert.strictEqual(SG.remove(d, 0).n, 'Arsenal'); assert.strictEqual(SG.remove(d, 99), null); assert.strictEqual(SG.remove(d, -1), null);
});

/* ---------------- the local day ---------------- */

test('day boundaries are local calendar days: 23 h at spring forward, 25 h at fall back, 24.5 h on Lord Howe', function () {
  var spring = SG.dayBounds(at(2026, 3, 8, 12), 0), springTom = SG.dayBounds(at(2026, 3, 8, 12), 1);
  assert.strictEqual(spring.start, at(2026, 3, 8, 0)); assert.strictEqual(spring.end - spring.start, 23 * H);
  assert.strictEqual(springTom.start, spring.end); assert.strictEqual(springTom.end, at(2026, 3, 10, 0)); assert.strictEqual(springTom.end - springTom.start, 24 * H);
  var fall = SG.dayBounds(at(2026, 11, 1, 12), 0);
  assert.strictEqual(fall.end - fall.start, 25 * H); assert.strictEqual(fall.end, at(2026, 11, 2, 0));
  assert.strictEqual(SG.dayBounds(at(2026, 6, 10, 0), 0).start, at(2026, 6, 10, 0), 'midnight itself is today');
  assert.strictEqual(SG.dayBounds(at(2026, 6, 10, 23, 59, 59), 0).end, at(2026, 6, 11, 0));
  // A zone with a half-hour change, and one with none, in child processes (the zone is fixed per process).
  var code = 'var SG=require(' + JSON.stringify(path.join(__dirname, '..', 'js/core/sportsguide.js')) + ');var b=SG.dayBounds(new Date(2026,3,5,12).getTime(),0);' +
    'var n=SG.dayBounds(new Date(2026,5,10,12).getTime(),0);console.log((b.end-b.start)/3600000,(n.end-n.start)/3600000);';
  [['Australia/Lord_Howe', '24.5 24'], ['Asia/Riyadh', '24 24'], ['Europe/London', '24 24']].forEach(function (z) {
    var out = cp.spawnSync(process.execPath, ['-e', code], { env: { TZ: z[0], PATH: process.env.PATH }, encoding: 'utf8' });
    assert.strictEqual(out.stdout.trim(), z[1], z[0]);
  });
});

test('byDay (Sports Center) uses local calendar days: a programme just after midnight on a DST day is tomorrow, not today', function () {
  var now = at(2026, 3, 8, 0, 30), just = at(2026, 3, 9, 0, 10), noon = at(2026, 3, 9, 12), after = at(2026, 3, 10, 9);
  var g = SP.byDay([{ prog: { start: now + H } }, { prog: { start: just } }, { prog: { start: noon } }, { prog: { start: after } }], now);
  assert.deepStrictEqual(g.map(function (x) { return x.day + ':' + x.items.length; }), ['0:1', '1:2', '2:1'], 'on 24 h arithmetic the 00:10 programme was put into today');
  var fall = at(2026, 11, 1, 0, 30), lastHour = at(2026, 11, 1, 23, 50), tomorrow = at(2026, 11, 2, 0, 5);
  assert.deepStrictEqual(SP.byDay([{ prog: { start: lastHour } }, { prog: { start: tomorrow } }], fall).map(function (x) { return x.day + ':' + x.items.length; }), ['0:1', '1:1']);
});

test('today and tomorrow: programmes belong to the day they START in; one running across midnight is today\'s', function () {
  var n = at(2026, 6, 10, 20, 0);
  var feeds = { f: [
    prog('Dune: early', at(2026, 6, 10, 9), at(2026, 6, 10, 11)),               // ended
    prog('Dune: on now', at(2026, 6, 10, 19), at(2026, 6, 10, 21)),
    prog('Dune: tonight', at(2026, 6, 10, 23, 59, 59), at(2026, 6, 11, 1)),      // last second of today, runs into tomorrow
    prog('Dune: midnight', at(2026, 6, 11, 0), at(2026, 6, 11, 1)),              // first moment of tomorrow
    prog('Dune: tomorrow', at(2026, 6, 11, 21), at(2026, 6, 11, 22)),
    prog('Dune: after', at(2026, 6, 12, 0), at(2026, 6, 12, 1)) ] };
  var ch = [{ id: 'c1', feed: 'f' }];
  var today = run(['Dune'], feeds, ch, { now: n, day: 0 }), tom = run(['Dune'], feeds, ch, { now: n, day: 1 });
  assert.deepStrictEqual(today.rows.map(function (r) { return r.title + '|' + r.state; }), ['Dune: on now|now', 'Dune: tonight|next']);
  assert.deepStrictEqual(tom.rows.map(function (r) { return r.title + '|' + r.state; }), ['Dune: midnight|later', 'Dune: tomorrow|later']);
  // DST: on the day clocks go forward, "tonight" and "tomorrow" still split at local midnight.
  var sn = at(2026, 3, 8, 20, 0), sf = { f: [prog('Dune: a', at(2026, 3, 8, 23, 30), at(2026, 3, 9, 0, 30)), prog('Dune: b', at(2026, 3, 9, 0, 10), at(2026, 3, 9, 1)), prog('Dune: c', at(2026, 3, 9, 23, 59), at(2026, 3, 10, 1))] };
  assert.deepStrictEqual(run(['Dune'], sf, ch, { now: sn, day: 0 }).rows.map(function (r) { return r.title; }), ['Dune: a']);
  assert.deepStrictEqual(run(['Dune'], sf, ch, { now: sn, day: 1 }).rows.map(function (r) { return r.title; }), ['Dune: b', 'Dune: c']);
  var fn = at(2026, 11, 1, 20, 0), ff = { f: [prog('Dune: a', at(2026, 11, 1, 23, 30), at(2026, 11, 2, 0, 30)), prog('Dune: b', at(2026, 11, 2, 0, 10), at(2026, 11, 2, 1))] };
  assert.deepStrictEqual(run(['Dune'], ff, ch, { now: fn, day: 0 }).rows.map(function (r) { return r.title; }), ['Dune: a']);
  assert.deepStrictEqual(run(['Dune'], ff, ch, { now: fn, day: 1 }).rows.map(function (r) { return r.title; }), ['Dune: b']);
});

test('now / next / later and no empty rows: finished programmes, zero-length and malformed programmes are never listed', function () {
  var feeds = { f: [
    prog('Dune: 1', NOW - 3 * H, NOW - 2 * H), prog('Dune: 2', NOW - 0.5 * H, NOW + 0.5 * H), prog('Dune: 3', NOW + 1 * H, NOW + 2 * H), prog('Dune: 4', NOW + 3 * H, NOW + 4 * H),
    prog('Dune: zero', NOW + 1.5 * H, NOW + 1.5 * H), prog('Dune: back', NOW + 2 * H, NOW + 1 * H), prog('', NOW + 2 * H, NOW + 3 * H), prog('Dune: nan', NaN, NOW + 3 * H),
    { title: 'Dune: notime' }, null, 5, { title: 7, start: NOW + H, stop: NOW + 2 * H }] };
  var res = run(['Dune'], feeds, [{ id: 'c1', feed: 'f' }]);
  assert.deepStrictEqual(res.rows.map(function (r) { return r.title + '|' + r.state; }), ['Dune: 2|now', 'Dune: 3|next', 'Dune: 4|later']);
  assert.strictEqual(res.state, 'ok');
  res.rows.forEach(function (r) { assert.ok(r.title && r.ch && r.chans.length >= 1 && r.stop > r.start); });
  // Nothing on any more today: the state says so, there is no empty row and no "next".
  assert.strictEqual(run(['Dune'], { f: [prog('Dune: 1', NOW - 3 * H, NOW - 2 * H), prog('Other', NOW + H, NOW + 2 * H)] }, [{ id: 'c1', feed: 'f' }]).state, 'empty');
  assert.strictEqual(run(['Dune'], { f: [prog('Dune: 1', NOW - 3 * H, NOW - 2 * H)] }, [{ id: 'c1', feed: 'f' }]).state, 'stale', 'a guide with nothing left says so');
});

test('missing, stale and partial guides, no names, no channels, unset clock: each says what is true', function () {
  var feeds = { f: [prog('Dune', NOW + H, NOW + 2 * H)] }, ch = [{ id: 'c1', feed: 'f' }];
  assert.strictEqual(run([], feeds, ch).state, 'noprefs');
  assert.strictEqual(run(['Dune'], feeds, ch, { guideEmpty: true }).state, 'noguide');
  assert.strictEqual(run(['Dune'], feeds, []).state, 'nochannels');
  assert.strictEqual(run(['Dune'], feeds, ch, { now: 0 }).state, 'noclock'); assert.strictEqual(run(['Dune'], feeds, ch, { now: NaN }).state, 'noclock'); assert.strictEqual(run(['Dune'], feeds, ch, { now: '5' }).state, 'noclock');
  // The end of the guide is the latest programme end over the feeds read.
  var stale = run(['Dune'], { f: [prog('Dune', NOW - 3 * H, NOW - H)] }, ch);
  assert.strictEqual(stale.state, 'stale'); assert.strictEqual(stale.guideEnd, NOW - H); assert.strictEqual(stale.rows.length, 0);
  var tomStale = run(['Dune'], { f: [prog('Dune', NOW + H, at(2026, 6, 10, 23, 0))] }, ch, { day: 1 });
  assert.strictEqual(tomStale.state, 'stale', 'the guide ends tonight: nothing can be said about tomorrow');
  var partial = run(['Dune'], { f: [prog('Dune', NOW + H, at(2026, 6, 10, 22, 0))] }, ch);
  assert.strictEqual(partial.state, 'ok'); assert.strictEqual(partial.partial, true); assert.strictEqual(partial.rows.length, 1); assert.strictEqual(partial.guideEnd, at(2026, 6, 10, 22, 0));
  assert.strictEqual(run(['Dune'], { f: [prog('Dune', NOW + H, at(2026, 6, 11, 0))] }, ch).partial, false, 'a guide that covers the whole day is not partial');
  assert.strictEqual(run(['Dune'], { f: [] }, ch).state, 'stale', 'no end known: the guide is treated as having no future data');
  var none = run(['Nothing here'], feeds, ch); assert.strictEqual(none.state, 'empty');
});

/* ---------------- duplicates ---------------- */

test('one row per programme time and title however many channels, feeds or sources carry it; the playable channel preference is stable', function () {
  var sameProg = function () { return prog('Arsenal v Chelsea', NOW + H, NOW + 2 * H, { category: 'Football' }); };
  var feeds = { fa: [sameProg()], fb: [sameProg()], fc: [prog('Arsenal v Chelsea', NOW + H, NOW + 2.5 * H, { category: 'Football' })] };
  var chans = [
    { id: 'a1', feed: 'fa', num: 40, sourceId: 's1', title: 'Arena A (s1)' }, { id: 'a2', feed: 'fa', num: 41, sourceId: 's1', title: 'Arena A HD (s1)' },
    { id: 'b1', feed: 'fb', num: 7, sourceId: 's2', title: 'Arena A (s2)' }, { id: 'c1', feed: 'fc', num: 0, sourceId: 's3', title: 'Arena X' }];
  var res = run(['Arsenal'], feeds, chans);
  assert.strictEqual(res.rows.length, 1, 'three feeds, four channels: one row');
  assert.strictEqual(res.rows[0].chans.length, 4);
  assert.strictEqual(res.rows[0].stop, NOW + 2.5 * H, 'the longest end stands');
  // Default order: a numbered channel before an unnumbered one, lower number first, then id.
  assert.deepStrictEqual(res.rows[0].chans.map(function (c) { return c.id; }), ['b1', 'a1', 'a2', 'c1']);
  // The current source first, then a favorite.
  assert.strictEqual(run(['Arsenal'], feeds, chans, { currentSourceId: 's1' }).rows[0].ch.id, 'a1');
  assert.strictEqual(run(['Arsenal'], feeds, chans, { currentSourceId: 's3' }).rows[0].ch.id, 'c1', 'the source in use wins over a lower number');
  assert.strictEqual(run(['Arsenal'], feeds, chans, { favorite: function (c) { return c.id === 'a2'; } }).rows[0].ch.id, 'a2');
  assert.strictEqual(run(['Arsenal'], feeds, chans, { currentChannelId: 'c1', currentSourceId: 's1' }).rows[0].ch.id, 'c1', 'the channel playing wins');
  // The input order never changes the result.
  var rev = run(['Arsenal'], feeds, chans.slice().reverse());
  assert.deepStrictEqual(rev.rows[0].chans.map(function (c) { return c.id; }), ['b1', 'a1', 'a2', 'c1']);
  // Channels listed are bounded; the rest are counted.
  var lots = [], f2 = { f: [sameProg()] };
  for (var i = 0; i < 9; i++) lots.push({ id: 'x' + i, feed: 'f', num: i + 1 });
  var many = run(['Arsenal'], f2, lots); assert.strictEqual(many.rows[0].chans.length, SG.CH_MAX); assert.strictEqual(many.rows[0].more, 5);
  // Two titles at the same time stay two rows; one title at two times stays two rows.
  var two = run(['Arsenal', 'Chelsea'], { f: [prog('Arsenal v Chelsea', NOW + H, NOW + 2 * H, { category: 'Football' }), prog('Arsenal v Chelsea', NOW + 5 * H, NOW + 6 * H, { category: 'Football' })] }, [{ id: 'c1', feed: 'f' }]);
  assert.strictEqual(two.rows.length, 2); assert.deepStrictEqual(two.rows[0].by, ['Arsenal', 'Chelsea'], 'one row names every name it matched');
});

test('only the channels given are read: a programme that exists only on a channel the caller left out is not listed', function () {
  var feeds = { allowed: [prog('Dune', NOW + H, NOW + 2 * H)], hidden: [prog('Dune: secret', NOW + H, NOW + 2 * H)] };
  var res = run(['Dune'], feeds, [{ id: 'c1', feed: 'allowed' }]);
  assert.deepStrictEqual(res.rows.map(function (r) { return r.title; }), ['Dune']);
  var skipAdult = run(['Dune'], { f: [prog('Dune XXX', NOW + H, NOW + 2 * H), prog('Dune', NOW + 3 * H, NOW + 4 * H)] }, [{ id: 'c1', feed: 'f' }], { skip: function (p) { return SG.isAdultName(p.title); } });
  assert.deepStrictEqual(skipAdult.rows.map(function (r) { return r.title; }), ['Dune']);
});

test('the build can run in slices and gives the same answer as one pass', function () {
  var feeds = {}, chans = [], i;
  for (i = 0; i < 50; i++) { feeds['f' + i] = [prog(i % 7 ? 'Other ' + i : 'Dune ' + i, NOW + (i % 5 + 1) * H, NOW + (i % 5 + 2) * H)]; chans.push({ id: 'c' + i, feed: 'f' + i, num: i + 1 }); }
  var once = run(['Dune'], feeds, chans);
  var opts = world(feeds, chans); opts.entries = SG.entries({ e: [{ n: 'Dune' }] });
  var b = new SG.Builder(opts), steps = 0; while (!b.step(7)) steps++;
  assert.ok(steps > 3);
  assert.deepStrictEqual(b.result().rows.map(function (r) { return r.id; }), once.rows.map(function (r) { return r.id; }));
});

/* ---------------- reminders ---------------- */

test('reminders: one per programme whichever duplicate channel carries it, none for unsure or past rows, never over the cap', function () {
  var feeds = { fa: [prog('Arsenal v Chelsea', NOW + H, NOW + 2 * H, { category: 'Football' })], fb: [prog('Arsenal v Chelsea', NOW + H, NOW + 2 * H, { category: 'Football' })] };
  var chans = [{ id: 'a1', feed: 'fa', num: 2, sourceId: 's1' }, { id: 'b1', feed: 'fb', num: 1, sourceId: 's2' }];
  var row = run(['Arsenal'], feeds, chans).rows[0], cap = L.REMINDERS_MAX;
  assert.strictEqual(cap, 100);
  var plan = SG.planRemind({}, row, 0, cap, NOW);
  assert.deepStrictEqual([plan.action, plan.ch.id], ['add', 'b1']);
  // A reminder already set on the OTHER duplicate channel (made elsewhere) counts: cancelling removes it, setting adds nothing.
  var other = {}; other['a1|' + row.start] = { chId: 'a1', start: row.start, stop: row.stop, title: 'Arsenal v Chelsea', chTitle: 'x' };
  var p2 = SG.planRemind(other, row, 1, cap, NOW); assert.deepStrictEqual([p2.action, p2.targets.length, p2.targets[0].chId], ['remove', 1, 'a1']);
  // A reminder made by title on a channel that is not in the row (a third duplicate) is the same programme too.
  var third = {}; third['z9|' + row.start] = { chId: 'z9', start: row.start, stop: row.stop, title: 'ARSENAL v Chelsea' };
  assert.strictEqual(SG.planRemind(third, row, 1, cap, NOW).action, 'remove');
  // A different start is a different programme.
  var diff = {}; diff['a1|1'] = { chId: 'a1', start: row.start + 1, stop: row.stop, title: 'Arsenal v Chelsea' };
  assert.strictEqual(SG.planRemind(diff, row, 1, cap, NOW).action, 'add');
  assert.strictEqual(SG.planRemind({}, row, cap, cap, NOW).action, 'full', 'the library is full: nothing is silently dropped');
  assert.strictEqual(SG.planRemind({}, row, cap - 1, cap, NOW).action, 'add');
  assert.strictEqual(SG.planRemind({}, row, 0, cap, row.start + 1).action, 'none', 'already started: no reminder');
  var maybe = run(['Al Ahly'], { f: [prog('Al Ahly v Zamalek', NOW + H, NOW + 2 * H, { category: 'Football' })] }, [{ id: 'c1', feed: 'f' }]).maybe[0];
  assert.strictEqual(SG.planRemind({}, maybe, 0, cap, NOW).action, 'none', 'an unsure match is never reminded');
  assert.strictEqual(SG.planRemind(null, null, 0, cap, NOW).action, 'none');
  assert.deepStrictEqual(SG.remindersOf({ k: null, j: 5, i: { start: 'x' } }, row), [], 'hostile reminder entries are ignored');
  // Through the real Library: set once, removed for every duplicate, the cap is the library's.
  var lib = new L.Library(S.makeStore(S.memoryLs()), 'p'); clearTimeout(lib.timer);
  assert.strictEqual(lib.toggleReminder(plan.ch, row.prog), true);
  assert.strictEqual(SG.planRemind(lib.data.reminders, row, lib.reminderCount(), cap, NOW).action, 'remove');
  lib.toggleReminder(chans[0] && { id: 'a1', title: 'A' }, row.prog);
  var rm = SG.planRemind(lib.data.reminders, row, lib.reminderCount(), cap, NOW);
  assert.strictEqual(rm.targets.length, 2, 'a stray duplicate set elsewhere is removed with it');
  rm.targets.forEach(function (x) { lib.removeReminder(x.chId, x.start); });
  assert.strictEqual(lib.reminderCount(), 0);
});

/* ---------------- hostile data ---------------- */

test('hostile saved data: wrong types, __proto__, NaN, huge lists and strings are cleaned or ignored, nothing throws, nothing is polluted', function () {
  var hostile = [null, undefined, 5, 'x', true, [], [1, 2], {}, { e: 5 }, { e: 'abc' }, { e: [null, 5, {}, { n: 5 }, { n: '' }, { n: {} }, [], 'ok name'] },
    JSON.parse('{"e":[{"n":"Arsenal","__proto__":{"polluted":1}}],"__proto__":{"polluted":2},"x":["zzzzzzzz","12345678"],"c":"nope"}'),
    { e: new Array(500).join('x').split('').map(function (_, i) { return { n: 'name' + i + ' qwerty' }; }), x: new Array(500).join('a').split('').map(function (_, i) { return U.hash('h' + i); }) },
    { e: [{ n: new Array(5000).join('wide ') }, { n: '\u0000\u202E\u2066' }], x: [NaN, Infinity, {}, [], 'ABCDEF12'] },
    { e: [{ n: 'Arsenal' }, { n: 'arsenal' }, { n: 'ARSENAL FC' }], x: ['12345678', '12345678'], c: ['12345678', '87654321'] }];
  hostile.forEach(function (h, i) {
    var d;
    assert.doesNotThrow(function () { d = SG.clean(h); }, 'clean #' + i);
    assert.strictEqual(d.v, 1); assert.ok(Array.isArray(d.e) && Array.isArray(d.x) && Array.isArray(d.c));
    assert.ok(d.e.length <= SG.MAX_ENTRIES && d.x.length <= SG.X_MAX && d.c.length <= SG.C_MAX);
    d.e.forEach(function (e) { assert.strictEqual(typeof e.n, 'string'); assert.ok(e.n.length > 0 && e.n.length <= SG.NAME_MAX); assert.ok(!/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(e.n)); });
    d.x.concat(d.c).forEach(function (k) { assert.ok(/^[0-9a-f]{8}$/.test(k)); });
    d.x.forEach(function (k) { assert.strictEqual(d.c.indexOf(k), -1, 'hidden and confirmed never overlap'); });
    assert.doesNotThrow(function () { SG.build(world({ f: [prog('Arsenal v Chelsea', NOW + H, NOW + 2 * H, { category: 'Football' })] }, [{ id: 'c1', feed: 'f' }], { entries: d })); });
    assert.doesNotThrow(function () { SG.entries(d); });
  });
  assert.strictEqual(({}).polluted, undefined);
  assert.deepStrictEqual(SG.clean({ e: [{ n: 'Arsenal' }, { n: 'arsenal' }, { n: 'ARSENAL FC' }], x: ['12345678', '12345678'], c: ['12345678', '87654321'] }),
    { v: 1, e: [{ n: 'Arsenal' }, { n: 'ARSENAL FC' }], x: ['12345678'], c: ['87654321'] }, 'folded duplicates collapse; the duplicate key is kept once');
  // Valid data comes back unchanged.
  var good = { v: 1, e: [{ n: 'Arsenal' }, { n: 'الأهلي المصري' }], x: [U.hash('a')], c: [U.hash('b')] };
  assert.deepStrictEqual(SG.clean(JSON.parse(JSON.stringify(good))), good);
  // Hostile builder inputs: odd feeds, keys, lists, entries, programme fields.
  var weird = { channels: [{ ch: { id: 'a' } }, { ch: null }, null, { ch: { id: 'b' } }, { ch: { id: 'c' } }, { ch: { id: 'd' } }, { ch: { id: 'e' } }], now: NOW, day: 7,
    entries: [{ n: 'Dune', phrase: 'dune', weak: '', group: null, comp: false }, null].filter(Boolean),
    listOf: function (ch) { return { a: { key: '__proto__', list: [prog('Dune', NOW + H, NOW + 2 * H)] }, b: { key: 'constructor', list: 'nope' }, c: { key: '', list: [] }, d: null, e: { key: 'toString', list: [{ title: 'Dune', start: NOW + H, stop: NOW + 2 * H, desc: { x: 1 }, category: [] }] } }[ch.id]; } };
  var out;
  assert.doesNotThrow(function () { out = SG.build(weird); });
  assert.strictEqual(out.guideEnd, NOW + 2 * H, 'the end is read from the programmes that have usable times, never invented');
  assert.deepStrictEqual(out.rows.map(function (r) { return r.title; }), ['Dune'], 'the __proto__ feed reads as an ordinary feed; the rest is skipped');
  assert.strictEqual(({}).constructor, Object); assert.strictEqual(Object.prototype.toString.call({}), '[object Object]');
});

/* ---------------- Library ---------------- */

test('Library: per profile, saved and cleaned on load, written at once, removed with the profile, private session writes nothing', function () {
  var store = S.makeStore(S.memoryLs()), a = new L.Library(store, 'a'), b = new L.Library(store, 'b');
  [a, b].forEach(function (x) { clearTimeout(x.timer); });
  assert.ok(L.PROFILE_KEYS.indexOf('sgteams') >= 0, 'covered when a profile is removed');
  assert.strictEqual(SG.count(a.sgData()), 0); assert.strictEqual(store.get('p.a.sgteams', null), null, 'nothing is written for a profile that follows nothing');
  assert.strictEqual(a.sgAdd('Arsenal').ok, true); assert.strictEqual(a.sgAdd('Al Ahly').weak, 'ambiguous'); assert.strictEqual(a.sgAdd('arsenal').reason, 'dup');
  assert.deepStrictEqual(store.get('p.a.sgteams', null).e, [{ n: 'Arsenal' }, { n: 'Al Ahly' }], 'written at once');
  assert.strictEqual(SG.count(new L.Library(store, 'b').sgData()), 0, 'another profile sees none');
  var a2 = new L.Library(store, 'a'); clearTimeout(a2.timer);
  assert.strictEqual(a2.sgData().e.length, 2);
  var k = SG.correctionKey(SG.entries(a2.sgData())[0], SG.canon('Arsenal v Chelsea'));
  assert.strictEqual(a2.sgDismiss(k), true); assert.deepStrictEqual(new L.Library(store, 'a').sgData().x, [k]);
  assert.strictEqual(a2.sgConfirm(k), true); assert.deepStrictEqual(new L.Library(store, 'a').sgData().c, [k]); assert.deepStrictEqual(new L.Library(store, 'a').sgData().x, []);
  assert.strictEqual(a2.sgResetCorrections(), true); assert.strictEqual(a2.sgResetCorrections(), false);
  assert.strictEqual(a2.sgRemove(0), true); assert.strictEqual(a2.sgRemove(9), false); assert.strictEqual(a2.sgData().e[0].n, 'Al Ahly');
  assert.strictEqual(a2.sgReset(), true); assert.strictEqual(a2.sgReset(), false);
  // A corrupt saved value is cleaned on load, valid names beside bad ones survive.
  store.set('p.c.sgteams', { v: 1, e: [{ n: 'Dune' }, 5, null, { n: '' }, { n: 'Dune' }], x: ['bad', 'abcdef12'], c: 7 });
  var c = new L.Library(store, 'c'); clearTimeout(c.timer);
  assert.deepStrictEqual(c.sgData(), { v: 1, e: [{ n: 'Dune' }], x: ['abcdef12'], c: [] });
  // A private session changes nothing and stores nothing; what was saved before stays readable.
  var p = new L.Library(store, 'p'); clearTimeout(p.timer); p.sgAdd('Arsenal'); p.setPrivate(true);
  assert.deepStrictEqual(p.sgAdd('Chelsea'), { ok: false, reason: 'private' });
  assert.strictEqual(p.sgRemove(0), false); assert.strictEqual(p.sgDismiss('12345678'), false); assert.strictEqual(p.sgConfirm('12345678'), false);
  assert.strictEqual(p.sgResetCorrections(), false); assert.strictEqual(p.sgReset(), false);
  assert.deepStrictEqual(store.get('p.p.sgteams', null).e, [{ n: 'Arsenal' }]); assert.deepStrictEqual(p.sgData().e, [{ n: 'Arsenal' }]);
  p.setPrivate(false); assert.strictEqual(p.sgAdd('Chelsea').ok, true);
  // Removing a profile removes its names.
  store.set('profiles', [{ id: 'default', name: '', kids: false }]);
  var np = L.profiles.put(store, { id: 'u2', name: 'Sam', kids: false }), l2 = new L.Library(store, 'u2'); clearTimeout(l2.timer); l2.sgAdd('Dune');
  assert.ok(store.get('p.u2.sgteams', null)); assert.strictEqual(L.profiles.remove(store, np.id), true); assert.strictEqual(store.get('p.u2.sgteams', null), null);
  // Clearing history does not delete the names: they are a setting, not viewing history.
  var h = new L.Library(store, 'h'); clearTimeout(h.timer); h.sgAdd('Dune'); h.clearHistory(); assert.strictEqual(h.sgData().e.length, 1);
});

test('Library: a store that refuses the write (quota) keeps the data dirty and writes it at the next flush', function () {
  var ls = S.memoryLs(), refuse = { on: true }, inner = ls.setItem;
  ls.setItem = function (key, v) { if (refuse.on && /sgteams/.test(key)) throw new Error('QuotaExceededError'); return inner.call(ls, key, v); };
  var store = S.makeStore(ls), l = new L.Library(store, 'q'); clearTimeout(l.timer);
  assert.strictEqual(l.sgAdd('Dune').ok, true);
  assert.strictEqual(l.dirty.sgteams, true, 'refused: still pending'); refuse.on = false; l.flush();
  assert.deepStrictEqual(new L.Library(store, 'q').sgData().e, [{ n: 'Dune' }]);
});

test('privacy walls: not in a transfer code, a backup export or a settings import; the phone companion cannot open the screen', function () {
  var a = new L.Library(S.makeStore(S.memoryLs()), 'p'); clearTimeout(a.timer);
  a.sgAdd('Secret Team Name'); a.data.favorites = { 's:m:1': NOW }; a.data.prefs.theme = 'midnight';
  var payload = T.build(a, { fav: true, list: true, coll: true, groups: true, prog: true, chnum: true, prefs: true, hist: true }, NOW);
  assert.ok(!/Secret|sgteams|secret team/i.test(JSON.stringify(payload)), 'the transfer payload carries none of it');
  assert.ok(!/Secret|sgteams/i.test(a.exportPrefs()), 'the settings backup text does not either');
  assert.strictEqual(L.DEFAULT_PREFS.hasOwnProperty('sgteams'), false);
  ['js/core/transfer.js', 'js/ui/screen-transfer.js', 'js/core/companion-link.js', 'js/ui/companion-ui.js'].forEach(function (f) { assert.ok(!/sgteams|sportsguide/i.test(read(f)), f); });
  assert.ok(/PROTECTED = \{[^}]*sportsguide: 1/.test(read('js/core/companion.js')), 'the screen is protected from phone-driven navigation');
  var comp = read('js/core/companion.js').split('\n').filter(function (l) { return /sportsguide|sgteams/i.test(l); });
  assert.strictEqual(comp.length, 1, 'companion.js mentions it once: the protected-screen list');
  // A hand-made code that tries to set it changes nothing.
  var b = new L.Library(S.makeStore(S.memoryLs()), 'q'); clearTimeout(b.timer);
  var json = JSON.stringify({ v: 1, t: Math.floor(NOW / 1000), k: 0, d: [], sgteams: { e: [{ n: 'Injected' }] }, s: { sgteams: true } });
  return new Promise(function (res) {
    T.decode('ITV1P' + U.hash(json) + T.b32(T.utf8(json)), function (err, x) {
      if (!err) { try { T.merge(b, x, T.DEFAULT_PARTS, { allowed: function () { return true; } }, NOW); } catch (e) { /* refused is fine too */ } }
      assert.strictEqual(SG.count(b.sgData()), 0); res();
    }, NOW);
  });
});

test('no network, no telemetry, no storage of its own; every sort has a comparator; ES5 only', function () {
  ['js/core/sportsguide.js', 'js/ui/screen-sportsguide.js'].forEach(function (f) {
    var src = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!/XMLHttpRequest|fetch\(|navigator\.sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|new Image|\.hz\(|health\.|app\.cache|app\.store|\.cache\.|ITV\.sources|getJson|\.src\s*=/.test(src), f);
    assert.ok(!/https?:\/\//.test(src), f + ' holds no address');
    assert.ok(!/\.sort\(\)/.test(src), f + ': sort without a comparator (SonarCloud S2871)');
    assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(src), f + ': external text is set as text only');
    assert.ok(!/=>|\bconst\b|\blet\b|`/.test(src), f + ': ES5');
  });
  // Guide data is only read from the loaded guide: the screen never asks for a refresh or a request.
  var scr = read('js/ui/screen-sportsguide.js');
  assert.ok(!/loadEpg|reloadGuide|app\.refresh|app\.load|ITV\.player|engine\.(load|play|preview)|preview/i.test(scr.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), 'no refresh, no preview stream, no engine call');
});

/* ---------------- wiring ---------------- */

test('wiring: scripts load in order, the screen is lazy, Sports and Settings reach it, nothing else moves', function () {
  var html = read('index.html'), app = read('js/app.js');
  assert.ok(html.indexOf('src="js/core/sportsguide.js"') > html.indexOf('src="js/core/sports.js"') && html.indexOf('src="js/core/sportsguide.js"') < html.indexOf('src="js/core/library.js"'));
  assert.ok(html.indexOf('screen-sportsguide.js"></script>') < 0, 'the screen is not an eager script');
  assert.ok(/sportsguide: \['js\/ui\/screen-sportsguide\.js'\]/.test(app));
  var br = read('js/ui/screens-browse.js');
  assert.ok(/if \(topic === 'sports'\) rows\.push\(myTeamsRow\(app\)\);/.test(br) && /app\.go\('sportsguide'\)/.test(br), 'the Sports screen has one chip row after the Sports Center rows');
  var set = read('js/ui/screen-settings.js'), pers = set.slice(set.indexOf("sec === 'personal'"), set.indexOf("sec === 'health'"));
  assert.ok(pers.lastIndexOf("id: 'sportsguide'") > pers.indexOf("id: 'insights'") && pers.indexOf("id: 'insights'") > pers.indexOf("id: 'xferIn'"), 'appended after the existing personal rows');
  assert.ok(/sportsguide: \{/.test(read('js/core/keyhelp.js')));
  // A single new network or stream path is not added: the guide refresh and the player are untouched by this lane.
  assert.ok(!/sportsguide/.test(read('js/core/sources.js')) && !/sportsguide/.test(read('js/core/xmltv.js')) && !/sportsguide/.test(read('js/player/engine.js')));
});

/* ---------------- group and favorites audit ---------------- */

test('audit (lane I1 item 4): a refresh keeps custom numbers and group order; merged duplicates stay one row; no defect found; one design limit pinned', function () {
  function mk(list) { return list.map(function (x) { return { id: x[0], kind: 'live', title: x[1], group: 'G', num: x[2], url: 'u' + x[0], sourceId: x[3] || 'sA' }; }); }
  var lib = new L.Library(S.makeStore(S.memoryLs()), 'p'); clearTimeout(lib.timer);
  var a = new CAT.Catalog(mk([['sA:l:1', 'Arena HD', 1], ['sA:l:2', 'News', 2], ['sA:l:3', 'Kids', 3], ['sB:l:1', 'Arena HD', 11, 'sB']]));
  a.renumber(lib.setChannelNumbers([a.get('sA:l:3'), a.get('sA:l:1')], a.kinds.live, 8));
  var g = lib.createChGroup('Mine'); lib.toggleInChGroup(g.id, 'sA:l:1'); lib.toggleInChGroup(g.id, 'sA:l:3');
  lib.toggleFavorite('sB:l:1');
  // A refresh: same ids, a channel added, the provider changed one number, one source's copy removed from the list order.
  var b = new CAT.Catalog(mk([['sA:l:1', 'Arena HD', 1], ['sA:l:2', 'News', 2], ['sA:l:3', 'Kids', 3], ['sA:l:4', 'New', 4], ['sB:l:1', 'Arena HD', 11, 'sB']]));
  b.renumber(lib.data.chnum);
  assert.strictEqual(b.get('sA:l:3').num, 8); assert.strictEqual(b.get('sA:l:1').num, 9, 'the viewer\'s numbers survive the refresh');
  assert.deepStrictEqual(lib.chGroups()[0].ids, ['sA:l:3', 'sA:l:1'], 'manual group order is kept by id');
  var al = CH.alternatives(b.kinds.live), col = CH.collapse(b.kinds.live, al, 'strict', 0, function (x) { return lib.isFavorite(x.id) ? 2 : 0; });
  assert.strictEqual(col.list.filter(function (x) { return x.title === 'Arena HD'; }).length, 1, 'the two sources of one station are one row');
  assert.strictEqual(col.list.filter(function (x) { return x.title === 'Arena HD'; })[0].id, 'sB:l:1', 'the favorite copy stands for the station');
  // Design limit (recorded, not changed): a number equal to the provider's own is not stored (pruneNumbers), so it follows the provider.
  var c = new CAT.Catalog(mk([['sA:l:1', 'A', 1], ['sA:l:2', 'B', 2], ['sA:l:3', 'C', 3]])), lib2 = new L.Library(S.makeStore(S.memoryLs()), 'p2'); clearTimeout(lib2.timer);
  c.renumber(lib2.setChannelNumbers([c.get('sA:l:3'), c.get('sA:l:2')], c.kinds.live, 1));
  assert.strictEqual(lib2.data.chnum.hasOwnProperty('sA:l:2'), false, 'channel B was numbered 2, which was already its own number');
});

/* ---------------- bounded work, review fixes ---------------- */

test('a big guide with generic names stays bounded: rows deduped and capped, work per step counted, nothing kept on the guide', function () {
  var GEN = ['news', 'sport', 'live', 'match', 'game', 'show', 'today', 'movie', 'film', 'final', 'league', 'sports', 'football', 'highlights', 'goals', 'report', 'daily', 'series', 'episode', 'channel'];
  assert.strictEqual(GEN.length, SG.MAX_ENTRIES);
  GEN.forEach(function (n) { assert.strictEqual(SG.classify(n).weak, 'generic', n); });
  var feeds = {}, chans = [], i, j, words = GEN.map(function (n) { return n.charAt(0).toUpperCase() + n.slice(1); }).join(' ');
  for (i = 0; i < 3000; i++) {
    var l = [];
    for (j = 0; j < 48; j++) l.push({ title: words + ' ' + i + '-' + j, start: NOW - 6 * H + j * H / 2, stop: NOW - 6 * H + (j + 1) * H / 2, category: '', desc: 'The news report and the game of the day' });
    feeds['f' + i] = l; chans.push({ id: 'c' + i, feed: 'f' + i, num: i + 1 });
  }
  var counts = { listOf: 0, skip: 0 };
  function mkb() {
    var o = world(feeds, chans);
    var inner = o.listOf; o.listOf = function (ch) { counts.listOf++; return inner(ch); };
    o.skip = function () { counts.skip++; return false; };
    o.entries = SG.entries({ e: GEN.map(function (n) { return { n: n }; }) });
    return new SG.Builder(o);
  }
  var b = mkb(), steps = 0, maxList = 0, maxSkip = 0, maxSize = 0, last = { listOf: 0, skip: 0 };
  while (!b.step(40)) {
    steps++; assert.ok(steps < 2000, 'the build finishes');
    maxList = Math.max(maxList, counts.listOf - last.listOf); maxSkip = Math.max(maxSkip, counts.skip - last.skip); maxSize = Math.max(maxSize, b.size());
    last.listOf = counts.listOf; last.skip = counts.skip;
  }
  assert.ok(maxList <= 40, 'a step reads at most n channels: ' + maxList);
  assert.ok(maxSkip <= 40 * SG.WORK_UNIT, 'a step examines a bounded number of programmes: ' + maxSkip);
  assert.ok(steps > 75, 'the work really was sliced: ' + steps);
  assert.ok(maxSize <= SG.HITS_PEAK, 'the working set never passes the peak: ' + maxSize);
  assert.ok(Object.keys(b.pairs).length <= GEN.length * SG.NAME_ROWS, 'a name is judged for at most NAME_ROWS programme rows');
  var res = b.result();
  assert.ok(b.size() <= SG.HITS_MAX, 'rows kept after the build: ' + b.size());
  assert.strictEqual(res.state, 'ok'); assert.strictEqual(res.capped, true, 'the cap is reported');
  assert.ok(res.rows.length === 0 && res.maybe.length === SG.MAYBE_MAX, 'generic names are all unsure: ' + res.rows.length + '/' + res.maybe.length);
  res.maybe.forEach(function (r) { assert.strictEqual(r.level, 'unknown'); assert.ok(r.by.length <= 3 && r.keys.length <= GEN.length); });
  for (i = 1; i < res.maybe.length; i++) assert.ok(res.maybe[i - 1].start <= res.maybe[i].start, 'the earliest rows are kept, in time order');
  // Nothing is kept on the guide's programmes for the guide's life.
  assert.strictEqual(feeds.f0[0]._sg, undefined); assert.strictEqual(feeds.f2999[47]._sg, undefined);
  assert.ok(Object.keys(feeds.f0[0]).every(function (k) { return k !== '_sg'; }));
  // The sliced build and the one-pass build agree.
  var once = mkb(); once.step(); var r1 = once.result();
  assert.deepStrictEqual(res.maybe.map(function (r) { return r.id; }), r1.maybe.map(function (r) { return r.id; }));
  assert.strictEqual(r1.hidden, res.hidden);
});

test('per-name bound: a name that matches everything stops at NAME_ROWS but never crowds out another name', function () {
  var l = [], i;
  for (i = 0; i < 1000; i++) l.push(prog('Show ' + i, NOW + 0.1 * H + i * 20000, NOW + 0.1 * H + i * 20000 + 10000));
  l.push(prog('Arsenal v Chelsea', NOW + 5.9 * H, NOW + 5.95 * H, { category: 'Football' }));
  var res = run(['Show', 'Arsenal'], { f: l }, [{ id: 'c1', feed: 'f' }]);
  assert.strictEqual(res.capped, true);
  assert.deepStrictEqual(res.rows.map(function (r) { return r.title; }), ['Arsenal v Chelsea'], 'the specific name still finds its programme');
  var b = new SG.Builder(world({ f: l }, [{ id: 'c1', feed: 'f' }], { entries: SG.entries({ e: [{ n: 'Show' }] }) }));
  b.step(); assert.strictEqual(b.size(), SG.NAME_ROWS);
  // One programme row seen on many feeds and by many names is one record; the best level wins and every channel is kept.
  var chans = [], feeds = {}, k;
  for (k = 0; k < 30; k++) { feeds['g' + k] = [prog('Barcelona v Sevilla', NOW + H, NOW + 2 * H, k === 17 ? { category: 'Football' } : {})]; chans.push({ id: 'x' + k, feed: 'g' + k, sports: true, num: k + 1 }); }
  var many = run(['Barcelona', 'Sevilla'], feeds, chans);
  assert.strictEqual(many.rows.length, 1); assert.strictEqual(many.maybe.length, 0, 'the exact sighting wins over the sixty unsure ones');
  assert.strictEqual(many.rows[0].level, 'exact'); assert.strictEqual(many.rows[0].more + many.rows[0].chans.length, 30, 'every channel is counted');
  assert.strictEqual(many.rows[0].keys.length, 2); assert.deepStrictEqual(many.rows[0].by, ['Barcelona', 'Sevilla']);
});

test('nothing is read when there is nothing to find: no names, an unset clock, no guide, no channels', function () {
  var reads = 0, feeds = { f: [prog('Dune', NOW + H, NOW + 2 * H)] }, ch = [{ id: 'c1', feed: 'f' }, { id: 'c2', feed: 'f' }];
  function opts(o) { var w = world(feeds, ch, o), inner = w.listOf; w.listOf = function (c) { reads++; return inner(c); }; return w; }
  [[{ entries: SG.entries(SG.empty()) }, 'noprefs'], [{ entries: SG.entries({ e: [{ n: 'Dune' }] }), now: 0 }, 'noclock'], [{ entries: SG.entries({ e: [{ n: 'Dune' }] }), guideEmpty: true }, 'noguide']].forEach(function (c) {
    var b = new SG.Builder(opts(c[0]));
    assert.strictEqual(b.step(1), true, c[1] + ': done at once'); assert.strictEqual(reads, 0, c[1] + ': no feed was asked for');
    assert.strictEqual(b.result().state, c[1]);
  });
  assert.strictEqual(SG.build(opts({ entries: SG.entries({ e: [{ n: 'Dune' }] }) })).rows.length, 1); assert.ok(reads > 0, 'and with names it does read');
});

test('M2: Arabic bare "ميلان" is AC Milan only when the title does not carry Inter; Inter Milan is never AC Milan', function () {
  var AR = { category: 'كرة القدم' };
  assert.strictEqual(SG.classify('ميلان').group.id, 'acmilan');
  assert.deepStrictEqual(one('ميلان', 'انتر ميلان ضد يوفنتوس', AR), { level: 'unknown', why: 'ambiguous', where: 'maybe' });
  assert.deepStrictEqual(one('ميلان', 'إنتر ميلان × روما', AR), { level: 'unknown', why: 'ambiguous', where: 'maybe' }, 'the hamza spelling of Inter');
  assert.deepStrictEqual(one('AC Milan', 'انتر ميلان ضد يوفنتوس', AR), { level: 'unknown', why: 'ambiguous', where: 'maybe' }, 'the alias route is vetoed the same way');
  assert.deepStrictEqual(one('ميلان', 'ميلان ضد روما', AR), { level: 'exact', why: '', where: 'rows' });
  assert.deepStrictEqual(one('AC Milan', 'ميلان ضد روما', AR), { level: 'alias', why: '', where: 'rows' });
  assert.strictEqual(one('ميلان', 'Inter Milan v Juventus', { category: 'Football' }), null, 'the Arabic spelling is not in an English title');
  assert.deepStrictEqual(one('ميلان', 'AC Milan v Juventus', { category: 'Football' }), { level: 'alias', why: '', where: 'rows' }, 'a title that says AC Milan is AC Milan');
  assert.strictEqual(one('AC Milan', 'Inter Milan v Juventus', { category: 'Football' }), null, 'AC Milan is not found in an Inter Milan title');
  assert.deepStrictEqual(one('Inter Milan', 'انتر ميلان ضد يوفنتوس', AR), { level: 'alias', why: '', where: 'rows' });
  assert.deepStrictEqual(one('Inter Milan', 'Inter Milan v Juventus', { category: 'Football' }), { level: 'exact', why: '', where: 'rows' });
  assert.strictEqual(SG.classify('Milan').weak, 'ambiguous', 'a typed bare "Milan" belongs to two clubs');
  assert.strictEqual(one('Milan', 'Inter Milan v Juventus', { category: 'Football' }).level, 'unknown');
});

test('M3: a curated club needs real sport evidence and no neighbour word of another club of that name', function () {
  var FB = { category: 'Football' };
  // Genuine matches stay exact.
  assert.deepStrictEqual(one('Barcelona', 'Barcelona v Real Madrid', FB), { level: 'exact', why: '', where: 'rows' });
  assert.deepStrictEqual(one('Chelsea', 'Chelsea v Arsenal', FB), { level: 'exact', why: '', where: 'rows' });
  assert.deepStrictEqual(one('Chelsea', 'Chelsea v Arsenal: Premier League'), { level: 'exact', why: '', where: 'rows' }, 'the title itself names the sport');
  assert.deepStrictEqual(one('Barcelona', 'FC Barcelona v Sevilla', FB), { level: 'exact', why: '', where: 'rows' });
  assert.deepStrictEqual(one('برشلونة', 'برشلونة ضد ريال مدريد', { category: 'كرة القدم' }), { level: 'exact', why: '', where: 'rows' });
  assert.deepStrictEqual(one('Zamalek', 'Zamalek SC v Ahly', FB), { level: 'exact', why: '', where: 'rows' }, 'a group\'s own words never count against it');
  // Another club of the same name.
  assert.deepStrictEqual(one('Barcelona', 'Barcelona SC v Emelec', FB), { level: 'unknown', why: 'ambiguous', where: 'maybe' });
  assert.deepStrictEqual(one('Barcelona', 'Barcelona SC v Emelec', FB, true), { level: 'unknown', why: 'ambiguous', where: 'maybe' }, 'on a sports channel too');
  assert.deepStrictEqual(one('Barcelona', 'Barcelona Ecuador v Emelec', FB), { level: 'unknown', why: 'ambiguous', where: 'maybe' });
  assert.deepStrictEqual(one('Barcelona', 'Barcelona v Sporting', FB), { level: 'unknown', why: 'ambiguous', where: 'maybe' });
  assert.deepStrictEqual(one('Barcelona', 'Barcelona EC v Guayaquil', FB), { level: 'unknown', why: 'ambiguous', where: 'maybe' });
  assert.deepStrictEqual(one('Arsenal', 'Arsenal Tula v Zenit', FB), { level: 'unknown', why: 'ambiguous', where: 'maybe' });
  assert.deepStrictEqual(one('Chelsea', 'Chelsea v Arsenal', FB), { level: 'exact', why: '', where: 'rows' });
  assert.strictEqual(one('Barcelona SC', 'Barcelona SC v Emelec', FB).level, 'exact', 'the viewer who types the qualified name gets it');
  // A name that is not a sport programme: an unnamed sport on a sports channel is not evidence.
  assert.deepStrictEqual(one('Chelsea', 'Chelsea Flower Show', {}, true), { level: 'unknown', why: 'nosport', where: 'maybe' });
  assert.deepStrictEqual(one('Chelsea', 'Chelsea Flower Show', { category: 'Sports' }, true), { level: 'unknown', why: 'nosport', where: 'maybe' }, 'a generic sports category names no sport');
  assert.deepStrictEqual(one('Chelsea', 'Chelsea Flower Show'), { level: 'unknown', why: 'nosport', where: 'maybe' });
  assert.deepStrictEqual(one('Chelsea', 'Chelsea Flower Show', { category: 'Lifestyle' }, true), { level: 'unknown', why: 'nosport', where: 'maybe' });
  // Competitions keep their rule (their own words are the sport): a generic sports category is still enough there.
  assert.deepStrictEqual(one('NBA', 'NBA Finals Game 4', {}, true), { level: 'exact', why: '', where: 'rows' });
  assert.deepStrictEqual(one('Champions League', 'Champions League Live', { category: 'Sports' }), { level: 'exact', why: '', where: 'rows' });
});

test('short names: a typed name of three characters or fewer that is not in the table is unknown; curated short names stay sure', function () {
  assert.strictEqual(SG.classify('Man').weak, 'short'); assert.strictEqual(SG.classify('Ali').weak, 'short'); assert.strictEqual(SG.classify('Dune').weak, '');
  assert.strictEqual(SG.classify('علي').weak, 'short'); assert.strictEqual(SG.classify('a b c').weak, 'short');
  assert.deepStrictEqual(one('Man', 'Man vs Wild'), { level: 'unknown', why: 'short', where: 'maybe' });
  assert.deepStrictEqual(one('Ali', 'Ali Baba'), { level: 'unknown', why: 'short', where: 'maybe' });
  assert.deepStrictEqual(one('Dune', 'Dune (2021)'), { level: 'exact', why: '', where: 'rows' }, 'four characters is enough');
  assert.strictEqual(SG.add(SG.empty(), 'Man').weak, 'short');
  ['NBA', 'UFC', 'F1', 'EPL', 'UCL', 'PSG'].forEach(function (n) { assert.strictEqual(SG.classify(n).weak, '', n + ' is a curated name'); });
  assert.strictEqual(one('NBA', 'NBA Finals Game 4').level, 'exact'); assert.strictEqual(one('UFC', 'UFC 300: Main Card').level, 'exact');
  assert.strictEqual(one('PSG', 'PSG v Lyon', { category: 'Football' }).level, 'exact');
});

test('the end of the guide is read from the feeds of the channels given, not from the whole guide', function () {
  var feeds = { mine: [prog('Dune', NOW + H, at(2026, 6, 10, 22, 0))], other: [prog('Far away', NOW + 50 * H, NOW + 51 * H)] };
  var res = run(['Dune'], feeds, [{ id: 'c1', feed: 'mine' }]);
  assert.strictEqual(res.guideEnd, at(2026, 6, 10, 22, 0)); assert.strictEqual(res.partial, true, 'the channel the viewer can play has data to 22:00 only');
  // The longest end over the feeds read, whatever the order in the list.
  var ordered = run(['Dune'], { a: [prog('Dune', NOW + H, NOW + 30 * H), prog('Dune: 2', NOW + 2 * H, NOW + 3 * H)] }, [{ id: 'c1', feed: 'a' }]);
  assert.strictEqual(ordered.guideEnd, NOW + 30 * H);
  var two = run(['Dune'], feeds, [{ id: 'c1', feed: 'mine' }, { id: 'c2', feed: 'other' }]);
  assert.strictEqual(two.guideEnd, NOW + 51 * H); assert.strictEqual(two.partial, false);
  // Bad times never count.
  assert.strictEqual(run(['Dune'], { f: [prog('Dune', NOW + H, NOW + 2 * H), { title: 'x', start: NOW, stop: NaN }, { title: 'y', start: NOW + H, stop: NOW }] }, [{ id: 'c1', feed: 'f' }]).guideEnd, NOW + 2 * H);
});

test('hidden is counted once per programme row, however many names, feeds or channels carried it; a row another name still shows is not "hidden"', function () {
  var mkp = function () { return prog('Arsenal v Chelsea', NOW + H, NOW + 2 * H, { category: 'Football' }); };
  var feeds = { fa: [mkp()], fb: [mkp()], fc: [mkp(), prog('Arsenal v Spurs', NOW + 3 * H, NOW + 4 * H, { category: 'Football' })] };
  var ch = [{ id: 'a1', feed: 'fa' }, { id: 'a2', feed: 'fa' }, { id: 'b1', feed: 'fb' }, { id: 'c1', feed: 'fc' }];
  var d = SG.empty(); SG.add(d, 'Arsenal'); SG.add(d, 'Chelsea');
  var ent = SG.entries(d), title = SG.canon('Arsenal v Chelsea');
  SG.dismiss(d, SG.correctionKey(ent[0], title)); SG.dismiss(d, SG.correctionKey(ent[1], title));
  var res = SG.build(world(feeds, ch, { entries: d }));
  assert.deepStrictEqual(res.rows.map(function (r) { return r.title; }), ['Arsenal v Spurs']);
  assert.strictEqual(res.hidden, 1, 'two names, three feeds, four channels: one programme');
  // Only one of the two names hidden: the other still brings the row back, so nothing is hidden.
  var e = SG.empty(); SG.add(e, 'Arsenal'); SG.add(e, 'Chelsea'); SG.dismiss(e, SG.correctionKey(SG.entries(e)[0], title));
  var half = SG.build(world(feeds, ch, { entries: e }));
  assert.deepStrictEqual(half.rows.map(function (r) { return r.title; }), ['Arsenal v Chelsea', 'Arsenal v Spurs']); assert.strictEqual(half.hidden, 0);
  assert.deepStrictEqual(half.rows[0].by, ['Chelsea'], 'the hidden name is not listed as the reason');
  // Two different programmes are two.
  var f = SG.empty(); SG.add(f, 'Arsenal');
  SG.dismiss(f, SG.correctionKey(SG.entries(f)[0], title)); SG.dismiss(f, SG.correctionKey(SG.entries(f)[0], SG.canon('Arsenal v Spurs')));
  assert.strictEqual(SG.build(world(feeds, ch, { entries: f })).hidden, 2);
});

/* ---------------- docs ---------------- */

test('docs: the ledger, the evolution table and the device matrix record the lane, and the counts agree', function () {
  var mx = read('docs/TEST-MATRIX.md'), head = /Rows: (\d+) \((\d+) apply to LG webOS, (\d+) to Samsung Tizen/.exec(mx), ev = read('docs/EVOLUTION.md');
  assert.ok(head);
  assert.ok(ev.indexOf('(' + head[1] + ' rows; ' + head[2] + ' apply to LG webOS, ' + head[3] + ' to Samsung Tizen') >= 0, 'EVOLUTION quotes the TEST-MATRIX header');
  var rowsN = mx.split('\n').filter(function (l) { return /^\| [A-Za-z0-9-]+ \|/.test(l); }).length;
  assert.ok(rowsN >= 158);
  var row = mx.split('\n').filter(function (l) { return l.indexOf('| SP-2 |') === 0; })[0];
  assert.ok(row && /pending \| pending \|$/.test(row) && /Arabic/.test(row) && /private/i.test(row) && /Kids/.test(row) && /DST|daylight|clock/i.test(row));
  assert.ok(/\| I1 Smart live TV and sports \| IMPLEMENTED AND VERIFIED \(unit\); DEVICE VALIDATION REQUIRED \(SP-2\)/.test(ev));
  var led = read('docs/LEDGER.md'), start = led.indexOf('## My teams & programmes (2026-12-17, lane I1)');
  assert.ok(start >= 0 && /\| Smart sports \(I1\) \| My teams & programmes/.test(led));
  var sec = led.slice(start);
  assert.ok(/Audit/.test(sec) && /Incremental value/i.test(sec) && /NOT supported/.test(sec) && /no scores/i.test(sec) && /no fixtures/i.test(sec) && /no enrichment/i.test(sec), 'the ledger says what it does not do');
  assert.ok(/byDay/.test(sec) && /pruneNumbers/.test(sec), 'the audit findings are recorded');
});
