// Cinematic pause screen (js/core/cinepause.js, lane V1): the pure gates, content
// cleaning and time math, source guards on the wiring, and the real player screen
// (js/ui/screen-player.js) driven on a stub engine and stub DOM -- pause shows the
// backdrop, logo, story and real time left; resume, error and leaving drop it at
// once; compat / High contrast / cinema / a blocked title keep the plain badge.
var test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
var CP = require('../js/core/cinepause.js');
var I = require('../js/ui/i18n.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }

test('gate: modern tier film/episode only; compat, contrast, cinema, blocked and live stay plain', function () {
  var ok = { tier: 'modern', highContrast: false, cinema: false, blocked: false, kind: 'movie' };
  assert.strictEqual(CP.allowed(ok), true);
  assert.strictEqual(CP.allowed({ tier: 'modern', kind: 'episode' }), true);
  [['tier', 'compat'], ['highContrast', true], ['cinema', true], ['blocked', true], ['kind', 'live'], ['kind', 'series']]
    .forEach(function (kv) {
      var s = { tier: 'modern', kind: 'movie' }; s[kv[0]] = kv[1];
      assert.strictEqual(CP.allowed(s), false, kv[0] + '=' + kv[1]);
    });
  assert.strictEqual(CP.allowed(null), false);
  assert.strictEqual(CP.allowed({}), false, 'unreadable state fails closed');
});

test('visibility: pause panel only while paused and never over a key-holding view; backdrop backs loading/buffering only', function () {
  assert.strictEqual(CP.pauseVisible('paused', 'osd'), true);
  assert.strictEqual(CP.pauseVisible('paused', 'buttons'), true);
  assert.strictEqual(CP.pauseVisible('paused', 'none'), true);
  ['error', 'next', 'episodes', 'list'].forEach(function (m) {
    assert.strictEqual(CP.pauseVisible('paused', m), false, m);
  });
  ['playing', 'buffering', 'loading', 'error', 'ended', 'idle'].forEach(function (s) {
    assert.strictEqual(CP.pauseVisible(s, 'osd'), false, s);
  });
  assert.strictEqual(CP.bufferBackdrop('loading'), true);
  assert.strictEqual(CP.bufferBackdrop('buffering'), true);
  ['playing', 'paused', 'retrying', 'offline', 'error', 'ended'].forEach(function (s) {
    assert.strictEqual(CP.bufferBackdrop(s), false, s + ' keeps the plain screen');
  });
});

test('content: real data only, episode borrows its series, missing facts stay missing', function () {
  var series = { title: '  The   Series ', backdrop: 'https://img/s.jpg', plot: 'Series story.' };
  var ep = { kind: 'episode', title: 'The Door', season: 1, episode: 2, plot: '', backdrop: '' };
  assert.deepStrictEqual(CP.content(ep, series), {
    name: 'The Series', backdrop: 'https://img/s.jpg', plot: 'Series story.',
    season: 1, episode: 2, epTitle: 'The Door'
  });
  var epOwn = { kind: 'episode', title: 'Two', season: 2, episode: 3, plot: 'Own plot.', backdrop: 'https://img/e.jpg' };
  var c = CP.content(epOwn, series);
  assert.strictEqual(c.backdrop, 'https://img/e.jpg', 'the episode backdrop wins');
  assert.strictEqual(c.plot, 'Own plot.');
  var film = { kind: 'movie', title: 'A Film', backdrop: 'https://img/f.jpg', plot: 'Film story.' };
  assert.deepStrictEqual(CP.content(film, series), {
    name: 'A Film', backdrop: 'https://img/f.jpg', plot: 'Film story.', season: 0, episode: 0, epTitle: ''
  }, 'a film never borrows from a series');
  assert.deepStrictEqual(CP.content({ kind: 'movie', title: 7, backdrop: null, plot: {} }, null),
    { name: '', backdrop: '', plot: '', season: 0, episode: 0, epTitle: '' }, 'junk fields are missing, not shown');
  assert.deepStrictEqual(CP.content(null, null),
    { name: '', backdrop: '', plot: '', season: 0, episode: 0, epTitle: '' });
  var long = CP.content({ kind: 'movie', title: 'x', plot: new Array(200).join('word ') }, null);
  assert.ok(long.plot.length <= CP.PLOT_MAX + 1 && /\u2026$/.test(long.plot), 'a long story is cut with an ellipsis');
  assert.strictEqual(CP.content({ kind: 'episode', title: 'E', season: 'x', episode: -1 }, null).season, 0);
});

test('times and bubble: real remaining only, unknown length says nothing, bubble centre stays in the bar', function () {
  assert.deepStrictEqual(CP.times(600, 3600), { pos: 600, dur: 3600, left: 3000, pct: 600 / 3600 });
  assert.strictEqual(CP.times(4000, 3600).left, 0, 'past the end clamps');
  assert.strictEqual(CP.times(-5, 3600).pos, 0);
  [0, NaN, Infinity, -10, undefined, null].forEach(function (d) {
    assert.strictEqual(CP.times(10, d), null, String(d));
    assert.strictEqual(CP.bubble(10, d), null, String(d));
  });
  var b = CP.bubble(1800, 3600);
  assert.strictEqual(b.target, 1800); assert.strictEqual(b.left, 1800);
  assert.strictEqual(b.pct, 50); assert.strictEqual(b.tipPct, 50);
  assert.strictEqual(CP.bubble(0, 3600).tipPct, 6, 'clamped at the start');
  assert.strictEqual(CP.bubble(3599, 3600).tipPct, 94, 'clamped at the end');
  assert.strictEqual(CP.bubble(3599, 3600).pct > 99, true, 'the mark itself is not clamped');
});

test('module and wiring: no DOM in the pure module, loaded before the player, CSS twins, EN/AR key', function () {
  var src = read('js/core/cinepause.js');
  assert.ok(!/document|window|fetch|XMLHttpRequest/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'pure');
  var index = read('index.html');
  var cd = index.indexOf('js/core/cinedetail.js'), cp = index.indexOf('js/core/cinepause.js'),
    player = index.indexOf('js/ui/screen-player.js');
  assert.ok(cd > 0 && cp > cd && player > cp, 'cinepause loads after cinedetail, before the player screen');
  var css = read('css/app.css');
  assert.ok(/\.theme-contrast \.cine-bg, \.theme-contrast \.cine-pause, \.cinema \.cine-bg, \.cinema \.cine-pause \{ display: none; \}/.test(css),
    'High contrast and cinema CSS twins');
  assert.ok(/\.cine-bg \{[^}]*pointer-events: none/.test(css) && /\.cine-pause \{[^}]*pointer-events: none/.test(css),
    'both layers take no pointer events');
  assert.ok(I.strings.en['player.endsAt'] && I.strings.ar['player.endsAt'], 'ends-at in EN and AR');
  var scr = read('js/ui/screen-player.js');
  assert.ok(/function syncCine\(\)/.test(scr) && /dropCine\(\); \/\/ no backdrop raster/.test(scr), 'sync and leave-drop wired');
  assert.ok(!/cine(El|Bg|Panel)/.test(scr.slice(scr.indexOf('key: function'))), 'no key path reads the cinematic layers');
});

/* ---------- the real player screen on a stub engine ---------- */
function rig(opts) {
  opts = opts || {};
  var els = [], logos = [], loads = [], toasts = [], timers = [], seq = 0, now = 1000000;
  function mkEl(tag, cls, text) {
    var e = { tag: tag, name: cls || '', className: cls || '', textContent: text || '', style: {}, children: [], parentNode: null,
      appendChild: function (c) { c.parentNode = e; e.children.push(c); return c; },
      insertBefore: function (c, ref) { c.parentNode = e; var i = e.children.indexOf(ref); e.children.splice(i < 0 ? e.children.length : i, 0, c); return c; },
      removeChild: function (c) { var i = e.children.indexOf(c); if (i >= 0) e.children.splice(i, 1); c.parentNode = null; return c; },
      setAttribute: function () {} };
    els.push(e); return e;
  }
  var dom = {
    h: mkEl,
    clear: function (e) { e.children.slice().forEach(function (c) { e.removeChild(c); }); return e; },
    dirAuto: function (e) { return e; },
    release: function (e) { if (e && e._job) { var j = e._job; e._job = null; j(); } if (e) e._img = null; },
    art: function (url, title, cls) { return mkEl('div', 'art ' + (cls || '')); },
    titleLogo: function (url, name, cls) { logos.push({ url: url, name: name }); return mkEl('div', 'title-logo ' + cls, name); },
    loadImage: function (url, pri, px, edge, done) {
      var job = { url: url, done: done, cancelled: false };
      loads.push(job);
      var cancel = function () { job.cancelled = true; };
      return cancel;
    },
    hintsFor: function () { return mkEl('div', 'hints'); },
    hints: function () { return mkEl('div', 'hints'); },
    metaLine: function (cls, parts) { return mkEl('div', cls, parts.join(' ')); },
    progressBar: function () { return mkEl('div', 'pbar'); },
    title: function (it) { return it.title || ''; }
  };
  var instances = [];
  var ui = {
    Buttons: function () { instances.push(this); this.list = []; this.i = 0; this.focused = false;
      this.set = function (l) { this.list = l; }; this.setFocused = function (f) { this.focused = f; };
      this.key = function () {}; this.click = function () {}; this.render = function () {}; },
    VList: function () { this.setItems = function () {}; this.setFocused = function () {}; this.key = function () {}; this.i = 0; },
    menu: function () {}, timeEntry: function () { return { layer: { parentNode: null } }; },
    closeModal: function () {}, hdir: function (k) { return k === 'RIGHT' ? 1 : k === 'LEFT' ? -1 : 0; },
    playStatus: function (E) { return E.state === 'paused' ? I.t('player.paused') : ''; }
  };
  var E = {
    state: 'idle', item: null, urls: [], urlIdx: 0, pos: 0, dur: opts.dur == null ? 3600 : opts.dur,
    seeks: [], handlers: {},
    on: function (ev, fn) { (E.handlers[ev] = E.handlers[ev] || []).push(fn); },
    emit: function (ev, a, b) { (E.handlers[ev] || []).forEach(function (f) { f(a, b); }); },
    setState: function (s) { E.state = s; E.emit('state', s); },
    play: function (item) { E.item = item; E.urls = [item.url]; E.state = 'loading'; E.emit('state', 'loading'); },
    pause: function () { E.setState('paused'); },
    resume: function () { E.setState('playing'); },
    togglePause: function () { E.setState(E.state === 'paused' ? 'playing' : 'paused'); },
    seekTo: function (s) { E.seeks.push(s); E.pos = s; },
    stop: function () { E.state = 'idle'; }, retry: function () { E.setState('loading'); },
    position: function () { return E.pos; }, duration: function () { return E.dur; },
    seekable: function () { return E.dur > 0; },
    sourceInfo: function () { return { count: 1, index: 1 }; }, qualityInfo: function () { return null; },
    bufferInfo: function () { return null; }, setAspect: function () {}, setRect: function () {},
    audioTracks: function () { return []; }, textTracks: function () { return []; },
    applyLanguagePrefs: function () { return {}; }, canSubtitleDelay: function () { return false; },
    subDelay: 0, streamInfo: function () { return {}; }, format: function () { return ''; }
  };
  var prefs = opts.prefs || {};
  var lib = { data: { prefs: prefs },
    pref: function (k) { return prefs[k]; }, setPref: function (k, v) { prefs[k] = v; },
    trackPrefs: function () { return null; }, flush: function () {}, addHistory: function () {},
    resumePosition: function () { return 0; }, progressOf: function () { return null; },
    percent: function () { return 0; }, isWatched: function () { return false; },
    isFavorite: function () { return false; }, previousLiveId: function () { return null; },
    saveProgress: function () {}, canRememberTracks: function () { return false; } };
  var series = opts.series || null;
  var app = { engine: E, lib: lib, top: function () { return { name: 'player' }; },
    toast: function (m) { toasts.push(m); }, back: function () {},
    isPrivate: function () { return false; }, guide: { nowNext: function () { return {}; } },
    catalog: { get: function (id) { return series && id === series.id ? series : null; },
      episodesOf: function (s) { var out = []; (s.seasons || []).forEach(function (se) { out = out.concat(se.episodes || []); }); return out; } },
    sourceOf: function () { return null; }, subState: function () { return { s: {} }; },
    liveSources: function () { return null; }, movieLadder: function () { return null; },
    qualityOpts: function () { return {}; }, notePlayedVersion: function () {},
    canTimeshift: function () { return false; }, canCatchup: function () { return false; },
    upkeep: function () {}, isBlocked: function () { return !!opts.blocked; },
    homeBgWanted: function () { return false; }, liveContext: [], sleepAt: 0,
    visualCap: function () { return { tier: opts.tier || 'modern' }; },
    subtitleFor: function (it) { return 'S' + it.season + ' E' + it.episode; },
    sleepLeft: function () { return 0; }, setSleep: function () {}, toggleFavorite: function () {} };
  var ITV = { dom: dom, ui: ui, util: require('../js/core/util.js'), i18n: I, screens: {},
    playctl: require('../js/core/playctl.js'), cinema: require('../js/core/cinema.js'),
    titles: require('../js/core/titles.js'), subs: require('../js/player/subs.js'),
    trackprefs: require('../js/core/trackprefs.js'), playerr: require('../js/core/playerr.js'),
    subscription: require('../js/core/subscription.js'), platform: { online: function () { return true; } },
    cinepause: CP, cinedetail: require('../js/core/cinedetail.js'),
    imgqueue: { FOCUSED: 0, NEXT: 1, BACKDROP_MAX_PX: 36000000, BACKDROP_MAX_EDGE: 8192 },
    numberEntry: Object.assign(function () {}, { key: function () { return false; } }),
    channelNumberDialog: function () {} };
  var sandbox = { ITV: ITV, console: console, Date: Date, Math: Math, JSON: JSON,
    document: { body: { className: opts.bodyClass || '' }, createTextNode: function (t) { return mkEl('#text', '', t); } },
    setTimeout: function (fn, ms) { var id = ++seq; timers.push({ id: id, at: now + (ms || 0), fn: fn }); return id; },
    clearTimeout: function (id) { timers = timers.filter(function (x) { return x.id !== id; }); },
    setInterval: function (fn, ms) { var id = ++seq; timers.push({ id: id, at: now + ms, fn: fn, every: ms }); return id; },
    clearInterval: function (id) { timers = timers.filter(function (x) { return x.id !== id; }); } };
  vm.createContext(sandbox);
  vm.runInContext(read('js/ui/screen-player.js'), sandbox);
  I.setLang('en');
  var scr = sandbox.ITV.screens.player(app);
  function el(name) { var f = els.filter(function (x) { return x.name === name; })[0]; assert.ok(f, 'no element ' + name); return f; }
  return { scr: scr, E: E, app: app, el: el, logos: logos, loads: loads, toasts: toasts,
    key: function (k) { return scr.key(k); },
    advance: function (ms) {
      var end = now + ms;
      for (;;) {
        var due = timers.filter(function (x) { return x.at <= end; }).sort(function (a, b) { return a.at - b.at; })[0];
        if (!due) break;
        now = due.at;
        if (due.every) due.at += due.every; else timers = timers.filter(function (x) { return x !== due; });
        due.fn();
      }
      now = end;
    },
    deliverArt: function () {
      var job = loads[loads.length - 1];
      assert.ok(job && !job.cancelled, 'an artwork load is pending');
      var img = mkEl('img', '');
      job.done(true, img);
      return img;
    },
    play: function (item, pos) { scr.enter({ item: item, startAt: 0 }); E.pos = pos || 0; } };
}

var FILM = { id: 'a:m:1', kind: 'movie', title: 'A Film', url: 'http://h/m1.mp4', year: 2024,
  backdrop: 'https://image.tmdb.org/t/p/original/film.jpg', plot: 'A story worth pausing for.',
  tmdbLogo: 'https://image.tmdb.org/t/p/w500/film-logo.png' };

test('screen: loading and buffering rest on the backdrop, pause is cinematic, resume is instant', function () {
  var h = rig();
  h.play(FILM, 600);
  // First load: the backdrop layer is up behind the spinner, one w1280 picture through the queue.
  assert.strictEqual(h.el('cine-bg').className, 'cine-bg show is-buf');
  assert.strictEqual(h.loads.length, 1);
  assert.strictEqual(h.loads[0].url, 'https://image.tmdb.org/t/p/w1280/film.jpg');
  h.deliverArt(); h.advance(40);
  assert.ok(/\bcine-bg-on\b/.test(h.el('cine-bg').className), 'the picture fades in once it really arrived');
  h.E.setState('playing');
  assert.strictEqual(h.el('cine-bg').className, 'cine-bg cine-bg-on', 'playing: no layer over the picture');
  assert.strictEqual(h.el('cine-pause').className, 'cine-pause');
  // Buffering mid-play: backdrop back, honest buffering text still on top of it.
  h.E.setState('buffering');
  assert.ok(/\bis-buf\b/.test(h.el('cine-bg').className));
  assert.strictEqual(h.el('player-buffer').className, 'player-buffer show');
  assert.ok(h.el('player-buffer').textContent.length > 0);
  h.E.setState('retrying');
  assert.ok(!/\bshow\b/.test(h.el('cine-bg').className), 'retrying keeps the plain screen');
  h.E.setState('playing');
  // Pause: cinematic panel replaces the badge; logo, story, real time left and the end clock.
  h.key('PAUSE');
  assert.strictEqual(h.el('cine-pause').className, 'cine-pause show');
  assert.ok(/\bis-pause\b/.test(h.el('cine-bg').className));
  assert.strictEqual(h.el('osd-pause').className, 'osd-pause', 'the plain badge stands down');
  assert.deepStrictEqual(h.logos[h.logos.length - 1],
    { url: 'https://image.tmdb.org/t/p/w500/film-logo.png', name: 'A Film' });
  assert.strictEqual(h.el('cine-plot').textContent, 'A story worth pausing for.');
  assert.ok(/10:00 \/ 1:00:00/.test(h.el('cine-times').textContent), h.el('cine-times').textContent);
  assert.ok(/50:00 left/.test(h.el('cine-times').textContent), 'real remaining time');
  assert.ok(/Ends at /.test(h.el('cine-times').textContent));
  assert.strictEqual(h.loads.length, 1, 'the backdrop loaded once for loading, buffering and pause');
  // Controls work exactly as before while the panel is up: seek, then resume at once.
  h.key('RIGHT');
  assert.strictEqual(h.el('osd-tip-time').textContent, '10:10', 'the bubble shows the seek target');
  assert.ok(/49:50 left/.test(h.el('osd-tip-left').textContent), 'and the time left from there');
  h.advance(700);
  assert.deepStrictEqual(h.E.seeks, [610]);
  h.key('PLAY_PAUSE');
  assert.strictEqual(h.E.state, 'playing');
  assert.strictEqual(h.el('cine-pause').className, 'cine-pause', 'resume drops the panel in the same press');
  assert.ok(!/\bshow\b/.test(h.el('cine-bg').className));
});

test('screen: compat tier, High contrast and a blocked title keep the plain badge and load nothing', function () {
  [{ tier: 'compat' }, { bodyClass: 'theme-contrast' }, { blocked: true }].forEach(function (o) {
    var h = rig(o);
    h.play(FILM, 600);
    h.E.setState('playing');
    h.key('PAUSE');
    assert.strictEqual(h.el('osd-pause').className, 'osd-pause show', JSON.stringify(o));
    assert.strictEqual(h.el('cine-pause').className, 'cine-pause');
    assert.ok(!/\bshow\b/.test(h.el('cine-bg').className));
    assert.strictEqual(h.loads.length, 0, 'no backdrop download: ' + JSON.stringify(o));
    assert.strictEqual(h.logos.length, 0, 'no logo download either');
    h.key('PLAY_PAUSE');
    assert.strictEqual(h.E.state, 'playing', 'resume still works');
  });
});

test('screen: cinema mode closes the gate and leaving cinema reopens it, live', function () {
  var h = rig();
  h.play(FILM, 600);
  h.E.setState('playing');
  h.key('PAUSE');
  assert.strictEqual(h.el('cine-pause').className, 'cine-pause show');
  h.key('RED'); // cinema on
  assert.strictEqual(h.el('cine-pause').className, 'cine-pause');
  assert.strictEqual(h.el('osd-pause').className, 'osd-pause show', 'the badge cinema always had');
  h.key('RED'); // cinema off
  assert.strictEqual(h.el('cine-pause').className, 'cine-pause show');
  assert.strictEqual(h.el('osd-pause').className, 'osd-pause');
});

test('screen: an episode wears its series backdrop, logo and story; an error drops every layer', function () {
  var ep = { id: 'a:e:2', kind: 'episode', seriesId: 'a:s:1', title: 'The Door', season: 1, episode: 2, url: 'http://h/e2.mp4' };
  var series = { id: 'a:s:1', kind: 'series', title: 'The Series',
    backdrop: 'https://image.tmdb.org/t/p/original/series.jpg', plot: 'The series story.',
    tmdbLogo: 'https://image.tmdb.org/t/p/w500/series-logo.png',
    seasons: [{ season: 1, episodes: [ep] }] };
  var h = rig({ series: series });
  h.play(ep, 300);
  h.E.setState('playing');
  h.key('PAUSE');
  assert.strictEqual(h.el('cine-pause').className, 'cine-pause show');
  assert.deepStrictEqual(h.logos[h.logos.length - 1],
    { url: 'https://image.tmdb.org/t/p/w500/series-logo.png', name: 'The Series' });
  assert.ok(/S1 E2/.test(h.el('cine-ep').textContent) && /The Door/.test(h.el('cine-ep').textContent),
    h.el('cine-ep').textContent);
  assert.strictEqual(h.el('cine-plot').textContent, 'The series story.');
  assert.strictEqual(h.loads[0].url, 'https://image.tmdb.org/t/p/w1280/series.jpg');
  // Failure: the error box owns the screen, no decorative layer behind or over it.
  h.E.setState('error');
  h.E.emit('error', 'unsupported', ep);
  assert.strictEqual(h.el('cine-pause').className, 'cine-pause');
  assert.ok(!/\bshow\b/.test(h.el('cine-bg').className));
  assert.strictEqual(h.el('player-error hidden').className, 'player-error', 'the honest error box shows');
});

test('screen: unknown length pauses with logo and story but no invented time; leaving drops the load', function () {
  var h = rig({ dur: 0 });
  h.play(FILM, 120);
  h.E.setState('playing');
  h.key('PAUSE');
  assert.strictEqual(h.el('cine-pause').className, 'cine-pause show');
  assert.strictEqual(h.el('cine-times').style.display, 'none', 'no length, no remaining time claimed');
  assert.strictEqual(h.el('cine-plot').textContent, 'A story worth pausing for.');
  h.scr.leave('home');
  assert.strictEqual(h.loads[0].cancelled, true, 'the pending backdrop load is cancelled');
  assert.strictEqual(h.el('cine-pause').className, 'cine-pause');
  assert.strictEqual(h.el('cine-bg').className, 'cine-bg');
});
