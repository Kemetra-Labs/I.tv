// Poster halo («هالة البوستر», creative council idea 6): the pure settle / crossfade /
// guard state machine (js/core/posterhalo.js), the DOM layer reusing the card's exact
// loaded artwork URL with cleanup (js/ui/dom.js), and source guards pinning the wiring
// (Rows + Grid, screen guards, CSS cap and feather, no blur / canvas / extra download).
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path'), vm = require('vm');
var PH = require('../js/core/posterhalo.js');
function read(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }

// Fake timers: run(ms) fires everything due, in order, including timers armed while firing.
function fakeTimers() {
  var now = 0, seq = 0, queue = [];
  return {
    set: function (fn, ms) { var id = ++seq; queue.push({ id: id, at: now + ms, fn: fn }); return id; },
    clear: function (id) { queue = queue.filter(function (q) { return q.id !== id; }); },
    run: function (ms) {
      var until = now + ms;
      for (;;) {
        queue.sort(function (a, b) { return a.at - b.at || a.id - b.id; });
        if (!queue.length || queue[0].at > until) break;
        var q = queue.shift(); now = q.at; q.fn();
      }
      now = until;
    }
  };
}
function rig(ready) {
  var timers = fakeTimers(), events = [];
  var ctl = new PH.Controller({
    timers: timers,
    show: function (p) { events.push('show:' + p); },
    hide: function (p, now) { events.push('hide:' + p + (now ? ':now' : ':fade')); },
    ready: ready || function () { return true; }
  });
  return { ctl: ctl, timers: timers, events: events };
}
function shown(r, key) {
  assert.strictEqual(r.ctl.focus(key, key, true), 'pending');
  r.timers.run(PH.SETTLE_MS);
}

test('timing and opacity cap: 400 ms settle, 450 ms fade, glow never a second poster', function () {
  assert.strictEqual(PH.SETTLE_MS, 400, 'the hero background settle pause');
  assert.strictEqual(PH.FADE_MS, 450);
  assert(PH.MAX_OPACITY > 0 && PH.MAX_OPACITY <= 0.3, 'opacity cap is low: ' + PH.MAX_OPACITY);
});

test('eligibleKind: titles with artwork glow, live logos and chips never do', function () {
  ['movie', 'series', 'episode'].forEach(function (k) { assert.strictEqual(PH.eligibleKind(k), true, k); });
  ['live', 'genre', '', undefined, null].forEach(function (k) { assert.strictEqual(PH.eligibleKind(k), false, String(k)); });
});

test('enabled: modern tier only, and every guard turns it off alone', function () {
  var on = { tier: 'modern', highContrast: false, cinema: false, reducedMotion: false, liveBg: false };
  assert.strictEqual(PH.enabled(on), true);
  assert.strictEqual(PH.enabled({ tier: 'compat' }), false, 'compatibility floor stays plain');
  assert.strictEqual(PH.enabled({}), false, 'unknown tier is compat, the safe side');
  assert.strictEqual(PH.enabled(null), false);
  ['highContrast', 'cinema', 'reducedMotion', 'liveBg'].forEach(function (guard) {
    var state = { tier: 'modern' };
    state[guard] = true;
    assert.strictEqual(PH.enabled(state), false, guard + ' off');
  });
});

test('settle: rapid navigation grows no halo; only the title stopped on glows', function () {
  var r = rig();
  ['a', 'b', 'c'].forEach(function (k) {
    assert.strictEqual(r.ctl.focus(k, k, true), 'pending');
    r.timers.run(120); // a held arrow key: each step lands inside the settle
  });
  assert.deepStrictEqual(r.events, [], 'no halo per step');
  // Re-renders of the same focus never restart the settle.
  assert.strictEqual(r.ctl.focus('c', 'c', true), 'wait');
  r.timers.run(PH.SETTLE_MS - 120);
  assert.deepStrictEqual(r.events, ['show:c'], 'shown once focus rested the full settle');
  assert.strictEqual(r.ctl.focus('c', 'c', true), 'keep');
  r.timers.run(PH.SETTLE_MS * 2);
  assert.deepStrictEqual(r.events, ['show:c'], 'still one halo, no re-show');
});

test('crossfade: the old halo fades while the new one settles, then fades in', function () {
  var r = rig();
  shown(r, 'a');
  assert.strictEqual(r.ctl.focus('b', 'b', true), 'pending');
  assert.deepStrictEqual(r.events, ['show:a', 'hide:a:fade'], 'old starts fading at once');
  r.timers.run(PH.SETTLE_MS - 1);
  assert.deepStrictEqual(r.events, ['show:a', 'hide:a:fade'], 'new one not early');
  r.timers.run(1);
  assert.deepStrictEqual(r.events, ['show:a', 'hide:a:fade', 'show:b'],
    'new fades in over the old fade tail: a crossfade, not a snap');
  // Stepping away and back before the next title settles restores the shown halo.
  assert.strictEqual(r.ctl.focus('c', 'c', true), 'pending');
  assert.strictEqual(r.ctl.focus('b', 'b', true), 'restore');
  r.timers.run(PH.SETTLE_MS * 2);
  assert.deepStrictEqual(r.events.slice(3), ['hide:b:fade', 'show:b'], 'c never glowed');
});

test('ineligible focus and guards fade the halo out; returning restores it', function () {
  var r = rig();
  shown(r, 'a');
  assert.strictEqual(r.ctl.focus('live:1', 'live:1', false), 'off');
  assert.deepStrictEqual(r.events, ['show:a', 'hide:a:fade'], 'fades, never snaps');
  r.timers.run(PH.SETTLE_MS * 2);
  assert.deepStrictEqual(r.events, ['show:a', 'hide:a:fade'], 'nothing pending behind it');
  assert.strictEqual(r.ctl.focus('a', 'a', true), 'restore');
  assert.deepStrictEqual(r.events.slice(2), ['show:a']);
});

test('off: blur / leave cancels the pending halo and removes the shown one at once', function () {
  var r = rig();
  assert.strictEqual(r.ctl.focus('a', 'a', true), 'pending');
  assert.strictEqual(r.ctl.off(), 'off');
  r.timers.run(PH.SETTLE_MS * 2);
  assert.deepStrictEqual(r.events, [], 'a halo never appears on a hidden screen');
  shown(r, 'b');
  r.ctl.focus('c', 'c', true);
  assert.strictEqual(r.ctl.off(), 'off');
  assert.deepStrictEqual(r.events, ['show:b', 'hide:b:fade', 'hide:b:now'],
    'the shown halo is removed immediately, the pending one cancelled');
  r.timers.run(PH.SETTLE_MS * 2);
  assert.strictEqual(r.events.length, 3);
  assert.strictEqual(r.ctl.focus(null, null, true), 'off', 'no focused card is off');
});

test('artwork still loading: bounded retries, no fetch of its own, move cancels', function () {
  var ready = false;
  var r = rig(function () { return ready; });
  r.ctl.focus('a', 'a', true);
  r.timers.run(PH.SETTLE_MS + PH.RETRY_MS * 3);
  assert.deepStrictEqual(r.events, [], 'waits for the card picture instead of loading one');
  ready = true;
  r.timers.run(PH.RETRY_MS);
  assert.deepStrictEqual(r.events, ['show:a'], 'glows once the artwork arrived');

  var never = rig(function () { return false; });
  never.ctl.focus('x', 'x', true);
  never.timers.run(PH.SETTLE_MS + PH.RETRY_MS * (PH.MAX_RETRIES + 5));
  assert.deepStrictEqual(never.events, [], 'a failed poster stays plain');
  assert.strictEqual(never.ctl.pending, null, 'retries are bounded, no timer left running');

  var moved = rig(function () { return false; });
  moved.ctl.focus('a', 'a', true);
  moved.timers.run(PH.SETTLE_MS);
  moved.ctl.focus('b', 'b', true); // focus moved during the artwork wait
  moved.timers.run(PH.SETTLE_MS + PH.RETRY_MS * (PH.MAX_RETRIES + 5));
  assert.deepStrictEqual(moved.events, [], 'neither title glows without artwork');
});

test('rebuild under the same key transfers the halo; waiting swaps the payload', function () {
  var r = rig();
  shown(r, 'row|a');
  // A background rebuild replaced the card element under the same focus key.
  assert.strictEqual(r.ctl.focus('row|a', 'a2', true), 'transfer');
  assert.deepStrictEqual(r.events, ['show:row|a', 'hide:row|a:now', 'show:a2'],
    'same title, already settled: no second settle, no flicker');
  var w = rig();
  w.ctl.focus('row|b', 'b1', true);
  assert.strictEqual(w.ctl.focus('row|b', 'b2', true), 'wait');
  w.timers.run(PH.SETTLE_MS);
  assert.deepStrictEqual(w.events, ['show:b2'], 'the card on screen glows, not the replaced one');
});

/* ---------------- DOM layer with a minimal fake document ---------------- */
function El(tag) {
  this.tagName = String(tag || 'div').toUpperCase();
  this.className = ''; this.style = {}; this.children = []; this.parentNode = null;
  this.attributes = {}; this.textContent = '';
}
Object.defineProperty(El.prototype, 'firstChild', { get: function () { return this.children[0] || null; } });
El.prototype.appendChild = function (c) { c.parentNode = this; this.children.push(c); return c; };
El.prototype.insertBefore = function (c, ref) {
  c.parentNode = this;
  var i = ref ? this.children.indexOf(ref) : -1;
  if (i < 0) this.children.push(c); else this.children.splice(i, 0, c);
  return c;
};
El.prototype.removeChild = function (c) {
  var i = this.children.indexOf(c);
  if (i >= 0) this.children.splice(i, 1);
  c.parentNode = null;
  return c;
};
El.prototype.setAttribute = function (k, v) { this.attributes[k] = String(v); };
El.prototype.getAttribute = function (k) { return k in this.attributes ? this.attributes[k] : null; };
El.prototype.getElementsByClassName = function (cls) {
  var out = [];
  (function walk(el) {
    el.children.forEach(function (c) {
      if ((' ' + c.className + ' ').indexOf(' ' + cls + ' ') >= 0) out.push(c);
      walk(c);
    });
  })(this);
  return out;
};
function loadDom() {
  var sb = {
    console: console, setTimeout: setTimeout, clearTimeout: clearTimeout,
    document: { createElement: function (tag) { return new El(tag); }, addEventListener: function () {} },
    Image: function () { this.complete = false; this.naturalWidth = 0; }
  };
  sb.window = sb;
  vm.createContext(sb);
  ['js/core/util.js', 'js/core/imgqueue.js', 'js/core/posterhalo.js', 'js/ui/dom.js'].forEach(function (f) {
    vm.runInContext(read(f), sb, { filename: f });
  });
  return sb.ITV.dom;
}

test('DOM: halo reuses the exact card URL, only after it loaded, and cleans up', function () {
  var D = loadDom();
  var card = D.card({ id: 'm1', kind: 'movie', title: 'Film', logo: 'https://image.tmdb.org/t/p/original/p.jpg' }, {});
  assert.strictEqual(card._haloArt, 'https://image.tmdb.org/t/p/w342/p.jpg',
    'the card-size URL itself, never a second size');
  assert.strictEqual(D.haloReady(card), false, 'not before the picture arrives');
  assert.strictEqual(D.showHalo(card), false, 'a loading / failed poster is never re-requested');
  assert.strictEqual(card.getElementsByClassName('card-halo').length, 0);
  card._artBox._img = {}; // the queued load landed
  assert.strictEqual(D.haloReady(card), true);
  assert.strictEqual(D.showHalo(card), true);
  var halo = card.getElementsByClassName('card-halo')[0];
  assert(halo, 'one halo element');
  assert.strictEqual(halo.style.backgroundImage, 'url("https://image.tmdb.org/t/p/w342/p.jpg")',
    'same URL as the card: no extra download');
  assert.strictEqual(halo.getAttribute('aria-hidden'), 'true', 'decorative only');
  assert.strictEqual(card.firstChild, halo, 'behind the artwork');
  return new Promise(function (resolve) { setTimeout(resolve, 60); }).then(function () {
    assert.strictEqual(halo.className, 'card-halo card-halo-on', 'fades in from opacity 0');
    var parent = new El('div');
    parent.appendChild(card);
    D.release(parent); // the card leaves the virtualized window
    assert.strictEqual(card.getElementsByClassName('card-halo').length, 0, 'halo removed with the card');
    assert.strictEqual(halo.style.backgroundImage, '', 'raster released');
    assert.strictEqual(card._haloEl, null);
  });
});

test('DOM: wide cards glow from their backdrop; live logos get no halo art', function () {
  var D = loadDom();
  var wide = D.card({ id: 'm2', kind: 'movie', title: 'Film', logo: 'http://x/p.jpg', backdrop: 'http://x/b.jpg' }, { wide: true });
  assert.strictEqual(wide._haloArt, 'http://x/b.jpg', 'the wide card picture itself');
  var live = D.card({ id: 'l1', kind: 'live', title: 'Chan', logo: 'http://x/logo.png', num: 3 }, { wide: true });
  assert.strictEqual(live._haloArt, '', 'a channel logo is never enlarged into a halo');
  var bare = D.card({ id: 'm3', kind: 'series', title: 'No art' }, {});
  assert.strictEqual(bare._haloArt, '', 'no artwork, no halo');
});

/* ---------------- source guards ---------------- */
test('wiring: script order, Rows + Grid sync, screen guards and cleanup', function () {
  var index = read('index.html');
  assert(index.indexOf('js/core/posterhalo.js') > index.indexOf('js/core/visualcap.js'), 'after the tier gate');
  assert(index.indexOf('js/core/posterhalo.js') < index.indexOf('js/ui/dom.js'), 'before the DOM layer');
  assert(index.indexOf('js/core/posterhalo.js') < index.indexOf('js/ui/components.js'), 'before Rows / Grid');

  var comp = read('js/ui/components.js');
  assert(/Rows\.prototype\.syncHalo/.test(comp) && /Grid\.prototype\.syncHalo/.test(comp), 'rows and grid both sync');
  assert(/if \(i === this\.r\) this\.syncHalo\(\)/.test(comp), 'horizontal moves sync through renderRow');
  assert(/haloState/.test(comp) && /PH\.enabled\(opts\.haloState\(\)\)/.test(comp), 'guards decide, not the component');
  assert(/ready: function \(card\) \{ return D\.haloReady\(card\); \}/.test(comp), 'waits for loaded artwork');

  var scr = read('js/ui/screens-browse.js');
  ['tier:', 'highContrast:', 'cinema:', 'reducedMotion:', 'liveBg:'].forEach(function (field) {
    assert(scr.indexOf(field) >= 0, 'haloState reports ' + field);
  });
  assert.strictEqual((scr.match(/haloState: haloState\(app, el\)/g) || []).length, 3,
    'rows screens, browse grid and search rows are wired');
  assert(/leave: function \(\) \{ hero\.leave\(\); rows\.haloOff\(\); \}/.test(scr), 'rows screen leave cleans up');
  assert(/leave: function \(\) \{ grid\.haloOff\(\); bgArt\.stop\(\); bgAtm\.stop\(\);/.test(scr), 'browse leave cleans up (halo and artwork background)');
  assert(/leave: function \(\) \{ rows\.haloOff\(\); \}/.test(scr), 'search leave cleans up');
  assert(/if \(on\) rows\.haloOff\(\); else rows\.syncHalo\(\);/.test(scr),
    'live background wins; its end re-arms the settle');
});

test('CSS: capped opacity, feathered mask, opacity-only fade, guard twins', function () {
  var css = read('css/app.css');
  var rule = /\.card-halo \{([^}]*)\}/.exec(css);
  assert(rule, 'halo rule exists');
  assert(/pointer-events: none/.test(rule[1]), 'never takes the pointer');
  assert(/z-index: -1/.test(rule[1]), 'behind the artwork');
  assert(/transition: opacity \.45s/.test(rule[1]), 'opacity-only fade at FADE_MS');
  assert(/-webkit-mask-image: radial-gradient\(ellipse at center/.test(rule[1]), 'feathered edge, no blur');
  assert(!/filter|blur|animation|transform/.test(rule[1]), 'no filter, blur, animation or transform');
  var on = /\.card-halo-on \{ opacity: ([\d.]+); \}/.exec(css);
  assert(on && Math.abs(parseFloat(on[1]) - PH.MAX_OPACITY) < 1e-9, 'CSS cap matches MAX_OPACITY');
  assert(/\.card-wide \.card-halo/.test(css), 'wide cards get the wide halo');
  ['.theme-contrast .card-halo', '.reduce-motion .card-halo', '.cinema .card-halo', '.live-bg .card-halo']
    .forEach(function (sel) { assert(css.indexOf(sel) >= 0, sel + ' hides it'); });
});

test('no colour extraction, canvas, blur or second download anywhere in the halo path', function () {
  var core = read('js/core/posterhalo.js');
  assert(!/getContext|getImageData|createElement\(['"]canvas/.test(core), 'no canvas sampling');
  var dom = read('js/ui/dom.js');
  var halo = dom.slice(dom.indexOf('function haloReady'), dom.indexOf('function progressBar'));
  assert(!/loadImage|new Image/.test(halo), 'the halo layer loads nothing');
  assert(/card\._haloArt/.test(halo) && /card\._artBox\._img/.test(halo),
    'exact card URL, only once loaded');
  assert(/hideHalo\(owner, true\)/.test(dom), 'release() cleans halos of leaving cards');
  var i18n = read('js/ui/i18n.js');
  assert(/poster halo/.test(i18n) && /هالة البوستر/.test(i18n), 'the visual-mode note names it in en + ar');
});
