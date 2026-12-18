// Lane F3 (harness only): what a UHD interface would cost, measured in desktop Chromium with the CURRENT
// artwork and rendering path. Desktop Chromium preview only: NOT TV evidence. It establishes the budget
// table a TV run must meet (docs/EVOLUTION.md, "Modern / 4K visual (lane F3)"; device protocol
// TEST-MATRIX F3-1). Nothing here changes the app.
//
// Three canvases, same app, same r6 fixtures (node test/e2e/r6-fixtures.js, then node test/e2e/serve.js):
//   fhd       1920x1080 viewport, deviceScaleFactor 1: what the TVs draw today (1920x1080 graphics plane).
//   uhd-dpr2  1920x1080 viewport, deviceScaleFactor 2: a UHD canvas (3840x2160 device pixels) with
//             today's layout and today's artwork sizes (the only honest way to model a 4K UI here).
//   uhd-css   3840x2160 viewport, deviceScaleFactor 1: a raw 3840 window; the layout stays 1920 CSS px
//             (css/app.css is fixed-size), so this shows what an unscaled 4K window would NOT give.
// For each: Home (browse 40 presses at 120 ms, held arrow 40 at 40 ms) and a film's detail page. Records
// key -> painted frame, rAF frame gaps, DOM nodes, JS heap, decoded artwork bytes (natural w x h x 4 of
// every picture on screen) and the bytes artwork matched to the device pixels would decode to, composited
// layers and their estimated texture bytes, and paint / raster / composite time from a trace of the held
// arrow window.
//
// Usage (explicit trigger, never part of npm test):  node test/e2e/f3-budget.js
// Output: test/e2e/out/f3/ (fixed; never committed). No command-line value is used in any path.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const setup = require('./r6-setup.js');
const out = path.join(__dirname, 'out', 'f3');
fs.mkdirSync(out, { recursive: true, mode: 0o700 });

const CANVASES = [
  { name: 'fhd', viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  { name: 'uhd-dpr2', viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 },
  { name: 'uhd-css', viewport: { width: 3840, height: 2160 }, deviceScaleFactor: 1 }
];
const RUNS = 2;
const TRACE_CATS = ['devtools.timeline', 'disabled-by-default-devtools.timeline'];

function q(a, f) { const s = a.slice().sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(1) : 0; }
function med(a) { return q(a, 0.5); }

async function artwork(p) {
  // Every picture drawn on screen: <img> and CSS backgrounds with a url(), with its box on screen.
  return p.evaluate(async () => {
    const dpr = window.devicePixelRatio || 1, seen = [];
    const visible = (r) => r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
    document.querySelectorAll('img').forEach((im) => {
      const r = im.getBoundingClientRect();
      if (im.naturalWidth && visible(r) && getComputedStyle(im).visibility !== 'hidden') seen.push({ src: im.currentSrc || im.src, w: r.width, h: r.height });
    });
    document.querySelectorAll('*').forEach((el) => {
      const bg = getComputedStyle(el).backgroundImage, m = /url\("?([^")]+)"?\)/.exec(bg || '');
      if (!m) return;
      const r = el.getBoundingClientRect();
      if (visible(r) && +getComputedStyle(el).opacity > 0) seen.push({ src: m[1], w: r.width, h: r.height });
    });
    const size = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.onerror = () => res([0, 0]); i.src = src; });
    let decoded = 0, matched = 0, n = 0, maxW = 0, maxH = 0;
    const done = {};
    for (const s of seen) {
      const [w, h] = await size(s.src);
      if (!w) continue;
      n++;
      if (!done[s.src]) { decoded += w * h * 4; done[s.src] = 1; }
      if (w * h > maxW * maxH) { maxW = w; maxH = h; }
      // Art matched to the device pixels of its box (never smaller than today's file).
      matched += Math.max(w * h, Math.round(s.w * dpr) * Math.round(s.h * dpr)) * 4;
    }
    return { pictures: n, unique: Object.keys(done).length, decodedMB: +(decoded / 1048576).toFixed(1), matchedMB: +(matched / 1048576).toFixed(1), largest: maxW + 'x' + maxH };
  });
}

async function layers(p, cdp, dpr) {
  let last = null;
  const on = (e) => { if (e.layers) last = e.layers; };
  cdp.on('LayerTree.layerTreeDidChange', on);
  await cdp.send('LayerTree.enable');
  // The tree is reported when it changes: one step there and back makes it change.
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(400);
  await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(800);
  await cdp.send('LayerTree.disable');
  cdp.off('LayerTree.layerTreeDidChange', on);
  if (!last) return { layers: null, textureMB: null };
  let px = 0, n = 0;
  last.forEach((l) => { if (l.drawsContent) { n++; px += l.width * l.height; } });
  // Layer sizes are in CSS pixels; a texture holds device pixels at 4 bytes each.
  return { layers: n, textureMB: +(px * dpr * dpr * 4 / 1048576).toFixed(1) };
}

async function metrics(cdp) {
  const m = {};
  (await cdp.send('Performance.getMetrics')).metrics.forEach((x) => { m[x.name] = x.value; });
  return { nodes: m.Nodes, heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(1) };
}

async function measureKeys(p, keys, gap) {
  await p.evaluate(() => {
    window.__m = { keys: [], gaps: [], last: 0, on: true };
    window.__kd = (e) => { if (!/^Arrow/.test(e.key)) return; const t0 = performance.now(); requestAnimationFrame(() => window.__m.keys.push(performance.now() - t0)); };
    window.addEventListener('keydown', window.__kd, true);
    const loop = (t) => { if (!window.__m.on) return; if (window.__m.last) window.__m.gaps.push(t - window.__m.last); window.__m.last = t; requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  });
  for (let i = 0; i < keys.length; i++) { await p.keyboard.press(keys[i]); await p.waitForTimeout(gap); }
  await p.waitForTimeout(1000);
  return p.evaluate(() => {
    window.__m.on = false; window.removeEventListener('keydown', window.__kd, true);
    return { keys: window.__m.keys, gaps: window.__m.gaps };
  });
}

function paintFrom(trace) {
  const ev = JSON.parse(trace.toString('utf8'));
  const list = Array.isArray(ev) ? ev : ev.traceEvents;
  const sum = { paint: 0, raster: 0, composite: 0, decode: 0 };
  list.forEach((e) => {
    if (e.ph !== 'X' || !e.dur) return;
    if (e.name === 'Paint' || e.name === 'PaintImage') sum.paint += e.dur;
    else if (e.name === 'RasterTask') sum.raster += e.dur;
    else if (e.name === 'CompositeLayers' || e.name === 'Layerize' || e.name === 'UpdateLayerTree') sum.composite += e.dur;
    else if (e.name === 'Decode Image' || e.name === 'ImageDecodeTask') sum.decode += e.dur;
  });
  Object.keys(sum).forEach((k) => { sum[k] = +(sum[k] / 1000).toFixed(1); });
  return sum;
}

async function onePass(b, cv, run) {
  const ctx = await b.newContext({ viewport: cv.viewport, deviceScaleFactor: cv.deviceScaleFactor });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Performance.enable');
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await setup.open(p, 'en');
  // Guard: the served checkout must be this one (it lazy-loads js/core/displayfacts.js with Health).
  const facts = await p.evaluate(() => new Promise((res) => {
    ITV.app.need('health', () => { const DF = ITV.displayfacts; res(DF ? DF.collect({ root: window, ceilings: ITV.app.visualCeilings() }) : null); });
  }));
  if (!facts) throw new Error('the server on :8099 is not serving this checkout (no js/core/displayfacts.js)');
  await p.evaluate(() => ITV.app.go('home'));
  await p.waitForTimeout(1500);
  // Down to the first film row of at least five cards, one step in (so the measured Left presses never
  // reach the side menu), with the rail closed.
  const where = () => p.evaluate(() => {
    const c = document.querySelector('.scr-home .card.focused'), b = document.querySelector('.scr-home .hero-bg.hero-bg-on');
    return { card: !!c, row: c ? c.parentNode.children.length : 0, film: !!b && /r6art\/backdrop-m/.test(b.style.backgroundImage),
      rail: ITV.app.zone === 'rail' };
  });
  for (let i = 0; i < 10; i++) {
    const w = await where();
    if (!w.rail && w.card && w.row >= 5 && w.film) break;
    await p.keyboard.press(w.rail ? 'ArrowRight' : 'ArrowDown'); await p.waitForTimeout(700);
  }
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(1500);
  const at = await where();
  if (!at.card || at.rail) throw new Error('could not reach a Home film row: ' + JSON.stringify(at));
  const home = Object.assign({}, await metrics(cdp), await artwork(p), await layers(p, cdp, cv.deviceScaleFactor));
  if (run === 0) await p.screenshot({ path: path.join(out, cv.name + '-home.png') });
  const right = Array(20).fill('ArrowRight').concat(Array(20).fill('ArrowLeft'));
  const browse = await measureKeys(p, right, 120);
  await b.startTracing(p, { categories: TRACE_CATS });
  const held = await measureKeys(p, right, 40);
  const paint = paintFrom(await b.stopTracing());
  const afterHeld = await metrics(cdp);
  // Detail page of a film.
  await p.evaluate(() => { const m = ITV.app.catalog.kinds.movie[2]; ITV.app.go('detail', { item: m }); });
  await p.waitForTimeout(2500);
  const detail = Object.assign({}, await metrics(cdp), await artwork(p), await layers(p, cdp, cv.deviceScaleFactor));
  if (run === 0) await p.screenshot({ path: path.join(out, cv.name + '-detail.png') });
  await ctx.close();
  return { facts, home, browse, held, paint, afterHeld, detail, errors };
}

(async () => {
  const b = await chromium.launch();
  const table = [];
  for (const cv of CANVASES) {
    const runs = [];
    for (let r = 0; r < RUNS; r++) runs.push(await onePass(b, cv, r));
    const all = (f) => runs.reduce((a, x) => a.concat(f(x)), []);
    const f = runs[0].facts;
    table.push({
      canvas: cv.name,
      raster: f.rasterW + 'x' + f.rasterH, layoutScale: f.layoutScale,
      keyMedian: med(all((x) => x.browse.keys)), keyP95: q(all((x) => x.browse.keys), 0.95),
      heldFrameP95: q(all((x) => x.held.gaps), 0.95), heldFrameMax: q(all((x) => x.held.gaps), 1),
      heldLongFrames: all((x) => x.held.gaps).filter((g) => g > 34).length, heldFrames: all((x) => x.held.gaps).length,
      paintMs: med(runs.map((x) => x.paint.paint)), rasterMs: med(runs.map((x) => x.paint.raster)),
      compositeMs: med(runs.map((x) => x.paint.composite)), decodeMs: med(runs.map((x) => x.paint.decode)),
      homeNodes: runs[0].home.nodes, homeHeapMB: med(runs.map((x) => x.afterHeld.heapMB)),
      homeArtDecodedMB: runs[0].home.decodedMB, homeArtMatchedMB: runs[0].home.matchedMB, homeLargest: runs[0].home.largest,
      homeLayers: runs[0].home.layers, homeTextureMB: runs[0].home.textureMB,
      detailNodes: runs[0].detail.nodes, detailHeapMB: med(runs.map((x) => x.detail.heapMB)),
      detailArtDecodedMB: runs[0].detail.decodedMB, detailArtMatchedMB: runs[0].detail.matchedMB,
      detailLayers: runs[0].detail.layers, detailTextureMB: runs[0].detail.textureMB,
      errors: all((x) => x.errors)
    });
  }
  const text = JSON.stringify({ note: 'desktop Chromium, r6 fixtures, NOT TV evidence', runs: RUNS, table }, null, 1);
  fs.writeFileSync(path.join(out, 'budget.json'), text);
  console.log(text);
  await b.close();
  process.exit(table.some((r) => r.errors.length) ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
