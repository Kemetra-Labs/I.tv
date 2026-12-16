// EXPERIMENTAL voice search (js/core/voice.js): capability detection, the hide-when-unsupported gate,
// and one-press recognition sessions against a fake engine. No TV is claimed to support this; these
// tests pin the safe behaviour on engines that offer nothing, something broken, or a working API.
var assert = require('assert');
var test = require('node:test');
var fs = require('fs'), path = require('path');
var V = require('../js/core/voice.js');
var L = require('../js/core/library.js');

function FakeRec() { FakeRec.last = this; this.started = 0; this.aborted = false; }
FakeRec.prototype.start = function () { this.started++; };
FakeRec.prototype.abort = function () { this.aborted = true; if (this.onend) this.onend(); };
FakeRec.prototype.stop = function () { this.stopped = true; };
function resultEvent(text) { return { results: [[{ transcript: text }]] }; }
function session(scope, log, lang) {
  return new V.Session(scope, {
    lang: lang || 'en-US',
    onText: function (text) { log.push(['text', text]); },
    onError: function (kind) { log.push(['error', kind]); },
    onEnd: function () { log.push(['end']); }
  });
}

test('voice: detection finds the standard or prefixed constructor, nothing else', function () {
  assert.strictEqual(V.ctor({}), null);
  assert.strictEqual(V.supported({}), false);
  assert.strictEqual(V.ctor({ SpeechRecognition: FakeRec }), FakeRec);
  assert.strictEqual(V.ctor({ webkitSpeechRecognition: FakeRec }), FakeRec);
  function Other() {}
  assert.strictEqual(V.ctor({ SpeechRecognition: FakeRec, webkitSpeechRecognition: Other }), FakeRec, 'standard wins');
  assert.strictEqual(V.ctor({ SpeechRecognition: 'yes', webkitSpeechRecognition: 1 }), null, 'non-functions are not support');
  assert.strictEqual(V.ctor({ SpeechRecognition: null, webkitSpeechRecognition: FakeRec }), FakeRec);
  var hostile = {};
  Object.defineProperty(hostile, 'SpeechRecognition', { get: function () { throw new Error('no'); } });
  assert.strictEqual(V.ctor(hostile), null, 'a throwing getter must not break the Search screen');
  assert.strictEqual(V.supported(hostile), false);
});

test('voice: the key shows only when the experiment is on AND recognition exists', function () {
  var yes = { webkitSpeechRecognition: FakeRec }, no = {};
  assert.strictEqual(V.shouldShow(true, yes), true);
  assert.strictEqual(V.shouldShow(true, no), false, 'enabled but unsupported: hidden, no dead button');
  assert.strictEqual(V.shouldShow(false, yes), false, 'supported but off by default: hidden');
  assert.strictEqual(V.shouldShow(false, no), false);
  assert.strictEqual(V.shouldShow(undefined, yes), false);
  // The preference ships off and is a plain on/off switch for imported settings.
  assert.strictEqual(L.DEFAULT_PREFS.voiceSearch, false);
  assert(L.prefOk('voiceSearch', true) && L.prefOk('voiceSearch', false));
  assert.strictEqual(L.prefOk('voiceSearch', 'yes'), false);
});

test('voice: recognition language follows the interface language', function () {
  assert.strictEqual(V.langFor('ar'), 'ar-EG');
  assert.strictEqual(V.langFor('en'), 'en-US');
  assert.strictEqual(V.langFor(''), 'en-US');
  assert.strictEqual(V.langFor(undefined), 'en-US');
});

test('voice: a spoken phrase is trimmed, capped and handed over once', function () {
  var log = [], s = session({ webkitSpeechRecognition: FakeRec }, log, V.langFor('ar'));
  assert.strictEqual(s.start(), true);
  var rec = FakeRec.last;
  assert.strictEqual(rec.started, 1);
  assert.strictEqual(rec.lang, 'ar-EG');
  assert.strictEqual(rec.continuous, false, 'one press, one phrase: never continuous listening');
  assert.strictEqual(rec.interimResults, false);
  assert.strictEqual(rec.maxAlternatives, 1);
  assert.strictEqual(s.listening, true);
  rec.onresult(resultEvent('  مسلسل الليل  '));
  rec.onresult(resultEvent('again'));
  rec.onend();
  assert.deepStrictEqual(log, [['text', 'مسلسل الليل'], ['end']]);
  assert.strictEqual(s.listening, false);

  var long = new Array(300).join('x');
  assert.strictEqual(V.transcriptOf(resultEvent(long)).length, V.MAX_LEN);
  assert.strictEqual(V.transcriptOf(resultEvent('   ')), '');
  assert.strictEqual(V.transcriptOf(null), '');
  assert.strictEqual(V.transcriptOf({}), '');
  assert.strictEqual(V.transcriptOf({ results: [[{}]] }), '');
  assert.strictEqual(V.transcriptOf({ results: [[{ transcript: 7 }]] }), '');
});

test('voice: silence and engine errors map to the words the UI shows', function () {
  function run(fire) {
    var log = [], s = session({ SpeechRecognition: FakeRec }, log);
    assert.strictEqual(s.start(), true);
    fire(FakeRec.last);
    if (FakeRec.last.onend) FakeRec.last.onend();
    return log;
  }
  assert.deepStrictEqual(run(function (r) { r.onresult(resultEvent('  ')); }), [['error', 'none'], ['end']]);
  assert.deepStrictEqual(run(function (r) { r.onerror({ error: 'no-speech' }); }), [['error', 'none'], ['end']]);
  assert.deepStrictEqual(run(function (r) { r.onerror({ error: 'audio-capture' }); }), [['error', 'none'], ['end']]);
  assert.deepStrictEqual(run(function (r) { r.onerror({ error: 'not-allowed' }); }), [['error', 'denied'], ['end']]);
  assert.deepStrictEqual(run(function (r) { r.onerror({ error: 'service-not-allowed' }); }), [['error', 'denied'], ['end']]);
  assert.deepStrictEqual(run(function (r) { r.onerror({ error: 'network' }); }), [['error', 'failed'], ['end']]);
  assert.deepStrictEqual(run(function (r) { r.onerror({ error: 'language-not-supported' }); }), [['error', 'failed'], ['end']]);
  assert.deepStrictEqual(run(function (r) { r.onerror({}); }), [['error', 'failed'], ['end']]);
  // 'aborted' is the viewer's own stop: no error words, the session just ends.
  assert.deepStrictEqual(run(function (r) { r.onerror({ error: 'aborted' }); }), [['end']]);
  assert.strictEqual(V.errorKind('aborted'), 'aborted');
});

test('voice: unsupported or refusing engines fail cleanly, never throw', function () {
  var log = [], s = session({}, log);
  assert.strictEqual(s.start(), false);
  assert.deepStrictEqual(log, [['error', 'failed']]);
  assert.strictEqual(s.listening, false);

  function Boom() { throw new Error('no mic'); }
  log = [];
  assert.strictEqual(session({ SpeechRecognition: Boom }, log).start(), false);
  assert.deepStrictEqual(log, [['error', 'failed']]);

  function Refuses() { FakeRec.last = this; }
  Refuses.prototype.start = function () { throw new Error('InvalidStateError'); };
  log = [];
  s = session({ SpeechRecognition: Refuses }, log);
  assert.strictEqual(s.start(), false);
  assert.deepStrictEqual(log, [['error', 'failed']]);
  assert.strictEqual(s.listening, false);
});

test('voice: a second press stops listening and late events are ignored', function () {
  var log = [], s = session({ webkitSpeechRecognition: FakeRec }, log);
  assert.strictEqual(s.start(), true);
  var rec = FakeRec.last;
  assert.strictEqual(s.start(), false, 'already listening: no second recognition');
  assert.strictEqual(rec.started, 1);
  s.stop();
  assert.strictEqual(rec.aborted, true);
  assert.strictEqual(s.listening, false);
  rec.onresult(resultEvent('too late'));
  rec.onerror({ error: 'network' });
  rec.onend();
  assert.deepStrictEqual(log, [['end']], 'one end, no text, no error after a deliberate stop');
  s.stop();
  assert.deepStrictEqual(log, [['end']], 'stopping an idle session is a no-op');
});

test('voice: Search and Settings are wired through the gate, not around it', function () {
  var root = path.join(__dirname, '..');
  var browse = fs.readFileSync(path.join(root, 'js/ui/screens-browse.js'), 'utf8');
  assert(/ITV\.voice\.shouldShow\(app\.lib\.pref\('voiceSearch'\), root\)/.test(browse),
    'the Search voice key is gated on the preference and on detection');
  assert(/lang: ITV\.voice\.langFor\(ITV\.i18n\.current\(\)\)/.test(browse),
    'recognition language follows the interface language');
  var settings = fs.readFileSync(path.join(root, 'js/ui/screen-settings.js'), 'utf8');
  assert(/'experimental'/.test(settings) && /setPref\('voiceSearch'/.test(settings),
    'Settings > Experimental owns the switch');
  var kb = fs.readFileSync(path.join(root, 'js/ui/components.js'), 'utf8');
  assert(/if \(this\.o\.voice\) last\.push\(\{ k: 'voice'/.test(kb),
    'the keyboard only grows a Voice key when the screen asks for one');
});
