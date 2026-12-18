// Round 5: TMDB client with a fake XMLHttpRequest (no network in tests, none needed).
var assert = require('assert');
var test = require('node:test');
var TM = require('../js/core/tmdb.js');

var V3 = '0123456789abcdef0123456789abcdef';
var V4 = 'eyJhbGciOiJIUzI1NiJ9.' + 'eyJhdWQiOiJ4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eCIsInN1YiI6Inh4eCJ9' + '.signaturepartsignaturepart';

// A fake XHR world: every request is recorded; replies come from a handler (url -> {status, body, headers}).
function world(handler) {
  var w = { sent: [], now: 0, timers: [] };
  w.xhr = function () {
    var x = { headers: {}, status: 0, responseText: '' };
    x.open = function (m, url) { x.method = m; x.url = url; };
    x.setRequestHeader = function (k, v) { x.headers[k] = v; };
    x.getResponseHeader = function (k) { return (x.replyHeaders || {})[k] || null; };
    x.send = function () {
      w.sent.push({ url: x.url, headers: x.headers, at: w.now });
      var r = handler(x.url, x);
      if (r === 'error') return x.onerror();
      if (r === 'hold') return;
      x.status = r.status; x.responseText = JSON.stringify(r.body || {}); x.replyHeaders = r.headers || {};
      x.onload();
    };
    return x;
  };
  w.setTimeout = function (fn, ms) { w.timers.push({ fn: fn, at: w.now + ms }); };
  w.tick = function (ms) {
    w.now += ms;
    var due = w.timers.filter(function (t) { return t.at <= w.now; });
    w.timers = w.timers.filter(function (t) { return t.at > w.now; });
    due.forEach(function (t) { t.fn(); });
  };
  w.cache = { m: {}, get: function (k, cb) { cb(null, w.cache.m[k] || null); }, set: function (k, v, cb) { w.cache.m[k] = v; if (cb) cb(null); } };
  w.client = function (key, lang) { return new TM.Client({ key: key || V3, cache: w.cache, xhr: w.xhr, now: function () { return w.now; }, setTimeout: w.setTimeout, lang: lang }); };
  return w;
}
var INCEPTION = { id: 27205, title: 'Inception', original_title: 'Inception', release_date: '2010-07-15', poster_path: '/p.jpg', backdrop_path: '/b.jpg', overview: 'Dreams.' };
function standard(url) {
  if (/search\/movie/.test(url)) {
    if (/query=Inception/.test(url)) return { status: 200, body: { results: [{ id: 1, title: 'Inception: The Cobol Job', release_date: '2010-12-01' }, INCEPTION] } };
    return { status: 200, body: { results: [] } };
  }
  if (/movie\/27205/.test(url)) return { status: 200, body: { id: 27205, overview: 'Dreams within dreams.', release_date: '2010-07-15', poster_path: '/p.jpg', backdrop_path: '/b.jpg',
    genres: [{ id: 1, name: 'Action' }, { id: 2, name: 'Science Fiction' }], vote_average: 8.367, vote_count: 3000,
    credits: { cast: [{ name: 'Leonardo DiCaprio' }, { name: 'Joseph Gordon-Levitt' }] }, belongs_to_collection: null, similar: { results: [{ id: 5 }, { id: 6 }] } } };
  return { status: 404 };
}

test('key types', function () {
  assert.strictEqual(TM.keyType(V3), 'v3');
  assert.strictEqual(TM.keyType(V4), 'v4');
  assert.strictEqual(TM.keyType(''), '');
  assert.strictEqual(TM.keyType('short'), '');
  assert.strictEqual(TM.keyType('0123456789abcdef0123456789abcdef\r\nX-Evil: 1'), ''); // no header injection
  assert.strictEqual(TM.keyType('http://example.com/aaaaaaaaaaaaaaaaaaaa'), '');
});

test('lookup: only title, year and kind go to api.themoviedb.org; clear matches only', function () {
  var w = world(standard), c = w.client(), got;
  c.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e, d) { got = [e, d]; });
  w.tick(1000);
  assert.strictEqual(got[0], null);
  assert.deepStrictEqual(got[1], { id: 27205, title: 'Inception', poster: 'https://image.tmdb.org/t/p/w342/p.jpg', backdrop: 'https://image.tmdb.org/t/p/w1280/b.jpg', logo: '',
    plot: 'Dreams within dreams.', year: 2010, genre: 'Action, Science Fiction', rating: 8.4, voteCount: 3000, runtime: 0, cast: 'Leonardo DiCaprio, Joseph Gordon-Levitt', director: '', people: { cast: [], dir: [] }, collection: null, similar: [5, 6] });
  assert.strictEqual(w.sent.length, 2);
  w.sent.forEach(function (r) {
    assert.strictEqual(r.url.indexOf('https://api.themoviedb.org/3/'), 0);
    // Nothing from the IPTV side: no provider host, path, username or password.
    assert(!/player_api|username|password|\/live\/|\/movie\/u\/|8080|provider/i.test(r.url), r.url);
    assert(/api_key=0123456789abcdef0123456789abcdef/.test(r.url)); // a v3 key goes as api_key
  });
  assert(/query=Inception&/.test(w.sent[0].url) && /year=2010/.test(w.sent[0].url));
  // v4 token: in the Authorization header only, never in the URL.
  var w4 = world(standard), c4 = w4.client(V4);
  c4.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function () {});
  w4.tick(1000);
  assert.strictEqual(w4.sent[0].headers.Authorization, 'Bearer ' + V4);
  assert.strictEqual(w4.sent[0].url.indexOf(V4), -1);
  assert.strictEqual(w4.sent[0].url.indexOf('api_key'), -1);
});

test('lookup: no guessing (wrong year, ambiguous without a year, other titles)', function () {
  var w = world(function (url) {
    if (/search\/movie/.test(url)) return { status: 200, body: { results: [{ id: 1, title: 'Heat', release_date: '1995-12-15' }, { id: 2, title: 'Heat', release_date: '1986-03-14' },
      { id: 3, title: 'Heat Wave', release_date: '2009-01-01' }] } };
    if (/movie\/1\?/.test(url)) return { status: 200, body: { id: 1, overview: 'LA crime.' } };
    return { status: 404 };
  });
  var c = w.client(), r = {};
  c.lookup({ kind: 'movie', title: 'Heat', year: 2001 }, function (e, d) { r.wrongYear = d; });
  w.tick(1000);
  c.lookup({ kind: 'movie', title: 'Heat' }, function (e, d) { r.noYear = d; });
  w.tick(1000);
  c.lookup({ kind: 'movie', title: 'Heat Wave Two', year: 2009 }, function (e, d) { r.other = d; });
  w.tick(1000);
  c.lookup({ kind: 'movie', title: 'Heat', year: 1995 }, function (e, d) { r.ok = d; });
  w.tick(1000);
  assert.strictEqual(r.wrongYear, null);
  assert.strictEqual(r.noYear, null);   // two films called Heat: not picked
  assert.strictEqual(r.other, null);
  assert.strictEqual(r.ok.id, 1);
  assert.strictEqual(r.ok.plot, 'LA crime.');
  assert.strictEqual(r.ok.rating, 0); // too few votes: no rating invented
});

test('cache: answers and misses are kept, then expire', function () {
  var w = world(standard), c = w.client(), n0;
  c.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function () {});
  w.tick(1000);
  n0 = w.sent.length;
  var hit;
  c.lookup({ kind: 'movie', title: 'inception', year: 2010 }, function (e, d) { hit = d; }); // normalized title: same entry
  assert.strictEqual(w.sent.length, n0);
  assert.strictEqual(hit.id, 27205);
  var miss = 'x';
  c.lookup({ kind: 'movie', title: 'Nothing Like This', year: 2001 }, function (e, d) { miss = d; });
  w.tick(1000);
  assert.strictEqual(miss, null);
  var n1 = w.sent.length;
  c.lookup({ kind: 'movie', title: 'Nothing Like This', year: 2001 }, function () {});
  assert.strictEqual(w.sent.length, n1); // negative cache
  w.now += TM.NEG_TTL + 1;
  c.lookup({ kind: 'movie', title: 'Nothing Like This', year: 2001 }, function () {});
  w.tick(1000);
  assert.strictEqual(w.sent.length, n1 + 1); // expired: asked again
  assert.strictEqual(c.stats.hits, 2);
});

test('rate limit: at most 4 requests a second, bounded queue', function () {
  var w = world(function () { return { status: 200, body: { results: [] } }; }), c = w.client();
  var answers = 0, dropped = 0;
  for (var i = 0; i < 20; i++) c.lookup({ kind: 'movie', title: 'Title ' + i, year: 2000 }, function (e) { if (e && e.code === 'dropped') dropped++; else answers++; });
  // Requests start at least 250 ms apart.
  for (var t = 0; t < 40; t++) w.tick(50);
  for (var j = 1; j < w.sent.length; j++) assert(w.sent[j].at - w.sent[j - 1].at >= TM.MIN_GAP, 'gap ' + (w.sent[j].at - w.sent[j - 1].at));
  var inFirstSecond = w.sent.filter(function (s) { return s.at < 1000; }).length;
  assert(inFirstSecond <= 4, inFirstSecond + ' requests in the first second');
  for (var k = 0; k < 200; k++) w.tick(50);
  // The first request starts at once; QUEUE_MAX wait; the oldest of the rest are dropped.
  assert.strictEqual(dropped, 20 - 1 - TM.QUEUE_MAX);
  assert.strictEqual(answers, TM.QUEUE_MAX + 1);
});

test('401 stops every request; 429 pauses; offline caches nothing', function () {
  var status = 401;
  var w = world(function () { return { status: status, headers: { 'Retry-After': '30' } }; }), c = w.client(), errs = [];
  c.lookup({ kind: 'movie', title: 'A', year: 2000 }, function (e) { errs.push(e && e.code); });
  w.tick(1000);
  assert.deepStrictEqual(errs, ['auth']);
  assert.strictEqual(c.state(), 'auth');
  var n = w.sent.length;
  c.lookup({ kind: 'movie', title: 'B', year: 2000 }, function (e) { errs.push(e && e.code); });
  w.tick(1000);
  assert.strictEqual(w.sent.length, n); // nothing sent after a 401
  assert.deepStrictEqual(errs, ['auth', 'auth']);
  assert.deepStrictEqual(w.cache.m, {}); // an error is not a miss

  status = 429;
  var w2 = world(function () { return { status: status, headers: { 'Retry-After': '30' } }; }), c2 = w2.client(), e2 = [];
  c2.lookup({ kind: 'movie', title: 'A', year: 2000 }, function (e) { e2.push(e && e.code); });
  w2.tick(1000);
  assert.deepStrictEqual(e2, ['rate']);
  assert.strictEqual(c2.state(), 'rate');
  var n2 = w2.sent.length;
  c2.lookup({ kind: 'movie', title: 'B', year: 2000 }, function (e) { e2.push(e && e.code); });
  assert.strictEqual(w2.sent.length, n2);
  w2.now += 31000;
  assert.strictEqual(c2.state(), 'ok'); // Retry-After passed
  status = 200;
  c2.lookup({ kind: 'movie', title: 'C', year: 2000 }, function (e) { e2.push(e ? e.code : 'ok'); });
  w2.tick(1000);
  assert.deepStrictEqual(e2, ['rate', 'rate', 'ok']);

  var w3 = world(function () { return 'error'; }), c3 = w3.client(), e3 = [];
  c3.lookup({ kind: 'series', title: 'Offline Show', year: 2020 }, function (e, d) { e3.push(e && e.code, d); });
  w3.tick(1000);
  assert.deepStrictEqual(e3, ['network', undefined]);
  assert.strictEqual(c3.state(), 'offline');
  assert.deepStrictEqual(w3.cache.m, {});
  assert(/search\/tv/.test(w3.sent[0].url) && /first_air_date_year=2020/.test(w3.sent[0].url));

  // No key or a bad one: nothing is sent at all.
  var w4 = world(standard), c4 = w4.client('not a key'), e4;
  c4.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e) { e4 = e && e.code; });
  w4.tick(1000);
  assert.strictEqual(e4, 'auth');
  assert.strictEqual(w4.sent.length, 0);
});

test('fill: only empty fields; the provider wins', function () {
  var item = { id: 'x', kind: 'movie', title: 'Inception', plot: 'Provider plot.', logo: '', year: 0, tmdb: '' };
  var filled = TM.fill(item, { id: 27205, poster: 'https://image.tmdb.org/t/p/w342/p.jpg', backdrop: 'https://image.tmdb.org/t/p/w1280/b.jpg', plot: 'TMDB plot.', year: 2010,
    genre: 'Action', rating: 8.4, cast: 'A, B', collection: { id: 9, name: 'Col' }, similar: [1] });
  assert.deepStrictEqual(filled.sort(), ['backdrop', 'cast', 'genre', 'logo', 'rating', 'year']);
  assert.strictEqual(item.plot, 'Provider plot.');
  assert.strictEqual(item.logo, 'https://image.tmdb.org/t/p/w342/p.jpg');
  assert.deepStrictEqual(item.tmdbCollection, { id: 9, name: 'Col' });
  assert.deepStrictEqual(item.tmdbSimilar, [1]);
  assert.deepStrictEqual(TM.fill(item, null), []);
  // Image paths that are not plain TMDB paths are dropped, not followed.
  var w = world(function (url) {
    if (/search/.test(url)) return { status: 200, body: { results: [{ id: 7, title: 'Odd', release_date: '2001-01-01' }] } };
    return { status: 200, body: { id: 7, poster_path: 'javascript:alert(1)', backdrop_path: '//evil.example/x.jpg' } };
  });
  var got;
  w.client().lookup({ kind: 'movie', title: 'Odd', year: 2001 }, function (e, d) { got = d; });
  w.tick(1000);
  assert.strictEqual(got.poster, '');
  assert.strictEqual(got.backdrop, '');
  assert(/not endorsed or certified by TMDB/.test(TM.ATTRIBUTION));
});

// Review fix: a private session answers from the cache only (nothing sent, nothing written).
test('cacheOnly: cached answers only, no request, no cache write', function () {
  var w = world(standard), c = w.client(), got = [];
  var writes = 0, set = w.cache.set;
  w.cache.set = function (k, v, cb) { writes++; set(k, v, cb); };
  c.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e, d) { got.push([e ? e.code : null, d ? d.id : null]); }, { cacheOnly: true });
  assert.deepStrictEqual(got[0], ['skipped', null]);
  assert.strictEqual(w.sent.length, 0);
  assert.strictEqual(writes, 0);
  // Filled by a normal lookup, the cached answer is then served without a request.
  c.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e, d) { got.push([e ? e.code : null, d ? d.id : null]); });
  w.tick(300); // the details request waits for the rate gap
  var sent = w.sent.length, w0 = writes;
  assert(sent === 2 && writes === 1 && got[1][1] === 27205);
  c.lookup({ kind: 'movie', title: 'Inception', year: 2010 }, function (e, d) { got.push([e ? e.code : null, d ? d.id : null]); }, { cacheOnly: true });
  assert.deepStrictEqual(got[2], [null, 27205]);
  assert.strictEqual(w.sent.length, sent);
  assert.strictEqual(writes, w0);
});

// Arabic synopses: TMDB is asked in Arabic, a real Arabic overview wins on screen in an Arabic UI,
// and anything else leaves the provider's plot exactly as sent.
test('arabic plot: kept apart, shown in Arabic UI only, provider plot untouched', function () {
  var ar = 'يجد لص الأحلام نفسه داخل أحلام الآخرين لزرع فكرة في عقل رجل أعمال.';
  assert.strictEqual(TM.hasArabic(ar), true);
  assert.strictEqual(TM.hasArabic('Dreams within dreams.'), false);
  assert.strictEqual(TM.hasArabic(''), false);
  var item = { id: 'x', kind: 'movie', title: 'Inception', plot: 'Provider plot.', tmdb: '' };
  var filled = TM.fill(item, { id: 27205, plot: ar });
  assert.deepStrictEqual(filled, ['plotAr']);
  assert.strictEqual(item.plot, 'Provider plot.');       // never overwritten
  assert.strictEqual(TM.plotFor(item, 'ar'), ar);        // Arabic UI sees the Arabic synopsis
  assert.strictEqual(TM.plotFor(item, 'en'), 'Provider plot.'); // English UI unchanged
  // No Arabic overview at TMDB (English text back): nothing is claimed, provider plot stays.
  var item2 = { id: 'y', kind: 'series', title: 'Show', plot: 'English provider plot.', tmdb: '' };
  assert.deepStrictEqual(TM.fill(item2, { id: 5, plot: 'English TMDB overview.' }), []);
  assert.strictEqual(TM.plotFor(item2, 'ar'), 'English provider plot.');
  // Empty provider plot still fills as before, Arabic or not.
  var item3 = { id: 'z', kind: 'movie', title: 'Film', plot: '', tmdb: '' };
  TM.fill(item3, { id: 6, plot: ar });
  assert.strictEqual(TM.plotFor(item3, 'ar'), ar);
});

test('season: one Arabic request per season, plots applied per episode, cache split by language', function () {
  var ar1 = 'تصل العائلة إلى المدينة الجديدة وتبدأ حياتها من الصفر تمامًا.';
  var w = world(function (url) {
    if (/tv\/1399\/season\/1/.test(url)) return { status: 200, body: { episodes: [
      { episode_number: 1, overview: ar1 },
      { episode_number: 2, overview: 'English only overview.' },
      { episode_number: 3, overview: '' },
      { episode_number: 'x', overview: ar1 } ] } };
    return { status: 404 };
  });
  var c = w.client(null, 'ar'), got;
  c.season('1399', 1, function (e, d) { got = [e, d]; });
  assert.strictEqual(w.sent.length, 1);
  assert(/tv\/1399\/season\/1\?language=ar/.test(w.sent[0].url), w.sent[0].url);
  assert.strictEqual(got[0], null);
  var eps = [{ episode: 1, plot: 'Provider one.' }, { episode: 2, plot: 'Provider two.' }, { episode: 3, plot: 'Provider three.' }];
  assert.strictEqual(TM.applySeason(eps, got[1].plots), 1);
  assert.strictEqual(TM.plotFor(eps[0], 'ar'), ar1);
  assert.strictEqual(TM.plotFor(eps[1], 'ar'), 'Provider two.');   // no Arabic overview: provider stays
  assert.strictEqual(TM.plotFor(eps[2], 'ar'), 'Provider three.');
  assert.strictEqual(TM.plotFor(eps[0], 'en'), 'Provider one.');   // English UI unaffected
  // Cached: a second ask sends nothing; an English client does not read the Arabic answer.
  var again;
  c.season('1399', 1, function (e, d) { again = d; });
  assert.strictEqual(w.sent.length, 1);
  assert.deepStrictEqual(again, got[1]);
  var en = w.client(null, 'en-US');
  en.season('1399', 1, function () {});
  w.tick(1000);
  assert.strictEqual(w.sent.length, 2);
  assert(/language=en-US/.test(w.sent[1].url), w.sent[1].url);
  // Bad ids/seasons are refused without a request.
  var bad = [];
  c.season('x', 1, function (e) { bad.push(e.code); });
  c.season('1399', -1, function (e) { bad.push(e.code); });
  assert.deepStrictEqual(bad, ['bad', 'bad']);
  assert.strictEqual(w.sent.length, 2);
});
