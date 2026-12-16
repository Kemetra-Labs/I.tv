/*
 * Update notice. Once per launch, a few seconds after boot, the app asks GitHub for the latest
 * published release of Kemetra-Labs/I.tv and compares its tag with the running version. A newer
 * release earns one toast; everything else is silent.
 *  - GitHub Releases, not the repository head: a release is a version the owner actually packaged,
 *    so viewers are never told to install something that does not exist yet. Until the first
 *    release is published the endpoint answers 404 and the check stays silent.
 *  - The request carries nothing about the viewer: no account, no source, no identifier — the same
 *    anonymous GET for every TV. It can be switched off in Settings > About (pref updateCheck).
 *  - Every failure is silent by design: offline, DNS, timeout, rate limit (403), no release yet
 *    (404), malformed JSON, an unparsable tag. The callback answers null and the app carries on.
 *  - No self-update: TVs install packages manually, so the notice only names the version and says
 *    to install the new package over this one (sources and settings are kept).
 * XHR only (fetch is missing on the oldest TV engines). Node tests inject a fake XHR.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  var LATEST_URL = 'https://api.github.com/repos/Kemetra-Labs/I.tv/releases/latest';
  var TIMEOUT_MS = 10000;

  // 'v1.2.3' / '1.2' / '1.2.3-beta' -> [1, 2, 3] / [1, 2, 0]; anything else -> null.
  // Only the leading dotted numbers count; a suffix after them is ignored.
  function parseVersion(v) {
    var m = /^\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?\s*$/.exec(String(v == null ? '' : v));
    if (!m) return null;
    return [+m[1], +(m[2] || 0), +(m[3] || 0)];
  }

  // -1 / 0 / 1, or null when either side does not parse.
  function compareVersions(a, b) {
    var x = parseVersion(a), y = parseVersion(b), i;
    if (!x || !y) return null;
    for (i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return 0;
  }

  function isNewer(latest, current) { return compareVersions(latest, current) === 1; }

  /*
   * check({current, enabled, xhr}, cb): cb({version}) only when a strictly newer release exists,
   * cb(null) in every other case — switched off, offline, any HTTP or parse failure, same or older
   * version. Never throws and never calls back twice. With enabled === false no request is made.
   */
  function check(opts, cb) {
    opts = opts || {};
    var done = false;
    function finish(r) { if (!done) { done = true; if (cb) cb(r); } }
    if (opts.enabled === false || !parseVersion(opts.current)) { finish(null); return; }
    var xhr;
    try {
      xhr = opts.xhr ? opts.xhr() : new XMLHttpRequest();
      xhr.open('GET', LATEST_URL, true);
      xhr.timeout = TIMEOUT_MS;
      xhr.setRequestHeader('Accept', 'application/vnd.github+json');
      xhr.onload = function () {
        try {
          if (xhr.status !== 200) return finish(null); // 404: no release yet; 403: rate limited
          var tag = (JSON.parse(xhr.responseText) || {}).tag_name;
          if (typeof tag !== 'string') return finish(null);
          if (!isNewer(tag, opts.current)) return finish(null);
          finish({ version: parseVersion(tag).join('.') });
        } catch (e) { finish(null); }
      };
      xhr.onerror = function () { finish(null); };
      xhr.ontimeout = function () { finish(null); };
      xhr.send();
    } catch (e) { finish(null); }
  }

  var api = { check: check, parseVersion: parseVersion, compareVersions: compareVersions, isNewer: isNewer, LATEST_URL: LATEST_URL };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.update = api; }
})(this);
