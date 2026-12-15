// Round 6 fixtures: a small playlist with synthetic artwork (abstract gradients made with ffmpeg, no real
// posters or logos) so the cinematic screens can be checked and photographed in desktop Chromium.
// Usage: node test/e2e/r6-fixtures.js [fixtures=/tmp/fx]   then (re)start node test/e2e/serve.js <fixtures>
// Writes <fixtures>/r6.m3u, <fixtures>/r6art/*.png and an empty <fixtures>/r6-guide.xml (r6.js and
// r6-shots.js fill it with programmes timed around the moment they run).
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const fx = process.argv[2] || process.env.FX || path.join(os.tmpdir(), 'fx');
const art = path.join(fx, 'r6art');
fs.mkdirSync(art, { recursive: true });
const HUES = [['0x2b1055', '0xd53369'], ['0x0f2027', '0x2c5364'], ['0x42275a', '0x734b6d'], ['0x1d4350', '0xa43931'], ['0x232526', '0x414345'],
  ['0x134e5e', '0x71b280'], ['0x3a1c71', '0xd76d77'], ['0x141e30', '0x243b55'], ['0x4b134f', '0xc94b4b'], ['0x0b486b', '0xf56217']];
function png(name, w, h, i, extra) {
  const out = path.join(art, name + '.png');
  if (fs.existsSync(out)) return;
  const c = HUES[i % HUES.length];
  const src = 'gradients=s=' + w + 'x' + h + ':c0=' + c[0] + ':c1=' + c[1] + ':x0=0:y0=0:x1=' + w + ':y1=' + h + ':nb_colors=2:d=1';
  const vf = extra || 'null';
  const r = cp.spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', src, '-vf', vf, '-frames:v', '1', out]);
  if (r.status !== 0) throw new Error('ffmpeg failed for ' + name + ': ' + r.stderr);
}
const H = 'http://localhost:8099/fx';
const films = [
  ['Midnight Harbor (2021) 4K', 'Drama'], ['The Long Drive (2019) FHD', 'Drama'], ['Paper Lanterns (2018)', 'Drama'], ['Northern Line (2022) HD', 'Thriller'],
  ['Glass Garden (2020)', 'Thriller'], ['Salt and Stone (2017) HD', 'Adventure'], ['Echo Valley (2023) 4K', 'Adventure'], ['قمر بغداد (2016)', 'أفلام عربية'],
  ['Last Light (2015)', 'Drama'], ['Copper Sky (2024) FHD', 'Adventure']
];
const shows = [['Harbor Lights', 3, 4], ['The Archive', 2, 3], ['بيت الجدة', 1, 4]];
const channels = [['r6news', 'Metro News', 'News'], ['r6sport', 'Arena Sport 1', 'Sports'], ['r6sport2', 'Arena Sport 2', 'Sports'], ['r6doc', 'Discovery Lane', 'Documentary'],
  ['r6kids', 'Toon Town', 'Kids'], ['r6ar', 'قناة الشرق', 'عربي']];
let m3u = '#EXTM3U\n';
channels.forEach((c, i) => {
  png('logo-' + c[0], 400, 225, i + 3, 'drawbox=x=150:y=62:w=100:h=100:color=white@0.85:t=fill');
  m3u += '#EXTINF:-1 tvg-id="' + c[0] + '" tvg-logo="' + H + '/r6art/logo-' + c[0] + '.png" group-title="' + c[2] + '",' + c[1] + '\n' + H + '/clip.webm?r6c=' + i + '\n';
});
films.forEach((f, i) => {
  png('poster-m' + i, 342, 513, i, 'drawbox=x=0:y=380:w=342:h=133:color=black@0.25:t=fill');
  png('backdrop-m' + i, 1280, 720, i + 1, 'drawbox=x=820:y=120:w=300:h=300:color=white@0.08:t=fill');
  m3u += '#EXTINF:-1 tvg-logo="' + H + '/r6art/poster-m' + i + '.png" group-title="' + f[1] + '",' + f[0] + '\n' + H + '/movie/u/p/1.webm?r6m=' + i + '\n';
});
shows.forEach((s, si) => {
  png('poster-s' + si, 342, 513, si + 5, 'drawbox=x=40:y=40:w=262:h=262:color=white@0.1:t=fill');
  for (let se = 1; se <= s[1]; se++) for (let e = 1; e <= s[2]; e++) {
    const n = 'S' + String(se).padStart(2, '0') + 'E' + String(e).padStart(2, '0');
    png('still-s' + si + '-' + se + '-' + e, 320, 180, si + se + e);
    const file = e === 1 && se === 1 ? 'series/u/p/11.webm' : 'series/u/p/12.webm';
    m3u += '#EXTINF:-1 tvg-logo="' + H + '/r6art/still-s' + si + '-' + se + '-' + e + '.png" group-title="Series",' + s[0] + ' ' + n + '\n' + H + '/' + file + '?r6s=' + si + n + '\n';
  }
});
fs.writeFileSync(path.join(fx, 'r6.m3u'), m3u);
if (!fs.existsSync(path.join(fx, 'r6-guide.xml'))) fs.writeFileSync(path.join(fx, 'r6-guide.xml'), '');
console.log('r6 fixtures in ' + fx + ': ' + fs.readdirSync(art).length + ' images');
