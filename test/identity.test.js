// Lane G1: content identity. Saved data follows a title whose id changed ONLY on exact, unique provider evidence;
// a failed or partial refresh never moves or deletes anything. See docs/IDENTITY-AUDIT.md.
var assert = require('assert');
var test = require('node:test');
var S = require('../js/storage.js');
var CAT = require('../js/core/catalog.js');
var ID = require('../js/core/identity.js');
var LIB = require('../js/core/library.js');
var XT = require('../js/core/xtream.js');
var TR = require('../js/core/transfer.js');

var NOW = Date.UTC(2026, 11, 17, 12, 0, 0);
function mem() { return S.makeStore(S.memoryLs()); }
function lib(store, pid) { var l = new LIB.Library(store || mem(), pid || 'default'); clearTimeout(l.timer); return l; }
function movie(src, pid, title, extra) {
  var o = { id: src + ':m:' + pid, sourceId: src, pid: String(pid), kind: 'movie', title: title, group: 'Films', url: 'http://prov.example/movie/u/p/' + pid + '.mp4' };
  for (var k in extra) if (extra.hasOwnProperty(k)) o[k] = extra[k];
  return o;
}
function series(src, pid, title, extra) {
  var o = { id: src + ':s:' + pid, sourceId: src, pid: String(pid), kind: 'series', title: title, group: 'Shows' };
  for (var k in extra) if (extra.hasOwnProperty(k)) o[k] = extra[k];
  return o;
}
function live(src, pid, title, epg, extra) {
  var o = { id: src + ':l:' + pid, sourceId: src, pid: String(pid), kind: 'live', title: title, group: 'TV', epgId: epg || '', url: 'http://prov.example/live/u/p/' + pid + '.ts' };
  for (var k in extra) if (extra.hasOwnProperty(k)) o[k] = extra[k];
  return o;
}
function ep(src, pid, seriesId, s, e, title) {
  return { id: src + ':e:' + pid, sourceId: src, pid: String(pid), kind: 'episode', seriesId: seriesId, season: s, episode: e, title: title || 'Episode ' + e, url: 'http://prov.example/series/u/p/' + pid + '.mp4' };
}
// fresh: every listed source answered whole for every kind.
function opts(extra) {
  var o = { fresh: function () { return true; }, allowed: function () { return true; } };
  for (var k in extra) if (extra.hasOwnProperty(k)) o[k] = extra[k];
  return o;
}
function snapshot(l) { return JSON.stringify(l.data); }

// The saved state a viewer would have for one film.
function saveFilm(l, item, at) {
  l.noteIdentity(item);
  l.data.favorites[item.id] = at || 1000;
  l.data.watchlist[item.id] = at || 1000;
  l.data.progress[item.id] = { pos: 600, dur: 7200, ts: at || 1000, kind: 'movie', seriesId: '', title: item.title, logo: '', season: 0, episode: 0 };
  l.data.history = [{ id: item.id, kind: 'movie', ts: at || 1000, group: 'Films', seriesId: '' }];
  l.data.collections = [{ id: 'c1', name: 'Weekend', ids: [item.id], ts: 1 }];
}

test('the sidecar keeps evidence only: no title text beyond the key, no URL, no login', function () {
  var l = lib();
  var it = movie('sA', 1, 'Inception (2010) [AR]', { tmdb: '27205', year: 2010, url: 'http://prov.example/movie/user/secretpass/1.mp4' });
  l.noteIdentity(it);
  var rec = l.data.ident['sA:m:1'];
  assert.strictEqual(rec.k, 'm'); assert.strictEqual(rec.m, '27205'); assert.strictEqual(rec.tk, 'inception 2010');
  var json = JSON.stringify(l.data.ident);
  assert.ok(json.indexOf('://') < 0 && json.indexOf('secretpass') < 0 && json.indexOf('prov.example') < 0, json);
  // Nothing to verify against (a title without a year or TMDB id): no record at all.
  l.noteIdentity(movie('sA', 2, 'Some Film'));
  assert.ok(!l.data.ident['sA:m:2']);
  // Recorded once; a repeat is free.
  var before = JSON.stringify(l.data.ident);
  l.noteIdentity(it); assert.strictEqual(JSON.stringify(l.data.ident), before);
});

test('URL rotation and category change: ids do not move, nothing is touched', function () {
  var l = lib(), a = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' });
  saveFilm(l, a);
  var rotated = movie('sA', 1, 'Inception (2010)', { tmdb: '27205', url: 'http://new.example/movie/u2/p2/1.mp4', group: 'Sci-Fi' });
  var r = l.reconcileIdentity(new CAT.Catalog([rotated]), opts());
  assert.strictEqual(r.stats.orphans, 0);
  assert.strictEqual(l.data.favorites['sA:m:1'], 1000);
  // M3U: the id is the hash of the title (and tvg-id), never of the URL or the category of a film.
  var src = { id: 'sM' };
  var m1 = CAT.fromM3u(src, [{ name: 'Film (2020)', group: 'A', url: 'http://x/1.mp4', kind: 'movie' }])[0].id;
  var m2 = CAT.fromM3u(src, [{ name: 'Film (2020)', group: 'B', url: 'http://rotated/9.mp4', kind: 'movie' }])[0].id;
  assert.strictEqual(m1, m2);
});

test('Xtream id churn with the same TMDB id: every part of the saved data follows, times kept', function () {
  var l = lib(), a = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' });
  saveFilm(l, a, 5000); l.setVersion('vgroup', a.id);
  l.data.recentLive = [];
  var b = movie('sA', 900, 'Inception (2010)', { tmdb: '27205' });
  var r = l.reconcileIdentity(new CAT.Catalog([b, movie('sA', 2, 'Other (2001)', { tmdb: '5' })]), opts());
  assert.strictEqual(r.stats.moved, 1);
  assert.strictEqual(l.data.favorites['sA:m:900'], 5000); assert.ok(!l.data.favorites['sA:m:1']);
  assert.strictEqual(l.data.watchlist['sA:m:900'], 5000);
  assert.strictEqual(l.data.progress['sA:m:900'].pos, 600); assert.ok(!l.data.progress['sA:m:1']);
  assert.strictEqual(l.data.history[0].id, 'sA:m:900');
  assert.deepStrictEqual(l.data.collections[0].ids, ['sA:m:900']);
  assert.strictEqual(l.versionFor('vgroup'), 'sA:m:900');
  assert.ok(l.data.ident['sA:m:900'] && !l.data.ident['sA:m:1'], 'evidence follows the entry');
  // Written to storage at once (a restart reads the moved data).
  var again = new LIB.Library(l.store, 'default');
  assert.strictEqual(again.data.favorites['sA:m:900'], 5000);
  // The next change is recoverable again: the new id was recorded.
  var c = movie('sA', 901, 'Inception (2010)', { tmdb: '27205' });
  l.reconcileIdentity(new CAT.Catalog([movie('sA', 900, 'Inception (2010)', { tmdb: '27205' })]), opts()); // backfills 900
  assert.ok(l.data.ident['sA:m:900']);
  var r3 = l.reconcileIdentity(new CAT.Catalog([c]), opts());
  assert.strictEqual(r3.stats.moved, 1); assert.strictEqual(l.data.favorites['sA:m:901'], 5000);
});

test('same-name remakes are never linked: other year, other TMDB id', function () {
  var l = lib(), old84 = movie('sA', 1, 'Dune (1984)', { tmdb: '841' });
  saveFilm(l, old84);
  var before = snapshot(l);
  // Only the remake is listed now (the 1984 id vanished).
  var r = l.reconcileIdentity(new CAT.Catalog([movie('sA', 2, 'Dune (2021)', { tmdb: '438631' })]), opts());
  assert.strictEqual(r.stats.moved, 0); assert.strictEqual(r.stats.nomatch, 1);
  assert.strictEqual(snapshot(l).replace(/"ident":\{[^}]*\}[^}]*\}/, ''), before.replace(/"ident":\{[^}]*\}[^}]*\}/, ''));
  assert.strictEqual(l.data.favorites['sA:m:1'], 1000);
  // Same written title and year but a different provider TMDB id: another film.
  var r2 = l.reconcileIdentity(new CAT.Catalog([movie('sA', 3, 'Dune (1984)', { tmdb: '999999' })]), opts());
  assert.strictEqual(r2.stats.moved, 0);
  // Same name, no year at all: not enough evidence, so nothing was even recorded.
  var l2 = lib(); l2.data.favorites['sA:m:5'] = 1; l2.noteIdentity(movie('sA', 5, 'Dune'));
  assert.strictEqual(Object.keys(l2.data.ident).length, 0);
  // Similar titles differ: "Dune Part Two" is not "Dune".
  var r3 = l.reconcileIdentity(new CAT.Catalog([movie('sA', 4, 'Dune Part Two (1984)')]), opts());
  assert.strictEqual(r3.stats.moved, 0);
});

test('title written differently (M3U spelling change) stays unresolved: never similar-title matching', function () {
  var l = lib(), a = movie('sM', 'x', 'Spider-Man (2002)'); // no TMDB id: M3U
  saveFilm(l, a);
  var r = l.reconcileIdentity(new CAT.Catalog([movie('sM', 'y', 'Spiderman (2002)')]), opts());
  assert.strictEqual(r.stats.moved, 0);
  assert.strictEqual(l.data.favorites['sM:m:x'], 1000);
  // A tag added to the same title and year (HD copy vs plain) is a different copy: not moved either.
  var r2 = l.reconcileIdentity(new CAT.Catalog([movie('sM', 'z', 'Spider-Man (2002) FHD')]), opts());
  assert.strictEqual(r2.stats.moved, 0);
  // The same base and year, same tags, new id (e.g. a different tvg-less export): moves.
  var r3 = l.reconcileIdentity(new CAT.Catalog([movie('sM', 'w', 'Spider Man (2002)')]), opts());
  assert.strictEqual(r3.stats.moved, 1); assert.strictEqual(l.data.favorites['sM:m:w'], 1000);
});

test('ambiguity: two matches leave the saved entry exactly as it was', function () {
  var l = lib(), a = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' });
  saveFilm(l, a);
  var cat = new CAT.Catalog([movie('sA', 10, 'Inception (2010)', { tmdb: '27205' }), movie('sA', 11, 'Inception (2010)', { tmdb: '27205' })]);
  var r = l.reconcileIdentity(cat, opts());
  assert.strictEqual(r.stats.ambiguous, 1); assert.strictEqual(r.stats.moved, 0);
  assert.strictEqual(l.data.favorites['sA:m:1'], 1000); assert.ok(!l.data.favorites['sA:m:10']);
});

test('quality: a vanished HD copy does not move to the SD copy that is still listed; same quality does', function () {
  var l = lib(), hd = movie('sA', 1, 'Heat (1995) 1080p', { tmdb: '949' });
  saveFilm(l, hd);
  var r = l.reconcileIdentity(new CAT.Catalog([movie('sA', 2, 'Heat (1995) 480p', { tmdb: '949' })]), opts());
  assert.strictEqual(r.stats.moved, 0);
  var r2 = l.reconcileIdentity(new CAT.Catalog([movie('sA', 3, 'Heat (1995) 1080p', { tmdb: '949' }), movie('sA', 2, 'Heat (1995) 480p', { tmdb: '949' })]), opts());
  assert.strictEqual(r2.stats.moved, 1); assert.ok(l.data.favorites['sA:m:3']);
});

test('two providers: stays inside the saved source; a removed source needs exactly one match elsewhere', function () {
  var l = lib(), a = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' });
  saveFilm(l, a);
  // Provider A is still configured: provider B having the title does not capture A's entry.
  var catB = new CAT.Catalog([movie('sB', 7, 'Inception (2010)', { tmdb: '27205' }), movie('sA', 50, 'Other (2000)', { tmdb: '1' })]);
  var r = l.reconcileIdentity(catB, opts({ present: function (sid) { return sid === 'sA' || sid === 'sB'; } }));
  assert.strictEqual(r.stats.moved, 0);
  // Provider A was removed and added again as sC: one title in sC moves it.
  var r2 = l.reconcileIdentity(new CAT.Catalog([movie('sC', 4, 'Inception (2010)', { tmdb: '27205' })]), opts({ present: function (sid) { return sid === 'sC'; } }));
  assert.strictEqual(r2.stats.moved, 1); assert.strictEqual(l.data.favorites['sC:m:4'], 1000);
  // Two providers both carry it: unresolved.
  var l2 = lib(); saveFilm(l2, a);
  var both = new CAT.Catalog([movie('sC', 4, 'Inception (2010)', { tmdb: '27205' }), movie('sD', 8, 'Inception (2010)', { tmdb: '27205' })]);
  var r3 = l2.reconcileIdentity(both, opts({ present: function (sid) { return sid === 'sC' || sid === 'sD'; } }));
  assert.strictEqual(r3.stats.ambiguous, 1); assert.strictEqual(l2.data.favorites['sA:m:1'], 1000);
});

test('partial or failed refresh: nothing moves from a source or kind that did not answer whole, nothing is deleted', function () {
  var l = lib(), a = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' });
  saveFilm(l, a);
  var churned = new CAT.Catalog([movie('sA', 900, 'Inception (2010)', { tmdb: '27205' })]);
  // That kind failed / was carried / came from the saved copy: stale, so no move.
  var r = l.reconcileIdentity(churned, opts({ fresh: function (sid, kind) { return kind !== 'movie'; } }));
  assert.strictEqual(r.stats.stale, 1); assert.strictEqual(r.stats.moved, 0);
  assert.strictEqual(l.data.favorites['sA:m:1'], 1000);
  // No answer at all (fresh defaults to false): same.
  var r2 = l.reconcileIdentity(churned, { allowed: function () { return true; } });
  assert.strictEqual(r2.stats.moved, 0);
  // A refresh that lost the whole movie list: every entry is still there.
  var before = JSON.stringify([l.data.favorites, l.data.watchlist, l.data.progress, l.data.watched, l.data.history, l.data.collections]);
  var r3 = l.reconcileIdentity(new CAT.Catalog([live('sA', 1, 'News', 'news.x')]), opts());
  assert.strictEqual(r3.stats.moved, 0);
  assert.strictEqual(JSON.stringify([l.data.favorites, l.data.watchlist, l.data.progress, l.data.watched, l.data.history, l.data.collections]), before);
});

test('deleted and reappearing series: kept while gone, intact when it returns with the same id', function () {
  var l = lib(), s = series('sA', 4, 'Show (2020)', { tmdb: '77' });
  l.noteIdentity(s); l.data.watchlist[s.id] = 10;
  l.data.progress['sA:e:44'] = { pos: 300, dur: 2400, ts: 20, kind: 'episode', seriesId: s.id, title: 'Ep', logo: '', season: 1, episode: 2 };
  var gone = new CAT.Catalog([movie('sA', 1, 'Other (2001)')]);
  var r = l.reconcileIdentity(gone, opts());
  assert.strictEqual(r.stats.moved, 0); assert.ok(l.data.watchlist[s.id]); assert.ok(l.data.progress['sA:e:44']);
  var back = new CAT.Catalog([s]);
  l.reconcileIdentity(back, opts());
  assert.ok(l.data.watchlist[s.id]); assert.strictEqual(l.data.progress['sA:e:44'].seriesId, s.id);
});

test('id reuse: a provider that gives an old stream id to another title does not hand it the old title\'s progress', function () {
  var l = lib(), a = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' });
  saveFilm(l, a, 5000);
  var cat = new CAT.Catalog([movie('sA', 1, 'Heat (1995)', { tmdb: '949' }), movie('sA', 2, 'Inception (2010)', { tmdb: '27205' })]);
  var r = l.reconcileIdentity(cat, opts());
  assert.strictEqual(r.stats.moved, 1);
  assert.strictEqual(l.data.favorites['sA:m:2'], 5000); assert.ok(!l.data.favorites['sA:m:1']);
  assert.strictEqual(l.data.progress['sA:m:2'].pos, 600);
  // Without a unique home for the old title the entry stays as saved (and the evidence is not overwritten by the new title).
  var l2 = lib(); saveFilm(l2, a, 5000);
  var r2 = l2.reconcileIdentity(new CAT.Catalog([movie('sA', 1, 'Heat (1995)', { tmdb: '949' })]), opts());
  assert.strictEqual(r2.stats.moved, 0); assert.strictEqual(l2.data.ident['sA:m:1'].m, '27205');
});

test('Kids and adult rules: a target the profile may not see is never used', function () {
  var l = lib(), a = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' });
  saveFilm(l, a);
  var cand = movie('sA', 9, 'Inception (2010)', { tmdb: '27205', adult: true });
  var r = l.reconcileIdentity(new CAT.Catalog([cand]), opts({ allowed: function (it) { return !it.adult; } }));
  assert.strictEqual(r.stats.blocked, 1); assert.strictEqual(r.stats.moved, 0);
  assert.strictEqual(l.data.favorites['sA:m:1'], 1000);
});

test('profiles never mix: reconciling one profile leaves another profile\'s data byte for byte', function () {
  var store = mem(), a = lib(store, 'a'), b = lib(store, 'b');
  var item = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' });
  saveFilm(a, item); saveFilm(b, item); a.flush(); b.flush();
  var keysB = LIB.PROFILE_KEYS.map(function (k) { return JSON.stringify(store.get('p.b.' + k, null)); });
  a.reconcileIdentity(new CAT.Catalog([movie('sA', 900, 'Inception (2010)', { tmdb: '27205' })]), opts());
  assert.ok(a.data.favorites['sA:m:900']);
  assert.deepStrictEqual(LIB.PROFILE_KEYS.map(function (k) { return JSON.stringify(store.get('p.b.' + k, null)); }), keysB);
  assert.ok(LIB.PROFILE_KEYS.indexOf('ident') >= 0, 'removed with its profile');
});

test('live channels: same tvg-id, quality AND normalized name follow; a renamed channel, HD vs SD copies and a reused tvg-id stay', function () {
  var l = lib(), ch = live('sA', 10, 'BBC One HD', 'bbc1.uk');
  l.noteIdentity(ch); l.data.favorites[ch.id] = 77; l.data.chnum[ch.id] = 3; l.data.recentLive = [ch.id];
  var r = l.reconcileIdentity(new CAT.Catalog([live('sA', 11, '|UK| bbc one HD', 'bbc1.uk')]), opts());
  assert.strictEqual(r.stats.moved, 1);
  assert.strictEqual(l.data.favorites['sA:l:11'], 77); assert.strictEqual(l.data.chnum['sA:l:11'], 3); assert.deepStrictEqual(l.data.recentLive, ['sA:l:11']);
  // Same tvg-id and quality but another channel name (a mistyped or reused tvg-id): never moves.
  var l1 = lib(); l1.noteIdentity(ch); l1.data.favorites[ch.id] = 77;
  var r1 = l1.reconcileIdentity(new CAT.Catalog([live('sA', 12, 'CNN HD', 'bbc1.uk')]), opts());
  assert.strictEqual(r1.stats.moved, 0); assert.strictEqual(r1.stats.nomatch, 1); assert.strictEqual(l1.data.favorites[ch.id], 77);
  // A renamed channel (BBC One -> BBC 1) is not provable any more: stays.
  var l1b = lib(); l1b.noteIdentity(ch); l1b.data.favorites[ch.id] = 77;
  assert.strictEqual(l1b.reconcileIdentity(new CAT.Catalog([live('sA', 13, 'BBC 1 HD', 'bbc1.uk')]), opts()).stats.moved, 0);
  // A record made before names were kept (no name key): never moves a live channel.
  var l1c = lib(); l1c.data.favorites[ch.id] = 77; l1c.data.ident[ch.id] = { k: 'l', s: 'sA', t: 1, e: 'bbc1.uk', q: 3 };
  assert.strictEqual(l1c.reconcileIdentity(new CAT.Catalog([live('sA', 14, 'BBC One HD', 'bbc1.uk')]), opts()).stats.moved, 0);
  // Two same-quality channels share the tvg-id and the name: unresolved.
  var l2 = lib(); l2.noteIdentity(ch); l2.data.favorites[ch.id] = 77;
  var r2 = l2.reconcileIdentity(new CAT.Catalog([live('sA', 21, 'BBC One HD', 'bbc1.uk'), live('sA', 22, 'BBC One HD', 'bbc1.uk')]), opts());
  assert.strictEqual(r2.stats.ambiguous, 1);
  // Only an SD copy is listed: a vanished HD channel does not move to it.
  var l3 = lib(); l3.noteIdentity(ch); l3.data.favorites[ch.id] = 77;
  assert.strictEqual(l3.reconcileIdentity(new CAT.Catalog([live('sA', 31, 'BBC One SD', 'bbc1.uk')]), opts()).stats.moved, 0);
  // M3U: a rename changes the id (tvg-id and name are hashed together) and the name no longer matches: stays.
  var src = { id: 'sM' };
  var o = CAT.fromM3u(src, [{ name: 'Chan One', tvgId: 'one.x', group: 'G', url: 'http://x/1', kind: 'live' }])[0];
  var n = CAT.fromM3u(src, [{ name: 'Chan 1', tvgId: 'one.x', group: 'G', url: 'http://x/1', kind: 'live' }])[0];
  assert.notStrictEqual(o.id, n.id);
  var l4 = lib(); l4.noteIdentity(o); l4.data.favorites[o.id] = 5;
  assert.strictEqual(l4.reconcileIdentity(new CAT.Catalog([n]), opts()).stats.moved, 0);
  assert.strictEqual(l4.data.favorites[o.id], 5);
});

test('episodes: renumbered ids follow by season and episode number, only when unique and the target is free', function () {
  var sr = series('sA', 4, 'Show (2020)', { tmdb: '77' });
  function mk() {
    var l = lib();
    l.data.progress['sA:e:100'] = { pos: 300, dur: 2400, ts: 50, kind: 'episode', seriesId: sr.id, title: 'Ep 2', logo: '', season: 1, episode: 2 };
    l.data.watched['sA:e:99'] = 40; // legacy watched has no numbers: unresolved without evidence
    return l;
  }
  var l = mk();
  var list = [ep('sA', 500, sr.id, 1, 1), ep('sA', 501, sr.id, 1, 2), ep('sA', 502, sr.id, 1, 3)];
  var r = l.relinkEpisodes(sr, list);
  assert.strictEqual(r.stats.moved, 1);
  assert.strictEqual(l.data.progress['sA:e:501'].pos, 300); assert.ok(!l.data.progress['sA:e:100']);
  assert.strictEqual(l.data.watched['sA:e:99'], 40, 'no season / episode evidence: untouched');
  // Duplicate numbers in the list (two versions, a special): ambiguous.
  var l2 = mk();
  var r2 = l2.relinkEpisodes(sr, [ep('sA', 501, sr.id, 1, 2), ep('sA', 777, sr.id, 1, 2)]);
  assert.strictEqual(r2.stats.moved, 0); assert.ok(l2.data.progress['sA:e:100']);
  // The target already has its own state: not overwritten.
  var l3 = mk(); l3.data.watched['sA:e:501'] = 90;
  assert.strictEqual(l3.relinkEpisodes(sr, list).stats.moved, 0);
  assert.ok(l3.data.progress['sA:e:100']);
  // An old id still in the list is never moved.
  var l4 = mk();
  assert.strictEqual(l4.relinkEpisodes(sr, [ep('sA', 100, sr.id, 1, 2)]).stats.moved, 0);
  // Season 0 / episode 0 numbering carries no evidence.
  var l5 = lib(); l5.data.progress['sA:e:100'] = { pos: 300, dur: 2400, ts: 50, kind: 'episode', seriesId: sr.id, title: 'Sp', logo: '', season: 0, episode: 0 };
  assert.strictEqual(l5.relinkEpisodes(sr, [ep('sA', 600, sr.id, 0, 0)]).stats.moved, 0);
  // Conflicting evidence (progress says 1x2, the recorded identity says 1x3): unresolved.
  var l6 = mk(); l6.data.ident['sA:e:100'] = { k: 'e', s: 'sA', t: 1, r: sr.id, se: 1, ep: 3 };
  assert.strictEqual(l6.relinkEpisodes(sr, list).stats.moved, 0);
});

test('series id churn: the series, its episode progress and its seriesId references move together (M3U series)', function () {
  var l = lib(), s = series('sA', 4, 'Show (2020)', { tmdb: '77' });
  l.noteIdentity(s); l.data.watchlist[s.id] = 10;
  l.data.progress['sA:e:100'] = { pos: 300, dur: 2400, ts: 50, kind: 'episode', seriesId: s.id, title: 'Ep 2', logo: '', season: 1, episode: 2 };
  var ns = series('sA', 40, 'Show (2020)', { tmdb: '77' });
  ns.seasons = [{ season: 1, name: '', episodes: [ep('sA', 500, ns.id, 1, 1), ep('sA', 501, ns.id, 1, 2)] }];
  var r = l.reconcileIdentity(new CAT.Catalog([ns]), opts());
  assert.strictEqual(r.stats.moved, 1); assert.strictEqual(r.episodes, 1);
  assert.ok(l.data.watchlist[ns.id]);
  assert.strictEqual(l.data.progress['sA:e:501'].seriesId, ns.id);
  assert.ok(!l.data.progress['sA:e:100']);
});

test('legacy data: no sidecar yet. Present titles are recorded at the next whole refresh; earlier churn stays unresolved', function () {
  var store = mem();
  store.set('p.default.favorites', { 'sA:m:1': 111, 'sA:m:2': 222 });
  var l = new LIB.Library(store, 'default'); clearTimeout(l.timer);
  assert.deepStrictEqual(l.data.ident, {});
  // Refresh 1: title 1 still exists, title 2 already churned (no evidence was ever recorded for it).
  var cat1 = new CAT.Catalog([movie('sA', 1, 'Inception (2010)', { tmdb: '27205' }), movie('sA', 77, 'Heat (1995)', { tmdb: '949' })]);
  var r = l.reconcileIdentity(cat1, opts());
  assert.strictEqual(r.backfilled, 1); assert.strictEqual(r.stats.moved, 0);
  assert.strictEqual(l.data.favorites['sA:m:2'], 222);
  // Refresh 2: title 1 churns: recoverable now.
  var r2 = l.reconcileIdentity(new CAT.Catalog([movie('sA', 5, 'Inception (2010)', { tmdb: '27205' })]), opts());
  assert.strictEqual(r2.stats.moved, 1); assert.strictEqual(l.data.favorites['sA:m:5'], 111);
  // A saved sidecar is read back after a restart, and a damaged one is dropped entry by entry.
  var again = new LIB.Library(store, 'default'); clearTimeout(again.timer);
  assert.ok(again.data.ident['sA:m:5']);
  store.set('p.default.ident', { 'sA:m:5': { k: 'm', s: 'sA', t: 1, tk: 'inception 2010' }, bad: 5, worse: { k: 'zz' }, '__proto__x': { k: 'm' }, arr: [1] });
  var damaged = new LIB.Library(store, 'default'); clearTimeout(damaged.timer);
  assert.deepStrictEqual(Object.keys(damaged.data.ident), ['sA:m:5']);
  store.set('p.default.ident', [1, 2]);
  assert.deepStrictEqual(new LIB.Library(store, 'default').data.ident, {});
});

test('the sidecar is bounded and drops the oldest records', function () {
  var m = {}, i;
  for (i = 0; i < ID.IDENT_MAX + 50; i++) ID.note(m, movie('sA', i, 'Film ' + i + ' (2010)'), i + 1);
  assert.strictEqual(Object.keys(m).length, ID.IDENT_MAX);
  assert.ok(!m['sA:m:0'] && m['sA:m:' + (ID.IDENT_MAX + 49)]);
});

test('transfer codes: format unchanged, the sidecar is not carried, codes from before still merge and reconcile', function () {
  var a = lib(null, 'a'), item = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' });
  saveFilm(a, item, NOW - 5000);
  var payload = TR.build(a, null, NOW);
  assert.strictEqual(payload.v, 1);
  assert.ok(!('ident' in payload) && JSON.stringify(payload).indexOf('"tk"') < 0);
  var keys = Object.keys(payload).sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; });
  assert.deepStrictEqual(keys.filter(function (k) { return ['v', 't', 'k', 'd', 'f', 'w', 'x', 'p', 'c', 'g', 'n', 's', 'hd', 'h'].indexOf(k) < 0; }), []);
  return new Promise(function (resolve, reject) {
    TR.encode(payload, {}, function (err, code) {
      if (err) return reject(err);
      TR.decode(code, function (e2, parsed) {
        try {
          assert.ifError(e2);
          var b = lib(null, 'b');
          var res = TR.merge(b, parsed, { check: function () { return 'ok'; } });
          assert.ok(res.added.fav >= 1); assert.ok(b.data.favorites['sA:m:1']);
          assert.deepStrictEqual(b.data.ident, {}, 'a merge records no evidence by itself');
          // The imported title still exists here: the next whole refresh records it, then churn is recoverable.
          b.reconcileIdentity(new CAT.Catalog([item]), opts());
          assert.ok(b.data.ident['sA:m:1']);
          var r = b.reconcileIdentity(new CAT.Catalog([movie('sA', 9, 'Inception (2010)', { tmdb: '27205' })]), opts());
          assert.strictEqual(r.stats.moved, 1);
          resolve();
        } catch (x) { reject(x); }
      }, NOW);
    });
  });
});

/* ---- Xtream: a partial answer must not replace a good saved catalog ---- */

function xtreamGet(plan) {
  return function (url, cb) {
    var a = (url.match(/action=(\w+)/) || [])[1];
    setTimeout(function () {
      if (!a) return cb(null, { user_info: { auth: 1, status: 'Active' }, server_info: {} });
      var v = plan[a];
      if (v === 'err') return cb(new Error('http 500'));
      cb(null, v || []);
    }, 0);
  };
}
var GOOD = {
  get_live_categories: [{ category_id: 1, category_name: 'News' }], get_live_streams: [{ stream_id: 1, name: 'N1', category_id: 1 }],
  get_vod_categories: [{ category_id: 2, category_name: 'XXX Adult' }], get_vod_streams: [{ stream_id: 5, name: 'Film (2001)', category_id: 2, tmdb: '12' }, { stream_id: 6, name: 'Film Two (2002)', category_id: 2 }],
  get_series_categories: [{ category_id: 3, category_name: 'Shows' }], get_series: [{ series_id: 9, name: 'Show (2020)', category_id: 3 }]
};
function withPlan(over) { var p = {}, k; for (k in GOOD) p[k] = GOOD[k]; for (k in over) p[k] = over[k]; return p; }

test('xtream loadCatalog reports failed lists and lists that came without their categories', function () {
  var src = { id: 'sX', server: 'http://x.example', user: 'u', pass: 'p' };
  return new Promise(function (resolve, reject) {
    XT.loadCatalog(src, xtreamGet(withPlan({ get_series: 'err', get_vod_categories: 'err' })), function (err, res) {
      try {
        assert.ifError(err);
        assert.deepStrictEqual(res.failed, ['series']);
        assert.deepStrictEqual(res.degraded, ['movie']);
        assert.deepStrictEqual(res.unsupported, ['series']); // unchanged meaning
        resolve();
      } catch (x) { reject(x); }
    });
  });
});

test('loadAll keeps the saved copy of a kind whose request failed or lost its categories, at most three refreshes in a row', function () {
  var routes = {};
  global.XMLHttpRequest = function () {};
  global.XMLHttpRequest.prototype.open = function (m, url) { this.url = url; };
  global.XMLHttpRequest.prototype.abort = function () {};
  global.XMLHttpRequest.prototype.send = function () {
    var self = this, r = routes[this.url];
    setTimeout(function () { if (!r || r === 'err') { self.onerror(); return; } self.status = 200; self.responseText = JSON.stringify(r); self.onload(); }, 0);
  };
  var SRC = require('../js/core/sources.js');
  var src = { id: 'sX', type: 'xtream', server: 'http://x.example', user: 'u', pass: 'p', name: 'X' };
  function setRoutes(plan) {
    routes = {};
    routes[XT.apiUrl(src)] = { user_info: { auth: 1, status: 'Active' }, server_info: {} };
    Object.keys(plan).forEach(function (a) { routes[XT.apiUrl(src, a)] = plan[a]; });
  }
  var cache = new S.Cache('t-carry');
  function load() { return new Promise(function (res) { SRC.loadAll([src], cache, {}, function (e, r) { res(r); }); }); }
  function kinds(r) { return r.items.map(function (x) { return x.kind; }); }
  return (async function () {
    setRoutes(withPlan({})); var r0 = await load();
    assert.deepStrictEqual(kinds(r0), ['live', 'movie', 'movie', 'series']); assert.strictEqual(r0.status.sX.carried, undefined);
    // Series request fails: the saved series stay, the others are fresh.
    setRoutes(withPlan({ get_series: 'err', get_live_streams: [{ stream_id: 1, name: 'N1 new', category_id: 1 }] }));
    var r1 = await load();
    assert.deepStrictEqual(kinds(r1), ['live', 'movie', 'movie', 'series']);
    assert.strictEqual(r1.items[0].title, 'N1 new'); assert.deepStrictEqual(r1.status.sX.carried, ['series']);
    assert.strictEqual(r1.status.sX.ok, true);
    // The saved copy on disk holds the carried series too (a restart still has them).
    var saved = await new Promise(function (res) { cache.get('cat.sX', function (e, s) { res(s); }); });
    assert.deepStrictEqual(saved.items.map(function (x) { return x.kind; }), ['live', 'movie', 'movie', 'series']);
    // Movie categories fail: the movie list arrives as "Uncategorized"; the saved copy (with the adult category name) stays.
    setRoutes(withPlan({ get_vod_categories: 'err' }));
    var r2 = await load();
    assert.deepStrictEqual(r2.items.filter(function (x) { return x.kind === 'movie'; }).map(function (x) { return x.group; }), ['XXX Adult', 'XXX Adult']);
    assert.deepStrictEqual(r2.status.sX.carried, ['movie']); assert.deepStrictEqual(r2.status.sX.degraded, ['movie']);
    // Limit: after three carried refreshes in a row the provider's own answer is used.
    var r3 = await load(), r4 = await load(), r4b = await load();
    assert.deepStrictEqual(r3.status.sX.carried, ['movie']); assert.deepStrictEqual(r4.status.sX.carried, ['movie']);
    assert.strictEqual(r4b.status.sX.carried, undefined);
    assert.deepStrictEqual(r4b.items.filter(function (x) { return x.kind === 'movie'; }).map(function (x) { return x.group; }), ['Uncategorized', 'Uncategorized']);
    // A good answer replaces everything again.
    setRoutes(withPlan({})); var r5 = await load();
    assert.strictEqual(r5.status.sX.carried, undefined);
    assert.strictEqual(r5.items.filter(function (x) { return x.kind === 'movie'; })[0].group, 'XXX Adult');
    // First load, no saved copy: whatever the provider sent is used (nothing to carry).
    var fresh = new S.Cache('t-carry-fresh');
    setRoutes(withPlan({ get_series: 'err' }));
    var r6 = await new Promise(function (res) { SRC.loadAll([src], fresh, {}, function (e, r) { res(r); }); });
    assert.deepStrictEqual(kinds(r6), ['live', 'movie', 'movie']); assert.strictEqual(r6.status.sX.carried, undefined);
  })();
});

test('a whole refresh with 100000 titles and 1500 saved entries: the repair pass is cheap when nothing changed', function () {
  var items = [], i;
  for (i = 0; i < 100000; i++) items.push(movie('sA', i, 'Film Number ' + i + ' (' + (1950 + (i % 70)) + ')', { tmdb: String(i + 1) }));
  var cat = new CAT.Catalog(items), l = lib();
  for (i = 0; i < 1500; i++) l.data.favorites['sA:m:' + (i * 60)] = 1000 + i;
  var t0 = Date.now();
  var r = l.reconcileIdentity(cat, opts());
  var first = Date.now() - t0;
  assert.strictEqual(r.backfilled, 1500);
  t0 = Date.now(); l.reconcileIdentity(cat, opts()); var second = Date.now() - t0;
  // 200 saved titles churned at once.
  var churned = items.map(function (it, idx) { return idx % 60 === 0 && idx < 12000 ? movie('sA', 'n' + idx, it.title, { tmdb: it.tmdb }) : it; });
  var cat2 = new CAT.Catalog(churned);
  t0 = Date.now(); var r2 = l.reconcileIdentity(cat2, opts()); var third = Date.now() - t0;
  assert.strictEqual(r2.stats.moved, 200);
  console.log('identity reconcile 100k: backfill ' + first + ' ms, no-op ' + second + ' ms, 200 moves ' + third + ' ms');
  assert.ok(first < 3000 && second < 3000 && third < 3000);
});

/* ---- review fixes: refuse first (when unsure, nothing moves) ---- */

test('TMDB id corrected by the provider on the same title: the record is refreshed, nothing moves, no stuck orphan', function () {
  var l = lib(), a = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' });
  saveFilm(l, a, 5000);
  var fixed = movie('sA', 1, 'Inception (2010)', { tmdb: '99999' });
  var r = l.reconcileIdentity(new CAT.Catalog([fixed, movie('sA', 2, 'Inception (2010)', { tmdb: '27205' })]), opts());
  assert.strictEqual(r.stats.orphans, 0); assert.strictEqual(r.stats.moved, 0);
  assert.strictEqual(l.data.favorites['sA:m:1'], 5000); assert.ok(!l.data.favorites['sA:m:2']);
  assert.strictEqual(l.data.ident['sA:m:1'].m, '99999', 'the record follows the corrected id');
  // Saved only in a collection (not backfilled): plan() itself does not call it a reuse.
  var l2 = lib(); l2.noteIdentity(a); l2.data.collections = [{ id: 'c', name: 'W', ids: [a.id], ts: 1 }];
  var r2 = l2.reconcileIdentity(new CAT.Catalog([fixed, movie('sA', 2, 'Inception (2010)', { tmdb: '27205' })]), opts());
  assert.strictEqual(r2.stats.orphans, 0); assert.strictEqual(r2.stats.moved, 0);
  assert.deepStrictEqual(l2.data.collections[0].ids, [a.id]);
  // A different title at that id is still a reuse (the record is not overwritten by the new title).
  assert.strictEqual(ID.note({ 'sA:m:1': ID.fingerprint(a, 1) }, movie('sA', 1, 'Heat (1995)', { tmdb: '949' }), 2, true), false);
});

test('id reuse: state saved for the new occupant after the record was last seen never moves onto the old title', function () {
  var l = lib(), a = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' });
  saveFilm(l, a, 5000);
  var rec = l.data.ident['sA:m:1']; assert.ok(rec.u > 0, 'the record carries its last-seen time');
  // The viewer saved the NEW occupant of the id (newer than the last time the old title was seen there).
  l.data.watched['sA:m:1'] = rec.u + 60000;
  var cat = new CAT.Catalog([movie('sA', 1, 'Heat (1995)', { tmdb: '949' }), movie('sA', 2, 'Inception (2010)', { tmdb: '27205' })]);
  var before = snapshot(l);
  var r = l.reconcileIdentity(cat, opts());
  assert.strictEqual(r.stats.reused, 1); assert.strictEqual(r.stats.moved, 0);
  assert.strictEqual(snapshot(l), before, 'nothing changed');
  // Only untimed state (a channel-number-like entry) after a reuse: unsure, stays.
  var l2 = lib(); l2.noteIdentity(a); l2.data.collections = []; l2.data.chnum[a.id] = 4;
  assert.strictEqual(l2.reconcileIdentity(cat, opts()).stats.moved, 0);
  // Every saved entry older than the last-seen time: moves (as before).
  var l3 = lib(); saveFilm(l3, a, 5000);
  assert.strictEqual(l3.reconcileIdentity(cat, opts()).stats.moved, 1);
  // A seen-again refresh moves the last-seen time forward (written at most twice a day).
  var l4 = lib(); l4.noteIdentity(a); l4.data.favorites[a.id] = 1;
  var u0 = l4.data.ident[a.id].u;
  l4.reconcileIdentity(new CAT.Catalog([a]), opts(), u0 + 1000); // within a step: unchanged
  l4.data.ident[a.id].t = 1;
  ID.reconcile(l4.data, new CAT.Catalog([a]), opts(), u0 + 13 * 3600 * 1000);
  assert.strictEqual(l4.data.ident[a.id].u, u0 + 13 * 3600 * 1000);
});

test('a move never overwrites a resume point, a watched mark or an own channel number of the target; favorites are unioned', function () {
  function setup() { var l = lib(); saveFilm(l, movie('sA', 1, 'Inception (2010)', { tmdb: '27205' }), 5000); return l; }
  var cat = new CAT.Catalog([movie('sA', 900, 'Inception (2010)', { tmdb: '27205' })]);
  var l = setup(); l.data.progress['sA:m:900'] = { pos: 100, dur: 7200, ts: 10, kind: 'movie', seriesId: '', title: 'x', logo: '', season: 0, episode: 0 };
  var r = l.reconcileIdentity(cat, opts());
  assert.strictEqual(r.stats.moved, 0); assert.strictEqual(r.stats.occupied, 1);
  assert.strictEqual(l.data.progress['sA:m:1'].pos, 600); assert.strictEqual(l.data.progress['sA:m:900'].pos, 100);
  var l2 = setup(); l2.data.watched['sA:m:900'] = 7;
  assert.strictEqual(l2.reconcileIdentity(cat, opts()).stats.moved, 0); assert.ok(l2.data.favorites['sA:m:1']);
  // A live channel with a number of its own at the target.
  var ch = live('sA', 10, 'BBC One HD', 'bbc1.uk'), l3 = lib();
  l3.noteIdentity(ch); l3.data.favorites[ch.id] = 77; l3.data.chnum[ch.id] = 3;
  var tgt = live('sA', 11, 'BBC One HD', 'bbc1.uk'); l3.data.chnum[tgt.id] = 9;
  assert.strictEqual(l3.reconcileIdentity(new CAT.Catalog([tgt]), opts()).stats.moved, 0);
  assert.strictEqual(l3.data.chnum[ch.id], 3); assert.strictEqual(l3.data.chnum[tgt.id], 9);
  // The target already a favorite: the entry moves and the newer time stays.
  var l4 = setup(); l4.data.favorites['sA:m:900'] = 9000;
  assert.strictEqual(l4.reconcileIdentity(cat, opts()).stats.moved, 1);
  assert.strictEqual(l4.data.favorites['sA:m:900'], 9000); assert.ok(!l4.data.favorites['sA:m:1']);
});

test('two orphans that map to one target: neither moves (movies and episodes); a target that is itself an orphan is not used', function () {
  var l = lib(), a = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' }), b = movie('sA', 2, 'Inception (2010)', { tmdb: '27205' });
  saveFilm(l, a, 5000); saveFilm(l, b, 6000);
  var r = l.reconcileIdentity(new CAT.Catalog([movie('sA', 9, 'Inception (2010)', { tmdb: '27205' })]), opts());
  assert.strictEqual(r.stats.moved, 0); assert.strictEqual(r.stats.ambiguous, 2);
  assert.ok(l.data.favorites['sA:m:1'] && l.data.favorites['sA:m:2'] && !l.data.favorites['sA:m:9']);
  // Episodes: two saved episode ids (e.g. two versions) with the same season / episode go to one new id: neither.
  var sr = series('sA', 4, 'Show (2020)', { tmdb: '77' }), l2 = lib();
  l2.data.progress['sA:e:100'] = { pos: 300, dur: 2400, ts: 50, kind: 'episode', seriesId: sr.id, title: 'E', logo: '', season: 1, episode: 2 };
  l2.data.progress['sA:e:101'] = { pos: 200, dur: 2400, ts: 40, kind: 'episode', seriesId: sr.id, title: 'E', logo: '', season: 1, episode: 2 };
  var re = l2.relinkEpisodes(sr, [ep('sA', 500, sr.id, 1, 2)]);
  assert.strictEqual(re.stats.moved, 0); assert.strictEqual(re.stats.ambiguous, 2);
  assert.ok(l2.data.progress['sA:e:100'] && l2.data.progress['sA:e:101'] && !l2.data.progress['sA:e:500']);
  // An orphan whose target is another orphan (a reused id that is itself leaving) is not used as a target.
  var l3 = lib(), x = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' }), y = movie('sA', 5, 'Heat (1995)', { tmdb: '949' });
  saveFilm(l3, x, 5000); saveFilm(l3, y, 5000);
  var cat3 = new CAT.Catalog([movie('sA', 1, 'Heat (1995)', { tmdb: '949' }), movie('sA', 2, 'Inception (2010)', { tmdb: '27205' })]);
  var r3 = l3.reconcileIdentity(cat3, opts());
  assert.strictEqual(r3.stats.moved, 1); assert.strictEqual(r3.stats.occupied, 1, JSON.stringify(r3.stats));
  assert.strictEqual(l3.data.favorites['sA:m:5'], 5000, 'the one whose target is leaving stays where it was');
  assert.ok(l3.data.favorites['sA:m:2'] === 5000, 'the film that has a unique home moves');
});

test('apply is safe for odd ids and atomic: a failure while computing leaves the data untouched', function () {
  var l = lib();
  l.data.favorites['sA:m:1'] = 10; l.data.favorites.constructor = 11;
  l.data.history = [{ id: 'constructor', kind: 'movie', ts: 5, group: '', seriesId: '' }, { id: 'sA:m:1', kind: 'movie', ts: 6, group: '', seriesId: '' }, null, { id: 'toString', ts: 1 }];
  l.data.recentLive = ['constructor', 'sA:m:1'];
  var ch = ID.apply(l.data, { 'sA:m:1': 'sA:m:2', constructor: 'sA:m:3' });
  assert.ok(ch.indexOf('favorites') >= 0 && ch.indexOf('history') >= 0);
  assert.strictEqual(l.data.favorites['sA:m:2'], 10); assert.strictEqual(l.data.favorites['sA:m:3'], 11);
  assert.deepStrictEqual(l.data.history.map(function (h) { return h.id; }), ['sA:m:3', 'sA:m:2', 'toString']);
  assert.deepStrictEqual(l.data.recentLive, ['sA:m:3', 'sA:m:2']);
  // A malformed collection throws while computing: no key was changed in memory.
  var l2 = lib(); l2.data.favorites['sA:m:1'] = 10; l2.data.progress['sA:m:1'] = { pos: 1, dur: 2, ts: 3, kind: 'movie', seriesId: '' };
  l2.data.collections = [{ id: 'c', name: 'x', ids: null, ts: 1 }];
  var before = snapshot(l2);
  assert.throws(function () { ID.apply(l2.data, { 'sA:m:1': 'sA:m:2' }); });
  assert.strictEqual(snapshot(l2), before);
  // An odd id in the saved data cannot be mistaken for a listed one or for an orphan.
  var l3 = lib(); l3.data.favorites.constructor = 1; l3.data.ident.constructor = { k: 'm', s: 'sA', t: 1, tk: 'x 2000' };
  assert.doesNotThrow(function () { l3.reconcileIdentity(new CAT.Catalog([movie('sA', 1, 'Other (2001)')]), opts()); });
});

test('privacy: the sidecar is cleared with the watch history and with "reset recommendations and history"; unsaved ids are pruned', function () {
  var l = lib(), a = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' });
  saveFilm(l, a, 5000);
  assert.ok(l.data.ident[a.id]);
  l.clearHistory(); assert.deepStrictEqual(l.data.ident, {});
  assert.deepStrictEqual(new LIB.Library(l.store, 'default').data.ident, {}, 'written at once');
  // Saved ids are recorded again at the next whole refresh.
  l.reconcileIdentity(new CAT.Catalog([a]), opts()); assert.ok(l.data.ident[a.id]);
  l.resetRecommendations(false); assert.ok(l.data.ident[a.id], 'only the recommendation signals reset');
  l.resetRecommendations(true); assert.deepStrictEqual(l.data.ident, {});
  // A record for something saved nowhere any more is dropped at the next refresh; a saved one stays.
  var l2 = lib(), b = movie('sA', 2, 'Heat (1995)', { tmdb: '949' });
  saveFilm(l2, a, 5000); l2.noteIdentity(b);
  assert.ok(l2.data.ident[b.id]);
  l2.reconcileIdentity(new CAT.Catalog([a, b]), opts());
  assert.ok(l2.data.ident[a.id] && !l2.data.ident[b.id]);
  // The series of a saved episode keeps its record.
  var l3 = lib(), sr = series('sA', 4, 'Show (2020)', { tmdb: '77' });
  l3.data.progress['sA:e:100'] = { pos: 300, dur: 2400, ts: 50, kind: 'episode', seriesId: sr.id, title: 'E', logo: '', season: 1, episode: 2 };
  l3.noteIdentity(sr);
  l3.reconcileIdentity(new CAT.Catalog([sr]), opts()); assert.ok(l3.data.ident[sr.id]);
});

test('an orphan found unmatched for this catalog is not searched for again until the catalog or the answers change', function () {
  var l = lib(), a = movie('sA', 1, 'Inception (2010)', { tmdb: '27205' }), items = [], i;
  saveFilm(l, a, 5000);
  for (i = 0; i < 200; i++) items.push(movie('sA', 100 + i, 'Other Film ' + i + ' (2001)', { tmdb: String(i + 1000) }));
  var cat = new CAT.Catalog(items), real = CAT.titleKey, calls = 0;
  CAT.titleKey = function (it) { calls++; return real(it); };
  try {
    var r1 = l.reconcileIdentity(cat, opts()); var first = calls;
    assert.strictEqual(r1.stats.nomatch, 1); assert.strictEqual(r1.stats.skipped, 0); assert.ok(first >= 200, 'first refresh scans: ' + first);
    assert.ok(l.data.ident[a.id].x);
    calls = 0;
    var r2 = l.reconcileIdentity(cat, opts());
    assert.strictEqual(r2.stats.skipped, 1); assert.strictEqual(r2.stats.nomatch, 1); assert.ok(calls < 10, 'no scan: ' + calls);
    // A restart keeps the memory.
    LIB.PROFILE_KEYS.forEach(function (k) { l.dirty[k] = true; }); l.flush();
    var again = new LIB.Library(l.store, 'default'); clearTimeout(again.timer);
    calls = 0; assert.strictEqual(again.reconcileIdentity(cat, opts()).stats.skipped, 1); assert.ok(calls < 10);
    // The catalog changed (the title came back under a new id): searched again and found.
    calls = 0;
    var r3 = l.reconcileIdentity(new CAT.Catalog(items.concat([movie('sA', 900, 'Inception (2010)', { tmdb: '27205' })])), opts());
    assert.strictEqual(r3.stats.moved, 1); assert.ok(calls >= 200);
    // The answers changed (that kind was not whole last time, whole now): the memory does not hide a match.
    var l2 = lib(); saveFilm(l2, a, 5000);
    var cat2 = new CAT.Catalog(items.concat([movie('sA', 901, 'Inception (2010) 480p', { tmdb: '27205' })]));
    assert.strictEqual(l2.reconcileIdentity(cat2, opts()).stats.nomatch, 1);
    assert.strictEqual(l2.reconcileIdentity(cat2, opts({ present: function () { return false; } })).stats.skipped, 0);
  } finally { CAT.titleKey = real; }
});

/* ---- a carried Xtream kind belongs to the server it came from ---- */

test('carry-over needs the saved copy of the same server and account: an edited source never shows the old server\'s titles', function () {
  var routes = {};
  global.XMLHttpRequest = function () {};
  global.XMLHttpRequest.prototype.open = function (m, url) { this.url = url; };
  global.XMLHttpRequest.prototype.abort = function () {};
  global.XMLHttpRequest.prototype.send = function () {
    var self = this, r = routes[this.url];
    setTimeout(function () { if (!r || r === 'err') { self.onerror(); return; } self.status = 200; self.responseText = JSON.stringify(r); self.onload(); }, 0);
  };
  var SRC = require('../js/core/sources.js');
  function setRoutes(src, plan) {
    routes[XT.apiUrl(src)] = { user_info: { auth: 1, status: 'Active' }, server_info: {} };
    Object.keys(plan).forEach(function (a) { routes[XT.apiUrl(src, a)] = plan[a]; });
  }
  var A = { id: 'sX', type: 'xtream', server: 'http://old.example:8080', user: 'u', pass: 'p', name: 'X' };
  var cache = new S.Cache('t-fp');
  function load(src) { return new Promise(function (res) { SRC.loadAll([src], cache, {}, function (e, r) { res(r); }); }); }
  function kinds(r) { return r.items.map(function (x) { return x.kind; }); }
  // The fingerprint is a hash: no host, user or password in it; stable for one account, different for another.
  var fp = SRC.fingerprint(A);
  assert.ok(/^[0-9a-f]{8}$/.test(fp) && fp.indexOf('old') < 0);
  assert.strictEqual(SRC.fingerprint(Object.assign({}, A, { pass: 'changed' })), fp, 'a password change is the same account');
  assert.strictEqual(SRC.fingerprint(Object.assign({}, A, { server: 'HTTP://OLD.example:8080/' })), fp);
  assert.notStrictEqual(SRC.fingerprint(Object.assign({}, A, { server: 'http://new.example:8080' })), fp);
  assert.notStrictEqual(SRC.fingerprint(Object.assign({}, A, { user: 'other' })), fp);
  assert.notStrictEqual(SRC.fingerprint(Object.assign({}, A, { type: 'm3u', url: 'http://old.example:8080/x.m3u' })), fp);
  return (async function () {
    setRoutes(A, withPlan({})); await load(A);
    var saved = await new Promise(function (res) { cache.get('cat.sX', function (e, s) { res(s); }); });
    assert.strictEqual(saved.fp, fp); assert.ok(JSON.stringify(saved.fp).indexOf('old.example') < 0);
    // Same account (only the password changed) and the series request fails: carried as before.
    var A2 = Object.assign({}, A, { pass: 'p2' });
    setRoutes(A2, withPlan({ get_series: 'err' }));
    var same = await load(A2); assert.deepStrictEqual(same.status.sX.carried, ['series']); assert.deepStrictEqual(kinds(same), ['live', 'movie', 'movie', 'series']);
    // Edited to another server (the id is kept): the old server's series are NOT carried under the new one.
    var B = Object.assign({}, A, { server: 'http://new.example:8080' });
    setRoutes(B, withPlan({ get_series: 'err' }));
    var other = await load(B);
    assert.strictEqual(other.status.sX.carried, undefined); assert.deepStrictEqual(kinds(other), ['live', 'movie', 'movie']);
    // A saved copy made before fingerprints existed is not carried either (unsure: refuse).
    await new Promise(function (res) { cache.get('cat.sX', function (e, s) { delete s.fp; cache.set('cat.sX', s, function () { res(); }); }); });
    var legacy = await load(B);
    assert.strictEqual(legacy.status.sX.carried, undefined);
    // carryKinds directly: a mismatching or missing fingerprint carries nothing.
    var snap = { fp: 'aaaa0000', items: [{ kind: 'series', id: 'x' }] };
    assert.deepStrictEqual(SRC.carryKinds([], snap, ['series'], 'bbbb1111').carried, []);
    assert.deepStrictEqual(SRC.carryKinds([], snap, ['series'], '').carried, []);
    assert.deepStrictEqual(SRC.carryKinds([], snap, ['series'], 'aaaa0000').carried, ['series']);
  })();
});

test('yearless title with a corrected TMDB id never moves onto another item that carries the old id', function () {
  var l = lib(), a = movie('sA', 1, 'Inception', { tmdb: '27205' });
  saveFilm(l, a, 5000);
  var cat = new CAT.Catalog([movie('sA', 1, 'Inception', { tmdb: '99999' }), movie('sA', 2, 'Inception Behind The Scenes', { tmdb: '27205' })]);
  var before = snapshot(l), r = l.reconcileIdentity(cat, opts());
  assert.strictEqual(r.stats.moved, 0);
  assert.strictEqual(snapshot(l).indexOf('sA:m:2'), before.indexOf('sA:m:2'), 'nothing was handed to the other item');
  assert.ok(!l.data.favorites['sA:m:2']);
});
