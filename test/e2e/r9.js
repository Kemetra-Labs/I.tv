// Round 9 checks in desktop Chromium: "Because you watched", "Up next" and "Unfinished series", "Your channels
// now" (Home and Live TV) with its time-of-day label, recommended genre chips opening a filtered grid, "More like
// this", hidden categories kept out of every row, Private session (badge, nothing saved) and Reset recommendations.
// Not TV evidence: shared UI paths in desktop Chromium with WebM test media; remote keys are emulated with the
// desktop key map. Provider genres/directors are set on the loaded titles (as Xtream lists or TMDB would give them),
// because M3U playlists carry none. Channel minutes are added by calling the app's own per-minute tick while the
// channel really plays, instead of waiting real minutes.
// Usage: cp test/e2e/r9.m3u <fixtures>/; start node test/e2e/serve.js <fixtures> &; then SHOTS=/tmp/shots node test/e2e/r9.js [en|ar]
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
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(130); } };
  const ev = (f, a) => p.evaluate(f, a);
  const check = (name, ok) => { r[name] = !!ok; if (!ok) fail.push(name); };
  const END = lang === 'ar' ? 'LEFT' : 'RIGHT', START = lang === 'ar' ? 'RIGHT' : 'LEFT';
  const until = async (f, a, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(f, a)) return true; await p.waitForTimeout(150); } return false; };
  const t = (k, v) => ev(a => ITV.i18n.t(a[0], a[1]), [k, v]);
  const top = () => ev(() => ITV.app.top().name);
  const labels = (sel) => ev(s => Array.prototype.map.call(document.querySelectorAll(s), x => x.textContent), sel);
  const idOf = (title) => ev(tt => { var a = ITV.app.catalog; var m = a.items.concat(a.kinds.episode).filter(x => x.title === tt)[0]; return m ? m.id : null; }, title);
  const homeRows = () => ev(() => ITV.app.screens.home.rowIds());
  const leavePlayer = async () => { for (let i = 0; i < 4 && (await top()) === 'player'; i++) { await press('BACK'); await p.waitForTimeout(250); } };
  const goHome = async () => { await leavePlayer(); await ev(() => ITV.app.go('home')); await p.waitForTimeout(400); };
  // Moves Home's focus to the row with this id (Up/Down), then returns the hero text.
  const focusRow = async (id) => {
    const ids = await homeRows(), at = ids.indexOf(id);
    if (at < 0) return null;
    await ev(() => ITV.app.screens.home.focus());
    for (let i = 0; i < 20; i++) { await press('UP'); }
    // Round 6: Up from the first row reaches the Home spotlight; Down comes back to the first row.
    if ((await ev(() => ITV.app.screens.home.zone && ITV.app.screens.home.zone())) === 'hero') await press('DOWN');
    await press('DOWN', at); await p.waitForTimeout(250);
    return ev(() => document.querySelector('.scr-home .hero-text') ? document.querySelector('.scr-home .hero-text').textContent : '');
  };
  // Settings > Personal (section 6), then the row with this label.
  const settingsRow = async (label) => {
    await ev(() => ITV.app.go('settings')); await p.waitForTimeout(300);
    for (let n = 0; n < 12; n++) {
      const cur = await ev(() => { const e = document.querySelector('.scr-settings .set-sections .vrow.focused'); return e ? +e.getAttribute('data-i') : -1; });
      if (cur === 6) break;
      await press(cur > 6 ? 'UP' : 'DOWN');
    }
    await press(END); await p.waitForTimeout(150);
    const row = () => ev(() => { const e = document.querySelector('.scr-settings .set-rows .vrow.focused .set-label'); return e ? e.textContent : null; });
    for (let n = 0; n < 10 && (await row()) !== label; n++) await press('DOWN');
    return (await row()) === label;
  };

  await p.goto('http://localhost:8099/');
  await ev(l => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 's9', type: 'm3u', name: 'R9', url: 'http://localhost:8099/fx/r9.m3u' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: l, preview: false, tipsSeen: true, autoNext: false }));
  }, lang);
  await p.reload();
  check('loaded', await until(() => ITV.app.catalog.count('movie') >= 7, null, 15000));
  // Provider metadata (Xtream lists and TMDB give these; this M3U has none), and a hidden category.
  const setMeta = () => ev(() => {
    const a = ITV.app, C = a.catalog, set = (title, o) => { const m = C.items.filter(x => x.title === title)[0]; for (const k in o) m[k] = o[k]; };
    set('Heat (1995)', { genre: 'Crime, Thriller', director: 'Michael Mann', cast: 'Al Pacino, Robert De Niro' });
    set('Collateral (2004)', { genre: 'Crime, Thriller', director: 'Michael Mann' });
    set('Thief (1981)', { genre: 'Crime', director: 'Michael Mann' });
    set('Ronin (1998)', { genre: 'Action, Thriller', cast: 'Robert De Niro' });
    set('Casablanca (1942)', { genre: 'Romance' });
    set('Hidden Heist (1996)', { genre: 'Crime, Thriller', director: 'Michael Mann' });
    set('Cartoon Fun (2001)', { genre: 'Animation' });
    C._recIdx = null;
    if (!a.lib.isHidden('movie', 'Secret')) a.lib.toggleHidden('movie', 'Secret');
  });
  await setMeta();
  const hiddenId = await idOf('Hidden Heist (1996)');

  /* 1. Empty history: none of the new rows. */
  await goHome();
  let ids = await homeRows();
  check('emptyHistoryNoRows', !ids.some(x => /^because-|^upNext$|^chNow$|^unfinished$|^genres$/.test(x)));

  /* 2. Watch a movie for a third of its length (seek, then Back saves the position). */
  const heat = await idOf('Heat (1995)');
  await ev(id => ITV.app.openItem(ITV.app.catalog.get(id)), heat);
  await p.waitForTimeout(400);
  await press('OK');
  check('moviePlays', await until(() => ITV.app.engine.state === 'playing'));
  await ev(() => ITV.app.engine.seekTo(110)); await p.waitForTimeout(1200);
  await leavePlayer();
  check('movieProgress', await ev(id => { const pr = ITV.app.lib.progressOf(id); return !!pr && pr.pos >= 100; }, heat));

  /* 3. An episode to its end (8 s clip): watched, next episode not started. */
  const ep1 = await idOf('Demo Show S01E01'), ep2 = await idOf('Demo Show S01E02');
  await ev(id => ITV.app.play(ITV.app.catalog.get(id)), ep1);
  check('episodeWatched', await until(id => ITV.app.lib.isWatched(id), ep1, 20000));
  await leavePlayer();

  /* 4. A channel full screen; four per-minute ticks while it plays. */
  const news = await idOf('News One');
  await ev(id => ITV.app.play(ITV.app.catalog.get(id)), news);
  check('channelPlays', await until(() => ITV.app.engine.state === 'playing'));
  const ticks = await ev(() => [ITV.app.chanTick(), ITV.app.chanTick(), ITV.app.chanTick(), ITV.app.chanTick()]);
  check('ticksCounted', ticks.every(Boolean));
  await leavePlayer();
  check('previewTickNotCounted', await ev(() => ITV.app.chanTick() === false)); // nothing full screen now

  /* 5. Home rows. */
  await goHome();
  await until(() => ITV.app.screens.home.rowIds().some(x => /^because-/.test(x)));
  ids = await homeRows();
  r.homeRows = ids;
  check('becauseRow', ids.indexOf('because-0') >= 0);
  check('upNextRow', ids.indexOf('upNext') >= 0);
  // Review fix: the series already has its Up next card, so "Unfinished series" does not list it again
  // (the row is empty and left out); with Up next hidden, Unfinished lists it.
  check('unfinishedNotDuplicated', ids.indexOf('unfinished') < 0);
  await ev(() => { ITV.app.lib.toggleHomeRow('upNext'); ITV.app.go('home'); }); await p.waitForTimeout(300);
  const idsNoUpNext = await homeRows();
  check('unfinishedWhenUpNextHidden', idsNoUpNext.indexOf('upNext') < 0 && idsNoUpNext.indexOf('unfinished') >= 0);
  await ev(() => { ITV.app.lib.toggleHomeRow('upNext'); ITV.app.go('home'); }); await p.waitForTimeout(300);
  ids = await homeRows();
  check('channelsNowRow', ids.indexOf('chNow') >= 0);
  check('genresRow', ids.indexOf('genres') >= 0);
  const P = await ev(() => { const v = ITV.app.personal(); return { because: v.because.map(x => ({ seed: x.seed.title, items: x.items.map(i => i.item.id) })), series: v.series.map(s => ({ s: s.series.title, next: s.next && s.next.id, state: s.state })), ch: v.channelsNow.map(c => c.item.id), genres: v.genres.map(g => g.genre) }; });
  r.personal = P;
  check('becauseSeedIsHeat', P.because[0] && P.because[0].seed === 'Heat (1995)');
  check('becauseHasCollateral', P.because[0] && P.because[0].items.indexOf(await idOf('Collateral (2004)')) >= 0);
  check('upNextIsEp2', P.series[0] && P.series[0].next === ep2 && P.series[0].state === 'done');
  check('channelsNowIsNews', P.ch[0] === news);
  // The hidden category never appears in any row (Home, rows kept by id included).
  check('hiddenNeverShown', await ev(hid => { const a = ITV.app, v = a.personal(); return !v.because.some(x => x.items.some(i => i.item.id === hid)) && JSON.stringify(a.screens.home.rowIds()).indexOf(hid) < 0; }, hiddenId));
  const heroBecause = await focusRow('because-0');
  r.heroBecause = heroBecause;
  const dirWhy = await t('why.director', { v: 'Michael Mann' }), genreWhy = await t('why.genre', { v: 'Crime, Thriller' });
  check('becauseReasonShown', heroBecause && (heroBecause.indexOf(dirWhy) >= 0 || heroBecause.indexOf(genreWhy) >= 0));
  check('becauseTitle', (await labels('.scr-home .row-title')).indexOf(await t('row.becauseWatched', { t: 'Heat (1995)' })) >= 0);
  const heroCh = await focusRow('chNow');
  r.heroCh = heroCh;
  const bucket = await ev(() => ITV.chanstats.BUCKETS[ITV.chanstats.bucketOf(Date.now())]);
  check('channelReasonShown', heroCh && heroCh.indexOf(await t('why.chBucket.' + bucket)) >= 0);
  await p.screenshot({ path: shots + '/r9-' + lang + '-home.png' });

  /* 6. Genre chip opens Movies filtered to that genre. The viewer's own filter (Romance, set first) is put
     aside for that visit and back on the next visit from the rail (review fix). */
  const subText = () => ev(() => { const e = document.querySelector('.scr-browse:not(.hidden) .browse-sub'); return e ? e.textContent : ''; });
  await ev(() => ITV.app.go('movies')); await p.waitForTimeout(400);
  await press('RED'); await p.waitForTimeout(150);
  const pickMenu = async (prefix) => {
    const at = (await labels('.modal .mitem-label')).findIndex(x => x.indexOf(prefix) === 0);
    const cur = await ev(() => Array.prototype.indexOf.call(document.querySelectorAll('.modal .vrow'), document.querySelector('.modal .vrow.focused')));
    if (at < 0 || cur < 0) return false;
    await press(at > cur ? 'DOWN' : 'UP', Math.abs(at - cur)); await press('OK'); await p.waitForTimeout(200);
    return true;
  };
  check('genreFilterRow', await pickMenu(await t('filter.genre')));
  check('romancePicked', await pickMenu('Romance'));
  const userFilter = await t('filter.active', { f: 'Romance' });
  check('userFilterOn', (await subText()).indexOf(userFilter) >= 0);
  await goHome();
  await focusRow('genres');
  const chip = await ev(() => { const f = document.querySelector('.scr-home .card-chip.focused .chip-name'); return f ? f.textContent : null; });
  r.chip = chip;
  await p.screenshot({ path: shots + '/r9-' + lang + '-genres.png' });
  await press('OK'); await p.waitForTimeout(600);
  check('chipOpensMovies', (await top()) === 'movies');
  const gridOk = await ev(g => { const s = ITV.app.screens.movies, sub = document.querySelector('.scr-browse:not(.hidden) .browse-sub'); const cards = document.querySelectorAll('.scr-browse:not(.hidden) .card-title'); return !!sub && sub.textContent.indexOf(g) >= 0 && cards.length > 0; }, chip);
  check('gridFiltered', gridOk);
  const gridTitles = await labels('.scr-browse:not(.hidden) .card-title');
  check('gridNoHidden', gridTitles.indexOf('Hidden Heist (1996)') < 0);
  check('chipReplacesForVisit', (await subText()).indexOf('Romance') < 0);
  await goHome();
  await ev(() => ITV.app.go('movies')); await p.waitForTimeout(400);
  r.subAfterChip = await subText();
  check('chipFilterTransient', r.subAfterChip.indexOf(chip) < 0 && r.subAfterChip.indexOf(userFilter) >= 0);
  await press('RED'); await p.waitForTimeout(150);
  await pickMenu(await t('filter.clear'));

  /* 7. Up next: OK starts the next episode. */
  await goHome();
  await focusRow('upNext');
  await press('OK');
  check('upNextPlaysEp2', await until(id => ITV.app.top().name === 'player' && ITV.app.engine.item && ITV.app.engine.item.id === id, ep2));
  await leavePlayer();

  /* 8. More like this on the detail page. */
  await ev(id => ITV.app.openItem(ITV.app.catalog.get(id)), heat);
  await p.waitForTimeout(400);
  const more = await t('detail.moreLike');
  // The button is added once its count is known (after the page shows, never by building the index then).
  await until(m => Array.prototype.some.call(document.querySelectorAll('.detail-buttons .btn'), b => b.textContent === m), more);
  const btns = await labels('.detail-buttons .btn');
  check('moreLikeButton', btns.indexOf(more) >= 0);
  const at = btns.indexOf(more), cur = await ev(() => Array.prototype.indexOf.call(document.querySelectorAll('.detail-buttons .btn'), document.querySelector('.detail-buttons .btn.focused')));
  await press(at > cur ? END : START, Math.abs(at - cur)); await press('OK'); await p.waitForTimeout(500);
  check('similarScreen', (await top()) === 'similar');
  const simIds = await ev(() => ITV.app.screens.similar.rowIds());
  check('similarRow', simIds[0] === 'similar');
  check('similarNoHidden', await ev(hid => ITV.app.similarTo(ITV.app.catalog.get(ITV.app.screens.similar.params.item.id)).every(x => x.item.id !== hid), hiddenId));
  await p.screenshot({ path: shots + '/r9-' + lang + '-similar.png' });
  await press('BACK'); await p.waitForTimeout(300);
  check('backToDetail', (await top()) === 'detail');

  /* 9. Live TV: "Your channels now" and "Most watched", with the label. */
  await ev(() => ITV.app.go('live')); await p.waitForTimeout(500);
  const cats = await labels('.scr-live .cat-name');
  check('liveNowCategory', cats.indexOf(await t('live.channelsNow')) >= 0);
  check('liveMostCategory', cats.indexOf(await t('live.mostWatched')) >= 0);
  check('liveWhyLabel', (await ev(() => (document.querySelector('.scr-live .li-why') || {}).textContent || '')) === await t('why.chBucket.' + bucket));

  /* 9b. Kids rules: with the profile in Kids mode, no row offers anything outside Kids categories (the
     profile flag is flipped in place for this check; switching profiles reloads the app). */
  const kids = await ev(() => {
    const a = ITV.app, prev = a.profile.kids;
    a.profile.kids = true;
    try {
      const v = a.personal(), h = a.hidden();
      const all = [].concat(...v.because.map(x => x.items.map(i => i.item)), v.because.map(x => x.seed), v.series.map(s => s.series), v.channelsNow.map(c => c.item));
      a.go('home');
      return { n: all.length, bad: all.filter(it => a.isBlocked(it, h)).map(i => i.title), rows: a.screens.home.rowIds(), sim: a.similarTo(a.catalog.items.filter(x => x.title === 'Cartoon Fun (2001)')[0]).map(x => x.item.title) };
    } finally { a.profile.kids = prev; }
  });
  r.kids = kids;
  check('kidsNothingBlocked', kids.bad.length === 0 && kids.n === 0);
  check('kidsNoPersonalRows', !kids.rows.some(x => /^because-|^upNext$|^chNow$|^unfinished$|^genres$/.test(x)));
  check('kidsSimilarOnlyKids', kids.sim.every(x => x === 'Cartoon Fun (2001)' || false));
  await ev(() => ITV.app.go('home'));

  /* 10. Private session: badge, and nothing written while it is on. */
  check('privateRowReached', await settingsRow(await t('set.private')));
  await press('OK'); await p.waitForTimeout(300);
  check('privateOn', await ev(() => ITV.app.isPrivate()));
  check('badgeShown', await ev(() => { const e = document.getElementById('privBadge'); return !!e && !/hidden/.test(e.className) && e.getBoundingClientRect().width > 0; }));
  await p.screenshot({ path: shots + '/r9-' + lang + '-private.png' });
  const snap = () => ev(() => { const L = ITV.app.lib; L.flush(); const o = {}; ['history', 'progress', 'watched', 'recentLive', 'chstats'].forEach(k => { o[k] = localStorage.getItem('itv.p.default.' + k); o['mem.' + k] = JSON.stringify(L.data[k]); }); return o; });
  const before = await snap();
  const ronin = await idOf('Ronin (1998)'), sport = await idOf('Sport Two');
  await ev(id => ITV.app.play(ITV.app.catalog.get(id), { restart: true }), ronin);
  check('privatePlays', await until(() => ITV.app.engine.state === 'playing'));
  check('badgeOffOverVideo', await ev(() => /hidden/.test(document.getElementById('privBadge').className)));
  check('playerSaysPrivate', (await ev(() => (document.querySelector('.osd-sub') || {}).textContent || '')).indexOf(await t('private.badge')) >= 0);
  await ev(() => ITV.app.engine.seekTo(200)); await p.waitForTimeout(1000);
  await leavePlayer();
  await ev(id => ITV.app.play(ITV.app.catalog.get(id)), sport);
  await until(() => ITV.app.engine.state === 'playing');
  check('privateTickRefused', await ev(() => ITV.app.chanTick() === false));
  await leavePlayer();
  // Review fix: with TMDB on, a detail page opened in a private session neither asks TMDB nor writes its
  // answer cache or the cache's key list (which would name the title). Fake key: nothing reaches TMDB here.
  await ev(() => ITV.app.setTmdbConf({ on: true, key: '0123456789abcdef0123456789abcdef' }));
  const keysBefore = await ev(() => JSON.stringify(ITV.app.store.get('tmdbKeys', null)));
  await ev(id => ITV.app.openItem(ITV.app.catalog.get(id)), ronin); await p.waitForTimeout(600);
  r.privTmdb = await ev(id => ({ req: ITV.app._tmdb ? ITV.app._tmdb.stats.requests : -1, keys: JSON.stringify(ITV.app.store.get('tmdbKeys', null)), retry: ITV.app.catalog.get(id)._tmdbDone }), ronin);
  check('privateNoTmdbRequest', r.privTmdb.req === 0 && r.privTmdb.keys === keysBefore && r.privTmdb.retry === false);
  await ev(() => ITV.app.go('home')); await p.waitForTimeout(200);
  const after = await snap();
  check('privateNothingSaved', JSON.stringify(before) === JSON.stringify(after));
  check('badgeBack', await ev(() => !/hidden/.test(document.getElementById('privBadge').className)));
  // Off again from Settings.
  check('privateRowAgain', await settingsRow(await t('set.private')));
  await press('OK'); await p.waitForTimeout(300);
  check('privateOff', await ev(() => !ITV.app.isPrivate() && /hidden/.test(document.getElementById('privBadge').className)));
  // Out of the private session the same page does ask, so the check above is not vacuous (the client's XHR is
  // replaced by a stub that records the request and answers 'no results': nothing leaves the machine); then
  // TMDB goes off again.
  await ev(() => { const c = ITV.app._tmdb; c.sentTo = [];
    c.xhr = () => { const x = { status: 200, responseText: '{"results":[]}', setRequestHeader() {}, getResponseHeader() { return null; } };
      x.open = (m, u) => { c.sentTo.push(u.replace(/api_key=[^&]*/, 'api_key=…')); }; x.send = () => setTimeout(() => x.onload(), 0); return x; }; });
  await ev(id => ITV.app.openItem(ITV.app.catalog.get(id)), ronin); await p.waitForTimeout(600);
  r.tmdbSent = await ev(() => ITV.app._tmdb.sentTo);
  check('tmdbAsksWhenNotPrivate', r.tmdbSent.length === 1 && /search\/movie\?query=Ronin/.test(r.tmdbSent[0]));
  await ev(() => { ITV.app.setTmdbConf({ on: false, key: '' }); ITV.app.go('home'); }); await p.waitForTimeout(200);

  /* 11. Reset recommendations: signals cleared, Continue Watching kept. */
  check('resetRowReached', await settingsRow(await t('set.resetRecs')));
  await press('OK'); await p.waitForTimeout(300);
  check('resetMenuCancelFirst', (await ev(() => (document.querySelector('.modal .vrow.focused .mitem-label') || {}).textContent)) === await t('common.cancel'));
  await press('UP', 2); await press('OK'); await p.waitForTimeout(400);
  await goHome();
  ids = await homeRows();
  r.homeAfterReset = ids;
  check('resetClearsBecause', !ids.some(x => /^because-/.test(x)) && ids.indexOf('chNow') < 0 && ids.indexOf('genres') < 0);
  check('resetKeepsContinue', ids.indexOf('continue') >= 0 && await ev(id => !!ITV.app.lib.progressOf(id), heat));

  /* 12. A private session ends with the app: reload starts with it off. */
  await ev(() => ITV.app.setPrivate(true));
  await p.reload();
  await until(() => ITV.app.catalog.count('movie') >= 7, null, 15000);
  check('privateEndsOnRestart', await ev(() => !ITV.app.isPrivate() && (!document.getElementById('privBadge') || /hidden/.test(document.getElementById('privBadge').className))));

  /* 13. Review fix: a catalog that replaces another while the index build still waits (a cache restore, then
     the refresh) gets its own index built in idle slices (nothing else asks for it on the Movies screen). */
  await ev(() => ITV.app.go('movies')); await p.waitForTimeout(200);
  await ev(() => new Promise(res => ITV.app.refresh({ cacheOnly: true, quiet: true }, () => ITV.app.refresh({ quiet: true }, res))));
  r.recCatalogs = await ev(() => ITV.app.top().name);
  check('newCatalogIndexed', await until(() => ITV.recommend.ready(ITV.app.catalog), null, 9000));

  /* 14. Review fix: opening a title before the index is ready never builds it on the way in (the page shows,
     the index is built in idle slices from then, and "More like this" is added once it is ready). */
  const heatNow = await idOf('Heat (1995)');
  await ev(() => new Promise(res => ITV.app.refresh({ cacheOnly: true, quiet: true }, res)));
  await setMeta();
  r.detailEntry = await ev(id => { const ready0 = ITV.recommend.ready(ITV.app.catalog); ITV.app.openItem(ITV.app.catalog.get(id));
    return { ready0, readyAfterOpen: ITV.recommend.ready(ITV.app.catalog), top: ITV.app.top().name }; }, heatNow);
  check('detailDoesNotBuildIndex', r.detailEntry.ready0 === false && r.detailEntry.readyAfterOpen === false && r.detailEntry.top === 'detail');
  check('moreLikeAddedWhenReady', await until(m => ITV.recommend.ready(ITV.app.catalog) && Array.prototype.some.call(document.querySelectorAll('.detail-buttons .btn'), b => b.textContent === m), more, 9000));

  check('noPageErrors', errors.length === 0);
  console.log(JSON.stringify({ lang, ok: fail.length === 0, fail, errors, r }, null, 1));
  await b.close();
  process.exit(fail.length ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
