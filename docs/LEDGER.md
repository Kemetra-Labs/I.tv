# I.tv execution ledger

One page for whoever continues this work (a person or an agent). Update it with every batch.

_Last updated: 2026-12-14, branch `claude/project-thread-n5csw4` (council round 1)._

## Objective

Turn I.tv from a one-screen webOS channel list into a reliable, remote-first personal entertainment
app for LG webOS and Samsung Tizen: live TV with a guide, movies, series, Continue Watching, English
and Arabic, from user-provided M3U / Xtream / XMLTV sources. Lean: ES5, no build step, no
dependencies, no backend.

## Architecture (as built)

```
index.html ─ scripts in order: core → player → platform → ui → app
js/core/      util · xtream (API client + normalizers) · xmltv (parser + Guide) · catalog (items, ids,
              topics, search) · library (progress, favorites, watchlist, history, prefs) · recommend ·
              sources (validation, loading, cache fallback, EPG)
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
| External subtitles | PARTIALLY IMPLEMENTED | HTML5 adapter supports WebVTT URLs; no UI to add one; Tizen deferred |
| Aspect ratio (Fit / Zoom / Stretch) | IMPLEMENTED — DEVICE VALIDATION REQUIRED | |
| Live TV: categories, now/next, preview reuse, zapping, number entry | IMPLEMENTED AND VERIFIED in desktop Chromium (WebM) | test/e2e/playback.js |
| TV guide grid | IMPLEMENTED AND VERIFIED in desktop Chromium | screenshots |
| Catch-up / restart programme (Xtream archive) | IMPLEMENTED — DEVICE VALIDATION REQUIRED | URL format community-documented; server time zone via Intl |
| M3U catch-up templates (catchup-source) | DEFERRED | parsed and stored, not used |
| Programme reminders (while the app runs or is suspended) | IMPLEMENTED AND VERIFIED in desktop Chromium | test/library.test.js, test/e2e/council-r1.js |
| Last channel (Red, Samsung PRE-CH), start on last channel, Live opens on last channel | IMPLEMENTED AND VERIFIED in desktop Chromium | test/e2e/council-r1.js; PRE-CH key DEVICE VALIDATION REQUIRED |
| Programme details card (Info, guide OK) | IMPLEMENTED AND VERIFIED in desktop Chromium | test/e2e/council-r1.js |
| Background catalog refresh and guide reload while the app stays open | IMPLEMENTED | app.js upkeep (15 min, on resume; skipped during full-screen playback) |
| Timeshift / recording | DEFERRED (not simulated) | |
| Home, Movies, Series, Search, My List, Settings, Sports/Kids, detail pages | IMPLEMENTED AND VERIFIED in desktop Chromium | test/e2e/walkthrough.js screenshots |
| Remote-only navigation, Back behaviour, exit confirmation | IMPLEMENTED — DEVICE VALIDATION REQUIRED | verified with keyboard keys in Chromium |
| Arabic + RTL | IMPLEMENTED AND VERIFIED in desktop Chromium | test/i18n.test.js, Arabic screenshots |
| Onboarding, source forms, test connection, settings reset | IMPLEMENTED AND VERIFIED in desktop Chromium | |
| Local recommendations (category affinity, explainable) | IMPLEMENTED | "Because you watch …" row; no AI |
| Local profiles | DEFERRED | library is already namespaced per profile |
| Mobile companion / pairing | DEFERRED | not needed for core use |
| webOS package (.ipk) | IMPLEMENTED AND VERIFIED (build) | `npm run package:webos` → 63 KB ipk; install DEVICE VALIDATION REQUIRED |
| Tizen package (.wgt) | BLOCKED | needs Tizen Studio CLI + Samsung certificate with the TV's DUID |
| v1.0 → v2 data migration (favorites/recent by URL, single source) | IMPLEMENTED | app.js migrateV1, sources.migrateLegacy (tested) |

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
- `.xml.gz` guides are skipped (no decompression on old engines).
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
3. Xtream per-category lazy loading for very large panels.
4. M3U catch-up templates (needs real provider samples); live pause on M3U archive channels follows from it.
