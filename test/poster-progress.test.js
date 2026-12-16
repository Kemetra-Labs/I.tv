// Progress bars on posters: library.posterPercent (the ratio a card shows) and the wiring that
// makes every card read it by default, so Home, My List, Continue Watching, the Movies / Series
// grids and Search all show how far a started film, episode or series got. The bar's look on a
// TV panel is DEVICE VALIDATION REQUIRED (docs/TEST-MATRIX.md PP-1); these pin the data and CSS.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var S = require('../js/storage.js');
var L = require('../js/core/library.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }
var timers = [];
function lib() { var l = new L.Library(S.makeStore(S.memoryLs()), 'default'); timers.push(l.timer); return l; }
function near(a, b, msg) { assert(Math.abs(a - b) < 1e-9, (msg || '') + ' ' + a + ' != ' + b); }

test('posterPercent: a started film or episode shows its ratio, others show no bar', function () {
  var l = lib();
  var movie = { id: 's:m:1', kind: 'movie', title: 'Film' };
  var ep = { id: 's:e:1', kind: 'episode', seriesId: 's:s:1', season: 1, episode: 1, title: 'E1' };
  assert.strictEqual(l.posterPercent(movie), 0, 'unstarted film');
  assert.strictEqual(l.posterPercent({ id: 's:l:1', kind: 'live', title: 'Ch' }), 0, 'live channel');
  assert.strictEqual(l.posterPercent({ id: 'genre:movie:Action', kind: 'genre', title: 'Action' }), 0, 'genre chip');
  assert.strictEqual(l.posterPercent(null), 0);
  l.saveProgress(movie, 1500, 6000, true);
  near(l.posterPercent(movie), 0.25, 'started film');
  l.saveProgress(ep, 600, 2400, true);
  near(l.posterPercent(ep), 0.25, 'started episode');
  // A just-started title still reads above zero (the card draws a minimum sliver).
  var fresh = { id: 's:m:2', kind: 'movie', title: 'Fresh' };
  l.saveProgress(fresh, 15, 10800, true);
  assert(l.posterPercent(fresh) > 0 && l.posterPercent(fresh) < 0.01, 'just started');
  // Finished (watched, progress cleared by saveProgress): no bar.
  l.saveProgress(movie, 5950, 6000, true);
  assert(l.isWatched(movie.id));
  assert.strictEqual(l.posterPercent(movie), 0, 'finished film');
  // A stale progress entry beside a watched mark (hand-edited or imported data) shows no bar.
  l.data.progress[ep.id] = { pos: 600, dur: 2400, ts: 1, kind: 'episode', seriesId: ep.seriesId };
  l.markWatched(ep, true);
  l.data.progress[ep.id] = { pos: 600, dur: 2400, ts: 2, kind: 'episode', seriesId: ep.seriesId };
  assert.strictEqual(l.posterPercent(ep), 0, 'watched episode with stale progress');
  // A complete or broken entry shows no bar.
  var odd = { id: 's:m:3', kind: 'movie', title: 'Odd' };
  l.data.progress[odd.id] = { pos: 6000, dur: 6000, ts: 3, kind: 'movie' };
  assert.strictEqual(l.posterPercent(odd), 0, 'complete entry');
  l.data.progress[odd.id] = { pos: 10, dur: 0, ts: 4, kind: 'movie' };
  assert.strictEqual(l.posterPercent(odd), 0, 'no duration');
});

test('posterPercent: a series poster reads its most recently started episode', function () {
  var l = lib();
  var series = { id: 's:s:9', kind: 'series', title: 'Show' };
  var e1 = { id: 's:e:11', kind: 'episode', seriesId: series.id, season: 1, episode: 1, title: 'E1' };
  var e2 = { id: 's:e:12', kind: 'episode', seriesId: series.id, season: 1, episode: 2, title: 'E2' };
  assert.strictEqual(l.posterPercent(series), 0, 'unstarted series');
  l.saveProgress(e1, 1200, 2400, true);
  near(l.posterPercent(series), 0.5, 'one episode started');
  l.saveProgress(e2, 600, 2400, true);
  near(l.posterPercent(series), 0.25, 'the newest episode wins, like Continue Watching');
  l.saveProgress(e1, 1800, 2400, true);
  near(l.posterPercent(series), 0.75, 'returning to an older episode makes it the newest');
  // Finishing every started episode leaves no bar (the next episode is unstarted).
  l.saveProgress(e1, 2390, 2400, true);
  near(l.posterPercent(series), 0.25, 'the other started episode still shows');
  l.saveProgress(e2, 2390, 2400, true);
  assert.strictEqual(l.posterPercent(series), 0, 'all started episodes finished');
});

test('posterPercent: a card kept as one exact version shows the played version\'s bar', function () {
  var l = lib();
  var hd = { id: 's:m:hd', kind: 'movie', title: 'Film HD', _g: 'g1' };
  var uhd = { id: 's:m:uhd', kind: 'movie', title: 'Film 4K', _g: 'g1' };
  l.saveProgress(uhd, 3000, 6000, true);
  l.playedVersion('g1', uhd.id);
  near(l.posterPercent(hd), 0.5, 'exact-version card of a film played in another version');
  near(l.posterPercent(uhd), 0.5, 'the played version itself');
  // Series versions: episodes are keyed to the series version that was played.
  var serA = { id: 's:s:a', kind: 'series', title: 'Show A', _g: 'g2' };
  var serB = { id: 's:s:b', kind: 'series', title: 'Show B', _g: 'g2' };
  var epB = { id: 's:e:b1', kind: 'episode', seriesId: serB.id, season: 1, episode: 1, title: 'E1' };
  l.saveProgress(epB, 480, 2400, true);
  l.playedVersion('g2', serB.id);
  near(l.posterPercent(serA), 0.2, 'exact-version series card');
  // No played version remembered: no invented bar.
  var other = { id: 's:m:x', kind: 'movie', title: 'Other', _g: 'g3' };
  assert.strictEqual(l.posterPercent(other), 0);
});

test('wiring: cards read their own progress by default on every row and grid', function () {
  var dom = read('js/ui/dom.js'), comp = read('js/ui/components.js'), browse = read('js/ui/screens-browse.js');
  assert(dom.indexOf('lib.posterPercent(item)') >= 0, 'card default');
  assert(dom.indexOf('Math.max(pct, 0.03)') >= 0, 'minimum visible sliver');
  assert(dom.indexOf('pct > 0 && pct < 1') >= 0, 'no bar when unstarted or finished');
  // Rows and Grid pass null (not 0) when a row does not override, so the card default applies:
  // Home rows, My List, Continue Watching, Search and the Movies / Series grids alike.
  assert(comp.indexOf('progress: row.progress ? row.progress(item) : null') >= 0, 'rows default');
  assert(comp.indexOf('progress: this.o.progress ? this.o.progress(it) : null') >= 0, 'grid default');
  assert.strictEqual(browse.indexOf('progressFn'), -1, 'no per-row opt-in left in browse screens');
  assert.strictEqual(browse.indexOf('app.lib.percent(it.id)'), -1, 'no exact-id-only percent left in browse screens');
});

test('css: the poster bar is readable on bright art and fills from the reading start', function () {
  var css = read('css/app.css');
  assert(/\.card \.pbar \{[^}]*height: 8px[^}]*background: rgba\(0,0,0,\.55\)[^}]*box-shadow: 0 0 0 1px rgba\(255,255,255,\.4\)/.test(css), 'dark track, light outline, 8px');
  assert(/\.card-poster \.pbar \{ top: 340px; \}/.test(css) && /\.card-wide \.pbar \{ top: 196px; \}/.test(css), 'inside the art, clear of the caption');
  assert(/\[dir=rtl\] \.pbar-fill \{ margin-left: auto; \}/.test(css), 'RTL fill anchored right');
});

test.after(function () { timers.forEach(clearTimeout); });
