// Cinematic detail (lane F5): the title's own TMDB logo, fact badges and the cast row.
// Pure logic and the TMDB details answer (fake XHR, no network); the layout itself is CSS,
// verified on a real TV (TEST-MATRIX CIN-1). Ken Burns stays deferred behind gate F3.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var TM = require('../js/core/tmdb.js');
var CD = require('../js/core/cinedetail.js');
var TW = require('./fixtures/tmdb-world.js');
var world = TW.world;
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }

test('pickLogo: Arabic first, then English, then language-less; nothing else', function () {
  var logos = [
    { file_path: '/en.png', iso_639_1: 'en', width: 1000, height: 300, vote_average: 9, vote_count: 50 },
    { file_path: '/none.png', iso_639_1: null, width: 1000, height: 300, vote_average: 9, vote_count: 50 },
    { file_path: '/ar.png', iso_639_1: 'ar', width: 500, height: 200, vote_average: 1, vote_count: 1 },
    { file_path: '/fr.png', iso_639_1: 'fr', width: 2000, height: 600, vote_average: 10, vote_count: 99 }
  ];
  assert.strictEqual(TM.pickLogo(logos), 'https://image.tmdb.org/t/p/w500/ar.png');
  assert.strictEqual(TM.pickLogo(logos.slice(0, 2)), 'https://image.tmdb.org/t/p/w500/en.png');
  assert.strictEqual(TM.pickLogo([logos[1], logos[3]]), 'https://image.tmdb.org/t/p/w500/none.png');
  assert.strictEqual(TM.pickLogo([logos[3]]), '', 'another language is never shown');
  assert.strictEqual(TM.pickLogo([]), '');
  assert.strictEqual(TM.pickLogo(null), '');
  assert.strictEqual(TM.pickLogo('x'), '');
});

test('pickLogo: best-voted inside one language, deterministic, unusable files skipped', function () {
  var logos = [
    { file_path: '/b.png', iso_639_1: 'en', width: 800, height: 200, vote_average: 8, vote_count: 10 },
    { file_path: '/a.png', iso_639_1: 'en', width: 800, height: 200, vote_average: 8, vote_count: 10 },
    { file_path: '/c.png', iso_639_1: 'en', width: 400, height: 100, vote_average: 8, vote_count: 20 },
    { file_path: '/d.svg', iso_639_1: 'ar', width: 1000, height: 300, vote_average: 10, vote_count: 99 },
    { file_path: '/tiny.png', iso_639_1: 'ar', width: 60, height: 20, vote_average: 10, vote_count: 99 },
    { file_path: 'https://evil.example/x.png', iso_639_1: 'ar', width: 1000, height: 300 },
    { file_path: '/../x.png', iso_639_1: 'ar', width: 1000, height: 300 },
    null, { iso_639_1: 'ar' }
  ];
  assert.strictEqual(TM.pickLogo(logos), 'https://image.tmdb.org/t/p/w500/c.png', 'vote count breaks the average tie');
  assert.strictEqual(TM.pickLogo(logos.slice(0, 2)), 'https://image.tmdb.org/t/p/w500/a.png', 'path breaks a full tie, any order');
  assert.strictEqual(TM.pickLogo(logos.slice(0, 2).reverse()), 'https://image.tmdb.org/t/p/w500/a.png');
  assert.strictEqual(TM.pickLogo(logos.slice(3)), '', 'svg, tiny and non-TMDB paths keep the text title');
});

var DETAILS = { id: 27205, overview: 'Dreams.', release_date: '2010-07-15', runtime: 148,
  genres: [{ name: 'Action' }], vote_average: 8.4, vote_count: 3000,
  images: { logos: [{ file_path: '/logo-ar.png', iso_639_1: 'ar', width: 900, height: 260, vote_average: 7, vote_count: 3 }],
    posters: [{ file_path: '/p.png', iso_639_1: 'en' }], backdrops: [] },
  credits: { cast: [{ id: 6193, name: 'Leonardo DiCaprio', character: 'Cobb', profile_path: '/leo.jpg' },
      { id: 24045, name: 'Joseph Gordon-Levitt', character: 'Arthur', profile_path: 'javascript:x' }],
    crew: [{ id: 525, name: 'Christopher Nolan', job: 'Director', profile_path: '/nolan.jpg' }] } };
function handler(url) {
  if (/search\/movie/.test(url)) return { status: 200, body: { results: [{ id: 27205, title: 'Inception', release_date: '2010-07-15' }] } };
  if (/search\/tv/.test(url)) return { status: 200, body: { results: [{ id: 1399, name: 'Show', first_air_date: '2011-04-17' }] } };
  if (/movie\/27205/.test(url)) return { status: 200, body: DETAILS };
  if (/tv\/1399/.test(url)) return { status: 200, body: { id: 1399, name: 'Show', first_air_date: '2011-04-17',
    episode_run_time: [57], created_by: [{ id: 9813, name: 'David Benioff', profile_path: '/db.jpg' }],
    credits: { cast: [{ id: 1223786, name: 'Emilia Clarke', character: 'Daenerys' }], crew: [] } } };
  return { status: 404 };
}

test('details: images ride the same one request; logo, runtime, photos and characters kept', function () {
  var w = world(handler), got;
  w.client().lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e, d) { got = d; });
  assert.strictEqual(w.sent.length, 2, 'search + one details request, no extra request for the logo');
  assert.ok(/append_to_response=credits,similar,images/.test(w.sent[1]), w.sent[1]);
  assert.ok(/include_image_language=ar,en,null/.test(w.sent[1]), w.sent[1]);
  assert.strictEqual(got.logo, 'https://image.tmdb.org/t/p/w500/logo-ar.png');
  assert.strictEqual(got.runtime, 148);
  assert.deepStrictEqual(got.people.cast[0],
    { id: 6193, name: 'Leonardo DiCaprio', photo: 'https://image.tmdb.org/t/p/w185/leo.jpg', character: 'Cobb' });
  assert.deepStrictEqual(got.people.cast[1], { id: 24045, name: 'Joseph Gordon-Levitt', character: 'Arthur' },
    'a profile path that is not a plain TMDB path is dropped, the character stays');
  assert.deepStrictEqual(got.people.dir[0],
    { id: 525, name: 'Christopher Nolan', photo: 'https://image.tmdb.org/t/p/w185/nolan.jpg', job: 'director' });
  // A series: creators keep their job, and an episode length is never claimed as the length.
  var w2 = world(handler), show;
  w2.client().lookup({ kind: 'series', title: 'Show', year: 2011 }, function (e, d) { show = d; });
  assert.strictEqual(show.runtime, 0);
  assert.strictEqual(show.logo, '', 'no images in the answer: no logo, text title stays');
  assert.deepStrictEqual(show.people.dir[0],
    { id: 9813, name: 'David Benioff', photo: 'https://image.tmdb.org/t/p/w185/db.jpg', job: 'creator' });
});

test('fill: logo and film length fill only what is empty; newer people replace photo-less ones', function () {
  var w = world(handler), got;
  w.client().lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e, d) { got = d; });
  var item = { kind: 'movie', title: 'Inception', logo: 'provider-poster', duration: 0,
    tmdbPeople: { cast: [{ id: 6193, name: 'Leonardo DiCaprio' }], dir: [] } };
  var filled = TM.fill(item, got);
  assert.ok(filled.indexOf('tmdbLogo') >= 0 && filled.indexOf('duration') >= 0 && filled.indexOf('tmdbPeople') >= 0, filled.join(','));
  assert.strictEqual(item.tmdbLogo, got.logo);
  assert.strictEqual(item.logo, 'provider-poster', 'the provider poster is a different field and stays');
  assert.strictEqual(item.duration, 148 * 60);
  assert.strictEqual(item.tmdbPeople.cast[0].character, 'Cobb');
  assert.deepStrictEqual(TM.fill(item, got).filter(function (f) { return f === 'tmdbLogo' || f === 'duration'; }), [],
    'filling again changes nothing');
  var provider = { kind: 'movie', duration: 3600 };
  TM.fill(provider, got);
  assert.strictEqual(provider.duration, 3600, 'the provider length wins');
  var bare = { kind: 'movie' };
  assert.deepStrictEqual(TM.fill(bare, { id: 1, logo: '', runtime: 0, people: { cast: [], dir: [] } }), []);
  assert.ok(!bare.tmdbLogo && !bare.duration, 'no logo and no runtime invent nothing');
});

test('cache: an answer saved before logos is asked again once; logo-less is not re-asked', function () {
  var w = world(handler), got;
  var key = TM.cacheKey({ kind: 'movie', title: 'Inception', year: 2010 }, 'en-US');
  w.cache.m[key] = { ts: 0, data: { id: 27205, title: 'Inception', people: { cast: [], dir: [] } } };
  var c = w.client();
  c.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e, d) { got = d; }, { cacheOnly: true });
  assert.strictEqual(w.sent.length, 0, 'a private session keeps serving the saved answer');
  assert.ok(!got.logo);
  c.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e, d) { got = d; });
  assert.ok(w.sent.length > 0 && got.logo, 'refreshed once, with the logo');
  var n = w.sent.length;
  c.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function () {});
  assert.strictEqual(w.sent.length, n, 'and cached now');
  // A title TMDB has no logo for saves logo: '' and is served from cache, never re-asked.
  var w2 = world(handler), show;
  w2.client().lookup({ kind: 'series', title: 'Show', year: 2011 }, function (e, d) { show = d; });
  assert.strictEqual(show.logo, '');
  var n2 = w2.sent.length;
  w2.client().lookup({ kind: 'series', title: 'Show', year: 2011 }, function () {});
  assert.strictEqual(w2.sent.length, n2);
});

test('badges: one row, fixed order, only facts the item really carries', function () {
  var opts = { qualityLabel: function (q) { return q === 4 ? '4K' : ''; },
    minutes: function (n) { return n + ' min'; }, genre: 'Action, Science Fiction, Thriller', langs: ['Arabic', 'English', 'French'] };
  var item = { kind: 'movie', _q: 4, rating: 8.44, year: 2010, duration: 8880, _codec: 'HEVC', group: 'Action Movies' };
  assert.deepStrictEqual(CD.badges(item, opts).map(function (b) { return b.key + ':' + b.text; }),
    ['quality:4K', 'rating:\u2605 8.4', 'year:2010', 'duration:148 min', 'genre:Action', 'genre:Science Fiction',
     'codec:HEVC', 'lang:Arabic', 'lang:English']);
  // Missing facts get no badge; junk values are not dressed up as facts.
  assert.deepStrictEqual(CD.badges({ kind: 'movie' }, {}), []);
  assert.deepStrictEqual(CD.badges(null, opts), []);
  assert.deepStrictEqual(CD.badges({ kind: 'movie', rating: 42, year: 1200, duration: -5 }, {}), []);
  assert.deepStrictEqual(CD.badges({ kind: 'movie', rating: 0, _y: 1999 }, {}),
    [{ key: 'year', text: '1999' }], 'the parsed year counts, a zero rating does not');
  // A series length badge only from a duration the provider really sent (TMDB episode runtime
  // is never filled into it); its category is not repeated when it is the genre.
  assert.deepStrictEqual(CD.badges({ kind: 'series', duration: 3420, year: 2011, group: 'Drama' },
    { minutes: opts.minutes, genre: 'Drama' }).map(function (b) { return b.key; }), ['year', 'duration', 'genre']);
  assert.deepStrictEqual(CD.badges({ kind: 'series', year: 2011 }, { minutes: opts.minutes }).map(function (b) { return b.key; }),
    ['year'], 'no duration sent, no length badge');
});

test('castRow: cast first in billing order, real character / job / photo, initial fallback', function () {
  var item = { director: 'Provider Director', cast: 'Provider Actor',
    tmdbPeople: { dir: [{ id: 525, name: 'Christopher Nolan', job: 'director', photo: 'https://image.tmdb.org/t/p/w185/n.jpg' }],
      cast: [{ id: 6193, name: 'Leonardo DiCaprio', character: 'Cobb', photo: 'https://image.tmdb.org/t/p/w185/l.jpg' },
             { id: 24045, name: 'Joseph Gordon-Levitt', character: 'Arthur' }] } };
  var row = CD.castRow(item, 10);
  assert.deepStrictEqual(row.map(function (p) { return p.name; }),
    ['Leonardo DiCaprio', 'Joseph Gordon-Levitt', 'Provider Actor', 'Christopher Nolan', 'Provider Director']);
  assert.strictEqual(row[0].character, 'Cobb');
  assert.strictEqual(row[0].photo, 'https://image.tmdb.org/t/p/w185/l.jpg');
  assert.strictEqual(row[1].photo, '', 'no photo: the initial circle is the fallback');
  assert.strictEqual(row[1].initial, 'J');
  assert.strictEqual(row[2].character, '', 'a provider name gets no invented character');
  assert.strictEqual(row[3].job, 'director');
  assert.strictEqual(CD.castRow(item, 2).length, 2, 'bounded to the row');
  assert.deepStrictEqual(CD.castRow({}, 10), []);
  assert.deepStrictEqual(CD.castRow(null, 10), []);
  assert.strictEqual(CD.initial('\u0623\u062D\u0645\u062F'), '\u0623', 'an Arabic initial stays Arabic');
  assert.strictEqual(CD.initial(''), '?');
});

test('gates: High contrast keeps the text title; cast photos are modern-tier only', function () {
  var item = { tmdbLogo: 'https://image.tmdb.org/t/p/w500/logo.png' };
  assert.strictEqual(CD.logoFor(item, {}), item.tmdbLogo);
  assert.strictEqual(CD.logoFor(item, { highContrast: true }), '');
  assert.strictEqual(CD.logoFor({}, {}), '', 'no key / TMDB off / no logo: text title');
  assert.strictEqual(CD.logoFor({ tmdbLogo: 'https://evil.example/logo.png' }, {}), '');
  assert.strictEqual(CD.logoFor({ tmdbLogo: 'https://image.tmdb.org/t/p/original/logo.svg' }, {}), '');
  assert.strictEqual(CD.photosFor({ tier: 'modern' }), true);
  assert.strictEqual(CD.photosFor({ tier: 'compat' }), false, 'compat keeps initial circles, downloads nothing extra');
  assert.strictEqual(CD.photosFor(null), false);
});

test('wiring: detail and hero show the logo, badges and cast; keys and menu unchanged', function () {
  var index = read('index.html'), detail = read('js/ui/screen-detail.js'), browse = read('js/ui/screens-browse.js'),
    dom = read('js/ui/dom.js'), css = read('css/app.css');
  assert.ok(index.indexOf('js/core/people.js') < index.indexOf('js/core/cinedetail.js'));
  assert.ok(index.indexOf('js/core/cinedetail.js') < index.indexOf('js/ui/screen-detail.js'));
  assert.ok(detail.indexOf('CD.logoFor(item, cineState())') >= 0 && detail.indexOf('CD.badges(item') >= 0);
  assert.ok(detail.indexOf('CD.castRow(item') >= 0 && detail.indexOf('CD.photosFor(cineState())') >= 0);
  assert.ok(browse.indexOf('ITV.cinedetail.logoFor(item') >= 0, 'the hero shows the same logo');
  assert.ok(dom.indexOf('function titleLogo(') >= 0 && dom.indexOf("fallback.style.display = 'none'") >= 0,
    'the text title stands until the logo really loads');
  // Navigation is untouched: the same zones and the same Cast & crew menu entry.
  assert.ok(detail.indexOf("zone === 'buttons'") >= 0 && detail.indexOf("app.go('person'") >= 0);
  assert.ok(detail.indexOf("t('detail.people')") >= 0);
  // Cinema dims badges and cast, High contrast outlines them, Large text grows them, RTL mirrors.
  assert.ok(/\.scr-detail\.cinema \.detail-badges, \.scr-detail\.cinema \.detail-cast \{ opacity: \.38/.test(css));
  assert.ok(/\.theme-contrast \.detail-badge \{/.test(css) && /\.text-large \.detail-badge \{/.test(css));
  assert.ok(/\[dir=rtl\] \.detail-badge \{/.test(css) && /\[dir=rtl\] \.title-logo-img \{/.test(css));
  assert.ok(!/kenburns|ken-burns/i.test(css), 'no Ken Burns before the F3 device measurements');
  var I = require('../js/ui/i18n.js');
  ['people.cast', 'people.creator'].forEach(function (k) {
    assert.ok(I.strings.en[k] && I.strings.ar[k], k + ' in both languages');
  });
});

test('docs: the lane and its device row are recorded, counts agree', function () {
  var mx = read('docs/TEST-MATRIX.md'), ev = read('docs/EVOLUTION.md');
  var head = /Rows: (\d+) \((\d+) apply to LG webOS, (\d+) to Samsung Tizen/.exec(mx);
  assert.ok(head, 'matrix header');
  assert.ok(ev.indexOf('(' + head[1] + ' rows; ' + head[2] + ' apply to LG webOS, ' + head[3] + ' to Samsung Tizen') >= 0,
    'EVOLUTION quotes the TEST-MATRIX header');
  assert.ok(/\| CIN-1 \|/.test(mx), 'device row CIN-1');
  assert.ok(/F5 Cinematic detail/.test(ev) && /CIN-1/.test(ev), 'lane row F5');
  assert.ok(/Ken Burns/.test(ev) && /F3/.test(ev), 'Ken Burns recorded as deferred behind F3');
});
