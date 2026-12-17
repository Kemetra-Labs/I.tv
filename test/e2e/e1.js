// Lane E1 check in desktop Chromium (not TV evidence): a film page offers Cast & crew from the provider's own
// cast text, the menu opens a person page that lists only catalog titles, and Back returns to the film.
// Usage: cp test/e2e/r9.m3u <fixtures>/; node test/e2e/serve.js <fixtures> &; node test/e2e/e1.js [en|ar]
const { chromium } = require('playwright');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape' };
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  const errors = [], r = {}, fail = [];
  p.on('pageerror', e => errors.push(e.message));
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(150); } };
  const ev = (f, a) => p.evaluate(f, a);
  const check = (name, ok) => { r[name] = !!ok; if (!ok) fail.push(name); };
  await p.goto('http://localhost:8099/');
  await ev(l => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 's9', type: 'm3u', name: 'R9', url: 'http://localhost:8099/fx/r9.m3u' }]));
    localStorage.setItem('itv.p.default.prefs', JSON.stringify({ lang: l, preview: false, tipsSeen: true, autoNext: false }));
  }, lang);
  await p.reload();
  await p.waitForFunction(() => window.ITV && ITV.app && ITV.app.catalog && ITV.app.catalog.kinds.movie.length > 2, null, { timeout: 20000 });
  await p.waitForTimeout(800);
  // The provider's own text (as an Xtream detail answer would give it).
  await ev(() => {
    const m = ITV.app.catalog.kinds.movie, by = t => m.filter(x => x.title === t)[0];
    by('Heat (1995)').cast = 'Al Pacino, Robert De Niro'; by('Heat (1995)').director = 'Michael Mann';
    by('Collateral (2004)').director = 'Michael Mann'; by('Ronin (1998)').cast = 'Robert De Niro';
    by('Hidden Heist (1996)').cast = 'Robert De Niro';
  });
  const heat = await ev(() => ITV.app.catalog.kinds.movie.filter(x => x.title === 'Heat (1995)')[0].id);
  await ev(id => ITV.app.go('detail', { item: ITV.app.catalog.get(id) }), heat);
  await p.waitForTimeout(500);
  const btns = () => ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-detail .detail-buttons .btn'), x => x.textContent));
  const label = await ev(() => ITV.i18n.t('detail.people'));
  const list = await btns();
  check('button present', list.indexOf(label) >= 0);
  for (let i = 0; i < 12 && !(await ev(l => { const e = document.querySelector('.scr-detail .detail-buttons .btn.focused'); return e && e.textContent === l; }, label)); i++) await press(lang === 'ar' ? 'LEFT' : 'RIGHT');
  await press('OK');
  const menu = await ev(() => Array.prototype.map.call(document.querySelectorAll('.modal .mitem-label'), x => x.textContent));
  check('menu lists directors first', menu[0].indexOf('Michael Mann') === 0 && menu.length === 3);
  await press('OK'); await p.waitForTimeout(600);
  check('person screen', (await ev(() => ITV.app.top().name)) === 'person');
  const rows = await ev(() => ITV.app.screens.person.rowIds());
  check('movie row only', rows.length >= 1 && rows[0] === 'pMovies');
  const titles = await ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-person .row')[0] ? document.querySelectorAll('.scr-person .row')[0].querySelectorAll('.card') : [], x => x.textContent));
  check('both Michael Mann films, no other', titles.length === 2 && titles.join('|').indexOf('Heat') >= 0 && titles.join('|').indexOf('Collateral') >= 0);
  await press('BACK'); await p.waitForTimeout(300);
  check('back to the film', (await ev(() => ITV.app.top().name)) === 'detail');
  // A name that is in the provider text of several films (no TMDB id).
  await ev(id => ITV.app.go('person', { name: 'Robert De Niro', id: 0 }), heat);
  await p.waitForTimeout(500);
  const ids = await ev(() => Array.prototype.map.call(document.querySelectorAll('.scr-person .card'), x => x.textContent));
  check('De Niro found', ids.length >= 2);
  console.log(JSON.stringify({ lang, r, errors, ids }, null, 1));
  await b.close();
  process.exit(fail.length || errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
