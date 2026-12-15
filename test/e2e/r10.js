// Round 10 checks in desktop Chromium: transfer codes. Profile A creates a code (Settings > Personal data >
// Create transfer code: choices with counts, history off by default, numbered groups, download as a file),
// profile B rejects a bad code and a mistyped one, then enters the real code (typed on the keyboard),
// sees the preview with counts, merges it (union, collection merged by name, channel number clash kept,
// settings untouched unless ticked) and a second import of the same code (pasted) adds nothing; profile A
// is unchanged. A Kids profile needs the PIN and keeps only Kids titles.
// Not TV evidence: desktop Chromium with the desktop key map; on a TV the code is typed on the on-screen keyboard.
// Usage: cp test/e2e/r9.m3u <fixtures>/; node test/e2e/serve.js <fixtures> &; SHOTS=/tmp/shots node test/e2e/r10.js [en|ar]
const { chromium } = require('playwright');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape' };
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const shots = process.env.SHOTS || require('os').tmpdir();
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = [], r = {}, fail = [];
  p.on('pageerror', e => errors.push(e.message));
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(110); } };
  const ev = (f, a) => p.evaluate(f, a);
  const check = (name, ok) => { r[name] = !!ok; if (!ok) fail.push(name); };
  const END = lang === 'ar' ? 'LEFT' : 'RIGHT';
  const until = async (f, a, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(f, a)) return true; await p.waitForTimeout(150); } return false; };
  const t = (k, v) => ev(a => ITV.i18n.t(a[0], a[1]), [k, v]);
  const top = () => ev(() => ITV.app.top().name);
  const modalTitle = () => ev(() => { const e = document.querySelector('.modal .modal-title'); return e ? e.textContent : null; });
  const modalText = () => ev(() => { const e = document.querySelector('.modal .modal-text'); return e ? e.textContent : ''; });
  const menuItems = () => ev(() => Array.prototype.map.call(document.querySelectorAll('.modal .mitem'), x => ({ label: x.querySelector('.mitem-label').textContent, on: !!x.querySelector('.mitem-check') })));
  const menuFocus = () => ev(() => { const e = document.querySelector('.modal .vrow.focused .mitem-label'); return e ? e.textContent : null; });
  // Moves the open menu's focus to the item with this label and presses OK.
  const pick = async (label) => {
    for (let i = 0; i < 14 && (await menuFocus()) !== label; i++) await press('DOWN');
    const ok = (await menuFocus()) === label;
    await press('OK'); await p.waitForTimeout(200);
    return ok;
  };
  const idOf = (title) => ev(tt => { const m = ITV.app.catalog.items.filter(x => x.title === tt)[0]; return m ? m.id : null; }, title);
  // Settings > Personal data (section 6), then the row with this label.
  const settingsRow = async (label) => {
    await ev(() => ITV.app.go('settings')); await p.waitForTimeout(300);
    if (await ev(() => !!document.querySelector('.pin-box'))) return 'pin';
    for (let n = 0; n < 12; n++) {
      const cur = await ev(() => { const e = document.querySelector('.scr-settings .set-sections .vrow.focused'); return e ? +e.getAttribute('data-i') : -1; });
      if (cur === 6) break;
      await press(cur > 6 ? 'UP' : 'DOWN');
    }
    await press(END); await p.waitForTimeout(150);
    const row = () => ev(() => { const e = document.querySelector('.scr-settings .set-rows .vrow.focused .set-label'); return e ? e.textContent : null; });
    for (let n = 0; n < 12 && (await row()) !== label; n++) await press('DOWN');
    return (await row()) === label;
  };
  const clickDone = async () => {
    const done = await t('common.done');
    await ev(d => { const k = Array.prototype.filter.call(document.querySelectorAll('.prompt-kb .kb-key'), x => x.textContent === d)[0]; k.click(); }, done);
    await p.waitForTimeout(400);
  };
  const openEnter = async () => {
    const lbl = await t('set.xferIn');
    const ok = await settingsRow(lbl);
    if (ok === 'pin') return 'pin';
    await press('OK'); await p.waitForTimeout(200);
    return ok && await ev(() => !!document.querySelector('.prompt-code .prompt-field'));
  };
  const switchTo = async (id) => {
    await ev(i => { ITV.app.lib.flush(); ITV.app.store.set('profileId', i); sessionStorage.setItem('itv.picked', '1'); }, id);
    await p.reload();
    return until(i => ITV.app && ITV.app.profile && ITV.app.profile.id === i && ITV.app.catalog.count('movie') >= 7, id, 15000);
  };

  await p.goto('http://localhost:8099/');
  await ev(l => {
    localStorage.clear();
    localStorage.setItem('itv.sources', JSON.stringify([{ id: 's10', type: 'm3u', name: 'R10', url: 'http://localhost:8099/fx/r9.m3u' }]));
    localStorage.setItem('itv.profiles', JSON.stringify([{ id: 'default', name: 'Anna', kids: false }, { id: 'b', name: 'Ben', kids: false }, { id: 'k', name: 'Kid', kids: true }]));
    ['default', 'b', 'k'].forEach(p => localStorage.setItem('itv.p.' + p + '.prefs', JSON.stringify({ lang: l, preview: false, tipsSeen: true, autoNext: false })));
    localStorage.setItem('itv.profileId', '"default"');
    sessionStorage.setItem('itv.picked', '1');
  }, lang);
  await p.reload();
  check('loaded', await until(() => ITV.app && ITV.app.catalog.count('movie') >= 7 && ITV.app.profile.id === 'default', null, 15000));

  /* 1. Profile A: personal data. */
  const ids = {};
  for (const tt of ['News One', 'Sport Two', 'Kids Toon', 'Heat (1995)', 'Collateral (2004)', 'Ronin (1998)', 'Thief (1981)', 'Casablanca (1942)', 'Cartoon Fun (2001)']) ids[tt] = await idOf(tt);
  r.ids = Object.keys(ids).filter(k => !ids[k]);
  check('idsFound', !r.ids.length);
  await ev(ids => {
    const a = ITV.app, L = a.lib;
    [ids['News One'], ids['Heat (1995)'], ids['Kids Toon'], ids['Cartoon Fun (2001)']].forEach(id => L.toggleFavorite(id));
    L.toggleWatchlist(ids['Collateral (2004)']);
    const c = L.createCollection('Weekend'); L.toggleInCollection(c.id, ids['Heat (1995)']); L.toggleInCollection(c.id, ids['Ronin (1998)']);
    const g = L.createChGroup('Morning'); L.toggleInChGroup(g.id, ids['News One']);
    L.saveProgress(a.catalog.get(ids['Ronin (1998)']), 600, 6000, true);
    L.markWatched(ids['Thief (1981)'], true);
    a.setChannelNumber(a.catalog.get(ids['Sport Two']), 42);
    L.addHistory(a.catalog.get(ids['Casablanca (1942)']));
    L.setPref('theme', 'midnight');
    L.flush();
  }, ids);
  const aBefore = await ev(() => JSON.stringify(ITV.library.PROFILE_KEYS.map(k => localStorage.getItem('itv.p.default.' + k))));

  /* 2. Create the code. */
  check('createRow', await settingsRow(await t('set.xferOut')));
  await press('OK'); await p.waitForTimeout(250);
  check('exportMenu', (await modalTitle()) === await t('xfer.exportTitle'));
  const items = await menuItems();
  r.exportItems = items.map(x => x.label + (x.on ? ' ✓' : ''));
  const lbl = async (part) => await t('xfer.part.' + part);
  const itemFor = async (part) => { const L0 = await lbl(part); return items.filter(x => x.label.indexOf(L0) === 0)[0]; };
  check('exportCounts', (await itemFor('fav')).label.indexOf('(4)') > 0 && (await itemFor('coll')).label.indexOf('(1)') > 0 && (await itemFor('chnum')).label.indexOf('(1)') > 0);
  check('historyOffByDefault', !(await itemFor('hist')).on && (await itemFor('fav')).on && (await itemFor('prefs')).on);
  await p.screenshot({ path: shots + '/r10-' + lang + '-export-menu.png' });
  check('pickCreate', await pick(await t('xfer.create')));
  check('transferScreen', await until(() => ITV.app.top().name === 'transfer'));
  await p.waitForTimeout(300);
  const visibleLines = () => ev(() => Array.prototype.map.call(document.querySelectorAll('.xfer-line'), l => ({ n: l.querySelector('.xfer-ln').textContent, code: l.querySelector('.xfer-text').textContent })));
  const shown = await ev(() => ({
    sum: document.querySelector('.xfer-sum').textContent, info: document.querySelector('.xfer-info').textContent,
    buttons: Array.prototype.map.call(document.querySelectorAll('.xfer-actions .btn'), x => x.textContent),
    pos: document.querySelector('.xfer-pos').textContent, more: document.querySelector('.xfer-pos').className.indexOf('more') >= 0
  }));
  // Review R10-3 / dom-cost: only the visible lines are in the page; the position line says how many there are
  // and how to see the rest. UP / DOWN move through the code; every line is reached.
  const byN = {};
  let first = await visibleLines(), domMax = first.length;
  first.forEach(l => { byN[l.n] = l.code; });
  for (let i = 0; i < 20; i++) { await press('DOWN'); const v = await visibleLines(); domMax = Math.max(domMax, v.length); v.forEach(l => { byN[l.n] = l.code; }); }
  shown.lines = Object.keys(byN).sort((x, y) => +x - +y).map(n => ({ n, code: byN[n] }));
  r.codeLines = shown.lines.length; r.domLines = domMax; r.pos = shown.pos;
  check('codeWindowed', domMax <= 11 && first.length === Math.min(11, shown.lines.length));
  check('linePosition', shown.lines.length > 11 ? shown.pos === (await t('xfer.lines', { a: 1, b: 11, n: shown.lines.length })) + '  ' + (await t('xfer.scrollHint')) && shown.more
    : shown.pos === await t('xfer.linesAll', { n: shown.lines.length }));
  r.posEnd = await ev(() => document.querySelector('.xfer-pos').textContent);
  check('linePositionEnd', shown.lines.length <= 11 || r.posEnd === (await t('xfer.lines', { a: shown.lines.length - 10, b: shown.lines.length, n: shown.lines.length })) + '  ' + (await t('xfer.scrollHint')));
  check('allLinesNumbered', shown.lines.every((l, i) => +l.n === i + 1));
  for (let i = 0; i < 20; i++) await press('UP');
  const code = shown.lines.map(l => l.code.replace(/ /g, '')).join('');
  r.codeLength = code.length; r.lines = shown.lines.length; r.summary = shown.sum;
  check('codeShape', /^ITV1P[0-9A-F]{8}[0-9A-HJKMNP-TV-Z]+$/.test(code) && shown.lines[0].n === '01' && shown.lines[0].code.split(' ').every(g => g.length === 4));
  check('summaryCounts', shown.sum.indexOf(await ev(() => ITV.i18n.plural('xfer.n.fav', 4))) >= 0 && shown.sum.indexOf(await ev(() => ITV.i18n.plural('xfer.n.coll', 1))) >= 0 &&
    shown.sum.indexOf(await ev(() => ITV.i18n.plural('xfer.n.hist', 1))) < 0);
  check('infoLength', shown.info.indexOf(String(code.length)) >= 0);
  // Nothing secret or provider-specific inside: decode the plain JSON.
  const json = await ev(c => ITV.transfer.fromUtf8(ITV.transfer.unb32(c.slice(13))), code);
  r.jsonBytes = json.length;
  check('noSecrets', json.indexOf('http') < 0 && json.indexOf('localhost') < 0 && json.indexOf('pinHash') < 0 && json.indexOf('R10') < 0 && /"v":1/.test(json));
  check('downloadButton', shown.buttons.indexOf(await t('xfer.download')) >= 0);
  await p.screenshot({ path: shots + '/r10-' + lang + '-code.png' });
  await press(END); // Download
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), press('OK')]);
  const fs = require('fs'), file = await dl.path();
  check('downloadedCode', dl.suggestedFilename() === 'itv-transfer-code.txt' && fs.readFileSync(file, 'utf8').trim() === code);
  await press('BACK');
  check('backToSettings', (await top()) === 'settings');

  /* 3. Profile B: existing data, then bad codes. */
  check('inB', await switchTo('b'));
  await ev(ids => {
    const L = ITV.app.lib;
    L.toggleFavorite(ids['Casablanca (1942)']);
    const c = L.createCollection('weekend'); L.toggleInCollection(c.id, ids['Ronin (1998)']);
    L.data.chnum[ids['Kids Toon']] = 42; L.touch('chnum', true); ITV.app.catalog.renumber(L.data.chnum);
    L.flush();
  }, ids);
  check('enterPrompt', await openEnter());
  await p.screenshot({ path: shots + '/r10-' + lang + '-enter.png' });
  // The remote types on the on-screen keyboard (OK on its first key, '0'); a USB keyboard types directly.
  await press('OK');
  // Review R10-1 / R10-6: the layout has the i of 'ITV1', and runs left to right in Arabic too.
  check('remoteTypes', (await ev(() => document.querySelector('.prompt-field').textContent.replace(/^01\s+/, ''))) === '0' &&
    (await ev(() => Array.prototype.map.call(document.querySelectorAll('.prompt-kb .kb-row'), r => r.textContent).slice(0, 4).join('|'))) === '0123456789|abcdefghij|kmnpqrstvw|xyz');
  r.kbLayout = await ev(() => { const k = document.querySelectorAll('.prompt-kb .kb-row')[0].querySelectorAll('.kb-key'); return { dir: document.querySelector('.prompt-kb').getAttribute('dir'), x0: k[0].getBoundingClientRect().left, x9: k[9].getBoundingClientRect().left, fieldDir: document.querySelector('.prompt-field').getAttribute('dir') }; });
  check('codeKeyboardLtr', r.kbLayout.dir === 'ltr' && r.kbLayout.x0 < r.kbLayout.x9 && r.kbLayout.fieldDir === 'ltr');
  await p.keyboard.type('hello');
  await clickDone();
  check('rejectNotACode', (await modalTitle()) === await t('xfer.bad') && (await modalText()) === await t('xfer.err.format'));
  // Review R10-2: the error goes back to the typed code ('Correct the code' is focused), not to an empty field.
  check('errorOffersEdit', (await menuFocus()) === await t('xfer.editCode'));
  await press('OK'); await p.waitForTimeout(200);
  const fieldText = () => ev(() => { const f = document.querySelector('.prompt-code .prompt-field'); return f ? f.textContent : null; });
  r.afterError = await fieldText();
  check('errorKeepsText', /^01\s+0HEL\s+LO$/.test(r.afterError || ''));
  // Back on a typed code asks first; Back again (or Keep typing) returns to it.
  await press('BACK');
  check('backAsks', (await modalTitle()) === await t('xfer.discard') && (await menuFocus()) === await t('xfer.keepTyping'));
  await press('BACK'); await p.waitForTimeout(200);
  check('backKeepsText', (await fieldText()) === r.afterError);
  // Clear needs a second press.
  const clickKey = (label) => ev(d => { const k = Array.prototype.filter.call(document.querySelectorAll('.prompt-kb .kb-key'), x => x.textContent === d)[0]; if (k) k.click(); return !!k; }, label);
  await clickKey(await t('search.clear')); await p.waitForTimeout(100);
  check('clearArms', (await fieldText()) === r.afterError && await ev(l => Array.prototype.some.call(document.querySelectorAll('.prompt-kb .kb-key'), x => x.textContent === l), await t('kb.clearAgain')));
  await clickKey(await t('kb.clearAgain')); await p.waitForTimeout(100);
  check('clearSecondPress', (await fieldText()).trim() === '');
  // An empty field closes on Back with no question.
  await press('BACK'); await p.waitForTimeout(200);
  check('emptyBackCloses', !(await ev(() => !!document.querySelector('.modal'))));
  // One character changed (typing mistake): refused by the checksum.
  const i0 = 13 + Math.floor((code.length - 13) / 2), wrong = code.slice(0, i0) + (code.charAt(i0) === 'Q' ? 'R' : 'Q') + code.slice(i0 + 1);
  check('enterPrompt2', await openEnter());
  await p.keyboard.type(wrong);
  await clickDone();
  r.badText = await modalText();
  check('rejectTypo', [await t('xfer.err.checksum'), await t('xfer.err.corrupt')].indexOf(r.badText) >= 0);
  await p.screenshot({ path: shots + '/r10-' + lang + '-rejected.png' });
  await press('OK'); await p.waitForTimeout(200);
  // The mistyped code comes back in numbered lines of groups, to compare with the other screen line by line.
  r.typoBack = await fieldText();
  check('typoKeptInLines', (r.typoBack || '').split('\n').map(l => l.replace(/^\d+\s+/, '').replace(/ /g, '')).join('') === wrong.toUpperCase() && /^01 /.test(r.typoBack));
  await p.screenshot({ path: shots + '/r10-' + lang + '-correct.png' });
  await press('BACK');
  await press('UP'); // the question opens on 'Keep typing'
  check('pickDiscard', await pick(await t('xfer.discardYes')));
  check('discarded', !(await ev(() => !!document.querySelector('.modal'))));
  check('nothingChangedByBadCodes', await ev(() => Object.keys(ITV.app.lib.data.favorites).length === 1));

  /* 4. The real code, typed in groups (spaces are ignored): preview, then merge. */
  check('enterPrompt3', await openEnter());
  const t0 = Date.now();
  await p.keyboard.type(shown.lines.map(l => l.code).join(' ').toLowerCase());
  r.typeMs = Date.now() - t0;
  await clickDone();
  check('previewShown', (await modalTitle()) === await t('xfer.previewTitle'));
  const pv = await menuItems();
  r.preview = pv.map(x => x.label + (x.on ? ' ✓' : ''));
  const pl = (k, n) => ev(a => ITV.i18n.plural(a[0], a[1]), [k, n]);
  check('previewFavCount', r.preview.indexOf((await pl('xfer.n.fav', 4)) + ' ✓') >= 0 && r.preview.indexOf((await pl('xfer.n.coll', 1)) + ' ✓') >= 0 &&
    r.preview.indexOf((await pl('xfer.n.groups', 1)) + ' ✓') >= 0 && r.preview.indexOf((await pl('xfer.n.chnum', 1)) + ' ✓') >= 0);
  const imp = await t('xfer.import'), cancel = await t('common.cancel');
  const unticked = pv.filter(x => !x.on).map(x => x.label);
  check('previewSettingsOff', unticked.indexOf(imp) >= 0 && unticked.filter(x => x !== imp && x !== cancel).length === 1 && /\d/.test(unticked[0]));
  check('previewNoHistory', r.preview.join('|').indexOf(await pl('xfer.n.hist', 1)) < 0);
  check('previewProfile', (await modalText()).indexOf('Ben') >= 0);
  await p.screenshot({ path: shots + '/r10-' + lang + '-preview.png' });
  check('pickImport', await pick(await t('xfer.import')));
  r.result = await modalText();
  check('resultShown', (await modalTitle()) === await t('xfer.doneTitle') && r.result.indexOf(await pl('xfer.n.fav', 4)) >= 0);
  check('resultKept', r.result.indexOf(await t('xfer.kept', { n: 1 })) >= 0); // channel number 42 is taken here
  await p.screenshot({ path: shots + '/r10-' + lang + '-result.png' });
  await press('OK');
  r.b = await ev(ids => {
    const L = ITV.app.lib, c = L.collections();
    return { fav: Object.keys(L.data.favorites).length, list: L.inWatchlist(ids['Collateral (2004)']), colls: c.map(x => x.name + ':' + x.ids.length),
      groups: L.chGroups().map(x => x.name + ':' + x.ids.length), prog: (L.progressOf(ids['Ronin (1998)']) || {}).pos, watched: L.isWatched(ids['Thief (1981)']),
      chnumSport: L.data.chnum[ids['Sport Two']], chnumKids: L.data.chnum[ids['Kids Toon']], theme: L.theme(), hist: L.history().length,
      stored: (JSON.parse(localStorage.getItem('itv.p.b.favorites')) || {})[ids['Heat (1995)']] > 0, cw: L.continueWatching().length };
  }, ids);
  check('mergedFavorites', r.b.fav === 5 && r.b.stored);
  check('mergedList', r.b.list);
  check('collectionMergedByName', r.b.colls.length === 1 && r.b.colls[0] === 'weekend:2');
  check('groupAdded', r.b.groups.length === 1 && r.b.groups[0] === 'Morning:1');
  check('progressAndWatched', r.b.prog === 600 && r.b.watched && r.b.cw === 1);
  check('channelNumberClashKept', r.b.chnumSport === undefined && r.b.chnumKids === 42);
  check('settingsNotTicked', r.b.theme === 'oled' && r.b.hist === 0);
  // Home shows the merged favorites (screens refreshed).
  await ev(() => ITV.app.go('mylist')); await p.waitForTimeout(400);
  check('myListShowsMerged', await ev(id => !!ITV.app.lib.isFavorite(id), ids['Heat (1995)']));

  /* 5. The same code again, pasted (desktop): nothing new. */
  check('enterPrompt4', await openEnter());
  await ev(c => { const dt = new DataTransfer(); dt.setData('text', c); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, shown.lines.map(l => l.code).join('\n'));
  // The field shows the code in numbered lines (as on the code screen): without the numbers it is the code.
  check('pasted', (await ev(() => document.querySelector('.prompt-field').textContent.split('\n').map(l => l.replace(/^\d+\s+/, '')).join('').replace(/\s/g, ''))) === code);
  await clickDone();
  check('preview2', (await modalTitle()) === await t('xfer.previewTitle'));
  await pick(await t('xfer.import'));
  r.result2 = await modalText();
  check('secondImportNothingNew', r.result2.indexOf(await t('xfer.addedNone')) === 0);
  await press('OK');
  check('stillOneCollection', await ev(() => ITV.app.lib.collections().length === 1 && Object.keys(ITV.app.lib.data.favorites).length === 5));

  /* 6. Profile A unchanged. */
  check('aUnchanged', await ev(b => JSON.stringify(ITV.library.PROFILE_KEYS.map(k => localStorage.getItem('itv.p.default.' + k))) === b, aBefore));

  /* 7. Kids profile: PIN, then only Kids titles. */
  await ev(() => ITV.app.lib.setPin('1234'));
  check('inKids', await switchTo('k'));
  check('kidsNeedPin', (await openEnter()) === 'pin');
  await press('1'); await press('2'); await press('3'); await press('4'); await p.waitForTimeout(500);
  // Review R10-5: every ticked part empty (a new Kids profile, settings unticked): no code, a clear message.
  check('kidsCreateRow', await settingsRow(await t('set.xferOut')));
  await press('OK'); await p.waitForTimeout(250);
  check('untickSettings', await pick(await t('xfer.part.prefs')));
  check('pickCreateEmpty', await pick(await t('xfer.create')));
  r.emptyToast = await ev(() => document.getElementById('toast').textContent);
  check('emptyExportRefused', r.emptyToast === await t('xfer.emptyParts') && (await top()) !== 'transfer' && (await modalTitle()) === await t('xfer.exportTitle'));
  await press('BACK'); await p.waitForTimeout(150);
  check('kidsEnter', await openEnter());
  // Typed as on the remote's code keyboard: a 1 for the I of the header is read the same.
  await p.keyboard.type('1' + code.slice(1));
  await clickDone();
  check('kidsPreview', (await modalTitle()) === await t('xfer.previewTitle') && (await modalText()).indexOf(await t('xfer.kidsNote')) >= 0);
  await pick(await t('xfer.import'));
  r.kidsResult = await modalText();
  await press('OK');
  r.k = await ev(() => {
    const a = ITV.app, L = a.lib;
    return { fav: Object.keys(L.data.favorites).map(id => a.catalog.get(id).title).sort(), blocked: Object.keys(L.data.favorites).filter(id => a.isBlocked(a.catalog.get(id))).length,
      list: Object.keys(L.data.watchlist).length, colls: L.collections().map(c => c.name + ':' + c.ids.length), groups: L.chGroups().length, prog: Object.keys(L.data.progress).length };
  });
  check('kidsOnlyKidsTitles', r.k.fav.join('|') === 'Cartoon Fun (2001)|Kids Toon' && r.k.blocked === 0 && r.k.list === 0 && r.k.prog === 0 &&
    !r.k.colls.length && r.k.groups === 0); // Weekend and Morning hold only grown-up titles: no empty copies
  check('kidsSkippedReported', /\d/.test(r.kidsResult) && r.kidsResult.indexOf((await t('xfer.skipBlocked', { n: 0 })).replace('0', '')) >= 0);

  // Shorter (gzip) codes in this engine (CompressionStream exists in desktop Chromium; not on Chromium 38/47 TVs).
  r.gzip = await ev(() => new Promise(res => {
    const T = ITV.transfer, payload = T.build(ITV.app.lib, T.DEFAULT_PARTS);
    T.encode(payload, { gzip: false }, (e1, plain) => T.encode(payload, { gzip: true }, (e2, z) => T.decode(z, (e3, x) => res({ can: T.canGzip(), plain: plain.length, z: z.length, mode: z.charAt(4), ok: !e3 && !!x }))));
  }));
  check('gzipRoundTrip', r.gzip.can && r.gzip.mode === 'Z' && r.gzip.ok);
  r.errors = errors;
  check('noPageErrors', !errors.length);
  console.log(JSON.stringify(r, null, 1));
  console.log(fail.length ? 'FAIL: ' + fail.join(', ') : 'r10 ' + lang + ': all checks passed');
  await b.close();
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
