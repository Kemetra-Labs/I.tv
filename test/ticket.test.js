// Tonight's ticket (creative council idea 5): the pure formatter in js/core/ticket.js, its
// honesty rules (missing data omitted, estimates marked about, no invented numbers), the local
// wall-clock finish across midnight, Arabic plural agreement, and the detail-page wiring.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var T = require('../js/core/ticket.js');
var I = require('../js/ui/i18n.js');
function read(p) { return fs.readFileSync(path.join(__dirname, '..', p), 'utf8'); }
function row(built, key) {
  var found = null;
  (built ? built.rows : []).forEach(function (r) { if (r.key === key) found = r; });
  return found;
}
// Local wall-clock construction: the same expectations hold in every timezone the test runs in,
// because the ticket reads the TV's local clock, never UTC.
function at(y, mo, d, h, mi, sec) { return new Date(y, mo - 1, d, h, mi, sec || 0).getTime(); }

test('movie resume: the council example, in Arabic', function () {
  I.setLang('ar');
  var built = T.build({ kind: 'movie', now: at(2026, 12, 16, 23, 4), clock24: true, i18n: I,
    quality: '4K', languages: ['العربية'], durationSec: 0,
    progress: { pos: 24 * 60 + 10, dur: 24 * 60 + 10 + 38 * 60 } });
  assert.strictEqual(row(built, 'finish').value, '23:42');
  assert.strictEqual(row(built, 'finish').big, true);
  assert.strictEqual(row(built, 'remaining').value, '38 دقيقةً');
  assert.strictEqual(row(built, 'version').value, '4K \u00B7 العربية');
  assert.strictEqual(row(built, 'resume').value, '24:10');
  assert.strictEqual(built.estimated, false);
  I.setLang('en');
});

test('movie fresh: provider duration, 12-hour clock, AM/PM edges', function () {
  I.setLang('en');
  var built = T.build({ kind: 'movie', now: at(2026, 12, 16, 21, 4), clock24: false, i18n: I,
    quality: 'FHD', languages: ['English'], durationSec: 98 * 60, progress: null });
  assert.strictEqual(row(built, 'finish').value, '10:42 PM');
  assert.strictEqual(row(built, 'remaining').value, '98 minutes');
  assert.strictEqual(row(built, 'resume'), null);
  assert.strictEqual(T.clockText(at(2026, 1, 1, 0, 5), false, I), '12:05 AM');
  assert.strictEqual(T.clockText(at(2026, 1, 1, 12, 5), false, I), '12:05 PM');
  assert.strictEqual(T.clockText(at(2026, 1, 1, 0, 5), true, I), '00:05');
  I.setLang('ar');
  assert.strictEqual(T.clockText(at(2026, 1, 1, 23, 42), false, I), '11:42 مساءً');
  assert.strictEqual(T.clockText(at(2026, 1, 1, 9, 5), false, I), '9:05 صباحًا');
  I.setLang('en');
});

test('finish rounds up to the minute and remaining rounds up, never under-promising', function () {
  I.setLang('en');
  var built = T.build({ kind: 'movie', now: at(2026, 12, 16, 23, 4, 30), clock24: true, i18n: I,
    durationSec: 38 * 60 + 20, progress: null });
  assert.strictEqual(row(built, 'finish').value, '23:43'); // 23:42:50 shown as the next minute
  assert.strictEqual(row(built, 'remaining').value, '39 minutes');
});

test('missing or invalid data is omitted; a version-only ticket does not show', function () {
  I.setLang('en');
  assert.strictEqual(T.build({ kind: 'movie', now: at(2026, 1, 1, 20, 0), i18n: I,
    quality: '4K', languages: ['Arabic'], durationSec: 0, progress: null }), null);
  assert.strictEqual(T.build({ kind: 'movie', now: at(2026, 1, 1, 20, 0), i18n: I,
    durationSec: NaN, progress: { pos: -5, dur: 'x' } }), null);
  assert.strictEqual(T.build({ kind: 'live', now: at(2026, 1, 1, 20, 0), i18n: I, durationSec: 3600 }), null);
  assert.strictEqual(T.build(null), null);
  // No quality or language known: those rows vanish, the time rows stay.
  var built = T.build({ kind: 'movie', now: at(2026, 1, 1, 20, 0), clock24: true, i18n: I,
    durationSec: 3600, progress: null });
  assert.strictEqual(row(built, 'version'), null);
  assert.strictEqual(row(built, 'finish').value, '21:00');
});

test('played duration beats provider duration; a finished progress keeps only the resume point', function () {
  I.setLang('en');
  var built = T.build({ kind: 'movie', now: at(2026, 1, 1, 20, 0), clock24: true, i18n: I,
    durationSec: 7200, progress: { pos: 1800, dur: 3600 } });
  assert.strictEqual(row(built, 'remaining').value, '30 minutes');
  var done = T.build({ kind: 'movie', now: at(2026, 1, 1, 20, 0), clock24: true, i18n: I,
    quality: 'HD', durationSec: 3600, progress: { pos: 3600, dur: 3600 } });
  assert.strictEqual(row(done, 'finish'), null);
  assert.strictEqual(row(done, 'remaining'), null);
  assert.strictEqual(row(done, 'resume').value, '1:00:00');
});

test('finish across midnight and across days, by local calendar', function () {
  I.setLang('en');
  var built = T.build({ kind: 'movie', now: at(2026, 12, 31, 23, 30), clock24: true, i18n: I,
    durationSec: 3600, progress: null });
  assert.strictEqual(row(built, 'finish').value, '00:30');
  assert.strictEqual(row(built, 'finish').sub, 'tomorrow');
  I.setLang('ar');
  var ar = T.build({ kind: 'movie', now: at(2026, 1, 31, 23, 30), clock24: true, i18n: I,
    durationSec: 3600, progress: null });
  assert.strictEqual(row(ar, 'finish').sub, 'غدًا');
  var later = T.build({ kind: 'movie', now: at(2026, 1, 1, 20, 0), clock24: true, i18n: I,
    durationSec: 50 * 3600, progress: null });
  assert.strictEqual(row(later, 'finish').value, '22:00');
  assert.strictEqual(row(later, 'finish').sub, 'بعد يومين');
  assert.strictEqual(T.dayOffset(at(2026, 1, 1, 23, 0), at(2026, 1, 2, 1, 0)), 1);
  assert.strictEqual(T.dayOffset(at(2026, 1, 1, 1, 0), at(2026, 1, 1, 23, 0)), 0);
  I.setLang('en');
});

test('series: six episodes left, about four and a half hours, estimate marked', function () {
  I.setLang('ar');
  var eps = [];
  for (var i = 0; i < 8; i++) eps.push({ duration: 45 * 60, watched: i < 2, progress: null });
  var built = T.build({ kind: 'series', now: at(2026, 12, 16, 19, 0), clock24: true, i18n: I,
    quality: '4K', languages: ['العربية'], episodes: eps,
    target: { label: 'م1 ح3', resume: false, pos: 0, started: true } });
  assert.strictEqual(row(built, 'remaining').value, 'متبقٍ 6 حلقات');
  assert.strictEqual(row(built, 'remaining').sub, 'نحو 4 ساعات ونصف');
  assert.strictEqual(row(built, 'finish').value, '23:30');
  assert.strictEqual(row(built, 'finish').sub, 'نحو'); // back-to-back assumption is marked
  assert.strictEqual(row(built, 'next').value, 'م1 ح3');
  assert.strictEqual(built.estimated, true);
  I.setLang('en');
});

test('series: watched excluded, in-progress remainder counted, resume row named', function () {
  I.setLang('en');
  var built = T.build({ kind: 'series', now: at(2026, 1, 1, 20, 0), clock24: true, i18n: I,
    episodes: [
      { duration: 3600, watched: true, progress: null },
      { duration: 3600, watched: false, progress: { pos: 1800, dur: 3600 } },
      { duration: 3600, watched: false, progress: null }
    ],
    target: { label: 'S1 E2', resume: true, pos: 1800, started: true } });
  assert.strictEqual(row(built, 'remaining').value, '2 episodes left');
  assert.strictEqual(row(built, 'remaining').sub, 'about 1.5 hours');
  assert.strictEqual(row(built, 'finish').value, '21:30');
  assert.strictEqual(row(built, 'resume').value, 'S1 E2 \u00B7 30:00');
});

test('series: missing durations estimated from the median known episode, and marked', function () {
  I.setLang('en');
  var built = T.build({ kind: 'series', now: at(2026, 1, 1, 20, 0), clock24: true, i18n: I,
    episodes: [
      { duration: 40 * 60, watched: false, progress: null },
      { duration: 50 * 60, watched: false, progress: null },
      { duration: 60 * 60, watched: false, progress: null },
      { duration: 0, watched: false, progress: null },
      { duration: 0, watched: false, progress: null }
    ], target: null });
  // Known 150 min + two missing at the 50 min median = 250 min, shown rounded to about 4 hours.
  assert.strictEqual(built.remainingSec, 250 * 60);
  assert.strictEqual(built.estimated, true);
  assert.strictEqual(row(built, 'remaining').sub, 'about 4 hours');
  assert.strictEqual(row(built, 'finish').value, '00:10');
  assert.strictEqual(row(built, 'finish').sub, 'about \u00B7 tomorrow');
});

test('series: no durations anywhere shows the count only; all watched shows nothing', function () {
  I.setLang('en');
  var built = T.build({ kind: 'series', now: at(2026, 1, 1, 20, 0), clock24: true, i18n: I,
    quality: 'HD', languages: [],
    episodes: [{ duration: 0, watched: false, progress: null },
      { duration: 0, watched: false, progress: null },
      { duration: 0, watched: true, progress: null }],
    target: { label: 'S1 E1', resume: false, pos: 0, started: false } });
  assert.strictEqual(row(built, 'remaining').value, '2 episodes left');
  assert.strictEqual(row(built, 'remaining').sub, '');
  assert.strictEqual(row(built, 'finish'), null);
  assert.strictEqual(row(built, 'next'), null); // a fresh series has no next yet
  assert.strictEqual(T.build({ kind: 'series', now: at(2026, 1, 1, 20, 0), i18n: I, quality: 'HD',
    episodes: [{ duration: 3600, watched: true, progress: null }], target: null }), null);
  assert.strictEqual(T.build({ kind: 'series', now: at(2026, 1, 1, 20, 0), i18n: I,
    episodes: [], target: null }), null); // episodes not loaded yet: nothing invented
});

test('Arabic plurals: minutes, episodes, hours, halves and days agree with the number', function () {
  I.setLang('ar');
  assert.strictEqual(I.plural('ticket.minutes', 1), 'دقيقة واحدة');
  assert.strictEqual(I.plural('ticket.minutes', 2), 'دقيقتان');
  assert.strictEqual(I.plural('ticket.minutes', 3), '3 دقائق');
  assert.strictEqual(I.plural('ticket.minutes', 11), '11 دقيقةً');
  assert.strictEqual(I.plural('ticket.minutes', 100), '100 دقيقة');
  assert.strictEqual(I.plural('ticket.episodesLeft', 1), 'متبقٍ حلقة واحدة');
  assert.strictEqual(I.plural('ticket.episodesLeft', 2), 'متبقٍ حلقتان');
  assert.strictEqual(I.plural('ticket.episodesLeft', 3), 'متبقٍ 3 حلقات');
  assert.strictEqual(I.plural('ticket.episodesLeft', 11), 'متبقٍ 11 حلقةً');
  assert.strictEqual(I.plural('ticket.episodesLeft', 100), 'متبقٍ 100 حلقة');
  assert.strictEqual(T.spanText(3600, false, I), 'ساعة واحدة');
  assert.strictEqual(T.spanText(2 * 3600, false, I), 'ساعتان');
  assert.strictEqual(T.spanText(3 * 3600, false, I), '3 ساعات');
  assert.strictEqual(T.spanText(11 * 3600, false, I), '11 ساعةً');
  assert.strictEqual(T.spanText(90 * 60, true, I), 'نحو ساعة ونصف');
  assert.strictEqual(T.spanText(150 * 60, true, I), 'نحو ساعتان ونصف');
  assert.strictEqual(T.spanText(270 * 60, true, I), 'نحو 4 ساعات ونصف');
  assert.strictEqual(T.spanText(11.5 * 3600, true, I), 'نحو 11 ساعةً ونصف');
  assert.strictEqual(T.spanText(100.5 * 3600, true, I), 'نحو 100 ساعة ونصف');
  assert.strictEqual(I.plural('ticket.daysLater', 3), 'بعد 3 أيام');
  assert.strictEqual(I.plural('ticket.daysLater', 11), 'بعد 11 يومًا');
  I.setLang('en');
  assert.strictEqual(I.plural('ticket.minutes', 1), '1 minute');
  assert.strictEqual(I.plural('ticket.episodesLeft', 1), '1 episode left');
  assert.strictEqual(T.spanText(3600, false, I), '1 hour');
  assert.strictEqual(T.spanText(45 * 60, false, I), '45 minutes');
  // Half-hour rounding alone marks the figure as an estimate.
  assert.strictEqual(T.spanText(250 * 60, false, I), 'about 4 hours');
  assert.strictEqual(T.spanText(240 * 60, false, I), '4 hours');
});

test('version text: quality and languages, long language lists counted not listed', function () {
  assert.strictEqual(T.versionText('4K', ['Arabic']), '4K \u00B7 Arabic');
  assert.strictEqual(T.versionText('', ['Arabic', 'Dubbed']), 'Arabic \u00B7 Dubbed');
  assert.strictEqual(T.versionText('FHD', []), 'FHD');
  assert.strictEqual(T.versionText('', []), '');
  assert.strictEqual(T.versionText('4K', ['Arabic', 'English', 'French', 'German']),
    '4K \u00B7 Arabic \u00B7 English +2');
});

test('wiring: script order, local data only, refresh timer, no focus theft', function () {
  var html = read('index.html');
  var cinema = html.indexOf('src="js/core/cinema.js"'), ticket = html.indexOf('src="js/core/ticket.js"');
  var detail = html.indexOf('src="js/ui/screen-detail.js"');
  assert(cinema > 0 && ticket > cinema && detail > ticket, 'ticket.js loads before the detail screen');
  var d = read('js/ui/screen-detail.js');
  assert(d.indexOf('TKT.build(o)') >= 0);
  assert(d.indexOf('L.progressOf(item.id)') >= 0 && d.indexOf('L.isWatched(ep.id)') >= 0);
  assert(d.indexOf('item._q') >= 0 && d.indexOf('item._lang') >= 0);
  // The ticket makes no request of its own: renderTicket reads local state only.
  var fn = d.slice(d.indexOf('function renderTicket()'), d.indexOf('function renderInfo()'));
  assert(!/getJson|XMLHttpRequest|fetch\(|loadSeriesInfo|enrich/.test(fn), 'no network for the ticket');
  // The wall clock is refreshed while the page is open and stopped on leave.
  assert(/setInterval\(renderTicket, 30000\)/.test(d));
  assert(/stopTicketTimer\(\); \}/.test(d) || d.indexOf('stopTicketTimer(); },') >= 0);
  // Never focusable: no tabindex, and the key handler never mentions the ticket.
  assert(d.indexOf('ticketEl.setAttribute(\'tabindex\'') < 0);
  var keyFn = d.slice(d.indexOf('key: function (k)'), d.indexOf('click: function (tg)'));
  assert(keyFn.indexOf('ticket') < 0, 'keys unchanged');
});

test('css: perforated stub mirrored in RTL, cinema dimming, contrast and large text, no motion', function () {
  var css = read('css/app.css');
  var section = css.slice(css.indexOf("tonight's ticket (creative council idea 5"));
  assert(/\.detail-ticket \{[^}]*border-left: 3px dashed/.test(section));
  assert(/\[dir=rtl\] \.detail-ticket \{[^}]*left: 110px;[^}]*border-right: 3px dashed/.test(section));
  assert(/\.scr-detail\.is-series \.detail-ticket \{[^}]*width: 400px/.test(section));
  assert(/\.scr-detail\.has-ticket \.detail-info \{ max-width: 950px; \}/.test(section));
  assert(/\.scr-detail\.is-series\.has-ticket \.detail-buttons \{ right: 540px; \}/.test(section));
  assert(/\[dir=rtl\] \.scr-detail\.is-series\.has-ticket \.detail-buttons \{ right: 110px; left: 540px; \}/.test(section));
  assert(/\.ticket-big \{ font-size: 52px/.test(section), 'huge finish number');
  assert(/\.scr-detail\.cinema \.detail-ticket \{ opacity: \.38; \}/.test(section));
  assert(/\.theme-contrast \.scr-detail\.cinema \.detail-ticket \{ opacity: \.85; \}/.test(section));
  assert(/\.theme-contrast \.detail-ticket \{ background: #000; border-color: #fff/.test(section));
  ['ticket-title', 'ticket-label', 'ticket-big', 'ticket-mid', 'ticket-value', 'ticket-sub'].forEach(function (c) {
    assert(section.indexOf('.text-large .' + c) >= 0, c + ' in Large text');
    assert(section.indexOf('.theme-contrast .' + c) >= 0, c + ' in High contrast');
  });
  // Static stub: the only transition is the cinema opacity fade, which Reduce motion stops.
  assert(section.indexOf('animation:') < 0 && section.indexOf('@keyframes') < 0, 'no ticket animation');
  assert(!/transition: (?!opacity)/.test(section.replace(/-webkit-transition: opacity/g, '')), 'opacity only');
  assert(css.indexOf('.reduce-motion *') >= 0, 'global reduce-motion rule covers the fade');
});

test('strings exist in English and Arabic', function () {
  ['ticket.title', 'ticket.finish', 'ticket.finishRest', 'ticket.remaining',
    'ticket.resume', 'ticket.next', 'ticket.tomorrow', 'ticket.approx'].forEach(function (k) {
    assert(I.strings.en.hasOwnProperty(k) && I.strings.ar.hasOwnProperty(k), k);
  });
  I.setLang('ar'); assert.strictEqual(I.t('ticket.title'), 'تذكرة الليلة');
  I.setLang('en');
});
