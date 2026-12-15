# Rounds 4-11: consolidated report

_Branch `claude/project-thread-fcume5` against `main` (rounds 1-3). Date 2026-12-15. Launcher name "Zezo T.V";
repository and package id `com.kemetralabs.itv`, version 1.0.0. Status words as defined in docs/LEDGER.md._

**Nothing in this report was observed on a television.** No TV was reachable from the build environment. All
evidence is Node unit tests and Playwright runs in desktop Chromium with WebM/MP4 fixtures; desktop Chromium plays
no HLS or MPEG-TS, has no AVPlay and a much faster CPU. The app was neither installed nor played on a TV.

## 1 Executive summary

- Eight rounds of work (4-11) plus four review batches and a final whole-branch review are complete on the branch:
  94 files changed against main (+15,242 / −481 lines): 14 new JS modules, 2 new feasibility docs, 22 new unit test
  files (11 → 33) and 15 new desktop e2e scripts (9 suites, 6 fixture and timing helpers).
- New capability areas: playback reliability and diagnostics (R4), smart library and optional TMDB metadata (R5),
  a visual system with themes and a Home spotlight (R6), advanced Live TV, M3U catch-up and a Sports Center (R7),
  a Health Center and performance work (R8), local explainable personalization (R9), offline transfer codes and a
  companion feasibility study (R10), and accessibility plus feasibility verdicts for MultiView, recording and voice
  (R11).
- Review: 12 + 14 + 20 + 18 confirmed findings fixed in batches A-D, then 18 distinct findings (19 entries) fixed
  in the final review, including one pre-existing defect on main that would stop the app from starting on webOS 3
  (TV-1).
- Automated evidence on 2026-12-15: `npm run test:all` 33/33 files pass (176 node:test tests, 0 failures); 15 e2e
  suites, 27 runs (en and ar where offered), all exit 0.
- Performance (Node, server CPU): M3U parse is now 33-42 % faster than main at 50k-100k entries, search and cold restore
  are on par, catalog build is about 11-22 % slower at 50k-100k because of title parsing and version grouping; start-up script payload
  grew from 324 KB to 700 KB eager (+67 KB loaded on first use). TV timings are unknown.
- Package: `com.kemetralabs.itv_1.0.0_all.ipk`, 164,464 bytes, built with `ares-package` and copied to
  `/mnt/project-files/itv/`. Tizen `.wgt`: BLOCKED (Samsung certificate tied to the TV's DUID, owner action).
- Every capability that depends on the TV stays DEVICE VALIDATION REQUIRED: 86 checks in docs/TEST-MATRIX.md, all
  pending.

## 2 Completed capabilities by round

Status for every row is as in docs/LEDGER.md "Capability status"; "unit + desktop" means IMPLEMENTED AND VERIFIED in
Node and desktop Chromium, DEVICE VALIDATION REQUIRED on TVs.

**Round 4: playback reliability and device compatibility**
- Engine `diag` events (error class, adapter detail, format guess, source n of m), error box that names the real
  cause, offline wait that spends no retries (2 min cap), Reconnect attempts and Wait for picture settings, Switch
  source with "Source n of m", Stream info, `ITV.caps` capability report, subtitle look (size, colour, background,
  position), HTML5 subtitle timing, SRT → WebVTT. Unit + desktop; AVPlay paths IMPLEMENTED, DEVICE VALIDATION
  REQUIRED. Audio sync NOT SUPPORTED (no API).

**Round 5: smart library and metadata intelligence**
- Arabic-aware search keys and typo tolerance (unit + desktop); Arabic ↔ Latin spelling EXPERIMENTAL (off by
  default); title parser; Clean titles option; quality version grouping with a Versions menu; custom collections;
  sort & filter offered only when the data supports it; TMDB enrichment EXPERIMENTAL (off by default, user's key,
  never reached the real API here). Intro/credits skip NOT SUPPORTED (no source supplies markers).

**Round 6: premium visual system**
- Documented type/spacing/elevation scale without CSS variables, OLED black default, Midnight and High contrast
  themes, one focus style, 24 px text floor, contrast ≥ 4.5:1 by formula, Home spotlight with a slow idle
  crossfade, quality tags, next-episode actions, consistent empty/loading states. Unit + desktop; look on a TV panel
  DEVICE VALIDATION REQUIRED.

**Round 7: advanced Live TV and the Sports Center**
- Custom channel groups, live sorts, country/language and quality filters, station alternatives with merge modes
  and preferred quality, EPG matching with a country guard, guide refresh rules, M3U catch-up templates (default,
  append, shift, flussonic, xc) with a scheme allowlist, catch-up markers, Sports Center from the loaded guide. Unit
  + desktop; provider archives DEVICE VALIDATION REQUIRED. Manual per-channel guide override DEFERRED.

**Round 8: performance and the Health Center**
- Bounded local diagnostics recorder, Health Center (Sources, TV guide, Playback, App, Report) with one action per
  problem, sanitized report, compressed `.xml.gz` guides where DecompressionStream exists, start-latency tracking;
  faster normalize, O(1) LRU, per-category catalog records. Xtream per-category lazy loading investigated and
  DEFERRED.

**Round 9: personalization and local intelligence**
- "Because you watched", "More like this", recommended genres, Unfinished series, Up next, channel time by time of
  day ("Your channels now", "Most watched"), Reset recommendations, Private session. Local only, every pick carries
  its reason, hidden/adult/Kids rules applied. Unit + desktop.

**Round 10: companion feasibility and transfer codes**
- Feasibility (docs/COMPANION.md): a TV web app cannot be a server or discover phones; a direct phone link is NOT
  SUPPORTED, a local bridge (Android first) DEFERRED pending owner decisions. Built: transfer codes (checksummed
  Crockford base32, optional gzip on Chromium 80+), strict validation, merge into the current profile with Kids
  rules, windowed code screen, LTR code keyboard. Unit + desktop en/ar.

**Round 11: experimental features, feasibility first, and accessibility**
- Verdicts (docs/EXPERIMENTS.md): MultiView NOT SUPPORTED on webOS, DEFERRED on Tizen; recording NOT SUPPORTED on
  webOS, DEFERRED on Tizen; voice search NOT SUPPORTED in I.tv Search on webOS, DEFERRED on Tizen; "Surprise me"
  DEFERRED. Built: spoken focus live region with "Read focused item", Reduce motion (and prefers-reduced-motion where
  the engine knows it), dialog ARIA roles, `supportsAudioGuidance`, focus kept after background updates, High
  contrast ratios checked. Unit + desktop; TV screen readers DEVICE VALIDATION REQUIRED.

**Final whole-branch review (after round 11)**
- 18 fixes: webOS 3 start (TV-1), channel-number import speed (SEC-1), played version remembered (F1), Sports focus
  (F2), sticky offline flag (F3), restore applied at once (F4), saved version groups (TV-2), faster M3U parse
  (TV-3), alternatives job under the player (TV-4), sliced guide statistics (TV-5), lazy modules (TV-6), two RTL
  fixes, Arabic wording and four documentation fixes. Details: docs/LEDGER.md "Final whole-branch review".

## 3 Before/after feature matrix (main vs branch)

| Feature | main (rounds 1-3) | branch (rounds 4-11) |
| --- | --- | --- |
| M3U / Xtream / XMLTV sources, cache fallback | yes | yes; M3U parse faster |
| Compressed `.xml.gz` guides | no | yes on Chromium 80+ engines |
| Live TV, guide, zapping, preview reuse, channel list over video, guide corner window | yes | yes |
| Custom channel groups, live sorts, country / quality filters | no | yes |
| Station alternatives ("n sources", Switch source by quality) | backup URLs of exact duplicates only | evidence-based merging, three merge modes |
| Catch-up / live pause | Xtream archive only | Xtream + M3U catch-up templates (5 modes) |
| Sports Center, Sports on now row | no | yes (from the guide) |
| Movies / Series grids, detail, resume, next episode | yes | yes, plus sort & filter, quality tags, next-episode action |
| Search | Latin + basic Arabic normalization, "On TV" | + typo tolerance, Arabic variant folds, optional Arabic ↔ Latin |
| Quality versions as one card | no | yes, Versions menu, played version remembered |
| Custom collections | no | yes |
| TMDB metadata | artwork size rewriting only | optional enrichment with the user's key (off by default) |
| Recommendations | "Suggested for You" by category affinity | + Because you watched, More like this, genres, Up next, Unfinished, channels by time of day |
| Private session, reset recommendations | no | yes |
| Profiles, Kids, parental PIN | yes | yes |
| Moving data between TVs / profiles | settings backup code (settings only) | + transfer codes (favorites, lists, progress, collections, groups, numbers, settings) |
| Playback diagnostics, error classes | generic errors with retries | classified errors, `diag` events, offline wait, Stream info |
| Reconnect / start timeout settings | fixed | 3/5/8 attempts, 10-45 s |
| Subtitle look and timing | no | yes (timing HTML5 only) |
| Capability report | no | Settings > About |
| Health Center and diagnostic report | no | yes |
| Themes | one dark theme | OLED black, Midnight, High contrast |
| Home spotlight | no | yes |
| Reduce motion, Read focused item, dialog ARIA | no | yes |
| Lazy loading of rarely used screens | no | Health Center, transfer codes |
| Launcher name | I.tv | Zezo T.V |
| Unit test files / e2e scripts | 11 / 7 (6 suites + fixture server) | 33 / 22 (15 suites, 6 helpers, fixture server) |
| Starts on webOS 3 (ES5-strict duplicate key) | no: SyntaxError in i18n.js by review (TV-1), DEVICE VALIDATION REQUIRED | fixed; DEVICE VALIDATION REQUIRED |

## 4 Architecture changes

- **New core modules** (`js/core/`): `titles` (title parser, search keys, typo index), `tmdb` (optional
  enrichment), `channels` (alternatives, facets, sorts), `catchup` (M3U templates), `sports` (classification,
  sliced Collector), `featured` (spotlight), `chanstats` (channel minutes by time of day), `health` (recorder,
  StartTracker, GuideStatsJob, report), `transfer` (codes; lazy).
- **New player modules** (`js/player/`): `caps` (capability probe), `subs` (subtitle look, SRT → WebVTT). The engine
  gained `diag`, offline state, validated options, URL-list adoption on promotion, `navigator.onLine` resync.
- **New UI modules** (`js/ui/`): `a11y` (live-region announcer), `screen-health` (lazy), `screen-transfer` (lazy).
  `components` gained the text prompt with keyboard layouts (letters, key, code), chip rows, focus keeping by id,
  dialog roles.
- **App shell**: `app.need` lazy loader (plain `<script>` injection, retry after failure), `app.applyPrefs()` shared
  by settings restore and transfer import, idle jobs in slices that back off under the full-screen player (search
  word index, recommendation index, Sports collection, station alternatives, Health guide statistics), personal-row
  cache keyed by catalog, library revision, hidden set and time-of-day bucket.
- **Storage**: new per-profile keys (collections, channel groups, chstats, recs, played versions, new prefs) all with
  defaults; `itv.health` and `itv.tmdb` outside profiles; version groups saved next to the catalog cache with a
  signature (`vgroups`); old data keeps loading (prefs outside offered choices fall back to defaults).
- **Load order** in index.html: core → player → platform → ui → app; 34 files at start, 3 on first use.
  `test/lazy.test.js` checks each file loads exactly once.
- **Unchanged principles**: one player instance and one provider connection, stable ids without URLs or
  credentials, `textContent` for provider text, `U.safeUrl` for URLs, ES5 without a build step or dependencies.

## 5 Automated test evidence

Unit (run on 2026-12-15, Node 22.23.5):

```sh
npm run test:all
```

Result: `all 33 test files passed`; 176 node:test tests, 176 pass, 0 fail. Includes the ES5 scan (arrows, let/const,
template literals, Promise, fetch, Map/Set, `.includes`, `.find`, spread, `Object.assign` …; acorn ES5 parse when
installed; duplicate string keys always) and i18n en/ar parity. Main had 11 test files.

Desktop Chromium e2e (Playwright, fixture server `node test/e2e/serve.js /tmp/fx` on 127.0.0.1:8099, fixtures as in
test/e2e/README.md, `SHOTS=/tmp/shots`), final pass on 2026-12-15 after the final review fixes:

```sh
node test/e2e/walkthrough.js en|ar; node test/e2e/playback.js; node test/e2e/review-fixes.js; node test/e2e/council-r1.js
node test/e2e/<suite>.js en|ar   # suite = council-r2 council-r3 r4 r8 r5 r9 r7 r6 r10 r11 final
```

| Suites | Runs | Result |
| --- | --- | --- |
| walkthrough (en, ar), playback, review-fixes, council-r1 | 5 | all exit 0, no page errors |
| council-r2, council-r3, r4, r8, r5, r9, r7, r6, r10, r11, final (en and ar each) | 22 | all exit 0 |
| **Total: 15 suites** | **27** | **27 / 27 exit 0** |

During the final fix pass, r8 and r5 first failed because of that pass's own changes (r8 read guide counts that
TV-5 now computes later; r5 showed a quality-sorted grid could show the chosen FHD copy on top); the test waits for
the counts with unchanged assertions, and the code was corrected so quality sorts show the best copy. Helpers not
counted above: `r6-shots.js` (screenshots), `perf-dom.js`, `r6-perf.js`, `zap-perf.js` (timings).

Packaging check: `npm run package:webos` succeeded; the .ipk lists only app files (45 files: index.html, app.css,
37 JS files, 2 icons, sample playlist, LICENSE, appinfo.json, packageinfo.json), no tests, docs, `.git` or `node_modules`.

None of this is TV evidence.

## 6 Performance comparisons

Node 22 on the build server's CPU, `npm run bench` (synthetic playlists). Main: the saved main baseline
(`bench-before.txt`, 1k-50k) and main's code under the round 8 harness for 100k and cold restore. Branch: two fresh
runs (range). Noise between identical runs is about ±10-20 %.

| Entries | Metric | main | branch | Change |
| --- | --- | --- | --- | --- |
| 10k | M3U parse | 38.1 ms | 20.3-22.5 ms | faster |
| 50k | M3U parse | 121.6 ms | 71-81 ms | −33 to −42 % |
| 100k | M3U parse | 229.3 ms | 136-142 ms | −38 to −41 % |
| 50k | → items | 86.5 ms | 83.5 ms (one GC-spiked run 153.8) | on par |
| 100k | → items | 171.1 ms | 125-133 ms | faster |
| 50k | Catalog build | 105.8 ms | 117-127 ms | +11 to +20 % |
| 100k | Catalog build | 205.1 ms | 245-251 ms | +19 to +22 % |
| 50k | Search median Latin | 0.93 ms | 1.25-1.33 ms | ~+0.3 ms |
| 100k | Search median Latin / Arabic | 1.74 / 1.89 ms | 1.86-2.07 / 1.80-1.94 ms | on par |
| 50k | Cold restore | 130.7 ms | 134-178 ms | on par to +36 % (noisy) |
| 100k | Cold restore | 283.9 ms | 275-294 ms | on par |
| 100k | Saved catalog size | 18,681 KB | 19,709 KB | +5.5 % (parsed title fields) |
| 24k programmes | XMLTV parse | 101-108 ms | 107-115 ms | on par |

Branch-only workloads: duplicate-heavy catalog (one third extra versions) build 218-332 ms (50k) / 437-452 ms (100k);
its cold restore 178-234 → 106-133 ms (50k) and 297-375 → 200-264 ms (100k) with saved version groups (final TV-2);
recommendation index 200-346 ms whole, built in idle slices; Home personal rows 16-23 ms; alternatives 30 / 53-62 ms
for 15k / 30k live channels (idle slices, p99 step ≈0.2 ms); guide matching cold 46-55 / 95-99 ms at 50k / 100k;
typo search median 2.1 / 4.0 ms; channel-number import 3000-link chain on 20k channels 65 ms (was about 48 s).

Start-up payload: main 323,886 bytes / 23 app files; branch 700,171 bytes / 34 files at start + 66,633 bytes / 3
files on first use.

Desktop Chromium (from rounds 6-8, not re-run in the close-out): 50k entries warm start about 250 ms, DOM bounded
(Home 438, Settings 866 elements), key → frame medians 20-28 ms at CPU 1× and 6×; zap key handling ≈1 ms with the
deliberate 350 ms debounce. These are desktop numbers, not TV numbers; old TV CPUs are several times slower.

## 7 Security assessment

Confirmed findings fixed per review batch (each batch reviewed independently, fixes re-checked):

| Batch | Scope | Confirmed findings fixed |
| --- | --- | --- |
| A | Rounds 4 + 8 | 12 |
| B | Rounds 5 + 9 | 14 |
| C | Rounds 7 + 6 | 20 |
| D | Rounds 10 + 11 | 18 |
| Final | Whole branch, rounds 4-11 | 18 distinct (19 reported; F2 and UX-1 are one defect) |
| **Total** | | **82** |

Security- and privacy-relevant fixes among them: private session still asked TMDB and wrote its cache (B, F1);
catch-up templates skipped the stream-scheme allowlist (C, R7-CU-2: file:, data:, javascript: now refused);
imported settings checked by type only (D, now only offered values); transfer encode could produce codes the
decoder always refuses, and a lone surrogate could throw (D); channel-number import could freeze the app on a
crafted clash chain (final SEC-1, 48 s → 65 ms); Health Center report sanitization of every string and key (A).

Properties checked across the branch: provider text inserted with `textContent` only; URLs through `U.safeUrl`;
ids, logs, diagnostics, toasts and exports carry no stream URLs, logins or tokens (`U.redact`, `health.sanitize`,
tests assert the report holds no host, login, name or title); codes exclude sources, logins, PIN, TMDB key, health
data and artwork URLs; strict code validation including `__proto__`-style names and a gzip bomb cap; null-prototype
maps for provider category names; the lazy loader injects only fixed in-package paths.

Known residual risks (documented, unchanged): provider credentials are stored unencrypted in localStorage and the
IndexedDB catalog cache (no secure storage for TV web apps); the optional TMDB key is stored on the TV in plain
form; http providers are unencrypted on the network (flagged in the UI).

## 8 Platform compatibility matrix

Engine versions from docs/PLATFORMS.md (vendor pages). The app is ES5 and feature-detects everything newer;
"yes" means the code path is expected to be available, never that it was run on that TV. Every cell is DEVICE
VALIDATION REQUIRED.

| Feature (engine need) | webOS 3 (Chr 38) | webOS 4 (53) | webOS 5 (68) | webOS 6 (79) | webOS 22+ (87+) | Tizen 2017 (47) | 2018 (56) | 2019 (63) | 2020 (69) | 2021 (76) | 2022 (85) | 2023-2025 (94-120) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| App starts (ES5, no CSS variables; needs TV-1 fix) | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| Playback path | HTML5 | HTML5 | HTML5 | HTML5 | HTML5 | AVPlay | AVPlay | AVPlay | AVPlay | AVPlay | AVPlay | AVPlay |
| Subtitle timing (HTML5 cues) | yes | yes | yes | yes | yes | no (not offered) | no | no | no | no | no | no |
| `.xml.gz` guides (DecompressionStream, Chromium 80+) | no, skipped | no | no | no | yes | no | no | no | no | no | yes | yes |
| "Shorter code" gzip transfer codes (CompressionStream, 80+); reading Z codes needs DecompressionStream | no (plain codes) | no | no | no | yes | no | no | no | no | no | yes | yes |
| Follows TV prefers-reduced-motion (Chromium 74+); the app's own Reduce motion works everywhere | setting only | setting only | setting only | yes | yes | setting only | setting only | setting only | setting only | yes | yes | yes |
| Storage estimate in Health (navigator.storage, Chromium 61+) | approximation | approximation | yes | yes | yes | approximation | approximation | yes | yes | yes | yes | yes |
| Bidi isolation (`unicode-bidi: isolate`, 48+; `-webkit-isolate` before) | prefixed | yes | yes | yes | yes | prefixed | yes | yes | yes | yes | yes | yes |
| Xtream catch-up server time zone (`toLocaleString` timeZone; UTC fallback) | yes or UTC fallback | yes | yes | yes | yes | yes or UTC fallback | yes | yes | yes | yes | yes | yes |
| Magic Remote pointer | yes | yes | yes | yes | yes | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| Screen reader of the live region (Audio Guidance / Voice Guide) | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown | unknown |
| MultiView (second stream) | NOT SUPPORTED | NOT SUPPORTED | NOT SUPPORTED | NOT SUPPORTED | NOT SUPPORTED | no (needs Tizen 7.0) | no | no | no | no | no | DEFERRED (Tizen 7.0+) |
| Voice search in I.tv Search | NOT SUPPORTED | NOT SUPPORTED | NOT SUPPORTED | NOT SUPPORTED | NOT SUPPORTED | no | no | no | no | DEFERRED (6.0+) | DEFERRED | DEFERRED |
| Download report / code as a file | no (desktop browsers only) | no | no | no | no | no | no | no | no | no | no | no |

Notes: whether a given TV firmware exposes the detected APIs is unverified until checked (TEST-MATRIX R8-5, R8-6,
R10-3, R11-2). The TV-1 defect (duplicate key in strict mode) is a SyntaxError in ES5-strict engines; the final
review named webOS 3 / Chromium 38; FR-1 checks it.

## 9 Screenshots (browser preview only)

Folder `/mnt/project-files/itv/screens/` (34 PNG + README.md), taken with `test/e2e/r6-shots.js` in headless desktop
Chromium at 1920×1080 with synthetic fixture artwork during the round 6/7 review (2026-12-15). They predate rounds
10-11 and the final review, so the transfer-code screen, the accessibility rows and the final fixes are not shown.
They are not TV evidence.

| English | Arabic | Screen |
| --- | --- | --- |
| en-01-home.png | ar-01-home.png | Home |
| en-02-home-featured.png | ar-02-home-featured.png | Home with the spotlight |
| en-03-movies.png | ar-03-movies.png | Movies grid with quality tags |
| en-04-movie-detail.png | ar-04-movie-detail.png | Movie detail |
| en-05-series-detail.png | ar-05-series-detail.png | Series detail (seasons, episodes, Up next) |
| en-06-live.png | ar-06-live.png | Live TV |
| en-07-guide.png | ar-07-guide.png | TV guide |
| en-08-sports.png | ar-08-sports.png | Sports |
| en-09-search.png | ar-09-search.png | Search results |
| en-10-search-empty.png | ar-10-search-empty.png | Search, empty state |
| en-11-mylist.png | ar-11-mylist.png | My List |
| en-12-settings-display.png | ar-12-settings-display.png | Settings > Display |
| en-13-health.png | ar-13-health.png | Health Center |
| en-14-player-vod.png | ar-14-player-vod.png | Film player with controls and hints |
| en-15-player-live.png | ar-15-player-live.png | Live player with controls and hints |
| en-16-theme-midnight.png | ar-16-theme-midnight.png | Midnight theme |
| en-17-theme-contrast.png | ar-17-theme-contrast.png | High contrast theme |

## 10 Installation package status

| Package | Status | Details |
| --- | --- | --- |
| LG webOS `.ipk` | IMPLEMENTED AND VERIFIED (build only); install DEVICE VALIDATION REQUIRED | `npm install -g @webos-tools/cli` (worked, npm registry reachable); `npm run package:webos` → `dist/com.kemetralabs.itv_1.0.0_all.ipk`, **164,464 bytes**, sha256 `24995f6eadb48a096699a53305b7f4c5df95bc56309d54981bd237bbd8a242a0`; copied to `/mnt/project-files/itv/com.kemetralabs.itv_1.0.0_all.ipk` (replaces the older file of the same name). appinfo.json: id `com.kemetralabs.itv`, version 1.0.0, title "Zezo T.V". `ares-package` warned that `requiredACG` is not declared (matters for LG store submission only; unchanged). Version number and the `install-tv` script were not changed. |
| Samsung Tizen `.wgt` | BLOCKED | The tizen CLI is not installed here and signing needs a Samsung author + distributor certificate that includes the TV's DUID (owner action). `npm run package:tizen` staged `dist/tizen-app/` only. Signing is never bypassed. |

Not done: no installation on any TV, no launch, no playback on a TV.

## 11 Remaining real-device tests

docs/TEST-MATRIX.md is one table of **86 checks** (86 for LG webOS, 82 for Samsung Tizen), every one pending and
DEVICE VALIDATION REQUIRED: base app (31, rounds 1-3), R4 playback reliability (11), R5 smart library (6), R6 look
(4), R7 Live TV (7), R8 Health and performance (8), R9 personalization (5), R10 transfer codes (4), R11 accessibility
(4), final review (6). Highest value first: install (1), webOS 3 start (FR-1), cold start time (2, R8-4), HLS and TS
playback (7, 8), MP4/MKV (14, 15), AVPlay on Tizen in general, network loss (R4-1 to R4-3, FR-2), screen readers
(R11-1).

## 12 Blockers and deferred experiments

Blockers:
- Tizen signing (certificate with the TV's DUID; owner action) and no tizen CLI here.
- No LG or Samsung TV reachable from the build environment.
- External network mostly blocked: TMDB, real providers and real catch-up archives were never reached.

Deferred (with reasons in docs/LEDGER.md, docs/EXPERIMENTS.md, docs/COMPANION.md):
- MultiView on Tizen (Tizen 7.0+, second provider connection); local recording on Tizen (filesystem privilege,
  second connection); Tizen VoiceInteraction (privilege, 2021+); "Surprise me" (no free place without moving focus
  paths).
- Companion bridge (Android first) pending the owner's decision on sending logins.
- Xtream per-category lazy loading (needs a second catalog model; wait for TV measurements).
- Manual per-channel guide override; external subtitles on Tizen; local profiles beyond the current 6-profile
  model are not planned.
- Version bump to 2.0.0 (needs owner OK, together with the `install-tv` file name).
- Planned follow-up PRs: branding (logo, launcher icons, launch screen, backgrounds, in-app wordmark) and player
  controls (episodes panel, previous / next episode, jump to a time).

## 13 Exact owner actions required

1. Put the LG TV in Developer Mode (LG Content Store app, sign in, Dev Mode Status on, Key Server on), then on a
   computer on the same network:
   ```sh
   npm install -g @webos-tools/cli
   ares-setup-device                       # add a device named: tv (IP from the Developer Mode app, port 9922, user prisoner)
   ares-novacom --device tv --getkey       # passphrase shown on the TV
   ares-install --device tv /mnt/project-files/itv/com.kemetralabs.itv_1.0.0_all.ipk
   ares-launch --device tv com.kemetralabs.itv
   ```
   (or `npm run package:webos && npm run install-tv && npm run launch` from the repository).
2. Run docs/TEST-MATRIX.md on that TV, starting with 1, FR-1 (if a webOS 3 TV is available), 2, 7, 8, 14; write
   `pass` / `fail` with model, OS, firmware and date into each cell, and send failures back for fixing.
3. For Samsung: install Tizen Studio with the TV extensions and the Samsung Certificate Extension, create an author +
   distributor certificate profile that includes the TV's DUID, put the TV in Developer Mode (Apps, `12345`, your
   computer's IP, restart), then `ITV_TIZEN_PROFILE=<profile> npm run package:tizen` and
   `tizen install -n <file>.wgt -t <device>`; run the matrix's Tizen column.
4. Review and merge the rounds 4-11 PR (one PR, after independent review, as decided).
5. Decide on the 2.0.0 version bump (appinfo.json, tizen/config.xml, js/app.js and the `install-tv` file name).
6. Provide branding assets for the branding PR (logo, launcher icons 80×80 and 130×130, launch screen,
   backgrounds).
7. Optional: a TMDB key to try enrichment on the TV; a provider account with a real catch-up archive for R7-1 /
   R7-2.
8. Decide whether a phone companion may ever send provider logins (recommended: no, or a one-shot action confirmed
   on the TV with the PIN) before any bridge work starts.
