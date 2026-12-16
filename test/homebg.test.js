// Live Home background: the controller (js/core/homebg.js), its one-connection guarantee
// against the real engine, the off-by-default preference, and the wiring that stops the
// stream cleanly when Home is left for anywhere but the player / Live TV.
var assert = require('assert');
var test = require('node:test');
var HB = require('../js/core/homebg.js');
var ENG = require('../js/player/engine.js');
var LIB = require('../js/core/library.js'), S = require('../js/storage.js');
var I = require('../js/ui/i18n.js');
var T = require('../js/core/transfer.js');
var fs = require('fs'), path = require('path');
function read(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }

var CH1 = { id: 's:live:1', kind: 'live', title: 'Channel One', url: 'http://x/1.ts' };
var CH2 = { id: 's:live:2', kind: 'live', title: 'Channel Two', url: 'http://x/2.ts' };
var FILM = { id: 's:movie:9', kind: 'movie', title: 'A Film', url: 'http://x/9.mkv' };

// A fake engine that records every call, for the controller's decisions.
function fakeEngine() {
  return {
    item: null, state: 'idle', plays: [], stops: 0, rects: [],
    play: function (item, opts) { this.plays.push({ item: item, opts: opts }); this.item = item; this.state = 'playing'; return true; },
    stop: function () { this.stops++; this.item = null; this.state = 'idle'; },
    setRect: function (r) { this.rects.push(r); }
  };
}
function rig(over) {
  var e = fakeEngine(), seen = [];
  var env = { on: true, last: CH1, blockedIds: {} };
  var c = new HB.Controller({
    engine: e,
    enabled: function () { return env.on; },
    lastChannel: function () { return env.last; },
    blocked: function (ch) { return !!env.blockedIds[ch.id]; },
    sources: function (ch) { return [ch.url, 'http://x/backup.ts']; },
    onChange: function (ch, state) { seen.push([ch && ch.id, state]); }
  });
  if (over) over(e, env, c);
  return { e: e, env: env, c: c, seen: seen };
}

test('start: the last channel plays behind Home as a preview, with its backup sources', function () {
  var r = rig();
  assert.strictEqual(r.c.enter(), 'start');
  assert.strictEqual(r.e.plays.length, 1);
  assert.strictEqual(r.e.plays[0].item, CH1);
  assert.strictEqual(r.e.plays[0].opts.preview, true, 'not counted as a chosen play, like the preview box');
  assert.deepStrictEqual(r.e.plays[0].opts.urls, [CH1.url, 'http://x/backup.ts']);
  assert.deepStrictEqual(r.e.rects, [null], 'full frame behind Home');
  assert.deepStrictEqual(r.seen[r.seen.length - 1], [CH1.id, 'playing']);
  // Entering again (a refresh, a guide update) keeps the same stream: no second play.
  assert.strictEqual(r.c.enter(), 'keep');
  assert.strictEqual(r.c.sync(), 'keep');
  assert.strictEqual(r.e.plays.length, 1);
});

test('adopt: a channel already playing is kept as-is, with no play() call at all', function () {
  // Coming back from full screen, the Live TV preview or the guide corner: the stream is
  // already the one connection, so Home must not reload it or open another.
  ['playing', 'loading', 'buffering', 'paused', 'retrying', 'offline'].forEach(function (state) {
    var r = rig(function (e) { e.item = CH2; e.state = state; });
    assert.strictEqual(r.c.enter(), 'adopt', state);
    assert.strictEqual(r.e.plays.length, 0, state + ': no new connection');
    assert.strictEqual(r.c.channel, CH2);
    assert.deepStrictEqual(r.e.rects, [null]);
  });
});

test('never a second stream: a film playing is not hijacked, whatever the setting', function () {
  var r = rig(function (e) { e.item = FILM; e.state = 'playing'; });
  assert.strictEqual(r.c.enter(), 'busy');
  assert.strictEqual(r.e.plays.length, 0);
  assert.strictEqual(r.e.stops, 0, 'the film is left alone');
  assert.strictEqual(r.c.own, false);
});

test('off: nothing starts, and turning it off stops a running background', function () {
  var r = rig(function (e, env) { env.on = false; });
  assert.strictEqual(r.c.enter(), 'off');
  assert.strictEqual(r.e.plays.length, 0);
  r.env.on = true;
  assert.strictEqual(r.c.sync(), 'start', 'turned on while Home is shown (an imported setting)');
  r.env.on = false;
  assert.strictEqual(r.c.sync(), 'stop', 'turned off while Home is shown');
  assert.strictEqual(r.e.stops, 1);
  assert.strictEqual(r.e.state, 'idle');
  assert.deepStrictEqual(r.seen[r.seen.length - 1], [null, 'idle'], 'the badge and class clear');
});

test('leave: player and Live TV take the stream over; anywhere else stops it cleanly', function () {
  ['player', 'live'].forEach(function (next) {
    var r = rig(); r.c.enter();
    assert.strictEqual(r.c.leave(next), 'hand-over', next);
    assert.strictEqual(r.e.stops, 0, next + ': the same stream continues there');
    assert.strictEqual(r.e.state, 'playing');
    assert.strictEqual(r.c.own, false);
  });
  // Opening a detail page, another root screen, Search, Settings, the guide: stop (which is
  // also the mute, since AVPlay has no per-player mute).
  ['detail', 'movies', 'series', 'search', 'mylist', 'settings', 'profiles', 'guide', 'collection'].forEach(function (next) {
    var r = rig(); r.c.enter();
    assert.strictEqual(r.c.leave(next), 'stop', next);
    assert.strictEqual(r.e.stops, 1, next);
    assert.strictEqual(r.e.state, 'idle', next);
    // Coming back to Home starts the last channel again, once.
    assert.strictEqual(r.c.enter(), 'start', next + ' -> home');
    assert.strictEqual(r.e.plays.length, 2);
  });
  var idle = rig();
  assert.strictEqual(idle.c.leave('movies'), 'none', 'nothing owned, nothing stopped');
  assert.strictEqual(idle.e.stops, 0);
});

test('blocked: a hidden / adult / Kids channel never starts and is never adopted', function () {
  var r = rig(function (e, env) { env.blockedIds[CH1.id] = 1; });
  assert.strictEqual(r.c.enter(), 'none');
  assert.strictEqual(r.e.plays.length, 0);
  // It becomes blocked while playing behind Home (Hide adult turned on, a refresh): stop.
  var r2 = rig(); r2.c.enter();
  r2.env.blockedIds[CH1.id] = 1;
  assert.strictEqual(r2.c.sync(), 'blocked');
  assert.strictEqual(r2.e.stops, 1);
  // A blocked channel handed back from full screen (watched after the PIN) stops at Home.
  var r3 = rig(function (e, env) { e.item = CH1; e.state = 'playing'; env.blockedIds[CH1.id] = 1; });
  assert.strictEqual(r3.c.enter(), 'blocked');
  assert.strictEqual(r3.e.stops, 1);
  assert.strictEqual(r3.e.plays.length, 0);
});

test('no last channel yet: nothing plays, then the catalog arriving starts it', function () {
  var r = rig(function (e, env) { env.last = null; });
  assert.strictEqual(r.c.enter(), 'none');
  assert.strictEqual(r.e.plays.length, 0);
  r.env.last = CH2;
  assert.strictEqual(r.c.sync(), 'start');
  assert.strictEqual(r.e.plays[0].item, CH2);
});

test('failed stream: a refresh does not restart it; leaving and returning tries once more', function () {
  var r = rig(); r.c.enter();
  r.e.state = 'error'; // the engine gave up after its bounded retries
  assert.strictEqual(r.c.sync(), 'error');
  assert.strictEqual(r.c.enter(), 'error');
  assert.strictEqual(r.e.plays.length, 1, 'no restart loop against the provider');
  assert.deepStrictEqual(r.seen[r.seen.length - 1], [CH1.id, 'error'], 'the badge says it could not play');
  assert.strictEqual(r.c.leave('movies'), 'stop');
  assert.strictEqual(r.c.enter(), 'start');
  assert.strictEqual(r.e.plays.length, 2);
});

test('still watching: an idle stop stays stopped on this visit, a return may restart', function () {
  var r = rig(); r.c.enter();
  assert.strictEqual(r.c.hold(), 'stop');
  assert.strictEqual(r.c.sync(), 'held', 'a guide refresh must not undo the idle stop');
  assert.strictEqual(r.e.plays.length, 1);
  r.c.leave('movies');
  assert.strictEqual(r.c.enter(), 'start');
  assert.strictEqual(r.e.plays.length, 2);
});

// The real engine over a counting adapter: at no point are two loads active together,
// across start, adopt, promotion to full screen, hand-over to Live TV and replacement.
test('one connection: the real engine never holds two loads at once', function () {
  var active = 0, maxActive = 0, loads = [];
  var adapter = {
    onEvent: null, session: null,
    load: function (url, startSec, session) {
      this.stop();
      this.session = session; active++; if (active > maxActive) maxActive = active;
      loads.push(url);
      var self = this;
      setTimeout(function () { self.onEvent('playing', null, session); }, 0);
    },
    play: function () {}, pause: function () {}, seek: function () {},
    stop: function () { if (this.session != null) { active--; this.session = null; } },
    position: function () { return 0; }, duration: function () { return 0; }, paused: function () { return false; },
    audioTracks: function () { return []; }, textTracks: function () { return []; },
    selectAudio: function () {}, selectText: function () {}, setAspect: function () {}, setRect: function () {}
  };
  var engine = new ENG.Engine(adapter, {});
  var env = { on: true, last: CH1 };
  var c = new HB.Controller({
    engine: engine,
    enabled: function () { return env.on; },
    lastChannel: function () { return env.last; },
    blocked: function () { return false; },
    sources: function (ch) { return [ch.url]; }
  });
  return new Promise(function (resolve) { setTimeout(resolve, 5); }).then(function () {
    assert.strictEqual(c.enter(), 'start');
    return new Promise(function (resolve) { setTimeout(resolve, 5); });
  }).then(function () {
    assert.strictEqual(engine.state, 'playing');
    assert.strictEqual(loads.length, 1);
    // Home again: adopted, still one load.
    assert.strictEqual(c.enter(), 'keep');
    assert.strictEqual(loads.length, 1);
    // Opening the same channel full screen promotes the preview: no reload.
    assert.strictEqual(c.leave('player'), 'hand-over');
    engine.play(CH1, {});
    assert.strictEqual(loads.length, 1, 'promotion opens no second connection');
    assert.strictEqual(engine.preview, false);
    // Back to Home: adopted again. Then to Live TV, which replaces it with another channel
    // through the same engine: the old load closes before the new one opens.
    assert.strictEqual(c.enter(), 'adopt');
    assert.strictEqual(c.leave('live'), 'hand-over');
    engine.play(CH2, { force: true, preview: true });
    assert.strictEqual(loads.length, 2);
    assert.strictEqual(maxActive, 1, 'never two provider connections at once');
    // Leaving Home for Movies stops the only stream.
    env.last = CH2;
    assert.strictEqual(c.enter(), 'adopt');
    assert.strictEqual(c.leave('movies'), 'stop');
    assert.strictEqual(active, 0);
    assert.strictEqual(engine.state, 'idle');
  });
});

test('preference: off by default, remembered per profile, old data reads as off', function () {
  var store = S.makeStore(S.memoryLs()), lib = new LIB.Library(store, 'default');
  assert.strictEqual(lib.pref('homeLiveBg'), false, 'off by default: it spends the one connection');
  lib.setPref('homeLiveBg', true);
  lib.flush();
  assert.strictEqual(new LIB.Library(store, 'default').pref('homeLiveBg'), true);
  assert.strictEqual(new LIB.Library(store, 'kids').pref('homeLiveBg'), false, 'another profile has its own choice');
  var old = S.makeStore(S.memoryLs());
  old.set('p.default.prefs', { lang: 'ar', preview: false });
  var ol = new LIB.Library(old, 'default');
  assert.strictEqual(ol.pref('homeLiveBg'), false);
  assert.strictEqual(ol.pref('preview'), false, 'other prefs intact');
  assert.strictEqual(LIB.prefOk('homeLiveBg', true), true);
  assert.strictEqual(LIB.prefOk('homeLiveBg', 'yes'), false, 'only a boolean is accepted from imported settings');
  clearTimeout(lib.timer); clearTimeout(ol.timer);
});

test('transfer codes carry the setting only when it is on', function () {
  var lib = new LIB.Library(S.makeStore(S.memoryLs()), 'a');
  var p = T.build(lib, { prefs: true }, Date.now());
  assert(!('homeLiveBg' in p.s), 'the default is not exported');
  lib.data.prefs.homeLiveBg = true;
  p = T.build(lib, { prefs: true }, Date.now());
  assert.strictEqual(p.s.homeLiveBg, true);
  var to = new LIB.Library(S.makeStore(S.memoryLs()), 'b');
  var res = T.merge(to, T.parse(JSON.parse(JSON.stringify(p)), Date.now()), { parts: { prefs: true } });
  assert(res.prefsChanged.indexOf('homeLiveBg') >= 0);
  assert.strictEqual(to.pref('homeLiveBg'), true);
  clearTimeout(lib.timer); clearTimeout(to.timer);
});

test('strings: English and Arabic, naming the one-connection cost in both', function () {
  ['en', 'ar'].forEach(function (l) {
    I.setLang(l);
    ['set.homeLiveBg', 'set.homeLiveBgNote', 'home.liveBgBadge', 'home.liveBgError'].forEach(function (k) {
      assert(I.t(k) && I.t(k) !== k, l + ' ' + k);
    });
    assert(I.t('home.liveBgBadge', { name: 'X' }).indexOf('X') >= 0, l + ' badge names the channel');
  });
  I.setLang('en'); assert(/one connection/.test(I.t('set.homeLiveBgNote')) && /Off by default/.test(I.t('set.homeLiveBgNote')));
  I.setLang('ar'); assert(/الاتصال الواحد/.test(I.t('set.homeLiveBgNote')) && /مقفولة افتراضيًا/.test(I.t('set.homeLiveBgNote')));
  I.setLang('en');
});

test('wiring: script order, Home hooks, hand-overs, and the Settings row', function () {
  var html = read('index.html');
  var cinema = html.indexOf('src="js/core/cinema.js"'), homebg = html.indexOf('src="js/core/homebg.js"');
  var browse = html.indexOf('src="js/ui/screens-browse.js"'), app = html.indexOf('src="js/app.js"');
  assert(cinema > 0 && homebg > cinema && browse > homebg && app > homebg, 'homebg.js loads before the screens and the shell');
  var a = read('js/app.js');
  assert(/new ITV\.homebg\.Controller/.test(a) && /app\.homeBgWanted/.test(a));
  assert(/!app\.isPrivate\(\)/.test(a), 'a private session never starts the background');
  assert(/app\.isBlocked\(ch\)/.test(a), 'hidden / adult / Kids channels are blocked');
  var b = read('js/ui/screens-browse.js');
  assert(/app\.homeBgEnter\(\)/.test(b) && /app\.homeBgLeave\(next\)/.test(b), 'Home enters and leaves through the controller');
  assert(/s\.idleStop = function \(\) \{ app\.homeBgHold\(\); \}/.test(b), 'still-watching stops it');
  assert(/s\.resumed = function \(\) \{ app\.homeBgEnter\(\); \}/.test(b), 'a suspension resume restarts it');
  assert(/home-live-badge/.test(b) && /setLiveBg/.test(b), 'a badge names the channel');
  // The player and Live TV keep the stream only for Home with the setting on and unblocked.
  assert(/next === 'home' && live && item && app\.homeBgWanted\(\) && !app\.isBlocked\(item\)/.test(read('js/ui/screen-player.js')));
  var live = read('js/ui/screen-live.js');
  assert(/next === 'home' && previewing && app\.homeBgWanted\(\)/.test(live), 'Live TV hands its preview to Home');
  assert(/Already playing this channel \(full screen, or the Home background\)/.test(live), 'Live TV adopts it back without a reload');
  assert(/handed over from Home, but preview is off/.test(live), 'preview off stops a handed-over stream');
  assert(/t\('set\.homeLiveBg'\)/.test(read('js/ui/screen-settings.js')), 'Settings > Playback can turn it off');
});

test('css: scrims over the video, hero artwork aside, badge mirrored, contrast kept', function () {
  var css = read('css/app.css');
  assert(/\.scr-home\.live-bg \{[^}]*linear-gradient/.test(css), 'the screen is a scrim, not an opaque ground');
  assert(/\[dir=rtl\] \.scr-home\.live-bg/.test(css), 'the scrim mirrors in Arabic');
  assert(/\.scr-home\.live-bg \.hero-bg \{ opacity: 0; \}/.test(css), 'the hero artwork steps aside for the picture');
  assert(/\.home-live-badge \{/.test(css) && /\[dir=rtl\] \.home-live-badge \{ right: auto; left: 90px; \}/.test(css));
  assert(/\.theme-midnight \.scr-home\.live-bg/.test(css), 'Midnight keeps its tint');
  assert(/\.theme-contrast \.scr-home\.live-bg/.test(css), 'High contrast keeps a strong shade');
  assert(css.indexOf('var(--') < 0, 'no custom properties, as everywhere in this stylesheet');
});
