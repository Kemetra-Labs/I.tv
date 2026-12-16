// Series page layout (poster background, seasons column, synopsis, episodes column) and the
// resume-or-restart choice. Wiring checks in the style of cinema.test.js: the layout itself is
// CSS, verified on a real TV; these pin the structure and the key paths.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }

test('series page: poster background, seasons / synopsis / episodes columns, RTL mirrored', function () {
  var css = read('css/app.css'), detail = read('js/ui/screen-detail.js');
  assert(/\.scr-detail\.is-series \.detail-bg \{[^}]*width: 1920px; height: 1080px; opacity: \.38/.test(css));
  assert(/\.scr-detail\.is-series \.detail-seasons \{[^}]*left: 110px/.test(css));
  assert(/\.detail-synopsis \{[^}]*left: 438px/.test(css));
  assert(/\.scr-detail\.is-series \.detail-episodes \{[^}]*left: 970px/.test(css));
  assert(/\[dir=rtl\] \.scr-detail\.is-series \.detail-seasons \{[^}]*right: 110px/.test(css));
  assert(/\[dir=rtl\] \.detail-synopsis \{[^}]*right: 438px/.test(css));
  assert(/\[dir=rtl\] \.scr-detail\.is-series \.detail-episodes \{[^}]*left: 110px/.test(css));
  assert(detail.indexOf("'detail-synopsis") >= 0);
  // Vertical season column: Up/Down move seasons, horizontal crosses to the episodes and back.
  assert(/zone === 'seasons'[\s\S]*k === 'UP' \|\| k === 'DOWN'/.test(detail));
  assert(/UI\.hdir\(k\) > 0\) \{ if \(eps\.items\.length\) setZone\('eps'\)/.test(detail));
  assert(/UI\.hdir\(k\) < 0\) \{ setZone\('seasons'\)/.test(detail));
});

test('episode rows: still or series poster always reserved, watched labelled, season counts', function () {
  var detail = read('js/ui/screen-detail.js');
  assert(detail.indexOf('ep.logo || ep._fallbackLogo || (item && item.logo)') >= 0);
  assert(detail.indexOf("t('detail.watched')") >= 0);
  assert(detail.indexOf("plural('detail.episodesCount'") >= 0);
});

test('synopsis follows focus and falls back to episode facts, never an invented plot', function () {
  var detail = read('js/ui/screen-detail.js');
  assert(/onFocus: function \(ep\) \{ showSynopsis\(ep\); \}/.test(detail));
  // Arabic TMDB synopsis when there is one, else the provider plot, else the honest no-plot line.
  assert(detail.indexOf('ITV.tmdb.plotFor(ep, ITV.i18n.current())') >= 0);
  assert(detail.indexOf("own || t('detail.noPlot')") >= 0);
  assert(detail.indexOf('ep.added') >= 0 && detail.indexOf('ep.duration') >= 0);
});

test('resume choice: asked on viewer-initiated opens only, with point and time left', function () {
  var app = read('js/app.js'), detail = read('js/ui/screen-detail.js'), browse = read('js/ui/screens-browse.js');
  assert(/opts\.askResume && !opts\.restart && opts\.startAt == null && !opts\.catchup/.test(app));
  assert(app.indexOf("plural('resume.from'") >= 0 && app.indexOf("t('common.restart')") >= 0 && app.indexOf("t('common.cancel')") >= 0);
  assert(detail.indexOf('app.play(ep, { askResume: true })') >= 0);
  assert(browse.indexOf('askResume: true') >= 0);
  // Companion-initiated play does not ask.
  assert(read('js/core/companion.js').indexOf('askResume') < 0);
});

test('strings exist in English and Arabic', function () {
  var i18n = read('js/ui/i18n.js');
  ['detail.episodesCount', 'detail.watched', 'detail.noPlot', 'resume.from', 'resume.fromNoLeft'].forEach(function (k) {
    assert.strictEqual(i18n.split("'" + k + "':").length - 1, 2, k);
  });
});
