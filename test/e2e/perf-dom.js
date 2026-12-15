// DOM size and start timings with a large synthetic playlist in desktop Chromium (not TV numbers).
// Usage: touch <fixtures>/big.m3u before starting the server (it only serves files that existed then);
// this script writes N entries into it. node test/e2e/perf-dom.js [entries=50000]
// Reports element counts per screen (windowed lists keep them bounded) and the Health Center's own
// startup timings from a warm start (catalog read from the cache).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const N = +(process.argv[2] || 50000);
const FX = process.env.FX || path.join(os.tmpdir(), 'fx');
const BASE = process.env.BASE || 'http://localhost:8099';
(async () => {
  fs.writeFileSync(path.join(FX, 'big.m3u'), require('../fixtures/generate.js')(N, { host: BASE + '/fx' }).m3u);
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const ev = (f, a) => p.evaluate(f, a);
  const until = async (f, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(f)) return true; await p.waitForTimeout(200); } return false; };
  const nodes = () => ev(() => document.getElementsByTagName('*').length);
  await p.goto(BASE + '/');
  await ev(base => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 'big', type: 'm3u', name: 'Big', url: base + '/fx/big.m3u' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: 'en', preview: false, tipsSeen: true }));
  }, BASE);
  const t0 = Date.now();
  await p.reload();
  await until(() => ITV.app.catalog.count() > 0 && !ITV.app.loading);
  const cold = Date.now() - t0;
  await p.waitForTimeout(1500);
  // Warm start: the catalog comes from the cache (IndexedDB).
  const t1 = Date.now();
  await p.reload();
  await until(() => ITV.app.catalog.count() > 0 && !ITV.app.booting);
  const warm = Date.now() - t1;
  await p.waitForTimeout(800);
  const out = { entries: N, titles: await ev(() => ITV.app.catalog.count()), coldLoadMs: cold, warmStartMs: warm, nodes: {} };
  out.nodes.home = await nodes();
  for (const s of ['live', 'movies', 'series', 'search', 'settings', 'health']) {
    if (!(await ev(n => !!ITV.screens[n], s))) continue;
    await ev(n => ITV.app.go(n), s); await p.waitForTimeout(700);
    out.nodes[s] = await nodes();
  }
  out.healthTimings = await ev(() => ITV.app.health ? ITV.app.health.summary().timings : null);
  out.errors = errors;
  console.log(JSON.stringify(out, null, 1));
  await b.close();
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
