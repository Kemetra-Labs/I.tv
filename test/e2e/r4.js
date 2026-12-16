// Round 4 checks in desktop Chromium: offline -> waiting for the network -> online recovery (player and
// Live TV preview), switch source on a channel with a backup URL, stream info (WebM resolution),
// playback and subtitle settings that persist, SRT subtitles converted to WebVTT with timing shifts,
// and the error box for a file the browser cannot play.
// Not TV evidence: desktop Chromium plays WebM only, and its offline mode is an emulation.
// Usage: cp test/e2e/r4.m3u test/e2e/r4.srt <fixtures>/; cp test/e2e/r4-junk.mp4 <fixtures>/movie/u/p/; then start
// node test/e2e/serve.js <fixtures> &  then  node test/e2e/r4.js [en|ar]
const { chromium } = require('playwright');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape', INFO: 'i' };
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const shots = process.env.SHOTS || require('os').tmpdir();
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
  const p = await ctx.newPage();
  const errors = [], r = {}, fail = [];
  p.on('pageerror', e => errors.push(e.message));
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(140); } };
  const ev = (f, a) => p.evaluate(f, a);
  const check = (name, ok) => { r[name] = ok; if (!ok) fail.push(name); };
  const END = lang === 'ar' ? 'LEFT' : 'RIGHT';
  const until = async (f, a, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(f, a)) return true; await p.waitForTimeout(150); } return false; };
  // Focus the player control whose label starts with `label` and press OK.
  const control = async (label) => {
    // Controls open with OK on live TV (Up/Down zap there) and with Up on films.
    if (!(await ev(() => !!document.querySelector('.osd-buttons .btn.focused')))) await press((await ev(() => ITV.app.engine.live)) ? 'OK' : 'UP');
    const at = await ev(l => Array.prototype.map.call(document.querySelectorAll('.osd-buttons .btn'), b => b.textContent).findIndex(x => x.indexOf(l) === 0), label);
    const cur = await ev(() => Array.prototype.indexOf.call(document.querySelectorAll('.osd-buttons .btn'), document.querySelector('.osd-buttons .btn.focused')));
    if (at < 0) return false;
    await press(at > cur ? END : (lang === 'ar' ? 'RIGHT' : 'LEFT'), Math.abs(at - cur));
    await press('OK');
    return true;
  };
  const leavePlayer = async () => { for (let i = 0; i < 3 && (await ev(() => ITV.app.top().name)) === 'player'; i++) await press('BACK'); };

  await p.goto('http://localhost:8099/');
  await ev(l => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 's4', type: 'm3u', name: 'R4', url: 'http://localhost:8099/fx/r4.m3u' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: l, preview: false, tipsSeen: true }));
  }, lang);
  await p.reload(); await p.waitForTimeout(1500);
  const t = (k, v) => ev(a => ITV.i18n.t(a[0], a[1]), [k, v]);

  /* 1. Capabilities report (honest answers from canPlayType) */
  r.caps = await ev(() => ITV.caps.probe());
  check('capsReported', r.caps.types.webm === 'probably' || r.caps.types.webm === 'maybe');
  check('capsNoAvplay', r.caps.avplay === false);

  /* 2. Switch source on a channel with a backup URL */
  check('altsFromDuplicates', await ev(() => { var c = ITV.app.catalog.kinds.live.filter(x => x.title === 'Backup Channel')[0]; return !!(c && c.alts && c.alts.length === 1); }));
  await ev(() => { var a = ITV.app; a.play(a.catalog.kinds.live.filter(x => x.title === 'Backup Channel')[0]); });
  check('livePlays', await until(() => ITV.app.engine.state === 'playing'));
  r.srcLine = await ev(() => document.querySelector('.osd-src').textContent);
  check('sourceLine', r.srcLine === await t('player.source', { n: 1, m: 2 }));
  const sess = await ev(() => ITV.app.engine.session);
  check('switchControl', await control(await t('player.switchSource')));
  r.afterSwitch = await ev(() => ({ idx: ITV.app.engine.urlIdx, sw: ITV.app.engine.switching, status: document.querySelector('.osd-status').textContent }));
  check('switchedIndex', r.afterSwitch.idx === 1);
  check('switchPlays', await until(() => ITV.app.engine.state === 'playing' && !ITV.app.engine.switching));
  check('switchNewSession', (await ev(() => ITV.app.engine.session)) > sess);
  check('oneVideoSource', await ev(() => document.querySelectorAll('video').length === 1 && /clip\.webm\?src=2$/.test(document.querySelector('video').currentSrc)));
  check('sourceLine2', (await ev(() => document.querySelector('.osd-src').textContent)) === await t('player.source', { n: 2, m: 2 }));
  // A channel without backups shows neither the line nor the control.
  await ev(() => { var a = ITV.app; a.play(a.catalog.kinds.live.filter(x => x.title === 'Plain Channel')[0]); });
  await until(() => ITV.app.engine.state === 'playing');
  await press('OK');
  check('noSwitchWithoutAlts', await ev(l => document.querySelector('.osd-src').textContent === '' && !Array.prototype.some.call(document.querySelectorAll('.osd-buttons .btn'), b => b.textContent === l), await t('player.switchSource')));
  // The row slides so the focused control is always on screen, even past the edge.
  const inView = () => ev(() => { var r = document.querySelector('.osd-buttons .btn.focused').getBoundingClientRect(); return r.left >= 0 && r.right <= 1920; });
  await press(END, 14);
  check('lastControlInView', await inView());
  await p.screenshot({ path: shots + '/r4-' + lang + '-controls-end.png' });
  await press(lang === 'ar' ? 'RIGHT' : 'LEFT', 14);
  check('firstControlInView', await inView());
  await p.screenshot({ path: shots + '/r4-' + lang + '-controls.png' });
  await press('BACK');

  /* 3. Offline -> waiting -> online recovery, without spending retries */
  const plain = 'Plain Channel';
  await ctx.setOffline(true); await p.waitForTimeout(200);
  r.onlineFlag = await ev(() => navigator.onLine);
  await ev(n => { var a = ITV.app; a.engine.stop(); a.play(a.catalog.kinds.live.filter(x => x.title === n)[0]); }, plain);
  await p.waitForTimeout(400);
  r.offline = await ev(() => ({ state: ITV.app.engine.state, status: document.querySelector('.osd-status').textContent, spinner: /show/.test(document.querySelector('.player-spinner').className), attempt: ITV.app.engine.attempt, diag: ITV.app.engine.lastDiag }));
  check('waitingState', r.offline.state === 'offline');
  check('waitingShown', r.offline.status === await t('player.waitingNetwork') && r.offline.spinner);
  check('noRetrySpent', r.offline.attempt === 0);
  check('diagOffline', r.offline.diag && r.offline.diag.cls === 'offline' && r.offline.diag.action === 'wait-network' && !/http|\/\//.test(JSON.stringify(r.offline.diag)));
  await p.screenshot({ path: shots + '/r4-' + lang + '-offline.png' });
  await p.waitForTimeout(1500);
  check('stillWaiting', (await ev(() => ITV.app.engine.state)) === 'offline');
  await ctx.setOffline(false);
  check('recoversOnline', await until(() => ITV.app.engine.state === 'playing'));
  r.recovered = await ev(() => ({ attempt: ITV.app.engine.attempt, status: document.querySelector('.osd-status').textContent }));
  check('statusClearedAfter', r.recovered.status === '');
  // Total wait is capped: a short cap ends in the offline error with a clear message.
  await ev(() => ITV.app.engine.setOptions({ offlineWaitMs: 1200 }));
  await ctx.setOffline(true);
  await ev(n => { var a = ITV.app; a.engine.stop(); a.play(a.catalog.kinds.live.filter(x => x.title === n)[0]); }, plain);
  check('cappedWaitFails', await until(() => ITV.app.engine.state === 'error', null, 5000));
  r.offlineErr = await ev(() => ({ msg: document.querySelector('.player-error-msg').textContent, cls: ITV.app.engine.error }));
  check('offlineMessage', r.offlineErr.cls === 'offline' && r.offlineErr.msg === await t('err.offline'));
  await ctx.setOffline(false);
  await ev(() => ITV.app.engine.setOptions({ offlineWaitMs: 120000 }));
  await press('BACK'); await leavePlayer();

  /* 3b. Live TV preview shows the same waiting state */
  await ctx.setOffline(true);
  await ev(() => { ITV.app.lib.setPref('preview', true); ITV.app.go('live'); });
  await p.waitForTimeout(1500);
  r.previewMsg = await ev(() => document.querySelector('.live-preview-msg').textContent);
  check('previewWaiting', r.previewMsg === await t('player.waitingNetwork'));
  await ctx.setOffline(false);
  check('previewRecovers', await until(() => ITV.app.engine.state === 'playing' && document.querySelector('.live-preview-msg').textContent === ''));
  await ev(() => { ITV.app.lib.setPref('preview', false); ITV.app.engine.stop(); ITV.app.go('home'); });
  await p.waitForTimeout(300);

  /* 4. Stream info shows the WebM resolution (320x180 test clip) */
  await ev(() => { var a = ITV.app; a.play(a.catalog.kinds.movie.filter(m => /Long/.test(m.title))[0], { restart: true }); });
  await until(() => ITV.app.engine.state === 'playing');
  await p.waitForTimeout(500);
  check('infoControl', await control(await t('player.streamInfo')));
  await p.waitForTimeout(200);
  r.info = await ev(() => Array.prototype.map.call(document.querySelectorAll('.modal .mitem-label'), x => x.textContent));
  check('infoResolution', r.info.some(x => x.indexOf('320×180') >= 0));
  check('infoFormat', r.info.some(x => /WebM/.test(x)));
  check('infoNoUrl', !r.info.some(x => /http|\/\//.test(x)));
  await p.screenshot({ path: shots + '/r4-' + lang + '-streaminfo.png' });
  await press('BACK');

  /* 5. SRT subtitles become WebVTT; timing shifts the cues (HTML5 only) */
  check('srtAdded', await ev(() => ITV.app.engine.a.addExternalSubtitle('http://localhost:8099/fx/r4.srt', 'en')));
  check('srtTrack', await until(() => ITV.app.engine.textTracks().length === 1));
  await ev(() => ITV.app.engine.selectText(ITV.app.engine.textTracks()[0].index));
  check('cuesLoaded', await until(() => { var tt = document.querySelector('video').textTracks[0]; return tt && tt.cues && tt.cues.length === 2; }));
  r.cue0 = await ev(() => { var c = document.querySelector('video').textTracks[0].cues[0]; return { s: c.startTime, e: c.endTime, text: c.text }; });
  check('srtConverted', r.cue0.s === 0 && r.cue0.e === 100 && r.cue0.text === 'First <i>line</i>');
  check('delayOffered', await ev(() => ITV.app.engine.canSubtitleDelay()));
  // Through the menu: Subtitles > Subtitle timing > Later, twice.
  check('subsControl', await control(await t('player.subtitles')));
  await p.waitForTimeout(150);
  const timingAt = await ev(l => Array.prototype.map.call(document.querySelectorAll('.modal .mitem-label'), x => x.textContent).findIndex(x => x.indexOf(l) === 0), await t('player.subTiming'));
  check('timingInMenu', timingAt > 0);
  await press('DOWN', timingAt); await press('OK'); await p.waitForTimeout(150);
  await press('DOWN'); await press('OK'); await p.waitForTimeout(150); await press('OK'); await p.waitForTimeout(150);
  r.timingTitle = await ev(() => document.querySelector('.modal .modal-title').textContent);
  await p.screenshot({ path: shots + '/r4-' + lang + '-timing.png' });
  await press('BACK');
  r.cueShifted = await ev(() => { var c = document.querySelector('video').textTracks[0].cues; return [c[0].startTime, c[0].endTime, c[1].startTime, ITV.app.engine.subDelay]; });
  check('cuesShifted', r.cueShifted[0] === 1 && r.cueShifted[1] === 101 && r.cueShifted[2] === 101 && r.cueShifted[3] === 1);
  await ev(() => ITV.app.engine.setSubtitleDelay(-0.5));
  check('cuesShiftBack', await ev(() => document.querySelector('video').textTracks[0].cues[1].startTime === 99.5));
  await leavePlayer();

  /* 6. Error box for a file the browser cannot play */
  await ev(() => { ITV.app.engine.setOptions({ backoffBaseMs: 100 }); var a = ITV.app; a.play(a.catalog.kinds.movie.filter(m => /Junk/.test(m.title))[0], { restart: true }); });
  check('junkFails', await until(() => ITV.app.engine.state === 'error', null, 10000));
  r.junk = await ev(() => ({ msg: document.querySelector('.player-error-msg').textContent, diag: ITV.app.engine.lastDiag || {}, state: ITV.app.engine.state, top: ITV.app.top().name }));
  r.junk.diag.raw = r.junk.diag.raw || {};
  check('junkClass', r.junk.diag.cls === 'unsupported' && r.junk.diag.format === 'mp4' && r.junk.diag.action === 'fail');
  check('junkRaw', r.junk.diag.raw.mediaError === 4 && typeof r.junk.diag.raw.readyState === 'number' && typeof r.junk.diag.raw.networkState === 'number');
  // Chromium reports "not supported" before any metadata, which a dead link also does: the generic
  // message (format or expired link) is shown rather than a claim about the format.
  check('junkMessage', r.junk.msg === await t('err.unsupported'));
  await p.screenshot({ path: shots + '/r4-' + lang + '-error.png' });
  await press('BACK'); await leavePlayer();

  /* 7. Settings persist: reconnect attempts, start timeout, subtitle look */
  await ev(() => ITV.app.go('settings')); await p.waitForTimeout(300);
  await press('DOWN'); await press(END); // Playback rows
  const rowAt = async (label) => ev(l => Array.prototype.map.call(document.querySelectorAll('.set-rows .set-label'), x => x.textContent).indexOf(l), label);
  const pick = async (label, times) => {
    const at = await rowAt(label), cur = await ev(() => Array.prototype.indexOf.call(document.querySelectorAll('.set-rows .vrow'), document.querySelector('.set-rows .vrow.focused')));
    if (at < 0) return false;
    await press(at > cur ? 'DOWN' : 'UP', Math.abs(at - cur)); await press('OK', times || 1); return true;
  };
  check('retriesRow', await pick(await t('set.retries')));            // 5 -> 8
  check('retriesApplied', (await ev(() => ITV.app.engine.o.liveAttempts)) === 8);
  check('timeoutRow', await pick(await t('set.startTimeout')));        // 20 -> 30 s
  check('timeoutApplied', (await ev(() => ITV.app.engine.o.startTimeoutMs)) === 30000);
  check('subSizeRow', await pick(await t('set.subSize')));             // m -> l
  check('subColorRow', await pick(await t('set.subColor')));           // white -> yellow
  check('subBgRow', await pick(await t('set.subBg')));                 // shadow -> box
  check('subPosRow', await pick(await t('set.subPos')));               // bottom -> raised
  await p.screenshot({ path: shots + '/r4-' + lang + '-settings.png' });
  r.cueCss = await ev(() => Array.prototype.map.call(document.querySelectorAll('style'), s => s.textContent).join(' '));
  check('cueCssApplied', /video::cue/.test(r.cueCss) && /130%/.test(r.cueCss));
  await p.reload(); await p.waitForTimeout(1500);
  r.persisted = await ev(() => { var pr = JSON.parse(localStorage.getItem('itv.p.default.prefs')); return { r: pr.liveRetries, s: pr.startTimeoutSec, sz: pr.subSize, c: pr.subColor, bg: pr.subBg, pos: pr.subPos, eng: ITV.app.engine.o.liveAttempts }; });
  // The player (created on first use) draws its own subtitle line with the saved look.
  await ev(() => { var a = ITV.app; a.play(a.catalog.kinds.movie.filter(m => /Long/.test(m.title))[0], { restart: true }); });
  await p.waitForTimeout(800);
  r.persisted.cls = await ev(() => document.querySelector('.player-subs').className);
  await leavePlayer();
  check('settingsPersist', r.persisted.r === 8 && r.persisted.s === 30 && r.persisted.sz === 'l' && r.persisted.c === 'yellow' && r.persisted.bg === 'box' && r.persisted.pos === 'raised');
  check('engineAfterReload', r.persisted.eng === 8);
  check('lineClassAfterReload', r.persisted.cls === 'player-subs sub-l sub-yellow sub-bg-box sub-raised');
  // About shows what the platform reports.
  await ev(() => ITV.app.go('settings')); await p.waitForTimeout(200);
  await press('DOWN', 7); await p.waitForTimeout(200);
  r.aboutCaps = await ev(l => { var rows = document.querySelectorAll('.set-rows .set-row'); for (var i = 0; i < rows.length; i++) if (rows[i].querySelector('.set-label').textContent === l) return (rows[i].querySelector('.set-note') || {}).textContent; return null; }, await t('set.caps'));
  check('aboutCaps', !!r.aboutCaps && /WebM/.test(r.aboutCaps));
  await p.screenshot({ path: shots + '/r4-' + lang + '-about.png' });

  r.errors = errors;
  r.fail = fail;
  console.log(JSON.stringify(r, null, 1));
  await b.close();
  if (fail.length || errors.length) process.exit(1);
})().catch(function (e) { console.error(e); process.exit(1); });
