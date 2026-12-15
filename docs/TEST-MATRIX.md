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
