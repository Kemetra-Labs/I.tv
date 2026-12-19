# I.tv execution ledger (launcher name: Zezo T.V)

One page for whoever continues this work (a person or an agent). Update it with every batch.

_Last updated: 2026-12-18: real-TV playback fixes (R1: live Xtream on webOS, VOD stall timeout, buffering percentage). Before that, 2026-12-17: honest Top 10, poster halo, tonight's ticket, remote rhythm / chase scrolling. Before that, 2026-12-16: visual calibration screen + INFO panel (see "Visual calibration + INFO panel"), everyday Arabic (UX/UI council recommendation 3; see "Everyday Arabic" below). Before that, Arabic synopses from TMDB (films, series and episodes; see the Library capability row). Before that, poster progress bars (every started film, episode and series card shows how far it got; see the Library capability row). Before that, progressive catalog loading (live, then movies, then series; catalog build in time slices; see "Progressive catalog loading"). Before that, cinema mode (Red on detail pages and in films / episodes; see "Cinema mode"). Before that, 2026-12-15, branch `claude/project-thread-fcume5`: player controls (episodes panel, previous / next
episode, FF / RW steps, pause badge, Go to time; see "Player controls"), after Zezo T.V branding (logo, icons, splash, launch
intro, backdrops; see "Branding") and the close-out of rounds 4-11. Package id and repository stay `com.kemetralabs.itv`, version 1.0.0. The full
round 4-11 report is [docs/REPORT-R4-R11.md](REPORT-R4-R11.md); the real-device checklist is
[docs/TEST-MATRIX.md](TEST-MATRIX.md). Nothing in this ledger has been observed on a television._

Also 2026-12-16: live Home background (last channel behind Home, off by default; see "Live Home background"), after experimental voice search. Also 2026-12-16: Home artwork background (the focused title's backdrop behind the whole Home screen, dimmed, on by default; see "Home artwork background").

The top half of this file is current: architecture, the one capability table, the final review, performance,
limitations, blockers, owner actions and next tasks. The "History" half below keeps each round's notes as written
at the time (stale statements there are marked); where the two differ, the top half wins.



Also 2026-12-17: Android CI repair (`Ui.res` now maps `Msg.SECRET_BLOCKED`), a TV app CI workflow (`.github/workflows/tv-app.yml`), a Node guard for Msg/string parity, and the lane status page [docs/EVOLUTION.md](EVOLUTION.md). Unit-verified locally; CI and devices pending.

Also 2026-12-17: Subscription Center (lane C2). Settings > Subscriptions (last section) shows, per source, only what the source itself reports at its last check: Xtream status, end date with days left, connection limit, connections in use (a labelled snapshot), last checked time and the last problem with fixed safe guidance. A field the source did not send, a value it sent that cannot be read, and every M3U detail read "Not provided by this source"; nothing is estimated, there is no billing, and no address, link or login is stored or shown. It adds no request: the refresh's one account answer is recorded (`normalizeAuth` gained `has` flags to tell a missing field from a zero; an expired or disabled account now keeps its fields on the error). Optional local expiry reminder (Settings, on by default, per profile): one short message per source, end date and stage (7, 3, 1 day, ended), the most urgent per refresh, never in a Kids profile or over the player, never from an unset, skewed or set-back clock or an answer older than a week. Editing a source stays behind the existing PIN guard. IMPLEMENTED AND VERIFIED (unit, `test/subscription.test.js`); DEVICE VALIDATION REQUIRED (TEST-MATRIX SUB-1).

Also 2026-12-17: content identity and catalog evolution (lane G1). Audit in [docs/IDENTITY-AUDIT.md](IDENTITY-AUDIT.md) (every fact with file:line). Proved gaps: saved favorites / My List / watched hold only an id and a time, so a provider that renumbers ids, a source removed and added again (new random source id), or an M3U rename orphans them silently; an Xtream list or category request that fails replaced the saved catalog (titles vanished, or every title became "Uncategorized" and category-name rules such as the adult filter stopped matching). Implemented, smallest and backward compatible: `js/core/identity.js` keeps a bounded per-profile sidecar (`ident`: kind, source id, title key, provider TMDB id, quality / language tags, live tvg-id + normalized name, episode series + season + episode, last-seen time; no URL, no login; the title key IS the normalized title text, kept on this TV only and cleared with the watch history) and, after a WHOLE network refresh only, moves saved entries (favorites, My List, watched, progress, history, collections, channel groups, own numbers, chosen versions) to a new id only on exact unique evidence: same TMDB id, or same base title AND year (never a name alone), same quality and language, unique inside the saved source (or across sources that answered whole when the saved source was removed), allowed for the profile (hidden / adult / Kids rules); a live channel needs the same tvg-id, quality AND normalized name; a target with its own progress, watched mark or channel number is never overwritten and two orphans on one target both stay; a reused id moves only state not newer than the record's last-seen time (a corrected TMDB id on the same title only refreshes the record); an orphan unmatched for an unchanged catalog is not searched again. Remakes (another year or TMDB id), ambiguous matches, a vanished HD copy against a listed SD copy, a failed / partial / cached source or kind never move anything; nothing is ever deleted; one profile never touches another. Episodes re-link by season + episode number when unique and the target is free. `sources.loadAll` keeps the saved copy of an Xtream kind whose list failed or lost its categories (at most 3 refreshes in a row, `status.carried`), only when the saved copy's fingerprint (hash of type + server host + user) matches the source now (an edited source never shows the old server's titles; Settings > edit drops the copy when the server or user changes). Transfer codes unchanged (format 1; the sidecar is not carried). No UI text and no toast added. IMPLEMENTED AND VERIFIED (unit, `test/identity.test.js`, 30 tests incl. the review regressions (TMDB correction, id reuse with newer state, live name, occupied / shared targets, atomic apply, privacy clearing, unmatched memory, fingerprint) and URL rotation, id churn, same-name remakes, two providers, episode numbering, partial refresh, legacy data, transfer compatibility, 100k catalog timing); DEVICE VALIDATION REQUIRED (TEST-MATRIX ID-1). DEFERRED (contracts in the audit): UI sign of a carried kind, backfill churn beyond 1,500 ids, M3U id collisions (same name without year, 32-bit hash), M3U series named alike, source mapping for transfer between TVs, a Health line / warning for unresolved titles. Not covered: data saved before an id change that has no recorded evidence is never guessed; M3U spelling changes without a tvg-id or year stay unresolved; a source whose every refresh fails the same way keeps its saved kind for 3 refreshes only.

Also 2026-12-17: Smart EPG repair (lane C3). The automatic guide matching (`js/core/xmltv.js`: tvg-id, then names with tags stripped, Arabic folding, never across countries) is unchanged and remains the default and the fallback. New and opt-in: Live TV > Sort & filter > Guide match on the focused channel lets the viewer search the guide's channels by display name, preview what the guide really holds for one (now / next, or that it has no programmes; nothing is invented) and only then use it; undo, back to automatic matching and reset all are always offered, and each action shows one toast (a test drives the real screen code). Pure logic in `js/core/epgmap.js`; stored per profile under the Library key `epgmap` (in `PROFILE_KEYS`, cleaned on load, bounded to 300, written at once, keys prefixed so `__proto__` is just data): guide channel id and name, the channel's source id and a hash of its source's host, a short title for Health, a time; never an address, login or programme. A match applies only while its guide channel is still in the guide with the name it had and with programmes, and its source still points at the same host; otherwise the channel uses the automatic match and Health Center > Guide lists it (removed from the guide, renamed - not applied until kept, no programmes, other provider, channel gone). Only a live channel the app allows can be matched (hidden, adult, Kids-blocked and Kids profiles never see the entry; no gate means refused); adult-named guide channels and adult programmes are not offered or previewed while adult is hidden. The guide download keeps the programmes of chosen guide channels (the saved guide only held channels the automatic matching wanted) and a saved copy made without them is refetched once. IMPLEMENTED AND VERIFIED (unit, `test/epgmap.test.js`); DEVICE VALIDATION REQUIRED (TEST-MATRIX EPG-1). Not covered: a guide channel cannot be tied to a provider (every source's guide links are merged into one guide); matches are not in transfer codes or the companion; merged duplicates and HD / SD alternates do not inherit a match.

Also 2026-12-17: context-aware viewing preferences (lane H1). The viewer can remember the audio language, the subtitle language (or Off) and the picture aspect for one series (all its episodes) or one live channel, from the player's Audio / Subtitles / Picture menus, and reset them to the profile defaults. Tracks are matched by language, role and codec, never by number; a stream without a fitting track keeps the profile defaults; a manual choice in the current play always wins; nothing is stored in a private session; per profile, 200 entries, hashed ids only (`js/core/trackprefs.js`, Library `tprefs`). Not migrated by the G1 id re-linking (a changed series or channel id loses its remembered choice). AVPlay reports no track role, so audio description is only distinguished on HTML5. IMPLEMENTED AND VERIFIED (unit, `test/trackprefs.test.js`, including the real player screen against a stubbed engine); native AVPlay / HTML5 track behaviour DEVICE VALIDATION REQUIRED (TEST-MATRIX TP-1). Intro / recap skip stays NOT SUPPORTED / DEFERRED (no reliable markers).

Also 2026-12-17: playback seek ergonomics and recovery (lane H2). Audit first (docs/EVOLUTION.md H2 lists what already existed and what was fixed); the ledger section below has the details. Real defects fixed: a held skip key showed "+0 s", a forward skip near the end jumped backwards, the engine accepted NaN / out-of-range / not-loaded seeks, a skip pending across a source switch or an error fired on the next load, the last progress was lost when the TV was waiting for the network or after a failure and when the app exited, switched profile or slept out (flush before stop), and error messages could not name an ended subscription or an unknown class. New pure `js/core/playerr.js` and two messages (EN + AR). IMPLEMENTED AND VERIFIED (unit, `test/playback-h2.test.js`, `test/playerr.test.js`); native behaviour DEVICE VALIDATION REQUIRED (TEST-MATRIX PB-1). Known limits: a skip or Go to time requested while the stream is still loading, retrying or offline is dropped (a pending skip is also dropped by an automatic quality step); an error on a play with an ended account report shows the ended-subscription message instead of the attempts cap. Intro / recap / credits skip stays NOT SUPPORTED / DEFERRED.

Also 2026-12-17: My Entertainment Insights (lane E2). An optional, off-by-default, per-profile view of the viewing this TV really observed: minutes in the last 7 days, and the last 7 complete days against the 7 before, per-day minutes, favorite genres, most watched channels and titles, and films / episodes finished (Settings > Personal > My Entertainment Insights, the last row, shown even when off). Collected only from the engine's own playback ticks (never pause, buffering, previews, the Home background, private sessions, hidden or adult content), kept as a bounded local daily-bucket sidecar for 60 days, labelled with when counting began, never exported, transferred, shared or shown anywhere else. IMPLEMENTED AND VERIFIED (unit); DEVICE VALIDATION REQUIRED (INS-1). See the section "My Entertainment Insights" below.

Also 2026-12-18: real-TV playback fixes (R1), from Ahmed's own LG TV (webOS HTML5 video). Series stopped often (Health: 16 buffering events, 8 reconnects from the 25 s stall timer; resume after a reconnect worked) and live Xtream `.ts` channels failed as "unsupported". Fixed in code: Auto live format (HLS on webOS) with one sequential fallback from `.ts` to the same channel's `.m3u8`, a separate 12 s VOD stall timeout, and a buffering indicator with a percentage. Nothing was run on a TV; device gates are TEST-MATRIX TV-PB-2. See "Real-TV playback fixes (R1)" at the end of this ledger.
Also 2026-12-18: security and release-confidence review (lane L4, read-only, whole tree and all history). No secret, signing material, personal data or real provider address is committed (203 commits and every branch scanned); the three workflows are least-privilege, SHA-pinned, secret-free and never run fork code with secrets; the app contacts only user-entered provider hosts, the optional TMDB host and the anonymous GitHub release check; no telemetry. Hardening applied: signing-material and secret patterns in both `.gitignore` files, `npm run serve` bound to 127.0.0.1, `persist-credentials: false` on the two remaining checkouts, and `U.redact` now masks every key-like query name (`api_key`, `apikey`, `access_token`, `client_secret`), `test/util.test.js`. Recorded, not changed: no CSP meta tag on webOS (the Tizen manifest has one; adding it needs a device check of AVPlay and `webapis.js` first), the parental PIN is a 32-bit hash for a family lock and is not a security boundary (rate-limited, never exported), the legacy `npm run package` script is superseded by `package:webos`, and credentials are stored in localStorage on the TV as the form says.
Also 2026-12-18: three smaller findings from the same TV. (1) The guide failed with the Health cause "other": `loadEpg` left `info.error` empty, so Health showed nothing useful. It now says `not_found` / `forbidden` / `http` / `network` (the first fetch error), `epg_gz_skipped` (only compressed guides that this TV cannot read) or `no_programmes` (downloaded, but nothing for a channel of this catalog); `test/gz.test.js`. (2) `releases/latest` answering 404 is the update check working as designed (no release is published, the check stays silent); no change. (3) Logo 404 / 429 / certificate errors come from the provider's image host; artwork already loads through one queue with 6 in flight and a failed logo keeps its placeholder, so no change is justified without evidence that the app causes the 429s (device check: the Health report would show the host load).

Also 2026-12-17: quality lab, fault injection and fuzzing (lane L1). `test/fuzz-l1.test.js` (29 Node tests, about 2 s, seeded and bounded, no random CI run) feeds hostile input to M3U, XMLTV, the Xtream normalizers and `loadCatalog` (scripted faulty provider), title parsing and `titleKey`, transfer codes, the companion wire protocol (JS side) and Library load, and checks: no throw, a time budget per input, no prototype pollution, no login in redacted text, typed and finite output. Defects it found and the smallest fixes (valid input behaves as before): XMLTV quadratic scan on an opening tag without its closing tag (bounded tag length: an opening tag longer than 1024 characters is dropped, which no real guide produces; scan stops at the last closing tag); XMLTV ids that are Object.prototype member names (skipped; guide lookups use own-property checks); a negative-length programme (default length); Xtream hostile JSON (`hasOwnProperty` / `toString` keys, null EPG rows, reserved category ids, unbounded status error code); `Health.sanitizeDeep` and `U.extend` `__proto__` keys; quadratic `titles.parse` on huge titles (over 600 characters is left as written; the titles cache version is unchanged, so already-cached parses stay until the next refresh); Library load of wrong-typed or bad saved data (each container keeps its valid entries, wrong-typed settings fall back to their default) and a refused (quota) write now stays dirty for the next flush; `Catalog.get` of Object.prototype member names; an empty M3U channel name; and a wall-clock time bomb in `test/epgmap.test.js`. Full list and the open items (a half-written `pinHash` reads as no PIN; `info.status` unbounded) in [docs/EVOLUTION.md](EVOLUTION.md) (L row). No defect found in transfer codes, the companion wire protocol or redaction. IMPLEMENTED AND VERIFIED (unit); no device behaviour changed.

Also 2026-12-17: source learning (lane C1). Live backups that worked on this TV are tried first; the chosen source never moves, nothing is probed, hashed keys only, per profile, off in private sessions, Settings toggle and reset. IMPLEMENTED AND VERIFIED (unit, `test/streamlearn.test.js`); DEVICE VALIDATION REQUIRED (TEST-MATRIX SL-1).

Also 2026-12-16: oldest-platform gate. The ES5 guard (`test/es5.test.js`) no longer depends on acorn being installed: a dependency-free scan (post-ES5 syntax/APIs plus duplicate object keys in every `js/` file, self-tested on synthetic snippets) always runs, acorn remains an extra full ES5 parse when present, and `npm test` now runs the whole suite (`node test/run.js`) instead of one parser file. `appinfo.json` gained `handlesRelaunch: true`, without which webOS never delivers the `webOSRelaunch` event `js/platform.js` listens for, so relaunch-from-launcher was dead; `test/platform.test.js` pins the field and the handler. IMPLEMENTED AND VERIFIED (unit); relaunch on a real LG TV and start on webOS 3 remain DEVICE VALIDATION REQUIRED (TEST-MATRIX rows 26 and FR-1).

Also 2026-12-16: companion secret text locked out (council security fix). The phone link is signed, not
encrypted, so a password typed on the phone crossed the Wi-Fi in clear and the TV's confirmation came after
it had arrived. Now the phone refuses to send text into a field the TV reports as `password`, and the TV
refuses defensively (`secret_blocked`, toast in en + ar, nothing typed, no Allow path). Secret means the
source password, the username, the M3U / EPG links (they commonly carry the login inside the link) and
secret prompts such as the TMDB key; keys other than BACK are refused on a secret field too, so a secret
cannot be spelled out on the TV keyboard. Still working from the phone: keys, search, play, favorites,
My List, and text into non-secret fields (search, names, the source name and server address, the transfer
code, the companion address). Full encryption is deferred until after the real-device gate, as a designed
session-key scheme. DEVICE VALIDATION REQUIRED (TEST-MATRIX CP-10).

Also 2026-12-17: one-decision hero (creative council idea 2; see "One-decision hero" at the end
of this file). Home's spotlight proposes one title with a written reason, a big Play and two named
"Or this?" alternatives when an honest signal exists (reminder or favorite-channel programme soon,
almost finished, next/new episode, continue watching), graded by the pure `js/core/decision.js`
with a declared priority; no signal keeps the plain spotlight, and nothing rotates while the hero
has the focus. IMPLEMENTED AND VERIFIED (unit, `test/decision.test.js`); the card on a real panel
and whether the decision is trusted are DEVICE VALIDATION REQUIRED (TEST-MATRIX DH-1).

Also 2026-12-16: visual freeze and drift guards (UX/UI council recommendations 4-5; see "Visual
freeze" below). The three 22 px texts are at the 24 px floor, amber #ffb347 means favorite or next
episode only, the focus exceptions carry the one 4 px ring, Arabic letter-spacing is reset, safe
edges are 40 px top / 44 px bottom, Large-text and High-contrast coverage is widened, and
`test/visual-freeze.test.js` guards all of it. IMPLEMENTED AND VERIFIED (unit); the look on a TV
panel and the reference screenshot set remain DEVICE VALIDATION REQUIRED (TEST-MATRIX VG-1).

## Objective

Turn I.tv from a one-screen webOS channel list into a reliable, remote-first personal entertainment
app for LG webOS and Samsung Tizen: live TV with a guide, movies, series, Continue Watching, English
and Arabic, from user-provided M3U / Xtream / XMLTV sources. Lean: ES5, no build step, no
dependencies, no backend.

## Status words

Every status in these docs is one of seven: **IMPLEMENTED AND VERIFIED** (always with where: unit, Node, desktop
Chromium; never a TV unless a TV is named), **IMPLEMENTED** (built, not verified beyond code review),
**PARTIALLY IMPLEMENTED**, **EXPERIMENTAL** (shipped off by default behind a setting), **DEFERRED**,
**NOT SUPPORTED** (the platform does not allow it) and **BLOCKED**. **DEVICE VALIDATION REQUIRED** is added to
anything no TV has confirmed, which today is everything. Words such as FIXED, CHECKED, CHANGED or MEASURED are not
statuses (final review DOC-2).

## Architecture (as built, through round 11)

```
index.html ─ scripts in order: core → player → platform → ui → app
             35 app files load at start (708,406 bytes with brand.js); 3 load on first use (66,633 bytes, see "Lazy modules")
js/core/   util · xtream (API client + normalizers) · xmltv (parser, Guide, EPG matching, refresh rules)
           titles    (R5) title parser (year, quality, codec, HDR, language tags), Arabic search keys, typo index
           featured  (R6) Home spotlight picks
           top10     honest Top 10: cleaned provider ratings nominate <=30, TMDB verifies (vote_count >= 5), one source ranks or the row hides
           channels  (R7) station alternatives (AltJob), country/quality facets, live sorts, "+N" timeshift tags
           catchup   (R7) M3U catch-up templates (default/append/shift/flussonic/xc), scheme allowlist
           sports    (R7) Sports Center classification and the sliced Collector
           catalog   items, stable ids, topics, search, version groups (R5), facets, saved vgroups (final TV-2)
           chanstats (R9) channel minutes by time of day, decayed
           library   progress, favorites, watchlist, history, prefs + choice lists (prefOk), collections (R5),
                     channel groups (R7), private session (R9), played version per group (final F1)
           recommend (R9) Because you watched, More like this, genres, Up next; index built in idle slices
           sources   validation, loading, cache fallback, EPG, gzip guides (R8)
           tmdb      (R5) optional enrichment client (EXPERIMENTAL, off by default; user's own key)
           health    (R8) diagnostics recorder, StartTracker, GuideStatsJob (final TV-5), sanitized report
           voice     EXPERIMENTAL voice search: Web Speech feature detection + one-press sessions (off by default)
           transfer  (R10, lazy) transfer codes: encode/decode/validate/merge
           playctl   (player controls PR) FF/RW skip ramp, Go to time fields and checks, previous/next episode
           focusview (focus stays visible) which slice of an overflowing button row / column is drawn (pure logic)
           cinema    (cinema mode) Red-key eligibility, OSD timings and the class token (pure logic)
           ticket    (tonight's ticket) detail-page commitment rows: finish clock, remaining, estimate honesty (pure logic)
           autoq     (auto quality) step-down / climb-back decisions over known-quality copies (pure logic)
           homebg    (live Home background) adopt / start / hand-over / stop decisions over the one engine
           homeart   (Home artwork background) which picture, settle-then-load timing, live suspension
           decision  (one-decision hero) declared priority over honest signals only (pure logic)
           posterdoor ("the poster opens the door") shared-element card -> detail FLIP geometry + gates (pure logic)
           posterhalo (poster halo) modern-only glow behind the focused card: settle, crossfade, guards
js/m3u.js       M3U parser (HLS-manifest detection, catch-up attributes behind one cheap test: final TV-3)
js/storage.js   Store (localStorage JSON) + Cache (IndexedDB, memory fallback)
js/player/ engine (state machine, retries, offline wait, diag events, suspend/restore) · subs (R4: subtitle look,
           SRT → WebVTT) · html5 adapter (webOS/browser) · avplay adapter (Tizen, DEVICE VALIDATION REQUIRED) ·
           caps (R4: capability probe shown in Settings > About)
js/platform.js  keys per platform, Tizen key registration, exit, lifecycle, network events, adapter choice
js/ui/     i18n (en/ar, plural forms) · dom · a11y (R11: live-region announcer) · brand (Zezo T.V logo images,
           launch intro) · components (Rows, Grid, VList,
           Buttons, Keyboard incl. code/key layouts, prompt, menu, dialogs with ARIA) · screens-browse (Home,
           Movies, Series, Search, My List, Sports, similar) · screen-detail · screen-live · screen-player ·
           screen-settings · screen-profiles · screen-health (R8, lazy) · screen-transfer (R10, lazy) ·
           poster-door (the poster-door overlay: capture, flight, Back reversal, interruption)
js/app.js  shell: navigation stack, nav rail, key dispatch, data loading, playback glue, lazy loader `app.need`,
           `app.applyPrefs()` (final F4), idle jobs (search index, rec index, Sports, alternatives, guide stats),
           upkeep (background refresh)
```

**Lazy modules (final review TV-6).** `js/core/transfer.js` + `js/ui/screen-transfer.js` and
`js/ui/screen-health.js` are injected as plain `<script>` tags the first time their screen opens (`app.need`, a
failed load can be retried, `common.loadFailed` toast). `test/lazy.test.js` checks that every file in `js/` is
loaded exactly once, either from index.html or from the lazy table. `tmdb.js` stays eager (used synchronously).

**Idle jobs.** Word index (R5), recommendation index (R9), Sports collection (R6/R7), station alternatives (R7) and
Health guide statistics (final TV-5) run in small slices after a catalog or guide load and back off while the
full-screen player is on top; a screen that needs a result now finishes the job at once.

Decisions (unchanged since round 1 unless noted):
- **Stable ids** never contain URLs or credentials: Xtream `source:kind:streamId`; M3U
  `source:kind:hash(tvg-id + normalized name [+ group])`. Sources get a random id at creation. Round 5 search keys
  are a separate field (`_s`); ids are pinned by tests recorded from the older code.
- **One player instance** for preview, full screen and the guide's corner window (no second provider connection).
  Station alternatives and backup URLs are tried one after another, never together.
- **Windowed rendering** everywhere (rows, grids, lists, the transfer code panel): DOM stays ~560-870 nodes at 50k
  items.
- **Writes batched**: progress persists every 15 s of playback (engine) and at most every 10 s (store), plus on
  pause, stop, exit and app suspension; Health writes batched every 5 s.
- **Local only**: no accounts, analytics, cloud or AI. Recommendations carry their reason. TMDB is the only
  optional network call besides the user's providers, off by default.
- **Storage stays backward compatible**: every new key has a default; old prefs outside the offered choices fall
  back to defaults (`library.prefOk`).
- Series in M3U are grouped only from explicit `SxxEyy` titles; versions are grouped only on evidence (same base and
  year, or the same TMDB id); stations merge only on evidence (strict mode by default).

## Capability status (current, through round 11)

Evidence key: "unit" = Node tests under `test/`; "desktop" = Playwright in desktop Chromium with WebM/MP4 fixtures
(`test/e2e/`). Desktop Chromium plays no HLS/TS, so no row is evidence of TV playback.

| Area | Capability | Status | Evidence |
| --- | --- | --- | --- |
| Sources | M3U / M3U8 parsing, malformed entries, HLS-manifest detection | IMPLEMENTED AND VERIFIED (unit) | test/m3u*.test.js |
| Sources | Xtream auth, live/VOD/series catalogs, series info, short EPG, partial providers, progressive live → movies → series load | IMPLEMENTED AND VERIFIED (unit, synthetic responses); no real provider tested | test/xtream.test.js |
| Sources | XMLTV guide: parse, time zones, now/next, name fallback, window filter, refresh rules | IMPLEMENTED AND VERIFIED (unit) | test/xmltv.test.js |
| Sources | Compressed guides (.xml.gz) via DecompressionStream | IMPLEMENTED AND VERIFIED (unit, desktop); on TVs only Chromium 80+ engines (webOS 22+, Tizen 2022+), DEVICE VALIDATION REQUIRED | test/gz.test.js, r8.js; older engines skip and the Health Center says so |
| Sources | Multiple sources, isolation, cache fallback, background refresh (upkeep) | IMPLEMENTED AND VERIFIED (unit) for loading and fallback; upkeep timing IMPLEMENTED, DEVICE VALIDATION REQUIRED | test/sources.test.js |
| Sources | Xtream per-category lazy loading | DEFERRED (round 8 investigation, see history) | |
| Library | Stable ids, dedup with backup URLs, topics, search, sort | IMPLEMENTED AND VERIFIED (unit) | test/catalog.test.js |
| Library | Favorites, watchlist, history, hidden categories, Hide adult (categories and per-title flag) | IMPLEMENTED AND VERIFIED (unit, desktop) | test/library.test.js, test/catalog.test.js |
| Library | Continue Watching, resume, restart persistence, watched status, series progression, next-episode countdown | IMPLEMENTED AND VERIFIED (unit, desktop) | test/e2e/playback.js |
| Library | Poster progress bars: every card of a started film or episode shows its ratio (Home rows, My List, Continue Watching, Movies / Series grids, Search), a series card reads its most recently started episode, an exact-version card reads the played version; no bar when unstarted or finished; dark track with a light outline, fill from the reading start in Arabic | IMPLEMENTED AND VERIFIED (unit); look on a TV panel DEVICE VALIDATION REQUIRED | test/poster-progress.test.js; TEST-MATRIX PP-1 |
| Library (R5) | Arabic-aware search folds, typo tolerance | IMPLEMENTED AND VERIFIED (unit, desktop); speed on TV DEVICE VALIDATION REQUIRED | test/titles.test.js, r5.js |
| Library (R5) | Arabic ↔ Latin spelling match | EXPERIMENTAL (off by default); IMPLEMENTED AND VERIFIED (unit, desktop) | r5.js |
| Library (R5) | Title parser; Clean titles option (off by default) | IMPLEMENTED AND VERIFIED (unit) / IMPLEMENTED (option) | test/titles.test.js |
| Library (R5) | Quality version grouping, Versions menu, played version becomes the card (final F1), saved groups on cold start (final TV-2) | IMPLEMENTED AND VERIFIED (unit, desktop) | catalog-r5, library-r5, r5.js, final.js |
| Library (R5) | Custom collections | IMPLEMENTED AND VERIFIED (unit, desktop) | r5.js |
| Library (R5) | Sort and filter in Movies / Series (only options the data supports), plus the live lens bar above the grid (genre / decade / language / quality / rating 7+ / duration / new / unwatched chips, OK cycles, lenses combine, live count, Back removes the last lens; a lens with too little data is not offered) | IMPLEMENTED AND VERIFIED (unit); look and keys on a TV DEVICE VALIDATION REQUIRED | r5.js; test/lens-bar.test.js; TEST-MATRIX LENS-1 to LENS-3 |
| Library (R5) | TMDB enrichment with the user's key | EXPERIMENTAL (off by default); IMPLEMENTED AND VERIFIED (unit, desktop with a stubbed API); real API never reached here, DEVICE VALIDATION REQUIRED | test/tmdb.test.js |
| Library | Arabic synopses: in an Arabic UI, a TMDB overview that really is Arabic (language=ar) is shown instead of the provider's English plot for films and series (detail page and Home hero), and episode plots are fetched one season at a time (tv/{id}/season/{n}, 350 ms settle, one request per season viewed) into ep.plotAr; the provider plot is never overwritten and stays when TMDB has no Arabic overview (no machine translation invented), an English UI is unchanged, answers are cached per language (no-Arabic season answers only 7 days), private sessions use the cache only. Needs TMDB on with the user's own key (off by default); without a key nothing changes | IMPLEMENTED AND VERIFIED (unit, stubbed API); real Arabic overviews on a TV DEVICE VALIDATION REQUIRED | test/tmdb.test.js; TEST-MATRIX R5-7 |
| Library (R5) | Intro / recap / credits skip | NOT SUPPORTED / DEFERRED (no source supplies reliable markers; lane H1 did not add one) | round 5 notes; docs/EVOLUTION.md H1 |
| Player (H1) | Remembered audio language, subtitle language / Off and aspect per series and per live channel; Reset to profile defaults | IMPLEMENTED AND VERIFIED (unit, real player screen with a stubbed engine); native track behaviour on AVPlay / HTML5 DEVICE VALIDATION REQUIRED | test/trackprefs.test.js; TEST-MATRIX TP-1 |
| Player (H2) | Seek and skip polish, Go to time, error classification with evidence, progress and resume robustness | IMPLEMENTED AND VERIFIED (unit, real engine and player screen on a fake clock); native AVPlay / HTML5 seek and error reporting DEVICE VALIDATION REQUIRED | test/playback-h2.test.js, test/playerr.test.js; TEST-MATRIX PB-1 |
| Player (R1) | Real-TV playback fixes: live Xtream on webOS (Auto format = HLS, one fallback from `.ts` to `.m3u8`, per-TV memory), separate VOD stall timeout (12 s), buffering percentage in the player | IMPLEMENTED AND VERIFIED (unit, real engine and player screen on a fake clock); behaviour on the TV DEVICE VALIDATION REQUIRED (TV-PB-2) | docs/EVOLUTION.md R1; section below |
| Library (H2) | Intro / recap / credits skip | STILL NOT SUPPORTED / DEFERRED (no guessed offsets, no fingerprinting) | docs/EVOLUTION.md H2 |
| Personal (E2) | My Entertainment Insights: observed viewing minutes (last 7 days, and the 7 complete days to yesterday vs the 7 before, per day), favorite genres, most watched channels and titles, finished films / episodes; opt-in, per profile, Delete and off controls, 60-day retention, coverage-labelled | IMPLEMENTED AND VERIFIED (unit, real screen on a fake DOM and clock); counting accuracy on AVPlay / HTML5 and live time events DEVICE VALIDATION REQUIRED | test/insights.test.js, test/insights-screen.test.js, TEST-MATRIX INS-1 |
| Smart sports (I1) | My teams & programmes: names the viewer follows (team, league, programme) found in the guide already loaded, a personal today / tomorrow list (now, up next, later) on channels playable now, confidence labels, Not sure list, corrections, reminder once per programme, Watch now through the ordinary player; plus the Sports Center DST day fix | IMPLEMENTED AND VERIFIED (unit, real screen on a fake DOM and clock, DST zones); behaviour on a TV with a real guide DEVICE VALIDATION REQUIRED | test/sports-guide.test.js, test/sports-guide-screen.test.js; TEST-MATRIX SP-2; docs/EVOLUTION.md I1 |
| Personal (R9) | Because you watched, More like this, recommended genres, Unfinished series, Up next | IMPLEMENTED AND VERIFIED (unit, desktop); Xtream lazy episode lists Node only | recommend-r9, r9.js |
| Home | Honest Top 10 (council idea 7): huge outlined rank numerals + posters after Suggested for You, ranked by ONE named source. Candidates are cleaned provider ratings only (finite, in (0,10], known year, poster; one per version group and per provider TMDB id; adult-flagged, adult-named, hidden, Kids-blocked and unavailable titles never enter). With the user's TMDB key at most 30 candidates verify in the background (4 lookups in flight, cached answers free, private session cache-only); ten or more with vote_count >= 5 re-rank the row by TMDB alone and relabel it, otherwise the provider row stands unmixed and labelled provider. Fewer than ten eligible titles (M3U, a provider without ratings): no row, no invented stars. Hideable in Settings > Home rows like every row; the 200 px numeral is the one declared display exception in the css header | IMPLEMENTED AND VERIFIED (unit); look, numeral legibility and TMDB re-rank on a TV DEVICE VALIDATION REQUIRED | test/top10.test.js; TEST-MATRIX T10-1 |
| Personal (R9) | Channel time by time of day, "Your channels now", Most watched | IMPLEMENTED AND VERIFIED (unit, desktop) | chanstats.test.js, r9.js |
| Personal (R9) | Private session, Reset recommendations | IMPLEMENTED AND VERIFIED (unit, desktop) | r9.js |
| Personal | Local recommendations (category affinity, "Suggested for You") | IMPLEMENTED AND VERIFIED (unit) | round 1-3 |
| Personal (R3) | Profiles (up to 6), Kids profile, TV-wide parental PIN | IMPLEMENTED AND VERIFIED (unit, desktop) | council-r3.js |
| Personal (R10) | Transfer codes between TVs and profiles (no network) | IMPLEMENTED AND VERIFIED (unit, desktop en + ar); typing on a TV remote DEVICE VALIDATION REQUIRED | test/transfer.test.js, r10.js |
| Personal (R10) | Shorter (gzip) transfer codes | IMPLEMENTED AND VERIFIED (unit, desktop); offered only with CompressionStream (Chromium 80+), DEVICE VALIDATION REQUIRED | transfer.test.js |
| Personal | Settings backup code (restore applied at once: final F4) | IMPLEMENTED AND VERIFIED (unit, desktop); restore still types into the TV's own text prompt | final.js |
| Personal (R10) | Mobile companion / pairing | Android companion (option B, phone listens, TV connects): protocol and TV side IMPLEMENTED AND VERIFIED (unit, desktop en + ar against the JVM phone engine); Android app IMPLEMENTED, never run on a phone; on TVs DEVICE VALIDATION REQUIRED (CP-1 to CP-10). A direct link with no phone app stays NOT SUPPORTED; iOS not needed (owner) | docs/COMPANION.md, test/companion.test.js, test/e2e/companion.js |
| Live TV | Categories, now/next, preview reuse, zapping, number entry, channel list over video, guide corner window, last channel, reminders, programme card | IMPLEMENTED AND VERIFIED (desktop, WebM) | playback.js, council-r1/r2.js |
| Live TV | TV guide grid, "On TV" search | IMPLEMENTED AND VERIFIED (desktop) | council-r2.js, screenshots |
| Live TV | Catch-up / restart programme / live pause and rewind (Xtream archive) | IMPLEMENTED — DEVICE VALIDATION REQUIRED | URL format community-documented; server time zone via `toLocaleString(timeZone)`, UTC fallback |
| Live TV (R7) | M3U catch-up templates (default, append, shift, flussonic, xc) and live pause on M3U archive channels | IMPLEMENTED AND VERIFIED (unit, desktop URL building); provider behaviour DEVICE VALIDATION REQUIRED | catchup.test.js, r7.js |
| Live TV (R7) | Custom channel groups, live sorts, country/language and quality filters | IMPLEMENTED AND VERIFIED (unit, desktop) | channels.test.js, r7.js |
| Live TV (R7) | Station alternatives ("n sources", Switch source, preferred quality, merge modes) | IMPLEMENTED AND VERIFIED (unit, desktop) | channels.test.js, r7-fixes, r7.js |
| Live TV (R7) | EPG matching (ids, names, quality-stripped names, country guard), match ratio in Health | IMPLEMENTED AND VERIFIED (unit, desktop); manual per-channel override DEFERRED | xmltv.test.js, r7.js |
| Live TV (R7) | Sports Center (chips, Live now, Today, Tomorrow, Later, Remind me with focus kept: final F2) | IMPLEMENTED AND VERIFIED (unit, desktop) | sports.test.js, r7.js, final.js |
| Live TV | CH+/CH- zap path speed | IMPLEMENTED AND VERIFIED (desktop: same speed, 2.1 → 0.2 storage writes per zap); TV speed DEVICE VALIDATION REQUIRED | zap-perf.js |
| Live TV | MultiView / picture-in-picture (two streams) | NOT SUPPORTED on webOS; DEFERRED on Tizen (Tizen 7.0+, second provider connection) | docs/EXPERIMENTS.md |
| Live TV | Local recording | NOT SUPPORTED on webOS; DEFERRED on Tizen | docs/EXPERIMENTS.md |
| Player | Engine: retries/backoff, alternates, timeouts, stale callbacks, suspend/restore; connection budget (5 attempts per live source, 2/4/8/16 s waits, 10 attempts per play across alternates and auto-quality switches, capped stop message, stable playing refills) | IMPLEMENTED AND VERIFIED (unit); provider connection behaviour on a TV DEVICE VALIDATION REQUIRED | engine.test.js, engine-r4.test.js, connection-budget.test.js; TEST-MATRIX CC-1 |
| Player | Auto quality: repeated buffering steps to a known lighter copy (station alternatives, same-language/same-codec film versions), stability climbs back to the starting level, HD floor by default, manual pin wins, every change toasted + named in the OSD; renditions inside an HLS master playlist stay the TV's own choice (no app API on webOS/AVPlay), episodes and unknown-quality copies untouched | IMPLEMENTED AND VERIFIED (unit, incl. the real engine); buffering behaviour, switch latency and the badge on a TV DEVICE VALIDATION REQUIRED | test/autoq.test.js |
| Player (PC) | Episodes panel in the player (seasons, playing episode focused, thumbnails, progress, watched; Xtream list loaded on demand) | IMPLEMENTED AND VERIFIED (unit, desktop en + ar; Xtream with stubbed responses); TV look and speed DEVICE VALIDATION REQUIRED | playctl.test.js, player-controls.js; TEST-MATRIX PC-6 |
| Player (PC) | Previous / next episode (controls, NEXT / PREV keys, CH+ / CH- on episodes) across seasons | IMPLEMENTED AND VERIFIED (unit, desktop with synthetic key events); which remotes send NEXT / PREV DEVICE VALIDATION REQUIRED | player-controls.js; PC-2, PC-3 |
| Player (PC) | FF / RW skip steps 10 s → 30 s → 1 min → 5 min (seeking only) | IMPLEMENTED AND VERIFIED (unit, desktop HTML5); HTML5 on webOS and AVPlay on Tizen DEVICE VALIDATION REQUIRED | PC-4, PC-5 |
| Player (PC) | Pause / resume keys and the paused badge | IMPLEMENTED AND VERIFIED (desktop) | PC-1 |
| Player (PC) | Go to time (fields, keypad, range check, preview on the time bar) | IMPLEMENTED AND VERIFIED (unit, desktop); seek precision on HLS DEVICE VALIDATION REQUIRED | PC-7 |
| Player | HTML5 playback on LG webOS (HLS, TS, MP4) | IMPLEMENTED — DEVICE VALIDATION REQUIRED | not run on a TV |
| Player | AVPlay playback on Samsung Tizen | IMPLEMENTED — DEVICE VALIDATION REQUIRED | written to Samsung API docs; never executed |
| Player (R4) | Diagnostics (`diag` events, error classes, format guess, source n of m) | IMPLEMENTED AND VERIFIED (unit, desktop); AVPlay error names DEVICE VALIDATION REQUIRED | engine-r4.test.js, r4.js |
| Player (R4) | Offline wait and recovery (no retries spent, 2 min cap, flag resyncs from `navigator.onLine`: final F3) | IMPLEMENTED AND VERIFIED (unit, desktop with emulated offline); TV network events DEVICE VALIDATION REQUIRED | r4.js, final.js |
| Player (R4) | Reconnect attempts / start timeout settings, Switch source, Stream info | IMPLEMENTED AND VERIFIED (desktop, HTML5); AVPlay stream info DEVICE VALIDATION REQUIRED | r4.js, avplay.test.js |
| Player | Audio / subtitle track selection, preferred languages | IMPLEMENTED — DEVICE VALIDATION REQUIRED | track APIs vary per TV |
| Player (R4) | Subtitle look (size, colour, background, position) | IMPLEMENTED AND VERIFIED (unit, desktop); TV rendering DEVICE VALIDATION REQUIRED | subs.test.js, html5-cues.test.js |
| Player (R4) | Subtitle timing | IMPLEMENTED AND VERIFIED (desktop, HTML5 cues); not offered on Tizen | AVPlay setSubtitlePosition is for external subtitles only |
| Player | External subtitles (WebVTT, SRT converted) | PARTIALLY IMPLEMENTED | HTML5 path only; no source supplies subtitle URLs, so no UI; Tizen DEFERRED |
| Player | Audio sync | NOT SUPPORTED | no platform API |
| Player | Aspect ratio (Fit / Zoom / Stretch), sleep timer, "Still watching?" | IMPLEMENTED — DEVICE VALIDATION REQUIRED (aspect); sleep timer and Still watching IMPLEMENTED AND VERIFIED (desktop) | council-r2/r3.js |
| Player (R4) | Capability report (ITV.caps) | IMPLEMENTED AND VERIFIED (reports desktop Chromium's answers) | caps.test.js |
| Look (R6) | Visual system, OLED black default, Midnight and High contrast themes, one focus style, 24 px text floor | IMPLEMENTED AND VERIFIED (unit, desktop); look on a TV panel DEVICE VALIDATION REQUIRED | r6.test.js, r6.js |
| Look (R6) | Home spotlight with slow idle rotation, quality tags, next-episode action | IMPLEMENTED AND VERIFIED (unit, desktop) | r6.js |
| Look | Cinema mode (Red on a detail page or in a film / episode: backdrop / picture forward, interface dimmed around it, focused control full, badge, OSD hides sooner, remembered per profile and in Settings > Display; live keeps Red for the last channel) | IMPLEMENTED AND VERIFIED (unit); desktop checks added to player-controls e2e, not run here; look and Red key on a TV DEVICE VALIDATION REQUIRED | test/cinema.test.js; TEST-MATRIX CM-1 to CM-3 |
| Look | Focus stays visible (UI.Buttons windows an overflowing row or column -- long seasons column, extra detail actions, player controls, episode-panel seasons -- so the chosen button and its ring stay inside the container, in Arabic RTL too; the window only moves when the choice leaves it and resets at the first button; replaces the player-only slide) | IMPLEMENTED AND VERIFIED (unit); look and remote feel on a TV DEVICE VALIDATION REQUIRED | test/focusview.test.js; TEST-MATRIX FV-1 to FV-2 |
| Motion | Remote rhythm / chase scrolling (creative council idea 4: logical focus immediate, visual offset chases it with rAF exponential damping -- no transition queue, no overshoot; calm presses glide cinematically, rapid presses / held arrow become a fast belt with the card zoom off, passing artwork demoted to the off-screen tier and the hero standing down until the belt settles once on the title stopped on; RTL-correct signed offsets; rebuilds, pointer clicks and Reduce motion snap instantly) | IMPLEMENTED AND VERIFIED (unit + fake-DOM integration); feel, repeat rate and dropped frames on a TV DEVICE VALIDATION REQUIRED | test/rhythm.test.js; TEST-MATRIX RR-1 to RR-3 |
| Look | Visual freeze (declared system in the css/app.css header: no new colour/size/radius outside it until after the device session; amber = favorite/next only; one 4 px focus ring; 24 px floor; Arabic letter-spacing reset; 40/44 px safe edges; widened Large-text and High-contrast coverage) | IMPLEMENTED AND VERIFIED (unit); panel look and reference screenshots DEVICE VALIDATION REQUIRED | test/visual-freeze.test.js; TEST-MATRIX VG-1 |
| Look | Live Home background (last / current channel, with sound, behind Home while browsing; same one engine as preview and full screen, adopted without a reload, handed over to the player / Live TV, stopped anywhere else; badge names the channel; hidden / adult / Kids channels never play; per profile, Settings > Playback) | EXPERIMENTAL (off by default: it spends the subscription's one connection on the first screen); IMPLEMENTED AND VERIFIED (unit, incl. the real engine never holding two loads); picture, sound and AVPlay rect behaviour on a TV DEVICE VALIDATION REQUIRED | test/homebg.test.js; TEST-MATRIX HB-1 to HB-3 |
| Look | Home artwork background (the focused title's backdrop / poster behind the whole Home screen while browsing, dimmed under reading-side and bottom scrims so row and card text stays readable; the hero's own picture stretched full-frame, so no extra download or decode; 400 ms settle + load-before-show + 450 ms opacity crossfade, hidden layer emptied at rest; channels / chips without a backdrop fall back to the brand backdrop; suspended while the live channel background plays -- the channel wins; per profile, Settings > Display, on by default) | IMPLEMENTED AND VERIFIED (unit); the dimmed look, crossfade smoothness and browsing speed on an old TV DEVICE VALIDATION REQUIRED | test/homeart.test.js; TEST-MATRIX HA-1 to HA-3 |
| Look | "The poster opens the door" (creative council idea 1: OK on a focused movie / series card flies its already-decoded picture from the card to the detail poster, or into the full-screen series backdrop with the crop morphing and the picture never stretched, while the rows fade and withdraw and the detail content rises in a short stagger; Back reverses it to the card, including Back pressed mid-flight from the poster's current position; navigation and focus are never delayed, every key / click / wheel / hover cancels the overlay in the same turn and acts underneath, and a hard timer removes it regardless; transform and opacity only, 420 ms forward / 360 ms back, modern visual tier only -- the compatibility tier, Reduce motion and High contrast keep the instant swap; no new text, colour, size or radius) | IMPLEMENTED AND VERIFIED (unit); the flight, frame rate and feel on the 56-inch panel DEVICE VALIDATION REQUIRED | test/poster-door.test.js; TEST-MATRIX PD-1 to PD-3 |
| Look | Poster halo (creative council idea 6: a soft glow in the focused title's own colours behind its poster / wide card on Home, My List, Sports/Kids, Search and the Movies / Series grids, from an enlarged low-opacity copy of the card's exact loaded artwork feathered by a radial mask -- no colour extraction, blur, WebGL, Ken Burns, glass or extra download; 400 ms settle so a held arrow grows nothing, 450 ms opacity crossfade between titles, opacity capped at 0.28; modern visual tier only, never in High contrast, cinema mode, Reduce motion or over the live Home background; live logos and genre chips never glow) | IMPLEMENTED AND VERIFIED (unit); the glow's look, crossfade smoothness and cost on the 2024 LG DEVICE VALIDATION REQUIRED | test/posterhalo.test.js; TEST-MATRIX PH-1 to PH-3 |
| Look | Visual calibration (Settings > Display, last row: safe-area / overscan frames at the panel edge, 2.5% and 5%, the declared type scale 72-24 with Arabic + English on each line, a fully vocalised Arabic paragraph, the focus ring on a real button and a list row, the semantic palette with hex values, a near-black ramp for panel black, and fine lines + caption text over a gradient for backdrop sharpness; existing classes and declared values only, nothing stored) and the INFO panel "What can I do here?" (one hint registry, js/core/keyhelp.js, feeding both the hint bars and the panel: where you are, what the colours do on this screen -- including the conditional meanings, Green searching the category in Movies / Series / Live TV and Red's row meanings -- and where Back goes; INFO opens it wherever INFO was unhandled, incl. the side menu; Live TV / guide / live player keep INFO for the programme card and a second INFO from that card opens the panel, with no programme the panel opens at once; a film / episode keeps INFO for show / hide OSD and the panel is not wired there, nor in dialogs other than the programme card, nor over the source form's TV keyboard while typing) | IMPLEMENTED AND VERIFIED (unit); look, overscan reading and the INFO key on a TV DEVICE VALIDATION REQUIRED | test/calibration-info.test.js; TEST-MATRIX CAL-1 to CAL-2, INFO-1 to INFO-2 |
| Look | Arabic + RTL (incl. High contrast marker: final RTL-1; LTR code and key keyboards: R10, final RTL-2) | IMPLEMENTED AND VERIFIED (unit, desktop) | i18n.test.js, every e2e suite in ar |
| Look | Home, Movies, Series, Search, My List, Settings, Sports/Kids, detail pages; Home rows on/off; Magic Remote pointer | IMPLEMENTED AND VERIFIED (desktop); pointer on a Magic Remote DEVICE VALIDATION REQUIRED | walkthrough.js, council-r2.js |
| Look | Remote-only navigation, Back behaviour, exit confirmation | IMPLEMENTED — DEVICE VALIDATION REQUIRED | keyboard keys in desktop Chromium |
| Access (R11) | Reduce motion (setting; follows prefers-reduced-motion on Chromium 74+) | IMPLEMENTED AND VERIFIED (unit, desktop); TV behaviour DEVICE VALIDATION REQUIRED | a11y-r11.test.js, r11.js |
| Access (R11) | Read focused item (live region), dialog ARIA roles, `supportsAudioGuidance` | IMPLEMENTED AND VERIFIED (unit, desktop: the region's text and roles); whether a TV screen reader reads them DEVICE VALIDATION REQUIRED | r11.js |
| Access (R11) | Focus kept after background updates | IMPLEMENTED AND VERIFIED (desktop) | r11.js |
| Access (R11) | Voice search | EXPERIMENTAL (2026-12-16): Web Speech API behind Settings > Experimental, off by default, Voice key hidden where the engine offers no recognition (expected on webOS/Tizen); detection and sessions IMPLEMENTED AND VERIFIED (unit, fake engine), any TV behaviour DEVICE VALIDATION REQUIRED; webOS system voice NOT SUPPORTED in Search, Tizen VoiceInteraction DEFERRED (privilege, 2021+) | voice.test.js, docs/EXPERIMENTS.md, TEST-MATRIX VS-1 |
| Health (R8) | Health Center (Sources, TV guide, Playback, App, Report), recorder, sanitized report | IMPLEMENTED AND VERIFIED (unit, desktop en + ar); TV behaviour DEVICE VALIDATION REQUIRED | health.test.js, r8.js |
| App | Onboarding, source forms, test connection, settings reset, screensaver, large text, tips | IMPLEMENTED AND VERIFIED (desktop) | walkthrough.js, council-r3.js |
| App | Lazy modules (Health Center, transfer codes) | IMPLEMENTED AND VERIFIED (unit, desktop); TV load time DEVICE VALIDATION REQUIRED | lazy.test.js, final.js |
| App | v1.0 → v2 data migration | IMPLEMENTED AND VERIFIED (unit) | app.js migrateV1, sources.migrateLegacy |
| Branding | Zezo T.V logo (mark + wordmark SVG) in the rail, welcome screen, Settings > About and the Health Center version row; user strings say Zezo T.V | IMPLEMENTED AND VERIFIED (unit, desktop en + ar) | brand.test.js, branding.js |
| Branding | Launch intro (once per launch, still logo matching the webOS splash + light sweep, minimum 0.9 s, cap 2.1 s + 0.4 s fade, none after a boot slower than 5.5 s, any key skips, Reduce motion still logo) | IMPLEMENTED AND VERIFIED (unit, desktop); timing on a TV DEVICE VALIDATION REQUIRED | brand.test.js, branding.js; TEST-MATRIX BR-3 to BR-6 |
| Branding | Launcher icons (webOS 80/130, Tizen 512×423) and webOS splash (`splashBackground`) | IMPLEMENTED — DEVICE VALIDATION REQUIRED | sizes checked in brand.test.js; field in the webOS CLI 3.2.6 appinfo schema; TEST-MATRIX BR-1, BR-2 |
| Branding | Branded backdrops (welcome, Home spotlight without art, Settings / Health header, empty states; none in High contrast) | IMPLEMENTED AND VERIFIED (desktop: contrast ≥ 4.5:1 measured); panel look DEVICE VALIDATION REQUIRED | branding.js; TEST-MATRIX BR-7 |
| App | Update notice: one anonymous GitHub Releases check a few seconds after boot, toast only when a newer release exists, silent on any failure (incl. no release yet), Settings > About switch (`updateCheck`, on by default) | IMPLEMENTED AND VERIFIED (unit); DEVICE VALIDATION REQUIRED | test/update.test.js; TEST-MATRIX UP-1 |
| Package | webOS package (.ipk) | IMPLEMENTED AND VERIFIED (build only: 164,464 bytes, 2026-12-15); install DEVICE VALIDATION REQUIRED | `npm run package:webos` |
| Package | Tizen package (.wgt) | BLOCKED (Tizen CLI + Samsung certificate with the TV's DUID: owner action); staging folder builds | `npm run package:tizen` |

## Final whole-branch review (2026-12-15)

The final independent review of rounds 4-11 reported 19 entries; F2 and UX-1 are the same defect, so 18 distinct
findings. All 18 are fixed at the root cause. Evidence: `npm run test:all` (33 files incl. the new
`test/lazy.test.js`) and every e2e suite in test/e2e/README.md, en and ar, plus the new `test/e2e/final.js [en|ar]`
(27 runs, all exit 0; desktop Chromium, not TV evidence).

| Id | Finding | Fix | Status / evidence |
| --- | --- | --- | --- |
| TV-1 | Duplicate `live.noFavorites` key in a strict-mode literal: SyntaxError on ES5-strict engines, app blank on webOS 3 (pre-existing on main) | duplicates removed (the longer text kept, en + ar); `test/es5.test.js` parses every file as ES5 with acorn when present and always scans the string tables for duplicate keys | IMPLEMENTED AND VERIFIED (unit: the old file fails the new check at 98:86); webOS 3 start DEVICE VALIDATION REQUIRED (TEST-MATRIX FR-1) |
| SEC-1 | Channel-number import: one full live-list pass per link of a clash chain (about 50 s for 3000 links on 20k channels) | counts built once, worklist re-checks only the number a dropped candidate falls back to; same result (least fixed point) | IMPLEMENTED AND VERIFIED (unit: 3000-link chain on 20k channels 65 ms in Node; 300 random cases equal to the old algorithm) |
| F1 | A version played outside the Versions menu was never remembered: group card and detail showed another copy, no Resume (regression from main) | `app.play` records the played movie/series version (`lib.playedVersion`, not in a private session); `collapse` puts the group's chosen version in the card when the list holds it (not in a quality-sorted grid); Home's first rows too | IMPLEMENTED AND VERIFIED (unit, desktop `final.js`: card, detail id and Resume) |
| F2 / UX-1 | Sports Center / On TV programme cards shared the channel id, so focus kept by id jumped to the channel's first programme | programme cards have their own id (`channel@start`); channel actions and the favourite star use `_ch` | IMPLEMENTED AND VERIFIED (desktop `final.js`: Remind me and a background refresh keep "Football C") |
| F3 | Engine offline flag sticky after a missed `online` event | `navigator.onLine` (the platform check) wins and clears the flag; the offline wait polls it every 3 s; resync on lifecycle resume | IMPLEMENTED AND VERIFIED (unit, desktop); TV events DEVICE VALIDATION REQUIRED (FR-2, R4-3) |
| F4 | Restore settings from code applied nothing until restart | `app.applyPrefs()` (theme, motion, speech, text size, subtitle look, engine options, clean titles) shared with transfer import, plus `refreshScreens`; a changed language reloads | IMPLEMENTED AND VERIFIED (desktop `final.js`: High contrast + Reduce motion applied at once) |
| TV-2 | Cold restore slower on lists with many versions per title | version groups saved as `vgroups` (IndexedDB) with a signature of the saved sources; a start from those same copies applies them and skips grouping; anything that does not fit is ignored | IMPLEMENTED AND VERIFIED (unit; desktop start reuses them); bench below |
| TV-3 | M3U parse 35-40% slower (catch-up attribute scans on every entry) | one `/catchup|tvg-rec|timeshift/i` test per entry skips those lookups; attribute patterns compiled once | IMPLEMENTED AND VERIFIED (unit); bench below (parse now faster than main) |
| TV-4 | Alternatives job ran in slices under the full-screen player | backs off 10 s while the player is on top, like the other idle jobs | IMPLEMENTED (code review only; no test covers it directly) |
| TV-5 | Health guide stats resolved every channel synchronously after every guide load | `GuideStatsJob` in 8 ms idle slices (not under the player); the Health Center finishes it when opened; the last counts stay until then | IMPLEMENTED AND VERIFIED (unit, desktop r8) |
| TV-6 | Start-up script payload doubled | transfer + screen-transfer and screen-health (66,633 bytes) load on first use (`app.need`) | IMPLEMENTED AND VERIFIED (unit, desktop); TV load time DEVICE VALIDATION REQUIRED (FR-3) |
| RTL-1 | High contrast selected-row marker on the trailing edge in Arabic | `[dir=rtl] .theme-contrast .vrow.selected` mirror rule | IMPLEMENTED AND VERIFIED (desktop `final.js`, en + ar) |
| RTL-2 | TMDB key keyboard mirrored in Arabic | `ltr: true` on the key prompt | IMPLEMENTED AND VERIFIED (desktop `final.js`: 'a' left of 's' in ar) |
| AR-1 | Arabic wording inconsistent in accessibility and health strings | التلفاز throughout, الدليل الصوتي added, week counts reworded without number agreement | IMPLEMENTED (i18n parity test; wording by review) |
| DOC-1 | TEST-MATRIX lacked device rows for rounds 5, 6, 7, 9, 10, 11 | rows added; matrix consolidated into one table in the close-out | IMPLEMENTED (docs/TEST-MATRIX.md) |
| DOC-2 | Status words outside the vocabulary | "Status words" section; history entries reworded | IMPLEMENTED (docs) |
| DOC-3 | Reduce motion / Read focused item claimed verified with no scope | scoped to unit + desktop; TV reading DEVICE VALIDATION REQUIRED | IMPLEMENTED (docs) |
| DOC-4 | Stale and contradictory ledger entries | this consolidation (capability table above, stale history lines marked) | IMPLEMENTED (docs) |

Review batches on rounds 4-11, confirmed findings fixed: A (rounds 4 + 8) 12, B (5 + 9) 14, C (7 + 6) 20, D (10 + 11)
18, final 18; 82 in total. Per-batch tables are in the history below; the security summary is in
docs/REPORT-R4-R11.md section 7.

## Performance: main vs this branch (Node, server CPU; desktop numbers are not TV numbers)

`npm run bench` (`test/perf.js`, synthetic playlists). Main: `bench-before.txt` (main's own harness, 1k-50k) and a
run of main's code under the round 8 harness for 100k and cold restore. Branch: two fresh runs on 2026-12-15
(range shown; single values when both runs agree). One machine, one process per run; run-to-run noise is about
±10-20 %, and isolated spikes are GC.

| Entries | Metric | main | branch (close-out) |
| --- | --- | --- | --- |
| 10,000 | M3U parse | 38.1 ms | 20.3-22.5 ms |
| 10,000 | → items / catalog build | 20.5 / 24.5 ms | 18.7-20.2 / 24.0-26.1 ms |
| 10,000 | Search median (Latin) | 0.23 ms | 0.21-0.24 ms |
| 10,000 | Cache size / cold restore | 1,836 KB / 33.1 ms | 1,939 KB / 34.6-41.7 ms |
| 50,000 | M3U parse | 121.6 ms | 71-81 ms |
| 50,000 | → items / catalog build | 86.5 / 105.8 ms | 83.5-153.8 (GC spike in one run) / 117-127 ms |
| 50,000 | Search median Latin / Arabic | 0.93 / 0.99 ms | 1.25-1.33 / 1.0-1.48 ms |
| 50,000 | Cache size / cold restore | 9,296 KB / 130.7 ms | 9,810 KB / 134-178 ms |
| 100,000 | M3U parse | 229.3 ms | 136-142 ms |
| 100,000 | → items / catalog build | 171.1 / 205.1 ms | 125-133 / 245-251 ms |
| 100,000 | Search median Latin / Arabic | 1.74 / 1.89 ms | 1.86-2.07 / 1.80-1.94 ms |
| 100,000 | Cache size / cold restore | 18,681 KB / 283.9 ms | 19,709 KB / 275-294 ms |
| 24,000 programmes | XMLTV parse | 101-108 ms | 107-115 ms (one 133-143 ms reading at the 10k row, warm-up) |

Branch-only cases (no main equivalent): duplicate-heavy catalog (a third extra versions) build 218-332 ms (50k) /
437-452 ms (100k); its cold restore without / with the saved version groups (final TV-2) 178-234 → 106-133 ms (50k)
and 297-375 → 200-264 ms (100k); recommendation index 200-346 ms whole (built in idle slices); Home personal rows
16-23 ms; station alternatives 30 / 53-62 ms (15k / 30k live channels, in idle slices); guide matching cold 46-55 ms
(50k) / 95-99 ms (100k); Sports collection 23-35 ms; typo search median 2.1 / 4.0 ms (50k / 100k). Heap figures are
not comparable (the branch bench builds many more structures per run: 363 MB vs 133 MB at 50k).

Start-up payload: main 323,886 bytes in 23 app files; branch 700,171 bytes in 34 files at start plus 66,633 bytes in
3 files on first use (766,804 total, 37 files). Parse time of the larger payload on a webOS 3 / Tizen 2017 CPU is the
first thing to measure on a TV (TEST-MATRIX row 2, R8-4, FR-3). Desktop Chromium (round 8, `test/e2e/perf-dom.js`,
50k entries): warm start about 250 ms, DOM bounded (Home 438 → Settings 866 elements); round 6 key → frame medians
20-28 ms with CPU 1× and 6× throttle. These were not re-measured in the close-out.

## Progressive catalog loading (2026-12-16)

First load publishes in stages: live channels, then live + movies, then everything. Xtream stages follow
the downloads (`partial(items, kind)` after the live and movie lists); a one-shot list (saved catalog,
M3U) is staged by kind in `app.js` (`catalogStages`), cumulative subsets in the original relative order,
with the final stage built from the full list in its original order. Each stage is its own whole catalog
object, so identity-keyed caches (search index, recommendations, alternatives, personal rows) stay valid.
The build itself (`ITV.catalog.BuildJob`, including version grouping and applying saved groups) runs in
~8 ms slices; before the first publish the busy overlay shows a percentage (then "Grouping versions…"),
afterwards stages build in the background and toasts announce channels / movies ready. A refresh with a
catalog already on screen keeps it until the new catalog is whole; `app.loading`, the pending-refresh
queue, cache writes, saved version groups, guide load and the `done` callback keep their old order.
Verified by unit tests (sliced build equals the synchronous catalog; partial stage order; cache fallback
and cache-only restart keep the full order). Not verified on a TV; old-TV performance is unmeasured.

## Connection budget (2026-12-16)

Owner's numbers after the council review: one live source gets 5 connection attempts (the first
try counts, so 4 reconnects) with 2 s, 4 s, 8 s, 16 s waits between them (was: 5 reconnects
after the first try, 1/2/4/8/15 s waits, per source, with no total — a dead channel with ten
copies could open about 60 provider connections). One play gets 10 attempts in total however
many alternate sources it has; retries, next-source fallbacks and auto-quality switches all
spend from the same budget (`engine.totalAttempts`, counted in `_start`, the only place a load
begins). When the budget is spent the engine stops: the final diag is marked `capped` and the
player / Live preview show `err.attempts` ("stopped after {n} connection attempts, so the
provider does not block this subscription…", en + ar) instead of the last failure's message.
The viewer's Settings > Playback choice (3/5/8, stored under the old `liveRetries` key) now
counts attempts per source and is respected, but the 10 total still governs (8 chosen = 8 on
the first source, 2 left for the alternate). Films/episodes keep 3 attempts per source under
the same total. 30 s of continuous playing refills the budget on the same terms as the
per-source counter (#10: a flapping stream does not refill); a new play, Try Again, and a
source/quality the viewer picks by hand start a fresh budget. An auto-quality switch the
budget cannot pay for does not happen and drops its stall evidence (`autoq.noteBlocked`), so
the current stream keeps playing and one later hiccup cannot step down on stale evidence.
Legacy engine options `liveRetries`/`vodRetries` still translate (+1: they counted reconnects).
Verified by unit tests (per-source cap, wait growth, alternate hand-over, total across
alternates, viewer setting under the cap, stable refill vs flapping, auto-quality spending
and blocking, manual fresh budget, capped message en/ar). Not verified on a TV: whether the
provider releases the previous connection on each switch is still DEVICE VALIDATION REQUIRED
(TEST-MATRIX CC-1, AQ-1).

## Arabic secondary title/genre + focus reading bar (2026-12-16, UX council ideas 3+4)

Arabic title and genre ride the TMDB answer that already happens: with an Arabic UI the client
asks `language=ar` (Arabic synopses, PR #26), and the localized title/name and genre names are in
that same search + details answer. `js/core/tmdb.js` now keeps them apart (`item.titleAr` /
`item.genreAr`, only when really Arabic, like `plotAr`): the provider's title stays the headline
with TMDB's Arabic title under it, quieter, on the detail page and the hero (only once a detail
visit enriched the title -- the hero itself never asks TMDB), and the genre line speaks Arabic in
an Arabic UI while the provider's genre stays what filters and recommendations read. Zero extra
requests; TMDB off or keyless changes nothing; no Arabic at TMDB means no line (no invented
translation); answers cached before this carry no title, so they show no secondary line until
they refresh or saved TMDB data is cleared. Cache keys already split by language, and the key
still goes only as `api_key` / Authorization header.

Focus reading bar (Settings > Display > Focus reading bar, pref `focusReadBar`, off by default --
there is no senior profile to default it on for): the visible twin of the spoken-focus Announcer.
One fixed, pointer-transparent bar above the 80 px hints shows the focused item's full
`a11y.labelOf` text (uncapped, unlike the spoken 140) at 38 px with its position ("3 of 40" /
"3 من 40"), touching no layout. Positions come from `aria-posinset`/`aria-setsize`, now set by
Rows, Grid, VList, Buttons and the rail with the true totals (virtualized windows would lie).
Hidden where it would fight the surface: the player (OSD, subtitles, cinema), cinema mode on a
detail page, any dialog (a secret prompt's field is never echoed big; the bar also sits under
the modal layer), and the screensaver. Updates at once on every focus poke; the spoken text
still waits for focus to settle. Per profile; travels in transfer codes when changed.
Verified by unit tests (`test/arabic-title-readbar.test.js`: same-answer Arabic title/genre with
request count and cache language split, no-Arabic/off no-ops, position/visibility/full-label
logic, pref default/old data/transfer, wiring and i18n parity 931/931). Not verified on a TV:
TEST-MATRIX AT-1, RB-1, RB-2.

## Security and privacy notes

- Provider metadata is only ever inserted with `textContent`; image URLs pass `safeUrl` (http/https
  or data:image only); CSS `url()` values are sanitized. Catch-up templates pass a stream-scheme allowlist (R7).
- Ids, logs, diagnostics, the Health report and error messages never contain stream URLs or credentials
  (`util.redact`, `health.sanitize`); settings backup and transfer codes exclude sources, logins, the PIN, the TMDB
  key, health data and artwork URLs.
- Credentials are stored unencrypted in localStorage and the catalog cache (IndexedDB) holds
  credential-bearing stream URLs; the UI says so. Neither webOS nor Tizen web apps offer secure storage without
  native services. The TMDB key (optional) is stored on the TV only, outside profiles and codes.
- http providers are flagged as unencrypted in the form and in Settings.
- Imported codes are validated strictly (version, checksum, size, types, reserved names such as `__proto__`,
  offered values only); gzip output is capped (bomb guard).
- The original `npm run package` script shipped `.git` and tests inside the .ipk; use `npm run package:webos`
  (staged folder; the close-out package holds only the app files, checked by listing it).

## Known limitations

- Nothing has run on a TV. Desktop browsers cannot play HLS/TS; only WebM/MP4 flows were exercised.
- `.xml.gz` guides and "Shorter code" (gzip transfer codes) need Chromium 80+ engines (webOS 22+, Tizen 2022+);
  older TVs skip compressed guides (the Health Center says so) and refuse gzip codes with their own message.
- Start-up script payload is about 2.2× main's (700 KB eager); its parse time on old TVs is unmeasured.
- Version grouping still roughly doubles catalog build CPU on providers that list several versions of each
  title (cold restores reuse saved groups since TV-2; a network refresh regroups), and staged loading
  rebuilds earlier kinds at each stage. The build is sliced so no single pass should freeze the UI, but
  total CPU and the effect on an old TV are unmeasured (DEVICE VALIDATION REQUIRED).
- Very large Xtream panels download full lists (live, then movies, then series; no per-category paging).
  JSON.parse of each list, M3U parsing / fromM3u, and serializing a stage for the cache are still
  synchronous; only the catalog build itself is sliced.
- Live pause resumes through the provider's archive; after a very short pause, panels whose archive lags
  behind live may not have that moment yet.
- Restoring a settings backup code still types into the TV's own text prompt (transfer codes have the app keyboard).
- External subtitles: no source supplies URLs, so there is no UI; Tizen external subtitles DEFERRED.
- Genre chips and the genre filter use the provider's exact spelling; Live category counts are raw counts.
- TMDB enrichment never reached the real API here (tests stub XHR).
- On desktop keyboards the Search screen's older keypress path deletes a letter on R and B (pre-existing).
- Transfer-code collection matching is by name (case-insensitive).
- `ares-package` warns that appinfo.json has no `requiredACG` field; it matters only for LG store submission
  (not planned); left unchanged.
- Arabic shaping and fonts depend on the TV's system fonts.

## Blockers

- **Tizen signing:** Tizen Studio CLI and a Samsung author/distributor certificate tied to the TV's DUID (owner
  action). The tizen CLI is not installed here; `npm run package:tizen` stages `dist/tizen-app/` only.
- **Device validation:** no LG or Samsung TV is reachable from the build environment.
- **Network:** external hosts are mostly blocked here, so TMDB, real providers and real catch-up archives were never
  reached (npm registry access worked for `@webos-tools/cli`).

## Owner actions

1. Install `/mnt/project-files/itv/com.kemetralabs.itv_1.0.0_all.ipk` (164,464 bytes, built 2026-12-15) on the LG TV
   (Developer Mode, `ares-setup-device`, `ares-install --device tv <ipk>`), then run docs/TEST-MATRIX.md, starting
   with FR-1 on a webOS 3 TV if one is available, and record model, firmware and results.
2. For Samsung: Tizen Studio + certificate profile with the TV's DUID, `ITV_TIZEN_PROFILE=<profile> npm run
   package:tizen`, install, run the matrix's Tizen column (AVPlay has never executed).
3. Review and merge the rounds 4-11 PR (owner decision: one PR, merged after independent review).
4. Approve or decline the 2.0.0 version bump (appinfo.json, tizen/config.xml, js/app.js and the `install-tv`
   script's file name change together).
5. Optional: a TMDB key to try enrichment (EXPERIMENTAL, off by default); a provider with a real catch-up archive
   for R7-1 / R7-2.
6. Review the Zezo T.V branding (logo, icons, splash, intro, backdrops: previews in
   `/mnt/project-files/itv/branding/`) and approve or ask for changes; then check BR-1 to BR-7 on a TV.
7. Decide whether a phone may ever send provider logins (companion bridge, Android first); recommended: no, or a
   one-shot action confirmed on the TV with the PIN. **Built as "no"** (2026-12-16): protocol v1 has no
   operation that carries sources or logins; changing that needs a new protocol version and this decision.
8. Phone companion: install the CI-built Android APK on a phone and run TEST-MATRIX CP-1 to CP-10 with each TV.

## Next highest-value tasks

1. Run docs/TEST-MATRIX.md on the owner's TV(s); fix what fails (expect AVPlay, track and network-event details).
2. **Branding:** IMPLEMENTED (see "Branding" below); next is TEST-MATRIX BR-1 to BR-7 on a TV and the owner's
   review of the artwork.
3. **Player controls:** IMPLEMENTED (see "Player controls" below); next is TEST-MATRIX PC-1 to PC-8 on a TV.
4. Measure start-up on an old TV; if slow, move more rarely used modules (profiles, sports, recommend) to `app.need`.
5. Version bump to 2.0.0 once the owner agrees.
6. Xtream per-category lazy loading, only if TV measurements show the download or JSON parse is the bottleneck.
7. Phone companion: IMPLEMENTED (see "Phone companion" below); next is TEST-MATRIX CP-1 to CP-10 on a phone and a TV.

Also 2026-12-16: focus signal and key contract (cut-edge "more" counts on windowed buttons, the frozen Back / colour-key contract with honest tips and hints, reminder confirm starting on Dismiss, no idle hero rotation; see "Focus signal, Back and colour-key contract"). Also 2026-12-16: focus stays visible (UI.Buttons windows overflowing rows / the seasons column so the chosen button is always inside its container; see the Look capability row). Also 2026-12-16: auto quality (step to a known lighter copy only after repeated buffering, climb back when stable, HD floor, manual pin wins; see "Auto quality").

## Focus signal, Back and colour-key contract (2026-12-16, UX/UI council recommendations 1-2)

IMPLEMENTED AND VERIFIED (unit; desktop e2e r6 updated, not run here); the look and the keys
on a real remote are DEVICE VALIDATION REQUIRED (TEST-MATRIX FV-3, KC-1 to KC-3). The owner's
TV is a 56-inch LG from 2024, so these are judged on a large modern panel first, with the
oldest supported platform (webOS 3 / Chromium 38) as the floor.

- **"More" signal on windowed buttons.** `UI.Buttons` already kept the chosen button inside
  its container; now each cut edge also says how many buttons lie beyond it ("‹ +2" /
  "+3 ›", "▲ +n" / "+n ▼" for the seasons column), from `focusview.more(win, n)`. The chip
  overlays the edge corner in the existing focus fill, takes no pointer, carries no words
  (no new strings), and follows the themes and cinema dimming. Measuring now reads offsets
  instead of a viewport rect per button (only the container and the first button are
  rect-measured, for the start padding), so the focused button's scale cannot move the
  window.
- **The Back contract, in one line: Back walks layer -> zone -> screen -> rail / Home -> exit, one step per press.** A dialog / panel / OSD / channel list closes first, then the
  screen's inner zone returns to its start zone (Settings rows to sections, Live channels
  to categories, player controls to hidden), then the screen stack pops, then a root screen
  goes Home or to the rail, and only Home's rail asks to exit (Cancel focused). Named
  exceptions that predate the contract and stay: the live banner's first Back right after
  zapping only hides the banner; Back in Live / Movies with an in-category search typed
  clears the search first, and in Movies / Series it then removes the last filter lens
  (the lens bar below) before the zone step; Settings opened from the Health Center returns there; Back stops
  voice listening in Search. Dispatch order is frozen with it: dialog, player, rail, screen,
  Back, rail edge, Green search.
- **The colour-key map is frozen as it is; the teaching now matches it.** The tips no longer
  claim Green searches "from anywhere" (in a film it goes to a time; browsing and Settings
  search), the Arabic tip opens the channel list with Right (the start side), and the empty
  My List text names Blue, not Yellow. Hint bars gained the three they were missing: Red
  "Remind me" in Live TV, Green "Go to time" for a film (episodes already said it), Green
  "Search" in Settings (beside the title; the lists run to the bottom edge) and on the
  detail page. No strings were added or removed, so en/ar parity is unchanged.
- **Two surfaces no longer move under the hand.** The reminder confirm focuses Dismiss
  first (`safe: true`), so a stray OK cannot switch channel. The Home spotlight no longer
  rotates by itself while it has the focus and never resets its chosen button; the next
  title is one forward press past the last action, by hand only. (`featured.Rotator` stays
  as a tested core helper, now unused by the spotlight.)
- **Tests:** `test/key-contract.test.js` (dispatch order, the Back walk, the colour matrix
  per screen, the hint bars, tip truth in en + ar, reminder safety, hero stillness) and
  `test/focusview.test.js` (`more` counts, chip wiring, offset measuring); `test/e2e/r6.js`
  now checks no idle rotation and the kept hero button instead of the old rotation.

## Owner decisions (2026-12-15)

- **Launcher name:** the app is listed as **"Zezo T.V"** on both TVs (`appinfo.json` title, `tizen/config.xml`
  name, `index.html` title). The owner chose this spelling; the in-app wordmark is updated with the new logo
  in a separate branding PR. Package id and repository stay `com.kemetralabs.itv`.
- **Phone companion:** Android only; iOS is not needed (see docs/COMPANION.md). Update 2026-12-16: option B
  approved and built (Android app in `companion-android/`, TV side in `js/`); see "Phone companion" below.
- **Delivery:** rounds 4–11 ship as one PR, merged after an independent review. Branding (logo, icons, launch
  screen, backgrounds) and the new player controls (episodes panel, previous/next episode, jump to a time)
  follow as separate PRs.

Also 2026-12-16: image priority and detail backdrop (UX council recommendations 6-7: one priority
queue for all artwork, detail backdrop through the hero scheduler, raw-artwork size cap, rail slides by
transform; the player episodes panel decision is recorded in that section; see "Image priority and
detail backdrop"). Also 2026-12-16: connection budget (5 attempts per live source with 2/4/8/16 s waits, 10 attempts per play in total across alternates and auto-quality switches, then a capped stop message; see "Connection budget").

## Image priority and detail backdrop (2026-12-16)

UX council recommendations 6-7. Before: every rendered card started its artwork at once (up to ~70
downloads in creation order, so the focused poster waited behind off-screen cards), the detail backdrop
was set directly (pop-in, no crossfade), the detail poster loaded at the provider's raw size, and the
nav rail animated `transition: width` against the file's own transform/opacity motion rule.

Now one queue (`js/core/imgqueue.js`, pure and unit-tested; `js/ui/dom.js` owns the Image elements)
loads every picture in the app: at most 6 decodes in flight, three tiers — focused / visible, then
next (just past the edge), then the off-screen virtualized window. Rows, Grid and VList compute the
tier from focus and visible span at creation and re-tier waiting jobs on every render, so promotion
follows the remote; the existing release path cancels waiting jobs before they start and aborts
running ones, freeing the slot at once (rebuilds and list redraws release too, which they did not
before). Running jobs are never preempted or restarted. The hero and detail backdrops load at the
focused tier through the same queue.

The detail backdrop joins the hero's scheduler (`js/core/homeart.js`, now with an optional settle
delay and load cancellation): load-before-show plus a two-layer opacity crossfade inside the existing
dimmed `.detail-bg` frame, so series full-screen, cinema and high-contrast dimming are unchanged.
A page open is deliberate, so its settle delay is 0; a backdrop arriving late (provider details,
TMDB) fades over the old one; leaving the page cancels the load; returning to the same title reuses
the shown picture. The detail poster is fetched near its shown size (`w500` for 300 px, like the
cards' `w342`/`w780`), and the series page no longer loads its hidden poster at all.

Raw provider artwork cap: TMDB URLs were already pre-sized by `util.artUrl`; other hosts have no
resize service to ask, so a picture decoded absurdly large for its slot is refused and the placeholder
stays — over 12 MP or a 6144 px edge for cards / thumbs / logos / the detail poster, over 36 MP or
8192 px for backdrops. A 2000x3000 poster and 4K/8K backdrops pass; a 6000x9000 `cover_big` does not.
Refused URLs are remembered with their decoded size, so a monster is decoded at most once per session
instead of once per card, and the same URL may still serve a bigger slot whose cap it fits. Honest
limit: the first decode still happens once (there is no client-side way to know a remote image's
dimensions before fetching it); what the cap removes is retaining and re-decoding the raster. Inline
`data:` artwork over ~1 MB is refused as not-a-logo. The rail is now always 400 px wide and slides its
background panel with `transform: translateX` (mirrored in RTL, all themes); icons stay put, labels
fade as before, and closed only the items take the pointer so the invisible panel never blocks the
content beside it. No new strings; i18n stays 928/928. Verified by unit tests (`test/imgqueue.test.js`:
cap, tier order, promotion, waiting/running cancellation, synchronous-cache drain, oversize bounds,
scheduler settle-0 and cancel, wiring). Not verified on a TV: decode behaviour, the rail slide and
the backdrop crossfade on the owner's 2024 LG 56" and on the oldest supported platform are DEVICE
VALIDATION REQUIRED (TEST-MATRIX IP-1 to IP-4). Whether 6 concurrent decodes is right for the modern
set is a device-session measurement, not a guess to raise now.

**Decision (recommendation 7): the player episodes panel keeps its own geometry; the vocabulary is
unified, the layout is not.** The series page is a browsing surface: full screen, seasons column,
synopsis in the middle, episodes column, horizontal crossing between zones. The player panel is a
quick switch while video keeps playing: one column on the end side (820 px, video still visible),
season pills on top, Left/Right changes season from anywhere in the panel, auto-close. Unifying the
geometry would either cover the playing video with three columns or shrink the series page to a
panel; both lose the thing each surface is for. What must stay one language, and does: the same
episode facts in the row (still, number, title, duration, minutes left, progress, watched check,
playing / up-next marker), the same season naming, the same focus ring, OK plays, Back closes/returns.
So the viewer learns one vocabulary in two layouts chosen by context, not two spatial maps for the
same task. Any future alignment (for example a synopsis line in the panel) waits for the device
session's evidence; this decision is recorded now so the difference is deliberate, not drift.

## Branding: Zezo T.V (2026-12-15)

Status: **IMPLEMENTED — DEVICE VALIDATION REQUIRED** for the launcher icons, the webOS splash and the intro's timing
and look on a TV; the in-app logic and layout are IMPLEMENTED AND VERIFIED in Node and desktop Chromium (en + ar).
Owner decision: the app is called "Zezo T.V"; the package id, repository, storage keys (`itv.*`), the transfer-code
prefix (`ITV1`), the diagnostics report name (`itv-diagnostics`) and code comments keep I.tv as technical identifiers.

- **Logo** (original, drawn from geometry by `scripts/brand/build.js`, no fonts or third-party art): the mark is a
  rounded brand tile (#ff5a82 → #e0245a → #a5113f) with a white Z whose last stroke ends in a play head; the wordmark
  is "Zezo" in white rounded geometric strokes and "T.V" in a pink-to-coral gradient. Files: `assets/logo.svg`
  (557×120 lockup), `logo-mark.svg`, `logo-word.svg`, `watermark.svg` (glyph only). Shown as `<img>` of our own SVG
  files (`ITV.brand.img`, js/ui/brand.js); no markup from strings.
- **Where:** rail (mark over the icon column, wordmark beside it when the rail opens; mirrored order in Arabic),
  welcome screen (lockup), Settings > About (mark on the version row, "Zezo T.V 1.0.0"), Health Center version row
  ("Zezo T.V 1.0.0"), every user string that said I.tv (en + ar, 34 strings). The screensaver shows only a moving
  clock and no brand, so it was left unchanged (a static logo would work against its OLED purpose).
- **Icons:** `assets/icon.png` 80×80 and `largeIcon.png` 130×130 (the mark tile on a transparent background, 4 %
  inset), `assets/tizen-icon.png` 512×423 (mark and wordmark on a dark tile; `scripts/package-tizen.sh` copies it to
  `icon.png`, which `tizen/config.xml` names). LG and Samsung developer sites were not reachable from the build
  machine: 80/130 are the sizes appinfo.json already used, 512×423 is Samsung's TV icon size as remembered, not
  re-checked. DEVICE VALIDATION REQUIRED (TEST-MATRIX BR-1).
- **webOS splash:** appinfo.json `"splashBackground": "assets/splash.png"` (1920×1080, 119 KB, palette PNG). It is a
  render of the intro stage itself (the `#intro` markup from index.html styled by css/app.css, `still`), so the
  lockup sits at the same 1.6× size and place (`INTRO.LOCKUP`: 891×192 at 514, 444) and the logo is visible on the
  stage's first frame: no blink or jump at the hand-off (branding.js compares the script-less stage to splash.png
  pixel by pixel; on a TV DEVICE VALIDATION REQUIRED, BR-2). The
  field name is in the appinfo schema shipped with `@webos-tools/cli` 3.2.6 ("shown in loading screen"), and
  `ares-package` accepts it. Not observed on a TV (BR-2). Tizen has no equivalent in config.xml; nothing added there.
- **Launch intro** (`js/ui/brand.js`, `#intro` in index.html before the scripts, CSS at the end of css/app.css):
  flat black stage with a static radial brand glow (a child no larger than its ellipse, 1640×800, so less to
  rasterize than a full-screen gradient); the lockup is still and visible from the first frame; a soft elliptical
  light crosses it (0.1-0.9 s); transform and opacity only, no filters. It fades out (0.4 s) at
  `max(first screen ready, 0.9 s)`, never later than 2.1 s, so it is gone by 2.5 s at worst. **Accepted startup
  cost:** on a launch with no key pressed, a first screen that is ready before 0.9 s stays covered until then, and
  is fully visible at about 1.34 s (was 1.84 s with the first 1.4 s minimum). Reduce motion and later launches in
  the session add nothing. TV boot-to-usable measurements (BR-3) must count this. "Ready" = Home with the
  saved catalog (or its outlines), the welcome screen, or "Who's watching?". Any key skips it (0.2 s fade; the key
  does nothing else), as does a pointer click. Reduce motion (setting or system): the logo shows still and the stage
  fades 0.2 s once the screen is ready, no minimum. Once per launch: sessionStorage `itv.intro` (profile switch and
  language change reload without it; whether a TV clears sessionStorage when the app is closed is
  DEVICE VALIDATION REQUIRED, BR-6). A stylesheet safety fade hides the stage after 6 s if the scripts never take
  it over; any error in the intro code removes it. A boot that comes later than `INTRO.LATE_MS` (5.5 s after
  navigationStart, or the stage's computed style already fading/hidden when Navigation Timing is missing) gets no
  intro at all: the stage is removed and the session flag set, so the intro never comes back after the safety
  fade (branding.js holds app.js back 6.8 s to prove it). Measured (desktop Chromium): fade at 900 ms, gone at
  1,340 ms. While the stage is up `body.intro-on` keeps the 1920×1080 backdrop JPEG off the Home hero and the
  welcome screen (gradient only), so its fetch and decode land after the stage is gone, not under the animation
  and Home's first frame (branding.js checks the request comes after removal). Raster cost on webOS 3 / Tizen 2017
  is DEVICE VALIDATION REQUIRED (BR-3).
- **Backdrops:** `assets/bg-brand.jpg` (1920×1080, 69 KB: near-black, crimson glow top right, violet glow bottom
  left, faint light streaks and glyph watermark, dark reading side, light noise against banding) on the welcome
  screen and behind the Home spotlight / hero when the item has no artwork (`.hero-bg.brand-bg`; provider art still
  replaces it). Arabic uses `assets/bg-brand-rtl.jpg` (70 KB): the same drawing mirrored (glow and streaks on the
  left, dark side behind the right-aligned text) with the glyph watermark drawn the right way round, not reversed;
  the hero anchors it to the left edge where `[dir=rtl] .hero-bg` sits. Settings and the Health Center get a static CSS gradient light behind the title (mirrored in
  Arabic); empty states a faint glyph above the message. High contrast removes every one of them (and the intro's
  glow and light). Midnight keeps them (they are dark, no seams). Measured contrast (text made transparent, brightest
  pixel behind the text): welcome title 13.7:1, welcome text 6.13:1, Home hero title / meta / kind 17.7 / 12.7 /
  11.4:1, Settings title 17.7:1 (en and ar).
- **Packages:** the webOS package grows from 164,464 to 482,094 bytes (splash 119 KB, backdrops 69 + 70 KB, the Tizen icon
  35 KB travels in both packages because `scripts/stage.sh` copies `assets/` whole).
- **Tests:** `test/brand.test.js` (11 tests: mode, end time, fade, controller with fake timers for minimum / cap /
  key / click / Reduce motion / once per session, icon and splash sizes, SVG safety, index.html order, no CSS
  variables or blur, no I.tv in strings); `test/e2e/branding.js [en|ar]`. `test/e2e/serve.js` serves `.svg` and
  `.jpg` with their types; `test/e2e/r8.js` expects "Zezo T.V" in the version row. Existing suites are unaffected:
  their first `goto` plays the intro, the `reload` after their set-up does not.
- **Not done:** no animated or video splash (the webOS splash is a still image); no logo in the screensaver; no
  `requiredACG` change.
- **Branding review fixes:** intro no longer comes back after the css safety fade on a slow boot (LATE_MS);
  "not a Zezo T.V transfer code" (was "an"); minimum 1.4 → 0.9 s with honest comments (accepted cost above);
  backdrop JPEG deferred until the stage is gone and the stage glow shrunk to its ellipse; mirrored Arabic
  backdrop; splash rendered from the intro stage, logo still from the first frame (the rise-in animation is gone:
  it made the logo blink out after the splash). brand.test.js 15 tests; branding.js adds slow boot, splash match,
  deferred backdrop and Arabic mirror checks.

## Player controls (2026-12-15)

Owner request (translated): inside playback, a list of upcoming and previous episodes, fast forward and rewind, next
and previous episode, pause and resume, and jump to a specific minute. Pure logic in `js/core/playctl.js` (Node
tests), UI in `js/ui/screen-player.js`, the time dialog in `js/ui/components.js` (`UI.timeEntry`), the Xtream
episode request shared by the detail page and the player (`app.loadSeriesInfo` / `app.needsSeriesInfo` in js/app.js).
Nothing here has run on a TV.

- **Controls row (videos):** Play/Pause (label follows the state), «« Rewind, Fast forward »», ▕◀ Previous episode,
  Next episode ▶▏ (each hidden at its end of the series; seasons are crossed), ≡ Episodes, Go to time, Start Over, then
  Audio, Subtitles, Picture, Switch source, Stream info, Sleep (still last). Each control has a fixed `data-act`
  (playpause, rw, ff, prev, next, episodes, goto, restart) for tests. Media glyphs sit in LRE/PDF so they are not
  mirrored in Arabic. The row is rebuilt whenever the video OSD shows (it used to keep the last list) and keeps focus on
  the same control when the list changes; a switch made from the row keeps the row up. Live channels: unchanged.
- **Remote keys (videos):** OK and PLAY_PAUSE toggle, PLAY resumes, PAUSE pauses (also with the controls row up and
  in the episodes panel). FF / RW step through 10 s → 30 s → 1 min → 5 min while presses come within 1.5 s; the step
  grows at most once per 400 ms and presses closer than 200 ms to the last counted one (a held key's auto-repeat) are
  ignored, so holding FF climbs over about 1.2 s instead of one level per repeat; a pause or the other direction
  starts again at 10 s; the target shows as "»» +30 s" in the
  middle, a mark and a time tip on the bar, and the seek is applied 650 ms after the last press (one seek, not one per
  press). Seeking only: no `playbackRate` anywhere. LEFT / RIGHT keep ±10 s with acceleration (unchanged).
  **Episodes:** NEXT / PREV and **CH+ / CH-** open the next / previous episode (toast "S1 E3 · title"); quick presses
  add up and only the last one opens (600 ms after the last press; desktop: two CH+ presses = one load). CH keys still
  zap on live channels and still return a catch-up programme to live; that is the only change to CH. Blue opens the
  episodes panel, Green opens Go to time (films: Green too; Blue does nothing). **Films:** NEXT / PREV act as FF / RW
  (was ±60 s). Digits keep their existing meaning in videos (channel number entry), so they do not open Go to time:
  the control and Green do. Live channels: FF does nothing and RW keeps rewinding archive channels one minute through
  the provider (unchanged); no seeking controls on live.
- **Hints:** episodes show OK Play/pause, ◀▶ Seek, ▲▼ Controls, CH ▲▼ Next / previous episode, Blue Episodes, Green
  Go to time; films keep their three hints (r6.js counts them).
- **Paused badge:** ❚❚, "Paused", position / length and time left in the middle of the picture, with the title and
  time bar kept up (as before, the OSD does not hide while paused); the time row also shows "4:55 left".
- **Episodes panel:** over the video on the end side (right; left in Arabic), playback continues. Series title,
  season pills (only with 2+ seasons), the season of the playing episode with that episode highlighted and focused;
  rows show number, title, provider thumbnail (else the number), minutes when known, minutes left / progress bar,
  watched tick, "Playing now". Left / Right change season from the pills or the list (mirrored in Arabic), Up from
  the first row reaches the pills, CH± page, OK plays (the current episode's position is saved first, the chosen one
  resumes where it was left), OK on the playing one or Back / Blue closes, 20 s without a key closes. Windowed
  (`UI.VList`, 6 rows drawn): desktop, 400-episode season, open 1.3-1.5 ms, page 0.2 ms, 6 rows in the DOM. Xtream:
  a list that is not loaded shows "Loading…" and loads through `app.loadSeriesInfo` (the detail page's request, moved
  there unchanged).
- **Go to time:** hours (videos of 1 h or more), minutes and seconds fields, left to right in every language; digits
  type (first digit replaces, second appends, then the next field; the first digit in a field also sets the smaller
  fields after it to 00, so "minute 5" from 3:47 is 5:00, and the dialog's note says so), Left / Right change field, Down reaches the
  on-screen keypad (1-0, Delete, OK) for remotes without digits, Red deletes. A preview bar in the dialog and the OSD's
  mark and tip show the target; OK seeks, a time past the end (or in the last 3 s) is refused with "Choose a time
  before 5:00." and the dialog stays; minutes / seconds over 59 are refused; Back cancels without seeking. It is an
  ARIA dialog like the other three (a11y-r11.test.js now counts four).
- **Storage:** no new keys. Progress saving uses `lib.saveProgress` (batched as before).
- **Sizes:** start-up JS 742,194 bytes in 36 files (was 711,367 in 35: +30,827, +4.3 %; playctl.js 6.4 KB, the rest in
  screen-player / components); css/app.css 78,051 bytes (was 71,339).
- **Tests:** `test/playctl.test.js` (3 tests, 5 after the review fixes: ramp schedule, reset and held key; time fields, typing, parsing and range;
  previous / next across seasons, agreeing with `library.nextEpisode`); `test/e2e/player-controls.js [en|ar]`
  (77 checks with fixture `test/e2e/pc.m3u`: a 2-season M3U series on the WebM clips, a stubbed Xtream series, a
  400-episode season, a film and a live channel; NEXT / PREV / PLAY are synthetic key events with the TV key codes).
  Measured there (desktop): three FF presses moved 100 s (10 + 30 + 60); one RW −10 s; Go to time 3:15 landed at
  3:16 read back; progress saved before a switch 63 s, resumed at 63 s.
- **Review fixes (2026-12-15, independently confirmed findings):**
  - The episodes panel (z-index 6) stayed over "Up next" and the error box when an episode ended or failed while it
    was open; keys went to the hidden buttons and auto-next ran out of sight. `showNext` / `showError` now close the
    panel (and Go to time) first.
  - Go to time stayed open across auto-next and its preview / target carried over to the next episode (OSD never
    hid); a film ending with it open only closed the dialog. The dialog now closes with its preview on `start()`,
    `leave()`, episode end and error; `onEnter` never seeks an item other than the one it was opened for; the film
    end leaves the player.
  - Focus after Previous / Next reached the first / last episode fell on whatever slid into the index (Next, so a
    second OK jumped forward). It now rests on Play/Pause; rewind / FF / Go to time / restart, which only hide while
    the next video loads, get focus back when they return.
  - FF / RW counted each key repeat as a press (0.4 s held at 10 Hz jumped 700 s): paced by time now (see above).
  - Every seek / skip press and engine state change rebuilt the unfocused controls row and forced a layout. The row
    is now rebuilt only when what it shows changes (item, play / pause, seekable, sources, sleep, language,
    previous / next), `setFocused` only runs when focus changes, and the flat episode list is cached per series.
    Desktop: 0 row mutations over six seek presses (was 26 per press).
  - The 'time' handler no longer redraws the hidden OSD under the episodes panel or the channel list; the
    "time left" text is written only when it changes.
  - AVPlay (DEVICE VALIDATION REQUIRED): a second seek during an in-flight `seekTo` built on the stale pre-seek
    position and could be refused. `AvplayAdapter.seek` now answers the requested target from `position()` at once,
    queues a seek asked for during another (only the latest is sent after the success / error callback, or after a
    5 s guard), and ignores play-time events while a seek is in flight. Unit-tested against a fake `webapis.avplay`.
  - Tests: playctl.test.js (held-key pacing, fields cleared after a typed field), avplay.test.js (seek queue),
    player-controls.js section 10 (panel vs Up next / error, Go to time across auto-next and film end, no row
    rebuild while seeking, no OSD redraw under the panel, focus after Previous at the first episode and while
    loading, hours field with a stubbed 2 h length, Red deletes, CH+ from a failed episode, held FF).
- **Not done / limits:** digits do not open Go to time (they tune channels, see above); no playbackRate fast
  forward (deliberately); no thumbnails on the time bar (no source supplies trick-play images); AVPlay seeking,
  NEXT / PREV key codes on LG remotes, and the panel's speed on old TVs are DEVICE VALIDATION REQUIRED
  (TEST-MATRIX PC-1 to PC-8).

---

## Remote rhythm: chase scrolling (2026-12-17)

Creative council idea 4 («إيقاع الريموت»), implemented alone. The old slide was a CSS
transition (272 px / 200 ms on `.strip`, `.rows-track`, `.grid-track`) re-targeted before
it settled, so a held arrow dragged a half-finished transition behind the finger.

- **Model (`js/core/rhythm.js`, pure, ES5).** `Chase` is exponential damping,
  `pos += (target - pos) * (1 - e^(-dt/tau))`: every frame moves a fraction of the
  remaining distance, so the offset approaches monotonically and cannot overshoot at any
  frame rate; re-targeting just moves the goal (no queue) and reversing is smooth.
  `Rhythm` reads press cadence: calm presses get tau 54 ms (a poster step is ~95% there
  in ~160 ms with a soft tail), a second rapid press tau 40 ms, and from the third rapid
  press (intervals <= 170 ms, same direction) a belt with tau scaled to the repeat
  interval (18-34 ms), so at a 70 ms repeat the steady lag is ~100 px, under half a card,
  and release settles to the pixel in ~130 ms (council budget < 150 ms). A direction
  change resets the streak: a quick correction back is precision, not belt.
- **Integration (`js/ui/components.js`).** Logical focus is unchanged and immediate:
  `key()` moves the index and the ring in the same press; only the strip/track transform
  chases, on one rAF loop per Rows/Grid instance, transform-only, sub-pixel until the
  exact landing. The three CSS transitions are removed so nothing double-smooths. On the
  belt the container carries `.belt` (card focus zoom off, ring stays), `artPriority`
  demotes passing cards to the off-screen image tier, and `onFocus` carries `meta.belt`
  so the rows-screen hero (`js/ui/screens-browse.js`) stops rebuilding text and settling
  backdrops for passers-by; when presses stop and the offset lands, `onSettle` fires once
  -- artwork tiers are re-promoted and the hero is shown for the title stopped on (the
  existing 400 ms home-art settle then runs once, as before). RTL needs no special case:
  the sign lives in the target (Arabic strips chase a positive offset), pinned by test.
- **Guards.** Rebuilds (`setRows`/`setItems`/`refreshCards`), pointer clicks, focus
  returning and Reduce motion (body class, the app's one signal) snap instantly -- content
  never slides under a resting pointer, and Reduce motion queues no rAF and never belts,
  so the hero is never deferred there. An engine without rAF falls back to instant
  offsets. No new colour/size/radius (visual freeze intact), no new strings, no artwork
  ceiling moved (visualcap untouched); the existing Health visual sampler already
  measures key-to-painted-focus and dropped frames during a held arrow, which is how the
  device session judges this (TEST-MATRIX RR-3).
- **Tests:** `test/rhythm.test.js` (10 tests: calm monotonic glide, mid-flight re-target
  and reversal, cadence classification incl. held-arrow timing and belt expiry, belt lag
  and settle budget, RTL sign, stalled-frame clamp, snap; plus Rows/Grid driven through a
  fake DOM with hand-pumped rAF/clock -- instant logical focus vs visual lag, belt art
  demotion and one settle, RTL, Reduce motion, pointer snap -- and wiring guards).
  Feel and numbers on real hardware are DEVICE VALIDATION REQUIRED (RR-1 to RR-3).

## Visual capability layer: classify and measure, raise nothing (2026-12-16)

UX council idea 5, at the council's strict timing: measurement preparation only, no blind
ceiling raise before a real-device session with numbers. The owner's TV is a modern 2024
56-inch LG; the oldest supported platform (webOS 3 / Chromium 38, Tizen 2017 / Chromium 47)
stays the floor and loses nothing.

- **Tier gate.** `js/core/visualcap.js` classifies modern/compat from the Chromium engine
  major already in the user agent (`ITV.platform.info`): engine >= 85 is modern (roughly
  2022-and-later TV engines), the floor and any unknown engine are compat. Settings >
  Display > Visual capability (appended last, per profile, pref `visualMode`) offers
  Automatic / Modern / Compatibility; forcing a mode is explicit and reversible, and the
  note says plainly that nothing else changes yet. Imported settings accept only the
  three offered values.
- **Ceilings unchanged, by construction.** `visualcap.ceilings()` returns today's sizes
  for both tiers and for a manual Modern override alike: backdrop w1280, poster w342,
  wide w780, no neighbour prefetch, `raised: false`. No call site was repointed, so
  backdrop/poster sharpness, prefetch and effects behave exactly as before this PR.
  Raising any of them for the modern tier is a later change that must cite device-session
  numbers (TEST-MATRIX VC-2/VC-3), not this classification.
- **Measurement.** A sampler window runs on the first session that actually browses
  (60 s; an idle window stores nothing and the next launch retries) and on demand from
  Health Center > App > Measure visual performance now (30 s). It records key-press to
  painted focus (dispatch start to the next rAF frame; median/p95/max over arrow
  presses), frame intervals and an estimated dropped-frame count while an arrow is held
  (intervals past two 60 Hz frames), and the count plus decoded pixel sizes of artwork
  loaded in the window (largest picture, total megapixels). Download bytes are not
  claimed: they are not honestly measurable for cross-origin provider artwork, and the
  Health row says so. The frame loop runs only around arrow keys inside a window;
  outside one, artwork notes are a single boolean check. Every entry point is guarded
  so diagnostics cannot break input.
- **Storage and display.** The last measurement (numbers and enums only, bounded and
  rebuilt field by field) persists in the existing local Health record, shows in Health
  Center > App next to the detected/forced tier and engine, is cleared with the other
  diagnostics, and rides in the sanitized report as `visual.current` (with
  `ceilingsRaised: false`) and `visual.lastMeasurement`. Nothing leaves the TV.
- **Deferred by measurement, not implemented:** a UHD-panel (3840-wide canvas) experiment
  and blur / Ken Burns touches. Both are separate, later experiments gated on VC-2/VC-3
  numbers, modern tier only, off under Reduce motion, compat untouched; see TEST-MATRIX
  VC-4. The A/B session plan (ambient artwork background, live Home background, w1280
  backdrop sharpness on the 56-inch panel) is TEST-MATRIX VC-3.
- **Tests:** `test/visualcap.test.js` (8 tests: detection incl. floor/unknown, override
  resolution, ceilings identical in both tiers, sampler with a fake clock/rAF incl. a
  100 ms stall, auto-stop and idle-window rule, preference default/per-profile/import
  check, Health persistence/sanitization/report, en + ar strings and wiring). Tier
  accuracy, measurement overhead and every number on real hardware are DEVICE
  VALIDATION REQUIRED (TEST-MATRIX VC-1 to VC-4).

## Cinema mode (2026-12-16)

Owner request: a cinema mode that dims the interface and focuses on the content on the detail and
playback screens, toggled from the remote with a clear key that does not clash with the current keys,
in Arabic and English. Pure logic in `js/core/cinema.js` (Node tests), styling in `css/app.css`,
wiring in `js/ui/screen-detail.js` and `js/ui/screen-player.js`. Nothing here has run on a TV.

- **Key: Red.** It was the only colour key free in both places: on a detail page Yellow is Favorite /
  watched, Blue is My List and Green searches (app.js); in a film / episode Yellow and Blue keep those
  meanings and Green goes to a time. Live channels and catch-up are excluded on purpose: there Red
  already flips to the last channel (and groups channels in the list over the video), so cinema never
  takes a live key away and never needs a second way out there. The preference is suspended, not
  forgotten, while a live channel plays, and applies again on the next film / episode / detail page.
- **Detail page:** the backdrop comes forward (opacity .6 → .95, lighter shade, mirrored in Arabic,
  Midnight tint kept) while meta, plot, credits, hints and every non-focused button, season pill and
  episode row dim to .38 (the chosen season / episode keeps .65). The poster, title and whatever has
  the focus stay at full strength, so focus is never lost in the dimming; zones, keys and clicks are
  unchanged. Both hint bars name Red.
- **Player (film / episode):** turning it on hides the OSD at once; when shown, its gradients are
  lighter, title / times dim to .6, non-focused controls and hints to .38 (focused control full), and
  it hides in half the usual time (2.5 s plain, 5 s with the controls row; `cinema.osdMs`). Turning it
  off shows the OSD once, undimmed. Subtitles, the paused badge, the skip indicator, the episodes
  panel, Go to time, the error box and Up next are never dimmed, and Red does not toggle while one of
  them holds the keys. Film / episode hints name Red (films now show four hints, episodes seven).
- **State, exit, memory:** a "Cinema mode" badge with a red key sits on the end side while it is on
  (mirrored in Arabic; clicking it toggles too), and the toggle toast names the way out in both
  languages. The state is the per-profile preference `cinemaMode` (off by default; old saved data
  reads as off), so it is remembered across titles, restarts and profiles independently, travels in
  transfer codes and settings backups only when on, and Settings > Display (last row) can turn it off
  without opening a title. High contrast keeps its faint backdrop, strong shade and .85 floor instead
  of the dimming, so its contrast ratios hold; Reduce motion removes the fades.
- **Tests:** `test/cinema.test.js` (9 tests: eligibility incl. live / catch-up exclusion, active /
  toggle state, OSD timings, class token, preference default / persistence / per-profile / old data /
  imported type check, transfer codes, en + ar strings, script order and wiring, CSS focus exemption
  and undimmed panels); hint counts updated in `test/e2e/r6.js` and `test/e2e/player-controls.js`,
  which also gained Red on / off, badge and focused-opacity checks in a film (desktop Chromium, not
  run in this environment: Playwright is not installed here). Red on LG / Samsung remotes, the dimmed
  look on a panel and OLED behaviour are DEVICE VALIDATION REQUIRED (TEST-MATRIX CM-1 to CM-3).

## Auto quality (2026-12-16)

Owner request: when the network weakens or the stream stutters, step down to a lighter
copy instead of buffering, and climb back when it stabilises — with his explicit worry
that it must not wrongly drop the quality and sit there. Pure decisions in
`js/core/autoq.js` (Node tests, fake clock), wiring in the engine (buffering episodes,
stable-playing timer, seek grace, preview exclusion), the player (Quality menu, OSD
line), `app.liveSources` / `app.movieLadder` (the ladders) and Settings > Playback.
Nothing has run on a TV.

- **Honest scope.** The provider gives one URL per channel / title, and neither the
  HTML5 `<video>` pipeline (webOS) nor AVPlay exposes the renditions inside an HLS
  master playlist to the app — the TV picks those itself, and this does not claim
  otherwise. Auto quality switches only between separate copies of known quality: a
  live station's other channels, and a film's versions with the same language tags and
  codec. Unknown-quality copies are never an auto step; episodes get no ladder (series
  versions would need the same episode mapped across copies, which the catalog does
  not prove); with no ladder, playback is exactly as before.
- **The safeguards.** One hiccup never steps down: 3 buffering episodes inside 60 s are
  needed, and buffering within 3 s of a seek does not count. It climbs back by itself
  after 30 s of continuous playing, one level at a time, never above the level the
  viewer started at; a climb that fails again waits twice as long next time (capped at
  120 s) so it cannot flap but is never parked low. The floor is HD by default
  (Settings > Playback can lower it to SD or raise it to FHD): auto never crosses it,
  and when the evidence is strong at the floor it says so once instead of switching.
  A quality pinned in the player's Quality menu — or any hand switch of source — turns
  auto off for that play; picking Auto hands it back. Turning auto quality off in
  Settings leaves pinning available. Every change is toasted and the OSD names the
  current quality (auto or pinned); nothing changes in silence. A preview (Live TV box,
  Home background) never steps quality by itself; promotion to full screen arms it.
- **One connection.** A step is an ordinary source switch: the current connection closes
  first, position is kept for films, late events from the old copy are dropped by the
  session guard, and a 30 s cooldown between steps down keeps switches from bursting.
  Error fallback to a backup lowers the ceiling, so auto never climbs back to a copy
  that just failed in the same play.
- **Tests:** `test/autoq.test.js` (controller: one/two hiccups, repeated buffering,
  window expiry, floor hold + notice once, cooldown, manual pin, auto off, unknown
  quality, failed-climb backoff, error-fallback ceiling, snapshot; movie ladder:
  language/codec exclusion, chosen-version start, backups; preferences; the real
  engine: step down + climb back with position kept, floor, pin, hand switch, seek
  grace, preview vs promotion, no ladder, auto off). Buffering cadence on real TVs,
  switch latency against a one-connection provider, and the toast/OSD look are DEVICE
  VALIDATION REQUIRED.

## Live Home background (2026-12-16)

Owner request: a live Home screen — the last or current channel keeps playing behind Home while
browsing, muting / stopping cleanly on the way to other screens or into content, respecting a
one-connection provider limit, and switchable in Settings. Pure controller in `js/core/homebg.js`
(Node tests), wiring in `js/app.js` (controller, last channel, blocked check), the Home wrapper in
`js/ui/screens-browse.js` (badge, class, enter / leave / resumed / idleStop), hand-overs in
`js/ui/screen-player.js` and `js/ui/screen-live.js`, styling in `css/app.css`. Nothing here has
run on a TV.

- **Off by default, on purpose.** The per-profile preference `homeLiveBg` (old saved data reads
  as off; transfer codes and settings backups carry it only when on; Settings > Playback, next
  to the Live TV preview row, with the reason in the note). Home is the first screen: starting a
  stream there unasked would spend a one-connection subscription's only connection — and
  bandwidth, with sound — before the viewer chose anything, and could block another device.
- **One connection, by construction.** The background is the same single engine (and video
  surface) as the Live TV preview, the guide corner window and full screen. A channel already
  playing is adopted with no `play()` call and no reload (Back from full screen, from the
  preview, from the guide); a cold start plays the last channel as a preview (not counted as a
  chosen play, no history write) with its backup sources; opening content or Live TV hands the
  stream over (promotion of the same channel, adoption into the preview box, or replacement
  through the same engine, whose load closes the previous source first); leaving Home for
  anywhere else — detail, Movies, Series, Search, My List, Settings, profiles, guide — stops
  the engine. Stopping is also the mute: AVPlay has no per-player mute, so it is the only clean
  silence on both platforms. A film already playing is never hijacked.
- **Guards.** A hidden, adult or Kids-blocked channel never starts and is never adopted (no PIN
  prompt on Home; if it becomes blocked while playing, it stops); a private session never starts
  it; a stream that failed for good is not restarted by a data refresh (leaving and returning
  tries once more, bounded as usual); "Still watching?" unanswered stops it and a refresh does
  not undo that on the same visit; a suspension releases it and resuming Home starts it again;
  the screensaver does not cover a playing background, as with any playing stream.
- **Look.** Home goes transparent under reading-side and bottom scrims (mirrored in Arabic,
  Midnight tint kept, High contrast shade stronger), the hero artwork steps aside, rows and
  hints keep dark ground, and a badge names the channel with its connection state (connecting,
  buffering, could not play); clicking the badge watches it full screen. Cinema mode is
  untouched: it still applies only to detail pages and films / episodes, and live Red still
  flips to the last channel.
- **Tests:** `test/homebg.test.js` (15 tests: start as preview with backups, adoption in every
  active state with no play call, no hijacking a film, off / on / off through sync, the full
  leave matrix, blocked start / adopt / mid-play, no-channel then catalog arrival, failed
  stream not restarted by refresh, still-watching hold, the real engine never holding two
  loads across start / adopt / promote / replace / stop, preference default / persistence /
  per-profile / old data / imported type check, transfer codes, en + ar strings naming the
  one-connection cost, wiring, CSS scrims / badge / contrast). Picture and sound behind Home,
  the badge look, and AVPlay full-frame rect behaviour are DEVICE VALIDATION REQUIRED
  (TEST-MATRIX HB-1 to HB-3).

## Home artwork background (2026-12-16)

Owner request: a living Home background -- the focused title's poster becomes the screen's
background while browsing Home, dimmed enough to keep text readable, with a smooth transition
that does not strain an old TV, and a setting to turn it off if performance suffers. Pure
decisions in `js/core/homeart.js` (Node tests), the two backdrop layers and wiring in
`js/ui/screens-browse.js`, styling in `css/app.css`. Nothing here has run on a TV.

What already existed, and was strengthened rather than rebuilt: the hero already showed the
focused item's backdrop above the rows (1440x620, 250 ms settle, fade out then swap), the
spotlight already expanded it to 1920x900, the series page already used the poster as a
full-screen dimmed background, and the live channel background already owned the full frame
when on. What was missing was the rows area (plain black), a true crossfade (the old swap
dipped through black), and an off switch for the effect.

- **No extra download, no second decode.** The background is the hero's own layer stretched
  to 1920x1080 (`.scr-home.ambient-on`), at the same URL the hero always loaded
  (`homeart.artFor`: backdrop at w1280, else poster at w780; live channels and genre chips
  get the brand backdrop, never a stretched logo). The added cost is one full-screen raster
  and the crossfade, which is what the setting removes.
- **Old-TV timing.** Focus must settle 400 ms before a picture is even loaded (a held arrow
  key decodes nothing per step), the new picture loads before it is shown (no blank or
  half-decoded frame; a failed picture falls back to the brand backdrop, not the previous
  title's art), then two layers crossfade on opacity only over 450 ms and the hidden layer
  is emptied, so one full-screen picture is kept at rest. Leaving Home cancels anything
  pending. Reduce motion removes the fade with every other transition.
- **Readable.** Half opacity under a reading-side scrim and a much stronger bottom scrim
  where the rows are (mirrored in Arabic, Midnight tint kept, High contrast fainter under a
  stronger shade), row / card text shadowed, hints on translucent ground. The spotlight
  brings the picture forward (0.85) with the rows' peek still shaded; hero text keeps its
  exact place in both states.
- **Coexistence: the live channel wins.** While the live Home background plays, the artwork
  scheduler is suspended (nothing loads or decodes behind the video) and CSS restores the
  plain hero geometry, exactly the live look from before this feature. When the channel
  stops, fails, is held by "Still watching?", or is turned off in Settings, the focused
  title's artwork returns. One background at a time, decided in `setLiveBg` and on Home
  entry (turning the live setting off notifies nobody, so entry re-decides).
- **Setting.** Per-profile preference `homeAmbientBg`, on by default (old saved data reads
  as on; transfer codes and settings backups carry it only when off), Settings > Display
  after Cinema mode, with the cost and the way out in the note (en + ar). Off restores the
  previous plain hero exactly; other row screens (My List, Similar, collections) never had
  the full-frame background and still do not, though their hero now crossfades too.
- **Tests:** `test/homeart.test.js` (13 tests: picture choice incl. TMDB sizes shared with
  the hero and the URL safety gate, enabled / live-wins, fast browsing loads nothing,
  load-before-show, superseded loads, failure fallback, suspension and return, stop on
  leave, preference default / persistence / per-profile / old data / imported type check,
  transfer codes, en + ar strings, wiring incl. Home-only, CSS scrims / themes / live
  geometry); the browser checks now read the visible layer (`.hero-bg-on`). The dimmed look
  over a bright poster, crossfade smoothness and browsing speed on an old TV are DEVICE
  VALIDATION REQUIRED (TEST-MATRIX HA-1 to HA-3).

## Poster halo (2026-12-17)

Creative council idea 6 («هالة البوستر»), owner-approved as a standalone change. Pure
decisions in `js/core/posterhalo.js` (Node tests), the one halo element in
`js/ui/dom.js`, wiring in `js/ui/components.js` (Rows + Grid) and
`js/ui/screens-browse.js` (guards), styling in `css/app.css`. Nothing here has run on
a TV.

- **The card's own picture, enlarged.** The halo is a second element behind the focused
  card carrying the exact URL the card already loaded (`card._haloArt`, stored by
  `dom.card`), enlarged by CSS (the enlargement softens it) at opacity capped at 0.28
  and feathered by a radial mask. No colour extraction or canvas sampling, no blur
  filter, no WebGL, no Ken Burns, no glass. It is only set once the card's picture has
  actually arrived (`haloReady` checks the loaded image), so it downloads nothing,
  decodes no second size, and never retries a failed poster; artwork still loading is
  waited for with bounded retries (~3 s), then the card stays plain.
- **Settle, then crossfade.** Focus must rest 400 ms (the hero background's pause)
  before a halo appears, so a held arrow key grows nothing per step. Moving on fades
  the shown halo out over 450 ms while the next title settles, then the new one fades
  in over the same span. Stepping away and back restores the shown halo; a background
  rebuild that replaces the card under the same focus key transfers it at once.
  Blur, leaving the screen and cards leaving the virtualized window remove it and its
  timer immediately (`dom.release` sweeps halos too), so at rest no halo raster is kept.
- **Guards.** Modern visual tier only (`visualcap`): the compatibility floor keeps
  plain cards exactly as before, mask syntax and extra raster included -- this is the
  first effect the tier gates, and the Settings note now says so in en + ar (artwork
  ceilings still do not move in any mode). Never in High contrast, cinema mode or
  Reduce motion, and never over the live Home background (one picture at a time; when
  the channel stops the settle re-arms). Live channel logos and genre chips never
  glow. The CSS guard twins (`.theme-contrast`, `.reduce-motion`, `.cinema`,
  `.live-bg`) hide it even for one frame. No new setting: Compatibility mode, High
  contrast, cinema and Reduce motion are the off switches.
- **Tests:** `test/posterhalo.test.js` (14 tests: settle / rapid navigation, crossfade
  order, restore, guard fade-out, off/leave cleanup, bounded artwork retries, rebuild
  transfer, guard matrix, DOM exact-URL reuse after load with release cleanup, wide /
  live / bare cards, script order, Rows + Grid + screen wiring, CSS cap / mask / guard
  twins, no canvas / blur / second download). The glow's look and cost on the 2024 LG
  are DEVICE VALIDATION REQUIRED (TEST-MATRIX PH-1 to PH-3).

## Visual freeze and drift guards (2026-12-16)

UX/UI council recommendations 4-5, before the real-device session. The freeze is declared in the
`css/app.css` header: no new colour, font size or border radius outside the declared system until
after the session; a change that needs one amends the header in the same commit and says why.

- **24 px floor:** the three 22 px texts (`.key-ch`, `.te-unit`, `.te-note`) are 24 px.
- **Amber means one thing:** `#ffb347` stays on favorites (`.badge.fav`, `.chan-fav`) and the next
  episode (`.next-count`, `.ep-next`, `.ep-tag`) only. Everything else took an existing semantic:
  hero kind and settings values are text `#eef1f6`; programme/guide/synopsis times and meta, OSD
  status and the recommendation reason are secondary `#c6ccd8`; form messages are error `#ff8a8a`
  (success stays green); the Kids badge is brand-button `#e0245a` with white text; a Health problem
  row is brand `#ff3d6e` (an error row stays `#ff6b6b`); a selected Sports chip and the live now-bar
  are brand `#ff3d6e`, like every other selection and progress fill. No new colours.
- **One focus ring:** form fields, profile tiles and chips (and the health report, found with them)
  now carry the same 4 px white ring; High contrast gives them the 6 px yellow ring.
- **Arabic joining:** `letter-spacing` is reset in RTL for the hero kind, private badge and LIVE
  badge; the classes that keep it carry Latin/digits/codes only, pinned by the guard test.
- **Safe edges:** text and controls stay at least 40 px from the top and 44 px from the bottom
  (badges 16/36 -> 40 px top; hints bar 80 -> 96 px with rows/guide ending above it; rail clock,
  zap hint, health report and transfer position lifted; zap body 960 -> 880 px, matching its
  list height in JS). Backgrounds and video still bleed; the guide picture window is picture, not
  text, and keeps its corner. Nothing moves on the primary LG 56-inch 2024 target beyond a few px.
- **Coverage:** Large text and High contrast now cover the reading classes that were outside them
  (hints, meta lines, form labels/notes, guide/live/detail secondary text, badges, titles that fit).
- **Guards:** `test/visual-freeze.test.js` fails on any font under 24 px, amber outside
  favorite/next, a focus ring under 4 px, letter-spacing without an Arabic reset, a core
  text/background pair under 4.5:1, or a text class outside Large text / High contrast. Coverage
  exceptions are documented in the test with reasons (display sizes in fixed boxes, fixed badges
  and row glyphs, subtitles with their own setting, the fixed-line transfer code, hero plot and
  channel name in fixed-height boxes) and capped, so the lists only shrink.
- **Reference screenshots:** DEFERRED to the device session (TEST-MATRIX VG-1). The repo's only
  screenshot script (`test/e2e/r6-shots.js`) is desktop Chromium for review, not a simulator
  baseline, so no screenshot infrastructure was invented here.

IMPLEMENTED AND VERIFIED (unit: `test/visual-freeze.test.js`, full suite). DEVICE VALIDATION
REQUIRED for the panel look, overscan and the reference set (VG-1).
## Visual calibration + INFO panel (2026-12-16)

UX/UI council ideas 1-2, built for the owner's LG 56-inch 2024 panel first (the
modern screen is the target; webOS 3 / Chromium 38 stays the floor).

- **Calibration** (Settings > Display > Visual calibration, appended last so
  existing rows keep their places): safe-area frames at the panel edge, 2.5%
  and 5% inset, labelled inside each frame so a cropped label reads as
  overscan; the declared type scale (72/52/40/32/28/24) with Arabic and
  English on every line; a fully vocalised Arabic paragraph (always RTL) and
  an English pangram, to see hamza / diacritic clipping on the TV's own font;
  the focus ring on a real Back button beside a focused list row; the
  semantic palette with hex values; an eight-step near-black ramp for panel
  black; and fine lines with caption-size text over a gradient for backdrop
  sharpness. Data in `js/core/calibration.js`, screen in
  `js/ui/screen-calibration.js`, layout-only `.cal-*` rules in the declared
  palette / scale / radii. Nothing is stored; Back returns to Settings,
  Green still searches, INFO explains the screen.
- **INFO panel**: `js/core/keyhelp.js` is now the one hint registry. The hint
  bars (rows / spotlight, detail fav / episodes, Live TV, guide, Movies /
  Series, Search, Profiles, player OSD modes) render from it with their exact
  previous lists, and `app.showKeyHelp` in `js/app.js` generates the panel
  from the same entries: where you are, what each colour does here (the
  conditional meanings the bars cannot say: Green searches the category in
  Movies / Series / Live TV, Red removes / opens collection options only on
  those rows, Yellow marks watched in the episode list), and where Back goes.
  The dispatcher opens it on INFO wherever INFO was unhandled, including the
  side menu. No key contract is taken away: Live TV, the guide and the live
  player keep INFO for the programme card, and pressing INFO again while that
  card is open opens the panel (with no programme to show, the panel opens at
  once). Not wired, by design: a film / episode in the player (INFO shows /
  hides the OSD, whose hint bar is that screen's answer), the player's channel
  list and episodes sub-panels, dialogs other than the programme card, and
  the source form while its TV keyboard is up.
- Strings: 92 new keys in English and Arabic (1020/1020 parity).
  `test/calibration-info.test.js` (registry covers every screen, every label
  exists in both languages, INFO modes, exact bar lists, conditional panel
  truth, wiring, calibration data against the declared CSS system, 24 px
  floor in the calibration CSS). DEVICE VALIDATION REQUIRED: the INFO key
  reaching the app, the overscan reading, Arabic clipping and panel black on
  the real panel (TEST-MATRIX CAL-1 to CAL-2, INFO-1 to INFO-2).

# History

Each round's notes as written at the time, kept for reference. Status words and counts below describe that moment;
the tables above are current. Lines made stale by later rounds carry a "(Later: …)" note.

## Tonight's ticket (2026-12-16, creative council idea 5)

A cinema ticket stub on the detail page answers the commitment questions before Play: finish time
(local wall clock, starting now), remaining minutes for a film or remaining episodes with an
approximate span for a series, quality and language, and the resume point. Pure formatter in
`js/core/ticket.js` (Node tests), wiring in `js/ui/screen-detail.js`, styling in `css/app.css`.
Nothing here has run on a TV.

- **Data, all already on the TV, zero network for the ticket:** provider duration (`duration_secs`
  from VOD / episode info), local progress (its played duration beats the provider's) and watched
  flags, quality and language tags parsed from the provider title. When details or episodes arrive
  through the normal load, the stub fills in; before that it simply does not show.
- **Honesty:** a row with no source is omitted and a version-only stub never shows; a series with no
  episode durations shows the episode count only. Estimates are marked about / نحو: missing episode
  durations from the median known episode of the same series, multi-episode totals (back-to-back, no
  breaks) and half-hour rounding. Finish time rounds up to the minute, remaining minutes round up,
  and a finish on another calendar day says tomorrow / in N days (local dates, DST-safe). The clock
  follows the `clock24` preference. The stub re-renders every 30 s while the page is open so the
  finish time never goes stale, and stops on leave.
- **Look and keys:** vertical stub on the end side, dashed perforation and notches on its
  reading-start edge (mirrored in Arabic), 52 px finish time, declared palette / type scale / radius
  only. Static (no entrance motion; Reduce motion only stops the cinema dimming fade), never
  focusable, no key changes. The info column narrows while it shows and a series buttons row ends
  before it. Cinema mode dims it with the meta; High contrast is a black stub with white text and
  perforation; Large text grows every reading size.
- **Tests:** `test/ticket.test.js` (15 tests: the council example in Arabic, 12-hour edges, rounding,
  missing / invalid data, played-vs-provider duration, midnight and multi-day finishes, series
  remaining / median estimate / count-only / all-watched, Arabic plurals for minutes, episodes,
  hours, halves and days, version text, wiring incl. no-network and timer, CSS mirroring / cinema /
  contrast / large text / no motion); counted keys added to `test/arabic-daily.test.js`. Full suite
  57 test files passed. IMPLEMENTED AND VERIFIED (unit); the stub's look, title narrowing and
  buttons windowing on a real panel are DEVICE VALIDATION REQUIRED (TEST-MATRIX TT-1).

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
artwork size rewriting, on-screen keyboard for settings import (window.prompt on TVs). (Later: all built in
round 2, M3U catch-up in round 7; the settings import still uses the TV's prompt.)

## Performance at council round 1 (synthetic data; server CPU; superseded by the table at the top)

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
real provider samples to test against (Later: built in round 7, provider check DEVICE VALIDATION REQUIRED); restoring a settings code still uses the TV's own text prompt,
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
  the player controls and in Live TV's Sort & filter (on the focused channel, so a favorite can be
  numbered from the list without playing it) gives a channel your own number (swapping with the
  channel that had it); in the Favorites category, "Number favorites 1–n" numbers every favorite
  1, 2, 3… in the order shown (the current sort), the displaced channels taking the favorites' old
  numbers. Lists, zapping and number entry follow the numbers; they are kept per profile.
  Settings > Playback resets them. IMPLEMENTED AND VERIFIED in unit tests only (bulk numbering:
  order, swap, no-number favorite, provider duplicates, per-profile saving); DEVICE VALIDATION
  REQUIRED for the two new menu entries and the shared dialog on a remote.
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

## Round 4: playback reliability and device compatibility (2026-12-15)

- **Diagnostics.** The engine emits `diag` (shape documented at the top of `js/player/engine.js`) on every
  failure: class (network, timeout, unsupported, unavailable, init, offline), the adapter's raw detail
  (HTML5 MediaError code + readyState + networkState; AVPlay error name), a format guess from the URL
  path (`formatOf`, never storing the URL), source n of m, retry number and the action taken. Kept as
  `engine.lastDiag` for the error box and for `js/core/health.js` (Later: built in round 8).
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
| TMDB / own collection recommendations | IMPLEMENTED AND VERIFIED (Node); TMDB fields from the real API DEVICE VALIDATION REQUIRED | TMDB collection / similar ids exist only after enrichment opened a title (they are not kept in the catalog cache) |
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
providers; DEVICE VALIDATION REQUIRED (Later: cold restores reuse saved groups, final review TV-2). Rec index 157–165 ms (50k) / 308–327 ms (100k), one "More like this"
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
| EPG matching (case-insensitive ids, display-name/tvg-name keys, quality-stripped names), match ratio in Health | IMPLEMENTED AND VERIFIED (Node + desktop) | resolve memo per channel; manual per-channel override DEFERRED (optional) |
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
`guideMatchWarmMs`), and `health.guideStats` still resolves every live channel at once after a guide load
(Later: guide statistics run in idle slices since the final review, TV-5); DEVICE VALIDATION REQUIRED for the
slice sizes on TV CPUs.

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

**App name:** the round 10/11 working tree renamed the launcher title to "Zezo T.V" without a recorded
decision; the owner later confirmed it (see "Owner decisions" at the top). In-app strings follow in the branding PR.

New strings (en + ar): xfer.emptyParts, xfer.makeFailed, xfer.lines, xfer.linesAll, xfer.scrollHint,
xfer.editCode, xfer.discard, xfer.discardYes, xfer.keepTyping, kb.clearAgain.

## Phone companion (2026-12-16)

Owner decision: Android only (iOS not needed); option B approved and built. The phone app is the server
(it listens on the LAN only while the user has it on); the TV connects out with a WebSocket, which both TV
platforms allow. Wire contract: docs/COMPANION-PROTOCOL.md (v1). Design, limits and what each side does:
docs/COMPANION.md ("What was built", parts 1 and 2). No provider logins, sources or URLs ever cross the link
(owner action 7, built as "no").

| Capability | Status | Notes |
| --- | --- | --- |
| Protocol v1 (envelope, counters, HMAC-SHA256, pairing by 6 commit/reveal rounds over X25519, resume, close codes) | IMPLEMENTED AND VERIFIED (JVM unit tests; ES5 unit tests against the same vectors byte for byte) | `companion-android/protocol`, `js/core/companion.js` |
| ES5 crypto on the TV (SHA-256, HMAC, X25519) | IMPLEMENTED AND VERIFIED (Node: RFC / doc vectors); speed on a TV DEVICE VALIDATION REQUIRED | Node 22 here: X25519 ~2 ms per operation, two per pairing, computed in timer slices; HMAC ~0.02 ms per message |
| TV pairing and resume state machine, timers, rate limits, abuse close, lockout (5 failures, 60 s, persisted) | IMPLEMENTED AND VERIFIED (unit, desktop) | `Session`, `RateLimiter`, `Data` |
| WebSocket client: backoff 2-60 s with jitter, connect timeout, idle 90 s / heartbeat 30 s, max frame size, close on hide / off, no reconnect after fatal codes | IMPLEMENTED AND VERIFIED (unit with fake sockets; desktop Chromium against the JVM phone); TV lifecycle DEVICE VALIDATION REQUIRED (CP-7, CP-8) | `js/core/companion-link.js` |
| Settings > Phone companion (en + ar): on/off, address, status, code with countdown, pair, phones with remove, security note; PIN-guarded changes | IMPLEMENTED AND VERIFIED (desktop en + ar; Arabic screenshot `/tmp/shots/companion-code-ar.png`) | `js/ui/companion-ui.js`, `screen-settings.js` |
| Phone operations: keys, text, search, play, favorites, My List; protected screens, PIN pad, Kids and PIN-hidden titles refused; password fields only after Allow on the TV | IMPLEMENTED AND VERIFIED (unit with a fake app; desktop en + ar against the real app shell since the review fixes below: rail Settings entry and Settings keys `busy`, `app.requirePin` / `app.go` guards, `pin_required`, PIN pad, secret prompt Decline / Allow) | `Ops` in `js/core/companion.js`; `app.remoteKey`, `app.go` / `requirePin` refuse while a phone acts |
| Outbound filtering (only screen, field kind, playing title, Kids flag, search results; titles cleaned) | IMPLEMENTED AND VERIFIED (unit, desktop: no `http` in results) | |
| Pairing stored per TV (store key `companion`, defaults when missing), kept across profile switches | IMPLEMENTED AND VERIFIED (unit, desktop) | backward compatible: a new key only |
| Android app (foreground service, pairing UI, remote, search) | IMPLEMENTED — DEVICE VALIDATION REQUIRED (never compiled with the Android SDK here; CI builds it) | `companion-android/app` |
| Encryption of the LAN traffic | NOT SUPPORTED (plain `ws://`; no certificate a TV web app could check): authenticated and replay-protected, but readable on the same Wi-Fi | docs/COMPANION-PROTOCOL.md section 9 |
| Discovery (TV finds the phone) | NOT SUPPORTED (a TV web app has no mDNS / UDP): the phone shows `IP:port` and the user types it once | |

Known limits (TV side): the TV closes with 4000 where the protocol says 1009 (browsers only accept 1000 and
3000-4999 from script); a phone cannot answer any TV confirm dialog (keys answer `busy`); text into the source
form is accepted but the phone cannot submit it (Sources takes only BACK / HOME keys); on an adult profile
with no PIN set, play of a title that is hidden for that profile answers `not_found`; a secret prompt the
password question covered is reopened with its text after Allow / Decline.

Files: new `js/core/companion.js`, `js/core/companion-link.js`, `js/ui/companion-ui.js`, `test/companion.test.js`
(26 tests), `test/companion-link.test.js` (11 tests, fake WebSocket and timers), `test/e2e/companion.js`; changed `index.html` (scripts in dependency order), `js/app.js` (attach,
lifecycle suspend / resume, `remoteKey`, refusals while a phone acts), `js/ui/components.js` (`modalInfo()`,
modal kinds, `ip` keyboard, '.' typed in prompts, prompt `secret` / `space`), `js/ui/screen-settings.js`
(Phone companion section; TMDB key prompt marked secret), `js/ui/screens-browse.js` (search field for the
phone), `js/ui/i18n.js` (en + ar `set.companion`, `cp.*`), docs, `test/e2e/README.md`, `test/e2e/r5.js` (reads the
Library and About positions from one snapshot: with 11 sections the Settings section list, windowed at 10 rows,
now scrolls).

Runs on 2026-12-16 (this container, desktop Chromium, not device evidence): `npm run test:all` 38 files, 237
node:test tests, all pass; `gradle :protocol:test --rerun-tasks` 80 tests, all pass; every suite in
`test/e2e/README.md` except the perf / screenshot tools (walkthrough en/ar, playback, review-fixes, council-r1,
and council-r2, council-r3, r4, r8, r5, r9, r7, r6, r10, r11, final, branding, player-controls, companion in en
and ar): 33 runs, exit 0, no page errors (r5 failed once in en and ar on the Settings position above, passed after
the test fix).

### Phone companion review fixes (2026-12-16)

Independent review of the uncommitted companion work. Fixed:

| Finding | Fix | Evidence |
| --- | --- | --- |
| SEC-1 (high): a LAN host that never logs in floods pings and never reads; the pong write blocked under the output lock, the hello timeout then blocked in `closeWith` holding the PhoneEngine monitor, every engine call and Stop hung, the ServerSocket stayed open | `WsConnection` never writes on the caller's thread: frames go to a bounded per-connection queue drained by a writer thread; a stuck write is cut after 10 s, a queue over 4 × 16 KiB + 4 KiB cuts the peer; pongs and pings only while nothing waits; `CompanionServer.stop()` closes the listening socket first, then lets the engine say goodbye (its lock is now never held across socket I/O), then closes every socket; test harnesses (LoopbackTest, BridgeTest) now send the TV's answers from one thread, in order | `WsDeadlineTest` (ping flood + 500 × 16 KB sends return at once, close < 200 ms, peer cut off; exact SEC-1 engine scenario: `tick()` < 200 ms, a new TV then gets its hello answered; `stop()` < 200 ms with a stuck peer and the port refuses connections) |
| SEC-2 (medium): slow-drip request heads and closing peers held both slots indefinitely; doc claimed the user sees a TV name | total deadlines enforced by one watchdog: 5 s from accept for the request head and 101 reply, 2 s after a close starts (either side, or the reader ends); COMPANION-PROTOCOL.md sections 7 and 9 corrected (a host that never says hello is invisible; Stop is the remedy) | `WsDeadlineTest.slowDripRequestHeadIsCutAtTheHeadDeadline` (both slots freed, a real client then upgrades), `aClosingPeerThatKeepsSendingIsCutAtTheCloseDeadline` |
| A1 (high): a socket write failing on the `itv-io` executor crashed the app | `PhoneEngine.op`, `submitCode`, `onText` and handshake errors catch transport failures and end the connection (1011); every `Hub` background task runs through `bg {}` with a catch (shows "not sent" / "failed") | `TransportFailureTest` (5 tests: op, oversized send, submitCode, hb answer, handshake error on a throwing link) |
| A2 (medium): server and notification stayed on a stale Wi-Fi address | `CompanionService` registers a Wi-Fi/Ethernet `NetworkCallback` while listening; `Hub.networkChanged` keeps, rebinds (new address on screen and in the notification) or stops with the no-Wi-Fi status (`LanAddress.change`) | `LanAddressTest.networkChangeDecision`; the callback itself DEVICE VALIDATION REQUIRED (no Android SDK here) |
| TV closed a healthy session with 4006 while state messages kept lastTx fresh | `hb` also after 30 s without hearing from the phone, repeated every 30 s while silent | unit (300 s with the screen changing every 20 s: stays open, ~10 hb; silent phone still closed at 90 s after 2-3 hb) |
| Phone keys swallowed or turned into Backspace in TV text dialogs after a typed digit / Backspace | `UI.resetTyped()` (components.js) called by `app.remoteKey` before dispatch | e2e companion en + ar; checked failing without the call (RIGHT returned false, focus stayed) |
| Phone-side `pair_locked` left "locked for 1 s" forever | the session passes the phone's `retry` (default 60 s); the link counts it down (`info().lockIn`) and offers a code again when it ends; not persisted as the TV's own lock | unit `companion-link` (retry 45 s and missing retry) |
| T1: app.js guards and the real UI adapter untested, yet marked VERIFIED | e2e companion now drives them through the real app (see the operations row above) | e2e companion en + ar |
| T2: e2e reused a stale bridge build | Gradle `:bridge-cli:installDist` runs on every e2e run (incremental) | e2e companion |
| D1: resume vector had no TV `state` after auth | vector regenerated with `state` at TV c=2 (`res` c=3, `results` c=4); the ES5 test compares the session's output with every TV message directly | `VectorsTest` (file matches, phone engine replays it), `test/companion.test.js` |
| D2 / D3: stale protocol doc status, conflicting X25519 cost, API 37 requirement stated twice differently | doc header / sections 9-11 updated (ES5 X25519 ~1.3 ms measured); README and `app/build.gradle.kts` both say AGP 9.4+ / Gradle 9.6+ (AGP 9.4 release notes) | docs |

Runs after the review fixes (this container, desktop Chromium, not device evidence): `gradle :protocol:test
--rerun-tasks` 90 tests, `:logic:test` 19, `:bridge-cli:test` 6, all pass (protocol and bridge-cli also passed 3
more times in a row); `npm run test:all` 38 files, 238 tests, all pass; every suite in `test/e2e/README.md` except
the perf / screenshot tools, en and ar where offered: 33 runs, exit 0 (companion ar first failed on the new
typed-digit check, which pressed RIGHT at the keyboard's first key in a mirrored layout; the check now uses the
language's forward arrow, and companion en + ar were rerun and pass). The Android app module (`Hub`,
`CompanionService`) is not compiled here (no Android SDK): CI builds it.

Noticed, not changed: `js/core/transfer.js` keeps reserved ids in an object literal with a `'__proto__'` key,
which sets the prototype instead of adding a key; its check still refuses `__proto__` only because
`RESERVED['__proto__']` is then truthy. The companion uses an array for the same list.

## Everyday Arabic (2026-12-16, UX/UI council recommendation 3)

The CLDR plural engine (`I18N.plural`, already correct) now serves every counted noun instead of
collections / sources / transfer counts only: titles, channels, loaded toast, catch-up days,
episodes per season, minutes left and the resume label, refresh / still-watching hours, guide
channels, source-test entries, collection and channel-group limits, the capped-connection
message, and three Health problem lines gained `.one/.two/.few/.many` forms in English and
Arabic (928 -> 1001 keys, parity still guarded; the test that pinned the wrong Arabic
"5 عنوان" now pins "5 عناوين"). `test/arabic-daily.test.js` guards the counted-key list: each
key has all forms in both languages and no call site may use plain `t()` for one. Large counters
carry thousands separators (`I18N.formatCount`, applied inside `plural()` and at the catalog /
guide / versions / transfer-length counters; years, channel numbers and percents never pass
through it). Meta lines (Home hero, detail, episode rows, synopsis, player episodes, guide
header) are built by `D.metaLine`: the line keeps the UI's direction and reading order and each
part is an isolated run (`D.iso`), so a Latin provider genre no longer flips the whole line
against an Arabic one. Search keyboard: each layout reads in its own script's direction whatever
the UI language (Latin left to right, as the Latin code prompts and the PIN pad already were;
Arabic right to left), Left/Right move focus the way the eye sees it on that layout, and the
Arabic layout gained ؤ / ئ (seven keys a row; the old nine-key digit row overflowed the Search
panel). Search folding already treated ؤ / ئ as و / ي (`titles.searchKey`, now pinned by test);
`U.normalize` is deliberately unchanged because content ids derive from it and must never move.
IMPLEMENTED AND VERIFIED (unit, `test/arabic-daily.test.js`); reading the meta lines and the
cross-language keyboard on a real TV is DEVICE VALIDATION REQUIRED (TEST-MATRIX AR-1 to AR-3).

## Live lens bar (2026-12-16, creative council idea 3)

IMPLEMENTED AND VERIFIED (unit, `test/lens-bar.test.js`); the look, chip overflow and keys on
a real remote are DEVICE VALIDATION REQUIRED (TEST-MATRIX LENS-1 to LENS-3). Above the Movies /
Series grid sits a persistent chip bar: genre / decade / language / quality from the existing
`catalog.facets`, plus rating 7+, duration (under 1h / 1-2h / over 2h), new (added within
30 days) and unwatched (no watched mark, progress or history for the title or any of its
versions; an episode names its series). Up from the grid's first row reaches the bar, Left /
Right move between chips (mirrored in Arabic), OK cycles a lens Any -> values -> Any and the
grid and the count beside the chips update at once, lenses combine, Down returns to the grid,
Up reaches Sort & filter, and Back removes the last lens switched on before it leaves the
screen (the Sort & filter menu offers the same lenses; one filter set, two doors). Honesty
rules, same as the facets they extend: a lens needs >=4 titles and >=20% of the category
carrying its field, and a toggle (7+ / new / unwatched) is offered only when it would remove
something and leave something. Duration is the expected casualty: list payloads carry none
(a film's arrives with its detail info, a series' with its episodes), so that chip stays
hidden until enough titles actually carry one -- never estimated. With no chips the bar hides
and the grid takes its height back. Facets are cached per category / hidden set / started set
/ day (entering the screen drops the cache, so detail enrichment and watched state are picked
up on return), so cycling a lens never rescans a 50k "All" list for its chips. Chips carry
aria-label / aria-pressed / position for the spoken focus and reading bar, follow the visual
freeze (palette, 24 px floor, 4 px ring, brand active marker, themes, Large text, Reduce
motion), and the INFO panel teaches the bar (`help.lens`).

## One-decision hero (2026-12-17, creative council idea 2)

Home's featured spotlight now proposes one decision when an honest signal exists: a huge card
with the reason written under the title, a big Play/Resume (Watch channel for a programme), two
named "Or this?" alternatives and More info. Choosing an alternative makes it the card; the
previous title takes its place among the alternatives. Nothing rotates or changes while the hero
has the focus (a rebuild keeps the shown title; past the last button the card stays put), a fresh
visit to Home proposes the decision itself, and with no signal the plain five-title spotlight
with dots stands unchanged.

Priority is declared in `js/core/decision.js` (pure, unit-tested): reminder within the hour,
favorite-channel programme within 30 minutes, almost finished (30 minutes or less left), next
episode ready, new episode of a followed series (episode list loaded and the episode Play opens
is the one that arrived within 14 days), continue watching, followed series updated within
14 days (no new-episode claim when episodes are not loaded), favorite-channel programme
31-60 minutes away, then spotlight picks as alternative filler only. Candidates whose facts do
not support the claim are dropped (programme too far away, stale or future-dated episode, title
never started, unavailable, hidden/adult/Kids-blocked via the same `recOk` gate as the
spotlight). One entry per title/series/version group. The favorite-channel guide scan is capped
at 80 live favorites; the reason's minutes are computed at build time and do not tick while the
card is focused. No deferred council item rides along: no live preview, sharper backdrop, Ken
Burns, glass, UHD canvas, WebGL, background video or wide blur. IMPLEMENTED AND VERIFIED (unit,
`test/decision.test.js`); DEVICE VALIDATION REQUIRED (TEST-MATRIX DH-1).

## Movie Night (2026-12-17, lane E3)

An optional flow that proposes one unwatched or resumable film from real metadata, a chosen time and
a chosen mood or genre, with the real reason and the real remaining length. Door: Movies > Sort &
filter > Movie Night (the last row; no existing row, chip or key moves). Four plain menus: time (30 / 60 /
90 / 120 / 180 minutes or any), mood (six moods, each with the count of unwatched films that carry a
matching tag, or any mood, or a real genre from the library), the answer, and an honest empty state.
The answer is a card (title; year, genre, rating; "you left off here, N min left" or "not watched yet";
the matching genre tag; length and the clock it ends at if started now; whether it fits the chosen
time) with two "Or this?" alternatives, Open details, Change time or mood and Not tonight.

Extends, does not duplicate: the eligibility gate is `app.recOk()` (hidden, Kids, unavailable, hidden
series) plus the Top 10's adult rule; one entry per version group (the version with progress, else the
chosen one, else the first); a title watched on any version is done; finish clock from
`ticket.finishAt`; meta line from `featured.metaParts`; wording and alternatives behaviour from the
one-decision hero. Pure logic in `js/core/movienight.js` (no DOM, network, storage, clock or randomness).

Honesty rules: a mood maps to real genre tags only (whole-word match on the provider's tags and TMDB's
Arabic genre, EN + AR spellings folded like search); no tag, no mood. A length that is missing or
outside 60 s to 12 h is UNKNOWN: shown as unknown, never estimated, never claimed to fit, ranked last;
the played length wins over the provider's; a saved position at or past the end is not a resume.
Remaining minutes round up (the ticket's rule). Order is declared (resumable with known time left,
not started with known length, resumable unknown, not started unknown; then recency, matching tags,
rating, year, arrival, slack in the window, normalized title, id, catalog position) and independent of
input order. A bounded top-8 insertion means a 50,000-film catalog is never fully sorted.

Behaviour: nothing opens by itself, no autoplay (Open details only; an exact version for a started
title), no toast, no stored choice, Back steps answer -> mood -> time -> out, nothing rotates, private
session reads the library and writes and fetches nothing. EN + AR strings (`mn.*`, parity pinned);
counted nouns use the plural engine.

IMPLEMENTED (narrow), unit-verified (`test/movienight.test.js`: missing metadata, overlapping versions,
duplicates, short and long windows, empty catalog, mixed language, stale enrichment, Kids and adult
gates, private session, deterministic order, unknown length, real-tag moods, the remote flow against
stubbed dialogs). DEVICE VALIDATION REQUIRED (TEST-MATRIX MN-1). Not done: series, a Home entry,
remembered choices, a TMDB request from this flow, a user-visible genre-word list in other languages.
Known limit: provider list payloads carry no film length, so on a fresh library most unstarted films
read "length unknown" until their details are opened or they are played; the time chooser is most
useful on started films until then (see docs/EVOLUTION.md, Movie Night).

## Playback seek and recovery (2026-12-17, lane H2)

Scope: polish the existing skip / seek / Go to time, and make resume and error handling honest. No new player API is
assumed: everything below uses the engine events and adapter interface that already existed (HTML5 `video`, Samsung
AVPlay). Nothing here can prove native behaviour; the device gates are in TEST-MATRIX PB-1.

Already existed and kept (pinned by the new tests, not rebuilt): the FF / RW ramp (10 s, 30 s, 1 min, 5 min paced by time,
not by key repeats); Left / Right seek; Go to time (digits, range check, closes when another item starts, an episode ends or
playback fails, and refuses to seek another item); the pause badge; no bar, no seek, no saved progress for an unknown length
(`seekable()` needs a known length); stale callbacks dropped by session number; the offline wait (no attempt spent, one
restart on the network, polled when the `online` event is missed, capped at two minutes); suspend / restore (one stream, a
second restore does nothing, a stopped or failed play is not brought back); bounded retries (5 attempts per live source, 3 per film or
episode source, 10 per play across every source, backoff 2 / 4 / 8 / 16 s; Try Again and a hand-picked source start a fresh budget; one adapter load at
a time because `adapter.load` closes the previous source); manual track choices surviving a reload.

Defects demonstrated by a failing test on the old code, and the smallest fix for each:

1. Held skip key: the ramp returns 0 for a repeat closer than 200 ms and `skipKey` wrote "+0 s" and re-armed the timer.
   Now an ignored repeat leaves the indicator and the pending target alone and only keeps the controls up.
2. `SkipRamp.press` with a clock that went backwards returned 0 until the clock caught up; it now starts a new run.
3. A skip clamped to `duration - 3` also moved backwards when the position was already inside those 3 seconds (or the clip
   is shorter): `PC.seekTarget(base, dir, step, dur)` never moves against its direction, and an unknown length never moves
   forward. Used by the FF / RW keys and by Left / Right.
4. `Engine.seekTo` / `seekBy`: a non-finite target is refused (it became `lastPos` and then a saved NaN position), the target
   is clamped inside the video (the same 2 s margin `seekBy` already had), and a seek is only sent while the stream is
   playing, paused or buffering.
5. The screen drops a pending skip on any engine `load` (source or quality switch, retry), on an error and on the end
   (`cancelSeek`). The newest request wins; the old target belonged to a stream that is gone.
6. Switching episode saved the pending skip target as progress; it saves where the video really is, like leaving does.
7. Progress with an unknown length: adapters report no duration once stopped (waiting for the network, retrying, after a
   failure), so `stop()` and `suspend()` reported `(pos, 0)` and the library refused it. The engine now keeps the last length it
   was told (`lastDur`, cleared on a new play) and a failure reports the position reached.
8. `app.lib.flush(); app.engine.stop()` in the exit confirmation, the profile switch and the sleep-timer end: `stop()` reports
   the last progress after the flush, and the page then goes away. Order swapped (leaving the player and suspend already
   had the right order).
9. `Library.saveProgress` stored a NaN position and `Infinity` marked the title watched; non-finite positions are ignored.
10. Errors: see below.

Error classification (`js/core/playerr.js`, pure, ES5, no clock, no storage, no network, no randomness):

| Evidence the code already had | Category | Message | Next actions offered |
|---|---|---|---|
| provider's last account report: status expired, or an end date in the past on a trusted clock, report not older than 7 days (Subscription Center data, no request) and the failure is one an account could cause (not a decode error, not `init`, not offline) | expired | `err.expired` (new; hedged: a report, "may be why") | Try Again, Back |
| the engine stopped on the 10-attempt budget (`diag.capped`) | budget | `err.attempts` (plural, existing) | Try Again, Switch source (if other sources), Back |
| platform offline or class `offline` | offline | `err.offline` | Try Again, Back |
| class `unsupported` with decode evidence (HTML5 MediaError 3, or 4 after metadata; AVPlay NOT_SUPPORTED) | format | `err.unsupportedFmt` with the container guessed from the path, else `err.unsupported`; Xtream live also suggests the other live format | Try Again, Switch source, Back |
| class `unsupported` without that evidence (HTML5 4 before any data: a dead or expired link looks the same) | unsure | `err.unsupported` (says both possibilities) | same |
| `unavailable`, `timeout`, `network`, `init` | own category | existing `err.*` | Try Again (+ Switch source when there are other sources, not for `init` or offline), Back |
| any other class | generic | `err.generic` (new: cause not known) | Try Again, Switch source if any, Back |

Not distinguished because no adapter reports it, and not invented: the HTTP status (401 / 403 / 404 / 410 cannot be told from
a refused connection), the provider's own words, a missing audio or subtitle track (the track menus already say "not
available for this stream" and the H1 preferences fall back to the profile defaults). Switch source is the viewer's own pick
(one connection at a time, a fresh budget, exactly as the existing control); nothing probes, nothing retries by itself
beyond the existing budget. No address, login or raw platform text reaches a message (the classifier output is a key and a
format name).

Resume. Suspend releases the decoder and connection and reports progress; restore opens one stream at the saved position;
repeated resume or online events open no second one; suspend while offline restores into the wait. Limits recorded, not
changed: a film that was paused resumes playing (there is no paused load), the budget and the offline wait start fresh on
a restore (the viewer's own action), `beforeunload` while playing relies on the earlier hide event for the last report.

Not done, by decision: carrying a pending skip across a source switch (dropped instead: the newest request wins); intro /
recap / credits skip (NOT SUPPORTED / DEFERRED: no source supplies markers, no guessed offsets, no fingerprinting);
timeshift / archive boundary changes (the end handling of a catch-up item still returns to live).

Tests: `test/playback-h2.test.js` (31: pure skip rules, engine and screen state machines on a fake clock with no wall-clock
dependence, passes with the system clock shifted by plus or minus 400 days), `test/playerr.test.js` (7). DEVICE VALIDATION
REQUIRED: TEST-MATRIX PB-1 (key-repeat rate, AVPlay seek-in-flight, HTML5 buffering after a seek, error codes per platform,
paused-resume behaviour, one connection after a reconnect).

## My Entertainment Insights (2026-12-17, lane E2)

An optional, private, per-profile view of observed viewing. Opt-in (off until the viewer turns it on), no telemetry, no
network, no new permission, nothing shared. Settings > Personal > My Entertainment Insights is the last row of that section
and is shown even while the feature is off (it reads Off), because that is where it is turned on.

### Audit: what was already recorded per profile, and what is observed versus inferred

| Record | What it holds | Observed or inferred |
|---|---|---|
| `progress` (200 newest unfinished) | resume position, length, time of last save, title, series | inferred: a position says where the viewer stopped, not how long they watched; it is overwritten on every save and deleted when the title is finished |
| `watched` | one timestamp per id (when it was marked: by the player at the end, by hand, or merged in from a transfer code) | observed completion, but no kind, no length, no series; a movie is told apart through the catalog, an episode only through the G1 `ident` sidecar when it has one |
| `history` (300 newest) | one entry per title opened (id, kind, time, group, series); a title watched twice appears once | observed opens, never durations |
| `chstats` | live minutes per channel in four time-of-day buckets, decayed with a 30-day mean life, 100 channels | observed, but decayed (a stored 5.0 is not 5 minutes watched) and live only: it cannot be summed into true totals or split by day |
| `recentLive`, favorites, My List, `chnum` | ids only | no time at all |

Nothing recorded minutes for films or episodes, true totals, a day, a week or a genre watched (genre exists only on the
catalog items). So the feature needed the smallest new local aggregate; it does not back-fill from any of the above.

### What was added

- `js/core/insights.js` (pure, ES5, injected clock). Library key `insights` per profile (in `PROFILE_KEYS`, so a removed profile
  takes it along): `{v, on, since, off, gaps, d: {YYYYMMDD: {l, m, e (seconds), g (genre text), c (channel hash), t (title hash), a}}}`.
  Day keys come from the local calendar y/m/d, never from dividing milliseconds by a day (a 23 or 25 hour day is one day, tested
  in a DST zone); day arithmetic uses UTC midnights of those y/m/d. Channels and titles are 64-bit hashes of the id (two
  differently seeded FNV-1a): hashed ids only, never names or addresses. A hash is obfuscation, not anonymity: anyone holding the same
  catalog can recompute it, so the sidecar is as private as the TV itself and no more. Genres are the provider's own tag text, sanitized (no address or markup
  characters, no reserved names). Bounds: 60 days kept, at most 70 day entries whatever the clock does, 12 channel and 12 title
  counters and 10 genre counters per day (a full list keeps its real entries; a counter under a minute, i.e. zapping, is replaced;
  the day's kind totals always count), one kind cannot exceed 24 h in a day, a chunk is 1 to 3600 whole seconds. A saved object is
  rebuilt entry by entry on load (wrong types, bad dates, `__proto__` / `constructor` keys, huge numbers all dropped). A write the
  store refuses (quota) stays dirty and is retried at the next flush (the Library's existing rule). A TV clock before 2020 is "not
  set": nothing is counted and the switch will not turn on.
- Collection (`Collector`, `Watcher`, wired in `js/app.js` next to the progress hook): fed only by the engine's own `time` ticks.
  The elapsed time between two consecutive ticks of the same item counts when it is 1 ms to 5 s and, for a film or episode, the
  position also advanced at about real speed (so a seek, a frozen picture, a long gap, a clock that went backwards count
  nothing for that tick). Every other state (paused, buffering, loading, error, suspended, idle, a Live TV preview, the Home
  live background, any screen but the player and the guide corner, private session, feature off) flushes what was seen and
  forgets the anchor, so a pause or a stall is never counted when playing resumes. Whole seconds are handed over about every
  10 s and when the play stops, pauses, stalls or the app suspends; the exit confirmation, the profile switch and the sleep end
  still call `engine.stop()` before `lib.flush()` (H2), so the engine's idle state hands the last seconds over before the
  write. Hidden / blocked (the app's own gate), adult-flagged or adult-named content (even with Hide adult off), a past
  programme and anything that is not a live channel, film or episode is not counted; a gate that throws means "do not count".
- Coverage honesty: `since` (the day counting began), `off` (counting is off since), `gaps` (days it was off). The screen opens
  with "Counted since <date>. Earlier viewing is not included.", marks a day it did not count as "not counted" (never 0),
  and the up / down / same verdict compares the 7 COMPLETE days ending yesterday with the 7 complete days before them, only when both
  were fully counted (otherwise "No comparison"); the headline "last 7 days (today so far included)" total is shown but never
  compared, because today is not over. A day that reads "not counted" never carries minutes: totals, lists and the per-day rows
  take only days when counting was on. When the list of off-periods (8) overflows, `since` moves past the dropped one (and its older
  data goes), so those days stay "not counted" instead of turning into "0 minutes". Turning counting off while the TV clock is not
  set is remembered (`offUnknown`): the next turn-on starts a fresh `since` and earlier days are not counted. A saved object with
  counting on but no start date is repaired on load (start = earliest day with data, or counting is switched off). No number
  is derived from old resume positions.
- Finished titles are labelled differently on purpose: they come from the `watched` timestamps inside the same 30 days, not
  from observed time, and include titles marked by hand. Only stamps on days when counting was on are taken (never before `since`,
  in an off-period or after it was turned off; the day is the local calendar day of the stamp, so the day counting began can include
  a title marked earlier that same day); the block reads "Finished, last 30 days" only when all 30 were counted, otherwise
  "Finished, counted days since <date>", and says so when no day of the window was counted. Nothing is back-filled. They are split into films,
  episodes and other (episodes are recognised only through the identity sidecar). A finished SERIES is not claimed (episode
  lists are not always known), only the episodes.
- Screen (`js/ui/screen-insights.js`, lazy-loaded, EN + AR, INFO panel entry): the controls first (Count my viewing On / Off;
  Delete this profile's insights, which asks with Cancel focused), then the coverage and scope notes, the last 7 days (kinds), the 7 days
  before with the comparison, one row per day, favorite genres, most watched channels and titles (30 days), one line for time on
  titles or channels that are gone or hidden now, finished films / episodes, and the retention note. It shows only the active
  profile's data. Names come from the current catalog through the app's own gate for this profile (`recOk` + the adult rule);
  a hash that no catalog item resolves to, or two items share, is never named. Disabling keeps the numbers until the viewer deletes them
  (it says so); Settings > Clear history also deletes them; Reset everything and removing a profile remove them.
- Privacy walls (tests): no preference key exists for it (the switch is in the sidecar), so no settings code, backup text or
  `importPrefs` can carry or set it; `transfer.js` and `screen-transfer.js` never mention it and a transfer payload built with
  every part ticked holds none of it; a hand-made code that tries to set it changes nothing; the phone companion reads none of it
  and the `insights` screen is on the companion's protected-screen list (a phone cannot open it); only `app.js`, `library.js`,
  `insights.js`, `keyhelp.js`, the Settings row, the screen, i18n and the companion's protected list name it (Home, the recommender,
  Health, the player and every other screen do not); no network, storage or telemetry call in either module.

### Incremental value over what already exists

- Continue Watching: forward-looking and positional (what to resume); it says where you stopped, forgets a title once it is finished
  and cannot say how much you watched. Insights is a look back at time.
- Home recommendations and Movie Night (`recommend.js`, `featured.js`, `movienight.js`): suggest what to watch next from categories
  and history; they do not measure, total or compare anything. Insights suggests nothing and feeds nothing (no other module reads it).
- `chanstats` (Your channels now / Most watched): decayed live minutes per time of day, built to order a row. It cannot be turned into
  true totals, a day or a week, and it has no films or episodes. Insights adds true undecayed per-day totals for live, films and
  episodes, a rolling week against the week before with its coverage, genres and titles by time rather than by opens, and counts
  finished. It also puts the viewer in control of their own record (opt-in, off switch, delete, retention, coverage label), which
  no existing screen does for history.

### Decisions taken where the brief was open

- The on / off flag lives in the sidecar, not in the preferences: preferences travel through transfer codes and settings backups.
- The headline "week" is the last 7 days including today so far (no locale-dependent week start); the comparison uses the 7 complete days
  to yesterday against the 7 complete days before them, so a part-day is never set against a full one.
- 60 days of retention (the brief allowed up to 90): twice the longest window shown, so a window is never cut short.
- Clear history also deletes the insights (they are viewing history); counting stays as it was.
- Genres are counted as labels: a title with several genres counts for each, a title with no genre tag is not listed, and the
  provider's spelling is used (a title with both a provider genre and TMDB's Arabic genre counts the provider's), so an English and an
  Arabic spelling of one genre can appear as two entries.
- A Kids profile is shown the lists of a day only if that day was recorded in a Kids profile (`a` flag), so switching a profile to Kids
  never exposes what an earlier grown-up profile recorded; its minutes stay in the totals.
- Adult-flagged and adult-named content is never recorded, whatever Hide adult says (the Top 10 and Movie Night rule).
- A past programme (catch-up) is not counted; a paused-live (time-shift) stream counts for its channel, like the channel minutes.

### Limits (not hidden)

- Counting depends on the player firing time events (HTML5 `timeupdate`, AVPlay `oncurrentplaytime`); the code and tests assume
  roughly 1 to 4 per second. A platform that fires none for a live stream would count none: INS-1 says to check. A platform that
  fires them less often than every 5 s would undercount.
- Up to about 10 s of the last play can be lost when the app is killed without a stop or suspend event.
- Rewinding live (time-shift) counts as live time: the position moves at real speed, so a viewer watching a few minutes behind live
  is counted as watching the channel (it is not told apart from watching live).
- Genre minutes cannot be re-gated at display time: only per-day genre totals are kept, so when a title is hidden afterwards its
  minutes stay in the genre totals (a genre label is not a title; the title itself is no longer named).
- Ids are stored as hashes: obfuscation, not anonymity (see above); "hashed ids only" is the claim, not "no ids".
- A TV clock that jumps forward prunes history: retention is applied against the clock, so a jump of up to 60 days (or more) deletes
  that much of the kept history at the next prune; nothing is reconstructed if the clock then returns.
- Turning counting off with an unset clock cannot say when; the next turn-on starts a fresh `since` and drops the older days from the report
  (they are removed, not hidden).
- Time on something hidden after it was watched stays in the totals (it cannot be subtracted: no per-title seconds are kept beyond the
  day's bounded counters); its title is no longer named, and a genre label is a label, not a title, so it stays in the genre totals.
- Top lists are bounded per day (12 and 10 counters): a title or channel that never made a day's list is undercounted there,
  while the kind totals are exact.
- The finished counts include titles marked by hand or merged from a transfer code, and cannot be older than the watched list.
- Name lookup scans the current catalog once when the screen opens (about 50 ms for 100 000 hashed ids on a desktop; not measured on a TV).
- Nothing was observed on a television: DEVICE VALIDATION REQUIRED, TEST-MATRIX INS-1.

Tests: `test/insights.test.js` (41: DST day keys in a DST zone (pure UTC day arithmetic is always asserted, never skipped), off by default, bounds, retention, coverage and comparison rules,
catalog lookup with removed / hidden / duplicate ids, missing metadata, empty catalog, mixed language, stale data, Kids and blocked
exclusion, hostile saved data, complete-day comparison, finished-titles coverage, gap overflow, unset-clock off, repair of a start date, the collector's state machine, the Watcher with fake engine and its gate-change refresh and screens, private session, Library
persistence / reset / quota / profile removal, privacy walls, wiring and docs) and `test/insights-screen.test.js` (13: the real screen
on a fake DOM with the real `VList` and dialogs: states, switch, delete confirmation, Kids and blocked naming, remote navigation without a
trap, Arabic plurals, strings). Both use only injected clocks and pass with the system clock shifted by plus or minus 400 days.

## My teams & programmes (2026-12-17, lane I1)

An optional, per-profile personal daily guide for the teams, leagues and programmes the viewer follows. It extends the
existing guide, Sports Center, reminders and Live TV; it adds no data source, no schedule, no network call and no new
permission. Entry: the last chip row of the Sports screen (after the Sports Center rows, before the provider's categories)
and Settings > Personal (after My Entertainment Insights). Nothing opens by itself and nothing appears on Home.

### Audit: what already existed (read from the code, not assumed)

| Area | What it already did | Verdict |
|---|---|---|
| Sports Center (`js/core/sports.js`, `sportsRows` in `screens-browse.js`) | Guide-only classification of programmes into sports (category and title words, EN and AR, ambiguous words such as "rally" weak); chips only for sports present; Live now, Today, Tomorrow, Later; a sliced collector; 60 s cache; a favorites row | kept, reused (`sports.classify`) |
| Day grouping (`sports.byDay`) | Local day start plus `floor(diff / 86400000)` | **defect**: on a day with 23 or 25 hours a programme just after local midnight landed in the wrong day (spring forward 2026-03-08: a 00:10 programme the next day was listed under Today). Fixed with local calendar day starts; pinned in America/New_York |
| Reminders (`Library.toggleReminder`) | One reminder per channel id and start; 100 kept, the furthest dropped to make room; a prompt when the programme starts | kept. The same programme on two duplicate channels is two reminders; the new screen therefore reads reminders by start and title across the row's channels, sets one and cancels all, and refuses at the limit instead of dropping another reminder |
| Programme card, `app.play`, Live preview | One stream at a time; the preview is the Live TV screen's own | reused: Watch now calls `app.play`; this screen starts no preview and calls no engine function (tested) |
| Favorites, own channel groups, own channel numbers, version / source merging | Groups kept by id; numbers kept by id in `chnum` and re-applied after every catalog build; `collapse` makes one row per station and lets a favorite or numbered copy stand for it | audited with a refresh scenario in `test/sports-guide.test.js`: **no defect**. One design limit, recorded and not changed: a number equal to the provider's own number is not stored (`pruneNumbers`), so that channel follows a later provider renumbering (for example favorites numbered 1, 2, 3 where one already had its number) |
| C3 guide mapping (`epgmap`) | The viewer's own channel to guide-channel matches; resolved by `Guide.resolve` | reused unchanged: the new code asks `guide.resolve` for each channel's feed, so a manual match applies |

### What was added

- `js/core/sportsguide.js` (pure, ES5, injected clock). Library key `sgteams` per profile (in `PROFILE_KEYS`):
  `{v: 1, e: [{n: name}], x: [hash], c: [hash]}`. Names are what the viewer typed (display text, cleaned, at most 40
  characters, at most 20 names, de-duplicated after folding); `x` (hidden) and `c` (confirmed) are 8-hex hashes of
  (folded name, folded programme title), at most 60 and 40, newest kept. Everything else is derived on load. A saved object is rebuilt entry by entry
  (wrong types, `__proto__`, NaN, control and bidi characters, huge lists all dropped). A refused write (quota) stays dirty and is
  retried at the next flush. Edits are written at once and are refused in a private session (a message says so; nothing is stored).
  Not in transfer codes, settings backups or the phone companion; not removed by Clear history (it is a setting, not viewing history).
- Matching, only against programmes in the loaded guide, only on channels the caller can play now:
  text is folded by `U.normalize` (case, Latin accents, Arabic diacritics and letter variants) and, in Arabic, the leading article
  "al-" and "wal-" is dropped from each word; a name matches only as whole words in order. Labels: **exact** (the viewer's own text,
  whole words, in the title), **alias** (another spelling of a name in a bounded curated table of about 30 unambiguous clubs and
  competitions, EN and AR, not a data feed), **unknown**. Always unknown: a typed name of 3 characters or fewer that is not in the table
  ("Man", "Ali") or digits only; only general words ("news", "league", "أخبار"); a bare name that several clubs share (Al Ahly / Al Ahli,
  Al Hilal, Al Nassr, United, City, Real, Inter, Milan ...); a match found only in the description; a curated club whose programme is
  not classified as that club's sport by `sports.classify` ("Real Madrid" basketball, a "Barcelona" city documentary, and, since the
  review of this lane, an unnamed sport on a sports channel: "Chelsea Flower Show" on a sports channel is unknown, "Barcelona v Sevilla"
  with no category and no football word is unknown; a competition name such as "Formula 1" or "NBA" keeps the looser rule because its own
  words name the sport); a curated ONE-WORD club name next to a word that names another club of that name ("Barcelona SC", "Barcelona
  Ecuador", "Arsenal Tula", "Barcelona v Sporting", and the Arabic bare "ميلان" with "انتر" / "إنتر" in the title, so "Inter Milan" is not AC
  Milan; a group's own words never count against it, and a viewer who types the qualified name gets it); a competition name whose title
  carries another country or confederation (Russian Premier League, Brazilian Serie A, Austrian Bundesliga, CAF Champions League). The channel's own
  language or country is deliberately not used, because Arabic channels carry foreign leagues. A qualified name ("الأهلي المصري",
  "Al Ahly Egypt") matches only titles that carry the qualification: an unqualified title is not guessed to be the qualified club.
- One day at a time (today or tomorrow) by local calendar day computed from y / m / d (a day is 23 or 25 hours where the clock changes,
  24.5 on Lord Howe; tested in four zones): a programme belongs to the day it STARTS in; today also lists what is on now and what
  runs across midnight; tomorrow never says now or next. Rows: on now, up next (the first to come), later today (or tomorrow). One
  row per programme start and title however many channels, feeds or sources carry it, with the channels listed in a fixed
  order (the channel playing, then the source in use or last watched, then a favorite, then a numbered one by number, then id);
  at most four are named and the rest counted. No empty rows: finished, zero-length, reversed and malformed programmes are skipped.
  A TV clock before 2020 says so instead of guessing a day.
- Bounded work (added after the independent review: a 3000-channel x 48-programme guide with 20 generic names made 1.44 M hits, about
  490 MB and one `step(40)` of 274 ms against an 8 ms slice): a (name, programme) pair is judged once; a programme row (start plus folded
  title) is one record however many names, channels or feeds hit it (best level kept, name keys merged, every channel counted); a name
  keeps at most `NAME_ROWS` (400) rows and is then closed; at most `HITS_MAX` (2000: 1500 sure + 500 unsure, the earliest by start) rows
  survive and the working set never passes `HITS_PEAK` (4000); the result says `capped` when anything was dropped. The folded text is
  computed while a programme is matched and kept nowhere (no `_sg` on the guide's programmes), the description is folded only when a
  name was not in the title, a long feed is read over several slices (about `WORK_UNIT` = 48 programmes per channel of the slice), and a
  build with no names, an unset clock or no guide reads no feed at all. Tested by counts (programmes and feeds read per step, rows
  kept, pairs judged), not by wall-clock thresholds; the 8 ms slice on a real TV is still SP-2.
- The guide end ("Guide data ends HH:MM", stale, partial) is the latest programme end over the feeds of the channels playable now (not
  the whole guide's `endsAt`, which a hidden or revoked channel could extend). "Hidden" counts programme rows (one per start and
  title), not name or feed hits, and not a row another name still lists.
- Truthful states: no names (how to start), no guide loaded, guide ended before the day (the end time is shown), guide ending partway
  (the end time is shown and the rows that exist are kept), nothing found, no channel playable, clock not set. No future availability is
  promised and no fixture or score is made up.
- Playable means: in `visibleLive` (so not hidden, not adult-gated, not Kids-blocked), with an address, not marked unavailable, from a
  source that is still in the list, and not an Xtream account whose last report says it ended, is banned or is disabled (read from the
  Subscription Center's stored answer, nothing is requested; any doubt or error counts as playable). Adult-named programmes are skipped while adult is hidden or in a Kids profile.
- Reminders: one per programme whichever duplicate carries it (read by start and title across the row's channels), cancelled for every
  duplicate, never for an unsure match or a programme that has started, refused (with a message) at the library's 100 reminders rather
  than dropping another. The existing "programme starts" prompt is unchanged.
- Corrections: "Not what I follow" hides that name and programme title; "Yes, this is it" confirms an unsure match so it joins the list
  (labelled "Confirmed by you") and can be reminded or played; the latest correction wins; "Forget my corrections" and "Delete all names
  and corrections" (confirmed, safe answer first) undo them.
- The screen builds in 8 ms slices for a big guide (a "looking" row shows at once, a newer build is never overwritten, leaving cancels).
  Focus, the day and the scroll window are kept when the viewer returns from the player or a programme dialog (by row id, else by
  place); a fresh visit starts on Today at the top. Back is never trapped. Text from the guide, channels or the viewer is set as text only.

### Incremental value over the existing Sports Center

- The Sports Center answers "what sport is on". This answers "when are MY teams, leagues and programmes on, on a channel I can play
  right now", for any programme (not only sport), with the viewer's own spelling in English or Arabic.
- It is conservative and says why: unsure matches are kept apart and explained instead of listed as facts or silently dropped.
- It shows one row per programme however many sources carry it, names the playable channel to open (the one in use first), and
  sets one reminder instead of one per duplicate channel.
- It fixed the Sports Center's day grouping on DST days and records the reminder, group, favorite and numbering audit.

### What is NOT supported (by design)

- No scores, no fixtures, no standings, no team or player data, no logos, no enrichment of any kind: nothing exists in the app to
  source them from and the lane forbids an external sports backend. A team that is not named in the guide's titles or descriptions
  is never found.
- No network call, no refresh, no extra stream, no preview. The guide is the one the app already loaded.
- No automatic reminders, no background notification, no series or season tracking, no Home row, no transfer or companion entry.
- No guessing: an unqualified title is not matched to a qualified club, a description-only mention is never a sure match, the channel's
  language or country is not evidence.
- If the guide carries no useful names, the viewer still has the Sports Center's category chips and manual favorites; nothing is faked.

### Decisions taken where the brief was open

- Unsure matches are shown (apart, explained, correctable) rather than hidden: the viewer can see what the app declined to claim.
- A bare ambiguous name is accepted (with a note) but only ever produces unsure matches; a name of 3 characters or fewer is accepted the same way.
- Today and tomorrow only: the guide rarely holds more and "later" is the Sports Center's job.
- Names live in the profile (a setting), not in the insights-style hashed sidecar: a team name the viewer typed is shown back to them,
  and the corrections are hashes only. The names are on the TV in clear text, like favorite groups' names.
- Private session: edits are refused rather than kept in memory, so nothing about interests can reach storage later.
- Reminders in a private session are the existing app's (unchanged): they were never private-aware.

### Limits (not hidden)

- The curated alias table is small and hand-made (about 30 entries); a club or league not in it still matches by the viewer's own text
  (exact) but gets no alternative spellings and no sport / country check. Adding entries is a code change.
- Matching sees what the guide says: guides that title a match "Live Football" with the teams only in the description give unsure
  matches. Guides whose titles use a spelling the viewer does not type give none.
- A programme title that carries a qualifier word from the table (for example "English") next to a competition name is treated as
  matching only if the curated group allows that word; a competition the table does not know is judged by country words alone.
- The day, rows and reminders are computed when the screen opens or changes; the list does not tick while it is open (a "now" row may be a
  few minutes old; Watch now and Remind me check the clock again when pressed).
- Reading a very large guide in slices was verified by counting work per step and rows kept (and with a fake clock in the screen test),
  not timed on a TV (DEVICE VALIDATION REQUIRED, TEST-MATRIX SP-2). Beyond the row caps only the earliest rows are kept, so a name that
  matches hundreds of different programmes shows its earliest ones and `capped` is set; a row dropped and met again on a later feed may
  list fewer channels. Layout, focus feel and long-title clipping are device checks (SP-2 steps 5, 9 and 10).
- Unsure by design after the review: "Barcelona v Sporting" (a friendly) and club matches on programmes with only a generic "Sports"
  category and no football word in the title; the viewer can confirm them.
- Nothing was observed on a television: DEVICE VALIDATION REQUIRED, TEST-MATRIX SP-2.

Tests: `test/sports-guide.test.js` (34: classification, whole-word, Arabic folding and the article, confidence, ambiguous names, same
name in two sports and two countries, description-only, corrections and bounds, names, DST and half-hour zones in child processes,
the Sports Center day fix, now / next / later, stale / partial / missing guide, duplicates and preference order, sliced builds,
reminders, hostile saved data and hostile feeds, Library persistence / private session / quota / profile removal, privacy walls,
no-network and ES5 source scan, wiring, the group / favorite / numbering audit, docs; the review fixes: bounded builds of a 3000-channel guide, per-name cap and merged rows, nothing read without names, Inter / AC Milan, sport evidence and other-club neighbours, short names, guide end over the playable feeds, hidden per row) and `test/sports-guide-screen.test.js` (17: the
real screen on a fake DOM with the real `VList` and dialogs: states, adding and removing names through the keyboard dialog, today /
tomorrow, gates for revoked, hidden, adult, Kids, unavailable, ended / banned / disabled sources and a failing subscription store, the guide end of the playable channels, Watch now with no engine call, reminders, corrections,
private session, delete, focus / day / scroll on return, sliced builds, Arabic, hostile text, wiring). Both use only injected clocks and
pass with the system clock shifted by plus or minus 400 days.

## Real-TV playback fixes (R1) (2026-12-18)

Evidence from the owner's LG TV (webOS, HTML5 video), read from the Health screen: (1) series stop often. Episodes are
progressive `.mkv` over HTTP with about 30 s of buffer and the provider's throughput dips: 16 buffering events and 8 reconnects
(each reconnect is the 25 s `stallTimeoutMs` firing); resuming after a reconnect works. (2) Live Xtream channels, which are
requested as `/live/user/pass/id.ts` (the default `liveFormat` was `ts`), fail as "unsupported". Nothing below was run on a
TV; this is what the code now does and what the unit tests pin.

### Audit (what the code did before this change)

- **Platform detection** (`js/platform.js`): `isTizen` = `window.tizen.tvinputdevice` or a Tizen user agent; `isWebos` = not
  Tizen and (`PalmSystem` / `webOSSystem` / `webOS` or a `Web0S` / `webOS` user agent); the name is `tizen`, `webos` or `browser`.
  `createAdapter` returns the AVPlay adapter only on Tizen with `webapis.avplay`; every other case (webOS, a browser, a Tizen
  without AVPlay) gets the HTML5 adapter.
- **What the webOS (HTML5) adapter reports** (`js/player/html5.js`): events `playing`, `waiting` (also from `stalled`), `paused`,
  `ended`, `time` (timeupdate), `ready` + `tracks` (loadedmetadata), `error` with `{mediaError, readyState, networkState}`;
  readable state: `currentTime`, `duration`, `paused`, `buffered` ranges, `readyState`. The buffered ranges were never read; the
  player showed an unnumbered "Buffering...". Error mapping: MediaError 3 is `unsupported`; MediaError 4 with `readyState` 0 is
  `network` for the first two failures of the same address in a row and `unsupported` on the third (the adapter gives a dead or
  refused connection the benefit of the doubt); 4 after metadata is `unsupported`; 2 is `network`.
- **What AVPlay reports** (`js/player/avplay.js`): `onbufferingstart` / `onbufferingcomplete` (mapped to `waiting` / `playing`),
  `oncurrentplaytime`, errors by name. The API also has `onbufferingprogress(percent)`, which was not subscribed. It is now
  (device-unverified: written from the API reference).
- **`formatOf` and "unsupported"**: `formatOf` guesses the container from the path only (`ts`, `mts`, `m2ts` = ts; `m3u8`, `m3u` = hls;
  an Xtream `/live/u/p/id` without extension = ts). Class `unsupported` is not retried except for one more live try at attempt 0;
  `playerr.classify` names the format only with decode evidence (MediaError 3, or 4 after metadata) and otherwise gives the
  ambiguous message plus the `err.tryFormat` hint (the other live format, by hand in Settings > Sources > Edit).
- **Why the live `.ts` play failed**: every saved Xtream source carried `liveFormat: 'ts'` (`sources.validate` stored `ts` unless
  `m3u8`, the edit form defaulted to `ts`), so `xtream.streamUrl` built `.../live/user/pass/id.ts` and the webOS HTML5 player
  refused it. The class the Health screen shows (`unsupported`) is what the adapter reports after its three early MediaError 4
  failures (or a MediaError 3); the raw MediaError code on the TV has not been read (TV-PB-2 asks for it). That webOS plays HLS
  but not a raw live MPEG-TS address over `<video>` is the owner's observation plus the adapter's documented comment; it is not
  proven here. Samsung AVPlay plays MPEG-TS; no evidence of the same bug on Tizen, so Tizen is unchanged.

### A) Live (the `.ts` bug)

- New pure module `js/core/livefmt.js`. Source `liveFormat` is now `''` (Auto, stored when the viewer did not choose), `'m3u8'`
  (HLS) or `'ts'` (MPEG-TS). Auto means HLS on webOS and MPEG-TS everywhere else. The Settings > Sources form cycles Auto, HLS,
  MPEG-TS; a new Xtream source starts on Auto. The catalog keeps the address `xtream.streamUrl` builds (`ts` unless `m3u8`); the
  format a play really opens is decided when the play starts (`Engine` option `urlFor`, supplied by `app.js`), so a cached
  catalog needs no rebuild, learned source statistics (keyed by the catalog address) are not reset, and nothing is probed.
  The address of a play is matched to a configured Xtream source by its own credentials prefix (host, user, password), so a
  backup channel from another source is judged by that source; an address that matches no Xtream source, films, episodes,
  catch-up (`/timeshift/`), M3U sources and any address with a query are never rewritten.
- **Decision on the default versus an explicit choice.** Saved sources made before this change all carry `'ts'` whether or not
  the viewer chose it, and nothing can tell them apart. Conservative rule: an existing `'ts'` is kept as the viewer's choice.
  On webOS only, a live play of such a source that ends in class `unsupported` falls back ONCE to the HLS address of the same
  channel (see below), says so in a short toast, and the TV remembers that this source needs HLS here, so the next plays start
  as HLS. An explicit `'m3u8'` is never changed. On Tizen and the browser nothing changes (Auto = MPEG-TS; no fallback). The cost
  for an old save on webOS is one slow first play per source (three refused MPEG-TS connections and their 2 s + 4 s waits, then
  the HLS twin). A viewer who wants MPEG-TS again edits the source and saves it: that clears the memory and the next play asks
  for MPEG-TS. The unused library preference `liveFormat` (default `ts`, no Settings control, read by nothing) is left alone.
- **Engine fallback** (`js/player/engine.js`): when a LIVE play ends in class `unsupported` and the app's `altFormat` hook names an
  HLS twin of the address just tried (webOS, Xtream `.ts` only; never the other direction), the failed connection is closed
  (as for any retry), the twin is opened as the next sequential attempt, and the engine emits `diag` action `format-fallback`
  (format `ts`, no address) and a `format` event (`fallback`, then `ok` when the picture is up). It takes the twin instead of
  the live "one more try" of the refused address. It is paid from the same per-source and 10-attempt per-play budget: with
  one attempt left the play stops capped, no extra connection opens. At most one fallback per play (`fmtDone`); if the twin fails
  too, the usual retries, backups and final error follow and the format never flips back; the viewer's own Try Again starts the
  play-level state over (a fresh budget, one fallback again). "Unsupported" here includes HTML5 MediaError 4 with `readyState`
  0 after the adapter's three early failures: that is the adapter's own conclusion and is not decode evidence, so a dead or
  expired `.ts` channel also costs one HLS attempt (in budget, once per play). When both were tried the error box says so
  (`err.triedBoth`) instead of suggesting a format that was just refused; the existing hint now names the format the failed
  address really used, not the saved setting.
- **Memory** (`LF.Device`, store key `devfmt`, owned by `app.js`): a hashed source fingerprint (`sources.fingerprint`: type + host +
  user, hashed) with a timestamp, at most 12 sources, set only when the HLS picture of a fallback came up, cleared when the
  viewer saves the source. It is a fact about this TV, so it is outside every profile, the transfer code, the settings backup and the
  phone companion (tests read those sources and outputs). A private session does not matter: nothing about viewing is stored.
- **Health**: the Health sources carry the format this TV really uses (`app.sourcesForHealth`), so the "keeps failing as ... try
  HLS" advice follows the effective format (an Auto source on webOS is HLS, so it advises nothing); a `format-fallback` counts as
  an unsupported MPEG-TS for that source (it is not a failed play); an info row says when the TV remembered HLS for a source
  and how to undo it. No address, login, password or source name reaches the report (tested).

### B) VOD stalls

- `vodStallTimeoutMs` (default 12000, limits 1..300000, runtime `setOptions` too) for films and episodes; live keeps
  `stallTimeoutMs` 25000. A caller that sets only the old `stallTimeoutMs` still sets both (legacy meaning); the new name wins.
  Buffering within 3 s of the viewer's own seek keeps the longer timeout (a progressive file has to fetch a new range).
  Trade-off, stated: three stalls in a row on one source now end the play after about 42 s (12 + 2 + 12 + 4 + 12) instead
  of about 81 s; the budget (3 attempts per film source, 10 per play) and the 30 s stable-play refill are unchanged.
- Resume: a reconnect loads at `lastPos`; the existing path was right but `lastPos` was only updated by `timeupdate` events, so the
  engine now reads the position before releasing the stream (a stop makes HTML5 report 0) and a failure reports the position
  reached. One connection at a time is pinned (the adapter's `load` closes the previous source; tests assert no overlap).
- Buffering indicator (`js/ui/screen-player.js`, `css/app.css`): "Buffering 40%" under the spinner and in the OSD status line.
  Definition: HTML5 = seconds of video buffered ahead of the position (`buffered` range holding `currentTime`) as a share of a
  10 s target, in steps of 5 %, never 100 while still buffering; AVPlay = its own `onbufferingprogress` number; nothing reported
  (or a platform without a buffer report) = "Buffering..." with no number. Redrawn at most twice a second, only while buffering,
  only when the text changed; it is not focusable, takes no key and does not change the remote contract (tested: the same keys give
  the same results buffering or not); English and Arabic (`جارٍ التحميل 40%`, centred, text direction automatic), large-text size.
  The percentage is a display aid, not a measurement of throughput or of how long the wait will be.

### C) Prefer HLS for series

Not done beyond what already existed, by decision. `xtream.ext()` already accepts a provider-supplied `container_extension`
of `m3u8` for a film or episode and builds the `.m3u8` address; nothing rewrites it and nothing is guessed. Asking a provider
for `.m3u8` where it did not say it offers one needs a probe (a second connection or a test request), which is forbidden, so no
further HLS preference is possible. Remaining mitigations for stalling series: the shorter VOD stall timeout, the reconnect
that resumes at the position, the visible percentage, and the viewer's own choices (another source, another quality). No Health
note was added for this (nothing truthful and small to say beyond the buffering count the screen already shows).

### Tests and gates

`test/tv-playback-r1.test.js` (30: address policy, `streamUrl` / `formatOf` / `validate`, webOS Auto, the fallback once, no loop
when HLS also fails, the budget, Tizen and explicit HLS unchanged, the device memory and its absence from transfer / backup /
profile code, stall timers per kind and after a seek, option validation and the legacy name, resume position, `bufferPercent`,
adapter reads, Health, texts, docs) and four more screen tests in `test/playback-h2.test.js` (indicator states through the real
player screen, redraw rate, keys unchanged, error text after both formats). Real engine and screen on a fake clock; no wall
clock, no network; pass with the system clock shifted by plus or minus 400 days (a Date shim preload kept outside the repository).
DEVICE VALIDATION REQUIRED: TEST-MATRIX TV-PB-2 (webOS: a live `.ts` channel plays as HLS and the raw MediaError is recorded;
a series stall shows the percentage and recovers within about 12 s of the stall; Tizen live unchanged).

## Cinematic detail page (lane F5) (2026-12-18)

Owner order: visual package 1 of 3, in order («نفّذ الكل بالترتيب»); packages 2 and 3 not started here.

Audit first: the detail page showed a text title, a dot-separated meta line and plain cast / director
text. `tmdb.js` already requested `credits` inside the one details answer but kept only names and
person ids; no title logo was requested, and a film's runtime in the same answer was dropped.

What was added, all inside the existing TMDB client (the viewer's own key, off by default, the same
cache, bounded queue, 4-per-second rate limit, 401 / 429 handling, and saved-answers-only in a
private session):

- The details request appends `images` beside `credits,similar`, with
  `include_image_language=ar,en,null`, so the answer does not grow with every language TMDB holds.
  No extra request is made for a logo, a photo or a character. An answer cached before this lane
  (no `logo` key) is re-asked once, as answers without credits were; a title with no usable logo
  saves `logo: ''` and is served from cache like any other.
- Logo choice (`pickLogo`): Arabic first, then English, then language-less; any other language is
  never shown. Inside one language the best-voted file wins, deterministically. SVG logos and
  files too small to read on a TV are skipped; the logo is fetched at w500 and contained in a
  fixed-height box (never cropped or stretched). It replaces the text title on the detail page and
  the Home hero (an episode borrows its series' logo). The text title stands in the box until the
  logo really loads and stays when there is no logo, no key, TMDB is off, the load fails, or High
  contrast is on (a dark logo could vanish on black; the guaranteed-readable text stays). The name
  remains available to a screen reader either way.
- Credits keep what the same answer really carries: profile picture (w185, plain TMDB paths only),
  a cast member's character, and a director's / creator's job. A film's `runtime` fills a missing
  length; a series' `episode_run_time` is never claimed as the series' length.
- Pure logic in `js/core/cinedetail.js`: one badge row (quality, rating, year, length, up to
  two genres, codec, language tags, provider category -- only facts the item really carries, in a
  fixed order so clipping loses the least useful badge) and the cast row (cast in billing order,
  then directors / creators; photo circles with name and real character / job; an initial circle
  when there is no photo). A film's row sits in the empty lower half of its page; a series' compact
  row stays in the head and the buttons / seasons / episodes columns step down once to make room.
  Cast photos are modern-tier only: the compatibility tier keeps the same row with initial circles
  and downloads nothing extra. The row is never focusable, so the buttons / seasons / episodes key
  paths and the Cast & crew menu (same names, same order, now with character / job beside each)
  are unchanged. Cinema mode dims badges and cast like the meta and credits they replace and keeps
  the logo at full strength, as it keeps the title. Nothing animates, so Reduce motion needs no
  gate. EN/AR: `people.cast`, `people.creator`.

Not done, on purpose: **Ken Burns (a slow backdrop drift) is deferred.** Gate F3 requires device
measurements from the owner's TV first (the VC-2 / VC-3 numbers; TEST-MATRIX VC-4 / F3-1), and
none have arrived. When it is ever built it will be modern-tier only, disabled by Reduce motion,
and the compatibility tier will stay untouched. Also not done: logos in languages other than
Arabic / English / none, certification badges (they would need another appended answer), cast
photos on the person page, and any device result -- DEVICE VALIDATION REQUIRED (TEST-MATRIX CIN-1).

## Expanding focus card (lane F6) (2026-12-18)

Owner order: visual package 2 of 3, in order («نفّذ الكل بالترتيب»); package 1 was the cinematic
detail page (F5), package 3 not started here.

Audit first: the focused card already grew a little (scale 1.06 in rows, 1.05 in the grid), the
poster halo glowed after a 400 ms settle, Focus Preview enriched the title the focus rests on for
the Home hero, and Movies / Series had the dimmed artwork background. The card itself never showed
the title's backdrop, rating or story.

What was added:

- Pure logic in `js/core/focuscard.js`: settle 550 ms (after the halo's 400 and Focus Preview's
  500 -- the richest layer last), growth 320 ms, content selection (backdrop, rating in (0, 10],
  plausible year, story capped for two lines; nothing real means no panel and no growth),
  neighbour glide by distance (38 / 18 px) and edge transform origins (mirrored in RTL).
- Wiring in `js/ui/components.js` beside the halo, on the same guards plus the fast belt and any
  open dialog: Rows (Home and the other row screens sharing the component) and the Movies / Series
  grid. Transform and opacity only -- the panel is absolute and pointer-transparent, neighbours
  glide by inline transform and dim; strip / grid offsets, the focus index and edge counting never
  move. Collapse is immediate on any focus move, belt, blur or leaving; opening a dialog collapses
  whatever is expanded behind it, closing re-settles the resting card; a rebuild under the same
  title transfers the expansion at once.
- Coordination decision: the halo still comes first as the soft glow, and while the card is
  expanded the expansion replaces the halo on that same card (faded out as it opens, kept off the
  expanded key), so one card never carries two decorative rasters. Focus Preview, the hero and the
  grid artwork background are unchanged; a landed enrichment redraws the open panel in place, and
  the panel's backdrop is the hero's exact w1280 URL through the image queue at the focused tier --
  no new data request, only data the item already carries.
- Gates: modern tier only; never High contrast, cinema, Reduce motion, the live Home background,
  the fast belt or under a dialog (CSS twins for each). Live logos, genre chips and the Top 10 row
  stay plain. No new text, so no new EN/AR keys; Large text sizes the panel text.

Not done, on purpose: vertical neighbour glide in the grid (horizontal only; the panel overlays the
row below), an episode borrowing its series' story / backdrop for the panel (the hero already lends
those; the card shows only what the episode itself carries), and any device result -- DEVICE
VALIDATION REQUIRED (TEST-MATRIX EXP-1).

## Loading shine + Zezo identity (lane F7) (2026-12-19)

Owner order: visual package 3 of 3, in order («نفّذ الكل بالترتيب», then «ادفع إصلاح PR 75 وكمّل»);
package 1 was the cinematic detail page (F5), package 2 the expanding focus card (F6).

Audit first: card-shaped loading outlines already existed on the rows screens while the catalog
was read, but they sat still; a poster swapped in over its initials placeholder with no fade;
the launch intro (Zezo branding round) was the logo on a plain glow stage; and Ambient (F4)
held the current title's single frame for as long as it stayed up. Favorites artwork was only
ever resolved for rows, through the viewer gate, from the local catalog.

What was added:

- Pure logic in `js/core/favart.js`: entry cleaning on top of `ambient.cleanInfo` (real art and
  title only, same artwork never twice, capped), the launch collage (up to 6 tiles, seeded by
  the day so the wall changes without stored state; fewer than 2 valid favorites is no collage),
  Ambient frames (current title first, then favorites, at most 12; one frame never rotates),
  and the two gates -- collage (modern tier, never High contrast, never while "Who's watching?"
  is about to ask, never a private session) and shine (modern tier, never Reduce motion, High
  contrast or cinema).
- Loading shine: the existing skeletons and a loading poster's placeholder pulse gently
  (opacity only), and the landed picture fades in soft and sharpens (opacity + a 14 px blur,
  450 ms) inside its fixed box -- no layout shift, no flash of initials. Modern tier only, via
  the new `visual-modern` body class (`app.applyVisualTier`, refreshed with the other prefs and
  when the tier setting changes); the compatibility tier keeps the still placeholder and pays
  nothing, Reduce motion stills it through the global rule, High contrast and cinema keep
  plain art (CSS twins of the JS gate).
- Zezo identity: when the saved catalog is in (`introReady`), up to six of this profile's
  favorite backdrops at w780 load through the one image queue at the off-screen tier and fade
  in dim behind the logo under a centre shade. It is offered once, only while the stage is
  still up, and never holds the intro's ready clock: boot timing is byte-for-byte the old
  contract, a tile that arrives late never shows, waiting tile loads are cancelled at the
  intro cap so they cannot compete with Home's first posters, and no valid favorites (or any
  gate closed) keeps the plain glow stage. Nothing is stored for this: the artwork comes from
  the local catalog the cache refresh just read, through the same viewer gate as Home
  (hidden / adult-hidden / Kids-blocked favorites never lend artwork).
- Rotating Ambient: the current title's frame first, then favorites crossfading slowly
  (1.8 s opacity) every 30 s on checkIdle's own cadence -- no extra timer. Clock, name,
  sub-line, the per-minute burn-in shift, wake-on-any-key/click (swallowed) and every F4 gate
  are unchanged; while Ambient is up nothing can open under it, so the entry gates cover the
  rotation. No valid favorite keeps the single frame exactly as before. Favorite frames carry
  no sub-line (nothing invented); the current title keeps its real one.

No new text, so no new EN/AR keys. Tests: `test/favart.test.js` (8: cleaning, collage seed and
fallback, frames and rotation wrap, both gates, source guards on the wiring and the CSS twins).

Not done, on purpose: a collage from anything but the local catalog (no stored artwork list, no
network wait at launch -- a slow cache means the plain stage, by design), rotation on the plain
screensaver or outside Ambient's screens, Ken Burns / scaling (the F3 gate stands), and any
device result -- DEVICE VALIDATION REQUIRED (TEST-MATRIX SHN-1).

## Cinematic pause screen (lane V1) (2026-12-19)

Owner order: item V1 only -- a cinematic pause screen in the player, a time bubble while
seeking / fast-forwarding / rewinding, and a buffering screen on the title's backdrop,
without ever getting in the controls' way.

Audit first: pausing showed a plain centre badge (Paused, position / length, time left;
the title stayed in the OSD), seeking and skipping showed a small target-time tip over
the bar (the skip indicator carried the step), and loading / buffering was a spinner and
the honest percentage (lane R1) on black. Everything the screen needs already existed:
the item's or its series' backdrop and plot from the provider, the title's own TMDB logo
and its text fallback (lane F5, `cinedetail.logoFor` + `dom.titleLogo`), the image queue
with its backdrop size cap, and the gates the visual lanes share (modern tier, High
contrast, cinema, the profile's blocked check).

What was added:

- Pure logic in `js/core/cinepause.js`: the gate (modern tier, film / episode only,
  never High contrast, cinema mode or a title this profile may not see -- hidden,
  adult-hidden and Kids-blocked titles lend no art, logo or story; unreadable state
  fails closed), pause visibility (only while really paused, never over the error box,
  Up next, the episodes panel or the channel list), which states get the buffering
  backdrop (first load and mid-play buffering; retrying, waiting for the network and
  failing keep the plain screen, so no honest problem state is decorated), content
  cleaning (an episode wears its series' name, backdrop, logo and story when it has
  none of its own; a film never borrows; missing facts stay missing), and the real
  remaining-time / seek-bubble math (an unknown length claims nothing; the bubble's
  centre is clamped inside the bar, the mark is not).
- One backdrop layer behind everything in the player screen, shared by the pause screen
  and buffering so the picture (w1280, through the one image queue at the backdrop cap)
  loads once per title, only when first needed; the old title's picture leaves at once,
  a late answer for a replaced title is dropped, a failed load leaves the dimmed paused
  frame or the plain spinner, and leaving the player cancels the load and keeps no
  raster. The pause panel over it: the title's own logo (text title until it loads and
  when there is none -- no key, TMDB off, a failed load), the episode line, the story,
  and position / length / real time left / the clock it ends at (one new EN/AR key,
  `player.endsAt`; a pending seek target is what the times describe, as in the OSD).
- The seek bubble: target time large, the real time left from there under it, while
  seeking with Left / Right, skipping with FF / RW and typing a Go to time. Large text
  covers it now, so the visual-freeze Large-text exception list shrank by one
  (`osd-bar-tip`, cap 29 -> 28).
- Display only, by construction: both layers take no pointer events, hold no focus and
  no key path reads them; hiding is instant (only the backdrop fades in, opacity only,
  and Reduce motion kills that fade through the global rule, so the screen simply
  appears there). Resume, seek, the controls row, Back and clicks behave exactly as
  under the plain badge, which remains the fallback on the compatibility tier (no
  download at all), in High contrast, in cinema mode (CSS twins of the JS gate too;
  Red while paused swaps panel and badge live) and for live channels. A private
  session shows only what is already playing on the screen, with its badge in the OSD
  as before; nothing is stored.

Tests: `test/cinepause.test.js` (10: gates, visibility, content, time math, source
guards, and the real player screen driven on a stub engine -- loading / buffering /
pause / resume, compat / contrast / blocked, cinema toggling, episode borrowing, error
standing every layer down, unknown length, leaving).

Not done, on purpose: a backdrop for live channels (their pause is the archive
timeshift and the channel logo already sits in the OSD) or for the retry / offline
states, cast or fact badges on the pause panel, Ken Burns / scaling (the F3 gate
stands), and any device result -- DEVICE VALIDATION REQUIRED (TEST-MATRIX PAU-1).
