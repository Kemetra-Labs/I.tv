// "The poster opens the door" (creative council idea 1): FLIP geometry that
// never stretches the picture, the modern-tier / Reduce-motion / High-contrast
// gates, key interruption (OK / Back / arrows act at once, overlay never
// stuck), the Back reversal, and the wiring. Node only; the flight itself on
// a TV panel is DEVICE VALIDATION REQUIRED (TEST-MATRIX PD-1 to PD-3).
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path'), vm = require('vm');
var PD = require('../js/core/posterdoor.js');
function read(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }
function near(a, b, msg) { assert(Math.abs(a - b) < 1e-9, (msg || '') + ' ' + a + ' != ' + b); }

test('flip: the target box transformed back is exactly the card rect', function () {
  var cases = [
    [{ x: 200, y: 520, w: 240, h: 360 }, { x: 110, y: 80, w: 300, h: 450 }],   // poster -> film poster
    [{ x: 200, y: 520, w: 240, h: 360 }, { x: 0, y: 0, w: 1920, h: 1080 }],    // poster -> series backdrop
    [{ x: 180, y: 560, w: 384, h: 216 }, { x: 0, y: 0, w: 1920, h: 1080 }],    // wide card -> backdrop
    [{ x: 1500, y: 80, w: 300, h: 450 }, { x: 1240, y: 520, w: 240, h: 360 }], // Back, Arabic side
    [{ x: 0, y: 0, w: 1920, h: 1080 }, { x: 200, y: 520, w: 240, h: 360 }]     // Back from a backdrop
  ];
  cases.forEach(function (c) {
    var from = c[0], to = c[1], f = PD.flip(from, to);
    assert(f, 'flip exists');
    near(to.x + f.outer.x, from.x, 'x'); near(to.y + f.outer.y, from.y, 'y');
    near(to.w * f.outer.sx, from.w, 'w'); near(to.h * f.outer.sy, from.h, 'h');
    // The picture itself is never stretched: combined scale is uniform, and
    // it covers the card rect on both axes (cover crop, centred).
    near(f.outer.sx * f.inner.sx, f.total, 'uniform x');
    near(f.outer.sy * f.inner.sy, f.total, 'uniform y');
    assert(f.total * to.w >= from.w - 1e-9 && f.total * to.h >= from.h - 1e-9, 'picture covers the card');
    near(f.outer.sx * f.inner.x, (from.w - f.total * to.w) / 2, 'centred x');
    near(f.outer.sy * f.inner.y, (from.h - f.total * to.h) / 2, 'centred y');
  });
  // Same aspect (poster -> poster) needs no counter-transform at all.
  var same = PD.flip({ x: 200, y: 520, w: 240, h: 360 }, { x: 110, y: 80, w: 300, h: 450 });
  near(same.inner.sx, 1); near(same.inner.sy, 1); near(same.inner.x, 0); near(same.inner.y, 0);
  assert.strictEqual(PD.transform(PD.IDENTITY), 'translate(0px,0px) scale(1,1)');
  assert(/translate\(90px,440px\) scale\(0\.8,0\.8\)/.test(PD.transform(same.outer)));
});

test('validRect: virtualized-away, hidden and degenerate rects never fly', function () {
  assert(PD.validRect({ x: 200, y: 520, w: 240, h: 360 }));
  assert(PD.validRect({ x: -120, y: 520, w: 240, h: 360 }), 'half off the edge is fine');
  assert(PD.validRect({ x: 0, y: 0, w: 1920, h: 1080 }));
  assert(!PD.validRect(null));
  assert(!PD.validRect({ x: 0, y: 0, w: 0, h: 0 }), 'hidden element measures zero');
  assert(!PD.validRect({ x: 3000, y: 520, w: 240, h: 360 }), 'off the frame entirely');
  assert(!PD.validRect({ x: 200, y: -900, w: 240, h: 360 }));
  assert(!PD.validRect({ x: NaN, y: 0, w: 240, h: 360 }));
  assert.strictEqual(PD.flip({ x: 0, y: 0, w: 0, h: 0 }, { x: 0, y: 0, w: 300, h: 450 }), null);
});

test('eligible: modern tier only, never Reduce motion / High contrast / autoplay', function () {
  var base = { kind: 'movie', tier: 'modern', reduceMotion: false, highContrast: false, hasPicture: true, autoplay: false };
  function with_(patch) { var o = {}; Object.keys(base).forEach(function (k) { o[k] = base[k]; });
    Object.keys(patch).forEach(function (k) { o[k] = patch[k]; }); return PD.eligible(o); }
  assert(with_({}));
  assert(with_({ kind: 'series' }));
  assert(with_({ kind: 'episode' }), 'an episode card opens its series page');
  assert(!with_({ kind: 'live' }), 'channels never fly');
  assert(!with_({ kind: 'genre' }));
  assert(!with_({ tier: 'compat' }), 'compatibility tier is exactly as before');
  assert(!with_({ reduceMotion: true }));
  assert(!with_({ highContrast: true }), 'High contrast keeps its ratios, no decoration');
  assert(!with_({ hasPicture: false }), 'no decoded poster, no flight');
  assert(!with_({ autoplay: true }), 'the player is next, not a page');
  assert.strictEqual(PD.DURATION_MS, 420, 'the council figure');
});

test('keyAction: every key interrupts, Back mid-flight reverses, nothing is swallowed', function () {
  assert.strictEqual(PD.keyAction(false, 'forward', 'BACK'), 'none');
  assert.strictEqual(PD.keyAction(true, 'forward', 'BACK'), 'reverse');
  ['OK', 'LEFT', 'RIGHT', 'UP', 'DOWN', 'RED', 'GREEN', 'INFO'].forEach(function (k) {
    assert.strictEqual(PD.keyAction(true, 'forward', k), 'cancel', k + ' cancels and acts underneath');
    assert.strictEqual(PD.keyAction(true, 'reverse', k), 'cancel');
  });
  assert.strictEqual(PD.keyAction(true, 'reverse', 'BACK'), 'cancel', 'Back again goes further back at once');
});

/* ---- the DOM manager, driven with a fake document ---- */
function FakeEl(cls) {
  this.className = cls || ''; this.style = {}; this.children = []; this.parentNode = null;
  this.attrs = {}; this.map = {}; this.rect = null; this.offsetWidth = 100;
}
FakeEl.prototype.setAttribute = function (k, v) { this.attrs[k] = v; };
FakeEl.prototype.getAttribute = function (k) { return this.attrs[k]; };
FakeEl.prototype.appendChild = function (c) { c.parentNode = this; this.children.push(c); return c; };
FakeEl.prototype.removeChild = function (c) {
  this.children = this.children.filter(function (x) { return x !== c; }); c.parentNode = null; return c;
};
FakeEl.prototype.querySelector = function (sel) { return this.map[sel] || null; };
FakeEl.prototype.getBoundingClientRect = function () { return this.rect; };

function rig(opts) {
  opts = opts || {};
  var timers = [], rafCb = null;
  var body = new FakeEl('body');
  var sandbox = {
    console: console, Date: Date,
    setTimeout: function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; },
    clearTimeout: function () {},
    requestAnimationFrame: function (fn) { rafCb = fn; return 1; },
    cancelAnimationFrame: function () { rafCb = null; },
    document: { body: body, createElement: function () { return new FakeEl(''); } },
    ITV: { posterdoor: PD }
  };
  vm.runInNewContext(read('js/ui/poster-door.js'), sandbox);
  var door = sandbox.ITV.posterDoor;

  var art = new FakeEl('art');
  art.rect = { left: 200, top: 520, width: 240, height: 360 };
  art._img = { src: 'http://x/poster.jpg', complete: true, naturalWidth: 342 };
  var card = new FakeEl('card card-poster focused');
  card.setAttribute('data-item-id', 'm1'); card.map['.art'] = art;
  var homeEl = new FakeEl('scr scr-home screen');
  homeEl.map['.card.focused'] = card;
  var posterArt = new FakeEl('art');
  posterArt.rect = { left: 110, top: 80, width: 300, height: 450 };
  var detailEl = new FakeEl('scr scr-detail is-movie screen hidden');
  detailEl.map['.detail-poster .art'] = posterArt;
  var item = { id: 'm1', kind: 'movie' };
  var home = { name: 'home', el: homeEl };
  var detail = { name: 'detail', el: detailEl, params: { item: item } };
  var top = home;
  var app = {
    top: function () { return top; },
    visualCap: function () { return { tier: opts.tier || 'modern' }; },
    reducedMotion: function () { return !!opts.reduceMotion; },
    lib: { theme: function () { return opts.theme || 'oled'; } }
  };
  door.init(app);
  return {
    door: door, body: body, home: home, detail: detail, item: item, timers: timers,
    setTop: function (s) { top = s; },
    raf: function () { var f = rafCb; rafCb = null; if (f) f(); },
    fireTimers: function () { timers.splice(0).forEach(function (t) { t.fn(); }); },
    overlay: function () { return body.children.filter(function (c) { return /poster-door/.test(c.className); })[0] || null; }
  };
}

test('manager: OK flight, rows fade under it, arrow cancels in the same turn', function () {
  var r = rig();
  assert.strictEqual(r.door.capture(r.item, null), true, 'focused card captured');
  r.setTop(r.detail);
  r.detail.el.className = 'scr scr-detail is-movie screen';
  r.home.el.className += ' hidden';
  assert.strictEqual(r.door.afterGo(r.home, r.detail, { item: r.item }), true);
  var ov = r.overlay();
  assert(ov, 'overlay exists');
  assert.strictEqual(ov.style.left, '110px'); assert.strictEqual(ov.style.width, '300px');
  assert(/translate\(90px,440px\) scale\(0\.8,0\.8\)/.test(ov.style.transform), 'starts on the card: ' + ov.style.transform);
  assert(/door-under/.test(r.home.el.className) && !/hidden/.test(r.home.el.className), 'rows visible under the flight');
  assert(/door-entering/.test(r.detail.el.className));
  r.raf();
  assert(/door-in/.test(r.detail.el.className) && /door-under-out/.test(r.home.el.className), 'rows fade, content rises');
  assert.strictEqual(ov.style.transform, 'translate(0px,0px) scale(1,1)');
  // An arrow mid-flight: overlay gone now, screens in their final state.
  assert.strictEqual(r.door.key('RIGHT'), true);
  assert.strictEqual(r.overlay(), null, 'never stuck');
  assert(/hidden/.test(r.home.el.className) && !/door-/.test(r.home.el.className));
  assert(!/door-/.test(r.detail.el.className) && !/hidden/.test(r.detail.el.className));
  assert.strictEqual(r.door.active(), false);
});

test('manager: Back mid-flight reverses from the current position to the card', function () {
  var r = rig();
  r.door.capture(r.item, null);
  r.setTop(r.detail);
  r.detail.el.className = 'scr scr-detail is-movie screen';
  r.home.el.className += ' hidden';
  r.door.afterGo(r.home, r.detail, { item: r.item });
  r.raf();
  // The poster is part-way: the overlay measures where it currently is.
  r.overlay().rect = { left: 150, top: 300, width: 270, height: 405 };
  assert.strictEqual(r.door.key('BACK'), true);
  assert.strictEqual(r.overlay(), null, 'forward flight removed before Back is handled');
  assert.strictEqual(r.door.beforeBack(r.detail, r.home), true, 'reversal seeded');
  r.setTop(r.home);
  r.home.el.className = 'scr scr-home screen';
  r.detail.el.className += ' hidden';
  assert.strictEqual(r.door.afterBack(r.detail, r.home), true);
  var ov = r.overlay();
  assert(ov, 'reverse overlay exists');
  assert.strictEqual(ov.style.left, '200px', 'lands on the card');
  assert(/translate\(-50px,-220px\)/.test(ov.style.transform), 'starts where the poster was: ' + ov.style.transform);
  assert(/door-over/.test(r.detail.el.className) && /door-leaving/.test(r.detail.el.className));
  assert(/door-returning/.test(r.home.el.className), 'rows fade back in');
  r.raf();
  assert(/door-out/.test(r.detail.el.className) && /door-returned/.test(r.home.el.className));
  r.fireTimers(); // the hard cleanup timer
  assert.strictEqual(r.overlay(), null);
  assert(/hidden/.test(r.detail.el.className) && !/door-/.test(r.detail.el.className));
  assert(!/door-/.test(r.home.el.className));
});

test('manager: settled Back reverses; gates and mismatches never start', function () {
  var r = rig();
  r.door.capture(r.item, null);
  r.setTop(r.detail);
  r.detail.el.className = 'scr scr-detail is-movie screen';
  r.home.el.className += ' hidden';
  r.door.afterGo(r.home, r.detail, { item: r.item });
  r.raf(); r.fireTimers();
  assert.strictEqual(r.overlay(), null, 'flight cleaned itself up');
  assert.strictEqual(r.door.beforeBack(r.detail, r.home), true);
  r.setTop(r.home);
  r.home.el.className = 'scr scr-home screen';
  r.detail.el.className += ' hidden';
  assert.strictEqual(r.door.afterBack(r.detail, r.home), true, 'Back flies home');
  r.door.key('OK'); // OK mid-reverse cancels and plays underneath
  assert.strictEqual(r.overlay(), null);

  [{ reduceMotion: true }, { theme: 'contrast' }, { tier: 'compat' }].forEach(function (opts) {
    var g = rig(opts);
    assert.strictEqual(g.door.capture(g.item, null), false, JSON.stringify(opts) + ' keeps the instant swap');
  });
  var m = rig();
  assert.strictEqual(m.door.capture({ id: 'other', kind: 'movie' }, null), false,
    'a title opened programmatically has no card under the finger');
  assert.strictEqual(m.door.capture({ id: 'm1', kind: 'live' }, null), false);
});

test('wiring: scripts load in order, keys cancel before dispatch, capture only on openItem', function () {
  var html = read('index.html'), app = read('js/app.js'), ui = read('js/ui/poster-door.js');
  assert(html.indexOf('js/core/posterdoor.js') > 0 &&
    html.indexOf('js/core/posterdoor.js') < html.indexOf('js/ui/poster-door.js') &&
    html.indexOf('js/ui/poster-door.js') < html.indexOf('js/app.js'), 'core -> ui -> app');
  assert(/ITV\.posterDoor\.init\(app\)/.test(app));
  assert(/posterDoor\.capture\(item, opts\)/.test(app), 'captured in openItem, before navigation');
  assert(/posterDoor\.afterGo\(prev, s, params\)/.test(app));
  assert(/posterDoor\.beforeBack\(cur, dest\)/.test(app) && /posterDoor\.afterBack\(cur, dest\)/.test(app));
  var dispatch = app.slice(app.indexOf('function dispatch(k)'));
  assert(dispatch.indexOf('posterDoor.key(k)') < dispatch.indexOf('UI.modalOpen()'),
    'the overlay is removed before the key is handled underneath');
  assert(/function onClick\(e\) \{\s*\n\s*if \(ITV\.posterDoor\) ITV\.posterDoor\.cancel\(\);/.test(app));
  assert(/posterDoor\.cancel\(\);\s*\n\s*app\.engine\.suspend\(\)/.test(app), 'suspend leaves nothing stuck');
  assert(/data-item-id/.test(read('js/ui/dom.js')), 'cards name their title for the capture check');
  // No deferred or dead ideas ride along: no live preview, no sharper
  // backdrop, no Ken Burns, no glass, no WebGL / decorative video / wide blur.
  assert(!/backdrop-filter|filter:\s*blur|kenburns|webgl/i.test(ui + read('js/core/posterdoor.js')));
});

test('css: transform and opacity only, declared system values, rows fade and content rises', function () {
  var css = read('css/app.css');
  var section = css.slice(css.indexOf('"the poster opens the door"'));
  assert(section.length > 500, 'door section exists');
  var transitions = section.match(/transition:[^;]+;/g) || [];
  assert(transitions.length >= 4);
  transitions.forEach(function (tr) {
    assert(!/width|height|top|left|margin|padding/.test(tr), 'no layout animation: ' + tr);
  });
  assert(/\.poster-door \{[^}]*pointer-events: none/.test(section), 'overlay never takes the pointer');
  assert(/\.poster-door \{[^}]*border-radius: 14px/.test(section), 'declared card radius');
  assert(/\.poster-door \{[^}]*box-shadow: 0 0 0 4px #fff/.test(section), 'the one focus ring');
  assert(!/#ffb347/.test(section), 'amber keeps its meaning');
  assert(/door-under-out \{ opacity: 0/.test(section), 'rows fade');
  assert(/door-entering:not\(\.door-in\) \.detail-head/.test(section) &&
    /translateY\(24px\)/.test(section), 'detail content rises');
  assert(/door-entering \.detail-poster/.test(section), 'the overlay is the poster while it flies');
  assert(/420 ms forward, 360 ms back/.test(css), 'the motion exception is declared in the header');
});

// L2 soak finding: dropClass('door-under') on 'screen door-under door-under-out' left 'screen-out',
// so every flight cost the screen under it its 'screen' class and grew its class string by '-out'.
test('L2: a flight leaves the screens\' own classes intact, flight after flight', function () {
  var r = rig();
  for (var n = 0; n < 3; n++) {
    r.setTop(r.home);
    r.home.el.className = r.home.el.className.replace(/ ?\bhidden\b/g, '');
    r.detail.el.className = 'scr scr-detail is-movie screen hidden';
    assert.strictEqual(r.door.capture(r.item, null), true);
    r.setTop(r.detail);
    r.detail.el.className = 'scr scr-detail is-movie screen';
    r.home.el.className += ' hidden';
    r.door.afterGo(r.home, r.detail, { item: r.item });
    r.raf(); r.fireTimers();
    assert.strictEqual(r.overlay(), null);
    assert.deepStrictEqual(r.home.el.className.split(' ').sort(), ['hidden', 'scr', 'scr-home', 'screen'], 'flight ' + n + ': ' + r.home.el.className);
    assert.deepStrictEqual(r.detail.el.className.split(' ').sort(), ['is-movie', 'scr', 'scr-detail', 'screen']);
  }
});
