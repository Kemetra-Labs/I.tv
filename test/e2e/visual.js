// L3 visual regression and focus / truncation / localization checks in desktop Chromium (explicitly triggered;
// never part of `npm test` or the always-on CI). Desktop screenshots do NOT prove TV readability, colour, overscan,
// pointer behaviour or screen-reader output: those stay DEVICE VALIDATION REQUIRED on a real set.
//
// Determinism: synthetic fixtures drawn by lab.js (no real artwork), the page clock starts at a FIXED time (guide
// and "now" lines always line up the same), timezone UTC, locale en-US, scale 1, CSS animations disabled for the
// capture, and dynamic regions masked (rail clock, playback times / progress fill; the video picture and toasts are hidden for the capture).
//
// Matrix: EN and AR (RTL) x { 1920x1080, 1280x720 (the 1920x1080 app scaled to a 720p panel, as webOS does),
// High contrast, Large text, Reduce motion }; screens: Home, Live, Guide, movie detail, series detail, player
// overlay (fixture clip, paused), Settings > Display, Settings > Phone companion (the TV side).
//
// Baselines: test/e2e/visual-baselines/<name>.png, stored at 1/4 scale (box-averaged; ~25 KB each). A full-size
// copy of every capture goes to test/e2e/out/visual/actual/ (a fixed, git-ignored folder; no option names a path). Comparison is at baseline scale: a pixel counts as changed when a
// channel moves by more than --threshold (default 24 of 255); a screen fails when more than --max-ratio (default
// 0.0005; two runs here differ by exactly 0, and 0.3% let a whole outlined button vanish unnoticed) of its pixels changed. Baselines depend on the Chromium build and fonts recorded in manifest.json: on
// another machine, expect differences and regenerate there, reviewing every image first.
// Updating is explicit: --update=<name,...> rewrites the named baselines (recording this environment on each of those
// shots in manifest.json), --update-all rewrites all of them and the manifest's top-level environment.
// Never update a baseline to get green: look at test/e2e/out/visual/diff/<name>.png and the actual image first.
//
// Usage: node test/e2e/visual.js [--only=a,b] [--update=a,b | --update-all] [--no-focus] [--no-pixels] [--threshold=24] [--max-ratio=0.0005]
//   --only: comma-separated plain substrings (no patterns); a screen runs when its name (e.g. en-1080-home) contains
//   one, and a configuration's focus steps run when its id (e.g. en-1080) contains one.
//   --no-pixels: pixel differences (changed, size mismatch, missing baseline) are reported but do not fail the run;
//   used on the CI runner, whose Chromium and fonts differ from the baselines' machine.
// Writes test/e2e/out/visual/report.json and report.md. Exit 1 on a screen diff or a missing baseline (unless
// --no-pixels), a focus failure, a wrong screen or open dialog at a capture, a raw string key or a page error.
// Truncation and contrast findings are reported.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const lab = require('./lab.js');

const arg = (k, d) => { const m = process.argv.find(a => a === '--' + k || a.indexOf('--' + k + '=') === 0); return m ? (m.indexOf('=') > 0 ? m.slice(m.indexOf('=') + 1) : true) : d; };
const csv = (k) => String(arg(k, '') || '').split(',').map(x => x.trim()).filter(Boolean);
const clampArg = (k, d, lo, hi) => { const v = parseFloat(arg(k, '')); return Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : d)); };
const OUT = lab.OUT_DIR.visual, ONLY_TERMS = csv('only');
const ONLY = ONLY_TERMS.length ? (name) => ONLY_TERMS.some(t => name.indexOf(t) >= 0) : null;
const THRESHOLD = clampArg('threshold', 24, 0, 255), MAX_RATIO = clampArg('max-ratio', 0.0005, 0, 1), SCALE = 4;
const UPDATE_ALL = !!arg('update-all', false), UPDATE = csv('update');
const FOCUS = !arg('no-focus', false), PIXELS = !arg('no-pixels', false);
const BASE_DIR = path.join(__dirname, 'visual-baselines');
const FIXED = Date.UTC(2026, 2, 14, 19, 30, 5); // a Saturday evening; hh:mm:05 so the shown minute holds for a run
// Fresh actual/ and diff/ every run, so an old image is never read as this run's.
['actual', 'diff'].forEach(d => { fs.rmSync(path.join(OUT, d), { recursive: true, force: true }); fs.mkdirSync(path.join(OUT, d), { recursive: true }); });
fs.mkdirSync(BASE_DIR, { recursive: true });

const CONFIGS = [];
['en', 'ar'].forEach(lang => {
  CONFIGS.push({ id: lang + '-1080', lang, dsf: 1, prefs: {} });
  CONFIGS.push({ id: lang + '-720', lang, dsf: 2 / 3, prefs: {} });
  CONFIGS.push({ id: lang + '-contrast', lang, dsf: 1, prefs: { theme: 'contrast' } });
  CONFIGS.push({ id: lang + '-large', lang, dsf: 1, prefs: { textSize: 'large' } });
  CONFIGS.push({ id: lang + '-motion', lang, dsf: 1, prefs: { reduceMotion: true } });
});
// The video picture is hidden for the capture (it sits behind the whole UI, so a mask box would cover everything).
const HIDE = '#video, #avplay, #toast { visibility: hidden !important; }';
const MASK = ['.rail-clock', '.osd-tcur', '.osd-tend', '.osd-tleft', '.osd-bar-fill', '.osd-bar-seek', '.osd-pause-times'];

/* In-page probes (run with page.evaluate). */
// The element holding the remote's focus, as the app decides it, with what a viewer would need to see it.
function focusProbe() {
  const a = ITV.app, U = ITV.ui;
  let el = null;
  if (U.modalOpen()) { const m = document.querySelector('.modal'); el = m && m.querySelector('.focused'); }
  else if (a.zone === 'rail') el = document.querySelector('#rail .focused');
  else { const t = a.top(); el = t && t.el && t.el.querySelector ? t.el.querySelector('.focused') : null; }
  const top = a.top() && a.top().name;
  if (!el) return { top, modal: U.modalOpen(), zone: a.zone, found: false };
  const r = el.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  let vis = true;
  for (let n = el; n && n !== document; n = n.parentNode) {
    const cs = getComputedStyle(n);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.2) { vis = false; break; }
  }
  // The ring: a box-shadow or outline on the element, a child's art, or a ::before / ::after.
  const ringOf = (n, pseudo) => { const cs = getComputedStyle(n, pseudo); return (cs.boxShadow && cs.boxShadow !== 'none') || (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (pseudo && cs.content !== 'none' && parseFloat(cs.borderTopWidth) > 0); };
  let ring = ringOf(el) || ringOf(el, '::before') || ringOf(el, '::after');
  if (!ring) { const kids = el.querySelectorAll('*'); for (let i = 0; i < kids.length && i < 40 && !ring; i++) ring = ringOf(kids[i]); }
  if (!ring) { const cs = getComputedStyle(el); ring = parseFloat(cs.borderTopWidth) >= 2 && cs.borderTopColor !== 'rgba(0, 0, 0, 0)'; }
  // In view: at least 90% of the element's area on screen (a focused card zooms a little past its row).
  const ix = Math.max(0, Math.min(r.right, W) - Math.max(r.left, 0)), iy = Math.max(0, Math.min(r.bottom, H) - Math.max(r.top, 0));
  const inView = r.width > 0 && r.height > 0 && (ix * iy) / (r.width * r.height) >= 0.9;
  if (!el.hasAttribute('data-lab-id')) { window.__labSeq = (window.__labSeq || 0) + 1; el.setAttribute('data-lab-id', String(window.__labSeq)); }
  const label = ITV.a11y && ITV.a11y.labelOf ? ITV.a11y.labelOf(el) : el.textContent;
  return { top, modal: U.modalOpen(), zone: a.zone, found: true, id: el.getAttribute('data-lab-id'), cls: el.className, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], inView, visible: vis, ring: !!ring, label: (label || '').slice(0, 80) };
}
// Text that does not fit, raw string keys, English strings left in Arabic, and low-contrast text on solid backgrounds.
function textProbe(lang) {
  const S = ITV.i18n.strings, en = S.en, ar = S.ar || {}, keys = {};
  Object.keys(en).forEach(k => { keys[k] = 1; });
  // English UI strings on an Arabic screen; provider data (titles, group and genre names from the playlist) is not UI.
  const content = {}; ['live', 'movie', 'series'].forEach(k => (ITV.app.catalog.kinds[k] || []).forEach(it => { [it.title, it.name, it.group, it.genre].forEach(v => { if (v) content[String(v)] = 1; }); }));
  const enOnly = {}; if (lang === 'ar') Object.keys(en).forEach(k => { if (ar[k] && ar[k] !== en[k] && /[A-Za-z]{3}/.test(en[k]) && en[k].indexOf('{') < 0 && !content[en[k]]) enOnly[en[k]] = k; });
  const out = { ellipsized: [], clipped: [], rawKeys: [], english: [], lowContrast: [], checked: 0 };
  const W = innerWidth, H = innerHeight;
  const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return [0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]), m.length > 3 ? m[3] : 1]; };
  const all = document.body.querySelectorAll('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    let own = ''; for (let c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 3) own += c.nodeValue;
    own = own.trim(); if (!own) continue;
    if (el.closest('.sr-only, #a11yLive, script, style, #intro')) continue;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1 || r.right < 0 || r.bottom < 0 || r.left > W || r.top > H) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    let hidden = false; for (let n = el; n && n !== document.body; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.05) { hidden = true; break; } }
    if (hidden) continue;
    out.checked++;
    const what = { cls: String(el.className).slice(0, 40), text: own.slice(0, 60), box: [el.clientWidth, el.scrollWidth, el.clientHeight, el.scrollHeight] };
    if (el.scrollWidth > el.clientWidth + 1 && cs.overflow !== 'visible') (cs.textOverflow === 'ellipsis' ? out.ellipsized : out.clipped).push(what);
    else if (el.scrollHeight > el.clientHeight + 2 && cs.overflow !== 'visible' && (cs.webkitLineClamp === 'none' || !cs.webkitLineClamp)) out.clipped.push(Object.assign({ vertical: true }, what));
    if (keys[own]) out.rawKeys.push(what);
    if (lang === 'ar' && enOnly[own]) out.english.push(Object.assign({ key: enOnly[own] }, what));
    // Contrast against the first ancestor with a solid background; unknown (skipped) over images or gradients.
    let bg = null;
    for (let n = el; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.backgroundImage !== 'none') break; const l = lum(s.backgroundColor); if (l[1] >= 0.99) { bg = l[0]; break; } }
    if (bg == null && !el.closest('.scr, .modal, #rail')) continue;
    if (bg == null) continue;
    const fg = lum(cs.color); if (fg[1] < 0.99) continue;
    const ratio = (Math.max(fg[0], bg) + 0.05) / (Math.min(fg[0], bg) + 0.05), px = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700;
    const need = px >= 24 || (bold && px >= 18.66) ? 3 : 4.5;
    if (ratio < need) out.lowContrast.push(Object.assign({ ratio: Math.round(ratio * 100) / 100, need, px }, what));
  }
  return out;
}

(async () => {
  const t0 = Date.now();
  const srv = await lab.start({ fixed: FIXED });
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--font-render-hinting=none', '--disable-lcd-text'] });
  const manifestPath = path.join(BASE_DIR, 'manifest.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { shots: {} };
  const env = { chromium: b.version(), platform: process.platform + '-' + process.arch, scale: '1/' + SCALE };
  const envMismatch = manifest.env && (manifest.env.chromium !== env.chromium || manifest.env.platform !== env.platform);
  const results = [], focus = [], text = [], errors = [];
  const SCREENS = ['home', 'live', 'guide', 'movie-detail', 'series-detail', 'player', 'settings-display', 'settings-companion'];
  for (const cfg of CONFIGS) {
    if (ONLY && !SCREENS.some(sc => ONLY(cfg.id + '-' + sc))) continue;
    const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: cfg.dsf, timezoneId: 'UTC', locale: 'en-US', reducedMotion: 'no-preference' });
    await ctx.addInitScript(lab.clockShim(FIXED));
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(cfg.id + ': ' + e.message));
    const ev = (f, a) => p.evaluate(f, a);
    const press = async (k, n = 1, gap = 140) => { for (let i = 0; i < n; i++) { await p.keyboard.press(lab.KEYS[k] || k); await p.waitForTimeout(gap); } };
    const END = cfg.lang === 'ar' ? 'LEFT' : 'RIGHT', START = cfg.lang === 'ar' ? 'RIGHT' : 'LEFT';
    const go = async (name, params) => { await ev(a => ITV.app.go(a[0], a[1]), [name, params || null]); await p.waitForTimeout(500); };
    await lab.openApp(p, srv.base, cfg.lang, cfg.prefs);
    await p.waitForTimeout(2600); // the start-up toast goes away

    const shot = async (screen, want) => {
      const name = cfg.id + '-' + screen;
      if (ONLY && !ONLY(name)) return;
      await p.waitForTimeout(800);
      const top = await ev(() => ITV.app.top() && ITV.app.top().name);
      const r = { name, config: cfg.id, screen, top, problems: [] };
      const shotEnv = (manifest.shots[name] && manifest.shots[name].env) || manifest.env;
      if (shotEnv && (shotEnv.chromium !== env.chromium || shotEnv.platform !== env.platform)) r.envMismatch = true;
      if (want && top !== want) r.problems.push('expected screen ' + want + ', got ' + top);
      if (await ev(() => ITV.ui.modalOpen())) r.problems.push('a dialog is open');
      const masks = MASK.map(s => p.locator(s));
      const buf = await p.screenshot({ type: 'png', animations: 'disabled', caret: 'hide', mask: masks, maskColor: '#ff00ff', style: HIDE });
      fs.writeFileSync(path.join(OUT, 'actual', name + '.png'), buf);
      const small = lab.downscale(lab.decodePNG(buf), SCALE), basePng = path.join(BASE_DIR, name + '.png');
      if (UPDATE_ALL || UPDATE.indexOf(name) >= 0) {
        // --update-all records the environment once at the top; a single update records it on that shot.
        fs.writeFileSync(basePng, lab.encodePNG(small)); manifest.shots[name] = UPDATE_ALL ? { w: small.w, h: small.h } : { w: small.w, h: small.h, env }; r.status = 'updated';
      } else if (!fs.existsSync(basePng)) { r.status = 'no-baseline'; fs.writeFileSync(path.join(OUT, 'diff', name + '.new.png'), lab.encodePNG(small)); }
      else {
        const d = lab.diff(small, lab.decodePNG(fs.readFileSync(basePng)), THRESHOLD);
        r.ratio = Math.round(d.ratio * 100000) / 100000; r.maxDelta = d.maxDelta;
        r.status = d.sizeMismatch ? 'size-mismatch' : d.ratio > MAX_RATIO ? 'changed' : 'same';
        if (d.img && d.changed) fs.writeFileSync(path.join(OUT, 'diff', name + '.png'), lab.encodePNG(d.img));
      }
      const tp = await ev(textProbe, cfg.lang); tp.name = name; text.push(tp);
      if (tp.rawKeys.length) r.problems.push('raw string keys: ' + tp.rawKeys.map(x => x.text).join(', '));
      results.push(r);
      console.log(name, r.status, r.ratio != null ? r.ratio : '', r.problems.join('; '));
    };

    /* Screens. */
    await go('home'); await shot('home', 'home');
    await go('live'); await press(END); await press('DOWN'); await shot('live', 'live');
    await press('BLUE', 1, 700); await shot('guide');
    await press('BACK', 1, 300);
    await ev(() => ITV.app.openItem(ITV.app.catalog.kinds.movie[1])); await p.waitForTimeout(700); await shot('movie-detail', 'detail');
    await ev(() => ITV.app.openItem(ITV.app.catalog.kinds.series[0])); await p.waitForTimeout(700); await press('DOWN', 2); await shot('series-detail', 'detail');
    // Player overlay: the fixture clip from the start, paused (Pause key), with its controls shown.
    await ev(() => ITV.app.play(ITV.app.catalog.kinds.movie[2], { restart: true })); await p.waitForTimeout(2000);
    await press('Pause', 1, 400); await press('UP', 1, 600); await shot('player', 'player');
    await press('BACK', 2, 300); await p.waitForTimeout(400);
    await go('settings', { section: 'display' }); await press(END); await shot('settings-display', 'settings');
    await go('settings', { section: 'companion' }); await press(END); await shot('settings-companion', 'settings');

    /* Focus: visible, in view, ringed, labelled and stable after each kind of input. */
    if (FOCUS && cfg.dsf === 1 && (!ONLY || ONLY(cfg.id))) {
      const steps = [];
      const check = async (step, opts) => {
        opts = opts || {};
        const a = await ev(focusProbe);
        await p.waitForTimeout(450);
        const b2 = await ev(focusProbe);
        const ok = a.found && a.visible && a.inView && a.ring && !!a.label && b2.found && b2.id === a.id && (!opts.modal || a.modal) && (!opts.top || a.top === opts.top) && (!opts.same || a.id === opts.same.id || a.label === opts.same.label);
        steps.push({ step, ok, top: a.top, zone: a.zone, modal: a.modal, inView: a.inView, visible: a.visible, ring: a.ring, stable: b2.id === a.id, label: a.label, rect: a.rect, cls: a.cls, wantSame: !!opts.same, same: opts.same ? (a.id === opts.same.id || a.label === opts.same.label) : undefined });
        return a;
      };
      await go('home');
      await check('home: first focus', { top: 'home' });
      await press('DOWN'); await check('home: Down');
      await press(END, 2); await check('home: End x2');
      await press(END, 15, 35); await check('home: End held x15 (35 ms)');
      await press('DOWN', 8, 35); await check('home: Down held x8');
      await press('UP', 12, 35); await check('home: Up held x12');
      await press(START, 20, 35); await check('home: Start held x20 (to the rail)');
      await press(END); await check('home: back from the rail');
      // Back from Home's content goes to the rail; Back on the rail asks whether to exit (a dialog); Back
      // closes it and focus returns to the rail item it left.
      await press('BACK', 1, 500); await check('home: Back to the rail', { top: 'home' });
      const before = await ev(focusProbe);
      await press('BACK', 1, 500); await check('rail: Back opens the exit dialog', { modal: true });
      await press('DOWN'); await check('exit dialog: Down', { modal: true });
      await press('BACK', 1, 500); await check('exit dialog closed by Back', { top: 'home', same: before });
      await press(END); await check('rail: End to the content', { top: 'home' });
      // Movies grid -> detail -> Back keeps the card.
      await go('movies');
      for (let i = 0; i < 4 && !/\bcard\b/.test((await ev(focusProbe)).cls || ''); i++) await press(END);
      await press(END); const card = await check('movies: a card', { top: 'movies' });
      await press('OK', 1, 700); await check('detail opened', { top: 'detail' });
      await press('DOWN'); await check('detail: Down');
      await press('BACK', 1, 600); await check('detail: Back to the same card', { top: 'movies', same: card });
      // Settings: rows, a long held Down, Back to the sections.
      await go('settings', { section: 'display' }); await press(END); await check('settings: rows', { top: 'settings' });
      await press('DOWN', 25, 35); await check('settings: Down held x25');
      await press('UP', 25, 35); await check('settings: Up held x25');
      await press(START); await check('settings: back to sections');
      // Live guide.
      await go('live'); await press(END); await press('DOWN'); await check('live: list', { top: 'live' });
      await press('BLUE', 1, 700); await check('guide opened');
      await press(END, 6, 60); await check('guide: End x6');
      await press('DOWN', 4, 60); await check('guide: Down x4');
      await press('BACK', 1, 500); await check('guide: Back');
      // Suspend and resume (visibilitychange), then network down and up.
      await go('home'); await press('DOWN'); await press(END);
      const held = await check('home: before suspend', { top: 'home' });
      await ev(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
      await p.waitForTimeout(1200);
      await ev(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
      await p.waitForTimeout(800);
      await check('home: after resume', { top: 'home', same: held });
      await ctx.setOffline(true); await p.waitForTimeout(1200); await ctx.setOffline(false); await p.waitForTimeout(1500);
      await check('home: after offline / online', { top: 'home' });
      // Pointer (Magic Remote emulation): hovering a card moves focus to it; keys work after.
      const target = await ev(() => { const c = ITV.app.top().el.querySelectorAll('.card:not(.focused)'); for (let i = 0; i < c.length; i++) { const r = c[i].getBoundingClientRect(); if (r.top > 200 && r.bottom < innerHeight - 100 && r.left > 150 && r.right < innerWidth - 50) return [r.left + r.width / 2, r.top + r.height / 2, ITV.a11y.labelOf(c[i]).slice(0, 80)]; } return null; });
      if (target) {
        // The pointer travels in from the side, as a Magic Remote pointer does.
        await p.mouse.move(target[0], 40); await p.mouse.move(target[0], target[1], { steps: 12 }); await p.waitForTimeout(400);
        const hov = await check('pointer: hover a card');
        const last = steps[steps.length - 1]; last.hovered = target[2]; last.hoverHit = hov.label === target[2];
        if (!last.hoverHit) last.ok = false;
        await press('DOWN'); await check('pointer then Down');
      } else steps.push({ step: 'pointer: hover a card', ok: false, note: 'no card found to hover' });
      focus.push({ config: cfg.id, steps });
      steps.filter(s => !s.ok).forEach(s => console.log('FOCUS FAIL', cfg.id, s.step, JSON.stringify(s)));
    }
    await ctx.close();
  }
  if (UPDATE_ALL) { manifest.env = env; manifest.threshold = THRESHOLD; manifest.maxRatio = MAX_RATIO; manifest.fixed = new Date(FIXED).toISOString(); }
  if (UPDATE_ALL || UPDATE.length) fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
  await b.close(); srv.close();

  /* Report. */
  // Pixel failures (a changed screen, a size mismatch, a missing baseline) and the rest (wrong screen, open dialog,
  // raw string keys) are kept apart, so --no-pixels can report the first without failing on them.
  const pixelBad = results.filter(r => r.status === 'changed' || r.status === 'size-mismatch' || r.status === 'no-baseline');
  const otherBad = results.filter(r => r.problems.length);
  const bad = results.filter(r => (PIXELS && pixelBad.indexOf(r) >= 0) || otherBad.indexOf(r) >= 0);
  const focusBad = [].concat.apply([], focus.map(f => f.steps.filter(s => !s.ok).map(s => f.config + ': ' + s.step)));
  const sum = (k) => text.reduce((a, t) => a + t[k].length, 0);
  const uniq = (k) => { const m = {}; text.forEach(t => t[k].forEach(x => { const id = x.cls + ' | ' + x.text + (x.vertical ? ' (vertical ' + x.box[2] + '/' + x.box[3] + ' px)' : ''); (m[id] = m[id] || []).push(t.name); })); return m; };
  const report = { kind: 'desktop Chromium browser evidence; not TV readability proof', env, envMismatch: !!envMismatch || results.some(r => r.envMismatch), baselineEnv: manifest.env || null, threshold: THRESHOLD, maxRatio: MAX_RATIO,
    pixelsFail: PIXELS, seconds: Math.round((Date.now() - t0) / 1000), shots: results.length, failing: bad.map(r => r.name), pixelDiffs: pixelBad.map(r => r.name), focusFailures: focusBad, errors,
    truncation: { ellipsized: sum('ellipsized'), clipped: sum('clipped'), clippedItems: uniq('clipped'), ellipsizedItems: uniq('ellipsized') },
    localization: { rawKeys: uniq('rawKeys'), englishInArabic: uniq('english') }, lowContrast: uniq('lowContrast'), results, focus, text };
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  let md = '# Visual / focus check (' + report.kind + ')\n\n';
  md += `Chromium ${env.chromium} (${env.platform}); baselines from ${manifest.env ? manifest.env.chromium + ' (' + manifest.env.platform + ')' : 'none'}${envMismatch ? ' **(different environment: expect differences)**' : ''}. ${results.length} screens in ${report.seconds} s; threshold ${THRESHOLD}, max ratio ${MAX_RATIO}.${PIXELS ? '' : ` **Pixel differences are informational in this run (--no-pixels): ${pixelBad.length} screen(s) differ; focus, screen, raw-key and page-error checks still fail it.**`}\n\n`;
  md += '| screen | status | changed ratio | problems |\n|---|---|---|---|\n';
  results.forEach(r => { md += `| ${r.name} | ${r.status}${r.envMismatch ? ' (baseline from another environment)' : ''} | ${r.ratio != null ? r.ratio : ''} | ${r.problems.join('; ')} |\n`; });
  md += `\nFocus steps: ${focus.reduce((a, f) => a + f.steps.length, 0)} checked, ${focusBad.length} failed${focusBad.length ? ': ' + focusBad.join('; ') : ''}.\n`;
  md += `\nText: ${report.truncation.clipped} clipped (no ellipsis), ${report.truncation.ellipsized} ellipsized, raw keys ${Object.keys(report.localization.rawKeys).length}, English strings in Arabic ${Object.keys(report.localization.englishInArabic).length}, low-contrast text on solid backgrounds ${Object.keys(report.lowContrast).length} distinct.\n`;
  const list = (title, m) => { const ks = Object.keys(m); if (!ks.length) return; md += `\n### ${title}\n\n`; ks.forEach(k => { md += `- \`${k}\` (${m[k].length}: ${m[k].slice(0, 4).join(', ')}${m[k].length > 4 ? ', ...' : ''})\n`; }); };
  list('Clipped text (overflow hidden, no ellipsis)', report.truncation.clippedItems);
  list('Ellipsized text', report.truncation.ellipsizedItems);
  list('Raw string keys', report.localization.rawKeys);
  list('English strings shown in Arabic', report.localization.englishInArabic);
  list('Low contrast', report.lowContrast);
  md += '\nErrors: ' + (errors.length ? errors.join('; ') : 'none') + '\n';
  fs.writeFileSync(path.join(OUT, 'report.md'), md);
  console.log(`\n${results.length} screens, ${bad.length} failing (${bad.map(r => r.name).join(', ')}), pixel diffs ${pixelBad.length}${PIXELS ? '' : ' (informational)'}, focus failures ${focusBad.length}, errors ${errors.length}, ${report.seconds} s. Report: ${path.join(OUT, 'report.md')}`);
  process.exit(bad.length || focusBad.length || errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
