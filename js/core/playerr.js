/*
 * Playback error classification (lane H2). Pure (no DOM, no clock, no network, no storage): maps the evidence the
 * player engine already has for a failed play to a category, one message key and the safe next actions the player
 * may offer. It never probes anything and never invents a cause:
 *
 *   evidence it reads                          where it comes from
 *   code                                       the engine's error class (network, timeout, unsupported, unavailable, init, offline)
 *   diag.capped / diag.maxTotalAttempts        the play's connection budget stopped it (engine diag)
 *   diag.raw / diag.format                     what the platform reported (HTML5 MediaError code + readyState, AVPlay error name)
 *                                              and the container guessed from the address path (never the address)
 *   ctx.online                                 the platform's own online flag
 *   ctx.account.ended                          the provider's last account report says the subscription ended (Xtream
 *                                              status "expired", or an end date in the past on a trustworthy TV clock),
 *                                              read from data the Subscription Center already holds (no request)
 *   ctx.sources / ctx.live / ctx.liveFormat    how many sources the play has, live or not, the source's live format
 *
 * What no adapter reports, and so what is NOT distinguished: the HTTP status (a 401 / 403 / 404 / 410 cannot be told
 * from a refused connection), the provider's own words, a missing audio or subtitle track (that is not a failure; the
 * track menus already say "not available for this stream"). An HTML5 "source not supported" before any data arrived
 * is reported as the ambiguous case (dead or expired link, or a format the TV cannot play), never as a codec fault.
 *
 * classify(code, diag, ctx) -> { cat, key, args, hint, next }
 *   cat   budget | expired | offline | format | unsure | unavailable | timeout | network | init | generic
 *   key   the i18n key of the message (js/ui/i18n.js), args its placeholders; budget uses the plural form of the key
 *   hint  null, or { key, args }: an extra sentence (the Xtream live format to try, or that both live formats were tried)
 *   next  ordered safe next actions: 'retry' (the viewer's own Try Again: a fresh budget), 'switch-source' (the
 *         viewer's own pick: one connection at a time, a fresh budget), 'back'. Nothing runs by itself.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  var KNOWN = { network: 1, timeout: 1, unsupported: 1, unavailable: 1, init: 1, offline: 1 };
  var FORMATS = { hls: 'HLS', ts: 'MPEG-TS', mp4: 'MP4', mkv: 'MKV', webm: 'WebM' };

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isObj(v) { return !!v && typeof v === 'object'; }

  // Did the platform decode (or try to decode) the stream and refuse it? A decode error, a "not supported" after
  // metadata arrived, or AVPlay's own NOT_SUPPORTED names. Anything else under "unsupported" is ambiguous.
  function decodeEvidence(raw) {
    raw = isObj(raw) ? raw : {};
    return raw.mediaError === 3 || (raw.mediaError === 4 && raw.readyState > 0) || (typeof raw.avplayError === 'string' && /NOT_SUPPORTED/.test(raw.avplayError));
  }

  function classify(code, diag, ctx) {
    ctx = isObj(ctx) ? ctx : {};
    diag = isObj(diag) ? diag : null;
    code = typeof code === 'string' && own(KNOWN, code) ? code : '';
    var raw = diag && isObj(diag.raw) ? diag.raw : {};
    var many = (+ctx.sources || 0) > 1;
    var offline = code === 'offline' || ctx.online === false;
    var sure = decodeEvidence(raw);
    // Only a failure the account could explain: not a decode error the platform reported, not the player failing
    // to start, not a lost network.
    var expiryFits = !offline && code !== 'init' && code !== '' && !(code === 'unsupported' && sure);
    var out;

    if (ctx.account && ctx.account.ended === true && expiryFits) {
      out = { cat: 'expired', key: 'err.expired', args: null, hint: null, next: ['retry'] };
    } else if (diag && diag.capped) {
      // The connection budget stopped the play: say so (the cause is in the other fields, the message names the cap).
      out = { cat: 'budget', key: 'err.attempts', args: { n: +diag.maxTotalAttempts || 0 }, hint: null, next: ['retry'] };
    } else if (offline) {
      out = { cat: 'offline', key: 'err.offline', args: null, hint: null, next: ['retry'] };
    } else if (code === 'unsupported') {
      var f = diag && own(FORMATS, diag.format) ? FORMATS[diag.format] : '';
      out = f && sure ? { cat: 'format', key: 'err.unsupportedFmt', args: { f: f }, hint: null, next: ['retry'] }
        : { cat: sure ? 'format' : 'unsure', key: 'err.unsupported', args: null, hint: null, next: ['retry'] };
      // Xtream live streams come as MPEG-TS or HLS (a per-source setting): suggest the other one.
      // (liveFormat is the format the failed address really used, so an Auto source on webOS, which asks for HLS, suggests MPEG-TS.)
      if (ctx.live && ctx.liveFormat) out.hint = { key: 'err.tryFormat', args: { f: ctx.liveFormat === 'm3u8' ? 'MPEG-TS' : 'HLS (m3u8)' } };
      // Real-TV fix R1: the engine already tried MPEG-TS and then its HLS twin for this play (diag.fmtFallback): say so, and do not
      // suggest a format that was just refused.
      if (ctx.live && diag && diag.fmtFallback === true) out.hint = { key: 'err.triedBoth', args: null };
      if (many) out.next.push('switch-source');
    } else if (code === 'unavailable') {
      out = { cat: 'unavailable', key: 'err.unavailable', args: null, hint: null, next: ['retry'] };
      if (many) out.next.push('switch-source');
    } else if (code === 'timeout') {
      out = { cat: 'timeout', key: 'err.timeout', args: null, hint: null, next: ['retry'] };
      if (many) out.next.push('switch-source');
    } else if (code === 'network') {
      out = { cat: 'network', key: 'err.network', args: null, hint: null, next: ['retry'] };
      if (many) out.next.push('switch-source');
    } else if (code === 'init') {
      out = { cat: 'init', key: 'err.init', args: null, hint: null, next: ['retry'] };
    } else {
      // An error class this code does not know: an honest generic message, never a raw key.
      out = { cat: 'generic', key: 'err.generic', args: null, hint: null, next: ['retry'] };
      if (many) out.next.push('switch-source');
    }
    if (out.cat === 'budget' && many) out.next.push('switch-source');
    out.next.push('back');
    return out;
  }

  var api = { classify: classify, decodeEvidence: decodeEvidence, FORMATS: FORMATS };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.playerr = api; }
})(this);
