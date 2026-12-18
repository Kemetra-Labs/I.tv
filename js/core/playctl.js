/*
 * Player controls logic (no DOM): the fast-forward / rewind skip ramp, the "Go to time" fields and
 * their validation, and previous / next episode across seasons. Used by js/ui/screen-player.js and
 * components.js (time dialog); pure functions so they run in Node tests.
 *
 * Seeking only: no playbackRate tricks. TV pipelines (webOS media pipeline, Tizen AVPlay) often refuse
 * or ignore rates other than 1, so FF / RW jump by a step that grows while the viewer keeps pressing.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  // FF / RW: 10 s, then 30 s, 1 min and 5 min while presses keep coming within RAMP_WINDOW_MS of each
  // other. A pause, or the other direction, starts again at 10 s.
  // A held key auto-repeats (TV remotes send 10-30 keydowns a second, and the app cannot always tell a
  // repeat from a press), so the ramp is paced by time, not by event count: the step grows at most once
  // per LEVEL_MS, and presses closer than MIN_GAP_MS to the last counted one are ignored (they only keep
  // the run alive). Holding FF therefore climbs 10 s -> 30 s -> 1 min -> 5 min over about 1.2 s and moves
  // a few minutes per second, instead of jumping to the end of the video in under half a second.
  var SKIP_STEPS = [10, 30, 60, 300];
  var RAMP_WINDOW_MS = 1500, LEVEL_MS = 400, MIN_GAP_MS = 200;

  function SkipRamp(steps, windowMs, levelMs, minGapMs) {
    this.steps = steps || SKIP_STEPS;
    this.windowMs = windowMs || RAMP_WINDOW_MS;
    this.levelMs = levelMs == null ? LEVEL_MS : levelMs;
    this.minGapMs = minGapMs == null ? MIN_GAP_MS : minGapMs;
    this.reset();
  }
  // One press in direction dir (+1 forward, -1 back) at time now (ms): the step in seconds, or 0 when
  // the press is ignored (a key repeat closer than minGapMs to the last counted press).
  SkipRamp.prototype.press = function (dir, now) {
    dir = dir < 0 ? -1 : 1;
    // The clock went backwards (a TV that corrects its time, a resumed app): the old run is meaningless, and
    // "closer than minGapMs" would otherwise ignore every press until the clock caught up.
    if (now < this.last) this.reset();
    var run = dir === this.dir && now - this.last <= this.windowMs;
    if (run && now - this.counted < this.minGapMs) { this.last = now; return 0; }
    if (!run) { this.level = 0; this.levelAt = now; }
    else if (this.level < this.steps.length - 1 && now - this.levelAt >= this.levelMs) { this.level++; this.levelAt = now; }
    this.dir = dir; this.last = now; this.counted = now;
    return this.steps[this.level];
  };
  SkipRamp.prototype.reset = function () { this.level = -1; this.dir = 0; this.last = this.counted = this.levelAt = -Infinity; };

  // "+30 s", "−5 min" (units come from the caller's strings).
  function skipParts(step) {
    return step >= 60 && step % 60 === 0 ? { n: step / 60, unit: 'min' } : { n: step, unit: 's' };
  }

  /* ---------- Go to time ---------- */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  // Seconds -> ['h', 'mm', 'ss'] strings for the dialog's fields.
  function clockFields(sec) {
    sec = Math.max(0, Math.floor(+sec || 0));
    return [String(Math.floor(sec / 3600)), pad2(Math.floor((sec % 3600) / 60)), pad2(sec % 60)];
  }
  // A digit typed into a field: the first digit after the field gets focus replaces it, later ones
  // append (two digits at most; a third starts again from that digit).
  function typeDigit(field, digit, fresh) {
    field = String(field || ''); digit = String(digit);
    if (!/^\d$/.test(digit)) return field;
    if (fresh || field.length >= 2) return digit;
    return field === '0' ? digit : field + digit;
  }
  // A digit typed into field fi of fields ([h, mm, ss]): a new copy. The first digit typed into a field
  // also sets the smaller fields after it to 00, so "go to minute 5" from 3:47 lands on 5:00, not 5:47
  // (and hours typed from 1:20:33 give h:00:00). Seconds typed afterwards are kept.
  function typeInto(fields, fi, digit, fresh) {
    var out = fields.slice();
    if (!/^\d$/.test(String(digit))) return out;
    out[fi] = typeDigit(out[fi], digit, fresh);
    if (fresh) for (var j = fi + 1; j < out.length; j++) out[j] = '00';
    return out;
  }
  // Fields (strings) -> {sec} or {error: 'field' | 'range' | 'empty'}. dur 0 = unknown length.
  function fieldsToSec(h, m, s, dur) {
    var H = toInt(h), M = toInt(m), S = toInt(s);
    if (H == null || M == null || S == null) return { error: 'empty' };
    if (M > 59 || S > 59) return { error: 'field' };
    var sec = H * 3600 + M * 60 + S;
    return checkTime(sec, dur);
  }
  function toInt(v) {
    v = String(v == null ? '' : v);
    if (v === '') return 0;
    return /^\d{1,3}$/.test(v) ? parseInt(v, 10) : null;
  }
  // A target must fall inside the video: 0 <= sec < dur (a few seconds before the end at most, so the
  // jump does not land on "ended" and skip to the next episode).
  var END_MARGIN = 3;
  function checkTime(sec, dur) {
    if (!(sec >= 0) || !isFinite(sec)) return { error: 'empty' };
    if (dur > 0 && sec > Math.max(0, dur - END_MARGIN)) return { error: 'range' };
    return { sec: Math.floor(sec) };
  }
  // Where a skip of step seconds from base (the pending target, or the position) lands, in direction dir. The target
  // stays inside the video (END_MARGIN before the end, like Go to time) and a skip never moves against its direction:
  // a forward skip from inside the last END_MARGIN seconds (or in a clip shorter than the margin) stays where it is
  // instead of jumping back, and an unknown length (dur 0) never moves forward at all (nothing to measure it against).
  function seekTarget(base, dir, step, dur) {
    base = +base; if (!isFinite(base) || base < 0) base = 0;
    step = +step; if (!isFinite(step) || step < 0) step = 0;
    dur = +dur;
    if (dir < 0) return Math.max(0, base - step);
    var max = dur > 0 && isFinite(dur) ? Math.max(0, dur - END_MARGIN) : base;
    return Math.max(base, Math.min(base + step, max));
  }

  // Typed text: "45" (minutes), "1:30" (minutes:seconds), "1:02:03" (hours:minutes:seconds).
  function parseClock(text, dur) {
    var parts = String(text == null ? '' : text).replace(/\s+/g, '').split(/[:.]/);
    if (!parts.length || parts.length > 3) return { error: 'empty' };
    for (var i = 0; i < parts.length; i++) if (!/^\d{1,3}$/.test(parts[i])) return { error: 'empty' };
    if (parts.length === 1) {
      var mins = parseInt(parts[0], 10);
      return checkTime(mins * 60, dur);
    }
    if (parts.length === 2) {
      if (parseInt(parts[1], 10) > 59) return { error: 'field' };
      return checkTime(parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10), dur);
    }
    return fieldsToSec(parts[0], parts[1], parts[2], dur);
  }

  /* ---------- previous / next episode ---------- */
  // Flat ordered list (season, then episode, as catalog.episodesOf gives it): the episode dir steps
  // away from epId, crossing season boundaries; null at either end or when epId is not in the list.
  function adjacentEpisode(episodes, epId, dir) {
    if (!episodes || !dir) return null;
    for (var i = 0; i < episodes.length; i++) if (episodes[i] && episodes[i].id === epId) {
      var j = i + (dir < 0 ? -1 : 1);
      return j >= 0 && j < episodes.length ? episodes[j] : null;
    }
    return null;
  }
  // Index of the season holding epId in series.seasons, or -1.
  function seasonIndexOf(seasons, epId) {
    seasons = seasons || [];
    for (var s = 0; s < seasons.length; s++) {
      var eps = seasons[s].episodes || [];
      for (var e = 0; e < eps.length; e++) if (eps[e].id === epId) return s;
    }
    return -1;
  }

  // The buffering percentage the player shows (real-TV fix R1). Defined, not estimated: with {pct} (a platform that reports its
  // own progress, AVPlay) that number; with {ahead} (HTML5: seconds buffered ahead of the position) the share of a
  // BUFFER_TARGET_SEC-second target, rounded to 5 %, never 100 while still buffering (100 means playing). No report (null,
  // NaN, a negative) gives -1: the player then says "Buffering" with no number, it never invents one.
  var BUFFER_TARGET_SEC = 10;
  function bufferPercent(info, targetSec) {
    if (!info || typeof info !== 'object') return -1;
    var n;
    if (typeof info.pct === 'number' && isFinite(info.pct) && info.pct >= 0) n = Math.round(info.pct);
    else if (typeof info.ahead === 'number' && isFinite(info.ahead) && info.ahead >= 0) {
      var tgt = typeof targetSec === 'number' && targetSec > 0 ? targetSec : BUFFER_TARGET_SEC;
      n = Math.round(100 * info.ahead / tgt / 5) * 5;
    } else return -1;
    return Math.max(0, Math.min(99, n));
  }

  var api = { BUFFER_TARGET_SEC: BUFFER_TARGET_SEC, bufferPercent: bufferPercent, SKIP_STEPS: SKIP_STEPS, RAMP_WINDOW_MS: RAMP_WINDOW_MS, LEVEL_MS: LEVEL_MS, MIN_GAP_MS: MIN_GAP_MS, SkipRamp: SkipRamp, skipParts: skipParts,
    seekTarget: seekTarget, clockFields: clockFields, typeDigit: typeDigit, typeInto: typeInto, fieldsToSec: fieldsToSec, checkTime: checkTime, parseClock: parseClock,
    END_MARGIN: END_MARGIN, adjacentEpisode: adjacentEpisode, seasonIndexOf: seasonIndexOf };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.playctl = api; }
})(this);
