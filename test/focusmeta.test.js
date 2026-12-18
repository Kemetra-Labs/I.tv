// Focus details (js/core/focusmeta.js): TMDB is asked about the title the focus rests on, once,
// after it settles; a late answer redraws only the title still focused; episodes borrow from
// their series; the credits line is bounded.
var assert = require('assert');
var fs = require('fs'), path = require('path');
var FM = require('../js/core/focusmeta.js');

function fakeTimers() {
  var q = [], id = 0;
  return {
    set: function (f, ms) { q.push({ id: ++id, f: f, ms: ms }); return id; },
    clear: function (i) { q = q.filter(function (t) { return t.id !== i; }); },
    run: function () { var c = q; q = []; c.forEach(function (t) { t.f(); }); },
    count: function () { return q.length; }
  };
}

var movie = { id: 'm1', kind: 'movie', title: 'A' };
var movie2 = { id: 'm2', kind: 'movie', title: 'B' };
var series = { id: 's1', kind: 'series', title: 'S', plot: 'Series story', backdrop: '/bd.jpg', cast: 'X, Y', director: 'Z', rating: 8.1, year: 2025 };
var episode = { id: 'e1', kind: 'episode', seriesId: 's1', title: 'S S1E2', logo: '/still.jpg' };
var live = { id: 'c1', kind: 'live', title: 'Ch' };

// Settles before asking, asks once, redraws the focused title.
(function () {
  var tm = fakeTimers(), asked = [], landed = [], pending = [];
  var c = new FM.Controller({ timers: tm, enrich: function (it, done) { asked.push(it.id); pending.push(done); },
    onLanded: function (it) { landed.push(it.id); } });
  assert.strictEqual(c.focus(movie), 'armed');
  assert.strictEqual(asked.length, 0, 'nothing is sent before the focus settles');
  assert.strictEqual(tm.count(), 1);
  assert.strictEqual(c.focus(movie), 'same', 'a redraw of the same title arms nothing');
  assert.strictEqual(tm.count(), 1);
  tm.run();
  assert.deepStrictEqual(asked, ['m1']);
  pending[0](true);
  assert.deepStrictEqual(landed, ['m1']);
  // unchanged answer redraws nothing
  c.stop(); c.focus(movie); tm.run(); pending[1](false);
  assert.deepStrictEqual(landed, ['m1']);
})();

// A held key: only the title stopped on is asked about.
(function () {
  var tm = fakeTimers(), asked = [];
  var c = new FM.Controller({ timers: tm, enrich: function (it) { asked.push(it.id); } });
  c.focus(movie); c.focus(movie2); c.focus(movie);
  assert.strictEqual(tm.count(), 1, 'each move cancels the previous wait');
  tm.run();
  assert.deepStrictEqual(asked, ['m1']);
})();

// A late answer fills the catalog but redraws nothing once the focus moved on.
(function () {
  var tm = fakeTimers(), dones = [], landed = [];
  var c = new FM.Controller({ timers: tm, enrich: function (it, done) { dones.push(done); }, onLanded: function (it) { landed.push(it.id); } });
  c.focus(movie); tm.run();
  c.focus(movie2);
  dones[0](true);
  assert.deepStrictEqual(landed, [], 'stale answer is not drawn');
  c.stop(); dones[0](true);
  assert.deepStrictEqual(landed, []);
})();

// Back on the same title before its answer lands: the answer still redraws it (the second ask
// returns early in app.enrich and never answers). Two episodes of one series share the answer.
(function () {
  var tm = fakeTimers(), dones = [], landed = [];
  var cat = { s1: series };
  var e2 = { id: 'e2', kind: 'episode', seriesId: 's1' };
  var c = new FM.Controller({ timers: tm, seriesOf: function (id) { return cat[id] || null; },
    enrich: function (it, done) { dones.push(done); }, onLanded: function (it) { landed.push(it.id); } });
  c.focus(movie); tm.run();
  c.focus(movie2); c.focus(movie); tm.run();
  dones[0](true);
  assert.deepStrictEqual(landed, ['m1'], 'A -> B -> A redraws A');
  c.focus(episode); tm.run();
  c.focus(e2);
  dones[dones.length - 1](true);
  assert.deepStrictEqual(landed, ['m1', 'e2'], 'the series answer redraws the episode now focused');
})();

// Leaving the screen cancels the wait.
(function () {
  var tm = fakeTimers(), asked = 0;
  var c = new FM.Controller({ timers: tm, enrich: function () { asked++; } });
  c.focus(movie); c.stop();
  assert.strictEqual(tm.count(), 0);
  tm.run();
  assert.strictEqual(asked, 0);
})();

// Kinds: channels, genre chips, unavailable titles ask nothing; an episode asks about its series.
(function () {
  var tm = fakeTimers(), asked = [], landed = [];
  var cat = { s1: series };
  var c = new FM.Controller({ timers: tm, seriesOf: function (id) { return cat[id] || null; },
    enrich: function (it, done) { asked.push(it.id); done(true); }, onLanded: function (it) { landed.push(it.id); } });
  assert.strictEqual(c.focus(live), 'skip');
  assert.strictEqual(c.focus({ kind: 'genre', id: 'g' }), 'skip');
  assert.strictEqual(c.focus({ kind: 'movie', id: 'u', unavailable: true }), 'skip');
  assert.strictEqual(c.focus({ kind: 'episode', id: 'e9', seriesId: 'nope' }), 'skip');
  assert.strictEqual(c.focus(null), 'skip');
  assert.strictEqual(tm.count(), 0);
  assert.strictEqual(c.focus(episode), 'armed');
  tm.run();
  assert.deepStrictEqual(asked, ['s1'], 'the series is asked about');
  assert.deepStrictEqual(landed, ['e1'], 'the focused episode is redrawn');
})();

// view(): an episode borrows only what it lacks, and the catalog episode is never changed.
(function () {
  var ep = { id: 'e2', kind: 'episode', seriesId: 's1', plot: 'Own plot' };
  var v = FM.view(ep, series);
  assert.notStrictEqual(v, ep);
  assert.strictEqual(v.plot, 'Own plot');
  assert.strictEqual(v.backdrop, '/bd.jpg');
  assert.strictEqual(v.cast, 'X, Y');
  assert.strictEqual(v.rating, 8.1);
  assert.strictEqual(ep.backdrop, undefined, 'catalog item untouched');
  assert.strictEqual(FM.view(movie, series), movie);
  assert.strictEqual(FM.view(ep, null), ep);
  assert.strictEqual(FM.view(ep, movie), ep, 'only a series lends');
  // Story and genre are lent as pairs: an episode's own English plot is not replaced by the series' Arabic one.
  var sAr = { kind: 'series', plot: 'S en', plotAr: 'قصة المسلسل', genre: 'Drama', genreAr: 'دراما' };
  var vOwn = FM.view({ kind: 'episode', plot: 'Own', genre: 'Comedy' }, sAr);
  assert.strictEqual(vOwn.plot, 'Own'); assert.strictEqual(vOwn.plotAr, undefined);
  assert.strictEqual(vOwn.genre, 'Comedy'); assert.strictEqual(vOwn.genreAr, undefined);
  var vNone = FM.view({ kind: 'episode' }, sAr);
  assert.strictEqual(vNone.plot, 'S en'); assert.strictEqual(vNone.plotAr, 'قصة المسلسل'); assert.strictEqual(vNone.genreAr, 'دراما');
})();

// credits(): bounded, de-duplicated, trimmed, Arabic comma split; nothing for channels.
(function () {
  var c = FM.credits({ kind: 'movie', director: ' Djan  Chelik ', cast: 'A, B,  C ,a, D، E, F' });
  assert.strictEqual(c.director, 'Djan Chelik');
  assert.strictEqual(c.cast, 'A, B, C, D', 'at most CAST_MAX distinct names');
  assert.deepStrictEqual(FM.credits(live), { director: '', cast: '' });
  assert.deepStrictEqual(FM.names('Constructor, __proto__, toString', 4), ['Constructor', '__proto__', 'toString'], 'prototype names are kept');
  assert.deepStrictEqual(FM.credits(null), { director: '', cast: '' });
  assert.deepStrictEqual(FM.credits({ kind: 'series' }), { director: '', cast: '' });
  var long = new Array(200).join('x');
  assert.strictEqual(FM.credits({ kind: 'movie', cast: long }).cast.length, 60);
})();

// Wiring: loaded before the screens, both languages carry the labels, the hero uses it.
(function () {
  var root = path.join(__dirname, '..');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var fm = html.indexOf('src="js/core/focusmeta.js"'), browse = html.indexOf('src="js/ui/screens-browse.js"');
  assert(fm > 0 && browse > fm, 'focusmeta.js loads before the screens');
  var i18n = fs.readFileSync(path.join(root, 'js/ui/i18n.js'), 'utf8');
  assert.strictEqual((i18n.match(/'hero\.director':/g) || []).length, 2);
  assert.strictEqual((i18n.match(/'hero\.cast':/g) || []).length, 2);
  var src = fs.readFileSync(path.join(root, 'js/ui/screens-browse.js'), 'utf8');
  assert(/this\.meta\.focus\(item\)/.test(src) && /this\.meta\.stop\(\)/.test(src));
  assert.strictEqual((src.match(/focusMeta: true/g) || []).length, 1, 'Home only: other row screens send no lookups on focus');
})();

console.log('focusmeta: ok');
