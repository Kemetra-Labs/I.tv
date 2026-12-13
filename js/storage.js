/* Small wrapper around localStorage (persists on webOS across app restarts). */
(function (root) {
  'use strict';
  var PREFIX = 'itv.';
  root.Store = {
    get: function (key, fallback) {
      try {
        var v = localStorage.getItem(PREFIX + key);
        return v === null ? fallback : JSON.parse(v);
      } catch (e) { return fallback; }
    },
    set: function (key, value) {
      try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch (e) { /* quota */ }
    }
  };
})(this);
