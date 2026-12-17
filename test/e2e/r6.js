// Round 6 checks in desktop Chromium (not TV evidence): the Home spotlight (reach, actions, no idle
// rotation while focused), card quality tags, the next-episode action and marker, themes, the single focus treatment,
// player hints, the Sports-on-now row, the 24 px text floor and RTL mirroring.
// Usage: node test/e2e/r6-fixtures.js <fixtures>; (re)start node test/e2e/serve.js <fixtures> &;
// then SHOTS=/tmp/shots node test/e2e/r6.js [en|ar]
const { chromium } = require('playwright');
const os = require('os');
const setup = require('./r6-setup.js');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape', YELLOW: 'y' };
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const shots = process.env.SHOTS || os.tmpdir();

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })).newPage();
  const errors = [], r = {}, fail = [];
  p.on('pageerror', e => errors.push(e.message));
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(140); } };
  const ev = (f, a) => p.evaluate(f, a);
  const check = (name, ok) => { r[name] = !!ok; if (!ok) fail.push(name); };
  const END = lang === 'ar' ? 'LEFT' : 'RIGHT', START = lang === 'ar' ? 'RIGHT' : 'LEFT';
  const t = (k, v) => ev(a => ITV.i18n.t(a[0], a[1]), [k, v]);
  const top = () => ev(() => ITV.app.top().name);
  const home = () => ev(() => ITV.app.screens.home);
  const zone = () => ev(() => ITV.app.screens.home.zone());
  const shot = (n) => p.screenshot({ path: shots + '/r6-' + lang + '-' + n + '.png' });
  // Elements showing text smaller than the 24 px floor (visible ones only).
  const smallText = () => ev(() => {
    const out = [];
    document.querySelectorAll('body *').forEach(e => {
      if (!e.offsetParent && getComputedStyle(e).position !== 'fixed') return;
      let own = '';
      e.childNodes.forEach(n => { if (n.nodeType === 3) own += n.nodeValue.trim(); });
      if (!own) return;
      const r = e.getBoundingClientRect();
      if (r.width < 1 || r.bottom < 0 || r.top > 1080 || r.right < 0 || r.left > 1920) return;
      const fs = parseFloat(getComputedStyle(e).fontSize);
      if (fs < 24) out.push(e.className + ':' + fs + ':' + own.slice(0, 20));
    });
    return out;
  });

  await setup.open(p, lang);
  const ITV_T_THEME = await t('set.theme'), ITV_T_PAUSE = await t('player.hintPause'), ITV_T_GUIDE = await t('hint.guide');
  check('opensOnRows', (await top()) === 'home' && (await zone()) === 'rows');
  const feat = await ev(() => ITV.app.screens.home.featuredIds().map(id => { const it = ITV.app.catalog.get(id); return { kind: it.kind, art: !!(it.logo || it.backdrop) }; }));
  r.featured = feat.length;
  check('featuredPicked', feat.length >= 3 && feat.length <= 5 && feat.every(f => /^(movie|series|episode)$/.test(f.kind)) && feat.every(f => f.art));
  check('sportsRowOnHome', (await ev(() => ITV.app.screens.home.rowIds())).indexOf('sportsLive') >= 0);
  r.rows = await ev(() => ITV.app.screens.home.rowIds());
  check('rowOrder', r.rows[0] === 'continue' && r.rows.indexOf('sportsLive') > 0 && r.rows.indexOf('sportsLive') < r.rows.indexOf('topic-sports') && r.rows.indexOf('topic-sports') < r.rows.indexOf('movies'));
  r.textFloorHome = await smallText();
  check('textFloorHome', !r.textFloorHome.length);

  // Up from the first row: the spotlight with its actions; the first is the primary one. (A data refresh keeps
  // the focus on the row it was on, which may no longer be the first: Up until the spotlight.)
  for (let i = 0; i < 8 && (await zone()) !== 'hero'; i++) await press('UP');
  check('heroZone', (await zone()) === 'hero' && await ev(() => /hero-on/.test(document.querySelector('.scr-home').className)));
  const acts = await ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-home .hero-feat .hero-actions .btn'), x => ({ t: x.textContent, p: /btn-primary/.test(x.className), f: /focused/.test(x.className) })));
  r.actions = acts.map(a => a.t);
  // One-decision hero: the half-watched film is the decision, with a written reason, a big
  // Resume, two named alternatives and More info; no position dots.
  check('heroActions', acts.length === 4 && acts[0].p && acts[0].f && acts[3].t === await t('feat.info'));
  check('heroAlternatives', acts[1].t.indexOf(await t('decision.orThis')) === 0 && acts[2].t.indexOf(await t('decision.orThis')) === 0);
  check('heroSignal', ['continue', 'almostDone'].indexOf(await ev(() => ITV.app.screens.home.decisionSignal())) >= 0);
  check('heroReason', await ev(() => { const x = document.querySelector('.scr-home .hero-feat .hero-reason'); return !!x && x.textContent.length > 3; }));
  // The half-watched film comes first (Continue Watching) and offers Resume at its position.
  check('heroResume', acts[0].t.indexOf(await t('common.resume')) === 0 && /30:34/.test(acts[0].t));
  check('heroMeta', await ev(() => { const m = document.querySelector('.scr-home .hero-feat .hero-meta'); return !!m && /4K/.test(m.textContent) && /2021/.test(m.textContent) && /★/.test(m.textContent); }));
  check('heroDots', (await ev(() => document.querySelectorAll('.scr-home .hero-feat .hero-dot').length)) === 0);
  await p.waitForTimeout(500); await shot('home-featured');
  // Focus treatment: a white ring on the focused button.
  check('ringOnButton', /255, 255, 255/.test(await ev(() => getComputedStyle(document.querySelector('.scr-home .hero-actions .btn.focused')).boxShadow)));

  // No idle rotation: while the decision has the focus, its title stays put past the old 9 s.
  const heroTitle = () => ev(() => document.querySelector('.scr-home .hero-feat .hero-title').textContent);
  const title0 = await heroTitle();
  await p.waitForTimeout(9600);
  check('noIdleRotation', (await heroTitle()) === title0);
  await press(END, 3); // to "More info", past both alternatives
  // Past the last action the card stays put: alternatives are chosen by name, never by cycling.
  await press(END); await p.waitForTimeout(500);
  check('noCyclePastLast', (await heroTitle()) === title0);
  check('heroButtonKept', await ev(() => { const b = document.querySelectorAll('.scr-home .hero-actions .btn'); return b.length === 4 && /focused/.test(b[3].className); }));
  // Choosing an alternative makes it the decision, with Play focused again.
  await press(START, 2); await press('OK'); await p.waitForTimeout(500);
  check('alternativeChosen', (await heroTitle()) !== title0 &&
    await ev(() => { const b = document.querySelectorAll('.scr-home .hero-actions .btn'); return /focused/.test(b[0].className); }));
  // More info opens the title; Back returns to the hero.
  await press(END, 3); await press('OK'); await p.waitForTimeout(500);
  check('moreInfo', (await top()) === 'detail');
  await press('BACK'); await p.waitForTimeout(300);
  check('backToHero', (await top()) === 'home' && (await zone()) === 'hero');
  // The rail open: no rotation.
  await press(START, 3); await p.waitForTimeout(200);
  const railTitle = await heroTitle(), railOpen = await ev(() => ITV.app.zone === 'rail');
  await p.waitForTimeout(2000);
  check('noRotationWithRail', railOpen && (await heroTitle()) === railTitle);
  await press(END); await p.waitForTimeout(200);
  check('backFromRail', (await zone()) === 'hero' && await ev(() => ITV.app.zone === 'content'));
  await press('DOWN');
  check('downToRows', (await zone()) === 'rows' && !(await ev(() => /hero-on/.test(document.querySelector('.scr-home').className))));
  check('ringOnCard', /255, 255, 255/.test(await ev(() => getComputedStyle(document.querySelector('.scr-home .card.focused .art')).boxShadow)));

  // Movies: quality tags on posters; list focus is an inset ring.
  await ev(() => ITV.app.go('movies')); await p.waitForTimeout(500);
  check('qualityTag', await ev(() => Array.prototype.some.call(document.querySelectorAll('.browse-grid .qbadge'), x => x.textContent === '4K')));
  check('insetRingOnList', /inset/.test(await ev(() => getComputedStyle(document.querySelector('.browse-cats .vrow.focused')).boxShadow)));
  r.textFloorMovies = await smallText();
  check('textFloorMovies', !r.textFloorMovies.length);

  // Series page: one episode finished, so the action is "Next episode S1 E2" and that episode is marked.
  await ev(() => ITV.app.openItem(ITV.app.catalog.kinds.series[0])); await p.waitForTimeout(600);
  const primary = await ev(() => document.querySelector('.detail-buttons .btn-primary').textContent);
  r.seriesPrimary = primary;
  check('nextEpisodeAction', primary === await t('feat.nextEp', { e: await t('detail.epShort', { s: 1, e: 2 }) }));
  check('nextEpisodeMarked', await ev(() => { const n = document.querySelector('.detail-episodes .ep-next'); return !!n && /E02/.test(n.textContent) && !!n.querySelector('.ep-tag'); }));
  check('episodeStills', (await ev(() => document.querySelectorAll('.detail-episodes .ep-thumb').length)) >= 3);
  r.textFloorDetail = await smallText();
  check('textFloorDetail', !r.textFloorDetail.length);
  await shot('series');

  // Themes: Settings > Display > Theme cycles True black -> Midnight -> High contrast -> True black.
  await ev(() => ITV.app.go('settings', { section: 'display' })); await p.waitForTimeout(400);
  const rowsTxt = () => ev(() => Array.prototype.map.call(document.querySelectorAll('.set-rows .set-row'), x => x.textContent));
  const themeIdx = (await rowsTxt()).findIndex(x => x.indexOf(ITV_T_THEME) >= 0);
  check('themeRow', themeIdx >= 0 && (await rowsTxt())[themeIdx].indexOf(await t('theme.oled')) >= 0);
  await press(END); await press('DOWN', themeIdx); await press('OK'); await p.waitForTimeout(200);
  check('midnight', await ev(() => /theme-midnight/.test(document.body.className) && getComputedStyle(document.querySelector('.scr-settings')).backgroundColor === 'rgb(11, 18, 32)'));
  await shot('theme-midnight');
  await press('OK'); await p.waitForTimeout(200);
  check('contrast', await ev(() => /theme-contrast/.test(document.body.className) && /255, 212, 0/.test(getComputedStyle(document.querySelector('.set-rows .vrow.focused')).boxShadow)));
  await shot('theme-contrast');
  await press('OK'); await p.waitForTimeout(200);
  check('oledAgain', await ev(() => !/theme-/.test(document.body.className) && ITV.app.lib.pref('theme') === 'oled' && getComputedStyle(document.querySelector('.scr-settings')).backgroundColor === 'rgb(0, 0, 0)'));
  // Survives a restart.
  await ev(() => { ITV.app.lib.setPref('theme', 'midnight'); ITV.app.lib.flush(); });
  await p.reload(); await p.waitForTimeout(2500);
  check('themeKept', await ev(() => /theme-midnight/.test(document.body.className)));
  await ev(() => { ITV.app.lib.setPref('theme', 'oled'); ITV.app.applyTheme(); });

  // Player: context hints (video: pause / seek / controls / Red cinema; live: controls / channel / guide / favorite).
  await ev(() => ITV.app.play(ITV.app.catalog.kinds.movie[1], { restart: true })); await p.waitForTimeout(1500);
  const vodHints = await ev(() => Array.prototype.map.call(document.querySelectorAll('.osd-hints .hint'), x => x.textContent));
  r.vodHints = vodHints;
  check('vodHints', vodHints.length === 4 && vodHints[0].indexOf(ITV_T_PAUSE) >= 0);
  await shot('player-vod');
  await press('BACK'); await p.waitForTimeout(400);
  await ev(() => ITV.app.play(ITV.app.catalog.kinds.live[1])); await p.waitForTimeout(1500);
  const liveHints = await ev(() => Array.prototype.map.call(document.querySelectorAll('.osd-hints .hint'), x => x.textContent));
  r.liveHints = liveHints;
  check('liveHints', liveHints.length === 4 && liveHints.some(x => x.indexOf(ITV_T_GUIDE) >= 0));
  await press('OK'); await p.waitForTimeout(300);
  check('buttonsHints', (await ev(() => document.querySelectorAll('.osd-hints .hint').length)) === 2);
  await press('BACK'); await press('BACK'); await p.waitForTimeout(400);

  // RTL: the spotlight text sits on the right in Arabic, on the left in English.
  await ev(() => ITV.app.go('home')); await p.waitForTimeout(400);
  for (let i = 0; i < 8 && (await zone()) !== 'hero'; i++) await press('UP');
  await p.waitForTimeout(300);
  const box = await ev(() => { const r = document.querySelector('.scr-home .hero-feat').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right) }; });
  r.heroBox = box;
  check('mirrored', lang === 'ar' ? box.r === 1740 : box.l === 180);
  await shot('home-featured-2');

  r.errors = errors;
  check('noPageErrors', !errors.length);
  console.log(JSON.stringify({ lang, fail, r }, null, 1));
  await b.close();
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
