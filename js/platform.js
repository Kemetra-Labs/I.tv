/*
 * Platform adapter: LG webOS, Samsung Tizen, or a desktop browser (development only).
 * Everything platform-specific (keys, exit, lifecycle, player choice) lives here.
 */
(function (root) {
  'use strict';
  var ITV = root.ITV;
  var ua = (root.navigator && root.navigator.userAgent) || '';

  var isTizen = !!(root.tizen && root.tizen.tvinputdevice) || /Tizen/i.test(ua);
  var isWebos = !isTizen && (!!root.PalmSystem || !!root.webOSSystem || !!root.webOS || /Web0S|webOS/i.test(ua));
  var name = isTizen ? 'tizen' : isWebos ? 'webos' : 'browser';

  // Logical keys. Codes from LG and Samsung remote-control guides.
  var KEYS = {
    LEFT: [37], UP: [38], RIGHT: [39], DOWN: [40], OK: [13],
    BACK: [461, 10009, 27, 8], // webOS Back, Tizen Back, Esc/Backspace on desktop
    RED: [403, 82], GREEN: [404, 71], YELLOW: [405, 89], BLUE: [406, 66], // desktop: R G Y B
    CH_UP: [33, 427], CH_DOWN: [34, 428],
    PLAY: [415], PAUSE: [19], PLAY_PAUSE: [10252, 32], STOP: [413],
    FF: [417, 190], RW: [412, 188], NEXT: [10233], PREV: [10232],
    INFO: [457, 73], GUIDE: [458, 69], EXIT: [10182]
  };
  var CODE = {};
  for (var k in KEYS) if (KEYS.hasOwnProperty(k)) for (var i = 0; i < KEYS[k].length; i++) CODE[KEYS[k][i]] = k;

  function keyOf(e) {
    var c = e.keyCode;
    var typing = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
    if (typing && ((c >= 65 && c <= 90) || c === 32 || c === 8 || (c >= 48 && c <= 57) || (c >= 96 && c <= 105) || c === 188 || c === 190)) return '';
    var name = CODE[c] || '';
    // Letter shortcuts only make sense on desktop; ignore them while typing.
    if (name && c >= 65 && c <= 90 && (isTizen || isWebos)) return '';
    if (!name && c >= 48 && c <= 57) return 'D' + (c - 48);
    if (!name && c >= 96 && c <= 105) return 'D' + (c - 96);
    return name;
  }

  function registerKeys() {
    if (!isTizen) return;
    var wanted = ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind',
      'MediaTrackNext', 'MediaTrackPrevious', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue',
      'ChannelUp', 'ChannelDown', 'PreviousChannel', 'Info', 'Guide', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
    try {
      var supported = {};
      root.tizen.tvinputdevice.getSupportedKeys().forEach(function (key) { supported[key.name] = key.code; });
      var list = wanted.filter(function (n) { return supported.hasOwnProperty(n); });
      // Use the codes the TV reports rather than hard-coded ones.
      list.forEach(function (n) {
        var logical = { MediaPlayPause: 'PLAY_PAUSE', MediaPlay: 'PLAY', MediaPause: 'PAUSE', MediaStop: 'STOP',
          MediaFastForward: 'FF', MediaRewind: 'RW', MediaTrackNext: 'NEXT', MediaTrackPrevious: 'PREV',
          ColorF0Red: 'RED', ColorF1Green: 'GREEN', ColorF2Yellow: 'YELLOW', ColorF3Blue: 'BLUE',
          ChannelUp: 'CH_UP', ChannelDown: 'CH_DOWN', PreviousChannel: 'PREV_CH', Info: 'INFO', Guide: 'GUIDE' }[n];
        if (logical) CODE[supported[n]] = logical;
      });
      if (root.tizen.tvinputdevice.registerKeyBatch) root.tizen.tvinputdevice.registerKeyBatch(list);
      else list.forEach(function (n) { root.tizen.tvinputdevice.registerKey(n); });
    } catch (e) { /* older firmware: arrows, OK and Back still work */ }
  }

  function exit() {
    try {
      if (isTizen) { root.tizen.application.getCurrentApplication().exit(); return; }
      if (isWebos) {
        // window.close() exits a webOS app; platformBack() returns to the launcher.
        if (root.webOS && typeof root.webOS.platformBack === 'function') { root.webOS.platformBack(); return; }
      }
      root.close();
    } catch (e) { root.close(); }
  }

  // onBackground / onForeground for suspend/resume (both platforms fire visibilitychange).
  function lifecycle(onBackground, onForeground) {
    var evt = typeof document.hidden !== 'undefined' ? 'visibilitychange' : 'webkitvisibilitychange';
    document.addEventListener(evt, function () {
      var hidden = document.hidden || document.webkitHidden;
      if (hidden) onBackground(); else onForeground();
    });
    // webOS: launched again while running (needs handlesRelaunch in appinfo.json).
    document.addEventListener('webOSRelaunch', function () {
      try { (root.webOSSystem || root.PalmSystem).activate(); } catch (e) { /* ignore */ }
      onForeground();
    });
    root.addEventListener('pagehide', onBackground);
  }

  function online() { return root.navigator.onLine !== false; }
  // fn(true|false) on the browser's 'online' / 'offline' events (both TV engines fire them; webOS also
  // has a Luna connection-manager service, not used here: it needs a service call per check).
  // navigator.onLine === false is reliable; true only means "a network interface is up".
  function onNetwork(fn) {
    if (!root.addEventListener) return;
    root.addEventListener('online', function () { fn(true); });
    root.addEventListener('offline', function () { fn(false); });
  }

  // Returns a player adapter for this platform.
  function createAdapter(videoEl, avplayEl) {
    if (isTizen && ITV.AvplayAdapter && ITV.AvplayAdapter.isAvailable()) {
      videoEl.style.display = 'none';
      avplayEl.style.display = 'block';
      return new ITV.AvplayAdapter(avplayEl);
    }
    if (avplayEl && avplayEl.parentNode) avplayEl.parentNode.removeChild(avplayEl);
    return new ITV.Html5Adapter(videoEl);
  }

  function info() {
    return { name: name, ua: ua, engine: (ua.match(/Chrome\/(\d+)/) || [])[1] || '?' };
  }

  ITV.platform = { name: name, isTizen: isTizen, isWebos: isWebos, keyOf: keyOf, registerKeys: registerKeys, exit: exit,
    lifecycle: lifecycle, online: online, onNetwork: onNetwork, createAdapter: createAdapter, info: info };
})(this);
