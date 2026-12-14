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

## Automated evidence available today (not device evidence)

- `npm run test:all`: unit and integration tests for parsing, Xtream, guide, catalog, library,
  sources, player engine, i18n and an ES5 compatibility scan.
- Desktop Chromium run-through with WebM test media (movie resume, restart persistence, next
  episode, error state, preview reuse). Desktop Chromium does not play HLS/TS, so live formats are
  untested there.
