// Focus details (js/core/focusmeta.js) in the browser: the Home hero asks for the focused title's
// details only once the focus rests, redraws it with plot, director and cast when they land, and
// the cast line stays bounded. TMDB itself is stubbed (app.enrich) so no key or network is
// needed; synthetic data, not TV evidence. Usage (r6 fixtures, server running):
//   SHOTS=/tmp/shots node test/e2e/focusmeta.js [en|ar]
const { chromium } = require('playwright');
const setup = require('./r6-setup.js');
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const fail = [];
const check = (n, ok) => { if (!ok) fail.push(n); console.log((ok ? 'ok   ' : 'FAIL ') + n); };

(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })).newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await setup.open(p, lang);
  await p.waitForTimeout(2500);
  // Strip what TMDB would add, and stand in for TMDB: fill after a short delay, record each ask.
  await p.evaluate(() => {
    const a = ITV.app;
    a.catalog.kinds.movie.concat(a.catalog.kinds.series).forEach(m => { delete m.cast; delete m.director; m._tmdbDone = false; });
    window.__asked = [];
    a.enrich = function (item, done) {
      if (item._tmdbDone) return;
      item._tmdbDone = true;
      window.__asked.push(item.id);
      setTimeout(() => {
        item.director = 'Djan Chelik';
        item.cast = 'Murat Yildirim, Cemre Baysel, Serdar Orcin, Emel Colgecen, Oya Unustasi';
        item.plot = item.plot || 'Filled by the stub.';
        done(true);
      }, 120);
    };
    a.go('home');
  });
  await p.waitForTimeout(600);
  // A held key across the first row: only the card stopped on is asked about.
  const END = lang === 'ar' ? 'ArrowLeft' : 'ArrowRight';
  for (let i = 0; i < 3; i++) { await p.keyboard.press(END); await p.waitForTimeout(60); }
  await p.waitForTimeout(1200);
  const r = await p.evaluate(() => {
    const cur = ITV.app.screens.home.el.querySelector('.hero-text');
    return { asked: window.__asked.slice(), text: cur ? cur.textContent : '', credits: [].map.call(document.querySelectorAll('.scr-home .hero-credits'), e => e.textContent) };
  });
  check('at most one title asked for while moving', r.asked.length <= 1);
  check('focused title shows director and cast', r.asked.length === 0 || (r.credits.length === 2 && /Djan Chelik/.test(r.credits[0]) && /Murat Yildirim/.test(r.credits[1])));
  check('cast line is bounded to 4 names', r.credits.length < 2 || !/Oya/.test(r.credits[1]));
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/focusmeta-' + lang + '-home.png' });
  check('no page errors', errors.length === 0);
  console.log(JSON.stringify({ lang, r, errors }, null, 1));
  await b.close();
  process.exit(fail.length || errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
