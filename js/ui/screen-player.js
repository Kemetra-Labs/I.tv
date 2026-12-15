/* Full-screen player: OSD, seeking, track menus, live zapping, errors, next-episode countdown. */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, U = ITV.util, t = ITV.i18n.t;
  var OSD_MS = 5000, ZAP_DELAY = 350, SEEK_APPLY = 650;
  var ASPECTS = ['contain', 'cover', 'fill'];
  // Container names for messages (technical names, the same in every language).
  var FMT = { hls: 'HLS', ts: 'MPEG-TS', mp4: 'MP4', mkv: 'MKV', webm: 'WebM' };

  ITV.screens.player = function (app) {
    var E = app.engine;
    var el = D.h('div', 'scr scr-player');
    var osd = D.h('div', 'osd');
    var osdTop = D.h('div', 'osd-top');
    var osdBottom = D.h('div', 'osd-bottom');
    var titleEl = D.h('div', 'osd-title'), subEl = D.h('div', 'osd-sub'), statusEl = D.h('div', 'osd-status'), srcEl = D.h('div', 'osd-src');
    var logoEl = D.h('div', 'osd-logo');
    var topText = D.h('div', 'osd-toptext');
    topText.appendChild(titleEl); topText.appendChild(subEl); topText.appendChild(srcEl);
    osdTop.appendChild(logoEl); osdTop.appendChild(topText); osdTop.appendChild(statusEl);
    var bar = D.h('div', 'osd-bar'), fill = D.h('div', 'osd-bar-fill'), seekMark = D.h('div', 'osd-bar-seek');
    bar.appendChild(fill); bar.appendChild(seekMark);
    var times = D.h('div', 'osd-times'), tCur = D.h('span', 'osd-tcur'), tEnd = D.h('span', 'osd-tend');
    times.appendChild(tCur); times.appendChild(tEnd);
    var btnEl = D.h('div', 'osd-buttons');
    // The controls row can be wider than the screen (live channels with catch-up, backups, ...):
    // it slides so the focused control stays in view.
    var btnClip = D.h('div', 'osd-buttons-clip');
    btnClip.appendChild(btnEl);
    // Round 6: what the remote does right now, under the controls (changes with live / video and the mode).
    var osdHints = D.h('div', 'osd-hints');
    osdBottom.appendChild(bar); osdBottom.appendChild(times); osdBottom.appendChild(btnClip); osdBottom.appendChild(osdHints);
    var hintsMode = '';
    function syncHints(withButtons) {
      var m = withButtons ? 'buttons' : live ? 'live' : 'vod';
      if (m === hintsMode) return;
      hintsMode = m;
      D.clear(osdHints);
      osdHints.appendChild(D.hints(m === 'buttons' ? [['ok', t('player.hintChoose')], ['back', t('player.hintHide')]]
        : m === 'live' ? [['ok', t('player.hintControls')], ['ud', t('player.hintZap')], ['blue', t('hint.guide')], ['yellow', t('hint.fav')]]
          : [['ok', t('player.hintPause')], ['lr', t('player.hintSeek')], ['ud', t('player.hintControls')]]));
    }
    osd.appendChild(osdTop); osd.appendChild(osdBottom);
    var spinner = D.h('div', 'player-spinner');
    var subs = D.h('div', 'player-subs'), subsText = D.h('span', 'player-subs-text');
    subs.appendChild(subsText);
    // Subtitle look (Settings > Playback) for the line the app draws itself (AVPlay subtitle text).
    app.onSubStyle = function (st) { subs.className = ITV.subs.lineClass(st); };
    app.onSubStyle(ITV.subs.style(app.lib.data.prefs));
    var errBox = D.h('div', 'player-error hidden');
    var errMsg = D.h('div', 'player-error-msg'), errBtns = D.h('div', 'player-error-btns');
    errBox.appendChild(errMsg); errBox.appendChild(errBtns);
    var nextBox = D.h('div', 'next-box hidden');
    var nextTitle = D.h('div', 'next-title'), nextCount = D.h('div', 'next-count'), nextBtns = D.h('div', 'next-btns');
    nextBox.appendChild(nextCount); nextBox.appendChild(nextTitle); nextBox.appendChild(nextBtns);
    el.appendChild(spinner); el.appendChild(subs); el.appendChild(osd); el.appendChild(errBox); el.appendChild(nextBox);

    var item = null, live = false, mode = 'none'; // mode: none | osd | buttons | error | next
    var lastZap = 0, timers = {}, seekTarget = null, seekStreak = 0, lastSeekKey = 0, zapItem = null, langApplied = false, countdown = 0;
    var buttons = new UI.Buttons(btnEl), btnShift = 0, errButtons = new UI.Buttons(errBtns), nextButtons = new UI.Buttons(nextBtns);

    var baseRender = buttons.render;
    buttons.render = function () { baseRender.call(buttons); keepFocusedInView(); };
    function keepFocusedInView() {
      var f = btnEl.querySelector('.btn.focused') || btnEl.querySelector('.btn');
      if (!f) { btnShift = 0; btnEl.style.transform = btnEl.style.webkitTransform = ''; return; }
      var c = btnClip.getBoundingClientRect(), r = f.getBoundingClientRect(), pad = 90, d = 0;
      if (!c.width) return; // OSD not laid out
      if (r.right > c.right - pad) d = c.right - pad - r.right;
      else if (r.left < c.left + pad) d = c.left + pad - r.left;
      // Never leave a gap at the row's start side when everything fits again.
      if (!d && btnEl.scrollWidth <= c.width - 2 * pad) d = -btnShift;
      if (!d) return;
      btnShift += d;
      btnEl.style.transform = btnEl.style.webkitTransform = btnShift ? 'translateX(' + Math.round(btnShift) + 'px)' : '';
    }
    function active() { return app.top() && app.top().name === 'player'; }
    function clearT(n) { clearTimeout(timers[n]); clearInterval(timers[n]); }

    /* ---------- OSD ---------- */
    function showOsd(withButtons) {
      if (mode === 'error' || mode === 'next') return;
      mode = withButtons ? 'buttons' : 'osd';
      osd.className = 'osd show' + (withButtons ? ' with-buttons' : '');
      syncHints(withButtons);
      if (withButtons) { buildButtons(); buttons.setFocused(true); } else buttons.setFocused(false);
      updateInfo(); updateTime();
      clearT('osd');
      timers.osd = setTimeout(hideOsd, withButtons ? OSD_MS * 2 : OSD_MS);
    }
    function hideOsd() {
      if (mode !== 'osd' && mode !== 'buttons') return;
      if ((!live && E.state === 'paused') || pausedAt) return; // keep controls while paused (live too)
      osd.className = 'osd'; mode = 'none'; buttons.setFocused(false);
    }

    function updateInfo() {
      var it = zapItem || item;
      if (!it) return;
      // The number goes first unless the provider already put it in the name ("18 Channel 18").
      var hasNum = it.num && new RegExp('(^|\\D)' + it.num + '(\\D|$)').test(String(it.title));
      titleEl.textContent = (it.kind === 'live' && it.num && !hasNum ? it.num + '  ' : '') + it.title;
      D.dirAuto(titleEl, it.title);
      D.clear(logoEl);
      if (it.kind === 'live') logoEl.appendChild(D.art(it.logo, it.title, 'art-logo'));
      var sub = '';
      if (it.kind === 'episode') sub = app.subtitleFor(it);
      else if (it.kind === 'live') {
        var nn = app.guide.nowNext(it);
        sub = nn.now ? nn.now.title + '  ' + U.timeRange(nn.now.start, nn.now.stop) + (nn.next ? '   ·   ' + t('live.next') + ': ' + nn.next.title : '') : (it.group || '');
      } else sub = [it.year || '', it.group || ''].filter(Boolean).join(' · ');
      // Private session (round 9): the controls say so, since the corner badge stays off the video.
      if (app.isPrivate && app.isPrivate()) sub = t('private.badge') + (sub ? '   ·   ' + sub : '');
      subEl.textContent = sub; D.dirAuto(subEl, sub);
      updateSource();
    }
    // "Source 2 of 3" only when the item has alternates. Never the URL.
    function updateSource() {
      var si = E.sourceInfo();
      srcEl.textContent = E.item && si.count > 1 ? t('player.source', { n: si.index, m: si.count }) : '';
    }

    function updateTime() {
      var it = zapItem || item;
      if (live) {
        var nn = it ? app.guide.nowNext(it) : {};
        bar.style.visibility = nn.now ? '' : 'hidden';
        if (nn.now) fill.style.width = Math.round(ITV.xmltv.progress(nn.now, Date.now()) * 100) + '%';
        tCur.textContent = t('player.live'); tCur.className = 'osd-tcur osd-live'; tEnd.textContent = U.formatTime(Date.now());
        seekMark.style.display = 'none';
        return;
      }
      tCur.className = 'osd-tcur';
      var dur = E.duration(), pos = E.position();
      bar.style.visibility = dur ? '' : 'hidden';
      fill.style.width = dur ? Math.round(100 * pos / dur) + '%' : '0';
      if (seekTarget != null && dur) {
        // The time bar runs left to right in every language, like the remote's rewind and fast-forward keys.
        seekMark.style.display = 'block';
        seekMark.style.left = Math.round(100 * seekTarget / dur) + '%';
      }
      else seekMark.style.display = 'none';
      tCur.textContent = U.formatDuration(seekTarget != null ? seekTarget : pos);
      tEnd.textContent = dur ? U.formatDuration(dur) : '';
    }

    function setStatus() {
      var s = E.state, txt = UI.playStatus(E);
      statusEl.textContent = txt;
      updateSource();
      spinner.className = 'player-spinner' + (s === 'loading' || s === 'retrying' || s === 'buffering' || s === 'offline' ? ' show' : '');
      if (txt && mode === 'none') showOsd(false);
    }

    /* ---------- buttons & menus ---------- */
    function buildButtons() {
      var list = [];
      if (!live) list.push({ label: E.state === 'paused' ? '▶ ' + t('common.play') : '❚❚', action: function () { E.togglePause(); buildButtons(); } });
      list.push({ label: t('player.audio'), action: audioMenu });
      list.push({ label: t('player.subtitles'), action: subsMenu });
      list.push({ label: t('player.aspect'), action: aspectMenu });
      // Backup streams (item.alts): one at a time, the current connection closes first.
      if (E.item && E.urls.length > 1) list.push({ label: t('player.switchSource'), action: function () { switchSource(); } });
      list.push({ label: t('player.streamInfo'), action: streamInfo });
      if (item && item.kind === 'episode' && nextEp()) list.push({ label: t('player.next') + ' ▶▏', action: function () { playNext(); } });
      if (!live && E.seekable()) list.push({ label: t('common.restart'), action: function () { E.seekTo(0); showOsd(false); } });
      if (item && item.liveOf) list.push({ label: '● ' + t('player.backToLive'), primary: true, action: backToLive });
      if (live) {
        var nowProg = app.guide.nowNext(item).now;
        if (app.canTimeshift(item)) list.push(pausedAt ? { label: '▶ ' + t('player.resumeLive'), action: function () { timeshift(pausedAt); } } : { label: '❚❚ ' + t('player.pauseLive'), action: pauseLive });
        if (app.canCatchup(item, nowProg)) list.push({ label: '\u21BA ' + t('live.watchFromStart'), action: function () { app.play(app.catchupItem(item, nowProg), { restart: true }); } });
        if (nowProg) list.push({ label: t('hint.info'), action: function () { infoCard(); } });
        if (app.lib.previousLiveId(item.id)) list.push({ label: t('hint.lastChannel'), action: function () { lastChannel(); } });
        list.push({ label: (app.lib.isFavorite(item.id) ? '★ ' : '☆ ') + t('common.favorite'), action: function () { app.toggleFavorite(item); buildButtons(); } });
        list.push({ label: t('live.guide'), action: openGuide });
        list.push({ label: t('live.number') + (item.num ? ' ' + item.num : ''), action: numberDialog });
      }
      list.push({ label: app.sleepAt ? t('sleep.left', { n: app.sleepLeft() }) : t('sleep.label'), action: sleepMenu });
      buttons.set(list, true);
    }
    /* ---------- live pause and rewind (archive channels) ---------- */
    var pausedAt = 0;
    function pauseLive() {
      if (!app.canTimeshift(item) || (E.state !== 'playing' && E.state !== 'buffering')) return;
      E.pause(); pausedAt = Date.now();
      showOsd(true); clearT('osd'); statusEl.textContent = t('player.paused');
    }
    // Play the archive from `at` (where it paused, or a minute back for RW) up to the live edge.
    function timeshift(at) {
      var ch = item, ts = app.timeshiftAt(ch, at);
      pausedAt = 0;
      app.lib.flush();
      start({ item: ts.item, startAt: ts.startAt });
    }
    // Archive channels pause and rewind through the provider's catch-up; others have no buffer.
    function liveMediaKey(k) {
      if (k !== 'PLAY' && k !== 'PAUSE' && k !== 'PLAY_PAUSE' && k !== 'RW') return false;
      if (!app.canTimeshift(item)) return true;
      if (pausedAt && (k === 'PLAY' || k === 'PLAY_PAUSE')) timeshift(pausedAt);
      else if (!pausedAt && (k === 'PAUSE' || k === 'PLAY_PAUSE')) pauseLive();
      else if (k === 'RW') timeshift(Date.now() - 60000);
      return true;
    }
    function backToLive() { var ch = item && item.liveOf; if (ch) { pausedAt = 0; start({ item: ch }); } }

    // Own channel number: digits on the pad; the channel that had the number takes this one's.
    function numberDialog() {
      var ch = item;
      UI.pin({ title: t('live.numberTitle', { c: ch.title }), reveal: true, maxLen: 4, submit: true, onEnter: function (code) {
        var n = parseInt(code, 10);
        if (!n) return t('live.numberBad');
        app.setChannelNumber(ch, n);
        setTimeout(function () { app.toast(t('live.numberSet', { n: n })); updateInfo(); if (mode === 'buttons') buildButtons(); }, 0);
        return true;
      } });
    }

    function trackMenu(title, tracks, offOption, onPick) {
      var items = tracks.map(function (tr) { return { label: tr.label || tr.lang || '?', value: tr.index, active: tr.active }; });
      if (offOption) items.unshift({ label: t('player.subsOff'), value: -1, active: !tracks.some(function (x) { return x.active; }) });
      if (!tracks.length) { app.toast(t('player.noTracks')); return; }
      UI.menu({ title: title, items: items, onPick: function (it) { onPick(it.value); } });
    }
    function sleepMenu() {
      var cur = app.sleepAt ? -1 : 0;
      UI.menu({ title: t('sleep.label'), items: [{ label: t('sleep.off'), value: 0, active: !app.sleepAt }].concat([30, 60, 90, 120].map(function (n) {
        return { label: t('sleep.min', { n: n }), value: n };
      })), focus: cur < 0 ? 0 : 1, onPick: function (it) {
        var was = app.sleepAt;
        app.setSleep(it.value);
        if (it.value) app.toast(t('sleep.left', { n: it.value })); else if (was) app.toast(t('sleep.cancelled'));
        if (mode === 'buttons') buildButtons();
      } });
    }
    function openGuide() {
      closeList();
      app.go('guide', { channels: app.liveContext, index: Math.max(0, (app.liveContext || []).indexOf(item)), pip: true });
    }

    /* ---------- channel list over the video (live) ---------- */
    var listEl = D.h('div', 'zap-list hidden'), listHead = D.h('div', 'zap-head', t('live.list')), listBody = D.h('div', 'zap-body');
    var listHint = D.h('div', 'zap-hint'), listFavs = false;
    listEl.appendChild(listHead); listEl.appendChild(listBody); listEl.appendChild(listHint);
    el.appendChild(listEl);
    var LIST_MS = 8000;
    var chList = new UI.VList(listBody, {
      rowH: 88, height: 880,
      render: function (ch) {
        var r = D.h('div', 'zap-row' + (item && ch.id === item.id ? ' playing' : ''));
        r.appendChild(D.h('span', 'zap-num', ch.num ? String(ch.num) : ''));
        var txt = D.h('div', 'zap-text');
        txt.appendChild(D.dirAuto(D.h('div', 'zap-name', ch.title), ch.title));
        var now = app.guide.nowNext(ch).now;
        if (now) txt.appendChild(D.dirAuto(D.h('div', 'zap-prog', now.title), now.title));
        r.appendChild(txt);
        return r;
      },
      onSelect: function (ch) {
        closeList();
        // Picking from Favorites keeps zapping (CH+/CH-) inside the favorites.
        if (listFavs) app.liveContext = chList.items;
        if (item && ch.id === item.id) return;
        clearT('zap'); zapItem = null;
        app.lib.addHistory(ch); start({ item: ch });
      }
    });
    function favoriteChannels() { var L = app.lib; return app.visibleLive().filter(function (c) { return L.isFavorite(c.id); }); }
    function openList(favs) {
      if (favs == null) favs = listFavs;
      var list = favs ? favoriteChannels() : app.liveContext || [];
      if (favs && !list.length) { app.toast(t('live.noFavorites')); favs = false; list = app.liveContext || []; }
      if (!list.length) return;
      listFavs = favs;
      listHead.textContent = favs ? t('live.list') + ' · ' + t('row.favorites') : t('live.list');
      D.clear(listHint); listHint.appendChild(D.hints([['yellow', favs ? t('live.allChannels') : t('row.favorites')], ['red', t('hint.groups')]]));
      if (mode === 'buttons' || mode === 'osd') { osd.className = 'osd'; buttons.setFocused(false); }
      mode = 'list';
      var at = -1;
      for (var i = 0; i < list.length && at < 0; i++) if (item && list[i].id === item.id) at = i;
      listEl.className = 'zap-list';
      chList.setItems(list, Math.max(0, at)); chList.setFocused(true);
      listTimer();
    }
    function listTimer() { clearT('list'); timers.list = setTimeout(closeList, LIST_MS); }
    function closeList() {
      clearT('list');
      listEl.className = 'zap-list hidden';
      if (mode !== 'list') return;
      mode = 'none'; chList.setFocused(false);
    }

    // With named alternatives (other channels of the same station), the viewer picks one from a list;
    // otherwise (backup URLs of one channel) the next source, as before.
    var srcLabels = null;
    function switchSource() {
      if (srcLabels && srcLabels.length === E.urls.length) {
        UI.menu({ title: t('player.switchSource'), focus: E.urlIdx,
          items: srcLabels.map(function (l, i) { return { label: l, value: i, active: i === E.urlIdx }; }),
          onPick: function (it) { switchTo(it.value); } });
        return;
      }
      switchTo(null);
    }
    function switchTo(idx) {
      if (!E.switchSource(idx)) return;
      subsText.textContent = '';
      langApplied = false;
      updateSource(); setStatus();
      if (mode === 'buttons') buildButtons();
    }
    // Only what the platform actually reported; empty fields are left out.
    function streamInfo() {
      var si = E.streamInfo(), rows = [];
      if (si.width && si.height) rows.push(t('info.resolution') + ': \u202A' + si.width + '\u00D7' + si.height + '\u202C');
      if (si.codec) rows.push(t('info.codec') + ': ' + si.codec);
      if (si.audioCodec) rows.push(t('info.audioCodec') + ': ' + si.audioCodec);
      if (si.bitrate) rows.push(t('info.bitrate') + ': ' + t('info.kbps', { n: Math.round(si.bitrate / 1000) }));
      if (si.format && FMT[si.format]) rows.push(t('info.format') + ': ' + FMT[si.format]);
      if (si.sources > 1) rows.push(t('info.source') + ': ' + t('player.source', { n: si.source, m: si.sources }));
      if (si.live != null) rows.push(t('info.type') + ': ' + (si.live ? t('info.live') : t('info.vod')));
      if (si.buffering != null) rows.push(t('info.buffering') + ': ' + si.buffering);
      UI.menu({ title: t('player.streamInfo'), text: rows.length ? '' : t('info.none'),
        items: rows.map(function (r) { return { label: r, value: r }; }).concat([{ label: t('common.close'), value: '' }]) });
    }
    // Subtitle timing, only where the player can really shift cues (HTML5 tracks with loaded cues).
    function timingMenu(focus) {
      var d = E.subDelay;
      UI.menu({ title: t('player.subTimingVal', { s: (d > 0 ? '+' : '') + d.toFixed(1) }), focus: focus || 0,
        items: [{ label: t('player.subEarlier'), value: -0.5 }, { label: t('player.subLater'), value: 0.5 }, { label: t('player.subReset'), value: 0 }],
        onPick: function (it) {
          E.setSubtitleDelay(it.value ? E.subDelay + it.value : 0);
          // Stay in the menu so several half-second steps are quick.
          setTimeout(function () { timingMenu(it.value < 0 ? 0 : it.value > 0 ? 1 : 2); }, 0);
        } });
    }

    function audioMenu() { trackMenu(t('player.audio'), E.audioTracks(), false, function (i) { E.selectAudio(i); }); }
    function subsMenu() {
      var tracks = E.textTracks();
      if (!tracks.length) { app.toast(t('player.noTracks')); return; }
      var items = tracks.map(function (tr) { return { label: tr.label || tr.lang || '?', value: tr.index, active: tr.active }; });
      items.unshift({ label: t('player.subsOff'), value: -1, active: !tracks.some(function (x) { return x.active; }) });
      if (E.canSubtitleDelay()) items.push({ label: t('player.subTiming') + (E.subDelay ? ' (' + (E.subDelay > 0 ? '+' : '') + E.subDelay.toFixed(1) + ')' : ''), value: 'timing' });
      UI.menu({ title: t('player.subtitles'), items: items, onPick: function (it) {
        if (it.value === 'timing') { setTimeout(function () { timingMenu(0); }, 0); return; }
        E.selectText(it.value); if (it.value < 0) subsText.textContent = '';
      } });
    }
    function aspectMenu() {
      var cur = app.lib.pref('aspect');
      UI.menu({ title: t('player.aspect'), items: ASPECTS.map(function (a) { return { label: t('aspect.' + a), value: a, active: a === cur }; }),
        onPick: function (it) { app.lib.setPref('aspect', it.value); E.setAspect(it.value); } });
    }

    /* ---------- errors ---------- */
    function showError(code) {
      if (!active()) return;
      if (mode === 'list') closeList();
      mode = 'error';
      osd.className = 'osd show'; buttons.setFocused(false);
      errMsg.textContent = errorText(code);
      errBox.className = 'player-error';
      var list = [{ label: t('common.retry'), primary: true, action: function () { hideError(); E.retry(); } }];
      // The archive failed (or is not there yet): live is always one press away.
      if (item && item.liveOf) list.push({ label: '\u25CF ' + t('player.backToLive'), action: function () { hideError(); backToLive(); } });
      if (live && app.liveContext && app.liveContext.length > 1) list.push({ label: t('live.next') + ' ▼', action: function () { hideError(); zap(1, true); } });
      list.push({ label: t('common.back'), action: function () { hideError(); app.back(); } });
      errButtons.set(list); errButtons.setFocused(true);
    }
    // A clearer message per failure class, using the engine's diagnostic (format guess, live or not).
    function errorText(code) {
      if (code === 'offline' || !ITV.platform.online()) return t('err.offline');
      if (code !== 'unsupported') return t('err.' + code);
      // Name the format only when the platform really decoded and refused it: an HTML5 error 4 before
      // any metadata may just as well be a dead or expired link (Chromium reports 403/404 that way).
      var d = E.lastDiag, raw = (d && d.raw) || {}, f = d && FMT[d.format];
      var sure = raw.mediaError === 3 || (raw.mediaError === 4 && raw.readyState > 0) || /NOT_SUPPORTED/.test(raw.avplayError || '');
      var msg = f && sure ? t('err.unsupportedFmt', { f: f }) : t('err.unsupported');
      var src = item && app.sourceOf(item);
      // Xtream live streams come as MPEG-TS or HLS (a per-source setting): suggest the other one.
      if (live && src && src.type === 'xtream') msg += ' ' + t('err.tryFormat', { f: src.liveFormat === 'm3u8' ? 'MPEG-TS' : 'HLS (m3u8)' });
      return msg;
    }
    function hideError() { errBox.className = 'player-error hidden'; mode = 'none'; osd.className = 'osd'; }

    /* ---------- next episode ---------- */
    function nextEp() {
      if (!item || item.kind !== 'episode') return null;
      var series = app.catalog.get(item.seriesId);
      return series ? ITV.library.nextEpisode(app.catalog.episodesOf(series), item.id) : null;
    }
    function playNext() {
      var n = nextEp();
      hideNext();
      if (!n) { app.back(); return; }
      app.lib.addHistory(n);
      start({ item: n, startAt: app.lib.resumePosition(n.id) });
    }
    function showNext() {
      var n = nextEp();
      if (!n) { app.back(); return; }
      mode = 'next';
      osd.className = 'osd';
      nextBox.className = 'next-box';
      var ttl = t('detail.epShort', { s: n.season, e: n.episode }) + (n.title ? '  ·  ' + n.title : '');
      nextTitle.textContent = ttl; D.dirAuto(nextTitle, ttl);
      nextButtons.set([{ label: t('player.playNow'), primary: true, action: playNext }, { label: t('common.cancel'), action: function () { hideNext(); app.back(); } }]);
      nextButtons.setFocused(true);
      clearT('next');
      if (app.lib.pref('autoNext')) {
        countdown = app.lib.pref('autoNextSec') || 10;
        nextCount.textContent = t('player.upNext', { n: countdown });
        timers.next = setInterval(function () {
          countdown--;
          nextCount.textContent = t('player.upNext', { n: countdown });
          if (countdown <= 0) { clearT('next'); playNext(); }
        }, 1000);
      } else nextCount.textContent = t('player.next');
    }
    function hideNext() { clearT('next'); nextBox.className = 'next-box hidden'; if (mode === 'next') mode = 'none'; }

    /* ---------- seeking (VOD) ---------- */
    function seekKey(dir, big) {
      if (!E.seekable()) return;
      var now = Date.now();
      seekStreak = now - lastSeekKey < 900 ? seekStreak + 1 : 0;
      lastSeekKey = now;
      var step = big ? 60 : seekStreak > 8 ? 60 : seekStreak > 3 ? 30 : 10;
      var base = seekTarget != null ? seekTarget : E.position();
      seekTarget = U.clamp(base + dir * step, 0, Math.max(0, E.duration() - 3));
      showOsd(false); updateTime();
      clearT('seek');
      timers.seek = setTimeout(function () { E.seekTo(seekTarget); seekTarget = null; updateTime(); }, SEEK_APPLY);
    }

    /* ---------- live zapping ---------- */
    function zap(dir, immediate) {
      var list = app.liveContext || [];
      if (list.length < 2) return;
      var cur = zapItem || item, idx = list.indexOf(cur);
      if (idx < 0) for (var i = 0; i < list.length; i++) if (list[i].id === cur.id) idx = i;
      zapItem = list[(idx + dir + list.length) % list.length];
      lastZap = Date.now();
      showOsd(false);
      clearT('zap');
      // Wait for the viewer to stop pressing, so we do not open a provider connection per keypress.
      timers.zap = setTimeout(function () {
        var target = zapItem; zapItem = null;
        app.lib.addHistory(target);
        start({ item: target });
      }, immediate ? 0 : ZAP_DELAY);
    }

    // Flip to the channel watched before this one (Red, or PRE-CH on Samsung remotes).
    function lastChannel() {
      var id = app.lib.previousLiveId(item && item.id), ch = id && app.catalog.get(id);
      if (!ch || app.isHidden(ch)) { app.toast(t('live.noPrevious')); return; }
      clearT('zap'); zapItem = null;
      if (!app.liveContext || app.liveContext.indexOf(ch) < 0) app.liveContext = app.visibleLive();
      app.lib.addHistory(ch);
      start({ item: ch });
    }
    function infoCard() {
      var nn = app.guide.nowNext(item);
      if (nn.now) ITV.programmeCard(app, item, nn.now, { watching: true });
      else showOsd(false);
    }

    /* ---------- lifecycle ---------- */
    function start(p) {
      closeList();
      pausedAt = 0;
      item = p.item;
      live = item.kind === 'live';
      langApplied = false;
      subsText.textContent = ''; clearT('subs');
      hideError(); hideNext();
      E.setRect(null);
      // Live: backup sources are the channel's own backup URLs and its station's other channels (round 7).
      var urls = p.urls, ls = live && !urls ? app.liveSources(item) : null;
      srcLabels = ls ? ls.labels : null;
      if (ls) urls = ls.urls;
      E.play(item, { startAt: live ? 0 : (p.startAt || 0), urls: urls, force: !(E.item && E.item.id === item.id && E.state !== 'error' && E.state !== 'idle') });
      showOsd(false);
      setStatus();
    }

    E.on('state', function () {
      if (!active()) return;
      // A paused live stream that reconnected by itself (the provider dropped the idle connection) is
      // live again: forget the pause so Play does not jump back into the archive.
      if (pausedAt && live && E.state === 'playing') { pausedAt = 0; showOsd(false); }
      setStatus(); if (mode === 'buttons') buildButtons();
    });
    E.on('time', function () { if (active() && mode !== 'none') updateTime(); });
    E.on('tracks', function () {
      if (!active() || langApplied) return;
      langApplied = true;
      E.applyLanguagePrefs(app.lib.pref('audioLang'), app.lib.pref('subLang'));
    });
    E.on('subtitle', function (s) {
      if (!active()) return;
      subsText.textContent = s && s.text ? String(s.text).replace(/<[^>]*>/g, '') : '';
      clearT('subs');
      if (s && s.ms) timers.subs = setTimeout(function () { subsText.textContent = ''; }, s.ms);
    });
    E.on('error', function (code, it) { if (active() && it === item) showError(code); });
    E.on('ended', function (it) {
      if (!active() || it !== item) return;
      if (item.liveOf) { backToLive(); return; } // caught up with live
      if (item.kind === 'episode') showNext(); else app.back();
    });

    return {
      el: el,
      // A reminder switched channel while the player was open (live or a movie).
      switchTo: function (ch) { app.lib.flush(); app.lib.addHistory(ch); start({ item: ch }); },
      enter: function (p, isBack) {
        if (!isBack) return start(p);
        // Back from the guide: the channel kept playing in its corner window; if it stopped, start it again.
        if ((E.state === 'idle' || E.state === 'error' || E.state === 'ended') && item) return start({ item: item, startAt: live ? 0 : app.lib.resumePosition(item.id) });
        E.setRect(null); showOsd(false);
      },
      leave: function (next) {
        for (var k in timers) if (timers.hasOwnProperty(k)) clearT(k);
        hideError(); hideNext();
        if (mode === 'list') closeList();
        osd.className = 'osd'; mode = 'none'; seekTarget = null; zapItem = null;
        if (next === 'guide') { if (!live) E.stop(); } // live keeps playing in the guide's corner window
        else if (!(next === 'live' && live && app.lib.pref('preview'))) E.stop();
        app.lib.flush();
        // A catalog or guide refresh held back during playback runs shortly after leaving.
        setTimeout(app.upkeep, 3000);
      },
      key: function (k) {
        if (mode === 'error') {
          if (k === 'BACK') { hideError(); return false; }
          // A failed channel never traps the viewer: zapping, numbers and last channel still work.
          if (live && app.liveContext && app.liveContext.length > 1 && (k === 'CH_UP' || k === 'CH_DOWN' || k === 'UP' || k === 'DOWN')) { hideError(); zap(k === 'CH_UP' || k === 'DOWN' ? 1 : -1, true); return true; }
          if (live && (k === 'RED' || k === 'PREV_CH')) { hideError(); lastChannel(); return true; }
          if (item && item.liveOf && (k === 'CH_UP' || k === 'CH_DOWN')) { hideError(); backToLive(); return true; }
          if (live && /^D\d$/.test(k)) { hideError(); mode = 'none'; } else { errButtons.key(k); return true; }
        }
        if (mode === 'next') { if (k === 'BACK') { hideNext(); return false; } nextButtons.key(k); return true; }
        if (mode === 'list') {
          if (k === 'BACK' || UI.hdir(k) > 0) { closeList(); return true; }
          if (k === 'BLUE' || k === 'GUIDE') { openGuide(); return true; }
          if (k === 'YELLOW') { openList(!listFavs); return true; }
          // Red: add the focused channel to (or remove it from) one of the viewer's channel groups (round 7).
          if (k === 'RED' && chList.current()) { clearT('list'); ITV.chGroups.picker(app, chList.current(), function () { if (mode === 'list') listTimer(); }); return true; }
          listTimer();
          if (k === 'CH_UP' || k === 'CH_DOWN') { chList.move((k === 'CH_UP' ? -1 : 1) * chList.visible); return true; }
          chList.key(k); return true;
        }
        // Remote media keys pause and rewind archive channels whatever is on screen (the OSD buttons too).
        if (live && mode !== 'list' && liveMediaKey(k)) return true;
        if (mode === 'buttons') {
          if (k === 'UP' || k === 'DOWN' || k === 'BACK') { mode = 'osd'; buttons.setFocused(false); hideOsd(); return true; }
          buttons.key(k); clearT('osd'); timers.osd = setTimeout(hideOsd, OSD_MS * 2); return true;
        }
        if (/^D\d$/.test(k)) { ITV.numberEntry(app, k.charAt(1), function (ch) { app.liveContext = app.visibleLive(); start({ item: ch }); app.lib.addHistory(ch); }); return true; }
        if (ITV.numberEntry.key(k)) return true;
        if (k === 'BACK') {
          // Live: right after zapping, the first Back hides the channel banner and the next one leaves.
          if (live && mode === 'osd' && !zapItem && Date.now() - lastZap < OSD_MS) { clearT('osd'); hideOsd(); lastZap = 0; return true; }
          return false; // leave the player (progress is saved on the way out)
        }
        if (k === 'INFO') { if (live) infoCard(); else if (mode === 'none') showOsd(false); else hideOsd(); return true; }
        if (k === 'STOP') { app.back(); return true; }
        if (live) {
          // Channel Up goes to the next (higher) number on every TV; the arrows follow the list on screen.
          if (k === 'CH_UP' || k === 'DOWN') { zap(1); return true; }
          if (k === 'CH_DOWN' || k === 'UP') { zap(-1); return true; }
          if (k === 'RED' || k === 'PREV_CH') { lastChannel(); return true; }
          if (k === 'OK') { if (pausedAt) { timeshift(pausedAt); return true; } showOsd(true); return true; }
          // The channel list opens from the start side (left, or right in Arabic), where it appears.
          if (UI.hdir(k) < 0) { openList(); return true; }
          if (k === 'RIGHT' || k === 'LEFT') { showOsd(false); return true; }
          if (k === 'YELLOW') { app.toggleFavorite(item); showOsd(false); return true; }
          if (k === 'BLUE' || k === 'GUIDE') { openGuide(); return true; }
          return true;
        }
        // Seeking keeps the physical direction in Arabic too (media controls stay left to right).
        var d = k === 'RIGHT' ? 1 : k === 'LEFT' ? -1 : 0;
        if (d) { seekKey(d); return true; }
        if (item.liveOf && (k === 'CH_UP' || k === 'CH_DOWN')) { backToLive(); return true; }
        if (k === 'FF' || k === 'NEXT') { seekKey(1, true); return true; }
        if (k === 'RW' || k === 'PREV') { seekKey(-1, true); return true; }
        if (k === 'OK' || k === 'PLAY_PAUSE') { E.togglePause(); showOsd(false); return true; }
        if (k === 'PLAY') { E.resume(); showOsd(false); return true; }
        if (k === 'PAUSE') { E.pause(); showOsd(false); return true; }
        if (k === 'UP' || k === 'DOWN') { showOsd(true); return true; }
        return true;
      },
      click: function (tg) {
        var n = tg; while (n && n !== el) {
          if (n === btnEl) return buttons.click(tg);
          if (n === errBtns) return errButtons.click(tg);
          if (n === nextBtns) return nextButtons.click(tg);
          if (n === listBody) { listTimer(); return chList.click(tg); }
          if (n === listEl) return true;
          n = n.parentNode;
        }
        if (mode === 'none') showOsd(true); else hideOsd();
      }
    };
  };
})(this);
