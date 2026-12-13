/* I.tv: IPTV launcher for LG webOS. ES5 for compatibility with older webOS TVs. */
(function () {
  'use strict';

  var KEY = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13,
    BACK: 461, ESC: 27, BACKSPACE: 8,
    RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406,
    CH_UP: 33, CH_DOWN: 34, PLAY: 415, PAUSE: 19, PLAY_PAUSE: 10252, STOP: 413
  };
  var GROUP_ROWS = 14, CHANNEL_ROWS = 11;
  var SPECIAL = { FAV: '__fav', ALL: '__all', RECENT: '__recent', SEARCH: '__search', SETTINGS: '__settings' };

  var $ = function (id) { return document.getElementById(id); };

  var state = {
    screen: 'home',
    channels: [],
    groups: [],
    groupIdx: 1,
    view: [],
    chanIdx: 0,
    zone: 'groups',
    playing: -1,
    favorites: Store.get('favorites', []),
    recent: Store.get('recent', []),
    searchTerm: '',
    settingsFocus: 0,
    mode: Store.get('mode', 'm3u'),
    prevScreen: 'home'
  };

  var timers = {};

  /* ---------- helpers ---------- */

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function toast(msg, ms) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(timers.toast);
    timers.toast = setTimeout(function () { t.classList.add('hidden'); }, ms || 2500);
  }

  function loading(on, text) {
    $('loading').classList.toggle('hidden', !on);
    if (text) $('loadingText').textContent = text;
  }

  function show(name) {
    ['home', 'player', 'settings', 'search'].forEach(function (s) {
      $(s).classList.toggle('hidden', s !== name);
    });
    state.screen = name;
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function windowStart(idx, total, rows) {
    return clamp(idx - Math.floor(rows / 2), 0, Math.max(0, total - rows));
  }

  function chKey(ch) { return ch.url; }
  function isFav(ch) { return state.favorites.indexOf(chKey(ch)) >= 0; }

  function tickClock() {
    var d = new Date();
    var h = d.getHours(), m = d.getMinutes();
    $('clock').textContent = (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  /* ---------- playlist loading ---------- */

  function fetchText(url, cb) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.timeout = 30000;
    xhr.onload = function () {
      // status 0 happens for local files packaged with the app
      if ((xhr.status >= 200 && xhr.status < 300) || (xhr.status === 0 && xhr.responseText)) cb(null, xhr.responseText);
      else cb(new Error('HTTP ' + xhr.status));
    };
    xhr.onerror = function () { cb(new Error('Network error')); };
    xhr.ontimeout = function () { cb(new Error('Timed out')); };
    xhr.send();
  }

  function playlistUrl() {
    var src = Store.get('source', null);
    if (!src) return null;
    if (src.mode === 'xtream') return M3U.xtreamUrl(src.server, src.user, src.pass);
    if (src.mode === 'demo') return 'sample/demo.m3u';
    return src.url;
  }

  function loadPlaylist(done) {
    var url = playlistUrl();
    if (!url) { openSettings(); return; }
    loading(true, 'Loading playlist…');
    fetchText(url, function (err, text) {
      loading(false);
      if (err) {
        toast('Could not load playlist: ' + err.message, 4000);
        if (done) done(err);
        if (!state.channels.length) openSettings('Could not load playlist (' + err.message + '). Check the link.');
        return;
      }
      var list = M3U.parse(text);
      if (!list.length) {
        if (done) done(new Error('empty'));
        openSettings('The playlist has no channels. Check the link.');
        return;
      }
      setChannels(list);
      toast(list.length + ' channels loaded');
      if (done) done(null);
    });
  }

  function setChannels(list) {
    state.channels = list;
    var seen = {}, names = [];
    list.forEach(function (c) {
      if (!seen[c.group]) { seen[c.group] = true; names.push(c.group); }
    });
    state.groups = [
      { id: SPECIAL.SEARCH, name: '🔍  Search' },
      { id: SPECIAL.ALL, name: 'All channels' },
      { id: SPECIAL.FAV, name: '★  Favorites' },
      { id: SPECIAL.RECENT, name: '⟲  Recently watched' }
    ].concat(names.map(function (n) { return { id: n, name: n }; }))
     .concat([{ id: SPECIAL.SETTINGS, name: '⚙  Settings' }]);
    var last = Store.get('lastGroup', SPECIAL.ALL);
    state.groupIdx = 1;
    for (var i = 0; i < state.groups.length; i++) if (state.groups[i].id === last) state.groupIdx = i;
    state.zone = 'groups';
    selectGroup(state.groupIdx, true);
    show('home');
  }

  /* ---------- home screen ---------- */

  function buildView(groupId) {
    var chans = state.channels;
    if (groupId === SPECIAL.ALL) return chans.slice();
    if (groupId === SPECIAL.FAV) return chans.filter(isFav);
    if (groupId === SPECIAL.RECENT) {
      return state.recent.map(function (u) {
        for (var i = 0; i < chans.length; i++) if (chans[i].url === u) return chans[i];
        return null;
      }).filter(Boolean);
    }
    if (groupId === SPECIAL.SEARCH) {
      var q = state.searchTerm.toLowerCase();
      return q ? chans.filter(function (c) { return c.name.toLowerCase().indexOf(q) >= 0; }) : [];
    }
    return chans.filter(function (c) { return c.group === groupId; });
  }

  function selectGroup(idx, keepZone) {
    state.groupIdx = clamp(idx, 0, state.groups.length - 1);
    var g = state.groups[state.groupIdx];
    if (g.id !== SPECIAL.SETTINGS && g.id !== SPECIAL.SEARCH) {
      state.view = buildView(g.id);
      state.chanIdx = 0;
      Store.set('lastGroup', g.id);
    }
    renderGroups();
    renderChannels();
    if (!keepZone) schedulePreview();
  }

  function renderGroups() {
    var box = $('groups');
    box.innerHTML = '';
    var start = windowStart(state.groupIdx, state.groups.length, GROUP_ROWS);
    for (var i = start; i < Math.min(start + GROUP_ROWS, state.groups.length); i++) {
      var g = state.groups[i];
      var item = el('div', 'item group', g.name);
      if (i === state.groupIdx) item.classList.add(state.zone === 'groups' ? 'focused' : 'active');
      item.setAttribute('data-idx', i);
      box.appendChild(item);
    }
  }

  function renderChannels() {
    var g = state.groups[state.groupIdx];
    var title = g.id === SPECIAL.SEARCH ? (state.searchTerm ? 'Search: "' + state.searchTerm + '"' : 'Search') : g.name;
    if (g.id === SPECIAL.SETTINGS) title = 'Settings';
    $('channelHeader').textContent = title + (state.view.length ? '  ·  ' + state.view.length : '');
    var ul = $('channels');
    ul.innerHTML = '';
    if (!state.view.length) {
      var msg = g.id === SPECIAL.FAV ? 'No favorites yet. Press the yellow button on a channel to add it.' :
        g.id === SPECIAL.SEARCH ? 'Press OK to search.' :
        g.id === SPECIAL.SETTINGS ? 'Press OK to change your playlist.' : 'No channels here.';
      ul.appendChild(el('li', 'empty', msg));
      return;
    }
    var start = windowStart(state.chanIdx, state.view.length, CHANNEL_ROWS);
    for (var i = start; i < Math.min(start + CHANNEL_ROWS, state.view.length); i++) {
      var c = state.view[i];
      var li = el('li', 'item channel');
      li.setAttribute('data-idx', i);
      if (i === state.chanIdx && state.zone === 'channels') li.classList.add('focused');
      li.appendChild(el('span', 'num', String(c.num)));
      var logo = el('span', 'logo');
      if (c.logo) {
        var img = el('img');
        img.src = c.logo;
        img.onerror = function () { this.parentNode && this.parentNode.removeChild(this); };
        logo.appendChild(img);
      }
      li.appendChild(logo);
      li.appendChild(el('span', 'name', c.name));
      if (isFav(c)) li.appendChild(el('span', 'fav', '★'));
      ul.appendChild(li);
    }
  }

  function schedulePreview() {
    clearTimeout(timers.preview);
    var v = $('previewVideo');
    var ch = state.zone === 'channels' ? state.view[state.chanIdx] : null;
    renderPreviewInfo(ch);
    if (!ch) { stopVideo(v); $('previewEmpty').classList.remove('hidden'); return; }
    timers.preview = setTimeout(function () {
      if (state.screen !== 'home') return;
      $('previewEmpty').classList.add('hidden');
      playIn(v, ch.url);
    }, 800);
  }

  function renderPreviewInfo(ch) {
    var box = $('previewInfo');
    box.innerHTML = '';
    if (!ch) return;
    box.appendChild(el('div', 'p-name', ch.num + '  ' + ch.name));
    box.appendChild(el('div', 'p-group', ch.group + (isFav(ch) ? '  ·  ★ Favorite' : '')));
  }

  function activateGroup() {
    var g = state.groups[state.groupIdx];
    if (g.id === SPECIAL.SETTINGS) return openSettings();
    if (g.id === SPECIAL.SEARCH) return openSearch();
    if (state.view.length) { state.zone = 'channels'; renderGroups(); renderChannels(); schedulePreview(); }
  }

  function homeKey(k) {
    if (state.zone === 'groups') {
      if (k === KEY.UP) selectGroup(state.groupIdx - 1, true);
      else if (k === KEY.DOWN) selectGroup(state.groupIdx + 1, true);
      else if (k === KEY.RIGHT || k === KEY.ENTER) activateGroup();
      else return false;
      return true;
    }
    var n = state.view.length;
    if (k === KEY.UP) moveChannel(-1);
    else if (k === KEY.DOWN) moveChannel(1);
    else if (k === KEY.CH_UP) moveChannel(-CHANNEL_ROWS);
    else if (k === KEY.CH_DOWN) moveChannel(CHANNEL_ROWS);
    else if (k === KEY.LEFT) { state.zone = 'groups'; renderGroups(); renderChannels(); schedulePreview(); }
    else if (k === KEY.ENTER && n) playChannel(state.chanIdx);
    else if (k === KEY.YELLOW && n) toggleFavorite(state.view[state.chanIdx]);
    else return false;
    return true;
  }

  function moveChannel(delta) {
    if (!state.view.length) return;
    state.chanIdx = clamp(state.chanIdx + delta, 0, state.view.length - 1);
    renderChannels();
    schedulePreview();
  }

  function toggleFavorite(ch) {
    if (!ch) return;
    var k = chKey(ch), i = state.favorites.indexOf(k);
    if (i >= 0) { state.favorites.splice(i, 1); toast('Removed from favorites'); }
    else { state.favorites.push(k); toast('Added to favorites'); }
    Store.set('favorites', state.favorites);
    if (state.screen === 'home') {
      if (state.groups[state.groupIdx].id === SPECIAL.FAV) {
        state.view = buildView(SPECIAL.FAV);
        state.chanIdx = clamp(state.chanIdx, 0, Math.max(0, state.view.length - 1));
      }
      renderChannels();
      renderPreviewInfo(state.view[state.chanIdx]);
    }
  }

  /* ---------- player ---------- */

  function stopVideo(v) {
    try { v.pause(); } catch (e) { /* ignore */ }
    v.removeAttribute('src');
    try { v.load(); } catch (e) { /* ignore */ }
  }

  function playIn(v, url) {
    stopVideo(v);
    v.src = url;
    var p = v.play();
    if (p && p.catch) p.catch(function () { /* autoplay or format errors are reported via 'error' */ });
  }

  function playChannel(idx) {
    clearTimeout(timers.preview);
    stopVideo($('previewVideo'));
    state.playing = clamp(idx, 0, state.view.length - 1);
    state.chanIdx = state.playing;
    var ch = state.view[state.playing];
    show('player');
    setStatus('Connecting…');
    showOsd(ch);
    playIn($('video'), ch.url);
    addRecent(ch);
  }

  function addRecent(ch) {
    var k = chKey(ch);
    state.recent = [k].concat(state.recent.filter(function (u) { return u !== k; })).slice(0, 30);
    Store.set('recent', state.recent);
  }

  function setStatus(s) { $('osdStatus').textContent = s || ''; }

  function showOsd(ch) {
    ch = ch || state.view[state.playing];
    if (!ch) return;
    $('osdNum').textContent = ch.num;
    $('osdName').textContent = ch.name + (isFav(ch) ? '  ★' : '');
    $('osdGroup').textContent = ch.group;
    var logo = $('osdLogo');
    if (ch.logo) { logo.src = ch.logo; logo.style.display = ''; } else { logo.style.display = 'none'; }
    $('osd').classList.add('visible');
    clearTimeout(timers.osd);
    timers.osd = setTimeout(function () { $('osd').classList.remove('visible'); }, 4000);
  }

  function zap(delta) {
    if (!state.view.length) return;
    var n = state.view.length;
    playChannel((state.playing + delta + n) % n);
  }

  function exitPlayer() {
    stopVideo($('video'));
    clearTimeout(timers.num);
    $('numEntry').classList.add('hidden');
    show('home');
    state.zone = 'channels';
    renderGroups();
    renderChannels();
    schedulePreview();
  }

  function numberKey(digit) {
    var box = $('numEntry');
    var cur = box.classList.contains('hidden') ? '' : box.textContent;
    if (cur.length >= 5) cur = '';
    box.textContent = cur + digit;
    box.classList.remove('hidden');
    clearTimeout(timers.num);
    timers.num = setTimeout(function () {
      var num = parseInt(box.textContent, 10);
      box.classList.add('hidden');
      var target = null;
      for (var i = 0; i < state.channels.length; i++) if (state.channels[i].num === num) target = state.channels[i];
      if (!target) { toast('No channel ' + num); return; }
      // Jump within the current list if present, otherwise switch to "All channels".
      var idx = state.view.indexOf(target);
      if (idx < 0) {
        for (var g = 0; g < state.groups.length; g++) if (state.groups[g].id === SPECIAL.ALL) state.groupIdx = g;
        state.view = buildView(SPECIAL.ALL);
        idx = state.view.indexOf(target);
      }
      playChannel(idx);
    }, 1500);
  }

  function playerKey(k) {
    var v = $('video');
    if (k === KEY.UP || k === KEY.CH_UP) zap(-1);
    else if (k === KEY.DOWN || k === KEY.CH_DOWN) zap(1);
    else if (k === KEY.ENTER || k === KEY.LEFT || k === KEY.RIGHT) showOsd();
    else if (k === KEY.YELLOW) { toggleFavorite(state.view[state.playing]); showOsd(); }
    else if (k === KEY.PAUSE) v.pause();
    else if (k === KEY.PLAY) v.play();
    else if (k === KEY.PLAY_PAUSE) { if (v.paused) v.play(); else v.pause(); }
    else if (k === KEY.STOP || isBack(k)) exitPlayer();
    else if (k >= 48 && k <= 57) numberKey(k - 48);
    else if (k >= 96 && k <= 105) numberKey(k - 96);
    else return false;
    return true;
  }

  function wireVideo() {
    var v = $('video');
    v.addEventListener('playing', function () { setStatus(''); });
    v.addEventListener('waiting', function () { setStatus('Buffering…'); });
    v.addEventListener('error', function () { setStatus('Stream unavailable'); $('osd').classList.add('visible'); clearTimeout(timers.osd); });
    v.addEventListener('ended', function () { setStatus('Stream ended'); });
    $('previewVideo').addEventListener('error', function () {
      $('previewEmpty').textContent = 'Preview unavailable';
      $('previewEmpty').classList.remove('hidden');
    });
    $('previewVideo').addEventListener('playing', function () {
      $('previewEmpty').textContent = 'Select a channel';
    });
  }

  /* ---------- settings & search forms ---------- */

  function focusables(screen) {
    return Array.prototype.filter.call($(screen).querySelectorAll('.focusable'), function (e) {
      return e.offsetParent !== null;
    });
  }

  function focusForm(screen, idx) {
    var list = focusables(screen);
    state.settingsFocus = clamp(idx, 0, list.length - 1);
    list.forEach(function (e, i) { e.classList.toggle('focused', i === state.settingsFocus); });
    var cur = list[state.settingsFocus];
    if (document.activeElement && document.activeElement !== cur && document.activeElement.blur) document.activeElement.blur();
    return cur;
  }

  function setMode(mode) {
    state.mode = mode;
    $('formM3u').classList.toggle('hidden', mode !== 'm3u');
    $('formXtream').classList.toggle('hidden', mode !== 'xtream');
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
      t.classList.toggle('selected', t.getAttribute('data-mode') === mode);
    });
  }

  function openSettings(message) {
    clearTimeout(timers.preview);
    stopVideo($('previewVideo'));
    var src = Store.get('source', {}) || {};
    $('m3uUrl').value = src.mode === 'm3u' ? (src.url || '') : '';
    $('xtServer').value = src.server || '';
    $('xtUser').value = src.user || '';
    $('xtPass').value = src.pass || '';
    setMode(src.mode === 'xtream' ? 'xtream' : 'm3u');
    $('settingsMsg').textContent = message || '';
    $('btnCancel').style.display = state.channels.length ? '' : 'none';
    show('settings');
    focusForm('settings', 0);
  }

  function saveSettings() {
    var src;
    if (state.mode === 'xtream') {
      var server = $('xtServer').value.trim(), user = $('xtUser').value.trim(), pass = $('xtPass').value;
      if (!server || !user) { $('settingsMsg').textContent = 'Enter the server address and username.'; return; }
      if (!/^https?:\/\//i.test(server)) server = 'http://' + server;
      src = { mode: 'xtream', server: server, user: user, pass: pass };
    } else {
      var url = $('m3uUrl').value.trim();
      if (!url) { $('settingsMsg').textContent = 'Enter a playlist link.'; return; }
      if (!/^https?:\/\//i.test(url)) url = 'http://' + url;
      src = { mode: 'm3u', url: url };
    }
    Store.set('source', src);
    Store.set('lastGroup', SPECIAL.ALL);
    loadPlaylist();
  }

  function loadDemo() {
    Store.set('source', { mode: 'demo' });
    Store.set('lastGroup', SPECIAL.ALL);
    loadPlaylist();
  }

  function cancelForm() {
    if (state.channels.length) { show('home'); renderGroups(); renderChannels(); schedulePreview(); }
  }

  function openSearch() {
    $('searchInput').value = state.searchTerm;
    show('search');
    focusForm('search', 0);
  }

  function doSearch() {
    state.searchTerm = $('searchInput').value.trim();
    show('home');
    for (var i = 0; i < state.groups.length; i++) if (state.groups[i].id === SPECIAL.SEARCH) state.groupIdx = i;
    state.view = buildView(SPECIAL.SEARCH);
    state.chanIdx = 0;
    state.zone = state.view.length ? 'channels' : 'groups';
    renderGroups();
    renderChannels();
    schedulePreview();
    if (!state.view.length) toast('No channels match "' + state.searchTerm + '"');
  }

  function formKey(screen, k) {
    var list = focusables(screen);
    var cur = list[state.settingsFocus];
    var typing = document.activeElement === cur && cur && cur.tagName === 'INPUT';
    if (isBack(k)) {
      if (typing && k === KEY.BACKSPACE) return false; // let backspace delete text
      if (typing) { cur.blur(); return true; }
      cancelForm();
      return true;
    }
    if (k === KEY.UP || (k === KEY.LEFT && !typing)) { focusForm(screen, state.settingsFocus - 1); return true; }
    if (k === KEY.DOWN || (k === KEY.RIGHT && !typing)) { focusForm(screen, state.settingsFocus + 1); return true; }
    if (k === KEY.ENTER) {
      if (!cur) return true;
      if (cur.tagName === 'INPUT') {
        if (typing) { cur.blur(); focusForm(screen, state.settingsFocus + 1); }
        else cur.focus(); // opens the webOS on-screen keyboard
        return true;
      }
      cur.click();
      return true;
    }
    return false;
  }

  function isBack(k) { return k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE; }

  /* ---------- input wiring ---------- */

  function exitApp() {
    if (window.webOS && typeof window.webOS.platformBack === 'function') window.webOS.platformBack();
    else window.close();
  }

  function onKey(e) {
    var k = e.keyCode;
    var handled = false;
    if (state.screen === 'player') handled = playerKey(k);
    else if (state.screen === 'settings' || state.screen === 'search') handled = formKey(state.screen, k);
    else if (state.screen === 'home') {
      if (k === KEY.RED) { openSettings(); handled = true; }
      else if (k === KEY.GREEN) { openSearch(); handled = true; }
      else if (isBack(k)) {
        handled = true;
        if (state.zone === 'channels') { state.zone = 'groups'; renderGroups(); renderChannels(); schedulePreview(); }
        else exitApp();
      } else handled = homeKey(k);
    }
    if (handled) e.preventDefault();
  }

  function onClick(e) {
    var t = e.target;
    while (t && t !== document.body && !t.getAttribute('data-idx')) t = t.parentNode;
    if (!t || t === document.body) return;
    var idx = parseInt(t.getAttribute('data-idx'), 10);
    if (t.classList.contains('group')) { state.zone = 'groups'; selectGroup(idx, true); activateGroup(); }
    else if (t.classList.contains('channel')) {
      if (state.zone === 'channels' && state.chanIdx === idx) playChannel(idx);
      else { state.zone = 'channels'; state.chanIdx = idx; renderGroups(); renderChannels(); schedulePreview(); }
    }
  }

  function onWheel(e) {
    if (state.screen !== 'home') return;
    var d = e.deltaY > 0 ? 1 : -1;
    if (state.zone === 'groups') selectGroup(state.groupIdx + d, true);
    else moveChannel(d);
  }

  function init() {
    document.addEventListener('keydown', onKey);
    $('groups').addEventListener('click', onClick);
    $('channels').addEventListener('click', onClick);
    document.addEventListener('wheel', onWheel);
    $('player').addEventListener('click', function () { showOsd(); });
    wireVideo();

    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
      t.addEventListener('click', function () { setMode(t.getAttribute('data-mode')); });
    });
    $('btnSave').addEventListener('click', saveSettings);
    $('btnDemo').addEventListener('click', loadDemo);
    $('btnCancel').addEventListener('click', cancelForm);
    $('btnSearch').addEventListener('click', doSearch);
    $('btnSearchCancel').addEventListener('click', cancelForm);
    $('searchInput').addEventListener('keydown', function (e) { if (e.keyCode === KEY.ENTER) { e.stopPropagation(); e.preventDefault(); doSearch(); } });

    // Pause playback when the app goes to the background (webOS fires visibilitychange).
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { $('video').pause(); stopVideo($('previewVideo')); }
      else if (state.screen === 'player') $('video').play();
      else if (state.screen === 'home') schedulePreview();
    });

    tickClock();
    setInterval(tickClock, 15000);
    loadPlaylist();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
