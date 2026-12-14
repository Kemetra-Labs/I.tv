// Council round 1 checks in desktop Chromium: CH+ direction, number + OK, Back after zapping,
// last channel, exit dialog focus, Search overlay, programme card, reminders, welcome Back.
const { chromium } = require('playwright');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape', CH_UP: 'PageUp', CH_DOWN: 'PageDown', RED: 'r', GREEN: 'g', YELLOW: 'y', BLUE: 'b', INFO: 'i' };
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [], r = {}, fail = [];
  p.on('pageerror', e => errors.push(e.message));
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(140); } };
  const ev = (f, a) => p.evaluate(f, a);
  const check = (name, ok) => { r[name] = ok; if (!ok) fail.push(name); };
  await p.goto('http://localhost:8099/');
  await ev(() => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 'sT', type: 'm3u', name: 'Test', url: 'http://localhost:8099/fx/playlist.m3u', epgUrl: 'http://localhost:8099/fx/guide.xml' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: 'en', preview: false, tipsSeen: true }));
  });
  await p.reload(); await p.waitForTimeout(2500);
  const top = () => ev(() => ITV.app.top().name);
  const playingNum = () => ev(() => ITV.app.engine.item && ITV.app.engine.item.num);

  // CH+ goes to the next higher number
  await ev(() => { var a = ITV.app, l = a.visibleLive(); a.play(l[4], { context: l }); });
  await p.waitForTimeout(600);
  const n0 = await playingNum();
  await press('CH_UP'); await p.waitForTimeout(700);
  check('chUpHigher', (await playingNum()) === n0 + 1);
  // Last channel flips back and forth
  await press('RED'); await p.waitForTimeout(400);
  check('lastChannel', (await playingNum()) === n0);
  await press('RED'); await p.waitForTimeout(400);
  check('lastChannelAgain', (await playingNum()) === n0 + 1);
  // Number then OK opens exactly that channel, at once
  await press('1'); await press('2'); await press('OK'); await p.waitForTimeout(300);
  check('numberOk', (await playingNum()) === 12);
  // Back after zapping hides the banner first, then returns to Live TV on the playing channel
  await press('DOWN'); await p.waitForTimeout(700);
  await press('BACK'); check('backHidesBanner', (await top()) === 'player');
  await ev(() => ITV.app.back()); await p.waitForTimeout(400);
  // From Home the player returns Home; open Live TV and check focus is the last channel
  await ev(() => ITV.app.go('live')); await p.waitForTimeout(500);
  r.liveFocusedNum = await ev(() => { var c = document.querySelector('.live-channels .vrow.focused .chan-num'); return c && +c.textContent; });
  r.lastWatchedNum = await ev(() => ITV.app.catalog.get(ITV.app.lib.recentLiveIds()[0]).num);
  check('liveFocusIsLast', r.liveFocusedNum === r.lastWatchedNum);
  // Green opens Search as an overlay: Back returns to Live TV
  await press('GREEN'); await p.waitForTimeout(300);
  check('searchOpen', (await top()) === 'search');
  await press('BACK'); await p.waitForTimeout(300);
  check('searchBackReturns', (await top()) === 'live');
  // Guide: OK on a future programme opens the details card; Remind me sets a reminder
  await press('BLUE'); await p.waitForTimeout(500);
  // Move to a future programme (channels have gaps in the fixture guide, and OK on a gap plays the channel).
  for (let i = 0; i < 10; i++) {
    await press('RIGHT');
    if (await ev(() => { var f = document.querySelector('.guide-prog.focused'); return !!f && !/\b(none|live|past)\b/.test(f.className); })) break;
  }
  await press('OK'); await p.waitForTimeout(300);
  r.cardItems = await ev(() => Array.prototype.map.call(document.querySelectorAll('.modal .mitem-label'), e => e.textContent));
  check('cardHasRemind', r.cardItems.some(x => /Remind me/.test(x)));
  await press('OK'); await p.waitForTimeout(200); // Remind me is focused first
  check('reminderSet', await ev(() => ITV.app.lib.reminderCount() === 1));
  await p.screenshot({ path: (process.env.SHOTS || require('os').tmpdir()) + '/r1-guide-reminder.png' });
  // A due reminder prompts with Watch now / Dismiss
  await ev(() => { var a = ITV.app, l = a.lib, ch = a.visibleLive()[2]; l.data.reminders = {}; l.toggleReminder(ch, { start: Date.now() + 30000, stop: Date.now() + 600000, title: 'Final' }); a.checkReminders(); });
  await p.waitForTimeout(200);
  r.remindPrompt = await ev(() => { var t = document.querySelector('.modal .modal-title'); return t && t.textContent; });
  check('remindPrompt', /is starting on/.test(r.remindPrompt || ''));
  await p.screenshot({ path: (process.env.SHOTS || require('os').tmpdir()) + '/r1-reminder-prompt.png' });
  await press('BACK');
  check('reminderConsumed', await ev(() => ITV.app.lib.reminderCount() === 0));
  // Hero backdrop stays visible after a quick RIGHT, LEFT (no pending image left at opacity 0)
  await ev(() => ITV.app.go('home')); await p.waitForTimeout(600);
  await ev(() => { var a = ITV.app; a.screens.home.el.querySelector('.hero-bg').style.opacity = ''; });
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(500);
  check('heroVisible', await ev(() => ITV.app.screens.home.el.querySelector('.hero-bg').style.opacity !== '0'));
  // A result opened from the Search overlay: Back returns to Search, not past it
  await ev(() => { var a = ITV.app; a.go('movies'); a.openItem(a.catalog.kinds.movie[0]); }); await p.waitForTimeout(400);
  await press('GREEN'); await p.waitForTimeout(200);
  await ev(() => { var a = ITV.app; a.openItem(a.catalog.kinds.movie[1]); }); await p.waitForTimeout(300);
  await press('BACK'); await p.waitForTimeout(300);
  check('backToSearch', (await top()) === 'search');
  // Exit dialog focuses Cancel
  await ev(() => ITV.app.go('home')); await p.waitForTimeout(300);
  await press('BACK'); await press('BACK'); await p.waitForTimeout(200);
  r.exitFocus = await ev(() => { var f = document.querySelector('.modal .vrow.focused .mitem-label'); return f && f.textContent; });
  check('exitFocusCancel', r.exitFocus === 'Cancel');
  await press('BACK');
  // Welcome: Back offers exit
  await ev(() => { var a = ITV.app; a.stack = []; a.go('welcome'); }); await p.waitForTimeout(300);
  await press('BACK'); await p.waitForTimeout(200);
  // With a catalog Back goes Home; on a real first run (no catalog) it asks to exit. Either way it is not swallowed.
  check('welcomeBackNotSwallowed', await ev(() => !!document.querySelector('.modal') || ITV.app.top().name !== 'welcome'));
  console.log(JSON.stringify({ r, fail, errors }, null, 1));
  await b.close();
  if (fail.length || errors.length) process.exit(1);
})().catch(function (e) { console.error(e); process.exit(1); });
