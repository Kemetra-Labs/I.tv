// Focus stays visible: the window UI.Buttons draws so the chosen button is always inside its
// container (js/core/focusview.js). The geometry is measured in flow coordinates, so a row, the
// vertical seasons column and an Arabic RTL row all run the same numbers; the wiring checks pin
// the measuring and hiding in components.js and the removal of the player's own slide.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var FV = require('../js/core/focusview.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }

// Buttons of the given sizes with a fixed gap, in flow coordinates (pos[0] = 0).
function layout(sizes, gap) {
  var pos = [], at = 0;
  sizes.forEach(function (s) { pos.push(at); at += s + gap; });
  return pos;
}
// Walk the focus through `steps`, feeding each window's lo back in (the sticky window),
// and return the windows seen.
function walk(pos, sizes, limit, steps) {
  var lo = 0, out = [];
  steps.forEach(function (i) {
    var w = FV.windowSlice(pos, sizes, limit, i, lo);
    lo = w.lo;
    assert(w.lo <= i && i <= w.hi, 'focus ' + i + ' inside window ' + w.lo + '..' + w.hi);
    assert(pos[w.hi] + sizes[w.hi] - pos[w.lo] <= limit, 'window ' + w.lo + '..' + w.hi + ' fits');
    out.push(w);
  });
  return out;
}

test('long seasons column: focus stays visible from the sixth season down, and back up', function () {
  // Series page seasons: 64px buttons, 12px gaps, a 448px column (css/app.css), 8px ring margin.
  var sizes = [], i;
  for (i = 0; i < 12; i++) sizes.push(64);
  var pos = layout(sizes, 12), limit = 448 - 8;
  var down = walk(pos, sizes, limit, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepStrictEqual(down[0], { lo: 0, hi: 4 }); // five seasons fit
  assert.deepStrictEqual(down[4], { lo: 0, hi: 4 }); // the fifth still needs no move
  assert.deepStrictEqual(down[5], { lo: 1, hi: 5 }); // the sixth used to leave the screen
  assert.deepStrictEqual(down[11], { lo: 7, hi: 11 });
  // Back up: the window is sticky until the focus leaves it, then follows.
  var up = walk(pos, sizes, limit, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
  assert.deepStrictEqual(up[0], { lo: 7, hi: 11 });
  assert.deepStrictEqual(up[4], { lo: 7, hi: 11 }); // focus 7 is still drawn, nothing moves
  assert.deepStrictEqual(up[5], { lo: 6, hi: 10 });
  assert.deepStrictEqual(up[11], { lo: 0, hi: 4 }); // back at the first season, window reset
});

test('a late season chosen on entry starts inside the window, not below it', function () {
  var sizes = [], i;
  for (i = 0; i < 12; i++) sizes.push(64);
  var pos = layout(sizes, 12);
  // renderSeasons sets the index after set(): the first render must already show season 9.
  assert.deepStrictEqual(FV.windowSlice(pos, sizes, 440, 8, 0), { lo: 4, hi: 8 });
  assert.deepStrictEqual(FV.windowSlice(pos, sizes, 440, 11, 0), { lo: 7, hi: 11 });
});

test('more detail actions than fit: the last one is reachable and the first comes back', function () {
  // A film with resume, restart, watched, versions, My List, favorite, collections, more-like:
  // eight actions in the 1370px beside the poster (css/app.css .detail-buttons), 14px gaps.
  var sizes = [340, 220, 260, 180, 200, 240, 300, 280];
  var pos = layout(sizes, 14), limit = 1370 - 8;
  var right = walk(pos, sizes, limit, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepStrictEqual(right[0], { lo: 0, hi: 4 });
  assert.deepStrictEqual(right[7], { lo: 3, hi: 7 });
  var back = walk(pos, sizes, limit, [7, 6, 5, 4, 3, 2, 1, 0]);
  assert.deepStrictEqual(back[7], { lo: 0, hi: 4 }); // returning to Play restores the start
});

test('Arabic RTL measures in flow coordinates: the same window as the mirrored LTR row', function () {
  // Physical offsets of an RTL row inside a 1000px container: buttons run right to left, so
  // button 0 is at the right edge. components.js converts from the first button's right edge.
  var sizes = [300, 300, 300, 300], gap = 20, span = 1000;
  var pos = layout(sizes, gap);
  var rtlPos = sizes.map(function (s, i) { return span - (span - pos[i]); }); // first right edge minus this right edge
  assert.deepStrictEqual(rtlPos, pos);
  var w = walk(rtlPos, sizes, span - 8, [0, 1, 2, 3, 2, 1, 0]);
  assert.deepStrictEqual(w[3], { lo: 1, hi: 3 });
  assert.deepStrictEqual(w[6], { lo: 0, hi: 2 });
  var comp = read('js/ui/components.js');
  assert(comp.indexOf('(els[0].offsetLeft + els[0].offsetWidth) - (b.offsetLeft + b.offsetWidth)') >= 0, 'RTL flow conversion in components.js');
  assert(comp.indexOf('b.offsetTop - els[0].offsetTop') >= 0, 'column axis in components.js');
});

test('the window only moves when the focus leaves it; everything fitting resets it', function () {
  var sizes = [200, 200, 200, 200, 200, 200], pos = layout(sizes, 0);
  // Hover / small moves inside the window never scroll it (Magic Remote).
  assert.deepStrictEqual(FV.windowSlice(pos, sizes, 600, 4, 2), { lo: 2, hi: 4 });
  assert.deepStrictEqual(FV.windowSlice(pos, sizes, 600, 3, 2), { lo: 2, hi: 4 });
  // The list shrank (a control went away): earlier buttons are pulled back, no start gap.
  assert.deepStrictEqual(FV.windowSlice(pos, sizes, 1000, 5, 2), { lo: 1, hi: 5 });
  // Everything fits again: the whole row, whatever the previous window was.
  assert.deepStrictEqual(FV.windowSlice(pos, sizes, 1200, 5, 3), { lo: 0, hi: 5 });
  // Not laid out yet, empty, and a button wider than its container.
  assert.deepStrictEqual(FV.windowSlice(pos, sizes, 0, 3, 0), { lo: 0, hi: 5 });
  assert.deepStrictEqual(FV.windowSlice([], [], 600, 0, 0), { lo: 0, hi: -1 });
  assert.deepStrictEqual(FV.windowSlice([0, 500], [480, 700], 600, 1, 0), { lo: 1, hi: 1 });
});

test('more: the cut-edge counts say how many buttons lie beyond each side', function () {
  // Twelve seasons, five drawn: at the top only the far edge is cut, in the middle both are.
  assert.deepStrictEqual(FV.more({ lo: 0, hi: 4 }, 12), { before: 0, after: 7 });
  assert.deepStrictEqual(FV.more({ lo: 4, hi: 8 }, 12), { before: 4, after: 3 });
  assert.deepStrictEqual(FV.more({ lo: 7, hi: 11 }, 12), { before: 7, after: 0 });
  // Everything fits, a single button, and the empty window: nothing to mark.
  assert.deepStrictEqual(FV.more({ lo: 0, hi: 3 }, 4), { before: 0, after: 0 });
  assert.deepStrictEqual(FV.more({ lo: 0, hi: 0 }, 1), { before: 0, after: 0 });
  assert.deepStrictEqual(FV.more({ lo: 0, hi: -1 }, 0), { before: 0, after: 0 });
  // The counts always add up with the drawn window.
  var sizes = [340, 220, 260, 180, 200, 240, 300, 280], pos = layout(sizes, 14);
  for (var i = 0; i < sizes.length; i++) {
    var w = FV.windowSlice(pos, sizes, 1362, i, 0), m = FV.more(w, sizes.length);
    assert.strictEqual(m.before + (w.hi - w.lo + 1) + m.after, sizes.length);
  }
});

test('wiring: Buttons windows itself, the player slide is gone, focusview loads first', function () {
  var comp = read('js/ui/components.js'), player = read('js/ui/screen-player.js'), html = read('index.html');
  assert(comp.indexOf('ITV.focusview.windowSlice') >= 0);
  assert(comp.indexOf("els[k].style.display = 'none'") >= 0);
  assert(/Buttons\.prototype\.keepInView/.test(comp));
  assert(player.indexOf('keepFocusedInView') < 0 && player.indexOf('btnShift') < 0,
    'the player no longer slides its own row');
  assert(html.indexOf('js/core/focusview.js') >= 0);
  assert(html.indexOf('js/core/focusview.js') < html.indexOf('js/ui/components.js'));
});

test('wiring: cut edges are marked, and measuring ignores the focus scale', function () {
  var comp = read('js/ui/components.js'), css = read('css/app.css');
  assert(comp.indexOf('ITV.focusview.more(win, els.length)') >= 0, 'counts come from focusview');
  assert(/Buttons\.prototype\.moreMark/.test(comp));
  assert(comp.indexOf("'btn-more btn-more-'") >= 0);
  assert(comp.indexOf('▲') >= 0 && comp.indexOf('▼') >= 0, 'the seasons column marks up / down');
  // Offset reads, not a rect per button: the focused button's scale cannot move the window,
  // and only the container and the first button are rect-measured (for the start padding).
  assert(comp.indexOf('b.offsetWidth') >= 0 && comp.indexOf('b.offsetHeight') >= 0);
  assert.strictEqual((comp.match(/getBoundingClientRect\(\)/g) || []).length, 2,
    'two rect reads in components.js: the container and the first button');
  // The chip overlays the edge corner, takes no pointer, and stays in the declared palette.
  assert(/\.btn-more \{[^}]*position: absolute/.test(css));
  assert(/\.btn-more \{[^}]*pointer-events: none/.test(css));
  assert(/\.btn-more \{[^}]*font-size: 24px/.test(css), 'the 24px floor');
  assert(/\[dir=rtl\] \.btn-more-start \{[^}]*right: 0/.test(css), 'Arabic marks the physical edges');
  assert(/\.theme-midnight \.btn-more/.test(css) && /\.theme-contrast \.btn-more/.test(css),
    'the chip follows the themes');
  assert(/\.scr-detail\.cinema \.btn-more/.test(css) && /\.scr-player\.cinema \.btn-more/.test(css),
    'cinema dims the chip with the unfocused buttons');
});

// L3 visual check (test/e2e/visual.js review): the cut-edge chip covered the label of the button at
// that edge ("‹ +2" over "Fast forward" in English, "+1" over "Stream info" in Arabic), because the
// window ran right up to the edge the chip sits on.
test('L3: a cut row keeps room for a chip at both edges; a row that fits is unchanged', function () {
  // The player's row at 1920 px: about 1710 px of buttons room, 10 controls.
  var sizes = [160, 180, 250, 190, 190, 140, 170, 150, 200, 140], pos = layout(sizes, 18), limit = 1650, room = 96;
  var lo = 0;
  for (var i = 0; i < sizes.length; i++) {
    var w = FV.windowWithRoom(pos, sizes, limit, i, lo, room), m = FV.more(w, sizes.length);
    lo = w.lo;
    assert(w.lo <= i && i <= w.hi, 'focus ' + i + ' inside ' + w.lo + '..' + w.hi);
    var span = pos[w.hi] + sizes[w.hi] - pos[w.lo];
    // The first drawn button steps in by room when the start is cut; the end chip needs room after the span.
    assert((m.before ? room : 0) + span + (m.after ? room : 0) <= limit, 'focus ' + i + ': chips clear of the buttons');
    assert.strictEqual(w.room, room, 'focus ' + i + ': the room was kept');
  }
  var fits = [100, 120, 90], fp = layout(fits, 10);
  assert.deepStrictEqual(FV.windowWithRoom(fp, fits, 1000, 2, 0, room), FV.windowSlice(fp, fits, 1000, 2, 0));
  assert.deepStrictEqual(FV.windowWithRoom(pos, sizes, limit, 3, 0, 0), FV.windowSlice(pos, sizes, limit, 3, 0), 'room 0 is the old window');
  // A button wider than the room left is still shown on its own (focus stays visible).
  var w1 = FV.windowWithRoom([0, 300], [250, 250], 300, 1, 0, 96);
  assert(w1.lo <= 1 && 1 <= w1.hi);
});

test('L3 review: a focused button wider than limit - 2 * room gets the plain window and no margin, so it fits', function () {
  var room = 96, limit = 300, sizes = [250, 250, 250], pos = layout(sizes, 10);
  for (var f = 0; f < sizes.length; f++) {
    var w = FV.windowWithRoom(pos, sizes, limit, f, 0, room), m = FV.more(w, sizes.length);
    assert.deepStrictEqual(w, FV.windowSlice(pos, sizes, limit, f, 0), 'focus ' + f + ': windowSlice unchanged');
    assert(w.lo <= f && f <= w.hi, 'focus ' + f + ' inside');
    // The margin components.js applies: room only when the window reserved it and the start is cut.
    var margin = w.room && m.before ? w.room : 0, span = pos[w.hi] + sizes[w.hi] - pos[w.lo];
    assert(margin + span <= limit, 'focus ' + f + ': margin ' + margin + ' + span ' + span + ' <= ' + limit);
    assert(margin + (pos[f] - pos[w.lo]) + sizes[f] <= limit, 'focus ' + f + ': the focused button ends inside');
  }
});

test('L3 wiring: rows use the roomy window and step the first button in from a cut start edge', function () {
  var comp = read('js/ui/components.js');
  assert(comp.indexOf('ITV.focusview.windowWithRoom(pos, sizes, limit, this.i, this.winLo, MORE_ROOM)') >= 0);
  assert(/win\.room && more\.before && els\[win\.lo\]\) els\[win\.lo\]\.style\[rtl\(\) \? 'marginRight' : 'marginLeft'\] = MORE_ROOM/.test(comp));
});
