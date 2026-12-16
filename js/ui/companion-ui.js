/*
 * Phone companion on the TV screen: the app adapter the protocol's Ops use (dialogs, the focused text field,
 * the password question), the Settings > Phone companion rows, and wiring into the app's lifecycle.
 * Everything the phone sends was validated by js/core/companion.js before it reaches this file.
 */
(function (root) {
  'use strict';
  var ITV = root.ITV, C = ITV.companion, UI = ITV.ui, U = ITV.util, I18N = ITV.i18n, t = I18N.t;
  var LRE = '\u202a', PDF = '\u202c'; // addresses, codes and dates read left to right inside Arabic lines

  // The screen side of Ops (see js/core/companion.js).
  function adapter(app) {
    var asking = false;
    function modal() {
      var m = UI.modalInfo();
      if (!m) return '';
      if (m.kind === 'menu' && m.tag === 'companion') return 'confirm';
      return m.kind;
    }
    function target() {
      var m = UI.modalInfo();
      if (m) {
        if (m.kind === 'pin') return { kind: 'pin', secret: true };
        if (m.kind === 'prompt' && m.setText) {
          return { kind: 'prompt', secret: m.secret, apply: function (s, submit) { m.setText(s); if (submit && m.submit) m.submit(); } };
        }
        return null;
      }
      var top = app.top();
      if (!top) return null;
      if (top.companionField) { var f = top.companionField(); if (f) return f; }
      var ae = document.activeElement;
      if (ae && ae.tagName === 'INPUT' && top.el && top.el.contains && top.el.contains(ae)) {
        return { kind: 'input', secret: ae.type === 'password', apply: function (s, submit) {
          ae.value = ae.maxLength > 0 ? s.slice(0, ae.maxLength) : s;
          try { var ev = document.createEvent('Event'); ev.initEvent('input', true, false); ae.dispatchEvent(ev); } catch (e) { /* old engines */ }
          if (submit) app.remoteKey('OK');
        } };
      }
      return null;
    }
    function field() {
      var tg = target();
      if (!tg) return 'none';
      if (tg.kind === 'pin' || tg.secret) return 'password';
      return tg.kind === 'search' ? 'search' : 'text';
    }
    // Asks the TV user (never shows the text). A prompt that was open comes back afterwards.
    function confirmSecret(phoneName, cb) {
      if (asking) { cb(false); return; }
      asking = true;
      var m = UI.modalInfo(), reopen = m && m.kind === 'prompt' ? m.reopen : null, before = reopen && m.text ? m.text() : '';
      var done = false, timer = null;
      function finish(ok) {
        if (done) return;
        done = true; asking = false;
        if (timer) clearTimeout(timer);
        if (reopen) reopen(before);
        cb(ok);
      }
      UI.confirm(t('cp.pwAsk', { p: phoneName || '?' }), function () { finish(true); }, t('cp.pwAllow'), { safe: true, tag: 'companion', onNo: function () { finish(false); } });
      timer = setTimeout(function () {
        timer = null;
        var mm = UI.modalInfo();
        if (mm && mm.tag === 'companion') UI.closeModal();
        finish(false);
      }, C.LIMITS.CONFIRM_MS);
    }
    return { modal: modal, target: target, field: field, confirmSecret: confirmSecret, toast: function (key, vars) { app.toast(t(key, vars)); } };
  }

  function tvName() {
    var p = ITV.platform ? ITV.platform.name : '';
    var base = (ITV.brand && ITV.brand.NAME) || 'Zezo T.V';
    return base + (p === 'webos' ? ' (webOS)' : p === 'tizen' ? ' (Tizen)' : '');
  }

  // Called once from boot (js/app.js). Off by default: nothing connects until the setting is on.
  function attach(app) {
    var ops = new C.Ops(app, adapter(app));
    var link = new ITV.companionLink.Link({
      store: app.store, host: ops, WS: root.WebSocket, tvName: tvName(), now: function () { return Date.now(); },
      onChange: function () { if (app.onCompanionChange) app.onCompanionChange(); }
    });
    app.companion = link;
    if (link.enabled() && root.WebSocket) setTimeout(function () { if (link.status === 'off') link.start(); }, 1000);
    return link;
  }

  function secs(ms) { return Math.max(1, Math.ceil(ms / 1000)); }
  function mmss(ms) { var s = secs(ms); return Math.floor(s / 60) + ':' + U.pad2(s % 60); }
  function fmtDate(ms) { if (!ms) return ''; var d = new Date(ms); return d.getFullYear() + '-' + U.pad2(d.getMonth() + 1) + '-' + U.pad2(d.getDate()) + ' ' + U.formatTime(ms); }
  function statusText(i) {
    var p = i.phone || '?';
    switch (i.status) {
      case 'code': return t('cp.st.code', { p: p });
      case 'pairing': return t('cp.st.pairing', { p: p });
      case 'connected': return t('cp.st.connected', { p: p });
      case 'retry': return t('cp.st.retry', { n: secs(i.retryIn) });
      case 'busy': return t('cp.st.busy', { n: secs(i.retryIn) });
      case 'locked': return t('cp.st.locked', { n: secs(i.lockIn) });
      default: return t('cp.st.' + (/^(off|noaddr|connecting|waiting|refused|revoked|failed|expired|version|paused|norandom)$/.test(i.status) ? i.status : 'connecting'));
    }
  }

  // Settings > Phone companion. Turning it on, the address, pairing and removing phones wait for the PIN when one is set.
  function rows(app, refill) {
    var L = app.companion, out = [], guard = app.requirePin;
    if (!L) return out;
    var on = L.enabled(), info = L.info();
    function editAddress() {
      UI.prompt({ title: t('cp.addr'), note: t('cp.addrNote'), value: L.address(), layout: 'ip', layouts: ['ip'], ltr: true, space: false, maxLen: 21,
        onDone: function (txt) {
          if (!String(txt || '').replace(/\s+/g, '')) return;
          var r = L.setAddress(txt);
          app.toast(r.ok ? t('cp.addrSaved') : t('cp.addrErr.' + r.error), r.ok ? 2800 : 6000);
          refill();
        } });
    }
    out.push({ id: 'cpOn', label: t('cp.enable'), value: on ? t('common.on') : t('common.off'), note: t('cp.enableNote'), action: function () {
      guard(function () {
        if (!on && !C.hasRandom()) { app.toast(t('cp.st.norandom'), 6000); return; }
        L.setEnabled(!on);
        refill();
        if (!on && !L.address()) setTimeout(editAddress, 0);
      });
    } });
    out.push({ id: 'cpAddr', label: t('cp.addr'), value: L.address() ? LRE + L.address() + PDF : t('cp.addrNone'), note: t('cp.addrNote'),
      action: function () { guard(editAddress); } });
    if (on) out.push({ id: 'cpStatus', label: t('cp.status'), value: statusText(info), info: true });
    if (on && info.code) {
      out.push({ id: 'cpCode', label: t('cp.code'), value: LRE + info.code.slice(0, 3) + ' ' + info.code.slice(3) + PDF,
        note: t('cp.codeNote', { t: LRE + mmss(info.codeLeft) + PDF }), info: true, code: true });
    }
    if (on) out.push({ id: 'cpPair', label: t('cp.pairNew'), note: t('cp.pairNewNote'), action: function () { guard(function () { L.pairNew(); refill(); }); } });
    var live = L.connectedPhoneId();
    L.phones().forEach(function (p) {
      out.push({ id: 'cpPhone', label: p.name, value: p.id === live ? t('cp.phoneNow') : p.lastSeen ? t('cp.phoneSeen', { d: LRE + fmtDate(p.lastSeen) + PDF }) : '',
        note: t('cp.phoneNote'), action: function () {
          guard(function () {
            UI.confirm(t('cp.revokeConfirm', { p: p.name }), function () { L.revoke(p.id); app.toast(t('cp.revoked', { p: p.name })); refill(); },
              t('cp.revoke'), { safe: true });
          });
        } });
    });
    out.push({ label: t('cp.security'), info: true });
    return out;
  }

  ITV.companionUI = { attach: attach, rows: rows, adapter: adapter, statusText: statusText };
})(this);
