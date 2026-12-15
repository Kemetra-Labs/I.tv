# Real-device validation matrix

Nothing in this table has been run on a television yet. Every row is **DEVICE VALIDATION REQUIRED**
until someone runs it on the hardware and records the result, model and firmware here.

Record: TV model, OS version (webOS x / Tizen x), date, result (pass / fail + note).

| # | Area | Test | LG webOS | Samsung Tizen |
| --- | --- | --- | --- | --- |
| 1 | Install | Package installs and the app appears in the launcher with its icon | | |
| 2 | Launch | Cold start to Home with a cached catalog in under 3 s | | |
| 3 | Launch | First run: welcome screen, add M3U, add Xtream, demo | | |
| 4 | Remote | Arrows, OK, Back on every screen; no dead ends; Back from Home asks before exiting | | |
| 5 | Remote | Color keys, CH+/CH−, digits, Play/Pause/Stop/FF/RW reach the app (Tizen: registered keys) | | |
| 6 | Remote | Magic Remote pointer: click to focus, click again to open; wheel scrolls | | n/a |
| 7 | Live | HLS (.m3u8) channel plays full screen | | |
| 8 | Live | MPEG-TS (.ts) channel plays full screen | | |
| 9 | Live | Preview in Live TV, then OK: full screen without reconnecting | | |
| 10 | Live | Channel up/down zapping 10× quickly: lands on the last channel, no stuck player | | |
| 11 | Live | Number entry jumps to the channel | | |
| 12 | Live | Guide shows now/next and the grid; times correct for the TV's time zone | | |
| 13 | Live | Catch-up (Xtream, archive channel): past programme plays from its start | | |
| 14 | VOD | MP4 movie plays; seek ±10 s / accelerated; FF/RW ±60 s | | |
| 15 | VOD | MKV movie plays (container support varies by model) | | |
| 16 | VOD | Resume: stop at 10 min, reopen, Resume starts at ~10 min | | |
| 17 | VOD | Restart the TV, reopen: Continue Watching and position survive | | |
| 18 | Series | Episode ends, countdown, next episode plays; Cancel works | | |
| 19 | Tracks | Audio track menu lists and switches languages (multi-audio stream) | | |
| 20 | Tracks | Subtitle menu lists embedded subtitles; Off works | | |
| 21 | Tracks | Preferred audio/subtitle language applied automatically | | |
| 22 | Picture | Fit / Zoom / Stretch change the picture | | |
| 23 | Network | Unplug network for 20 s during live: reconnecting, then resumes (≤ 5 retries) | | |
| 24 | Network | Unreachable stream: clear error, Try Again / Next channel / Back | | |
| 25 | Lifecycle | Home button during playback, return: playback resumes (VOD at same position) | | |
| 26 | Lifecycle | Relaunch from the launcher while running (webOS) | | n/a |
| 27 | Stability | 4 hours continuous live playback: no crash, no growing lag | | |
| 28 | Memory | 4 hours of browsing a 50k-item catalog: no slowdown (Web Inspector memory) | | |
| 29 | Arabic | Switch to Arabic: layout mirrors, focus moves logically, mixed titles read correctly | | |
| 30 | Sources | Two sources, one offline: the other still loads; offline one shows the cached copy | | |

## Round 4: playback reliability checks (DEVICE VALIDATION REQUIRED)

| # | Area | Test | LG webOS | Samsung Tizen |
| --- | --- | --- | --- | --- |
| R4-1 | Offline | Pull the network cable (or turn Wi-Fi off) while a live channel plays: the player shows "Waiting for the network…", no reconnect counter runs; reconnect the network: the channel starts again within a few seconds | | |
| R4-2 | Offline | Start a channel with no network: "Waiting for the network…" at once; leave it 2 minutes: error "This TV is offline…" with Retry | | |
| R4-3 | Offline | Does the TV fire the browser `offline` / `online` events and update `navigator.onLine`? (If not, recovery falls back to the normal bounded retries.) | | |
| R4-4 | Reconnect | Settings > Playback > Reconnect attempts 3 / 5 / 8 and Wait for picture 10–45 s: a dead live URL shows "Reconnecting (n/m)" with the chosen m, then the error | | |
| R4-5 | Backup | M3U with the same channel twice (same tvg-id, name and group, different URLs): player shows "Source 1 of 2"; Switch source plays the second URL; the provider never sees two connections at once (check on a 1-connection account) | | |
| R4-6 | Stream info | Stream info on an HLS channel, a TS channel and an MP4/MKV film: resolution present (HTML5 videoWidth/Height; AVPlay getCurrentStreamInfo), codec and bitrate only on Tizen | | |
| R4-7 | Errors | Xtream live channel in a format the TV refuses: message names the format and suggests the other Live format; HTML5 error code / AVPlay error name appear in `engine.lastDiag` | | |
| R4-8 | Subtitle look | Size S/M/L, colour white/yellow, background none/shadow/box, position bottom/raised: applied to embedded subtitles (webOS ::cue, cue.line) and to AVPlay's subtitle line (Tizen) | | |
| R4-9 | Subtitle timing | webOS only: Subtitles > Subtitle timing appears for a track with loaded cues; ±0.5 s steps visibly move the text. Not offered on Tizen (by design) | | n/a |
| R4-10 | Lifecycle | Home button while "Waiting for the network…" or while reconnecting, then return: the player starts again (or waits again), no leftover spinner or timer | | |
| R4-11 | Capabilities | Settings > About > Formats this TV reports: record the list per model next to what actually plays (rows 7, 8, 14, 15) | | |

## Round 8: Health Center and performance checks (DEVICE VALIDATION REQUIRED)

| # | Area | Test | LG webOS | Samsung Tizen |
| --- | --- | --- | --- | --- |
| R8-1 | Health Center | Settings > Health Center opens; every section (Sources, TV guide, Playback, App, Report) and both buttons are reachable with the remote, in English and Arabic | | |
| R8-2 | Health Center | A source with a wrong password shows "The provider refused the login"; OK opens its edit form | | |
| R8-3 | Health Center | After a few plays: start time, failures by class and reconnects look plausible against what you saw | | |
| R8-4 | Health Center | App > startup timings: record "Start to Home" and "Start to Home with your catalog" per model (target row 2: under 3 s) | | |
| R8-5 | Health Center | App > storage: record whether the TV reports a storage estimate ("Storage used") or only the approximation | | |
| R8-6 | Compressed guide | A guide link ending in .xml.gz: on engines before Chromium 80 the guide section says this TV cannot read compressed guides; on newer engines the guide loads | | |
| R8-7 | Report | Report page scrolls with Up/Down; the text holds no server address, login or title; Include viewing counts adds only counts | | |
| R8-8 | Performance | 50k-entry playlist: Home, Movies, Live and Search stay responsive; record warm start time | | |

## Round 5: smart library checks (DEVICE VALIDATION REQUIRED)

| # | Area | Test | LG webOS | Samsung Tizen |
| --- | --- | --- | --- | --- |
| R5-1 | Search | Typing a title with one wrong letter still finds it; Arabic spellings (أ/إ/ا, ة/ه, ى/ي) find each other; with "Match Arabic and Latin spellings" on, a Latin spelling finds the Arabic title. Record typing speed on a 50k catalog | | |
| R5-2 | Versions | A provider list with "Film (2010) 4K", "AR: Film (2010) FHD": one card; detail shows "Versions (2)"; the chosen version plays from then on, and a version played from Favorites / a filtered grid becomes the card (with its Resume) | | |
| R5-3 | Collections | Create, rename, add/remove titles and delete a collection with the remote keyboard; rows on Home and My List | | |
| R5-4 | Sort & filter | Movies: sort (name, added, rating, year, quality) and filters (genre, year, language, resolution) with the remote; the red key opens the same options | | |
| R5-5 | TMDB | Settings > Library & metadata > TMDB on with the owner's key over the TV's network: posters and plots fill in; a wrong key shows in the Health Center; the key keyboard keeps the Latin order in Arabic | | |

## Round 6: visual system checks (DEVICE VALIDATION REQUIRED)

| # | Area | Test | LG webOS | Samsung Tizen |
| --- | --- | --- | --- | --- |
| R6-1 | Themes | OLED black (default), Midnight, High contrast: readable from the sofa on the real panel; the focus ring is visible on every screen; no banding or burn-in-prone static white blocks | | |
| R6-2 | Spotlight | Home spotlight: Up from the first row reaches it, actions work, it rotates only while focused and stops during dialogs and when Reduce motion is on; record whether rotation stutters | | |
| R6-3 | Cards | Quality tags (HD / FHD / 4K) and the next-episode marker read at 3 m; 24 px text floor holds with Text size Large | | |
| R6-4 | Player hints | OSD hints readable over bright and dark video in every theme | | |

## Round 7: advanced Live TV and Sports Center checks (DEVICE VALIDATION REQUIRED)

| # | Area | Test | LG webOS | Samsung Tizen |
| --- | --- | --- | --- | --- |
| R7-1 | Catch-up | M3U channel with `catchup="default"` / `append` / `shift` / `flussonic` / `xc` and the provider's real archive: Watch from start plays the right programme; record which modes the provider uses | | |
| R7-2 | Live pause | Pause and rewind on an M3U archive channel (catch-up templates): picture resumes at the paused point | | |
| R7-3 | Alternatives | Merged channels ("n sources"): Switch source lists the other copies by name and quality, never a URL, and plays them; only one provider connection at a time | | |
| R7-4 | Live options | Sort, country and quality filters, merge mode and custom channel groups with the remote, English and Arabic | | |
| R7-5 | Sports Center | Sports rail entry: chips, Live now, Today / Tomorrow / Later rows from the real guide; Remind me keeps the focus on the chosen programme when a channel has several | | |
| R7-6 | Guide matching | Health Center > TV guide: the match count for channels with a guide id looks right against the guide grid | | |

## Round 9: personalization checks (DEVICE VALIDATION REQUIRED)

| # | Area | Test | LG webOS | Samsung Tizen |
| --- | --- | --- | --- | --- |
| R9-1 | Home | Because you watched, Up next, Unfinished and genre rows appear after a few plays; record how long Home takes to update after returning from the player on a 50k catalog | | |
| R9-2 | Detail | More like this row on a movie and a series | | |
| R9-3 | Private session | Settings > Personal: private session on, play something: nothing added to history, progress or recommendations; off again works | | |
| R9-4 | Reset | Reset recommendations (only, and with history) clears the rows | | |

## Round 10: transfer code checks (DEVICE VALIDATION REQUIRED)

| # | Area | Test | LG webOS | Samsung Tizen |
| --- | --- | --- | --- | --- |
| R10-1 | Export | Settings > Personal > Create transfer code: the code shows in readable groups; record its length for a typical profile | | |
| R10-2 | Typing | Type that code on a second TV (or profile) with the remote keyboard; a mistyped character is refused with a clear message; record the time it took | | |
| R10-3 | Gzip codes | On a Chromium 80+ TV (webOS 22+, Tizen 2022+) the code is shorter (gzip); an older TV refuses a gzip code with the "made on a newer TV" message | | |
| R10-4 | Import | Preview lists what will be added; Kids profile import adds only Kids titles and asks for the PIN when set | | |

## Round 11: accessibility checks (DEVICE VALIDATION REQUIRED)

| # | Area | Test | LG webOS | Samsung Tizen |
| --- | --- | --- | --- | --- |
| R11-1 | Screen reader | webOS Audio Guidance / Tizen Voice Guide on, Settings > Display > Read focused item on: focused cards, rail entries and dialogs are read once per stop, in English and Arabic | | |
| R11-2 | Reduce motion | Settings > Display > Reduce motion: no zoom, no slide, no spotlight rotation, no crossfade; "On (TV setting)" appears when the TV reports prefers-reduced-motion (Chromium 74+ engines only) | | |
| R11-3 | Dialogs | Dialog titles and items are read when a dialog opens; Back closes it | | |
| R11-4 | Background updates | A catalog refresh or guide reload while browsing keeps the focus on the same card | | |

## Final review fixes (DEVICE VALIDATION REQUIRED)

| # | Area | Test | LG webOS | Samsung Tizen |
| --- | --- | --- | --- | --- |
| FR-1 | Start | webOS 3.x (Chromium 38) TV: the app starts at all (a duplicate string key used to stop js/ui/i18n.js from loading on ES5-strict engines) | | n/a |
| FR-2 | Offline | Turn Wi-Fi off, press Home, turn Wi-Fi on, return to the app: channels play again without restarting the app | | |
| FR-3 | Lazy modules | Settings > Health Center and Settings > Personal > transfer codes open on first use without a visible delay | | |
| FR-4 | Restore | Settings > Personal > Restore settings from code with High contrast / Reduce motion / subtitle look: applied at once, no restart | | |

## Automated evidence available today (not device evidence)

- `npm run test:all`: unit and integration tests for parsing, Xtream, guide, catalog, library,
  sources, player engine, i18n and an ES5 compatibility scan.
- Desktop Chromium run-through with WebM test media (movie resume, restart persistence, next
  episode, error state, preview reuse). Desktop Chromium does not play HLS/TS, so live formats are
  untested there.
- `test/e2e/r4.js [en|ar]` (desktop Chromium, WebM only, emulated offline): offline wait and
  recovery in the player and the Live TV preview, capped wait error, switch source, stream info
  (320×180 WebM), SRT → WebVTT and cue timing shifts, playback and subtitle settings that persist,
  error box for a file the browser refuses.
- `test/e2e/r8.js [en|ar]` (desktop Chromium): Health Center sections, remote reach of every row and
  button, Refresh guide / Refresh now / Clear diagnostics, a gzip guide decompressed with
  DecompressionStream, and a report (on screen and downloaded) that contains no fixture path,
  host:port, login, source name or title.
- `test/e2e/r5.js [en|ar]` (desktop Chromium): search typo / Arabic / transliteration, versions chooser,
  collections, sort & filter.
- `test/e2e/r6.js [en|ar]` (desktop Chromium): Home spotlight, quality tags, next-episode action, themes, focus
  ring, player hints, RTL.
- `test/e2e/r7.js [en|ar]` (desktop Chromium, WebM): Live options, custom groups, Switch source, M3U catch-up URL
  building, Sports Center.
- `test/e2e/r9.js [en|ar]` (desktop Chromium): personalization rows, private session, reset.
- `test/e2e/r10.js [en|ar]` (desktop Chromium): transfer code export, typed and pasted import, Kids rules, gzip.
- `test/e2e/r11.js [en|ar]` (desktop Chromium): live region, dialog roles, focus kept after refresh, Reduce motion.
- `test/e2e/final.js [en|ar]` (desktop Chromium): the final review fixes (played version as group card, Sports
  focus after Remind me, offline flag resync, settings restore applied at once, High contrast marker in Arabic,
  TMDB key keyboard, lazy modules).
