/*
 * Subscription Center (lane C2): what each source itself reports about its account, and an optional local
 * expiry reminder. Pure functions with an injected clock, so Node tests drive them deterministically.
 *
 * Honesty rules:
 *   - Only fields the source sent are shown: Xtream status, end date, connection limit and connections in use
 *     (normalizeAuth in js/core/xtream.js, from the account answer the catalog refresh already fetches; there is
 *     no extra polling). A field the source did not send, an M3U link (which has no account at all) and a value
 *     that cannot be read are labelled, never estimated, guessed from other fields or filled with a default.
 *   - No billing, prices, plans or renewal links. Guidance is generic text chosen from a short list of error codes.
 *   - Nothing here keeps or returns a server address, a link or a login: a record holds numbers, a short status
 *     word and an error code. Source ids are random ('s' + hash), never derived from credentials.
 *   - "Connections in use" is a snapshot from the last check, labelled as such; it is not live.
 *
 * Stored state (one key, TV-wide because sources are TV-wide): {v: 1, s: {sourceId: rec}}, rec =
 *   {t: 'x'|'m', at, st, ex, mx, ac, h, sk, e, ea, ne, nr}
 *   at  device time of the last answer from the source (0: never)       st  status word ('' when not sent)
 *   ex  end date (ms, 0 when none)  mx  connection limit  ac  connections in use at that check
 *   h   which of ex / mx / ac the source actually sent (bit 1 / 2 / 4)
 *   sk  source clock minus device clock at that check (ms, null when the source sent no time)
 *   e / ea  last error code and when     ne / nr  reminder already shown for end date ne at stage nr
 */
(function (root) {
  'use strict';

  var DAY = 86400000, HOUR = 3600000;
  var MIN_CLOCK = Date.UTC(2020, 0, 1);   // a TV clock before this was never set (or its battery is flat)
  var MIN_DATE = Date.UTC(2000, 0, 1);    // an end date before this is not a date a panel meant
  var FAR_DATE = Date.UTC(2100, 0, 1);    // an end date this far out means "no end", as the source reports it
  var SKEW_MS = DAY;                      // TV clock and source clock further apart than this: days left may mislead
  var STALE_MS = 7 * DAY;                 // an answer older than this is shown as old and never drives a reminder
  var MAX_SOURCES = 20;
  // Reminder stages, tightest first. rank 0 is "ended", 4 is "nothing to say".
  var STAGES = [{ id: 'd1', ms: DAY, rank: 1 }, { id: 'd3', ms: 3 * DAY, rank: 2 }, { id: 'd7', ms: 7 * DAY, rank: 3 }];
  var STATUSES = { active: 1, trial: 1, expired: 1, banned: 1, disabled: 1 };
  var H_EXP = 1, H_MAX = 2, H_ACT = 4;

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isObj(v) { return !!v && typeof v === 'object' && Object.prototype.toString.call(v) !== '[object Array]'; }
  function fin(v) { v = +v; return isFinite(v) ? v : 0; }
  function posInt(v, max) { v = Math.floor(fin(v)); return v > 0 ? Math.min(v, max) : 0; }
  function code(v) { v = String(v == null ? '' : v); return /^[a-z][a-z0-9_]{0,31}$/.test(v) ? v : (v ? 'other' : ''); }
  // A status word the panel sent: kept only when it is one we know, else 'other' (provider free text is never stored).
  function statusWord(v) {
    v = String(v == null ? '' : v).trim().toLowerCase();
    if (!v) return '';
    return own(STATUSES, v) ? v : 'other';
  }

  function empty() { return { v: 1, s: {} }; }

  // Saved data is checked on load: wrong types and unknown fields are dropped, the bound is enforced.
  function clean(raw) {
    var out = empty();
    if (!isObj(raw) || !isObj(raw.s)) return out;
    var n = 0;
    for (var id in raw.s) {
      if (!own(raw.s, id) || id === '__proto__' || !/^[\w\-]{1,24}$/.test(id) || n >= MAX_SOURCES) continue;
      var r = raw.s[id];
      if (!isObj(r)) continue;
      n++;
      out.s[id] = {
        t: r.t === 'x' ? 'x' : 'm', at: posInt(r.at, 8.64e15), st: statusWord(r.st),
        ex: posInt(r.ex, 8.64e15), mx: posInt(r.mx, 1e6), ac: posInt(r.ac, 1e6), h: posInt(r.h, 255) & 7,
        sk: r.sk == null || !isFinite(+r.sk) ? null : Math.max(-3 * 365 * DAY, Math.min(3 * 365 * DAY, Math.round(+r.sk))),
        e: code(r.e), ea: posInt(r.ea, 8.64e15), ne: posInt(r.ne, 8.64e15), nr: Math.min(4, posInt(r.nr, 4))
      };
    }
    return out;
  }

  /*
   * record(state, source, status, now): remember what the source just answered. status is the per-source entry
   * of a catalog refresh ({ok, error, info}). Returns true when the stored state changed. A refresh served from
   * the saved catalog (no network attempt, error 'none') records nothing. Demo sources have no account.
   */
  function record(state, source, status, now) {
    if (!source || !source.id || !status || source.type === 'demo') return false;
    if (!status.ok && (!status.error || status.error === 'none')) return false;
    now = fin(now);
    var id = String(source.id);
    if (id === '__proto__' || !/^[\w\-]{1,24}$/.test(id)) return false;
    if (!own(state.s, id) && Object.keys(state.s).length >= MAX_SOURCES) return false;
    var prev = own(state.s, id) ? state.s[id] : null;
    var rec = prev ? { t: prev.t, at: prev.at, st: prev.st, ex: prev.ex, mx: prev.mx, ac: prev.ac, h: prev.h, sk: prev.sk, e: prev.e, ea: prev.ea, ne: prev.ne, nr: prev.nr }
      : { t: 'm', at: 0, st: '', ex: 0, mx: 0, ac: 0, h: 0, sk: null, e: '', ea: 0, ne: 0, nr: 0 };
    rec.t = source.type === 'xtream' ? 'x' : 'm';
    var info = status.info && typeof status.info === 'object' ? status.info : null;
    if (rec.t === 'x' && info) {
      // The source answered (also when it refused the account): these are its own fields.
      var has = isObj(info.has) ? info.has : null;
      rec.at = now;
      rec.ex = posInt(info.expDate, 8.64e15);
      rec.mx = posInt(info.maxConnections, 1e6);
      rec.ac = posInt(info.activeConnections, 1e6);
      // Older answers without the 'has' flags: a positive number was sent, a zero cannot be told from a gap.
      // A status the panel did not send is not recorded (normalizeAuth reads it as Active once auth succeeded).
      rec.st = (has ? has.status : info.status) ? statusWord(info.status) : '';
      rec.h = (has ? has.exp : info.expDate > 0) ? H_EXP : 0;
      if (has ? has.max : info.maxConnections > 0) rec.h |= H_MAX;
      if (has ? has.active : info.activeConnections > 0) rec.h |= H_ACT;
      rec.sk = info.serverNow > 0 ? Math.max(-3 * 365 * DAY, Math.min(3 * 365 * DAY, Math.round(info.serverNow - now))) : null;
    } else if (rec.t === 'm' && status.ok) {
      rec.at = now;
    }
    if (status.ok) { rec.e = ''; rec.ea = 0; }
    else { rec.e = code(status.error) || 'other'; rec.ea = now; }
    state.s[id] = rec;
    return true;
  }

  // Forget sources that no longer exist. Returns true when something was removed.
  function prune(state, sources) {
    var keep = {}, changed = false;
    for (var i = 0; i < (sources || []).length; i++) if (sources[i] && sources[i].id) keep[sources[i].id] = 1;
    for (var id in state.s) if (own(state.s, id) && !keep[id]) { delete state.s[id]; changed = true; }
    return changed;
  }

  /* ---------- reading a record ---------- */

  function clockState(rec, now) {
    if (now < MIN_CLOCK) return 'unset';
    if (rec && rec.sk != null && Math.abs(rec.sk) > SKEW_MS) return 'skew';
    if (rec && rec.at > now) return 'back';   // the TV clock is earlier than the last answer: it was set back
    return 'ok';
  }

  // The end date as the source reported it. kind: none (not sent), invalid (sent, cannot be read), open (a date
  // far in the future), date. state (only for a date): ended / soon (7 days or less) / ok / unknown (TV date unset).
  function expiryOf(rec, now) {
    var sent = (rec.h & H_EXP) ? true : false;
    if (!sent) return { kind: 'none' };
    if (!(rec.ex > 0) || rec.ex < MIN_DATE) return { kind: 'invalid' };
    if (rec.ex >= FAR_DATE) return { kind: 'open', ms: rec.ex };
    var out = { kind: 'date', ms: rec.ex };
    if (now < MIN_CLOCK) { out.state = 'unknown'; return out; }
    var left = rec.ex - now;
    out.leftMs = left;
    out.state = left <= 0 ? 'ended' : left <= 7 * DAY ? 'soon' : 'ok';
    if (left > 0) { out.days = Math.ceil(left / DAY); out.hours = Math.ceil(left / HOUR); out.inHours = left <= DAY; }
    return out;
  }

  // Safe guidance (a key under 'sub.g.') for an error code: generic, never the provider's own words.
  function guidance(errCode, online) {
    errCode = String(errCode || '');
    if (!errCode || errCode === 'none') return '';
    if (errCode === 'auth_failed') return 'auth';
    if (errCode === 'account_expired') return 'expired';
    if (/^account_(disabled|banned)$/.test(errCode)) return 'disabled';
    if (errCode === 'forbidden') return 'forbidden';
    if (errCode === 'network' || errCode === 'timeout') return online === false ? 'offline' : 'network';
    if (errCode === 'not_found' || errCode === 'invalid_url' || errCode === 'bad_url') return 'link';
    if (errCode === 'http' || errCode === 'bad_json' || errCode === 'empty_playlist' || errCode === 'too_large') return 'server';
    return 'other';
  }

  /*
   * describe(source, rec, ctx{now, online}): a view model of codes and numbers (no text, no language).
   * rec may be null (never checked). online === false means the TV is offline.
   */
  function describe(source, rec, ctx) {
    ctx = ctx || {};
    var now = fin(ctx.now) || 0;
    var type = source && source.type === 'xtream' ? 'xtream' : source && source.type === 'demo' ? 'demo' : 'm3u';
    var v = { type: type, offline: ctx.online === false, clock: 'ok', check: { kind: 'never', at: 0 }, error: null, guide: '' };
    var r = rec && typeof rec === 'object' ? rec : null;
    if (type === 'demo') return v;
    v.clock = clockState(r, now);
    if (r && r.at > 0) {
      var age = now - r.at;
      v.check = { kind: 'done', at: r.at, ageMs: age < 0 ? 0 : age, stale: age > STALE_MS, clockBack: age < 0 };
    }
    if (r && r.e) { v.error = { code: r.e, at: r.ea }; v.guide = guidance(r.e, ctx.online); }
    if (type !== 'xtream') return v;
    if (!r || !(r.at > 0)) {
      // Never answered with account fields: every field is simply not provided yet.
      v.status = { kind: 'none' }; v.expiry = { kind: 'none' }; v.limit = { kind: 'none' }; v.active = { kind: 'none' }; v.usage = 'unknown';
      return v;
    }
    v.status = r.st ? { kind: r.st } : { kind: 'none' };
    v.expiry = expiryOf(r, now);
    v.limit = (r.h & H_MAX) ? (r.mx > 0 ? { kind: 'value', n: r.mx } : { kind: 'invalid' }) : { kind: 'none' };
    v.active = (r.h & H_ACT) ? { kind: 'value', n: r.ac } : { kind: 'none' };
    // Usage is judged only when both numbers came from the source.
    v.usage = v.limit.kind === 'value' && v.active.kind === 'value' ? (v.active.n >= v.limit.n ? 'full' : 'free') : 'unknown';
    return v;
  }

  /* ---------- reminder ---------- */

  // The stage (rank) a remaining time falls in: 0 ended, 1 / 2 / 3 within 1 / 3 / 7 days, 4 nothing to say.
  function rankOf(leftMs) {
    if (leftMs <= 0) return 0;
    for (var i = 0; i < STAGES.length; i++) if (leftMs <= STAGES[i].ms) return STAGES[i].rank;
    return 4;
  }

  /*
   * due(state, sources, now): the reminders that should be shown, most urgent first, each
   * {id, name, rank, days, hours, inHours}. Nothing is marked: call markShown once one is actually shown, so a
   * reminder that could not be shown (a Kids profile, the player) is still due next time. A stage is due once per
   * source and end date; a renewed account (new end date) starts again, a tighter stage fires, a looser one never
   * repeats. Never due: no usable end date, an open-ended date, an unset TV clock, a TV clock more than a day away
   * from the source's clock or set back before the last answer, and an answer older than a week (it may predate
   * a renewal: wait for the next check).
   */
  function due(state, sources, now) {
    var out = [];
    now = fin(now);
    if (now < MIN_CLOCK) return out;
    for (var i = 0; i < (sources || []).length; i++) {
      var s = sources[i];
      if (!s || s.type !== 'xtream' || !own(state.s, s.id)) continue;
      var r = state.s[s.id];
      if (!(r.at > 0) || r.at > now || now - r.at > STALE_MS) continue;
      if (clockState(r, now) !== 'ok') continue;
      var ex = expiryOf(r, now);
      if (ex.kind !== 'date') continue;
      var rank = rankOf(ex.leftMs);
      if (rank >= 4) continue;
      if (r.ne > 0 && r.ne === r.ex && r.nr <= rank) continue;   // this stage (or a tighter one) was already shown
      out.push({ id: s.id, name: s.name || '', rank: rank, days: ex.days || 0, hours: ex.hours || 0, inHours: !!ex.inHours });
    }
    out.sort(function (a, b) { return a.rank - b.rank; });
    return out;
  }

  // Remember that a reminder was shown (the tightest stage reached for this end date).
  function markShown(state, id, rank) {
    if (!own(state.s, id)) return false;
    var r = state.s[id];
    if (r.ne > 0 && r.ne === r.ex && r.nr <= rank) return false;
    r.ne = r.ex; r.nr = rank;
    return true;
  }

  /* ---------- text (language-neutral: the caller passes t / plural / srcError / date) ---------- */

  /*
   * lines(view, T): {head, rows: [{id, label, value}], notes: [text]} for one source.
   * T = {t(key, vars), plural(key, n, vars), srcError(code), date(ms)}.
   */
  function lines(v, T) {
    var NP = T.t('sub.notProvided'), NU = T.t('sub.notUsable');
    var rows = [], notes = [], head = '';
    if (v.type === 'demo') return { head: T.t('sub.demo'), rows: rows, notes: notes };
    function checkedText() {
      if (v.check.kind !== 'done') return T.t('sub.never');
      return T.date(v.check.at) + (v.check.stale ? '  ' + T.t('sub.old') : '');
    }
    function left(e) {
      if (e.state === 'ended') return T.t('sub.ended');
      if (e.state === 'unknown') return '';
      return e.inHours ? T.plural('sub.hoursLeft', e.hours) : T.plural('sub.daysLeft', e.days);
    }
    if (v.type === 'xtream') {
      var st = v.status.kind === 'none' ? NP : T.t('sub.st.' + v.status.kind);
      rows.push({ id: 'status', label: T.t('sub.status'), value: st });
      var e = v.expiry, ev;
      if (e.kind === 'none') ev = NP;
      else if (e.kind === 'invalid') ev = NU;
      else if (e.kind === 'open') ev = T.t('sub.open');
      else ev = T.date(e.ms) + (left(e) ? '  ·  ' + left(e) : '');
      rows.push({ id: 'expiry', label: T.t('sub.expiry'), value: ev });
      rows.push({ id: 'limit', label: T.t('sub.limit'), value: v.limit.kind === 'none' ? NP : v.limit.kind === 'invalid' ? NU : T.plural('sub.conn', v.limit.n) });
      var av = v.active.kind === 'none' ? NP : v.limit.kind === 'value' ? T.t('sub.inUseOf', { a: v.active.n, m: v.limit.n }) : T.plural('sub.conn', v.active.n);
      rows.push({ id: 'active', label: T.t('sub.inUse'), value: av });
      var parts = [];
      if (v.status.kind !== 'none') parts.push(st);
      if (e.kind === 'date' && left(e)) parts.push(left(e)); else if (e.kind === 'open') parts.push(T.t('sub.open'));
      head = parts.length ? parts.join('  ·  ') : NP;
      if (v.check.kind !== 'done') head = T.t('sub.never');
    } else {
      rows.push({ id: 'account', label: T.t('sub.account'), value: NP });
      head = v.check.kind === 'done' ? T.t('sub.m3uHead') : T.t('sub.never');
    }
    rows.push({ id: 'checked', label: T.t('sub.checked'), value: checkedText() });
    if (v.error) rows.push({ id: 'error', label: T.t('sub.problem'), value: T.srcError(v.error.code) + (v.error.at ? '  (' + T.date(v.error.at) + ')' : '') });
    if (v.error && v.guide) notes.push(T.t('sub.g.' + v.guide));
    else if (v.check.kind !== 'done') notes.push(T.t('sub.g.never'));
    if (v.offline) notes.push(T.t('sub.offline'));
    if (v.type === 'xtream' && v.usage === 'full') notes.push(T.t('sub.full'));
    if (v.clock === 'unset') notes.push(T.t('sub.clockUnset'));
    else if (v.clock === 'skew') notes.push(T.t('sub.clockSkew'));
    else if (v.clock === 'back') notes.push(T.t('sub.clockBack'));
    if (v.check.kind === 'done' && v.check.stale && !v.offline) notes.push(T.t('sub.g.stale'));
    if (v.error) head = T.srcError(v.error.code);
    return { head: head, rows: rows, notes: notes };
  }

  // The toast for a due reminder (T as above).
  function reminderText(d, T) {
    var name = d.name || '';
    if (d.rank === 0) return T.t('sub.toastEnded', { s: name });
    return d.inHours ? T.plural('sub.toastHours', d.hours, { s: name }) : T.plural('sub.toastDays', d.days, { s: name });
  }

  var api = {
    DAY: DAY, STALE_MS: STALE_MS, SKEW_MS: SKEW_MS, MIN_CLOCK: MIN_CLOCK, FAR_DATE: FAR_DATE, STAGES: STAGES,
    empty: empty, clean: clean, record: record, prune: prune, describe: describe, guidance: guidance, rankOf: rankOf,
    due: due, markShown: markShown, lines: lines, reminderText: reminderText
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.subscription = api; }
})(this);
