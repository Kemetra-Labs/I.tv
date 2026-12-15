// Shared set-up for the round 6 browser checks (r6.js) and screenshots (r6-shots.js): writes a guide timed
// around now, loads the r6 playlist, and gives a few titles metadata M3U cannot carry (backdrop, plot,
// rating, genre) plus some watch history, all inside the page. Synthetic data; not TV evidence.
const fs = require('fs'), path = require('path'), os = require('os');
const fx = process.env.FX || path.join(os.tmpdir(), 'fx');
const BASE = 'http://localhost:8099';

function writeGuide() {
  const now = Date.now(), H = 3600000, M = 60000;
  const ts = (ms) => { const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) + p(d.getUTCHours()) + p(d.getUTCMinutes()) + '00 +0000'; };
  const slot = (from) => Math.floor(from / (30 * M)) * 30 * M;
  const base = slot(now);
  const P = [];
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
  ['r6news', 'r6sport', 'r6sport2', 'r6doc', 'r6kids', 'r6ar'].forEach(id => { xml += '<channel id="' + id + '"><display-name>' + id + '</display-name></channel>\n'; });
  P.forEach(p => { xml += '<programme channel="' + p.ch + '" start="' + ts(p.start) + '" stop="' + ts(p.stop) + '"><title>' + p.title + '</title>' + (p.desc ? '<desc>' + p.desc + '</desc>' : '') + (p.cat ? '<category>' + p.cat + '</category>' : '') + '</programme>\n'; });
  fs.writeFileSync(path.join(fx, 'r6-guide.xml'), xml + '</tv>\n');
}

async function open(p, lang, prefs) {
  writeGuide();
  await p.goto(BASE + '/');
  await p.evaluate(([base, lang, prefs]) => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 'r6', type: 'm3u', name: 'R6', url: base + '/fx/r6.m3u', epgUrl: base + '/fx/r6-guide.xml' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify(Object.assign({ lang: lang, preview: false, tipsSeen: true }, prefs || {})));
  }, [BASE, lang, prefs || {}]);
  await p.reload();
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    if (await p.evaluate(() => ITV.app && ITV.app.catalog.count() > 0 && !ITV.app.loading && ITV.app.guide && !ITV.app.guide.isEmpty())) break;
    await p.waitForTimeout(200);
  }
  // Metadata M3U does not carry, and some history: a film half watched, one episode of a series finished.
  await p.evaluate((base) => {
    const a = ITV.app, C = a.catalog;
    const plots = ['A harbor pilot finds a ship that should not exist, and a crew that remembers her.',
      'Two brothers drive across a continent to return a borrowed piano, and everything else they owe.',
      'In a town of paper makers, a festival of light hides an old promise.'];
    C.kinds.movie.forEach((m, i) => {
      const n = +(/r6m=(\d+)/.exec(m.url) || [0, i])[1];
      m.backdrop = base + '/fx/r6art/backdrop-m' + n + '.png';
      m.plot = plots[n % plots.length];
      m.rating = [7.8, 6.9, 8.1, 7.2, 6.4, 7.5, 8.4, 7.0, 6.8, 7.7][n % 10];
      if (!m.genre) m.genre = m.group;
    });
    C.kinds.series.forEach((s, i) => { s.logo = base + '/fx/r6art/poster-s' + i + '.png'; s.plot = 'Lighthouse keepers, old letters and the families they bind together.'; s.genre = 'Drama'; s.rating = 8.2; s.backdrop = base + '/fx/r6art/backdrop-m' + (i + 3) + '.png'; });
    const film = C.kinds.movie[0];
    a.lib.saveProgress(film, 1834, 5400, true);
    const show = C.kinds.series[0], eps = C.episodesOf(show);
    if (eps[0]) a.lib.markWatched(eps[0], true);
    a.lib.flush();
    a.refreshScreens();
  }, BASE);
  await p.waitForTimeout(600);
}
module.exports = { open, writeGuide, BASE };
