/*
 * Auto quality decisions (no DOM, no timers): when a stream that has a known lighter copy
 * should step down to it, and when it should climb back. The engine (js/player/engine.js)
 * feeds it buffering episodes and stable-playing periods and performs the switch; this
 * module only decides, so every safeguard is unit-testable with a fake clock.
 *
 * What can actually be switched: the provider gives I.tv one URL per channel / title, and
 * neither the HTML5 <video> pipeline (webOS) nor AVPlay (Tizen) exposes the renditions
 * inside an HLS master playlist to the app — the TV picks those itself. So auto quality
 * here switches between separate copies whose quality is known from the catalog: a live
 * station's other channels (js/core/channels.js) and a film's quality versions
 * (js/core/catalog.js). A copy of unknown quality is never an auto step: the app cannot
 * claim it is lighter. With no known lighter copy, nothing happens (the engine's retries
 * and backup sources work exactly as before).
 *
 * The owner's safeguards, by construction:
 *   - One hiccup never steps down: STALLS buffering episodes inside WINDOW_MS are needed.
 *   - It climbs back by itself: STABLE_MS of continuous playing steps up one level,
 *     repeated until the level the viewer started at (the ceiling — never above it).
 *     A level that failed again after a climb waits twice as long next time (capped),
 *     so it cannot flap, but it is never parked on the low level.
 *   - A floor (default HD): auto never goes below it. When the evidence is strong at the
 *     floor and a lighter copy exists, it says so once per play instead of switching.
 *   - A manual choice always wins: pinning a quality (or switching source by hand)
 *     turns auto off for that play until the viewer picks Auto again.
 *   - Every change is reported (the engine emits 'quality'; the app toasts it and the
 *     player OSD names the current quality). Nothing changes in silence.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  var STALLS = 3;          // buffering episodes needed before a step down
  var WINDOW_MS = 60000;   // ...inside this window (spread-out hiccups do not count)
  var STABLE_MS = 30000;   // continuous playing before one step back up
  var MAX_STABLE_MS = 120000; // cap for the doubled wait after a failed climb
  var COOLDOWN_MS = 30000; // shortest gap between two auto steps down (one connection:
                           // every switch is a new provider connection, so no bursts)
  var DEFAULT_FLOOR = 2;   // HD: auto does not go to SD unless the viewer lowers the floor

  function num(v, dflt, lo, hi) {
    v = Number(v);
    if (!isFinite(v)) return dflt;
    return v < lo ? lo : v > hi ? hi : v;
  }
  function level(v) { v = Math.round(Number(v) || 0); return v >= 1 && v <= 4 ? v : 0; }

  /*
   * new Controller({levels, idx, ceilingQ, floor, auto, manual,
   *                 stalls, windowMs, stableMs, cooldownMs})
   * levels: quality (1 SD .. 4 4K, 0 unknown) per source URL index, parallel to the
   * engine's urls. idx: the source playing now. ceilingQ: the quality the viewer
   * started at (defaults to levels[idx]); auto never climbs above it.
   */
  function Controller(opts) {
    opts = opts || {};
    this.levels = (opts.levels || []).map(level);
    this.idx = Math.max(0, Math.min(this.levels.length - 1, Math.round(Number(opts.idx) || 0)));
    this.ceilingQ = level(opts.ceilingQ) || this.levels[this.idx] || 0;
    this.floor = level(opts.floor) || DEFAULT_FLOOR;
    this.auto = opts.auto !== false;
    this.manual = !!opts.manual;
    this.stallsNeeded = Math.round(num(opts.stalls, STALLS, 2, 10));
    this.windowMs = num(opts.windowMs, WINDOW_MS, 100, 600000);
    this.stableWait = num(opts.stableMs, STABLE_MS, 10, 600000);
    this.cooldownMs = num(opts.cooldownMs, COOLDOWN_MS, 0, 600000);
    this.stallAt = [];       // timestamps of recent buffering episodes
    this.lastSwitchAt = -Infinity; // last auto step down (cooldown anchor; none yet)
    this.triedUp = false;    // climbed since the last step down (a failed climb waits longer)
    this.floorNoted = false; // the floor notice is said once per play, not per stall
  }

  Controller.prototype.currentQ = function () { return this.levels[this.idx] || 0; };
  // Auto can only act on evidence about a known quality, with another known level to go to.
  Controller.prototype.active = function () {
    if (!this.auto || this.manual || !this.currentQ()) return false;
    return this.lowerIdx() >= 0 || this.higherIdx() >= 0 || this.belowFloorIdx() >= 0;
  };
  // The closest lighter copy at or above the floor (highest quality below the current).
  Controller.prototype.lowerIdx = function () {
    var cur = this.currentQ(), best = -1, bestQ = 0;
    for (var i = 0; i < this.levels.length; i++) {
      var q = this.levels[i];
      if (q && q < cur && q >= this.floor && q > bestQ) { best = i; bestQ = q; }
    }
    return best;
  };
  // A lighter copy exists but sits under the floor: auto must not take it silently.
  Controller.prototype.belowFloorIdx = function () {
    var cur = this.currentQ(), best = -1, bestQ = 0;
    for (var i = 0; i < this.levels.length; i++) {
      var q = this.levels[i];
      if (q && q < cur && q < this.floor && q > bestQ) { best = i; bestQ = q; }
    }
    return best;
  };
  // One step up: the lowest known quality above the current, never above the ceiling.
  Controller.prototype.higherIdx = function () {
    var cur = this.currentQ(), best = -1, bestQ = 99;
    for (var i = 0; i < this.levels.length; i++) {
      var q = this.levels[i];
      if (q && q > cur && q <= this.ceilingQ && q < bestQ) { best = i; bestQ = q; }
    }
    return best;
  };
  // Distinct known levels with the first source index of each, best first (the player's
  // Quality menu). Empty when fewer than two levels are known: no menu, no claim.
  Controller.prototype.choices = function () {
    var seen = {}, out = [];
    for (var i = 0; i < this.levels.length; i++) {
      var q = this.levels[i];
      if (q && !seen[q]) { seen[q] = 1; out.push({ q: q, idx: i }); }
    }
    out.sort(function (a, b) { return b.q - a.q; });
    return out.length > 1 ? out : [];
  };

  /*
   * A buffering episode started at `now`. Returns null (keep watching), or
   * {action: 'down', idx, q, fromQ} to switch, or {action: 'floor', q, fromQ} to tell
   * the viewer once that the floor is holding. Evidence is kept during the cooldown, so
   * a stream still stalling when it ends steps down on the next episode.
   */
  Controller.prototype.onStall = function (now) {
    if (!this.auto || this.manual || !this.currentQ()) return null;
    var cut = now - this.windowMs, kept = [];
    for (var i = 0; i < this.stallAt.length; i++) if (this.stallAt[i] > cut) kept.push(this.stallAt[i]);
    kept.push(now);
    this.stallAt = kept;
    if (kept.length < this.stallsNeeded) return null;
    if (now - this.lastSwitchAt < this.cooldownMs) return null;
    var idx = this.lowerIdx();
    if (idx >= 0) return { action: 'down', idx: idx, q: this.levels[idx], fromQ: this.currentQ() };
    if (this.belowFloorIdx() >= 0 && !this.floorNoted) {
      this.floorNoted = true;
      return { action: 'floor', q: this.currentQ(), fromQ: this.currentQ() };
    }
    return null;
  };

  // stableWait ms of continuous playing have passed (the engine owns the timer and
  // cancels it on any buffering / pause, so this is only called on real stability).
  Controller.prototype.onStable = function () {
    if (!this.auto || this.manual) return null;
    var idx = this.higherIdx();
    if (idx < 0) return null;
    return { action: 'up', idx: idx, q: this.levels[idx], fromQ: this.currentQ() };
  };
  Controller.prototype.stableMs = function () { return this.stableWait; };

  // The engine performed an auto switch: fresh evidence is needed for the next step.
  Controller.prototype.applied = function (idx, now, dir) {
    this.idx = idx;
    this.stallAt = [];
    if (dir === 'down') {
      this.lastSwitchAt = now;
      // The climb back failed: wait longer before trying again (never forever).
      if (this.triedUp) this.stableWait = Math.min(MAX_STABLE_MS, this.stableWait * 2);
      this.triedUp = false;
    } else if (dir === 'up') this.triedUp = true;
  };

  // The engine could not pay for the switch (the play's connection budget is spent):
  // drop the stall evidence, so a single later hiccup cannot step down on evidence
  // gathered before a stable period. Nothing else changes — no cooldown, no level move.
  Controller.prototype.noteBlocked = function () { this.stallAt = []; };
  // The viewer pinned a quality (or switched source by hand): auto is off for this play.
  Controller.prototype.setManual = function (idx) {
    this.manual = true;
    if (idx != null && idx >= 0 && idx < this.levels.length) this.idx = idx;
    this.stallAt = [];
  };
  // The viewer picked Auto again: climb back toward at least the original ceiling.
  Controller.prototype.setAuto = function () {
    this.manual = false;
    this.auto = true;
    if (this.currentQ() > this.ceilingQ) this.ceilingQ = this.currentQ();
    this.stallAt = [];
    this.floorNoted = false;
    this.lastSwitchAt = -Infinity; // a fresh choice may act at once
  };
  // A switch the controller did not decide (error fallback to a backup source): stay in
  // sync, drop the stall evidence, and never climb back above a level that just failed.
  Controller.prototype.noteExternal = function (idx) {
    if (idx == null || idx < 0 || idx >= this.levels.length) return;
    this.idx = idx;
    this.stallAt = [];
    var q = this.currentQ();
    if (q && q < this.ceilingQ) this.ceilingQ = q;
  };
  // Back to a known source by the viewer's own action (retry): sync without lowering
  // the ceiling the way a failure does.
  Controller.prototype.resetTo = function (idx) {
    if (idx == null || idx < 0 || idx >= this.levels.length) return;
    this.idx = idx;
    this.stallAt = [];
  };
  // For suspend/restore: everything needed to resume the same decisions.
  Controller.prototype.snapshot = function () {
    return { levels: this.levels.slice(), idx: this.idx, ceilingQ: this.ceilingQ, floor: this.floor,
      auto: this.auto, manual: this.manual };
  };

  /*
   * The quality ladder of a film from its version group: only versions that are the same
   * film in the same language tags and codec (an auto switch must never change the dub
   * or land on a codec the TV refused), one copy per quality level, best first. The
   * chosen version keeps its place; its own backup URLs follow it (unknown quality, so
   * error fallback reaches them before a lighter version, and auto never picks them).
   * Returns {urls, levels, items, startIdx} or null when there is no real ladder
   * (chosen quality unknown, or no other level): the caller then plays as before.
   */
  function sig(v) {
    var lang = (v._lang || []).slice().sort().join(',');
    return (v._codec || '') + '|' + lang;
  }
  function movieLadder(item, versions) {
    if (!item || !item.url || !level(item._q) || !versions || versions.length < 2) return null;
    var want = sig(item), byQ = {}, qs = [], sawItem = false;
    for (var i = 0; i < versions.length; i++) {
      var v = versions[i], q = level(v && v._q);
      if (v === item) sawItem = true;
      if (!v || !v.url || !q || sig(v) !== want) continue;
      if (!byQ[q] || v === item) { if (!byQ[q]) qs.push(q); byQ[q] = v; }
    }
    // The chosen version itself must be in the list (a filtered-out copy must never be
    // silently replaced by another version of the same level).
    if (!sawItem || qs.length < 2 || byQ[level(item._q)] !== item) return null;
    qs.sort(function (a, b) { return b - a; });
    var urls = [], levels = [], items = [], startIdx = 0;
    for (var j = 0; j < qs.length; j++) {
      var it = byQ[qs[j]];
      if (it === item) startIdx = urls.length;
      urls.push(it.url); levels.push(qs[j]); items.push(it);
      if (it === item) {
        var alts = item.alts || [];
        for (var k = 0; k < alts.length; k++) if (alts[k] && urls.indexOf(alts[k]) < 0) {
          urls.push(alts[k]); levels.push(0); items.push(item);
        }
      }
    }
    return { urls: urls, levels: levels, items: items, startIdx: startIdx };
  }

  var api = { Controller: Controller, movieLadder: movieLadder, STALLS: STALLS, WINDOW_MS: WINDOW_MS,
    STABLE_MS: STABLE_MS, MAX_STABLE_MS: MAX_STABLE_MS, COOLDOWN_MS: COOLDOWN_MS, DEFAULT_FLOOR: DEFAULT_FLOOR };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.autoq = api; }
})(this);
