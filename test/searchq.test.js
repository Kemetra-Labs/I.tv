// Lane G2: search intelligence without an external AI service (js/core/searchq.js) and the small
// Catalog.search addition it relies on (opts.why). Exact / typo / Arabic folding, the deterministic
// query reader (kind, genre, language, year, decade, length limit), field matches on metadata items
// already carry, reasons, collisions with real titles, visibility, version groups, missing metadata,
// no network, index refresh, and the EN / AR words the Search screen shows.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var SQ = require('../js/core/searchq.js');
var CAT = require('../js/core/catalog.js');
var I = require('../js/ui/i18n.js');

function mv(id, title, extra) {
  var o = { id: id, kind: 'movie', title: title, group: 'Movies', url: 'http://h/' + id + '.mp4' };
  for (var k in extra || {}) o[k] = extra[k];
  return o;
}
function sr(id, title, extra) { var o = mv(id, title, extra); o.kind = 'series'; o.url = ''; return o; }
function ch(id, title, group) { return { id: id, kind: 'live', title: title, group: group || 'News', url: 'http://h/' + id + '.ts' }; }
function titles(list) { return list.map(function (i) { return i.title; }); }
function run(c, q, o) { return SQ.run(c, q, o); }
function ids(r) { return r.items.map(function (i) { return i.id; }); }

/* ---------------- what already existed keeps working ---------------- */

test('G2: plain title search is unchanged and first (exact, prefix, typo), and why records each pass', function () {
  var c = new CAT.Catalog([mv('1', 'Inception (2010)'), mv('2', 'The Matrix (1999)'), mv('3', 'Matrix Reloaded'), ch('l', 'Matrix TV')]);
  var why = {};
  var plain = c.search('matirx', { why: why });
  assert.deepStrictEqual(titles(plain), ['The Matrix (1999)', 'Matrix Reloaded', 'Matrix TV']);
  assert.strictEqual(why['2'], 'typo');
  var r = run(c, 'matrix');
  assert.deepStrictEqual(titles(r.items), titles(c.search('matrix')));
  assert.strictEqual(r.titleCount, 3);
  assert.deepStrictEqual(r.understood, []);
  assert.deepStrictEqual(r.why['3'], [{ k: 'title' }]);
  var t = run(c, 'incepton');
  assert.deepStrictEqual(titles(t.items), ['Inception (2010)']);
  assert.deepStrictEqual(t.why['1'], [{ k: 'typo' }]);
  // Without opts.why, Catalog.search returns exactly what it did before.
  assert.deepStrictEqual(c.search('matrix'), c.search('matrix', { why: {} }));
});

test('G2: Arabic diacritics, alef / ya / ta marbuta / hamza variants, Arabic-Indic digits and mixed script', function () {
  var c = new CAT.Catalog([mv('a', 'الأخوة الأعداء'), mv('b', 'إبراهيم الأبيض'), mv('c', 'مدرسة المشاغبين'), mv('d', 'عيسى والمسيح'),
    mv('e', 'رئيس جمهورية نفسه'), mv('f', 'فيلم 42'), mv('g', 'The Matrix مترجم'), mv('h', 'آسف على الإزعاج')]);
  assert.deepStrictEqual(titles(run(c, 'الْأُخُوَّة').items), ['الأخوة الأعداء']);      // harakat and shadda
  assert.deepStrictEqual(titles(run(c, 'ابراهيم الابيض').items), ['إبراهيم الأبيض']);   // إ / أ written as ا
  assert.deepStrictEqual(titles(run(c, 'مدرسه').items), ['مدرسة المشاغبين']);          // ة written as ه
  assert.deepStrictEqual(titles(run(c, 'عيسي').items), ['عيسى والمسيح']);              // ى written as ي
  assert.deepStrictEqual(titles(run(c, 'رييس').items), ['رئيس جمهورية نفسه']);         // hamza on ya
  assert.deepStrictEqual(titles(run(c, 'فيلم ٤٢').items), ['فيلم 42']);                // Arabic-Indic digits
  assert.deepStrictEqual(titles(run(c, 'matrix مترجم').items), ['The Matrix مترجم']);   // mixed scripts in one query
  assert.deepStrictEqual(titles(run(c, 'اسف').items), ['آسف على الإزعاج']);           // آ written as ا
  assert.deepStrictEqual(titles(run(c, 'مدرسة المشاغببن').items), ['مدرسة المشاغبين']); // a typo in Arabic
});

/* ---------------- the query reader ---------------- */

test('G2: parse reads only reliable tokens, EN and AR, and leaves every other word a word', function () {
  function p(q) { var r = SQ.parse(q); return { s: r.structured, k: r.kind, g: r.genres.map(function (g) { return g.id; }), l: r.langs.map(function (l) { return l.code; }), y: r.year, d: r.decade, m: r.maxMin, w: r.words }; }
  assert.deepStrictEqual(p('Arabic action films'), { s: true, k: 'movie', g: ['action'], l: ['AR'], y: 0, d: 0, m: 0, w: [] });
  assert.deepStrictEqual(p('أفلام أكشن عربية'), { s: true, k: 'movie', g: ['action'], l: ['AR'], y: 0, d: 0, m: 0, w: [] });
  assert.deepStrictEqual(p('movies under 90 minutes'), { s: true, k: 'movie', g: [], l: [], y: 0, d: 0, m: 90, w: [] });
  assert.deepStrictEqual(p('أفلام أقل من 90 دقيقة'), { s: true, k: 'movie', g: [], l: [], y: 0, d: 0, m: 90, w: [] });
  assert.strictEqual(p('افلام اقل من ساعتين').m, 120);
  assert.strictEqual(p('أفلام أقل من ساعة').m, 60);
  assert.strictEqual(p('films under an hour').m, 60);
  assert.strictEqual(p('films under 2 hours').m, 120);
  assert.strictEqual(p('films under minutes').m, 0);        // no number: nothing read
  assert.strictEqual(p('films under 9999 minutes').m, 0);   // out of range: nothing read
  assert.deepStrictEqual(p('90s comedy'), { s: true, k: '', g: ['comedy'], l: [], y: 0, d: 1990, m: 0, w: [] });
  assert.strictEqual(p('1980s').d, 1980);
  assert.strictEqual(p('2000s').d, 2000);
  assert.strictEqual(p('افلام التسعينات').d, 1990);
  assert.deepStrictEqual(p('مسلسلات تركية مدبلجة'), { s: true, k: 'series', g: [], l: ['TR', 'DUB'], y: 0, d: 0, m: 0, w: [] });
  assert.deepStrictEqual(p('خيال علمي'), { s: true, k: '', g: ['scifi'], l: [], y: 0, d: 0, m: 0, w: [] }); // the phrase, not fantasy
  assert.deepStrictEqual(p('science fiction'), { s: true, k: '', g: ['scifi'], l: [], y: 0, d: 0, m: 0, w: [] });
  assert.deepStrictEqual(p('films from 2019').y, 2019);
  assert.deepStrictEqual(p('films from 2019').w, []);       // a linking word goes only when something was read
  assert.deepStrictEqual(SQ.parse('documentry', { titleWords: {} }).genres.map(function (g) { return g.id; }), ['documentary']); // one slip in a long genre word
  assert.deepStrictEqual(p('dram').g, []);                  // short words never turn into a genre by a slip
  // Unsupported words are not "understood": they stay words to find.
  assert.deepStrictEqual(p('best funny films'), { s: true, k: 'movie', g: [], l: [], y: 0, d: 0, m: 0, w: ['best', 'funny'] });
  // Nothing reliable: a plain query, every word kept as typed (a lone kind word, too).
  assert.deepStrictEqual(p('the godfather'), { s: false, k: '', g: [], l: [], y: 0, d: 0, m: 0, w: ['the', 'godfather'] });
  assert.deepStrictEqual(p('movies'), { s: false, k: '', g: [], l: [], y: 0, d: 0, m: 0, w: ['movies'] });
  assert.strictEqual(SQ.parse('2150', { maxYear: 2027 }).year, 0); // a future "year" is a word
  assert.strictEqual(SQ.parse('').structured, false);
});

/* ---------------- field-aware matching with reasons ---------------- */

function richCatalog() {
  return new CAT.Catalog([
    mv('m1', 'AR: Desert Storm (2019)', { genre: 'Action, Drama', duration: 85 * 60 }),
    mv('m2', 'Night Chase (2019)', { genre: 'Action', group: 'Arabic Movies', duration: 125 * 60 }),
    mv('m3', 'Laugh Lines (2005)', { genre: 'Comedy' }),
    mv('m4', 'Quiet Harbor (2019)', { genre: 'Drama', duration: 95 * 60, cast: 'Tom Hanks, Robin Wright', director: 'Ron Howard',
      plot: 'A submarine captain returns home after the war.' }),
    mv('m5', 'Action Man (1990)', { genre: 'Family' }),
    mv('m6', '2012 (2009)', { genre: 'Action, Science Fiction', duration: 158 * 60 }),
    mv('m7', 'Old Road (2012)', { genre: 'Drama', duration: 88 * 60 }),
    mv('m8', 'Khalil Returns', { genre: 'Drama', cast: 'Khalil Gibran' }),
    sr('s1', 'Sand Kings (2019)', { genre: 'Action, Adventure', cast: 'Ali Suliman' }),
    mv('m9', 'الطريق', { genre: 'دراما', genreAr: 'أكشن', titleAr: 'الطريق' }),
    mv('m10', 'Lost Signal', { genre: 'Thriller', titleAr: 'الإشارة المفقودة' }),
    ch('l1', 'Action TV')
  ]);
}

test('G2: "Arabic action films" uses title tags and the category name, each result explains itself', function () {
  var c = richCatalog(), r = run(c, 'Arabic action films');
  assert.strictEqual(r.titleCount, 0);
  assert.deepStrictEqual(ids(r), ['m1', 'm2']);
  assert.deepStrictEqual(r.why.m1, [{ k: 'genre', v: 'Action' }, { k: 'lang', v: 'AR' }]);
  assert.deepStrictEqual(r.why.m2, [{ k: 'genre', v: 'Action' }, { k: 'cat', v: 'Arabic Movies' }]);
  assert.strictEqual(SQ.understood(r.understood, I), 'Language: Arabic · Genre: Action · Films');
  assert.strictEqual(SQ.whyText(r.why.m2, I), 'Action · Category: Arabic Movies');
  // The same in Arabic, with TMDB's Arabic genre (genreAr) counted as a genre tag.
  var a = run(c, 'أفلام أكشن');
  assert.deepStrictEqual(ids(a), ['m1', 'm2', 'm6', 'm9']);
  assert.deepStrictEqual(a.why.m9, [{ k: 'genre', v: 'أكشن' }]);
});

test('G2: a title that is a year or holds a genre word is found as a title first', function () {
  var c = richCatalog();
  var y = run(c, '2012');
  assert.strictEqual(y.items[0].title, '2012 (2009)');                        // the film named 2012 first
  assert.strictEqual(y.why.m6[0].k, 'title');
  assert.ok(ids(y).indexOf('m7') > 0);                                         // then a film from 2012
  var a = run(c, 'Action Man');
  assert.strictEqual(a.items[0].title, 'Action Man (1990)');                   // a Family film, still first
  assert.deepStrictEqual(a.why.m5, [{ k: 'title' }]);
  assert.strictEqual(a.titleCount, 1);
  var tv = run(c, 'action tv');
  assert.deepStrictEqual(titles(tv.items).slice(0, 1), ['Action TV']);          // a live channel by its name
});

test('G2: year, decade and length limits; an unknown length is left out and counted, never guessed', function () {
  var c = richCatalog();
  var y = run(c, 'films 2019');
  assert.deepStrictEqual(ids(y), ['m1', 'm2', 'm4']);
  assert.deepStrictEqual(y.why.m4, [{ k: 'year', v: 2019 }]);
  assert.deepStrictEqual(ids(run(c, 'series 2019')), ['s1']);
  assert.deepStrictEqual(ids(run(c, '90s family')), ['m5']);
  var u = run(c, 'movies under 90 minutes');
  assert.deepStrictEqual(ids(u), ['m1', 'm7']);
  assert.deepStrictEqual(u.why.m1, [{ k: 'length', v: 85 }]);
  assert.strictEqual(u.unknownLen, 5);                                          // m3 m5 m8 m9 m10, the films with no length
  assert.strictEqual(SQ.whyText(u.why.m1, I), '85 min');
  var ar = run(c, 'أفلام أقل من ساعتين');
  assert.deepStrictEqual(ids(ar), ['m1', 'm4', 'm7']);
});

test('G2: cast, director, TMDB Arabic title and description words, ranked after title matches', function () {
  var c = richCatalog();
  var t = run(c, 'tom hanks');
  assert.deepStrictEqual(ids(t), ['m4']);
  assert.deepStrictEqual(t.why.m4, [{ k: 'cast', v: 'Tom Hanks' }]);
  assert.strictEqual(SQ.whyText(t.why.m4, I), 'With Tom Hanks');
  assert.deepStrictEqual(run(c, 'ron howard').why.m4, [{ k: 'director', v: 'Ron Howard' }]);
  // Words start a name's words: "ali" finds Ali Suliman by cast, not Khalil Gibran (Khalil Returns is found by
  // its title, as the title search always did); "ibran" finds no one.
  var ali = run(c, 'ali');
  assert.deepStrictEqual(ids(ali), ['m8', 's1']);
  assert.deepStrictEqual(ali.why.m8, [{ k: 'title' }]);
  assert.deepStrictEqual(ali.why.s1, [{ k: 'cast', v: 'Ali Suliman' }]);
  assert.deepStrictEqual(ids(run(c, 'ibran')), []);
  // "khalil": the title match first, the same film is not listed twice for its cast.
  assert.deepStrictEqual(ids(run(c, 'khalil')), ['m8']);
  var al = run(c, 'الإشارة المفقودة');
  assert.deepStrictEqual(ids(al), ['m10']);
  assert.deepStrictEqual(al.why.m10, [{ k: 'alias', v: 'الإشارة المفقودة' }]);
  var pl = run(c, 'submarine');
  assert.deepStrictEqual(ids(pl), ['m4']);
  assert.deepStrictEqual(pl.why.m4, [{ k: 'plot', v: 'submarine' }]);
  assert.deepStrictEqual(ids(run(c, 'after')), []);                             // too common to say anything
  // With a constraint: drama with Tom Hanks.
  var d = run(c, 'drama tom hanks');
  assert.deepStrictEqual(d.why.m4, [{ k: 'cast', v: 'Tom Hanks' }, { k: 'genre', v: 'Drama' }]);
});

test('G2: hidden categories, adult-flagged titles and a Kids profile hide field matches exactly like title matches', function () {
  var c = new CAT.Catalog([
    mv('a', 'Fast Wheels', { genre: 'Action', group: 'Movies' }),
    mv('b', 'Secret Wheels', { genre: 'Action', group: 'Private' }),
    mv('c', 'Late Show', { genre: 'Action', group: 'Movies', adult: 1 }),
    mv('d', 'Toy Car', { genre: 'Action', group: 'Kids Movies', cast: 'Tom Hanks' }),
    mv('e', 'Other', { genre: 'Drama', group: 'Movies', cast: 'Tom Hanks' })
  ]);
  var hidden = { 'movie|Private': 1, __adult: 1 };
  assert.deepStrictEqual(ids(run(c, 'action', { hidden: hidden })), ['a', 'd']);
  var kids = { 'movie|Movies': 1, 'movie|Private': 1, __adult: 1 };
  assert.deepStrictEqual(ids(run(c, 'action', { hidden: kids })), ['d']);
  assert.deepStrictEqual(ids(run(c, 'tom hanks', { hidden: kids })), ['d']);
  assert.deepStrictEqual(ids(run(c, 'wheels', { hidden: hidden })), ['a']);
  // Kinds and onlyIds filters hold for field matches too.
  assert.deepStrictEqual(ids(run(c, 'action', { kinds: { series: 1 } })), []);
  assert.deepStrictEqual(ids(run(c, 'action', { onlyIds: { b: 1 } })), ['b']);
  // A relaxed answer is held to the same gates.
  var r = run(c, 'action 2019', { hidden: kids });
  assert.deepStrictEqual(ids(r), []);
  r.relax.forEach(function (x) { x.items.forEach(function (it) { assert.strictEqual(it.id, 'd'); }); });
});

test('G2: one result per version group, the version the viewer chose stands for it', function () {
  var c = new CAT.Catalog([
    mv('v1', 'Big Heist 4K (2019)', { genre: 'Action', tmdb: '77' }),
    mv('v2', 'Big Heist HD (2019)', { genre: 'Action', tmdb: '77' }),
    mv('v3', 'Other Heist (2019)', { genre: 'Action' })
  ]);
  assert.ok(c.variantGroups >= 1);
  var r = run(c, 'action films');
  assert.deepStrictEqual(ids(r), ['v1', 'v3']);
  var g = c.get('v1')._g;
  var p = run(c, 'action films', { prefer: function (grp) { return grp === g ? 'v2' : ''; } });
  assert.deepStrictEqual(ids(p), ['v2', 'v3']);
  assert.deepStrictEqual(p.why.v2, [{ k: 'genre', v: 'Action' }]);
  // A title match and a field match of the same group give one card, in the title position.
  var t = run(c, 'heist 2019');
  assert.strictEqual(t.items.filter(function (it) { return it._g === g; }).length, 1);
});

test('G2: no metadata: a genre word nobody carries is searched as a word, and the answer says so', function () {
  var c = new CAT.Catalog([mv('1', 'Action Jackson'), mv('2', 'Quiet Days'), mv('3', 'Fast (2019)')]);
  var r = run(c, 'action');
  assert.deepStrictEqual(ids(r), ['1']);
  assert.deepStrictEqual(r.genreMissing, ['action']);
  assert.deepStrictEqual(r.understood, []);
  var f = run(c, 'action films');
  assert.deepStrictEqual(f.genreMissing, ['action']);
  assert.deepStrictEqual(ids(f), ['1']);
  assert.strictEqual(SQ.understood(f.understood, I), 'Films · Words: action');
  // No length anywhere: nothing fits, every film is counted as left out, no relaxed list invents one.
  var u = run(c, 'movies under 90 minutes');
  assert.deepStrictEqual(ids(u), []);
  assert.strictEqual(u.unknownLen, 3);
  assert.deepStrictEqual(u.relax, []);
  assert.deepStrictEqual(ids(run(c, 'comedy')), []);
});

test('G2: when nothing fits, each single constraint whose removal finds something is offered', function () {
  var c = richCatalog();
  var r = run(c, 'comedy 2019');
  assert.deepStrictEqual(ids(r), []);
  assert.deepStrictEqual(r.relax.map(function (x) { return x.drop.k; }), ['genre', 'year']);
  assert.deepStrictEqual(r.relax[0].items.map(function (i) { return i.id; }), ['m1', 'm2', 'm4', 's1']); // without "comedy"
  assert.deepStrictEqual(r.relax[1].items.map(function (i) { return i.id; }), ['m3']);                   // without "2019"
  assert.deepStrictEqual(r.relax[1].why.m3, [{ k: 'genre', v: 'Comedy' }]);
  assert.strictEqual(SQ.conLabel(r.relax[0].drop, I), 'Genre: Comedy');
  I.setLang('ar');
  try {
    assert.strictEqual(SQ.conLabel(r.relax[1].drop, I), 'سنة 2019');
    assert.strictEqual(SQ.understood(r.understood, I), 'النوع: Comedy · سنة 2019');
    assert.strictEqual(SQ.whyText([{ k: 'cast', v: 'Tom Hanks' }, { k: 'length', v: 85 }], I), 'بمشاركة Tom Hanks · 85 د');
  } finally { I.setLang('en'); }
});

test('G2: index refresh: metadata filled after a first search (detail page, TMDB) is found by the next one', function () {
  var c = new CAT.Catalog([mv('1', 'Quiet Harbor'), mv('2', 'Blue Sky')]);
  assert.deepStrictEqual(ids(run(c, 'tom hanks')), []);
  assert.deepStrictEqual(run(c, 'drama').genreMissing, ['drama']);
  var it = c.get('1');
  it.cast = 'Tom Hanks'; it.genre = 'Drama'; it.duration = 80 * 60; it.titleAr = 'الميناء الهادئ';
  assert.deepStrictEqual(ids(run(c, 'tom hanks')), ['1']);
  assert.deepStrictEqual(ids(run(c, 'drama')), ['1']);
  assert.deepStrictEqual(ids(run(c, 'under 90 minutes')), ['1']);
  assert.deepStrictEqual(ids(run(c, 'الميناء')), ['1']);
  it.cast = 'Robin Wright';
  assert.deepStrictEqual(ids(run(c, 'tom hanks')), []);
  assert.deepStrictEqual(ids(run(c, 'robin')), ['1']);
});

test('G2: idle preparation folds metadata in slices; odd separators and empty names in cast stay safe', function () {
  var list = [];
  for (var i = 0; i < 25; i++) list.push(mv('p' + i, 'Film ' + i, i % 2 ? { cast: 'Name' + i + ' Person, , - ,Other_One' } : {}));
  list.push(mv('x', 'Plain'));
  list.push(sr('y', 'Show', { director: 'Ann Lee / Bo Kim | Cy Dee' }));
  var c = new CAT.Catalog(list);
  assert.strictEqual(SQ.prepare(c, 10), false);
  assert.strictEqual(SQ.prepare(c, 10), false);
  assert.strictEqual(SQ.prepare(c, 10), true);
  assert.ok(c.get('p1')._sq && !c.get('p0')._sq, 'only titles that carry metadata get a folded copy');
  var r = run(c, 'name3 person');
  assert.deepStrictEqual(ids(r), ['p3']);
  assert.deepStrictEqual(r.why.p3, [{ k: 'cast', v: 'Name3 Person' }]);
  assert.deepStrictEqual(run(c, 'bo kim').why.y, [{ k: 'director', v: 'Bo Kim' }]);
  assert.deepStrictEqual(ids(run(c, 'lee bo')), []); // words of two different names are not one person
});

test('G2: deterministic, offline and private: no clock, randomness, network or storage in the logic', function () {
  var c = richCatalog();
  assert.deepStrictEqual(run(c, 'action 2019'), run(c, 'action 2019'));
  // The same catalog in another input order gives the same set (order follows the catalog, by design).
  assert.deepStrictEqual(ids(run(c, 'drama')).sort(), ids(run(new CAT.Catalog(CAT.serialize(c.items).reverse()), 'drama')).sort());
  var src = fs.readFileSync(path.join(__dirname, '..', 'js/core/searchq.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  [/XMLHttpRequest/, /fetch\(/, /WebSocket/, /localStorage/, /indexedDB/, /Date\.now/, /new Date/, /Math\.random/, /sendBeacon/].forEach(function (w) {
    assert.ok(!w.test(src), 'searchq.js must not use ' + w);
  });
  // Provider ids are data: '__proto__' / 'constructor' stay plain keys of the reason map.
  var odd = new CAT.Catalog([mv('__proto__', 'Proto Film', { genre: 'Action' }), sr('constructor', 'Ctor', { genre: 'Action', cast: 'Tom Hanks' })]);
  var ro = run(odd, 'action');
  assert.deepStrictEqual(ids(ro), ['__proto__', 'constructor']);
  assert.deepStrictEqual(ro.why['__proto__'], [{ k: 'genre', v: 'Action' }]);
  assert.deepStrictEqual(ids(run(odd, 'tom hanks')), ['constructor']);
  // The folded copies are not persisted: the saved catalog keeps only its own fields.
  SQ.prepare(c, 1e9);
  assert.ok(c.get('m4')._sq);
  assert.ok(!('_sq' in CAT.serialize([c.get('m4')])[0]));
  var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.indexOf('js/core/catalog.js') < html.indexOf('js/core/searchq.js'), 'searchq.js loads after catalog.js');
});

test('G2: the Search screen uses run() and shows reasons, what was understood and the honest empty state', function () {
  var ui = fs.readFileSync(path.join(__dirname, '..', 'js/ui/screens-browse.js'), 'utf8');
  ['SQ.run(app.catalog', 'search.moreFor', 'search.noneAll', 'search.without', 'search.unknownLen', 'search.genreMissing', 'app.hidden()'].forEach(function (s) {
    assert.ok(ui.indexOf(s) >= 0, 'search screen: ' + s);
  });
  ['search.more', 'search.moreFor', 'search.understood', 'search.noneAll', 'search.tryWithout', 'search.without', 'search.unknownLen',
    'search.genreMissing', 'search.c.movie', 'search.c.series', 'search.c.genre', 'search.c.year', 'search.c.decade', 'search.c.under',
    'search.c.lang', 'search.c.words', 'search.why.title', 'search.why.typo', 'search.why.translit', 'search.why.alias', 'search.why.cast',
    'search.why.director', 'search.why.plot', 'search.why.genre', 'search.why.cat'].forEach(function (k) {
    assert.ok(I.strings.en[k], 'en ' + k);
    assert.ok(I.strings.ar[k] && /[\u0600-\u06ff]|^\{v\}$/.test(I.strings.ar[k]), 'ar ' + k);
  });
});

test('G2: a structured query on a 20k catalog stays well inside a keystroke budget', function () {
  var list = [];
  for (var i = 0; i < 20000; i++) list.push(mv('p' + i, 'Title ' + i + ' (' + (1960 + i % 60) + ')', { genre: i % 3 ? 'Drama' : 'Action, Thriller', duration: i % 4 ? 0 : (60 + i % 90) * 60 }));
  var c = new CAT.Catalog(list), t0 = process.hrtime();
  run(c, 'action films under 90 minutes 1999');
  var d = process.hrtime(t0), ms = d[0] * 1e3 + d[1] / 1e6;
  assert.ok(ms < 500, 'took ' + ms + ' ms');
});

/* ---------------- review fixes (independent review of lane G2) ---------------- */

test('G2 review: the "Without ..." lists come from ONE bounded pass, not one catalog pass per constraint', function () {
  var list = [];
  for (var i = 0; i < 1000; i++) list.push(mv('p' + i, 'Title ' + i + ' (' + (1960 + i % 60) + ')', { genre: i % 3 ? 'Drama' : 'Action, Thriller', duration: (60 + i % 90) * 60 }));
  var c = new CAT.Catalog(list), reads = 0;
  // Count how often the search looks at a title (every pass reads each title's kind once).
  c.items.forEach(function (it) { var k = it.kind; Object.defineProperty(it, 'kind', { get: function () { reads++; return k; }, enumerable: true, configurable: true }); });
  var r = run(c, 'arabic action thriller films 1999 under 90 minutes zzz');
  assert.strictEqual(r.items.length, 0);
  assert.ok(r.parsed.cons.length >= 7);
  assert.ok(reads / list.length <= 5, 'passes over the catalog: ' + (reads / list.length));
});

test('G2 review: relaxed lists are capped to the first 6 constraints and an item budget, and stay correct', function () {
  var c = new CAT.Catalog([
    mv('a', 'AR: Dune Road (1999)', { genre: 'Action, Thriller', duration: 80 * 60 }),   // fails only the words
    mv('b', 'Dune Zzz (1999)', { genre: 'Action, Thriller', duration: 80 * 60 }),         // fails only the language
    mv('d', 'AR: Zzz Two (1999)', { genre: 'Action, Thriller', duration: 120 * 60 })      // fails only the length
  ]);
  var r = run(c, 'arabic action thriller films 1999 under 90 minutes zzz');
  assert.deepStrictEqual(r.parsed.cons.map(function (x) { return x.k; }), ['lang', 'genre', 'genre', 'kind', 'year', 'under', 'words']);
  assert.deepStrictEqual(ids(r), []);
  // The 7th constraint (the words) is not offered for dropping; the first six are.
  assert.deepStrictEqual(r.relax.map(function (x) { return x.drop.k + ':' + x.items.map(function (i) { return i.id; }).join(','); }), ['lang:b', 'under:d']);
  assert.deepStrictEqual(r.relax[0].why.b, [{ k: 'words' }, { k: 'genre', v: 'Action' }, { k: 'genre', v: 'Thriller' }, { k: 'year', v: 1999 }, { k: 'length', v: 80 }]);
  // The item budget: only the first title is looked at.
  var b = run(c, 'arabic action thriller films 1999 under 90 minutes zzz', { relaxBudget: 2 });
  assert.deepStrictEqual(b.relax.map(function (x) { return x.drop.k; }), ['lang']);
});

test('G2 review: a many-constraint query that finds nothing stays inside a keystroke budget at 100k titles', function () {
  var list = [];
  for (var i = 0; i < 100000; i++) list.push(mv('p' + i, 'Title ' + i + ' (' + (1960 + i % 60) + ')', { group: i % 7 ? 'Movies' : 'Arabic Movies',
    genre: i % 3 ? 'Drama, Comedy' : 'Action, Thriller', duration: i % 4 ? 0 : (60 + i % 90) * 60, cast: i % 2 ? 'Some Person, Other Name' : '' }));
  var c = new CAT.Catalog(list), q = 'arabic action thriller comedy drama series 1999 under 90 minutes zzz';
  run(c, q); // the first query folds the cast copies (the app does it in idle slices)
  var t0 = process.hrtime();
  run(c, q);
  var d = process.hrtime(t0), ms = d[0] * 1e3 + d[1] / 1e6;
  assert.ok(ms < 400, 'took ' + ms + ' ms');
});

test('G2 review: compound lengths are read whole, and a length read only in part is not read at all', function () {
  function m(q) { return SQ.parse(q).maxMin; }
  assert.strictEqual(m('أقل من ساعة ونصف'), 90);
  assert.strictEqual(m('أفلام أقل من ساعة ونص'), 90);
  assert.strictEqual(m('أقل من ساعة و30 دقيقة'), 90);
  assert.strictEqual(m('أقل من ساعة و 30 دقيقة'), 90);
  assert.strictEqual(m('أقل من ساعتين إلا ربع'), 105);
  assert.strictEqual(m('أقل من ساعتين وربع'), 135);
  assert.strictEqual(m('under an hour and a half'), 90);
  assert.strictEqual(m('films under 1 and a half hours'), 90);
  assert.strictEqual(m('less than 1 hour 30 minutes'), 90);
  assert.strictEqual(m('under 2 hours and a quarter'), 135);
  assert.deepStrictEqual(SQ.parse('أقل من ساعة ونصف').words, []);
  assert.deepStrictEqual(SQ.parse('less than 1 hour 30 minutes').words, []);
  // Something after the length that still talks about a length but cannot be read: never a narrower limit.
  assert.strictEqual(m('films under an hour and a third'), 0);
  assert.strictEqual(m('under 1 hour 30'), 0);
  assert.strictEqual(m('under 90 minutes and a half'), 0);
  assert.strictEqual(m('أقل من ساعة وثلث'), 0);
  // A year after a length is a year.
  var y = SQ.parse('movies under 2 hours 2019');
  assert.strictEqual(y.maxMin, 120);
  assert.strictEqual(y.year, 2019);
});

test('G2 review: a one-slip genre needs 7+ letters, the title word index, and a word no title uses', function () {
  function g(q, tw) { return SQ.parse(q, { titleWords: tw }).genres.map(function (x) { return x.id; }); }
  assert.deepStrictEqual(g('comely', {}), []);                 // 6 letters: never a slip of Comedy
  assert.deepStrictEqual(g('mastery', { mastery: [0] }), []);  // a word of a title: never Mystery
  assert.deepStrictEqual(g('thriler', {}), ['thriller']);
  assert.deepStrictEqual(SQ.parse('thriler').genres, []);       // no word index yet: no slip is read
  var c = new CAT.Catalog([mv('1', 'The Auction House'), mv('2', 'Fast Cars', { genre: 'Action' })]);
  c.prepareSearch(1e9);
  var r = run(c, 'auction');
  assert.deepStrictEqual(ids(r), ['1']);
  assert.deepStrictEqual(r.understood, []);
  var t = new CAT.Catalog([mv('1', 'Night Ride', { genre: 'Thriller' })]);
  assert.deepStrictEqual(ids(run(t, 'thriler films')), []);     // index not built: not read
  t.prepareSearch(1e9);
  assert.deepStrictEqual(ids(run(t, 'thriler films')), ['1']);
});

test('G2 review: an Arabic description without an English one never reads as "undefined"', function () {
  var c = new CAT.Catalog([mv('1', 'Quiet Sea', { plotAr: 'قصة بحار يعود إلى قريته' })]);
  assert.deepStrictEqual(ids(run(c, 'undefined')), []);
  assert.deepStrictEqual(ids(run(c, 'قريته')), ['1']);
  assert.ok(c.get('1')._sq.pn.indexOf('undefined') < 0);
});

test('G2 review: description matching reads the first 500 characters; idle folding waits for the Search screen', function () {
  var filler = new Array(120).join('lorem ');                    // about 714 characters
  var c = new CAT.Catalog([mv('1', 'Early', { plot: 'zebracorn ' + filler }), mv('2', 'Late', { plot: filler + 'unicornfish' })]);
  assert.deepStrictEqual(ids(run(c, 'zebracorn')), ['1']);
  assert.deepStrictEqual(ids(run(c, 'unicornfish')), []);        // past the first 500 characters
  assert.ok(c.get('2')._sq.pn.length <= 502);
  // The app folds metadata copies in idle slices only after the Search screen was opened once.
  var app = fs.readFileSync(path.join(__dirname, '..', 'js/app.js'), 'utf8');
  assert.ok(/app\.searchUsed && ITV\.searchq && !ITV\.searchq\.prepare\(/.test(app), 'prepare gated on app.searchUsed');
  assert.ok(/app\.searchOpened = function/.test(app));
  var ui = fs.readFileSync(path.join(__dirname, '..', 'js/ui/screens-browse.js'), 'utf8');
  assert.ok(/ITV\.screens\.search = function \(app\) \{\s*\/\/[^\n]*\n\s*if \(app\.searchOpened\) app\.searchOpened\(\);/.test(ui), 'the Search screen starts it');
});

test('G2 review: titles left out of a length limit are counted once per version group', function () {
  var c = new CAT.Catalog([
    mv('v1', 'Big Heist 4K (2019)', { tmdb: '77' }), mv('v2', 'Big Heist HD (2019)', { tmdb: '77' }),
    mv('o', 'Other Film'), mv('s', 'Short One', { duration: 80 * 60 })
  ]);
  assert.strictEqual(c.get('v1')._g, c.get('v2')._g);
  var r = run(c, 'movies under 90 minutes');
  assert.deepStrictEqual(ids(r), ['s']);
  assert.strictEqual(r.unknownLen, 2);
});

test('G2 review: leftover words must start a title word in the field pass (cast word starts are not outranked)', function () {
  var c = new CAT.Catalog([mv('k', 'Khalil Returns', { genre: 'Drama' }), mv('a', 'Desert Road', { genre: 'Drama', cast: 'Ali Suliman' })]);
  var r = run(c, 'drama ali');
  assert.deepStrictEqual(ids(r), ['a']);
  assert.deepStrictEqual(r.why.a[0], { k: 'cast', v: 'Ali Suliman' });
  assert.deepStrictEqual(run(c, 'drama ret').why.k, [{ k: 'words' }, { k: 'genre', v: 'Drama' }]);
  assert.deepStrictEqual(ids(run(c, 'ali')), ['k', 'a']);         // the plain title search is unchanged
});

test('G2 review: decade words with or without ال and in English, عائلة is Family, حركة is a word', function () {
  assert.strictEqual(SQ.parse('أفلام تسعينات').decade, 1990);
  assert.strictEqual(SQ.parse('ثمانينات').decade, 1980);
  assert.strictEqual(SQ.parse('السبعينيات').decade, 1970);
  assert.strictEqual(SQ.parse('nineties comedy').decade, 1990);
  assert.strictEqual(SQ.parse('eighties').decade, 1980);
  assert.deepStrictEqual(SQ.parse('أفلام عائلة').genres.map(function (g) { return g.id; }), ['family']);
  assert.strictEqual(SQ.parse('حركة').structured, false);
});
