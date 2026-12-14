// Browser checks for the review fixes (desktop Chromium, not TV evidence).
const { chromium } = require('playwright');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape', GUIDE: 'e' };
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto('http://localhost:8099/');
  await p.evaluate(() => { localStorage.clear(); localStorage.setItem('itv.sources', JSON.stringify([{ id: 'sP', type: 'm3u', name: 'Play', url: 'http://localhost:8099/fx/play.m3u' }])); localStorage.setItem('itv.p.default.prefs', JSON.stringify({ tipsSeen: true })); });
  await p.reload(); await p.waitForTimeout(1500);
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(200); } };
  const ev = (f) => p.evaluate(f);
  const r = {};
  // 1. Back on home: content -> rail -> exit confirm
  await ev(() => ITV.app.go('home'));
  await press('BACK'); r.afterBack1 = await ev(() => ITV.app.zone);
  await press('BACK'); r.exitConfirm = await ev(() => ITV.ui.modalOpen());
  await press('BACK'); r.closedConfirm = !(await ev(() => ITV.ui.modalOpen()));
  // 2. Player -> guide -> Back resumes; guide -> OK does not stack a second player
  await ev(() => { var a = ITV.app; a.play(a.catalog.kinds.live[0], { context: a.catalog.kinds.live }); });
  await p.waitForTimeout(2500);
  r.liveState = await ev(() => ITV.app.engine.state);
  await press('GUIDE'); await p.waitForTimeout(300);
  r.inGuide = await ev(() => ITV.app.top().name);
  await press('BACK'); await p.waitForTimeout(2500);
  r.backFromGuide = await ev(() => ITV.app.top().name + ' / ' + ITV.app.engine.state);
  await press('GUIDE'); await p.waitForTimeout(300);
  await press('OK'); await p.waitForTimeout(2000);
  r.stackAfterGuideOk = await ev(() => ITV.app.stack.map(s => s.name));
  await press('BACK'); await p.waitForTimeout(300);
  r.afterPlayerBack = await ev(() => ITV.app.top().name);
  // 3. Continue Watching entry for an episode missing from the catalog, with its series listed
  r.cw = await ev(() => {
    var a = ITV.app, s = a.catalog.kinds.series[0];
    a.lib.saveProgress({ id: 'sP:e:notloaded', kind: 'episode', seriesId: s.id, title: 'Not loaded', duration: 1000 }, 300, 1000, true);
    var e = a.continueItems().filter(i => i.id === 'sP:e:notloaded')[0];
    a.openItem(e, { direct: true });
    return { unavailable: e.unavailable, top: a.top().name, detailOf: a.top().params.item.title };
  });
  await p.waitForTimeout(500);
  // 4. Arabic: the time bar stays left to right and RIGHT seeks forward (media-control convention)
  await ev(() => { ITV.i18n.setLang('ar'); var a = ITV.app; a.openItem(a.catalog.kinds.movie.filter(m => /Long/.test(m.title))[0]); });
  await p.waitForTimeout(400); await press('OK'); await p.waitForTimeout(2500);
  await press('RIGHT'); // forward in every language
  r.seekMark = await ev(() => { var m = document.querySelector('.osd-bar-seek'); return { display: m.style.display, left: m.style.left, right: m.style.right }; });
  await p.screenshot({ path: require('os').tmpdir() + '/itv-fix-rtl-seek.png' });
  r.errors = errors;
  console.log(JSON.stringify(r, null, 1));
  await b.close();
})().catch(function (e) { console.error(e); process.exit(1); });
