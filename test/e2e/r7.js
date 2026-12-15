// Round 7 checks in desktop Chromium: channel groups (Live TV and the channel list over the video), sort and
// filters, duplicate channels as alternatives (one entry with "n sources", Switch source lists them), guide
// matching, M3U catch-up templates (the URL the engine is asked to load is read from the engine, never shown),
// archive markers, and the Sports Center built from a guide with sports programmes (hidden channels left out).
// Not TV evidence: shared UI paths in desktop Chromium with WebM test media; remote keys are emulated.
// Usage: cp test/e2e/r7.m3u <fixtures>/; touch <fixtures>/r7-guide.xml (this script writes it with times around
// now); start node test/e2e/serve.js <fixtures> &; then SHOTS=/tmp/shots node test/e2e/r7.js [en|ar]
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape', CH_UP: 'PageUp', CH_DOWN: 'PageDown', RED: 'r', YELLOW: 'y' };
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const shots = process.env.SHOTS || os.tmpdir();
const fx = process.env.FX || path.join(os.tmpdir(), 'fx');

// The guide, with programmes placed around the current time.
const now = Date.now(), H = 3600000, M = 60000;
const ts = (ms) => { const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) + p(d.getUTCHours()) + p(d.getUTCMinutes()) + '00 +0000'; };
const slot = (from) => Math.floor(from / M) * M;
const P = {
  arsenal: { ch: 'BEIN1', start: slot(now - 30 * M), stop: slot(now + 60 * M), title: 'Premier League: Arsenal v Chelsea', cat: 'Football' },
  nba: { ch: 'BEIN1', start: slot(now + 2 * H), stop: slot(now + 4 * H), title: 'NBA: Lakers v Celtics', cat: 'Basketball' },
  wimbledon: { ch: 'arena', start: slot(now - 20 * M), stop: slot(now + 40 * M), title: 'Wimbledon Highlights', cat: '' },
  ufc: { ch: 'arena', start: slot(now + 3 * H), stop: slot(now + 5 * H), title: 'UFC Fight Night', cat: '' },
  matchday: { ch: 'general', start: slot(now + 1 * H), stop: slot(now + 2 * H), title: 'Matchday Live', cat: 'Football' },
  cooking: { ch: 'general', start: slot(now - 10 * M), stop: slot(now + 50 * M), title: 'Cooking Show', cat: 'Lifestyle' },
  arabic: { ch: 'mbc1', start: slot(now + 4 * H), stop: slot(now + 6 * H), title: 'مباراة كرة القدم: الهلال والنصر', cat: '' },
  secret: { ch: 'hidden', start: slot(now - 15 * M), stop: slot(now + 45 * M), title: 'Secret Match', cat: 'Football' },
  morning: { ch: 'arch1', start: slot(now - 3 * H), stop: slot(now - 2 * H), title: 'Morning Report', cat: 'News' },
  noon: { ch: 'arch1', start: slot(now - 30 * M), stop: slot(now + 30 * M), title: 'Noon Report', cat: 'News' },
  shift: { ch: 'shift1', start: slot(now - 30 * M), stop: slot(now + 30 * M), title: 'Shift Bulletin', cat: 'News' }
};
const chans = { BEIN1: 'beIN Sports 1', arena: 'Sport Arena', general: 'General TV', mbc1: 'MBC 1', hidden: 'Hidden Sport', arch1: 'Archive One', shift1: 'Shift News' };
let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<tv>\n';
for (const id in chans) xml += '<channel id="' + id + '"><display-name>' + chans[id] + '</display-name></channel>\n';
for (const k in P) { const p = P[k]; xml += '<programme channel="' + p.ch + '" start="' + ts(p.start) + '" stop="' + ts(p.stop) + '"><title>' + p.title + '</title>' + (p.cat ? '<category>' + p.cat + '</category>' : '') + '</programme>\n'; }
xml += '</tv>\n';
fs.writeFileSync(path.join(fx, 'r7-guide.xml'), xml);

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
  const p = await ctx.newPage();
  const errors = [], r = {}, fail = [];
  p.on('pageerror', e => errors.push(e.message));
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(140); } };
  const ev = (f, a) => p.evaluate(f, a);
  const check = (name, ok) => { r[name] = !!ok; if (!ok) fail.push(name); };
  const END = lang === 'ar' ? 'LEFT' : 'RIGHT', START = lang === 'ar' ? 'RIGHT' : 'LEFT';
  const until = async (f, a, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(f, a)) return true; await p.waitForTimeout(150); } return false; };
  const t = (k, v) => ev(a => ITV.i18n.t(a[0], a[1]), [k, v]);
  const top = () => ev(() => ITV.app.top().name);
  const labels = (sel) => ev(s => Array.prototype.map.call(document.querySelectorAll(s), x => x.textContent), sel);
  const pickMenu = async (label) => {
    const at = (await labels('.modal .mitem-label')).findIndex(x => x.indexOf(label) === 0);
    const cur = await ev(() => Array.prototype.indexOf.call(document.querySelectorAll('.modal .vrow'), document.querySelector('.modal .vrow.focused')));
    if (at < 0 || cur < 0) return false;
    await press(at > cur ? 'DOWN' : 'UP', Math.abs(at - cur)); await press('OK'); await p.waitForTimeout(200);
    return true;
  };
  const promptDone = async () => {
    await press('DOWN', 6); await press(END, 8);
    const focused = await ev(() => (document.querySelector('.prompt-kb .kb-key.focused') || {}).textContent);
    if (focused !== await t('common.done')) return false;
    await press('OK'); await p.waitForTimeout(200);
    return true;
  };
  const chId = (title) => ev(tt => (ITV.app.catalog.kinds.live.filter(c => c.title === tt)[0] || {}).id, title);
  const liveTitles = () => ev(() => ITV.app.screens.live ? ITV.app.screens.live.channelTitles() : []);
  const leavePlayer = async () => { for (let i = 0; i < 4 && (await top()) === 'player'; i++) { await ev(() => ITV.app.back()); await p.waitForTimeout(250); } };
  // The URL the engine was asked to load (read only inside the page for this check; never displayed).
  const engineUrl = () => ev(() => { const E = ITV.app.engine; return E.urls[E.urlIdx] || ''; });

  await p.goto('http://localhost:8099/');
  await ev(l => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 's7', type: 'm3u', name: 'R7', url: 'http://localhost:8099/fx/r7.m3u' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: l, preview: false, tipsSeen: true }));
    localStorage.setItem('itv.p.default.hidden', JSON.stringify({ 'live|Sports Extra': 1 }));
  }, lang);
  await p.reload();
  check('loaded', await until(() => ITV.app.catalog.count('live') === 15, null, 15000));
  check('guideLoaded', await until(() => !ITV.app.guide.isEmpty(), null, 15000));

  /* 1. Guide matching: tvg-id in another case, display name without quality / country tags. */
  r.match = await ev(() => { const a = ITV.app, g = a.guide, L = a.catalog.kinds.live, by = tt => L.filter(c => c.title === tt)[0];
    return { bein: g.resolve(by('beIN Sports 1 HD')), arena: g.resolve(by('Sport Arena FHD')), arenaSd: g.resolve(by('Sport Arena SD')), mbc: g.resolve(by('AR: MBC 1')), tf1: g.resolve(by('FR: TF1 HD')) }; });
  check('epgIdAnyCase', r.match.bein === 'BEIN1');
  check('epgNameStripped', r.match.arena === 'arena' && r.match.arenaSd === 'arena' && r.match.mbc === 'mbc1');
  check('epgNoGuess', r.match.tf1 === '');
  r.health = await ev(() => ITV.health.guideStats(ITV.app.guide, ITV.app.catalog));
  check('healthMatchRatio', r.health.withEpgId >= 7 && r.health.matched >= 5 && r.health.byName >= 3);

  /* 2. Alternatives: same tvg-id and same name without tags; never different tvg-ids. */
  r.alts = await ev(() => { const a = ITV.app, al = a.getAlts(), L = a.catalog.kinds.live, by = tt => L.filter(c => c.title === tt)[0], g = (tt) => { const c = by(tt); return c._alt ? al.groups[c._alt] : null; };
    return { bein: g('beIN Sports 1 HD') && g('beIN Sports 1 HD').ev, beinSame: by('beIN Sports 1 HD')._alt === by('beIN Sports 1 SD')._alt, arena: g('Sport Arena FHD') && g('Sport Arena FHD').ev,
      sky: !!(by('UK: Sky Match HD')._alt && by('UK: Sky Match HD')._alt === by('DE: Sky Match HD')._alt), ids: by('beIN Sports 1 HD').id !== by('beIN Sports 1 SD').id }; });
  check('altById', r.alts.bein === 'id' && r.alts.beinSame && r.alts.ids);
  check('altByName', r.alts.arena === 'name');
  check('altNeverDifferentIds', !r.alts.sky);

  /* 3. Live TV: one entry with "2 sources" (tvg-id evidence); name-only matches stay separate by default. */
  await ev(() => ITV.app.go('live')); await p.waitForTimeout(500);
  let titles = await liveTitles();
  r.liveAll = titles;
  check('mergedEntry', titles.filter(x => /^beIN Sports 1/.test(x)).length === 1 && titles.indexOf('beIN Sports 1 HD') >= 0);
  check('nameOnlyNotMerged', titles.indexOf('Sport Arena FHD') >= 0 && titles.indexOf('Sport Arena SD') >= 0);
  check('sourcesMark', (await labels('.scr-live .chan-srcs')).indexOf(await ev(() => ITV.i18n.plural('live.sources', 2))) >= 0);
  check('hiddenNotListed', titles.indexOf('Hidden Sport') < 0);
  // Catch-up marker only on channels whose playlist declares a template (Days Only News has days but no mode).
  r.cuRows = await ev(() => Array.prototype.filter.call(document.querySelectorAll('.scr-live .chan'), x => x.querySelector('.chan-cu')).map(x => x.querySelector('.chan-name').textContent));
  check('cuMarker', r.cuRows.indexOf('Archive One') >= 0 && r.cuRows.indexOf('Shift News') >= 0 && r.cuRows.indexOf('Days Only News') < 0);

  /* 4. Sort & filter through the remote: Up from the top of the channel list. */
  await ev(() => { const s = ITV.app.screens.live; s.focus(); });
  await press('UP', 20);
  check('optsFocused', await ev(() => /focused/.test(document.querySelector('.scr-live .live-opts').className)));
  await press('OK');
  check('optsMenu', await ev(() => !!document.querySelector('.modal')));
  await p.screenshot({ path: shots + '/r7-' + lang + '-options.png' });
  check('sortItem', await pickMenu((await t('common.sort', { s: '' })).trim().slice(0, 4)));
  check('sortByName', await pickMenu(await t('lsort.name')));
  titles = await liveTitles();
  r.sorted = titles.slice(0, 5);
  check('sortedByName', await ev(() => { const l = ITV.app.screens.live && document.querySelectorAll('.scr-live .chan-name'); const n = Array.prototype.map.call(l, x => ITV.util.normalize(x.textContent)); return n.length > 3 && n.every((x, i) => !i || n[i - 1] <= x); }));
  check('sortSaved', await ev(() => ITV.app.lib.pref('liveSort') === 'name'));
  // Country filter (offered: enough channels carry a country tag).
  await ev(() => ITV.app.screens.live.focus()); await press('UP', 20); await press('OK');
  const countryLabel = (await t('live.country', { v: '' })).slice(0, 6);
  check('countryOffered', await pickMenu(countryLabel));
  check('countryFR', await pickMenu(await t('lang.FR')));
  titles = await liveTitles();
  r.filtered = titles;
  check('filteredFR', titles.length === 2 && titles.every(x => /^FR:/.test(x)));
  check('filterSaved', await ev(() => ITV.app.lib.pref('liveCountry') === 'FR'));
  await p.reload();
  await until(() => ITV.app.catalog.count('live') === 15, null, 15000);
  await ev(() => ITV.app.go('live')); await p.waitForTimeout(500);
  check('filterPersists', (await liveTitles()).length === 2);
  await ev(() => ITV.app.screens.live.focus()); await press('UP', 20); await press('OK');
  check('clearFilters', await pickMenu(await t('live.clearFilters')));
  check('clearedAll', (await liveTitles()).length >= 12);
  // Merge setting "also similar names": Sport Arena becomes one entry (FHD stands in: best quality first).
  await ev(() => { ITV.app.lib.setPref('liveMerge', 'all'); ITV.app.lib.setPref('liveSort', 'number'); ITV.app.refreshScreens(); }); await p.waitForTimeout(300);
  titles = await liveTitles();
  check('mergeAllOneArena', titles.filter(x => /^Sport Arena/.test(x)).length === 1 && titles.indexOf('Sport Arena FHD') >= 0);
  await ev(() => { ITV.app.lib.setPref('liveMerge', 'strict'); ITV.app.refreshScreens(); }); await p.waitForTimeout(300);

  /* 5. Channel group from Live TV: Sort & filter > Add to a group > New group (typed name). */
  await ev(() => ITV.app.screens.live.focus());
  // Focus beIN in the channel list.
  const beinIdx = (await liveTitles()).indexOf('beIN Sports 1 HD');
  await press('DOWN'); await press('UP', 20); await press('DOWN'); // back to the top of the channel list
  await press('DOWN', beinIdx); await p.waitForTimeout(200);
  r.focusIdx = await ev(() => ITV.app.screens.live.channelIndex()); r.beinIdx = beinIdx; r.listNow = await liveTitles();
  check('beinFocused', await ev(() => (document.querySelector('.scr-live .live-channels .vrow.focused .chan-name') || {}).textContent === 'beIN Sports 1 HD'));
  await press('UP', beinIdx + 1); await press('OK');
  check('addToGroupItem', await pickMenu((await t('cg.add', { c: 'beIN Sports 1 HD' }))));
  check('newGroupItem', await pickMenu(await t('cg.new')));
  check('promptOpen', await ev(() => !!document.querySelector('.prompt-box')));
  await p.keyboard.type('Match Night', { delay: 40 });
  check('groupPromptDone', await promptDone());
  r.groups = await ev(() => ITV.app.lib.chGroups().map(g => ({ name: g.name, n: g.ids.length })));
  check('groupCreated', r.groups.length === 1 && r.groups[0].name === 'Match Night' && r.groups[0].n === 1);
  r.cats = await labels('.scr-live .live-cats .cat-name');
  check('groupNextToFavorites', r.cats[2] === 'Match Night' && r.cats[1] === await t('live.favorites'));
  await p.screenshot({ path: shots + '/r7-' + lang + '-groups.png' });

  /* 6. Channel list over the video: red adds the focused channel to a group. */
  const general = await chId('General TV');
  await ev(id => { const a = ITV.app; a.play(a.catalog.get(id), { context: a.visibleLive() }); }, general);
  check('generalPlays', await until(() => ITV.app.engine.state === 'playing'));
  await press(START); await p.waitForTimeout(200);
  check('zapListOpen', await ev(() => !/hidden/.test(document.querySelector('.zap-list').className)));
  await press('RED');
  check('zapGroupPicker', await ev(() => !!document.querySelector('.modal')));
  check('zapPickGroup', await pickMenu('Match Night'));
  check('zapAdded', await ev(id => ITV.app.lib.chGroups().length && ITV.app.lib.inChGroup(ITV.app.lib.chGroups()[0].id, id), general));
  await leavePlayer();

  /* 7. Switch source lists the station's other channel (quality labels), preferred quality first. */
  const beinHd = await chId('beIN Sports 1 HD');
  await ev(id => { const a = ITV.app; a.play(a.catalog.get(id)); }, beinHd);
  check('beinPlays', await until(() => ITV.app.engine.state === 'playing'));
  r.srcLine = await ev(() => document.querySelector('.osd-src').textContent);
  check('sourceLine', r.srcLine === await t('player.source', { n: 1, m: 2 }));
  await press('OK'); await p.waitForTimeout(150);
  const sw = await t('player.switchSource');
  const btns = await labels('.osd-buttons .btn');
  const at = btns.indexOf(sw), cur = await ev(() => Array.prototype.indexOf.call(document.querySelectorAll('.osd-buttons .btn'), document.querySelector('.osd-buttons .btn.focused')));
  check('switchControl', at >= 0);
  await press(at > cur ? END : START, Math.abs(at - cur)); await press('OK'); await p.waitForTimeout(200);
  r.srcMenu = await labels('.modal .mitem-label');
  check('switchMenuLabels', r.srcMenu.length === 2 && /SD/.test(r.srcMenu[1]) && r.srcMenu.every(x => !/http|clip\.webm/.test(x)));
  await p.screenshot({ path: shots + '/r7-' + lang + '-switch.png' });
  await press('DOWN'); await press('OK');
  check('switchedToSd', await until(() => /c=bein-sd/.test(document.querySelector('video').currentSrc) && ITV.app.engine.state === 'playing'));
  // Preferred quality: SD first for the backups of a channel group.
  await leavePlayer();

  /* 8. M3U catch-up: "Watch from start" on a past programme builds the URL from catchup-source. */
  const arch = await chId('Archive One');
  check('canCatchupPast', await ev(a => { const A = ITV.app, ch = A.catalog.get(a.id); return A.canCatchup(ch, { start: a.s, stop: a.e }); }, { id: arch, s: P.morning.start, e: P.morning.stop }));
  check('noCatchupDaysOnly', await ev(id => !ITV.app.canCatchup(ITV.app.catalog.get(id), { start: Date.now() - 3600000, stop: Date.now() - 60000 }), await chId('Days Only News')));
  await ev(a => { const A = ITV.app, ch = A.catalog.get(a.id), prog = A.guide.list(ch).filter(x => x.title === 'Morning Report')[0]; ITV.programmeCard(A, ch, prog, {}); }, { id: arch });
  check('watchFromStartOffered', await pickMenu('↺ ' + await t('live.watchFromStart')));
  check('catchupPlays', await until(() => ITV.app.engine.state === 'playing' && ITV.app.engine.item && ITV.app.engine.item.kind === 'catchup'));
  r.cuUrl = (await engineUrl()).replace(/^https?:\/\/[^/]+/, '');
  const d = new Date(P.morning.start), ymd = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  check('catchupTemplateUrl', r.cuUrl === '/fx/clip.webm?start=' + P.morning.start / 1000 + '&end=' + P.morning.stop / 1000 + '&d=60&t=' + ymd);
  check('urlNotShown', await ev(() => !/start=\d|clip\.webm/.test(document.body.innerText)));
  await leavePlayer();
  // Start over for the current programme, from the live player's controls.
  await ev(id => ITV.app.play(ITV.app.catalog.get(id)), arch);
  await until(() => ITV.app.engine.state === 'playing');
  await press('OK'); await p.waitForTimeout(150);
  check('startOverControl', (await labels('.osd-buttons .btn')).indexOf('↺ ' + await t('live.watchFromStart')) >= 0);
  // Live pause and rewind are offered on M3U archive channels (they resume through the template).
  check('timeshiftAllowed', await ev(id => ITV.app.canTimeshift(ITV.app.catalog.get(id)), arch));
  await leavePlayer();
  r.shiftUrl = await ev(id => { const A = ITV.app, ch = A.catalog.get(id); return A.timeshiftAt(ch, Date.now() - 60000).item.url.replace(/^https?:\/\/[^/]+/, ''); }, await chId('Shift News'));
  check('shiftUrl', /^\/fx\/clip\.webm\?c=shift&utc=\d{10}&lutc=\d{10}$/.test(r.shiftUrl));
  // Guide grid: the past programme on the archive channel carries the catch-up mark.
  await ev(id => { const A = ITV.app; A.go('guide', { channels: [A.catalog.get(id)], index: 0 }); }, arch);
  await p.waitForTimeout(300);
  await press(START, 3); await p.waitForTimeout(200);
  check('guideCuMark', await until(() => document.querySelectorAll('.scr-guide .cu-mark').length > 0, null, 3000));
  await ev(() => ITV.app.back()); await p.waitForTimeout(200);

  /* 9. Sports Center from the guide. */
  check('sportsRail', await ev(() => !!(ITV.app.catalog.topics.sports && ITV.app.catalog.topics.sports.length)));
  await ev(() => ITV.app.go('collection', { topic: 'sports' })); await p.waitForTimeout(500);
  r.sportRows = await ev(() => ITV.app.screens.collection.rowIds());
  check('sportsSections', r.sportRows[0] === 'sp-chips' && r.sportRows.indexOf('sp-live') >= 0 && r.sportRows.some(x => /^sp-day/.test(x)));
  r.sports = await ev(() => { const s = ITV.sports, A = ITV.app, chans = A.visibleLive().map(ch => ({ ch: ch, sports: !!(ch.topics && ch.topics.indexOf('sports') >= 0) }));
    const d = s.collect(chans, ch => { const k = A.guide.resolve(ch); return k ? { key: k, list: A.guide.programmes[k] } : null; }, {});
    return { live: d.live.map(e => e.prog.title + '|' + e.sport), up: d.upcoming.map(e => e.prog.title + '|' + e.sport), counts: d.counts }; });
  check('liveNowSports', r.sports.live.indexOf('Premier League: Arsenal v Chelsea|football') >= 0 && r.sports.live.indexOf('Wimbledon Highlights|tennis') >= 0);
  check('notSportsCooking', !r.sports.live.some(x => /Cooking/.test(x)));
  check('hiddenSecretOut', !r.sports.live.concat(r.sports.up).some(x => /Secret Match/.test(x)));
  check('upcomingSports', ['NBA: Lakers v Celtics|basketball', 'UFC Fight Night|fight', 'Matchday Live|football', 'مباراة كرة القدم: الهلال والنصر|football'].every(x => r.sports.up.indexOf(x) >= 0));
  r.chips = await ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-collection .card-chip .chip-name'), x => x.textContent));
  check('chipsFromGuide', r.chips.indexOf(await t('sport.football')) >= 0 && r.chips.indexOf(await t('sport.basketball')) >= 0 && r.chips.indexOf(await t('sport.golf')) < 0);
  await p.screenshot({ path: shots + '/r7-' + lang + '-sports.png' });
  // Pick the Basketball chip: only basketball remains in Live now / upcoming.
  await ev(() => ITV.app.screens.collection.focus());
  const bIdx = r.chips.indexOf(await t('sport.basketball'));
  await press(END, bIdx); await press('OK'); await p.waitForTimeout(400);
  r.afterChip = await ev(() => ITV.app.screens.collection.rowIds());
  check('chipFilters', r.afterChip.indexOf('sp-live') < 0 && r.afterChip.some(x => /^sp-day/.test(x)) && (await ev(() => ITV.app.screens.collection.params.sport)) === 'basketball');
  // Remind me from an upcoming card (programme card).
  await press('DOWN'); await p.waitForTimeout(200);
  await press('OK'); await p.waitForTimeout(200);
  check('remindOffered', await pickMenu(await t('remind.set')));
  check('reminderSet', await ev(a => ITV.app.lib.hasReminder(a.id, a.s), { id: beinHd, s: P.nba.start }) || await ev(a => ITV.app.lib.reminderCount() > 0));
  // Programme search ("On TV") finds sports programmes by title and by guide category.
  r.search = await ev(() => { const g = ITV.app.guide, n = Date.now(); return { arsenal: g.search('arsenal', n, n + 86400000).length, football: g.search('football', n, n + 86400000).map(x => x.prog.title) }; });
  check('onTvSearchSports', r.search.arsenal === 1 && r.search.football.indexOf('Matchday Live') >= 0);

  /* 10. Kids-style rule: hiding the Sports category empties the Sports Center's channel rows. */
  await ev(() => { const L = ITV.app.lib; if (!L.isHidden('live', 'Sports')) L.toggleHidden('live', 'Sports'); ITV.app.go('collection', { topic: 'sports' }); }); await p.waitForTimeout(400);
  r.hiddenSports = await ev(() => ITV.app.screens.collection.rowIds());
  check('hiddenRespected', r.hiddenSports.indexOf('live|Sports') < 0);
  await ev(() => { const L = ITV.app.lib; L.toggleHidden('live', 'Sports'); });

  /* 11. Review fixes (rounds 7 and 6). */
  // Sports chip: the chosen chip keeps the focus although "All sports" now comes first (F3).
  await ev(() => ITV.app.go('collection', { topic: 'sports' })); await p.waitForTimeout(500);
  await ev(() => ITV.app.screens.collection.focus());
  const chipNames = await ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-collection .card-chip .chip-name'), x => x.textContent));
  const bAt = chipNames.indexOf(await t('sport.basketball'));
  await press(END, bAt); await press('OK'); await p.waitForTimeout(400);
  const focusedChip = () => ev(() => (document.querySelector('.scr-collection .card-chip.focused .chip-name') || {}).textContent);
  r.chipFocus = { focused: await focusedChip(), hero: await ev(() => (document.querySelector('.scr-collection .hero-title') || {}).textContent) };
  check('chipKeepsFocus', r.chipFocus.focused === await t('sport.basketball') && r.chipFocus.hero === await t('sport.basketball'));
  await press('OK'); await p.waitForTimeout(400);
  check('chipOkAgainStays', (await ev(() => ITV.app.screens.collection.params.sport)) === 'basketball');
  // Live channel heroes show the channel logo again (F3 / F2), and the live meta isolates titles and times (F8).
  await press('DOWN'); await p.waitForTimeout(400);
  check('heroLogo', await ev(() => !!document.querySelector('.scr-collection .hero-logo .art')));
  r.heroMeta = await ev(() => { const m = document.querySelector('.scr-collection .hero-meta'); return m ? { iso: m.querySelectorAll('.iso').length, dir: m.getAttribute('dir'), time: (m.querySelector('.iso[dir=ltr]') || {}).textContent } : null; });
  check('heroMetaIsolated', r.heroMeta && r.heroMeta.iso >= 1 && r.heroMeta.dir !== 'auto');
  await p.screenshot({ path: shots + '/r7-' + lang + '-fix-sports.png' });
  await ev(() => ITV.app.screens.collection.params.sport = '');
  // Toasts do not cover the Live Sort & filter button (F9).
  await ev(() => ITV.app.go('live')); await p.waitForTimeout(500);
  await ev(() => { ITV.app.screens.live.focus(); }); await press('UP', 20);
  await ev(s => ITV.app.toast(s), await t('cg.added', { g: 'Match Night Specials' }));
  await p.waitForTimeout(300);
  r.toastRects = await ev(() => { const a = document.querySelector('.toast').getBoundingClientRect(), o = document.querySelector('.scr-live .live-opts').getBoundingClientRect(); return { toast: [a.left, a.top, a.right, a.bottom], opts: [o.left, o.top, o.right, o.bottom] }; });
  const ov = (A, B) => A[0] < B[2] && B[0] < A[2] && A[1] < B[3] && B[1] < A[3];
  check('toastClearOfOpts', !ov(r.toastRects.toast, r.toastRects.opts));
  await p.screenshot({ path: shots + '/r7-' + lang + '-fix-toast.png' });
  await p.waitForTimeout(3000);
  // Preview on: full screen from the preview keeps the station's sources (F1, high).
  await ev(() => { ITV.app.lib.setPref('preview', true); ITV.app.refreshScreens(); });
  await ev(() => ITV.app.go('live')); await p.waitForTimeout(500);
  await ev(() => ITV.app.screens.live.focus());
  const bIdx2 = (await liveTitles()).indexOf('beIN Sports 1 HD');
  await press('DOWN'); await press('UP', 20); await press('DOWN');
  await press('DOWN', bIdx2);
  check('previewStarted', await until(() => ITV.app.engine.preview && ITV.app.engine.state === 'playing' && ITV.app.engine.item.title === 'beIN Sports 1 HD', null, 10000));
  await press('OK');
  check('previewPromoted', await until(() => ITV.app.top().name === 'player' && !ITV.app.engine.preview));
  r.promotedUrls = await ev(() => ({ n: ITV.app.engine.urls.length, want: (ITV.app.liveSources(ITV.app.engine.item) || { urls: [] }).urls.length }));
  check('promotedKeepsSources', r.promotedUrls.n === 2 && r.promotedUrls.want === 2);
  await press('OK'); await p.waitForTimeout(200);
  check('switchAfterPreview', (await labels('.osd-buttons .btn')).indexOf(await t('player.switchSource')) >= 0);
  // Midnight theme: the player's key hints stay see-through over the video (F2, tv-compat).
  await ev(() => { ITV.app.lib.setPref('theme', 'midnight'); ITV.app.applyTheme(); }); await p.waitForTimeout(200);
  r.midHints = await ev(() => { const x = document.querySelector('.osd-hints .hints'); return x ? getComputedStyle(x).backgroundColor : 'none'; });
  check('midnightOsdHintsClear', r.midHints === 'rgba(0, 0, 0, 0)' || r.midHints === 'transparent');
  await p.screenshot({ path: shots + '/r7-' + lang + '-fix-midnight-osd.png' });
  await ev(() => { ITV.app.lib.setPref('theme', 'oled'); ITV.app.applyTheme(); ITV.app.lib.setPref('preview', false); });
  await leavePlayer();

  r.errors = errors;
  check('noPageErrors', !errors.length);
  console.log(JSON.stringify(r, null, 1));
  console.log(fail.length ? 'FAILED: ' + fail.join(', ') : 'r7 ' + lang + ': all checks passed');
  await b.close();
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
