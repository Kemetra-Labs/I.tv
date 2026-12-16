// Player controls PR in desktop Chromium: episodes panel (opens with Blue and the Episodes control, playing
// episode highlighted and focused, season switching mirrored in Arabic, OK plays another episode with the
// current one's progress saved, Back closes, playback never stops), previous / next episode controls and
// the NEXT / PREV / CH+ / CH- keys across seasons (with the "S1 E3 · Title" toast), FF / RW skip ramp with
// its "»» +30 s" indicator and the position change, live channels ignore FF, pause / resume with the
// paused badge (PLAY, PAUSE, PLAY_PAUSE and the control), Go to time (seeks inside the clip, refuses an
// out-of-range time, Back cancels, keypad for remotes without digits, fields left to right in Arabic).
// Not TV evidence: desktop Chromium plays WebM only, and media keys are synthetic key events here.
// Usage: cp test/e2e/pc.m3u <fixtures>/ (uses series/u/p/12.webm, movie/u/p/1.webm, clip.webm and
// r6art/backdrop-m0.png from the README set-up); node test/e2e/serve.js <fixtures> &; then
// SHOTS=/tmp/shots node test/e2e/player-controls.js [en|ar]
const { chromium } = require('playwright');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape',
  CH_UP: 'PageUp', CH_DOWN: 'PageDown', FF: '.', RW: ',', PLAY_PAUSE: ' ', PAUSE: 'Pause', BLUE: 'b', GREEN: 'g', RED: 'r' };
// Remote codes desktop keyboards do not have (LG / Samsung media keys), sent as key events with that keyCode.
const CODES = { NEXT: 10233, PREV: 10232, PLAY: 415 };
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const shots = process.env.SHOTS || require('os').tmpdir();
const r = {}, fail = [];
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const ev = (f, a) => p.evaluate(f, a);
  const press = async (k, n = 1) => {
    for (let i = 0; i < n; i++) {
      if (CODES[k]) await ev(c => { var e = document.createEvent('Event'); e.initEvent('keydown', true, true); Object.defineProperty(e, 'keyCode', { get: function () { return c; } }); document.dispatchEvent(e); }, CODES[k]);
      else await p.keyboard.press(KEYS[k] || k);
      await p.waitForTimeout(140);
    }
  };
  const check = (name, ok) => { r[name] = ok; if (!ok) fail.push(name); };
  const END = lang === 'ar' ? 'LEFT' : 'RIGHT', START = lang === 'ar' ? 'RIGHT' : 'LEFT';
  const until = async (f, a, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(f, a)) return true; await p.waitForTimeout(120); } return false; };
  const shot = (n) => p.screenshot({ path: shots + '/pc-' + lang + '-' + n + '.png' });
  const t = (k, v) => ev(a => ITV.i18n.t(a[0], a[1]), [k, v]);
  const playing = () => ev(() => { var it = ITV.app.engine.item; return it ? (it.season ? it.season + '-' + it.episode : it.title) : ''; });
  const pos = () => ev(() => Math.round(ITV.app.engine.position()));
  const acts = () => ev(() => Array.prototype.map.call(document.querySelectorAll('.osd-buttons .btn'), x => x.getAttribute('data-act') || ''));
  const playingState = () => until(() => ITV.app.engine.state === 'playing');
  // Focus the control with data-act `act` (opening the row with Up when it is not up) and press OK.
  const control = async (act) => {
    if (!(await ev(() => !!document.querySelector('.osd-buttons .btn.focused')))) await press('UP');
    const at = (await acts()).indexOf(act);
    const cur = await ev(() => Array.prototype.indexOf.call(document.querySelectorAll('.osd-buttons .btn'), document.querySelector('.osd-buttons .btn.focused')));
    if (at < 0) return false;
    await press(at > cur ? END : START, Math.abs(at - cur));
    await press('OK');
    return true;
  };
  const epId = (s, e) => ev(a => { var x = ITV.app.catalog.kinds.episode.filter(function (q) { return q.season === a[0] && q.episode === a[1]; })[0]; return x && x.id; }, [s, e]);
  const leavePlayer = async () => { for (let i = 0; i < 4 && (await ev(() => ITV.app.top().name)) === 'player'; i++) await press('BACK'); };

  await p.goto('http://localhost:8099/');
  await ev(l => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 'sC', type: 'm3u', name: 'PC', url: 'http://localhost:8099/fx/pc.m3u' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: l, preview: false, tipsSeen: true }));
  }, lang);
  await p.reload();
  await until(() => ITV.app && ITV.app.catalog && ITV.app.catalog.kinds.episode.length === 5, null, 10000);
  check('fixture', await ev(() => ITV.app.catalog.kinds.series.length === 1 && ITV.app.catalog.kinds.series[0].seasons.length === 2));

  /* ---------- 1. controls row and hints on an episode ---------- */
  await ev(id => ITV.app.play(ITV.app.catalog.get(id), { restart: true }), await epId(1, 2));
  await playingState();
  r.epHints = await ev(() => Array.prototype.map.call(document.querySelectorAll('.osd-hints .hint'), x => x.textContent));
  const tEpisodes = await t('player.episodes');
  check('epHints', r.epHints.length === 7 && r.epHints.some(x => x.indexOf(tEpisodes) >= 0) && r.epHints.some(x => x.indexOf('CH') >= 0));
  await press('UP');
  r.epActs = await acts();
  check('epControls', ['playpause', 'rw', 'ff', 'prev', 'next', 'episodes', 'goto'].every(a => r.epActs.indexOf(a) >= 0)
    && r.epActs.indexOf('playpause') === 0 && r.epActs.indexOf('prev') < r.epActs.indexOf('next'));
  r.lastControl = await ev(() => Array.prototype.map.call(document.querySelectorAll('.osd-buttons .btn'), e => e.textContent).pop());
  check('sleepStaysLast', r.lastControl === await t('sleep.label'));
  await shot('01-controls');
  await press('BACK'); await p.waitForTimeout(200);

  /* ---------- 2. episodes panel ---------- */
  await ev(() => ITV.app.engine.seekTo(60)); await p.waitForTimeout(600);
  const before = await pos();
  await press('BLUE'); await p.waitForTimeout(300);
  check('panelOpens', await ev(() => !/hidden/.test(document.querySelector('.ep-panel').className)));
  check('panelPlayingFocused', await ev(() => { var f = document.querySelector('.ep-panel .epp-row.focused'); return !!f && /playing/.test(f.className) && /S01E02/.test(f.textContent); }));
  check('panelSeasonPills', await ev(() => document.querySelectorAll('.ep-panel-seasons .btn').length === 2 && /selected/.test(document.querySelectorAll('.ep-panel-seasons .btn')[0].className)));
  check('panelRows', await ev(() => document.querySelectorAll('.ep-panel .epp-row').length === 3));
  check('panelThumb', await ev(() => !!document.querySelector('.ep-panel .epp-row .epp-thumb .art')));
  check('panelWatchedMarkAbsent', await ev(() => !document.querySelector('.ep-panel .epp-done')));
  // The panel sits on the end side: right in English, left in Arabic.
  r.panelBox = await ev(() => { var b = document.querySelector('.ep-panel').getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right) }; });
  check('panelSide', lang === 'ar' ? r.panelBox.l === 0 : r.panelBox.r === 1920);
  await p.waitForTimeout(800);
  check('playsUnderPanel', (await ev(() => ITV.app.engine.state)) === 'playing' && (await pos()) >= before);
  await shot('02-panel');
  // Season 2 with the end-side arrow (mirrored in Arabic), then back.
  await press(END); await p.waitForTimeout(200);
  check('season2', await ev(() => document.querySelectorAll('.ep-panel .epp-row').length === 2 && /S02E01/.test(document.querySelector('.ep-panel .epp-row').textContent)
    && /selected|focused/.test(document.querySelectorAll('.ep-panel-seasons .btn')[1].className)));
  await shot('03-panel-season2');
  await press(START); await p.waitForTimeout(200);
  check('season1Again', await ev(() => { var f = document.querySelector('.ep-panel .epp-row.focused'); return !!f && /S01E02/.test(f.textContent); }));
  // Up from the first row reaches the season pills; Down returns.
  await press('UP'); await press('UP'); await p.waitForTimeout(100);
  check('upToPills', await ev(() => !!document.querySelector('.ep-panel-seasons .btn.focused')));
  await press('DOWN');
  // OK on S01E03 plays it; S01E02's position was saved first.
  await press('DOWN', 2); await press('OK');
  check('panelClosedOnPick', await ev(() => /hidden/.test(document.querySelector('.ep-panel').className)));
  check('pickPlays', await until(() => ITV.app.engine.item && ITV.app.engine.item.season === 1 && ITV.app.engine.item.episode === 3));
  r.savedE2 = await ev(id => ITV.app.lib.resumePosition(id), await epId(1, 2));
  check('progressSavedBeforeSwitch', r.savedE2 >= 55 && r.savedE2 <= 75);
  await playingState();
  // The Episodes control opens it too, focused on the new episode; Back closes it and playback goes on.
  await control('episodes'); await p.waitForTimeout(250);
  check('controlOpensPanel', await ev(() => { var f = document.querySelector('.ep-panel .epp-row.focused'); return !/hidden/.test(document.querySelector('.ep-panel').className) && !!f && /S01E03/.test(f.textContent); }));
  r.e2Row = await ev(() => { var rows = document.querySelectorAll('.ep-panel .epp-row'); return rows[1] ? { bar: !!rows[1].querySelector('.pbar'), meta: (rows[1].querySelector('.epp-meta') || {}).textContent || '' } : null; });
  check('panelProgressShown', r.e2Row && r.e2Row.bar && r.e2Row.meta.length > 0);
  await press('BACK'); await p.waitForTimeout(200);
  check('backClosesPanel', await ev(() => /hidden/.test(document.querySelector('.ep-panel').className) && ITV.app.top().name === 'player'));
  check('stillPlaying', (await ev(() => ITV.app.engine.state)) === 'playing' && (await playing()) === '1-3');
  // Focus is never lost: Up brings the controls with a focused control.
  await press('UP');
  check('focusAfterPanel', await ev(() => !!document.querySelector('.osd-buttons .btn.focused')));
  await press('BACK');

  /* ---------- 3. previous / next episode ---------- */
  // NEXT on the last episode of season 1 crosses into season 2, with the "S2 E1 · title" toast.
  await press('NEXT'); await p.waitForTimeout(150);
  r.toastNext = await ev(() => document.getElementById('toast').textContent);
  check('nextToast', r.toastNext.indexOf(ITV_EP(lang, 2, 1)) === 0 && /S02E01/.test(r.toastNext));
  check('nextCrossesSeason', await until(() => ITV.app.engine.item && ITV.app.engine.item.season === 2 && ITV.app.engine.item.episode === 1));
  await playingState();
  await press('PREV');
  check('prevCrossesBack', await until(() => ITV.app.engine.item && ITV.app.engine.item.season === 1 && ITV.app.engine.item.episode === 3));
  await playingState();
  // CH+ twice quickly: two steps, one load (S01E03 -> S02E02).
  const sessions0 = await ev(() => ITV.app.engine.session);
  await press('CH_UP'); await press('CH_UP');
  check('chUpTwice', await until(() => ITV.app.engine.item && ITV.app.engine.item.season === 2 && ITV.app.engine.item.episode === 2));
  await playingState();
  r.loadsForTwoPresses = await ev(s => ITV.app.engine.session - s, sessions0);
  // At the last episode: no Next control, CH+ only says so.
  await press('UP');
  r.lastActs = await acts();
  check('noNextAtEnd', r.lastActs.indexOf('next') < 0 && r.lastActs.indexOf('prev') >= 0);
  await press('BACK');
  await press('CH_UP'); await p.waitForTimeout(800);
  check('chUpAtEnd', (await playing()) === '2-2' && (await ev(() => document.getElementById('toast').textContent)) === await t('player.noNextEp'));
  // CH- goes back one episode; the Previous control too (at once).
  await press('CH_DOWN');
  check('chDown', await until(() => ITV.app.engine.item && ITV.app.engine.item.season === 2 && ITV.app.engine.item.episode === 1));
  await playingState();
  await control('prev');
  check('prevControl', await until(() => ITV.app.engine.item && ITV.app.engine.item.season === 1 && ITV.app.engine.item.episode === 3));
  await playingState();
  // First episode: no Previous control.
  await ev(id => ITV.app.play(ITV.app.catalog.get(id), { restart: true }), await epId(1, 1));
  await playingState();
  await press('UP');
  r.firstActs = await acts();
  check('noPrevAtStart', r.firstActs.indexOf('prev') < 0 && r.firstActs.indexOf('next') >= 0);
  await control('next');
  check('nextControl', await until(() => ITV.app.engine.item && ITV.app.engine.item.season === 1 && ITV.app.engine.item.episode === 2));
  await playingState();
  // The controls row stays up after a switch from it, focus on the same control (the row gained Previous).
  check('rowKeptOnNext', await ev(() => !!document.querySelector('.osd-buttons .btn.focused[data-act="next"]')));
  // S01E02 resumes where it was left (about 1:00), honouring the saved position.
  r.resumedE2 = await pos();
  check('nextResumes', r.resumedE2 >= 55 && r.resumedE2 <= 80);
  await press('BACK'); await p.waitForTimeout(200);

  /* ---------- 4. fast forward / rewind ---------- */
  await ev(() => ITV.app.engine.seekTo(100)); await p.waitForTimeout(800);
  const p0 = await pos();
  // Presses about 0.45 s apart (the ramp grows at most once per 400 ms, so key repeats do not race it).
  await press('FF'); r.skip1 = await ev(() => document.querySelector('.osd-skip').textContent); await p.waitForTimeout(310);
  await press('FF'); r.skip2 = await ev(() => document.querySelector('.osd-skip').textContent); await p.waitForTimeout(310);
  await press('FF'); r.skip3 = await ev(() => document.querySelector('.osd-skip').textContent);
  check('ffIndicator', await ev(() => /show/.test(document.querySelector('.osd-skip').className)));
  check('ffSteps', r.skip1.indexOf('+' + await t('unit.s', { n: 10 })) >= 0 && r.skip2.indexOf('+' + await t('unit.s', { n: 30 })) >= 0 && r.skip3.indexOf('+' + await t('unit.min', { n: 1 })) >= 0 && r.skip3.indexOf('\u00BB\u00BB') >= 0);
  check('ffTargetOnBar', await ev(() => document.querySelector('.osd-bar-seek').style.display === 'block' && document.querySelector('.osd-bar-tip').style.display === 'block'));
  await shot('04-ff');
  await p.waitForTimeout(1200);
  r.ffMoved = (await pos()) - p0;
  check('ffMoves', r.ffMoved >= 98 && r.ffMoved <= 107); // 10 + 30 + 60, plus playback meanwhile
  // A held FF (keydown repeats every 50 ms for 0.5 s, as a TV remote sends them): a few steps, not the
  // end of the video (review fix: every repeat used to climb the ramp, 10 + 30 + 60 + 300 + 300 ...).
  await p.waitForTimeout(1700);
  await ev(() => ITV.app.engine.seekTo(20)); await p.waitForTimeout(700);
  const pH = await pos();
  await ev(() => new Promise(function (res) {
    var n = 0, id = setInterval(function () { ITV.app.dispatch('FF'); if (++n >= 10) { clearInterval(id); res(); } }, 50);
  }));
  await p.waitForTimeout(1300);
  r.heldMoved = (await pos()) - pH;
  check('heldFfPaced', r.heldMoved >= 25 && r.heldMoved <= 60 && (await ev(() => ITV.app.engine.state)) !== 'ended');
  await p.waitForTimeout(1700); // a pause in presses: the ramp starts again
  const p1 = await pos();
  await press('RW'); r.rw = await ev(() => document.querySelector('.osd-skip').textContent);
  check('rwIndicator', r.rw.indexOf('\u00AB\u00AB') >= 0 && r.rw.indexOf('\u2212' + await t('unit.s', { n: 10 })) >= 0);
  await p.waitForTimeout(1000);
  r.rwMoved = (await pos()) - p1;
  check('rwMoves', r.rwMoved >= -10 && r.rwMoved <= -7);
  // On-screen Rewind control uses the same steps.
  await p.waitForTimeout(1700);
  const p2 = await pos();
  await control('rw'); await p.waitForTimeout(1000);
  r.rwControl = (await pos()) - p2;
  check('rwControl', r.rwControl >= -10 && r.rwControl <= -7 && await ev(() => !!document.querySelector('.osd-buttons .btn.focused[data-act="rw"]')));
  await press('BACK');

  /* ---------- 5. pause and resume ---------- */
  await press('PLAY_PAUSE'); await p.waitForTimeout(300);
  check('pausedByPlayPause', (await ev(() => ITV.app.engine.state)) === 'paused');
  r.pauseBadge = await ev(() => { var b = document.querySelector('.osd-pause'); return { show: /show/.test(b.className), text: b.textContent, osd: /show/.test(document.querySelector('.osd').className), title: document.querySelector('.osd-title').textContent }; });
  check('pauseBadge', r.pauseBadge.show && r.pauseBadge.osd && r.pauseBadge.text.indexOf(await t('player.paused')) >= 0 && /\d:\d\d \/ 5:00/.test(r.pauseBadge.text)
    && r.pauseBadge.text.indexOf((await t('player.left', { t: 'X' })).replace('X', '').trim()) >= 0 && /S01E02/.test(r.pauseBadge.title));
  await shot('05-paused');
  await p.waitForTimeout(6000);
  check('pausedOsdStays', await ev(() => /show/.test(document.querySelector('.osd').className) && /show/.test(document.querySelector('.osd-pause').className)));
  await press('PLAY'); await p.waitForTimeout(400);
  check('playKeyResumes', (await ev(() => ITV.app.engine.state)) === 'playing' && !(await ev(() => /show/.test(document.querySelector('.osd-pause').className))));
  await press('PAUSE'); await p.waitForTimeout(300);
  check('pauseKey', (await ev(() => ITV.app.engine.state)) === 'paused');
  await press('PLAY_PAUSE'); await p.waitForTimeout(300);
  check('playPauseResumes', (await ev(() => ITV.app.engine.state)) === 'playing');
  await control('playpause'); await p.waitForTimeout(300);
  check('controlPauses', (await ev(() => ITV.app.engine.state)) === 'paused' && await ev(() => document.querySelector('.osd-buttons .btn[data-act="playpause"]').textContent.indexOf('\u25B6') === 0));
  await press('OK'); await p.waitForTimeout(300);
  check('controlResumes', (await ev(() => ITV.app.engine.state)) === 'playing');
  await press('BACK');

  /* ---------- 6. Go to time ---------- */
  await press('GREEN'); await p.waitForTimeout(200);
  check('gotoOpens', await ev(() => !!document.querySelector('.te-box') && document.querySelectorAll('.te-field').length === 2));
  check('gotoMinutesFocused', await ev(() => document.querySelector('.te-field.focused') === document.querySelectorAll('.te-field')[0]));
  r.gotoDir = await ev(() => { var f = document.querySelectorAll('.te-field'), c = document.querySelector('.te-fields'); return c && f.length > 1 ? { dir: getComputedStyle(c).direction, mFirst: f[0].getBoundingClientRect().left < f[1].getBoundingClientRect().left } : {}; });
  check('gotoLeftToRight', r.gotoDir.dir === 'ltr' && r.gotoDir.mFirst);
  await press('3'); await press('RIGHT'); await press('1'); await press('5'); await p.waitForTimeout(100);
  r.gotoPreview = await ev(() => ({ p: document.querySelector('.te-preview').textContent, mark: document.querySelector('.te-mark').style.display, osdTip: document.querySelector('.osd-bar-tip').textContent }));
  check('gotoPreview', r.gotoPreview.p.indexOf('3:15 / 5:00') >= 0 && r.gotoPreview.mark === 'block' && r.gotoPreview.osdTip === '3:15');
  await shot('06-goto');
  await press('OK'); await p.waitForTimeout(800);
  check('gotoClosed', await ev(() => !document.querySelector('.te-box')));
  r.gotoPos = await pos();
  check('gotoSeeks', r.gotoPos >= 194 && r.gotoPos <= 198);
  // Out of range: 9 minutes in a 5-minute clip is refused and the dialog stays.
  await control('goto'); await p.waitForTimeout(200);
  check('gotoControlOpens', await ev(() => !!document.querySelector('.te-box')));
  await press('9'); await press('OK'); await p.waitForTimeout(200);
  r.gotoErr = await ev(() => document.querySelector('.te-box .pin-msg').textContent);
  check('gotoRejectsRange', r.gotoErr === await t('goto.err.range', { d: '5:00' }) && await ev(() => !!document.querySelector('.te-box')));
  await shot('07-goto-range');
  const pBack = await pos();
  // The keypad (remotes without digits): Down, then 1 and OK on the pad.
  await press('DOWN'); await press('OK'); await p.waitForTimeout(100);
  check('gotoKeypad', await ev(() => document.querySelectorAll('.te-field')[0].textContent === '1' && !!document.querySelector('.pin-key.focused')));
  // Back cancels: no seek, the preview mark goes away.
  await press('BACK'); await p.waitForTimeout(700);
  check('gotoBackCancels', await ev(() => !document.querySelector('.te-box') && document.querySelector('.osd-bar-tip').style.display === 'none') && Math.abs((await pos()) - pBack) <= 2);
  await leavePlayer();

  /* ---------- 7. Xtream series: episode list loaded on demand (provider responses stubbed in the page) ---------- */
  // A fake Xtream source whose stream URLs point at the fixture files (series/u/p/12.webm and 11.webm).
  await ev(() => {
    var a = ITV.app, src = { id: 'sX', type: 'xtream', name: 'X', server: 'http://localhost:8099/fx', user: 'u', pass: 'p' };
    a.sources.push(src);
    var series = { id: 'sX:s:500', sourceId: 'sX', pid: '500', kind: 'series', title: 'Xtream Show', group: 'Shows' };
    a.catalog.byId[series.id] = series; a.catalog.kinds.series.push(series);
    window.__xtCalls = 0;
    window.__getJson = ITV.sources.getJson;
    ITV.sources.getJson = function (url, cb) {
      if (!/action=get_series_info/.test(url)) return window.__getJson(url, cb);
      window.__xtCalls++;
      setTimeout(function () {
        cb(null, { info: { plot: 'Plot' }, seasons: [{ season_number: 1, name: '' }, { season_number: 2, name: '' }], episodes: {
          1: [{ id: 12, episode_num: 1, title: 'X One', container_extension: 'webm', info: { duration_secs: 300 } }],
          2: [{ id: 11, episode_num: 1, title: 'X Two', container_extension: 'webm', info: { duration_secs: 8 } }] } });
      }, 700);
    };
    a.openItem(series);
  });
  // The detail page loads the list through the shared app.loadSeriesInfo.
  check('xtDetailLoads', await until(() => document.querySelectorAll('.scr-detail .ep').length === 1 && window.__xtCalls === 1));
  await ev(() => ITV.app.play(ITV.app.catalog.get('sX:e:12'), { restart: true }));
  await playingState();
  check('xtPlays', (await ev(() => ITV.app.engine.item.id)) === 'sX:e:12');
  // Already loaded: the panel opens at once, no second request.
  await press('BLUE'); await p.waitForTimeout(200);
  check('xtPanel', await ev(() => window.__xtCalls === 1 && document.querySelectorAll('.ep-panel-seasons .btn').length === 2 && /X One/.test(document.querySelector('.ep-panel .epp-row.focused.playing').textContent)));
  await press('BACK');
  // A list that is not there (dropped by a refresh, say): the panel shows Loading, then the list.
  await ev(() => { var s = ITV.app.catalog.get('sX:s:500'); s.seasons = []; s._details = false; });
  await press('BLUE'); await p.waitForTimeout(150);
  r.xtLoading = await ev(() => document.querySelector('.ep-panel-body').textContent);
  check('xtPanelLoading', r.xtLoading === await t('common.loading'));
  await shot('08-xtream-loading');
  check('xtPanelLoaded', await until(() => window.__xtCalls === 2 && !!document.querySelector('.ep-panel .epp-row.focused.playing')));
  check('xtStillPlaying', (await ev(() => ITV.app.engine.state)) === 'playing');
  await press('BACK');
  // Next episode crosses into season 2 of the loaded list.
  await press('CH_UP');
  check('xtNext', await until(() => ITV.app.engine.item && ITV.app.engine.item.id === 'sX:e:11'));
  await leavePlayer();
  await ev(() => { ITV.sources.getJson = window.__getJson; var a = ITV.app; a.sources = a.sources.filter(function (s) { return s.id !== 'sX'; }); });
  if ((await ev(() => ITV.app.top().name)) === 'detail') await press('BACK');

  /* ---------- 8. a long season: the panel draws a window of rows, not the whole season ---------- */
  await ev(() => {
    var a = ITV.app, series = { id: 'sC:s:long', sourceId: 'sC', kind: 'series', title: 'Long Show', group: 'Shows', seasons: [] }, eps = [];
    for (var i = 0; i < 400; i++) eps.push({ id: 'sC:e:long' + i, sourceId: 'sC', kind: 'episode', seriesId: series.id, season: 1, episode: i + 1, title: 'Long ' + (i + 1), url: 'http://localhost:8099/fx/series/u/p/12.webm?l=' + i });
    series.seasons.push({ season: 1, name: '', episodes: eps });
    a.catalog.byId[series.id] = series; eps.forEach(function (e) { a.catalog.byId[e.id] = e; });
    a.play(eps[199], { restart: true });
  });
  await playingState();
  r.longOpenMs = await ev(() => { var t0 = performance.now(); ITV.app.dispatch('BLUE'); return Math.round((performance.now() - t0) * 10) / 10; });
  r.longRows = await ev(() => document.querySelectorAll('.ep-panel .epp-row').length);
  check('longWindowed', r.longRows > 0 && r.longRows <= 7 && await ev(() => /Long 200$/.test(document.querySelector('.ep-panel .epp-row.focused.playing .epp-title').textContent)));
  r.longPageMs = await ev(() => { var t0 = performance.now(); ITV.app.dispatch('CH_DOWN'); return Math.round((performance.now() - t0) * 10) / 10; });
  check('longPaged', (await ev(() => document.querySelectorAll('.ep-panel .epp-row').length)) <= 7 && await ev(() => /Long 206$/.test(document.querySelector('.ep-panel .epp-row.focused .epp-title').textContent)));
  await press('BACK');
  await leavePlayer();

  /* ---------- 10. review fixes: episode end, errors, Go to time and the controls row ---------- */
  const visibleAt = (sel) => ev(q => { var b = document.querySelector(q).getBoundingClientRect(), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!e && !!e.closest && !!e.closest(q); }, sel);
  // (a) The episode ends with the episodes panel open: the panel closes, "Up next" is on top and has the keys.
  await ev(() => { ITV.app.lib.data.prefs.autoNextSec = 3; });
  await ev(id => ITV.app.play(ITV.app.catalog.get(id), { restart: true }), await epId(1, 1));
  await playingState();
  await press('BLUE'); await p.waitForTimeout(200);
  check('endPanelOpen', await ev(() => !/hidden/.test(document.querySelector('.ep-panel').className)));
  await ev(() => ITV.app.engine.seekTo(ITV.app.engine.duration() - 1.2));
  check('endNextShown', await until(() => !/hidden/.test(document.querySelector('.next-box').className), null, 6000));
  r.endPanel = await ev(() => document.querySelector('.ep-panel').className);
  check('endPanelClosed', /hidden/.test(r.endPanel) && await visibleAt('.next-box') && await visibleAt('.next-box .btn.focused'));
  await shot('10-end-with-panel');
  // The countdown runs in view and plays S01E02; Back on the box would have closed it (keys reach it).
  check('endAutoNext', await until(() => ITV.app.engine.item && ITV.app.engine.item.season === 1 && ITV.app.engine.item.episode === 2, null, 6000));
  await playingState();
  // (b) Go to time open when the episode ends: it closes with its preview; nothing carries over to S01E02.
  await press('GREEN'); await press('1'); await p.waitForTimeout(100);
  check('gotoPreviewBeforeEnd', await ev(() => document.querySelector('.osd-bar-tip').textContent === '1:00'));
  await ev(() => ITV.app.engine.seekTo(ITV.app.engine.duration() - 1.2));
  check('gotoClosedAtEnd', await until(() => !document.querySelector('.te-box') && !/hidden/.test(document.querySelector('.next-box').className), null, 6000));
  check('gotoNextBoxHasKeys', await visibleAt('.next-box .btn.focused'));
  check('gotoNextPlays', await until(() => ITV.app.engine.item && ITV.app.engine.item.season === 1 && ITV.app.engine.item.episode === 3, null, 6000));
  await playingState();
  r.afterGoto = await ev(() => ({ te: !!document.querySelector('.te-box'), tip: document.querySelector('.osd-bar-tip').style.display }));
  check('gotoNothingCarried', !r.afterGoto.te && r.afterGoto.tip === 'none');
  await p.waitForTimeout(5600);
  check('osdHidesAfterGoto', await ev(() => !/show/.test(document.querySelector('.osd').className)));
  await ev(() => { ITV.app.lib.data.prefs.autoNextSec = 10; });
  // (c) Seek keys over playing video leave an unfocused controls row alone (no rebuild per press).
  await press('RIGHT'); await p.waitForTimeout(800);
  r.rowMutations = await ev(() => new Promise(function (res) {
    var n = 0, mo = new MutationObserver(function (l) { n += l.length; });
    mo.observe(document.querySelector('.osd-buttons'), { childList: true, subtree: true, characterData: true });
    var k = 0, id = setInterval(function () { ITV.app.dispatch(k % 2 ? 'LEFT' : 'RIGHT'); if (++k >= 6) { clearInterval(id); setTimeout(function () { mo.disconnect(); res(n); }, 50); } }, 60);
  }));
  check('seekNoRowRebuild', r.rowMutations === 0);
  await p.waitForTimeout(800);
  // (d) The OSD clock is not redrawn while the episodes panel covers it, and is again once it closes.
  await press('BLUE'); await p.waitForTimeout(200);
  const tc0 = await ev(() => document.querySelector('.osd-tcur').textContent);
  await p.waitForTimeout(2200);
  check('panelNoOsdRedraw', (await ev(() => document.querySelector('.osd-tcur').textContent)) === tc0 && (await ev(() => ITV.app.engine.state)) === 'playing');
  await press('BACK'); await press('RIGHT'); await p.waitForTimeout(800);
  check('osdRedrawAfterPanel', (await ev(() => document.querySelector('.osd-tcur').textContent)) !== tc0);
  await leavePlayer();
  // (e) Previous Episode reaching the first episode: focus rests on play / pause, a second OK stays put.
  await ev(id => ITV.app.play(ITV.app.catalog.get(id), { restart: true }), await epId(1, 2));
  await playingState();
  await control('prev');
  check('prevToFirst', await until(() => ITV.app.engine.item && ITV.app.engine.item.season === 1 && ITV.app.engine.item.episode === 1));
  await playingState(); await p.waitForTimeout(300);
  r.focusAfterPrev = await ev(() => { var f = document.querySelector('.osd-buttons .btn.focused'); return f ? f.getAttribute('data-act') : null; });
  check('prevFocusPlayPause', r.focusAfterPrev === 'playpause');
  await press('OK'); await p.waitForTimeout(500);
  check('secondOkStays', (await playing()) === '1-1' && (await ev(() => ITV.app.engine.state)) === 'paused');
  await press('OK'); await p.waitForTimeout(300);
  // Fast forward hides while the next episode loads and comes back: focus returns to it.
  await press(END); await press(END); await p.waitForTimeout(100);
  check('ffFocused', await ev(() => !!document.querySelector('.osd-buttons .btn.focused[data-act="ff"]')));
  r.ffWhileLoading = await ev(() => {
    var E = ITV.app.engine, seekable = E.seekable, fa = function () { var f = document.querySelector('.osd-buttons .btn.focused'); return f ? f.getAttribute('data-act') : null; };
    E.seekable = function () { return false; }; E.emit('state'); var during = fa();
    delete E.seekable; E.emit('state'); return { during: during, after: fa(), restored: E.seekable === seekable };
  });
  check('ffFocusReturns', r.ffWhileLoading.during === 'playpause' && r.ffWhileLoading.after === 'ff' && r.ffWhileLoading.restored);
  await press('BACK'); await p.waitForTimeout(200);
  // (f) A long video: Go to time shows hours (stubbed length: the fixture clips are 5 minutes).
  await ev(() => { var E = ITV.app.engine; window.__dur = E.duration; E.duration = function () { return 7200; }; });
  await press('GREEN'); await p.waitForTimeout(150);
  check('hoursFields', await ev(() => document.querySelectorAll('.te-field').length === 3 && document.querySelector('.te-field.focused') === document.querySelectorAll('.te-field')[1]));
  await press('4'); await press('5'); await p.waitForTimeout(80);
  r.hoursPreview1 = await ev(() => ({ p: document.querySelector('.te-preview').textContent, f: document.querySelector('.te-field.focused') === document.querySelectorAll('.te-field')[2] }));
  check('hoursMinutes', r.hoursPreview1.p.indexOf('45:00 / 2:00:00') >= 0 && r.hoursPreview1.f);
  await press('LEFT'); await press('LEFT'); await press('1'); await p.waitForTimeout(80);
  r.hoursPreview2 = await ev(() => ({ p: document.querySelector('.te-preview').textContent, f: document.querySelector('.te-field.focused') === document.querySelectorAll('.te-field')[0] }));
  check('hoursOneDigitStays', r.hoursPreview2.p.indexOf('1:00:00 / 2:00:00') >= 0 && r.hoursPreview2.f);
  await press('2'); await p.waitForTimeout(80);
  check('hoursTwoDigitsMoveOn', await ev(() => document.querySelector('.te-field.focused') === document.querySelectorAll('.te-field')[1] && document.querySelectorAll('.te-field')[0].textContent === '12'));
  await press('OK'); await p.waitForTimeout(150);
  check('hoursRange', (await ev(() => document.querySelector('.te-box .pin-msg').textContent)) === await t('goto.err.range', { d: '2:00:00' }));
  await shot('11-goto-hours');
  // Red deletes: the focused minutes field empties.
  await press('r'); await p.waitForTimeout(80);
  check('gotoRedDeletes', await ev(() => document.querySelectorAll('.te-field')[1].textContent === '--'));
  await press('BACK'); await p.waitForTimeout(150);
  await ev(() => { delete ITV.app.engine.duration; delete window.__dur; });
  // Minute only from 0:xx: the seconds become 00 (no stale seconds).
  await ev(() => ITV.app.engine.seekTo(47)); await p.waitForTimeout(600);
  await press('GREEN'); await press('2'); await p.waitForTimeout(80);
  check('gotoMinuteClearsSeconds', (await ev(() => document.querySelector('.te-preview').textContent)).indexOf('2:00 / 5:00') >= 0);
  await press('OK'); await p.waitForTimeout(800);
  r.minutePos = await pos();
  check('gotoMinuteSeeks', r.minutePos >= 119 && r.minutePos <= 123);
  await leavePlayer();
  // (g) A film that ends with Go to time open leaves the player (the dialog and its preview go too).
  await ev(() => ITV.app.play(ITV.app.catalog.kinds.movie[0], { restart: true }));
  await playingState();
  await press('GREEN'); await press('1'); await p.waitForTimeout(100);
  await ev(() => ITV.app.engine.seekTo(ITV.app.engine.duration() - 1.2));
  check('filmEndLeaves', await until(() => ITV.app.top().name !== 'player' && !document.querySelector('.te-box'), null, 6000));
  // (h) An episode that fails with the panel open: the error box is on top and CH+ moves on.
  await ev(id => { var e = ITV.app.catalog.get(id); window.__url = e.url; e.url = 'http://localhost:8099/fx/missing-episode.webm'; ITV.app.engine.o.backoffBaseMs = 200; }, await epId(1, 2));
  await ev(id => ITV.app.play(ITV.app.catalog.get(id), { restart: true }), await epId(1, 2));
  await p.waitForTimeout(150);
  await press('BLUE');
  check('errorShown', await until(() => !/hidden/.test(document.querySelector('.player-error').className), null, 12000));
  check('errorPanelClosed', await ev(() => /hidden/.test(document.querySelector('.ep-panel').className)) && await visibleAt('.player-error') && await visibleAt('.player-error .btn.focused'));
  await shot('12-error-with-panel');
  await press('CH_UP');
  check('errorChUp', await until(() => ITV.app.engine.item && ITV.app.engine.item.season === 1 && ITV.app.engine.item.episode === 3 && /hidden/.test(document.querySelector('.player-error').className)));
  await playingState();
  await ev(id => { ITV.app.catalog.get(id).url = window.__url; delete window.__url; }, await epId(1, 2));
  await leavePlayer();

  /* ---------- 9. films and live channels ---------- */
  await ev(() => ITV.app.play(ITV.app.catalog.kinds.movie[0], { restart: true }));
  await playingState();
  r.filmHints = await ev(() => document.querySelectorAll('.osd-hints .hint').length);
  await press('UP');
  r.filmActs = await acts();
  check('filmControls', r.filmHints === 4 && r.filmActs.indexOf('episodes') < 0 && r.filmActs.indexOf('next') < 0 && r.filmActs.indexOf('prev') < 0 && r.filmActs.indexOf('goto') >= 0 && r.filmActs.indexOf('ff') >= 0);
  await press('BACK');
  // A film's NEXT key fast-forwards (seeking), Blue does nothing.
  const f0 = await pos();
  await press('NEXT'); await p.waitForTimeout(1000);
  check('filmNextSkips', (await pos()) - f0 >= 9);
  await press('BLUE'); await p.waitForTimeout(150);
  check('filmNoPanel', await ev(() => /hidden/.test(document.querySelector('.ep-panel').className)));
  // Cinema mode: Red dims the OSD around the picture and is remembered; the focused control
  // stays at full strength; Red again turns it off. (Detail page and live Red: unit tests.)
  await press('RED');
  check('cinemaOn', await ev(() => /\bcinema\b/.test(document.querySelector('.scr-player').className)
    && !/hidden/.test(document.querySelector('.scr-player .cinema-badge').className)
    && ITV.app.lib.pref('cinemaMode') === true));
  await press('UP'); await p.waitForTimeout(200);
  check('cinemaFocusFull', await ev(() => {
    var f = document.querySelector('.osd-buttons .btn.focused'), o = document.querySelector('.osd-buttons .btn:not(.focused)');
    return !!f && !!o && getComputedStyle(f).opacity === '1' && parseFloat(getComputedStyle(o).opacity) < 0.5;
  }));
  await press('RED');
  check('cinemaOff', await ev(() => !/\bcinema\b/.test(document.querySelector('.scr-player').className)
    && /hidden/.test(document.querySelector('.scr-player .cinema-badge').className)
    && ITV.app.lib.pref('cinemaMode') === false));
  await leavePlayer();
  await ev(() => ITV.app.play(ITV.app.catalog.kinds.live[0]));
  await playingState();
  await press('FF'); await p.waitForTimeout(150);
  check('liveNoSkip', await ev(() => !/show/.test(document.querySelector('.osd-skip').className) && ITV.app.engine.live));
  await press('OK'); await p.waitForTimeout(150);
  r.liveActs = await acts();
  check('liveNoVodControls', ['rw', 'ff', 'goto', 'episodes', 'playpause'].every(a => r.liveActs.indexOf(a) < 0));
  await leavePlayer();

  r.errors = errors;
  check('noPageErrors', errors.length === 0);
  console.log(JSON.stringify(r, null, 1));
  console.log(fail.length ? 'FAILED: ' + fail.join(', ') : 'all player-controls checks passed (' + lang + ')');
  await b.close();
  process.exit(fail.length ? 1 : 0);
})().catch(function (e) { console.error(e); console.error(JSON.stringify(r)); console.error('FAILED (exception) after: ' + fail.join(', ')); process.exit(1); });

function ITV_EP(lang, s, e) { return lang === 'ar' ? 'م' + s + ' ح' + e : 'S' + s + ' E' + e; }
