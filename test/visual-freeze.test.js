// Visual freeze guards (UX/UI council recommendations 4-5, 2026-12-16): the declared visual
// system in the css/app.css header cannot drift silently. No text under the 24 px floor, amber
// #ffb347 means favorite or next episode only, focus is the one 4 px white ring (6 px yellow in
// High contrast), letter-spacing never breaks Arabic joining, the core text/background pairs keep
// WCAG AA contrast (>= 4.5:1), and every text class is covered by Large text and High contrast
// or sits on a documented exception list. The exception lists only shrink: adding an entry means
// raising its cap in the same commit, with the reason written next to it.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var raw = fs.readFileSync(path.join(__dirname, '..', 'css', 'app.css'), 'utf8');
var css = raw.replace(/\/\*[\s\S]*?\*\//g, '');
var rules = [];
css.replace(/([^{}]+)\{([^{}]*)\}/g, function (m, s, d) { rules.push({ s: s.trim(), d: d }); return m; });
function selectors(r) { return r.s.split(',').map(function (x) { return x.trim(); }); }

test('freeze is declared in the css header', function () {
  assert(/VISUAL FREEZE/.test(raw), 'header declares the freeze');
  assert(/favorites and next episode ONLY/.test(raw), 'header declares the amber meaning');
});

test('no text under the 24 px floor', function () {
  var bad = [];
  rules.forEach(function (r) {
    var m = r.d.match(/font-size:\s*(\d+(?:\.\d+)?)px/);
    if (m && +m[1] < 24) bad.push(r.s + ' { font-size: ' + m[1] + 'px }');
  });
  assert.deepStrictEqual(bad, [], 'font sizes under 24 px: ' + bad.join('; '));
});

test('amber #ffb347 means favorite or next episode only', function () {
  var allowed = ['.badge.fav', '.chan-fav', '.next-count', '.ep-next', '[dir=rtl] .ep-next', '.ep-tag'];
  var bad = [];
  rules.forEach(function (r) {
    if (r.d.indexOf('#ffb347') < 0) return;
    selectors(r).forEach(function (sel) { if (allowed.indexOf(sel) < 0) bad.push(sel); });
  });
  assert.deepStrictEqual(bad, [], 'amber outside favorite/next: ' + bad.join(', '));
});

test('focus is the one 4 px white ring (6 px yellow in High contrast)', function () {
  // The three former exceptions, plus the health report found with them.
  ['.form-field.focused .form-input', '.prof-tile.focused .prof-avatar', '.card-chip.focused',
   '.health-report.focused'].forEach(function (sel) {
    var ok = rules.some(function (r) {
      return selectors(r).indexOf(sel) >= 0 && /box-shadow:[^;]*0 0 0 4px #fff/.test(r.d);
    });
    assert(ok, sel + ' carries the 4 px white ring');
  });
  // No focused rule may draw a thinner ring.
  var bad = [];
  rules.forEach(function (r) {
    if (r.s.indexOf('.focused') < 0) return;
    var m = r.d.match(/box-shadow:([^;]+)/);
    if (!m) return;
    m[1].split(',').forEach(function (part) {
      var w = part.match(/0 0 0 (\d+)px/);
      if (w && +w[1] < 4) bad.push(r.s + ' ring ' + w[1] + 'px');
    });
  });
  assert.deepStrictEqual(bad, [], 'focus rings under 4 px: ' + bad.join('; '));
});

test('letter-spacing never breaks Arabic joining', function () {
  // Classes that may keep letter-spacing in Arabic: Latin letters, digits or codes only.
  var latinOnly = ['.qbadge', '.pin-digits', '.xfer-text', '.osd-pause-icon'];
  var reset = {};
  rules.forEach(function (r) {
    if (!/letter-spacing:\s*0(px)?\s*(;|$)/.test(r.d)) return;
    selectors(r).forEach(function (sel) {
      var m = sel.match(/^\[dir=rtl\] \.([\w-]+)$/);
      if (m) reset[m[1]] = true;
    });
  });
  var bad = [];
  rules.forEach(function (r) {
    var m = r.d.match(/letter-spacing:\s*(-?\d+(?:\.\d+)?)px/);
    if (!m || +m[1] === 0) return;
    selectors(r).forEach(function (sel) {
      if (latinOnly.indexOf(sel) >= 0) return;
      var c = sel.match(/^\.([\w-]+)$/);
      if (c && reset[c[1]]) return;
      bad.push(sel);
    });
  });
  assert.deepStrictEqual(bad, [], 'letter-spacing without an Arabic reset: ' + bad.join(', '));
});

function lum(hex) {
  hex = hex.replace('#', '');
  if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join('');
  var v = [0, 2, 4].map(function (i) { return parseInt(hex.substr(i, 2), 16) / 255; })
    .map(function (c) { return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
function ratio(a, b) {
  var x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test('core text/background pairs keep contrast >= 4.5:1', function () {
  var pairs = [
    ['#eef1f6', '#000'], ['#eef1f6', '#121419'], ['#eef1f6', '#1d2028'], ['#eef1f6', '#262a33'],
    ['#c6ccd8', '#000'], ['#c6ccd8', '#121419'], ['#c6ccd8', '#262a33'],
    ['#9aa3b5', '#000'], ['#9aa3b5', '#121419'], ['#9aa3b5', '#262a33'],
    ['#8a93a6', '#000'], ['#8a93a6', '#121419'],
    ['#fff', '#e0245a'], ['#000', '#ffb347'], ['#ffb347', '#000'], ['#ffb347', '#121419'],
    ['#5fd38d', '#121419'], ['#ff3d6e', '#000'], ['#ff8a8a', '#000'], ['#ff6b6b', '#121419']
  ];
  pairs.forEach(function (p) {
    assert(ratio(p[0], p[1]) >= 4.5, p[0] + ' on ' + p[1] + ' is ' + ratio(p[0], p[1]).toFixed(2) + ':1');
    assert(raw.indexOf(p[0]) >= 0, p[0] + ' is a declared palette colour');
  });
});

// Single-class text classes, and which of them Large text / High contrast cover.
function coverage() {
  var font = {}, color = {}, large = {}, contrast = {};
  rules.forEach(function (r) {
    selectors(r).forEach(function (sel) {
      var m = sel.match(/^\.text-large\s+(?:.*\s)?\.([\w-]+)$/);
      if (m) large[m[1]] = true;
      m = sel.match(/^\.theme-contrast\s+(?:.*\s)?\.([\w-]+)$/);
      if (m) contrast[m[1]] = true;
      m = sel.match(/^\.([\w-]+)(?::[\w-]+)?$/);
      if (!m) return;
      var f = r.d.match(/font-size:\s*(\d+)px/);
      if (f) font[m[1]] = Math.max(font[m[1]] || 0, +f[1]);
      var c = r.d.match(/(?:^|;)\s*color:\s*([^;]+)/);
      if (c) color[m[1]] = c[1].trim();
    });
  });
  return { font: font, color: color, large: large, contrast: contrast };
}

test('every text class is in Large text or on the shrinking exception list', function () {
  // Exceptions, with reasons. Display sizes already far above the floor and boxed by fixed
  // heights (hero/detail titles, digits, pause/skip glyphs, avatar initial, screensaver clock);
  // fixed badges and row glyphs that cannot grow inside their tile (card number, badges, episode
  // numbers/checks, Kids/quality/next tags, health count, catch-up mark, seek tip); subtitles,
  // which have their own size setting; transfer code, fixed 48 px lines; hero plot and channel
  // name, fixed-height boxes where growing only clips more (council: reading strip after the
  // device session); artwork placeholders, decorative.
  var exceptions = ['hero-title', 'hero-plot', 'art-ph', 'art-ph-name', 'card-num', 'badge',
    'chan-name', 'detail-title', 'ep-num', 'ep-done', 'player-subs', 'num-entry', 'prof-initial',
    'prof-kids', 'pin-digits', 'saver-clock', 'health-badge', 'cu-mark', 'qbadge', 'ep-tag',
    'xfer-code', 'osd-bar-tip', 'osd-skip', 'osd-pause-icon', 'osd-pause-text', 'epp-num',
    'epp-done', 'te-field', 'te-sep'];
  assert(exceptions.length <= 29, 'exception list only shrinks (cap 29, now ' + exceptions.length + ')');
  var cov = coverage();
  var bad = Object.keys(cov.font).filter(function (c) {
    return !cov.large[c] && exceptions.indexOf(c) < 0;
  });
  assert.deepStrictEqual(bad, [], 'text classes outside Large text: ' + bad.join(', '));
  var stale = exceptions.filter(function (c) { return cov.large[c] || !cov.font[c]; });
  assert.deepStrictEqual(stale, [], 'stale Large-text exceptions to remove: ' + stale.join(', '));
});

test('every text colour is in High contrast, near-white, or a kept semantic', function () {
  // Kept semantics in High contrast: favorite/next amber, ok green, error red, brand check/caret,
  // the LIVE and Kids badges, subtitles (own colour setting). Decorative: artwork placeholders
  // and the screensaver clock, dim by design. Near-white text needs no override.
  var semantic = ['chan-fav', 'next-count', 'li-cu', 'guide-cu', 'ep-done', 'epp-done', 'form-msg',
    'pin-msg', 'mitem-check', 'prompt-field', 'osd-live', 'prof-kids', 'player-subs', 'ep-tag',
    'art-ph', 'art-ph-name', 'saver-clock'];
  assert(semantic.length <= 17, 'semantic list only shrinks (cap 17, now ' + semantic.length + ')');
  var nearWhite = ['#fff', '#ffffff', '#eef1f6', '#e8ecf4', '#e6eaf2'];
  var cov = coverage();
  var bad = Object.keys(cov.color).filter(function (c) {
    return !cov.contrast[c] && semantic.indexOf(c) < 0 && nearWhite.indexOf(cov.color[c]) < 0;
  });
  assert.deepStrictEqual(bad, [], 'text colours outside High contrast: ' + bad.join(', '));
});
