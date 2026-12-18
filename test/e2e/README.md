# Browser end-to-end checks (optional)

These drive the app in desktop Chromium with Playwright, which is **not** a project dependency.
They are evidence for shared UI logic only; desktop Chromium cannot play HLS or MPEG-TS, and passing
here proves nothing about TV playback.

```sh
mkdir -p /tmp/fx/movie/u/p /tmp/fx/series/u/p /tmp/shots
node test/fixtures/generate.js 600                              # synthetic playlist.m3u + guide.xml in /tmp/fx
ffmpeg -f lavfi -i testsrc=size=320x180:rate=5 -f lavfi -i sine -t 300 -c:v libvpx -b:v 60k -c:a libvorbis /tmp/fx/clip.webm
ffmpeg -f lavfi -i testsrc=size=320x180:rate=5 -t 8 -c:v libvpx -b:v 60k /tmp/fx/short.webm
cp /tmp/fx/clip.webm /tmp/fx/movie/u/p/1.webm; cp /tmp/fx/short.webm /tmp/fx/series/u/p/11.webm; cp /tmp/fx/clip.webm /tmp/fx/series/u/p/12.webm
cp test/e2e/play.m3u /tmp/fx/play.m3u
cp test/e2e/r4.m3u test/e2e/r4.srt /tmp/fx/; cp test/e2e/r4-junk.mp4 /tmp/fx/movie/u/p/   # round 4 fixtures
cp test/e2e/r8.m3u /tmp/fx/; touch /tmp/fx/r8-guide.xml.gz       # round 8 (r8.js writes a fresh gzip guide into the placeholder)
cp test/e2e/r5.m3u /tmp/fx/                                     # round 5 (quality versions, Arabic titles, language tags)
cp test/e2e/r9.m3u /tmp/fx/                                     # round 9 (personalization: films, a 3-episode series, 3 channels)
cp test/e2e/r7.m3u /tmp/fx/; touch /tmp/fx/r7-guide.xml         # round 7 (r7.js writes a guide timed around "now" into the placeholder)
cp test/e2e/pc.m3u /tmp/fx/                                     # player controls (a 2-season series on series/u/p/12.webm, a film, a channel)
sed 's#http://[^ ]*#http://127.0.0.1:9/#' /tmp/fx/playlist.m3u > /tmp/fx/zap.m3u   # zap-perf: same channels, URLs that fail fast
node test/e2e/r6-fixtures.js /tmp/fx                            # round 6: r6.m3u + synthetic gradient artwork in /tmp/fx/r6art + empty r6-guide.xml
touch /tmp/fx/big.m3u                                           # perf-dom.js and r6-perf.js write a large playlist into it
node test/e2e/serve.js /tmp/fx &                                 # serves the app and /fx/ on 127.0.0.1:8099
SHOTS=/tmp/shots node test/e2e/walkthrough.js en                 # screenshots of every screen (also: ar)
SHOTS=/tmp/shots node test/e2e/playback.js                       # resume, restart, next episode, errors, preview
node test/e2e/review-fixes.js                                   # exit confirm, guide<->player, continue watching, RTL seek
node test/e2e/council-r1.js                                    # CH+ direction, number+OK, last channel, Search overlay, reminders, exit focus
node test/e2e/council-r2.js [en|ar]                             # channel list over video, guide corner window, sleep timer, PIN, On TV search, Home rows, hover
SHOTS=/tmp/shots node test/e2e/council-r3.js [en|ar]            # profiles and Kids, channel numbers, favorites list, live pause/rewind, text size, screensaver, still watching, tips
node test/e2e/r4.js [en|ar]                                     # offline wait/recovery, switch source, stream info, subtitle look/timing, SRT, error box
SHOTS=/tmp/shots node test/e2e/r8.js [en|ar]                    # Health Center: sections, remote reach, refresh/clear, gzip guide, sanitized report
SHOTS=/tmp/shots node test/e2e/r5.js [en|ar]                    # search typo/Arabic/transliteration, versions chooser, collections, sort & filter; review fixes: rail/filter counts per card, empty-filter focus, Continue Watching keeps its version, plural counts, Health -> TMDB key row
SHOTS=/tmp/shots node test/e2e/r9.js [en|ar]                    # Because you watched, Up next, Unfinished, genre chips, More like this, channels now, private session, reset; review fixes: no Unfinished duplicates, transient chip filter, no TMDB in private, index for a replaced catalog, no index build on detail entry
SHOTS=/tmp/shots node test/e2e/r7.js [en|ar]                    # Live options (sort, country/quality filters, merge), custom channel groups, n-sources entry + Switch source menu, M3U catch-up URL/Start over/pause, Catch-up markers, guide matching in Health, Sports Center chips/sections/hidden/Remind me, On TV sports search; review fixes: chip keeps focus, channel logo + isolated meta in live heroes, toast clear of Sort & filter, full screen from the preview keeps the station's sources, Midnight OSD hints see-through
node test/e2e/zap-perf.js [baseUrl] [presses] [cpuSlowdown]     # CH+/CH- zap timings (median ms) and storage writes per zap; compare two checkouts by serving each on its own port
SHOTS=/tmp/shots node test/e2e/r6.js [en|ar]                    # round 6: Home spotlight (Up from the first row, actions, idle rotation, pauses), quality tags, next-episode action/marker, themes, focus ring, player hints, Sports on now row, 24 px floor, RTL
SHOTS=/tmp/shots node test/e2e/r10.js [en|ar]                   # round 10 (uses r9.m3u): transfer code export in profile A, rejected bad/mistyped codes, typed import with preview + merge in B, pasted re-import adds nothing, Kids PIN + filter, gzip round trip
SHOTS=/tmp/shots node test/e2e/r11.js [en|ar]                   # round 11 (uses r6 fixtures): spoken focus live region (cards, rail, dialogs, one write per held key), dialog roles, focus kept after background refresh, Reduce motion (no transitions/zoom/rotation/crossfade, survives reload), Read focused item off, High contrast WCAG ratios
SHOTS=/tmp/shots node test/e2e/final.js [en|ar]                 # final review fixes (uses r5.m3u and r7.m3u): played version becomes the group card with Resume, Sports focus kept after Remind me, offline flag resync, settings restore applied at once, High contrast marker in Arabic, TMDB key keyboard LTR, Health Center / transfer codes loaded on first use
SHOTS=/tmp/shots node test/e2e/branding.js [en|ar]              # Zezo T.V branding: launch intro (minimum time, any key skips and is used up, hard cap with IndexedDB that never answers, Reduce motion, once per session, play last channel and "Who's watching?" under it, slow boot with app.js held 6.8 s never brings it back, script-less stage matches splash.png, backdrop JPEG only after the stage), logo in rail / welcome / About, branded backdrops (mirrored in Arabic) and none in High contrast, measured text contrast; with SHOTS also the browser-preview screenshots (intro, Home, rail, welcome, About, Health, empty state, icons)
SHOTS=/tmp/shots node test/e2e/player-controls.js [en|ar]       # player controls: episodes panel (Blue / control, seasons, OK plays with progress saved, Back, Xtream list loaded on demand with stubbed responses, 400-episode season windowed), previous / next controls, NEXT / PREV / CH keys across seasons, FF / RW steps and position, pause badge and PLAY / PAUSE / PLAY_PAUSE, Go to time in and out of range, keypad, Arabic layout; review fixes: panel closes for Up next / errors, Go to time closed by auto-next and film end, held FF paced, no row rebuild while seeking, focus after Previous at the first episode, hours field (stubbed 2 h length), Red deletes, minute-only entry clears seconds, CH+ from a failed episode
SHOTS=/tmp/shots node test/e2e/companion.js [en|ar]            # phone companion, TV side (uses r9.m3u; needs Java and Gradle (/opt/gradle or companion-android/gradlew): runs the JVM bridge-cli from companion-android/ as the phone, rebuilding it incrementally with `:bridge-cli:installDist` on every run so it never tests stale Kotlin code, and fails loudly without them): Settings > Phone companion (off by default, public / malformed address refused, LTR address prompt), pairing with the code read from the screen, keys / text / search / play / favorites / My List, the real app guards (a phone OK on the rail's Settings entry and keys in Settings answered busy, Back allowed, app.requirePin / app.go refusing while the phone acts, pin_required for a hidden title with a PIN set, the Settings rows' PIN pad refusing phone text and keys), a secret prompt (secret_blocked for phone text and keys, nothing typed), phone keys in a text dialog after a typed digit or Backspace, Kids rules, a raw Node phone sending a replay, a forged MAC and an unknown op (refused or closed), hidden page closes and comes back, revoke (4003, no reconnect), pairing again, turning it off
node test/e2e/r6-shots.js [en|ar] [outDir]                      # round 6: browser-preview screenshots of every main screen (default /mnt/project-files/itv/screens)
node test/e2e/r6-perf.js [entries] [cpuSlowdown]                # round 6: DOM nodes, composited layers and key -> frame latency on Home and Movies
node test/e2e/f2-atmosphere.js [en|ar] [outName] [label]         # lane F2 (uses r6 fixtures + /tmp/fx/r6art/bright.png, a near-white 1280x720 PNG): Home adaptive atmosphere screenshots (bright / readable / cross-origin fallback, spotlight, Large text, High contrast) and key latency, frame gaps, DOM, heap, image requests, canvas cost; serve either checkout to compare
```

The launch intro (js/ui/brand.js) plays once per browser session: the suites' first `goto` shows it and the
`reload` after their set-up does not (sessionStorage flag `itv.intro`), so they never wait for it. To see it again
in a test, clear that flag before reloading (`branding.js` does).

The server only serves files that existed when it started: after adding a fixture file, restart it
(`pkill -f "test/e2e/serve.js"; node test/e2e/serve.js /tmp/fx &`).
