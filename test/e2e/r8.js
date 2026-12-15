// Round 8 checks in desktop Chromium: the Health Center (Settings > Health Center) in English or Arabic.
// Every section renders, the compressed (.xml.gz) guide is read where the engine has DecompressionStream,
// playback failures and start time are counted, the report on screen (and the desktop download) holds
// no address, port, login, password, source name or title, viewing counts appear only when turned on,
// Clear diagnostics and Refresh now work, and the remote reaches every button and row.
// Not TV evidence: desktop Chromium has DecompressionStream (TVs before Chromium 80 skip .gz guides).
// Setup (see README): cp test/e2e/r8.m3u <fixtures>/; cp test/e2e/r4-junk.mp4 <fixtures>/movie/u/p/;
// touch <fixtures>/r8-guide.xml.gz (this script writes a fresh one; the server only serves files that
// existed when it started), then: node test/e2e/serve.js <fixtures> &  node test/e2e/r8.js [en|ar]
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), zlib = require('zlib'), os = require('os');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape' };
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const shots = process.env.SHOTS || os.tmpdir();
const FX = process.env.FX || path.join(os.tmpdir(), 'fx');
// Strings that must never appear in a report: fixture paths with credentials, the server's address,
// the Xtream login, the source names and the titles that were played.
const SECRETS = ['/u/p/', 'localhost:8099', '127.0.0.1', ':8099', 'r8user', 'r8secret', 'R8 list', 'Panel 8', 'Long Movie', 'Junk Movie', 'Test Live', 'player_api', 'http'];

(async () => {
  // A fresh compressed guide (programmes around now) in place of the placeholder.
  const gen = require('../fixtures/generate.js')(600, { epgChannels: 10 });
  fs.writeFileSync(path.join(FX, 'r8-guide.xml.gz'), zlib.gzipSync(gen.xml));

  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = [], r = {}, fail = [];
  p.on('pageerror', e => errors.push(e.message));
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(120); } };
  const ev = (f, a) => p.evaluate(f, a);
  const check = (name, ok) => { r[name] = !!ok; if (!ok) fail.push(name); };
  const until = async (f, a, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(f, a)) return true; await p.waitForTimeout(150); } return false; };
  const START = lang === 'ar' ? 'RIGHT' : 'LEFT', END = lang === 'ar' ? 'LEFT' : 'RIGHT';
  const t = (k, v) => ev(a => ITV.i18n.t(a[0], a[1]), [k, v]);
  const clean = (txt) => SECRETS.filter(s => txt.indexOf(s) >= 0);
  const zone = () => ev(() => {
    const s = document.querySelector('.scr-health');
    if (document.querySelector('.health-actions .btn.focused')) return 'btns';
    if (s.querySelector('.health-report.focused')) return 'panel';
    if (s.querySelector('.set-sections .vrow.focused')) return 'sec';
    if (s.querySelector('.set-rows .vrow.focused')) return 'rows';
    return '';
  });
  const focusedRow = () => ev(() => { const e = document.querySelector('.scr-health .set-rows .vrow.focused .set-label'); return e ? e.textContent : null; });
  const focusedSec = () => ev(() => { const e = document.querySelector('.scr-health .set-sections .vrow.focused'); return e ? +e.getAttribute('data-i') : -1; });
  const rowLabels = () => ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-health .set-rows .set-row'), e => ({ label: e.querySelector('.set-label').textContent, value: (e.querySelector('.set-value') || {}).textContent || '', cls: e.className })));
  const goSection = async (i) => { // from the sections list
    for (let n = 0; n < 6 && (await focusedSec()) !== i; n++) await press((await focusedSec()) < i ? 'DOWN' : 'UP');
    await p.waitForTimeout(150);
  };

  await p.goto('http://localhost:8099/');
  await ev(l => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([
      { id: 's8', type: 'm3u', name: 'R8 list', url: 'http://localhost:8099/fx/r8.m3u' },
      { id: 'x8', type: 'xtream', name: 'Panel 8', server: 'http://localhost:8099', user: 'r8user', pass: 'r8secret', liveFormat: 'ts' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: l, preview: false, tipsSeen: true }));
  }, lang);
  await p.reload();
  check('catalogLoaded', await until(() => ITV.app.catalog.count() === 5 && !ITV.app.loading && !!ITV.app.guideAt, null, 10000));

  /* 1. Compressed guide read (DecompressionStream in desktop Chromium) */
  // Final review (TV-5): the match counts are worked out in idle slices after the guide load (the Health Center
  // finishes them at once when opened): wait for the idle job here, the counts checked are the same.
  r.guideStatsIdle = await until(() => { const g = ITV.app.health.summary().guide; return !!(g && g.programmes > 0); }, null, 10000);
  r.guide = await ev(() => ITV.app.health.summary().guide);
  check('gzGuideRead', r.guide && r.guide.gzRead === 1 && r.guide.gzSkipped === 0 && r.guide.programmes > 0);
  check('guideMatchCounts', r.guide && r.guide.withEpgId === 3 && r.guide.matched === 2);
  check('gzSupportDetected', await ev(() => ITV.sources.gzipSupport() === true));
  check('sourceFailRecorded', await ev(() => { const s = ITV.app.health.summary().sources; return s.x8 && s.x8.lastError === 'not_found' && s.s8 && s.s8.lastSuccess > 0; }));
  check('timingsRecorded', await ev(() => { const tm = ITV.app.health.summary().timings; return !!(tm.bootToHome && tm.networkLoad && tm.catalogBuild && tm.guideLoad); }));

  /* 2. Playback: a film that plays (start time) and one the browser cannot decode (failure class) */
  await ev(() => { const a = ITV.app; a.play(a.catalog.kinds.movie.filter(x => x.title === 'Long Movie (2020)')[0], { restart: true }); });
  check('moviePlays', await until(() => ITV.app.engine.state === 'playing'));
  await press('BACK'); await until(() => ITV.app.top().name !== 'player');
  await ev(() => { const a = ITV.app; a.play(a.catalog.kinds.movie.filter(x => x.title === 'Junk Movie')[0]); });
  check('junkFails', await until(() => ITV.app.engine.state === 'error', null, 12000));
  for (let i = 0; i < 3 && (await ev(() => ITV.app.top().name)) === 'player'; i++) await press('BACK');
  r.play = await ev(() => ITV.app.health.summary().play);
  check('failureCounted', r.play.fail.unsupported === 1);
  check('startMeasured', r.play.latencyN >= 1 && r.play.latencyMedian > 0);
  check('playsCounted', r.play.plays.movie >= 1);

  /* 3. Settings > Health Center with the remote */
  await ev(() => ITV.app.go('settings'));
  await p.waitForTimeout(300);
  const healthIdx = await ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-settings:not(.scr-health) .set-sections .set-sec'), e => e.textContent).indexOf(ITV.i18n.t('set.health')));
  check('settingsHasHealth', healthIdx >= 0);
  await press('DOWN', healthIdx);
  await p.waitForTimeout(200);
  r.settingsRow = await ev(() => { const e = document.querySelector('.scr-settings:not(.scr-health) .set-rows .set-row'); return e && e.textContent; });
  check('settingsRowSaysIssues', r.settingsRow && r.settingsRow.indexOf(await t('set.healthIssues', { n: 1 })) >= 0);
  await press(END); await press('OK');
  check('healthOpen', await until(() => ITV.app.top().name === 'health'));
  await p.waitForTimeout(300);

  /* 4. Every section renders */
  const secNames = await ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-health .set-sec'), e => e.firstChild.textContent));
  const want = [];
  for (const s of ['sources', 'guide', 'playback', 'app', 'report']) want.push(await t('health.' + s));
  check('fiveSections', JSON.stringify(secNames) === JSON.stringify(want));
  check('sourcesBadge', await ev(() => (document.querySelector('.scr-health .set-sec .health-badge') || {}).textContent === '1'));
  // Sources
  r.sources = await rowLabels();
  check('sourceRows', r.sources.some(x => x.label.indexOf('R8 list') === 0 && x.value === r8ok(lang)) && r.sources.some(x => x.label.indexOf('Panel 8') === 0));
  check('sourceProblem', r.sources.some(x => /sev-error/.test(x.cls)));
  await p.screenshot({ path: shots + '/r8-' + lang + '-sources.png' });
  // Guide
  await goSection(1);
  r.guideRows = await rowLabels();
  const progLabel = await t('health.programmes'), matchedLabel = await t('health.matched'), gzLabel = await t('health.gzRead');
  check('guideRows', r.guideRows.some(x => x.label === progLabel && /\d/.test(x.value)) && r.guideRows.some(x => x.label === matchedLabel && x.value.indexOf('2') >= 0) && r.guideRows.some(x => x.label === gzLabel));
  await p.screenshot({ path: shots + '/r8-' + lang + '-guide.png' });
  // Refresh guide (last row) with the remote
  await press(END);
  const refreshGuideLabel = '↻ ' + await t('health.refreshGuide');
  for (let i = 0; i < 10 && (await focusedRow()) !== refreshGuideLabel; i++) await press('DOWN');
  check('refreshGuideReached', (await focusedRow()) === refreshGuideLabel);
  const triedBefore = await ev(() => ITV.app.health.summary().guide.tried);
  await p.waitForTimeout(20);
  await press('OK');
  check('refreshGuideWorks', await until(b4 => !ITV.app.guideLoading && ITV.app.health.summary().guide.tried > b4, triedBefore));
  // Review fix F1: with the guide host down, Refresh guide keeps the working guide (memory and saved copy).
  const progsBefore = await ev(() => Object.keys(ITV.app.guide.programmes).length);
  await p.route('**/r8-guide.xml.gz', route => route.abort());
  const tried2 = await ev(() => ITV.app.health.summary().guide.tried);
  await p.waitForTimeout(20);
  await press('OK');
  const refreshed2 = await until(b4 => !ITV.app.guideLoading && ITV.app.health.summary().guide.tried > b4, tried2);
  check('guideKeptWhenHostDown', refreshed2 && progsBefore > 0 && await ev(n => Object.keys(ITV.app.guide.programmes).length === n, progsBefore));
  check('savedGuideKept', await ev(() => new Promise(res => ITV.app.cache.get('epg', (e, snap) => res(!!(snap && snap.programmes && Object.keys(snap.programmes).length))))));
  await p.unroute('**/r8-guide.xml.gz');
  await press('BACK');
  check('backToSections', (await zone()) === 'sec');
  // Playback
  await goSection(2);
  r.playRows = await rowLabels();
  const unsupLabel = await t('health.cls.unsupported'), startLabel = await t('health.startMedian'), notMeasured = await t('health.notMeasured');
  check('playbackRows', r.playRows.some(x => x.label === unsupLabel && x.value.indexOf('1') >= 0) && r.playRows.some(x => x.label === startLabel && x.value !== notMeasured));
  await p.screenshot({ path: shots + '/r8-' + lang + '-playback.png' });
  // App
  await goSection(3);
  await until(() => !!ITV.app.health.summary().cache);
  await goSection(2); await goSection(3);
  r.appRows = await rowLabels();
  const vLabel = await t('health.version'), storageLabel = await t('health.storageLocal'), homeLabel = await t('health.tHome');
  check('appVersionRow', r.appRows.some(x => x.label === vLabel && x.value.indexOf('Zezo T.V') === 0));
  await p.screenshot({ path: shots + '/r8-' + lang + '-app.png' });
  // The list is windowed: walk down it to see the timing and storage rows.
  await press(END);
  const appSeen = {};
  for (let i = 0; i < 20; i++) { (await rowLabels()).forEach(x => { appSeen[x.label] = x.value; }); await press('DOWN'); }
  check('appTimingRow', /\d/.test(appSeen[homeLabel] || ''));
  // Units come from i18n (review fix F5): Arabic uses its own, never the English 's' / 'ms' / 'KB'.
  const unitRe = lang === 'ar' ? /(ث|كيلوبايت|ميغابايت)/ : /(KB|MB)/;
  check('appStorageRow', unitRe.test(appSeen[storageLabel] || ''));
  check('appTimingUnit', lang === 'ar' ? /ث/.test(appSeen[homeLabel] || '') && !/\b(ms|s)\b/.test(appSeen[homeLabel] || '') : /\b(ms|s)\b/.test(appSeen[homeLabel] || ''));
  await p.screenshot({ path: shots + '/r8-' + lang + '-app-end.png' });
  await press('BACK');

  /* 5. Report: on screen, sanitized, viewing counts only when turned on */
  await goSection(4);
  const reportText = () => ev(() => document.querySelector('.scr-health .health-report').textContent);
  let rep = await reportText();
  let parsed = null; try { parsed = JSON.parse(rep); } catch (e) { parsed = null; }
  check('reportIsJson', !!parsed && parsed.report === 'itv-diagnostics');
  r.leaks = clean(rep);
  check('reportSanitized', r.leaks.length === 0);
  check('reportHasCounts', parsed && parsed.playback.failures.unsupported === 1 && parsed.sources.length === 2 && parsed.sources[1].type === 'xtream' && parsed.sources[1].status === 'failing' && parsed.guide.compressedRead === 1);
  check('viewingOffByDefault', parsed && parsed.viewing === undefined);
  check('reportPanelLtr', await ev(() => document.querySelector('.scr-health .health-report').getAttribute('dir') === 'ltr'));
  await press(END); // rows: "Include viewing counts"
  check('viewingRowFocused', (await focusedRow()) === await t('health.viewing'));
  await press('OK');
  rep = await reportText();
  parsed = JSON.parse(rep);
  check('viewingOn', parsed.viewing && parsed.viewing.plays.movie >= 1 && typeof parsed.viewing.plays.live === 'number');
  check('viewingStillSanitized', clean(rep).length === 0);
  await p.screenshot({ path: shots + '/r8-' + lang + '-report.png' });
  // Download (desktop browser only)
  await press('DOWN');
  const dlLabel = await t('health.download');
  check('downloadRow', (await focusedRow()) === dlLabel);
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }).catch(() => null), press('OK')]);
  if (dl) {
    const file = await dl.path(); const txt = fs.readFileSync(file, 'utf8');
    check('downloadSanitized', clean(txt).length === 0 && JSON.parse(txt).report === 'itv-diagnostics');
    check('downloadName', dl.suggestedFilename() === 'itv-diagnostics.json');
  } else check('downloadStarted', false);
  // Down past the last row scrolls the report panel; Up at its top returns to the rows.
  await press('DOWN', 2);
  check('panelFocused', (await zone()) === 'panel');
  await press('DOWN', 3);
  check('panelScrolls', await ev(() => document.querySelector('.scr-health .health-report').scrollTop > 0));
  await p.screenshot({ path: shots + '/r8-' + lang + '-report-scrolled.png' });
  for (let i = 0; i < 12 && (await zone()) === 'panel'; i++) await press('UP');
  check('panelBackToRows', (await zone()) === 'rows');
  await press('BACK');

  /* 6. The remote reaches every row in every section */
  const unreached = [];
  for (let s = 0; s < 5; s++) {
    await goSection(s);
    await press(END);
    if ((await zone()) !== 'rows') { unreached.push('section ' + s); await press('BACK'); continue; }
    const seenFocus = new Set(), seenDom = new Set();
    let last = null;
    for (let i = 0; i < 40; i++) {
      const f = await focusedRow(); seenFocus.add(f);
      (await rowLabels()).forEach(x => seenDom.add(x.label));
      if (f === last) break;
      last = f;
      await press('DOWN');
    }
    if ((await zone()) === 'panel') await press('UP');
    seenDom.forEach(l => { if (!seenFocus.has(l)) unreached.push(s + ': ' + l); });
    await press('BACK');
  }
  r.unreached = unreached;
  check('everyRowReached', unreached.length === 0);

  /* 7. Buttons: Up from the first section reaches them; Refresh now and Clear diagnostics */
  await goSection(0);
  await press('UP');
  check('buttonsZone', (await zone()) === 'btns');
  const btn = () => ev(() => (document.querySelector('.health-actions .btn.focused') || {}).textContent);
  check('refreshFocused', (await btn()) === '↻ ' + await t('health.refreshNow'));
  await press(END);
  check('clearFocused', (await btn()) === await t('health.clear'));
  // RTL: the buttons sit on the left, the sections on the right, and nothing overlaps the title.
  r.layout = await ev(() => {
    const q = s => document.querySelector('.scr-health ' + s).getBoundingClientRect();
    const a = q('.health-actions'), ti = q('.browse-title'), se = q('.set-sections'), ro = q('.set-rows');
    const btns = Array.prototype.map.call(document.querySelectorAll('.health-actions .btn'), e => e.getBoundingClientRect());
    return { actionsLeft: a.left, actionsRight: a.right, titleLeft: ti.left, titleRight: ti.right, secLeft: se.left, rowsLeft: ro.left,
      inView: btns.every(x => x.left >= 0 && x.right <= 1920), overlap: btns.some(x => x.left < ti.right && x.right > ti.left), dir: document.documentElement.dir };
  });
  check('buttonsInView', r.layout.inView && !r.layout.overlap);
  if (lang === 'ar') check('rtlLayout', r.layout.dir === 'rtl' && r.layout.actionsLeft < r.layout.titleLeft && r.layout.secLeft > r.layout.rowsLeft);
  else check('ltrLayout', r.layout.dir === 'ltr' && r.layout.actionsLeft > r.layout.titleRight && r.layout.secLeft < r.layout.rowsLeft);
  await p.screenshot({ path: shots + '/r8-' + lang + '-buttons.png' });
  // Clear: a confirm dialog that starts on Cancel
  await press('OK');
  check('clearConfirm', await until(() => !!document.querySelector('.modal')));
  check('clearSafeFocus', await ev(c => document.querySelector('.modal .vrow.focused .mitem-label').textContent === c, await t('common.cancel')));
  await press('UP'); await press('OK');
  check('cleared', await until(() => { const s = ITV.app.health.summary(); return s.play.fails === 0 && s.play.latencyN === 0 && !s.guide && ITV.app.health.d.events.length === 0; }));
  check('clearedPersisted', await ev(() => { const d = JSON.parse(localStorage.getItem('itv.health')); return d && d.play && d.play.fail.unsupported === 0 && d.events.length === 0; }));
  check('clearedToast', await ev(c => document.getElementById('toast').textContent === c, await t('health.cleared')));
  check('settingsUntouched', await ev(() => JSON.parse(localStorage.getItem('itv.sources')).length === 2));
  // Refresh now
  await press(START);
  check('refreshNowFocused', (await btn()) === '↻ ' + await t('health.refreshNow'));
  await press('OK');
  check('refreshRuns', await until(() => { const s = ITV.app.health.summary().sources; return !ITV.app.loading && s.x8 && s.x8.lastAttempt > 0 && s.s8 && s.s8.lastSuccess > 0; }));
  await press('DOWN');
  check('downBackToSections', (await zone()) === 'sec');
  await press('BACK');
  check('backLeavesHealth', await until(() => ITV.app.top().name === 'settings'));

  /* 8. Nothing ever stored has a credential in it */
  r.storedLeaks = clean(await ev(() => localStorage.getItem('itv.health') || ''));
  check('storedSanitized', r.storedLeaks.length === 0);

  /* 9. Review fix R8-RESET-KEEPS-HEALTH: Settings > Reset leaves no Health record behind, even with a
     pending batched write and the unload flush. Then (F8) Refresh now is not offered without sources. */
  await ev(() => { const h = ITV.app.health; h.d.play.fail.network = 777; h.flush(); h.buffering(); });
  const secSel = '.scr-settings:not(.scr-health) .set-sections .vrow.focused';
  const personalIdx = 6;
  // Back from the Health Center, Settings still has its rows focused: move to the sections first.
  if (await ev(() => !!document.querySelector('.scr-settings:not(.scr-health) .set-rows .vrow.focused') && !document.querySelector('.scr-settings:not(.scr-health) .set-sections .vrow.focused'))) await press(START);
  for (let n = 0; n < 12; n++) {
    const cur = await ev(sel => { const e = document.querySelector(sel); return e ? +e.getAttribute('data-i') : -1; }, secSel);
    if (cur === personalIdx) break;
    await press(cur > personalIdx ? 'UP' : 'DOWN');
  }
  await p.waitForTimeout(200);
  await press(END);
  const resetLabel = await t('set.reset');
  const setRow = () => ev(() => { const e = document.querySelector('.scr-settings:not(.scr-health) .set-rows .vrow.focused .set-label'); return e ? e.textContent : null; });
  for (let n = 0; n < 20 && (await setRow()) !== resetLabel; n++) await press('DOWN');
  check('resetReached', (await setRow()) === resetLabel);
  await press('OK');
  check('resetConfirm', await until(() => !!document.querySelector('.modal')));
  await press('UP');
  await Promise.all([p.waitForEvent('load', { timeout: 15000 }).catch(() => null), press('OK')]);
  await p.waitForTimeout(800);
  check('resetWipesHealth', await ev(() => { const d = JSON.parse(localStorage.getItem('itv.health') || 'null'); return !d || !d.play || d.play.fail.network !== 777; }));
  check('resetWipesSources', await ev(() => !JSON.parse(localStorage.getItem('itv.sources') || 'null') || JSON.parse(localStorage.getItem('itv.sources')).every(s => s.id !== 'x8')));
  await ev(() => { ITV.app.sources = []; ITV.app.go('health'); });
  await p.waitForTimeout(300);
  const btnTexts = await ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-health .health-actions .btn'), e => e.textContent));
  check('noRefreshWithoutSources', btnTexts.length === 1 && btnTexts[0] === await t('health.clear'));

  check('noPageErrors', errors.length === 0);
  console.log(JSON.stringify({ lang, ok: fail.length === 0, fail, errors, leaks: r.leaks, unreached: r.unreached, layout: r.layout }, null, 1));
  await b.close();
  process.exit(fail.length ? 1 : 0);

  function r8ok(l) { return l === 'ar' ? 'يعمل' : 'Working'; }
})().catch(e => { console.error(e); process.exit(1); });
