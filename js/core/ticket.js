/*
 * Tonight's ticket (creative council idea 5): the commitment answers on a detail page, in one
 * glance, from data already on the TV. Pure logic, no DOM, no network: the detail screen hands
 * in the title's duration / episode list, the viewer's progress and watched flags, the quality
 * and language labels parsed from the provider title, the local clock and the i18n table, and
 * gets back display rows (or null when there is nothing honest to say).
 *
 * Honesty rules, enforced here and pinned by test/ticket.test.js:
 *   - A number with no source is omitted, never invented: no duration -> no finish time and no
 *     remaining time; a series whose episodes carry no durations at all shows the episode count
 *     only.
 *   - An estimate is marked "about" (نحو): missing episode durations estimated from the median
 *     known episode of the same series, a multi-episode total (it assumes back-to-back viewing
 *     with no breaks), and the half-hour rounding of the hours figure.
 *   - The finish time is the local wall clock (the TV's own timezone, DST included, because it
 *     is plain Date arithmetic), rounded up to the next minute, with a tomorrow / in-N-days
 *     note when it lands on another calendar day. It assumes starting now; the label says so.
 *   - Remaining minutes round up, so "38 min left" never promises less time than is left.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;

  function posNum(v) {
    v = +v;
    return isFinite(v) && v > 0 ? v : 0;
  }

  // "23:42" in 24-hour (the app clock's own format), or "11:42 PM" / "11:42 مساءً" when the
  // viewer's clock24 preference is off. Local getters only: the TV's timezone decides.
  function clockText(ms, clock24, I) {
    var d = new Date(ms), h = d.getHours(), m = U.pad2(d.getMinutes());
    if (clock24) return U.pad2(h) + ':' + m;
    var h12 = h % 12 || 12;
    return h12 + ':' + m + ' ' + I.t(h < 12 ? 'ticket.am' : 'ticket.pm');
  }

  // Whole calendar days from the local date of `nowMs` to the local date of `thenMs`
  // (0 = tonight, 1 = tomorrow). Built from local year/month/day, so a DST jump inside the
  // span still counts calendar days, not 24-hour blocks.
  function dayOffset(nowMs, thenMs) {
    var a = new Date(nowMs), b = new Date(thenMs);
    var da = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
    var db = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime();
    return Math.round((db - da) / 86400000);
  }

  // Finish display for starting now and watching `remainingSec` without a break: the clock
  // text (rounded up to the minute, so it never reads earlier than the real end) plus the
  // day note when the end is not tonight.
  function finishAt(nowMs, remainingSec, clock24, I) {
    var endMs = nowMs + remainingSec * 1000;
    var shownMs = Math.ceil(endMs / 60000) * 60000;
    var days = dayOffset(nowMs, shownMs);
    var note = '';
    if (days === 1) note = I.t('ticket.tomorrow');
    else if (days > 1) note = I.plural('ticket.daysLater', days);
    return { text: clockText(shownMs, clock24, I), note: note, days: days, endMs: endMs };
  }

  // A span as the ticket says it: minutes under an hour and a half, else hours rounded to the
  // nearest half (the council's "نحو 4 ساعات ونصف"). Arabic half forms are their own strings:
  // ساعة ونصف / ساعتان ونصف / 4 ساعات ونصف do not follow the integer plural of the whole part.
  function spanText(sec, approx, I) {
    var min = Math.ceil(sec / 60), text;
    if (min < 90 && min !== 60) text = I.plural('ticket.minutes', min); // exactly an hour says so
    else {
      var half = Math.round(min / 30) / 2, whole = Math.floor(half);
      if (half === whole) text = I.plural('ticket.hours', whole);
      else if (whole === 1) text = I.t('ticket.hoursHalfOne');
      else if (whole === 2) text = I.t('ticket.hoursHalfTwo');
      else {
        var form = I.pluralForm ? I.pluralForm(whole) : 'other';
        text = I.t(form === 'few' ? 'ticket.hoursHalf' : form === 'many' ? 'ticket.hoursHalfMany' : 'ticket.hoursHalfOther', { n: whole });
      }
      if (half !== min / 60) approx = true; // the half-hour rounding itself is an estimate
    }
    return approx ? I.t('ticket.approx', { v: text }) : text;
  }

  function median(list) {
    if (!list.length) return 0;
    var s = list.slice().sort(function (a, b) { return a - b; }), mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  // "4K · Arabic" from the labels the detail screen resolved; more than two languages are
  // counted, not listed, so the stub never wraps into a paragraph. '' when neither is known.
  function versionText(quality, languages) {
    var parts = [];
    if (quality) parts.push(quality);
    var langs = (languages || []).filter(function (l) { return !!l; });
    if (langs.length > 2) parts.push(langs[0], langs[1] + ' +' + (langs.length - 2));
    else langs.forEach(function (l) { parts.push(l); });
    return parts.join(' \u00B7 ');
  }

  /*
   * build({
   *   kind: 'movie' | 'series', now: ms, clock24: bool, i18n: ITV.i18n,
   *   quality: '4K' | '', languages: ['Arabic', ...],
   *   durationSec, progress: {pos, dur} | null,            // movie
   *   episodes: [{duration, watched, progress}],           // series, in order
   *   target: {label: 'S2 E3', resume: bool, pos: sec, started: bool} | null
   * }) -> { rows: [{key, label, value, sub, big}], remainingSec, estimated } | null
   *
   * Rows, in reading order: finish, remaining, version, resume/next. A row with no source is
   * left out; a ticket with only the version row is not a ticket and returns null.
   */
  function build(o) {
    o = o || {};
    var I = o.i18n, now = +o.now;
    if (!I || !isFinite(now)) return null;
    var rows = [], remainingSec = 0, estimated = false, haveRemaining = false;

    if (o.kind === 'movie') {
      var p = o.progress || null, pos = p ? posNum(p.pos) : 0, pdur = p ? posNum(p.dur) : 0;
      // The played duration is the real one; the provider's is the fallback before any play.
      var dur = pdur || posNum(o.durationSec);
      if (dur && dur > pos) { remainingSec = dur - pos; haveRemaining = true; }
      if (haveRemaining) {
        var fin = finishAt(now, remainingSec, o.clock24, I);
        rows.push({ key: 'finish', label: I.t('ticket.finish'), value: fin.text, sub: fin.note, big: true });
        rows.push({ key: 'remaining', label: I.t('ticket.remaining'),
          value: I.plural('ticket.minutes', Math.ceil(remainingSec / 60)), sub: '', big: false });
      }
      var ver = versionText(o.quality, o.languages);
      if (ver) rows.push({ key: 'version', label: '', value: ver, sub: '', big: false }); // 4K · Arabic needs no label
      if (pos) rows.push({ key: 'resume', label: I.t('ticket.resume'),
        value: U.formatDuration(pos), sub: '', big: false });
    } else if (o.kind === 'series') {
      var eps = o.episodes || [], left = 0, missing = 0, known = [], sum = 0, i, ep, epDur, epPos;
      for (i = 0; i < eps.length; i++) {
        ep = eps[i] || {};
        epDur = posNum(ep.duration) || (ep.progress ? posNum(ep.progress.dur) : 0);
        if (epDur) known.push(epDur);
        if (ep.watched) continue;
        left++;
        epPos = ep.progress ? posNum(ep.progress.pos) : 0;
        if (epDur && epDur > epPos) sum += epDur - epPos;
        else if (epDur && !epPos) sum += epDur;
        else if (epDur) { /* started and effectively at the end: nothing measurable left */ }
        else missing++;
      }
      if (left > 0) {
        var med = median(known);
        if (missing && med) { sum += missing * med; estimated = true; }
        // Back-to-back with no breaks is itself an assumption once more than one episode is left.
        if (left > 1) estimated = true;
        if (sum > 0 && (!missing || med)) { remainingSec = sum; haveRemaining = true; }
        if (haveRemaining) {
          var sfin = finishAt(now, remainingSec, o.clock24, I);
          var sub = [estimated ? I.t('ticket.approxWord') : '', sfin.note].filter(Boolean).join(' \u00B7 ');
          rows.push({ key: 'finish', label: I.t('ticket.finishRest'), value: sfin.text, sub: sub, big: true });
        }
        rows.push({ key: 'remaining', label: I.t('ticket.remaining'),
          value: I.plural('ticket.episodesLeft', left),
          sub: haveRemaining ? spanText(remainingSec, estimated, I) : '', big: false });
      }
      var sver = versionText(o.quality, o.languages);
      if (sver) rows.push({ key: 'version', label: '', value: sver, sub: '', big: false });
      var tg = o.target;
      if (tg && tg.label && tg.started) {
        var tpos = posNum(tg.pos);
        rows.push({ key: tg.resume && tpos ? 'resume' : 'next',
          label: I.t(tg.resume && tpos ? 'ticket.resume' : 'ticket.next'),
          value: tg.label + (tg.resume && tpos ? ' \u00B7 ' + U.formatDuration(tpos) : ''), sub: '', big: false });
      }
    } else return null;

    var commitment = rows.some(function (r) { return r.key !== 'version'; });
    if (!commitment) return null;
    return { rows: rows, remainingSec: haveRemaining ? remainingSec : 0, estimated: estimated };
  }

  var api = { build: build, clockText: clockText, dayOffset: dayOffset, finishAt: finishAt,
    spanText: spanText, versionText: versionText };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.ticket = api; }
})(this);
