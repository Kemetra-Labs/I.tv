// Council round 2 checks in desktop Chromium: channel list over the video, guide corner window,
// sleep timer, parental PIN, "On TV" search results, Home row choices, pointer hover, Arabic mirroring.
// Usage: node test/e2e/serve.js <fixtures> &  then  node test/e2e/council-r2.js [en|ar]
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
  await p.goto('http://localhost:8099/');
  await ev(l => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 'sT', type: 'm3u', name: 'Test', url: 'http://localhost:8099/fx/playlist.m3u', epgUrl: 'http://localhost:8099/fx/guide.xml' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: l, preview: false, tipsSeen: true }));
  }, lang);
  await p.reload(); await p.waitForTimeout(2500);
  const top = () => ev(() => ITV.app.top().name);
  const playingNum = () => ev(() => ITV.app.engine.item && ITV.app.engine.item.num);
  const START = lang === 'ar' ? 'RIGHT' : 'LEFT', END = lang === 'ar' ? 'LEFT' : 'RIGHT';

  /* Channel list over the video */
  await ev(() => { var a = ITV.app, l = a.visibleLive(); a.play(l[4], { context: l }); });
  await p.waitForTimeout(800);
  const n0 = await playingNum();
  await press(START); await p.waitForTimeout(200);
  check('listOpens', await ev(() => !/hidden/.test(document.querySelector('.zap-list').className)));
  check('listFocusIsPlaying', await ev(() => { var f = document.querySelector('.zap-row.focused'); return !!f && /playing/.test(f.className); }));
  await p.screenshot({ path: shots + '/r2-' + lang + '-channel-list.png' });
  await press('DOWN'); await press('OK'); await p.waitForTimeout(500);
  check('listOkSwitches', (await playingNum()) === n0 + 1);
  check('listClosesOnOk', await ev(() => /hidden/.test(document.querySelector('.zap-list').className)));
  await press(START); await press('BACK'); await p.waitForTimeout(150);
  check('listBackCloses', (await top()) === 'player' && await ev(() => /hidden/.test(document.querySelector('.zap-list').className)));
  await press(START); await press(END); await p.waitForTimeout(150);
  check('listEndSideCloses', await ev(() => /hidden/.test(document.querySelector('.zap-list').className)));

  /* Guide keeps the channel playing in a corner window */
  await press('BLUE'); await p.waitForTimeout(600);
  check('guideFromPlayer', (await top()) === 'guide');
  check('guidePip', await ev(() => /\bpip\b/.test(document.querySelector('.scr-guide').className)));
  r.pipState = await ev(() => ITV.app.engine.state);
  check('guideKeepsPlaying', r.pipState !== 'idle');
  r.pipRect = await ev(() => { var v = document.querySelector('video'); return v && [v.style.left, v.style.top, v.style.width]; });
  check('pipRect', r.pipRect && r.pipRect[2] === '384px' && r.pipRect[0] === (lang === 'ar' ? '80px' : '1456px'));
  await p.screenshot({ path: shots + '/r2-' + lang + '-guide-pip.png' });
  await press('BACK'); await p.waitForTimeout(500);
  check('backToFullScreen', (await top()) === 'player' && await ev(() => document.querySelector('video').style.width === '1920px'));
  check('stillSameChannel', (await playingNum()) === n0 + 1);
  // Leaving the guide for anywhere but the player stops the stream.
  await press('BLUE'); await p.waitForTimeout(400);
  await ev(() => ITV.app.go('home')); await p.waitForTimeout(400);
  check('guideToHomeStops', await ev(() => ITV.app.engine.state === 'idle'));

  /* Sleep timer */
  await ev(() => { var a = ITV.app, l = a.visibleLive(); a.play(l[1], { context: l }); });
  await p.waitForTimeout(600);
  await press('OK'); await p.waitForTimeout(200);
  r.sleepButton = await ev(() => Array.prototype.map.call(document.querySelectorAll('.osd-buttons .btn'), e => e.textContent).pop());
  check('sleepButton', !!r.sleepButton);
  await ev(() => { ITV.platform.exit = function () { window.__exited = true; }; ITV.app.setSleep(0.03); }); // ~2 s: warning at once
  await p.waitForTimeout(300);
  check('sleepWarns', await ev(() => !!document.querySelector('.modal')));
  await p.waitForTimeout(2200);
  check('sleepExits', await ev(() => window.__exited === true && ITV.app.engine.state === 'idle' && !document.querySelector('.modal')));
  await ev(() => ITV.app.setSleep(30)); await press('BACK'); await press('OK'); await p.waitForTimeout(200);
  r.sleepLabel = await ev(() => Array.prototype.map.call(document.querySelectorAll('.osd-buttons .btn'), e => e.textContent).pop());
  check('sleepLabelShowsMinutes', /30/.test(r.sleepLabel));
  await ev(() => ITV.app.setSleep(0));
  await ev(() => ITV.app.back()); await p.waitForTimeout(300);

  /* Parental PIN */
  await ev(() => { ITV.app.lib.setPin('1234'); ITV.app.pinOkAt = 0; window.__ran = 0; ITV.app.requirePin(function () { window.__ran++; }); });
  await p.waitForTimeout(150);
  check('pinAsks', await ev(() => !!document.querySelector('.pin-box') && window.__ran === 0));
  await press('1', 4); await p.waitForTimeout(300);
  check('pinWrong', await ev(() => window.__ran === 0 && !!document.querySelector('.pin-msg').textContent));
  await p.screenshot({ path: shots + '/r2-' + lang + '-pin.png' });
  await press('1'); await press('2'); await press('3'); await press('4'); await p.waitForTimeout(300);
  check('pinRight', await ev(() => window.__ran === 1 && !document.querySelector('.modal')));
  await ev(() => ITV.app.requirePin(function () { window.__ran++; }));
  check('pinUnlockLasts', await ev(() => window.__ran === 2));
  // The hide-adult toggle asks for the PIN before showing adult categories again.
  await ev(() => { ITV.app.pinOkAt = 0; ITV.app.lib.setPref('hideAdult', true); ITV.app.go('settings'); });
  await p.waitForTimeout(300);
  await ev(() => { var s = ITV.app.top(); s.key('DOWN'); s.key('DOWN'); s.key('DOWN'); s.key('DOWN'); }); // categories
  await ev(() => { var s = ITV.app.top(); s.key(document.dir === 'rtl' ? 'LEFT' : 'RIGHT'); s.key('DOWN'); s.key('OK'); });
  await p.waitForTimeout(150);
  check('hideAdultAsksPin', await ev(() => !!document.querySelector('.pin-box') && ITV.app.lib.pref('hideAdult') === true));
  await press('BACK');
  check('pinCancelKeeps', await ev(() => ITV.app.lib.pref('hideAdult') === true));
  // The on-screen pad works with arrows and OK (remotes without number keys): 1 2 3 4.
  await ev(() => { var s = ITV.app.top(); s.key('OK'); });
  await p.waitForTimeout(100);
  await press('OK'); await press('RIGHT'); await press('OK'); await press('RIGHT'); await press('OK'); await press('RIGHT'); await press('OK');
  await p.waitForTimeout(400);
  check('padUnlocks', await ev(() => ITV.app.lib.pref('hideAdult') === false));
  check('pinNotExported', await ev(() => !/pinHash/.test(ITV.app.lib.exportPrefs())));
  await ev(() => { ITV.app.lib.setPin(''); ITV.app.lib.setPref('hideAdult', true); });

  /* Hidden titles stay hidden behind the PIN, wherever they are reached from */
  r.hiddenFav = await ev(() => {
    var a = ITV.app, L = a.lib, ch = a.catalog.kinds.live.filter(function (c) { return c.group === 'Sports | AR'; })[0];
    if (!L.isFavorite(ch.id)) a.toggleFavorite(ch);
    L.setPin('1234'); a.pinOkAt = 0;
    if (!L.isHidden('live', 'Sports | AR')) L.toggleHidden('live', 'Sports | AR');
    a.go('mylist'); a.refreshScreens();
    return ch.title;
  });
  await p.waitForTimeout(400);
  r.mylistCards = await ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-mylist .card-title'), e => e.textContent));
  check('hiddenFavNotListed', r.mylistCards.indexOf(r.hiddenFav) < 0);
  await ev(() => { var a = ITV.app, ch = a.catalog.kinds.live.filter(function (c) { return c.group === 'Sports | AR'; })[0]; a.play(ch); });
  await p.waitForTimeout(200);
  check('hiddenPlayAsksPin', await ev(() => !!document.querySelector('.pin-box') && ITV.app.top().name !== 'player'));
  // Five wrong tries lock the pad for a minute.
  for (let i = 0; i < 5; i++) { await press('9', 4); await p.waitForTimeout(250); }
  r.lockMsg = await ev(() => document.querySelector('.pin-msg').textContent);
  check('pinLocksOut', /Too many|محاولات/.test(r.lockMsg));
  await press('1'); await press('2'); await press('3'); await press('4'); await p.waitForTimeout(300);
  check('lockedIgnoresRightPin', await ev(() => !!document.querySelector('.pin-box')));
  await press('BACK');
  await ev(() => { var a = ITV.app, L = a.lib; a.store.set('pinLock', 0); L.toggleHidden('live', 'Sports | AR'); L.setPin(''); a.go('home'); });
  await p.waitForTimeout(300);

  /* A zap that lands while the channel list is open closes it */
  await ev(() => { var a = ITV.app, l = a.visibleLive(); a.play(l[3], { context: l }); });
  await p.waitForTimeout(600);
  await press('CH_UP'); await press(START); await p.waitForTimeout(700);
  check('zapClosesList', await ev(() => /hidden/.test(document.querySelector('.zap-list').className)));
  await ev(() => ITV.app.back()); await p.waitForTimeout(300);

  /* Search: what's on TV */
  await ev(() => ITV.app.go('search', { overlay: true })); await p.waitForTimeout(300);
  // keypress only: the letter keys double as colour buttons on keydown (r = Red deletes).
  await ev(q => { for (var i = 0; i < q.length; i++) document.dispatchEvent(new KeyboardEvent('keypress', { charCode: q.charCodeAt(i), bubbles: true })); }, 'Programme 1');
  await p.waitForTimeout(800);
  r.searchRows = await ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-search .row-title'), e => e.textContent));
  check('onTvRow', r.searchRows.some(x => /On TV|على التلفاز/.test(x)));
  r.onTvCount = await ev(() => { var rs = document.querySelectorAll('.scr-search .row'); var last = rs[rs.length - 1]; return last ? last.querySelectorAll('.card').length : 0; });
  check('onTvHasCards', r.onTvCount > 0);
  // Pointer: the first click focuses the programme card, the second opens its details.
  const tvCard = await p.$('.scr-search .row:last-child .card');
  await tvCard.click(); await p.waitForTimeout(200);
  await p.screenshot({ path: shots + '/r2-' + lang + '-search-ontv.png' });
  if (!(await ev(() => !!document.querySelector('.modal')))) { await tvCard.click(); await p.waitForTimeout(200); }
  check('onTvOpensCard', await ev(() => !!document.querySelector('.modal .mitem-label')));
  await press('BACK'); await ev(() => ITV.app.go('home')); await p.waitForTimeout(300);

  /* Home row choices */
  const homeTitles = () => ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-home .row-title'), e => e.textContent));
  const before = await homeTitles();
  const recent = await ev(() => ITV.i18n.t('row.recentLive'));
  await ev(() => { ITV.app.lib.toggleHomeRow('recentLive'); ITV.app.refreshScreens(); });
  await p.waitForTimeout(400);
  const after = await homeTitles();
  r.homeRows = [before, after];
  check('homeRowHidden', before.indexOf(recent) >= 0 && after.indexOf(recent) < 0);
  await ev(() => { ITV.app.lib.toggleHomeRow('recentLive'); ITV.app.refreshScreens(); });

  /* Magic Remote hover: pointing at a card focuses it without opening it */
  await p.waitForTimeout(300);
  for (let i = 0; i < 4 && (await ev(() => document.querySelectorAll('.scr-home .row-active .card').length)) < 3; i++) await press('DOWN');
  await p.waitForTimeout(400);
  // Hover moves focus along the focused row (other rows would scroll under the pointer, so they wait for a click).
  const nextIdx = await ev(() => { var cs = document.querySelectorAll('.scr-home .row-active .card'); for (var i = 0; i < cs.length; i++) if (/focused/.test(cs[i].className)) return i + 1; return 1; });
  const card = (await p.$$('.scr-home .row-active .card'))[nextIdx];
  if (card) {
    const bx = await card.boundingBox();
    await p.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2, { steps: 3 }); await p.waitForTimeout(200);
    check('hoverFocuses', await ev(n => { var f = document.querySelector('.scr-home .card.focused'); return !!f && f === document.querySelectorAll('.scr-home .row-active .card')[n]; }, nextIdx));
    check('hoverDoesNotOpen', (await top()) === 'home');
    await p.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2); await p.waitForTimeout(400);
    // A click opens the item: another screen, or (round 6 "Sports on now" row) the programme card dialog.
    check('clickOpens', (await top()) !== 'home' || (await ev(() => !!document.querySelector('.modal .mitem-label'))));
  } else check('hoverCardFound', false);

  console.log(JSON.stringify({ lang, r, fail, errors }, null, 1));
  await b.close();
  process.exit(fail.length || errors.length ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
