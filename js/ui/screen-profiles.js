/* Profiles: "Who's watching?" and adding or editing a profile (name, Kids). */
(function (root) {
  'use strict';
  var ITV = root.ITV, D = ITV.dom, UI = ITV.ui, U = ITV.util, t = ITV.i18n.t;
  var PROF = ITV.library.profiles;
  var COLORS = ['#c0392b', '#2471a3', '#1e8449', '#b7950b', '#7d3c98', '#ca6f1e'];

  function avatar(p, i) {
    var a = D.h('div', 'prof-avatar');
    a.style.backgroundColor = COLORS[i % COLORS.length];
    var name = p ? ITV.app.profileName(p) : '+';
    a.appendChild(D.h('span', 'prof-initial', p ? name.charAt(0).toUpperCase() : '+'));
    return a;
  }

  ITV.screens.profiles = function (app) {
    var el = D.h('div', 'scr scr-profiles');
    el.appendChild(D.h('div', 'prof-title', t('profile.who')));
    var tilesEl = D.h('div', 'prof-tiles');
    el.appendChild(tilesEl);
    el.appendChild(D.hints([['ok', t('profile.choose')], ['yellow', t('profile.edit')], ['back', '']]));
    var list = [], i = 0;

    function render() {
      list = PROF.list(app.store);
      var items = list.slice();
      if (items.length < PROF.MAX) items.push(null); // "Add profile"
      i = U.clamp(i, 0, items.length - 1);
      D.clear(tilesEl);
      items.forEach(function (p, k) {
        var tile = D.h('div', 'prof-tile' + (k === i ? ' focused' : '') + (p && app.profile && p.id === app.profile.id ? ' current' : ''));
        tile.setAttribute('data-i', k);
        tile.appendChild(avatar(p, k));
        var name = p ? app.profileName(p) : t('profile.add');
        tile.appendChild(D.dirAuto(D.h('div', 'prof-name', name), name));
        if (p && p.kids) tile.appendChild(D.h('div', 'prof-kids', t('profile.kids')));
        tilesEl.appendChild(tile);
      });
      return items;
    }
    function count() { return list.length < PROF.MAX ? list.length + 1 : list.length; }
    function choose() {
      var p = list[i];
      if (!p) { if (list.length < PROF.MAX) app.requirePin(function () { app.go('profileEdit', {}); }); return; }
      var startup = el.getAttribute('data-startup') === '1';
      app.switchProfile(p.id, function () { if (startup) app.startupKept(); else app.back(); }, startup);
    }
    function edit() { var p = list[i]; if (p) app.requirePin(function () { app.go('profileEdit', { id: p.id }); }); }
    function focusTo(k) { i = k; render(); }

    return {
      el: el,
      enter: function (p, isBack) {
        el.setAttribute('data-startup', p && p.startup ? '1' : el.getAttribute('data-startup') || '0');
        if (!isBack) {
          list = PROF.list(app.store);
          i = 0; for (var k = 0; k < list.length; k++) if (app.profile && list[k].id === app.profile.id) i = k;
        }
        render();
      },
      leave: function (next) { if (next !== 'profileEdit') el.setAttribute('data-startup', '0'); }, // editing keeps the startup rules
      key: function (k) {
        var d = UI.hdir(k);
        if (d) { focusTo(U.clamp(i + d, 0, count() - 1)); return true; }
        if (k === 'OK') { choose(); return true; }
        if (k === 'YELLOW') { edit(); return true; }
        // At startup Back keeps the profile used last, with the same PIN rule as choosing it.
        if (k === 'BACK') {
          if (el.getAttribute('data-startup') !== '1' || !app.profile) return false;
          app.switchProfile(app.profile.id, app.startupKept, true);
          return true;
        }
        return true;
      },
      click: function (tg) {
        var n = tg; while (n && n !== el && !(n.getAttribute && n.getAttribute('data-i'))) n = n.parentNode;
        if (!n || n === el) return false;
        var k = +n.getAttribute('data-i');
        if (k !== i) { focusTo(k); return true; }
        if (!UI.pointer.hovering) choose();
        return true;
      }
    };
  };

  ITV.screens.profileEdit = function (app) {
    var el = D.h('div', 'scr scr-profedit');
    var head = D.h('div', 'prof-title');
    var field = D.h('div', 'search-field prof-field');
    var kbEl = D.h('div', 'kb');
    var btnEl = D.h('div', 'prof-buttons');
    el.appendChild(head); el.appendChild(field); el.appendChild(kbEl); el.appendChild(btnEl);
    var editing = null, kids = false, zone = 'kb';
    var kb = new UI.Keyboard(kbEl, { layout: ITV.i18n.current() === 'ar' ? 'ar' : 'en', onChange: function (txt) { setName(txt); } });
    var buttons = new UI.Buttons(btnEl);
    function setName(txt) { kb.setText(txt.slice(0, 20)); field.textContent = kb.text; D.dirAuto(field, kb.text); }
    function setZone(z) { zone = z; kb.setFocused(z === 'kb'); buttons.setFocused(z === 'btns'); }
    function build() {
      var list = [{ label: t('profile.kids') + ': ' + (kids ? t('common.on') : t('common.off')), action: function () { kids = !kids; build(); } },
        { label: t('profile.save'), primary: true, action: save }];
      var first = PROF.list(app.store)[0];
      if (editing && editing.id !== first.id) list.push({ label: t('common.remove'), action: remove });
      buttons.set(list, true);
    }
    function save() {
      var name = kb.text.replace(/^\s+|\s+$/g, '');
      var p = PROF.put(app.store, { id: editing ? editing.id : null, name: name, kids: kids });
      if (!p) { app.toast(t('profile.full')); return; }
      var current = app.profile && p.id === app.profile.id;
      if (current) { app.profile = p; app.refreshScreens(); }
      // A Kids profile is only locked once there is a PIN: offer to set one.
      if (kids && !app.lib.hasPin()) {
        app.back();
        setTimeout(function () { UI.confirm(t('profile.pinAsk'), function () { setTimeout(function () { app.newPin(); }, 0); }, t('set.pinAdd')); }, 0);
        return;
      }
      app.back();
    }
    function remove() {
      UI.confirm(t('profile.removeConfirm', { n: app.profileName(editing) }), function () {
        var wasCurrent = app.profile && editing.id === app.profile.id;
        if (wasCurrent) app.lib.closed = true; // nothing of the removed profile is saved on the way out
        PROF.remove(app.store, editing.id);
        if (wasCurrent) { app.switchProfile(PROF.list(app.store)[0].id, null, false, true); return; }
        app.back();
      }, t('common.remove'), { safe: true });
    }
    return {
      el: el,
      enter: function (p, isBack) {
        if (isBack) { setZone(zone); return; }
        editing = p && p.id ? PROF.get(app.store, p.id) : null;
        kids = !!(editing && editing.kids);
        head.textContent = editing ? t('profile.edit') : t('profile.add');
        setName(editing ? editing.name || '' : '');
        build(); setZone('kb');
      },
      key: function (k) {
        if (zone === 'kb') {
          if (kb.key(k)) return true;
          if (k === 'DOWN') { setZone('btns'); return true; }
          return k !== 'BACK';
        }
        if (k === 'UP') { setZone('kb'); return true; }
        if (k === 'BACK') return false;
        buttons.key(k); return true;
      },
      click: function (tg) {
        var n = tg; while (n && n !== el) { if (n === kbEl) { setZone('kb'); return kb.click(tg); } if (n === btnEl) { setZone('btns'); return buttons.click(tg); } n = n.parentNode; }
      }
    };
  };
})(this);
