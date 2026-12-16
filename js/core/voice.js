/*
 * Voice search (EXPERIMENTAL, off by default): one spoken phrase fills the Search field.
 * Platform reality (docs/EXPERIMENTS.md section 3, checked 2026-12-15): webOS has no web-app voice API
 * (the system voice fills native text fields only, and Search uses the app's own keyboard) and Tizen
 * VoiceInteraction needs a manifest privilege plus Tizen 6.0+. The only route a web app can try is the
 * Web Speech API (SpeechRecognition / webkitSpeechRecognition), which no TV engine is documented to
 * expose. So this module only feature-detects: where the constructor is absent the Search screen shows
 * no voice key at all, and where it exists the behaviour is still DEVICE VALIDATION REQUIRED.
 * Nothing touches the microphone until the viewer presses the voice key, and one press is one short
 * recognition (never continuous listening).
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  var MAX_LEN = 200; // the same cap companion text gets on its way into Search

  // The recognition constructor this engine offers, or null. Reading it must never throw on an engine
  // that half-defines it, and a non-function value is not support.
  function ctor(scope) {
    scope = scope || root;
    try {
      var C = scope.SpeechRecognition || scope.webkitSpeechRecognition;
      return typeof C === 'function' ? C : null;
    } catch (e) { return null; }
  }
  function supported(scope) { return !!ctor(scope); }

  // The voice key exists only when the viewer turned the experiment on AND the engine offers
  // recognition; either one missing hides it completely (no dead button).
  function shouldShow(enabled, scope) { return !!enabled && supported(scope); }

  // Recognition language follows the interface language.
  function langFor(uiLang) { return uiLang === 'ar' ? 'ar-EG' : 'en-US'; }

  // Engine error names, grouped into the few cases the UI words differently.
  function errorKind(name) {
    if (name === 'not-allowed' || name === 'service-not-allowed') return 'denied';
    if (name === 'no-speech' || name === 'audio-capture') return 'none';
    if (name === 'aborted') return 'aborted';
    return 'failed'; // network, language-not-supported, anything unknown
  }

  // First transcript of a result event, trimmed and capped; '' when there is none.
  function transcriptOf(event) {
    try {
      var res = event && event.results;
      for (var i = 0; res && i < res.length; i++) {
        var alt = res[i] && res[i][0];
        var text = alt && typeof alt.transcript === 'string' ? alt.transcript.replace(/^\s+|\s+$/g, '') : '';
        if (text) return text.slice(0, MAX_LEN);
      }
    } catch (e) { /* a malformed event carries no transcript */ }
    return '';
  }

  /*
   * Session(scope, {lang, onText(text), onError(kind), onEnd()}): one press, one phrase.
   * start() returns false when recognition cannot start (unsupported, already listening, or the engine
   * refused); onError then says why, except 'aborted', which is the viewer's own stop and stays silent.
   * onEnd fires once per started session, after onText/onError.
   */
  function Session(scope, opts) {
    this.scope = scope || root;
    this.o = opts || {};
    this.rec = null;
    this.listening = false;
    this.settled = false;
  }
  Session.prototype.start = function () {
    if (this.listening) return false;
    this.settled = false;
    var C = ctor(this.scope), self = this;
    if (!C) { this.fail('failed'); return false; }
    var rec;
    try { rec = new C(); } catch (e) { this.fail('failed'); return false; }
    this.rec = rec;
    try {
      rec.lang = this.o.lang || 'en-US';
      rec.continuous = false;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
    } catch (e) { /* read-only properties on some engines: the defaults still recognize */ }
    rec.onresult = function (event) {
      var text = transcriptOf(event);
      if (text) self.settle(function () { if (self.o.onText) self.o.onText(text); });
      else self.fail('none');
    };
    rec.onerror = function (event) { self.fail(errorKind(event && event.error)); };
    rec.onend = function () { self.finish(); };
    try { rec.start(); } catch (e) { this.rec = null; this.fail('failed'); return false; }
    this.listening = true;
    return true;
  };
  // The viewer pressed the voice key again, or left Search: stop quietly, with no error words.
  Session.prototype.stop = function () {
    var rec = this.rec;
    this.settled = true; // a late result or error after a deliberate stop is ignored
    if (rec) {
      try { rec.abort(); } catch (e) { try { rec.stop(); } catch (e2) { /* already gone */ } }
    }
    this.finish();
  };
  Session.prototype.settle = function (fn) {
    if (this.settled) return;
    this.settled = true;
    fn();
  };
  Session.prototype.fail = function (kind) {
    var self = this;
    this.settle(function () { if (kind !== 'aborted' && self.o.onError) self.o.onError(kind); });
  };
  Session.prototype.finish = function () {
    if (!this.listening && !this.rec) return;
    this.listening = false;
    this.rec = null;
    if (this.o.onEnd) this.o.onEnd();
  };

  var api = { ctor: ctor, supported: supported, shouldShow: shouldShow, langFor: langFor,
    errorKind: errorKind, transcriptOf: transcriptOf, Session: Session, MAX_LEN: MAX_LEN };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.voice = api; }
})(this);
