// Drives the app with remote-like keys and screenshots each screen. node drive.js [lang]
const { chromium } = require('playwright');
const SP = process.env.SHOTS || '.', lang = process.argv[2] || 'en';
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape' };
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|MEDIA_ERR|media/i.test(m.text())) errors.push('console: ' + m.text()); });
  await p.goto('http://localhost:8099/');
  await p.evaluate((lang) => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 'sT', type: 'm3u', name: 'Test', url: 'http://localhost:8099/fx/playlist.m3u', epgUrl: 'http://localhost:8099/fx/guide.xml' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: lang, preview: false, tipsSeen: true }));
  }, lang);
  await p.reload();
  await p.waitForTimeout(2500);
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(120); } };
  const shot = async (name) => { await p.waitForTimeout(500); await p.screenshot({ path: `${SP}/${lang}-${name}.png` }); };
  await shot('01-home');
  await press('DOWN', 2); await press('RIGHT', 2); await shot('02-home-rows');
  await press('OK'); await p.waitForTimeout(500); await shot('03-detail');
  await press('BACK');
  // rail -> live
  await press(lang === 'ar' ? 'RIGHT' : 'LEFT', 4); await shot('04-rail');
  await press('DOWN'); await press('OK'); await p.waitForTimeout(600); await shot('05-live');
  await press('DOWN', 3); await shot('06-live-moved');
  await press('b'); await p.waitForTimeout(500); await shot('07-guide');
  await press('BACK');
  await press(lang === 'ar' ? 'RIGHT' : 'LEFT', 3);
  await press('DOWN'); await press('OK'); await p.waitForTimeout(500); await shot('08-movies');
  await press(lang === 'ar' ? 'LEFT' : 'RIGHT'); await press('RIGHT'); await shot('09-movies-grid');
  await press(lang === 'ar' ? 'RIGHT' : 'LEFT', 6);
  await press('DOWN'); await press('OK'); await p.waitForTimeout(400);
  await press(lang === 'ar' ? 'LEFT' : 'RIGHT'); await press('OK'); await p.waitForTimeout(600); await shot('10-series-detail');
  await press('DOWN'); await shot('11-series-eps');
  await press('BACK');
  await press(lang === 'ar' ? 'RIGHT' : 'LEFT', 6);
  for (let i = 0; i < 8; i++) await press('UP');
  const items = await p.$$eval('.rail-item', els => els.map(e => e.textContent));
  const idx = (n) => items.findIndex(t => t.indexOf(n) >= 0);
  await press('DOWN', idx(lang === 'ar' ? 'بحث' : 'Search')); await press('OK'); await p.waitForTimeout(300);
  await press('DOWN'); await press('OK'); await press('RIGHT', 2); await press('OK'); await p.waitForTimeout(700); await shot('12-search');
  await press(lang === 'ar' ? 'RIGHT' : 'LEFT', 9);
  await press('DOWN', 3); await press('OK'); await p.waitForTimeout(300); await shot('13-settings');
  await press(lang === 'ar' ? 'LEFT' : 'RIGHT'); await shot('14-settings-sources');
  // play a movie
  await p.evaluate(() => { var a = ITV.app; a.play(a.catalog.kinds.movie[0]); });
  await p.waitForTimeout(1500); await shot('15-player');
  console.log(JSON.stringify({ errors, rail: items, perf: await p.evaluate(() => ITV.app.perf), state: await p.evaluate(() => ITV.app.engine.state) }, null, 1));
  await b.close();
})().catch(function (e) { console.error(e); process.exit(1); });
