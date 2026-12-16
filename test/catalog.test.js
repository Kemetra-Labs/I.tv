var assert = require('assert');
var M3U = require('../js/m3u.js');
var CAT = require('../js/core/catalog.js');
var test = require('node:test');

test('catalog', function () {
  var text = [
    '#EXTM3U',
    '#EXTINF:-1 tvg-id="bein1" group-title="Sports | AR",beIN 1',
    'http://h/live/u/p/1.ts',
    '#EXTINF:-1 tvg-id="bein1" group-title="Sports | AR",beIN 1',
    'http://backup/live/u/p/1.ts',
    '#EXTINF:-1 group-title="أطفال",سبيستون',
    'http://h/live/u/p/2.ts',
    '#EXTINF:-1 group-title="General",Channel X',
    'http://h/live/u/p/3.ts',
    '#EXTINF:-1 group-title="VOD Action",Film A',
    'http://h/movie/u/p/10.mp4',
    '#EXTINF:-1 group-title="Series",Great Show S01E02',
    'http://h/series/u/p/21.mp4',
    '#EXTINF:-1 group-title="Series",Great Show S01E01',
    'http://h/series/u/p/20.mp4',
    '#EXTINF:-1 group-title="Series",Great Show S02E01',
    'http://h/series/u/p/22.mp4',
    '#EXTINF:-1 group-title="Series",Lonely Episode Without Pattern',
    'http://h/series/u/p/30.mp4'
  ].join('\n');
  var src = { id: 'sM' };
  var items = CAT.fromM3u(src, M3U.parse(text));
  var cat = new CAT.Catalog(items);

  assert.strictEqual(cat.count('live'), 3);
  assert.strictEqual(cat.duplicates, 1);
  var bein = cat.inGroup('live', 'Sports | AR')[0];
  assert.deepStrictEqual(bein.alts, ['http://backup/live/u/p/1.ts']);
  assert(bein.id.indexOf('http') < 0 && bein.id.indexOf('/u/p') < 0, 'ids never contain URLs');

  // Ids stay stable when the URL (token) changes
  var items2 = CAT.fromM3u(src, M3U.parse(text.replace(/\/u\/p\//g, '/u/NEWTOKEN/')));
  assert.strictEqual(new CAT.Catalog(items2).inGroup('live', 'Sports | AR')[0].id, bein.id);

  // Topical sections from provider categories (Arabic + English), originals preserved
  assert.deepStrictEqual(cat.topics.sports.map(function (i) { return i.title; }), ['beIN 1']);
  assert.deepStrictEqual(cat.topics.kids.map(function (i) { return i.title; }), ['سبيستون']);
  assert.strictEqual(cat.inGroup('live', 'General')[0].topics.length, 0);
  assert.deepStrictEqual(cat.groups.live.map(function (g) { return g.name; }), ['Sports | AR', 'أطفال', 'General']);

  // Series grouping from explicit SxxEyy only; ordering by season then episode
  assert.strictEqual(cat.count('series'), 1);
  var show = cat.kinds.series[0];
  assert.strictEqual(show.title, 'Great Show');
  assert.deepStrictEqual(cat.episodesOf(show).map(function (e) { return e.season + 'x' + e.episode; }), ['1x1', '1x2', '2x1']);
  assert.strictEqual(cat.get(cat.episodesOf(show)[0].id).seriesId, show.id);
  // Without the pattern it is not invented into a series: it becomes a movie
  assert(cat.kinds.movie.some(function (m) { return m.title === 'Lonely Episode Without Pattern'; }));

  // Search: Arabic normalization, multi-word, prefix-first
  assert.strictEqual(cat.search('سبيستون')[0].title, 'سبيستون');
  assert.strictEqual(cat.search('great')[0].title, 'Great Show');
  assert.strictEqual(cat.search('').length, 0);
  assert.strictEqual(cat.search('bein', { hidden: { 'live|Sports | AR': 1 } }).length, 0);

  // Hidden categories
  assert.strictEqual(cat.visibleGroups('live', { 'live|General': 1 }).length, 2);

  // Serialize -> rebuild keeps identity and episodes
  var again = new CAT.Catalog(JSON.parse(JSON.stringify(CAT.serialize(cat.items))));
  assert.strictEqual(again.count('episode'), 3);
  assert.strictEqual(again.get(bein.id).title, 'beIN 1');

  // Recently added only with real timestamps
  assert.strictEqual(cat.recentlyAdded('movie').length, 0);
  // Group index, user-hidden categories and the provider's adult flag
  var ad = new CAT.Catalog([
    { id: 'x:m:1', kind: 'movie', title: 'Family Film', group: 'Movies', url: 'http://h/1.mp4' },
    { id: 'x:m:2', kind: 'movie', title: 'Late Night', group: 'Movies', url: 'http://h/2.mp4', adult: true },
    { id: 'x:m:3', kind: 'movie', title: 'Night Two', group: 'Private', url: 'http://h/3.mp4', adult: true }
  ]);
  assert.strictEqual(ad.inGroup('movie', 'Movies').length, 2);
  assert.deepStrictEqual(ad.adultGroups, { 'movie|Private': 1 });
  var hid = { __adult: 1 };
  assert.deepStrictEqual(ad.inGroup('movie', 'Movies', hid).map(function (i) { return i.id; }), ['x:m:1']);
  assert.strictEqual(ad.search('night', { hidden: hid }).length, 0);
  assert.strictEqual(ad.search('night').length, 2);
  assert.strictEqual(CAT.isHidden(ad.get('x:m:1'), { 'movie|Movies': 1 }), true);
  ad.inGroup('movie', 'Movies').pop(); // callers get a copy, never the index itself
  assert.strictEqual(ad.inGroup('movie', 'Movies').length, 2);

  // Category counts leave out hidden adult titles
  var mv = ad.visibleGroups('movie', hid);
  assert.deepStrictEqual(mv.map(function (g) { return g.name + ':' + g.count; }), ['Movies:1']); // Private holds only adult titles
  assert.strictEqual(ad.groups.movie[0].count, 2); // shared group untouched
  // Reloaded episodes refresh the known objects in place (new URL after a login change)
  var sr = { id: 'x:s:9', kind: 'series', title: 'Show', group: 'Series' };
  var sc = new CAT.Catalog([sr]);
  sc.attachSeasons(sr, [{ season: 1, episodes: [{ id: 'x:e:1', kind: 'episode', title: 'Pilot', url: 'http://old/1.mp4' }] }]);
  var ref = sc.get('x:e:1');
  sc.attachSeasons(sr, [{ season: 1, episodes: [{ id: 'x:e:1', kind: 'episode', title: 'Pilot', url: 'http://new/1.mp4' }, { id: 'x:e:2', kind: 'episode', title: 'Two', url: 'http://new/2.mp4' }] }]);
  assert.strictEqual(sc.get('x:e:1'), ref);
  assert.strictEqual(ref.url, 'http://new/1.mp4');
  assert.strictEqual(sc.episodesOf(sr).length, 2);

  console.log('catalog tests passed');
});

test('own channel numbers reorder lists and swap with the channel that had the number', function () {
  var LIB = require('../js/core/library.js'), S = require('../js/storage.js');
  var items = [];
  for (var i = 1; i <= 5; i++) items.push({ id: 'c' + i, kind: 'live', title: 'C' + i, group: i % 2 ? 'Odd' : 'Even', num: i, url: 'u' + i });
  var c = new CAT.Catalog(items);
  var lib = new LIB.Library(S.makeStore(S.memoryLs()), 'default');
  // C5 becomes 2: C2 takes 5.
  c.renumber(lib.setChannelNumber(c.get('c5'), 2, c.kinds.live));
  assert.deepStrictEqual(c.kinds.live.map(function (x) { return x.id + ':' + x.num; }), ['c1:1', 'c5:2', 'c3:3', 'c4:4', 'c2:5']);
  assert.deepStrictEqual(c.byGroup['live|Odd'].map(function (x) { return x.id; }), ['c1', 'c5', 'c3']);
  // Back to its own number: both entries drop out of the map.
  c.renumber(lib.setChannelNumber(c.get('c5'), 5, c.kinds.live));
  assert.strictEqual(lib.channelNumberCount(), 0);
  assert.deepStrictEqual(c.kinds.live.map(function (x) { return x.num; }), [1, 2, 3, 4, 5]);
  // A number nobody has: no swap; reset restores the provider numbers.
  c.renumber(lib.setChannelNumber(c.get('c1'), 50, c.kinds.live));
  assert.strictEqual(c.kinds.live[4].id, 'c1');
  lib.resetChannelNumbers(); c.renumber({});
  assert.strictEqual(c.kinds.live[0].id, 'c1');
  // Two channels share a number: both move out of the way.
  var d = new CAT.Catalog([{ id: 'x', kind: 'live', title: 'X', group: 'G', num: 3, url: 'a' }, { id: 'y', kind: 'live', title: 'Y', group: 'G', num: 3, url: 'b' },
    { id: 'z', kind: 'live', title: 'Z', group: 'G', num: 9, url: 'c' }]);
  var lib2 = new LIB.Library(S.makeStore(S.memoryLs()), 'default');
  d.renumber(lib2.setChannelNumber(d.get('z'), 3, d.kinds.live));
  assert.deepStrictEqual(d.kinds.live.map(function (x) { return x.id + ':' + x.num; }), ['z:3', 'x:9', 'y:9']);
});

test('numbering the favorites 1, 2, 3… keeps their order and swaps the displaced channels out', function () {
  var LIB = require('../js/core/library.js'), S = require('../js/storage.js');
  function catalog(nums) {
    return new CAT.Catalog(nums.map(function (n, i) {
      return { id: 'c' + (i + 1), kind: 'live', title: 'C' + (i + 1), group: 'G', num: n, url: 'u' + (i + 1) };
    }));
  }
  function shown(c) { return c.kinds.live.map(function (x) { return x.id + ':' + x.num; }); }

  // Favorites C5 then C3 (the order shown) become 1 and 2; C1 and C2, which had 1 and 2, take the
  // numbers the favorites gave up (3 and 5), keeping their relative order. No number is shown twice.
  var store = S.makeStore(S.memoryLs());
  var c = catalog([1, 2, 3, 4, 5, 6]);
  var lib = new LIB.Library(store, 'default');
  lib.toggleFavorite('c5'); lib.toggleFavorite('c3');
  c.renumber(lib.setChannelNumbers([c.get('c5'), c.get('c3')], c.kinds.live, 1));
  assert.deepStrictEqual(shown(c), ['c5:1', 'c3:2', 'c1:3', 'c4:4', 'c2:5', 'c6:6']);
  // Saved per profile, like every own number: a fresh Library for the profile reads them back,
  // another profile is untouched, and the favorites themselves are unchanged.
  assert.deepStrictEqual(new LIB.Library(store, 'default').data.chnum, lib.data.chnum);
  assert.deepStrictEqual(new LIB.Library(store, 'other').data.chnum, {});
  assert.deepStrictEqual(lib.favoriteIds().sort(), ['c3', 'c5']);
  // Numbering again in the same order changes nothing; reset restores the provider numbers.
  c.renumber(lib.setChannelNumbers([c.get('c5'), c.get('c3')], c.kinds.live, 1));
  assert.deepStrictEqual(shown(c), ['c5:1', 'c3:2', 'c1:3', 'c4:4', 'c2:5', 'c6:6']);
  lib.resetChannelNumbers(); c.renumber({});
  assert.deepStrictEqual(shown(c), ['c1:1', 'c2:2', 'c3:3', 'c4:4', 'c5:5', 'c6:6']);

  // A favorite with no number of its own gives nothing back: the displaced channel takes the
  // first number nobody shows, and a number already inside 1…n is not handed out again.
  var d = catalog([1, 2, 0, 4]);
  var lib2 = new LIB.Library(S.makeStore(S.memoryLs()), 'default');
  d.renumber(lib2.setChannelNumbers([d.get('c3'), d.get('c2')], d.kinds.live, 1));
  assert.deepStrictEqual(shown(d), ['c3:1', 'c2:2', 'c1:3', 'c4:4']);

  // Provider duplicates stay duplicates, no worse: both channels that showed 1 move out of the way.
  var e = catalog([1, 1, 7, 8]);
  var lib3 = new LIB.Library(S.makeStore(S.memoryLs()), 'default');
  e.renumber(lib3.setChannelNumbers([e.get('c4'), e.get('c3')], e.kinds.live, 1));
  assert.deepStrictEqual(shown(e), ['c4:1', 'c3:2', 'c1:7', 'c2:8']);

  // Nothing to number: no change, nothing saved.
  var lib4 = new LIB.Library(S.makeStore(S.memoryLs()), 'default');
  assert.deepStrictEqual(lib4.setChannelNumbers([], e.kinds.live, 1), {});
  assert.strictEqual(lib4.channelNumberCount(), 0);
});

// Progressive loading: the sliced build and the staged subsets give the synchronous catalog.
test('BuildJob in small steps equals the synchronous catalog, in the same order', function () {
  function items() {
    return [
      { id: 'x:m:1', kind: 'movie', title: 'Inception (2010) 4K', group: 'Movies', url: 'u1', tmdb: '7' },
      { id: 'x:l:1', kind: 'live', title: 'Sports One', group: 'Sports', url: 'u2' },
      { id: 'x:s:1', kind: 'series', title: 'Great Show (2020)', group: 'Series', url: 'u3',
        seasons: [{ season: 1, episodes: [{ id: 'x:e:1', kind: 'episode', title: 'Pilot', url: 'u4' }] }] },
      { id: 'x:m:2', kind: 'movie', title: 'Inception (2010)', group: 'Movies', url: 'u5' },
      { id: 'x:l:1', kind: 'live', title: 'Sports One', group: 'Sports', url: 'backup' }, // duplicate id
      { id: 'x:m:3', kind: 'movie', title: 'Late Night (2021)', group: 'Private', url: 'u6', adult: true },
      { id: 'x:s:2', kind: 'series', title: 'Great Show (2020) HD', group: 'Series', url: 'u7' },
      { id: 'x:l:2', kind: 'live', title: 'Kids One', group: 'أطفال', url: 'u8' }
    ];
  }
  function shape(c) {
    return {
      items: c.items.map(function (x) { return x.id + '|' + (x._g || '') + '|' + x._ord; }),
      kinds: Object.keys(c.kinds).map(function (k) { return k + ':' + c.kinds[k].map(function (x) { return x.id; }).join(','); }),
      groups: Object.keys(c.groups).map(function (k) { return k + ':' + c.groups[k].map(function (g) { return g.name + '=' + g.count; }).join(','); }),
      variants: Object.keys(c.variants).map(function (k) { return k + ':' + c.variants[k].map(function (x) { return x.id; }).join(','); }),
      duplicates: c.duplicates, adultGroups: c.adultGroups
    };
  }
  var sync = new CAT.Catalog(items());
  var job = new CAT.BuildJob(items()), phases = {}, last = -1, guard = 0;
  while (!job.step(2)) {
    phases[job.phase] = true;
    assert(job.processed >= last && job.processed <= job.total, 'progress only moves forward');
    last = job.processed;
    assert(++guard < 1000, 'the job finishes');
  }
  assert.strictEqual(job.phase, 'done');
  assert.strictEqual(job.processed, job.total);
  assert(phases.grouping, 'grouping is its own sliced phase');
  assert.deepStrictEqual(shape(job.catalog), shape(sync));

  // Staged subsets reuse the same item objects (live, then live + movies, then everything):
  // the final catalog still matches, and saved version groups still apply after a stage set _g.
  var staged = items();
  var liveOnly = new CAT.Catalog(staged.filter(function (it) { return it.kind === 'live'; }));
  assert.deepStrictEqual(liveOnly.items.map(function (x) { return x.id; }), ['x:l:1', 'x:l:2']);
  var withMovies = new CAT.Catalog(staged.filter(function (it) { return it.kind === 'live' || it.kind === 'movie'; }));
  assert.strictEqual(withMovies.count('series'), 0);
  assert(withMovies.get('x:m:1')._g, 'the movie stage grouped its versions');
  var snap = JSON.parse(JSON.stringify(sync.variantSnapshot()));
  var full = new CAT.Catalog(staged, { groups: snap });
  assert.strictEqual(full.groupsRestored, true, 'saved groups apply on reused item objects');
  assert.deepStrictEqual(shape(full), shape(sync));
  // A snapshot that does not fit is rolled back in slices too, then grouping runs.
  var bad = { v: snap.v, pm: snap.pm, y: snap.y, list: snap.list.concat([['vBad', 'movie', 0, 99]]) };
  var job2 = new CAT.BuildJob(items(), { groups: bad });
  guard = 0;
  while (!job2.step(1)) assert(++guard < 1000, 'the rollback job finishes');
  assert.strictEqual(job2.catalog.groupsRestored, false);
  assert.deepStrictEqual(shape(job2.catalog), shape(sync));
});
