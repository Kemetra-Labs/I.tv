// Remote rhythm + chase scrolling (creative council idea 4): the pure motion
// model (js/core/rhythm.js) and its integration in Rows/Grid
// (js/ui/components.js) driven through a fake DOM with a hand-pumped rAF and
// clock, so logical focus, visual lag, the belt and the settle are all
// observed, not just grepped.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path'), vm = require('vm');
var RH = require('../js/core/rhythm.js');
function read(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }

// Advance a chase in 60 Hz frames until it lands; returns {ms, samples}.
function run(chase, maxMs) {
  var samples = [chase.pos], ms = 0;
  while (!chase.settled() && ms < (maxMs || 2000)) {
    chase.step(1000 / 60); ms += 1000 / 60; samples.push(chase.pos);
  }
  return { ms: ms, samples: samples };
}

test('calm press: heavy glide, monotonic, no overshoot, lands exactly', function () {
  var c = new RH.Chase(0);
  c.retarget(-272, RH.CALM_TAU_MS); // one poster step
  var r = run(c);
  for (var i = 1; i < r.samples.length; i++) {
    assert(r.samples[i] <= r.samples[i - 1], 'never moves backwards');
    assert(r.samples[i] >= -272, 'never overshoots the target');
  }
  assert.strictEqual(c.pos, -272, 'settled exactly on the pixel');
  assert(r.ms > 150 && r.ms < 400, 'cinematic, not instant and not dragging: ' + Math.round(r.ms) + 'ms');
  // ~95% of the way by 170 ms: the tail is soft, the arrival is prompt.
  var c2 = new RH.Chase(0); c2.retarget(-272, RH.CALM_TAU_MS);
  for (var t = 0; t < 170; t += 1000 / 60) c2.step(1000 / 60);
  assert(c2.pos < -272 * 0.93, 'most of the step done by 170ms, at ' + Math.round(c2.pos));
});

test('re-targeting mid-flight: no queue, reversal is smooth, still no overshoot', function () {
  var c = new RH.Chase(0);
  c.retarget(-272, RH.CALM_TAU_MS);
  for (var i = 0; i < 3; i++) c.step(1000 / 60); // 50 ms in, mid-glide
  var mid = c.pos;
  assert(mid < 0 && mid > -272);
  c.retarget(-544, RH.QUICK_TAU_MS); // next press: goal moves, nothing queues
  c.step(1000 / 60);
  assert(c.pos < mid && c.pos > -544, 'continues from where it was toward the new goal');
  c.retarget(0, RH.CALM_TAU_MS); // reverse all the way back
  var r = run(c);
  for (var j = 1; j < r.samples.length; j++) assert(r.samples[j] >= r.samples[j - 1] && r.samples[j] <= 0);
  assert.strictEqual(c.pos, 0);
});

test('rhythm: calm stays calm, rapid becomes a belt on the third press, direction change resets', function () {
  var r = new RH.Rhythm();
  assert.strictEqual(r.note(0, 'RIGHT').mode, 'calm');
  assert.strictEqual(r.note(450, 'RIGHT').mode, 'calm', 'deliberate presses never belt');
  assert.strictEqual(r.note(900, 'RIGHT').tau, RH.CALM_TAU_MS);

  var held = new RH.Rhythm(); // held arrow: first repeat after the delay, then ~70 ms repeats
  assert.strictEqual(held.note(0, 'RIGHT').mode, 'calm');
  assert.strictEqual(held.note(460, 'RIGHT').mode, 'calm');
  assert.strictEqual(held.note(530, 'RIGHT').mode, 'quick');
  var belt = held.note(600, 'RIGHT');
  assert.strictEqual(belt.mode, 'belt');
  assert.strictEqual(belt.belt, true);
  assert(belt.tau >= RH.BELT_TAU_MIN_MS && belt.tau <= RH.BELT_TAU_MAX_MS);
  assert.strictEqual(held.note(670, 'RIGHT').mode, 'belt', 'belt holds while repeats come');
  assert.strictEqual(held.modeAt(670 + RH.BELT_EXIT_MS - 1), 'belt');
  assert.strictEqual(held.modeAt(670 + RH.BELT_EXIT_MS + 1), 'calm', 'quiet ends the belt');
  assert.strictEqual(held.beltAt(670 + RH.BELT_EXIT_MS + 1), false);

  var tap = new RH.Rhythm(); // fast human tapping, 150 ms apart
  tap.note(0, 'DOWN'); tap.note(150, 'DOWN');
  assert.strictEqual(tap.note(300, 'DOWN').mode, 'belt');
  assert.strictEqual(tap.note(360, 'UP').mode, 'calm', 'a quick correction back is precision, not belt');
});

test('belt: rides close behind a 70 ms repeat and settles within budget on release', function () {
  var rhythm = new RH.Rhythm(), chase = new RH.Chase(0), target = 0, now = 0;
  rhythm.note(now, 'RIGHT'); // the initial press
  for (var press = 0; press < 12; press++) {
    now += 70;
    var meta = rhythm.note(now, 'RIGHT');
    target -= 272;
    chase.retarget(target, meta.tau);
    for (var t = 0; t < 70; t += 1000 / 60) chase.step(1000 / 60);
  }
  var lag = chase.pos - target; // visual behind logical (target is more negative)
  assert(lag > 0 && lag < 140, 'steady lag under half a card: ' + Math.round(lag) + 'px');
  var r = run(chase); // finger lifted: natural settle, no overshoot
  for (var i = 1; i < r.samples.length; i++) assert(r.samples[i] >= target, 'no overshoot on release');
  assert.strictEqual(chase.pos, target);
  assert(r.ms <= 150, 'settles within the council budget after stopping: ' + Math.round(r.ms) + 'ms');
  assert(RH.settleMs(lag, RH.BELT_TAU_MAX_MS) <= 170, 'model agrees at the loosest belt tau');
});

test('RTL sign, big jumps, stalled frames and snap', function () {
  var rtl = new RH.Chase(0);
  rtl.retarget(272, RH.CALM_TAU_MS); // Arabic strip chases a positive offset
  var r = run(rtl);
  for (var i = 1; i < r.samples.length; i++) assert(r.samples[i] >= r.samples[i - 1] && r.samples[i] <= 272);
  assert.strictEqual(rtl.pos, 272);

  var row = new RH.Chase(0); row.retarget(-540, RH.CALM_TAU_MS); // a whole row down
  assert(run(row).ms < 450 && row.pos === -540);

  var stall = new RH.Chase(0); stall.retarget(-272, RH.CALM_TAU_MS);
  stall.step(10000); // a 10 s frame (screen was hidden) must not teleport
  assert(stall.pos > -272 && stall.pos < -200, 'dt is clamped, at ' + Math.round(stall.pos));
  var before = stall.pos; stall.step(0);
  assert.strictEqual(stall.pos, before, 'a zero frame moves nothing');

  var snap = new RH.Chase(0); snap.retarget(-272, RH.CALM_TAU_MS); snap.step(16);
  assert.strictEqual(snap.snap(-272), -272);
  assert(snap.settled());
  var near = new RH.Chase(-271.5); near.retarget(-272, RH.CALM_TAU_MS);
  assert.strictEqual(near.pos, -272, 'within the snap distance it lands exactly');
});

/* ---------- integration: Rows/Grid through a fake DOM ---------- */
function El(cls) {
  this.className = cls || ''; this.style = {}; this.children = []; this.attrs = {}; this.parentNode = null;
}
El.prototype.appendChild = function (c) { c.parentNode = this; this.children.push(c); return c; };
El.prototype.removeChild = function (c) {
  var i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c;
};
El.prototype.setAttribute = function (k, v) { this.attrs[k] = String(v); };
El.prototype.getAttribute = function (k) { return k in this.attrs ? this.attrs[k] : null; };

function rig(rtlOn) {
  var now = 1000, rafQ = [], timers = [], seq = 0;
  var sandbox = {
    console: console, Math: Math,
    Date: { now: function () { return now; } },
    document: { body: { className: '' }, addEventListener: function () {} },
    requestAnimationFrame: function (f) { rafQ.push(f); return rafQ.length; },
    cancelAnimationFrame: function () { rafQ = []; },
    setTimeout: function (f, ms) { var id = ++seq; timers.push({ id: id, at: now + ms, f: f }); return id; },
    clearTimeout: function (id) { timers = timers.filter(function (t) { return t.id !== id; }); },
    ITV: {
      util: { clamp: function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; } },
      i18n: { rtl: function () { return !!rtlOn; }, t: function (k) { return k; } },
      imgqueue: { FOCUSED: 0, NEXT: 1, OFFSCREEN: 2 },
      dom: {
        h: function (tag, cls, text) { var e = new El(cls); e.tag = tag; e.text = text; return e; },
        clear: function (el) { el.children = []; },
        release: function () {},
        dirAuto: function (el) { return el; },
        card: function (item, opts) { var e = new El('card'); e._prio = opts.priority; return e; },
        setArtPriority: function (el, p) { el._prio = p; }
      }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(read('js/core/rhythm.js'), sandbox);
  vm.runInContext(read('js/ui/components.js'), sandbox);
  return {
    UI: sandbox.ITV.ui, sandbox: sandbox,
    advance: function (ms) { now += ms; },
    now: function () { return now; },
    // Paint frames at 60 Hz, advancing the clock with them; returns transforms seen via probe.
    frames: function (n, probe) {
      var seen = [];
      for (var i = 0; i < n && rafQ.length; i++) {
        now += 1000 / 60;
        var q = rafQ; rafQ = [];
        q.forEach(function (f) { f(now); });
        if (probe) seen.push(probe());
      }
      return seen;
    },
    runTimers: function () {
      var due = timers.filter(function (t) { return t.at <= now; });
      timers = timers.filter(function (t) { return t.at > now; });
      due.forEach(function (t) { t.f(); });
    },
    rafPending: function () { return rafQ.length; }
  };
}
function items(n) { var a = []; for (var i = 0; i < n; i++) a.push({ id: i, title: 'T' + i }); return a; }
function tx(el) { var m = /translate\((-?[\d.]+)px,(-?[\d.]+)px\)/.exec(el.style.transform || ''); return m ? [+m[1], +m[2]] : null; }

test('Rows: logical focus is instant, the strip chases; belt suppresses art and settles once', function () {
  var r = rig(false), metas = [], settles = 0;
  var el = new El('rows');
  var rows = new r.UI.Rows(el, {
    onFocus: function (item, row, meta) { metas.push(meta); },
    onSettle: function () { settles++; }
  });
  rows.setRows([{ id: 'a', title: 'A', type: 'poster', items: items(40) }]);
  rows.setFocused(true);
  var strip = rows.rowEls[0].strip;
  assert.deepStrictEqual(tx(strip), [0, 0], 'a rebuild starts landed');

  // Calm presses: index + ring move in the press, the strip follows by frames.
  r.advance(500); rows.key('RIGHT'); // c=1, strip target still 0
  r.advance(500); rows.key('RIGHT'); // c=2, strip target -272
  assert.strictEqual(rows.rows[0].c, 2, 'logical focus moved in the press');
  assert(/focused/.test(rows.rowEls[0].cards[2].className), 'ring is on the new card at once');
  assert.strictEqual(tx(strip)[0], 0, 'visual offset has not jumped');
  assert.strictEqual(metas[metas.length - 1].belt, false);
  var seen = r.frames(40, function () { return tx(strip)[0]; });
  for (var i = 1; i < seen.length; i++) assert(seen[i] <= seen[i - 1] && seen[i] >= -272, 'monotonic chase');
  assert.strictEqual(tx(strip)[0], -272, 'landed exactly');
  assert.strictEqual(settles, 0, 'no settle callback for calm presses');

  // Held arrow: repeats every 70 ms become a belt.
  for (var p = 0; p < 8; p++) { r.advance(70); rows.key('RIGHT'); r.frames(4); }
  assert.strictEqual(rows.rows[0].c, 10, 'logical focus kept up with every repeat');
  assert.strictEqual(metas[metas.length - 1].belt, true, 'onFocus reports the belt (hero stands down)');
  assert(/\bbelt\b/.test(el.className), 'container carries .belt (card zoom off)');
  var target = -(10 - 1) * 272;
  assert(tx(strip)[0] > target, 'visual offset lags the logical target on the belt');
  assert(tx(strip)[0] - target < 200, 'but rides close: lag ' + Math.round(tx(strip)[0] - target) + 'px');
  var focusedCard = rows.rowEls[0].cards[10];
  assert.strictEqual(focusedCard._prio, 2, 'passing artwork demoted to off-screen tier');

  // Release: settle naturally, then exactly one settle callback.
  r.frames(30);
  assert.strictEqual(tx(strip)[0], target, 'settled exactly after release, no overshoot');
  r.advance(400); r.runTimers(); r.frames(5); r.runTimers();
  assert.strictEqual(settles, 1, 'onSettle fired once');
  assert(!/\bbelt\b/.test(el.className), 'belt class removed');
  assert.strictEqual(rows.rowEls[0].cards[10]._prio, 0, 'artwork tier restored for the title stopped on');
});

test('Rows RTL: Left advances and the strip chases a positive offset', function () {
  var r = rig(true);
  var rows = new r.UI.Rows(new El('rows'), {});
  rows.setRows([{ id: 'a', title: 'A', type: 'poster', items: items(20) }]);
  rows.setFocused(true);
  r.advance(500); rows.key('LEFT'); r.advance(500); rows.key('LEFT');
  assert.strictEqual(rows.rows[0].c, 2);
  var seen = r.frames(40, function () { return tx(rows.rowEls[0].strip)[0]; });
  for (var i = 1; i < seen.length; i++) assert(seen[i] >= seen[i - 1] && seen[i] <= 272);
  assert.strictEqual(tx(rows.rowEls[0].strip)[0], 272, 'positive offset, landed exactly');
});

test('Reduce motion: instant offsets, no belt, no rAF', function () {
  var r = rig(false), metas = [];
  r.sandbox.document.body.className = 'reduce-motion';
  var el = new El('rows');
  var rows = new r.UI.Rows(el, { onFocus: function (i, row, meta) { metas.push(meta); } });
  rows.setRows([{ id: 'a', title: 'A', type: 'poster', items: items(20) }]);
  rows.setFocused(true);
  for (var p = 0; p < 6; p++) { r.advance(60); rows.key('RIGHT'); }
  assert.strictEqual(rows.rows[0].c, 6);
  assert.strictEqual(tx(rows.rowEls[0].strip)[0], -(6 - 1) * 272, 'offset is already exact in the press');
  assert.strictEqual(r.rafPending(), 0, 'no animation frames are queued');
  assert(!/\bbelt\b/.test(el.className));
  assert(metas.every(function (m) { return !m.belt; }), 'the hero is never deferred under Reduce motion');
});

test('Grid: vertical chase, belt art demotion, pointer click snaps', function () {
  var r = rig(false), metas = [], settles = 0;
  var el = new El('browse-grid');
  var grid = new r.UI.Grid(el, {
    cols: 5, cellW: 254, cellH: 468,
    onFocus: function (item, meta) { metas.push(meta); },
    onSettle: function () { settles++; }
  });
  grid.setItems(items(200));
  grid.setFocused(true);
  assert.deepStrictEqual(tx(grid.track), [0, 0]);
  for (var p = 0; p < 7; p++) { r.advance(70); grid.key('DOWN'); r.frames(4); }
  assert.strictEqual(grid.i, 35, 'logical focus instant through the belt');
  assert.strictEqual(metas[metas.length - 1].belt, true);
  assert.strictEqual(grid.cells[35]._prio, 2, 'passing artwork demoted');
  r.frames(40); r.advance(400); r.runTimers();
  assert.strictEqual(tx(grid.track)[1], -(7 - 1) * 468, 'track settled exactly');
  assert.strictEqual(settles, 1);
  assert.strictEqual(grid.cells[35]._prio, 0, 'tier restored on settle');

  // A pointer click never slides content under the pointer.
  var cell = grid.cells[36];
  grid.click(cell);
  assert.strictEqual(grid.i, 36);
  assert.strictEqual(r.rafPending(), 0, 'click snaps, no chase queued');
});

test('wiring: script order, no CSS transition queue, hero deferral, belt decoration rule', function () {
  var index = read('index.html'), css = read('css/app.css'),
    comp = read('js/ui/components.js'), browse = read('js/ui/screens-browse.js');
  assert(index.indexOf('js/core/rhythm.js') > 0 &&
    index.indexOf('js/core/rhythm.js') < index.indexOf('js/ui/components.js'),
    'rhythm loads before components');
  assert(!/\.rows-track \{[^}]*transition/.test(css), 'rows track has no CSS transition to re-target');
  assert(!/^\.strip \{[^}]*transition/m.test(css), 'strip has no CSS transition');
  assert(!/\.grid-track \{[^}]*transition/.test(css), 'grid track has no CSS transition');
  assert(/\.belt \.card\.focused \{[^}]*transform: none/.test(css), 'belt drops the focus zoom');
  assert(/\.card\.focused \.art \{ box-shadow: 0 0 0 4px #fff; \}/.test(css), 'the focus ring itself stays');
  assert(/meta && meta\.belt/.test(browse) && /heroDeferred/.test(browse) && /onSettle/.test(browse),
    'hero stands down on the belt and returns on settle');
  assert(/motion\.press\(k\)/.test(comp) && /motion\.belt\(\)/.test(comp), 'components drive the rhythm');
});
