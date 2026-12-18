/*
 * Focus stays visible (no DOM): which slice of a button row / column is shown so the
 * chosen button is always inside its container.
 *
 * UI.Buttons used to draw every button and let the overflow run off the container:
 * a series with more than about five seasons sent the focus below the seasons
 * column, and a film with eight actions sent it past the detail buttons' edge.
 * On a TV an invisible focus looks like a dead app. The player had its own slide
 * for its controls row; this is that idea generalised into the component, on both
 * axes (a horizontal row of actions, the vertical seasons column).
 *
 * The caller measures the buttons in flow coordinates (start edge = 0, growing in
 * reading order, so Arabic RTL rows measure the same as LTR ones) and this picks
 * the visible window [lo, hi]. Buttons outside it are not drawn; the ones inside
 * reflow to the container's start, so the chosen one lands inside the box with
 * its focus ring. The window only moves when the choice leaves it (hovering with
 * the Magic Remote never scrolls), and it slides back to the first button when
 * the choice returns there or everything fits again.
 *
 * more(win, n) is the position signal that goes with the window: how many buttons
 * are cut off before it and after it, so the component can mark each cut edge
 * ("‹ +2" / "+3 ›") instead of leaving the viewer to guess that more exist.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  // pos / sizes: each button's start and size along the axis, pos[0] = 0.
  // limit: how much of the axis the container shows. focus: the chosen index.
  // lo: the previous window's first index (the window is sticky).
  // Returns { lo, hi }: draw lo..hi, hide the rest. focus is always inside,
  // unless the button alone is wider than the container: then it is shown
  // start-aligned on its own, so at least its start and ring are visible.
  function windowSlice(pos, sizes, limit, focus, lo) {
    var n = pos.length;
    if (!n) return { lo: 0, hi: -1 };
    focus = Math.max(0, Math.min(n - 1, focus || 0));
    if (!(limit > 0) || pos[n - 1] + sizes[n - 1] <= limit) return { lo: 0, hi: n - 1 };
    lo = Math.max(0, Math.min(focus, lo || 0));
    // The choice moved past the window's end: hide the fewest from the start
    // that bring it inside (it lands at the window's far edge).
    while (lo < focus && pos[focus] + sizes[focus] - pos[lo] > limit) lo++;
    var hi = focus;
    while (hi + 1 < n && pos[hi + 1] + sizes[hi + 1] - pos[lo] <= limit) hi++;
    // Room to spare (the list shrank, or the choice came back): pull earlier
    // buttons back in rather than leave a gap at the start side.
    while (lo > 0 && pos[hi] + sizes[hi] - pos[lo - 1] <= limit) {
      lo--;
      while (hi + 1 < n && pos[hi + 1] + sizes[hi + 1] - pos[lo] <= limit) hi++;
    }
    return { lo: lo, hi: hi };
  }

  // Buttons hidden on each side of the window: { before, after }, both >= 0.
  // An empty or whole-list window has nothing cut off on either side.
  function more(win, n) {
    if (!win || !(n > 0) || win.hi < win.lo) return { before: 0, after: 0 };
    return { before: Math.max(0, win.lo), after: Math.max(0, n - 1 - win.hi) };
  }

  // L3 visual check: the cut-edge chip ("‹ +2") sits over the row's edge, so a window that runs
  // to that edge put the chip over a button's label ("Fast forward" read "ast forward"). When
  // the row is cut at all, the window is taken from limit - 2 * room, which leaves room for a
  // chip at either edge; room 0 (or a row that fits) gives windowSlice's window unchanged.
  // A focused button wider than limit - 2 * room would not fit beside the room: then the window
  // is windowSlice's, unchanged, so the button is never pushed past the edge by a margin.
  // A window that did reserve the room says so (room: the amount); the caller steps the first
  // drawn button in by it only then.
  function windowWithRoom(pos, sizes, limit, focus, lo, room) {
    var win = windowSlice(pos, sizes, limit, focus, lo), n = pos.length;
    if (!(room > 0) || (win.lo === 0 && win.hi === n - 1)) return win;
    var f = Math.max(0, Math.min(n - 1, focus || 0)), inner = limit - 2 * room;
    if (!(sizes[f] <= inner)) return win;
    var w = windowSlice(pos, sizes, inner, focus, lo);
    w.room = room;
    return w;
  }

  var api = { windowSlice: windowSlice, windowWithRoom: windowWithRoom, more: more };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.focusview = api; }
})(this);
