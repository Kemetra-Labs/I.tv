// Round 7: CH+/CH- zap path timing in desktop Chromium (not TV evidence). For each CH+ press it records
//   keyWork   the app's keydown handling (event time -> end of the app's capture listener)
//   prePlay   the zap timer's work before engine.play (history, alternatives, ...)
//   playCall  engine.play itself (state reset, adapter load of the new URL)
//   total     key -> engine.play, which includes the deliberate 350 ms zap debounce
// Streams point at a closed local port on purpose: only the app's own work is measured.
// Usage: node test/fixtures/generate.js 600 (writes <fixtures>/playlist.m3u + guide.xml);
//        sed 's#https://media.invalid/live/test/test/#http://127.0.0.1:9/#' <fixtures>/playlist.m3u > <fixtures>/zap.m3u
//        node test/e2e/serve.js <fixtures> &; node test/e2e/zap-perf.js [baseUrl] [presses] [cpuSlowdown]
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:8099';
const N = +process.argv[3] || 40, CPU = +process.argv[4] || 1;
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  if (CPU > 1) { const cdp = await p.context().newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU }); }
  await p.goto(base + '/');
  await p.evaluate((u) => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 'sz', type: 'm3u', name: 'Z', url: u + '/fx/zap.m3u', epgUrl: u + '/fx/guide.xml' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: 'en', preview: false, tipsSeen: true }));
  }, base);
  await p.reload();
  await p.waitForFunction(() => ITV.app.catalog.count('live') >= 100 && !ITV.app.guide.isEmpty(), null, { timeout: 20000 });
  await p.evaluate(() => {
    const A = ITV.app, E = A.engine, L = A.lib, m = window.__zap = { list: [], cur: null };
    document.addEventListener('keydown', function (e) { if (e.key === 'PageUp') m.cur = { t0: e.timeStamp, keyEnd: performance.now() }; }, true);
    const play0 = E.play, hist0 = L.addHistory;
    L.addHistory = function () { if (m.cur && !m.cur.cb) m.cur.cb = performance.now(); return hist0.apply(this, arguments); };
    E.play = function () {
      const c = m.cur, t = performance.now(), r = play0.apply(this, arguments);
      if (c && c.cb && !c.play) { c.play = t; c.playEnd = performance.now(); m.list.push(c); m.cur = null; }
      return r;
    };
    const l = A.visibleLive(); A.play(l[10], { context: l });
  });
  await p.waitForTimeout(800);
  // localStorage writes while zapping (synchronous on every engine).
  await p.evaluate(() => { window.__writes = 0; const s0 = Storage.prototype.setItem; Storage.prototype.setItem = function () { window.__writes++; return s0.apply(this, arguments); }; });
  for (let i = 0; i < N; i++) { await p.keyboard.press('PageUp'); await p.waitForTimeout(600); }
  const rows = await p.evaluate(() => window.__zap.list.map(c => ({ keyWork: c.keyEnd - c.t0, prePlay: c.play - c.cb, playCall: c.playEnd - c.play, total: c.play - c.t0 })));
  const writes = await p.evaluate(() => window.__writes);
  const med = (k) => { const v = rows.map(r => r[k]).sort((a, z) => a - z); return v.length ? +v[Math.floor(v.length / 2)].toFixed(2) : null; };
  const p95 = (k) => { const v = rows.map(r => r[k]).sort((a, z) => a - z); return v.length ? +v[Math.min(v.length - 1, Math.floor(v.length * 0.95))].toFixed(2) : null; };
  console.log(JSON.stringify({ base, cpu: CPU, samples: rows.length, storageWritesPerZap: +(writes / Math.max(1, rows.length)).toFixed(2), median: { keyWork: med('keyWork'), prePlay: med('prePlay'), playCall: med('playCall'), total: med('total') },
    p95: { keyWork: p95('keyWork'), prePlay: p95('prePlay'), playCall: p95('playCall'), total: p95('total') }, errors }));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
