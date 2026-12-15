/*
 * Round 10: transfer codes in Settings > Personal data (see js/core/transfer.js for the format).
 * - Create: the viewer ticks what to include (viewing history off by default), the code is shown in
 *   numbered lines of four-character groups on its own screen; desktop browsers can also download it.
 * - Enter: PIN first (when set), the code is typed on the on-screen keyboard (or a USB keyboard, or
 *   pasted on a desktop), checked, previewed with counts, and only then added to the CURRENT profile.
 *   A Kids profile keeps only what its Kids rules allow.
 * No network is used. Nothing secret is ever in a code: no sources, logins, PIN, TMDB key or health data.
 */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, I18N = ITV.i18n, t = I18N.t, T = ITV.transfer;
  var PARTS = T.PARTS, LONG = 1000;
  // Code lines on screen at once (css .xfer-code: 11 lines of 48 px) and lines moved per UP / DOWN.
  var VISIBLE = 11, STEP = 4;

  function partLabel(p) { return t('xfer.part.' + p); }
  // '12 favorites, 3 collections…' for the parts present (s from T.summary or merge counts).
  function countsText(s, only) {
    var out = [];
    PARTS.forEach(function (p) { if (s[p] && (!only || only[p])) out.push(I18N.plural('xfer.n.' + p, s[p])); });
    return out.join(t('xfer.sep'));
  }
  function hasAny(s) { for (var k in s) if (s.hasOwnProperty(k) && s[k]) return true; return false; }
  // Numbered lines of four-character groups, as on the code screen (the typed code, for comparing).
  function codeLines(text) {
    var c = String(text || '').replace(/\s+/g, '').toUpperCase();
    return T.groups(c, 8).map(function (line, i) { return (i < 9 ? '0' : '') + (i + 1) + '  ' + line; }).join('\n');
  }
  function canDownload() {
    return ITV.platform.name === 'browser' && typeof root.Blob === 'function' && !!(root.URL && root.URL.createObjectURL) && 'download' in document.createElement('a');
  }

  /* ---------- create ---------- */
  function exportMenu(app, sel, focus) {
    sel = sel || { gzip: false };
    if (sel.fav === undefined) PARTS.forEach(function (p) { sel[p] = T.DEFAULT_PARTS[p]; });
    var c = T.counts(app.lib), items = PARTS.map(function (p) {
      return { label: partLabel(p) + (p === 'prefs' ? '' : '  (' + c[p] + ')'), value: p, active: !!sel[p] };
    });
    // Compression only where this engine has it; a compressed code needs a newer TV to read it too.
    if (T.canGzip()) items.push({ label: t('xfer.gzip'), value: 'gzip', active: !!sel.gzip });
    items.push({ label: t('xfer.create'), value: 'go' });
    UI.menu({ title: t('xfer.exportTitle'), items: items, focus: focus || 0, onPick: function (it) {
      var at = items.indexOf(it);
      if (it.value !== 'go') { sel[it.value] = !sel[it.value]; setTimeout(function () { exportMenu(app, sel, at); }, 0); return; }
      var parts = {}, any = false;
      PARTS.forEach(function (p) { parts[p] = !!sel[p]; if (sel[p]) any = true; });
      if (!any) { app.toast(t('xfer.nothing')); setTimeout(function () { exportMenu(app, sel, at); }, 0); return; }
      var payload = T.build(app.lib, parts);
      payload.k = app.isKids() ? 1 : 0;
      var sum = {};
      try { sum = T.summary(T.parse(payload)); } catch (e) { sum = {}; }
      // Every ticked part is empty here (e.g. a new profile): a code would only say 'nothing to add'
      // on the other TV after it was typed in full.
      if (!hasAny(sum)) { app.toast(t('xfer.emptyParts')); setTimeout(function () { exportMenu(app, sel, at); }, 0); return; }
      T.encode(payload, { gzip: !!sel.gzip }, function (err, code) {
        if (err) { app.toast(t(err.code === 'size' ? 'xfer.tooBig' : 'xfer.makeFailed')); return; }
        app.go('transfer', { code: code, summary: sum });
      });
    } });
  }

  ITV.screens.transfer = function (app) {
    var el = D.h('div', 'scr scr-transfer');
    var head = D.h('div', 'browse-title', t('xfer.title'));
    var sumEl = D.h('div', 'xfer-sum'), infoEl = D.h('div', 'xfer-info'), btnEl = D.h('div', 'xfer-actions');
    var panel = D.h('div', 'xfer-code'), posEl = D.h('div', 'xfer-pos');
    panel.setAttribute('dir', 'ltr');
    el.appendChild(head); el.appendChild(sumEl); el.appendChild(infoEl); el.appendChild(btnEl); el.appendChild(panel); el.appendChild(posEl);
    var buttons = new UI.Buttons(btnEl), code = '', lines = [], top = 0;
    function download() {
      try {
        var blob = new root.Blob([code + '\n'], { type: 'text/plain' }), url = root.URL.createObjectURL(blob);
        var a = document.createElement('a'); a.href = url; a.download = 'itv-transfer-code.txt';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(function () { root.URL.revokeObjectURL(url); }, 1000);
        app.toast(t('xfer.downloaded'));
      } catch (e) { /* the code stays on screen */ }
    }
    // Only the visible lines are in the page (a long code has thousands of lines: a TV engine would stall
    // building them all), with 'Lines 1-11 of 21' and the keys to see the rest underneath.
    function render() {
      top = Math.max(0, Math.min(top, lines.length - VISIBLE));
      D.clear(panel);
      for (var i = top; i < Math.min(lines.length, top + VISIBLE); i++) {
        var r = D.h('div', 'xfer-line');
        r.appendChild(D.h('span', 'xfer-ln', (i < 9 ? '0' : '') + (i + 1)));
        r.appendChild(D.h('span', 'xfer-text', lines[i]));
        panel.appendChild(r);
      }
      var last = Math.min(lines.length, top + VISIBLE);
      posEl.textContent = lines.length > VISIBLE ? t('xfer.lines', { a: top + 1, b: last, n: lines.length }) + '  ' + t('xfer.scrollHint') : t('xfer.linesAll', { n: lines.length });
      posEl.className = 'xfer-pos' + (last < lines.length ? ' more' : '');
    }
    function scroll(d) { top += d; render(); }
    return {
      el: el,
      enter: function (p, isBack) {
        if (isBack) { buttons.setFocused(true); return; }
        code = String((p && p.code) || '');
        var s = (p && p.summary) || {};
        sumEl.textContent = countsText(s); D.dirAuto(sumEl, sumEl.textContent);
        // Past about 1,000 characters typing with a remote takes many minutes: say so plainly.
        infoEl.textContent = t('xfer.codeInfo', { n: code.length }) + '\n' + (code.length > LONG ? t('xfer.longNote') : t('xfer.typeNote'));
        lines = T.groups(code, 8); top = 0;
        render();
        var list = [{ label: t('common.done'), primary: true, action: function () { app.back(); } }];
        if (canDownload()) list.push({ label: t('xfer.download'), action: download });
        buttons.set(list);
        buttons.setFocused(true);
      },
      focus: function () { buttons.setFocused(true); },
      blur: function () { buttons.setFocused(false); },
      key: function (k) {
        if (k === 'UP' || k === 'DOWN') { scroll(k === 'DOWN' ? STEP : -STEP); return true; }
        if (k === 'CH_UP' || k === 'CH_DOWN') { scroll(k === 'CH_DOWN' ? VISIBLE : -VISIBLE); return true; }
        if (k === 'BACK') return false;
        buttons.key(k); return true;
      },
      click: function (tg) { var n = tg; while (n && n !== el) { if (n === btnEl) return buttons.click(tg); n = n.parentNode; } return true; }
    };
  };

  /* ---------- enter ---------- */
  // check(id) for merge(): 'unknown' when this TV's catalog does not have the id (yet), 'blocked' when the
  // Kids rules of the current profile hide it.
  function checker(app) {
    var h = app.hidden(), kids = app.isKids();
    return function (id) {
      var it = app.catalog.get(id);
      if (!it) return 'unknown';
      return kids && app.isBlocked(it, h) ? 'blocked' : 'ok';
    };
  }

  // The typed code is never thrown away by one key: an error goes back to the code to correct it, and
  // Back (or Cancel) on a code that is not empty asks first. Clear needs two presses (safeClear).
  function importFlow(app, done) {
    app.requirePin(function () { enterCode(app, '', done); });
  }
  function enterCode(app, value, done) {
    UI.prompt({ title: t('set.xferIn'), note: t('xfer.enterNote'), layout: 'code', layouts: ['code'], maxLen: T.LIMITS.code, value: value,
      cls: 'prompt-code', paste: true, ltr: true, safeClear: true, format: codeLines,
      onCancel: function (text) {
        if (!String(text || '').replace(/\s+/g, '')) return;
        var back = function () { setTimeout(function () { enterCode(app, text, done); }, 0); };
        UI.confirm(t('xfer.discard'), function () { /* discarded */ }, t('xfer.discardYes'), { noLabel: t('xfer.keepTyping'), onNo: back, safe: true });
      },
      onDone: function (text) {
        if (!String(text || '').replace(/\s+/g, '')) return;
        T.decode(text, function (err, x) {
          if (err) { showError(err.code || 'format', function () { enterCode(app, text, done); }); return; }
          preview(app, x, null, 0, done);
        });
      } });
  }
  function showError(code, edit) {
    var known = ['format', 'version', 'checksum', 'corrupt', 'size', 'type', 'gzip_unsupported'];
    var again = function () { setTimeout(edit, 0); };
    UI.menu({ title: t('xfer.bad'), text: t('xfer.err.' + (known.indexOf(code) >= 0 ? code : 'format')), focus: 0,
      items: [{ label: t('xfer.editCode'), value: 'edit' }, { label: t('common.cancel'), value: '' }],
      // Back returns to the code too: only Cancel leaves it.
      onPick: function (it) { if (it.value) again(); }, onClose: again });
  }

  function preview(app, x, sel, focus, done) {
    var s = T.summary(x), present = PARTS.filter(function (p) { return !!s[p]; });
    if (!present.length) { UI.menu({ title: t('xfer.bad'), text: t('xfer.empty'), items: [{ label: t('common.ok'), value: 1 }] }); return; }
    // Settings and history are added only when the viewer ticks them here.
    if (!sel) { sel = {}; present.forEach(function (p) { sel[p] = p !== 'prefs' && p !== 'hist'; }); }
    var items = present.map(function (p) { return { label: I18N.plural('xfer.n.' + p, s[p]), value: p, active: !!sel[p] }; });
    items.push({ label: t('xfer.import'), value: 'go' }, { label: t('common.cancel'), value: 'cancel' });
    var text = t('set.xferInHint', { p: app.profileName(app.profile) }) + (app.isKids() ? '\n' + t('xfer.kidsNote') : '');
    UI.menu({ title: t('xfer.previewTitle'), text: text, items: items, focus: focus, onPick: function (it) {
      var at = items.indexOf(it);
      if (it.value === 'cancel') return;
      if (it.value !== 'go') { sel[it.value] = !sel[it.value]; setTimeout(function () { preview(app, x, sel, at, done); }, 0); return; }
      apply(app, x, sel, done);
    } });
  }

  function apply(app, x, sel, done) {
    var L = app.lib, langBefore = L.pref('lang');
    var res = T.merge(L, x, { parts: sel, check: checker(app), kids: app.isKids(), live: app.catalog.kinds.live });
    if (res.added.chnum) app.catalog.renumber(L.data.chnum);
    if (res.prefsChanged.length) {
      if (app.applyTheme) app.applyTheme();
      if (app.applyMotion) app.applyMotion();
      if (app.applySpeech) app.applySpeech();
      if (app.applyTextSize) app.applyTextSize();
      if (app.applySubStyle) app.applySubStyle();
      if (app.applyEngineOptions) app.applyEngineOptions();
      ITV.dom.cleanTitles = !!L.pref('cleanTitles');
    }
    app.refreshScreens();
    if (done) done();
    var lines = [], added = countsText(res.added, sel);
    lines.push(added ? t('xfer.added', { s: added }) : t('xfer.addedNone'));
    if (res.skipped.kept) lines.push(t('xfer.kept', { n: res.skipped.kept }));
    if (res.skipped.blocked) lines.push(t('xfer.skipBlocked', { n: res.skipped.blocked }));
    if (res.skipped.unknown) lines.push(t('xfer.skipUnknown', { n: res.skipped.unknown }));
    if (res.skipped.full) lines.push(t('xfer.skipFull', { n: res.skipped.full }));
    var relang = L.pref('lang') !== langBefore;
    if (relang) lines.push(t('xfer.restart'));
    UI.menu({ title: t('xfer.doneTitle'), text: lines.join('\n'), items: [{ label: t('common.ok'), value: 1 }],
      onPick: function () { if (relang) { L.flush(); root.location.reload(); } }, onClose: function () { if (relang) { L.flush(); root.location.reload(); } } });
  }

  ITV.transferUI = { exportMenu: exportMenu, importFlow: importFlow, countsText: countsText, checker: checker };
})(this);
