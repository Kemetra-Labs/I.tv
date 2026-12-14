// Synthetic, credential-free test data. Usage: node test/fixtures/generate.js <count> <outdir>
// Writes playlist.m3u (live + movies + series episodes in Xtream-style paths) and guide.xml.
var fs = require('fs'), path = require('path');

function pad(n) { return (n < 10 ? '0' : '') + n; }
function stamp(ms) { var d = new Date(ms); return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + '00 +0000'; }

function generate(count, opts) {
  opts = opts || {};
  var host = opts.host || 'https://media.invalid';
  var liveN = Math.round(count * 0.3), movieN = Math.round(count * 0.4), epN = count - liveN - movieN;
  var liveGroups = ['News', 'Sports | AR', 'أطفال', 'Music', 'Documentary', 'General', 'أخبار', 'Movies 24/7'];
  var movieGroups = ['Action', 'Drama', 'Comedy', 'أفلام عربية', 'Kids Movies', 'Documentaries'];
  var lines = ['#EXTM3U url-tvg="' + (opts.epg || '') + '"'];
  for (var i = 1; i <= liveN; i++) {
    var g = liveGroups[i % liveGroups.length];
    var name = (i % 5 === 0 ? 'قناة ' : 'Channel ') + i;
    lines.push('#EXTINF:-1 tvg-id="ch' + i + '" tvg-chno="' + i + '"' + (i % 7 === 0 ? ' catchup="default" catchup-days="3"' : '') + ' tvg-logo="" group-title="' + g + '",' + name);
    lines.push(host + '/live/test/test/' + i + '.ts');
  }
  for (var m = 1; m <= movieN; m++) {
    lines.push('#EXTINF:-1 group-title="' + movieGroups[m % movieGroups.length] + '",' + (m % 4 === 0 ? 'فيلم ' : 'Movie ') + m + ' (' + (1990 + m % 35) + ')');
    lines.push(host + '/movie/test/test/' + m + '.mp4');
  }
  var perSeries = 20, e = 0;
  for (var s = 1; e < epN; s++) {
    for (var k = 0; k < perSeries && e < epN; k++, e++) {
      var season = 1 + Math.floor(k / 10), ep = 1 + (k % 10);
      lines.push('#EXTINF:-1 group-title="' + (s % 3 ? 'Series' : 'مسلسلات') + '",Show ' + s + ' S' + pad(season) + 'E' + pad(ep));
      lines.push(host + '/series/test/test/' + (s * 1000 + k) + '.mp4');
    }
  }
  var now = Date.now(), slot = 30 * 60000, base = Math.floor(now / slot) * slot - 4 * slot;
  var xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<tv>'];
  var epgChannels = Math.min(liveN, opts.epgChannels || 300);
  for (var c = 1; c <= epgChannels; c++) xml.push('<channel id="ch' + c + '"><display-name>Channel ' + c + '</display-name></channel>');
  for (c = 1; c <= epgChannels; c++) {
    for (var p = 0; p < 24; p++) {
      var st = base + p * slot * (1 + (c + p) % 2);
      xml.push('<programme start="' + stamp(st) + '" stop="' + stamp(st + slot * (1 + (c + p) % 2)) + '" channel="ch' + c + '"><title>' +
        (p % 3 ? 'Programme ' + p : 'نشرة الأخبار ' + p) + '</title><desc>Synthetic description &amp; details for slot ' + p + '.</desc></programme>');
    }
  }
  xml.push('</tv>');
  return { m3u: lines.join('\n'), xml: xml.join('\n') };
}

// Output goes to a folder inside the temp dir or the current folder, nowhere else.
function outputDir(arg) {
  var os = require('os'), dir = path.resolve(arg || '.');
  var ok = [os.tmpdir(), process.cwd()].map(function (p) { return path.resolve(p); }).some(function (p) { return dir === p || dir.indexOf(p + path.sep) === 0; });
  if (!ok) throw new Error('output folder must be under ' + os.tmpdir() + ' or the current folder');
  return dir;
}

if (require.main === module) {
  var n = Number.parseInt(process.argv[2] || '1000', 10), out = outputDir(process.argv[3]);
  var g = generate(n, { epg: 'guide.xml' });
  fs.writeFileSync(path.join(out, 'playlist.m3u'), g.m3u);
  fs.writeFileSync(path.join(out, 'guide.xml'), g.xml);
  console.log('wrote', n, 'entries to', out);
}
module.exports = generate;
