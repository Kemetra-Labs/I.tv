// Image priority queue (UX council recommendation 6): focused / visible artwork loads
// before next and off-screen cards, with a concurrency cap, promotion as focus moves and
// cancellation when a card leaves the window. Plus the oversize guard for raw provider
// artwork, the detail backdrop joining the hero scheduler, and the rail's transform slide.
var assert = require('assert');
var test = require('node:test');
var IQ = require('../js/core/imgqueue.js');
var HA = require('../js/core/homeart.js');
var fs = require('fs'), path = require('path');
function read(f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); }

// A queue whose jobs record their start order and finish only when told.
function rig(max) {
  var q = new IQ.Queue({ max: max }), started = [], finishers = {}, cancels = [];
  function add(name, priority) {
    return q.enqueue(priority, function (done) {
      started.push(name);
      finishers[name] = done;
      return function () { cancels.push(name); };
    });
  }
  return { q: q, started: started, cancels: cancels, add: add,
    finish: function (name) { var d = finishers[name]; delete finishers[name]; d(); } };
}

test('queue: concurrency cap holds, tiers run focused then next then off-screen, FIFO inside a tier', function () {
  var r = rig(2);
  r.add('off1', IQ.OFFSCREEN); r.add('off2', IQ.OFFSCREEN);
  r.add('next1', IQ.NEXT); r.add('foc1', IQ.FOCUSED); r.add('foc2', IQ.FOCUSED); r.add('next2', IQ.NEXT);
  assert.deepStrictEqual(r.started, ['off1', 'off2'], 'the first jobs start at once up to the cap');
  assert.deepStrictEqual(r.q.counts(), { running: 2, waiting: 4 });
  r.finish('off1');
  assert.deepStrictEqual(r.started, ['off1', 'off2', 'foc1'], 'a freed slot goes to the focused tier, not the oldest job');
  r.finish('off2'); r.finish('foc1');
  assert.deepStrictEqual(r.started, ['off1', 'off2', 'foc1', 'foc2', 'next1']);
  r.finish('foc2');
  assert.strictEqual(r.started[5], 'next2', 'next tier before the remaining off-screen work');
  r.finish('next1'); r.finish('next2');
  assert.deepStrictEqual(r.q.counts(), { running: 0, waiting: 0 });
});

test('queue: a waiting job promoted by focus movement jumps the tiers; running jobs are not re-tiered', function () {
  var r = rig(1);
  var running = r.add('run', IQ.OFFSCREEN);
  var later = r.add('later', IQ.OFFSCREEN);
  r.add('next', IQ.NEXT);
  assert.strictEqual(later.setPriority(IQ.FOCUSED), true);
  assert.strictEqual(running.setPriority(IQ.FOCUSED), false, 'a started decode is never restarted');
  r.finish('run');
  assert.deepStrictEqual(r.started, ['run', 'later'], 'the promoted card loads before the next tier');
  assert.strictEqual(later.setPriority(IQ.OFFSCREEN), false, 'running now: no re-tier');
  r.finish('later'); r.finish('next');
});

test('queue: cancelling a waiting job drops it before it starts; cancelling a running job frees its slot', function () {
  var r = rig(1);
  var a = r.add('a', IQ.FOCUSED);
  var b = r.add('b', IQ.FOCUSED);
  r.add('c', IQ.NEXT);
  assert.strictEqual(b.cancel(), true);
  assert.strictEqual(b.state, 'cancelled');
  r.finish('a');
  assert.deepStrictEqual(r.started, ['a', 'c'], 'the cancelled job never started');
  var d = r.add('d', IQ.FOCUSED);
  assert.strictEqual(r.q.counts().waiting, 1);
  assert.strictEqual(r.q.waiting[0], d);
  assert.strictEqual(d.cancel(), true, 'waiting cancel');
  assert.deepStrictEqual(r.cancels, [], 'a waiting job has nothing to abort');
  r.finish('c');
  assert.deepStrictEqual(r.q.counts(), { running: 0, waiting: 0 });
  assert.strictEqual(a.cancel(), false, 'finished jobs cannot be cancelled');
});

test('queue: running cancel aborts and immediately starts the best waiting job', function () {
  var r = rig(1);
  var a = r.add('a', IQ.OFFSCREEN);
  r.add('b', IQ.FOCUSED);
  assert.strictEqual(a.cancel(), true);
  assert.deepStrictEqual(r.cancels, ['a']);
  assert.deepStrictEqual(r.started, ['a', 'b']);
  r.finish('b');
  assert.deepStrictEqual(r.q.counts(), { running: 0, waiting: 0 });
});

test('queue: synchronous completion (browser cache) drains in tier order without recursion', function () {
  var q = new IQ.Queue({ max: 3 }), order = [];
  for (var i = 0; i < 50; i++) {
    (function (n) {
      q.enqueue(n % 3, function (done) { order.push(n); done(); });
    })(i);
  }
  assert.strictEqual(order.length, 50);
  assert.deepStrictEqual(q.counts(), { running: 0, waiting: 0 });
  // A throwing start frees its slot instead of stalling the queue.
  var q2 = new IQ.Queue({ max: 1 }), ran = [];
  q2.enqueue(0, function () { throw new Error('boom'); });
  q2.enqueue(0, function (done) { ran.push(1); done(); });
  assert.deepStrictEqual(ran, [1]);
});

test('oversize guard: legitimate posters and backdrops pass, raw cover_big monsters are refused', function () {
  // Cards / detail poster slot.
  assert.strictEqual(IQ.tooBig(342, 513, IQ.SLOT_MAX_PX, IQ.SLOT_MAX_EDGE), false, 'TMDB card poster');
  assert.strictEqual(IQ.tooBig(2000, 3000, IQ.SLOT_MAX_PX, IQ.SLOT_MAX_EDGE), false, 'a large legitimate poster');
  assert.strictEqual(IQ.tooBig(6000, 9000, IQ.SLOT_MAX_PX, IQ.SLOT_MAX_EDGE), true, 'raw cover_big at 54 MP');
  assert.strictEqual(IQ.tooBig(12000, 900, IQ.SLOT_MAX_PX, IQ.SLOT_MAX_EDGE), true, 'a panorama past the edge cap');
  // Backdrop slot: 4K and 8K pass, beyond that is refused.
  assert.strictEqual(IQ.tooBig(3840, 2160, IQ.BACKDROP_MAX_PX, IQ.BACKDROP_MAX_EDGE), false, '4K backdrop');
  assert.strictEqual(IQ.tooBig(7680, 4320, IQ.BACKDROP_MAX_PX, IQ.BACKDROP_MAX_EDGE), false, '8K backdrop');
  assert.strictEqual(IQ.tooBig(12000, 6750, IQ.BACKDROP_MAX_PX, IQ.BACKDROP_MAX_EDGE), true, 'past 8K');
  assert.strictEqual(IQ.tooBig(0, 0, IQ.SLOT_MAX_PX, IQ.SLOT_MAX_EDGE), false, 'unknown size is not proof');
  assert.ok(IQ.MAX_CONCURRENT >= 2 && IQ.MAX_CONCURRENT <= 8, 'a cap a slow TV can decode under');
});

test('scheduler: settleMs 0 loads at once (detail page), and a superseded load is cancelled', function () {
  var timers = [], loads = [], commits = [], cancels = [];
  var sch = new HA.Scheduler({
    settleMs: 0,
    timers: { set: function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; }, clear: function () {} },
    load: function (url, done) { loads.push(url); return function () { cancels.push(url); }; },
    onCommit: function (url) { commits.push(url); }
  });
  sch.show('http://x/a.jpg');
  assert.strictEqual(timers[0].ms, 0, 'no focus-settle delay for a deliberate page open');
  timers.shift().fn();
  assert.deepStrictEqual(loads, ['http://x/a.jpg']);
  sch.show('http://x/b.jpg'); // supersedes the load in flight
  assert.deepStrictEqual(cancels, ['http://x/a.jpg'], 'the stale backdrop load is cancelled, freeing its queue slot');
  timers.shift().fn();
  assert.deepStrictEqual(loads, ['http://x/a.jpg', 'http://x/b.jpg']);
  sch.stop();
  assert.deepStrictEqual(cancels, ['http://x/a.jpg', 'http://x/b.jpg'], 'leaving the page cancels too');
  assert.deepStrictEqual(commits, [], 'nothing was ever shown half-loaded');
});

test('wiring: every picture goes through the queue; detail backdrop crossfades; rail slides by transform', function () {
  var dom = read('js/ui/dom.js'), comp = read('js/ui/components.js'), detail = read('js/ui/screen-detail.js');
  var browse = read('js/ui/screens-browse.js'), css = read('css/app.css'), index = read('index.html');
  assert(index.indexOf('js/core/imgqueue.js') >= 0 && index.indexOf('js/core/imgqueue.js') < index.indexOf('js/ui/dom.js'),
    'imgqueue loads before dom');
  assert(dom.indexOf('imgQ.enqueue') >= 0 && dom.indexOf('IQ.tooBig') >= 0, 'dom loads through the queue with the cap');
  assert(dom.indexOf('bigImg') >= 0, 'oversize artwork is remembered, decoded at most once');
  assert(comp.indexOf('artPriority') >= 0 && comp.indexOf('setArtPriority') >= 0, 'rows / grid / lists tier their artwork');
  assert(browse.indexOf('D.loadImage(url, ITV.imgqueue.FOCUSED') >= 0, 'hero backdrop at the focused tier');
  assert(detail.indexOf('new ITV.homeart.Scheduler') >= 0 && detail.indexOf('settleMs: 0') >= 0,
    'detail backdrop joins the hero scheduler');
  assert(detail.indexOf('detail-bg-layer') >= 0 && css.indexOf('.detail-bg-layer') >= 0, 'two crossfading layers');
  assert(detail.indexOf("U.artUrl(item.logo, 'w500')") >= 0, 'detail poster fetched near its shown size');
  assert(detail.indexOf("item.kind !== 'series'") >= 0, 'the hidden series poster is not loaded');
  assert(css.indexOf('transition: width') < 0, 'no width transition anywhere (motion rule)');
  assert(/\.rail-bg \{[^}]*transition: transform/.test(css), 'the rail panel slides by transform');
  assert(/\[dir=rtl\] \.rail-bg \{[^}]*translateX\(268px\)/.test(css), 'RTL panel mirrored');
  assert(read('js/app.js').indexOf("'rail-bg'") >= 0, 'the rail builds its panel');
});
