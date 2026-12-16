// Phone companion, TV side, in desktop Chromium against the part-1 JVM test bridge (companion-android/bridge-cli,
// the same Kotlin protocol code as the Android app) and a raw scripted phone written here with Node's own crypto
// (an independent implementation of the phone half, used for the messages a real phone never sends).
// Checks: Settings > Phone companion (off by default, address validation, code shown with a countdown, LTR in
// Arabic), pairing with the code read from the TV screen, remote keys move focus, text into the search field,
// play by catalog id starts the right fixture clip, favorites / My List add and remove show in the library,
// a disallowed op and a disallowed key are refused, a replayed counter (4002) and a forged MAC (4001) close the
// connection, the TV reconnects with backoff, the Kids profile refuses a hidden title and its search leaves it
// out, a hidden page (suspend) closes the connection and showing it again reconnects, revoking the phone drops
// the connection (4003) and the phone cannot resume. No page errors.
// Not TV evidence: desktop Chromium, loopback network, desktop key map.
// Usage (fixtures as in test/e2e/README.md; uses r9.m3u): SHOTS=/tmp/shots node test/e2e/companion.js [en|ar]
// Needs Java and Gradle (the bridge is rebuilt incrementally on every run). Without Java or Gradle this test FAILS.
const { chromium } = require('playwright');
const cp = require('child_process'), fs = require('fs'), path = require('path'), os = require('os'), net = require('net'), http = require('http'), crypto = require('crypto');
const KEYS = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', UP: 'ArrowUp', DOWN: 'ArrowDown', OK: 'Enter', BACK: 'Escape' };
const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
const shots = process.env.SHOTS || os.tmpdir();
const ROOT = path.join(__dirname, '..', '..');
const CA = path.join(ROOT, 'companion-android');
const BRIDGE = path.join(CA, 'bridge-cli', 'build', 'install', 'bridge-cli', 'bin', 'bridge-cli');

function die(msg) { console.error('companion e2e FAILED: ' + msg); process.exit(1); }

// The bridge (Gradle wrapper or /opt/gradle); no Java or no Gradle is a failure, never a skip.
// Gradle runs every time (an up-to-date build is a no-op of a few seconds), so the e2e never talks to stale Kotlin code.
function ensureBridge() {
  try { cp.execFileSync('java', ['-version'], { stdio: 'pipe' }); } catch (e) { die('Java is not available: the JVM bridge cannot run'); }
  const gradle = fs.existsSync('/opt/gradle/bin/gradle') ? '/opt/gradle/bin/gradle' : path.join(CA, 'gradlew');
  console.log('building the bridge (incremental) with ' + gradle + ' ...');
  const r = cp.spawnSync(gradle, [':bridge-cli:installDist', '-q'], { cwd: CA, stdio: 'inherit', timeout: 900000 });
  if (r.status !== 0 || !fs.existsSync(BRIDGE)) die('Gradle could not build the bridge (' + (r.error ? r.error.message : 'exit ' + r.status) + ')');
}

function freePort() {
  return new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });
}

// One bridge run: JSON events on stdout, the pairing code on stdin when asked.
function bridge(port, store, script, extra) {
  const file = path.join(os.tmpdir(), 'itv-bridge-' + process.pid + '-' + crypto.randomBytes(6).toString('hex') + '.txt');
  fs.writeFileSync(file, script.join('\n') + '\n', 'utf8');
  const args = ['--port', String(port), '--store', store, '--script', file, '--name', 'E2E Phone', '--timeout', '120'].concat(extra || []);
  const proc = cp.spawn(BRIDGE, args, { stdio: ['pipe', 'pipe', 'pipe'], env: Object.assign({}, process.env, { LANG: 'C.UTF-8' }) });
  const b = { events: [], proc, exit: null, waiters: [] };
  let buf = '';
  proc.stdout.on('data', d => {
    buf += d.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let ev; try { ev = JSON.parse(line); } catch (e) { ev = { ev: 'raw', line }; }
      b.events.push(ev);
      b.waiters.slice().forEach(w => { if (w.f(ev)) { b.waiters.splice(b.waiters.indexOf(w), 1); w.res(ev); } });
    }
  });
  let errText = '';
  proc.stderr.on('data', d => { errText += d.toString(); });
  b.exited = new Promise(res => proc.on('exit', code => { b.exit = code; fs.unlink(file, () => {}); res(code); }));
  b.wait = (f, ms) => new Promise(res => {
    const hit = b.events.filter(e => f(e))[0];
    if (hit) return res(hit);
    const w = { f, res };
    b.waiters.push(w);
    setTimeout(() => { const k = b.waiters.indexOf(w); if (k >= 0) { b.waiters.splice(k, 1); res(null); } }, ms || 20000);
  });
  b.code = c => proc.stdin.write(c + '\n');
  b.stderr = () => errText;
  return b;
}

/* ---------- raw scripted phone (Node crypto; resumes with the token the bridge stored) ---------- */
function rawPhone(port, pairing) {
  const srv = http.createServer((q, s) => { s.writeHead(404); s.end(); });
  const sessions = [];
  srv.on('upgrade', (req, sock) => {
    if (req.url !== '/itv/v1') { sock.end('HTTP/1.1 404 Not Found\r\n\r\n'); return; }
    // SHA-1 is mandated by RFC 6455 for Sec-WebSocket-Accept (handshake checksum, not a security control).
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    const proto = /itv\.v1/.test(req.headers['sec-websocket-protocol'] || '') ? 'Sec-WebSocket-Protocol: itv.v1\r\n' : '';
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n' + proto + '\r\n');
    const s = { msgs: [], closeCode: null, sock, waiters: [], sent: [] };
    sessions.push(s);
    let buf = Buffer.alloc(0);
    const deliver = () => s.waiters.slice().forEach(w => { if (w.f()) { s.waiters.splice(s.waiters.indexOf(w), 1); w.res(true); } });
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 2) return;
        const op = buf[0] & 15, masked = buf[1] & 128;
        let len = buf[1] & 127, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + (masked ? 4 : 0) + len) return;
        const mask = masked ? buf.slice(off, off + 4) : null; off += masked ? 4 : 0;
        const data = Buffer.from(buf.slice(off, off + len));
        if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
        buf = buf.slice(off + len);
        if (op === 1) s.msgs.push(data.toString('utf8'));
        else if (op === 8) { s.closeCode = data.length >= 2 ? data.readUInt16BE(0) : 1005; try { sock.end(Buffer.from([0x88, 2, data[0] || 3, data[1] || 232])); } catch (e) { /* closed */ } }
        else if (op === 9) sock.write(Buffer.concat([Buffer.from([0x8a, data.length]), data]));
        deliver();
      }
    });
    sock.on('close', () => { if (s.closeCode === null) s.closeCode = 1006; deliver(); });
    sock.on('error', () => {});
  });
  const send = (s, text) => {
    const b = Buffer.from(text, 'utf8');
    const head = b.length < 126 ? Buffer.from([0x81, b.length]) : Buffer.from([0x81, 126, b.length >> 8, b.length & 255]);
    s.sent.push(text);
    s.sock.write(Buffer.concat([head, b]));
  };
  const waitFor = (s, f, ms) => new Promise(res => {
    if (f()) return res(true);
    const w = { f, res }; s.waiters.push(w);
    setTimeout(() => { const k = s.waiters.indexOf(w); if (k >= 0) { s.waiters.splice(k, 1); res(false); } }, ms || 15000);
  });
  const hmac = (key, text) => crypto.createHmac('sha256', key).update(Buffer.from(text, 'utf8')).digest('hex');
  const env = text => JSON.parse(text);
  // Resume handshake as the phone; returns {s, sid, token, c} once authenticated, or null.
  async function resume(s) {
    if (!await waitFor(s, () => s.msgs.length >= 1)) return null;
    const hello = JSON.parse(env(s.msgs[0]).p);
    if (hello.mode !== 'resume' || hello.phone !== pairing.phone) return { error: 'TV hello ' + JSON.stringify(hello) };
    const nP = crypto.randomBytes(16).toString('hex');
    send(s, JSON.stringify({ t: 'hello', c: 0, p: JSON.stringify({ v: 1, mode: 'resume', tv: hello.tv, phone: pairing.phone, name: 'Raw phone', n: nP }) }));
    const sid = crypto.createHash('sha256').update('itv-sid-v1|' + hello.n + '|' + nP).digest('hex').slice(0, 32);
    const token = Buffer.from(pairing.token, 'hex');
    if (!await waitFor(s, () => s.msgs.length >= 2)) return null;
    const a = env(s.msgs[1]);
    if (a.t !== 'auth' || a.m !== hmac(token, 'itv1|' + sid + '|T|' + a.c + '|' + a.t + '|' + a.p)) return { error: 'TV auth MAC' };
    const r = { s, sid, token, c: 0 };
    r.wire = (t, p, c, macOverride) => { const pt = JSON.stringify(p); return JSON.stringify({ t, c, p: pt, m: macOverride || hmac(token, 'itv1|' + sid + '|P|' + c + '|' + t + '|' + pt) }); };
    r.op = (t, p) => { r.c++; const w = r.wire(t, p, r.c); send(s, w); return { c: r.c, text: w }; };
    r.op('auth', {});
    if (!await waitFor(s, () => s.msgs.some(m => env(m).t === 'state'))) return { error: 'no state after auth' };
    r.res = to => { for (const m of s.msgs) { const e = env(m); if (e.t === 'res') { const p = JSON.parse(e.p); if (p.to === to) return p; } } return null; };
    return r;
  }
  return {
    listen: () => new Promise(res => srv.listen(port, '127.0.0.1', res)),
    close: () => new Promise(res => { sessions.forEach(s => { try { s.sock.destroy(); } catch (e) { /* gone */ } }); srv.close(() => res()); }),
    next: async (i, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 30000)) { if (sessions[i]) return sessions[i]; await new Promise(r => setTimeout(r, 100)); } return null; },
    resume, send, waitFor
  };
}

(async () => {
  ensureBridge();
  const port = await freePort();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'itv-cp-'));
  const store = path.join(tmp, 'phone.json');
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
  const p = await ctx.newPage();
  const errors = [], r = {}, fail = [], bridges = [];
  p.on('pageerror', e => errors.push(e.message));
  const press = async (k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(KEYS[k] || k); await p.waitForTimeout(110); } };
  const ev = (f, a) => p.evaluate(f, a);
  const check = (name, ok, info) => { r[name] = !!ok; if (!ok) { fail.push(name); if (info !== undefined) console.log('  ' + name + ': ' + JSON.stringify(info)); } };
  const until = async (f, a, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(f, a)) return true; await p.waitForTimeout(150); } return false; };
  const t = (k, v) => ev(a => ITV.i18n.t(a[0], a[1]), [k, v]);
  const END = lang === 'ar' ? 'LEFT' : 'RIGHT';
  const rowValue = label => ev(l => { const e = Array.prototype.filter.call(document.querySelectorAll('.scr-settings .set-row'), x => { const lb = x.querySelector('.set-label'); return lb && lb.textContent === l; })[0]; const v = e && e.querySelector('.set-value'); return v ? v.textContent : null; }, label);
  const rowNote = label => ev(l => { const e = Array.prototype.filter.call(document.querySelectorAll('.scr-settings .set-row'), x => { const lb = x.querySelector('.set-label'); return lb && lb.textContent === l; })[0]; const v = e && e.querySelector('.set-note'); return v ? v.textContent : null; }, label);
  const status = () => ev(() => ITV.app.companion.status);
  const focusedRow = () => ev(() => { const e = document.querySelector('.scr-settings .set-rows .vrow.focused .set-label'); return e ? e.textContent : null; });
  // Settings > Phone companion (the last section) with the remote, then the row with this label.
  const companionRow = async (label) => {
    await ev(() => ITV.app.go('settings')); await p.waitForTimeout(300);
    const last = await ev(() => document.querySelectorAll('.scr-settings .set-sections .vrow').length);
    for (let n = 0; n < 14; n++) {
      const cur = await ev(() => { const e = document.querySelector('.scr-settings .set-sections .vrow.focused'); return e ? +e.getAttribute('data-i') : -1; });
      if (cur === 10) break;
      await press(cur > 10 ? 'UP' : 'DOWN');
    }
    await press(END); await p.waitForTimeout(150);
    for (let n = 0; n < 14 && (await focusedRow()) !== label; n++) await press('DOWN');
    return { ok: (await focusedRow()) === label, sections: last };
  };
  const clickDone = async () => {
    const done = await t('common.done');
    await ev(d => { const k = Array.prototype.filter.call(document.querySelectorAll('.prompt-kb .kb-key'), x => x.textContent === d)[0]; k.click(); }, done);
    await p.waitForTimeout(300);
  };
  const typeAddress = async (text) => {
    await p.keyboard.type(text, { delay: 40 });
    await p.waitForTimeout(150);
    const shown = await ev(() => { const f = document.querySelector('.prompt-field'); return f ? f.textContent : null; });
    await clickDone();
    return shown;
  };
  const idOf = (title) => ev(tt => { const m = ITV.app.catalog.items.filter(x => x.title === tt)[0]; return m ? m.id : null; }, title);
  const cleanup = async () => {
    bridges.forEach(x => { try { x.proc.kill('SIGKILL'); } catch (e) { /* gone */ } });
    await b.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  };

  try {
    await p.goto('http://localhost:8099/');
    await ev(l => {
      localStorage.clear();
      localStorage.setItem('itv.sources', JSON.stringify([{ id: 'scp', type: 'm3u', name: 'CP', url: 'http://localhost:8099/fx/r9.m3u' }]));
      localStorage.setItem('itv.profiles', JSON.stringify([{ id: 'default', name: 'Anna', kids: false }, { id: 'k', name: 'Kid', kids: true }]));
      ['default', 'k'].forEach(x => localStorage.setItem('itv.p.' + x + '.prefs', JSON.stringify({ lang: l, preview: false, tipsSeen: true, autoNext: false })));
      localStorage.setItem('itv.profileId', '"default"');
      sessionStorage.setItem('itv.picked', '1');
    }, lang);
    await p.reload();
    check('loaded', await until(() => ITV.app && ITV.app.catalog.count('movie') >= 7, null, 15000));
    const ids = { heat: await idOf('Heat (1995)'), collateral: await idOf('Collateral (2004)'), ronin: await idOf('Ronin (1998)'), cartoon: await idOf('Cartoon Fun (2001)') };
    check('fixture ids', ids.heat && ids.collateral && ids.ronin && ids.cartoon, ids);

    /* ---------- Settings: off by default, address validation ---------- */
    check('off by default', await ev(() => ITV.app.companion && !ITV.app.companion.enabled() && ITV.app.companion.status === 'off' && !localStorage.getItem('itv.companion')));
    const lblOn = await t('cp.enable'), lblAddr = await t('cp.addr'), lblCode = await t('cp.code'), lblStatus = await t('cp.status');
    const nav = await companionRow(lblAddr);
    check('section reachable with the remote', nav.ok, nav);
    check('section title', await ev(() => { const e = document.querySelector('.scr-settings .set-sections .vrow[data-i="10"]'); return e && e.textContent; }) === await t('set.companion'));
    // A public address is refused with a clear message; nothing is saved.
    await press('OK'); await p.waitForTimeout(200);
    check('address prompt is LTR', await ev(() => { const f = document.querySelector('.prompt-field'), k = document.querySelector('.prompt-kb'); return f && f.getAttribute('dir') === 'ltr' && k && k.getAttribute('dir') === 'ltr'; }));
    await typeAddress('8.8.8.8:8765');
    check('public address refused', await ev(() => document.getElementById('toast').textContent) === await t('cp.addrErr.public') && await ev(() => ITV.app.companion.address() === ''));
    await press('OK'); await p.waitForTimeout(200);
    await typeAddress('192.168.1.300');
    check('malformed address refused', await ev(() => document.getElementById('toast').textContent) === await t('cp.addrErr.format'));

    /* ---------- pairing with the JVM bridge, code read from the TV screen ---------- */
    const b1 = bridge(port, store, [
      'key HOME', 'await res', 'sleep 1200',
      'key DOWN', 'await res', 'sleep 1200',
      'key GREEN', 'await res', 'sleep 1200',
      'text Heat', 'await res', 'sleep 1500',
      'search Heat', 'await results',
      'play ' + ids.heat, 'await res', 'sleep 3500',
      'key BACK', 'await res', 'sleep 1200',
      'fav ' + ids.collateral + ' on', 'await res', 'sleep 1500',
      'mylist ' + ids.ronin + ' on', 'await res', 'sleep 1500',
      'fav ' + ids.collateral + ' off', 'await res', 'sleep 1500',
      'get', 'sleep 300',
      'close'
    ]);
    bridges.push(b1);
    check('bridge listening', await b1.wait(e => e.ev === 'listening', 30000), b1.stderr());
    // Turn the companion on with the remote: Up to the first row, OK; the address prompt opens on its own.
    await companionRow(lblOn);
    await press('OK'); await p.waitForTimeout(300);
    check('address prompt opens when turned on', await ev(() => !!document.querySelector('.prompt-field')));
    await typeAddress('127.0.0.1:' + port);
    check('address saved', await ev(() => ITV.app.companion.address()) === '127.0.0.1:' + port);
    check('TV asks for a code', await b1.wait(e => e.ev === 'phase' && e.phase === 'WAIT_CODE', 20000));
    check('status waits for the code', await until(() => ITV.app.companion.status === 'code', null, 8000));
    await p.waitForTimeout(400);
    const codeText = await rowValue(lblCode);
    const code = (codeText || '').replace(/\D/g, '');
    check('code on screen (6 digits, LTR isolate)', /^\d{6}$/.test(code) && codeText.charAt(0) === '\u202a', codeText);
    check('countdown shown', /\d:\d\d/.test(await rowNote(lblCode) || ''), await rowNote(lblCode));
    check('status names the phone', (await rowValue(lblStatus) || '').indexOf('E2E Phone') >= 0, await rowValue(lblStatus));
    check('code never stored', await ev(c => JSON.stringify(localStorage).indexOf(c) < 0, code));
    await p.screenshot({ path: path.join(shots, 'companion-code-' + lang + '.png') });
    b1.code(code);
    const paired = await b1.wait(e => e.ev === 'paired', 20000);
    check('pairing succeeds (phone side)', paired && paired.name && paired.name.indexOf('Zezo T.V') === 0, paired);
    check('pairing succeeds (TV side)', await until(() => ITV.app.companion.status === 'connected' && ITV.app.companion.phones().length === 1 && ITV.app.companion.phones()[0].name === 'E2E Phone', null, 10000));
    check('code hidden once paired', await until(l => { const v = Array.prototype.filter.call(document.querySelectorAll('.scr-settings .set-label'), x => x.textContent === l); return !v.length; }, lblCode, 3000));
    // Pairing data: one TV record outside every profile; the token is never in the page's text.
    check('pairing stored per TV', await ev(() => { const d = JSON.parse(localStorage.getItem('itv.companion')); return d.on && d.phones.length === 1 && /^[0-9a-f]{64}$/.test(d.phones[0].token) && !Object.keys(localStorage).some(k => /^itv\.p\.[^.]+\.companion/.test(k)); }));
    check('token never on screen', await ev(() => { const tok = JSON.parse(localStorage.getItem('itv.companion')).phones[0].token; return document.body.textContent.indexOf(tok) < 0; }));

    // Operations, each checked when the TV answers it.
    const resFor = async (op) => {
      const sent = await b1.wait(e => e.ev === 'sent' && e.op === op && !e._used, 30000);
      if (!sent) return null;
      sent._used = true;
      return b1.wait(e => e.ev === 'res' && e.to === sent.c, 15000);
    };
    let res = await resFor('key');
    check('HOME key goes Home from Settings', res && res.ok && await ev(() => ITV.app.top().name === 'home'), res);
    const before = await ev(() => ITV.app.focusedText());
    res = await resFor('key');
    await p.waitForTimeout(200);
    const after = await ev(() => ITV.app.focusedText());
    check('remote key moves focus', res && res.ok && before !== after && !!after, [before, after]);
    res = await resFor('key');
    check('GREEN opens Search', res && res.ok && await until(() => ITV.app.top().name === 'search', null, 2000));
    res = await resFor('text');
    check('text arrives in the search field', res && res.ok && await until(() => { const f = document.querySelector('.scr-search .search-field'); return f && f.textContent === 'Heat'; }, null, 2000));
    check('search finds it on the TV too', await until(() => Array.prototype.some.call(document.querySelectorAll('.scr-search .card'), c => /Heat/.test(c.textContent)), null, 3000));
    const results = await b1.wait(e => e.ev === 'results', 15000);
    check('search results reach the phone', results && results.items.some(i => i.id === ids.heat && i.title === 'Heat (1995)'), results);
    check('results carry no URLs', results && JSON.stringify(results).indexOf('http') < 0);
    res = await resFor('play');
    check('play by id answered', res && res.ok, res);
    check('play by id starts the right clip', await until(id => { const v = document.getElementById('video'); return ITV.app.top().name === 'player' && ITV.app.engine.item && ITV.app.engine.item.id === id && v && /1\.webm\?m=1$/.test(v.currentSrc) && v.currentTime > 0.3; }, ids.heat, 10000));
    const st = await b1.wait(e => e.ev === 'state' && e.screen === 'player' && e.playing === 'Heat (1995)', 8000);
    check('state tells the phone what plays (title only)', !!st, b1.events.filter(e => e.ev === 'state').slice(-3));
    res = await resFor('key');
    check('BACK leaves the player', res && res.ok && await until(() => ITV.app.top().name !== 'player', null, 3000));
    res = await resFor('fav');
    check('favorite add', res && res.ok && await ev(id => ITV.app.lib.isFavorite(id), ids.collateral));
    await ev(() => ITV.app.go('mylist')); await p.waitForTimeout(500);
    check('favorite shows in My List / library', await ev(() => /Collateral/.test(document.querySelector('.scr-mylist') ? document.querySelector('.scr-mylist').textContent : '')));
    res = await resFor('mylist');
    check('My List add', res && res.ok && await ev(id => ITV.app.lib.inWatchlist(id), ids.ronin));
    res = await resFor('fav');
    check('favorite remove', res && res.ok && await ev(id => !ITV.app.lib.isFavorite(id), ids.collateral));
    await ev(() => ITV.app.go('home')); await ev(() => ITV.app.go('mylist')); await p.waitForTimeout(500);
    check('removal shows in the library', await ev(() => { const e = document.querySelector('.scr-mylist'); return e && !/Collateral/.test(e.textContent) && /Ronin/.test(e.textContent); }));
    const code1 = await b1.exited;
    check('bridge script passed', code1 === 0, b1.events.filter(e => e.ev === 'error'));
    await p.screenshot({ path: path.join(shots, 'companion-mylist-' + lang + '.png') });

    /* ---------- hostile messages from a raw phone (Node crypto) with the stored token ---------- */
    const saved = JSON.parse(fs.readFileSync(store, 'utf8'));
    const pairing = { phone: saved.phone, token: saved.tvs[0].token };
    const raw = rawPhone(port, pairing);
    await raw.listen();
    let s0 = await raw.next(0, 30000);
    check('TV reconnects after the phone left (backoff)', !!s0);
    let rp = s0 && await raw.resume(s0);
    check('raw phone resumes with the stored token', rp && !rp.error, rp && rp.error);
    if (rp && !rp.error) {
      /* ---------- TV-side refusals through the real app shell (js/app.js guards, js/ui/companion-ui.js adapter) ---------- */
      const resAll = to => rp.s.msgs.map(m => JSON.parse(m)).filter(e => e.t === 'res').map(e => JSON.parse(e.p)).filter(x => x.to === to);
      const opRes = async (t, pl, n = 1, ms = 8000) => { const q = rp.op(t, pl); await raw.waitFor(rp.s, () => resAll(q.c).length >= n, ms); return { c: q.c, all: resAll(q.c), first: resAll(q.c)[0] || null }; };
      const top = () => ev(() => ITV.app.top().name);
      // 1. A phone OK on the rail's Settings entry reaches app.go('settings'), whose guard refuses it (busy).
      await ev(() => { ITV.app.focusRail(); ITV.app.railIdx = document.querySelectorAll('.rail-item').length - 2; });
      let q = await opRes('key', { k: 'OK' });
      check('phone cannot open Settings through the rail (app.go guard: busy)', q.first && q.first.code === 'busy' && await top() === 'mylist', [q.first, await top()]);
      // 2. Settings open on the TV: keys other than Back / Home are refused; Back is allowed.
      await ev(() => ITV.app.go('settings')); await p.waitForTimeout(300);
      q = await opRes('key', { k: 'DOWN' });
      check('Settings open: phone key refused (busy)', q.first && q.first.code === 'busy' && await top() === 'settings', q.first);
      q = await opRes('key', { k: 'BACK' });
      check('Settings open: phone BACK allowed', q.first && q.first.ok && await until(() => ITV.app.top().name !== 'settings', null, 3000), q.first);
      // 3. The real app.requirePin and app.go guards while the phone acts (no PIN dialog, nothing runs).
      await ev(() => { ITV.app.lib.setPin('2468'); ITV.app.pinOkAt = 0; });
      const guards = await ev(() => {
        const ops = new ITV.companion.Ops(ITV.app, {});
        let ran = 0;
        const pin = ops.act(() => ITV.app.requirePin(() => { ran++; }));
        const pinDialog = ITV.ui.modalOpen();
        const prof = ops.act(() => ITV.app.go('profiles'));
        return { pin, pinDialog, ran, prof, top: ITV.app.top().name, after: ITV.app.companionActing };
      });
      check('app.requirePin refuses the phone (pin_required, no PIN dialog, nothing done)', guards.pin === 'pin_required' && !guards.pinDialog && guards.ran === 0 && !guards.after, guards);
      check('app.go refuses a protected screen for the phone (busy)', guards.prof === 'busy' && guards.top !== 'profiles', guards);
      // 4. PIN set and a hidden category: the phone gets pin_required for a hidden title, nothing plays.
      const idHidden = await idOf('Hidden Heist (1996)');
      await ev(() => { if (!ITV.app.lib.isHidden('movie', 'Secret')) ITV.app.lib.toggleHidden('movie', 'Secret'); });
      q = await opRes('play', { id: idHidden });
      check('hidden title with a PIN set: pin_required', q.first && q.first.code === 'pin_required' && await ev(() => ITV.app.top().name !== 'player'), q.first);
      // 5. Settings rows behind the PIN: the TV shows its PIN pad; the phone cannot type into it or press keys.
      const nav3 = await companionRow(lblOn);
      await press('OK'); await p.waitForTimeout(250);
      check('Settings companion row asks for the PIN on the TV', nav3.ok && await ev(() => { const m = ITV.ui.modalInfo(); return !!m && m.kind === 'pin'; }));
      q = await opRes('text', { s: '2468', submit: true });
      check('PIN pad: phone text refused (pin_required)', q.first && q.first.code === 'pin_required', q.first);
      q = await opRes('key', { k: 'OK' });
      check('PIN pad: phone key refused (pin_required)', q.first && q.first.code === 'pin_required' && await ev(() => ITV.ui.modalOpen() && ITV.app.companion.enabled()), q.first);
      await press('BACK'); await p.waitForTimeout(200);
      await ev(() => { ITV.app.lib.setPin(''); ITV.app.lib.toggleHidden('movie', 'Secret'); ITV.app.go('home'); ITV.app.go('mylist'); });
      await p.waitForTimeout(300);
      // 6. A secret prompt: confirm_on_tv at once; Decline on the TV answers declined and types nothing; Allow types it.
      await ev(() => { window.__secret = null; ITV.ui.prompt({ title: 'Key', secret: true, onDone: v => { window.__secret = v; } }); });
      q = await opRes('text', { s: 'abc123', submit: false }, 1);
      check('secret field: confirm_on_tv first', q.first && q.first.code === 'confirm_on_tv', q.first);
      check('TV asks (Cancel focused)', await until(() => { const m = ITV.ui.modalInfo(); return m && m.tag === 'companion'; }, null, 3000) &&
        await ev(() => { const f = document.querySelector('.modal .vrow.focused .mitem-label'); return f && f.textContent; }) === await t('common.cancel'));
      await press('OK');
      await raw.waitFor(rp.s, () => resAll(q.c).length >= 2, 5000);
      const dec = resAll(q.c)[1];
      check('Decline on the TV: declined, the prompt is back and empty', dec && dec.code === 'declined' && await ev(() => { const m = ITV.ui.modalInfo(); return m && m.kind === 'prompt' && m.text() === ''; }), [dec, await ev(() => ITV.ui.modalInfo() && ITV.ui.modalInfo().text())]);
      q = await opRes('text', { s: 'abc123', submit: false }, 1);
      await until(() => { const m = ITV.ui.modalInfo(); return m && m.tag === 'companion'; }, null, 3000);
      await press('UP'); await press('OK');
      await raw.waitFor(rp.s, () => resAll(q.c).length >= 2, 5000);
      const alw = resAll(q.c)[1];
      check('Allow on the TV: the text arrives', alw && alw.ok && await ev(() => { const m = ITV.ui.modalInfo(); return m && m.kind === 'prompt' && m.text() === 'abc123'; }), alw);
      await press('BACK'); await p.waitForTimeout(200);
      // 7. Review finding: a digit or Backspace typed on the TV keyboard last must not swallow or turn phone keys into deletes.
      await ev(() => ITV.ui.prompt({ title: 'Name', value: 'xy' }));
      await p.waitForTimeout(150);
      const kbFocus = () => ev(() => { const k = document.querySelector('.prompt-kb .kb-key.focused'); return k ? Array.prototype.indexOf.call(document.querySelectorAll('.prompt-kb .kb-key'), k) : -1; });
      await p.keyboard.press('5'); await p.waitForTimeout(120);
      const f0 = await kbFocus();
      q = await opRes('key', { k: END }); // towards the second key (LEFT in Arabic: the keyboard is mirrored)
      const f1 = await kbFocus();
      check('after a typed digit, a phone arrow key still moves the keyboard focus', q.first && q.first.ok && f1 !== f0 && f1 >= 0, [f0, f1, q.first]);
      await p.keyboard.press('Backspace'); await p.waitForTimeout(120);
      const txt0 = await ev(() => ITV.ui.modalInfo().text());
      q = await opRes('key', { k: 'DOWN' });
      const txt1 = await ev(() => ITV.ui.modalInfo().text());
      check('after a typed Backspace, a phone key does not delete a character', q.first && q.first.ok && txt0 === txt1 && txt1 === 'xy', [txt0, txt1]);
      await press('BACK'); await p.waitForTimeout(200);
      await ev(() => ITV.app.go('mylist')); await p.waitForTimeout(300);

      let o = rp.op('volume', { up: true });
      await raw.waitFor(rp.s, () => !!rp.res(o.c));
      check('disallowed op refused (unknown_op)', JSON.stringify(rp.res(o.c)) === JSON.stringify({ to: o.c, ok: false, code: 'unknown_op' }), rp.res(o.c));
      o = rp.op('key', { k: 'POWER' });
      await raw.waitFor(rp.s, () => !!rp.res(o.c));
      check('disallowed key refused (bad_request)', rp.res(o.c) && rp.res(o.c).code === 'bad_request', rp.res(o.c));
      o = rp.op('play', { id: 'http://evil.example/x.m3u8' });
      await raw.waitFor(rp.s, () => !!rp.res(o.c));
      check('URL as id refused', rp.res(o.c) && rp.res(o.c).code === 'bad_request');
      raw.send(rp.s, o.text); // the same message again: replayed counter
      await raw.waitFor(rp.s, () => rp.s.closeCode !== null, 8000);
      check('replayed counter closes 4002', rp.s.closeCode === 4002, rp.s.closeCode);
    }
    const s1 = await raw.next(1, 30000);
    check('TV reconnects after a protocol error', !!s1);
    rp = s1 && await raw.resume(s1);
    if (rp && !rp.error) {
      raw.send(rp.s, rp.wire('key', { k: 'OK' }, 2, '0'.repeat(64)));
      await raw.waitFor(rp.s, () => rp.s.closeCode !== null, 8000);
      check('forged HMAC closes 4001', rp.s.closeCode === 4001, rp.s.closeCode);
      check('forged key did nothing', await ev(() => ITV.app.top().name === 'mylist'));
    } else check('raw phone resumes again', false, rp && rp.error);
    await raw.close();

    /* ---------- Kids profile: same pairing, operations on the current profile ---------- */
    const b2 = bridge(port, store, [
      'get', 'await state home',
      'play ' + ids.heat, 'await res kids_blocked',
      'fav ' + ids.heat + ' on', 'await res kids_blocked',
      'search Heat', 'await results', 'sleep 300',
      'play ' + ids.cartoon, 'await res', 'sleep 1500',
      'close'
    ]);
    bridges.push(b2);
    await b2.wait(e => e.ev === 'listening', 30000);
    await ev(() => { ITV.app.lib.flush(); ITV.app.store.set('profileId', 'k'); sessionStorage.setItem('itv.picked', '1'); });
    await p.reload();
    check('Kids profile loaded', await until(() => ITV.app && ITV.app.profile && ITV.app.profile.id === 'k' && ITV.app.catalog.count('movie') >= 7, null, 15000));
    check('pairing kept across the profile switch', await until(() => ITV.app.companion.status === 'connected', null, 25000), await status());
    const kidState = await b2.wait(e => e.ev === 'state' && e.kids === true, 10000);
    check('state says Kids', !!kidState);
    const kres = await b2.wait(e => e.ev === 'results', 20000);
    check('Kids search leaves the hidden title out', kres && !kres.items.some(i => i.id === ids.heat), kres);
    check('Kids profile refuses a hidden title', (await b2.exited) === 0, b2.events.filter(e => e.ev === 'error' || e.ev === 'res'));
    check('nothing hidden was added', await ev(id => !ITV.app.lib.isFavorite(id), ids.heat));
    check('allowed Kids title plays', await until(id => ITV.app.engine.item && ITV.app.engine.item.id === id, ids.cartoon, 5000));
    await ev(() => { ITV.app.lib.flush(); ITV.app.store.set('profileId', 'default'); sessionStorage.setItem('itv.picked', '1'); });

    /* ---------- suspend (page hidden) closes; showing it again reconnects; revoke drops the phone ---------- */
    const b3 = bridge(port, store, [], ['--keep-open']);
    bridges.push(b3);
    await b3.wait(e => e.ev === 'listening', 30000);
    await p.reload();
    check('adult profile back', await until(() => ITV.app && ITV.app.profile && ITV.app.profile.id === 'default' && ITV.app.catalog.count() > 0, null, 15000));
    check('connected again after reload', !!(await b3.wait(e => e.ev === 'phase' && e.phase === 'ACTIVE', 25000)));
    await ev(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const sclosed = await b3.wait(e => e.ev === 'closed', 8000);
    check('hidden app closes the connection cleanly', sclosed && sclosed.code === 1000, sclosed);
    check('status paused', await status() === 'paused');
    await b3.exited;
    const b4 = bridge(port, store, [], ['--keep-open']);
    bridges.push(b4);
    await b4.wait(e => e.ev === 'listening', 30000);
    await ev(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    check('shown again: reconnects', !!(await b4.wait(e => e.ev === 'phase' && e.phase === 'ACTIVE', 25000)));
    const nav2 = await companionRow('E2E Phone');
    check('paired phone listed', nav2.ok && await rowValue('E2E Phone') === await t('cp.phoneNow'));
    await p.screenshot({ path: path.join(shots, 'companion-connected-' + lang + '.png') });
    await press('OK'); await p.waitForTimeout(250);
    check('revoke asks first (Cancel focused)', await ev(() => { const f = document.querySelector('.modal .vrow.focused .mitem-label'); return f && f.textContent; }) === await t('common.cancel'));
    await press('UP'); await press('OK'); await p.waitForTimeout(300);
    const rclosed = await b4.wait(e => e.ev === 'closed', 8000);
    check('revoking drops the connection (4003)', rclosed && rclosed.code === 4003, rclosed);
    check('revoked: no phone, no reconnect', await until(() => ITV.app.companion.phones().length === 0 && ITV.app.companion.status === 'revoked', null, 5000), await status());
    await b4.exited;
    // The revoked phone cannot come back: the TV now asks for a new pairing instead of resuming.
    const b5 = bridge(port, store, [], ['--keep-open', '--timeout', '25']);
    bridges.push(b5);
    await b5.wait(e => e.ev === 'listening', 30000);
    await companionRow(await t('cp.pairNew'));
    await press('OK'); await p.waitForTimeout(300);
    check('after revoke the TV pairs again (no resume)', !!(await b5.wait(e => e.ev === 'phase' && e.phase === 'WAIT_CODE', 20000)));
    await ev(() => ITV.app.companion.setEnabled(false));
    const off = await b5.wait(e => e.ev === 'closed', 8000);
    check('turning it off closes the connection', off && off.code === 1000 && await status() === 'off', off);
    check('direction', await ev(() => document.documentElement.dir) === (lang === 'ar' ? 'rtl' : 'ltr'));
    await p.screenshot({ path: path.join(shots, 'companion-off-' + lang + '.png') });
    check('no page errors', errors.length === 0, errors);
  } catch (e) {
    fail.push('exception: ' + e.message);
    console.log(e.stack);
  }
  await cleanup();
  console.log(JSON.stringify(r, null, 1));
  console.log(fail.length ? 'FAILED: ' + fail.join(', ') : 'companion e2e (' + lang + ') passed');
  process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error('companion e2e crashed:', e); process.exit(1); });
