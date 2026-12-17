/*
 * Remote rhythm + chase scrolling (creative council idea 4, «إيقاع الريموت»).
 *
 * The old slide was a CSS transition (272 px / 200 ms) re-targeted before it
 * settled, so a held arrow dragged a half-finished transition behind the
 * finger. This module is the replacement model, with no DOM in it:
 *
 *   - Logical focus moves the instant a key lands (the components own that);
 *     only the visual offset chases its target, here.
 *   - Chase is exponential damping: pos += (target - pos) * (1 - e^(-dt/tau)).
 *     The step is always a fraction of the remaining distance, so the offset
 *     approaches monotonically and can never overshoot, whatever the frame
 *     rate or how often the target moves. Re-targeting just moves the goal:
 *     there is no transition queue to drain, and reversing is smooth because
 *     velocity is proportional to the remaining distance.
 *   - Rhythm reads the press cadence. Calm, deliberate presses get a heavy,
 *     cinematic tau; rapid presses / key repeat become a fast belt (small
 *     tau, so the offset rides close behind the logical focus) and the caller
 *     suppresses decorations and artwork settling until the belt stops.
 *     On release the remaining lag decays on the same curve -- a natural
 *     settle with no overshoot and no spring.
 *
 * Numbers: a calm poster step (272 px, tau 54 ms) is ~95% there in 160 ms
 * with a soft tail, like the old 200 ms ease-out but interruptible. On the
 * belt at a 70 ms repeat the steady lag is about 100 px (under half a card)
 * and the offset settles to the pixel within ~130 ms of the last press
 * (council budget: settle < 150 ms after stopping). ES5, no dependencies.
 */
(function (root) {
  'use strict';

  var CALM_TAU_MS = 54;      // one deliberate press: weighty glide, soft tail
  var QUICK_TAU_MS = 40;     // second rapid press: already hurrying
  var BELT_TAU_MIN_MS = 18;  // belt tau scales with the repeat interval...
  var BELT_TAU_MAX_MS = 34;  // ...between these bounds
  var RAPID_MS = 170;        // presses closer than this count as rapid
  var BELT_STREAK = 2;       // rapid intervals in a row before the belt starts
  var BELT_EXIT_MS = 260;    // no press for this long: the belt is over
  var SNAP_PX = 0.75;        // closer than this is settled, exactly on target
  var MAX_DT_MS = 100;       // a stalled frame never teleports the offset

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  /*
   * new Chase(pos): one visual offset (signed px) chasing a target.
   * retarget(target, tauMs) moves the goal (tau optional, keeps the last).
   * step(dtMs) advances one frame and returns the new position.
   * snap(target) lands instantly (rebuilds, pointer, Reduce motion).
   * settled() is true only exactly on target: the end is pixel-precise.
   */
  function Chase(pos) {
    this.pos = +pos || 0;
    this.target = this.pos;
    this.tau = CALM_TAU_MS;
  }
  Chase.prototype.retarget = function (target, tauMs) {
    this.target = +target || 0;
    if (tauMs > 0) this.tau = tauMs;
    if (Math.abs(this.target - this.pos) <= SNAP_PX) this.pos = this.target;
    return this.pos;
  };
  Chase.prototype.snap = function (target) {
    this.pos = this.target = +target || 0;
    return this.pos;
  };
  Chase.prototype.settled = function () { return this.pos === this.target; };
  Chase.prototype.step = function (dtMs) {
    if (this.settled()) return this.pos;
    var dt = clamp(+dtMs || 0, 0, MAX_DT_MS);
    if (dt > 0) {
      var diff = this.target - this.pos;
      this.pos += diff * (1 - Math.exp(-dt / this.tau));
      if (Math.abs(this.target - this.pos) <= SNAP_PX) this.pos = this.target;
    }
    return this.pos;
  };
  // Current speed in px/ms (signed): what a belt's steady lag is made of.
  Chase.prototype.velocity = function () { return (this.target - this.pos) / this.tau; };

  // How long an offset `diffPx` away takes to settle at this tau (the tests
  // pin the council's settle budget with it; the UI never waits on it).
  function settleMs(diffPx, tauMs) {
    var d = Math.abs(+diffPx || 0);
    if (d <= SNAP_PX) return 0;
    return Math.ceil((tauMs > 0 ? tauMs : CALM_TAU_MS) * Math.log(d / SNAP_PX));
  }

  /*
   * new Rhythm(): press cadence -> {mode, tau, belt, interval, streak}.
   * note(nowMs, dirKey) records one successful focus move; dirKey names the
   * direction ('R', 'L', 'U', 'D', ...). Changing direction resets the
   * streak: a quick correction back is a precision move, not a belt.
   * modeAt(nowMs) is 'belt' only while presses keep coming; after
   * BELT_EXIT_MS of quiet the rhythm is calm again, so decorations and the
   * hero may settle exactly once.
   */
  function Rhythm() {
    this.last = null;     // last press time (null = none yet)
    this.dir = '';
    this.streak = 0;      // rapid intervals in a row, same direction
    this.mode = 'calm';
    this.tau = CALM_TAU_MS;
  }
  Rhythm.prototype.note = function (nowMs, dirKey) {
    var now = +nowMs || 0;
    var interval = this.last == null ? 0 : now - this.last;
    if (dirKey && this.dir && dirKey !== this.dir) this.streak = 0;
    else if (interval > 0 && interval <= RAPID_MS) this.streak++;
    else this.streak = 0;
    this.last = now;
    if (dirKey) this.dir = dirKey;
    if (this.streak >= BELT_STREAK) {
      this.mode = 'belt';
      // Faster repeat, tighter chase: the lag stays a fraction of a card.
      this.tau = clamp(Math.round(interval * 0.38), BELT_TAU_MIN_MS, BELT_TAU_MAX_MS);
    } else if (this.streak === 1) {
      this.mode = 'quick';
      this.tau = QUICK_TAU_MS;
    } else {
      this.mode = 'calm';
      this.tau = CALM_TAU_MS;
    }
    return { mode: this.mode, tau: this.tau, belt: this.mode === 'belt', interval: interval, streak: this.streak };
  };
  Rhythm.prototype.modeAt = function (nowMs) {
    if (this.mode === 'belt' && (+nowMs || 0) - this.last > BELT_EXIT_MS) return 'calm';
    return this.mode;
  };
  Rhythm.prototype.beltAt = function (nowMs) { return this.modeAt(nowMs) === 'belt'; };
  Rhythm.prototype.reset = function () {
    this.last = null; this.dir = ''; this.streak = 0; this.mode = 'calm'; this.tau = CALM_TAU_MS;
  };

  var api = {
    CALM_TAU_MS: CALM_TAU_MS, QUICK_TAU_MS: QUICK_TAU_MS,
    BELT_TAU_MIN_MS: BELT_TAU_MIN_MS, BELT_TAU_MAX_MS: BELT_TAU_MAX_MS,
    RAPID_MS: RAPID_MS, BELT_STREAK: BELT_STREAK, BELT_EXIT_MS: BELT_EXIT_MS,
    SNAP_PX: SNAP_PX, MAX_DT_MS: MAX_DT_MS,
    Chase: Chase, Rhythm: Rhythm, settleMs: settleMs
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.rhythm = api; }
})(this);
