// End-to-end playback flows in desktop Chromium with WebM test media (not TV evidence).
const { chromium } = require('playwright');
const assert = require('assert');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape' };
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto('http://localhost:8099/');
  await p.evaluate(() => { localStorage.clear(); localStorage.setItem('itv.sources', JSON.stringify([{ id: 'sP', type: 'm3u', name: 'Play', url: 'http://localhost:8099/fx/play.m3u' }])); localStorage.setItem('itv.p.default.prefs', JSON.stringify({ tipsSeen: true })); });
  await p.reload(); await p.waitForTimeout(1500);
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(150); } };
  const ev = (f) => p.evaluate(f);
  const results = {};

  // 1. Movie plays, seeks with remote, progress saved on exit, resume offered and honoured.
  await ev(() => { var a = ITV.app; a.openItem(a.catalog.kinds.movie.filter(m => /Long/.test(m.title))[0]); });
  await p.waitForTimeout(400);
  await press('OK'); // Play
  await p.waitForTimeout(2500);
  results.movieState = await ev(() => ITV.app.engine.state);
  await press('RIGHT', 6); await p.waitForTimeout(1500);
  results.posAfterSeek = await ev(() => Math.round(ITV.app.engine.position()));
  await press('BACK'); await p.waitForTimeout(300);
  if ((await ev(() => ITV.app.top().name)) === 'player') await press('BACK');
  results.savedPos = await ev(() => { var a = ITV.app, m = a.catalog.kinds.movie.filter(m => /Long/.test(m.title))[0]; return a.lib.resumePosition(m.id); });
  results.persisted = await ev(() => Object.keys(JSON.parse(localStorage.getItem('itv.p.default.progress') || '{}')).length);
  results.detailButtons = await ev(() => Array.from(document.querySelectorAll('.detail-buttons .btn')).map(b => b.textContent));
  await p.screenshot({ path: (process.env.SHOTS || '.') + '/play-01-detail-resume.png' });
  await press('OK'); await p.waitForTimeout(2500);
  results.resumedAt = await ev(() => Math.round(ITV.app.engine.position()));
  await press('BACK'); await p.waitForTimeout(200);
  if ((await ev(() => ITV.app.top().name)) === 'player') await press('BACK');

  // 2. Reload the app (simulates TV restart): continue watching survives.
  await p.reload(); await p.waitForTimeout(1500);
  results.cwAfterRestart = await ev(() => ITV.app.continueItems().map(i => i.title));
  await p.screenshot({ path: (process.env.SHOTS || '.') + '/play-02-home-continue.png' });

  // 3. Episode ends -> next-episode countdown -> plays S01E02.
  await ev(() => { var a = ITV.app, s = a.catalog.kinds.series[0]; a.play(a.catalog.episodesOf(s)[0]); });
  await p.waitForTimeout(9500);
  results.nextBoxVisible = await ev(() => !/hidden/.test(document.querySelector('.next-box').className));
  await p.screenshot({ path: (process.env.SHOTS || '.') + '/play-03-next.png' });
  await p.waitForTimeout(11000);
  results.nowPlaying = await ev(() => ITV.app.engine.item && ITV.app.engine.item.title);
  results.ep1Watched = await ev(() => { var a = ITV.app, s = a.catalog.kinds.series[0]; return a.lib.isWatched(a.catalog.episodesOf(s)[0].id); });
  await press('BACK'); await p.waitForTimeout(200);
  if ((await ev(() => ITV.app.top().name)) === 'player') await press('BACK');

  // 4. Broken stream: bounded retries end in a clear error with actions.
  await ev(() => { ITV.app.engine.o.backoffBaseMs = 200; var a = ITV.app; a.play(a.catalog.kinds.movie.filter(m => /Broken/.test(m.title))[0], { restart: true }); });
  await p.waitForTimeout(5000);
  results.brokenState = await ev(() => ITV.app.engine.state);
  results.errorText = await ev(() => document.querySelector('.player-error-msg').textContent);
  await p.screenshot({ path: (process.env.SHOTS || '.') + '/play-04-error.png' });
  await press('BACK'); await press('BACK');

  // 5. Live preview reuses the player when going full screen (no second load).
  await ev(() => { ITV.app.lib.setPref('preview', true); ITV.app.go('live'); });
  await p.waitForTimeout(2500);
  results.previewPlaying = await ev(() => ITV.app.engine.item && ITV.app.engine.item.title + ' / ' + ITV.app.engine.state);
  const loadsBefore = await ev(() => ITV.app.engine.session);
  await p.screenshot({ path: (process.env.SHOTS || '.') + '/play-05-live-preview.png' });
  await press('OK'); await p.waitForTimeout(800);
  results.sameSessionFullscreen = (await ev(() => ITV.app.engine.session)) === loadsBefore;
  await press('BACK'); await p.waitForTimeout(500);
  results.backToPreview = await ev(() => ITV.app.top().name + ' / ' + ITV.app.engine.state);
  results.errors = errors;
  console.log(JSON.stringify(results, null, 1));
  await b.close();
})().catch(function (e) { console.error(e); process.exit(1); });
