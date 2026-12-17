// Round 11 checks in desktop Chromium (not TV evidence): accessibility. The polite live region says the focused
// item once focus settles (cards, rail, dialogs), a held arrow key speaks only where it stops, dialogs are ARIA
// dialogs, focus survives background updates, Settings > Display > Reduce motion (no transitions, no zoom on
// focus, no spotlight rotation or crossfade; survives a reload), Read focused item off empties the region, and
// the High contrast theme's text contrast (WCAG formula on computed colours over solid backgrounds).
// Whether a TV screen reader reads the live region is DEVICE VALIDATION REQUIRED.
// Usage: node test/e2e/r6-fixtures.js <fixtures>; (re)start node test/e2e/serve.js <fixtures> &;
// then SHOTS=/tmp/shots node test/e2e/r11.js [en|ar]
const { chromium } = require('playwright');
const os = require('os');
const setup = require('./r6-setup.js');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape' };
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const shots = process.env.SHOTS || os.tmpdir();

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })).newPage();
  const errors = [], r = {}, fail = [];
  p.on('pageerror', e => errors.push(e.message));
  const press = async (k, n = 1, gap = 140) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(gap); } };
  const ev = (f, a) => p.evaluate(f, a);
  const check = (name, ok) => { r[name] = !!ok; if (!ok) fail.push(name); };
  const END = lang === 'ar' ? 'LEFT' : 'RIGHT', START = lang === 'ar' ? 'RIGHT' : 'LEFT';
  const t = (k, v) => ev(a => ITV.i18n.t(a[0], a[1]), [k, v]);
  const top = () => ev(() => ITV.app.top().name);
  const live = () => ev(() => document.getElementById('a11yLive').textContent);
  const settle = () => p.waitForTimeout(600); // the announcer waits 350 ms after the last key
  const focusedTitle = (sel) => ev(s => { const e = document.querySelector(s); return e ? e.textContent : null; }, sel);
  const shot = (n) => p.screenshot({ path: shots + '/r11-' + lang + '-' + n + '.png' });
  const zone = () => ev(() => ITV.app.screens.home.zone());
  const dotOn = () => ev(() => Array.prototype.indexOf.call(document.querySelectorAll('.scr-home .hero-feat .hero-dot'), document.querySelector('.scr-home .hero-feat .hero-dot.on')));

  await setup.open(p, lang);
  check('home', (await top()) === 'home');

  /* 1. Markup and defaults. */
  const markup = await ev(() => {
    const l = document.getElementById('a11yLive'), cs = getComputedStyle(l);
    return { role: l.getAttribute('role'), live: l.getAttribute('aria-live'), atomic: l.getAttribute('aria-atomic'), w: l.getBoundingClientRect().width,
      clip: cs.overflow, rail: document.getElementById('rail').getAttribute('aria-label'), video: document.getElementById('video').getAttribute('aria-hidden'),
      body: document.body.className, prefs: [ITV.app.lib.pref('reduceMotion'), ITV.app.lib.pref('a11ySpeak')], appinfo: null };
  });
  r.markup = markup;
  check('liveRegion', markup.role === 'status' && markup.live === 'polite' && markup.atomic === 'true' && markup.w <= 1 && markup.clip === 'hidden');
  check('railLabelTranslated', markup.rail === await t('a11y.nav'));
  check('defaults', !/reduce-motion/.test(markup.body) && markup.prefs[0] === false && markup.prefs[1] === true);

  /* 2. Spoken focus on Home cards. */
  await press('DOWN'); await press(END); await settle();
  const cardTitle = await focusedTitle('.scr-home .card.focused .card-title');
  r.cardTitle = cardTitle; r.liveCard = await live();
  check('saysFocusedCard', !!cardTitle && (await live()).indexOf(cardTitle) >= 0);
  check('focusedTextMatches', (await live()) === await ev(() => { const e = document.querySelector('.scr-home .card.focused'); return ITV.a11y.labelOf(e); }));
  // A held arrow key: one announcement where it stops (count writes with a MutationObserver).
  await ev(() => { window.__liveWrites = 0; new MutationObserver(() => { window.__liveWrites++; }).observe(document.getElementById('a11yLive'), { childList: true, characterData: true, subtree: true }); });
  // (Movies grid: many cards in a row, so four quick steps really move four times.)
  await ev(() => ITV.app.go('movies')); await p.waitForTimeout(500); await settle();
  await press(END); await settle();
  const burstFrom = await ev(() => ITV.app.focusedText());
  await ev(() => { window.__liveWrites = 0; });
  await press('DOWN', 1, 60); await press(END, 3, 60); await settle();
  r.writesAfterBurst = await ev(() => window.__liveWrites);
  const burstTo = await ev(() => ITV.app.focusedText());
  r.burst = [burstFrom, burstTo];
  check('burstSpeaksOnce', burstFrom !== burstTo && r.writesAfterBurst === 1 && (await live()) === burstTo);
  await ev(() => ITV.app.go('home')); await p.waitForTimeout(500); await press('DOWN'); await press(END); await settle();
  // Same item again (a key that moves nothing): no new write.
  await press(lang === 'ar' ? 'RIGHT' : 'LEFT'); await press(END); await settle();
  const before = await ev(() => window.__liveWrites);
  await ev(() => ITV.app.a11yPoke()); await settle();
  check('noRepeat', (await ev(() => window.__liveWrites)) === before);

  /* 3. The rail. */
  await ev(() => ITV.app.focusRail()); await ev(() => ITV.app.a11yPoke()); await settle();
  r.liveRail = await live();
  check('saysRailItem', (await live()) === await ev(() => document.querySelector('#rail .rail-item.focused .rail-label').textContent));
  await press(END); await settle();
  check('backToContent', await ev(() => ITV.app.zone === 'content'));

  /* 4. Dialogs: role, name, title said with the focused item. */
  const exitTitle = 'Dialog ' + lang;
  await ev(tt => ITV.ui.confirm(tt, function () {}, null, { safe: true }), exitTitle);
  await ev(() => ITV.app.a11yPoke()); await settle();
  const dlg = await ev(() => { const m = document.querySelector('.modal'); return { role: m.getAttribute('role'), modal: m.getAttribute('aria-modal'), label: m.getAttribute('aria-label') }; });
  r.dialog = dlg; r.liveDialog = await live();
  check('dialogRole', dlg.role === 'dialog' && dlg.modal === 'true' && dlg.label === exitTitle);
  check('dialogTitleSaid', (await live()) === exitTitle + '. ' + await t('common.cancel'));
  await press('UP'); await settle();
  check('dialogItemSaid', (await live()) === await t('common.yes'));
  await press('BACK'); await settle();
  check('dialogClosed', !(await ev(() => !!document.querySelector('.modal'))));

  /* 5. Focus survives background updates (refreshScreens, as a background catalog refresh calls it). */
  await ev(() => ITV.app.go('movies')); await p.waitForTimeout(500);
  await press('DOWN'); await press(END); await press(END); await settle();
  const moviesBefore = await ev(() => ITV.app.focusedText());
  await ev(() => ITV.app.refreshScreens()); await p.waitForTimeout(400);
  const moviesAfter = await ev(() => ITV.app.focusedText());
  r.moviesFocus = [moviesBefore, moviesAfter];
  check('focusKeptMovies', !!moviesBefore && moviesBefore === moviesAfter && await ev(() => !!document.querySelector('.scr-movies .focused, .scr-browse .focused, .focused')));
  await ev(() => ITV.app.go('home')); await p.waitForTimeout(400);
  await press('DOWN'); await settle();
  const homeBefore = await ev(() => ITV.app.focusedText());
  // A real background refresh (cache + network read of the same playlist), then the screens refresh.
  await ev(() => new Promise(res => ITV.app.refresh({ quiet: true }, () => res())));
  // Home rebuilds rows in the background (the Sports row in slices): the focus may stand on a neighbour for a
  // moment, never on nothing, and returns to the same title once its row is back.
  const t0 = Date.now(); let lostAt = null;
  while (Date.now() - t0 < 6000) {
    const s = await ev(() => ({ txt: ITV.app.focusedText(), any: !!document.querySelector('.scr-home .focused') }));
    if (!s.any) lostAt = Date.now() - t0;
    if (s.txt === homeBefore) break;
    await p.waitForTimeout(150);
  }
  const homeAfter = await ev(() => ITV.app.focusedText());
  r.homeFocus = [homeBefore, homeAfter, Date.now() - t0];
  check('focusNeverLostHome', lostAt === null);
  check('focusKeptHome', !!homeBefore && homeBefore === homeAfter);

  /* 6. Reduce motion (Settings > Display). */
  await ev(() => ITV.app.go('settings', { section: 'display' })); await p.waitForTimeout(400);
  const rowsTxt = () => ev(() => Array.prototype.map.call(document.querySelectorAll('.set-rows .set-row'), x => x.textContent));
  const RM = await t('set.reduceMotion'), SPK = await t('set.a11ySpeak');
  const rmIdx = (await rowsTxt()).findIndex(x => x.indexOf(RM) >= 0);
  const spIdx = (await rowsTxt()).findIndex(x => x.indexOf(SPK) >= 0);
  const TH = await t('set.theme');
  const themeIdx = (await rowsTxt()).findIndex(x => x.indexOf(TH) >= 0);
  r.displayRows = await rowsTxt();
  check('rowsAppendedAfterTheme', themeIdx >= 0 && rmIdx === themeIdx + 1 && spIdx === themeIdx + 2);
  check('reduceMotionOffShown', (await rowsTxt())[rmIdx].indexOf(await t('common.off')) >= 0);
  await press(END); await press('DOWN', rmIdx); await settle();
  check('rowSpoken', (await live()).indexOf(RM) === 0);
  await press('OK'); await p.waitForTimeout(250);
  check('reduceMotionOn', await ev(() => ITV.app.lib.pref('reduceMotion') === true && /reduce-motion/.test(document.body.className)));
  check('reduceMotionValue', (await rowsTxt())[rmIdx].indexOf(await t('common.on')) >= 0);
  await shot('settings-display');
  await ev(() => ITV.app.go('home')); await p.waitForTimeout(500);
  await press('DOWN');
  const motion = await ev(() => {
    const card = document.querySelector('.scr-home .card.focused'), cs = getComputedStyle(card);
    const track = document.querySelector('.rows-track'), scr = document.querySelector('.scr-home');
    return { tr: cs.transitionDuration, tf: cs.transform, track: track ? getComputedStyle(track).transitionDuration : '0s', anim: getComputedStyle(scr).animationName,
      spin: getComputedStyle(document.querySelector('.spinner')).animationName };
  });
  r.motion = motion;
  check('noTransitions', motion.tr === '0s' && motion.track === '0s');
  check('noZoomOnFocus', motion.tf === 'none');
  check('noScreenFade', motion.anim === 'none');
  check('spinnerStillTurns', motion.spin === 'spin');
  check('focusRingKept', /255, 255, 255|255, 212, 0/.test(await ev(() => getComputedStyle(document.querySelector('.scr-home .card.focused .art')).boxShadow)));
  // The hero: no idle rotation. On the plain spotlight the next title by hand replaces the
  // last at once (no crossfade); on the one-decision card the same presses only move along
  // the named alternatives and the card itself stays put.
  for (let i = 0; i < 8 && (await zone()) !== 'hero'; i++) await press('UP');
  check('heroZone', (await zone()) === 'hero');
  const d0 = await dotOn();
  const sig0 = await ev(() => ITV.app.screens.home.decisionSignal());
  const title0 = await ev(() => document.querySelector('.scr-home .hero-feat .hero-title').textContent);
  await p.waitForTimeout(9800);
  check('noRotation', (await dotOn()) === d0);
  await press(END); await press(END); await p.waitForTimeout(60);
  r.heroBoxes = await ev(() => ({ boxes: document.querySelectorAll('.scr-home .hero-feat').length, fading: document.querySelectorAll('.scr-home .fading').length }));
  check('manualNextNoFade', sig0
    ? (await ev(() => document.querySelector('.scr-home .hero-feat .hero-title').textContent)) === title0 && r.heroBoxes.boxes === 1 && r.heroBoxes.fading === 0
    : (await dotOn()) === (d0 + 1) % (await ev(() => ITV.app.screens.home.featuredIds().length)) && r.heroBoxes.boxes === 1 && r.heroBoxes.fading === 0);
  await shot('home-reduced');
  await press('DOWN');
  // Survives a reload.
  await ev(() => ITV.app.lib.flush());
  await p.reload(); await p.waitForTimeout(2500);
  check('reduceMotionKept', await ev(() => /reduce-motion/.test(document.body.className)));

  /* 7. Read focused item off: the region empties and stays empty. */
  await ev(() => ITV.app.go('settings', { section: 'display' })); await p.waitForTimeout(400);
  await press(END); await press('DOWN', spIdx); await press('OK'); await p.waitForTimeout(250);
  check('speakOff', await ev(() => ITV.app.lib.pref('a11ySpeak') === false) && (await live()) === '');
  await press('UP'); await settle();
  check('silentWhenOff', (await live()) === '');
  await press('DOWN'); await press('OK'); await settle(); // on again
  check('speakOnAgain', await ev(() => ITV.app.lib.pref('a11ySpeak') === true));
  await press('UP'); await settle();
  check('speaksAgain', (await live()).indexOf(RM) === 0);
  // Back to the defaults.
  await ev(() => { ITV.app.lib.setPref('reduceMotion', false); ITV.app.applyMotion(); });
  check('reduceMotionOff', await ev(() => !/reduce-motion/.test(document.body.className)));

  /* 8. High contrast: WCAG contrast of visible text over solid backgrounds (Home, Movies, Settings, a dialog). */
  await ev(() => { ITV.app.lib.setPref('theme', 'contrast'); ITV.app.applyTheme(); });
  const contrast = () => ev(() => {
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(',').map(Number); return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 }; };
    const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const blend = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
    // Effective background: blend the ancestors' colours down to black; unknown over an image (skipped).
    const bgOf = (e) => {
      const stack = [];
      for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.backgroundImage && cs.backgroundImage !== 'none' && !/gradient/.test(cs.backgroundImage)) return null;
        const c = parse(cs.backgroundColor); if (c && c.a > 0) stack.push(c);
        if (c && c.a === 1) break;
      }
      let base = { r: 0, g: 0, b: 0, a: 1 };
      for (let i = stack.length - 1; i >= 0; i--) base = blend(stack[i], base);
      return base;
    };
    const out = [];
    document.querySelectorAll('body *').forEach(e => {
      let own = ''; e.childNodes.forEach(n => { if (n.nodeType === 3) own += n.nodeValue.trim(); });
      if (!own || !e.offsetParent) return;
      const rc = e.getBoundingClientRect(); if (rc.width < 1 || rc.bottom < 0 || rc.top > 1080 || rc.right < 0 || rc.left > 1920) return;
      if (e.closest('.hero') || e.closest('.art')) return; // text over artwork relies on scrims (not measured)
      const cs = getComputedStyle(e); if (+cs.opacity === 0 || cs.visibility === 'hidden') return;
      const fg = parse(cs.color), bg = bgOf(e); if (!fg || !bg) return;
      const f = blend(fg, bg), L1 = lum(f), L2 = lum(bg);
      out.push({ k: e.className + ':' + own.slice(0, 16), ratio: (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05) });
    });
    out.sort((a, b) => a.ratio - b.ratio);
    return { n: out.length, min: out.length ? +out[0].ratio.toFixed(2) : null, low: out.filter(x => x.ratio < 4.5).slice(0, 8).map(x => x.k + ' ' + x.ratio.toFixed(2)) };
  });
  r.contrast = {};
  await ev(() => ITV.app.go('home')); await p.waitForTimeout(500); await press('DOWN');
  r.contrast.home = await contrast();
  await ev(() => ITV.app.go('movies')); await p.waitForTimeout(500);
  r.contrast.movies = await contrast();
  await ev(() => ITV.app.go('settings', { section: 'display' })); await p.waitForTimeout(400);
  r.contrast.settings = await contrast();
  await ev(() => ITV.ui.confirm('Contrast check', function () {}, null, { safe: true })); await p.waitForTimeout(200);
  r.contrast.dialog = await contrast();
  await shot('contrast-dialog');
  await press('BACK');
  check('contrastAA', ['home', 'movies', 'settings', 'dialog'].every(k => r.contrast[k].n > 0 && r.contrast[k].min >= 4.5));
  check('contrastFocusRing', /255, 212, 0/.test(await ev(() => { const e = document.querySelector('.scr-settings .vrow.focused'); return e ? getComputedStyle(e).boxShadow : ''; })));
  await ev(() => { ITV.app.lib.setPref('theme', 'oled'); ITV.app.applyTheme(); ITV.app.lib.flush(); });

  r.errors = errors;
  check('noPageErrors', !errors.length);
  console.log(JSON.stringify(r, null, 1));
  console.log(fail.length ? 'FAIL: ' + fail.join(', ') : 'r11 ' + lang + ': all checks passed');
  await b.close();
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
