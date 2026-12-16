# Real-device validation matrix (rounds 1-11 and the final review)

One consolidated checklist. **Nothing in this table has been run on a television.** Every row is
**DEVICE VALIDATION REQUIRED** and every result cell says `pending` until someone runs the check on the hardware.
`n/a` marks a check that does not apply to that platform (for example the Magic Remote on Samsung).

Package under test: `com.kemetralabs.itv_1.0.0_all.ipk` (164,464 bytes, built 2026-12-15 from branch
`claude/project-thread-fcume5`; launcher name "Zezo T.V"). Tizen: no signed .wgt exists yet (BLOCKED on the owner's
Samsung certificate; see docs/INSTALL.md).

How to record a result: replace `pending` with `pass` or `fail`, followed by the TV model, OS version
(webOS x / Tizen x), firmware and date, plus a short note for any failure, for example
`pass, OLED55C1 webOS 6.0 03.33.85, 2026-12-20`. Record the engine-dependent rows (R8-6, R10-3, R11-2) on
both an old and a new TV where possible: see the platform matrix in docs/REPORT-R4-R11.md, section 8.

Suggested order: 1, FR-1 (does the app start at all on webOS 3), 2, 7, 8, 14, then the rest by round.

Rows: 119 (118 apply to LG webOS, 113 to Samsung Tizen; the 4 VC rows were added with the visual capability measurement PR, the 3 AR rows with the everyday Arabic PR; the 7 BR rows were added with the branding work, the 8 PC rows with the player controls PR, the 10 CP rows with the phone companion). The CP rows need the Android app from `companion-android/` on a phone on the same Wi-Fi as the TV; record the phone model and Android version too. Ids are stable: earlier notes and the ledger refer to them.

| ID | Round | Area | Test | LG webOS | Samsung Tizen |
| --- | --- | --- | --- | --- | --- |
| 1 | R1-3 | Install | Package installs and the app appears in the launcher with its icon | pending | pending |
| 2 | R1-3 | Launch | Cold start to Home with a cached catalog in under 3 s | pending | pending |
| 3 | R1-3 | Launch | First run: welcome screen, add M3U, add Xtream, demo | pending | pending |
| 4 | R1-3 | Remote | Arrows, OK, Back on every screen; no dead ends; Back from Home asks before exiting | pending | pending |
| 5 | R1-3 | Remote | Color keys, CH+/CH−, digits, Play/Pause/Stop/FF/RW reach the app (Tizen: registered keys) | pending | pending |
| 6 | R1-3 | Remote | Magic Remote pointer: click to focus, click again to open; wheel scrolls | pending | n/a |
| 7 | R1-3 | Live | HLS (.m3u8) channel plays full screen | pending | pending |
| 8 | R1-3 | Live | MPEG-TS (.ts) channel plays full screen | pending | pending |
| 9 | R1-3 | Live | Preview in Live TV, then OK: full screen without reconnecting | pending | pending |
| 10 | R1-3 | Live | Channel up/down zapping 10× quickly: lands on the last channel, no stuck player | pending | pending |
| 11 | R1-3 | Live | Number entry jumps to the channel | pending | pending |
| 12 | R1-3 | Live | Guide shows now/next and the grid; times correct for the TV's time zone | pending | pending |
| 13 | R1-3 | Live | Catch-up (Xtream, archive channel): past programme plays from its start | pending | pending |
| 14 | R1-3 | VOD | MP4 movie plays; seek ±10 s / accelerated; FF/RW step 10 s → 30 s → 1 min → 5 min (player controls PR; was ±60 s, see PC-4 / PC-5) | pending | pending |
| 15 | R1-3 | VOD | MKV movie plays (container support varies by model) | pending | pending |
| 16 | R1-3 | VOD | Resume: stop at 10 min, reopen, Resume starts at ~10 min | pending | pending |
| 17 | R1-3 | VOD | Restart the TV, reopen: Continue Watching and position survive | pending | pending |
| 18 | R1-3 | Series | Episode ends, countdown, next episode plays; Cancel works | pending | pending |
| 19 | R1-3 | Tracks | Audio track menu lists and switches languages (multi-audio stream) | pending | pending |
| 20 | R1-3 | Tracks | Subtitle menu lists embedded subtitles; Off works | pending | pending |
| 21 | R1-3 | Tracks | Preferred audio/subtitle language applied automatically | pending | pending |
| 22 | R1-3 | Picture | Fit / Zoom / Stretch change the picture | pending | pending |
| 23 | R1-3 | Network | Unplug network for 20 s during live: reconnecting, then resumes (≤ 5 retries) | pending | pending |
| 24 | R1-3 | Network | Unreachable stream: clear error, Try Again / Next channel / Back | pending | pending |
| 25 | R1-3 | Lifecycle | Home button during playback, return: playback resumes (VOD at same position) | pending | pending |
| 26 | R1-3 | Lifecycle | Relaunch from the launcher while running (webOS) | pending | n/a |
| 27 | R1-3 | Stability | 4 hours continuous live playback: no crash, no growing lag | pending | pending |
| 28 | R1-3 | Memory | 4 hours of browsing a 50k-item catalog: no slowdown (Web Inspector memory) | pending | pending |
| 29 | R1-3 | Arabic | Switch to Arabic: layout mirrors, focus moves logically, mixed titles read correctly | pending | pending |
| 30 | R1-3 | Sources | Two sources, one offline: the other still loads; offline one shows the cached copy | pending | pending |
| 31 | R1-3 | Upkeep | Leave the app open on Home for longer than the refresh interval (Settings > Playback): catalog and guide refresh in the background, no freeze, focus stays where it was | pending | pending |
| R4-1 | R4 | Offline | Pull the network cable (or turn Wi-Fi off) while a live channel plays: the player shows "Waiting for the network…", no reconnect counter runs; reconnect the network: the channel starts again within a few seconds | pending | pending |
| R4-2 | R4 | Offline | Start a channel with no network: "Waiting for the network…" at once; leave it 2 minutes: error "This TV is offline…" with Retry | pending | pending |
| R4-3 | R4 | Offline | Does the TV fire the browser `offline` / `online` events and update `navigator.onLine`? (If not, recovery falls back to the normal bounded retries.) | pending | pending |
| R4-4 | R4 | Reconnect | Settings > Playback > Connection attempts 3 / 5 / 8 and Wait for picture 10–45 s: a dead live URL shows "Reconnecting (n/m)" with the chosen m, then the error | pending | pending |
| CC-1 | Budget | Connection cap | A dead live channel with at least 3 backup copies on a one-connection subscription: at most 10 connection attempts in total (5 on the first source with about 2/4/8/16 s waits, then the alternate), the third copy is never opened, the provider never reports a second connection or blocks the account, and the final message says it stopped after 10 attempts; Try Again starts over. Repeat with Connection attempts = 8: 8 + 2, still 10 in total | pending | pending |
| R4-5 | R4 | Backup | M3U with the same channel twice (same tvg-id, name and group, different URLs): player shows "Source 1 of 2"; Switch source plays the second URL; the provider never sees two connections at once (check on a 1-connection account) | pending | pending |
| R4-6 | R4 | Stream info | Stream info on an HLS channel, a TS channel and an MP4/MKV film: resolution present (HTML5 videoWidth/Height; AVPlay getCurrentStreamInfo), codec and bitrate only on Tizen | pending | pending |
| R4-7 | R4 | Errors | Xtream live channel in a format the TV refuses: message names the format and suggests the other Live format; HTML5 error code / AVPlay error name appear in `engine.lastDiag` | pending | pending |
| R4-8 | R4 | Subtitle look | Size S/M/L, colour white/yellow, background none/shadow/box, position bottom/raised: applied to embedded subtitles (webOS ::cue, cue.line) and to AVPlay's subtitle line (Tizen) | pending | pending |
| R4-9 | R4 | Subtitle timing | webOS only: Subtitles > Subtitle timing appears for a track with loaded cues; ±0.5 s steps visibly move the text. Not offered on Tizen (by design) | pending | n/a |
| R4-10 | R4 | Lifecycle | Home button while "Waiting for the network…" or while reconnecting, then return: the player starts again (or waits again), no leftover spinner or timer | pending | pending |
| R4-11 | R4 | Capabilities | Settings > About > Formats this TV reports: record the list per model next to what actually plays (rows 7, 8, 14, 15) | pending | pending |
| R5-1 | R5 | Search | Typing a title with one wrong letter still finds it; Arabic spellings (أ/إ/ا, ة/ه, ى/ي) find each other; with "Match Arabic and Latin spellings" on, a Latin spelling finds the Arabic title. Record typing speed on a 50k catalog | pending | pending |
| R5-2 | R5 | Versions | A provider list with "Film (2010) 4K", "AR: Film (2010) FHD": one card; detail shows "Versions (2)"; the chosen version plays from then on, and a version played from Favorites / a filtered grid becomes the card (with its Resume) | pending | pending |
| R5-3 | R5 | Collections | Create, rename, add/remove titles and delete a collection with the remote keyboard; rows on Home and My List | pending | pending |
| R5-4 | R5 | Sort & filter | Movies: sort (name, added, rating, year, quality) and filters (genre, year, language, resolution) with the remote; the red key opens the same options | pending | pending |
| R5-5 | R5 | TMDB | Settings > Library & metadata > TMDB on with the owner's key over the TV's network: posters and plots fill in; a wrong key shows in the Health Center; the key keyboard keeps the Latin order in Arabic | pending | pending |
| R5-6 | R5 | Clean titles | Settings > Library & metadata > Clean titles on: movie and series cards show names without quality and language tags; search still finds the provider spelling | pending | pending |
| R5-7 | R5 | Arabic synopses | Arabic UI + TMDB on with the owner's key: a film/series with an Arabic TMDB overview shows it instead of the provider's English plot (detail + Home hero); episode synopses turn Arabic season by season as seasons are viewed; a title/episode with no Arabic overview keeps the provider plot; switching the app to English shows provider plots again | pending | pending |
| R6-1 | R6 | Themes | OLED black (default), Midnight, High contrast: readable from the sofa on the real panel; the focus ring is visible on every screen; no banding or burn-in-prone static white blocks | pending | pending |
| R6-2 | R6 | Spotlight | Home spotlight: Up from the first row reaches it, actions work, it rotates only while focused and stops during dialogs and when Reduce motion is on; record whether rotation stutters | pending | pending |
| R6-3 | R6 | Cards | Quality tags (HD / FHD / 4K) and the next-episode marker read at 3 m; 24 px text floor holds with Text size Large | pending | pending |
| R6-4 | R6 | Player hints | OSD hints readable over bright and dark video in every theme | pending | pending |
| R7-1 | R7 | Catch-up | M3U channel with `catchup="default"` / `append` / `shift` / `flussonic` / `xc` and the provider's real archive: Watch from start plays the right programme; record which modes the provider uses | pending | pending |
| R7-2 | R7 | Live pause | Pause and rewind on an M3U archive channel (catch-up templates): picture resumes at the paused point | pending | pending |
| R7-3 | R7 | Alternatives | Merged channels ("n sources"): Switch source lists the other copies by name and quality, never a URL, and plays them; only one provider connection at a time | pending | pending |
| R7-4 | R7 | Live options | Sort, country and quality filters, merge mode and custom channel groups with the remote, English and Arabic | pending | pending |
| R7-5 | R7 | Sports Center | Sports rail entry: chips, Live now, Today / Tomorrow / Later rows from the real guide; Remind me keeps the focus on the chosen programme when a channel has several | pending | pending |
| R7-6 | R7 | Guide matching | Health Center > TV guide: the match count for channels with a guide id looks right against the guide grid | pending | pending |
| R7-7 | R7 | Zap speed | On a list of about 3,000 channels, CH+ / CH− 20 times: record the time from the last key to picture; no stuck player (the app waits 350 ms after the last key on purpose) | pending | pending |
| R8-1 | R8 | Health Center | Settings > Health Center opens; every section (Sources, TV guide, Playback, App, Report) and both buttons are reachable with the remote, in English and Arabic | pending | pending |
| R8-2 | R8 | Health Center | A source with a wrong password shows "The provider refused the login"; OK opens its edit form | pending | pending |
| R8-3 | R8 | Health Center | After a few plays: start time, failures by class and reconnects look plausible against what you saw | pending | pending |
| R8-4 | R8 | Health Center | App > startup timings: record "Start to Home" and "Start to Home with your catalog" per model (target row 2: under 3 s) | pending | pending |
| R8-5 | R8 | Health Center | App > storage: record whether the TV reports a storage estimate ("Storage used") or only the approximation | pending | pending |
| R8-6 | R8 | Compressed guide | A guide link ending in .xml.gz: on engines before Chromium 80 the guide section says this TV cannot read compressed guides; on newer engines the guide loads | pending | pending |
| R8-7 | R8 | Report | Report page scrolls with Up/Down; the text holds no server address, login or title; Include viewing counts adds only counts | pending | pending |
| R8-8 | R8 | Performance | 50k-entry playlist: Home, Movies, Live and Search stay responsive; record warm start time | pending | pending |
| R9-1 | R9 | Home | Because you watched, Up next, Unfinished and genre rows appear after a few plays; record how long Home takes to update after returning from the player on a 50k catalog | pending | pending |
| R9-2 | R9 | Detail | More like this row on a movie and a series | pending | pending |
| R9-3 | R9 | Private session | Settings > Personal: private session on, play something: nothing added to history, progress or recommendations; off again works | pending | pending |
| R9-4 | R9 | Reset | Reset recommendations (only, and with history) clears the rows | pending | pending |
| R9-5 | R9 | Channels now | After several full-screen sessions on one channel at the same time of day: Home "Your Channels Now" and Live TV "Your channels now" / "Most watched" appear; previews do not count | pending | pending |
| R10-1 | R10 | Export | Settings > Personal > Create transfer code: the code shows in readable groups; record its length for a typical profile | pending | pending |
| R10-2 | R10 | Typing | Type that code on a second TV (or profile) with the remote keyboard; a mistyped character is refused with a clear message; record the time it took | pending | pending |
| R10-3 | R10 | Gzip codes | On a Chromium 80+ TV (webOS 22+, Tizen 2022+) the code is shorter (gzip); an older TV refuses a gzip code with the "made on a newer TV" message | pending | pending |
| R10-4 | R10 | Import | Preview lists what will be added; Kids profile import adds only Kids titles and asks for the PIN when set | pending | pending |
| R11-1 | R11 | Screen reader | webOS Audio Guidance / Tizen Voice Guide on, Settings > Display > Read focused item on: focused cards, rail entries and dialogs are read once per stop, in English and Arabic | pending | pending |
| R11-2 | R11 | Reduce motion | Settings > Display > Reduce motion: no zoom, no slide, no spotlight rotation, no crossfade; "On (TV setting)" appears when the TV reports prefers-reduced-motion (Chromium 74+ engines only) | pending | pending |
| R11-3 | R11 | Dialogs | Dialog titles and items are read when a dialog opens; Back closes it | pending | pending |
| R11-4 | R11 | Background updates | A catalog refresh or guide reload while browsing keeps the focus on the same card | pending | pending |
| VS-1 | Voice | EXPERIMENTAL voice search | Settings > Experimental: record whether "Speech recognition on this device" says Available; with Voice search on, Search shows a Voice key only then; pressing it and speaking a title (Arabic UI and English UI) fills the field and shows results; a second press and Back stop listening; with it off, or where recognition is unavailable, Search has no Voice key and typing is unchanged | pending | pending |
| FR-1 | Final | Start | webOS 3.x (Chromium 38) TV: the app starts at all (a duplicate string key used to stop js/ui/i18n.js from loading on ES5-strict engines) | pending | n/a |
| FR-2 | Final | Offline | Turn Wi-Fi off, press Home, turn Wi-Fi on, return to the app: channels play again without restarting the app | pending | pending |
| FR-3 | Final | Lazy modules | Settings > Health Center and Settings > Personal > transfer codes open on first use without a visible delay | pending | pending |
| FR-4 | Final | Restore | Settings > Personal > Restore settings from code with High contrast / Reduce motion / subtitle look: applied at once, no restart | pending | pending |
| FR-5 | Final | Saved version groups | Provider that lists several versions of each film: record start time to Home on the first start after a refresh and on the next start from the saved catalog (the second reuses the saved groups) | pending | pending |
| FR-6 | Final | Idle jobs | Play a channel full screen right after a catalog or guide load: no stutter while background work (alternatives, guide statistics, indexes) waits for the player to close | pending | pending |
| BR-1 | Branding | Launcher icon | The Zezo T.V icon shows in the launcher, sharp and uncropped, with readable edges on the launcher's own background (webOS: `assets/icon.png` 80×80 and `largeIcon.png` 130×130, transparent corners; Tizen: `icon.png` from `assets/tizen-icon.png`, 512×423) | pending | pending |
| BR-2 | Branding | Splash | webOS: launching shows `assets/splash.png` (appinfo.json `splashBackground`) full screen, not stretched or cropped, then the app; no white flash between them, and at the hand-off the logo neither blinks out nor jumps in size or place (the intro's first frame is drawn to match the splash) | pending | n/a |
| BR-3 | Branding | Intro timing | Cold start on the slowest TV available, saved catalog present: record seconds from pressing the icon to the intro, and from the intro to a usable Home. The intro must be gone within 2.5 s of the app's scripts starting and must not stutter (light sweep, fade). Expected cost: a Home that is ready sooner stays covered until 0.9 s and is visible at about 1.3 s; count it in boot-to-usable. Also cold start under memory pressure (other apps open): if boot takes longer than about 5.5 s the intro must not appear at all (no logo coming back after the black stage faded) | pending | pending |
| BR-4 | Branding | Intro skip | During the intro press OK, Back, an arrow or a colour key: the intro ends at once and that key does nothing else; the next key works normally. With "When Zezo T.V starts: Play last channel" the channel plays after the intro | pending | pending |
| BR-5 | Branding | Intro + Reduce motion | Settings > Display > Reduce motion on, restart the app: the logo shows still and fades quickly once Home is ready (no sweep) | pending | pending |
| BR-6 | Branding | Intro once per launch | Switch profile and change the language (both reload the app): no intro. Close the app fully and open it again: the intro plays again (sessionStorage cleared on exit) | pending | pending |
| BR-7 | Branding | Look on the panel | Rail logo (mark, wordmark when the rail opens), welcome screen backdrop, Settings / Health Center header light, Home spotlight without artwork, empty My List glyph: no visible banding or blocking in the dark gradients on OLED and LCD; text readable; High contrast shows none of the decoration | pending | pending |
| UP-1 | Update notice | With a newer GitHub release published: the toast names the version a few seconds after boot (en + ar), never over the full-screen player, and boot is not delayed. With no release, no network, or Settings > About > Check for updates off: nothing appears and nothing is requested (off case). DEVICE VALIDATION REQUIRED: the GitHub request has never run on a TV engine | pending | pending |
| PC-1 | Player controls | Pause / resume keys | On a film and an episode: Play, Pause and Play/Pause keys each work with and without the controls row on screen; the paused badge (❚❚, "Paused", position / length, time left) shows while paused and the title stays up; OK still pauses; the Play/Pause control's label follows the state | pending | pending |
| PC-2 | Player controls | NEXT / PREV media keys | Remotes that have track keys (Tizen: MediaTrackNext / MediaTrackPrevious are registered; webOS: codes 10233 / 10232 are assumed, LG remotes may not have them): on an episode they open the next / previous episode across seasons with the "S1 E3 · title" toast; on a film they fast-forward / rewind like FF / RW. Record which remote models send them | pending | pending |
| PC-3 | Player controls | CH keys on episodes | While an episode plays, CH+ opens the next episode and CH− the previous one (across seasons); three quick CH+ presses open only the third episode (one connection); at the last episode CH+ only shows "This is the last episode". Live channels still zap with CH±, a catch-up programme still returns to live, the guide and channel list are unchanged | pending | pending |
| PC-4 | Player controls | Seeking speed, HTML5 | webOS (HTML5 video): FF / RW presses step 10 s → 30 s → 1 min → 5 min with the »» +30 s indicator, restarting at 10 s after 1.5 s without a press; a held key (auto-repeat) climbs the same steps paced by time (about 1.2 s to reach 5 min; holding FF for half a second moves under a minute and never lands on the end of an episode). Record where the picture lands on MP4, MKV and HLS VOD (keyframe snapping), how long until it plays again, and that no playbackRate change is ever made. Live channels: FF does nothing; RW on an archive channel rewinds one minute through the provider as before | pending | n/a |
| PC-5 | Player controls | Seeking speed, AVPlay | Tizen (AVPlay): the same steps and indicator; AVPlay `seekTo` lands at the target on MP4 / HLS VOD, also while paused and while buffering; repeated quick presses do not stack seeks or freeze the player (the adapter queues a seek asked for during another and sends only the latest: check that a second FF 1 s after the first lands at the sum of both steps). DEVICE VALIDATION REQUIRED: AVPlay has never executed | n/a | pending |
| PC-6 | Player controls | Episodes panel | Blue or the Episodes control opens the panel over the video while playback continues (no stutter): current season, playing episode highlighted and focused, thumbnails when the provider has them, minutes, progress and watched ticks; Left / Right change season (mirrored in Arabic); OK plays another episode and resumes it where it was left, saving the current one's position; Back closes. Xtream: a series whose list was not loaded shows "Loading…" and then the list. Time to open on the slowest TV with a long season (100+ episodes) | pending | pending |
| PC-7 | Player controls | Go to time | Green or the Go to time control: digits type minutes (and hours on videos of an hour or more), Left / Right move between fields, Down reaches the keypad for remotes without digits; a time past the end is refused with a message; OK seeks there and the preview mark on the time bar matched it; Back cancels without seeking. Check seek precision on HLS VOD | pending | pending |
| PC-8 | Player controls | Arabic | Language Arabic: controls row and hints read right to left with media glyphs (««, »», ▕◀, ▶▏) unmirrored; the episodes panel sits on the left; Go to time fields stay hours : minutes : seconds from left to right; Arabic text renders with the TV's fonts | pending | pending |
| CM-1 | Cinema mode | Detail page | On a movie and a series page press Red: the backdrop comes forward, meta / plot / buttons / seasons / episodes / hints dim, the poster, title and the focused button or episode stay full, and a "Cinema mode" badge with a red key shows; arrows, OK, Yellow, Blue and Back all work as before; Red again restores the page. Arabic: badge on the left, hints right to left | pending | pending |
| CM-2 | Cinema mode | Film / episode | While a film and an episode play press Red: the OSD hides at once, the badge stays, subtitles are never dimmed; Up shows dimmed controls with the focused one full, and the OSD hides in about half the usual time; pausing keeps the paused badge and title readable; Red again shows the OSD undimmed. The episodes panel, Go to time, error and Up next boxes are never dimmed and Red does not toggle under them | pending | pending |
| CM-3 | Cinema mode | Remembered; live untouched | Turn cinema on, leave, open another title and restart the app: still on (per profile; another profile is unaffected). Settings > Display > Cinema mode turns it off. On a live channel Red still flips to the last channel and no badge shows; returning to a film brings cinema back | pending | pending |
| FV-1 | Focus stays visible | Long seasons and extra actions | Open a series with 12+ seasons: Down through the seasons column past the sixth to the last -- the focused season is always on screen with its ring, the column windows instead of running off; Up back to the first season restores the top. Leave and re-enter on a late season (resume in season 9): the chosen season is visible before any key. Open a film with every action (resume, restart, watched, versions, My List, favorite, collections, more like this) and move Right to the last and back to Play: focus never leaves the row area. Player controls row and the episodes panel seasons behave the same | pending | pending |
| FV-2 | Focus stays visible | Arabic and pointer | Language Arabic: repeat FV-1 -- the seasons column is on the right, actions run right to left, and the window follows the focus the same way with no jump or mirrored ring clipping. Magic Remote: hover the visible buttons -- hovering never scrolls the row or column under the pointer; click focuses, click again selects | pending | pending |
| VG-1 | Visual freeze | Safe edges, amber, focus ring, reference shots | On the real panel (and with any overscan the TV applies): hints, rail clock, badges and screen titles are fully inside the picture on Home, Live, Guide, detail and the player, in English and Arabic; amber appears only on favorites and the next episode (hero kind, settings values, Kids badge, selected chips, programme times and the now bar are no longer amber); the focused form field, profile tile and Sports chip carry the same white ring as every other control; Arabic hero kind / private badge / LIVE letters stay joined. In the same session, capture the reference screenshot set (main screens x English/Arabic x OLED/Midnight/High contrast) from the TV or simulator and keep it with the session notes: the repo has only desktop-Chromium shots (`test/e2e/r6-shots.js`), which are not a reference baseline, so no screenshot infrastructure was invented for this | pending | pending |
| AQ-1 | Auto quality | Step down and back up | A live channel that also exists in a lighter copy (and a film with same-language, same-codec versions): throttle the network so it buffers repeatedly — one or two pauses change nothing; after the third pause inside a minute it switches to the lighter copy with a toast naming the quality, the OSD shows the new quality as Auto, and a film keeps its position. Restore the network: after about 30 s of clean playing it climbs back by itself with a toast. Record switch latency and whether the provider ever reports a second connection | pending | pending |
| AQ-2 | Auto quality | Floor and manual pin | With the default HD floor, an HD channel with only an SD copy buffering repeatedly stays at HD and says so once; Settings > Playback > Lowest auto quality = SD then lets it step down. Pin a quality in the player's Quality menu: repeated buffering and clean playing both leave it alone until Auto is picked again. Turn Auto quality off in Settings: nothing moves by itself, pinning still works | pending | pending |
| AQ-3 | Auto quality | No ladder, preview, Arabic | A channel / film with a single copy (and any episode) plays exactly as before with no Quality control. The Live TV preview and Home background never switch quality by themselves; opening the channel full screen arms auto quality without a reconnect. Arabic: toasts and the OSD quality line read right to left, quality names (SD/HD/FHD/4K) unmirrored | pending | pending |
| HB-1 | Live Home background | Start and browse | Settings > Playback > Live channel on Home screen on, watch a channel, Back to Home: the same channel keeps playing behind Home with no reload or black gap, sound on, badge names it; browse rows and the spotlight, open the rail: picture and sound continue, text stays readable. Restart the app: the last channel starts behind Home once the catalog loads. Arabic: scrims and badge mirror. Turn the setting off: Home is plain again and nothing plays there | pending | pending |
| HB-2 | Live Home background | One connection | On a one-connection subscription, with the background playing: open the same channel (no reconnect), open a film, go to Live TV (preview adopts or replaces), Movies, Search and Settings (stream stops, silence at once) — the provider never reports a second connection and no other device is kicked. With Live preview off, Home -> Live TV stops the stream instead of playing it behind the list | pending | pending |
| HB-3 | Live Home background | Guards | A hidden / adult last channel does not play behind Home and asks for no PIN; a Kids profile never shows it; a private session does not start it; a dead channel shows the badge's could-not-play state without reconnecting on every guide refresh; suspend and resume the app on Home: it stops while away and restarts on return; "Still watching?" unanswered stops it and it stays stopped until Home is left and re-entered | pending | pending |
| HA-1 | Home artwork background | Browse | On Home, move across movies / series rows and stop on a title with a bright poster: after a short pause its artwork fills the whole screen behind the rows, dimmed, crossfading smoothly from the previous title with no black dip; row titles, card titles and hints stay readable; holding an arrow key browses at the old speed with no stutter and the background only changes where focus rests. Up into the spotlight: the picture comes forward, rows peek shaded below. A channel row and a genre chip show the brand backdrop, not a stretched logo. Arabic: scrims mirror, text readable | pending | pending |
| HA-2 | Home artwork background | Setting and themes | Settings > Display > Artwork background on Home screen off: Home is the plain hero again at once on return, browsing unchanged; on again restores it (per profile; another profile unaffected; restart keeps the choice). Midnight keeps its tint; High contrast keeps the picture faint and text at full contrast. Reduce motion on: the picture swaps with no fade | pending | pending |
| HA-3 | Home artwork background | Live channel wins | With both backgrounds on and a channel playing behind Home: only the channel is the picture (no artwork over or under it, badge as before), browsing loads no artwork behind the video; stop the channel (leave to Movies and back, "Still watching?" unanswered, or turn Live channel on Home screen off in Settings): the focused title's artwork returns as the background. A dead channel (could-not-play badge) shows the artwork, not a frozen frame | pending | pending |
| CP-1 | Companion | Android app | The companion APK (CI build of `companion-android/`) installs on an Android 8.0+ phone (minSdk 26); Start listening shows a notification with Stop and the phone's `IP:port`; Stop ends it; nothing listens after a phone restart | pending | pending |
| CP-2 | Companion | Connect | Settings > Phone companion: turn on, type the phone's address with the remote (IP keyboard, field stays left to right in Arabic); the status goes to "Type the code on <phone>" within a few seconds; a public or malformed address is refused with a message | pending | pending |
| CP-3 | Companion | Pairing | The 6-digit code and its countdown show on the TV; typing it on the phone pairs within a few seconds (record the time from the last digit to "Connected": the TV computes X25519 in ES5); a wrong code fails ("Pairing failed") and Pair a phone shows a new code; 5 wrong codes lock pairing for a minute, also after restarting the app | pending | pending |
| CP-4 | Companion | Keys | Phone arrows, OK, Back, Home, Play/Pause and the color keys act like the remote on Home, Movies, Live TV and the player, with no noticeable lag; in Settings / Sources / Health only Back and Home work and the TV says "Do this with the TV remote." | pending | pending |
| CP-5 | Companion | Text and search | Search typed on the phone (English and Arabic) appears in Search and results list on the phone; text goes into a focused TV prompt; the PIN pad never takes phone text | pending | pending |
| CP-6 | Companion | Play / favorites | Play from the phone's results starts the title on the TV; Favorite / My List from the phone show in the TV's library; on a Kids profile a hidden title is refused and never listed | pending | pending |
| CP-7 | Companion | TV suspend | Leave the app (Home button / another app), come back: the connection closed while away and reconnects within ~10 s without pairing again; record whether the TV keeps the socket open in the background (it should not) | pending | pending |
| CP-8 | Companion | Phone sleep / Wi-Fi | Lock the phone for 5 minutes, toggle its Wi-Fi, or move it out of range: the TV shows "The phone cannot be reached. Trying again in n s" (backoff up to 60 s) and reconnects on its own when the phone listens again; the app stays responsive the whole time | pending | pending |
| CP-9 | Companion | Revoke | Remove this phone on the TV (asks first, Cancel focused): the phone is disconnected at once, cannot reconnect with its old pairing, and can pair again with a new code | pending | pending |
| CP-10 | Companion | Secret text locked out | With the TMDB key prompt open, the phone's keyboard screen says a secret field cannot be typed from the phone and its Send buttons are disabled; a forced text/key from a test phone is answered `secret_blocked`, the TV toasts why (en + ar) and nothing is typed; same on the source form's password, username and M3U / EPG link fields, while the source name and server address still take phone text; the phone never sees the field's content | pending | pending |
| PP-1 | Poster progress | Bars on posters | Start a film and an episode part-way, Back out: their posters show a progress bar at the right ratio on Home (Continue Watching and any other row holding them), in My List and in the Movies / Series grids and Search; the series poster shows its latest started episode's ratio; an unstarted and a finished title show no bar; the bar stays readable over a bright poster from viewing distance and does not cover the title. Arabic: the fill grows from the right. A film played in one quality version shows the bar on its card in Favorites / My List even when that card is another version | pending | pending |

| AR-1 | Everyday Arabic | Counters and grouping | Language Arabic with a large catalog: Movies / Live TV headers, the loaded toast and Settings > About catalog counts read with thousands separators and agreeing nouns (for example 50,000 عنوان, 3 عناوين, قناتان); a channel with 1 / 2 / 7 catch-up days says يوم واحد / يومان / 7 أيام; a season with 1 episode says حلقة واحدة. English: 1 title / 1 day / 1 episode, grouped counts | pending | pending |
| AR-2 | Everyday Arabic | Meta line order | Arabic UI: open films whose provider genre is Latin and whose genre is Arabic, and focus them on Home: the hero and detail meta lines keep the same part order (year, genre, rating, duration) and alignment for both, with no part jumping sides; same for episode rows, the synopsis facts and the guide header. English UI unchanged | pending | pending |
| AR-3 | Everyday Arabic | Search keyboard direction | Arabic UI, Search: the Arabic keyboard reads right to left and includes ؤ / ئ (typing مؤمن finds the مومن spelling and the reverse); switch to EN with the language key: the alphabet reads left to right (a at the left), Right moves to the next letter, and Left from the first key still crosses to the results. English UI: switch to Arabic and the layout mirrors the same way, Right from the first key crosses to the results. No keyboard row overflows its panel | pending | pending |

## Automated evidence available today (not device evidence)

- Everyday Arabic: `test/arabic-daily.test.js` (every counted key has one/two/few/many forms in
  both languages and is never called through plain `t()`, Arabic agreement at 1/2/3/11/100,
  thousands separators, meta-line wiring with isolated parts, keyboard ؤ / ئ and per-layout
  direction, search folding for ؤ / ئ). Node only; not device evidence for AR-1 to AR-3.
| VC-1 | Visual capability | Tier and override | Settings > Display > Visual capability shows Automatic with the detected tier (Modern on the 2024 LG, Compatibility on the oldest supported TV); force Compatibility, browse Home/Movies and open a title: artwork, backgrounds and speed look exactly as before (no ceiling moved in any mode); force Modern on the old TV: still exactly as before; back to Automatic; restart and switch profile: the choice is per profile. Arabic: row and note read right to left | pending | pending |
| VC-2 | Visual capability | First-session and on-demand measurement | Fresh install (or Clear diagnostics), open Home and browse with arrows, holding Right for a few seconds across a poster row: within about a minute Health Center > App shows the tier/engine, key-to-focus typical and slow-end ms with a press count, dropped frames of total with the longest frame, and artwork count/largest size/megapixels; browsing never stutters from the measuring itself. Then Measure visual performance now, browse and hold an arrow for 30 s: the toast confirms and the numbers update. Record all numbers with the TV model/firmware; these are the session's baseline | pending | pending |
| VC-3 | Visual capability | A/B session plan (ambient / live background, w1280 sharpness) | On the 56-inch 2024 LG from the normal sofa distance, same Home row and a bright-poster title each time, run Measure visual performance now and record key typical/p95, dropped/total and longest frame for each condition: (a) artwork background on, live background off; (b) artwork background off; (c) live channel background on (channel playing behind Home). Judge hero-title readability over the bright poster in (a) vs (b). Separately judge backdrop sharpness at today's w1280 on Home and on a detail page: is softness visible from the sofa, and on which titles? A higher backdrop size is NOT in this build; this row only decides, with numbers, whether a later modern-tier experiment is worth it. Repeat (a)/(b) on the oldest TV if available | pending | pending |
| VC-4 | Visual capability | Deferred: UHD panel and blur / Ken Burns | No test in this build: neither exists. Decision gate only -- after VC-2/VC-3 numbers are recorded, decide separately whether a UHD-canvas experiment and/or a local blur / Ken Burns touch is worth prototyping for the modern tier, with Reduce motion disabling it and compatibility untouched. Record the decision and the numbers it rests on here before any implementation | pending | pending |

## Automated evidence available today (not device evidence)

- Visual capability measurement: `test/visualcap.test.js` (tier detection from the engine
  signal incl. the Chromium 38/47 floor and unknown engines, manual override, ceilings
  identical -- backdrop w1280, poster w342, wide w780, no prefetch -- in both tiers,
  sampler key-to-painted-focus / held-arrow dropped frames / artwork decoded sizes with a
  fake clock and rAF, Health persistence and sanitized report, en + ar strings). Node
  only; not device evidence for VC-1 to VC-4, and no ceiling has been raised.

- Poster progress bars: `test/poster-progress.test.js` (film / episode / series ratios, most recent episode,
  exact-version cards, unstarted and finished show none, card wiring on every row and grid, CSS track and
  RTL fill). Node only; not device evidence for PP-1.
- Cinema mode: `test/cinema.test.js` (Red eligibility incl. live / catch-up exclusion, toggle and
  suspended-on-live state, OSD timings, class token, per-profile preference with old data, transfer
  codes, en + ar strings, wiring and CSS focus exemption) and the cinema checks in
  `test/e2e/player-controls.js [en|ar]` (Red on / off in a film, badge, focused control at full
  opacity). Desktop Chromium; not device evidence for CM-1 to CM-3.
- Focus stays visible: `test/focusview.test.js` (12-season column down and back, a late season
  chosen on entry, eight detail actions to the last and back to the first, RTL flow coordinates,
  sticky window / pull-back / everything-fits reset, wiring and player-slide removal). Node only;
  not device evidence for FV-1 to FV-2.
- Visual freeze: `test/visual-freeze.test.js` (24 px floor, amber only on favorite/next, one 4 px
  focus ring, Arabic letter-spacing reset, core contrast pairs >= 4.5:1, Large-text and
  High-contrast coverage with shrinking exception lists). Node only; reference screenshots are a
  device-session step (VG-1), not desktop evidence.
- Auto quality: `test/autoq.test.js` (controller safeguards with a fake clock, movie-ladder
  language/codec exclusion, preferences, and the real engine stepping down / climbing back
  with position kept, floor, manual pin, seek grace, preview vs promotion). Node only; not
  device evidence for AQ-1 to AQ-3.
- Live Home background: `test/homebg.test.js` (controller start / adopt / hand-over / stop,
  blocked and private guards, failed-stream and still-watching latches, the real engine never
  holding two loads at once, off-by-default preference and transfer codes, en + ar strings,
  wiring and CSS scrims). Node only; not device evidence for HB-1 to HB-3.
- Home artwork background: `test/homeart.test.js` (picture choice and shared hero URLs,
  settle-then-load timing with fake timers, superseded and failed loads, suspension while
  the live channel plays, on-by-default preference and transfer codes, en + ar strings,
  wiring and CSS scrims / themes / live geometry). Node only; not device evidence for
  HA-1 to HA-3.
- Phone companion: `test/companion.test.js` (the protocol doc's vectors including the full pairing transcript,
  replay / forged MAC / strict JSON, timers, rate limits, lockout, address checks, Kids / PIN / protected-screen
  rules, outbound filtering, no secure random means no pairing), `test/companion-link.test.js` (backoff,
  connect timeout, no reconnect after fatal close codes, oversize frames, suspend / off, revoke) and `test/e2e/companion.js [en|ar]` (desktop
  Chromium against the JVM phone engine over a loopback WebSocket). Not device evidence for CP-1 to CP-10;
  the Android app itself has never run on a phone.

- Branding: `test/brand.test.js` (intro timing and skip rules, icon / splash / backdrop sizes, logo SVGs, strings) and
  `test/e2e/branding.js [en|ar]` (intro shows, minimum time, key skip, hard cap with storage that never answers,
  Reduce motion, once per session, play last channel and "Who's watching?" under the intro, logos, backdrops,
  measured text contrast). Desktop Chromium; not device evidence for BR-1 to BR-7.
- Player controls: `test/playctl.test.js` (skip ramp schedule and reset, Go to time typing / parsing / range checks,
  previous / next episode across seasons) and `test/e2e/player-controls.js [en|ar]` (episodes panel incl. a stubbed
  Xtream list and a 400-episode season, previous / next controls, NEXT / PREV / CH keys, FF / RW steps and position,
  pause badge and PLAY / PAUSE / PLAY_PAUSE, Go to time in and out of range, keypad, Arabic layout). Media keys there
  are synthetic key events in desktop Chromium playing WebM: not device evidence for PC-1 to PC-8.
- `npm run test:all`: 35 unit and integration test files (194 node:test tests on 2026-12-15, after the player controls PR) for parsing, Xtream, guide,
  catalog, versions, library, sources, player engine, subtitles, capabilities, Health, transfer codes,
  channels, catch-up, Sports, recommendations, accessibility, lazy loading, i18n parity and an ES5 scan
  (acorn ES5 parse when installed, duplicate string keys always).
- Desktop Chromium (Playwright) with WebM/MP4 fixtures, every suite in `test/e2e/README.md`: walkthrough en/ar,
  playback, review-fixes, council-r1, and council-r2, council-r3, r4, r8, r5, r9, r7, r6, r10, r11, final in en
  and ar (27 runs, all exit 0 on 2026-12-15). Desktop Chromium does not play HLS/TS, has no AVPlay, no TV remote,
  no TV screen reader and a much faster CPU, so these runs say nothing about the rows above.
- `npm run bench` (Node, server CPU) and `test/e2e/perf-dom.js`, `r6-perf.js`, `zap-perf.js` (desktop Chromium):
  timings for comparison between versions, not TV timings.
