// Council round 3 checks in desktop Chromium: profiles and Kids, own channel numbers, favorites-only
// channel list, live pause and rewind (archive channels), loading outlines, text size, screensaver,
// "Still watching?" and remote tips.
// Usage: node test/e2e/serve.js <fixtures> &  then  node test/e2e/council-r3.js [en|ar]
const { chromium } = require('playwright');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape', CH_UP: 'PageUp', CH_DOWN: 'PageDown', RED: 'r', GREEN: 'g', YELLOW: 'y', BLUE: 'b', INFO: 'i' };
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const shots = process.env.SHOTS || require('os').tmpdir();
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [], r = {}, fail = [];
  p.on('pageerror', e => errors.push(e.message));
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(140); } };
  const ev = (f, a) => p.evaluate(f, a);
  const check = (name, ok) => { r[name] = ok; if (!ok) fail.push(name); };
  const top = () => ev(() => ITV.app.top().name);
  const START = lang === 'ar' ? 'RIGHT' : 'LEFT', END = lang === 'ar' ? 'LEFT' : 'RIGHT';
  await p.goto('http://localhost:8099/');
  await ev(l => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 'sT', type: 'm3u', name: 'Test', url: 'http://localhost:8099/fx/playlist.m3u', epgUrl: 'http://localhost:8099/fx/guide.xml' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: l, preview: false, tipsSeen: true }));
  }, lang);
  await p.reload();
  // Loading outlines show while the saved catalog is read (the first start has none: it loads from the network).
  r.outlinesEarly = await ev(() => !!document.querySelector('.scr-home .skeleton:not(.hidden)') || ITV.app.catalog.count() > 0);
  await p.waitForTimeout(2500);
  check('outlinesGone', await ev(() => !document.querySelector('.scr-home .skeleton:not(.hidden)')));

  /* Profiles */
  await ev(() => ITV.app.go('profiles')); await p.waitForTimeout(300);
  check('pickerShowsAdd', await ev(() => document.querySelectorAll('.prof-tile').length === 2));
  await press(END); await press('OK'); await p.waitForTimeout(300); // "Add profile"
  check('editOpens', (await top()) === 'profileEdit');
  await ev(() => { var s = ITV.app.screens.profileEdit; }); // keyboard: type "Sam" through key presses
  await press('OK'); await press(END); await press('OK'); // a couple of letters from the on-screen keyboard
  r.typedName = await ev(() => document.querySelector('.prof-field').textContent);
  check('nameTyped', r.typedName.length === 2);
  for (let i = 0; i < 8; i++) await press('DOWN');
  await press('OK'); // Kids: On
  check('kidsToggled', await ev(() => /:\s*(On|مفعّل|تشغيل)/.test(document.querySelector('.prof-buttons .btn').textContent) || document.querySelector('.prof-buttons .btn').textContent.indexOf(ITV.i18n.t('common.on')) >= 0));
  await p.screenshot({ path: shots + '/r3-' + lang + '-profile-edit.png' });
  await press(END); await press('OK'); await p.waitForTimeout(300); // Save
  check('kidsSaved', await ev(() => ITV.library.profiles.list(ITV.app.store).filter(function (x) { return x.kids; }).length === 1));
  check('pinOffered', await ev(() => !!document.querySelector('.modal')));
  await press('BACK');
  check('backToPicker', (await top()) === 'profiles');
  check('pickerHasKids', await ev(() => document.querySelectorAll('.prof-tile').length === 3 && !!document.querySelector('.prof-kids')));
  await p.screenshot({ path: shots + '/r3-' + lang + '-profiles.png' });
  // Switch to the Kids profile: I.tv reloads into it and does not ask again in this session.
  await ev(() => ITV.app.lib.setPin('1234'));
  // Focus stays on the same place, which now holds the new Kids profile.
  check('focusOnNew', await ev(() => !!document.querySelector('.prof-tile.focused .prof-kids')));
  await press('OK');
  await p.waitForTimeout(3000);
  r.afterSwitch = await ev(() => ({ top: ITV.app.top().name, kids: ITV.app.isKids(), live: ITV.app.visibleLive().length, all: ITV.app.catalog.kinds.live.length }));
  check('switchedToKids', r.afterSwitch.kids && r.afterSwitch.top === 'home');
  check('kidsSeeOnlyKids', r.afterSwitch.live > 0 && r.afterSwitch.live < r.afterSwitch.all &&
    await ev(() => ITV.app.visibleLive().every(function (c) { return c.topics.indexOf('kids') >= 0; })));
  // History from before the profile became Kids (or in categories hidden since) must not lead to suggestions.
  r.blockedHistory = await ev(() => { var a = ITV.app, m = a.catalog.kinds.movie.filter(function (x) { return a.isBlocked(x); }).slice(0, 3); m.forEach(function (x) { a.lib.addHistory(x); }); a.refreshScreens(); return m.length; });
  await p.waitForTimeout(300);
  r.kidsSuggest = await ev(() => {
    var a = ITV.app, bad = {}, rows = document.querySelectorAll('.scr-home .row'), n = 0;
    a.catalog.kinds.movie.concat(a.catalog.kinds.series).forEach(function (x) { if (a.isBlocked(x)) bad[x.title] = 1; });
    Array.prototype.forEach.call(rows, function (row) {
      Array.prototype.forEach.call(row.querySelectorAll('.card'), function (c) { var tt = c.querySelector('.card-title'); if (tt && bad[tt.textContent]) n++; });
    });
    return n;
  });
  r.kidsRows = await ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-home .row-title'), function (x) { return x.textContent; }).join(' / '));
  check('kidsHomeHasNoBlockedTitles', r.blockedHistory === 3 && r.kidsSuggest === 0);
  await ev(() => ITV.app.go('settings')); await p.waitForTimeout(200);
  check('kidsSettingsNeedPin', await ev(() => !!document.querySelector('.pin-box') && ITV.app.top().name !== 'settings'));
  await press('BACK');
  // Leaving the Kids profile needs the PIN too.
  await ev(() => { ITV.app.pinOkAt = 0; ITV.app.switchProfile('default'); }); await p.waitForTimeout(200);
  check('leaveKidsNeedsPin', await ev(() => !!document.querySelector('.pin-box')));
  await press('1'); await press('2'); await press('3'); await press('4');
  await p.waitForTimeout(3000);
  r.backMain = await ev(() => ({ kids: ITV.app.isKids(), top: ITV.app.top().name }));
  check('backToMain', !r.backMain.kids && r.backMain.top === 'home');
  check('railShowsProfile', await ev(() => Array.prototype.some.call(document.querySelectorAll('.rail-label'), function (e) { return e.textContent === ITV.app.profileName(ITV.app.profile); })));

  /* Own channel numbers and favorites-only list */
  // Fixture channels point nowhere; give them a playable clip so the player is not in its error state.
  await ev(() => { var a = ITV.app, l = a.visibleLive(); l.forEach(function (c) { c.url = 'http://localhost:8099/fx/clip.webm'; c.alts = []; }); a.lib.setPin(''); a.play(l[2], { context: l }); });
  await p.waitForTimeout(700);
  const playId = await ev(() => ITV.app.engine.item.id);
  // The channel that has 99 now takes the old number of the playing channel (a swap).
  const had99 = await ev(() => { var a = ITV.app, c = a.catalog.kinds.live.filter(function (x) { return x.num === 99; })[0]; return c ? { id: c.id, gets: a.engine.item.num } : null; });
  await press('OK'); await p.waitForTimeout(200);
  const btns = await ev(() => Array.prototype.map.call(document.querySelectorAll('.osd-buttons .btn'), e => e.textContent));
  const numIdx = btns.findIndex(x => x.indexOf(lang === 'ar' ? 'رقم القناة' : 'Channel number') === 0);
  check('numberButton', numIdx >= 0);
  await ev(i => { var s = ITV.app.top(); }, numIdx);
  for (let i = 0; i < numIdx; i++) await press(lang === 'ar' ? 'LEFT' : 'RIGHT');
  await press('OK'); await p.waitForTimeout(200);
  check('numberDialog', await ev(() => !!document.querySelector('.pin-digits')));
  await press('9'); await press('9'); await p.waitForTimeout(100);
  check('numberShowsDigits', await ev(() => document.querySelector('.pin-digits').textContent === '99'));
  await p.screenshot({ path: shots + '/r3-' + lang + '-channel-number.png' });
  // OK on the pad's last key submits.
  await ev(() => { for (var i = 0; i < 12; i++) ITV.ui.modalKey('RIGHT'); ITV.ui.modalKey('OK'); });
  await p.waitForTimeout(400);
  r.newNum = await ev(id => ITV.app.catalog.get(id).num, playId);
  check('numberApplied', r.newNum === 99);
  check('listFollowsNumber', await ev(id => { var l = ITV.app.catalog.kinds.live; return l[l.length - 1].id === id || l.filter(function (c) { return c.num > 99; }).length > 0; }, playId));
  check('numberSaved', await ev(() => ITV.app.lib.channelNumberCount()) === (had99 ? 2 : 1));
  if (had99) check('numberSwapped', await ev(h => ITV.app.catalog.get(h.id).num === h.gets, had99));
  await ev(() => ITV.app.resetChannelNumbers());
  check('numberReset', await ev(id => ITV.app.catalog.get(id).num !== 99, playId));
  await press('BACK'); await p.waitForTimeout(200);
  // Favorites-only list: Yellow in the channel list; picking one keeps zapping inside favorites.
  await ev(() => { var a = ITV.app, l = a.visibleLive(); [l[5], l[9], l[14]].forEach(function (c) { if (!a.lib.isFavorite(c.id)) a.lib.toggleFavorite(c.id); }); });
  await p.waitForTimeout(300);
  await press(START); await p.waitForTimeout(150);
  await press('YELLOW'); await p.waitForTimeout(150);
  r.favRows = await ev(() => document.querySelectorAll('.zap-row').length);
  check('favListShowsFavorites', r.favRows === 3);
  await p.screenshot({ path: shots + '/r3-' + lang + '-fav-list.png' });
  await press('DOWN'); await press('OK'); await p.waitForTimeout(500);
  const favPlaying = await ev(() => ITV.app.engine.item.id);
  await press('CH_UP'); await p.waitForTimeout(700);

  check('zapStaysInFavorites', await ev(() => ITV.app.lib.isFavorite(ITV.app.engine.item.id)) && (await ev(() => ITV.app.engine.item.id)) !== favPlaying);
  await ev(() => ITV.app.back()); await p.waitForTimeout(300);

  /* Live pause and rewind on an archive channel (provider faked as Xtream with catch-up) */
  r.ts = await ev(() => {
    var a = ITV.app, ch = a.visibleLive()[3];
    ch.catchupDays = 2; ch.pid = 77; ch.url = 'http://localhost:8099/fx/clip.webm';
    a.sourceOf = (function (orig) { return function (it) { return it === ch || it.catchupOf === ch.id ? { id: 'sX', type: 'xtream', server: 'http://localhost:8099', user: 'u', pass: 'p' } : orig(it); }; })(a.sourceOf);
    a.play(ch, { context: a.visibleLive() });
    return ch.id;
  });
  await p.waitForTimeout(700);
  // The provider drops a paused connection and the player reconnects to live by itself: the pause is
  // forgotten, so Play stays live instead of jumping into the archive.
  await ev(() => { var s = ITV.app.top(); s.key('PAUSE'); });
  await p.waitForTimeout(300);
  await ev(() => ITV.app.engine._handleError('network'));
  await p.waitForTimeout(3000);
  await ev(() => { var s = ITV.app.top(); s.key('PLAY'); });
  await p.waitForTimeout(300);
  r.afterReconnect = await ev(() => [ITV.app.engine.state, ITV.app.engine.item.kind]);
  check('reconnectForgetsPause', r.afterReconnect[1] === 'live');
  await ev(() => { var s = ITV.app.top(); s.key('PAUSE'); });
  await p.waitForTimeout(300);
  await ev(() => { var s = ITV.app.top(); s.key('PLAY'); });
  await p.waitForTimeout(500);
  r.tsItem = await ev(() => { var it = ITV.app.engine.item; return it && { kind: it.kind, live: it.liveOf && it.liveOf.id, url: /timeshift/.test(it.url) }; });
  check('pauseThenPlayUsesArchive', r.tsItem && r.tsItem.kind === 'catchup' && r.tsItem.live === r.ts && r.tsItem.url);
  await press('DOWN'); await p.waitForTimeout(200); // playback controls (OK pauses the archive)
  r.tsButtons = await ev(() => Array.prototype.map.call(document.querySelectorAll('.osd-buttons .btn'), e => e.textContent));
  check('backToLiveButton', r.tsButtons.some(x => x.indexOf(ITV_BACK(lang)) >= 0));
  await ev(() => { var s = ITV.app.top(); s.key('BACK'); s.key('CH_UP'); });
  await p.waitForTimeout(500);
  check('chUpReturnsToLive', await ev(id => ITV.app.engine.item.id === id, r.ts));
  await ev(() => { var s = ITV.app.top(); s.key('RW'); });
  await p.waitForTimeout(400);
  check('rewindUsesArchive', await ev(() => ITV.app.engine.item.kind === 'catchup'));
  await ev(() => ITV.app.back()); await p.waitForTimeout(300);

  /* Display: text size, screensaver, "Still watching?" */
  await ev(() => { ITV.app.lib.setPref('textSize', 'large'); ITV.app.applyTextSize(); });
  check('largeText', await ev(() => /text-large/.test(document.body.className) && parseFloat(getComputedStyle(document.querySelector('.row-title')).fontSize) === 38));
  await p.screenshot({ path: shots + '/r3-' + lang + '-large-text.png' });
  await ev(() => { ITV.app.lib.setPref('textSize', 'normal'); ITV.app.applyTextSize(); });
  await ev(() => { ITV.app.lastInput = Date.now() - 11 * 60000; ITV.app.checkIdle(); });
  check('saverShows', await ev(() => ITV.app.saverShown()));
  await p.screenshot({ path: shots + '/r3-' + lang + '-saver.png' });
  const before = await top();
  await press('DOWN');
  check('keyOnlyWakes', !(await ev(() => ITV.app.saverShown())) && (await top()) === before);
  // A stream playing outside the full-screen player (Live TV preview, guide corner) keeps the saver away.
  check('noSaverOverPreview', await ev(() => { var E = ITV.app.engine, s = E.state; E.state = 'playing'; ITV.app.lastInput = Date.now() - 11 * 60000; ITV.app.checkIdle(); var on = ITV.app.saverShown(); E.state = s; return !on; }));
  await ev(() => { var a = ITV.app, l = a.visibleLive(); a.play(l[1], { context: l }); });
  await p.waitForTimeout(500);
  await ev(() => { ITV.app.engine.state = 'playing'; ITV.app.lastInput = Date.now() - 5 * 3600000; ITV.app.checkIdle(); });
  check('stillAsks', await ev(() => !!document.querySelector('.modal') && !ITV.app.saverShown()));
  await p.screenshot({ path: shots + '/r3-' + lang + '-still.png' });
  await press('OK');
  check('stillKeep', await ev(() => !document.querySelector('.modal') && ITV.app.top().name === 'player'));
  // Back answers "keep watching" too.
  await ev(() => { ITV.app.engine.state = 'playing'; ITV.app.lastInput = Date.now() - 5 * 3600000; ITV.app.checkIdle(); });
  await press('BACK');
  check('stillBackKeeps', await ev(() => !document.querySelector('.modal') && ITV.app.top().name === 'player'));
  // Unanswered while the Live TV preview plays: the preview stops and comes back when a channel is focused.
  await ev(() => ITV.app.back()); await p.waitForTimeout(300);
  await ev(() => { ITV.app.lib.setPref('preview', true); ITV.app.go('live'); }); await p.waitForTimeout(300);
  r.prevBefore = await ev(k => { var s = ITV.app.top(); s.key(k); return s.name; }, KEYS[END] === 'ArrowLeft' ? 'LEFT' : 'RIGHT'); // into the channel list
  await p.waitForTimeout(1500);
  r.prevState = await ev(() => ITV.app.engine.state);
  await ev(() => { ITV.app.lastInput = Date.now() - 5 * 3600000; ITV.app.checkIdle(); });
  await ev(() => { ITV.ui.modalKey('DOWN'); ITV.ui.modalKey('OK'); }); // Stop
  await p.waitForTimeout(200);
  r.prevStopped = await ev(() => [ITV.app.engine.state, document.querySelector('.live-preview').className]);
  await press('DOWN'); await press('UP'); await p.waitForTimeout(1500);
  r.prevAgain = await ev(() => [ITV.app.engine.state, document.querySelector('.live-preview').className]);
  check('previewStopsAndReturns', r.prevState === 'playing' && r.prevStopped[0] === 'idle' && !/active/.test(r.prevStopped[1]) && /active/.test(r.prevAgain[1]));
  await ev(() => ITV.app.lib.setPref('preview', false));
  await ev(() => ITV.app.back()); await p.waitForTimeout(300);

  /* Remote tips once per profile */
  await ev(() => { ITV.app.lib.setPref('tipsSeen', false); ITV.app.go('home'); ITV.app.maybeTips(); });
  check('tipsShow', await ev(() => !!document.querySelector('.modal')));
  await p.screenshot({ path: shots + '/r3-' + lang + '-tips.png' });
  await press('OK'); await p.waitForTimeout(100); await press('OK'); await p.waitForTimeout(100); await press('OK'); await p.waitForTimeout(100); await press('OK');
  await p.waitForTimeout(200);
  check('tipsDone', await ev(() => !document.querySelector('.modal') && ITV.app.lib.pref('tipsSeen') === true));

  /* Next start: with a Kids profile and a PIN, "Who's watching?" asks for the PIN for a grown-up profile */
  await ev(() => { ITV.app.lib.setPin('1234'); sessionStorage.removeItem('itv.picked'); ITV.app.lib.flush(); });
  await p.reload(); await p.waitForTimeout(1500);
  check('pickerOnStart', (await top()) === 'profiles');
  await press('BACK'); await p.waitForTimeout(200); // Back keeps the last profile, with the same PIN rule
  check('startBackNeedsPin', await ev(() => !!document.querySelector('.pin-box') && ITV.app.top().name === 'profiles'));
  await press('BACK'); await p.waitForTimeout(200); // cancel the PIN: still choosing
  check('startPinCancelStays', (await top()) === 'profiles' && !(await ev(() => !!document.querySelector('.pin-box'))));
  await press('OK'); await p.waitForTimeout(200); // focus starts on the profile used last (Main)
  check('startAdultNeedsPin', await ev(() => !!document.querySelector('.pin-box') && ITV.app.top().name === 'profiles'));
  await press('1'); await press('2'); await press('3'); await press('4'); await p.waitForTimeout(500);
  check('startAdultAfterPin', (await top()) === 'home' && !(await ev(() => ITV.app.isKids())));
  // Opened later from the rail, the picker is a normal screen again: Back just leaves it.
  await ev(() => { ITV.app.pinOkAt = 0; ITV.app.go('profiles'); }); await p.waitForTimeout(200);
  r.railPicker = await ev(() => document.querySelector('.scr-profiles') ? document.querySelector('.scr-profiles').getAttribute('data-startup') : ITV.app.top().el.getAttribute('data-startup'));
  await press('BACK'); await p.waitForTimeout(200);
  check('railPickerBackNoPin', r.railPicker === '0' && (await top()) !== 'profiles' && !(await ev(() => !!document.querySelector('.pin-box'))));

  console.log(JSON.stringify({ lang, r, fail, errors }, null, 1));
  await b.close();
  process.exit(fail.length || errors.length ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
function ITV_BACK(lang) { return lang === 'ar' ? 'العودة للبث المباشر' : 'Back to live'; }
