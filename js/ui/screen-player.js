/* Full-screen player: OSD, seeking, track menus, live zapping, errors, next-episode countdown; the
 * player controls PR: episodes panel, previous / next episode, FF / RW skip ramp, pause indicator, Go to time;
 * cinema mode (Red in a film / episode: dimmed OSD that hides sooner; live keeps Red for the last channel);
 * cinematic pause (lane V1, js/core/cinepause.js): on the modern tier a paused film / episode rests on its
 * own backdrop with its logo, episode, story and real time left, the same backdrop backs the buffering
 * spinner, and the seek bubble carries the target time and the time left from there. Display only: no
 * focus, no key, and it leaves the moment playback resumes, fails or ends. */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, U = ITV.util, t = ITV.i18n.t;
  var ZAP_DELAY = 350, SEEK_APPLY = 650;
  // Episodes panel closes after this long without a key; CH+/CH-/NEXT/PREV wait this long for more
  // presses before opening the chosen episode (one provider connection, not one per press).
  var EP_MS = 20000, EP_DELAY = 600, SKIP_SHOW = 1500;
  var PC = ITV.playctl, CIN = ITV.cinema, TP = ITV.trackprefs, PE = ITV.playerr;
  var CP = ITV.cinepause, CD = ITV.cinedetail;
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
    // The time bubble above the mark while seeking, skipping or typing a time (Go to time):
    // the target time, and under it the real time left from there (lane V1).
    var seekTip = D.h('div', 'osd-bar-tip'), tipTime = D.h('div', 'osd-tip-time'), tipLeft = D.h('div', 'osd-tip-left');
    seekTip.appendChild(tipTime); seekTip.appendChild(tipLeft);
    bar.appendChild(fill); bar.appendChild(seekMark); bar.appendChild(seekTip);
    var times = D.h('div', 'osd-times'), tCur = D.h('span', 'osd-tcur'), tEnd = D.h('span', 'osd-tend'), tLeft = D.h('span', 'osd-tleft');
    times.appendChild(tCur); times.appendChild(tEnd); times.appendChild(tLeft);
    var btnEl = D.h('div', 'osd-buttons');
    // The clip bounds the controls row to the screen; UI.Buttons keeps the focus inside it.
    var btnClip = D.h('div', 'osd-buttons-clip');
    btnClip.appendChild(btnEl);
    // Round 6: what the remote does right now, under the controls (changes with live / video and the mode).
    var osdHints = D.h('div', 'osd-hints');
    osdBottom.appendChild(bar); osdBottom.appendChild(times); osdBottom.appendChild(btnClip); osdBottom.appendChild(osdHints);
    var hintsMode = '';
    function syncHints(withButtons) {
      var m = withButtons ? 'buttons' : live ? 'live' : item && item.kind === 'episode' ? 'ep' : 'vod';
      if (m === hintsMode) return;
      hintsMode = m;
      D.clear(osdHints);
      // From the one registry (js/core/keyhelp.js), the same entries the INFO panel reads.
      // Episodes add CH+/CH- (next / previous episode), Blue (the list) and Green (go to a time);
      // films keep the basic hints plus Red cinema (Go to time is in the controls row).
      osdHints.appendChild(D.hintsFor('player', m));
    }
    osd.appendChild(osdTop); osd.appendChild(osdBottom);
    var spinner = D.h('div', 'player-spinner');
    // Buffering indicator under the spinner (real-TV fix R1): "Buffering 40%" where the percentage is a platform report (AVPlay) or
    // the share of a 10 s target of video buffered ahead (HTML5), "Buffering…" when nothing is reported. Display only: it takes
    // no focus and no key, and is redrawn twice a second at most, only while buffering and only when its text changed.
    var bufEl = D.h('div', 'player-buffer');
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
    // Skip indicator ("»» +30 s") and the paused badge (title stays in the OSD; position, length, time left).
    var skipEl = D.h('div', 'osd-skip');
    var pauseEl = D.h('div', 'osd-pause'), pauseIcon = D.h('div', 'osd-pause-icon', '\u275A\u275A'), pauseText = D.h('div', 'osd-pause-text'), pauseTimes = D.h('div', 'osd-pause-times');
    pauseEl.appendChild(pauseIcon); pauseEl.appendChild(pauseText); pauseEl.appendChild(pauseTimes);
    // Cinematic pause (lane V1): one backdrop layer behind everything (the paused screen and the
    // buffering spinner share it, so the picture loads once), and the pause panel over it -- the
    // title's own logo (text title until it loads, and when there is none), the episode line, the
    // story and the real time left. Both layers are display only (pointer-events: none in CSS):
    // clicks and keys reach the player exactly as they did under the plain badge, which stays the
    // fallback whenever the pure gate (js/core/cinepause.js) is closed.
    var cineBg = D.h('div', 'cine-bg'), cineShade = D.h('div', 'cine-shade');
    cineBg.appendChild(cineShade);
    var cineEl = D.h('div', 'cine-pause'), cinePanel = D.h('div', 'cine-panel');
    var cineLogo = D.h('div', 'cine-logo-box'), cineEp = D.h('div', 'cine-ep'), cinePlot = D.h('div', 'cine-plot'), cineTimes = D.h('div', 'cine-times');
    cinePanel.appendChild(cineLogo); cinePanel.appendChild(cineEp); cinePanel.appendChild(cinePlot); cinePanel.appendChild(cineTimes);
    cineEl.appendChild(cinePanel);
    el.appendChild(cineBg); el.appendChild(spinner); el.appendChild(bufEl); el.appendChild(subs); el.appendChild(osd); el.appendChild(cineEl); el.appendChild(pauseEl); el.appendChild(skipEl); el.appendChild(errBox); el.appendChild(nextBox);
    // Cinema mode badge: the visible state while the OSD is hidden, with the way out in its text.
    var cinemaBadge = D.h('div', 'cinema-badge hidden');
    cinemaBadge.appendChild(D.h('i', 'key key-red'));
    cinemaBadge.appendChild(document.createTextNode(t('cinema.label')));
    el.appendChild(cinemaBadge);

    var item = null, live = false, mode = 'none'; // mode: none | osd | buttons | error | next
    var lastZap = 0, timers = {}, seekTarget = null, seekStreak = 0, lastSeekKey = 0, zapItem = null, langApplied = false, countdown = 0;
    // Lane H1: what the viewer remembered for this series / channel (null when nothing), what was already applied or
    // chosen by hand in this play (a manual choice always wins), and the aspect actually showing.
    var remembered = null, remDone = { audio: false, sub: false }, manual = { audio: false, sub: false, aspect: false }, curAspect = 'contain';
    // The last explicit subtitle choice of this load: true = Off (picked, or applied from a remembered Off or the profile's
    // Off), false = a track, null = not known (then the active flags say). AVPlay keeps reporting an active TEXT track
    // after the silent-subtitle Off, so "no track active" cannot be used to tell Off there.
    var subOff = null;
    // What the viewer picked by hand in this play, as a track description (never a number), and whether a new load of the
    // stream came after the pick (the engine's own defaults are back; the pick is then put back, not forgotten).
    var manualPick = { audio: null, sub: null }, manualStale = { audio: false, sub: false };
    var ramp = new PC.SkipRamp(), previewTarget = null, epPending = null;
    // The controls row can be wider than the screen (live channels with catch-up, backups, ...):
    // UI.Buttons windows it so the focused control stays in view (js/core/focusview.js).
    var buttons = new UI.Buttons(btnEl), errButtons = new UI.Buttons(errBtns), nextButtons = new UI.Buttons(nextBtns);
    function active() { return app.top() && app.top().name === 'player'; }
    function clearT(n) { clearTimeout(timers[n]); clearInterval(timers[n]); }

    /* ---------- cinema mode ---------- */
    // Dimmed OSD that hides sooner, around an undimmed picture (css/app.css). Subtitles, the
    // paused badge, the episodes panel and the error / next boxes are never dimmed: they are
    // content or they hold the keys. Live channels never enter it (Red is the last channel
    // there), so the preference is suspended, not forgotten, while one plays.
    function cinemaOn() { return CIN.active(app.lib.pref('cinemaMode'), 'player', item && item.kind); }
    function syncCinema() {
      var on = cinemaOn();
      el.className = CIN.className(el.className, on);
      cinemaBadge.className = 'cinema-badge' + (on ? '' : ' hidden');
      return on;
    }
    function toggleCinema() {
      app.lib.setPref('cinemaMode', CIN.toggle(app.lib.pref('cinemaMode')));
      var on = syncCinema();
      syncPaused(); // cinema closes the cinematic pause gate; leaving cinema may reopen it
      app.toast(t(on ? 'cinema.on' : 'cinema.off'));
      if (mode === 'buttons') osdTimer(true);
      else if (on) hideOsd(); // straight to the picture; the badge and toast say how to leave
      else showOsd(false); // the interface is back: show it once to prove it
    }
    function osdTimer(withButtons) { clearT('osd'); timers.osd = setTimeout(hideOsd, CIN.osdMs(withButtons, cinemaOn())); }

    /* ---------- OSD ---------- */
    function showOsd(withButtons) {
      if (mode === 'error' || mode === 'next') return;
      mode = withButtons ? 'buttons' : 'osd';
      osd.className = 'osd show' + (withButtons ? ' with-buttons' : '');
      syncHints(withButtons);
      // The row is drawn (unfocused) under the time bar in both modes: for videos, build it for what plays
      // now (play / pause label, previous / next episode). Live zapping keeps its cheaper path. Seek and
      // skip keys call this on every press (and a held key repeats 10-30 times a second): an unfocused
      // row is rebuilt only when what it shows changed, not on every press (no DOM rebuild, no layout).
      if (withButtons) buildButtons();
      else if (!live) refreshRow();
      // setFocused redraws the row: only when the focus really changes.
      if (buttons.focused !== !!withButtons) buttons.setFocused(!!withButtons);
      updateInfo(); updateTime();
      osdTimer(withButtons);
    }
    function hideOsd() {
      if (mode !== 'osd' && mode !== 'buttons') return;
      if ((!live && E.state === 'paused') || pausedAt) return; // keep controls while paused (live too)
      // Go to time is open: its target stays visible on the time bar under the dialog.
      if (previewTarget != null) { osdTimer(false); return; }
      osd.className = 'osd'; mode = 'none'; buttons.setFocused(false);
    }

    function updateInfo() {
      var it = zapItem || item;
      if (!it) return;
      // The number goes first unless the provider already put it in the name ("18 Channel 18").
      var hasNum = it.num && new RegExp('(^|\\D)' + it.num + '(\\D|$)').test(String(it.title));
      titleEl.textContent = (it.kind === 'live' && it.num && !hasNum ? it.num + '  ' : '') + it.title;
      D.dirAuto(titleEl, it.title);
      D.release(logoEl); D.clear(logoEl);
      if (it.kind === 'live') logoEl.appendChild(D.art(it.logo, it.title, 'art-logo', { priority: ITV.imgqueue.FOCUSED }));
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
    // "Source 2 of 3" only when the item has alternates. Never the URL. When the copies
    // have known qualities, the current one is named too (auto or pinned), so a quality
    // change is visible in the OSD as well as in the toast that announced it.
    function updateSource() {
      var si = E.sourceInfo(), parts = [];
      if (E.item && si.count > 1) parts.push(t('player.source', { n: si.index, m: si.count }));
      var qi = E.qualityInfo();
      if (qi && qi.q) parts.push(t('player.quality') + ': ' + ITV.titles.qualityLabel(qi.q) + (qi.auto ? ' (' + t('quality.auto') + ')' : ''));
      srcEl.textContent = parts.join('  \u00B7  ');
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
      var dur = E.duration(), pos = E.position(), target = seekTarget != null ? seekTarget : previewTarget;
      bar.style.visibility = dur ? '' : 'hidden';
      fill.style.width = dur ? Math.round(100 * pos / dur) + '%' : '0';
      var bub = target != null && CP ? CP.bubble(target, dur) : null;
      if (bub) {
        // The time bar runs left to right in every language, like the remote's rewind and fast-forward keys.
        // The mark sits at the target; the bubble's centre is kept inside the bar so it never clips.
        seekMark.style.display = seekTip.style.display = 'block';
        seekMark.style.left = Math.round(bub.pct) + '%';
        seekTip.style.left = Math.round(bub.tipPct) + '%';
        tipTime.textContent = U.formatDuration(bub.target);
        var bl = t('player.left', { t: U.formatDuration(bub.left) });
        if (bl !== tipLeftText) { tipLeftText = bl; tipLeft.textContent = bl; D.dirAuto(tipLeft, bl); }
      }
      else if (target != null && dur) {
        seekMark.style.display = seekTip.style.display = 'block';
        seekMark.style.left = seekTip.style.left = Math.round(100 * U.clamp(target / dur, 0, 1)) + '%';
        tipTime.textContent = U.formatDuration(target);
        tipLeft.textContent = ''; tipLeftText = '';
      }
      else seekMark.style.display = seekTip.style.display = 'none';
      tCur.textContent = U.formatDuration(seekTarget != null ? seekTarget : pos);
      tEnd.textContent = dur ? U.formatDuration(dur) : '';
      var left = dur ? t('player.left', { t: U.formatDuration(Math.max(0, dur - (seekTarget != null ? seekTarget : pos))) }) : '';
      if (left !== tLeftText) { tLeftText = left; tLeft.textContent = left; D.dirAuto(tLeft, left); }
      syncPaused();
    }
    var tLeftText = '', tipLeftText = '';
    /* ---------- cinematic pause + buffering backdrop (lane V1) ---------- */
    // The pure gate reads plain values: the visual tier, High contrast, cinema mode, and whether
    // this profile may see the title at all (hidden / adult-hidden / Kids-blocked never lend art,
    // logo or story). Anything unreadable fails closed to the plain badge and spinner.
    function cineAllowed() {
      if (!CP || !item || live) return false;
      var tier = 'compat', hc = false;
      try { tier = app.visualCap ? app.visualCap().tier : 'compat'; } catch (e) { tier = 'compat'; }
      try { hc = /\btheme-contrast\b/.test((document.body && document.body.className) || ''); } catch (e2) { hc = true; }
      return CP.allowed({ tier: tier, highContrast: hc, cinema: cinemaOn(),
        blocked: !app.isBlocked || app.isBlocked(item), kind: item.kind });
    }
    // What the panel and backdrop were built for; rebuilt only when the title, its art, its logo
    // or the language changes, never on a tick or a key repeat.
    var cineKey = '', cineTimesText = '';
    function buildCine() {
      var series = item.kind === 'episode' && item.seriesId ? app.catalog.get(item.seriesId) : null;
      var c = CP.content(item, series);
      // The title's own logo, the lane F5 mechanism: an episode wears its series' logo, the text
      // title stands until the picture loads and stays when there is none (no key, TMDB off, a
      // failed load). High contrast never reaches here (the gate is closed), so logoFor's own
      // contrast rule is a second lock, not the only one.
      var logo = CD ? (CD.logoFor(series, {}) || CD.logoFor(item, {})) : '';
      var key = [item.id, c.backdrop, logo, ITV.i18n.current()].join('|');
      if (key === cineKey) return;
      cineKey = key;
      D.release(cineLogo); D.clear(cineLogo);
      if (c.name) cineLogo.appendChild(D.titleLogo(logo, c.name, 'cine-logo', { priority: ITV.imgqueue.FOCUSED }));
      var ep = c.season || c.episode ? t('detail.epShort', { s: c.season || '?', e: c.episode || '?' }) + (c.epTitle ? '  \u00B7  ' + c.epTitle : '') : '';
      cineEp.textContent = ep; D.dirAuto(cineEp, ep);
      cineEp.style.display = ep ? '' : 'none';
      cinePlot.textContent = c.plot; D.dirAuto(cinePlot, c.plot);
      cinePlot.style.display = c.plot ? '' : 'none';
      // The backdrop through the one image queue at the backdrop size cap, w1280 like the detail
      // page. The old title's picture leaves at once; a late answer for a title already replaced
      // is dropped, and a failed load leaves the dimmed paused frame (or the plain spinner).
      var oldImg = cineBg._img;
      D.release(cineBg);
      if (oldImg && oldImg.parentNode) oldImg.parentNode.removeChild(oldImg);
      cineBg._img = null;
      cineBg.className = cineBg.className.replace(/ ?\bcine-bg-on\b/g, '');
      var url = U.safeUrl(c.backdrop ? U.artUrl(c.backdrop, 'w1280') : '');
      if (!url) return;
      var answered = false;
      cineBg._job = D.loadImage(url, ITV.imgqueue.NEXT, ITV.imgqueue.BACKDROP_MAX_PX, ITV.imgqueue.BACKDROP_MAX_EDGE,
        function (ok, img) {
          answered = true;
          cineBg._job = null;
          if (!ok || !img || cineKey !== key) return;
          img.className = 'cine-bg-img';
          img.alt = '';
          img.setAttribute('aria-hidden', 'true');
          cineBg.insertBefore(img, cineShade);
          cineBg._img = img;
          // Next frame, so the fade runs from the rendered transparent state (the hero's pattern;
          // Reduce motion kills the transition in CSS, so it simply appears there).
          setTimeout(function () { if (cineBg._img === img) cineBg.className += ' cine-bg-on'; }, 30);
        });
      if (answered) cineBg._job = null;
    }
    // Position, length, the real time left and the clock it ends at -- only when the stream
    // reported a length; a pending seek target is what the viewer is looking at, as in the OSD.
    function updateCineTimes() {
      var tm = CP.times(seekTarget != null ? seekTarget : E.position(), E.duration());
      var txt = tm ? '\u202A' + U.formatDuration(tm.pos) + ' / ' + U.formatDuration(tm.dur) + '\u202C   \u00B7   ' +
        t('player.left', { t: U.formatDuration(tm.left) }) + '   \u00B7   ' +
        t('player.endsAt', { t: U.formatTime(Date.now() + tm.left * 1000) }) : '';
      if (txt !== cineTimesText) { cineTimesText = txt; cineTimes.textContent = txt; D.dirAuto(cineTimes, txt); }
      cineTimes.style.display = txt ? '' : 'none';
    }
    // One sync for both layers, called wherever the badge and the spinner already sync (state
    // changes, time ticks, error / Up next / episodes opening and closing, leaving). Returns true
    // while the cinematic pause panel is up, so the plain badge stands down for it.
    function syncCine() {
      var allow = cineAllowed();
      var pause = allow && CP.pauseVisible(E.state, mode);
      var buf = allow && CP.bufferBackdrop(E.state) && mode !== 'error' && mode !== 'next';
      if (pause || buf) buildCine();
      var bg = 'cine-bg' + (pause ? ' show is-pause' : buf ? ' show is-buf' : '') +
        (/\bcine-bg-on\b/.test(cineBg.className) ? ' cine-bg-on' : '');
      if (cineBg.className !== bg) cineBg.className = bg;
      var panel = 'cine-pause' + (pause ? ' show' : '');
      if (cineEl.className !== panel) cineEl.className = panel;
      if (pause) updateCineTimes();
      return pause;
    }
    function dropCine() {
      cineKey = ''; cineTimesText = '';
      var oldImg = cineBg._img;
      D.release(cineBg); D.release(cineLogo);
      if (oldImg && oldImg.parentNode) oldImg.parentNode.removeChild(oldImg);
      cineBg._img = null;
      cineBg.className = 'cine-bg'; cineEl.className = 'cine-pause';
    }

    // Paused: a clear badge in the middle with where the video stands, its length and the time left.
    // The cinematic panel replaces it whenever its gate is open; everywhere else the badge is
    // exactly what it always was (compat tier, High contrast, cinema, live, a blocked title).
    function syncPaused() {
      var cine = syncCine();
      var on = !cine && E.state === 'paused' && !!item && mode !== 'error' && mode !== 'next';
      if (!on) { if (pauseEl.className !== 'osd-pause') pauseEl.className = 'osd-pause'; return; }
      pauseEl.className = 'osd-pause show';
      pauseText.textContent = t('player.paused');
      var dur = E.duration(), pos = E.position();
      var txt = !live && dur ? '\u202A' + U.formatDuration(pos) + ' / ' + U.formatDuration(dur) + '\u202C   ·   ' + t('player.left', { t: U.formatDuration(Math.max(0, dur - pos)) }) : '';
      pauseTimes.textContent = txt; D.dirAuto(pauseTimes, txt);
    }

    // Buffering text: a percentage only when the platform reported something to base it on (js/core/playctl.js bufferPercent).
    var BUF_POLL_MS = 500, bufText = '', bufOn = false;
    function bufferText() {
      var p = PC.bufferPercent(E.bufferInfo(), PC.BUFFER_TARGET_SEC);
      return p >= 0 ? t('player.bufferingPct', { p: p }) : t('player.buffering');
    }
    function syncBuffer() {
      clearT('buf');
      var on = E.state === 'buffering' && !!item && active();
      var txt = on ? bufferText() : '';
      if (on !== bufOn) { bufOn = on; bufEl.className = 'player-buffer' + (on ? ' show' : ''); }
      if (txt !== bufText) { bufText = txt; bufEl.textContent = txt; if (txt) D.dirAuto(bufEl, txt); if (on) statusEl.textContent = txt; }
      if (on) timers.buf = setTimeout(syncBuffer, BUF_POLL_MS);
    }
    function setStatus() {
      var s = E.state, txt = s === 'buffering' ? bufferText() : UI.playStatus(E);
      statusEl.textContent = txt;
      updateSource();
      spinner.className = 'player-spinner' + (s === 'loading' || s === 'retrying' || s === 'buffering' || s === 'offline' ? ' show' : '');
      syncBuffer();
      syncPaused();
      if (txt && mode === 'none') showOsd(false);
    }

    /* ---------- buttons & menus ---------- */
    // What the video controls row depends on, in one string: the row is rebuilt only when it changes.
    var rowSig = '';
    function rowSignature() {
      var qi = E.qualityInfo();
      return [item ? item.id : '', live ? 1 : 0, E.state === 'paused' ? 1 : 0, E.seekable() ? 1 : 0, E.item && E.urls.length > 1 ? 1 : 0,
        qi ? qi.q + (qi.auto ? 'a' : 'm') : '',
        item && item.liveOf ? 1 : 0, app.sleepAt ? app.sleepLeft() : 0, ITV.i18n.current(),
        item && item.kind === 'episode' ? (adjacentEp(item, -1) ? 'p' : '') + (adjacentEp(item, 1) ? 'n' : '') : ''].join('|');
    }
    function refreshRow() { if (rowSignature() !== rowSig) buildButtons(); }
    function buildButtons() {
      var list = [], ep = item && item.kind === 'episode' ? item : null;
      // Playback first: play / pause, rewind and fast forward (seeking only), previous / next episode,
      // the episode list and Go to time; then picture and sound; Sleep stays last.
      if (!live) list.push({ act: 'playpause', label: E.state === 'paused' ? '▶ ' + t('common.play') : '❚❚ ' + t('player.pause'), action: function () { E.togglePause(); buildButtons(); syncPaused(); } });
      if (!live && E.seekable()) {
        // Media glyphs stay left to right inside Arabic labels (LRE ... PDF: Chromium 38 has no isolates).
        list.push({ act: 'rw', label: '\u202A\u00AB\u00AB\u202C ' + t('player.rewind'), action: function () { skipKey(-1); } });
        list.push({ act: 'ff', label: t('player.forward') + ' \u202A\u00BB\u00BB\u202C', action: function () { skipKey(1); } });
      }
      if (ep && adjacentEp(ep, -1)) list.push({ act: 'prev', label: '\u202A\u2595\u25C0\u202C ' + t('player.prevEp'), action: function () { stepEpisode(-1, true); } });
      if (ep && adjacentEp(ep, 1)) list.push({ act: 'next', label: t('player.next') + ' \u202A▶▏\u202C', action: function () { stepEpisode(1, true); } });
      if (ep) list.push({ act: 'episodes', label: '\u2261 ' + t('player.episodes'), action: openEpisodes });
      if (!live && E.seekable()) list.push({ act: 'goto', label: t('player.goto'), action: gotoDialog });
      if (!live && E.seekable()) list.push({ act: 'restart', label: t('common.restart'), action: function () { E.seekTo(0); showOsd(false); } });
      list.push({ label: t('player.audio'), action: audioMenu });
      list.push({ label: t('player.subtitles'), action: subsMenu });
      list.push({ label: t('player.aspect'), action: aspectMenu });
      // Backup streams (item.alts): one at a time, the current connection closes first.
      if (E.item && E.urls.length > 1) list.push({ label: t('player.switchSource'), action: function () { switchSource(); } });
      // Quality: only when copies of known quality exist. Pinning one turns auto off for
      // this play; Auto hands it back (unless auto quality is off in Settings).
      var qi = E.qualityInfo();
      if (qi) list.push({ label: t('player.quality') + ': ' + (qi.auto ? t('quality.auto') + ' \u00B7 ' : '') + (ITV.titles.qualityLabel(qi.q) || t('player.backup')), action: qualityMenu });
      list.push({ label: t('player.streamInfo'), action: streamInfo });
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
      buttons.i = rowFocus(buttons.list[buttons.i], list, buttons.i);
      buttons.set(list, true);
      rowSig = rowSignature();
    }
    // Where focus goes when the row is rebuilt. It stays on the same control (an episode gained a
    // Previous control). When that control is gone it never falls on whatever slid into its place (that
    // was Next after Previous reached the first episode, so a second OK jumped forward again):
    // - the seek controls (rewind, fast forward, Go to time, restart) only hide while the next video
    //   loads, so focus waits on play / pause and goes back to them once they return;
    // - Previous / Next at the first / last episode go away for good: focus rests on play / pause.
    var TRANSIENT = { rw: 1, ff: 1, 'goto': 1, restart: 1 }, focusWant = null;
    function rowFocus(cur, list, i) {
      var was = cur && cur.act;
      if (focusWant && was !== 'playpause') focusWant = null; // the viewer moved on
      var want = focusWant || was;
      if (!want) return i; // controls without an id keep their place (live rows, menus)
      for (var j = 0; j < list.length; j++) if (list[j].act === want) { focusWant = null; return j; }
      if (TRANSIENT[want]) focusWant = want;
      for (j = 0; j < list.length; j++) if (list[j].act === 'playpause') return j;
      return 0;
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

    // Own channel number (the shared dialog Live TV uses too).
    function numberDialog() {
      ITV.channelNumberDialog(app, item, function () { updateInfo(); if (mode === 'buttons') buildButtons(); });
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
      // Started from the error box: it goes away only once a switch really happened (a cancelled menu keeps its buttons).
      if (errBox.className.indexOf('hidden') < 0) hideError();
      subsText.textContent = '';
      forgetApplied(); // another stream: its tracks may differ
      updateSource(); setStatus();
      if (mode === 'buttons') buildButtons();
    }
    function qualityMenu() {
      var qi = E.qualityInfo();
      if (!qi) return;
      var items = [];
      if (app.lib.pref('autoQuality') !== false) items.push({ label: t('quality.auto'), value: 'auto', active: qi.auto });
      qi.choices.forEach(function (c) {
        items.push({ label: ITV.titles.qualityLabel(c.q), value: c.idx, active: !qi.auto && qi.q === c.q });
      });
      UI.menu({ title: t('player.quality'), items: items, onPick: function (it) {
        if (it.value === 'auto') E.setQualityAuto();
        else E.setQuality(it.value);
        updateSource();
        if (mode === 'buttons') buildButtons();
      } });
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
      if (si.quality) rows.push(t('info.quality') + ': ' + ITV.titles.qualityLabel(si.quality) + (si.qualityAuto ? ' (' + t('quality.auto') + ')' : ''));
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

    /* ---------- remembered choices per series / channel (lane H1) ---------- */
    // The remembered audio / subtitle choice is looked up among the tracks the stream really has, by language, role
    // and codec (never by number). No fit: nothing changes and the profile defaults stand. A field the viewer chose by
    // hand in this play, or one already applied, is left alone. A field is retried when more tracks show up.
    function applyRemembered() {
      if (!remembered || (remDone.audio || manual.audio) && (remDone.sub || manual.sub)) return;
      var r = TP.resolve(remembered, E.audioTracks(), E.textTracks(), { audio: remDone.audio || manual.audio, sub: remDone.sub || manual.sub });
      if (r.audio && E.selectAudio(r.audio.index)) remDone.audio = true;
      if (r.sub === 'off') { if (E.selectText(-1)) { remDone.sub = true; subOff = true; subsText.textContent = ''; } }
      else if (r.sub && E.selectText(r.sub.index)) { remDone.sub = true; subOff = false; }
    }
    // A new load of the stream (first load, Try again, another source, a retry, a failover to a backup, the wait for the
    // network ending, another quality copy): its tracks are new and the engine selects its own defaults again, so what
    // was applied is applied again. What the viewer chose by hand (manual) is not forgotten: it still wins over the
    // remembered choice.
    function forgetApplied() { langApplied = false; remDone.audio = false; remDone.sub = false; subOff = null; manualStale.audio = true; manualStale.sub = true; }
    // After a reload the viewer's own pick goes back on (by language, role and codec), over the profile defaults.
    function reapplyManual() {
      var m;
      if (manual.audio && manualStale.audio && manualPick.audio && (m = TP.match(E.audioTracks(), manualPick.audio))) E.selectAudio(m.index);
      if (manual.sub && manualStale.sub) {
        if (manualPick.sub === 'off') { if (E.selectText(-1)) { subOff = true; subsText.textContent = ''; } }
        else if (manualPick.sub && (m = TP.match(E.textTracks(), manualPick.sub)) && E.selectText(m.index)) subOff = false;
      }
    }
    // Is the subtitle really Off now? The viewer's last explicit choice when there is one, else no active track.
    function subIsOff(tracks) { return subOff === null ? !activeOf(tracks) : subOff; }
    // Rows added to the audio / subtitle / picture menus: nothing in a private session or for a film.
    function rememberRows(field, value) {
      var sc = app.lib.canRememberTracks(item) ? app.lib.trackScope(item) : '';
      if (!sc) return [];
      var rows = [];
      if (value) rows.push({ label: t('player.remember.' + sc), value: 'remember', field: field, keep: value });
      if (remembered) rows.push({ label: t('player.rememberReset'), value: 'forget' });
      return rows;
    }
    // One toast per action. Returns true when the pick was one of the added rows.
    function rememberPick(it) {
      if (it.value === 'remember') {
        if (app.lib.rememberTrack(item, it.field, it.keep)) {
          remembered = app.lib.trackPrefs(item);
          if (it.field === 'audio') remDone.audio = true; else if (it.field === 'sub') remDone.sub = true;
          app.toast(t('player.remembered.' + app.lib.trackScope(item)));
        }
        return true;
      }
      if (it.value === 'forget') {
        var was = remembered;
        if (app.lib.resetTrackPrefs(item)) {
          remembered = null;
          // Back to what the profile says, in this play too. The profile's audio / subtitle language only takes over when
          // the profile has one and the stream has a matching track; otherwise the play keeps what the remembered
          // choice selected and the profile defaults only stand for the next play (the toast says which).
          curAspect = app.lib.pref('aspect'); E.setAspect(curAspect); manual.aspect = false;
          var subLang = app.lib.pref('subLang');
          var ap = E.applyLanguagePrefs(app.lib.pref('audioLang'), subLang) || {};
          if (ap.sub) { subOff = subLang === 'off'; manual.sub = false; }
          if (ap.audio) manual.audio = false; // the profile's choice replaced the viewer's pick in this play
          var stuck = (was && was.a && remDone.audio && !ap.audio) || (was && was.s && remDone.sub && !ap.sub);
          app.toast(t(stuck ? 'player.rememberReset.next' : 'player.rememberReset.done'));
        }
        return true;
      }
      return false;
    }
    function activeOf(tracks) { for (var i = 0; i < tracks.length; i++) if (tracks[i].active) return tracks[i]; return null; }

    // A stream that reports no tracks still reaches "Reset to profile defaults" when something is remembered (the
    // viewer would otherwise have no way back from a choice the stream cannot honour any more).
    function noTracksMenu(title, field) {
      var rows = rememberRows(field, null);
      if (!rows.length) { app.toast(t('player.noTracks')); return; }
      UI.menu({ title: title, text: t('player.noTracks'), items: rows, onPick: function (it) { rememberPick(it); } });
    }
    function audioMenu() {
      var tracks = E.audioTracks();
      if (!tracks.length) { noTracksMenu(t('player.audio'), 'audio'); return; }
      var items = tracks.map(function (tr) { return { label: tr.label || tr.lang || '?', value: tr.index, active: tr.active }; });
      items = items.concat(rememberRows('audio', TP.describe(activeOf(tracks))));
      UI.menu({ title: t('player.audio'), items: items, onPick: function (it) {
        if (rememberPick(it)) return;
        manual.audio = true; manualStale.audio = false;
        manualPick.audio = TP.describe(tracks.filter(function (x) { return x.index === it.value; })[0]);
        E.selectAudio(it.value);
      } });
    }
    function subsMenu() {
      var tracks = E.textTracks();
      if (!tracks.length) { noTracksMenu(t('player.subtitles'), 'sub'); return; }
      var off = subIsOff(tracks);
      var items = tracks.map(function (tr) { return { label: tr.label || tr.lang || '?', value: tr.index, active: tr.active && !off }; });
      items.unshift({ label: t('player.subsOff'), value: -1, active: off });
      if (E.canSubtitleDelay()) items.push({ label: t('player.subTiming') + (E.subDelay ? ' (' + (E.subDelay > 0 ? '+' : '') + E.subDelay.toFixed(1) + ')' : ''), value: 'timing' });
      var act = activeOf(tracks);
      items = items.concat(rememberRows('sub', off ? 'off' : act ? TP.describe(act) : null));
      UI.menu({ title: t('player.subtitles'), items: items, onPick: function (it) {
        if (it.value === 'timing') { setTimeout(function () { timingMenu(0); }, 0); return; }
        if (rememberPick(it)) return;
        manual.sub = true; manualStale.sub = false; subOff = it.value < 0;
        manualPick.sub = it.value < 0 ? 'off' : TP.describe(tracks.filter(function (x) { return x.index === it.value; })[0]);
        E.selectText(it.value); if (it.value < 0) subsText.textContent = '';
      } });
    }
    function aspectMenu() {
      var items = ASPECTS.map(function (a) { return { label: t('aspect.' + a), value: a, active: a === curAspect }; });
      items = items.concat(rememberRows('aspect', curAspect));
      UI.menu({ title: t('player.aspect'), items: items,
        onPick: function (it) {
          if (rememberPick(it)) return;
          manual.aspect = true; curAspect = it.value; app.lib.setPref('aspect', it.value); E.setAspect(it.value);
        } });
    }

    /* ---------- errors ---------- */
    function showError(code) {
      if (!active()) return;
      if (mode === 'list') closeList();
      // The error box takes the keys: the episodes panel (drawn above it) and Go to time close first.
      closeEpisodes(true); closeGoto();
      mode = 'error';
      osd.className = 'osd show'; buttons.setFocused(false);
      errMsg.textContent = errorText(code);
      errBox.className = 'player-error';
      syncPaused();
      cancelSeek();
      var list = [{ label: t('common.retry'), primary: true, action: function () { hideError(); E.retry(); } }];
      // The cause is not always the source, but when the source has others the viewer may pick one (their own action:
      // one connection at a time and a fresh budget, like the Switch source control).
      if (E.item && E.urls.length > 1 && errNext.indexOf('switch-source') >= 0) list.push({ label: t('player.switchSource'), action: function () { switchSource(); } });
      // The archive failed (or is not there yet): live is always one press away.
      if (item && item.liveOf) list.push({ label: '\u25CF ' + t('player.backToLive'), action: function () { hideError(); backToLive(); } });
      if (live && app.liveContext && app.liveContext.length > 1) list.push({ label: t('live.next') + ' ▼', action: function () { hideError(); zap(1, true); } });
      list.push({ label: t('common.back'), action: function () { hideError(); app.back(); } });
      errButtons.set(list); errButtons.setFocused(true);
    }
    // The provider's last account report says the subscription ended (Xtream status "expired", or an end date in the
    // past on a TV clock that can be trusted, and the report is not stale). Read from data the Subscription Center
    // already holds: nothing is requested.
    function accountEnded() {
      try {
        var src = item && app.sourceOf(item), rec = src && src.type === 'xtream' ? app.subState().s[src.id] : null;
        if (!rec) return false;
        var d = ITV.subscription.describe(src, rec, { now: Date.now(), online: true });
        if (d.check.kind !== 'done' || d.check.stale || d.clock !== 'ok') return false;
        return d.status.kind === 'expired' || (d.expiry.kind === 'date' && d.expiry.state === 'ended');
      } catch (e) { return false; }
    }
    // One message per cause the evidence supports (js/core/playerr.js); a failure it cannot place gets the generic one.
    var errNext = [];
    function errorText(code) {
      var src = item && app.sourceOf(item), diag = E.lastDiag;
      // The format the failed address really used (Auto on webOS asks for HLS), not the saved setting.
      var fmt = E.format();
      var c = PE.classify(code, diag, { online: !!ITV.platform.online(), live: live, sources: E.urls.length, account: { ended: accountEnded() },
        liveFormat: live && src && src.type === 'xtream' ? (fmt === 'hls' ? 'm3u8' : fmt === 'ts' ? 'ts' : '') : '' });
      errNext = c.next;
      var msg = c.args && c.cat === 'budget' ? ITV.i18n.plural(c.key, c.args.n) : t(c.key, c.args || undefined);
      return c.hint ? msg + ' ' + t(c.hint.key, c.hint.args) : msg;
    }
    function hideError() { errBox.className = 'player-error hidden'; mode = 'none'; osd.className = 'osd'; }

    /* ---------- next episode ---------- */
    function nextEp() { return item && item.kind === 'episode' ? adjacentEp(item, 1) : null; }
    // The episode before (-1) or after (+1) ep in its series, across seasons; null at either end.
    function adjacentEp(ep, dir) {
      var series = ep && app.catalog.get(ep.seriesId);
      return series ? PC.adjacentEpisode(flatEpisodes(series), ep.id, dir) : null;
    }
    // The series' episodes in one list, kept while its seasons stay the same (an Xtream list loaded on
    // demand, or a catalog refresh, brings new season arrays and so a new list).
    var flatFor = null, flatSeasons = null, flatN = -1, flatList = [];
    function flatEpisodes(series) {
      var seasons = series.seasons || [], n = 0;
      for (var i = 0; i < seasons.length; i++) n += (seasons[i].episodes || []).length;
      if (series !== flatFor || seasons !== flatSeasons || n !== flatN) {
        flatFor = series; flatSeasons = seasons; flatN = n; flatList = app.catalog.episodesOf(series);
      }
      return flatList;
    }
    function playNext() {
      var n = nextEp();
      hideNext();
      if (!n) { app.back(); return; }
      app.lib.addHistory(n);
      start({ item: n, startAt: app.lib.resumePosition(n.id) });
    }
    function showNext() {
      // The "Up next" box takes the keys: the episodes panel (drawn above it) and Go to time close first,
      // so the countdown is never running out of sight.
      closeEpisodes(true); closeGoto();
      var n = nextEp();
      if (!n) { app.back(); return; }
      mode = 'next';
      osd.className = 'osd';
      nextBox.className = 'next-box';
      syncPaused();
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

    /* ---------- previous / next episode (player controls PR) ---------- */
    function epLabel(ep) {
      return t('detail.epShort', { s: ep.season || '?', e: ep.episode || '?' }) + (ep.title ? '  \u00B7  ' + ep.title : '');
    }
    // Progress of the episode (or film) on screen, saved before another one replaces it.
    function saveCurrent() {
      if (live || !item || !E.item || E.item.id !== item.id) return;
      var d = E.duration();
      // Where the video really is: a skip that has not been applied yet is not progress (leaving the player saves the
      // same position).
      if (d) app.lib.saveProgress(item, E.position(), d);
    }
    // CH+/CH-, NEXT/PREV and the controls: one step per press from the episode already chosen; the
    // episode opens once the presses stop (immediate: at once, for the on-screen controls).
    function stepEpisode(dir, immediate) {
      if (!item || item.kind !== 'episode') return;
      var n = adjacentEp(epPending || item, dir);
      if (!n) { app.toast(t(dir > 0 ? 'player.noNextEp' : 'player.noPrevEp')); return; }
      epPending = n;
      app.toast(epLabel(n), 2000);
      clearT('ep');
      timers.ep = setTimeout(function () { var target = epPending; epPending = null; if (target) switchEpisode(target); }, immediate ? 0 : EP_DELAY);
    }
    // Plays ep in place of the current episode: its progress is saved first and ep starts where it was left.
    function switchEpisode(ep) {
      clearT('ep'); epPending = null;
      if (!ep) return;
      if (item && ep.id === item.id) return;
      if (!ep.url) { app.toast(t('detail.unavailable')); return; }
      saveCurrent();
      app.lib.addHistory(ep);
      app.notePlayedVersion(ep);
      app.toast(epLabel(ep), 2000);
      // Chosen from the controls row: the row stays up (focus on the same control when it still exists).
      var keepRow = mode === 'buttons';
      start({ item: ep, startAt: app.lib.resumePosition(ep.id) });
      if (keepRow) showOsd(true);
    }

    /* ---------- episodes panel (over the video, playback continues) ---------- */
    var epPanel = D.h('div', 'ep-panel hidden'), epHead = D.h('div', 'ep-panel-head'), epSeasons = D.h('div', 'ep-panel-seasons');
    var epBody = D.h('div', 'ep-panel-body'), epHint = D.h('div', 'zap-hint ep-panel-hint');
    epPanel.appendChild(epHead); epPanel.appendChild(epSeasons); epPanel.appendChild(epBody); epPanel.appendChild(epHint);
    el.appendChild(epPanel);
    var epSeries = null, epZone = 'eps', epLoading = false, epHintsN = -1;
    var epSeasonBtns = new UI.Buttons(epSeasons, { sticky: true });
    var epList = new UI.VList(epBody, {
      rowH: 136, height: 816,
      render: function (ep, idx, focused) {
        var playing = item && ep.id === item.id;
        var r = D.h('div', 'epp-row' + (playing ? ' playing' : ''));
        var th = D.h('div', 'epp-thumb');
        // A still only when the provider gives one; otherwise the episode number.
        if (ep.logo) th.appendChild(D.art(U.artUrl(ep.logo, 'w300'), ep.title || '', '', { priority: focused ? ITV.imgqueue.FOCUSED : ITV.imgqueue.NEXT }));
        else th.appendChild(D.h('span', 'epp-num', String(ep.episode || '')));
        r.appendChild(th);
        var txt = D.h('div', 'epp-text');
        var ttl = (ep.episode ? ep.episode + '. ' : '') + (ep.title || t('detail.episode', { n: ep.episode || '?' }));
        txt.appendChild(D.dirAuto(D.h('div', 'epp-title', ttl), ttl));
        var meta = [];
        if (playing) meta.push(t('player.epPlaying'));
        if (ep.duration) meta.push(t('common.minutes', { n: Math.round(ep.duration / 60) }));
        var p = app.lib.progressOf(ep.id);
        if (p && !playing) meta.push(ITV.i18n.plural('common.minLeft', Math.max(1, Math.round((p.dur - p.pos) / 60))));
        if (meta.length) txt.appendChild(D.metaLine('epp-meta', meta));
        var pct = playing && E.duration() ? E.position() / E.duration() : app.lib.percent(ep.id);
        if (pct > 0 && pct < 1) txt.appendChild(D.progressBar(pct));
        r.appendChild(txt);
        if (app.lib.isWatched(ep.id)) r.appendChild(D.h('div', 'epp-done', '\u2713'));
        return r;
      },
      onSelect: function (ep) { closeEpisodes(); if (!item || ep.id !== item.id) switchEpisode(ep); },
      empty: function () { return epLoading ? t('common.loading') : t('detail.noEpisodes'); }
    });
    function epSeasonsList() { return (epSeries && epSeries.seasons) || []; }
    function setEpZone(z) {
      epZone = z;
      epSeasonBtns.setFocused(z === 'seasons'); epList.setFocused(z === 'eps');
    }
    function epHints() {
      var n = epSeasonsList().length > 1 ? 2 : 1;
      if (n === epHintsN) return;
      epHintsN = n;
      D.clear(epHint);
      epHint.appendChild(D.hints([['ok', t('common.play')]].concat(n > 1 ? [['lr', t('player.hintSeason')]] : [], [['back', t('common.close')]])));
    }
    // Season sIdx in the list; focus the playing episode when it is in that season (else the first).
    function showSeason(sIdx) {
      var seasons = epSeasonsList();
      sIdx = U.clamp(sIdx, 0, Math.max(0, seasons.length - 1));
      epSeasonBtns.set(seasons.map(function (se, i) {
        return { label: se.name || t('detail.season', { n: se.season }), action: function () { showSeason(i); setEpZone('eps'); } };
      }), true);
      epSeasonBtns.i = sIdx; epSeasonBtns.render();
      epSeasons.style.display = seasons.length > 1 ? '' : 'none';
      var list = seasons[sIdx] ? seasons[sIdx].episodes : [], at = 0;
      for (var i = 0; i < list.length; i++) if (item && list[i].id === item.id) at = i;
      epList.setItems(list, at);
      epHints();
    }
    function openEpisodes() {
      if (!item || item.kind !== 'episode' || !active()) return;
      var series = app.catalog.get(item.seriesId);
      if (!series) { app.toast(t('detail.unavailable')); return; }
      if (mode === 'buttons' || mode === 'osd') { clearT('osd'); osd.className = 'osd'; buttons.setFocused(false); }
      mode = 'episodes'; epSeries = series;
      syncCine(); // the panel takes the screen; the cinematic pause stands down under it
      epHead.textContent = D.title(series); D.dirAuto(epHead, epHead.textContent);
      epPanel.className = 'ep-panel';
      // Xtream lists load on demand (normally already in from the detail page): say so while they come.
      epLoading = !epSeasonsList().length && app.needsSeriesInfo(series);
      if (epLoading) {
        epSeasons.style.display = 'none'; epList.setItems([]); epHints();
        app.loadSeriesInfo(series, function () {
          epLoading = false;
          if (mode === 'episodes' && epSeries === series) { showSeason(Math.max(0, PC.seasonIndexOf(epSeasonsList(), item.id))); setEpZone('eps'); }
        });
      } else showSeason(Math.max(0, PC.seasonIndexOf(epSeasonsList(), item.id)));
      setEpZone('eps');
      epTimer();
    }
    function epTimer() { clearT('epPanel'); timers.epPanel = setTimeout(closeEpisodes, EP_MS); }
    // quiet: another view (Up next, an error) takes over at once, so no OSD for a paused video.
    function closeEpisodes(quiet) {
      clearT('epPanel');
      epPanel.className = 'ep-panel hidden';
      if (mode !== 'episodes') return;
      mode = 'none'; epList.setFocused(false); epSeasonBtns.setFocused(false);
      syncCine();
      if (E.state === 'paused' && !quiet) showOsd(false);
    }
    function episodesKey(k) {
      epTimer();
      if (k === 'BACK' || k === 'BLUE') { closeEpisodes(); return true; }
      if (k === 'PLAY_PAUSE') { E.togglePause(); syncPaused(); return true; }
      if (k === 'PLAY') { E.resume(); syncPaused(); return true; }
      if (k === 'PAUSE') { E.pause(); syncPaused(); return true; }
      var seasons = epSeasonsList(), d = UI.hdir(k);
      // Left / Right change season from the pills or the list (mirrored in Arabic, like the pills).
      if (d && seasons.length > 1) {
        var to = epSeasonBtns.i + d;
        if (to >= 0 && to < seasons.length) { var z = epZone; showSeason(to); setEpZone(z); }
        return true;
      }
      if (epZone === 'seasons') {
        if (k === 'DOWN' || k === 'OK') setEpZone('eps');
        return true;
      }
      if (k === 'UP' && epList.i === 0 && seasons.length > 1) { setEpZone('seasons'); return true; }
      epList.key(k);
      return true;
    }

    /* ---------- fast forward / rewind (seeking only, steps grow while pressed) ---------- */
    // Keeps the controls row when it is up, otherwise shows the time bar.
    function pokeOsd() {
      if (mode === 'buttons') { updateTime(); osdTimer(true); }
      else if (mode === 'none' || mode === 'osd') showOsd(false);
      else updateTime();
    }
    function skipKey(dir) {
      if (live || !E.seekable()) return;
      var step = ramp.press(dir, Date.now()), sp = PC.skipParts(step);
      // A key repeat the ramp ignores (closer than its minimum gap to the last counted press) adds no distance and
      // leaves the indicator and the pending target as they are; it only keeps the controls up.
      if (!step) { if (seekTarget != null) pokeOsd(); return; }
      var base = seekTarget != null ? seekTarget : E.position();
      seekTarget = PC.seekTarget(base, dir, step, E.duration());
      var amount = t(sp.unit === 'min' ? 'unit.min' : 'unit.s', { n: sp.n });
      skipEl.textContent = '\u202A' + (dir > 0 ? '\u00BB\u00BB +' : '\u00AB\u00AB \u2212') + amount + '\u202C';
      skipEl.className = 'osd-skip show';
      clearT('skip'); timers.skip = setTimeout(function () { skipEl.className = 'osd-skip'; }, SKIP_SHOW);
      pokeOsd();
      clearT('seek');
      timers.seek = setTimeout(applySeek, SEEK_APPLY);
    }
    function applySeek() {
      if (seekTarget == null) return;
      E.seekTo(seekTarget); seekTarget = null; updateTime();
    }
    // A skip that has not been applied yet is dropped when what it was measured against goes away: another load of
    // the stream (a source or quality switch, a retry), a failure or the end. The newest request wins; the old target
    // belonged to a stream that is no longer there.
    function cancelSeek() {
      var had = seekTarget != null;
      clearT('seek'); seekTarget = null; ramp.reset();
      if (had && item && !live) updateTime();
    }

    /* ---------- Go to time ---------- */
    // The open dialog (UI.timeEntry's handle) and the item it was opened for: its time and range belong
    // to that item only, so it closes when another item starts, an episode ends or playback fails.
    var gotoModal = null, gotoItem = null;
    function closeGoto() {
      var m = gotoModal;
      gotoModal = gotoItem = null;
      // Ours only while its layer is still in the page (any other dialog replaces it and removes it).
      if (m && m.layer && m.layer.parentNode) UI.closeModal();
      if (previewTarget != null) { previewTarget = null; updateTime(); }
    }
    function gotoDialog() {
      if (live || !E.seekable()) return;
      var dur = E.duration(), pos = seekTarget != null ? seekTarget : E.position();
      clearT('seek'); seekTarget = null;
      gotoItem = item;
      gotoModal = UI.timeEntry({ title: t('player.goto'), value: pos, current: E.position(), max: dur, hours: dur >= 3600,
        onChange: function (sec) { previewTarget = sec; updateTime(); },
        onEnter: function (sec) {
          var forItem = gotoItem;
          gotoModal = gotoItem = null;
          previewTarget = null;
          // Never seek another video to a time checked against this one's length.
          if (!forItem || forItem !== item || E.item !== item) return true;
          E.seekTo(sec);
          setTimeout(function () { if (active()) { if (mode === 'buttons') buildButtons(); pokeOsd(); } }, 0);
          return true;
        },
        onCancel: function () { gotoModal = gotoItem = null; previewTarget = null; updateTime(); } });
    }

    /* ---------- seeking (VOD) ---------- */
    function seekKey(dir, big) {
      if (!E.seekable()) return;
      var now = Date.now();
      seekStreak = now - lastSeekKey < 900 ? seekStreak + 1 : 0;
      lastSeekKey = now;
      var step = big ? 60 : seekStreak > 8 ? 60 : seekStreak > 3 ? 30 : 10;
      var base = seekTarget != null ? seekTarget : E.position();
      seekTarget = PC.seekTarget(base, dir, step, E.duration());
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
      closeList(); closeEpisodes(); closeGoto();
      clearT('seek'); seekTarget = null; ramp.reset();
      pausedAt = 0;
      // The same item again while the engine is still on it (back from a dialog or the guide, a second start of the same
      // channel): the viewer's manual choices of this play stand. A new play, or one the engine stopped, starts clean.
      var keep = !!(item && p.item && item.id === p.item.id && E.item && E.item.id === p.item.id && E.state !== 'idle' && E.state !== 'error');
      item = p.item;
      live = item.kind === 'live';
      syncCinema();
      if (!keep) { forgetApplied(); manual.audio = false; manual.sub = false; manual.aspect = false; manualPick.audio = null; manualPick.sub = null; }
      remembered = app.lib.trackPrefs(item);
      if (!(keep && manual.aspect)) curAspect = remembered && remembered.p ? remembered.p : app.lib.pref('aspect');
      E.setAspect(curAspect);
      subsText.textContent = ''; clearT('subs');
      hideError(); hideNext();
      E.setRect(null);
      // Live: backup sources are the channel's own backup URLs and its station's other channels (round 7).
      var urls = p.urls, ls = live && !urls ? app.liveSources(item) : null;
      srcLabels = ls ? ls.labels : null;
      if (ls) urls = ls.urls;
      // Auto quality ladder: the station copies' known qualities (live), or a film's
      // same-language, same-codec versions. Anything else (episodes, catch-up, a single
      // copy) gets none and plays exactly as before.
      var levels = ls ? ls.levels : null, startIdx = 0;
      if (!live && !urls) {
        var lad = app.movieLadder(item);
        if (lad) {
          urls = lad.urls; levels = lad.levels; startIdx = lad.startIdx;
          srcLabels = lad.items.map(function (v, i) {
            return ITV.titles.qualityLabel(lad.levels[i]) || t('player.backup');
          });
        }
      }
      E.play(item, { startAt: live ? 0 : (p.startAt || 0), urls: urls, urlIdx: startIdx,
        quality: app.qualityOpts(levels),
        force: !(E.item && E.item.id === item.id && E.state !== 'error' && E.state !== 'idle') });
      showOsd(false);
      setStatus();
    }

    /* ---------- remote media keys (video) ---------- */
    // Episodes: NEXT / PREV and CH+ / CH- step to the next / previous episode (CH keys only zap on live
    // channels; a catch-up programme keeps CH = back to live). -1, +1 or 0.
    function epKeyDir(k) {
      if (!item || item.kind !== 'episode') return 0;
      return k === 'NEXT' || k === 'CH_UP' ? 1 : k === 'PREV' || k === 'CH_DOWN' ? -1 : 0;
    }
    function vodMediaKey(k) {
      if (item.liveOf && (k === 'CH_UP' || k === 'CH_DOWN')) { backToLive(); return true; }
      var ed = epKeyDir(k);
      if (ed) { stepEpisode(ed); return true; }
      // FF / RW step through 10 s, 30 s, 1 min, 5 min; a film's NEXT / PREV keys do the same.
      if (k === 'FF' || k === 'NEXT') { skipKey(1); return true; }
      if (k === 'RW' || k === 'PREV') { skipKey(-1); return true; }
      if (k === 'PLAY_PAUSE') { E.togglePause(); afterPauseKey(); return true; }
      if (k === 'PLAY') { E.resume(); afterPauseKey(); return true; }
      if (k === 'PAUSE') { E.pause(); afterPauseKey(); return true; }
      if (k === CIN.KEY && CIN.eligible('player', item.kind)) { toggleCinema(); return true; }
      if (k === 'BLUE' && item.kind === 'episode') { openEpisodes(); return true; }
      if (k === 'GREEN' && E.seekable()) { gotoDialog(); return true; }
      return false;
    }
    function afterPauseKey() { if (mode === 'buttons') { buildButtons(); pokeOsd(); } else showOsd(false); syncPaused(); }

    E.on('state', function () {
      if (!active()) return;
      // A paused live stream that reconnected by itself (the provider dropped the idle connection) is
      // live again: forget the pause so Play does not jump back into the archive.
      if (pausedAt && live && E.state === 'playing') { pausedAt = 0; showOsd(false); }
      if (E.state === 'loading') forgetApplied(); // a retry, a failover or the end of a network wait: a fresh load
      setStatus();
      if (mode === 'buttons') buildButtons();
      else if (mode === 'osd' && !live) refreshRow(); // buffering / playing flips while seeking change nothing in it
    });
    // The OSD is hidden under the episodes panel and the channel list: no redraw on every tick there
    // (closing them shows it again through showOsd, which redraws it).
    E.on('time', function () { if (active() && mode !== 'none' && mode !== 'episodes' && mode !== 'list') updateTime(); });
    // Every load of the stream (also a retry, a Try again, another source) brings new tracks and engine defaults. The
    // engine's own automatic reconnects and backup failovers do not announce a load, but they pass through 'loading'.
    E.on('load', forgetApplied);
    E.on('load', cancelSeek);
    E.on('tracks', function () {
      if (!active()) return;
      if (!langApplied) {
        langApplied = true;
        var subLang = app.lib.pref('subLang');
        // A field the viewer chose by hand is not given to the profile defaults again after a reload.
        var ap = E.applyLanguagePrefs(manual.audio ? '' : app.lib.pref('audioLang'), manual.sub ? '' : subLang) || {};
        if (ap.sub) subOff = subLang === 'off';
        reapplyManual();
      }
      applyRemembered();
    });
    E.on('subtitle', function (s) {
      if (!active()) return;
      subsText.textContent = s && s.text ? String(s.text).replace(/<[^>]*>/g, '') : '';
      clearT('subs');
      if (s && s.ms) timers.subs = setTimeout(function () { subsText.textContent = ''; }, s.ms);
    });
    E.on('quality', function (d) {
      if (!active()) return;
      if (d && (d.action === 'down' || d.action === 'up' || d.action === 'manual')) {
        subsText.textContent = ''; forgetApplied(); // a different copy: tracks may differ
      }
      updateSource();
      if (mode === 'buttons') buildButtons();
      else if (mode === 'osd') refreshRow();
    });
    E.on('error', function (code, it) { if (active() && it === item) showError(code); });
    E.on('ended', function (it) {
      if (!active() || it !== item) return;
      cancelSeek();
      if (item.liveOf) { backToLive(); return; } // caught up with live
      // A film that ends with Go to time open leaves the player (app.back alone would only close the dialog).
      closeGoto();
      if (item.kind === 'episode') showNext(); else app.back();
    });

    return {
      el: el,
      helpVariant: function () { return mode === 'buttons' ? 'buttons' : live ? 'live' : item && item.kind === 'episode' ? 'ep' : 'vod'; },
      // A reminder switched channel while the player was open (live or a movie).
      switchTo: function (ch) { app.lib.flush(); app.lib.addHistory(ch); start({ item: ch }); },
      enter: function (p, isBack) {
        if (!isBack) return start(p);
        // Back from the guide: the channel kept playing in its corner window; if it stopped, start it again.
        if ((E.state === 'idle' || E.state === 'error' || E.state === 'ended') && item) return start({ item: item, startAt: live ? 0 : app.lib.resumePosition(item.id) });
        syncCinema();
        E.setAspect(curAspect); // leave() gave the engine back to the profile's picture; this play's own is back on
        E.setRect(null); showOsd(false);
      },
      leave: function (next) {
        for (var k in timers) if (timers.hasOwnProperty(k)) clearT(k);
        hideError(); hideNext();
        if (mode === 'list') closeList();
        closeEpisodes(); closeGoto();
        osd.className = 'osd'; mode = 'none'; seekTarget = null; zapItem = null; epPending = null; previewTarget = null;
        skipEl.className = 'osd-skip'; pauseEl.className = 'osd-pause'; ramp.reset();
        dropCine(); // no backdrop raster or logo load is kept behind another screen
        bufOn = false; bufText = ''; bufEl.className = 'player-buffer'; bufEl.textContent = '';
        if (next === 'guide') { if (!live) E.stop(); } // live keeps playing in the guide's corner window
        else if (next === 'live' && live && app.lib.pref('preview')) { /* keeps playing in the preview box */ }
        else if (next === 'home' && live && item && app.homeBgWanted() && !app.isBlocked(item)) { /* keeps playing behind Home */ }
        else E.stop();
        // The player stops owning the engine here: whatever keeps (or later starts) on it - the Live TV preview, the
        // guide's corner window, the Home background - shows the profile's picture, not this series' or channel's.
        // (The viewer's own choice in this play is kept in curAspect for when the player is entered again.)
        E.setAspect(app.lib.pref('aspect'));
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
          // A failed episode never traps the viewer either: the next or previous one is one press away.
          var ed = epKeyDir(k);
          if (ed && adjacentEp(item, ed)) { hideError(); stepEpisode(ed, true); return true; }
          if (live && /^D\d$/.test(k)) { hideError(); mode = 'none'; } else { errButtons.key(k); return true; }
        }
        if (mode === 'next') { if (k === 'BACK') { hideNext(); return false; } nextButtons.key(k); return true; }
        if (mode === 'episodes') return episodesKey(k);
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
        // Video media keys work the same with or without the controls row on screen.
        if (!live && vodMediaKey(k)) return true;
        if (mode === 'buttons') {
          if (k === 'UP' || k === 'DOWN' || k === 'BACK') { mode = 'osd'; buttons.setFocused(false); hideOsd(); return true; }
          focusWant = null; buttons.key(k); osdTimer(true); return true;
        }
        if (/^D\d$/.test(k)) { ITV.numberEntry(app, k.charAt(1), function (ch) { app.liveContext = app.visibleLive(); start({ item: ch }); app.lib.addHistory(ch); }); return true; }
        if (ITV.numberEntry.key(k)) return true;
        if (k === 'BACK') {
          // Live: right after zapping, the first Back hides the channel banner and the next one leaves.
          if (live && mode === 'osd' && !zapItem && Date.now() - lastZap < CIN.osdMs(false, false)) { clearT('osd'); hideOsd(); lastZap = 0; return true; }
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
        if (k === 'OK') { E.togglePause(); showOsd(false); return true; }
        if (k === 'UP' || k === 'DOWN') { showOsd(true); return true; }
        return true;
      },
      click: function (tg) {
        var n = tg; while (n && n !== el) {
          if (n === btnEl) { focusWant = null; return buttons.click(tg); }
          if (n === errBtns) return errButtons.click(tg);
          if (n === nextBtns) return nextButtons.click(tg);
          if (n === listBody) { listTimer(); return chList.click(tg); }
          if (n === epSeasons) { epTimer(); setEpZone('seasons'); return epSeasonBtns.click(tg); }
          if (n === epBody) { epTimer(); setEpZone('eps'); return epList.click(tg); }
          if (n === cinemaBadge) { if (!live) toggleCinema(); return true; }
          if (n === epPanel) return true;
          if (n === listEl) return true;
          n = n.parentNode;
        }
        if (mode === 'none') showOsd(true); else hideOsd();
      }
    };
  };
})(this);
