/* Welcome (first run), source form, and Settings. */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, U = ITV.util, I18N = ITV.i18n, t = I18N.t;

  function setLanguage(app, lang) {
    app.lib.setPref('lang', lang);
    // Strings are built when screens are created, so reload to apply everywhere.
    app.lib.flush();
    root.location.reload();
  }

  /* ---------------- Welcome ---------------- */
  ITV.screens.welcome = function (app) {
    var el = D.h('div', 'scr scr-welcome');
    var box = D.h('div', 'welcome-box');
    var brand = D.h('div', 'welcome-brand'); brand.appendChild(ITV.brand.img('full', 'welcome-logo'));
    box.appendChild(brand);
    box.appendChild(D.h('div', 'welcome-title', t('setup.welcome')));
    box.appendChild(D.h('div', 'welcome-intro', t('setup.intro')));
    var actions = D.h('div', 'welcome-actions');
    box.appendChild(actions);
    var langEl = D.h('div', 'welcome-lang');
    box.appendChild(langEl);
    el.appendChild(box);
    var list = new UI.VList(actions, {
      rowH: 96, visible: 3,
      render: function (it) { return D.h('div', 'welcome-action', it.label); },
      onSelect: function (it) { it.action(); }
    });
    var langs = new UI.Buttons(langEl);
    var zone = 'list';
    function setZone(z) { zone = z; list.setFocused(z === 'list'); langs.setFocused(z === 'lang'); }
    return {
      el: el,
      enter: function () {
        list.setItems([
          { label: t('setup.addM3u'), action: function () { app.go('source', { type: 'm3u' }); } },
          { label: t('setup.addXtream'), action: function () { app.go('source', { type: 'xtream' }); } },
          { label: t('setup.demo'), action: function () {
            var v = ITV.sources.validate({ type: 'demo' });
            app.sources.push(v.source); app.saveSources();
            app.refresh({}, function () { app.goHomeFromSetup(); });
          } }
        ]);
        langs.set([{ label: 'English', action: function () { setLanguage(app, 'en'); } }, { label: 'العربية', action: function () { setLanguage(app, 'ar'); } }]);
        langs.i = I18N.current() === 'ar' ? 1 : 0;
        setZone('list');
      },
      key: function (k) {
        if (k === 'BACK') return false; // Back on first run offers to exit
        if (zone === 'list') { if (k === 'DOWN' && list.i === list.items.length - 1) { setZone('lang'); return true; } return list.key(k) || true; }
        if (k === 'UP') { setZone('list'); return true; }
        if (k === 'BACK') return false;
        return langs.key(k) || true;
      },
      click: function (tg) { var n = tg; while (n && n !== el) { if (n === actions) { setZone('list'); return list.click(tg); } if (n === langEl) { setZone('lang'); return langs.click(tg); } n = n.parentNode; } }
    };
  };

  /* ---------------- Source form (native inputs open the TV's on-screen keyboard) ---------------- */
  ITV.screens.source = function (app) {
    var el = D.h('div', 'scr scr-form');
    var panel = D.h('div', 'form-panel');
    el.appendChild(panel);
    var fields = [], focus = 0, editing = null, typing = false, busy = false;

    function field(label, id, type, value) {
      var wrap = D.h('div', 'form-field');
      wrap.appendChild(D.h('label', 'form-label', label));
      var inp = document.createElement('input');
      inp.type = type || 'text';
      inp.className = 'form-input';
      inp.id = 'f_' + id;
      inp.value = value || '';
      inp.setAttribute('autocomplete', 'off'); inp.setAttribute('autocapitalize', 'off'); inp.setAttribute('spellcheck', 'false');
      inp.addEventListener('blur', function () { typing = false; });
      inp.addEventListener('focus', function () { typing = true; });
      wrap.appendChild(inp);
      panel.appendChild(wrap);
      fields.push({ el: inp, wrap: wrap, input: true, id: id });
      return inp;
    }
    function button(label, action, primary) {
      var b = D.h('div', 'btn' + (primary ? ' btn-primary' : ''), label);
      fields.push({ el: b, wrap: b, action: action });
      return b;
    }
    function render() {
      for (var i = 0; i < fields.length; i++) fields[i].wrap.className = fields[i].wrap.className.replace(/ focused/g, '') + (i === focus ? ' focused' : '');
    }
    function values() {
      var v = { id: editing && editing.id, type: editing ? editing.type : el.getAttribute('data-type') };
      fields.forEach(function (f) { if (f.input) v[f.id] = f.el.value; });
      if (v.type === 'xtream') v.liveFormat = el.getAttribute('data-live') || ''; // '' = Auto
      return v;
    }
    var msgEl;
    function msg(text, ok) { msgEl.textContent = text || ''; msgEl.className = 'form-msg' + (ok ? ' ok' : ''); D.dirAuto(msgEl, text || ''); }

    function test(then) {
      if (busy) return;
      var v = ITV.sources.validate(values());
      if (!v.ok) { msg(t('src.' + v.error)); return; }
      busy = true; msg(t('form.testing'), true);
      ITV.sources.test(v.source, function (r) {
        busy = false;
        if (!r.ok) { msg(I18N.srcError(r.error || 'network')); return; }
        var extra = ITV.sources.insecure(v.source) ? '  ' + t('src.insecure') : '';
        msg((r.detail && r.detail.channels ? I18N.plural('src.okChannels', r.detail.channels) : t('src.ok')) + extra, true);
        if (then) then(v.source);
      });
    }
    function save() {
      test(function (s) {
        var replaced = false;
        for (var i = 0; i < app.sources.length; i++) if (app.sources[i].id === s.id) {
          // Edited to another server / account: the saved copy belongs to the old one (the id is kept), so drop it.
          if (ITV.sources.fingerprint(app.sources[i]) !== ITV.sources.fingerprint(s)) app.cache.remove('cat.' + s.id);
          s.lastRefresh = 0; app.sources[i] = s; replaced = true;
        }
        if (!replaced) app.sources.push(s);
        app.saveSources();
        // A save is the viewer's own choice again: what the TV learned about this source's live format starts over.
        if (app.devFmt) app.devFmt.clear(ITV.sources.fingerprint(s));
        app.cache.remove('epg');
        app.refresh({}, function () { app.goHomeFromSetup(); });
      });
    }

    return {
      el: el,
      enter: function (p, isBack) {
        if (isBack) return;
        D.clear(panel); fields = []; focus = 0; editing = p.source || null;
        var type = editing ? editing.type : p.type;
        el.setAttribute('data-type', type);
        el.setAttribute('data-live', (editing && editing.liveFormat) || ''); // '' = Auto, 'm3u8' = HLS, 'ts' = MPEG-TS
        panel.appendChild(D.h('div', 'form-title', t(type === 'xtream' ? 'form.titleXtream' : 'form.titleM3u')));
        var s = editing || {};
        field(t('form.name'), 'name', 'text', s.name);
        if (type === 'xtream') {
          field(t('form.server'), 'server', 'url', s.server);
          field(t('form.user'), 'user', 'text', s.user);
          field(t('form.pass'), 'pass', 'password', s.pass);
        } else field(t('form.url'), 'url', 'url', s.url);
        field(t('form.epg'), 'epgUrl', 'url', s.epgUrl);
        var row = D.h('div', 'form-actions');
        row.appendChild(button(t('form.saveLoad'), save, true));
        row.appendChild(button(t('form.test'), function () { test(); }));
        if (type === 'xtream') {
          // Auto -> HLS -> MPEG-TS -> Auto. Auto is stored as '' and means HLS on LG webOS, MPEG-TS elsewhere (js/core/livefmt.js).
          var liveLabel = function (v) { return t('form.liveFormat') + ': ' + (v === 'm3u8' ? 'HLS (m3u8)' : v === 'ts' ? 'MPEG-TS' : t('form.liveAuto')); };
          var fmt = button(liveLabel(el.getAttribute('data-live')), function () {
            var cur = el.getAttribute('data-live'), nv = cur === 'm3u8' ? 'ts' : cur === 'ts' ? '' : 'm3u8';
            el.setAttribute('data-live', nv);
            fmt.textContent = liveLabel(nv);
          });
          row.appendChild(fmt);
        }
        row.appendChild(button(t('common.cancel'), function () { app.back(); }));
        panel.appendChild(row);
        msgEl = D.h('div', 'form-msg');
        panel.appendChild(msgEl);
        panel.appendChild(D.h('div', 'form-note', t('form.storageNote')));
        render();
      },
      leave: function () { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); },
      // While the TV keyboard is up, INFO belongs to it, not to the help panel.
      helpBlocked: function () { return typing; },
      key: function (k) {
        var cur = fields[focus];
        if (typing) {
          if (k === 'OK' || k === 'BACK') { cur.el.blur(); if (k === 'OK') { focus = Math.min(fields.length - 1, focus + 1); render(); } return true; }
          if (k === 'UP' || k === 'DOWN') { cur.el.blur(); } else return false; // let the input handle editing keys
        }
        var d = UI.hdir(k);
        if (k === 'UP' || (d < 0 && !cur.input)) { focus = Math.max(0, focus - 1); render(); return true; }
        if (k === 'DOWN' || (d > 0 && !cur.input)) { focus = Math.min(fields.length - 1, focus + 1); render(); return true; }
        if (k === 'OK') { if (cur.input) cur.el.focus(); else cur.action(); return true; }
        return k === 'LEFT' || k === 'RIGHT';
      },
      click: function (tg) {
        for (var i = 0; i < fields.length; i++) if (fields[i].el === tg || fields[i].wrap === tg) { focus = i; render(); if (!fields[i].input) fields[i].action(); return; }
      }
    };
  };

  /* ---------------- Settings ---------------- */
  // The choices live in js/core/library.js, which also checks imported settings against them.
  var AUDIO_LANGS = ITV.library.AUDIO_LANGS, SUB_LANGS = ITV.library.SUB_LANGS, REFRESH = ITV.library.REFRESH_CHOICES;
  function langName(c) { return { '': t('set.langAuto'), off: t('common.off'), ar: 'العربية', en: 'English', fr: 'Français', de: 'Deutsch', es: 'Español', tr: 'Türkçe' }[c] || c; }
  function cycle(list, v) { var i = list.indexOf(v); return list[(i + 1) % list.length]; }
  function fmtDate(ms) { if (!ms) return ''; var d = new Date(ms); return d.getFullYear() + '-' + U.pad2(d.getMonth() + 1) + '-' + U.pad2(d.getDate()) + ' ' + U.formatTime(ms); }

  ITV.screens.settings = function (app) {
    var el = D.h('div', 'scr scr-settings');
    var head = D.h('div', 'browse-title', t('nav.settings'));
    var secEl = D.h('div', 'set-sections'), rowsEl = D.h('div', 'set-rows');
    el.appendChild(head); el.appendChild(secEl); el.appendChild(rowsEl);
    // Green searches from Settings too (app dispatch); it was the one screen that never said so.
    var setHints = D.hints([['ok', t('player.hintChoose')], ['green', t('hint.search')], ['back', '']]);
    setHints.className += ' settings-hints';
    el.appendChild(setHints);
    var zone = 'sec';
    // New sections go last, so the positions of the existing ones never change.
    var returnTo = null;
    var SECTIONS = ['sources', 'playback', 'home', 'language', 'categories', 'display', 'personal', 'about', 'health', 'library', 'companion', 'experimental', 'subscription'];
    var sections = new UI.VList(secEl, {
      rowH: 84, height: 840,
      render: function (s) { return D.h('div', 'set-sec', t('set.' + s)); },
      onFocus: function () { fill(0); },
      onSelect: function () { setZone('rows'); }
    });
    var rows = new UI.VList(rowsEl, {
      rowH: 96, height: 860,
      render: function (r) {
        var e = D.h('div', 'set-row' + (r.info ? ' info' : '') + (r.brand ? ' brand' : ''));
        if (r.brand) e.appendChild(ITV.brand.img('mark', 'set-brand'));
        e.appendChild(D.dirAuto(D.h('span', 'set-label', r.label), r.label));
        if (r.value != null) e.appendChild(D.dirAuto(D.h('span', 'set-value', String(r.value)), String(r.value)));
        if (r.note) e.appendChild(D.dirAuto(D.h('div', 'set-note', r.note), r.note));
        return e;
      },
      onSelect: function (r) { if (r.action) r.action(); }
    });
    function setZone(z) { zone = z; sections.setFocused(z === 'sec'); rows.setFocused(z === 'rows'); }
    // The companion's status, pairing code and countdown change on their own: redraw while that section is shown.
    app.onCompanionChange = function () { var tp = app.top(); if (tp && tp.el === el && sections.current() === 'companion') refill(); };
    function fill(keepIdx) { rows.setItems(build(sections.current()), keepIdx); }
    function refill() { fill(rows.i); }
    function pref(k) { return app.lib.pref(k); }
    function setPref(k, v) { app.lib.setPref(k, v); refill(); }
    // Changes that could reveal hidden content wait for the parental PIN (when one is set).
    var guard = app.requirePin;
    var HOME_ROWS = [['continue', 'row.continue'], ['recentLive', 'row.recentLive'], ['favs', 'row.favorites'], ['suggest', 'row.suggest'],
      ['watchlist', 'row.watchlist'], ['collections', 'row.collections'], ['newMovies', 'row.recentMovies'], ['newSeries', 'row.recentSeries'], ['topic-sports', 'topic.sports'],
      ['topic-news', 'topic.news'], ['topic-kids', 'topic.kids'], ['movies', 'row.movies'], ['series', 'row.series'], ['live', 'row.live'],
      // Round 9 rows go last, so the existing rows keep their places.
      ['upNext', 'row.upNext'], ['chNow', 'row.channelsNow'], ['because', 'set.homeBecause'], ['unfinished', 'row.unfinished'], ['genres', 'row.genres'],
      // Round 6
      ['sportsLive', 'row.sportsLive'],
      // Creative-motion council idea 7
      ['top10', 'row.top10']];

    function newPin() { app.newPin(function () { refill(); }); }
    function pinMenu() {
      if (!app.lib.hasPin()) { newPin(); return; }
      guard(function () {
        UI.menu({ title: t('set.pin'), items: [{ label: t('set.pinChange'), value: 'change' }, { label: t('set.pinRemove'), value: 'remove' }],
          onPick: function (it) {
            if (it.value === 'change') setTimeout(newPin, 0);
            else { app.lib.setPin(''); app.toast(t('pin.removed')); refill(); }
          } });
      });
    }

    function build(sec) {
      var L = app.lib, out = [];
      if (sec === 'sources') {
        app.sources.forEach(function (s) {
          var st = app.status[s.id] || {};
          var stateTxt = st.ok ? I18N.plural('common.items', st.count) : st.fromCache ? t('src.cached', { d: fmtDate(st.cachedAt) }) : st.error && st.error !== 'none' ? I18N.srcError(st.error) : '';
          var notes = [s.lastRefresh ? t('set.lastRefresh', { d: fmtDate(s.lastRefresh) }) : t('set.never')];
          if (st.unsupported && st.unsupported.length) notes.push(t('src.partial', { k: st.unsupported.map(function (k) { return t('nav.' + (k === 'live' ? 'live' : k === 'movie' ? 'movies' : 'series')); }).join(', ') }));
          if (st.info && st.info.expDate) notes.push('⏳ ' + fmtDate(st.info.expDate));
          if (ITV.sources.insecure(s) && s.type !== 'demo') notes.push(t('src.insecure'));
          out.push({ label: s.name + '  ·  ' + (s.type === 'xtream' ? 'Xtream' : s.type === 'demo' ? 'Demo' : 'M3U'), value: stateTxt, note: notes.join('   '), action: function () { sourceMenu(s); } });
        });
        out.push({ label: '+ ' + t('set.addSource'), action: function () { guard(function () {
          UI.menu({ title: t('set.addSource'), items: [{ label: t('setup.addM3u'), value: 'm3u' }, { label: t('setup.addXtream'), value: 'xtream' }],
            onPick: function (it) { app.go('source', { type: it.value }); } });
        }); } });
        if (app.sources.length) out.push({ label: '↻ ' + t('set.refreshAll'), action: function () { app.refresh({ forceGuide: true }, function () { refill(); }); } });
      } else if (sec === 'playback') {
        out.push({ label: t('set.startup'), value: pref('startup') === 'last' ? t('set.startLast') : t('set.startHome'), action: function () { setPref('startup', pref('startup') === 'last' ? 'home' : 'last'); } });
        out.push({ label: t('set.autoNext'), value: pref('autoNext') ? t('common.on') : t('common.off'), action: function () { setPref('autoNext', !pref('autoNext')); } });
        out.push({ label: t('set.preview'), value: pref('preview') ? t('common.on') : t('common.off'), action: function () { setPref('preview', !pref('preview')); } });
        // Live Home background (off by default; the note says why: it spends the one connection).
        out.push({ label: t('set.homeLiveBg'), value: pref('homeLiveBg') ? t('common.on') : t('common.off'), note: t('set.homeLiveBgNote'), action: function () { setPref('homeLiveBg', !pref('homeLiveBg')); } });
        out.push({ label: t('set.audioLang'), value: langName(pref('audioLang')), action: function () { setPref('audioLang', cycle(AUDIO_LANGS, pref('audioLang'))); } });
        out.push({ label: t('set.subLang'), value: langName(pref('subLang')), action: function () { setPref('subLang', cycle(SUB_LANGS, pref('subLang'))); } });
        out.push({ label: t('set.aspect'), value: t('aspect.' + pref('aspect')), action: function () { var a = cycle(ITV.library.PREF_CHOICES.aspect, pref('aspect')); app.engine.setAspect(a); setPref('aspect', a); } });
        // Auto quality: on/off plus the floor it never crosses by itself (HD by default).
        out.push({ label: t('set.autoQuality'), value: pref('autoQuality') === false ? t('common.off') : t('common.on'), note: t('set.autoQualityNote'), action: function () { setPref('autoQuality', pref('autoQuality') === false); } });
        out.push({ label: t('set.autoQualityFloor'), value: ITV.titles.qualityLabel([1, 2, 3].indexOf(pref('autoQualityFloor')) >= 0 ? pref('autoQualityFloor') : 2), action: function () {
          setPref('autoQualityFloor', cycle([2, 3, 1], [1, 2, 3].indexOf(pref('autoQualityFloor')) >= 0 ? pref('autoQualityFloor') : 2));
        } });
        // Source learning: backups that worked on this TV are tried first. Local, hashed, resettable.
        out.push({ label: t('set.smartSources'), value: pref('smartSources') === false ? t('common.off') : t('common.on'), note: t('set.smartSourcesNote'), action: function () { setPref('smartSources', pref('smartSources') === false); } });
        out.push({ label: t('set.smartSourcesReset'), action: function () { UI.confirm(t('set.smartSourcesReset'), function () { L.resetSourceLearning(); app.toast(t('set.smartSourcesDone')); }, null, { safe: true }); } });
        var LIB = ITV.library;
        out.push({ label: t('set.retries'), value: String(L.engineOptions().liveAttempts), note: t('set.retriesHint'), action: function () {
          setPref('liveRetries', cycle(LIB.RETRY_CHOICES, L.engineOptions().liveAttempts)); app.applyEngineOptions();
        } });
        out.push({ label: t('set.startTimeout'), value: t('set.sec', { n: L.engineOptions().startTimeoutMs / 1000 }), note: t('set.startTimeoutHint'), action: function () {
          setPref('startTimeoutSec', cycle(LIB.START_TIMEOUT_CHOICES, L.engineOptions().startTimeoutMs / 1000)); app.applyEngineOptions();
        } });
        var SUB = ITV.subs, st = SUB.style(L.data.prefs);
        [['subSize', 'set.subSize'], ['subColor', 'set.subColor'], ['subBg', 'set.subBg'], ['subPos', 'set.subPos']].forEach(function (r, i) {
          out.push({ label: t(r[1]), value: t('sub.' + st[r[0]]), note: i === 0 ? t('set.subNote') : '', action: function () {
            setPref(r[0], cycle(SUB.CHOICES[r[0]], st[r[0]])); app.applySubStyle();
          } });
        });
        out.push({ label: t('set.chnum'), value: L.channelNumberCount() ? t('set.chnumReset', { n: L.channelNumberCount() }) : t('set.chnumNone'), action: function () {
          if (L.channelNumberCount()) UI.confirm(t('set.chnum'), function () { app.resetChannelNumbers(); refill(); }, t('set.chnumReset', { n: L.channelNumberCount() }), { safe: true });
        } });
        out.push({ label: t('set.refreshEvery'), value: pref('refreshHours') ? I18N.plural('set.hours', pref('refreshHours')) : t('set.manualOnly'), action: function () { setPref('refreshHours', cycle(REFRESH, pref('refreshHours'))); } });
      } else if (sec === 'home') {
        out.push({ label: t('set.homeHint'), info: true });
        // Lane K: the time-of-day nudge (opt-in, off by default) and one list in Home's real order.
        // Selecting a row opens Show / Hide, Move up, Move down, Move to top.
        var HO = ITV.homeorder, ctxOn = !!pref('homeContext'), hasOrder = HO.parse(pref('homeOrder')).length > 0;
        var part = HO.daypart(new Date().getHours());
        out.push({ label: t('set.homeCtx'), value: ctxOn ? t('common.on') : t('common.off'),
          note: t('set.homeCtxNote') + ' ' + (ctxOn ? (hasOrder ? t('set.homeCtx.ordered') : t(HO.reasonKey(part))) : ''),
          action: function () { setPref('homeContext', !ctxOn); app.refreshScreens(); } });
        var nameOf = {};
        HOME_ROWS.forEach(function (r) { nameOf[r[0]] = r[1]; });
        var base = out.length, keys = HO.effective(pref('homeOrder'));
        keys.forEach(function (k, pos) {
          if (!nameOf[k]) return;
          out.push({ label: (pos + 1) + '. ' + t(nameOf[k]), value: L.isHomeRowHidden(k) ? t('set.hidden') : t('set.visible'),
            action: function () {
              var items = [{ label: L.isHomeRowHidden(k) ? t('set.homeShow') : t('set.homeHide'), value: 'toggle' }];
              if (pos > 0) { items.push({ label: t('set.homeUp'), value: -1 }); items.push({ label: t('set.homeTop'), value: 'top' }); }
              if (pos < keys.length - 1) items.push({ label: t('set.homeDown'), value: 1 });
              UI.menu({ title: t(nameOf[k]), items: items, onPick: function (it) {
                if (it.value === 'toggle') { L.toggleHomeRow(k); fill(rows.i); }
                else { L.setPref('homeOrder', HO.move(pref('homeOrder'), k, it.value)); fill(base + HO.effective(pref('homeOrder')).indexOf(k)); }
                app.refreshScreens();
              } });
            } });
        });
        out.push({ label: t('set.homeReset'), note: t('set.homeResetNote'), action: function () {
          UI.confirm(t('set.homeReset'), function () {
            L.setPref('homeOrder', ''); L.setPref('homeHidden', ''); L.setPref('homeContext', false);
            app.toast(t('set.homeResetDone')); fill(0); app.refreshScreens();
          }, null, { safe: true });
        } });
      } else if (sec === 'display') {
        out.push({ label: t('set.textSize'), value: pref('textSize') === 'large' ? t('set.textLarge') : t('set.textNormal'), action: function () {
          setPref('textSize', pref('textSize') === 'large' ? 'normal' : 'large'); app.applyTextSize();
        } });
        out.push({ label: t('set.saver'), value: pref('saverMin') ? t('common.minutes', { n: pref('saverMin') }) : t('common.off'), note: t('set.saverHint'),
          action: function () { setPref('saverMin', cycle(ITV.library.SAVER_CHOICES, pref('saverMin'))); } });
        out.push({ label: t('set.still'), value: pref('stillHours') ? I18N.plural('set.hours', pref('stillHours')) : t('common.off'), note: t('set.stillHint'),
          action: function () { setPref('stillHours', cycle(ITV.library.STILL_CHOICES, pref('stillHours'))); } });
        out.push({ label: t('set.tips'), action: function () { app.showTips(0); } });
        // Round 6 (last, so the earlier rows keep their places): colour theme (true black by default; applied at once as a body class).
        out.push({ label: t('set.theme'), value: t('theme.' + L.theme()), note: t('set.themeNote'), action: function () {
          setPref('theme', cycle(ITV.library.THEMES, L.theme())); app.applyTheme();
        } });
        // Round 11 (appended after Theme): Reduce motion and spoken focus for TV screen readers.
        out.push({ label: t('set.reduceMotion'), value: pref('reduceMotion') ? t('common.on') : app.reducedMotion() ? t('set.motionSystem') : t('common.off'),
          note: t('set.reduceMotionNote'), action: function () { setPref('reduceMotion', !pref('reduceMotion')); app.applyMotion(); } });
        out.push({ label: t('set.a11ySpeak'), value: pref('a11ySpeak') !== false ? t('common.on') : t('common.off'), note: t('set.a11ySpeakNote'), action: function () {
          setPref('a11ySpeak', pref('a11ySpeak') === false); app.applySpeech();
        } });
        // Cinema mode (appended last): the same preference the Red key toggles on detail pages
        // and in films / episodes, so it can also be turned off here without opening a title.
        out.push({ label: t('cinema.label'), value: pref('cinemaMode') ? t('common.on') : t('common.off'), note: t('set.cinemaNote'), action: function () {
          setPref('cinemaMode', !pref('cinemaMode'));
        } });
        // Home artwork background (appended last): the focused title behind Home, dimmed;
        // on by default, off here if an old TV browses slowly with it.
        out.push({ label: t('set.homeAmbientBg'), value: pref('homeAmbientBg') !== false ? t('common.on') : t('common.off'), note: t('set.homeAmbientBgNote'), action: function () {
          setPref('homeAmbientBg', pref('homeAmbientBg') === false);
        } });
        // Visual capability (appended last): auto/modern/compat classification and measurement;
        // modern also enables the poster halo, no artwork ceiling moves (js/core/visualcap.js).
        var vc = app.visualCap ? app.visualCap() : { override: 'auto', tier: 'compat' };
        out.push({ label: t('set.visualMode'),
          value: vc.override === 'auto' ? t('visual.auto') + ' (' + t('visual.' + vc.tier) + ')' : t('visual.' + vc.override),
          note: t('set.visualModeNote'), action: function () {
            setPref('visualMode', cycle(['auto', 'modern', 'compat'], vc.override));
            if (app.applyVisualTier) app.applyVisualTier(); // the loading shine follows the tier at once
          } });
        // Focus reading bar (appended last): the focused item's full text, big, above the hints.
        // Off by default; hidden in the player, in cinema mode and under dialogs (js/ui/a11y.js).
        out.push({ label: t('set.focusReadBar'), value: pref('focusReadBar') ? t('common.on') : t('common.off'), note: t('set.focusReadBarNote'), action: function () {
          setPref('focusReadBar', !pref('focusReadBar')); app.applyReadBar();
        } });
        // Visual calibration (appended last): measure this panel from the sofa.
        out.push({ label: t('set.calibration'), note: t('set.calibrationNote'), action: function () { app.go('calibration'); } });
        // Ambient idle screen (appended last): the current title's artwork and
        // clock after three idle minutes on browsing / detail screens.
        out.push({ label: t('set.ambientIdle'), value: pref('ambientIdle') !== false ? t('common.on') : t('common.off'), note: t('set.ambientIdleNote'), action: function () {
          setPref('ambientIdle', pref('ambientIdle') === false);
        } });
      } else if (sec === 'language') {
        [['', t('set.langAuto')], ['en', 'English'], ['ar', 'العربية']].forEach(function (l) {
          out.push({ label: l[1], value: (pref('lang') || '') === l[0] ? '✓' : '', action: function () { setLanguage(app, l[0]); } });
        });
      } else if (sec === 'categories') {
        out.push({ label: t('set.pin'), value: L.hasPin() ? t('set.pinOn') : t('set.pinOff'), note: t('set.pinHint'), action: pinMenu });
        out.push({ label: t('set.hideAdult'), value: pref('hideAdult') ? t('common.on') : t('common.off'), note: t('set.hiddenHint'), action: function () {
          var flip = function () { setPref('hideAdult', !pref('hideAdult')); app.refreshScreens(); };
          if (pref('hideAdult')) guard(flip); else flip();
        } });
        ['live', 'movie', 'series'].forEach(function (kind) {
          app.catalog.groups[kind].forEach(function (g) {
            out.push({ label: t('nav.' + (kind === 'live' ? 'live' : kind === 'movie' ? 'movies' : 'series')) + '  ›  ' + g.name, value: L.isHidden(kind, g.name) ? t('set.hidden') : t('set.visible'),
              action: function () {
                var flip = function () { L.toggleHidden(kind, g.name); refill(); app.refreshScreens(); };
                if (L.isHidden(kind, g.name)) guard(flip); else flip();
              } });
          });
        });
      } else if (sec === 'personal') {
        // Round 9: private session (memory only) and resetting what recommendations learn from.
        out.push({ label: t('set.private'), value: app.isPrivate() ? t('common.on') : t('common.off'), note: t('set.privateHint'), action: function () {
          app.setPrivate(!app.isPrivate()); refill();
        } });
        out.push({ label: t('set.resetRecs'), note: t('set.resetRecsHint'), action: function () {
          UI.menu({ title: t('set.resetRecs'), text: t('set.resetRecsText'), focus: 2, items: [
            { label: t('set.resetRecsOnly'), value: 'recs' }, { label: t('set.resetRecsAll'), value: 'all' }, { label: t('common.cancel'), value: '' }
          ], onPick: function (it) { if (it.value) { app.resetRecommendations(it.value === 'all'); refill(); } } });
        } });
        out.push({ label: t('set.clearHistory'), action: function () { UI.confirm(t('set.historyConfirm'), function () { L.clearHistory(); L.data.progress = {}; L.touch('progress', true); app.refreshScreens(); }, null, { safe: true }); } });
        out.push({ label: t('set.export'), note: t('set.exportHint'), action: function () {
          UI.menu({ title: t('set.export'), text: L.exportPrefs(), items: [{ label: t('common.ok'), value: 1 }] });
        } });
        out.push({ label: t('set.import'), action: function () { guard(function () {
          var code = root.prompt ? root.prompt(t('set.importPrompt'), '') : null;
          if (!code) return;
          var langBefore = L.pref('lang');
          try { L.importPrefs(code); } catch (e) { app.toast(t('set.importBad')); return; }
          // Final review (F4): the restored settings and hidden categories take effect now, not after a restart.
          if ((L.pref('lang') || '') !== (langBefore || '')) { setLanguage(app, L.pref('lang')); return; }
          app.applyPrefs(); app.refreshScreens();
          app.toast(t('set.importOk')); refill();
        }); } });
        out.push({ label: t('set.reset'), action: function () { guard(function () {
          UI.confirm(t('set.resetConfirm'), function () {
            app.engine.stop();
            // Nothing may be written back after the wipe (unload / suspend flushes, batched writes).
            app.hz('close'); app.lib.closed = true;
            app.store.clearAll(); app.cache.clear(function () { root.location.reload(); });
          }, t('common.remove'), { safe: true });
        }); } });
        // Round 10 (last, so the rows above keep their places): transfer codes between the owner's TVs and profiles.
        out.push({ id: 'xferOut', label: t('set.xferOut'), note: t('set.xferOutHint'), action: function () { app.need('transfer', function (err) { if (!err) ITV.transferUI.exportMenu(app); }); } });
        out.push({ id: 'xferIn', label: t('set.xferIn'), note: t('set.xferInHint', { p: app.profileName(app.profile) }), action: function () { app.need('transfer', function (err) { if (!err) ITV.transferUI.importFlow(app, refill); }); } });
        // Lane E2 (appended last, shown even when off so it can be turned on there): optional, private viewing insights.
        out.push({ id: 'insights', label: t('ins.entry'), value: L.insightsOn() ? t('common.on') : t('common.off'), note: t('ins.entryNote'), action: function () { app.go('insights'); } });
        // Lane I1 (after the insights row): optional names the viewer follows, matched against the guide on this TV.
        out.push({ id: 'sportsguide', label: t('spg.entry'), value: ITV.i18n.plural('spg.count', L.sgData().e.length), note: t('spg.entryNote'), action: function () { app.go('sportsguide'); } });
      } else if (sec === 'health') {
        // The Health Center is its own screen; this row says whether anything needs a look.
        var probs = [];
        try { probs = app.health ? app.health.problems({ sources: app.sourcesForHealth ? app.sourcesForHealth() : app.sources, epgUrls: (app.epgUrls || []).length, guideAt: app.guideAt || 0, tmdb: app.tmdbState(), epgUnresolved: app.epgUnresolved() }) || [] : []; } catch (e) { probs = []; }
        var issues = probs.filter(function (p) { return p.sev !== 'info'; }).length;
        out.push({ label: t('set.healthOpen'), value: issues ? t('set.healthIssues', { n: issues }) : t('set.healthOk'), note: t('set.healthNote'), action: function () { app.go('health'); } });
      } else if (sec === 'library') {
        out.push({ label: t('set.cleanTitles'), value: pref('cleanTitles') ? t('common.on') : t('common.off'), note: t('set.cleanTitlesHint'), action: function () {
          setPref('cleanTitles', !pref('cleanTitles')); ITV.dom.cleanTitles = !!pref('cleanTitles'); app.refreshScreens();
        } });
        out.push({ label: t('set.translit'), value: pref('searchTranslit') ? t('common.on') : t('common.off'), note: t('set.translitHint'), action: function () {
          setPref('searchTranslit', !pref('searchTranslit')); app.refreshScreens();
        } });
        out.push({ label: t('set.collections'), value: L.collections().length ? String(L.collections().length) : t('set.collectionsNone'), note: L.collections().length ? '' : t('coll.none'),
          action: function () { ITV.collections.manage(app, refill); } });
        if (app.catalog.variantGroups) out.push({ label: t('set.versions'), value: t('set.versionsVal', { g: I18N.formatCount(app.catalog.variantGroups), n: I18N.formatCount(app.catalog.variantExtra) }), info: true });
        // TMDB: the user's own key, kept on this TV only (not in the profile, not in the backup code).
        var tc = app.tmdbConf();
        out.push({ label: t('set.tmdb'), value: tc.on ? t('common.on') : t('common.off'), note: t('set.tmdbHint'), action: function () {
          if (!tc.on && !tc.key) { app.toast(t('set.tmdbNeedKey')); tmdbKey(); return; }
          app.setTmdbConf({ on: !tc.on, key: tc.key }); refill();
        } });
        out.push({ id: 'tmdbKey', label: t('set.tmdbKey'), value: tc.key ? t('set.tmdbKeySet') : t('set.tmdbKeyNone'), note: t('set.tmdbKeyNote'), action: tmdbKey });
        if (tc.on && tc.key) {
          var ts = app.tmdbState();
          out.push({ label: t('set.tmdbState'), value: t('tmdb.' + (ts === 'off' ? 'ok' : ts)), info: true });
        }
        out.push({ label: t('set.tmdbClear'), action: function () { clearTmdbCache(function () { app.toast(t('set.tmdbCleared')); }); } });
        out.push({ label: t('set.tmdbAttr'), note: t('set.tmdbLogo'), info: true });
      } else if (sec === 'companion') {
        // Phone companion (js/ui/companion-ui.js): off by default; changes wait for the PIN when one is set.
        out = ITV.companionUI ? ITV.companionUI.rows(app, refill) : [];
      } else if (sec === 'experimental') {
        // EXPERIMENTAL features: shipped off by default, not yet checked on a real TV. Voice search
        // needs the engine's speech recognition (js/core/voice.js); where that is absent the Search
        // voice key stays hidden even with this on, and the row below says so plainly.
        out.push({ label: t('set.voice'), value: pref('voiceSearch') ? t('common.on') : t('common.off'), note: t('set.voiceHint'), action: function () {
          setPref('voiceSearch', !pref('voiceSearch'));
        } });
        out.push({ label: t('set.voiceSupport'), value: ITV.voice.supported(root) ? t('set.voiceYes') : t('set.voiceNo'), info: true });
      } else if (sec === 'subscription') {
        // Subscription Center (lane C2, js/core/subscription.js): per source, only what the source itself reported at
        // its last check (from the account answer a refresh already fetches; nothing is polled). A missing field and an
        // M3U link say "not provided by this source". Editing a source stays behind the PIN, like the Sources section.
        var SUB = ITV.subscription, subSt = app.subState(), SUBT = { t: t, plural: I18N.plural, srcError: I18N.srcError, date: fmtDate };
        out.push({ label: t('sub.intro'), info: true });
        out.push({ label: t('set.subRemind'), value: pref('expiryReminder') !== false ? t('common.on') : t('common.off'), note: t('set.subRemindNote'),
          action: function () { setPref('expiryReminder', pref('expiryReminder') === false); } });
        var subOnline = ITV.platform.online();
        app.sources.forEach(function (s) {
          if (s.type === 'demo') return;
          var rec = subSt.s.hasOwnProperty(s.id) ? subSt.s[s.id] : null;
          var view = SUB.describe(s, rec, { now: Date.now(), online: subOnline }), ln = SUB.lines(view, SUBT);
          out.push({ label: s.name + '  ·  ' + (s.type === 'xtream' ? 'Xtream' : 'M3U'), value: ln.head, action: function () {
            UI.menu({ title: s.name, items: [{ label: t('set.refresh'), value: 'refresh' }, { label: t('set.edit'), value: 'edit' }],
              onPick: function (it) {
                if (it.value === 'refresh') app.refresh({ forceGuide: true }, function () { refill(); });
                else guard(function () { app.go('source', { source: s }); });
              } });
          } });
          ln.rows.forEach(function (r) { out.push({ label: r.label, value: r.value, info: true }); });
          ln.notes.forEach(function (n) { out.push({ label: n, info: true }); });
        });
        if (app.sources.length) out.push({ label: '↻ ' + t('set.refreshAll'), action: function () { app.refresh({ forceGuide: true }, function () { refill(); }); } });
      } else if (sec === 'about') {
        var pi = ITV.platform.info();
        out.push({ label: t('set.version'), value: ITV.brand.NAME + ' ' + app.version, info: true, brand: true });
        out.push({ label: t('set.platform'), value: pi.name + (pi.engine !== '?' ? ' · Chromium ' + pi.engine : ''), info: true });
        // What the platform itself reports (canPlayType); nothing is assumed.
        var caps = ITV.caps.probe(), fm = ITV.caps.playable(caps);
        // The list goes in the note, which wraps; a long value would be cut off.
        out.push({ label: t('set.caps'), value: fm.length ? '' : t('set.capsNone'), note: fm.length ? '\u202A' + fm.join(' · ') + '\u202C' : '', info: true });
        if (caps.avplay) out.push({ label: t('set.capsAvplay'), info: true });
        out.push({ label: t('set.items'), value: t('nav.live') + ' ' + I18N.formatCount(app.catalog.count('live')) + ' · ' + t('nav.movies') + ' ' + I18N.formatCount(app.catalog.count('movie')) + ' · ' + t('nav.series') + ' ' + I18N.formatCount(app.catalog.count('series')), info: true });
        var gc = 0; for (var k in app.guide.programmes) if (app.guide.programmes.hasOwnProperty(k)) gc++;
        out.push({ label: t('set.guide'), value: gc ? I18N.plural('set.guideCount', gc) : t('set.guideNone'), info: true });
        if (app.perf) out.push({ label: 'Catalog build', value: app.perf.catalogMs + ' ms / ' + app.perf.items, info: true });
        out.push({ label: t('set.updateCheck'), value: pref('updateCheck') !== false ? t('common.on') : t('common.off'), note: t('set.updateCheckNote'), action: function () {
          setPref('updateCheck', pref('updateCheck') === false);
        } });
        out.push({ label: t('set.privacy'), info: true });
        out.push({ label: t('set.remindNote'), info: true });
        out.push({ label: t('set.tmdbAttr'), note: t('set.tmdbLogo'), info: true });
      }
      return out;
    }

    function tmdbKey() {
      guard(function () {
        var tc = app.tmdbConf();
        var save = function (key) {
          key = String(key || '').replace(/\s+/g, '');
          if (!key) return;
          if (!ITV.tmdb.keyType(key)) { app.toast(t('set.tmdbKeyBad')); return; }
          app.setTmdbConf({ on: true, key: key }); app.toast(t('set.tmdbKeySaved')); refill();
        };
        // A Latin key: the keyboard is not mirrored in Arabic (final review RTL-2, as transfer codes).
        var enter = function () { UI.prompt({ title: t('set.tmdbKey'), note: t('set.tmdbKeyNote'), layout: 'key', layouts: ['key'], caps: true, ltr: true, maxLen: 400, secret: true, onDone: save }); };
        if (!tc.key) { enter(); return; }
        UI.menu({ title: t('set.tmdbKey'), items: [{ label: t('set.tmdbKey'), value: 'edit' }, { label: t('set.tmdbKeyRemove'), value: 'remove' }],
          onPick: function (it) {
            if (it.value === 'edit') setTimeout(enter, 0);
            else { app.setTmdbConf({ on: false, key: '' }); refill(); }
          } });
      });
    }
    // Every saved TMDB answer (keys 'tmdb.*' in the cache). The Cache has no key listing: the answers'
    // keys are recorded as they are written, so clearing walks that list.
    function clearTmdbCache(done) {
      var keys = app.store.get('tmdbKeys', []) || [];
      app.store.remove('tmdbKeys');
      var n = keys.length;
      if (!n) { done(); return; }
      keys.forEach(function (k) { app.cache.remove(k, function () { if (--n === 0) done(); }); });
      app._tmdb = null;
    }

    function sourceMenu(s) {
      UI.menu({ title: s.name, items: [
        { label: t('set.refresh'), value: 'refresh' }, { label: t('set.edit'), value: 'edit' }, { label: t('common.remove'), value: 'remove' }
      ], onPick: function (it) {
        if (it.value === 'refresh') { app.refresh({ forceGuide: true }, function () { refill(); }); }
        else if (it.value === 'edit') { if (s.type === 'demo') return; guard(function () { app.go('source', { source: s }); }); }
        else guard(function () { UI.confirm(t('set.removeConfirm', { n: s.name }), function () {
          app.sources = app.sources.filter(function (x) { return x.id !== s.id; });
          app.saveSources(); app.cache.remove('cat.' + s.id); app.cache.remove('epg');
          if (!app.sources.length) { app.catalog = new ITV.catalog.Catalog([]); app.go('welcome'); return; }
          app.refresh({ cacheOnly: true, quiet: true }, function () { refill(); });
        }, t('common.remove'), { safe: true }); });
      } });
    }

    return {
      el: el,
      // params (all optional): section (opens that section), focus (the id of a row to focus in it) and
      // returnTo (the screen Back goes to, e.g. the Health Center that sent the viewer here).
      enter: function (p, isBack) {
        if (isBack) { refill(); setZone(zone); return; }
        p = p || {};
        var si = Math.max(0, SECTIONS.indexOf(p.section));
        returnTo = p.returnTo || null;
        sections.setItems(SECTIONS, si);
        var list = build(SECTIONS[si]), ri = -1;
        for (var i = 0; p.focus && i < list.length; i++) if (list[i].id === p.focus) ri = i;
        rows.setItems(list, Math.max(0, ri));
        setZone(ri >= 0 ? 'rows' : 'sec');
        delete p.section; delete p.focus; delete p.returnTo; // a later visit starts plain
      },
      dataChanged: function () { if (app.top() && app.top().name === 'settings') refill(); },
      focus: function () { setZone(zone); }, blur: function () { sections.setFocused(false); rows.setFocused(false); },
      key: function (k) {
        if (k === 'BACK' && returnTo) { var r = returnTo; returnTo = null; app.go(r); return true; }
        if (zone === 'sec') { if (UI.hdir(k) > 0) { setZone('rows'); return true; } return sections.key(k); }
        if (rows.key(k)) return true;
        if (UI.hdir(k) < 0 || k === 'BACK') { setZone('sec'); return true; }
        return k === 'UP';
      },
      click: function (tg) { var n = tg; while (n && n !== el) { if (n === secEl) { setZone('sec'); return sections.click(tg); } if (n === rowsEl) { setZone('rows'); return rows.click(tg); } n = n.parentNode; } }
    };
  };
})(this);
