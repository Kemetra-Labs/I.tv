// Round 6 visual-system cost check: DOM nodes, composited layers and key -> frame latency on Home and
// Movies, in desktop Chromium (not TV numbers). Compare two checkouts by running it against each.
// Usage: touch <fixtures>/big.m3u before starting the server; node test/e2e/r6-perf.js [entries=20000] [cpuSlowdown=1]
// Key -> frame: a remote key is dispatched in the page and timed to the second animation frame after it
// (the frame that shows the result), as in the round-1 measurements.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const N = +(process.argv[2] || 20000), CPU = +(process.argv[3] || 1);
const FX = process.env.FX || path.join(os.tmpdir(), 'fx');
const BASE = process.env.BASE || 'http://localhost:8099';
const CODES = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
(async () => {
  fs.writeFileSync(path.join(FX, 'big.m3u'), require('../fixtures/generate.js')(N, { host: BASE + '/fx' }).m3u);
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })).newPage();
  const cdp = await p.context().newCDPSession(p);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const ev = (f, a) => p.evaluate(f, a);
  const until = async (f, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(f)) return true; await p.waitForTimeout(200); } return false; };
  await p.goto(BASE + '/');
  await ev(base => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 'big', type: 'm3u', name: 'Big', url: base + '/fx/big.m3u' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: 'en', preview: false, tipsSeen: true }));
  }, BASE);
  await p.reload();
  await until(() => ITV.app.catalog.count() > 0 && !ITV.app.loading);
  await p.waitForTimeout(5000); // idle slices (word and similarity indexes) finish
  if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const keyLatency = async (keys) => {
    const out = [];
    for (const k of keys) {
      out.push(await ev(code => new Promise(res => {
        const e = document.createEvent('Event'); e.initEvent('keydown', true, true);
        Object.defineProperty(e, 'keyCode', { value: code });
        const t0 = performance.now();
        document.dispatchEvent(e);
        requestAnimationFrame(() => requestAnimationFrame(() => res(performance.now() - t0)));
      }), CODES[k]));
      await p.waitForTimeout(60);
    }
    out.sort((a, c) => a - c);
    return { median: +out[Math.floor(out.length / 2)].toFixed(1), p95: +out[Math.floor(out.length * 0.95)].toFixed(1), n: out.length };
  };
  // Composited layers once the screen is still: a fresh DevTools session reports the whole layer tree on enable.
  const settle = async () => {
    await p.waitForTimeout(700);
    const s = await p.context().newCDPSession(p);
    let n = null;
    s.on('LayerTree.layerTreeDidChange', e => { if (e.layers) n = e.layers.length; });
    await s.send('LayerTree.enable');
    await ev(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await p.waitForTimeout(300);
    await s.detach();
    return n;
  };
  const nodes = () => ev(() => document.getElementsByTagName('*').length);
  const res = { entries: N, cpu: CPU, titles: await ev(() => ITV.app.catalog.count()) };
  // Home: along the first row, then down the rows and back.
  const homeKeys = [].concat(Array(12).fill('RIGHT'), Array(12).fill('LEFT'), Array(5).fill('DOWN'), Array(5).fill('UP'));
  res.home = { nodes: await nodes(), layers: await settle(), keys: await keyLatency(homeKeys) };
  res.home.nodesAfter = await nodes(); res.home.layersAfter = await settle();
  // Movies: into the grid, across and down.
  await ev(() => ITV.app.go('movies')); await p.waitForTimeout(800);
  await ev(() => ITV.app.dispatch('RIGHT')); await p.waitForTimeout(300);
  const movieKeys = [].concat(Array(4).fill('RIGHT'), Array(6).fill('DOWN'), Array(4).fill('LEFT'), Array(6).fill('UP'), Array(10).fill('DOWN'));
  res.movies = { nodes: await nodes(), layers: await settle(), keys: await keyLatency(movieKeys) };
  res.movies.nodesAfter = await nodes(); res.movies.layersAfter = await settle();
  res.errors = errors;
  console.log(JSON.stringify(res));
  await b.close();
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
