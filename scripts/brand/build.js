#!/usr/bin/env node
/*
 * Zezo T.V brand assets (development tool, not packaged: scripts/stage.sh copies only the app folders).
 *
 *   node scripts/brand/build.js            writes the SVGs, then renders the PNG / JPEG files with Playwright
 *   node scripts/brand/build.js --svg      SVGs only
 *   node scripts/brand/build.js --only splash.png,bg-brand-rtl.jpg   SVGs, then only these raster files
 *
 * Everything is drawn here from simple geometry (no fonts, no third-party artwork), so the result is the
 * same on every machine and the SVGs show the same on TV engines that have no matching font.
 *
 * Outputs (assets/):
 *   logo.svg        full lockup: mark + "Zezo T.V" wordmark (for dark backgrounds)
 *   logo-mark.svg   the mark alone: a rounded brand tile with a Z whose last stroke ends in a play head
 *   logo-word.svg   the wordmark alone (the rail shows it next to the mark when it opens)
 *   watermark.svg   the Z / play glyph alone, white, for faint watermarks
 *   icon.png        80 x 80   webOS launcher icon        (appinfo.json "icon")
 *   largeIcon.png   130 x 130 webOS large launcher icon  (appinfo.json "largeIcon")
 *   tizen-icon.png  512 x 423 Samsung Tizen icon          (copied to icon.png by scripts/package-tizen.sh)
 *   splash.png      1920 x 1080 webOS splash              (appinfo.json "splashBackground"): the launch intro
 *                   stage itself (index.html markup + css/app.css), so the hand-off to the app does not jump
 *   bg-brand.jpg    1920 x 1080 branded backdrop          (welcome screen, Home spotlight without artwork)
 *   bg-brand-rtl.jpg the same backdrop mirrored           (Arabic: glow and glyph on the left, reading side dark)
 * splash.png and tizen-icon.png are reduced to a 256-colour palette with Pillow when python3 has it.
 * Playwright is not a project dependency; it only has to be installed where this script runs.
 */
'use strict';
var fs = require('fs'), path = require('path');
var ROOT = path.join(__dirname, '..', '..'), OUT = path.join(ROOT, 'assets');

// Brand colours (css/app.css header): brand #ff3d6e, brand button #e0245a. The tile runs from a lighter
// pink through the button colour to a deep crimson; the "T.V" letters use pink to a warm coral.
var C = { white: '#f5f7fb', tile0: '#ff5a82', tile1: '#e0245a', tile2: '#a5113f', word0: '#ff4f7b', word1: '#ff7a52' };
var r1 = function (n) { return Math.round(n * 100) / 100; };

/* ---------- the mark: 120 x 120 ---------- */
function glyphPaths(color, sw) {
  // Z: top bar, diagonal, bottom bar; the bottom bar ends in a play head (a rounded triangle).
  sw = sw || 14;
  return '<path d="M32 31H86L36 81H66" fill="none" stroke="' + color + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M70 69L91 81L70 93Z" fill="' + color + '" stroke="' + color + '" stroke-width="6" stroke-linejoin="round"/>';
}
function markSvg(idp) {
  idp = idp || 'm';
  return '<defs>' +
    '<linearGradient id="' + idp + 'g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="' + C.tile0 + '"/><stop offset=".55" stop-color="' + C.tile1 + '"/><stop offset="1" stop-color="' + C.tile2 + '"/></linearGradient>' +
    '<linearGradient id="' + idp + 'h" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>' +
    '</defs>' +
    '<rect x="4" y="4" width="112" height="112" rx="28" fill="url(#' + idp + 'g)"/>' +
    '<rect x="4" y="4" width="112" height="112" rx="28" fill="url(#' + idp + 'h)"/>' +
    glyphPaths('#fff');
}

/* ---------- the wordmark: geometric strokes, baseline 92, cap 28, x-height 48 ---------- */
var SW = 12, GAP = 10;
function wordParts() {
  var x = SW / 2, white = [], brand = [], dots = [];
  function adv(w, gap) { x += w + SW + (gap == null ? GAP : gap); }
  // Z
  white.push('M' + x + ' 28H' + (x + 42) + 'L' + x + ' 92H' + (x + 42)); adv(42);
  // e: a bar through the middle and an open bowl
  var cx = x + 22, a = 40 * Math.PI / 180;
  white.push('M' + x + ' 70H' + (x + 44) + 'A22 22 0 1 0 ' + r1(cx + 22 * Math.cos(a)) + ' ' + r1(70 + 22 * Math.sin(a))); adv(44);
  // z
  white.push('M' + x + ' 48H' + (x + 36) + 'L' + x + ' 92H' + (x + 36)); adv(36);
  // o
  white.push('M' + (x + 44) + ' 70A22 22 0 1 0 ' + x + ' 70A22 22 0 1 0 ' + (x + 44) + ' 70Z'); adv(44, 26);
  // T
  brand.push('M' + x + ' 28H' + (x + 44) + 'M' + (x + 22) + ' 28V92'); adv(44, 4);
  // .
  dots.push({ cx: x + 1, cy: 91, r: 7.5 }); x += 1 + 7.5 + 4 + SW / 2;
  // V
  brand.push('M' + x + ' 28L' + (x + 23) + ' 92L' + (x + 46) + ' 28'); x += 46 + SW / 2;
  return { white: white, brand: brand, dots: dots, width: Math.ceil(x) };
}
function wordSvg(idp) {
  idp = idp || 'w';
  var p = wordParts();
  var st = ' fill="none" stroke-width="' + SW + '" stroke-linecap="round" stroke-linejoin="round"';
  return {
    width: p.width,
    body: '<defs><linearGradient id="' + idp + 'b" x1="0" y1="0" x2="1" y2="0" gradientUnits="objectBoundingBox">' +
      '<stop offset="0" stop-color="' + C.word0 + '"/><stop offset="1" stop-color="' + C.word1 + '"/></linearGradient></defs>' +
      '<path d="' + p.white.join('') + '" stroke="' + C.white + '"' + st + '/>' +
      '<g fill="url(#' + idp + 'b)" stroke="url(#' + idp + 'b)">' +
        '<path d="' + p.brand.join('') + '"' + st.replace(' fill="none"', '') + ' fill="none"/>' +
        p.dots.map(function (d) { return '<circle cx="' + r1(d.cx) + '" cy="' + d.cy + '" r="' + d.r + '" stroke="none"/>'; }).join('') +
      '</g>'
  };
}

function svgDoc(w, h, body, title) {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
    '<title>' + title + '</title>' + body + '</svg>\n';
}

function writeSvgs() {
  var w = wordSvg('w');
  // Lockup: mark 120 tall, 30 px gap, wordmark centred on the mark (its strokes span y 22..98, centre 60).
  var gap = 30, lw = 120 + gap + w.width;
  fs.writeFileSync(path.join(OUT, 'logo.svg'), svgDoc(lw, 120, '<g>' + markSvg('m') + '</g><g transform="translate(' + (120 + gap) + ' 0)">' + w.body + '</g>', 'Zezo T.V'));
  fs.writeFileSync(path.join(OUT, 'logo-mark.svg'), svgDoc(120, 120, markSvg('m'), 'Zezo T.V'));
  fs.writeFileSync(path.join(OUT, 'logo-word.svg'), svgDoc(w.width, 120, w.body, 'Zezo T.V'));
  fs.writeFileSync(path.join(OUT, 'watermark.svg'), svgDoc(120, 120, glyphPaths('#fff'), ''));
  return { lockupW: lw, wordW: w.width };
}

/* ---------- raster outputs (Playwright) ---------- */
function read(f) { return fs.readFileSync(path.join(OUT, f), 'utf8'); }
function dataUri(f) { return 'data:image/svg+xml;base64,' + Buffer.from(read(f)).toString('base64'); }

// Cinematic backdrop: near-black, a deep crimson glow top-right, a cold violet one bottom-left, two faint
// light streaks and a very faint glyph watermark on the right. A little noise stops banding on 8-bit panels.
function backdropHtml(opt) {
  opt = opt || {};
  // mirror: the glows, streaks and the dark reading side are drawn mirrored (for Arabic), but the glyph watermark
  // is drawn the right way round at the mirrored place (a reversed Z would be a different letter).
  var wmX = opt.mirror ? 1920 - 1190 - 760 : 1190;
  return '<!DOCTYPE html><html><body style="margin:0;width:1920px;height:1080px;overflow:hidden;background:#000">' +
    '<canvas id="c" width="1920" height="1080"></canvas><script>' +
    'var c=document.getElementById("c"),g=c.getContext("2d");' +
    (opt.mirror ? 'g.setTransform(-1,0,0,1,1920,0);' : '') +
    'g.fillStyle="#000";g.fillRect(0,0,1920,1080);' +
    'function glow(x,y,r,col,a){var gr=g.createRadialGradient(x,y,0,x,y,r);gr.addColorStop(0,"rgba("+col+","+a+")");gr.addColorStop(.45,"rgba("+col+","+(a*.45)+")");gr.addColorStop(1,"rgba("+col+",0)");g.fillStyle=gr;g.fillRect(0,0,1920,1080);}' +
    'glow(1640,140,1000,"120,16,58",' + (opt.glowA || 0.55) + ');' +
    'glow(160,1120,900,"30,26,92",' + (opt.glowB || 0.42) + ');' +
    'glow(1180,560,520,"224,36,90",' + (opt.glowC || 0.07) + ');' +
    // light streaks: long, soft diagonal bands
    'function streak(x,w,a){g.save();g.translate(x,0);g.rotate(-0.42);var gr=g.createLinearGradient(-w,0,w,0);gr.addColorStop(0,"rgba(255,90,130,0)");gr.addColorStop(.5,"rgba(255,90,130,"+a+")");gr.addColorStop(1,"rgba(255,90,130,0)");g.fillStyle=gr;g.fillRect(-w,-400,2*w,2400);g.restore();}' +
    'streak(1260,90,' + (opt.streak || 0.05) + ');streak(1520,40,' + (opt.streak2 || 0.06) + ');streak(1700,160,' + (opt.streak3 || 0.025) + ');' +
    // keep the reading side dark
    'var sh=g.createLinearGradient(0,0,1920,0);sh.addColorStop(0,"rgba(0,0,0,.55)");sh.addColorStop(.5,"rgba(0,0,0,.15)");sh.addColorStop(1,"rgba(0,0,0,0)");g.fillStyle=sh;g.fillRect(0,0,1920,1080);' +
    'var img=new Image();img.onload=function(){' +
      'g.setTransform(1,0,0,1,0,0);' +
      (opt.watermark === false ? '' : 'g.globalAlpha=' + (opt.wmA || 0.04) + ';g.drawImage(img,' + wmX + ',170,760,760);g.globalAlpha=1;') +
      'var d=g.getImageData(0,0,1920,1080),p=d.data,s=7;for(var i=0;i<p.length;i+=4){s=(s*16807)%2147483647;var n=(s/2147483647-.5)*' + (opt.noise || 5) + ';p[i]+=n;p[i+1]+=n;p[i+2]+=n;}g.putImageData(d,0,0);document.title="ready";};' +
    'img.src="' + dataUri('watermark.svg') + '";' +
    '</script></body></html>';
}

// The splash is the launch intro's own stage (the #intro markup from index.html, styled by css/app.css, still),
// so webOS hands over from the splash to the app's first frame with the logo at the same size and place.
function introStageHtml() {
  var html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  var m = html.match(/<div id="intro" class="intro"[^>]*>[\s\S]*?<\/div>\s*(?=\n)/);
  if (!m) throw new Error('index.html: #intro stage not found');
  return m[0].replace('class="intro"', 'class="intro still"').replace('src="assets/logo.svg"', 'src="' + dataUri('logo.svg') + '"');
}
function splashHtml() {
  var css = fs.readFileSync(path.join(ROOT, 'css', 'app.css'), 'utf8').replace(/url\(\.\.\/assets\/[^)]*\)/g, 'none');
  return '<!DOCTYPE html><html><head><style>' + css + '</style></head><body style="margin:0;width:1920px;height:1080px;overflow:hidden;background:#000;position:relative">' +
    introStageHtml() + '<script>document.title="ready"</script></body></html>';
}

function iconHtml(w, h, mode) {
  // webOS: the mark tile on a transparent background (the tile itself is the dark-safe rounded shape),
  // inset so the launcher's own rounding and focus zoom never clip it.
  // Tizen: a full-bleed dark tile with the mark and the wordmark under it.
  if (mode === 'webos') {
    var s = Math.round(w * 0.92), o = Math.round((w - s) / 2);
    return '<!DOCTYPE html><html><body style="margin:0;background:transparent"><img src="' + dataUri('logo-mark.svg') + '" style="position:absolute;left:' + o + 'px;top:' + o + 'px;width:' + s + 'px;height:' + s + 'px"><script>document.title="ready"</script></body></html>';
  }
  return '<!DOCTYPE html><html><body style="margin:0;width:' + w + 'px;height:' + h + 'px;overflow:hidden;position:relative;' +
    'background:radial-gradient(ellipse 420px 300px at 256px 150px, #2a0b1c 0%, #0b0a10 70%, #07070a 100%)">' +
    '<img src="' + dataUri('logo-mark.svg') + '" style="position:absolute;left:156px;top:58px;width:200px;height:200px">' +
    '<img src="' + dataUri('logo-word.svg') + '" style="position:absolute;left:50%;top:286px;height:84px;-webkit-transform:translateX(-50%);transform:translateX(-50%)">' +
    '<script>document.title="ready"</script></body></html>';
}

async function render() {
  var pw = require('playwright');
  var b = await pw.chromium.launch();
  async function shot(html, w, h, file, type, opts) {
    var p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await p.setContent(html);
    await p.waitForFunction(function () { return document.title === 'ready'; });
    await p.waitForTimeout(150);
    var o = { path: path.join(OUT, file), type: type, omitBackground: !!(opts && opts.transparent) };
    if (type === 'jpeg') o.quality = (opts && opts.quality) || 82;
    await p.screenshot(o);
    await p.close();
    return fs.statSync(o.path).size;
  }
  var sizes = {}, jobs = {
    'icon.png': function () { return shot(iconHtml(80, 80, 'webos'), 80, 80, 'icon.png', 'png', { transparent: true }); },
    'largeIcon.png': function () { return shot(iconHtml(130, 130, 'webos'), 130, 130, 'largeIcon.png', 'png', { transparent: true }); },
    'tizen-icon.png': function () { return shot(iconHtml(512, 423, 'tizen'), 512, 423, 'tizen-icon.png', 'png'); },
    'splash.png': function () { return shot(splashHtml(), 1920, 1080, 'splash.png', 'png'); },
    'bg-brand.jpg': function () { return shot(backdropHtml({}), 1920, 1080, 'bg-brand.jpg', 'jpeg', { quality: 86 }); },
    'bg-brand-rtl.jpg': function () { return shot(backdropHtml({ mirror: true }), 1920, 1080, 'bg-brand-rtl.jpg', 'jpeg', { quality: 86 }); }
  };
  var oi = process.argv.indexOf('--only'), only = oi > 0 && process.argv[oi + 1] ? process.argv[oi + 1].split(',') : Object.keys(jobs);
  for (var i = 0; i < only.length; i++) {
    if (!jobs[only[i]]) throw new Error('unknown output: ' + only[i]);
    sizes[only[i]] = await jobs[only[i]]();
  }
  await b.close();
  // Smaller PNGs: a 256-colour palette (Pillow, when installed). The splash must stay under about 150 KB.
  ['splash.png', 'tizen-icon.png'].forEach(function (f) { if (sizes[f]) { var n = quantize(f); if (n) sizes[f] = n; } });
  return sizes;
}
function quantize(f) {
  var file = path.join(OUT, f);
  try {
    require('child_process').execFileSync('python3', ['-c', 'import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert("RGB").quantize(colors=256)\nim.save(sys.argv[1],"PNG",optimize=True)', file]);
    return fs.statSync(file).size;
  } catch (e) { console.warn('Pillow not available: ' + f + ' left as rendered'); return 0; }
}

var dims = writeSvgs();
console.log('SVGs written', JSON.stringify(dims));
if (process.argv.indexOf('--svg') < 0) {
  render().then(function (s) { console.log(JSON.stringify(s, null, 1)); }).catch(function (e) { console.error(e); process.exit(1); });
}
