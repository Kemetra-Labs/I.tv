// Lane F2 (adaptive atmosphere): Home screenshots at 1920x1080, scale 1, and browser measurements
// (key -> painted frame latency, rAF frame gaps on a held arrow, DOM nodes, JS heap, image requests,
// canvas read cost). Desktop Chromium preview only: NOT TV evidence. Uses the round 6 fixtures plus
// /tmp/fx/r6art/bright.png (a near-white 1280x720 picture). Every third film gets the bright picture,
// every third the same picture from 127.0.0.1 (cross-origin to the page on localhost: unreadable, so
// the deterministic fallback tint), the rest keep their same-origin gradient (readable).
// Run against either checkout (serve that checkout's test/e2e/serve.js):
//   node test/e2e/f2-atmosphere.js <en|ar> <outName> <label>
// Output goes to test/e2e/out/<outName>/ (never committed); names are restricted to
// letters, digits, '-' and '_' so an argument can never point outside that folder.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const setup = require('./r6-setup.js');
const safe = (v, d) => (/^[\w-]{1,40}$/.test(v || '') ? v : d);
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const out = path.join(__dirname, 'out', safe(process.argv[3], 'f2'));
const label = safe(process.argv[4], 'after');
fs.mkdirSync(out, { recursive: true, mode: 0o700 });

(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })).newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const ev = (f, a) => p.evaluate(f, a);
  const END = lang === 'ar' ? 'ArrowLeft' : 'ArrowRight';
  const shot = async (n) => { await p.waitForTimeout(900); await p.screenshot({ path: path.join(out, label + '-' + lang + '-' + n + '.png') }); };
  const state = () => ev(() => {
    const h = document.querySelector('.scr-home .hero');
    const f = document.querySelector('.scr-home .card.focused .card-title');
    const bg = document.querySelector('.scr-home .hero-bg.hero-bg-on');
    return { title: f && f.textContent, tint: h.style.backgroundColor || '', bright: /atm-bright/.test(h.className),
      art: bg && bg.style.backgroundImage.replace(/^url\("?|"?\)$/g, '').replace(/^.*\/\/localhost:8099\/fx\//, ''),
      bgOpacity: bg && getComputedStyle(bg).opacity };
  });

  await setup.open(p, lang);
  await ev(() => {
    ITV.app.catalog.kinds.movie.forEach((m, i) => {
      const n = +(/r6m=(\d+)/.exec(m.url) || [0, i])[1];
      if (n % 3 === 0) m.backdrop = location.origin + '/fx/r6art/bright.png';
      else if (n % 3 === 1) m.backdrop = m.backdrop.replace('localhost', '127.0.0.1');
    });
    // Canvas read cost (only the F2 build draws anything).
    window.__cv = { n: 0, ms: 0, tainted: 0 };
    const P = CanvasRenderingContext2D.prototype, dI = P.drawImage, gI = P.getImageData;
    P.drawImage = function () { const t = performance.now(); try { return dI.apply(this, arguments); } finally { window.__cv.ms += performance.now() - t; } };
    P.getImageData = function () { const t = performance.now(); window.__cv.n++;
      try { return gI.apply(this, arguments); } catch (e) { window.__cv.tainted++; throw e; } finally { window.__cv.ms += performance.now() - t; } };
  });
  await p.waitForTimeout(2500);
  await ev(() => ITV.app.go('home')); await p.waitForTimeout(800);
  // Down to the first row of at least five films, then along it until each kind of picture was shown.
  const rowLen = () => ev(() => { const c = document.querySelector('.scr-home .card.focused'); return c ? c.parentNode.children.length : 0; });
  const isFilm = () => ev(() => { const b = document.querySelector('.scr-home .hero-bg.hero-bg-on'); return !!b && /r6art\/(backdrop-m|bright)/.test(b.style.backgroundImage); });
  for (let i = 0; i < 8; i++) { await p.waitForTimeout(900); if ((await rowLen()) >= 5 && (await isFilm())) break; await p.keyboard.press('ArrowDown'); }
  const seen = {}, states = [];
  for (let i = 0; i < 12 && Object.keys(seen).length < 3; i++) {
    await p.waitForTimeout(1300);
    const s = await state();
    states.push(s);
    const kind = /bright\.png/.test(s.art || '') ? 'bright' : /127\.0\.0\.1/.test(s.art || '') ? 'xorigin' : /backdrop-m/.test(s.art || '') ? 'gradient' : '';
    if (kind && !seen[kind]) { seen[kind] = 1; await shot('home-' + kind); }
    await p.keyboard.press(END);
  }
  // Spotlight.
  for (let i = 0; i < 8 && (await ev(() => ITV.app.screens.home.zone())) !== 'hero'; i++) { await p.keyboard.press('ArrowUp'); await p.waitForTimeout(150); }
  await shot('home-spotlight'); states.push(Object.assign({ spot: true }, await state()));
  for (let i = 0; i < 8; i++) { await p.keyboard.press('ArrowDown'); await p.waitForTimeout(700); if ((await rowLen()) >= 5 && (await isFilm())) break; }

  // Measurements: 40 arrow presses at 120 ms (browsing), then 40 at 40 ms (held arrow).
  const measure = async (gap, n) => {
    await ev(() => {
      window.__m = { keys: [], gaps: [], last: 0, on: true };
      window.__kd = (e) => { if (!/^Arrow/.test(e.key)) return; const t0 = performance.now(); requestAnimationFrame(() => window.__m.keys.push(performance.now() - t0)); };
      window.addEventListener('keydown', window.__kd, true);
      const loop = (t) => { if (!window.__m.on) return; if (window.__m.last) window.__m.gaps.push(t - window.__m.last); window.__m.last = t; requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
      performance.clearResourceTimings();
    });
    for (let i = 0; i < n; i++) { await p.keyboard.press(i < n / 2 ? END : (END === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight')); await p.waitForTimeout(gap); }
    await p.waitForTimeout(1200);
    return ev(() => {
      window.__m.on = false; window.removeEventListener('keydown', window.__kd, true);
      const q = (a, f) => { const s = a.slice().sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(1) : 0; };
      const imgs = performance.getEntriesByType('resource').filter(r => /\.(png|jpg)/.test(r.name));
      return { keyMedian: q(window.__m.keys, 0.5), keyP95: q(window.__m.keys, 0.95), frames: window.__m.gaps.length,
        frameP95: q(window.__m.gaps, 0.95), frameMax: q(window.__m.gaps, 1), longFrames: window.__m.gaps.filter(g => g > 34).length,
        imageRequests: imgs.length, nodes: document.getElementsByTagName('*').length,
        heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null };
    });
  };
  const browse = await measure(120, 40);
  const held = await measure(40, 40);
  const canvas = await ev(() => ({ reads: window.__cv.n, tainted: window.__cv.tainted, totalMs: +window.__cv.ms.toFixed(2) }));

  // Large text, then High contrast (and Reduce motion) on a bright title.
  await ev(() => { ITV.app.lib.setPref('textSize', 'large'); ITV.app.applyTextSize(); ITV.app.go('home'); });
  await p.waitForTimeout(600);
  for (let i = 0; i < 8; i++) { await p.waitForTimeout(700); if ((await rowLen()) >= 5 && (await isFilm())) break; await p.keyboard.press('ArrowDown'); }
  for (let i = 0; i < 12; i++) { const s = await state(); if (/bright\.png/.test(s.art || '')) break; await p.keyboard.press(END); await p.waitForTimeout(1300); }
  await shot('home-large-text'); states.push(Object.assign({ large: true }, await state()));
  await ev(() => { ITV.app.lib.setPref('theme', 'contrast'); ITV.app.applyTheme(); ITV.app.go('home'); });
  await shot('home-high-contrast'); states.push(Object.assign({ contrast: true }, await state()));
  await ev(() => { ITV.app.lib.setPref('theme', 'oled'); ITV.app.applyTheme(); ITV.app.lib.setPref('textSize', 'normal'); ITV.app.applyTextSize();
    ITV.app.lib.setPref('reduceMotion', true); if (ITV.app.applyMotion) ITV.app.applyMotion(); ITV.app.go('home'); });
  await p.waitForTimeout(600);
  states.push(Object.assign({ reduceMotion: await ev(() => /reduce-motion/.test(document.body.className)) }, await state()));
  // Compatibility tier forced: nothing applied.
  await ev(() => { ITV.app.lib.setPref('reduceMotion', false); if (ITV.app.applyMotion) ITV.app.applyMotion(); ITV.app.lib.setPref('visualMode', 'compat'); ITV.app.go('home'); });
  await p.keyboard.press(END); await p.waitForTimeout(1500); await p.keyboard.press(END); await p.waitForTimeout(1500);
  states.push(Object.assign({ compat: await ev(() => ITV.app.visualCap().tier) }, await state()));

  console.log(JSON.stringify({ label, lang, browse, held, canvas, states, errors }, null, 1));
  await b.close();
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
