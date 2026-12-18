// L2 soak SIMULATION in desktop Chromium (explicitly triggered; never part of `npm test` or the always-on CI).
// It is NOT a physical TV soak: a 4-hour run on a real webOS / Tizen set (memory, decoder, thermal, network)
// stays DEVICE VALIDATION REQUIRED. What it does show: whether the shared UI code leaks in a browser engine.
//
// Loop: browse Home -> Movies -> movie detail -> play a fixture clip -> Back -> series detail -> live zap (CH+ / CH-)
// -> guide -> offline / online -> a simulated suspend (visibilitychange) and back. Every --sample seconds, after a
// forced GC: JS heap (CDP Runtime.getHeapUsage), DOM nodes, JS event listeners (CDP Performance.getMetrics),
// listeners on window and document (CDP DOMDebugger.getEventListeners), pending timeouts and live intervals (a page
// shim), <img> / <video> elements, localStorage size. Growth = least-squares slope after a warm-up, and a metric is
// flagged when it is still growing: positive slope and every sample in the last third above every sample in the first.
//
// Usage: node test/e2e/soak.js [--minutes=10] [--sample=20] [--warmup=0.2] [--lang=en|ar]
// Numbers are clamped (minutes 1..240, sample 1..600 s, warm-up 0..0.9); lang is en unless exactly ar.
// Writes test/e2e/out/soak/soak-report.json and soak-report.md (a fixed, git-ignored folder; no option names a path),
// rewritten after every sample so a run cut short (job timeout, Ctrl-C) still leaves its samples. Exit code 1 on page
// errors or a flagged metric (a flag is a lead to investigate, not proof of a leak; read the samples).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const lab = require('./lab.js');

const arg = (k, d) => { const m = process.argv.find(a => a.indexOf('--' + k + '=') === 0); return m ? m.slice(k.length + 3) : d; };
const clampArg = (k, d, lo, hi) => { const v = parseFloat(arg(k, '')); return Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : d)); };
const MINUTES = clampArg('minutes', 10, 1, 240), SAMPLE_S = clampArg('sample', 20, 1, 600), WARMUP = clampArg('warmup', 0.2, 0, 0.9), LANG = arg('lang', 'en') === 'ar' ? 'ar' : 'en';
const OUT = lab.OUT_DIR.soak;
fs.mkdirSync(OUT, { recursive: true });

// Pending timeouts and live intervals, counted in the page (wraps the globals before the app's scripts run).
const TIMER_SHIM = '(function(){var st=window.setTimeout,ct=window.clearTimeout,si=window.setInterval,ci=window.clearInterval,T={},I={};' +
  'window.setTimeout=function(f,ms){var a=[].slice.call(arguments,2),id=st(function(){delete T[id];if(typeof f==="function")f.apply(this,a);},ms);T[id]=1;return id;};' +
  'window.clearTimeout=function(id){delete T[id];return ct(id);};window.setInterval=function(){var id=si.apply(window,arguments);I[id]=1;return id;};' +
  'window.clearInterval=function(id){delete I[id];return ci(id);};window.__labTimers=function(){return {timeouts:Object.keys(T).length,intervals:Object.keys(I).length};};})();';

(async () => {
  const srv = await lab.start({ fixed: Date.now() });
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--js-flags=--expose-gc'] });
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, timezoneId: 'UTC', locale: 'en-US' });
  await ctx.addInitScript(TIMER_SHIM);
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Performance.enable');
  const errors = [], samples = [], counts = { iterations: 0, plays: 0, played: 0, zaps: 0, offline: 0, suspends: 0, details: 0, guides: 0 };
  p.on('pageerror', e => errors.push({ t: Date.now(), msg: e.message }));
  const ev = (f, a) => p.evaluate(f, a);
  const press = async (k, n = 1, gap = 120) => { for (let i = 0; i < n; i++) { await p.keyboard.press(lab.KEYS[k] || k); await p.waitForTimeout(gap); } };
  const END = LANG === 'ar' ? 'LEFT' : 'RIGHT', START = LANG === 'ar' ? 'RIGHT' : 'LEFT';
  const closeModals = async () => { for (let i = 0; i < 3 && await ev(() => ITV.ui.modalOpen()); i++) await press('BACK', 1, 250); };
  const toTop = async (name) => { await closeModals(); for (let i = 0; i < 6 && await ev(n => ITV.app.top() && ITV.app.top().name !== n && ITV.app.stack.length > 1, name); i++) await press('BACK', 1, 300); };

  await lab.openApp(p, srv.base, LANG);
  const t0 = Date.now(), END_AT = t0 + MINUTES * 60000;
  let nextSample = t0;

  async function sample() {
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    const m = {}; (await cdp.send('Performance.getMetrics')).metrics.forEach(x => { m[x.name] = x.value; });
    const listeners = {};
    for (const expr of ['window', 'document']) {
      const o = await cdp.send('Runtime.evaluate', { expression: expr });
      listeners[expr] = (await cdp.send('DOMDebugger.getEventListeners', { objectId: o.result.objectId })).listeners.length;
      await cdp.send('Runtime.releaseObject', { objectId: o.result.objectId });
    }
    const page = await ev(() => {
      let ls = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls += k.length + (localStorage.getItem(k) || '').length; }
      return { dom: document.getElementsByTagName('*').length, img: document.images.length, video: document.getElementsByTagName('video').length, timers: window.__labTimers(), ls, perf: performance.getEntries().length, top: ITV.app.top() && ITV.app.top().name };
    });
    samples.push({ s: Math.round((Date.now() - t0) / 1000), heapUsedKB: Math.round(heap.usedSize / 1024), heapTotalKB: Math.round(heap.totalSize / 1024), nodes: m.Nodes, jsListeners: m.JSEventListeners,
      documents: m.Documents, layoutObjects: m.LayoutObjects, winListeners: listeners.window, docListeners: listeners.document, dom: page.dom, img: page.img, video: page.video,
      timeouts: page.timers.timeouts, intervals: page.timers.intervals, lsKB: Math.round(page.ls / 1024 * 10) / 10, perfEntries: page.perf, iter: counts.iterations, top: page.top });
    const l = samples[samples.length - 1];
    writeReport(Math.round((Date.now() - t0) / 1000), true);
    console.log(`t=${l.s}s iter=${l.iter} heap=${l.heapUsedKB}KB perf=${l.perfEntries} nodes=${l.nodes} dom=${l.dom} listeners=${l.jsListeners} win/doc=${l.winListeners}/${l.docListeners} timeouts=${l.timeouts} intervals=${l.intervals} img=${l.img} ls=${l.lsKB}KB`);
  }
  async function maybeSample() { if (Date.now() >= nextSample) { nextSample += SAMPLE_S * 1000; await sample(); } }

  const C = (k) => ev(k => ITV.app.catalog.kinds[k].length, k);
  const nMovies = await C('movie'), nSeries = await C('series'), nLive = await C('live');
  // Titles rotate through a small set, so saved history and Home rows reach their steady size in the first
  // loops (growth from new data is not a leak); the warm-up covers at least WARM_LOOPS loops.
  const ROT = Math.min(3, nMovies), WARM_LOOPS = 4, loopStart = [];
  while (Date.now() < END_AT) {
    const i = counts.iterations;
    loopStart.push(Math.round((Date.now() - t0) / 1000));
    // Browse Home and Movies.
    await toTop('home'); await ev(() => ITV.app.go('home')); await p.waitForTimeout(300);
    await press('DOWN', 2); await press(END, 4); await press(START, 4); await press('UP', 2);
    await maybeSample();
    await ev(() => ITV.app.go('movies')); await p.waitForTimeout(300);
    await press(END, 1 + (i % 4)); await press('OK'); await p.waitForTimeout(500); counts.details++;
    // Play a clip from the start for a few seconds, then Back to the detail and Back to Movies.
    await ev(n => ITV.app.play(ITV.app.catalog.kinds.movie[n], { restart: true }), i % ROT); counts.plays++;
    await p.waitForTimeout(3000);
    if (await ev(() => { const v = document.getElementById('video'); return !!v && v.currentTime > 0.5; })) counts.played++;
    await press('UP'); await p.waitForTimeout(300);
    await toTop('movies');
    await maybeSample();
    // Series detail and its episodes.
    await ev(n => ITV.app.openItem(ITV.app.catalog.kinds.series[n]), i % Math.min(ROT, nSeries)); await p.waitForTimeout(500); counts.details++;
    await press('DOWN', 2); await press(END, 2); await press('BACK', 1, 300);
    // Live: play a channel and zap.
    await ev(n => ITV.app.play(ITV.app.catalog.kinds.live[n]), i % nLive); await p.waitForTimeout(1500);
    for (let z = 0; z < 4; z++) { await press(z % 2 ? 'CH_DOWN' : 'CH_UP', 1, 900); counts.zaps++; }
    await toTop('home');
    await maybeSample();
    // Live list and guide.
    await ev(() => ITV.app.go('live')); await p.waitForTimeout(300); await press(END); await press('DOWN');
    await press('BLUE', 1, 600); await press(END, 3); await press('DOWN', 2); counts.guides++;
    await toTop('home');
    // Network drop and return, then a suspend / resume.
    await ctx.setOffline(true); await p.waitForTimeout(1500); await ctx.setOffline(false); await p.waitForTimeout(1500); counts.offline++;
    await ev(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    await p.waitForTimeout(800);
    await ev(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
    await p.waitForTimeout(800); counts.suspends++;
    counts.iterations++;
    await maybeSample();
  }
  await toTop('home'); await p.waitForTimeout(1000);
  await sample();
  const elapsedS = Math.round((Date.now() - t0) / 1000);
  const { md, flagged } = writeReport(elapsedS, false);
  console.log(md);
  await b.close(); srv.close();
  process.exit(errors.length || flagged.length ? 1 : 0);

  // Growth analysis after the warm-up; written after every sample (partial: true) and once at the end.
  function writeReport(elapsedS, partial) {
    const METRICS = ['heapUsedKB', 'nodes', 'dom', 'jsListeners', 'winListeners', 'docListeners', 'timeouts', 'intervals', 'img', 'video', 'documents', 'lsKB', 'perfEntries'];
    const warmS = Math.max(elapsedS * WARMUP, loopStart[WARM_LOOPS] || 0);
    const post = samples.filter(x => x.s >= warmS);
    if (!post.length) post.push.apply(post, samples.slice(-1));
    const analysis = {};
    METRICS.forEach(k => {
      const xs = post.map(x => x.s), ys = post.map(x => x[k]), n = xs.length;
      const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
      let num = 0, den = 0; for (let j = 0; j < n; j++) { num += (xs[j] - mx) * (ys[j] - my); den += (xs[j] - mx) * (xs[j] - mx); }
      const slope = den ? num / den : 0, third = Math.max(1, Math.floor(n / 3));
      const first = ys.slice(0, third), last = ys.slice(n - third);
      const growing = n >= 6 && slope > 0 && Math.min.apply(null, last) > Math.max.apply(null, first);
      analysis[k] = { start: ys[0], end: ys[n - 1], min: Math.min.apply(null, ys), max: Math.max.apply(null, ys), slopePerHour: Math.round(slope * 3600 * 10) / 10, growing };
    });
    // lsKB (saved history) and perfEntries (the browser's performance timeline, capped by the engine: 250 resource
    // entries by default) are reported, not flagged.
    const flagged = Object.keys(analysis).filter(k => analysis[k].growing && k !== 'lsKB' && k !== 'perfEntries');
    const report = { kind: 'browser simulation (desktop Chromium ' + b.version() + '), NOT a physical TV soak', partial, lang: LANG, minutes: MINUTES, elapsedS, sampleS: SAMPLE_S, warmupS: Math.round(warmS),
      clipPlayable: srv.hasClip, counts, errors: errors.slice(0, 50), errorCount: errors.length, analysis, flagged, samples };
    fs.writeFileSync(path.join(OUT, 'soak-report.json'), JSON.stringify(report, null, 1));
    let md = '# Soak simulation (' + report.kind + ')\n\n' + (partial ? '**Partial: the run is still going (or was cut short); this is the report as of the last sample.**\n\n' : '') + `Elapsed ${elapsedS} s, ${counts.iterations} loops (${counts.plays} plays, ${counts.played} reached 0.5 s, ${counts.zaps} zaps, ${counts.details} detail opens, ${counts.guides} guides, ${counts.offline} offline/online, ${counts.suspends} suspends), sample every ${SAMPLE_S} s, warm-up ${Math.round(warmS)} s (the larger of ${Math.round(WARMUP * 100)}% and ${WARM_LOOPS} loops), page errors ${errors.length}.\n\n`;
    md += '| metric | first (post warm-up) | last | min | max | slope / hour | still growing |\n|---|---|---|---|---|---|---|\n';
    METRICS.forEach(k => { const a = analysis[k]; md += `| ${k} | ${a.start} | ${a.end} | ${a.min} | ${a.max} | ${a.slopePerHour} | ${a.growing ? 'YES' : 'no'} |\n`; });
    md += '\nlsKB (saved history / progress) is expected to grow while titles are played, and perfEntries is the browser\'s performance timeline (engine-capped); both are reported, not flagged. JS heap includes the engine\'s own performance entries and DevTools-protocol bookkeeping that a TV without a debugger attached does not keep.\n';
    fs.writeFileSync(path.join(OUT, 'soak-report.md'), md);
    return { md, flagged };
  }
})().catch(e => { console.error(e); process.exit(1); });
