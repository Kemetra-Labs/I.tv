/*
 * Movie Night (lane E3), the remote flow around js/core/movienight.js. Opened from Movies > Sort &
 * filter ("Movie Night"): the least intrusive existing door (nothing is added to Home or the lens
 * bar). Four plain menus, each one remote-navigable: time, mood (or a real genre), the answer, and
 * an honest empty state. The answer is a card with the reason and the real remaining length, "Or
 * this?" two alternatives, Open details, Change time or mood, and Not tonight.
 *
 * Contract (pinned by test/movienight.test.js):
 *   - optional and quiet: nothing opens by itself, nothing is saved, no toast is shown (the card
 *     says everything; a toast would be a second message for one action);
 *   - no autoplay and no forced watch: Open details goes to the title's page, where Play is the
 *     viewer's own press (an exact version for a resumable title);
 *   - nothing rotates: the proposal changes only when the viewer picks an alternative or changes
 *     the time or mood; the same inputs always give the same card;
 *   - Back steps back one menu (answer -> mood -> time) and then leaves, so it never traps;
 *   - no network and no cache here: the proposal reads the catalog and the viewer's own library, so
 *     a private session behaves the same and leaves no trace. Inside one open flow the catalog is
 *     scanned once (the snapshot serves the survey and every proposal, and is retaken only if the
 *     library changed) and the ranked answer is kept per time / mood / genre, so choosing an
 *     alternative only re-reads that list;
 *   - the card is built once and does not tick: its finish line says "If you start at HH:MM", the
 *     moment it was built for, never "now".
 */
(function (root) {
  'use strict';
  var ITV = root.ITV, UI = ITV.ui, t = ITV.i18n.t;

  function open(app) {
    var MN = ITV.movienight, I = ITV.i18n;
    // Flow memory only (closed with the flow, never stored): the choices made so far.
    var st = { minutes: null, mood: '', genre: '', anyMood: false, pickId: null, survey: null, scan: null, result: null };

    function inputs() {
      return { ok: app.recOk(), variantsOf: function (it) { return app.catalog.variantsOf(it); },
        prefer: function (g) { return app.lib.versionFor(g); }, lang: I.current(),
        minutes: st.minutes || 0, mood: st.mood, genre: st.genre, limit: MN.LIMIT_DEFAULT };
    }
    function words() {
      return { i18n: I, now: Date.now(), clock24: app.lib.pref('clock24') !== false, lang: I.current(), minutes: st.minutes || 0,
        mood: st.mood, genre: st.genre, titleOf: ITV.dom && ITV.dom.title ? ITV.dom.title : null };
    }
    function later(fn) { setTimeout(fn, 0); }
    function withScan(snap) { var o = inputs(); o.scan = snap; return o; }
    // One scan of the catalog per menu session (valid for this catalog array and library revision).
    function snapshot() {
      var items = app.catalog.kinds.movie;
      if (!MN.fresh(st.scan, items, app.lib)) { st.scan = MN.scan(items, app.lib, inputs()); st.survey = null; st.result = null; }
      return st.scan;
    }
    // The ranked answer for the current time / mood / genre, kept while those are unchanged.
    function ranked() {
      var snap = snapshot(), key = (st.minutes || 0) + '|' + st.mood + '|' + st.genre;
      if (!st.result || st.result.key !== key) st.result = { key: key, r: MN.propose(app.catalog.kinds.movie, app.lib, withScan(snap)) };
      return st.result.r;
    }

    function timeStep() {
      var items = MN.TIMES.concat([0]).map(function (m) { return { label: t('mn.time.' + m), value: m, active: st.minutes === m }; });
      UI.menu({ title: t('mn.timeTitle'), items: items, tag: 'movienight-time', focus: st.minutes != null ? undefined : 3,
        onPick: function (it) { st.minutes = it.value; later(moodStep); } });
    }

    function moodStep() {
      var snap = snapshot();
      if (!st.survey) st.survey = MN.survey(app.catalog.kinds.movie, app.lib, withScan(snap));
      var sv = st.survey;
      var items = MN.MOODS.map(function (m) {
        return { label: t('mn.mood.' + m) + '  (' + I.formatCount(sv.moods[m]) + ')', value: m, active: st.mood === m && !st.genre };
      });
      items.push({ label: t('mn.anyMood'), value: 'any', active: st.anyMood && !st.mood && !st.genre }); // a first visit marks nothing
      if (sv.genres.length) items.push({ label: t('mn.pickGenre'), value: 'genre', active: !!st.genre });
      var chosen = !!(st.mood || st.genre || st.anyMood);
      UI.menu({ title: t('mn.moodTitle'), text: t('mn.moodNote'), items: items, tag: 'movienight-mood', focus: chosen ? undefined : 0,
        onPick: function (it) {
          if (it.value === 'genre') { later(genreStep); return; }
          st.mood = it.value === 'any' ? '' : it.value; st.anyMood = it.value === 'any'; st.genre = ''; st.pickId = null;
          later(resultStep);
        },
        onClose: function () { later(timeStep); } });
    }

    function genreStep() {
      var items = st.survey.genres.map(function (g) {
        return { label: g.tag + '  (' + I.formatCount(g.count) + ')', value: g.tag, active: st.genre === g.tag };
      });
      UI.menu({ title: t('mn.genreTitle'), items: items, tag: 'movienight-genre',
        onPick: function (it) { st.mood = ''; st.anyMood = false; st.genre = it.value; st.pickId = null; later(resultStep); },
        onClose: function () { later(moodStep); } });
    }

    function resultStep() {
      var r = ranked(), w = words();
      if (r.empty) {
        UI.menu({ title: t('mn.entry'), text: MN.emptyText(r, w), tag: 'movienight-empty',
          items: [{ label: t('mn.change'), value: 'change' }, { label: t('mn.close'), value: 'close' }],
          onPick: function (it) { if (it.value === 'change') later(timeStep); },
          onClose: function () { later(moodStep); } });
        return;
      }
      var main = r.ranked[0], i;
      if (st.pickId != null) for (i = 0; i < r.ranked.length; i++) if (String(r.ranked[i].item.id) === String(st.pickId)) main = r.ranked[i];
      var alts = r.ranked.filter(function (e) { return e !== main; }).slice(0, 2);
      var d = MN.describe(main, w);
      var items = [{ label: t('mn.open'), value: 'open' }];
      alts.forEach(function (a) { items.push({ label: t('decision.orThis') + ' ' + MN.describe(a, w).alt, value: 'alt', entry: a }); });
      items.push({ label: t('mn.change'), value: 'change' }, { label: t('mn.close'), value: 'close' });
      UI.menu({ title: d.title, text: d.lines.join('\n'), items: items, focus: 0, tag: 'movienight-result',
        onPick: function (it) {
          // The details page of the exact version proposed (the one started, for a resumable title), not the
          // group's remembered one; Play stays the viewer's press.
          if (it.value === 'open') app.openItem(main.item, { exact: true });
          else if (it.value === 'alt') { st.pickId = it.entry.item.id; later(resultStep); }
          else if (it.value === 'change') later(timeStep);
        },
        onClose: function () { later(moodStep); } });
    }

    // Nothing to propose at all (no movies, or none eligible for this profile): say so at once instead
    // of walking the viewer through two menus to an empty card.
    var first = snapshot();
    if (!first.counts.eligible) {
      UI.menu({ title: t('mn.entry'), text: MN.emptyText({ empty: first.counts.movies ? 'none' : 'catalog' }, words()), tag: 'movienight-empty',
        items: [{ label: t('mn.close'), value: 'close' }], focus: 0 });
      return;
    }
    timeStep();
  }

  ITV.movieNightUI = { open: open };
})(this);
