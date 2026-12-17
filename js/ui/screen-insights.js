/*
 * My Entertainment Insights (lane E2, Settings > Personal > My Entertainment Insights): an optional, private view
 * of the viewing this TV observed for the ACTIVE profile only (js/core/insights.js). One list, remote-navigable:
 * the two controls come first (Count my viewing on / off, Delete this profile's insights), then the report.
 *
 * Contract (pinned by test/insights-screen.test.js):
 *   - shown even when off (that is where it is turned on); off by default; nothing here is shown on Home or on any
 *     other screen, and nothing is exported, shared or sent;
 *   - every number says what it covers: "Counted since <date>. Earlier viewing is not included." comes first, days
 *     with counting off read "not counted", the up / down / same verdict compares the 7 COMPLETE days to
 *     yesterday with the 7 before and only when both were fully counted (today is never compared), unknown stays unknown and an empty state says so;
 *   - what it lists is re-checked against the profile now: a title or channel that is gone, hidden, adult or not
 *     allowed for a Kids profile is not named (its time is one "gone or hidden" line);
 *   - Back leaves to Settings (a key this screen does not use is left to the app); the delete asks first.
 */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, I18N = ITV.i18n, t = I18N.t;
  var INS = ITV.insights;

  function ltr(s) { return '\u202A' + s + '\u202C'; }
  function dateOf(key) { return ltr(key.slice(0, 4) + '-' + key.slice(4, 6) + '-' + key.slice(6, 8)); }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  // Minutes read as minutes, an hour or more as hours and minutes; under a minute says so.
  function dur(sec) {
    if (!(sec > 0)) return I18N.plural('ins.min', 0);
    var m = Math.round(sec / 60);
    if (m < 1) return t('ins.lessMin');
    if (m < 60) return I18N.plural('ins.min', m);
    var h = Math.floor(m / 60), r = m % 60;
    return r ? t('ins.hm', { h: h, m: r }) : t('ins.h', { h: h });
  }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // The summary for the active profile, with this profile's own gates (the same ones the rest of the app uses).
  function summaryFor(app, now) {
    var cat = app.catalog, kids = app.isKids(), ok = app.recOk(), lib = app.lib;
    function allowed(it) { return !!it && ok(it) && !INS.isAdult(it); }
    function classify(id) {
      var it = cat.get(id);
      if (it) return !allowed(it) ? '' : it.kind === 'movie' ? 'movie' : it.kind === 'episode' ? 'episode' : 'other';
      var ident = lib.data.ident, rec = ident && own(ident, id) ? ident[id] : null;
      if (rec && rec.k === 'e') {
        var series = rec.r ? cat.get(rec.r) : null;
        if (series ? !allowed(series) : kids) return '';
        return 'episode';
      }
      if (kids) return ''; // a title that cannot be checked is not shown to a Kids profile
      return rec && rec.k === 'm' ? 'movie' : 'other';
    }
    return INS.summary(lib.insights(), now, { kids: kids, catalog: { live: cat.kinds.live, movie: cat.kinds.movie, series: cat.kinds.series }, ok: allowed,
      titleOf: function (it) { return D.title ? D.title(it) : it.title; }, watched: lib.data.watched, classify: classify });
  }

  // The rows of the screen: pure of the DOM, so a test can read them. Each is {label, value, note, info, wide, head, action}.
  function rows(app, actions) {
    var L = app.lib, on = L.insightsOn(), now = Date.now(), out = [], i;
    var s = summaryFor(app, now);
    out.push({ label: t('ins.toggle'), value: on ? t('common.on') : t('common.off'), note: t('ins.toggleNote'), action: actions.toggle });
    out.push({ label: t('ins.delete'), action: actions.remove });
    function note(text) { out.push({ label: text, info: true, wide: true }); }
    if (s.state === 'clock') { note(t('ins.clockUnset')); return out; }
    if (s.state === 'off') { note(t('ins.offIntro')); note(t('ins.scope')); note(t('ins.retention', { k: I18N.plural('ins.days', INS.RETAIN_DAYS) })); return out; }
    var cv = s.coverage;
    if (cv.since) note(t('ins.since', { d: dateOf(cv.since) }));
    if (cv.off) note(t('ins.offSince', { d: dateOf(cv.off) }));
    else if (cv.offUnknown) note(t('ins.offUnknown'));
    if (cv.gaps) note(t('ins.gapsNote'));
    if (app.isKids()) note(t('ins.kids'));
    note(t('ins.scope'));
    if (s.state === 'empty') { note(t('ins.emptyOn')); note(t('ins.retention', { k: I18N.plural('ins.days', INS.RETAIN_DAYS) })); return out; }

    var w = s.week, c = s.complete;
    out.push({ label: t('ins.week'), value: dur(w.total), note: t('ins.kinds', { l: dur(w.live), m: dur(w.movie), e: dur(w.episode) }) + (cv.weekCounted ? '' : '  ·  ' + t('ins.notFull')), info: true, wide: true });
    var trend = s.trend === 'up' ? t('ins.trendUp', { d: dur(s.deltaSec) }) : s.trend === 'down' ? t('ins.trendDown', { d: dur(s.deltaSec) })
      : s.trend === 'same' ? t('ins.trendSame') : t('ins.trendUnknown');
    out.push({ label: t('ins.cur'), value: c.currentCounted ? dur(c.current.total) : t('ins.notFull'), note: trend, info: true, wide: true });
    out.push({ label: t('ins.prev'), value: c.previousCounted ? dur(c.previous.total) : t('ins.notFull'), info: true });
    out.push({ label: t('ins.perDay'), info: true, head: true });
    for (i = 0; i < s.days.length; i++) out.push({ label: dateOf(s.days[i].key), value: s.days[i].sec === null ? t('ins.notCounted') : dur(s.days[i].sec), info: true });

    function list(head, headNote, items, valueOf) {
      out.push({ label: head, note: headNote || '', info: true, head: true, wide: true });
      if (!items.length) { out.push({ label: t('ins.listNone'), info: true }); return; }
      for (var j = 0; j < items.length; j++) out.push({ label: items[j].name, value: dur(items[j].sec), info: true });
    }
    list(t('ins.genres'), t('ins.genresNote'), s.genres.map(function (g) { return { name: cap(g.name), sec: g.sec }; }));
    list(t('ins.channels'), '', s.channels);
    list(t('ins.titles'), '', s.titles);
    if (s.otherSec > 0) out.push({ label: t('ins.other'), value: dur(s.otherSec), info: true, wide: true });
    if (s.finished) {
      // Only days when counting was on are included, so the label says from when (never "last 30 days" over a shorter coverage).
      var fin = s.finished;
      out.push({ label: fin.counted && !fin.full ? t('ins.finishedSince', { d: dateOf(fin.from) }) : t('ins.finished'), note: fin.counted ? t('ins.finishedNote') : '', info: true, head: true, wide: true });
      if (!fin.counted) out.push({ label: t('ins.finishedNone'), info: true, wide: true });
      else {
        out.push({ label: t('ins.filmsDone'), value: I18N.formatCount(fin.movies), info: true });
        out.push({ label: t('ins.epsDone'), value: I18N.formatCount(fin.episodes), info: true });
        if (fin.other) out.push({ label: t('ins.otherDone'), value: I18N.formatCount(fin.other), info: true });
      }
    }
    note(t('ins.retention', { k: I18N.plural('ins.days', INS.RETAIN_DAYS) }));
    return out;
  }

  ITV.screens = ITV.screens || {};
  ITV.screens.insights = function (app) {
    var el = D.h('div', 'scr scr-settings scr-insights');
    el.appendChild(D.h('div', 'browse-title', t('ins.title')));
    var rowsEl = D.h('div', 'set-rows');
    el.appendChild(rowsEl);
    el.appendChild(D.hintsFor('insights'));

    function toggle() {
      var turningOn = !app.lib.insightsOn(), now = Date.now();
      if (turningOn && !INS.clockOk(now)) { app.toast(t('ins.clockUnset'), 6000); return; }
      app.lib.setInsightsOn(turningOn, now);
      app.toast(t(turningOn ? 'ins.turnedOn' : 'ins.turnedOff'), 5000);
      refill();
    }
    function remove() {
      UI.confirm(t('ins.deleteConfirm'), function () {
        app.lib.resetInsights(Date.now());
        app.toast(t('ins.deleted'));
        refill();
      }, t('common.remove'), { safe: true });
    }
    var list = new UI.VList(rowsEl, {
      rowH: 140, height: 860,
      render: function (r) {
        var e = D.h('div', 'set-row' + (r.info ? ' info' : '') + (r.wide || r.value == null ? ' wide' : '') + (r.head ? ' head' : ''));
        e.appendChild(D.dirAuto(D.h('span', 'set-label', r.label), r.label));
        if (r.value != null && r.value !== '') e.appendChild(D.dirAuto(D.h('span', 'set-value', String(r.value)), String(r.value)));
        if (r.note) e.appendChild(D.dirAuto(D.h('div', 'set-note', r.note), r.note));
        return e;
      },
      onSelect: function (r) { if (r.action) r.action(); }
    });
    function refill(keep) { list.setItems(rows(app, { toggle: toggle, remove: remove }), keep == null ? list.i : keep); }

    return {
      el: el,
      enter: function (p, isBack) {
        app.lib.pruneInsights(Date.now()); // the retention bound is applied whenever the screen opens
        refill(isBack ? list.i : 0);
        list.setFocused(true);
      },
      focus: function () { list.setFocused(true); },
      blur: function () { list.setFocused(false); },
      // Back (and any key this screen does not use) goes to the app: nothing here can trap the remote.
      key: function (k) {
        if (list.key(k)) return true;
        return k === 'LEFT' || k === 'RIGHT' || k === 'UP' || k === 'DOWN';
      },
      click: function (tg) { return list.click(tg); },
      rows: function () { return list.items; }
    };
  };
  ITV.insightsUI = { rows: rows, summaryFor: summaryFor, dur: dur };
})(this);
