// Round 7: M3U catch-up templates (js/core/catchup.js) and the parser's catch-up attributes.
var assert = require('assert');
var test = require('node:test');
var C = require('../js/core/catchup.js');
var M3U = require('../js/m3u.js');

// Fixed instants (UTC): programme 2026-03-05 18:30:00 - 20:00:00, "now" 2026-03-05 21:00:00.
var START = Date.UTC(2026, 2, 5, 18, 30, 0), END = Date.UTC(2026, 2, 5, 20, 0, 0), NOW = Date.UTC(2026, 2, 5, 21, 0, 0);
var S = START / 1000, E = END / 1000, N = NOW / 1000;
var UTC = { now: NOW, tzOffsetMin: 0 };
function ch(o) { var c = { url: 'http://host.example/live/ch1/index.m3u8?token=abc', catchupDays: 3 }; for (var k in o) c[k] = o[k]; return c; }

test('every placeholder expands with fixed times', function () {
  var tpl = '{utc}|{start}|${start}|{utcend}|{end}|${end}|{lutc}|${now}|{timestamp}|${timestamp}|{duration}|${duration}|{duration:60}|{offset:1}|{offset:60}|{Y}-{m}-{d} {H}:{M}:{S}';
  var out = C.expand(tpl, START, END, UTC).split('|');
  assert.deepStrictEqual(out, [String(S), String(S), String(S), String(E), String(E), String(E), String(N), String(N), String(N), String(N),
    '5400', '5400', '90', String(N - S), String((N - S) / 60), '2026-03-05 18:30:00']);
});

test('formatted stamps {utc:FMT} / ${start:FMT} / {utcend:FMT} / ${end:FMT} / {lutc:FMT} / ${now:FMT}', function () {
  assert.strictEqual(C.expand('?s={utc:YmdHMS}&e=${end:Y-m-d H:M}&x=${start:%Y%m%d}&n={lutc:HM}&nn=${now:HM}&ue={utcend:H}', START, END, UTC),
    '?s=20260305183000&e=2026-03-05 20:00&x=20260305&n=2100&nn=2100&ue=20');
});

test('wall-clock fields use the given offset (or the TV local time) and catchup-correction', function () {
  assert.strictEqual(C.expand('{H}:{M}', START, END, { now: NOW, tzOffsetMin: 120 }), '20:30');
  var d = new Date(START);
  assert.strictEqual(C.expand('{H}', START, END, { now: NOW }), ('0' + d.getHours()).slice(-2)); // local time by default
  // A +1 h correction moves every time, unix stamps included.
  assert.strictEqual(C.expand('{utc}|{H}', START, END, { now: NOW, tzOffsetMin: 0, correctionHours: 1 }), (S + 3600) + '|19');
  assert.strictEqual(C.expand('{unknown}x', START, END, UTC), '{unknown}x'); // unknown placeholders stay
});

test('mode default: catchup-source is the whole template', function () {
  var c = ch({ catchup: 'default', catchupSource: 'http://arch.example/ch1/{utc}-{duration}.ts?t=1' });
  assert.deepStrictEqual(C.info(c), { mode: 'default', days: 3, source: c.catchupSource, correction: 0 });
  assert.strictEqual(C.url(c, START, END, UTC), 'http://arch.example/ch1/' + S + '-5400.ts?t=1');
  // A catchup-source without a mode means default (convention), and default without a source is not capable.
  assert.strictEqual(C.info(ch({ catchupSource: 'http://a.example/{utc}' })).mode, 'default');
  assert.strictEqual(C.info(ch({ catchup: 'default' })), null);
});

test('mode append: template added to the stream URL; without a source, the standard query', function () {
  var c = ch({ catchup: 'append', catchupSource: '&utc={utc}&lutc={lutc}' });
  assert.strictEqual(C.url(c, START, END, UTC), 'http://host.example/live/ch1/index.m3u8?token=abc&utc=' + S + '&lutc=' + N);
  assert.strictEqual(C.url(ch({ catchup: 'append' }), START, END, UTC), 'http://host.example/live/ch1/index.m3u8?token=abc&utc=' + S + '&lutc=' + N);
});

test('mode shift: ?utc / &utc added (SIPTV); timeshift attribute alone means shift', function () {
  assert.strictEqual(C.url(ch({ catchup: 'shift', url: 'http://h.example/s/1.ts' }), START, END, UTC), 'http://h.example/s/1.ts?utc=' + S + '&lutc=' + N);
  assert.strictEqual(C.url(ch({ catchup: 'shift' }), START, END, UTC), 'http://host.example/live/ch1/index.m3u8?token=abc&utc=' + S + '&lutc=' + N);
  var ts = { url: 'http://h.example/s/1.ts', timeshift: 2 };
  assert.deepStrictEqual(C.info(ts), { mode: 'shift', days: 2, source: '', correction: 0 });
});

test('mode flussonic / fs: archive and timeshift_abs URLs from the stream URL', function () {
  assert.strictEqual(C.url(ch({ catchup: 'flussonic', url: 'http://fs.example:8080/sport1/index.m3u8?token=t' }), START, END, UTC),
    'http://fs.example:8080/sport1/archive-' + S + '-5400.m3u8?token=t');
  assert.strictEqual(C.url(ch({ catchup: 'fs', url: 'http://fs.example/sport1/mono.m3u8' }), START, END, UTC), 'http://fs.example/sport1/mono-' + S + '-5400.m3u8');
  assert.strictEqual(C.url(ch({ catchup: 'flussonic-ts', url: 'http://fs.example/sport1/mpegts?token=t' }), START, END, UTC), 'http://fs.example/sport1/timeshift_abs-' + S + '.ts?token=t');
  assert.strictEqual(C.url(ch({ catchup: 'flussonic-hls', url: 'http://fs.example/a/b/video.m3u8' }), START, END, UTC), 'http://fs.example/a/b/video-' + S + '-5400.m3u8');
  // A stream URL that is not Flussonic-shaped is not capable (nothing is guessed).
  assert.strictEqual(C.info(ch({ catchup: 'fs', url: 'http://x.example/stream.ts' })), null);
});

test('mode xc: Xtream-style timeshift path from the stream URL', function () {
  var c = ch({ catchup: 'xc', url: 'http://xc.example:8000/live/user/pass/1234.ts' });
  assert.strictEqual(C.url(c, START, END, UTC), 'http://xc.example:8000/timeshift/user/pass/90/2026-03-05:18-30/1234.ts');
  assert.strictEqual(C.url(ch({ catchup: 'xc', url: 'http://xc.example/user/pass/77' }), START, END, UTC), 'http://xc.example/timeshift/user/pass/90/2026-03-05:18-30/77.ts');
  assert.strictEqual(C.url(ch({ catchup: 'xc', url: 'http://xc.example/user/pass/77.m3u8' }), START, END, UTC), 'http://xc.example/timeshift/user/pass/90/2026-03-05:18-30/77.m3u8');
  assert.strictEqual(C.info(ch({ catchup: 'xc', url: 'http://xc.example/only/two' })), null);
});

test('only declared archives: days > 0 and a known mode', function () {
  assert.strictEqual(C.info(ch({ catchup: 'shift', catchupDays: 0 })), null);       // no days
  assert.strictEqual(C.info({ url: 'http://h.example/1.ts', catchupDays: 5 }), null); // days but no mode
  assert.strictEqual(C.info(ch({ catchup: 'vod', catchupSource: 'x' })), null);      // unsupported mode
  assert.strictEqual(C.info(null), null);
  assert.strictEqual(C.url({ url: 'http://h.example/1.ts' }, START, END, UTC), '');
  assert.strictEqual(C.info(ch({ catchup: 'SHIFT' })).mode, 'shift');                 // case-insensitive
});

test('M3U parser: catchup attributes, header defaults, timeshift, correction', function () {
  var text = '#EXTM3U catchup="shift" catchup-days="2" catchup-correction="-1"\n' +
    '#EXTINF:-1 tvg-id="a",Inherits\nhttp://h.example/a.ts\n' +
    '#EXTINF:-1 catchup="default" catchup-days="7" catchup-source="http://arch.example/a?s={utc}&e={utcend}",Own\nhttp://h.example/b.ts\n' +
    '#EXTINF:-1 timeshift="3",Siptv\nhttp://h.example/c.ts\n';
  var c = M3U.parse(text);
  assert.strictEqual(c[0].catchup, 'shift'); assert.strictEqual(c[0].catchupDays, 2); assert.strictEqual(c[0].catchupCorrection, -1);
  assert.strictEqual(c[1].catchup, 'default'); assert.strictEqual(c[1].catchupDays, 7); assert.strictEqual(c[1].catchupSource, 'http://arch.example/a?s={utc}&e={utcend}');
  assert.strictEqual(c[2].timeshift, 3);
  // The header's correction applies to the inheriting channel.
  assert.strictEqual(C.url({ url: c[0].url, catchup: c[0].catchup, catchupDays: c[0].catchupDays, catchupCorrection: c[0].catchupCorrection }, START, END, UTC),
    'http://h.example/a.ts?utc=' + (S - 3600) + '&lutc=' + (N - 3600));
  // Without header attributes nothing is inherited.
  var plain = M3U.parse('#EXTM3U\n#EXTINF:-1,Plain\nhttp://h.example/p.ts\n')[0];
  assert.strictEqual(plain.catchup, ''); assert.strictEqual(C.info(plain), null);
});

// Final review (TV-3): entries without any catch-up attribute skip those lookups; the result must not change.
test('M3U parser: entries without catch-up attributes keep the header defaults; any case still read', function () {
  var text = '#EXTM3U catchup="shift" catchup-days="3" catchup-correction="1.5" catchup-source="?s={utc}"\n' +
    '#EXTINF:-1 tvg-id="a" group-title="G",Plain\nhttp://h/1.ts\n' +
    '#EXTINF:-1 CATCHUP-DAYS="0" group-title="G",Off by its own zero\nhttp://h/2.ts\n' +
    '#EXTINF:-1 TimeShift="2",Shift\nhttp://h/3.ts\n' +
    '#EXTINF:-1 tvg-rec="5",Rec\nhttp://h/4.ts\n';
  var c = M3U.parseFull(text).channels;
  assert.deepStrictEqual([c[0].catchup, c[0].catchupDays, c[0].catchupCorrection, c[0].catchupSource, c[0].timeshift], ['shift', 3, 1.5, '?s={utc}', 0]);
  assert.strictEqual(c[1].catchupDays, 0);
  assert.strictEqual(c[2].timeshift, 2);
  assert.strictEqual(c[3].catchupDays, 5);
  var none = M3U.parseFull('#EXTM3U\n#EXTINF:-1 tvg-id="x",X\nhttp://h/x.ts\n').channels[0];
  assert.deepStrictEqual([none.catchup, none.catchupDays, none.catchupCorrection, none.catchupSource, none.timeshift], ['', 0, 0, '', 0]);
});
