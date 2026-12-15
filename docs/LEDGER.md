# I.tv execution ledger

One page for whoever continues this work (a person or an agent). Update it with every batch.

_Last updated: 2026-12-15, branch `claude/project-thread-fcume5` (final whole-branch review fixes; round 11: experiments feasibility and accessibility; round 10: transfer codes and companion feasibility; round 6: premium visual system; round 9: personalization; round 5: smart library; round 8: performance and Health Center; round 4: playback reliability)._

## Objective

Turn I.tv from a one-screen webOS channel list into a reliable, remote-first personal entertainment
app for LG webOS and Samsung Tizen: live TV with a guide, movies, series, Continue Watching, English
and Arabic, from user-provided M3U / Xtream / XMLTV sources. Lean: ES5, no build step, no
dependencies, no backend.

## Architecture (as built)

```
index.html ─ scripts in order: core → player → platform → ui → app
js/core/      util · xtream (API client + normalizers) · xmltv (parser + Guide) · catalog (items, ids,
              topics, search) · chanstats (channel time by time of day) · library (progress, favorites,
              watchlist, history, prefs) · recommend (local, explainable) ·
              sources (validation, loading, cache fallback, EPG) · transfer (round 10: transfer codes)
js/m3u.js     M3U parser (also detects HLS manifests)
js/storage.js Store (localStorage JSON) + Cache (IndexedDB, memory fallback)
js/player/    engine (state machine, retries, stale-callback guard, suspend/restore) +
              html5 adapter (webOS/browser) + avplay adapter (Tizen)
js/platform.js keys per platform, Tizen key registration, exit, lifecycle, adapter choice
js/ui/        i18n (en/ar) · dom · components (Rows, Grid, VList, Buttons, Keyboard, menu) · screens
js/app.js     shell: navigation stack, nav rail, key dispatch, data loading, playback glue
```

Decisions:
- **Stable ids** never contain URLs or credentials: Xtream `source:kind:streamId`; M3U
  `source:kind:hash(tvg-id + normalized name [+ group])`. Sources get a random id at creation.
- **One player instance** for preview and full screen (no second provider connection).
- **Windowed rendering** everywhere (rows, grids, lists): DOM stays ~560 nodes at 50k items.
- **Writes batched**: progress persists every 15 s of playback (engine) and at most every 10 s (store),
  plus on pause, stop, exit and app suspension.
- Series in M3U are grouped only from explicit `SxxEyy` titles; nothing is invented.
- Topical sections (Sports, Kids, News, Music, Docs) come from provider category names via a bounded
  EN/AR keyword list; the original categories stay intact.

## Status words

Every status in these docs is one of seven: **IMPLEMENTED AND VERIFIED** (always with where: unit, Node, desktop
Chromium; never a TV unless a TV is named), **IMPLEMENTED** (built, not verified beyond code review),
**PARTIALLY IMPLEMENTED**, **EXPERIMENTAL** (shipped off by default behind a setting), **DEFERRED**,
**NOT SUPPORTED** (the platform does not allow it) and **BLOCKED**. **DEVICE VALIDATION REQUIRED** is added to
anything no TV has confirmed. Words such as FIXED, CHECKED, CHANGED or MEASURED are not statuses (final review DOC-2).

## Capability status

| Capability | Status | Evidence |
| --- | --- | --- |
| M3U / M3U8 parsing, malformed entries, HLS-manifest detection | IMPLEMENTED AND VERIFIED | test/m3u*.test.js |
| Xtream auth, live/VOD/series catalogs, series info, short EPG, partial providers | IMPLEMENTED AND VERIFIED (synthetic responses) | test/xtream.test.js; no real provider tested |
| XMLTV guide: parse, time zones, now/next, name fallback, window filter | IMPLEMENTED AND VERIFIED | test/xmltv.test.js |
| Multiple sources, isolation, cache fallback, diagnostics | IMPLEMENTED AND VERIFIED | test/sources.test.js |
| Stable ids, dedup with backup URLs, topics, search (Arabic-aware), sort | IMPLEMENTED AND VERIFIED | test/catalog.test.js |
| Favorites, watchlist, history, hidden categories, prefs export/import | IMPLEMENTED AND VERIFIED | test/library.test.js |
| Hide adult content (category names and the provider's per-title flag) | IMPLEMENTED AND VERIFIED (unit) | test/catalog.test.js |
| Continue Watching, resume, restart persistence, watched status | IMPLEMENTED AND VERIFIED in desktop Chromium | test/library.test.js, test/e2e/playback.js |
| Series progression, next-episode countdown | IMPLEMENTED AND VERIFIED in desktop Chromium | test/e2e/playback.js |
| Playback engine: retries/backoff, alternates, timeouts, stale callbacks, suspend/restore | IMPLEMENTED AND VERIFIED (unit) | test/engine.test.js |
| HTML5 playback on LG webOS (HLS, TS, MP4) | IMPLEMENTED — DEVICE VALIDATION REQUIRED | webOS docs say HLS is native; not run on a TV |
| AVPlay playback on Samsung Tizen | IMPLEMENTED — DEVICE VALIDATION REQUIRED | written to Samsung API docs; never executed |
| Audio / subtitle track selection, preferred languages | IMPLEMENTED — DEVICE VALIDATION REQUIRED | engine unit test; track APIs vary per TV |
| External subtitles | PARTIALLY IMPLEMENTED | HTML5 adapter takes WebVTT and (round 4) SRT URLs, converted to WebVTT; no source supplies subtitle URLs (Xtream `get_vod_info` and M3U attributes as parsed carry none), so there is no UI; Tizen deferred (AVPlay takes local paths only) |
| Playback diagnostics ('diag' events, error classes, format guess, source n of m) | IMPLEMENTED AND VERIFIED (unit, desktop Chromium) | test/engine-r4.test.js, test/e2e/r4.js; AVPlay error names DEVICE VALIDATION REQUIRED |
| Offline wait and recovery (no retries spent, 2 min cap) | IMPLEMENTED AND VERIFIED in desktop Chromium (emulated offline) | test/e2e/r4.js; TV online/offline events DEVICE VALIDATION REQUIRED |
| Reconnect attempts / start timeout settings | IMPLEMENTED AND VERIFIED in desktop Chromium | test/library.test.js, test/e2e/r4.js |
| Switch source (item.alts), "Source n of m" | IMPLEMENTED AND VERIFIED in desktop Chromium | test/e2e/r4.js |
| Capability report (ITV.caps) | IMPLEMENTED AND VERIFIED (reports desktop Chromium's answers) | test/caps.test.js; TV answers DEVICE VALIDATION REQUIRED |
| Stream info | IMPLEMENTED AND VERIFIED in desktop Chromium (HTML5) / IMPLEMENTED — DEVICE VALIDATION REQUIRED (AVPlay) | test/avplay.test.js uses the reference's example shape |
| Subtitle look (size, colour, background, position) | IMPLEMENTED AND VERIFIED in desktop Chromium; TV rendering DEVICE VALIDATION REQUIRED | test/subs.test.js, test/e2e/r4.js |
| Subtitle timing | IMPLEMENTED AND VERIFIED in desktop Chromium (HTML5 cues); not offered on Tizen | AVPlay setSubtitlePosition is for external subtitles only |
| Audio sync | NOT SUPPORTED | no platform API (HTMLMediaElement or AVPlay) |
| Aspect ratio (Fit / Zoom / Stretch) | IMPLEMENTED — DEVICE VALIDATION REQUIRED | |
| Live TV: categories, now/next, preview reuse, zapping, number entry | IMPLEMENTED AND VERIFIED in desktop Chromium (WebM) | test/e2e/playback.js |
| TV guide grid | IMPLEMENTED AND VERIFIED in desktop Chromium | screenshots |
| Catch-up / restart programme (Xtream archive) | IMPLEMENTED — DEVICE VALIDATION REQUIRED | URL format community-documented; server time zone via Intl |
| M3U catch-up templates (catchup default/append/shift/flussonic/xc, catchup-source placeholders) | IMPLEMENTED AND VERIFIED (unit, desktop Chromium URL building); provider/TV behaviour DEVICE VALIDATION REQUIRED | Round 7: js/core/catchup.js, test/catchup.test.js, test/e2e/r7.js |
| Programme reminders (while the app runs or is suspended) | IMPLEMENTED AND VERIFIED in desktop Chromium | test/library.test.js, test/e2e/council-r1.js |
| Last channel (Red, Samsung PRE-CH), start on last channel, Live opens on last channel | IMPLEMENTED AND VERIFIED in desktop Chromium | test/e2e/council-r1.js; PRE-CH key DEVICE VALIDATION REQUIRED |
| Programme details card (Info, guide OK) | IMPLEMENTED AND VERIFIED in desktop Chromium | test/e2e/council-r1.js |
| Background catalog refresh and guide reload while the app stays open | IMPLEMENTED — DEVICE VALIDATION REQUIRED (not covered by an automated test) | app.js upkeep (15 min, on resume; skipped during full-screen playback) |
| Timeshift / recording | Live pause/rewind over a provider archive (Xtream since round 3, M3U catch-up since round 7): IMPLEMENTED — DEVICE VALIDATION REQUIRED; local recording DEFERRED (not simulated) | test/e2e/r7.js builds the M3U URL |
| Home, Movies, Series, Search, My List, Settings, Sports/Kids, detail pages | IMPLEMENTED AND VERIFIED in desktop Chromium | test/e2e/walkthrough.js screenshots |
| Remote-only navigation, Back behaviour, exit confirmation | IMPLEMENTED — DEVICE VALIDATION REQUIRED | verified with keyboard keys in Chromium |
| Arabic + RTL | IMPLEMENTED AND VERIFIED in desktop Chromium | test/i18n.test.js, Arabic screenshots |
| Onboarding, source forms, test connection, settings reset | IMPLEMENTED AND VERIFIED in desktop Chromium | |
| Local recommendations (category affinity, explainable) | IMPLEMENTED AND VERIFIED (unit) | "Because you watch …" row; no AI |
| Round 9 personalization (Because you watched, More like this, genres, Up next, channels now, private session) | IMPLEMENTED AND VERIFIED in desktop Chromium + Node | see "Round 9" below; TV speed DEVICE VALIDATION REQUIRED |
| Round 6 visual system (OLED black default, Midnight / High contrast themes, one focus ring, Home spotlight, quality tags, next-episode action, player hints) | IMPLEMENTED AND VERIFIED in desktop Chromium + Node | see "Round 6" below; look on a TV panel DEVICE VALIDATION REQUIRED |
| Local profiles | DEFERRED | library is already namespaced per profile |
| Mobile companion / pairing | NOT SUPPORTED as a direct phone-to-TV link; local bridge DEFERRED (owner decision) | round 10: docs/COMPANION.md (no listening sockets or discovery for web apps) |
| Transfer codes between TVs and profiles (no network) | IMPLEMENTED AND VERIFIED in Node + desktop Chromium; typing on a TV remote DEVICE VALIDATION REQUIRED | round 10: test/transfer.test.js, test/e2e/r10.js [en, ar] |
| webOS package (.ipk) | IMPLEMENTED AND VERIFIED (build) | `npm run package:webos` → 63 KB ipk; install DEVICE VALIDATION REQUIRED |
| Tizen package (.wgt) | BLOCKED | needs Tizen Studio CLI + Samsung certificate with the TV's DUID |
| Health Center (Settings > Health Center): sources, guide, playback, app, report | IMPLEMENTED AND VERIFIED in desktop Chromium | test/health.test.js, test/e2e/r8.js [en, ar]; TV behaviour DEVICE VALIDATION REQUIRED |
| Diagnostics recorder (js/core/health.js), bounded, local only | IMPLEMENTED AND VERIFIED (unit) | test/health.test.js (bounds, malformed data, sanitization) |
| Sanitized diagnostic report (on screen; download in desktop browsers only) | IMPLEMENTED AND VERIFIED | test/health.test.js, test/e2e/r8.js |
| Compressed XMLTV guides (.xml.gz) via DecompressionStream | IMPLEMENTED AND VERIFIED in Node and desktop Chromium; on TVs: only engines with Chromium 80+ (webOS 22+, Tizen 2022+), DEVICE VALIDATION REQUIRED | test/gz.test.js, test/e2e/r8.js; older engines skip and the Health Center says so |
| MultiView / picture-in-picture (two streams) | NOT SUPPORTED on webOS (LG FAQ: one video at a time); DEFERRED on Tizen (AVPlayStore + IN_APP_MULTIVIEW, Tizen 7.0+, second provider connection) | round 11: docs/EXPERIMENTS.md |
| Local recording | NOT SUPPORTED on webOS (no file writes for web apps); DEFERRED on Tizen (filesystem.write privilege, second connection) | round 11: docs/EXPERIMENTS.md; provider archive remains the route |
| Voice search | NOT SUPPORTED in I.tv Search on webOS (system voice fills native text fields only, e.g. the source forms; no app API); Tizen VoiceInteraction DEFERRED (privilege = owner action, 2021+ TVs) | round 11: docs/EXPERIMENTS.md |
| Reduce motion, spoken focus (live region), dialog ARIA roles, focus kept after background updates | IMPLEMENTED AND VERIFIED in Node + desktop Chromium; TV screen-reader reading DEVICE VALIDATION REQUIRED | round 11: test/a11y-r11.test.js, test/e2e/r11.js [en, ar] |
| v1.0 → v2 data migration (favorites/recent by URL, single source) | IMPLEMENTED AND VERIFIED (unit) | app.js migrateV1, sources.migrateLegacy (tested) |

## Validation results (2026-12-14)

- `npm run test:all`: 11 test files pass (parsers, Xtream, guide, catalog, library, sources,
  engine, i18n, ES5 scan), re-run after the review fixes. `npm test` (original) passes.
- Desktop Chromium (Playwright) walkthrough in English and Arabic: no page errors.
- Desktop Chromium playback flows with WebM test media: play, remote seek, progress saved, resume at
  saved position, survives reload, next episode auto-plays, broken stream ends in a clear error after
  bounded retries, live preview goes full screen without reloading and returns to preview.
- After the review fixes: the walkthrough (en, ar), playback flows and `review-fixes.js` all pass
  with no page errors. A stream that cannot be reached now ends in "could not be reached" after the
  bounded retries rather than an immediate "format not supported".

## Independent review loop (2026-12-14)

A separate read-only reviewer audited `origin/main...HEAD` for security, correctness, ES5 and
performance. It reported 17 verified findings (3 high, 7 medium, 7 low) and found no XSS sinks, no
credential leaks in ids, logs, errors or exports, and clean packaging. All 17 are fixed:

| # | Finding | Fix |
| --- | --- | --- |
| H1 | Xtream series episodes vanish from Continue Watching and auto-next after a refresh or restart | Loaded episode lists carry over on refresh; a missing episode whose series is listed opens the series page, loads it and starts the episode |
| H2 | An IndexedDB quota abort never called back, leaving "Loading…" forever | Callbacks fire once on complete, error or abort; open falls back to memory after 5 s |
| H3 | Back on Home alternated between rail and content and never offered exit | Back from the rail on Home asks to exit; on other root screens it goes Home |
| M4 | Player → Guide → Back showed a stopped player; Guide → OK stacked a second player | Returning restarts the channel; going to a screen already in the stack returns to it |
| M5 | A paused movie restarted on its own after a buffering event | Buffering while paused is ignored; Play resumes a held player |
| M6 | Refused connections (HTML5 error 4) were final "unsupported" errors | Error 4 before any metadata retries as a network error |
| M7 | A second series page could show the previous series' episodes; a cancelled load never resumed | Season state resets on enter; returning reloads unfinished details |
| M8 | "Hide adult" ignored the provider's per-title adult flag | Flagged titles are hidden everywhere (browse, live, search, home); fully adult categories are hidden |
| M9 | M3U titles with commas were truncated | Title starts after the first comma outside quoted attributes |
| M10 | Every category move rescanned the catalog and wrote localStorage | Per-group index, 150 ms settle before filling, cached sorted "All", category saved on leave |
| L11 | Catch-up older than 6 h had no guide entries | Guide keeps past programmes back to the longest catch-up archive (max 7 days) |
| L12 | Refresh requests during a load were dropped | The latest request runs right after the current load |
| L13 | Seek marker mirrored in Arabic | Anchored on the right in RTL |
| L14 | STOP did nothing in the player | STOP leaves the player |
| L15 | Cursor keys could not move inside text fields | Unhandled LEFT/RIGHT reach the focused input |
| L16 | Dev test server allowed `../` and listened on all interfaces (not shipped) | Paths confined to the served folders; binds 127.0.0.1 |
| L17 | Emoji entities in guide text decoded wrongly | Astral code points become surrogate pairs |

Evidence: regression tests added to `test/engine.test.js` (M5), `test/catalog.test.js` (M8, M10
index), `test/m3u-extended.test.js` (M9) and `test/xmltv.test.js` (L17); `test/e2e/review-fixes.js`
checks H1 routing, H3, M4 and L13 in desktop Chromium (all pass, no page errors). H2, M6 and L15
depend on TV engine behaviour and are DEVICE VALIDATION REQUIRED.

### Second review pass

The same reviewer re-checked commit fa749f4. It confirmed 16 of the 17 findings as fixed and #8 as partly fixed. It also found 4 new issues caused by the fixes. All of them are now fixed:

| # | Finding | Fix |
| --- | --- | --- |
| 8 (rest) | Zapping and number entry still reached hidden or adult channels | Both use `app.visibleLive()` |
| A | Episodes carried over after a refresh kept old login URLs and were never refetched | Carried over only while the source's server and login are unchanged. Opening a series always refetches. Reloaded episodes update the existing objects in place |
| B | A database that opened after 5 s disabled the cache for the whole session | The limit is now 10 s, and a late open is still used afterwards |
| C | Formats the TV can't play went through the full network retry cycle | Error 4 before any metadata counts as a network error at most twice per URL, then as unsupported |
| D | Category counts included hidden adult titles | Counts leave them out, and categories with nothing left to show are dropped |

### SonarCloud quality gate (PR #2)

The first analysis failed the gate on Security E and Reliability C. Every flagged issue was in test tooling, none in the shipped app:

- **Path traversal in `test/e2e/serve.js` and `test/fixtures/generate.js`.** The server now serves only an allowlist of files it builds at startup, binds to 127.0.0.1, and sends no CORS header. The fixtures folder it serves must be under the temp dir or the repo, and the fixture generator always writes to `<temp dir>/fx` (its only argument is a count).
- **"Add some tests to this file".** The test files now use Node's built-in `node:test`, which needs Node 18 or later and adds no dependency. `test/run.js` runs each file in its own process.
- **Unhandled promises in the e2e scripts.** These now end with `.catch`.

## Council round 1 (2026-12-14)

Four read-only reviewers (visual design, TV remote UX, TV performance, product features) produced ranked
findings; the plan is in the project files (`itv/council-round-1.md`). Shipped:

- Remote: CH+ now goes to the next higher number; number + OK commits at once (no second connection);
  Back after zapping returns Live TV to the playing channel; Back on Welcome reaches exit; exit, reset
  and remove dialogs preselect Cancel; the error box no longer blocks zapping; Green opens Search as an
  overlay that Back closes; seeking keeps physical direction in Arabic; hints follow the focused area.
- Features: last channel, programme details card, reminders, background refresh, guide jump-to-now and
  2-hour FF/RW, startup "Play last channel".
- Polish: solid hint bar (no overlap), LRE/PDF-wrapped time ranges for Arabic, numbered placeholder
  initials and channel-name tiles, bottom-anchored hero with a channel logo panel, SVG rail icons and a
  scrim behind the open rail, sticky season pill, brand primary button, 24 px text floor, LIVE pill.
- Performance: 2D transforms for strips and tracks (Home ~31 → ~2 composited layers in desktop
  Chromium), VList focus moves without rebuilding rows, cached images shown synchronously, downloads of
  scrolled-away art cancelled, hero backdrop loaded after focus settles, ring-only focus shadow, hidden
  browse/search screens skip refresh work, minute-aligned clock.

Independent review (read-only reviewer, two passes): no high findings; 1 medium (hero backdrop could
stay hidden after a quick back-and-forth) and 11 low (guide header overlap, Search overlay dropped from
the Back path, stale hidden screens after a background refresh, banner number substring match, error-box
zap with one channel, series focus reset on any Back, overlapping guide reloads and retry timing,
reminders lost or hidden under the busy overlay, Live rows not refreshed, Search hints) were fixed and
re-verified; `test/e2e/council-r1.js` covers the remote fixes, reminders, hero and Search path.

Deferred to the next round: quick channel list over video, guide as picture-in-picture, M3U catch-up
templates, sleep timer, parental PIN, guide search, Home customization, Magic Remote hover focus, TMDB
artwork size rewriting, on-screen keyboard for settings import (window.prompt on TVs).

## Performance (synthetic data; server CPU, not TV hardware)

Node (`npm run bench`):

| Entries | Parse | → items | Catalog | Search median | Cache size | Cache restore | Heap |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1,000 | 7.8 ms | 6 ms | 4 ms | 0.09 ms | 179 KB | 2.6 ms | 18 MB |
| 10,000 | 40 ms | 21 ms | 23 ms | 0.2 ms | 1.8 MB | 22 ms | 62 MB |
| 50,000 | 135 ms | 104 ms | 109 ms | 0.85 ms | 9.2 MB | 143 ms | 131 MB |

XMLTV: 24,000 programmes (4.4 MB) parse in ~115 ms.

Desktop Chromium, 50,000 entries (35,750 top-level titles after grouping episodes into series):

| CPU | Cold load (network) | Warm start (cache) | Key → frame (median / p95) | DOM nodes | Search |
| --- | --- | --- | --- | --- | --- |
| 1× | 0.68 s | 0.24 s | 33 / 37 ms | 561 | 2.7 ms |
| 6× throttled | 4.2 s | 2.0 s | 33 / 47 ms | 561 | 28 ms |

Key latency is measured to the second animation frame, so 33 ms means the work fits in one frame.
TV CPUs are slower than a throttled desktop; real numbers need DEVICE VALIDATION.

## Security and privacy notes

- Provider metadata is only ever inserted with `textContent`; image URLs pass `safeUrl` (http/https
  or data:image only); CSS `url()` values are sanitized.
- Ids, logs and error messages never contain stream URLs or credentials (`util.redact` for logs);
  settings export excludes sources.
- Credentials are stored unencrypted in localStorage and the catalog cache (IndexedDB) holds
  credential-bearing stream URLs; the UI says so. No platform secure storage is used: neither webOS
  nor Tizen web apps offer one without native services.
- http providers are flagged as unencrypted in the form and in Settings.
- The original `npm run package` script shipped `.git` and tests inside the .ipk; use
  `npm run package:webos`.

## Council round 2 (2026-12-14)

Built from the items round 1 deferred:

- **Channel list over the video:** Left in the live player (Right in Arabic) opens a list of the
  current channels with what's on now, focused on the playing channel; OK switches, Back or the other
  arrow closes it, and it hides after 8 s without a key.
- **Guide keeps playing:** opening the guide from the player keeps the stream in a 384×216 window in
  the top corner (mirrored in Arabic); Back returns to full screen without reconnecting. Leaving the
  guide for any other screen stops the stream.
- **Sleep timer:** a Sleep button in the player controls (30/60/90/120 min). A minute before, a prompt
  offers Keep watching; at the end playback stops and the app closes.
- **Parental PIN:** Settings > Categories. Four digits from the number keys or an on-screen pad (for
  remotes without numbers). Setting a PIN turns Hide adult on; showing adult or hidden categories again,
  adding, editing or removing a source, restoring a settings code and Reset all ask for it. One unlock
  lasts 5 minutes. The PIN is stored as a hash and is never part of the backup code.
- **Search what's on:** Search adds an "On TV" row of guide programmes (now and the next 24 h) whose
  title matches, mapped to visible channels; OK opens the programme card (Watch now, catch-up or
  Remind me).
- **Home rows:** Settings > Home screen shows or hides each Home row.
- **Magic Remote / mouse:** pointing moves focus (rail, cards, lists, buttons, menus) without opening;
  a click opens the focused item. Pointing never scrolls a row or list under a still pointer, so
  focus only follows the pointer along the current row; other rows take a click.
- **Artwork size:** TMDB images are requested at card size (w342 posters, w780 wide, w1280
  backdrops) instead of full originals; sizes are only ever reduced.

Independent review (read-only reviewer): 2 high (titles kept by id on Home and My List, and the "On TV"
search index, could still show and play hidden or adult channels with a PIN set), 4 medium (channel list
left open by a zap landing while it opened, Back from the guide to a stream that failed meanwhile showed
a black screen, pointer focus blanked the first cards of a row, hover rebuilt whole lists on every
mouseover) and 5 low (hover refused in the middle of long lists, sleep warning closing another dialog,
wrong message when every Home row is hidden, no limit on PIN tries, Search not refreshed when the guide
loads). All were fixed: lists kept by id skip hidden titles, `app.play` asks for the PIN for any hidden
title, five wrong PINs lock the pad for a minute, and hover only acts on a real pointer move. A second
pass confirmed every fix and found one more medium (a channel list kept from before a category was
hidden could still zap to it); the live zapping list now always drops hidden channels, and the PIN
lock survives a restart.

`test/e2e/council-r2.js [en|ar]` covers each of these. Not done, and why: M3U catch-up templates need
real provider samples to test against; restoring a settings code still uses the TV's own text prompt,
because typing a long code on an on-screen keyboard is not practical.

## Council round 3 (2026-12-14)

The owner asked for all four directions offered:

- **Profiles and Kids:** a "Who's watching?" picker on start when there is more than one profile (once
  per session) and from the rail. Up to 6 profiles, each with its own favorites, list, progress,
  history, reminders, hidden categories, channel numbers and settings. A Kids profile shows only
  categories marked Kids, implies Hide adult, and needs the PIN to open Settings or to switch away. The
  PIN moved from per-profile settings to the TV (an old PIN is migrated). Saving a Kids profile with no
  PIN offers to set one. Switching reloads the app into the chosen profile.
- **Live TV:** on Xtream channels with catch-up, Pause (button or remote key) pauses live; Play resumes
  from that moment through the provider's timeshift archive, Rewind plays from a minute back, and "Back
  to live" (or CH+/CH−) returns to the live stream. The channel list over the video toggles to
  Favorites only with Yellow; picking a favorite keeps zapping inside favorites. "Channel number" in
  the player controls gives a channel your own number (swapping with the channel that had it); lists,
  zapping and number entry follow it. Settings > Playback resets them.
- **Speed:** the first load opens Home as soon as the Xtream channel list arrives, with a "Movies and
  series are still loading" note, then fetches movies and series one after another. (A parallel
  download was tried and dropped after review: big panels send tens of MB per list, too much to hold
  at once on older TVs, and some panels refuse parallel calls.)
  Home shows outline rows while the saved catalog is read. Not done: per-category lazy loading of very
  large panels (it needs a different catalog model and real panels to measure against).
- **Comfort:** Settings > Display: large text (titles and labels about a quarter bigger), screensaver after
  0/5/10/20/30 idle minutes (a dark screen with a slowly moving clock; the first key only wakes),
  "Still watching?" after 0/2/3/4/6 hours without a key during playback (stops after a minute with no
  answer), and remote tips (4 short pages, shown once per profile, can be shown again). Screens and
  dialogs fade in.

Independent review (read-only reviewer): 1 high (a Kids profile still got "Suggested for You" from
non-kids categories, because suggestions used only the categories the user hid), 4 medium ("Who's
watching?" let anyone pick a grown-up profile with no PIN unless the TV was left in Kids; a paused live
stream that reconnected by itself stayed "paused", so Play jumped into the archive; "Still watching?"
could stop playback while someone was using another dialog, and Back meant Stop; the screensaver covered
the Live TV preview and the guide's corner window) and 7 low (an old per-profile PIN could come back
after removal, a duplicate provider number was left on a number given to another channel, Pause while
still connecting, parallel downloads on big panels, the startup picker skipping "play last channel"
and the due refresh, a removed profile's pending data written back, and resuming a very short pause
on panels whose archive lags). All but the last were fixed: suggestions use every hidden category and
the same filter as the other rows; the startup picker asks for the PIN for a grown-up profile when a
Kids profile and a PIN exist; any reconnect to live clears the pause; a key since the question cancels
the stop and Back keeps watching; any playing stream keeps the saver off; the PIN migrates once and
is cleared from the old place; every channel holding the number moves; Pause waits for playback;
lists download one after another; keeping the profile runs the startup steps; and a removed profile
writes nothing. The archive lag needs a real panel to measure, so a very short pause may still return
to live on some providers.
A second pass confirmed those fixes and found one more high (Back on the startup "Who's watching?"
skipped the new PIN rule and opened the last grown-up profile) and three lows (Back also skipped the
startup steps, an unanswered "Still watching?" left the Live TV preview or the guide's corner window
black but open, and cancelling the PIN after removing the current Kids profile left I.tv in it). Back
on the startup picker now keeps the last profile through the same PIN rule, the preview and corner
window close properly, and removing the current profile switches without asking again.
A third pass confirmed these and found one medium: after startup, the picker opened from the rail kept
the startup rules (Back asked for the PIN). Keeping the profile at startup now clears them.

`test/e2e/council-r3.js [en|ar]` covers each of these; unit tests cover the profile store, PIN
migration, channel renumbering (including duplicates) and the channels-first Xtream load.

## Known limitations

- Desktop browsers cannot play HLS/TS; only WebM/MP4 flows were exercised.
- `.xml.gz` guides are read only where the engine has `DecompressionStream` (Chromium 80+); older TVs
  skip them and the Health Center tells the user to use an uncompressed guide link.
- Very large Xtream panels download full lists (channels first; no per-category paging yet).
- Live pause resumes through the provider's archive; after a very short pause, panels whose archive lags
  behind live may not have that moment yet.
- Arabic shaping and fonts depend on the TV's system fonts.

## Blockers

- **Tizen signing:** Tizen Studio CLI and a Samsung author/distributor certificate tied to the TV's
  DUID (owner action).
- **Device validation:** no LG or Samsung TV is reachable from the build environment.

## Next highest-value tasks

1. Run docs/TEST-MATRIX.md on the owner's TV(s); fix what fails (expect AVPlay and track details).
2. Version bump to 2.0.0: `appinfo.json`, `tizen/config.xml`, `js/app.js` and the `install-tv`
   script's file name together (the script change needs the owner's OK).
3. Xtream per-category lazy loading for very large panels: investigated in round 8, deferred (see there).
4. M3U catch-up templates and live pause on M3U archive channels: built in round 7 (IMPLEMENTED AND VERIFIED in
   unit tests and desktop Chromium); what remains is checking them against real provider archives (TEST-MATRIX
   R7-1, R7-2, DEVICE VALIDATION REQUIRED).

## Round 4: playback reliability and device compatibility (2026-12-15)

- **Diagnostics.** The engine emits `diag` (shape documented at the top of `js/player/engine.js`) on every
  failure: class (network, timeout, unsupported, unavailable, init, offline), the adapter's raw detail
  (HTML5 MediaError code + readyState + networkState; AVPlay error name), a format guess from the URL
  path (`formatOf`, never storing the URL), source n of m, retry number and the action taken. Kept as
  `engine.lastDiag` for the error box and for `js/core/health.js` (next, by another engineer).
  An `unavailable` (AVPlay INVALID_URI) is no longer retried on the same URL.
- **Error box.** Offline says the TV is offline. "Unsupported" names the format only when the platform
  really refused it (HTML5 error 3, error 4 after metadata, AVPlay NOT_SUPPORTED_*); an HTML5 error 4
  before metadata keeps the old "format or expired link" wording. Xtream live adds "try Live format X".
- **Offline.** `platform.onNetwork` feeds `engine.setOnline`. Offline while connecting, retrying or
  buffering (or on any failure while offline) enters state `offline` ("Waiting for the network…") and
  spends no retries; `online` restarts at once (the retry counter is not reset, so flapping stays
  bounded); the total wait per play is capped at 2 min, then error class `offline`.
- **Settings > Playback:** Reconnect attempts 3 / 5 / 8 (default 5, as before) and Wait for picture
  10 / 20 / 30 / 45 s (default 20, as before). Engine options are validated and clamped
  (`ITV.player.validate`); prefs outside the offered choices fall back to the defaults.
- **Backup streams.** Player shows "Source 2 of 3" and a Switch source control only when the item has
  alternates; switching stops the current connection before loading the next.
- **`ITV.caps.probe()`** (`js/player/caps.js`): canPlayType answers as reported for HLS (both MIME
  types), MP4/H.264, HEVC, VP9, AV1, AC-3, E-AC-3, MPEG-TS, WebM, MKV; audioTracks/textTracks APIs,
  MSE, AVPlay presence, platform and engine. Shown in Settings > About.
- **Stream info** (player control): resolution, codec, bitrate (AVPlay only), format, source n of m,
  live/VOD, buffering count; only fields with values.
- **Subtitles:** look settings (size, colour, background, position) via `::cue` + `cue.line` on HTML5
  and classes on the app-drawn AVPlay line (the `subtitle` event was already rendered); defaults keep
  the old look exactly (no `::cue` rules injected). Subtitle timing ±0.5 s on HTML5 tracks whose cues
  are reachable; not on Tizen (documented API is for external subtitles only). SRT → WebVTT
  (`ITV.subs.srtToVtt`, pure, tested on malformed input) in the HTML5 external-subtitle path.
- **Cleanup fixes:** `stop()` drops a pending suspension (a stopped player no longer comes back on the
  next foreground); `play()` drops an old suspension; `suspend()` leaves a failed or finished stream
  alone (no restart behind the error box or the next-episode prompt); `restore()` checks the title
  still exists (app passes a check; else the player closes); the HTML5 adapter aborts a pending SRT
  download and revokes its blob URL on stop; the player clears its subtitle timer on every start;
  the controls row slides so the focused control stays on screen (it overflowed on live channels).
- Tests: `test/engine-r4.test.js`, `test/subs.test.js`, `test/caps.test.js`, `test/avplay.test.js`,
  a prefs case in `test/library.test.js`; `test/e2e/r4.js [en|ar]`.

## Round 8: performance and the I.tv Health Center (2026-12-15)

- **Recorder** (`js/core/health.js`, Node-testable): per source last attempt / last success, titles per
  kind, last error code; guide load time, programmes, guide channels, match ratio (channels with an
  epg id that found data), compressed guides read / skipped; playback failures by class, reconnects,
  source switches, network waits, buffering pauses, start latency (median of the last 20), unsupported
  failures per Xtream source and container; startup timings (last 5 each); storage; daily counters (7
  days); last 50 events. One key `itv.health`, size-bounded (~16 KB worst case, tested), writes batched
  (5 s) and flushed on suspend/unload. Counts only: no titles, ids that embed URLs, names or logins.
  Malformed stored data is rebuilt from defaults. Every public method is guarded; `app.hz()` wraps every
  call from app.js, so diagnostics never throw into the app.
- **Health Center** (Settings > Health Center, the last section, so existing section positions are
  unchanged; own screen `health`): Sources, TV guide, Playback, App, Report; Refresh now and Clear
  diagnostics (confirm, Cancel first). Problems carry one action: login refused → OK opens the source
  form (PIN rules apply); source failing / offline copy → refresh; guide missing or older than 24 h →
  Refresh guide; `.gz` guide on an old engine → "use an uncompressed guide link"; ≥3 unsupported
  failures on an Xtream source's current live format → suggests the other format and opens the form;
  low guide match, many connection failures, offline drops, slow starts, storage above 90 %.
  Section badges count error/warn problems. App: version, platform + engine, player, formats (ITV.caps),
  player APIs, gzip support, timings, storage (navigator.storage.estimate where present, else an
  approximation from localStorage bytes and a sampled catalog/guide size, marked as estimates).
- **Report**: `health.report()` builds the JSON from enumerated fields only (source n / type / status /
  error code, no names, hosts, logins, URLs or titles); every string (keys too) goes through
  `sanitize()` (U.redact, then URLs, IPs, host names, localhost, e-mail-like text and Xtream paths
  replaced). Shown on screen in a scrollable panel (Down from the last row; Up/Down scroll); desktop
  browsers also get a Download row. "Include viewing counts" (off by default, not stored) adds play
  counts per kind only.
- **Compressed guides**: `sources.gzipSupport()` checks DecompressionStream, Response, ReadableStream
  pipeThrough, TextDecoder, Uint8Array/ArrayBuffer and that 'gzip' is accepted; `.gz` URLs are then
  fetched as arraybuffer and decompressed in a stream capped at 80 MB of text (bytes without the gzip
  magic number, i.e. already decoded via Content-Encoding, are used as is). Otherwise they are skipped
  (not downloaded) and counted. `loadEpg`'s callback gained a 4th argument `info` (no URLs).
- **Instrumentation in app.js**: source attempts/results on network refreshes, cacheRestore /
  networkLoad / catalogBuild / guideLoad / scripts / bootToHome / bootToContent timings, guide stats on
  load (~2 ms for 30k channels in Node; 25 ms on the first call, which builds the name index the guide
  needs anyway), engine `diag` and `state` events. Titles-per-kind counting runs only when the Health
  Center opens.

### Performance (Node 22, server CPU; medians of 5 runs of `npm run bench`, before → after)

| Entries | M3U → items | Catalog build | Cold restore (fresh process) | Search Latin / Arabic median | Typing, per letter |
| --- | --- | --- | --- | --- | --- |
| 10,000 | 20.5 → 13.5 ms | 21.8 → 17.1 ms | 35.2 → 24.4 ms | 0.2 / 0.2 → 0.28 / 0.28 ms | 0.19 → 0.21 ms |
| 50,000 | 98 → 61.5 ms | 110 → 71.5 ms | 145 → 110 ms | 1.9 / 0.91 → 1.27 / 0.9 ms | 0.33 → 0.25 ms |
| 100,000 | 175 → 131 ms | 230 → 163 ms | 285 → 220 ms | 1.78 / 1.62 → 2.01 / 1.76 ms | 0.4 → 0.4 ms |

Changes behind those numbers: `U.normalize` skips the Arabic and accent steps for pure-ASCII strings
(same result, checked against the old implementation on 200k random strings; about 2× faster on
ASCII); the catalog keeps one record per category (no `'kind|group'` string built and looked up per
title; null-prototype maps, which also stops a category named `__proto__` from writing onto
Object.prototype, a latent bug in the old code); `fromM3u` normalizes each category name once;
`U.LRU` is O(1) (linked list instead of indexOf + splice); guide name matching reuses the catalog's
normalized title. Search did not change (differences are run-to-run noise); an incremental
"narrow the previous matches" search was built, measured (no gain: typing queries fill the 300-result
limit early, so the scan already stops early) and removed. Parse, cache size and XMLTV parse are
unchanged. Warm in-process restore is noisy (GC); the cold column is the reliable one.

Desktop Chromium, 50,000 entries (`test/e2e/perf-dom.js`, same machine, pre-change tree vs now):
warm start 249–255 → 252–253 ms, cold load 597–623 → 571–621 ms (no measurable change in the
browser); elements after visiting each screen Home 436 → 438, Live 557 → 559, Movies 672 → 674,
Series 775 → 777, Search 843 → 845, Settings 864 → 866 (+2), Health Center adds 17. DOM stays bounded.

### Xtream per-category lazy loading (investigated, DEFERRED)

The Xtream API takes `category_id` on `get_live_streams`, `get_vod_streams` and `get_series`
(community-documented), so per-category loading is possible. Not built, because: (1) Search, Home rows
(recently added, topics, suggestions), Continue Watching / favorites resolution by id, adult flags and
hidden-category counts, channel numbering and zapping, "On TV" search and the offline cache all assume
the whole catalog is in memory; lazy loading needs a second catalog model (category index + pages)
and server-side search fallbacks that Xtream panels do not offer; (2) it turns 3 large requests into
hundreds of small ones, and round 3 already found panels that refuse parallel calls; (3) the measured
cost is not in I.tv's processing: 100k entries build in ~0.16 s and restore in ~0.22 s in Node (DOM is
windowed and constant), so the remaining cost on a TV is the download, JSON.parse of tens of MB and
the IndexedDB write, which only a real panel on a real TV can measure. Suggested next step if TV
measurements show it matters: lazy-load VOD/series only (live stays whole for zapping and the guide)
above a size threshold, keep search local over the categories already loaded and say so in the UI.

Tests: `test/health.test.js`, `test/gz.test.js`, `test/perf-opt.test.js` (normalize equivalence, LRU,
`__proto__` categories, guide name lookup); `test/perf.js` gained 100k, Arabic queries, typing and cold
restore; e2e `test/e2e/r8.js [en|ar]`, `test/e2e/perf-dom.js`.

### Review fixes on rounds 4 and 8 (2026-12-15)

- **Subtitle cues** (`js/player/html5.js`): with the default settings (no delay, position 'bottom') cues are never
  written, so provider timing and `line:` placement stay. 'Raised' writes -4 and 'bottom' restores the cue's own
  saved line (`itvLine`); the string 'auto' is never written (Chromium 38/47 have `long line`: 'auto' became 0,
  the top line). Cues that arrive later (segmented / in-band) get the current delay and position from a cheap
  check on `timeupdate` (TextTrackList 'change' fires on mode changes only). `test/html5-cues.test.js`.
  TV cue rendering stays DEVICE VALIDATION REQUIRED.
- **Offline zap** (`engine._waitNetwork`) always stops the adapter: play()/switchSource() while offline no longer
  leave the previous stream decoding.
- **Start latency / play counts**: the engine emits `load(item, {preview, again, promoted})`;
  `ITV.health.StartTracker` starts each play's clock at its own load (zapping no longer chains), Live TV previews
  give latency but no play (counted once if the preview goes full screen), a source switch is not a second play.
  `Health.started(ms, kind, play)`.
- **Reset** closes the Health recorder (`health.close()`) and the library before `clearAll`, so unload / suspend
  flushes and batched writes bring nothing back.
- **Refresh guide / Refresh now / Refresh all** no longer delete the saved guide first: they pass a force flag
  (`loadGuide(urls, cacheFirst, force)`, `refresh({forceGuide})`); a failed fetch falls back to the saved copy,
  and a failed fetch of the same guide links never replaces a guide that has programmes with an empty one.
- **Health Center**: source error notes use `I18N.srcError` (generic message for codes without a string, new
  `src.bad_response` / `src.invalid_type` / `src.account_other` / `src.unknown`); units via `unit.*` keys (Arabic
  ث / ملّي ث / كيلوبايت…); Arabic day counts with dual/plural forms; Refresh now hidden without sources.
- e2e `test/e2e/r8.js` gained: units per language, guide kept with the guide host down, Reset wipes Health,
  no Refresh now without sources.

## Round 5: smart library and metadata intelligence (2026-12-15)

Status key as in the capability table. Nothing in this round was observed on a TV; every UI item below is
IMPLEMENTED (desktop Chromium + Node evidence) and DEVICE VALIDATION REQUIRED for remote feel and speed.

| Capability | Status | Evidence / notes |
| --- | --- | --- |
| Arabic search folds (ؤ→و, ئ→ي, hamza marks, Persian/Urdu letters, Arabic-Indic digits, optional ال) | IMPLEMENTED AND VERIFIED (Node + desktop) | Separate key `_s` (`titles.searchKey`); `U.normalize` and every id unchanged (test pins ids recorded from the old code) |
| Typo tolerance | IMPLEMENTED AND VERIFIED (Node + desktop) | Bounded OSA distance (1 edit for 4–6 letters, 2 from 7, none under 4, never on digits); lazy word index built in idle slices; ranked after exact and prefix matches; runs only when exact matches are fewer than the limit |
| Arabic ↔ Latin spelling | EXPERIMENTAL (off by default); IMPLEMENTED AND VERIFIED (unit, desktop Chromium) | Off by default (Settings > Library & metadata). Consonant skeletons in both scripts; results come last. Loose by design: short queries (<3 skeleton letters) are not matched |
| Title parser (base, year, quality, codec, HDR, language tags) | IMPLEMENTED AND VERIFIED (Node) | `js/core/titles.js` `parse()`, pure; letter tags upper-case only so words such as "Subbed Feelings" stay titles |
| Clean titles | IMPLEMENTED (option, off by default) | Movies and series only; ids, search and sorting use the provider title |
| Quality version grouping | IMPLEMENTED AND VERIFIED (Node + desktop) | Only on evidence: same normalized base AND same year (both present), or the same provider TMDB id; same kind only; conflicting TMDB ids block a title merge. Every version keeps its id. One card per group in grids, rows and search; "Versions (n)" on the detail page; choice kept per group per profile (500 max) and used by Play; hidden/adult/Kids rules apply per version. Counts in Settings > Library and Health Center > App |
| Custom collections | IMPLEMENTED AND VERIFIED (Node + desktop) | Per profile, 20 collections × 500 titles, names ≤30 chars. Create/add/remove from the detail page, rename/delete/remove from the red key on a collection row and from Settings. Rows on Home (can be hidden with the other Home rows) and My List |
| Sort and filter in Movies / Series | IMPLEMENTED AND VERIFIED (desktop) | Visible "Sort & filter" control (Up from the top of the list or grid) and the red key. Only options the current category has data for: a filter needs ≥4 titles and ≥20 % of the list carrying the field and ≥2 values; sorts need ≥2 titles with the field |
| TMDB enrichment | EXPERIMENTAL (off by default); IMPLEMENTED AND VERIFIED (unit, desktop Chromium with a stubbed API); real network DEVICE VALIDATION REQUIRED | Off by default; the user's own key (v3 key or v4 token), kept on this TV only (`itv.tmdb`, outside profiles and the settings backup code), masked once saved, PIN-guarded when a PIN is set. Sends only cleaned title + year + type; fills only empty fields; positive cache 30 days, negative 7 days (1000 answers max); ≤4 requests/s, queue 12; stops on 401 (Health warning), pauses on 429, offline keeps the provider data. XHR only. Attribution in Settings. Never reached the real API here (no network); tests mock XHR |
| Intro / recap / credits skip | NOT SUPPORTED (investigated) | No source supplies markers: Xtream `get_vod_info`/`get_series_info` have none, M3U attributes have none, TMDB has none. Guessing (fixed offsets, audio fingerprinting) would be wrong or too heavy for these TVs, so nothing was built |

Other changes: a text-entry dialog (`UI.prompt`, used for collection names and the TMDB key) with the app
keyboard (Caps and Done keys) that also takes a physical keyboard. R/G/Y/B, Space and Backspace on a
desktop or USB keyboard map to colour keys / play-pause / Back; inside the dialog they now type (a
window-capture listener records the last key down). The Search screen's older keypress path still has
the desktop-only quirk that R and B delete a letter (pre-existing, not changed). Xtream `tmdb` fields
are read (digits only). Parsed title fields are saved with the catalog cache, so a cold restore does
not parse again; old caches without them are parsed on load.

### Performance (Node 22, server CPU, `npm run bench`; before = this round's baseline run)

| Entries | Catalog build | Cold restore | Search Latin / Arabic median | Search Latin max | Typo median / max | Realistic-vocabulary typo median / max | Translit median / max (first call builds skeletons) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 50,000 | 88.9 → 105–129 ms | 126 → 134–165 ms | 1.1 / 0.96 → 0.97–1.1 / 0.9–1.05 ms | 2.58 → 1.5–2.8 ms | 1.9–2.4 / 11–20 ms | 4.0–4.6 / 8.7–10.9 ms | 2.5 / 35–41 ms |
| 100,000 | 170 → 218–278 ms | 264 → 247–311 ms | 2.07 / 1.8 → 1.9–2.2 / 1.9–2.1 ms | 2.43 → 2.6–4.2 ms | 7.7–8.6 / 22–24 ms | 9.4–12.1 / 19–23 ms | 3.4–3.5 / 81–90 ms |

The word index takes 12–18 ms (50k) / 33–42 ms (100k) and is built in idle slices of 3,000 titles from
3 s after the catalog loads (paused while the player is open); if a search comes first it finishes the
index then. Catalog build grew by the title parse and grouping (~+20–30 %); the 50k cache is now 9,810 KB
(the earlier ledger figure was 9.2 MB; the baseline run's own figure was not kept). Old TVs are several times slower than this CPU, so the typo and transliteration passes, which run
after the 300 ms typing debounce, are the ones to watch on a device.

Validation (2026-12-15): `npm run test:all` 23 files pass (new: titles, catalog-r5, library-r5, tmdb; 25
tests). Every e2e suite passes with no page errors: walkthrough en/ar, playback, review-fixes,
council-r1, council-r2/r3/r4/r8 en/ar, and the new `test/e2e/r5.js` en/ar (fixture `test/e2e/r5.m3u`).
The r4 run caught a Settings regression from this round (the About rows had moved into the new
Library section); fixed, and r5 now checks both sections.

## Round 9: personalization and local intelligence (2026-12-15)

Local only: no network, no AI, every pick carries its reason. Everything is per profile (`p.<id>.chstats`,
`p.<id>.recs`, both in `PROFILE_KEYS`, so removing a profile removes them) and every row and every item goes
through the app's hidden filter (`app.recOk` = `!app.isBlocked(it, app.hidden())`: hidden categories, adult
categories and flagged titles, Kids-only categories in a Kids profile), versions included (one card per
group, hidden versions never stand in).

| Capability | Status | Notes |
| --- | --- | --- |
| "Because you watched <title>" (1–2 Home rows) | IMPLEMENTED AND VERIFIED (Node + desktop) | Seeds: the latest movies/series (an episode stands for its series) finished, or watched ≥25 % / ≥20 min, after the last reset. Score: shared genres 2 each (max 3), director 3, lead cast 1.5 each (max 3), same provider category 1.5, year ±2 → 1 / ±5 → 0.5, TMDB collection 5, TMDB "similar" id 3, shared own collection 2; threshold 1.5. Hero shows the two strongest reasons. Watched / in-progress titles and the other row's titles are left out |
| "More like this" | IMPLEMENTED AND VERIFIED (Node + desktop) | Detail-page button (only when there are results) → own screen: similar titles with reasons, "Same collection: …" (TMDB collection, only when enrichment found one) and "Also in <your collection>" |
| Recommended genres | IMPLEMENTED AND VERIFIED (Node + desktop) | Chip row; weights: play 1, finished/substantial 2, × recency (1/(1+age/30 days)), favorites/My List +1; a chip needs ≥2 visible titles with that exact genre spelling; OK opens Movies or Series → All with the round-5 genre filter |
| "Unfinished series" and "Up next" | IMPLEMENTED AND VERIFIED (Node + desktop, M3U series); Xtream lazy lists: IMPLEMENTED, verified in Node only | From progress entries and history (episode history entries now keep season/episode). Up next = series whose latest activity finished an episode; loaded lists show the next episode (OK plays it), unloaded Xtream lists show the series and OK opens its page with `playNext`, which loads the list and starts `seriesTarget` (as Continue Watching does). Fully watched series drop out |
| Recently added | IMPLEMENTED AND VERIFIED (unit), not changed this round | only with provider timestamps |
| Channel time by time of day | IMPLEMENTED AND VERIFIED (Node + desktop) | `js/core/chanstats.js`: one minute per minute of full-screen (or guide corner) live playback, previews not counted; buckets morning 05–12, afternoon 12–17, evening 17–22, night 22–05 (TV local time); exponential decay, mean life 30 days; ≤100 channels (~8 KB), 0.1-min rounding, malformed data rebuilt. Home "Your Channels Now" (≥3 decayed min in this bucket), Live TV categories "Your channels now" and "Most watched" (shown only when non-empty), label "You often watch this in the evening" (bucket ≥50 % of the time) else "You watch this channel often" |
| TMDB / own collection recommendations | IMPLEMENTED (Node-verified; TMDB fields DEVICE/NETWORK VALIDATION REQUIRED) | TMDB collection / similar ids exist only after enrichment opened a title (they are not kept in the catalog cache) |
| Reset recommendations | IMPLEMENTED AND VERIFIED (Node + desktop) | Settings > Personal. Sets `recs.resetAt` (signals before it are ignored) and clears channel times; favorites, My List, progress and history stay; the second choice also clears history and Continue Watching. Cancel is focused first |
| Private session | IMPLEMENTED AND VERIFIED (Node + desktop) | Settings > Personal (first row). Memory only (`lib.privateSession`): ends when turned off, on restart, on a profile switch or a language change (both reload). While on: no history, recent channels, progress, watched-by-playing or channel minutes are written; TMDB answers only from its saved cache: no request, no cache write and no `tmdbKeys` entry (that list names titles); explicit actions (favorites, Mark watched, collections) still work; "previous channel" works from memory. Badge in the top corner on every screen but full-screen video, where the controls' second line says "Private session". Resume positions are not kept for titles played in the session. Health counters (anonymous play counts) still count |

Cost and caching (`app.personal()`): computed when Home is built (never while the player is on top: hidden
screens do not rebuild), cached per catalog, `lib.rev` (bumped by every library change), hidden-set and
time-of-day bucket, 10 min max. The similarity index (genre / director / first three cast names / TMDB ids)
is built in idle slices of 1,500 titles every 60 ms from 4 s after the catalog loads (paused while the
player is open); until it is ready the Because/genre rows wait and Home refreshes once it is. A detail
page never builds the index on the way in: it shows at once, starts the idle slices if they have not
run yet, and adds "More like this" once the index is ready and the count is known (counted after the
page has shown). The "More like this" screen itself finishes the index if needed (reachable only from that button). Each seed scores at most 1,500 candidates
(collection, director, cast, category and rarer genres first). Node 22 on the server CPU (`npm run bench`,
realistic-vocabulary catalog with genre + 2-word director + 4 cast names on every title, a worst case):

| Titles | Index (whole; app builds it in slices) | Home personal rows (2 seeds + genres + series) | One "More like this" |
| --- | --- | --- | --- |
| 10,000 | 45–56 ms | 20–37 ms | 6–13 ms |
| 50,000 | 166–269 ms (≈5 ms per 1,500-title slice) | 15–42 ms | 7–12 ms |
| 100,000 | 396–598 ms | 16–43 ms | 8–17 ms |

TVs are several times slower: the Home recomputation after each watch (cache invalidated by `lib.rev`)
is the figure to measure on a device. Unit test `test/recommend-r9.test.js` checks the per-seed candidate
bound at 50k titles.

Files: new `js/core/chanstats.js` (in index.html before library.js); `js/core/recommend.js`,
`js/core/library.js` (chstats, recs, privateSession, rev, addChannelMinutes, resetRecommendations,
watchedAt, history season/episode), `js/app.js` (personal cache, index slices, chanTick, private session,
badge, reset), `js/ui/screens-browse.js` (Home rows, `similar` screen, genre param for Movies/Series,
`rowIds()`), `js/ui/components.js` (chip row type), `js/ui/screen-detail.js` (More like this, playNext),
`js/ui/screen-live.js` (two categories, label), `js/ui/screen-settings.js` (Personal rows, Home row
toggles appended last), `js/ui/screen-player.js` (private label), `js/ui/i18n.js`, `css/app.css`.
Tests: `test/chanstats.test.js`, `test/recommend-r9.test.js`, `test/perf.js` rec* columns,
`test/e2e/r9.js [en|ar]` + `test/e2e/r9.m3u` (genres/directors set on the loaded titles in the page because
M3U carries none; channel minutes added by calling the app's own tick while the channel really plays).

Not done, and why: no M3U `tvg-genre`-style parsing (not requested, would change parsed data); genre chips
match the provider's exact spelling (the round-5 filter is exact; "Drama" and "drama" are separate);
a Kids profile can only reach Private session through the PIN-guarded Settings (by design); TMDB
collection/similar ids are not persisted with the catalog cache; nothing was observed on a TV.

### Review fixes on rounds 5 and 9 (2026-12-15)

| Id | Finding | Fix | Evidence |
| --- | --- | --- | --- |
| correctness F1 | Private session still asked TMDB and wrote the answer cache and `tmdbKeys` | `Client.lookup(q, cb, {cacheOnly})` answers only from the cache ('skipped' otherwise); `app.enrich` passes it in a private session, and the app's TMDB cache writer refuses writes while private | `test/tmdb.test.js` cacheOnly; r9 `privateNoTmdbRequest` (+ `tmdbAsksWhenNotPrivate`, XHR stub, nothing leaves the machine) |
| correctness F2 | TMDB collection / id fields filled after the index was built were never indexed (except the seed in sameCollection) | `REC.indexLate()` adds a title to the collection and TMDB-id lists (no duplicates, never builds the index); called by `app.enrich` after each fill that sets them, and on the seed in `similar()` and `sameCollection()` | `test/recommend-r9.test.js` "titles enriched after the index was built…" (the reviewer's a/b/c case) |
| correctness F3 | Titles opened during a 429 pause or with a refused key were never enriched again | `_tmdbDone` is cleared on every failure but 'bad' (the next visit asks again; lookup answers 'rate' without a request until the pause ends, 'auth' until the key changes) | code path; Node tmdb tests unchanged |
| perf F1 | Opening a detail page built the whole similarity index synchronously to decide on one button | `similarCount()` never builds the index: until it is ready the page asks `app.whenRecsReady()` (starts the idle slices now), and the count is computed after the page has shown; the button is added then | r9 `detailDoesNotBuildIndex`, `moreLikeAddedWhenReady` |
| perf F2 | `prepareRecs()` dropped the build for a new catalog while a timer for the old one was pending | the pending step remembers its catalog (`recCat`); a call for another catalog replaces it | r9 `newCatalogIndexed` (fails with the old guard, checked) |
| perf F3 | Grouping cost not in the bench | `npm run bench` gained `dupCatalogMs` / `dupVariantGroups` (n movies, a third extra IPTV-style versions, n/3 groups). `buildVariants` is one pass with first-position maps per kind and field (no `kind|key` strings), TMDB links made at once, title buckets keyed by position, union-find in a plain array. Group ids are unchanged (compared with the previous code on 300 random catalogs: identical groups, ids and order) | bench below |
| UX F1 | Continue Watching (and cards that are one exact version) opened the remembered version, losing Resume | `openItem(item, {exact})`; `direct` (Continue Watching) implies it; rows kept by id (favorites, My List, history, own collections) carry `exact`, and Movies/Series grids filtered by resolution or language open the card as shown. Collapsed cards (grids, search, suggestions) still open the remembered version | r5 `cwOpensItsVersion`, `cwResume`, `gridOpensChosen` |
| UX F2 | A Home genre chip replaced the viewer's filters and its genre stayed on | the chip's filter is for that visit: the viewer's filters are put aside and restored on the next visit without a chip; a filter the viewer picks or clears makes the current filters theirs | r9 `chipReplacesForVisit`, `chipFilterTransient` |
| UX F3 | Health "TMDB refused the key" opened Settings > Sources and lost Back | Settings takes `{section, focus, returnTo}`; the action opens Library with the TMDB key row focused, Back returns to the Health Center | r5 `healthOpensKeyRow`, `backToHealth` |
| UX F4 | Category rail and filter value counts counted every version | rail counts one per group (one pass, only when versions exist); `CAT.facets` value counts count a group once per value | `test/catalog-r5.test.js` facets; r5 `railCountsCards`, `facetCountsCards` |
| UX F5 | A series appeared in Unfinished and Up next / Continue Watching | Unfinished leaves out series already on a card in those rows when they are shown | r9 `unfinishedNotDuplicated`, `unfinishedWhenUpNextHidden` |
| UX F6 | "1 titles" / Arabic number agreement in collection counts | `I18N.plural(key, n)` (CLDR categories; Arabic one/two/few/many) with `coll.items.*` forms; `set.versionsVal` reworded as two labelled numbers | `test/i18n.test.js` plural forms; r5 `collCountPlural` |
| UX F7 | Empty Collections row said "Not set" | own string `set.collectionsNone` ("None" / "لا توجد") | i18n test; r5 `collectionsNone` |
| UX F8 | A filter with no matches left focus on an empty grid | `fill()` moves the focus to Sort & filter (Clear filters is one OK away) or to the categories; Down from the button never returns to an empty grid | r5 `emptyGridLeavesFocus`, `downGoesToCats`, `clearFromEmpty` |

Bench after these fixes (Node 22, server CPU, two runs): catalog build on the unique-title playlist 107 ms
(50k) / 213–235 ms (100k); duplicate-heavy build (`dupCatalogMs`, n/3 groups) 215–240 ms (50k) / 420–457 ms
(100k), versus 506–620 ms → 403–435 ms for the same 100k data before the `buildVariants` rewrite in a
scratch run (the rest is title parsing, normalization and GC). Grouping therefore still roughly doubles
catalog build when a third of the titles are extra versions: on a TV expect seconds added per build on such
providers; DEVICE VALIDATION REQUIRED. Rec index 157–165 ms (50k) / 308–327 ms (100k), one "More like this"
5–12 ms.

Not changed: the Movies/Series subtitle and the source row still use `common.items` ("1 titles" for a single
title); only the strings named in the review got plural forms.


## Round 7: advanced Live TV and the Sports Center (2026-12-15)

Evidence is Node unit tests and desktop Chromium (WebM fixtures). Nothing here was observed on a TV.

| Capability | Status | Notes |
| --- | --- | --- |
| Custom channel groups per profile (create, rename, delete, add/remove from Live options or the zap list's Red key) | IMPLEMENTED AND VERIFIED (Node + desktop) | `p.<id>.chgroups` in `PROFILE_KEYS`, same limits and cleaning as own collections; shown after Favorites in Live categories (`cg:<id>`) |
| Live sorts: number, name, most watched, recently watched | IMPLEMENTED AND VERIFIED (Node + desktop) | Live options button (header, Up from either list); pref `liveSort` per profile |
| Country/language and quality filters | IMPLEMENTED AND VERIFIED (Node + desktop) | `js/core/channels.js` facets: offered only when ≥4 channels carry a value and they cover ≥20 % of the list with ≥2 values; persisted (`liveCountry`, `liveQuality`), Clear filters; country from name tags (`UK:`, `[AR]`…) or group words (bounded EN/AR list) |
| Alternative sources ("n sources" entry, Switch source menu with quality labels, backup order with preferred quality) | IMPLEMENTED AND VERIFIED (Node + desktop) | Evidence: same tvg-id; same normalized name; same name without quality tags. Never links different tvg-ids or different countries; channels keep their own ids. Merge modes: strict (default), all, off; preferred quality pref `altQuality`. Computed lazily (1.5 s after a catalog build or when Live opens), never on the zap path |
| CH+/CH- zap path | IMPLEMENTED AND VERIFIED in desktop Chromium (measured: same speed, fewer storage writes); TV speed DEVICE VALIDATION REQUIRED | `test/e2e/zap-perf.js`: median key handling ≈1 ms (6× CPU throttle ≈5 ms), total to play() 351–357 ms of which 350 ms is the deliberate zap debounce (kept); storage writes per zap 2.1 → 0.2 (recentLive batched). Desktop Chromium; TV numbers DEVICE VALIDATION REQUIRED |
| EPG matching (case-insensitive ids, display-name/tvg-name keys, quality-stripped names), match ratio in Health | IMPLEMENTED AND VERIFIED (Node + desktop) | resolve memo per channel; manual per-channel override NOT DONE (optional) |
| Guide refresh | IMPLEMENTED AND VERIFIED (unit) | a cached guide no longer counts as fresh; upkeep refreshes when older than min(12 h, refresh setting) or when the guide ends within 3 h, at most once an hour (`XMLTV.refreshDue`) |
| M3U catch-up (default, append, shift, flussonic, xc; header defaults; catchup-correction; all Kodi placeholders) | IMPLEMENTED AND VERIFIED (unit + desktop URL); provider behaviour DEVICE VALIDATION REQUIRED | Watch from start, Start over and live pause/rewind use it. Wall-clock placeholders use TV local time (Kodi convention). No archive is assumed without catchup-days/timeshift; `vod` mode not supported |
| Catch-up marker on channels and past guide programmes | IMPLEMENTED AND VERIFIED (desktop) | only with a usable template and days > 0 (Xtream: tv_archive) |
| Sports Center (Sports topic) | IMPLEMENTED AND VERIFIED (Node + desktop) | From the loaded guide only: sport chips, Live now, Today, Tomorrow, Later, favorite sports channels; programme card with Watch now / Remind me; hidden, adult and Kids rules apply. Classification by title/category words (EN + AR), no external data |
| Programme search / reminders over sports | IMPLEMENTED AND VERIFIED (desktop) | On TV search matches category words too |

Bench (Node 22, server CPU, synthetic playlist with unique tvg-ids so 0 alternative groups): alternatives
3 / 17 / 53 / 101 ms for 300 / 3k / 15k / 30k live channels (once per catalog, deferred); guide matching
0.3–19 ms; Sports Center collection 19–34 ms (cached 60 s).

Files: new `js/core/channels.js`, `js/core/catchup.js`, `js/core/sports.js`; changed `js/m3u.js`,
`js/core/catalog.js`, `js/core/xmltv.js`, `js/core/sources.js`, `js/core/library.js`, `js/app.js`,
`js/player/engine.js`, `js/ui/screen-live.js`, `js/ui/screen-player.js`, `js/ui/screens-browse.js`,
`js/ui/i18n.js`, `css/app.css`, `index.html`. Tests: `test/catchup.test.js`, `test/channels.test.js`,
`test/sports.test.js`, `test/perf.js` columns, `test/e2e/r7.js [en|ar]` + `test/e2e/r7.m3u`,
`test/e2e/zap-perf.js`. Catch-up sources: github.com/kodi-pvr/pvr.iptvsimple README, uniplayer.net catch-up spec.

Not done, and why: manual guide override per channel (optional, not needed for the fixtures); external
sports data (keys, licensing, network); zap debounce shortened (by design, avoids starting streams while
the viewer is still pressing); Live category counts show raw counts, not filtered/merged counts.


## Round 6: premium visual system (2026-12-15)

Evidence is Node unit tests and desktop Chromium at 1920x1080. Nothing here was observed on a TV panel;
colour, font rendering, motion and speed on webOS / Tizen are DEVICE VALIDATION REQUIRED.

| Capability | Status | Notes |
| --- | --- | --- |
| Visual system in `css/app.css` (type scale, spacing, radii, elevation documented in the header comment) | IMPLEMENTED AND VERIFIED (desktop) | No CSS variables (Chromium 38). Text floor 24px (every 20–23px size raised); e2e checks no visible text under 24px |
| True-black OLED default | IMPLEMENTED AND VERIFIED (desktop) | Background #000; surfaces #121419 / #1d2028 / #2c303a; muted text raised #7f889b → #8a93a6 for contrast |
| Midnight and High contrast themes (Settings > Display > Theme) | IMPLEMENTED AND VERIFIED (Node + desktop) | Pref `theme` (`oled` default, `midnight`, `contrast`) with fallback for old or invalid prefs; body class `theme-<name>`; survives reload. High contrast: white text, outlined surfaces, 6px yellow ring |
| One focus style | IMPLEMENTED AND VERIFIED (desktop) | Cards, buttons, keys: scale 1.06–1.08 plus a 4px white ring; list rows: inset ring plus a lighter fill, no scale (keeps windowed lists cheap). Primary button keeps the brand colour when focused |
| Contrast ≥ 4.5:1 | IMPLEMENTED AND VERIFIED (WCAG formula on the palette); look on a TV panel DEVICE VALIDATION REQUIRED | Brand button #e0245a with white text 4.6:1 (was #ff3d6e, 3.4:1); LIVE pill #d32f2f; muted #9aa3b5 on #121419 7.3:1. Theme backdrops over artwork rely on scrims, not measured per image |
| Home spotlight (featured hero) | IMPLEMENTED AND VERIFIED (Node + desktop) | `js/core/featured.js`: up to 5 films / series / episodes from the Home rows, art first, no duplicates, honours recommendation rules (`recOk`). Year, genres, rating and quality line; Resume mm:ss / Play / Resume or Next episode SxEy / More info. Home still opens on the rows; UP from the first row opens the spotlight, DOWN returns |
| Slow idle rotation | IMPLEMENTED AND VERIFIED (Node + desktop) | 9 s, opacity crossfade only; runs only while the spotlight has focus, the rail and dialogs are closed and the page is visible; any key restarts the wait; Right past the last button goes to the next feature |
| Home row order | IMPLEMENTED AND VERIFIED in desktop Chromium | continue, up next, personal rows, channels now, recent live, sports on now (new row, from the guide), favourites, suggestions, new, watchlist, collections, genres, topics, all. Sports row can be hidden in Settings like the other rows |
| Quality tags and progress on posters | IMPLEMENTED AND VERIFIED (desktop) | `.qbadge` (HD / FHD / 4K) when the title parser found quality ≥ HD; wide cards use the backdrop when there is one |
| Series: season pills, episode stills, next-episode highlight | IMPLEMENTED AND VERIFIED (desktop) | "Up next" tag and marker only once the viewer has started the series; primary action "Resume S1 E2 · mm:ss", "Next episode S1 E3" or "Play S1 E1" |
| Consistent empty / loading / error states | IMPLEMENTED (desktop look checked in screenshots) | One empty-state style (left accent, RTL mirrored), skeleton placeholders without shimmer |
| Live TV, guide, player, Sports, Health polish | IMPLEMENTED AND VERIFIED (desktop) | Player: thicker bar, controls higher, key hints under the controls (film: OK pause, ◀▶ seek, ▲▼ controls; live: OK controls, ▲▼ zap, Blue guide, Yellow favourite) |
| Arabic RTL | IMPLEMENTED AND VERIFIED (desktop) | Hero text and actions mirrored (e2e checks left 180 / right 1740); all new strings in en and ar |
| Look and speed on real TVs | DEVICE VALIDATION REQUIRED | No TV hardware available |

Measured (desktop Chromium, `node test/e2e/r6-perf.js 20000 <cpu>`, 20 000 playlist entries, 14 300 titles;
key→frame = synthetic keydown to the second animation frame, median / p95 ms):

| | Before | After |
| --- | --- | --- |
| Home DOM nodes | 444 | 451 |
| Movies DOM nodes (after scrolling) | 562 (612) | 569 (619) |
| Composited layers, Home and Movies | 4 / 4 | 4 / 4 |
| Home key→frame, CPU 1× | 22.9/36.1, 21.8/38.3, 30.9/40.5 | 20.4/33.2, 20.3/33.2 |
| Movies key→frame, CPU 1× | 22.2/34.8, 24.3/38.8, 19.3/33.2 | 20.1/32.8, 20.2/32.5 |
| Home / Movies key→frame, CPU 6× throttle | 29/42.6, 31.6/40.9 | 27.7/40.6, 27.4/37.2 |

Medians move by about 10 ms between identical runs, so read this as "no measurable change". The large
playlist has no artwork, so the spotlight is empty in this measurement; layers were not measured during a
crossfade (the fade uses opacity and may get a layer while it runs).

Files: new `js/core/featured.js`; changed `css/app.css`, `index.html`, `js/app.js`, `js/core/library.js`,
`js/ui/dom.js`, `js/ui/i18n.js`, `js/ui/screen-detail.js`, `js/ui/screen-player.js`,
`js/ui/screen-settings.js`, `js/ui/screens-browse.js`. Tests: `test/r6.test.js`; e2e `test/e2e/r6.js [en|ar]`,
`test/e2e/r6-fixtures.js`, `test/e2e/r6-setup.js`, `test/e2e/r6-shots.js`, `test/e2e/r6-perf.js`;
`test/e2e/r5.js` and `test/e2e/r9.js` press Down once if Up from the first row opened the spotlight.
`test/e2e/council-r2.js` `clickOpens` also accepts the programme card dialog, because the first Home row with
three cards can now be "Sports on now", whose cards open that dialog (it failed in en and ar before this change).

Validation: `npm run test:all` all 29 files pass (ES5 and i18n parity included). e2e with `SHOTS=/tmp/shots`, all
exit 0: walkthrough en/ar, playback, review-fixes, council-r1, and council-r2, council-r3, r4, r8, r5, r9, r7, r6
in en and ar.
Screenshots (browser preview, not TV evidence): `/mnt/project-files/itv/screens/` (17 per language).

Not done, and why: Home does not open on the spotlight (keeps the remote paths people and tests already
use); no shimmer on skeletons (would animate on every list); no bundled or downloaded fonts (rule);
detail buttons can still overflow at seven or more actions (existed before this round); Live category
counts unchanged; per-channel guide override from round 7 not touched.


### Review fixes on rounds 7 and 6 (2026-12-15)

| Id | Finding | Fix | Evidence |
| --- | --- | --- | --- |
| R7-CU-1 | `catchup-days="0"` / `catchup-correction="0"` on an entry fell through to the `#EXTM3U` defaults | `m3u.js numAttr`: an entry's own numeric value wins whenever it is present (0 included); only a missing or unparsable value takes the header default (tvg-rec next) | `test/r7-fixes.test.js` R7-CU-1 |
| R7-CU-2 | catchup-source skipped the stream-scheme allowlist | `catchup.safe()`: the archive template and every expanded URL must use http(s)/rtmp/rtsp/udp/rtp or no scheme; otherwise `info()` is null (no ↺ mark, no Watch from start, no pause/rewind) and `url()` is '' | R7-CU-2 (file:, data:, javascript:, content:, //host) |
| R7-ALT-1 | Generic names in different categories ("EVENT 01") and "+1" feeds sharing a tvg-id merged as one station; failover started the other channel | Exact-name evidence counts only inside one provider category (across categories it is name-only, 'all' mode); a "+N" timeshift tag (`CH.shift`) never links with another N, even with one tvg-id; `app.liveSources` uses other channels as backups only when the group's evidence is accepted by the merge setting ('List every copy' keeps strict) | R7-ALT-1 unit test; r7 `altById`, `mergedEntry`, `nameOnlyNotMerged` unchanged |
| R7-ALT-2 | Merged entry hid the favourite star / own number of the member the viewer set | `collapse(list, alts, mode, pref, pin)`: favourite (2) then own number (1) stands in before quality; result carries `members`; the row star shows when any member is a favourite | R7-ALT-2 unit test |
| R7-EPG-1 | Stripped-name EPG match crossed countries | Name matches (levels 3-5) skip a guide channel whose country (display-name tag, else unambiguous id suffix: .uk/.gb/.de/... and Arabic countries; `.ar` is unknown) differs from the channel's (EN fits UK/US); every guide channel of a name is kept so the right country can still win | R7-EPG-1 unit test; r7 `epgNameStripped` |
| tv F1 | Home's Sports on now row classified the whole guide synchronously | `ITV.sports.Collector` (step / result); Home never builds it: it shows the last collection for this guide/catalog/hidden set (none yet: no row) and rebuilds it in ≤8 ms slices (paused under the player), then refreshes Home only when the row changed | unit "Collector in steps equals collect()"; r6 `sportsRowOnHome` |
| tv F2 | Midnight theme painted an opaque bar under the player hints | `.theme-midnight .osd-hints/.zap-hint/.scr-player/.live-side .hints` transparent | r7 `midnightOsdHintsClear` (computed rgba(0,0,0,0)) |
| tv F3 / ux F2 | `Hero.show` returned before the live logo block | `return box` moved after it; a programme card shows its channel's initials | r7 `heroLogo`; screenshot r7-*-fix-sports.png |
| tv F4 | Station alternatives ran as one long task | `CH.AltJob` (phases: per-channel parsing, 3 link passes, grouping) stepped in 50-unit steps within 8 ms slices from 1.5 s after a build; `getAlts()` finishes the same job at once when Live TV needs it | unit "AltJob in small steps gives the same groups"; bench `altStepP99Ms` |
| tv F5 | Bench measured guide matching warm | `test/perf.js`: `guideMatchMs` is now the cold first sweep (before alternatives), `guideMatchWarmMs` the warm one; plus `altsDupMs`/`altDupGroups` on a merge-heavy list and `sportsWarmMs` | bench below |
| tv F6 | Sports chip ran collect twice per build | one collection without sport or limits per guide/catalog/hidden set; each sport is `ITV.sports.only()` of it | unit test (`only` equals a sport-specific collect) |
| ux F1 | Full screen from the Live preview dropped the station's sources | the preview passes `app.liveSources(ch)` URLs; `Engine.play` on the playing item adopts a new URL list without reconnecting (playing URL keeps its place) | unit engine test; r7 `previewStarted`, `previewPromoted`, `promotedKeepsSources`, `switchAfterPreview` (preview on) |
| ux F3 | Sports chip focus landed on the neighbour | rows may carry `focusId`; the chip row focuses the chosen chip after the rebuild | r7 `chipKeepsFocus`, `chipOkAgainStays` |
| ux F4 | Title words made news/music sport | a non-sport `<category>` disables title matches (except on sports channels); "rally", "grand prix", "f1" alone count only on sports channels | unit cases in r7-fixes |
| ux F5 | Published 14-player-vod shot showed Health | `r6-shots.js` plays with `{restart:true}` and refuses to shoot when the expected screen is not on top | re-run r6-shots en/ar |
| ux F6 | Arabic badge 'إعادة' read as rerun | 'مشاهدة لاحقة' | i18n test |
| ux F7 | Raw language codes and duplicate country entries | lang.HI/UR/SV/NO/DA/FI/EL/HE/JA/KO/ZH/IR in en + ar; channel country folds HI→IN, IR→FA | unit F7; i18n parity |
| ux F8 | Arabic live hero meta misplaced brackets | live meta built from text nodes in the UI direction with `D.iso()` runs (programme titles dir=auto, time range dir=ltr; `.iso` unicode-bidi isolate, -webkit-isolate for Chromium 38) | r7 `heroMetaIsolated`; screenshot |
| ux F9 | Toasts covered Sort & filter | button moved beside the Live title; toasts on Live TV sit above the preview box (`.toast-side`, mirrored in RTL) | r7 `toastClearOfOpts` en + ar |

Not changed: guide matching is still about 5x slower on the cold first sweep than warm (`guideMatchMs` vs
`guideMatchWarmMs`), and `health.guideStats` still resolves every live channel at once after a guide load;
DEVICE VALIDATION REQUIRED for the slice sizes on TV CPUs.

Bench after these fixes (Node 22, server CPU, `npm run bench`, 1k / 10k / 50k / 100k entries): alternatives on
unique tvg-ids 3.5 / 7.3 / 28 / 54 ms; on the merge-heavy list (`altsDupMs`, 5 copies per station) 1.9 / 16 /
68 / 143 ms, which the app now spreads over AltJob steps with p99 0.2 ms and max 3-6 ms (GC) per 50-unit step;
guide matching cold 0.3 / 11.5 / 51 / 97 ms vs warm 0.1 / 3.2 / 6.6 / 13.6 ms; Sports collection cold 11-25 ms,
warm 1.5-8 ms (Home builds it in slices only). Validation: `npm run test:all` 30 files pass (new
`test/r7-fixes.test.js`); e2e with `SHOTS=/tmp/shots`, all exit 0: walkthrough en/ar, playback, review-fixes,
council-r1, council-r2/r3, r4, r8, r5, r9, r7, r6 in en and ar; `r6-shots.js` en/ar re-run (14-player-vod now shows the
film player; the script fails if the expected screen is not on top).

## Round 10: mobile companion feasibility and transfer codes (2026-12-15)

Part 1, feasibility (docs/COMPANION.md, with sources): an I.tv web app cannot be a server on either platform
(LG staff: "webOS TV cannot be used as a server"; webOS JS services exit on a 5-second timer; no server socket
API for web apps; Tizen WebAssembly sockets and .NET services UNVERIFIED), cannot discover (no UDP in web pages)
and is suspended when hidden. The vendor routes (Connect SDK, Smart View SDK) need native phone apps (Samsung:
store-issued app id). Recommendation: if a live companion is wanted, an optional local bridge that the TV
connects OUT to over WebSocket, paired with a rotating 6-digit code; no cloud. (Superseded in part by the owner
decisions at the end of this ledger: the bridge is an Android app first, PC/NAS only as an alternative; whether a
phone may ever send provider logins is still open, recommended: no, or a one-shot action confirmed on the TV with
the PIN.) Nothing was built for it.

Part 2, transfer codes (no network):

| Capability | Status | Notes |
| --- | --- | --- |
| Create transfer code (Settings > Personal data, last rows) | IMPLEMENTED AND VERIFIED (Node + desktop Chromium, en + ar) | Per part choice with counts; viewing history off by default; never sources, logins, PIN, TMDB key, health data, channel statistics or artwork URLs; settings only those changed from defaults; numbered lines of 4-character groups; download as a file only in a desktop browser |
| Code format | IMPLEMENTED AND VERIFIED (Node) | `ITV1` + P/Z + 8-hex FNV-1a checksum of the JSON + Crockford base32 (case-insensitive, O→0, I/L→1); short keys, id prefix table, times as seconds before the code's time |
| gzip ("Shorter code") | IMPLEMENTED AND VERIFIED in Node + desktop Chromium; on TVs only with CompressionStream (Chromium 80+), DEVICE VALIDATION REQUIRED | Offered only where CompressionStream exists, off by default (a code made on a new TV must stay readable on webOS 3 / Tizen 2017); a Z code on an engine without DecompressionStream gets its own message; gzip output capped (bomb guard) |
| Enter transfer code | IMPLEMENTED AND VERIFIED in desktop Chromium; remote typing DEVICE VALIDATION REQUIRED | PIN first (when set); on-screen keyboard layout `code` (digits + the 22 letters used), USB keyboard, paste on desktop; strict validation (version, checksum, size, every field's type, reserved names); preview with counts and a tick per part (settings and history unticked) |
| Merge into the current profile only | IMPLEMENTED AND VERIFIED (Node + desktop) | Rules in js/core/transfer.js merge(); unknown ids kept (≤1,000 per import); Kids: only ids the Kids rules allow, unknown ids dropped, no "Hide adult"; importing the same code twice adds nothing |

Files: new `js/core/transfer.js` (index.html after health.js), new `js/ui/screen-transfer.js` (after
screen-profiles.js), `js/ui/screen-settings.js` (two rows appended to Personal data), `js/ui/components.js`
(`prompt` options `cls` and `paste`; keyboard layout `code`), `js/ui/i18n.js` (xfer.* in en + ar, plural forms),
`css/app.css` (transfer screen, wrapping code field; no custom properties), `docs/COMPANION.md`.
Tests: `test/transfer.test.js` (8 tests: round trip, gzip + bomb, corrupted/malicious input incl. `__proto__`,
merge rules, limits and " (2)" names, unknown-id bound and Kids filter, profile isolation, size),
`test/e2e/r10.js [en|ar]` (uses r9.m3u: export in A, bad and mistyped codes rejected in B, typed import with
preview and merge checks, pasted second import adds nothing, A unchanged, Kids needs PIN and keeps only Kids
titles, gzip round trip in the page).

Measured (Node 22, server CPU): 20 favorites + 10 My List → 873 characters plain / 373 gzip; e2e profile
(4 favorites, 1 list, 1 collection, 1 group, 2 progress/watched, 1 channel number, 4 settings) → 652 characters;
100 favorites + 50 list + 100 watched + 200 progress + 5 collections → 27,671 plain / 5,570 gzip; encode ≤ 7 ms,
decode ≤ 6 ms, merge ≤ 2.2 ms at 1,000 favorites. Codes over 1,000 characters show a "long to type" note.

Not done, and why: no bridge, server or cloud piece (needs owner approval); no QR code (needs a QR encoder,
i.e. new code of real size, and the phone side to read it, which is the companion question again); no
import from a file on the TV (TV web apps have no file picker). Collection matching is by name
(case-insensitive); two different 30-character names that share their first 26 characters and a title could be
taken for the same list.

Validation (round 10): `npm run test:all` 31 files pass (new `test/transfer.test.js`); `npm run bench` runs
(transfer code paths are not in the catalog bench; numbers above come from a scratch Node script). E2E with
`SHOTS=/tmp/shots`, all exit 0 with no page errors: walkthrough en/ar, playback, review-fixes, council-r1,
council-r2/r3, r4, r8, r5, r9, r7, r6 and the new r10, each in en and ar where offered.

## Round 11: experimental features, feasibility first (2026-12-15)

Feasibility with sources in `docs/EXPERIMENTS.md`. Verdicts: MultiView NOT SUPPORTED on webOS (LG FAQ: two video
tags are not supported) and DEFERRED on Tizen (AVPlayStore allows 4 player instances for pre-buffering;
IN_APP_MULTIVIEW scaler property only from Tizen 7.0; a second stream is a second provider connection);
recording NOT SUPPORTED on webOS (LG: web apps cannot write to TV storage or USB) and DEFERRED on Tizen
(filesystem.write privilege + second connection); voice search NOT SUPPORTED in I.tv Search on webOS (the system voice
fills native text fields only, e.g. the source forms; no app API), Tizen VoiceInteraction needs the voicecontrol privilege (owner decision) and Tizen 6.0+; "Surprise me"
DEFERRED (no free place for the button without moving stable focus paths). Nothing experimental was built, so
there is no Settings > Experimental section.

Built (accessibility):

| Capability | Status | Notes |
| --- | --- | --- |
| Spoken focus (`#a11yLive`, polite, atomic, visually hidden) | IMPLEMENTED AND VERIFIED in desktop Chromium; TV reading DEVICE VALIDATION REQUIRED | `js/ui/a11y.js` (after dom.js): Announcer debounces 350 ms after keys, pointer and background refreshes, writes only changed text; card = number, title, subtitle; dialogs say their title once |
| Settings > Display > Reduce motion (pref `reduceMotion`, default false) | IMPLEMENTED AND VERIFIED in Node + desktop Chromium; TV behaviour (prefers-reduced-motion on Chromium 74+, the overrides on Chromium 38/47) DEVICE VALIDATION REQUIRED | body class `reduce-motion`; also follows `prefers-reduced-motion` where the engine knows it (Chromium 74+) |
| Settings > Display > Read focused item (pref `a11ySpeak`, default true) | IMPLEMENTED AND VERIFIED in Node + desktop Chromium; whether a TV screen reader reads the region DEVICE VALIDATION REQUIRED | Off empties the region; both prefs travel in transfer codes when changed (type-checked like the others) |
| Dialog ARIA (role=dialog, aria-modal, aria-label) | IMPLEMENTED AND VERIFIED in desktop Chromium (test/e2e/r11.js); TV reading DEVICE VALIDATION REQUIRED | menu, confirm, PIN, prompt |
| appinfo.json `accessibility.supportsAudioGuidance: true` | IMPLEMENTED — DEVICE VALIDATION REQUIRED | documented LG key |
| Focus after background updates | IMPLEMENTED AND VERIFIED in desktop Chromium (bug fixed this round) | Movies/Series grid reset to the first title on every background refresh; Home lost the focused row when it was rebuilt in slices. Now: same title by id, else same place; a row that comes back takes focus back unless the viewer moved |
| High contrast check | IMPLEMENTED AND VERIFIED in desktop Chromium; look on a TV panel DEVICE VALIDATION REQUIRED | min 6.14:1 on Home, Movies, Settings and a dialog (text over artwork excluded) |

Files: new `js/ui/a11y.js`, `docs/EXPERIMENTS.md`, `test/a11y-r11.test.js`, `test/e2e/r11.js`; changed
`index.html` (live region, script, video aria-hidden), `appinfo.json`, `css/app.css` (`.sr-only`, `.reduce-motion`),
`js/app.js` (a11y glue, applyMotion/applySpeech, rail aria-label), `js/core/library.js` (two prefs),
`js/ui/components.js` (dialog roles, Rows focus keeping), `js/ui/screens-browse.js` (spotlight under Reduce motion,
grid focus keeping), `js/ui/screen-settings.js` (two Display rows appended after Theme), `js/ui/screen-transfer.js`,
`js/ui/i18n.js` (en + ar), `test/e2e/README.md`.

## Round 10 / 11 review fixes (2026-12-15)

Independent review of the uncommitted round 10/11 work. Fixed:

| Finding | Fix | Evidence |
| --- | --- | --- |
| Imported settings checked by type only (refreshHours 0.0001 reloads the catalog at every upkeep; saverMin / stillHours near 0) | `library.js` now holds the Settings choice lists (`REFRESH_CHOICES`, `SAVER_CHOICES`, `STILL_CHOICES`, `AUDIO_LANGS`, `SUB_LANGS`, `PREF_CHOICES`) and `prefOk(name, value)`; transfer `parse()` drops any value the screens never offer, `build()` never exports one, and the older Settings backup (`importPrefs`) uses the same check. `screen-settings.js` cycles the same lists | unit `R10-1 settings` (crafted code, every default and every offered value valid, subtitle lists equal `subs.CHOICES`) |
| Channel-number merge ignored provider numbers (two channels shown as "5") | `merge(..., {live})` counts every number a channel here shows (own or provider `_num0`); imported numbers are applied together, so a swap made on the other TV comes across in either order; a number that would still be shown twice is dropped, repeated until each number is shown once | unit `R10-2 channel numbers` (clash, swap both orders, chained drop, renumbered channels); r10 e2e `channelNumberClashKept` |
| encode() could make codes decode() always refuses (over 300,000 characters) | encode() refuses with `size` (toast "Too much for one code") when the code would pass `LIMITS.code`; never builds a plain code that cannot fit | unit `R10 size` (largest caps refused; near-limit codes round-trip) |
| Code screen built every line at once | windowed: 11 lines in the page, UP/DOWN 4 lines, CH ±11; "Lines 1-11 of 21. Up / Down shows more lines." under the panel | r10 e2e `codeWindowed`, `linePosition`, `linePositionEnd` |
| str() could split an emoji; export then threw URIError on Chromium < 72 | trailing high surrogate dropped; encode() catches stringify/UTF-8 errors and reports `corrupt` (toast "could not be created") | unit `R10 lone surrogate` |
| 'ITV1' could not be typed: the code keyboard had no i | layout `code` is now `0123456789 / abcdefghij / kmnpqrstvw / xyz` (i reads as 1 in the body); decode also reads `1TV1` / `LTV1` and I/L/O in the version digit | unit `R10-1 typing` (every character of a code is on the layout); r10 e2e types the Kids import as `1TV1…` |
| One error, Back or Clear threw away the typed code | an error offers "Correct the code" (focused; Back too) and reopens the prompt with the text; Back on a non-empty code asks "Discard the code you typed?" (Keep typing focused); Clear needs a second press ("Press again to clear"); the field shows the typed code in numbered lines of groups, as on the code screen | r10 e2e `errorKeepsText`, `backAsks`, `backKeepsText`, `clearArms`, `clearSecondPress`, `typoKeptInLines` |
| Empty export made a code that only said "nothing to add" after typing | Create code with every ticked part empty shows "The chosen items are empty in this profile" and stays in the menu | r10 e2e `emptyExportRefused` (Kids profile, settings unticked) |
| Code keyboard mirrored in Arabic | `prompt({ltr})` sets dir=ltr on the keyboard and field for codes | r10 e2e `codeKeyboardLtr` (ar: 0 left of 9) |
| Voice search verdict "IMPLEMENTED by the platform" (not a status word; Search has no text field) | EXPERIMENTS.md and this ledger: NOT SUPPORTED in I.tv Search on webOS; hidden-input route DEFERRED | docs |

**App name (resolved: see "Owner decisions (2026-12-15)" below, the owner chose "Zezo T.V").** Original note: the working tree renames the launcher title to "Zezo T.V" (appinfo.json
`title`, tizen/config.xml `<name>`, index.html `<title>`). No round 10/11 task asked for it and nothing in the
repository records the decision; the rail logo, i18n strings ("This is not an I.tv transfer code", "I.tv
restarts") and docs still say I.tv. The review fix round did not revert it (it may be the owner's own edit) and
did not spread it. The in-app brand and strings follow in the separate branding PR.

New strings (en + ar): xfer.emptyParts, xfer.makeFailed, xfer.lines, xfer.linesAll, xfer.scrollHint,
xfer.editCode, xfer.discard, xfer.discardYes, xfer.keepTyping, kb.clearAgain.


## Owner decisions (2026-12-15)

- **Launcher name:** the app is listed as **"Zezo T.V"** on both TVs (`appinfo.json` title, `tizen/config.xml`
  name, `index.html` title). The owner chose this spelling; the in-app wordmark is updated with the new logo
  in a separate branding PR.
- **Phone companion:** Android only; iOS is not needed (see docs/COMPANION.md). No bridge or app is built yet.
- **Delivery:** rounds 4–11 ship as one PR, merged after an independent review. Branding (logo, icons, launch
  screen, backgrounds) and the new player controls (episodes panel, previous/next episode, jump to a time)
  follow as separate PRs.

## Final whole-branch review fixes (2026-12-15)

Independently confirmed findings from the final review of rounds 4-11, fixed at the root cause. Evidence: `npm run
test:all` (33 files incl. the new `test/lazy.test.js`) and every e2e suite in test/e2e/README.md, en and ar, all
passing (desktop Chromium; not TV evidence). New suite: `test/e2e/final.js [en|ar]`.

| Id | Finding | Fix | Status / evidence |
| --- | --- | --- | --- |
| TV-1 | Duplicate `live.noFavorites` key in a strict-mode literal: SyntaxError on Chromium 38, app blank on webOS 3 (pre-existing on main) | duplicates removed (the longer text kept, en + ar); `test/es5.test.js` now parses every file as ES5 with acorn when present and always scans the string tables for duplicate keys | IMPLEMENTED AND VERIFIED (unit: the old file fails the new check at 98:86); webOS 3 start DEVICE VALIDATION REQUIRED (TEST-MATRIX FR-1) |
| SEC-1 | Channel-number import: one full live-list pass per link of a clash chain (about 50 s for 3000 links on 20k channels) | counts built once, worklist re-checks only the number a dropped candidate falls back to; same result (least fixed point) | IMPLEMENTED AND VERIFIED (unit: 3000-link chain on 20k channels 65 ms in Node; 300 random cases equal to the old algorithm) |
| F1 | A version played outside the Versions menu was never remembered: group card and detail showed another copy, no Resume | `app.play` records the played movie/series version (`lib.playedVersion`, not in a private session); `collapse` puts the group's chosen version in the card when the list holds it (not in a quality-sorted grid); Home's first rows too | IMPLEMENTED AND VERIFIED (unit, desktop Chromium `final.js`: card, detail id and Resume) |
| F2 / UX-1 | Sports Center / On TV programme cards shared the channel id, so focus kept by id jumped to the channel's first programme | programme cards have their own id (`channel@start`); channel actions and the favourite star use `_ch` | IMPLEMENTED AND VERIFIED in desktop Chromium (`final.js`: Remind me and a background refresh keep "Football C") |
| F3 | Engine offline flag sticky after a missed `online` event | `navigator.onLine` (the platform check) wins and clears the flag; the offline wait polls it every 3 s; resync on lifecycle resume | IMPLEMENTED AND VERIFIED (unit, desktop Chromium); TV events DEVICE VALIDATION REQUIRED (FR-2, R4-3) |
| F4 | Restore settings from code applied nothing until restart | `app.applyPrefs()` (theme, motion, speech, text size, subtitle look, engine options, clean titles) shared with transfer import, plus `refreshScreens`; a changed language reloads | IMPLEMENTED AND VERIFIED in desktop Chromium (`final.js`: High contrast + Reduce motion applied at once) |
| TV-2 | Cold restore slower on lists with many versions per title | version groups saved as `vgroups` (IndexedDB) with a signature of the saved sources (snapshot time and count per source); a start from those same copies applies them and skips grouping; anything that does not fit is ignored | IMPLEMENTED AND VERIFIED (unit; desktop Chromium start reuses them); bench dup cold restore 100k: 308 -> 211 ms, 50k: 155 -> 99 ms (new columns dupColdRestoreMs / dupColdRestoreSavedMs) |
| TV-3 | M3U parse 35-40% slower (catch-up attribute scans on every entry) | one `/catchup|tvg-rec|timeshift/i` test per entry skips those lookups; attribute patterns compiled once, no line copy | IMPLEMENTED AND VERIFIED (unit); 100k parse in Node: HEAD 306 ms -> 136 ms (main 233 ms); bench parseMs 50k 69 ms |
| TV-4 | Alternatives job ran in slices under the full-screen player | backs off 10 s while the player is on top, like the other idle jobs | IMPLEMENTED (code review; e2e suites unchanged) |
| TV-5 | Health guide stats resolved every channel synchronously after every guide load | `GuideStatsJob` in 8 ms idle slices (not under the player); the Health Center finishes it when opened; the last counts stay until then | IMPLEMENTED AND VERIFIED (unit, desktop Chromium r8 guide counts) |
| TV-6 | Start-up script payload doubled | transfer.js + screen-transfer.js and screen-health.js (about 66 KB) load on first use (`app.need`, plain `<script>` injection, retry after a failure, string `common.loadFailed`); `test/lazy.test.js` checks every script is loaded exactly once. tmdb.js stays eager (used synchronously when on) | IMPLEMENTED AND VERIFIED in desktop Chromium; TV load time DEVICE VALIDATION REQUIRED (FR-3) |
| RTL-1 | High contrast selected-row marker on the trailing edge in Arabic | `[dir=rtl] .theme-contrast .vrow.selected` mirror rule | IMPLEMENTED AND VERIFIED in desktop Chromium (`final.js` computed box-shadow, en + ar) |
| RTL-2 | TMDB key keyboard mirrored in Arabic | `ltr: true` on the key prompt | IMPLEMENTED AND VERIFIED in desktop Chromium (`final.js`: 'a' left of 's' in ar) |
| AR-1 | Arabic wording | التلفاز throughout, الدليل الصوتي added, week counts reworded without number agreement | IMPLEMENTED |
| DOC-1..4 | Missing matrix rows, status words, unscoped claims, stale entries | TEST-MATRIX rows R5-R11 + FR; "Status words" section above; scoped claims; stale lines updated | docs |
