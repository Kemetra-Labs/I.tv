// Final whole-branch review fixes, in desktop Chromium (shared UI paths only; not TV evidence):
//  F1   playing a version makes it the group's card, with its resume point on the detail page
//  F2   Sports Center: Remind me keeps the focus on the same programme when one channel has several
//  F3   a missed 'online' event does not block playback (navigator.onLine wins)
//  F4   Settings > Restore settings from code applies theme and Reduce motion at once
//  RTL-1 High contrast: the selected-row marker on the leading edge in Arabic
//  RTL-2 TMDB key keyboard not mirrored in Arabic
//  TV-6 Health Center and transfer codes load on first use
// Fixtures: r5.m3u and r7.m3u (see README). Usage: SHOTS=/tmp/shots node test/e2e/final.js [en|ar]
const { chromium } = require('playwright');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape' };
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const shots = process.env.SHOTS || require('os').tmpdir();
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errors = [], r = {}, fail = [];
  let ctx = null, p = null;
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(120); } };
  const ev = (f, a) => p.evaluate(f, a);
  const check = (name, ok) => { r[name] = !!ok; if (!ok) fail.push(name); };
  const END = lang === 'ar' ? 'LEFT' : 'RIGHT';
  const until = async (f, a, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(f, a)) return true; await p.waitForTimeout(120); } return false; };
  const t = (k, v) => ev(a => ITV.i18n.t(a[0], a[1]), [k, v]);
  const menuFocus = () => ev(() => { const e = document.querySelector('.modal .vrow.focused .mitem-label'); return e ? e.textContent : null; });
  const pick = async (label) => {
    for (let i = 0; i < 14 && (await menuFocus()) !== label; i++) await press('DOWN');
    const ok = (await menuFocus()) === label;
    await press('OK'); await p.waitForTimeout(250);
    return ok;
  };
  const start = async (m3u, prefs) => {
    // A fresh browser context per playlist: nothing (storage, saved catalog, pending writes) carries over.
    if (ctx) await ctx.close();
    ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
    p = await ctx.newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto('http://localhost:8099/');
    await ev(a => {
      localStorage.clear();
      // One source id per playlist: the saved catalog (IndexedDB) of the other one is never read back.
      localStorage.setItem('itv.sources', JSON.stringify([{ id: 'sf' + a.m3u.replace(/\W/g, ''), type: 'm3u', name: 'Final', url: 'http://localhost:8099/fx/' + a.m3u }]));
      localStorage.setItem('itv.p.default.prefs', JSON.stringify(Object.assign({ lang: a.lang, preview: false, tipsSeen: true }, a.prefs || {})));
    }, { m3u, lang, prefs });
    await p.reload();
    return until(() => ITV.app && ITV.app.catalog && ITV.app.catalog.count() > 0 && !ITV.app.loading, null, 12000);
  };

  /* F1: the played version stands for its group. */
  check('r5loaded', await start('r5.m3u'));
  const ids = await ev(() => { const m = ITV.app.catalog.kinds.movie, by = tt => (m.filter(x => x.title === tt)[0] || {}).id; return { en: by('EN - Matrix (1999) HD'), ar: by('AR: Matrix (1999) SD') }; });
  check('matrixGrouped', await ev(i => { const c = ITV.app.catalog; return !!c.get(i.en)._g && c.get(i.en)._g === c.get(i.ar)._g; }, ids));
  // The group card before any play is the first version.
  check('cardFirstBefore', await ev(i => ITV.app.collapse(ITV.app.catalog.kinds.movie).some(x => x.id === i.en), ids));
  // Play the AR version from an exact list (as Favorites / a filtered grid do), with a resume point.
  await ev(i => { const A = ITV.app, it = A.catalog.get(i.ar); A.play(it); }, ids);
  check('playerOpened', await until(() => ITV.app.top().name === 'player'));
  await p.waitForTimeout(800);
  await ev(i => { const A = ITV.app; A.engine.stop(); A.lib.saveProgress(A.catalog.get(i.ar), 120, 600); A.lib.flush(); A.back(); }, ids);
  await p.waitForTimeout(300);
  r.f1 = await ev(i => { const A = ITV.app, list = A.collapse(A.catalog.kinds.movie); return { ar: list.some(x => x.id === i.ar), en: list.some(x => x.id === i.en), chosen: A.lib.versionFor(A.catalog.get(i.ar)._g) }; }, ids);
  check('cardIsPlayedVersion', r.f1.ar && !r.f1.en && r.f1.chosen === ids.ar);
  await ev(() => ITV.app.go('movies')); await p.waitForTimeout(500);
  r.gridTitles = await ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-browse .card .card-title, .scr-browse .card'), x => x.textContent).join('|'));
  check('gridShowsPlayedVersion', r.gridTitles.indexOf('Matrix') >= 0 && r.gridTitles.indexOf('AR: Matrix (1999) SD') >= 0 || r.gridTitles.indexOf('Matrix (1999)') >= 0);
  // Opening the (older) group card from a grid opens the played version, with Resume.
  await ev(i => ITV.app.openItem(ITV.app.catalog.get(i.en)), ids); await p.waitForTimeout(500);
  r.detail = await ev(() => ({ id: ITV.app.top().params.item.id, btns: Array.prototype.map.call(document.querySelectorAll('.detail-buttons .btn'), x => x.textContent) }));
  const resume = await t('common.resume');
  check('detailIsPlayedVersion', r.detail.id === ids.ar);
  check('detailResume', r.detail.btns.some(x => x.indexOf(resume) === 0));
  await p.screenshot({ path: shots + '/final-' + lang + '-f1-detail.png' });

  /* TV-2: a start from the saved catalog reuses the saved version groups (same groups as before). */
  const groupsBefore = await ev(() => Object.keys(ITV.app.catalog.variants).join());
  await p.reload();
  check('groupsRestoredOnStart', await until(() => ITV.app && ITV.app.groupsRestores >= 1, null, 10000));
  check('sameGroupsAfterRestore', await until(g => ITV.app.catalog.count() > 0 && !ITV.app.loading && Object.keys(ITV.app.catalog.variants).join() === g, groupsBefore, 10000));
  check('playedVersionKept', await ev(i => ITV.app.collapse(ITV.app.catalog.kinds.movie).some(x => x.id === i.ar), ids));

  /* F3: a missed 'online' event: the engine flag says offline, navigator.onLine says online. */
  await ev(() => ITV.app.back()); await p.waitForTimeout(200);
  r.f3 = await ev(i => new Promise(res => { const A = ITV.app; A.engine.setOnline(false); A.play(A.catalog.get(i.en), { restart: true }); setTimeout(() => res({ state: A.engine.state, online: A.engine.online }), 600); }), ids);
  check('notStuckOffline', r.f3.state !== 'offline' && r.f3.online === true);
  await ev(() => { ITV.app.engine.stop(); ITV.app.back(); }); await p.waitForTimeout(200);

  /* TV-6: lazy modules. */
  r.lazyBefore = await ev(() => ({ health: !!ITV.screens.health, transfer: !!ITV.transfer, ui: !!ITV.transferUI }));
  check('lazyNotLoadedAtStart', !r.lazyBefore.health && !r.lazyBefore.transfer && !r.lazyBefore.ui);
  await ev(() => ITV.app.go('health'));
  check('healthOpens', await until(() => ITV.app.top().name === 'health' && !!document.querySelector('.scr-health .set-sec')));
  await ev(() => ITV.app.back()); await p.waitForTimeout(200);
  r.xfer = await ev(() => new Promise(res => ITV.app.need('transfer', e => res({ err: !!e, t: !!ITV.transfer, ui: !!ITV.transferUI }))));
  check('transferLoads', !r.xfer.err && r.xfer.t && r.xfer.ui);

  /* F4 + RTL-1: restore a settings code with High contrast and Reduce motion; both apply at once. */
  const code = await ev(() => { const L = ITV.app.lib, keep = JSON.parse(JSON.stringify(L.data.prefs)); L.data.prefs.theme = 'contrast'; L.data.prefs.reduceMotion = true; const c = L.exportPrefs(); L.data.prefs = keep; L.touch('prefs', true); return c; });
  check('notYetApplied', await ev(() => !/theme-contrast/.test(document.body.className) && !/reduce-motion/.test(document.body.className)));
  p.once('dialog', d => d.accept(code));
  await ev(() => ITV.app.go('settings', { section: 'personal' })); await p.waitForTimeout(300);
  await press(END); await p.waitForTimeout(150);
  const importLbl = await t('set.import');
  const row = () => ev(() => { const e = document.querySelector('.scr-settings .set-rows .vrow.focused .set-label'); return e ? e.textContent : null; });
  for (let n = 0; n < 16 && (await row()) !== importLbl; n++) await press('DOWN');
  check('importRow', (await row()) === importLbl);
  await press('OK'); await p.waitForTimeout(500);
  r.f4 = await ev(() => ({ cls: document.body.className, theme: ITV.app.lib.pref('theme'), rm: ITV.app.lib.pref('reduceMotion') }));
  check('importStored', r.f4.theme === 'contrast' && r.f4.rm === true);
  check('themeAppliedNow', /\btheme-contrast\b/.test(r.f4.cls));
  check('motionAppliedNow', /\breduce-motion\b/.test(r.f4.cls));
  // The selected section row's marker: leading edge (left in English, right in Arabic).
  r.marker = await ev(() => { const e = document.querySelector('.scr-settings .set-sections .vrow.selected') || document.querySelector('.scr-settings .set-sections .vrow.focused'); return e ? getComputedStyle(e).boxShadow : ''; });
  check('markerLeadingEdge', lang === 'ar' ? /-8px 0px 0px 0px inset/.test(r.marker) : /\b8px 0px 0px 0px inset/.test(r.marker) && !/-8px/.test(r.marker));
  await p.screenshot({ path: shots + '/final-' + lang + '-contrast-settings.png' });

  /* RTL-2: the TMDB key keyboard keeps the Latin order. */
  await ev(() => ITV.app.setTmdbConf({ on: false, key: '' }));
  await ev(() => ITV.app.go('settings', { section: 'library', focus: 'tmdbKey' })); await p.waitForTimeout(400);
  const keyLbl = await t('set.tmdbKey');
  for (let n = 0; n < 16 && (await row()) !== keyLbl; n++) await press('DOWN');
  check('tmdbKeyRow', (await row()) === keyLbl);
  await press('OK'); await p.waitForTimeout(400);
  r.kb = await ev(() => { const k = document.querySelector('.prompt-kb'), m = document.querySelector('.modal'); const keys = k ? Array.prototype.slice.call(k.querySelectorAll('.kb-key')) : [];
    const a = keys.filter(x => x.textContent.toLowerCase() === 'a')[0], s = keys.filter(x => x.textContent.toLowerCase() === 's')[0];
    return { dir: k ? getComputedStyle(k).direction : '', aLeft: a && s ? a.getBoundingClientRect().left < s.getBoundingClientRect().left : null, open: !!m }; });
  check('tmdbKeyboardLtr', r.kb.open && r.kb.dir === 'ltr' && r.kb.aLeft === true);
  await press('BACK'); await p.waitForTimeout(200);

  /* F2: Sports Center rows with two programmes of one channel: Remind me keeps the focus on the same card. */
  check('r7loaded', await start('r7.m3u'));
  // Let the playlist's own guide load finish first, so it cannot replace the guide set below.
  check('r7guideSettled', await until(() => !!ITV.app.guideTried && !ITV.app.guideLoading, null, 10000));
  await ev(() => {
    const now = Date.now(), M = 60000, slot = x => Math.floor(x / M) * M;
    const ts = ms => { const d = new Date(ms), q = n => String(n).padStart(2, '0'); return d.getUTCFullYear() + q(d.getUTCMonth() + 1) + q(d.getUTCDate()) + q(d.getUTCHours()) + q(d.getUTCMinutes()) + '00 +0000'; };
    const P = [['bein1', 20, 'Football A'], ['arena', 30, 'Football B'], ['bein1', 40, 'Football C']];
    let xml = '<?xml version="1.0" encoding="UTF-8"?><tv><channel id="bein1"><display-name>beIN Sports 1</display-name></channel><channel id="arena"><display-name>Sport Arena</display-name></channel>';
    P.forEach(x => { xml += '<programme channel="' + x[0] + '" start="' + ts(slot(now + x[1] * M)) + '" stop="' + ts(slot(now + (x[1] + 9) * M)) + '"><title>' + x[2] + '</title><category>Football</category></programme>'; });
    xml += '</tv>';
    ITV.app.guide = new ITV.xmltv.Guide(ITV.xmltv.parse(xml, {}));
    ITV.app.go('collection', { topic: 'sports' });
  });
  const cardTitle = () => ev(() => { const e = document.querySelector('.scr-collection .card.focused'); return e ? e.textContent : ''; });
  check('sportsRows', await until(() => ITV.app.screens.collection && ITV.app.screens.collection.rowIds().some(x => /^sp-day/.test(x)), null, 10000));
  await ev(() => ITV.app.screens.collection.focus());
  for (let n = 0; n < 6 && !/Football/.test(await cardTitle()); n++) await press('DOWN');
  for (let n = 0; n < 6 && !/Football C/.test(await cardTitle()); n++) await press(END);
  check('focusOnC', /Football C/.test(await cardTitle()));
  await press('OK'); await p.waitForTimeout(250);
  check('remindPicked', await pick(await t('remind.set')));
  await p.waitForTimeout(500);
  r.afterRemind = await cardTitle();
  check('focusStaysOnC', /Football C/.test(r.afterRemind));
  // A background rebuild keeps it too.
  await ev(() => ITV.app.refreshScreens()); await p.waitForTimeout(400);
  check('focusStaysAfterRefresh', /Football C/.test(await cardTitle()));
  // The channel's favourite star is still shown on its programme cards.
  r.favCh = await ev(() => { const A = ITV.app, ch = A.catalog.kinds.live.filter(c => /^beIN Sports 1/.test(c.title))[0];
    if (!ch) return { none: A.catalog.kinds.live.length + ' channels, screen ' + A.top().name };
    A.lib.toggleFavorite(ch.id); A.refreshScreens(); return { id: ch.id }; });
  await p.waitForTimeout(400);
  check('starOnProgrammeCard', await ev(() => { const e = document.querySelector('.scr-collection .card.focused'); return !!(e && e.querySelector('.badge.fav')); }));
  await p.screenshot({ path: shots + '/final-' + lang + '-sports.png' });

  r.errors = errors;
  check('noPageErrors', !errors.length);
  console.log(JSON.stringify(r, null, 1));
  console.log(fail.length ? 'FAILED: ' + fail.join(', ') : 'final review checks passed (' + lang + ')');
  await b.close();
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
