// Round 6: browser-preview screenshots of every main screen (desktop Chromium, 1920x1080, scale 1), for review.
// They are NOT real-TV evidence. Usage: node test/e2e/r6-fixtures.js <fixtures>; (re)start the server;
// node test/e2e/r6-shots.js [en|ar] [outDir=/mnt/project-files/itv/screens]
const { chromium } = require('playwright');
const fs = require('fs');
const setup = require('./r6-setup.js');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape', BLUE: 'b' };
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const out = process.argv[3] || '/mnt/project-files/itv/screens';
fs.mkdirSync(out, { recursive: true });

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })).newPage();
  const errors = [], taken = [];
  p.on('pageerror', e => errors.push(e.message));
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(140); } };
  const ev = (f, a) => p.evaluate(f, a);
  const END = lang === 'ar' ? 'LEFT' : 'RIGHT';
  // want: the screen that must be on top (a shot of the wrong screen is an error, not evidence).
  const shot = async (n, want) => {
    await p.waitForTimeout(700);
    if (await ev(() => ITV.ui.modalOpen())) throw new Error('a dialog is open before ' + n);
    if (want) { const top = await ev(() => ITV.app.top() && ITV.app.top().name); if (top !== want) throw new Error(n + ': expected screen ' + want + ', got ' + top); }
    const f = out + '/' + lang + '-' + n + '.png'; await p.screenshot({ path: f }); taken.push(f); };
  const go = async (name, params) => { await ev(a => ITV.app.go(a[0], a[1]), [name, params || null]); await p.waitForTimeout(600); };
  const zone = () => ev(() => ITV.app.screens.home.zone());

  await setup.open(p, lang);
  await p.waitForTimeout(2500); // the start-up toast goes away
  await go('home'); // a new visit: focus on the first row
  await shot('01-home');
  for (let i = 0; i < 8 && (await zone()) !== 'hero'; i++) await press('UP');
  await shot('02-home-featured');
  await go('movies'); await press(END); await press(END);
  await shot('03-movies');
  await press('OK'); await p.waitForTimeout(600);
  await shot('04-movie-detail');
  await ev(() => ITV.app.openItem(ITV.app.catalog.kinds.series[0])); await p.waitForTimeout(600);
  await press('DOWN', 2);
  await shot('05-series-detail');
  await go('live'); await press(END); await press('DOWN');
  await shot('06-live');
  await press('BLUE'); await p.waitForTimeout(700);
  await shot('07-guide');
  await press('BACK');
  await go('collection', { topic: 'sports' }); await press('DOWN');
  await shot('08-sports');
  await go('search'); await p.keyboard.type('midnight'); await p.waitForTimeout(900);
  await shot('09-search');
  // Red deletes a letter on the Search screen (a keyboard's Backspace means Back).
  await ev(() => { for (let i = 0; i < 12; i++) ITV.app.dispatch('RED'); });
  await p.keyboard.type('zzqx'); await p.waitForTimeout(900);
  await shot('10-search-empty');
  await go('mylist');
  await shot('11-mylist');
  await go('settings', { section: 'display' }); await press(END);
  await shot('12-settings-display');
  await go('health');
  await shot('13-health');
  // From the start: the fixture history resumes this film near the end of the short clip, which would end
  // at once and return to the previous screen before the shot.
  await ev(() => ITV.app.play(ITV.app.catalog.kinds.movie[0], { restart: true })); await p.waitForTimeout(1800);
  await press('UP'); await p.waitForTimeout(300);
  await shot('14-player-vod', 'player');
  await press('BACK'); await press('BACK'); await p.waitForTimeout(400);
  await ev(() => ITV.app.play(ITV.app.catalog.kinds.live[1])); await p.waitForTimeout(1800);
  await shot('15-player-live', 'player');
  await press('BACK'); await p.waitForTimeout(400);
  await ev(() => { ITV.app.lib.setPref('theme', 'midnight'); ITV.app.applyTheme(); });
  await go('home'); for (let i = 0; i < 8 && (await zone()) !== 'hero'; i++) await press('UP');
  await shot('16-theme-midnight');
  await ev(() => { ITV.app.lib.setPref('theme', 'contrast'); ITV.app.applyTheme(); });
  await go('live'); await press(END);
  await shot('17-theme-contrast');
  await ev(() => { ITV.app.lib.setPref('theme', 'oled'); ITV.app.applyTheme(); });
  console.log(JSON.stringify({ lang, shots: taken.length, errors }));
  await b.close();
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
