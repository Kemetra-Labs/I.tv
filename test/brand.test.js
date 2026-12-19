// Branding (Zezo T.V): launch intro timing and skip rules (js/ui/brand.js), and the brand assets the packages use.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var B = require('../js/ui/brand.js');
var ROOT = path.join(__dirname, '..');
var I = B.INTRO;

test('introMode: once per session, still under Reduce motion', function () {
  assert.strictEqual(B.introMode({}), 'full');
  assert.strictEqual(B.introMode({ reduceMotion: true }), 'quick');
  assert.strictEqual(B.introMode({ shown: true }), 'none');
  assert.strictEqual(B.introMode({ shown: true, reduceMotion: true }), 'none');
  assert.strictEqual(B.introMode({ off: true }), 'none');
  assert.strictEqual(B.introMode(), 'full');
});

test('introEndAt: ready AND minimum animation time, never past the cap', function () {
  var t0 = 1000;
  assert(I.MIN_MS < I.CAP_MS, 'minimum below the cap');
  assert(I.CAP_MS + I.FADE_MS <= 2500, 'gone by 2.5 s at worst');
  // BR-PERF-1: a first screen that is ready early is held only for the sweep (MIN_MS) and the fade.
  assert(I.MIN_MS >= 600 && I.MIN_MS <= 1000, 'full intro holds a ready screen at most about 1 s: ' + I.MIN_MS);
  assert(I.MIN_MS + I.FADE_MS <= 1400, 'a ready Home is visible within 1.4 s of boot');
  // ready at once: the animation still plays to its end
  assert.strictEqual(B.introEndAt('full', t0, t0 + 10), t0 + I.MIN_MS);
  // ready after the animation: ends when ready
  assert.strictEqual(B.introEndAt('full', t0, t0 + I.MIN_MS + 200), t0 + I.MIN_MS + 200);
  // never ready (slow storage): the cap
  assert.strictEqual(B.introEndAt('full', t0, null), t0 + I.CAP_MS);
  assert.strictEqual(B.introEndAt('full', t0, undefined), t0 + I.CAP_MS);
  // ready after the cap: still the cap
  assert.strictEqual(B.introEndAt('full', t0, t0 + 9000), t0 + I.CAP_MS);
  // Reduce motion: no minimum, ends when ready, same cap
  assert.strictEqual(B.introEndAt('quick', t0, t0 + 30), t0 + 30);
  assert.strictEqual(B.introEndAt('quick', t0, t0), t0);
  assert.strictEqual(B.introEndAt('quick', t0, null), t0 + I.CAP_MS);
  assert.strictEqual(B.introEndAt('none', t0, null), t0);
  // fade lengths
  assert.strictEqual(B.introFadeMs('full', false), I.FADE_MS);
  assert.strictEqual(B.introFadeMs('full', true), I.QUICK_FADE_MS);
  assert.strictEqual(B.introFadeMs('quick', false), I.QUICK_FADE_MS);
});

// A fake stage element and fake timers.
function stage() {
  var parent = { removed: 0, removeChild: function (c) { this.removed++; c.parentNode = null; } };
  var el = { className: 'intro', style: {}, parentNode: parent, listeners: {}, addEventListener: function (n, f) { this.listeners[n] = f; } };
  return el;
}
function env(opts) {
  var e = { now: 0, timers: [], flag: opts && opts.flag ? '1' : null, sets: 0 };
  e.o = {
    reduceMotion: !!(opts && opts.reduceMotion),
    now: function () { return e.now; },
    setTimeout: function (f, ms) { var t = { f: f, at: e.now + ms, on: true }; e.timers.push(t); return t; },
    clearTimeout: function (t) { if (t) t.on = false; },
    session: { get: function () { return e.flag; }, set: function () { e.flag = '1'; e.sets++; } }
  };
  // advance the clock to ms, firing due timers in order
  e.to = function (ms) {
    for (;;) {
      var next = null;
      e.timers.forEach(function (t) { if (t.on && t.at <= ms && (!next || t.at < next.at)) next = t; });
      if (!next) break;
      next.on = false; e.now = next.at; next.f();
    }
    e.now = ms;
  };
  return e;
}

test('Intro: full mode plays, waits for the minimum, fades and removes the stage', function () {
  var el = stage(), e = env(), x = new B.Intro(el, e.o);
  assert.strictEqual(x.start(), 'full');
  assert.strictEqual(el.className, 'intro play');
  assert.strictEqual(e.flag, '1', 'marked as shown for this session');
  assert(x.active());
  e.to(100); x.ready();
  e.to(I.MIN_MS - 1);
  assert(x.active(), 'still playing before the minimum');
  e.to(I.MIN_MS);
  assert(!x.active() && /\bout\b/.test(el.className), 'fading at the minimum');
  assert.strictEqual(el.style.transitionDuration, I.FADE_MS + 'ms');
  assert.strictEqual(x.info.fadeAt, I.MIN_MS);
  e.to(I.MIN_MS + I.FADE_MS + 100);
  assert.strictEqual(el.parentNode, null, 'stage removed');
  assert.strictEqual(x.info.skipped, false);
  assert.strictEqual(x.key(), false, 'keys pass once it is gone');
});

test('Intro: the hard cap ends it when the first screen is never ready', function () {
  var el = stage(), e = env(), x = new B.Intro(el, e.o);
  x.start();
  e.to(I.CAP_MS - 1);
  assert(x.active());
  e.to(I.CAP_MS);
  assert(!x.active());
  assert.strictEqual(x.info.fadeAt, I.CAP_MS);
  e.to(I.CAP_MS + 5000); x.ready(); // late ready changes nothing
  assert.strictEqual(x.info.readyAt, null);
  assert.strictEqual(el.parentNode, null);
});

test('Intro: any key skips at once (the key is used up), with the quick fade', function () {
  var el = stage(), e = env(), x = new B.Intro(el, e.o);
  x.start();
  e.to(300);
  assert.strictEqual(x.key(), true);
  assert.strictEqual(x.info.skipped, true);
  assert.strictEqual(x.info.fadeAt, 300);
  assert.strictEqual(el.style.transitionDuration, I.QUICK_FADE_MS + 'ms');
  assert.strictEqual(x.key(), false, 'a second key during the fade reaches the app');
  e.to(300 + I.QUICK_FADE_MS + 50);
  assert.strictEqual(el.parentNode, null);
  // the planned end does not fire again
  e.to(10000);
  assert.strictEqual(x.info.fadeAt, 300);
  // a pointer click skips too
  var el2 = stage(), e2 = env(), y = new B.Intro(el2, e2.o);
  y.start(); e2.to(50);
  el2.listeners.click({ stopPropagation: function () {} });
  assert.strictEqual(y.info.skipped, true);
});

test('Intro: Reduce motion shows the still logo and fades as soon as the screen is ready', function () {
  var el = stage(), e = env({ reduceMotion: true }), x = new B.Intro(el, e.o);
  assert.strictEqual(x.start(), 'quick');
  assert.strictEqual(el.className, 'intro still');
  e.to(40); x.ready();
  e.to(40);
  assert(!x.active(), 'no minimum time');
  assert.strictEqual(el.style.transitionDuration, I.QUICK_FADE_MS + 'ms');
});

test('Intro: at most once per session (profile switch and language reloads skip it)', function () {
  var el = stage(), e = env({ flag: true }), x = new B.Intro(el, e.o);
  assert.strictEqual(x.start(), 'none');
  assert.strictEqual(el.parentNode, null, 'stage removed at boot');
  assert.strictEqual(x.active(), false);
  assert.strictEqual(x.key(), false);
  assert.strictEqual(e.sets, 0);
  // no stage in the page at all
  var y = new B.Intro(null, env().o);
  assert.strictEqual(y.start(), 'none');
});

test('Intro: a boot later than LATE_MS never brings the stage back after the css safety fade', function () {
  // The css safety fade starts at its animation delay; LATE_MS must leave a margin before it.
  var css = fs.readFileSync(path.join(ROOT, 'css', 'app.css'), 'utf8');
  var m = css.match(/\.intro \{[^}]*animation: introSafety ([\d.]+)s linear ([\d.]+)s both/);
  assert(m, 'safety fade rule found');
  assert(I.LATE_MS <= +m[2] * 1000 - 400, 'LATE_MS ' + I.LATE_MS + ' before the safety fade at ' + m[2] + ' s');
  assert.strictEqual(B.isLate(null, false), false);
  assert.strictEqual(B.isLate(I.LATE_MS, false), false);
  assert.strictEqual(B.isLate(I.LATE_MS + 1, false), true);
  assert.strictEqual(B.isLate(null, true), true, 'unknown page age: the computed style decides');
  assert.strictEqual(B.introMode({ late: true }), 'none');
  // slow boot (6.7 s): removed at once, never re-classed to play/still, counted as shown for the session
  var el = stage(), e = env(), o = Object.assign({}, e.o, { pageAge: function () { return 6700; }, faded: function () { return true; } });
  var x = new B.Intro(el, o);
  assert.strictEqual(x.start(), 'none');
  assert.strictEqual(el.className, 'intro', 'the class is not replaced, so the faded stage cannot reappear');
  assert.strictEqual(el.parentNode, null, 'stage removed');
  assert.strictEqual(x.info.late, true);
  assert.strictEqual(e.flag, '1', 'a later reload in this session shows no intro either');
  assert.strictEqual(x.key(), false, 'keys are not swallowed');
  // page age unknown but the stage already faded (computed style): the same
  var el2 = stage(), e2 = env(), y = new B.Intro(el2, Object.assign({}, e2.o, { pageAge: function () { return null; }, faded: function () { return true; } }));
  assert.strictEqual(y.start(), 'none');
  assert.strictEqual(el2.parentNode, null);
  // a normal boot (1.2 s) still plays
  var el3 = stage(), e3 = env(), z = new B.Intro(el3, Object.assign({}, e3.o, { pageAge: function () { return 1200; }, faded: function () { return false; } }));
  assert.strictEqual(z.start(), 'full');
  assert.strictEqual(z.info.late, false);
});

test('Intro: body.intro-on while the stage is up (defers the backdrop decode), removed with the stage', function () {
  var body = { className: 'platform-browser theme-midnight' }, el = stage(), e = env();
  var x = new B.Intro(el, Object.assign({}, e.o, { body: body }));
  x.start();
  assert.strictEqual(body.className, 'platform-browser theme-midnight intro-on');
  e.to(I.MIN_MS + I.FADE_MS - 10);
  assert(/\bintro-on\b/.test(body.className), 'still set while fading');
  e.to(I.CAP_MS + I.FADE_MS + 100);
  assert.strictEqual(body.className, 'platform-browser theme-midnight');
  // skipped, and the 'none' path never sets it
  var b2 = { className: '' }, e2 = env(), y = new B.Intro(stage(), Object.assign({}, e2.o, { body: b2 }));
  y.start(); y.key(); e2.to(1000);
  assert.strictEqual(b2.className, '');
  var b3 = { className: 'x' }, e3 = env({ flag: true }), z = new B.Intro(stage(), Object.assign({}, e3.o, { body: b3 }));
  z.start();
  assert.strictEqual(b3.className, 'x');
  // css: the backdrop image is off under body.intro-on (hero and welcome, both directions)
  var css = fs.readFileSync(path.join(ROOT, 'css', 'app.css'), 'utf8');
  assert(/body\.intro-on \.hero-bg\.brand-bg \{ background-image: none; \}/.test(css));
  assert(/body\.intro-on:not\(\.theme-contrast\) \.scr-welcome \{ background-image: radial-gradient/.test(css));
});

test('intro stage geometry: still logo at LOCKUP, sweep as long as MIN_MS, splash drawn from the stage', function () {
  var css = fs.readFileSync(path.join(ROOT, 'css', 'app.css'), 'utf8');
  var L = I.LOCKUP;
  var logo = css.match(/\.intro-logo \{([^}]*)\}/);
  assert(logo, '.intro-logo rule');
  assert(logo[1].indexOf('left: ' + L.left + 'px; top: ' + L.top + 'px; width: ' + L.width + 'px; height: ' + L.height + 'px') >= 0, logo[1]);
  assert(!/opacity/.test(logo[1]), 'the logo is visible from the first frame (as on the splash)');
  assert(!/\.intro\.play \.intro-logo/.test(css), 'the logo does not animate in (no blink after the splash)');
  assert.strictEqual(Math.round(557 * 1.6), L.width); assert.strictEqual(Math.round(120 * 1.6), L.height);
  assert(Math.abs(L.left * 2 + L.width - 1920) <= 1, 'centred horizontally');
  var sw = css.match(/\.intro\.play \.intro-sweep \{ -webkit-animation: introSweep ([\d.]+)s [\w-]+ ([\d.]+)s both/);
  assert(sw, 'sweep rule');
  assert.strictEqual(Math.round((+sw[1] + +sw[2]) * 1000), I.MIN_MS, 'the minimum is exactly the sweep');
  var build = fs.readFileSync(path.join(ROOT, 'scripts', 'brand', 'build.js'), 'utf8');
  assert(/function splashHtml\(\) \{[\s\S]*?introStageHtml\(\)/.test(build), 'splash rendered from the #intro stage');
  assert(/class="intro still"/.test(build));
});

/* ---------------- assets ---------------- */
function png(file) {
  var b = fs.readFileSync(path.join(ROOT, file));
  assert.strictEqual(b.toString('ascii', 1, 4), 'PNG', file + ' is a PNG');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), bytes: b.length, colorType: b[25] };
}

test('launcher icons, splash and backdrop: sizes the platforms ask for, light files', function () {
  var app = JSON.parse(fs.readFileSync(path.join(ROOT, 'appinfo.json'), 'utf8'));
  assert.strictEqual(app.title, 'Zezo T.V');
  var icon = png(app.icon), large = png(app.largeIcon), splash = png(app.splashBackground);
  assert.deepStrictEqual([icon.w, icon.h], [80, 80]);
  assert.deepStrictEqual([large.w, large.h], [130, 130]);
  assert.strictEqual(icon.colorType, 6, 'webOS icon keeps a transparent background (RGBA)');
  assert.deepStrictEqual([splash.w, splash.h], [1920, 1080]);
  assert(splash.bytes < 150 * 1024, 'splash under 150 KB: ' + splash.bytes);
  var tz = png('assets/tizen-icon.png');
  assert.deepStrictEqual([tz.w, tz.h], [512, 423]);
  var pkg = fs.readFileSync(path.join(ROOT, 'scripts', 'package-tizen.sh'), 'utf8');
  assert(/assets\/tizen-icon\.png" "\$STAGE\/icon\.png"/.test(pkg), 'Tizen package copies the Tizen icon');
  assert(/<icon src="icon\.png"\/>/.test(fs.readFileSync(path.join(ROOT, 'tizen', 'config.xml'), 'utf8')));
  var jpg = fs.readFileSync(path.join(ROOT, 'assets', 'bg-brand.jpg'));
  assert.strictEqual(jpg[0], 0xff); assert.strictEqual(jpg[1], 0xd8);
  assert(jpg.length < 120 * 1024, 'backdrop under 120 KB: ' + jpg.length);
  var rtl = fs.readFileSync(path.join(ROOT, 'assets', 'bg-brand-rtl.jpg'));
  assert.strictEqual(rtl[0], 0xff); assert.strictEqual(rtl[1], 0xd8);
  assert(rtl.length < 120 * 1024, 'mirrored backdrop under 120 KB: ' + rtl.length);
});

test('Arabic: the mirrored backdrop, anchored to the left edge (dark side behind the right-aligned text)', function () {
  var css = fs.readFileSync(path.join(ROOT, 'css', 'app.css'), 'utf8');
  var hero = css.indexOf('[dir=rtl] .hero-bg.brand-bg { background-image: url(../assets/bg-brand-rtl.jpg); background-position: left top; }');
  var wel = css.indexOf('[dir=rtl] .scr-welcome { background-image: url(../assets/bg-brand-rtl.jpg)');
  var hc = css.indexOf('.theme-contrast .scr-welcome, .theme-contrast .hero-bg.brand-bg { background-image: none; }');
  assert(hero > 0 && wel > 0, 'rtl rules present');
  assert(hc > hero && hc > wel, 'High contrast still wins (same specificity, later rule)');
});

test('logo SVGs: our own static drawings (no scripts, no external references)', function () {
  ['logo.svg', 'logo-mark.svg', 'logo-word.svg', 'watermark.svg'].forEach(function (f) {
    var s = fs.readFileSync(path.join(ROOT, 'assets', f), 'utf8');
    assert(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(s), f);
    assert(!/<script|href=|<image|<text|@import|url\((?!#)/i.test(s), f + ' has no scripts, links, fonts or outside images');
    assert(/viewBox="0 0 \d+ \d+"/.test(s), f + ' has a viewBox');
  });
  Object.keys(B.LOGO).forEach(function (k) { assert(fs.existsSync(path.join(ROOT, B.LOGO[k])), B.LOGO[k]); });
});

test('index.html: the intro stage and brand.js (before app.js); CSS without custom properties', function () {
  var html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert(/<div id="intro" class="intro" aria-hidden="true">/.test(html));
  var b = html.indexOf('src="js/ui/brand.js"'), a = html.indexOf('src="js/app.js"'), d = html.indexOf('src="js/ui/dom.js"');
  assert(b > d && b < a, 'brand.js after dom.js, before app.js');
  assert(html.indexOf('id="intro"') < html.indexOf('<script src="js/core/util.js"'), 'the stage is in the page before the scripts load');
  var css = fs.readFileSync(path.join(ROOT, 'css', 'app.css'), 'utf8');
  assert(!/var\(--/.test(css), 'no CSS custom properties (Chromium 38)');
  // Blur stays out of the brand stage and every surface but one: the poster
  // blur-up (lane F7), modern tier only, inside its fixed card box.
  assert(!/backdrop-filter/.test(css), 'no backdrop blur anywhere');
  var blurRules = css.match(/[^}]*filter\s*:\s*blur[^}]*}/g) || [];
  assert(blurRules.length > 0, 'the blur-up exists');
  blurRules.forEach(function (r) {
    assert(/^\s*\.visual-modern \.art/.test(r), 'blur only on modern-tier poster art: ' + r.slice(0, 60));
  });
});

test('user-visible strings say Zezo T.V (I.tv stays only as a technical identifier)', function () {
  var S = require('../js/ui/i18n.js').strings;
  ['en', 'ar'].forEach(function (lang) {
    Object.keys(S[lang]).forEach(function (k) { assert(S[lang][k].indexOf('I.tv') < 0, lang + ' ' + k + ' still says I.tv'); });
  });
  assert(S.en['setup.welcome'].indexOf('Zezo T.V') >= 0 && S.ar['setup.welcome'].indexOf('Zezo T.V') >= 0);
  // the rename must not leave "an Zezo" (it was "an I.tv")
  Object.keys(S.en).forEach(function (k) { assert(!/\ban Zezo\b/i.test(S.en[k]), 'en ' + k + ': "an Zezo"'); });
  assert.strictEqual(S.en['xfer.err.format'], 'This is not a Zezo T.V transfer code.');
});
