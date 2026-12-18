// Shared helpers for the quality-lab browser jobs (visual.js, soak.js). Not a unit test (test/run.js only runs
// test/*.test.js). Desktop Chromium evidence only: it proves nothing about TV rendering, readability or playback.
//  - a tiny PNG encoder / decoder (zlib only, 8-bit RGB / RGBA, no interlace), box downscale and pixel diff
//  - synthetic, self-made fixtures (gradient artwork drawn here, no real posters or logos; an optional ffmpeg
//    test-pattern clip) written to a fresh private temp folder (fs.mkdtempSync), with a guide timed around a FIXED clock
//  - an in-process server on its own port (default: a free one), so it never collides with test/e2e/serve.js
//  - a Date shim: the page's clock starts at FIXED and runs at real speed (timers are untouched)
const fs = require('fs'), path = require('path'), os = require('os'), zlib = require('zlib'), http = require('http'), cp = require('child_process');
const repo = path.resolve(__dirname, '..', '..');

/* ---------------- PNG ---------------- */
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
// img: { w, h, data: Buffer RGBA }  ->  PNG (RGB, the alpha is dropped: screenshots are opaque).
function encodePNG(img) {
  const { w, h, data } = img, row = w * 3 + 1, raw = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) { raw[y * row] = 0; for (let x = 0; x < w; x++) { const s = (y * w + x) * 4, d = y * row + 1 + x * 3; raw[d] = data[s]; raw[d + 1] = data[s + 1]; raw[d + 2] = data[s + 2]; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
// PNG -> { w, h, data: RGBA }. Supports what Chromium and encodePNG write: bit depth 8, colour type 2 or 6, no interlace.
function decodePNG(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let off = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('latin1', off + 4, off + 8), d = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; if (d[8] !== 8 || (ct !== 2 && ct !== 6) || d[12] !== 0) throw new Error('unsupported PNG (depth ' + d[8] + ', type ' + ct + ', interlace ' + d[12] + ')'); }
    else if (type === 'IDAT') idat.push(d);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = zlib.inflateSync(Buffer.concat(idat)), px = Buffer.alloc(stride * h), out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[dst + x - bpp] : 0, b = y ? px[dst - stride + x] : 0, c = x >= bpp && y ? px[dst - stride + x - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[dst + x] = v & 255;
    }
  }
  for (let i = 0, j = 0; i < w * h; i++, j += bpp) { out[i * 4] = px[j]; out[i * 4 + 1] = px[j + 1]; out[i * 4 + 2] = px[j + 2]; out[i * 4 + 3] = bpp === 4 ? px[j + 3] : 255; }
  return { w, h, data: out };
}
// Box average by an integer factor (kills sub-pixel anti-aliasing noise; keeps layout, colour and text blocks).
function downscale(img, f) {
  const w = Math.floor(img.w / f), h = Math.floor(img.h / f), data = Buffer.alloc(w * h * 4), n = f * f;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let yy = 0; yy < f; yy++) for (let xx = 0; xx < f; xx++) { const s = ((y * f + yy) * img.w + x * f + xx) * 4; r += img.data[s]; g += img.data[s + 1]; b += img.data[s + 2]; }
    const d = (y * w + x) * 4; data[d] = Math.round(r / n); data[d + 1] = Math.round(g / n); data[d + 2] = Math.round(b / n); data[d + 3] = 255;
  }
  return { w, h, data };
}
// Pixels whose largest channel difference exceeds `threshold` count as changed. Returns the ratio and a diff
// image (changed pixels red over a dimmed copy of the actual image).
function diff(a, b, threshold) {
  if (a.w !== b.w || a.h !== b.h) return { sizeMismatch: true, ratio: 1, changed: a.w * a.h, img: null };
  const img = { w: a.w, h: a.h, data: Buffer.alloc(a.data.length) }; let changed = 0, maxDelta = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
    if (d > maxDelta) maxDelta = d;
    if (d > threshold) { changed++; img.data[i] = 255; img.data[i + 1] = 0; img.data[i + 2] = 0; }
    else { img.data[i] = a.data[i] >> 2; img.data[i + 1] = a.data[i + 1] >> 2; img.data[i + 2] = a.data[i + 2] >> 2; }
    img.data[i + 3] = 255;
  }
  return { ratio: changed / (a.w * a.h), changed, maxDelta, img };
}

/* ---------------- synthetic fixtures ---------------- */
const HUES = [[0x2b1055, 0xd53369], [0x0f2027, 0x2c5364], [0x42275a, 0x734b6d], [0x1d4350, 0xa43931], [0x232526, 0x414345],
  [0x134e5e, 0x71b280], [0x3a1c71, 0xd76d77], [0x141e30, 0x243b55], [0x4b134f, 0xc94b4b], [0x0b486b, 0xf56217]];
// A diagonal two-colour gradient with a translucent white box: abstract, licence-free, deterministic.
function art(w, h, i, box) {
  const c0 = HUES[i % HUES.length][0], c1 = HUES[i % HUES.length][1], data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = (x / w + y / h) / 2, d = (y * w + x) * 4;
    let r = ((c0 >> 16) & 255) * (1 - t) + ((c1 >> 16) & 255) * t, g = ((c0 >> 8) & 255) * (1 - t) + ((c1 >> 8) & 255) * t, b = (c0 & 255) * (1 - t) + (c1 & 255) * t;
    if (box && x >= box[0] && x < box[0] + box[2] && y >= box[1] && y < box[1] + box[3]) { r += (255 - r) * box[4]; g += (255 - g) * box[4]; b += (255 - b) * box[4]; }
    data[d] = r; data[d + 1] = g; data[d + 2] = b; data[d + 3] = 255;
  }
  return encodePNG({ w, h, data });
}
const FILMS = [['Midnight Harbor (2021) 4K', 'Drama'], ['The Long Drive (2019) FHD', 'Drama'], ['Paper Lanterns (2018)', 'Drama'], ['Northern Line (2022) HD', 'Thriller'],
  ['Glass Garden (2020)', 'Thriller'], ['Salt and Stone (2017) HD', 'Adventure'], ['Echo Valley (2023) 4K', 'Adventure'], ['قمر بغداد (2016)', 'أفلام عربية'],
  ['Last Light (2015)', 'Drama'], ['Copper Sky (2024) FHD', 'Adventure']];
const SHOWS = [['Harbor Lights', 3, 4], ['The Archive', 2, 3], ['بيت الجدة', 1, 4]];
const CHANNELS = [['r6news', 'Metro News', 'News'], ['r6sport', 'Arena Sport 1', 'Sports'], ['r6sport2', 'Arena Sport 2', 'Sports'], ['r6doc', 'Discovery Lane', 'Documentary'],
  ['r6kids', 'Toon Town', 'Kids'], ['r6ar', 'قناة الشرق', 'عربي']];

// ffmpeg by absolute path only (never looked up on PATH): $FFMPEG when it is an absolute path to an existing file,
// else the first of a fixed list that exists; '' when none (the fixtures then have no playable clip).
const FFMPEG_PATHS = ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg'];
function ffmpegPath() {
  const env = process.env.FFMPEG;
  if (env && path.isAbsolute(env) && fs.existsSync(env) && fs.statSync(env).isFile()) return env;
  return FFMPEG_PATHS.find(f => fs.existsSync(f)) || '';
}
// Writes the playlist, guide and artwork for `base` (http://127.0.0.1:port) into dir. fixed: the page clock (ms).
function writeFixtures(dir, base, fixed) {
  const H = base + '/fx', artDir = path.join(dir, 'art');
  fs.mkdirSync(artDir, { recursive: true });
  const png = (name, w, h, i, box) => { const f = path.join(artDir, name + '.png'); if (!fs.existsSync(f)) fs.writeFileSync(f, art(w, h, i, box)); };
  // A small test-pattern clip (ffmpeg, when present). Without one, playback fails and the player shows its error box.
  const clip = path.join(dir, 'clip.webm'), ffmpeg = ffmpegPath();
  const hasClip = fs.existsSync(clip) || (!!ffmpeg && cp.spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=5', '-f', 'lavfi', '-i', 'sine', '-t', '120',
    '-c:v', 'libvpx', '-b:v', '40k', '-c:a', 'libvorbis', clip]).status === 0);
  // The catalog tells films and series from live channels by the address (Xtream-style /movie/ and /series/ paths).
  if (hasClip) ['movie/u/p', 'series/u/p'].forEach(d => { fs.mkdirSync(path.join(dir, d), { recursive: true }); fs.copyFileSync(clip, path.join(dir, d, '1.webm')); });
  let m3u = '#EXTM3U\n';
  CHANNELS.forEach((c, i) => { png('logo-' + c[0], 400, 225, i + 3, [150, 62, 100, 100, 0.85]); m3u += '#EXTINF:-1 tvg-id="' + c[0] + '" tvg-logo="' + H + '/art/logo-' + c[0] + '.png" group-title="' + c[2] + '",' + c[1] + '\n' + H + '/clip.webm?c=' + i + '\n'; });
  FILMS.forEach((f, i) => {
    png('poster-m' + i, 342, 513, i, [0, 380, 342, 133, 0.25]); png('backdrop-m' + i, 1280, 720, i + 1, [820, 120, 300, 300, 0.08]);
    m3u += '#EXTINF:-1 tvg-logo="' + H + '/art/poster-m' + i + '.png" group-title="' + f[1] + '",' + f[0] + '\n' + H + '/movie/u/p/1.webm?m=' + i + '\n';
  });
  SHOWS.forEach((s, si) => {
    png('poster-s' + si, 342, 513, si + 5, [40, 40, 262, 262, 0.1]);
    for (let se = 1; se <= s[1]; se++) for (let e = 1; e <= s[2]; e++) {
      const n = 'S' + String(se).padStart(2, '0') + 'E' + String(e).padStart(2, '0');
      png('still-s' + si + '-' + se + '-' + e, 320, 180, si + se + e);
      m3u += '#EXTINF:-1 tvg-logo="' + H + '/art/still-s' + si + '-' + se + '-' + e + '.png" group-title="Series",' + s[0] + ' ' + n + '\n' + H + '/series/u/p/1.webm?s=' + si + n + '\n';
    }
  });
  fs.writeFileSync(path.join(dir, 'lab.m3u'), m3u);
  fs.writeFileSync(path.join(dir, 'lab-guide.xml'), guideXml(fixed));
  return { hasClip };
}
function guideXml(now) {
  const M = 60000, base = Math.floor(now / (30 * M)) * 30 * M, P = [];
  const ts = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) + p(d.getUTCHours()) + p(d.getUTCMinutes()) + '00 +0000'; };
  const add = (ch, off, len, title, cat, desc) => P.push({ ch, start: base + off * 30 * M, stop: base + (off + len) * 30 * M, title, cat, desc });
  add('r6sport', -1, 4, 'Premier League: Harbor FC v Valley United', 'Football', 'Live coverage from the stadium.');
  add('r6sport', 3, 3, 'Basketball Tonight', 'Basketball', '');
  add('r6sport2', -2, 3, 'Tennis: Final', 'Tennis', 'The final set, live.');
  add('r6sport2', 1, 4, 'Motorsport Weekly', 'Motorsport', '');
  add('r6news', -1, 2, 'Evening Bulletin', 'News', 'Headlines and weather.');
  add('r6news', 1, 2, 'World Tonight', 'News', '');
  add('r6news', 3, 2, 'Late Edition', 'News', '');
  add('r6doc', -3, 4, 'Deep Oceans', 'Documentary', 'Life below two thousand metres.');
  add('r6doc', 1, 2, 'Desert Cities', 'Documentary', '');
  add('r6kids', -1, 1, 'Toon Parade', 'Kids', '');
  add('r6kids', 0, 2, 'Puzzle Friends', 'Kids', '');
  add('r6ar', -1, 2, 'نشرة المساء', 'أخبار', 'أهم الأخبار والطقس.');
  add('r6ar', 1, 2, 'برنامج حواري', '', '');
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<tv>\n';
  CHANNELS.forEach(c => { xml += '<channel id="' + c[0] + '"><display-name>' + c[0] + '</display-name></channel>\n'; });
  P.forEach(p => { xml += '<programme channel="' + p.ch + '" start="' + ts(p.start) + '" stop="' + ts(p.stop) + '"><title>' + p.title + '</title>' + (p.desc ? '<desc>' + p.desc + '</desc>' : '') + (p.cat ? '<category>' + p.cat + '</category>' : '') + '</programme>\n'; });
  return xml + '</tv>\n';
}

/* ---------------- server ---------------- */
// Serves index.html, css/, js/, assets/, sample/ from this checkout and the fixture folder under /fx/. Paths are
// looked up in a list built from those folders (never joined onto the file system).
function walk(dir, prefix, out) {
  if (!fs.existsSync(dir)) return out;
  fs.readdirSync(dir, { withFileTypes: true }).forEach(d => { const full = path.join(dir, d.name), url = prefix + '/' + d.name; if (d.isDirectory()) walk(full, url, out); else if (d.isFile()) out.set(url, full); });
  return out;
}
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.m3u': 'audio/x-mpegurl', '.xml': 'application/xml', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.json': 'application/json', '.webm': 'video/webm' };
// start({ port, fixed }) -> { base, dir, hasClip, close() }. port 0 (default) picks a free one.
async function start(opts) {
  opts = opts || {};
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'itv-lab-'));
  const files = new Map();
  const server = http.createServer((req, res) => {
    let key; try { key = decodeURIComponent(req.url.split('?')[0]); } catch (e) { key = ''; }
    const file = files.get(key);
    if (!file) { res.writeHead(404); return res.end(); }
    const size = fs.statSync(file).size, h = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      // bytes=a-b, bytes=a- or the suffix form bytes=-n; an unsatisfiable range is a 416, never a negative length.
      let s, en;
      if (m[1]) { s = Number(m[1]); en = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
      else { s = Math.max(0, size - Number(m[2])); en = size - 1; }
      if (s >= size || s > en || (!m[1] && Number(m[2]) === 0)) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }); return res.end(); }
      h['Content-Range'] = 'bytes ' + s + '-' + en + '/' + size; h['Content-Length'] = en - s + 1; res.writeHead(206, h); fs.createReadStream(file, { start: s, end: en }).pipe(res);
    }
    else { h['Content-Length'] = size; res.writeHead(200, h); fs.createReadStream(file).pipe(res); }
  });
  await new Promise(r => server.listen(opts.port || 0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const fx = writeFixtures(dir, base, opts.fixed || Date.now());
  files.set('/', path.join(repo, 'index.html')); files.set('/index.html', path.join(repo, 'index.html'));
  ['css', 'js', 'assets', 'sample'].forEach(d => walk(path.join(repo, d), '/' + d, files));
  walk(dir, '/fx', files);
  return { base, dir, hasClip: fx.hasClip, close: () => { server.close(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ } } };
}

/* ---------------- page set-up ---------------- */
// The page's Date starts at `fixed` and runs at real speed (so the app's timers and elapsed-time logic work);
// a screenshot taken within the first minute shows the same clock minute every run (fixed is hh:mm:05).
function clockShim(fixed) {
  return '(function(){var R=Date,F=' + fixed + ',t0=performance.now();function D(){var a=arguments;if(!(this instanceof D))return new R(D.now()).toString();' +
    'if(!a.length)return new R(D.now());return new (Function.prototype.bind.apply(R,[null].concat([].slice.call(a))))();}' +
    'D.now=function(){return Math.floor(F+performance.now()-t0);};D.parse=R.parse;D.UTC=R.UTC;D.prototype=R.prototype;window.Date=D;})();';
}
// Loads the lab playlist with the given prefs, waits for the catalog and guide, adds metadata M3U cannot carry
// and a little watch history (a film part watched, one episode finished).
async function openApp(p, base, lang, prefs) {
  await p.goto(base + '/');
  await p.evaluate(([base, lang, prefs]) => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 'lab', type: 'm3u', name: 'Lab', url: base + '/fx/lab.m3u', epgUrl: base + '/fx/lab-guide.xml' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify(Object.assign({ lang: lang, preview: false, tipsSeen: true }, prefs || {})));
  }, [base, lang, prefs || {}]);
  await p.reload();
  const t0 = Date.now();
  while (Date.now() - t0 < 20000) {
    if (await p.evaluate(() => window.ITV && ITV.app && ITV.app.catalog.count() > 0 && !ITV.app.loading && ITV.app.guide && !ITV.app.guide.isEmpty())) break;
    await p.waitForTimeout(200);
  }
  await p.evaluate((base) => {
    const a = ITV.app, C = a.catalog;
    const plots = ['A harbor pilot finds a ship that should not exist, and a crew that remembers her.',
      'Two brothers drive across a continent to return a borrowed piano, and everything else they owe.',
      'In a town of paper makers, a festival of light hides an old promise.'];
    C.kinds.movie.forEach((m, i) => {
      const n = +(/[?&]m=(\d+)/.exec(m.url) || [0, i])[1];
      m.backdrop = base + '/fx/art/backdrop-m' + n + '.png'; m.plot = plots[n % plots.length];
      m.rating = [7.8, 6.9, 8.1, 7.2, 6.4, 7.5, 8.4, 7.0, 6.8, 7.7][n % 10]; if (!m.genre) m.genre = m.group;
    });
    C.kinds.series.forEach((s, i) => { s.logo = base + '/fx/art/poster-s' + i + '.png'; s.plot = 'Lighthouse keepers, old letters and the families they bind together.'; s.genre = 'Drama'; s.rating = 8.2; s.backdrop = base + '/fx/art/backdrop-m' + (i + 3) + '.png'; });
    a.lib.saveProgress(C.kinds.movie[0], 1834, 5400, true);
    const eps = C.episodesOf(C.kinds.series[0]); if (eps[0]) a.lib.markWatched(eps[0], true);
    a.lib.flush(); a.refreshScreens();
  }, base);
  await p.waitForTimeout(600);
}
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape', BLUE: 'b', CH_UP: 'PageUp', CH_DOWN: 'PageDown' };
function chromiumPath() { try { return require('playwright').chromium.executablePath(); } catch (e) { return ''; } }

// Fixed report folders (git-ignored): no command-line value ever names a path.
const OUT_DIR = { visual: path.join(repo, 'test', 'e2e', 'out', 'visual'), soak: path.join(repo, 'test', 'e2e', 'out', 'soak') };

module.exports = { OUT_DIR, ffmpegPath, encodePNG, decodePNG, downscale, diff, start, openApp, clockShim, guideXml, KEYS, repo, chromiumPath };
