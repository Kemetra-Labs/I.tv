// Branding (Zezo T.V): launch intro (shows, minimum time, key skip, hard cap, Reduce motion, once per session,
// play-last-channel and "Who's watching?" untouched), logo in the rail / welcome / About / Health, branded
// backdrops (and none in High contrast), measured text contrast over them, no page errors.
//   node test/e2e/branding.js [en|ar]     (fixtures: playlist.m3u, guide.xml and play.m3u, see README.md)
// SHOTS=<dir> also saves browser-preview screenshots. Desktop Chromium; not TV evidence.
const { chromium } = require('playwright');
const SP = process.env.SHOTS || '', lang = process.argv[2] || 'en';
const BASE = 'http://localhost:8099';
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape' };
const RAIL = lang === 'ar' ? 'RIGHT' : 'LEFT';
const results = {}, errors = [];
const check = (n, ok, info) => { results[n] = !!ok; if (!ok) console.log('FAIL', n, info === undefined ? '' : JSON.stringify(info)); };

(async () => {
  const b = await chromium.launch();
  async function page(init) {
    const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|MEDIA_ERR|media/i.test(m.text())) errors.push('console: ' + m.text()); });
    if (init) await p.addInitScript(init);
    return p;
  }
  // Opens the app with these sources and prefs; the intro flag is cleared so this load is a "launch".
  async function launch(p, sources, prefs) {
    await p.goto(BASE + '/');
    await p.evaluate(([sources, prefs]) => {
      localStorage.clear(); sessionStorage.clear();
      if (sources) localStorage.setItem('itv.sources', JSON.stringify(sources));
      localStorage.setItem('itv.p.default.prefs', JSON.stringify(prefs));
    }, [sources, Object.assign({ lang: lang, preview: false, tipsSeen: true }, prefs || {})]);
    await p.reload();
  }
  const ev = (p, f, a) => p.evaluate(f, a);
  const press = async (p, k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(140); } };
  const shot = async (p, name) => { if (SP) await p.screenshot({ path: `${SP}/${lang}-${name}.png` }); };
  const info = (p) => ev(p, () => ITV.app.intro ? Object.assign({}, ITV.app.intro.info, { state: ITV.app.intro.state }) : null);
  const waitGone = async (p, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(p, () => !document.getElementById('intro'))) return true; await p.waitForTimeout(50); } return false; };
  const C = { MIN: 900, CAP: 2100, FADE: 400, QUICK: 200, LATE: 5500 };
  const SRC = [{ id: 'sT', type: 'm3u', name: 'Test', url: BASE + '/fx/playlist.m3u', epgUrl: BASE + '/fx/guide.xml' }];

  // Constants match js/ui/brand.js.
  {
    const p = await page();
    await launch(p, SRC, {});
    const consts = await ev(p, () => ITV.brand.INTRO);
    check('constants', consts.MIN_MS === C.MIN && consts.CAP_MS === C.CAP && consts.FADE_MS === C.FADE && consts.QUICK_FADE_MS === C.QUICK && consts.LATE_MS === C.LATE, consts);
    await p.close();
  }

  /* 1. First launch: the intro plays, waits for its minimum, then crossfades into Home. */
  {
    const p = await page();
    const jpgAt = [];
    await launch(p, SRC, {});
    p.on('request', r => { if (/\.jpg/.test(r.url())) jpgAt.push({ url: r.url().replace(BASE, ''), t: Date.now() }); });
    await p.waitForTimeout(150);
    const st = await ev(p, () => { const e = document.getElementById('intro'); if (!e) return null; const l = getComputedStyle(e.querySelector('.intro-logo')); return { cls: e.className, logo: l.animationName, logoOp: l.opacity, sweep: getComputedStyle(e.querySelector('.intro-sweep')).animationName, z: getComputedStyle(e).zIndex, body: document.body.className, heroBg: getComputedStyle(ITV.app.screens.home.el.querySelector('.hero-bg-on')).backgroundImage }; });
    // The logo is still and visible (as on the webOS splash); only the light sweeps.
    check('introShows', st && st.cls === 'intro play' && st.logo === 'none' && st.logoOp === '1' && st.sweep === 'introSweep' && +st.z >= 95, st);
    // BR-PERF-2: no brand backdrop JPEG under the intro.
    check('backdropDeferred', st && /\bintro-on\b/.test(st.body) && st.heroBg === 'none', st);
    check('introFlagSet', await ev(p, () => sessionStorage.getItem('itv.intro') === '1'));
    await p.waitForTimeout(550);
    await shot(p, '01-intro');
    // Only opacity/transform animate (no filters).
    const anim = await ev(p, () => { const s = getComputedStyle(document.querySelector('.intro-logo')), w = getComputedStyle(document.querySelector('.intro-sweep')); return { f1: s.filter, f2: w.filter, f3: getComputedStyle(document.getElementById('intro')).filter }; });
    check('noFilters', anim.f1 === 'none' && anim.f2 === 'none' && anim.f3 === 'none', anim);
    check('goneInTime', await waitGone(p, 3500));
    const i = await info(p);
    r1 = i;
    check('fullMode', i.mode === 'full' && !i.skipped, i);
    check('readySeen', i.readyAt != null, i);
    check('heldForMinimum', i.fadeAt - i.startAt >= C.MIN - 30, i.fadeAt - i.startAt);
    check('notPastCap', i.fadeAt - i.startAt <= C.CAP + 60, i.fadeAt - i.startAt);
    check('totalUnder2_5s', i.goneAt - i.startAt <= 2500 + 150, i.goneAt - i.startAt);
    // BR-PERF-1: a Home that is ready early is visible again by MIN + FADE (+ timer slack).
    if (i.readyAt - i.startAt < C.MIN) check('readyHomeHeldBriefly', i.goneAt - i.startAt <= C.MIN + C.FADE + 200, i.goneAt - i.startAt);
    const jpg = jpgAt.filter(r => /bg-brand/.test(r.url));
    check('backdropAfterIntro', !/\bintro-on\b/.test(await ev(p, () => document.body.className)) && jpg.every(r => r.t >= i.goneAt - 5), { jpg, goneAt: i.goneAt });
    check('homeUnder', await ev(p, () => ITV.app.top().name === 'home' && !/hidden/.test(document.getElementById('rail').className)));
    // Wait for the catalog, then a Home screenshot and the rail with the logo.
    const t0 = Date.now(); while (Date.now() - t0 < 15000 && !(await ev(p, () => ITV.app.catalog.count() > 0 && !ITV.app.loading))) await p.waitForTimeout(200);
    await p.waitForTimeout(800);
    await shot(p, '02-home');
    const railLogo = await ev(p, () => { const m = document.querySelector('#rail .rail-mark'), w = document.querySelector('#rail .rail-word'); return { m: !!m && m.complete && m.naturalWidth > 0, w: !!w && w.complete && w.naturalWidth > 0, wOp: w && getComputedStyle(w).opacity, src: m && m.getAttribute('src'), oldText: document.getElementById('rail').textContent.indexOf('I.tv') >= 0 }; });
    check('railMark', railLogo.m && railLogo.src === 'assets/logo-mark.svg' && !railLogo.oldText, railLogo);
    check('railWordHiddenClosed', railLogo.w && railLogo.wOp === '0', railLogo);
    await press(p, RAIL);
    await p.waitForTimeout(400);
    check('railWordShownOpen', await ev(p, () => getComputedStyle(document.querySelector('#rail .rail-word')).opacity === '1'));
    // The mark sits over the icon column (left in English, right in Arabic).
    const pos = await ev(p, () => { const m = document.querySelector('#rail .rail-mark').getBoundingClientRect(), ic = document.querySelector('#rail .rail-icon').getBoundingClientRect(); return { m: m.left + m.width / 2, ic: ic.left + ic.width / 2 }; });
    check('markOverIcons', Math.abs(pos.m - pos.ic) <= 6, pos);
    await shot(p, '03-rail');
    await press(p, lang === 'ar' ? 'LEFT' : 'RIGHT');
    // Home spotlight without artwork: the brand backdrop, not a flat panel.
    const hero = await ev(p, () => { const bg = ITV.app.screens.home.el.querySelector('.hero-bg-on'); return { cls: bg.className, img: getComputedStyle(bg).backgroundImage }; });
    check('heroBrandBackdrop', /brand-bg/.test(hero.cls) && (lang === 'ar' ? /bg-brand-rtl\.jpg/ : /bg-brand\.jpg/).test(hero.img), hero);
    // Arabic: the mirrored backdrop from the left edge (its glow and glyph on the free left side).
    if (lang === 'ar') {
      const pos = await ev(p, () => { const bg = ITV.app.screens.home.el.querySelector('.hero-bg-on'), r = bg.getBoundingClientRect(); return { pos: getComputedStyle(bg).backgroundPosition, left: r.left }; });
      check('rtlBackdropMirrored', pos.left === 0 && /^0(%|px) 0(%|px)$/.test(pos.pos), pos);
    }
    results.contrastHero = await contrast(p, ['.scr-home .hero-title', '.scr-home .hero-meta', '.scr-home .hero-kind']);
    check('heroContrast', results.contrastHero.min >= 4.5, results.contrastHero);
    // Once per session: a reload (as a profile switch or a language change does) skips it.
    await p.reload();
    await p.waitForTimeout(100);
    const again = await ev(p, () => ({ el: !!document.getElementById('intro'), mode: ITV.app.intro && ITV.app.intro.info.mode }));
    check('oncePerSession', !again.el && again.mode === 'none', again);
    await p.close();
  }

  /* 2. Any key skips it, and that key does nothing else. */
  {
    const p = await page();
    await launch(p, SRC, {});
    await p.waitForTimeout(300);
    await p.keyboard.press(KEYS[RAIL]);
    await p.waitForTimeout(60);
    const i = await info(p);
    check('keySkips', i.skipped === true && i.fadeAt - i.startAt < 900, i);
    check('keyUsedUp', await ev(p, () => ITV.app.zone !== 'rail'));
    check('skipGoneFast', await waitGone(p, 600));
    await press(p, RAIL);
    check('nextKeyWorks', await ev(p, () => ITV.app.zone === 'rail'));
    await p.close();
  }

  /* 3. Hard cap: storage that never answers (a very slow TV) cannot hold the intro up. */
  {
    const p = await page(() => { try { indexedDB.open = function () { return {}; }; } catch (e) { /* ignore */ } });
    await launch(p, SRC, {});
    check('capGone', await waitGone(p, 3500));
    const i = await info(p);
    check('capNotReady', i.readyAt == null, i);
    check('capAt', Math.abs(i.fadeAt - i.startAt - C.CAP) <= 120, i.fadeAt - i.startAt);
    check('capTotal', i.goneAt - i.startAt <= 2500 + 200, i.goneAt - i.startAt);
    await p.close();
  }

  /* 4. Reduce motion: no animation, the still logo fades as soon as Home is ready. */
  {
    const p = await page();
    await launch(p, SRC, { reduceMotion: true });
    await p.waitForTimeout(30);
    const st = await ev(p, () => { const e = document.getElementById('intro'); return e ? { cls: e.className, anim: getComputedStyle(e.querySelector('.intro-logo')).animationName, op: getComputedStyle(e.querySelector('.intro-logo')).opacity } : 'gone'; });
    check('rmStillOrGone', st === 'gone' || (/still/.test(st.cls) && st.anim === 'none' && st.op === '1'), st);
    check('rmGone', await waitGone(p, 2700));
    const i = await info(p);
    check('rmQuick', i.mode === 'quick', i);
    check('rmNoMinimum', i.readyAt != null ? i.fadeAt - i.readyAt <= 60 : i.fadeAt - i.startAt <= C.CAP + 60, i);
    await p.close();
  }

  /* 5. Startup "Play last channel" still plays, under the intro. */
  {
    const p = await page();
    const PLAY = [{ id: 'sP', type: 'm3u', name: 'Play', url: BASE + '/fx/play.m3u' }];
    await launch(p, PLAY, {});
    const t0 = Date.now(); while (Date.now() - t0 < 15000 && !(await ev(p, () => ITV.app.catalog.count() > 0 && !ITV.app.loading))) await p.waitForTimeout(200);
    await ev(p, () => { const a = ITV.app, ch = a.catalog.kinds.live[0]; a.lib.addHistory(ch); a.lib.setPref('startup', 'last'); a.lib.flush(); sessionStorage.removeItem('itv.intro'); });
    await p.reload();
    await waitGone(p, 3500);
    await p.waitForTimeout(800);
    const s = await ev(p, () => ({ top: ITV.app.top().name, mode: ITV.app.intro.info.mode, item: ITV.app.engine.item && ITV.app.engine.item.title }));
    check('playLastStillPlays', s.top === 'player' && s.mode === 'full' && s.item === 'Test Live', s);
    await p.close();
  }

  /* 6. "Who's watching?" opens under the intro and is ready at once. */
  {
    const p = await page();
    await launch(p, SRC, {});
    await waitGone(p, 3500);
    const made = await ev(p, () => { try { const PR = ITV.library.profiles; PR.put(ITV.app.store, { name: 'Two' }); return PR.list(ITV.app.store).length; } catch (e) { return 'err ' + e.message; } });
    if (typeof made === 'number' && made > 1) {
      await ev(p, () => { sessionStorage.clear(); });
      await p.reload();
      await waitGone(p, 3500);
      const s = await ev(p, () => ({ top: ITV.app.top().name, i: ITV.app.intro.info }));
      check('pickerUnder', s.top === 'profiles' && s.i.mode === 'full' && s.i.readyAt - s.i.startAt < 500, s);
    } else check('pickerUnder', false, made);
    await p.close();
  }

  /* 7. Welcome screen (first run): logo, branded backdrop, contrast, and High contrast without decoration. */
  {
    const p = await page();
    await launch(p, null, {});
    await waitGone(p, 3500);
    await p.waitForTimeout(300);
    const w = await ev(p, () => { const l = document.querySelector('.scr-welcome .welcome-logo'), s = document.querySelector('.scr-welcome'); return { logo: !!l && l.complete && l.naturalWidth > 0 && l.getAttribute('src') === 'assets/logo.svg', alt: l && l.alt, bg: getComputedStyle(s).backgroundImage, title: document.querySelector('.welcome-title').textContent }; });
    check('welcomeLogo', w.logo && w.alt === 'Zezo T.V', w);
    check('welcomeBackdrop', (lang === 'ar' ? /bg-brand-rtl\.jpg/ : /bg-brand\.jpg/).test(w.bg), w.bg);
    check('welcomeTitle', w.title.indexOf('Zezo T.V') >= 0, w.title);
    await shot(p, '04-welcome');
    results.contrastWelcome = await contrast(p, ['.welcome-title', '.welcome-intro']);
    check('welcomeContrast', results.contrastWelcome.min >= 4.5, results.contrastWelcome);
    await p.close();
  }

  /* 8. Settings > About and the Health Center: the mark, the name, the header light; contrast. */
  {
    const p = await page();
    await launch(p, SRC, {});
    await waitGone(p, 3500);
    await ev(p, () => ITV.app.go('settings', { section: 'about' }));
    await p.waitForTimeout(500);
    const a = await ev(p, () => { const r = document.querySelector('.scr-settings .set-row.brand'), m = r && r.querySelector('.set-brand'); return { has: !!m && m.complete && m.naturalWidth > 0, value: r && r.querySelector('.set-value').textContent, before: getComputedStyle(document.querySelector('.scr-settings'), ':before').backgroundImage }; });
    check('aboutMark', a.has && /^Zezo T\.V \d/.test(a.value), a);
    check('settingsHeaderLight', /gradient/.test(a.before), a.before);
    results.contrastSettings = await contrast(p, ['.scr-settings > .browse-title', '.scr-settings .set-sec']);
    check('settingsContrast', results.contrastSettings.min >= 4.5, results.contrastSettings);
    await shot(p, '05-about');
    await ev(p, () => ITV.app.go('health'));
    await p.waitForTimeout(1200);
    const h = await ev(p, () => { const el = document.querySelector('.scr-health'); return { on: !!el, before: el && getComputedStyle(el, ':before').backgroundImage }; });
    check('healthHeaderLight', h.on && /gradient/.test(h.before), h);
    await shot(p, '06-health');
    // Empty My List: the brand glyph above the message.
    await ev(p, () => ITV.app.go('mylist'));
    await p.waitForTimeout(600);
    const e = await ev(p, () => { const el = document.querySelector('.scr-mylist .empty-state:not(.hidden), .empty-state:not(.hidden)'); return el ? getComputedStyle(el, ':before').backgroundImage : ''; });
    check('emptyGlyph', /watermark\.svg/.test(e), e);
    await shot(p, '07-empty');
    // High contrast: no decorative backgrounds.
    await ev(p, () => { ITV.app.lib.setPref('theme', 'contrast'); ITV.app.applyTheme(); ITV.app.go('settings', { section: 'about' }); });
    await p.waitForTimeout(300);
    const hc = await ev(p, () => ({ before: getComputedStyle(document.querySelector('.scr-settings'), ':before').display, hero: getComputedStyle(ITV.app.screens.home.el.querySelector('.hero-bg-on')).backgroundImage }));
    check('contrastNoDecor', hc.before === 'none' && (hc.hero === 'none' || !/bg-brand/.test(hc.hero)), hc);
    await p.close();
  }
  {
    const p = await page();
    await launch(p, null, { theme: 'contrast' });
    await waitGone(p, 3500);
    const bg = await ev(p, () => getComputedStyle(document.querySelector('.scr-welcome')).backgroundImage);
    check('contrastWelcomePlain', !/bg-brand/.test(bg), bg);
    await p.close();
  }

  /* 9. Slow boot (intro-resurrects-after-safety-fade): the scripts arrive after the css safety fade has hidden
     the stage. It must stay gone: no intro, no swallowed key. app.js is held back by the test server route. */
  {
    const p = await page();
    await launch(p, SRC, {});
    await ev(p, () => sessionStorage.clear());
    await p.route('**/js/app.js', async r => { await new Promise(res => setTimeout(res, 6800)); await r.continue(); });
    await p.reload({ waitUntil: 'commit' });
    const seen = [];
    const t0 = Date.now();
    while (Date.now() - t0 < 9500) {
      const s = await ev(p, () => { const e = document.getElementById('intro'); const cs = e && getComputedStyle(e); return { el: !!e, vis: cs ? cs.visibility : 'gone', op: cs ? +cs.opacity : 0, booted: !!(window.ITV && ITV.app && ITV.app.intro !== undefined) }; }).catch(() => null);
      if (s) seen.push(Object.assign({ t: Date.now() - t0 }, s));
      await p.waitForTimeout(100);
    }
    await p.unroute('**/js/app.js');
    const afterFade = seen.filter(s => s.t > 6700);
    const back = afterFade.filter(s => s.el && s.vis === 'visible' && s.op > 0.05);
    check('slowBootFadedFirst', seen.some(s => s.t > 6500 && s.el && s.vis === 'hidden'), seen.slice(-40).map(s => s.t + ':' + s.vis));
    check('slowBootNoResurrect', back.length === 0, back.slice(0, 5));
    const i = await info(p);
    check('slowBootNone', i && i.mode === 'none' && i.late === true && !(await ev(p, () => !!document.getElementById('intro'))), i);
    await press(p, RAIL);
    check('slowBootKeyWorks', await ev(p, () => ITV.app.zone === 'rail'));
    await p.close();
  }

  /* 10. webOS splash hand-off (splash-intro-handoff-jump): the stage as the page shows it before any script runs
     matches assets/splash.png pixel for pixel (within palette rounding), so the logo does not jump or blink. */
  {
    const p = await page();
    await p.route('**/*.js', r => r.abort());
    await p.goto(BASE + '/');
    await p.waitForTimeout(400);
    const buf = await p.screenshot();
    const d = await p.evaluate(async (b64) => {
      const load = (src) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
      const a = await load('data:image/png;base64,' + b64), s = await load('/assets/splash.png?' + Date.now());
      const px = (im) => { const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, 1920, 1080).data; };
      const A = px(a), S = px(s); let sum = 0, big = 0, n = 0;
      for (let i = 0; i < A.length; i += 4) { const m = Math.max(Math.abs(A[i] - S[i]), Math.abs(A[i + 1] - S[i + 1]), Math.abs(A[i + 2] - S[i + 2])); sum += m; if (m > 40) big++; n++; }
      return { mean: sum / n, bigShare: big / n, w: s.naturalWidth, h: s.naturalHeight };
    }, buf.toString('base64'));
    check('splashMatchesStage', d.w === 1920 && d.h === 1080 && d.mean < 2 && d.bigShare < 0.002, d);
    await p.close();
  }

  // Icons enlarged (browser preview of the PNG files, nearest-neighbour so pixels stay visible).
  if (SP) {
    const p = await page();
    await p.setContent('<body style="margin:0;background:#000;width:1920px;height:1080px;font:28px sans-serif;color:#c6ccd8">' +
      '<div style="position:absolute;left:80px;top:80px"><img src="' + BASE + '/assets/icon.png" style="width:320px;height:320px;image-rendering:pixelated"><div>icon.png 80x80 (4x)</div></div>' +
      '<div style="position:absolute;left:480px;top:80px"><img src="' + BASE + '/assets/largeIcon.png" style="width:390px;height:390px;image-rendering:pixelated"><div>largeIcon.png 130x130 (3x)</div></div>' +
      '<div style="position:absolute;left:960px;top:80px"><img src="' + BASE + '/assets/tizen-icon.png" style="width:768px;height:635px;image-rendering:pixelated"><div>tizen-icon.png 512x423 (1.5x)</div></div>' +
      '<div style="position:absolute;left:80px;top:560px;background:#3a3f4b;padding:30px"><img src="' + BASE + '/assets/icon.png"> <img src="' + BASE + '/assets/largeIcon.png"><div>actual size on a grey tile</div></div></body>');
    await p.waitForTimeout(400);
    await shot(p, '08-icons');
    await p.close();
  }

  await b.close();
  check('noPageErrors', errors.length === 0, errors);
  const failed = Object.keys(results).filter(k => results[k] === false);
  console.log(JSON.stringify({ lang, r1: r1 && { fadeMs: r1.fadeAt - r1.startAt, readyMs: r1.readyAt - r1.startAt, goneMs: r1.goneAt - r1.startAt }, contrastWelcome: results.contrastWelcome, contrastHero: results.contrastHero, contrastSettings: results.contrastSettings, failed }, null, 1));
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
var r1 = null;

// WCAG contrast of each element's text colour against the brightest pixel actually painted behind it (text made
// transparent for the measurement). Returns {min, each}.
async function contrast(p, selectors) {
  const rects = await p.evaluate((sels) => sels.map(s => {
    const e = document.querySelector(s); if (!e) return null;
    const r = e.getBoundingClientRect(), c = getComputedStyle(e).color;
    return { s, x: Math.max(0, Math.floor(r.left)), y: Math.max(0, Math.floor(r.top)), w: Math.ceil(r.width), h: Math.ceil(r.height), c };
  }).filter(Boolean), selectors);
  const tag = await p.addStyleTag({ content: '* { color: transparent !important; text-shadow: none !important; }' });
  await p.waitForTimeout(100);
  const each = [];
  for (const r of rects) {
    const buf = await p.screenshot({ clip: { x: r.x, y: r.y, width: Math.min(r.w, 1920 - r.x), height: Math.min(r.h, 1080 - r.y) } });
    const maxL = await p.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
      const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
      const g = cv.getContext('2d'); g.drawImage(im, 0, 0);
      const d = g.getImageData(0, 0, im.width, im.height).data; let m = 0;
      const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      for (let i = 0; i < d.length; i += 4) { const L = 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]); if (L > m) m = L; }
      return m;
    }, buf.toString('base64'));
    const rgb = (r.c.match(/\d+(\.\d+)?/g) || [0, 0, 0]).slice(0, 3).map(Number);
    const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const Lt = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
    const ratio = (Math.max(Lt, maxL) + 0.05) / (Math.min(Lt, maxL) + 0.05);
    each.push({ s: r.s, ratio: Math.round(ratio * 100) / 100 });
  }
  await tag.evaluate(t => t.remove());
  await p.waitForTimeout(50);
  return { min: Math.min.apply(null, each.map(e => e.ratio)), each };
}
