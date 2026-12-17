/*
 * My teams & programmes (lane I1): a personal daily guide built from the names the viewer follows (js/core/sportsguide.js).
 * Reached from the last row of the Sports screen and from Settings > Personal. One list, remote-navigable: the day
 * (today / tomorrow), the names the viewer follows, then rows grouped as on now / up next / later (or tomorrow) and,
 * apart, the matches the app is not sure about.
 *
 * Contract (pinned by test/sports-guide-screen.test.js):
 *   - optional and quiet: nothing opens by itself, nothing is fetched or scheduled here, no preview stream; Watch now
 *     opens the channel through app.play (the ordinary live path, one stream);
 *   - only programmes that are really in the loaded guide, on channels this profile can play now (visible, not hidden /
 *     adult-gated / Kids-blocked, source still present, account not reported ended, banned or disabled); an empty day, a guide that has ended
 *     and a guide that is not loaded each say so; nothing says a programme will be available later;
 *   - a reminder is the existing reminder (app.lib), set once per programme whichever duplicate channel carries it,
 *     never over the library's own limit; "Not what I follow" and "Yes, this is it" are the viewer's corrections;
 *   - in a private session the names and corrections cannot be changed (nothing is stored);
 *   - external text (programme titles, channel names, the viewer's names) is only ever set as text;
 *   - Back is never trapped: a key this screen does not use goes to the app; the focus, the day and the scroll
 *     position are kept when the viewer returns from the player or from a programme.
 */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, U = ITV.util, I18N = ITV.i18n, t = I18N.t;
  var SG = ITV.sportsguide;

  function ltr(s) { return '\u202A' + s + '\u202C'; }
  // A moment on the viewer's own clock: the time when it is today, with the date otherwise.
  function when(ms, now) {
    var d = new Date(ms), n = new Date(now), same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    return ltr((same ? '' : d.getDate() + '/' + (d.getMonth() + 1) + ' ') + U.formatTime(ms));
  }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function later(fn) { setTimeout(fn, 0); }

  // The Xtream account of a source reported as ended, banned or disabled (the last answer the Subscription Center already holds;
  // nothing is requested). Any doubt (no answer, an old one, an unset clock, an error) counts as playable.
  function accountEnded(app, src) {
    try {
      if (!src || src.type !== 'xtream' || !app.subState) return false;
      var rec = app.subState().s[src.id];
      if (!rec) return false;
      var d = ITV.subscription.describe(src, rec, { now: Date.now(), online: true });
      if (d.check.kind !== 'done' || d.check.stale || d.clock !== 'ok') return false;
      return d.status.kind === 'expired' || d.status.kind === 'banned' || d.status.kind === 'disabled' || (d.expiry.kind === 'date' && d.expiry.state === 'ended');
    } catch (e) { return false; }
  }
  // Channels this profile can play now: visible (hidden, adult-gated and Kids-blocked ones are not in visibleLive), with an
  // address, not marked unavailable, from a source that is still there and whose account is not reported ended.
  function playable(app) {
    var out = [], list = app.visibleLive(), h = app.hidden();
    for (var i = 0; i < list.length; i++) {
      var ch = list[i];
      if (!ch || !ch.url || ch.unavailable || app.isBlocked(ch, h)) continue;
      var src = app.sourceOf(ch);
      if (!src || accountEnded(app, src)) continue;
      out.push({ ch: ch, sports: !!(ch.topics && ch.topics.indexOf('sports') >= 0) });
    }
    return out;
  }
  // The channel and source in use: the playing live channel, else the last live channel watched (only its source counts then).
  function current(app) {
    var E = app.engine, it = E && E.item, live = !!(it && it.kind === 'live' && E.state !== 'idle');
    if (!live) { var ids = app.lib.recentLiveIds(); it = ids.length ? app.catalog.get(ids[0]) : null; }
    return { channelId: live && it ? it.id : '', sourceId: it && it.sourceId ? it.sourceId : '' };
  }
  function builderFor(app, day, now) {
    var cur = current(app), g = app.guide, hideAdult = app.isKids() || !!app.lib.pref('hideAdult');
    return new SG.Builder({
      entries: app.lib.sgData(), channels: g ? playable(app) : [], now: now, day: day,
      guideEmpty: !g || g.isEmpty(),
      listOf: function (ch) { var k = g.resolve(ch); return k && own(g.programmes, k) ? { key: k, list: g.programmes[k] } : null; },
      currentChannelId: cur.channelId, currentSourceId: cur.sourceId, favorite: function (c) { return app.lib.isFavorite(c.id); },
      skip: hideAdult ? function (p) { return SG.isAdultName(p.title) || SG.isAdultName(p.category); } : null
    });
  }
  // Runs the builder in small slices (8 ms) so a big guide never freezes a key; a small one finishes before this returns.
  function run(app, day, done) {
    var now = Date.now(), b = builderFor(app, day, now), cancelled = false, timer = null, finished = false, t0 = Date.now();
    while (!finished && Date.now() - t0 < 8) finished = b.step(40);
    if (finished) { done(b.result()); return { cancel: function () {}, sync: true }; }
    (function slice() {
      if (cancelled) return;
      var s0 = Date.now(), fin = false;
      while (!fin && Date.now() - s0 < 8) fin = b.step(40);
      if (fin) { if (!cancelled) done(b.result()); return; }
      timer = setTimeout(slice, 20);
    })();
    return { cancel: function () { cancelled = true; clearTimeout(timer); }, sync: false };
  }

  /* ---------------- the rows (pure of the DOM) ---------------- */
  function confLabel(row) {
    if (row.level === 'unknown') return t('spg.c.unknown') + (row.why ? ': ' + t('spg.w.' + row.why) : '');
    return t('spg.c.' + row.level);
  }
  function reminded(app, row) { return row.start > Date.now() && SG.remindersOf(app.lib.data.reminders, row).length > 0; }
  function noteOf(app, row) {
    var parts = [], extra = row.chans.length + row.more - 1;
    parts.push(row.ch.title + (extra > 0 ? ' ' + I18N.plural('spg.chMore', extra) : ''));
    parts.push(confLabel(row));
    if (row.by.length) parts.push(row.by.join(', '));
    if (reminded(app, row)) parts.push(t('sports.reminded'));
    return parts.join('  \u00B7  ');
  }
  function rowsOf(app, st, res, acts) {
    var out = [], names = SG.count(app.lib.sgData()), now = Date.now();
    out.push({ id: 'day', label: t('spg.day'), value: st.day === 1 ? t('spg.tomorrow') : t('spg.today'), action: acts.day });
    out.push({ id: 'manage', label: t('spg.manage'), value: I18N.plural('spg.count', names), action: acts.manage });
    function note(id, text) { out.push({ id: id, label: text, info: true, wide: true }); }
    if (!res) { note('busy', t('spg.busy')); return out; }
    if (res.state === 'noprefs') note('howto', t('spg.howTo'));
    else if (res.state === 'noclock') note('noclock', t('spg.noClock'));
    else if (res.state === 'noguide') note('noguide', t('spg.noGuide'));
    else if (res.state === 'nochannels') note('nochan', t('spg.noChannels'));
    else if (res.state === 'stale') note('stale', t('spg.stale', { t: when(res.guideEnd, now) }));
    else {
      if (res.partial) note('partial', t('spg.partial', { t: when(res.guideEnd, now) }));
      if (res.state === 'empty') note('none', t('spg.none'));
      var section = '';
      var add = function (r, key) {
        if (section !== key) { section = key; out.push({ id: 'h:' + key, label: t('spg.sec.' + key), info: true, head: true, wide: key === 'maybe' ? true : undefined, note: key === 'maybe' ? t('spg.maybeNote') : '' }); }
        out.push({ id: 'r:' + r.id, label: r.title, value: U.timeRange(r.start, r.stop), note: noteOf(app, r), row: r, action: function () { acts.row(r); } });
      };
      res.rows.forEach(function (r) { add(r, r.state === 'now' ? 'now' : r.state === 'next' ? 'next' : (st.day === 1 ? 'tomorrow' : 'later')); });
      res.maybe.forEach(function (r) { add(r, 'maybe'); });
      if (res.hidden > 0) note('hidden', I18N.plural('spg.hiddenN', res.hidden));
    }
    note('scope', t('spg.scope'));
    return out;
  }

  ITV.screens = ITV.screens || {};
  ITV.screens.sportsguide = function (app) {
    var el = D.h('div', 'scr scr-settings scr-sportsguide');
    el.appendChild(D.h('div', 'browse-title', t('spg.title')));
    var rowsEl = D.h('div', 'set-rows');
    el.appendChild(rowsEl);
    el.appendChild(D.hintsFor('sportsguide'));

    var st = { day: 0, res: null, job: null, keep: { id: null, i: 0 }, seq: 0 };
    var acts = { day: toggleDay, manage: function () { manage(0); }, row: openRow };

    var list = new UI.VList(rowsEl, {
      rowH: 140, height: 860,
      render: function (r) {
        var e = D.h('div', 'set-row' + (r.info ? ' info' : '') + (r.wide || r.value == null ? ' wide' : '') + (r.head ? ' head' : ''));
        e.appendChild(D.dirAuto(D.h('span', 'set-label', r.label), r.label));
        if (r.value != null && r.value !== '') e.appendChild(D.dirAuto(D.h('span', 'set-value', String(r.value)), String(r.value)));
        if (r.note) e.appendChild(D.dirAuto(D.h('div', 'set-note', r.note), r.note));
        return e;
      },
      onFocus: function (r, i) { if (r && r.id !== 'busy') st.keep = { id: r.id, i: i }; },
      onSelect: function (r) { if (r.action) r.action(); }
    });

    function place(items) {
      var at = -1, id = st.keep.id;
      if (id) for (var i = 0; i < items.length; i++) if (items[i].id === id) { at = i; break; }
      if (at < 0) at = Math.min(st.keep.i, Math.max(0, items.length - 1));
      list.setItems(items, at);
    }
    function cancelJob() { st.seq++; if (st.job) st.job.cancel(); st.job = null; }
    // Rebuilds the day. The focused row (by id, else by place) and the day stay; a build that is not finished at once
    // shows a "looking" row meanwhile and a later build never lets an older one overwrite it.
    function recompute() {
      cancelJob();
      var seq = st.seq, finished = false;
      st.job = run(app, st.day, function (res) {
        if (seq !== st.seq) return;
        finished = true; st.res = res; st.job = null;
        place(rowsOf(app, st, res, acts));
      });
      if (!finished && seq === st.seq) { st.res = null; place(rowsOf(app, st, null, acts)); }
    }
    function toggleDay() { st.day = st.day === 1 ? 0 : 1; st.keep = { id: 'day', i: 0 }; recompute(); }

    /* ---------- one programme ---------- */
    function openRow(row) {
      var now = Date.now(), items = [], L = app.lib;
      if (row.level !== 'unknown') {
        if (row.ch && row.start <= now && row.stop > now) items.push({ label: t('live.watchNow'), value: 'watch' });
        if (row.start > now) {
          var plan = SG.planRemind(L.data.reminders, row, L.reminderCount(), ITV.library.REMINDERS_MAX, now);
          items.push({ label: plan.action === 'remove' ? t('remind.cancel') : t('remind.set'), value: 'remind' });
        }
        items.push({ label: t('spg.notMine'), value: 'no' });
      } else {
        items.push({ label: t('spg.yes'), value: 'yes' }, { label: t('spg.no'), value: 'no' });
      }
      items.push({ label: t('common.close'), value: 'close' });
      var names = row.chans.map(function (c) { return c.title; }).join(', ') + (row.more ? ' ' + I18N.plural('spg.chMore', row.more) : '');
      var text = U.timeRange(row.start, row.stop) + '  \u00B7  ' + row.ch.title + (row.chans.length > 1 ? '\n' + t('spg.alsoOn', { c: names }) : '') + '\n' + (row.desc || t('live.noDesc'));
      UI.menu({ title: row.title, text: text, items: items, focus: 0, tag: 'sportsguide-row', onPick: function (it) {
        if (it.value === 'watch') {
          // The ordinary live path: one stream, the channel list for zapping is the viewer's own visible list.
          app.play(row.ch, { context: app.visibleLive() });
        } else if (it.value === 'remind') {
          var p = SG.planRemind(L.data.reminders, row, L.reminderCount(), ITV.library.REMINDERS_MAX, Date.now());
          if (p.action === 'remove') { p.targets.forEach(function (x) { L.removeReminder(x.chId, x.start); }); app.toast(t('remind.removed')); }
          else if (p.action === 'add') { if (L.toggleReminder(p.ch, row.prog)) app.toast(t('remind.added', { t: U.formatTime(row.start) })); }
          else if (p.action === 'full') app.toast(t('spg.remindFull'));
          recompute();
        } else if (it.value === 'no' || it.value === 'yes') {
          if (L.privateSession) { app.toast(t('spg.private'), 6000); return; }
          row.keys.forEach(function (k) { if (it.value === 'no') L.sgDismiss(k); else L.sgConfirm(k); });
          app.toast(it.value === 'no' ? t('spg.hid') : t('spg.confirmedToast'));
          recompute();
        }
      } });
    }

    /* ---------- the names ---------- */
    function manage(focus) {
      var L = app.lib, d = L.sgData(), items = [{ label: t('spg.add'), value: 'add' }];
      d.e.forEach(function (e, i) {
        var c = SG.classify(e.n);
        items.push({ label: e.n + (c && c.weak ? '  \u00B7  ' + t('spg.entryWeak') : ''), value: 'entry', idx: i });
      });
      if (d.x.length + d.c.length) items.push({ label: t('spg.resetFix'), value: 'fix' });
      if (d.e.length + d.x.length + d.c.length) items.push({ label: t('spg.deleteAll'), value: 'del' });
      items.push({ label: t('common.close'), value: 'close' });
      UI.menu({ title: t('spg.manage'), text: SG.count(d) ? '' : t('spg.howTo'), items: items, focus: focus || 0, tag: 'sportsguide-manage',
        onClose: function () { recompute(); },
        onPick: function (it) {
          var at = items.indexOf(it);
          if (it.value === 'close') { recompute(); return; }
          if (it.value === 'add') { later(function () { addName(); }); return; }
          if (it.value === 'fix') { if (L.sgResetCorrections()) app.toast(t('spg.fixed')); else if (L.privateSession) app.toast(t('spg.private'), 6000); later(function () { manage(at); }); return; }
          if (it.value === 'del') {
            later(function () {
              UI.confirm(t('spg.deleteConfirm'), function () {
                if (L.sgReset()) app.toast(t('spg.deleted')); else if (L.privateSession) app.toast(t('spg.private'), 6000);
                later(function () { manage(0); });
              }, t('common.remove'), { safe: true, onNo: function () { later(function () { manage(0); }); } });
            });
            return;
          }
          if (it.value === 'entry') {
            var nm = d.e[it.idx] ? d.e[it.idx].n : '';
            later(function () {
              UI.menu({ title: nm, tag: 'sportsguide-entry', focus: 1,
                items: [{ label: t('spg.removeOne', { n: nm }), value: 'rm' }, { label: t('common.close'), value: 'close' }],
                onPick: function (x) {
                  if (x.value === 'rm') { if (L.sgRemove(it.idx)) app.toast(t('spg.removed', { n: nm })); else if (L.privateSession) app.toast(t('spg.private'), 6000); }
                  later(function () { manage(Math.min(at, items.length - 1)); });
                },
                onClose: function () { later(function () { manage(at); }); } });
            });
          }
        } });
    }
    function addName() {
      var L = app.lib;
      if (L.privateSession) { app.toast(t('spg.private'), 6000); later(function () { manage(0); }); return; }
      UI.prompt({ title: t('spg.addTitle'), note: t('spg.addNote'), maxLen: SG.NAME_MAX,
        onDone: function (name) {
          var r = L.sgAdd(name);
          if (r.ok) app.toast(t(r.weak ? 'spg.addedWeak' : 'spg.added', { n: r.entry.n }), r.weak ? 7000 : 3000);
          else if (r.reason === 'dup') app.toast(t('spg.dup'));
          else if (r.reason === 'full') app.toast(I18N.plural('spg.max', SG.MAX_ENTRIES));
          else if (r.reason === 'private') app.toast(t('spg.private'), 6000);
          later(function () { manage(0); });
        },
        onCancel: function () { later(function () { manage(0); }); } });
    }

    return {
      el: el,
      enter: function (p, isBack) {
        if (!isBack) { st.day = 0; st.keep = { id: null, i: 0 }; }
        recompute();
        list.setFocused(true);
      },
      leave: function () { cancelJob(); },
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
  ITV.sportsguideUI = { rows: rowsOf, playable: playable, current: current, when: when };
})(this);
