// Shared by the TMDB tests (people, franchise): a fake XHR that answers from a handler (no network),
// an in-memory cache and a TMDB client on a fake clock whose timers run at once.
var TM = require('../../js/core/tmdb.js');
var V3 = '0123456789abcdef0123456789abcdef';
function world(handler) {
  var w = { sent: [], now: 0 };
  w.xhr = function () {
    var x = { headers: {}, status: 0, responseText: '' };
    x.open = function (m, url) { x.url = url; };
    x.setRequestHeader = function () {};
    x.getResponseHeader = function () { return null; };
    x.send = function () { w.sent.push(x.url); var r = handler(x.url); x.status = r.status; x.responseText = JSON.stringify(r.body || {}); x.onload(); };
    return x;
  };
  w.cache = { m: {}, get: function (k, cb) { cb(null, w.cache.m[k] || null); }, set: function (k, v, cb) { w.cache.m[k] = v; if (cb) cb(null); } };
  w.client = function () { return new TM.Client({ key: V3, cache: w.cache, xhr: w.xhr, now: function () { return w.now; }, setTimeout: function (fn, ms) { w.now += ms; fn(); } }); };
  return w;
}
module.exports = { V3: V3, world: world };
