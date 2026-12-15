// Player controls logic: FF/RW skip ramp, Go to time fields and validation, previous/next episode.
var assert = require('assert');
var test = require('node:test');
var PC = require('../js/core/playctl.js');

test('skip ramp: 10 s -> 30 s -> 1 min -> 5 min while pressed, resets after a pause or a reversal', function () {
  var r = new PC.SkipRamp();
  assert.deepStrictEqual(PC.SKIP_STEPS, [10, 30, 60, 300]);
  var t0 = 100000;
  assert.strictEqual(r.press(1, t0), 10);
  assert.strictEqual(r.press(1, t0 + 400), 30);
  assert.strictEqual(r.press(1, t0 + 800), 60);
  assert.strictEqual(r.press(1, t0 + 1200), 300);
  assert.strictEqual(r.press(1, t0 + 1600), 300, 'stays at the largest step');
  // A pause longer than the window starts again.
  assert.strictEqual(r.press(1, t0 + 1600 + PC.RAMP_WINDOW_MS + 1), 10);
  // Exactly at the window still counts as one run.
  var t1 = t0 + 10000;
  r.reset();
  assert.strictEqual(r.press(-1, t1), 10);
  assert.strictEqual(r.press(-1, t1 + PC.RAMP_WINDOW_MS), 30);
  // The other direction starts again at the first step.
  assert.strictEqual(r.press(1, t1 + PC.RAMP_WINDOW_MS + 100), 10);
  assert.strictEqual(r.press(-1, t1 + PC.RAMP_WINDOW_MS + 200), 10);
  // A held key is paced by time, not by its repeats (review fix): see the held-key test below.
  var h = new PC.SkipRamp(), steps = [];
  for (var i = 0; i < 6; i++) steps.push(h.press(1, 5000 + i * 50));
  assert.deepStrictEqual(steps, [10, 0, 0, 0, 10, 0], 'repeats closer than MIN_GAP_MS are ignored, the step grows once per LEVEL_MS');
  // A fresh ramp at time 0 starts at 10 s (no false "within the window" from the initial state).
  assert.strictEqual(new PC.SkipRamp().press(1, 0), 10);
  // Labels: seconds below a minute, minutes from 60 s.
  assert.deepStrictEqual(PC.skipParts(10), { n: 10, unit: 's' });
  assert.deepStrictEqual(PC.skipParts(30), { n: 30, unit: 's' });
  assert.deepStrictEqual(PC.skipParts(60), { n: 1, unit: 'min' });
  assert.deepStrictEqual(PC.skipParts(300), { n: 5, unit: 'min' });
  assert.deepStrictEqual(PC.skipParts(90), { n: 90, unit: 's' });
});

test('go to time: fields, typing, validation against the duration', function () {
  assert.deepStrictEqual(PC.clockFields(0), ['0', '00', '00']);
  assert.deepStrictEqual(PC.clockFields(3723.9), ['1', '02', '03']);
  assert.deepStrictEqual(PC.clockFields(-5), ['0', '00', '00']);
  assert.deepStrictEqual(PC.clockFields(59 * 60 + 59), ['0', '59', '59']);
  // Typing: the first digit replaces, the second appends, a third starts over.
  assert.strictEqual(PC.typeDigit('12', '4', true), '4');
  assert.strictEqual(PC.typeDigit('4', '5', false), '45');
  assert.strictEqual(PC.typeDigit('45', '7', false), '7');
  assert.strictEqual(PC.typeDigit('0', '7', false), '7');
  assert.strictEqual(PC.typeDigit('3', 'x', false), '3');
  // Fields to seconds.
  assert.deepStrictEqual(PC.fieldsToSec('0', '45', '00', 3600), { sec: 2700 });
  assert.deepStrictEqual(PC.fieldsToSec('1', '02', '03', 7200), { sec: 3723 });
  assert.deepStrictEqual(PC.fieldsToSec('', '5', '', 600), { sec: 300 });
  assert.deepStrictEqual(PC.fieldsToSec('0', '60', '00', 7200), { error: 'field' });
  assert.deepStrictEqual(PC.fieldsToSec('0', '10', '75', 7200), { error: 'field' });
  assert.deepStrictEqual(PC.fieldsToSec('0', 'a', '00', 7200), { error: 'empty' });
  // Range: past the end (or within the last 3 s) is refused; unknown duration accepts any time.
  assert.deepStrictEqual(PC.fieldsToSec('0', '05', '00', 300), { error: 'range' });
  assert.deepStrictEqual(PC.fieldsToSec('0', '04', '57', 300), { sec: 297 });
  assert.deepStrictEqual(PC.fieldsToSec('0', '04', '58', 300), { error: 'range' });
  assert.deepStrictEqual(PC.fieldsToSec('9', '00', '00', 0), { sec: 32400 });
  assert.deepStrictEqual(PC.checkTime(0, 300), { sec: 0 });
  assert.deepStrictEqual(PC.checkTime(NaN, 300), { error: 'empty' });
  assert.deepStrictEqual(PC.checkTime(-1, 300), { error: 'empty' });
  // Text: minutes only, m:ss, h:mm:ss.
  assert.deepStrictEqual(PC.parseClock('45', 3600), { sec: 2700 });
  assert.deepStrictEqual(PC.parseClock(' 1:30 ', 3600), { sec: 90 });
  assert.deepStrictEqual(PC.parseClock('1:02:03', 7200), { sec: 3723 });
  assert.deepStrictEqual(PC.parseClock('1:75', 7200), { error: 'field' });
  assert.deepStrictEqual(PC.parseClock('90', 3600), { error: 'range' });
  assert.deepStrictEqual(PC.parseClock('', 3600), { error: 'empty' });
  assert.deepStrictEqual(PC.parseClock('1:2:3:4', 3600), { error: 'empty' });
  assert.deepStrictEqual(PC.parseClock('ab', 3600), { error: 'empty' });
});

test('previous / next episode across seasons', function () {
  function ep(s, e) { return { id: 'x:e:' + s + '-' + e, season: s, episode: e }; }
  var seasons = [{ season: 1, episodes: [ep(1, 1), ep(1, 2), ep(1, 3)] }, { season: 2, episodes: [ep(2, 1), ep(2, 2)] }];
  var flat = [].concat(seasons[0].episodes, seasons[1].episodes);
  assert.strictEqual(PC.adjacentEpisode(flat, 'x:e:1-1', -1), null, 'no previous before the first episode');
  assert.strictEqual(PC.adjacentEpisode(flat, 'x:e:1-1', 1).id, 'x:e:1-2');
  assert.strictEqual(PC.adjacentEpisode(flat, 'x:e:1-3', 1).id, 'x:e:2-1', 'next crosses into season 2');
  assert.strictEqual(PC.adjacentEpisode(flat, 'x:e:2-1', -1).id, 'x:e:1-3', 'previous crosses back into season 1');
  assert.strictEqual(PC.adjacentEpisode(flat, 'x:e:2-2', 1), null, 'no next after the last episode');
  assert.strictEqual(PC.adjacentEpisode(flat, 'x:e:9-9', 1), null, 'unknown episode');
  assert.strictEqual(PC.adjacentEpisode([], 'x:e:1-1', 1), null);
  assert.strictEqual(PC.adjacentEpisode(null, 'x:e:1-1', 1), null);
  assert.strictEqual(PC.adjacentEpisode(flat, 'x:e:1-2', 0), null);
  assert.strictEqual(PC.seasonIndexOf(seasons, 'x:e:2-2'), 1);
  assert.strictEqual(PC.seasonIndexOf(seasons, 'x:e:1-1'), 0);
  assert.strictEqual(PC.seasonIndexOf(seasons, 'nope'), -1);
  assert.strictEqual(PC.seasonIndexOf(null, 'nope'), -1);
  // Agrees with library.nextEpisode for every episode.
  var L = require('../js/core/library.js');
  flat.forEach(function (e) { assert.strictEqual(PC.adjacentEpisode(flat, e.id, 1), L.nextEpisode(flat, e.id)); });
});

// Review fix (tv-compat F1): TV remotes auto-repeat a held key 10-30 times a second and the app sees every
// repeat as a keydown. The ramp used to climb one level per event (0.4 s at 10 Hz jumped 700 s, 1 s at
// 20 Hz 5500 s, so a short hold of FF reached the end of a 45-minute episode).
function hold(hz, ms) {
  var r = new PC.SkipRamp(), total = 0, t0 = 50000, steps = [];
  for (var t = 0; t <= ms; t += 1000 / hz) { var s = r.press(1, t0 + t); total += s; if (s) steps.push(s); }
  return { total: total, steps: steps };
}
test('skip ramp: a held key climbs by time, not by key repeats', function () {
  assert.strictEqual(PC.LEVEL_MS, 400);
  assert.strictEqual(PC.MIN_GAP_MS, 200);
  // 0.4 s at 10 Hz: 10 + 10 + 30 = 50 s (was 700 s).
  assert.strictEqual(hold(10, 400).total, 50);
  // 1 s at 20 Hz: a few minutes at most (was 5500 s).
  var oneSec = hold(20, 1000);
  assert(oneSec.total <= 240, 'one second held: ' + oneSec.total + ' s');
  assert.deepStrictEqual(oneSec.steps.slice(0, 3), [10, 10, 30]);
  // 30 Hz does not move further than 10 Hz: only one press per MIN_GAP_MS counts.
  assert(hold(30, 1000).total <= hold(10, 1000).total + 60);
  // Held long enough it still reaches 5 min steps (scanning a long film), after about 1.2 s.
  var long = hold(10, 2000);
  assert.strictEqual(long.steps[long.steps.length - 1], 300);
  assert(hold(10, 1100).steps.indexOf(300) < 0, 'not before 1.2 s');
  // Deliberate presses about 0.4 s apart still climb one level each (the intended rhythm).
  var r = new PC.SkipRamp();
  assert.deepStrictEqual([r.press(1, 0 + 1), r.press(1, 401), r.press(1, 801), r.press(1, 1201)], [10, 30, 60, 300]);
  // Faster taps (0.25 s) climb every other press.
  r.reset();
  assert.deepStrictEqual([r.press(-1, 1), r.press(-1, 251), r.press(-1, 501), r.press(-1, 751)], [10, 10, 30, 30]);
  // Ignored repeats keep the run alive: holding past the 1.5 s window does not drop back to 10 s.
  var h2 = hold(10, 3000);
  assert.strictEqual(h2.steps[h2.steps.length - 1], 300);
});

test('go to time: the first digit in a field sets the smaller fields to 00', function () {
  // 3:47, the viewer types 5 for minute 5: 5:00, not 5:47.
  var f = PC.clockFields(3 * 60 + 47);
  f = PC.typeInto(f, 1, '5', true);
  assert.deepStrictEqual(f, ['0', '5', '00']);
  assert.deepStrictEqual(PC.fieldsToSec(f[0], f[1], f[2], 600), { sec: 300 });
  // 05 (the second digit appends and does not touch seconds again)...
  f = PC.typeInto(f, 1, '7', false);
  assert.deepStrictEqual(f, ['0', '57', '00']);
  // ...then seconds typed afterwards are kept.
  f = PC.typeInto(f, 2, '3', true); f = PC.typeInto(f, 2, '0', false);
  assert.deepStrictEqual(f, ['0', '57', '30']);
  // Hours on a long video at 1:20:33: typing 2 in hours gives 2:00:00; typing 45 in minutes keeps the hour.
  var g = PC.clockFields(3600 + 20 * 60 + 33);
  assert.deepStrictEqual(PC.typeInto(g, 0, '2', true), ['2', '00', '00']);
  var m = PC.typeInto(PC.typeInto(g, 1, '4', true), 1, '5', false);
  assert.deepStrictEqual(m, ['1', '45', '00']);
  assert.deepStrictEqual(PC.fieldsToSec(m[0], m[1], m[2], 7200), { sec: 3600 + 45 * 60 });
  // Not a digit: nothing changes; the original array is not modified.
  assert.deepStrictEqual(PC.typeInto(g, 1, 'x', true), g);
  assert.deepStrictEqual(g, ['1', '20', '33']);
});
