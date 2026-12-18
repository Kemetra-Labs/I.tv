/*
 * Personal library: favorites, watchlist, progress (continue watching), watched status, history,
 * recent channels, hidden categories and preferences. Everything keyed by stable content ids.
 * Writes are batched: call touch() freely, the store is written at most every FLUSH_MS or on flush().
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var U = isNode ? require('./util.js') : root.ITV.util;
  var CS = isNode ? require('./chanstats.js') : root.ITV.chanstats;
  var SL = isNode ? require('./streamlearn.js') : root.ITV.streamlearn;
  var EM = isNode ? require('./epgmap.js') : root.ITV.epgmap;
  var ID = isNode ? require('./identity.js') : root.ITV.identity;
  var TP = isNode ? require('./trackprefs.js') : root.ITV.trackprefs;
  var INS = isNode ? require('./insights.js') : root.ITV.insights;
  var SG = isNode ? require('./sportsguide.js') : root.ITV.sportsguide;

  var FLUSH_MS = 10000;
  var MIN_RESUME_SEC = 15;       // below this we start from the beginning
  var DONE_RATIO = 0.92;         // watched when 92% played...
  var DONE_REMAINING_SEC = 90;   // ...or less than 90 s left (credits)
  var HISTORY_MAX = 300, RECENT_LIVE_MAX = 30, PROGRESS_MAX = 200, REMINDERS_MAX = 100, REMIND_AHEAD = 60000;

  var DEFAULT_PREFS = {
    lang: '', audioLang: '', subLang: '', subtitles: 'auto', autoNext: true, autoNextSec: 10, preview: true,
    refreshHours: 24, liveFormat: 'ts', aspect: 'contain', hideAdult: true, clock24: true, startup: 'home', pinHash: '', homeHidden: '', homeOrder: '', homeContext: false,
    // Live Home background (js/core/homebg.js): the last channel keeps playing behind Home.
    // Off by default: Home is the first screen, and a stream there spends the subscription's
    // one connection (with sound) before the viewer asked for anything.
    homeLiveBg: false,
    // Home artwork background (js/core/homeart.js): the focused title's backdrop behind the
    // whole Home screen, dimmed. On by default (it reuses the hero's picture, no extra
    // download); Settings > Display can turn it off if browsing feels slow on an old TV.
    // Old saved data has no key and reads as on.
    homeAmbientBg: true,
    textSize: 'normal', saverMin: 10, stillHours: 4, tipsSeen: false,
    // Ambient idle screen (js/core/ambient.js): after three idle minutes on a
    // browsing / detail screen, the current title's artwork, clock and name
    // instead of the plain screensaver. On by default; modern tier only, and
    // every other gate (Reduce motion, High contrast, cinema, playback, dialogs)
    // is in the pure module. Old saved data has no key and reads as on.
    ambientIdle: true,
    // EXPERIMENTAL voice search (Settings > Experimental): off by default, and the Search voice key
    // appears only where the engine offers speech recognition (js/core/voice.js).
    voiceSearch: false,
    // Round 5: show titles without tags ("Clean titles"), match Arabic and Latin spellings in Search.
    cleanTitles: false, searchTranslit: false,
    // Playback reliability (round 4; connection budget 2026-12-16). The stored key keeps its
    // old name, but the value now counts connection attempts per live source, first try
    // included (5 = the first try + 4 reconnects, waits 2/4/8/16 s). Whatever is chosen,
    // one play never opens more than the engine's 10 attempts in total across alternates.
    liveRetries: 5, startTimeoutSec: 20,
    // Auto quality (js/core/autoq.js): step to a known lighter copy only after repeated
    // buffering, climb back when stable, never below autoQualityFloor (2 = HD) by itself.
    // Old saved data has neither key: on, with the HD floor. A quality pinned by hand in
    // the player always wins over this for that play.
    autoQuality: true, autoQualityFloor: 2,
    // Source learning (js/core/streamlearn.js): backups that worked on this TV are tried first. On by default; local only.
    smartSources: true,
    // Subscription Center (js/core/subscription.js): a short local message when a source's account is about to end
    // (7, 3, 1 day) or has ended, from the end date the source itself reported. On by default; old data reads as on.
    expiryReminder: true,
    // Subtitle look (see js/player/subs.js); the defaults are the look I.tv always had.
    subSize: 'm', subColor: 'white', subBg: 'shadow', subPos: 'bottom',
    // Round 7 (Live TV): channel sort, filters, merging duplicate channels, preferred quality for backups.
    // liveMerge: 'strict' (same tvg-id or same name), 'all' (also names without quality/country tags), 'off'.
    // altQuality: 0 = best first, else 1-4 (SD, HD, FHD, 4K) first.
    liveSort: 'number', liveCountry: '', liveQuality: 0, liveMerge: 'strict', altQuality: 0,
    // Round 6: colour theme (Settings > Display). 'oled' is the true-black default.
    theme: 'oled',
    // Round 11 (Settings > Display): no slides, fades or zoom on focus; speak the focused item through a
    // live region for TV screen readers (inert without one). Old saved data has neither key: the defaults.
    reduceMotion: false, a11ySpeak: true,
    // Cinema mode (Red on a detail page or in a film / episode): dim the interface around the
    // artwork or picture. Remembered per profile; old saved data has no key and reads as off.
    cinemaMode: false,
    // Focus reading bar (js/ui/a11y.js): the focused item's full text at 38 px above the hints,
    // with its position. Off by default (no senior profile exists to default it on for); old
    // saved data has no key and reads as off.
    focusReadBar: false,
    // Update notice (js/core/update.js): ask GitHub once per launch for the latest release.
    updateCheck: true,
    // Visual capability tier (js/core/visualcap.js): 'auto' detects modern/compat from the
    // engine, 'modern'/'compat' force it. Classification and measurement only for now:
    // no artwork ceiling moves in any mode until a real-device session says so.
    visualMode: 'auto'
  };
  var LIVE_SORTS = ['number', 'name', 'most', 'recent'], LIVE_MERGES = ['strict', 'all', 'off'];
  // Choices offered in Settings > Playback; anything else (old or hand-edited data) means the default.
  var RETRY_CHOICES = [3, 5, 8], START_TIMEOUT_CHOICES = [10, 20, 30, 45];
  var THEMES = ['oled', 'midnight', 'contrast'];
  // The values each setting can take in the Settings screens (one list, used there and to check imported
  // settings: a transfer code or backup cannot set what the screens never offer, e.g. refreshing the
  // catalog every few seconds). A setting not listed here is checked by type only (on/off switches) or
  // by PREF_TEST; one with no Settings control (subtitles, autoNextSec, liveFormat) keeps its default.
  var AUDIO_LANGS = ['', 'ar', 'en', 'fr', 'de', 'es', 'tr'], SUB_LANGS = ['', 'off', 'ar', 'en', 'fr', 'de', 'es', 'tr'];
  var REFRESH_CHOICES = [0, 6, 12, 24, 48], SAVER_CHOICES = [0, 5, 10, 20, 30], STILL_CHOICES = [0, 2, 3, 4, 6];
  var PREF_CHOICES = {
    lang: ['', 'en', 'ar'], audioLang: AUDIO_LANGS, subLang: SUB_LANGS, subtitles: ['auto'], autoNextSec: [10],
    refreshHours: REFRESH_CHOICES, liveFormat: ['ts'], aspect: ['contain', 'cover', 'fill'], startup: ['home', 'last'],
    textSize: ['normal', 'large'], saverMin: SAVER_CHOICES, stillHours: STILL_CHOICES,
    liveRetries: RETRY_CHOICES, startTimeoutSec: START_TIMEOUT_CHOICES, autoQualityFloor: [1, 2, 3],
    // Same lists as js/player/subs.js CHOICES (checked in test/transfer.test.js).
    subSize: ['s', 'm', 'l'], subColor: ['white', 'yellow'], subBg: ['none', 'shadow', 'box'], subPos: ['bottom', 'raised'],
    liveSort: LIVE_SORTS, liveQuality: [0, 1, 2, 3, 4], liveMerge: LIVE_MERGES, altQuality: [0, 1, 2, 3, 4], theme: THEMES,
    visualMode: ['auto', 'modern', 'compat']
  };
  var PREF_TEST = {
    liveCountry: function (v) { return v === '' || /^[A-Z]{2,5}$/.test(v); },
    homeHidden: function (v) { return v.length <= 400 && /^([A-Za-z0-9-]{1,24}(,[A-Za-z0-9-]{1,24})*)?$/.test(v); },
    homeOrder: function (v) { return v.length <= 400 && /^([A-Za-z0-9-]{1,24}(,[A-Za-z0-9-]{1,24})*)?$/.test(v); }
  };
  // prefOk(name, value): true when value has the default's type and is one the Settings screens offer.
  function prefOk(k, v) {
    if (!DEFAULT_PREFS.hasOwnProperty(k) || typeof v !== typeof DEFAULT_PREFS[k]) return false;
    if (typeof v === 'number' && !isFinite(v)) return false;
    if (PREF_CHOICES.hasOwnProperty(k)) return PREF_CHOICES[k].indexOf(v) >= 0;
    if (PREF_TEST.hasOwnProperty(k)) return PREF_TEST[k](v);
    return typeof v === 'boolean' || k === 'pinHash';
  }

  var COLLECTIONS_MAX = 20, COLLECTION_ITEMS_MAX = 500, COLLECTION_NAME_MAX = 30, VERSIONS_MAX = 500;
  function plainMap(v) { return v && typeof v === 'object' && Object.prototype.toString.call(v) !== '[object Array]' ? v : {}; }
  // Saved collections are checked on load: anything malformed is dropped, limits are enforced.
  function cleanCollections(v) {
    var out = [];
    if (Object.prototype.toString.call(v) !== '[object Array]') return out;
    for (var i = 0; i < v.length && out.length < COLLECTIONS_MAX; i++) {
      var c = v[i];
      if (!c || typeof c.id !== 'string' || typeof c.name !== 'string') continue;
      var ids = Object.prototype.toString.call(c.ids) === '[object Array]' ? c.ids.filter(function (x) { return typeof x === 'string'; }).slice(0, COLLECTION_ITEMS_MAX) : [];
      out.push({ id: c.id, name: c.name.slice(0, COLLECTION_NAME_MAX), ids: ids, ts: +c.ts || 0 });
    }
    return out;
  }

  // L1: saved data is read back as it is, and a store can hold anything (a half-written value, another build's shape, a
  // hand edit): a favorites value of `null`, a history of `5` or a progress entry of `true` made isFavorite, addHistory,
  // saveProgress and continueWatching throw for the rest of the session. Each container keeps its valid entries and
  // drops the rest (a valid favorite or position is never lost with a bad neighbour). Valid data comes back unchanged.
  function prim(v) { return v !== null && typeof v !== 'object' && typeof v !== 'function'; }
  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function isArray(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function cleanMap(v, ok) {
    var out = {};
    if (!v || typeof v !== 'object' || isArray(v)) return out;
    for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k) && k !== '__proto__' && ok(v[k])) out[k] = v[k];
    return out;
  }
  function truthy(v) { return prim(v) && !!v; }
  function cleanProgressEntry(e) { return !!e && typeof e === 'object' && !isArray(e) && fin(e.pos) && fin(e.dur) && fin(e.ts); }
  function cleanReminder(e) { return !!e && typeof e === 'object' && !isArray(e) && fin(e.start) && fin(e.stop); }
  function cleanList(v, ok, max) {
    var out = [];
    if (!isArray(v)) return out;
    for (var i = 0; i < v.length && out.length < max; i++) if (ok(v[i])) out.push(v[i]);
    return out;
  }
  function historyEntry(e) { return !!e && typeof e === 'object' && !isArray(e) && typeof e.id === 'string'; }
  function isString(v) { return typeof v === 'string'; }
  function cleanPrefs(v) {
    var out = U.extend({}, DEFAULT_PREFS);
    if (!v || typeof v !== 'object' || isArray(v)) return out;
    for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k) && k !== '__proto__') {
      // A known setting keeps the type of its default (a number where a string is expected would reach Settings and the
      // player as it is); a setting this build does not know is carried unchanged, as before.
      if (Object.prototype.hasOwnProperty.call(DEFAULT_PREFS, k)) { if (typeof v[k] !== typeof DEFAULT_PREFS[k] || (typeof v[k] === 'number' && !isFinite(v[k]))) continue; }
      out[k] = v[k];
    }
    return out;
  }

  function Library(store, profileId) {
    this.store = store;
    this.ns = 'p.' + (profileId || 'default') + '.';
    this.data = {
      favorites: cleanMap(store.get(this.ns + 'favorites', {}), truthy),
      watchlist: cleanMap(store.get(this.ns + 'watchlist', {}), truthy),
      progress: cleanMap(store.get(this.ns + 'progress', {}), cleanProgressEntry),
      watched: cleanMap(store.get(this.ns + 'watched', {}), truthy),
      history: cleanList(store.get(this.ns + 'history', []), historyEntry, HISTORY_MAX),
      recentLive: cleanList(store.get(this.ns + 'recentLive', []), isString, RECENT_LIVE_MAX),
      hidden: cleanMap(store.get(this.ns + 'hidden', {}), truthy),
      reminders: cleanMap(store.get(this.ns + 'reminders', {}), cleanReminder),
      chnum: cleanMap(store.get(this.ns + 'chnum', {}), fin),
      // Round 5. Old saved data has neither key: both start empty.
      collections: cleanCollections(store.get(this.ns + 'collections', [])),
      versions: plainMap(store.get(this.ns + 'versions', {})),
      // Round 9. Channel watch time by time of day, and when recommendations were last reset.
      chstats: CS.clean(store.get(this.ns + 'chstats', null)),
      // Lane C1. Which backup sources worked on this TV (hashed, bounded). Old saved data has no key: starts empty.
      sstats: SL.clean(store.get(this.ns + 'sstats', null)),
      // Lane C3. The viewer's own live channel -> guide channel matches (js/core/epgmap.js). Old data has no key: starts empty.
      epgmap: EM.clean(store.get(this.ns + 'epgmap', null)),
      recs: plainMap(store.get(this.ns + 'recs', {})),
      // Lane H1. Audio / subtitle / aspect remembered per series and per live channel (js/core/trackprefs.js).
      // Old saved data has no key: starts empty.
      tprefs: TP.clean(store.get(this.ns + 'tprefs', null)),
      // Lane E2. Optional private viewing aggregates (js/core/insights.js): off by default, one object per profile, never in
      // a transfer code, a backup or the companion. Old saved data has no key: counting is off and nothing is stored.
      insights: INS.clean(store.get(this.ns + 'insights', null)),
      // Lane I1. The names (teams, leagues, programmes) this profile follows and its match corrections (js/core/sportsguide.js):
      // typed by the viewer, bounded, never in a transfer code, a backup or the companion. Old saved data has no key: starts empty.
      sgteams: SG.clean(store.get(this.ns + 'sgteams', null)),
      // Lane G1. What each saved id was (provider metadata only), so a saved entry can follow a title whose id changed
      // (js/core/identity.js). Old saved data has no key: starts empty and fills at the next whole refresh.
      ident: ID.clean(store.get(this.ns + 'ident', null)),
      // Round 7. The viewer's own channel groups ([{id, name, ids, ts}], same shape and limits as collections).
      chgroups: cleanCollections(store.get(this.ns + 'chgroups', [])),
      prefs: cleanPrefs(store.get(this.ns + 'prefs', {}))
    };
    this.dirty = {};
    this.timer = null;
    this.rev = 0;               // bumped on every change: derived lists (recommendations) are cached per rev
    this.privateSession = false; // round 9: while on, nothing is added to history, progress or channel stats
  }

  Library.prototype.touch = function (key, immediate) {
    this.dirty[key] = true;
    this.rev++;
    if (immediate) return this.flush();
    var self = this;
    if (!this.timer) this.timer = setTimeout(function () { self.flush(); }, FLUSH_MS);
  };

  Library.prototype.flush = function () {
    clearTimeout(this.timer); this.timer = null;
    if (this.closed) { this.dirty = {}; return; } // the profile was removed: write nothing back
    // L1: a write the store refused (quota) keeps its key dirty, so the next flush tries again instead of forgetting the
    // change; the data stays in memory meanwhile. No timer is set for the retry (a full store would be hammered).
    var failed = {};
    for (var k in this.dirty) if (this.dirty.hasOwnProperty(k) && this.store.set(this.ns + k, this.data[k]) === false) failed[k] = true;
    this.dirty = failed;
  };

  /* ---------- sets ---------- */
  function toggle(self, key, id) {
    var set = self.data[key];
    if (set[id]) delete set[id]; else set[id] = stamp();
    self.touch(key, true);
    return !!set[id];
  }
  Library.prototype.isFavorite = function (id) { return !!this.data.favorites[id]; };
  Library.prototype.toggleFavorite = function (id) { return toggle(this, 'favorites', id); };
  Library.prototype.inWatchlist = function (id) { return !!this.data.watchlist[id]; };
  Library.prototype.toggleWatchlist = function (id) { return toggle(this, 'watchlist', id); };

  function idsByTime(set) {
    var ids = [];
    for (var k in set) if (set.hasOwnProperty(k)) ids.push(k);
    return ids.sort(function (a, b) { return set[b] - set[a]; });
  }
  Library.prototype.favoriteIds = function () { return idsByTime(this.data.favorites); };
  Library.prototype.watchlistIds = function () { return idsByTime(this.data.watchlist); };

  /* ---------- content identity (lane G1) ---------- */
  // Remember what an item is the first time it is saved (favorite, My List, progress, watched). Cheap after that: an
  // item already recorded returns at once. Written with the next batched flush.
  Library.prototype.noteIdentity = function (item) {
    var changed = ID.note(this.data.ident, item, Date.now());
    // An episode is only re-linkable through its series: record that too (the app sets resolveSeries).
    if (item && item.kind === 'episode' && item.seriesId && this.resolveSeries) {
      var sr = this.resolveSeries(item.seriesId);
      if (sr && ID.note(this.data.ident, sr, Date.now())) changed = true;
    }
    if (changed) this.touch('ident');
  };
  // After a whole network refresh: record evidence for what is saved, and move saved entries whose id changed to the
  // title that provably is the same one (ID.reconcile). opts: fresh, present, allowed. Returns the summary.
  Library.prototype.reconcileIdentity = function (cat, opts) {
    var r = ID.reconcile(this.data, cat, opts, Date.now());
    return this.afterIdentity(r);
  };
  // A series' episode list was just loaded from the provider: re-link its saved episode entries.
  Library.prototype.relinkEpisodes = function (series, episodes) {
    var p = ID.planEpisodes(this.data, series, episodes), changed = ID.apply(this.data, p.moves);
    return this.afterIdentity({ changed: changed, stats: p.stats, backfilled: 0, episodes: p.stats.moved });
  };
  Library.prototype.afterIdentity = function (r) {
    for (var i = 0; i < r.changed.length; i++) this.dirty[r.changed[i]] = true;
    if (r.changed.length) { this.rev++; this.flush(); }
    return r;
  };

  /* ---------- remembered viewing choices per series / live channel (lane H1) ---------- */
  // Only an episode (by its series) or a live channel has a scope. Reading is free; writing is refused in a private
  // session, where nothing is kept. Written at once (a rare, explicit choice).
  Library.prototype.trackScope = function (item) { return TP.scopeKind(item); };
  Library.prototype.canRememberTracks = function (item) { return !this.privateSession && !!TP.scope(item); };
  Library.prototype.trackPrefs = function (item) {
    var k = TP.scope(item);
    return k ? TP.get(this.data.tprefs, k) : null;
  };
  Library.prototype.rememberTrack = function (item, field, value) {
    var k = TP.scope(item);
    if (this.privateSession || !k || !TP.set(this.data.tprefs, k, field, value, Date.now())) return false;
    this.touch('tprefs', true);
    return true;
  };
  Library.prototype.resetTrackPrefs = function (item) {
    var k = TP.scope(item);
    if (this.privateSession || !k || !TP.reset(this.data.tprefs, k)) return false;
    this.touch('tprefs', true);
    return true;
  };

  /* ---------- hidden categories ---------- */
  Library.prototype.isHidden = function (kind, group) { return !!this.data.hidden[kind + '|' + group]; };
  Library.prototype.toggleHidden = function (kind, group) {
    var k = kind + '|' + group;
    if (this.data.hidden[k]) delete this.data.hidden[k]; else this.data.hidden[k] = 1;
    this.touch('hidden', true);
  };

  /* ---------- playback progress ---------- */

  var lastStamp = 0;
  function stamp() { lastStamp = Math.max(Date.now(), lastStamp + 1); return lastStamp; } // strictly increasing

  function isDone(pos, dur) { return dur > 0 && (pos / dur >= DONE_RATIO || dur - pos <= DONE_REMAINING_SEC); }

  // item: catalog item (movie or episode). Live items are ignored: they have no resumable position.
  Library.prototype.saveProgress = function (item, posSec, durSec, immediate) {
    if (this.privateSession) return; // private session: no progress, and nothing marked watched by playing
    if (!item || (item.kind !== 'movie' && item.kind !== 'episode')) return;
    if (!(durSec > 0) || !isFinite(durSec)) return; // non-seekable / unknown length
    posSec = Number(posSec);
    if (!isFinite(posSec)) return; // NaN would be stored as a position, Infinity would mark the title watched
    if (isDone(posSec, durSec)) { this.markWatched(item, true); return; }
    if (posSec < MIN_RESUME_SEC) return;
    this.data.progress[item.id] = {
      pos: Math.floor(posSec), dur: Math.floor(durSec), ts: stamp(), kind: item.kind,
      seriesId: item.seriesId || '', title: item.title, logo: item.logo || item._fallbackLogo || '',
      season: item.season || 0, episode: item.episode || 0
    };
    pruneProgress(this.data.progress);
    this.noteIdentity(item);
    this.touch('progress', immediate);
  };

  function pruneProgress(p) {
    var ids = [];
    for (var k in p) if (p.hasOwnProperty(k)) ids.push(k);
    if (ids.length <= PROGRESS_MAX) return;
    ids.sort(function (a, b) { return p[a].ts - p[b].ts; });
    for (var i = 0; i < ids.length - PROGRESS_MAX; i++) delete p[ids[i]];
  }

  Library.prototype.progressOf = function (id) { return this.data.progress[id] || null; };
  Library.prototype.resumePosition = function (id) { var p = this.data.progress[id]; return p ? p.pos : 0; };
  Library.prototype.percent = function (id) {
    var p = this.data.progress[id];
    return p && p.dur ? U.clamp(p.pos / p.dur, 0, 1) : (this.data.watched[id] ? 1 : 0);
  };
  // The ratio a poster card's progress bar shows for a title, or 0 for no bar: a film or episode
  // reads its own progress; a series reads its most recently started episode (the one Continue
  // Watching lists for it), since progress is keyed by episode, never by series. A card kept as
  // one exact version of a title (favorites, My List, a quality-filtered grid) still shows the
  // bar when another version of the same group was the one played. Unstarted, finished and live
  // titles read 0. The progress map is capped (PROGRESS_MAX), so the series scan stays cheap.
  Library.prototype.posterPercent = function (item) {
    if (!item || (item.kind !== 'movie' && item.kind !== 'episode' && item.kind !== 'series')) return 0;
    var self = this;
    function ratio(p) {
      if (!p || !(p.dur > 0) || !(p.pos > 0)) return 0;
      var r = U.clamp(p.pos / p.dur, 0, 1);
      return r >= 1 ? 0 : r; // finished: no bar (the watched check keeps the tick)
    }
    function seriesRatio(seriesId) {
      var best = null, p = self.data.progress;
      for (var id in p) if (p.hasOwnProperty(id) && p[id].seriesId === seriesId && !self.data.watched[id] && ratio(p[id])) {
        if (!best || p[id].ts > best.ts) best = p[id];
      }
      return ratio(best);
    }
    if (item.kind === 'series') {
      var own = seriesRatio(item.id);
      if (own || !item._g) return own;
      var playedSeries = this.versionFor(item._g);
      return playedSeries && playedSeries !== item.id ? seriesRatio(playedSeries) : 0;
    }
    if (this.data.watched[item.id]) return 0;
    var mine = ratio(this.data.progress[item.id]);
    if (mine || item.kind !== 'movie' || !item._g) return mine;
    var played = this.versionFor(item._g);
    return played && played !== item.id && !this.data.watched[played] ? ratio(this.data.progress[played]) : 0;
  };
  Library.prototype.clearProgress = function (id) { delete this.data.progress[id]; this.touch('progress', true); };

  Library.prototype.markWatched = function (item, watched) {
    var id = typeof item === 'string' ? item : item.id;
    if (watched) { this.data.watched[id] = stamp(); delete this.data.progress[id]; if (typeof item !== 'string') this.noteIdentity(item); }
    else delete this.data.watched[id];
    this.touch('watched', true); this.touch('progress', true);
  };
  Library.prototype.isWatched = function (id) { return !!this.data.watched[id]; };
  Library.prototype.watchedAt = function (id) { return this.data.watched[id] || 0; };

  // Continue watching: newest first, one entry per series (its most recent episode).
  Library.prototype.continueWatching = function () {
    var p = this.data.progress, ids = [];
    for (var k in p) if (p.hasOwnProperty(k)) ids.push(k);
    ids.sort(function (a, b) { return p[b].ts - p[a].ts; });
    var seenSeries = {}, out = [];
    for (var i = 0; i < ids.length; i++) {
      var e = p[ids[i]];
      if (e.seriesId) { if (seenSeries[e.seriesId]) continue; seenSeries[e.seriesId] = 1; }
      out.push(U.extend({ id: ids[i] }, e));
    }
    return out;
  };

  /* ---------- history ---------- */
  Library.prototype.addHistory = function (item) {
    if (!item) return;
    if (this.privateSession) {
      // Not saved anywhere: only "previous channel" (Red / PRE-CH) keeps working during the session.
      if (item.kind === 'live') this.privLive = [item.id].concat((this.privLive || []).filter(function (x) { return x !== item.id; })).slice(0, RECENT_LIVE_MAX);
      return;
    }
    var h = this.data.history.filter(function (x) { return x.id !== item.id; });
    var e = { id: item.id, kind: item.kind, ts: Date.now(), group: item.group || '', seriesId: item.seriesId || '' };
    // Episode numbers (round 9) let "Up next" name the episode of a series whose list is not loaded yet.
    if (item.kind === 'episode' && item.season) { e.season = item.season; e.episode = item.episode || 0; }
    h.unshift(e);
    this.data.history = h.slice(0, HISTORY_MAX);
    this.touch('history');
    if (item.kind === 'live') {
      this.data.recentLive = [item.id].concat(this.data.recentLive.filter(function (x) { return x !== item.id; })).slice(0, RECENT_LIVE_MAX);
      // Batched like history (round 7: no storage write on the zapping path); flushed on leave, suspend and exit.
      this.touch('recentLive');
    }
  };
  Library.prototype.recentLiveIds = function () { return this.data.recentLive.slice(); };
  Library.prototype.history = function () { return this.data.history.slice(); };
  Library.prototype.clearHistory = function () {
    this.data.history = []; this.data.recentLive = []; this.data.chstats = CS.empty();
    this.resetInsights(Date.now()); // the viewing aggregates are viewing history too (counting stays on or off as it was)
    // The identity sidecar keeps normalized title text of what was saved or watched: it goes with the history and is
    // recorded again, for what is still saved, at the next whole refresh (js/core/identity.js).
    this.data.ident = {};
    this.touch('history', true); this.touch('recentLive', true); this.touch('chstats', true); this.touch('ident', true);
  };

  /* ---------- round 9: channel watch time, private session, recommendation reset ---------- */
  // Minutes of live watching (the app adds one per minute of full-screen playback).
  Library.prototype.addChannelMinutes = function (chId, minutes, now) {
    if (this.privateSession || !chId) return false;
    CS.add(this.data.chstats, String(chId), minutes, now || Date.now());
    this.touch('chstats');
    return true;
  };
  Library.prototype.channelStats = function () { return this.data.chstats; };
  // Lane E2: My Entertainment Insights. Off by default. Whole seconds of observed playback are added by the app's
  // collector (never in a private session, never while off); the object lives only here, per profile.
  Library.prototype.insightsOn = function () { return !!this.data.insights.on; };
  Library.prototype.insights = function () { return this.data.insights; };
  Library.prototype.setInsightsOn = function (on, now) {
    if (!INS.setOn(this.data.insights, on, now == null ? Date.now() : now)) return false;
    this.touch('insights', true);
    return true;
  };
  Library.prototype.recordInsight = function (desc, seconds, now, kids) {
    if (this.privateSession || !this.data.insights.on) return false;
    if (!INS.add(this.data.insights, desc, seconds, now == null ? Date.now() : now, { kids: !!kids })) return false;
    this.touch('insights');
    return true;
  };
  Library.prototype.pruneInsights = function (now) {
    if (INS.prune(this.data.insights, now == null ? Date.now() : now)) this.touch('insights');
  };
  // Delete what was counted for this profile (whether counting is on is not changed).
  Library.prototype.resetInsights = function (now) {
    var d = this.data.insights;
    if (!INS.hasData(d) && !d.since && !d.gaps.length) return false;
    INS.reset(d, now == null ? Date.now() : now);
    this.touch('insights', true);
    return true;
  };
  // Lane I1: My teams & programmes. Edits are the viewer's own and are written at once, except in a private session, where
  // nothing about what the viewer follows is stored (the edit is refused; the screen says so).
  Library.prototype.sgData = function () { return this.data.sgteams; };
  Library.prototype.sgAdd = function (name) {
    if (this.privateSession) return { ok: false, reason: 'private' };
    var r = SG.add(this.data.sgteams, name);
    if (r.ok) this.touch('sgteams', true);
    return r;
  };
  Library.prototype.sgRemove = function (i) {
    if (this.privateSession) return false;
    if (!SG.remove(this.data.sgteams, i)) return false;
    this.touch('sgteams', true);
    return true;
  };
  Library.prototype.sgDismiss = function (key) {
    if (this.privateSession || !SG.dismiss(this.data.sgteams, key)) return false;
    this.touch('sgteams', true);
    return true;
  };
  Library.prototype.sgConfirm = function (key) {
    if (this.privateSession || !SG.confirm(this.data.sgteams, key)) return false;
    this.touch('sgteams', true);
    return true;
  };
  Library.prototype.sgResetCorrections = function () {
    if (this.privateSession || !SG.resetCorrections(this.data.sgteams)) return false;
    this.touch('sgteams', true);
    return true;
  };
  Library.prototype.sgReset = function () {
    if (this.privateSession || !SG.reset(this.data.sgteams)) return false;
    this.touch('sgteams', true);
    return true;
  };
  // Lane C1: evidence about which source worked. Not kept in a private session; a Kids profile learns like any other.
  Library.prototype.recordSource = function (url, type, now) {
    if (this.privateSession || !this.data.prefs.smartSources) return false;
    if (!SL.record(this.data.sstats, url, type, now || Date.now())) return false;
    this.touch('sstats');
    return true;
  };
  Library.prototype.sourceStats = function () { return this.data.sstats; };
  Library.prototype.resetSourceLearning = function () { this.data.sstats = SL.empty(); this.touch('sstats', true); };
  // Lane C3: manual guide matches. Explicit choices (like favorites), so a private session keeps them too.
  // opts as EM.set: {guide, allowed(ch), provider(ch), hideAdult}. Each change is written at once.
  Library.prototype.epgMap = function () { return this.data.epgmap; };
  Library.prototype.epgMapCount = function () { return EM.count(this.data.epgmap); };
  Library.prototype.epgMapSet = function (ch, guideId, opts) {
    var r = EM.set(this.data.epgmap, ch, guideId, opts);
    if (r.ok) this.touch('epgmap', true);
    return r;
  };
  Library.prototype.epgMapRemove = function (chId) {
    var prev = EM.remove(this.data.epgmap, chId);
    if (prev) this.touch('epgmap', true);
    return prev;
  };
  Library.prototype.epgMapRestore = function (chId, prev) {
    var ok = EM.restore(this.data.epgmap, chId, prev);
    if (ok) this.touch('epgmap', true);
    return ok;
  };
  Library.prototype.epgMapAccept = function (chId, guide, opts) {
    var ok = EM.accept(this.data.epgmap, chId, guide, opts);
    if (ok) this.touch('epgmap', true);
    return ok;
  };
  Library.prototype.epgMapReset = function () {
    var n = EM.reset(this.data.epgmap);
    if (n) this.touch('epgmap', true);
    return n;
  };
  // Private session: kept in memory only, so it ends when turned off or when the app restarts.
  Library.prototype.setPrivate = function (on) { this.privateSession = !!on; this.privLive = null; this.rev++; };
  // Signals the recommender reads are those after this time (history, watched, favorites, list).
  Library.prototype.recsResetAt = function () { return +this.data.recs.resetAt || 0; };
  // Clears what the recommendations learn from. Favorites, My List, progress and history stay unless
  // alsoHistory (then history and Continue Watching are cleared too, as Settings > Clear history does).
  Library.prototype.resetRecommendations = function (alsoHistory) {
    this.data.recs = { resetAt: stamp() };
    this.data.chstats = CS.empty();
    this.touch('recs', true); this.touch('chstats', true);
    if (alsoHistory) { this.clearHistory(); this.data.progress = {}; this.touch('progress', true); }
  };

  // The channel watched before the current one (recentLive[0] is the current or last one).
  Library.prototype.previousLiveId = function (currentId) {
    var r = this.privateSession && this.privLive ? this.privLive.concat(this.data.recentLive) : this.data.recentLive;
    for (var i = 0; i < r.length; i++) if (r[i] !== currentId) return r[i];
    return null;
  };

  /* ---------- programme reminders ---------- */
  // Keyed by channel id and start time; one entry per programme, at most REMINDERS_MAX.
  function remKey(chId, start) { return chId + '|' + start; }
  Library.prototype.hasReminder = function (chId, start) { return !!this.data.reminders[remKey(chId, start)]; };
  // toggleReminder(channel, programme) -> true when a reminder is now set.
  Library.prototype.toggleReminder = function (ch, prog) {
    var k = remKey(ch.id, prog.start), r = this.data.reminders;
    if (r[k]) { delete r[k]; this.touch('reminders', true); return false; }
    var keys = [];
    for (var x in r) if (r.hasOwnProperty(x)) keys.push(x);
    if (keys.length >= REMINDERS_MAX) {
      keys.sort(function (a, b) { return r[a].start - r[b].start; });
      delete r[keys[keys.length - 1]]; // drop the furthest one
    }
    r[k] = { chId: ch.id, start: prog.start, stop: prog.stop, title: String(prog.title || ''), chTitle: String(ch.title || '') };
    this.touch('reminders', true);
    return true;
  };
  // Reminders whose programme starts within a minute (and has not ended), soonest first.
  Library.prototype.dueReminders = function (now) {
    var r = this.data.reminders, out = [];
    for (var k in r) if (r.hasOwnProperty(k) && r[k].start - REMIND_AHEAD <= now && r[k].stop > now) out.push(r[k]);
    out.sort(function (a, b) { return a.start - b.start; });
    return out;
  };
  Library.prototype.removeReminder = function (chId, start) {
    if (!this.hasReminder(chId, start)) return;
    delete this.data.reminders[remKey(chId, start)]; this.touch('reminders', true);
  };
  // Drop reminders for programmes that already ended (missed while the TV was off).
  Library.prototype.pruneReminders = function (now) {
    var r = this.data.reminders, changed = false;
    for (var k in r) if (r.hasOwnProperty(k) && r[k].stop <= now) { delete r[k]; changed = true; }
    if (changed) this.touch('reminders', true);
  };
  /* ---------- parental PIN ---------- */
  // One PIN for the whole TV (every profile), kept outside the profile's own data. A PIN saved by
  // an earlier version in the profile's preferences moves there on first use.
  function pinHashOf(pin) { return U.hash('itv-pin|' + pin); }
  Library.prototype.pinHash = function () {
    var g = this.store.get('pinHash', null); // '' = removed on purpose; null = never set on this TV
    if (g === null && this.data.prefs.pinHash) {
      g = this.data.prefs.pinHash; this.store.set('pinHash', g);
      delete this.data.prefs.pinHash; this.touch('prefs', true); // moved: removing the PIN later must not bring it back
    }
    return g || '';
  };
  Library.prototype.hasPin = function () { return !!this.pinHash(); };
  Library.prototype.checkPin = function (pin) { return !this.hasPin() || pinHashOf(String(pin)) === this.pinHash(); };
  Library.prototype.setPin = function (pin) {
    this.store.set('pinHash', pin ? pinHashOf(String(pin)) : '');
    if (this.data.prefs.pinHash) this.setPref('pinHash', '');
  };

  /* ---------- profiles ---------- */
  // [{id, name, kids}] for the whole TV; each profile keeps its own library under 'p.<id>.'.
  var PROFILES_MAX = 6, PROFILE_KEYS = ['favorites', 'watchlist', 'progress', 'watched', 'history', 'recentLive', 'hidden', 'reminders', 'prefs', 'chnum',
    'collections', 'versions', 'chstats', 'sstats', 'epgmap', 'recs', 'chgroups', 'ident', 'tprefs', 'insights', 'sgteams'];
  var profiles = {
    MAX: PROFILES_MAX,
    list: function (store) {
      var list = store.get('profiles', null);
      return list && list.length ? list : [{ id: 'default', name: '', kids: false }];
    },
    save: function (store, list) { store.set('profiles', list); },
    get: function (store, id) {
      var list = profiles.list(store);
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return null;
    },
    // Adds or updates one profile; returns it (null when the list is full).
    put: function (store, p) {
      var list = profiles.list(store), name = String(p.name || '').slice(0, 20);
      for (var i = 0; i < list.length; i++) if (list[i].id === p.id) { list[i].name = name; list[i].kids = !!p.kids; profiles.save(store, list); return list[i]; }
      if (list.length >= PROFILES_MAX) return null;
      var np = { id: p.id || ('u' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36)), name: name, kids: !!p.kids };
      list.push(np); profiles.save(store, list);
      return np;
    },
    // The first profile stays: there is always one to fall back to.
    remove: function (store, id) {
      var list = profiles.list(store);
      if (!list.length || list[0].id === id) return false;
      var out = list.filter(function (p) { return p.id !== id; });
      if (out.length === list.length) return false;
      profiles.save(store, out);
      PROFILE_KEYS.forEach(function (k) { store.remove('p.' + id + '.' + k); });
      return true;
    }
  };

  /* ---------- Home rows ---------- */
  Library.prototype.isHomeRowHidden = function (id) { return (',' + this.data.prefs.homeHidden + ',').indexOf(',' + id + ',') >= 0; };
  Library.prototype.toggleHomeRow = function (id) {
    var list = String(this.data.prefs.homeHidden || '').split(',').filter(Boolean), i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1); else list.push(id);
    this.setPref('homeHidden', list.join(','));
    return i < 0; // true when now hidden
  };

  /* ---------- own channel numbers ---------- */
  // A number that is back to the provider's own needs no entry in the map.
  function pruneNumbers(map, live) {
    for (var i = 0; i < live.length; i++) {
      var c = live[i];
      if (map.hasOwnProperty(c.id) && map[c.id] === (c._num0 === undefined ? c.num : c._num0)) delete map[c.id];
    }
  }
  // Giving channel `ch` number n swaps numbers with the channel(s) that had n (live = the current list;
  // providers often number two channels the same).
  Library.prototype.setChannelNumber = function (ch, n, live) {
    var map = this.data.chnum, old = ch.num;
    for (var i = 0; i < live.length; i++) if (live[i] !== ch && live[i].num === n) map[live[i].id] = old;
    map[ch.id] = n;
    pruneNumbers(map, live);
    this.touch('chnum', true);
    return map;
  };
  // Giving a list of channels consecutive numbers from `start`, in the order given (the favorites, in
  // the order shown, become 1, 2, 3…): channels outside the list that held those numbers take the
  // numbers the list gave up, both sides keeping their relative order, so no number ends up shown
  // twice beyond duplicates the provider itself sent. A listed channel with no number of its own
  // gives nothing back, so a displaced channel then takes the first number nobody shows.
  Library.prototype.setChannelNumbers = function (channels, live, start) {
    var map = this.data.chnum, i, c;
    start = Math.max(1, Math.floor(start) || 1);
    var list = [], inList = {};
    for (i = 0; i < channels.length; i++) if (!inList[channels[i].id]) { inList[channels[i].id] = 1; list.push(channels[i]); }
    if (!list.length) return map;
    var end = start + list.length, vacated = [], displaced = [], shown = {};
    for (i = 0; i < list.length; i++) if (list[i].num && (list[i].num < start || list[i].num >= end)) vacated.push(list[i].num);
    for (i = 0; i < live.length; i++) {
      c = live[i];
      if (c.num) shown[c.num] = 1;
      if (!inList[c.id] && c.num >= start && c.num < end) displaced.push(c);
    }
    vacated.sort(function (a, b) { return a - b; });
    displaced.sort(function (a, b) { return a.num - b.num || (a._ord || 0) - (b._ord || 0); });
    for (i = 0; i < list.length; i++) map[list[i].id] = start + i;
    var free = end;
    for (i = 0; i < displaced.length; i++) {
      var n = vacated[i];
      if (!n) { while (shown[free] || (free >= start && free < end)) free++; n = free; }
      shown[n] = 1;
      map[displaced[i].id] = n;
    }
    pruneNumbers(map, live);
    this.touch('chnum', true);
    return map;
  };
  Library.prototype.resetChannelNumbers = function () { this.data.chnum = {}; this.touch('chnum', true); };
  Library.prototype.channelNumberCount = function () { var n = 0; for (var k in this.data.chnum) if (this.data.chnum.hasOwnProperty(k)) n++; return n; };

  Library.prototype.reminderCount = function () { var n = 0; for (var k in this.data.reminders) if (this.data.reminders.hasOwnProperty(k)) n++; return n; };

  /* ---------- custom collections (per profile) ---------- */
  // [{id, name, ids: [content ids, newest first], ts}]. Provider categories are never touched.
  // Round 7: the viewer's channel groups (key 'chgroups') use the same functions and limits.
  function collName(name) { return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, COLLECTION_NAME_MAX); }
  function findColl(self, key, id) {
    var l = self.data[key];
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }
  function createColl(self, key, name, prefix) {
    name = collName(name);
    if (!name || self.data[key].length >= COLLECTIONS_MAX) return null;
    var c = { id: prefix + U.hash(name + '|' + stamp()).slice(0, 7), name: name, ids: [], ts: stamp() };
    while (findColl(self, key, c.id)) c.id += 'x';
    self.data[key].push(c);
    self.touch(key, true);
    return c;
  }
  function renameColl(self, key, id, name) {
    var c = findColl(self, key, id); name = collName(name);
    if (!c || !name) return false;
    c.name = name; self.touch(key, true);
    return true;
  }
  function deleteColl(self, key, id) {
    var n = self.data[key].length;
    self.data[key] = self.data[key].filter(function (c) { return c.id !== id; });
    if (self.data[key].length === n) return false;
    self.touch(key, true);
    return true;
  }
  function toggleInColl(self, key, id, itemId) {
    var c = findColl(self, key, id);
    if (!c || !itemId) return false;
    var i = c.ids.indexOf(itemId);
    if (i >= 0) { c.ids.splice(i, 1); self.touch(key, true); return false; }
    if (c.ids.length >= COLLECTION_ITEMS_MAX) return false;
    c.ids.unshift(String(itemId)); c.ts = stamp();
    self.touch(key, true);
    return true;
  }
  Library.prototype.collections = function () { return this.data.collections.slice(); };
  Library.prototype.collection = function (id) { return findColl(this, 'collections', id); };
  // Returns the new collection, or null (empty name, or the limit is reached).
  Library.prototype.createCollection = function (name) { return createColl(this, 'collections', name, 'c'); };
  Library.prototype.renameCollection = function (id, name) { return renameColl(this, 'collections', id, name); };
  Library.prototype.deleteCollection = function (id) { return deleteColl(this, 'collections', id); };
  Library.prototype.inCollection = function (id, itemId) { var c = this.collection(id); return !!c && c.ids.indexOf(itemId) >= 0; };
  // Adds or removes; returns true when the title is now in the collection (false when full).
  Library.prototype.toggleInCollection = function (id, itemId) { return toggleInColl(this, 'collections', id, itemId); };
  Library.prototype.collectionsOf = function (itemId) { return this.data.collections.filter(function (c) { return c.ids.indexOf(itemId) >= 0; }); };

  /* ---------- own channel groups (round 7, per profile) ---------- */
  // Channel order inside a group: newest added first. Ids are channel ids, so numbers, favorites and
  // history keep working; a channel that leaves the playlist simply stops showing.
  Library.prototype.chGroups = function () { return this.data.chgroups.slice(); };
  Library.prototype.chGroup = function (id) { return findColl(this, 'chgroups', id); };
  Library.prototype.createChGroup = function (name) { return createColl(this, 'chgroups', name, 'g'); };
  Library.prototype.renameChGroup = function (id, name) { return renameColl(this, 'chgroups', id, name); };
  Library.prototype.deleteChGroup = function (id) { return deleteColl(this, 'chgroups', id); };
  Library.prototype.inChGroup = function (id, chId) { var c = this.chGroup(id); return !!c && c.ids.indexOf(chId) >= 0; };
  Library.prototype.toggleInChGroup = function (id, chId) { return toggleInColl(this, 'chgroups', id, chId); };
  Library.prototype.chGroupsOf = function (chId) { return this.data.chgroups.filter(function (c) { return c.ids.indexOf(chId) >= 0; }); };
  // Live TV view settings, restricted to the offered values (old or hand-edited data means the default).
  Library.prototype.liveView = function () {
    var p = this.data.prefs;
    return {
      sort: LIVE_SORTS.indexOf(p.liveSort) >= 0 ? p.liveSort : 'number',
      country: typeof p.liveCountry === 'string' && /^[A-Z]{2,5}$/.test(p.liveCountry) ? p.liveCountry : '',
      quality: [1, 2, 3, 4].indexOf(p.liveQuality) >= 0 ? p.liveQuality : 0,
      merge: LIVE_MERGES.indexOf(p.liveMerge) >= 0 ? p.liveMerge : 'strict',
      altQuality: [0, 1, 2, 3, 4].indexOf(p.altQuality) >= 0 ? p.altQuality : 0
    };
  };

  // Colour theme, restricted to the offered themes (old data has none: the default).
  Library.prototype.theme = function () { var v = this.data.prefs.theme; return THEMES.indexOf(v) >= 0 ? v : 'oled'; };

  /* ---------- chosen version per title group ---------- */
  Library.prototype.versionFor = function (groupId) { return Object.prototype.hasOwnProperty.call(this.data.versions, groupId) ? this.data.versions[groupId] : ''; };
  Library.prototype.setVersion = function (groupId, itemId, lazy) {
    var v = this.data.versions;
    delete v[groupId];
    v[groupId] = String(itemId);
    var keys = Object.keys(v); // insertion order: the oldest choices go first
    for (var i = 0; i < keys.length - VERSIONS_MAX; i++) delete v[keys[i]];
    this.touch('versions', !lazy);
  };
  // Final review (F1): the version the viewer plays becomes the group's version, so the group card and its
  // detail page show that copy's resume point, progress and watched mark. Not in a private session (it
  // records nothing), and no write when it is already the chosen one.
  Library.prototype.playedVersion = function (groupId, itemId) {
    if (this.privateSession || !groupId || !itemId || this.versionFor(groupId) === String(itemId)) return false;
    this.setVersion(groupId, itemId, true);
    return true;
  };

  /* ---------- prefs ---------- */
  Library.prototype.pref = function (k) { return this.data.prefs[k]; };
  Library.prototype.setPref = function (k, v) { this.data.prefs[k] = v; this.touch('prefs', true); };
  // Engine options from prefs, restricted to the offered choices. The attempts choice is
  // the viewer's, per source; the engine's total-per-play cap still governs across sources.
  Library.prototype.engineOptions = function () {
    var p = this.data.prefs;
    var r = RETRY_CHOICES.indexOf(p.liveRetries) >= 0 ? p.liveRetries : DEFAULT_PREFS.liveRetries;
    var s = START_TIMEOUT_CHOICES.indexOf(p.startTimeoutSec) >= 0 ? p.startTimeoutSec : DEFAULT_PREFS.startTimeoutSec;
    return { liveAttempts: r, startTimeoutMs: s * 1000 };
  };
  Library.prototype.exportPrefs = function () {
    // Non-sensitive only: preferences and hidden categories. No sources, no credentials.
    // The parental PIN never leaves the TV: a backup must not carry or overwrite it.
    var prefs = U.extend({}, this.data.prefs); delete prefs.pinHash;
    return JSON.stringify({ v: 1, prefs: prefs, hidden: this.data.hidden });
  };
  Library.prototype.importPrefs = function (text) {
    var o = JSON.parse(text);
    if (!o || o.v !== 1) throw new Error('bad_format');
    var p = o.prefs || {};
    for (var k in DEFAULT_PREFS) if (DEFAULT_PREFS.hasOwnProperty(k) && k !== 'pinHash' && p.hasOwnProperty(k) && prefOk(k, p[k])) this.data.prefs[k] = p[k];
    if (o.hidden && typeof o.hidden === 'object') { this.data.hidden = {}; for (var h in o.hidden) if (o.hidden.hasOwnProperty(h)) this.data.hidden[String(h)] = 1; }
    this.touch('prefs', true); this.touch('hidden', true);
  };

  /* ---------- series progression ---------- */

  // Next episode after `ep` in a flat ordered list, or null.
  function nextEpisode(episodes, epId) {
    for (var i = 0; i < episodes.length - 1; i++) if (episodes[i].id === epId) return episodes[i + 1];
    return null;
  }

  // Which episode "Play/Resume" should open: in-progress one, else the one after the last watched, else the first.
  Library.prototype.seriesTarget = function (episodes) {
    if (!episodes.length) return null;
    var best = null, bestTs = 0, lastWatchedIdx = -1, lastWatchedTs = 0;
    for (var i = 0; i < episodes.length; i++) {
      var id = episodes[i].id, p = this.data.progress[id], w = this.data.watched[id];
      if (p && p.ts > bestTs) { best = episodes[i]; bestTs = p.ts; }
      if (w && w >= lastWatchedTs) { lastWatchedIdx = i; lastWatchedTs = w; }
    }
    if (best && bestTs >= lastWatchedTs) return { episode: best, resume: true };
    if (lastWatchedIdx >= 0 && lastWatchedIdx < episodes.length - 1) return { episode: episodes[lastWatchedIdx + 1], resume: false };
    if (best) return { episode: best, resume: true };
    return { episode: episodes[0], resume: false, restart: lastWatchedIdx === episodes.length - 1 };
  };

  // Rewrite ids from an old scheme (e.g. favorites saved as URLs by v1.0). mapFn(oldKey) -> newId|null.
  Library.prototype.migrate = function (mapFn) {
    var self = this, changed = false;
    ['favorites', 'watchlist', 'watched'].forEach(function (key) {
      var set = self.data[key], out = {};
      for (var k in set) if (set.hasOwnProperty(k)) { var n = mapFn(k) || k; if (n !== k) changed = true; out[n] = set[k]; }
      self.data[key] = out; self.touch(key);
    });
    this.data.recentLive = this.data.recentLive.map(function (k) { var n = mapFn(k) || k; if (n !== k) changed = true; return n; });
    this.touch('recentLive');
    this.flush();
    return changed;
  };

  var api = { Library: Library, nextEpisode: nextEpisode, isDone: isDone, DEFAULT_PREFS: DEFAULT_PREFS, profiles: profiles, RETRY_CHOICES: RETRY_CHOICES, START_TIMEOUT_CHOICES: START_TIMEOUT_CHOICES,
    REMINDERS_MAX: REMINDERS_MAX, COLLECTIONS_MAX: COLLECTIONS_MAX, COLLECTION_ITEMS_MAX: COLLECTION_ITEMS_MAX, COLLECTION_NAME_MAX: COLLECTION_NAME_MAX, PROFILE_KEYS: PROFILE_KEYS, LIVE_SORTS: LIVE_SORTS, LIVE_MERGES: LIVE_MERGES, THEMES: THEMES,
    AUDIO_LANGS: AUDIO_LANGS, SUB_LANGS: SUB_LANGS, REFRESH_CHOICES: REFRESH_CHOICES, SAVER_CHOICES: SAVER_CHOICES, STILL_CHOICES: STILL_CHOICES, PREF_CHOICES: PREF_CHOICES, prefOk: prefOk };
  if (isNode) module.exports = api;
  else { root.ITV = root.ITV || {}; root.ITV.library = api; }
})(this);
