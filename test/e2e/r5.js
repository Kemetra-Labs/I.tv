// Round 5 checks in desktop Chromium: search with a typo, Arabic spelling folds and (optional) Arabic <-> Latin
// spelling, quality versions (one card per group, the Versions chooser, the remembered choice used by Play,
// hidden versions left out), custom collections (create from a detail page with typing on a physical keyboard,
// rows on Home and My List, rename, delete) and sort & filter in Movies (visible control and the red key).
// Not TV evidence: these are shared UI paths; remote keys are emulated with the desktop key map.
// Usage: cp test/e2e/r5.m3u <fixtures>/; then start node test/e2e/serve.js <fixtures> &  then  node test/e2e/r5.js [en|ar]
const { chromium } = require('playwright');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape', RED: 'r' };
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const shots = process.env.SHOTS || require('os').tmpdir();
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
  const p = await ctx.newPage();
  const errors = [], r = {}, fail = [];
  p.on('pageerror', e => errors.push(e.message));
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(120); } };
  const ev = (f, a) => p.evaluate(f, a);
  const check = (name, ok) => { r[name] = ok; if (!ok) fail.push(name); };
  const END = lang === 'ar' ? 'LEFT' : 'RIGHT', START = lang === 'ar' ? 'RIGHT' : 'LEFT';
  const until = async (f, a, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(f, a)) return true; await p.waitForTimeout(120); } return false; };
  const t = (k, v) => ev(a => ITV.i18n.t(a[0], a[1]), [k, v]);
  const top = () => ev(() => ITV.app.top().name);
  // Characters typed the way a physical keyboard's keypress delivers them (without the keydown key map).
  const typeChars = (s) => ev(str => { for (const ch of str) document.dispatchEvent(new KeyboardEvent('keypress', { charCode: ch.charCodeAt(0), bubbles: true })); }, s);
  // A real remote key code (e.g. 403 red, 404 green), which desktop keys cannot produce.
  const remote = async (code) => { await ev(c => { var e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true }); Object.defineProperty(e, 'keyCode', { get: () => c }); document.dispatchEvent(e); }, code); await p.waitForTimeout(80); };
  const labels = (sel) => ev(s => Array.prototype.map.call(document.querySelectorAll(s), x => x.textContent), sel);
  // Move the focus in a menu (vertical) or a button row (horizontal) to the entry starting with `label`, then OK.
  const pickMenu = async (label) => {
    const at = (await labels('.modal .mitem-label')).findIndex(x => x.indexOf(label) === 0);
    const cur = await ev(() => Array.prototype.indexOf.call(document.querySelectorAll('.modal .vrow'), document.querySelector('.modal .vrow.focused')));
    if (at < 0 || cur < 0) return false;
    await press(at > cur ? 'DOWN' : 'UP', Math.abs(at - cur)); await press('OK'); await p.waitForTimeout(150);
    return true;
  };
  const pickButton = async (label) => {
    const at = (await labels('.detail-buttons .btn')).findIndex(x => x.indexOf(label) >= 0);
    const cur = await ev(() => Array.prototype.indexOf.call(document.querySelectorAll('.detail-buttons .btn'), document.querySelector('.detail-buttons .btn.focused')));
    if (at < 0 || cur < 0) return false;
    await press(at > cur ? END : START, Math.abs(at - cur)); await press('OK'); await p.waitForTimeout(200);
    return true;
  };
  // The prompt's Done key: last key of the last keyboard row.
  const promptDone = async () => {
    await press('DOWN', 6);
    await press(END, 8);
    const focused = await ev(() => (document.querySelector('.prompt-kb .kb-key.focused') || {}).textContent);
    if (focused !== await t('common.done')) return false;
    await press('OK'); await p.waitForTimeout(200);
    return true;
  };
  const byTitle = (title) => ev(tt => (ITV.app.catalog.kinds.movie.filter(m => m.title === tt)[0] || {}).id, title);

  await p.goto('http://localhost:8099/');
  await ev(l => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 's5', type: 'm3u', name: 'R5', url: 'http://localhost:8099/fx/r5.m3u' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: l, preview: false, tipsSeen: true }));
  }, lang);
  await p.reload();
  check('loaded', await until(() => ITV.app && ITV.app.catalog && ITV.app.catalog.kinds.movie.length === 11, null, 10000));
  // The "Hidden Films" category holds a third Inception version; hiding it must remove it everywhere.
  await ev(() => { ITV.app.lib.toggleHidden('movie', 'Hidden Films'); ITV.app.refreshScreens(); });

  const ids = {
    inc4k: await byTitle('Inception (2010) 4K'), incAr: await byTitle('AR: Inception (2010) FHD'), incHidden: await byTitle('Inception (2010) HD'),
    inter: await byTitle('Interstellar (2014) FHD'), dune: await byTitle('Dune (2021) 4K')
  };
  r.groups = await ev(i => { var c = ITV.app.catalog, a = c.get(i.inc4k), b = c.get(i.incAr), h = c.get(i.incHidden); return { a: a._g, b: b._g, h: h._g, n: c.variantsOf(a).length }; }, ids);
  check('versionsGrouped', !!r.groups.a && r.groups.a === r.groups.b && r.groups.a === r.groups.h && r.groups.n === 3);
  check('idsKept', new Set([ids.inc4k, ids.incAr, ids.incHidden]).size === 3);

  /* 1. Search: a typo, Arabic spelling folds, and Arabic <-> Latin only when the setting is on */
  await ev(() => ITV.app.go('search')); await p.waitForTimeout(300);
  // Clear the field with the remote's red key (delete), then type the query.
  const setQuery = async (q) => {
    const n = await ev(() => document.querySelector('.search-field').textContent.length);
    for (let i = 0; i < n + 1; i++) await remote(403);
    await typeChars(q);
    await p.waitForTimeout(700); // 300 ms debounce
  };
  const cards = () => labels('.scr-search .card-title');
  await setQuery('incepton');
  r.typo = await cards();
  check('typoFinds', r.typo.length === 1 && /Inception/.test(r.typo[0]));
  await p.screenshot({ path: shots + '/r5-' + lang + '-search-typo.png' });
  await setQuery('اسطوره');
  r.arabic = await cards();
  check('arabicFolds', r.arabic.length === 1 && r.arabic[0].indexOf('الأسطورة') === 0);
  await setQuery('الاسطوره');
  check('arabicArticle', (await cards()).length === 1);
  await setQuery('ostoura');
  r.translitOff = await cards();
  check('translitOffByDefault', r.translitOff.length === 0 && (await ev(() => document.querySelector('.search-msg').textContent)).length > 0);
  await ev(() => ITV.app.back());

  /* 2. Settings > Library: the transliteration toggle (off by default) */
  await ev(() => ITV.app.go('settings')); await p.waitForTimeout(300);
  // Both positions from the same snapshot: the section list is windowed (10 rows) and scrolls once more sections exist.
  const secLabels = await labels('.set-sections .set-sec');
  const secAt = secLabels.indexOf(await t('set.library')), aboutAt = secLabels.indexOf(await t('set.about'));
  check('librarySection', secAt > 0);
  await press('DOWN', secAt); await press(END); await p.waitForTimeout(200);
  r.libRows = await labels('.set-rows .set-label');
  check('libraryRowsOnly', r.libRows.indexOf(await t('set.cleanTitles')) === 0 && r.libRows.indexOf(await t('set.version')) < 0);
  const trAt = r.libRows.indexOf(await t('set.translit'));
  check('translitRow', trAt >= 0);
  await press('DOWN', trAt); await press('OK'); await p.waitForTimeout(150);
  check('translitOn', await ev(() => ITV.app.lib.pref('searchTranslit') === true));
  await p.screenshot({ path: shots + '/r5-' + lang + '-settings-library.png' });
  await press(START); await press('UP', secAt - aboutAt); await p.waitForTimeout(200);
  r.aboutLabels = await labels('.set-rows .set-label');
  check('aboutRows', r.aboutLabels[0] === await t('set.version') && r.aboutLabels.indexOf(await t('set.cleanTitles')) < 0);
  await ev(() => ITV.app.back());
  await ev(() => ITV.app.go('search')); await p.waitForTimeout(200);
  await setQuery('ostoura');
  r.translitOn = await cards();
  check('translitFinds', r.translitOn.length === 1 && r.translitOn[0].indexOf('الأسطورة') === 0);
  await ev(() => ITV.app.back());

  /* 3. Versions: chooser on the detail page, remembered choice, Play uses it, hidden version left out */
  await ev(i => ITV.app.openItem(ITV.app.catalog.get(i)), ids.inc4k);
  await p.waitForTimeout(400);
  const vLabel = await t('detail.versions', { n: 2 });
  r.detailButtons = await labels('.detail-buttons .btn');
  check('versionsButton', r.detailButtons.indexOf(vLabel) >= 0);
  check('versionsPicked', await pickButton(vLabel));
  r.versionMenu = await labels('.modal .mitem-label');
  check('versionMenuTwo', r.versionMenu.length === 2 && r.versionMenu.every(x => !/http|\/\//.test(x)));
  await p.screenshot({ path: shots + '/r5-' + lang + '-versions.png' });
  const other = r.versionMenu.findIndex(x => /Arabic|العربية/.test(x));
  check('arVersionLabelled', other >= 0);
  check('versionChosen', await pickMenu(r.versionMenu[other]));
  r.afterPick = await ev(() => ({ id: ITV.app.top().params.item.id, kept: ITV.app.lib.versionFor(ITV.app.top().params.item._g) }));
  check('versionOpened', r.afterPick.id === ids.incAr && r.afterPick.kept === ids.incAr);
  await ev(() => ITV.app.back()); await p.waitForTimeout(200);
  await ev(i => ITV.app.openItem(ITV.app.catalog.get(i)), ids.inc4k); await p.waitForTimeout(300);
  check('versionRemembered', (await ev(() => ITV.app.top().params.item.id)) === ids.incAr);
  check('playButton', await pickButton(await t('common.play')));
  check('playsChosen', await until(i => ITV.app.top().name === 'player' && ITV.app.engine.item && ITV.app.engine.item.id === i, ids.incAr));
  for (let i = 0; i < 3 && (await top()) !== 'detail'; i++) await press('BACK');
  await ev(() => { ITV.app.engine.stop(); ITV.app.go('home'); }); await p.waitForTimeout(200);
  // Reload: the choice is stored per group in the profile.
  await p.reload(); await until(() => ITV.app && ITV.app.catalog && ITV.app.catalog.kinds.movie.length === 11, null, 10000);
  check('versionPersists', await ev(i => ITV.app.versionFor(ITV.app.catalog.get(i)).id, ids.inc4k) === ids.incAr);

  /* 4. Movies: one card per group, sort & filter from the visible control and the red key */
  await ev(() => ITV.app.go('movies')); await p.waitForTimeout(400);
  r.allSub = await ev(() => document.querySelector('.scr-browse .browse-sub').textContent);
  check('oneCardPerGroup', r.allSub.indexOf(await ev(n => ITV.i18n.plural('common.items', n), 8)) >= 0);
  await press('UP');
  check('optsFocused', await ev(() => /focused/.test(document.querySelector('.browse-opts').className)));
  await p.screenshot({ path: shots + '/r5-' + lang + '-browse-opts.png' });
  await press('OK'); await p.waitForTimeout(150);
  r.optMenu = await labels('.modal .mitem-label');
  const langRow = await t('filter.row', { k: await t('filter.lang'), v: await t('filter.any') });
  const resRow = await t('filter.row', { k: await t('filter.res'), v: await t('filter.any') });
  check('optionsOffered', r.optMenu.indexOf(langRow) >= 0 && r.optMenu.indexOf(resRow) >= 0);
  const genreName = await t('filter.genre');
  check('noGenreWithoutData', !r.optMenu.some(x => x.indexOf(genreName) === 0));
  check('langFilterOpen', await pickMenu(langRow));
  r.langValues = await labels('.modal .mitem-label');
  await p.screenshot({ path: shots + '/r5-' + lang + '-filter-lang.png' });
  const arName = await t('lang.AR');
  check('langAr', await pickMenu(r.langValues.filter(x => x.indexOf(arName === 'lang.AR' ? 'AR' : arName) === 0)[0] || '\u0000'));
  r.filteredSub = await ev(() => document.querySelector('.scr-browse .browse-sub').textContent);
  check('filterApplied', r.filteredSub.indexOf(await ev(n => ITV.i18n.plural('common.items', n), 4)) >= 0);
  await p.screenshot({ path: shots + '/r5-' + lang + '-filtered.png' });
  // Red opens the same options from the list; sort by quality puts a 4K title first.
  await press('DOWN'); // back to the list
  await press('RED'); await p.waitForTimeout(150);
  check('redOpensOptions', (await labels('.modal .modal-title'))[0] === await t('browse.options'));
  check('clearOffered', await pickMenu(await t('filter.clear')));
  check('filterCleared', (await ev(() => document.querySelector('.scr-browse .browse-sub').textContent)).indexOf(await ev(n => ITV.i18n.plural('common.items', n), 8)) >= 0);
  await press('RED'); await p.waitForTimeout(150);
  check('sortOpen', await pickMenu(await t('common.sort', { s: await t('sort.default') })));
  check('sortQualityOffered', (await labels('.modal .mitem-label')).indexOf(await t('sort.quality')) >= 0);
  await pickMenu(await t('sort.quality'));
  r.firstCard = (await labels('.scr-browse .card-title'))[0];
  check('qualitySorted', /4K/.test(r.firstCard || ''));
  // Clean titles (Settings > Library) shows "Inception" for "AR: Inception (2010) FHD" in grids.
  await ev(() => { ITV.app.lib.setPref('cleanTitles', true); ITV.dom.cleanTitles = true; ITV.app.refreshScreens(); });
  await ev(() => ITV.app.back()); await ev(() => ITV.app.go('movies')); await p.waitForTimeout(300);
  r.cleanCards = await labels('.scr-browse .card-title');
  check('cleanTitles', r.cleanCards.indexOf('Inception') >= 0 && !r.cleanCards.some(x => /4K|FHD|AR:/.test(x)));
  await ev(() => { ITV.app.lib.setPref('cleanTitles', false); ITV.dom.cleanTitles = false; ITV.app.refreshScreens(); ITV.app.back(); });

  /* 4b. Review fixes: category and filter counts count cards; a filter that leaves nothing never keeps the
     focus on an empty grid; Continue Watching opens its own version (with Resume) */
  await ev(() => { ITV.app.go('home'); ITV.app.go('movies'); }); await p.waitForTimeout(400);
  r.railCounts = await labels('.scr-browse:not(.hidden) .cat-count');
  r.railSub = await ev(() => document.querySelector('.scr-browse:not(.hidden) .browse-sub').textContent);
  check('railCountsCards', r.railCounts[0] === '8' && r.railCounts[1] === '8' && r.railSub.indexOf(await ev(n => ITV.i18n.plural('common.items', n), 8)) >= 0);
  await press(END); await p.waitForTimeout(150);
  check('inGrid', await ev(() => !!document.querySelector('.scr-browse:not(.hidden) .browse-grid .card.focused')));
  await press('RED'); await p.waitForTimeout(150);
  await pickMenu(langRow);
  r.langValues2 = await labels('.modal .mitem-label');
  const arLabel = r.langValues2.filter(x => x.indexOf(arName === 'lang.AR' ? 'AR' : arName) === 0)[0] || '';
  check('facetCountsCards', /\(4\)$/.test(arLabel));
  await pickMenu(arLabel || '\u0000');
  check('arFour', (await ev(() => document.querySelector('.scr-browse:not(.hidden) .browse-sub').textContent)).indexOf(await ev(n => ITV.i18n.plural('common.items', n), 4)) >= 0);
  await press('RED'); await p.waitForTimeout(150);
  await pickMenu(resRow);
  const k4 = await ev(() => ITV.titles.qualityLabel(4));
  check('res4kOffered', await pickMenu((await labels('.modal .mitem-label')).filter(x => x.indexOf(k4) === 0)[0] || '\u0000'));
  // Lens bar: the empty grid hands focus to the chips, and Back removes the last lens (res),
  // leaving the language lens and its four titles; Down then returns to the grid.
  r.emptyZone = await ev(() => ({ lens: !!document.querySelector('.scr-browse:not(.hidden) .lens-chip.focused'),
    cards: document.querySelectorAll('.scr-browse:not(.hidden) .browse-grid .card').length, none: !/hidden/.test(document.querySelector('.scr-browse:not(.hidden) .browse-none').className) }));
  check('emptyGridLeavesFocus', r.emptyZone.lens && r.emptyZone.cards === 0 && r.emptyZone.none);
  await p.screenshot({ path: shots + '/r5-' + lang + '-filter-empty.png' });
  await press('BACK'); await p.waitForTimeout(100);
  check('backPopsLastLens', (await ev(() => document.querySelector('.scr-browse:not(.hidden) .browse-sub').textContent)).indexOf(await ev(n => ITV.i18n.plural('common.items', n), 4)) >= 0);
  await press('DOWN'); await p.waitForTimeout(100);
  check('downGoesToGrid', await ev(() => !!document.querySelector('.scr-browse:not(.hidden) .browse-grid .card.focused')));
  await press('RED'); await p.waitForTimeout(150);
  check('clearFromEmpty', await pickMenu(await t('filter.clear')));
  // Continue Watching: progress on the Arabic copy, then 4K chosen as the version to open.
  await ev(a => { const L = ITV.app.lib, C = ITV.app.catalog, ar = C.get(a.incAr); L.saveProgress(ar, 1200, 8000); L.setVersion(ar._g, a.inc4k); ITV.app.go('home'); }, ids);
  await p.waitForTimeout(400);
  check('cwFirst', (await ev(() => ITV.app.screens.home.rowIds()))[0] === 'continue');
  await ev(() => ITV.app.screens.home.focus());
  await press('UP', 6);
  // Round 6: Up from the first row reaches the Home spotlight; Down comes back to the first row.
  if ((await ev(() => ITV.app.screens.home.zone && ITV.app.screens.home.zone())) === 'hero') await press('DOWN');
  await press('OK'); await p.waitForTimeout(400);
  r.cwOpened = await ev(() => ITV.app.top().name === 'detail' && ITV.app.top().params.item.id);
  check('cwOpensItsVersion', r.cwOpened === ids.incAr);
  check('cwResume', ((await labels('.detail-buttons .btn'))[0] || '').indexOf(await t('common.resume')) === 0);
  // A grid card (one per group) still opens the remembered version.
  await ev(i => ITV.app.openItem(ITV.app.catalog.get(i)), ids.incAr); await p.waitForTimeout(200);
  check('gridOpensChosen', (await ev(() => ITV.app.top().params.item.id)) === ids.inc4k);
  await ev(a => { const L = ITV.app.lib, C = ITV.app.catalog; L.clearProgress(a.incAr); L.setVersion(C.get(a.incAr)._g, a.incAr); ITV.app.go('home'); }, ids);

  /* 5. Collections: create from a detail page (typed on a physical keyboard), rows, rename, delete */
  await ev(i => ITV.app.openItem(ITV.app.catalog.get(i)), ids.inter); await p.waitForTimeout(300);
  check('collButton', await pickButton(await t('detail.collections')));
  check('newCollection', await pickMenu(await t('coll.new')));
  check('promptOpen', await ev(() => !!document.querySelector('.prompt-box')));
  // R, G, Y, B and Backspace are colour keys / Back on the desktop key map; in a text dialog they type.
  await p.keyboard.type('Big Sci Fiz', { delay: 40 });
  await p.keyboard.press('Backspace'); await p.keyboard.type('y');
  r.promptText = await ev(() => document.querySelector('.prompt-field').textContent);
  check('physicalTyping', r.promptText === 'Big Sci Fiy');
  await p.screenshot({ path: shots + '/r5-' + lang + '-prompt.png' });
  check('promptDone', await promptDone());
  r.coll = await ev(() => ITV.app.lib.collections());
  check('collectionCreated', r.coll.length === 1 && r.coll[0].name === 'Big Sci Fiy' && r.coll[0].ids[0] === ids.inter);
  check('collButtonChecked', (await labels('.detail-buttons .btn')).indexOf('✓ ' + await t('detail.collections')) >= 0);
  // Add Dune too, through the picker's checkmarked list.
  await ev(i => { ITV.app.back(); ITV.app.openItem(ITV.app.catalog.get(i)); }, ids.dune); await p.waitForTimeout(300);
  await pickButton(await t('detail.collections'));
  check('pickerLists', await pickMenu('Big Sci Fiy'));
  check('secondAdded', await ev(i => ITV.app.lib.inCollection(ITV.app.lib.collections()[0].id, i), ids.dune));
  // Settings' list of collections counts titles with the language's plural forms ("2 titles" / "عنوانان").
  await ev(() => ITV.collections.manage(ITV.app)); await p.waitForTimeout(150);
  r.manageLabels = await labels('.modal .mitem-label');
  check('collCountPlural', r.manageLabels[0] === 'Big Sci Fiy  ·  ' + await ev(() => ITV.i18n.plural('coll.items', 2)) && r.manageLabels[0].indexOf(lang === 'ar' ? 'عنوانان' : '2 titles') > 0);
  await press('BACK'); await p.waitForTimeout(150);
  await ev(() => ITV.app.go('home')); await p.waitForTimeout(400);
  check('homeRow', (await labels('.row-title')).indexOf('Big Sci Fiy') >= 0);
  await p.screenshot({ path: shots + '/r5-' + lang + '-home-collection.png' });
  await ev(() => ITV.app.go('mylist')); await p.waitForTimeout(400);
  check('myListRow', (await labels('.row-title')).indexOf('Big Sci Fiy') >= 0);
  // Options for a title in a collection row: remove, rename, delete.
  const cid = r.coll[0].id;
  await ev(a => ITV.collections.options(ITV.app, a[0], ITV.app.catalog.get(a[1])), [cid, ids.dune]); await p.waitForTimeout(150);
  check('removeFromColl', await pickMenu(await t('coll.removeFrom', { c: 'Big Sci Fiy' })));
  check('removed', await ev(a => !ITV.app.lib.inCollection(a[0], a[1]), [cid, ids.dune]));
  await ev(a => ITV.collections.options(ITV.app, a[0], ITV.app.catalog.get(a[1])), [cid, ids.inter]); await p.waitForTimeout(150);
  await pickMenu(await t('coll.rename', { c: 'Big Sci Fiy' }));
  for (let i = 0; i < 11; i++) await p.keyboard.press('Backspace');
  await typeChars(lang === 'ar' ? 'خيال علمي' : 'Space');
  await remote(404); await p.waitForTimeout(200); // the remote's green key finishes the dialog
  check('renameDone', await ev(() => !document.querySelector('.prompt-box')));
  const newName = lang === 'ar' ? 'خيال علمي' : 'Space';
  check('renamed', await ev(() => ITV.app.lib.collections()[0].name) === newName);
  await p.waitForTimeout(300);
  check('rowRenamed', (await labels('.row-title')).indexOf(newName) >= 0);
  await ev(a => ITV.collections.options(ITV.app, a[0], ITV.app.catalog.get(a[1])), [cid, ids.inter]); await p.waitForTimeout(150);
  await pickMenu(await t('coll.delete', { c: newName }));
  check('deleteIsSafe', await ev(() => document.querySelector('.modal .vrow.focused .mitem-label').textContent) === await t('common.cancel'));
  await press('UP'); await press('OK'); await p.waitForTimeout(200);
  check('deleted', await ev(() => ITV.app.lib.collections().length === 0));
  check('rowGone', (await labels('.row-title')).indexOf(newName) < 0);

  /* 6. Review fixes: the empty Collections row says "None" (not the TMDB key's "Not set"); Health's "TMDB refused
     the key" opens Settings > Library on the key row, and Back returns to the Health Center. */
  await ev(() => ITV.app.go('settings', { section: 'library' })); await p.waitForTimeout(300);
  r.collRow = await ev(l => { const rows = Array.prototype.filter.call(document.querySelectorAll('.scr-settings .set-rows .set-row'), e => e.querySelector('.set-label').textContent === l); return rows[0] ? (rows[0].querySelector('.set-value') || {}).textContent : null; }, await t('set.collections'));
  check('collectionsNone', r.collRow === await t('set.collectionsNone'));
  await ev(() => { ITV.app.setTmdbConf({ on: true, key: 'not-a-valid-tmdb-key-x' }); ITV.app.go('settings'); ITV.app.go('health'); }); await p.waitForTimeout(400);
  check('tmdbAuthState', await ev(() => ITV.app.tmdbState() === 'auth'));
  await press('DOWN', 3); await press(END); await p.waitForTimeout(150);
  const authLabel = await t('health.p.tmdbAuth');
  for (let i = 0; i < 12 && (await ev(() => (document.querySelector('.scr-health .set-rows .vrow.focused .set-label') || {}).textContent)) !== authLabel; i++) await press('DOWN');
  check('healthTmdbRow', (await ev(() => (document.querySelector('.scr-health .set-rows .vrow.focused .set-label') || {}).textContent)) === authLabel);
  await press('OK'); await p.waitForTimeout(300);
  r.keyRow = await ev(() => ({ top: ITV.app.top().name, sec: (document.querySelector('.scr-settings:not(.scr-health) .set-sections .vrow.focused, .scr-settings:not(.scr-health) .set-sections .vrow.current') || {}).textContent,
    row: (document.querySelector('.scr-settings:not(.scr-health) .set-rows .vrow.focused .set-label') || {}).textContent }));
  check('healthOpensKeyRow', r.keyRow.top === 'settings' && r.keyRow.row === await t('set.tmdbKey'));
  await p.screenshot({ path: shots + '/r5-' + lang + '-health-tmdb-key.png' });
  await press('BACK'); await p.waitForTimeout(300);
  check('backToHealth', (await top()) === 'health');
  await ev(() => ITV.app.setTmdbConf({ on: false, key: '' }));

  r.errors = errors;
  r.fail = fail;
  console.log(JSON.stringify(r, null, 1));
  await b.close();
  if (fail.length || errors.length) process.exit(1);
})().catch(function (e) { console.error(e); process.exit(1); });
