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
node test/e2e/serve.js /tmp/fx &                                 # serves the app and /fx/ on 127.0.0.1:8099
SHOTS=/tmp/shots node test/e2e/walkthrough.js en                 # screenshots of every screen (also: ar)
SHOTS=/tmp/shots node test/e2e/playback.js                       # resume, restart, next episode, errors, preview
node test/e2e/review-fixes.js                                   # exit confirm, guide<->player, continue watching, RTL seek
node test/e2e/council-r1.js                                    # CH+ direction, number+OK, last channel, Search overlay, reminders, exit focus
node test/e2e/council-r2.js [en|ar]                             # channel list over video, guide corner window, sleep timer, PIN, On TV search, Home rows, hover
SHOTS=/tmp/shots node test/e2e/council-r3.js [en|ar]            # profiles and Kids, channel numbers, favorites list, live pause/rewind, text size, screensaver, still watching, tips
node test/e2e/r4.js [en|ar]                                     # offline wait/recovery, switch source, stream info, subtitle look/timing, SRT, error box
SHOTS=/tmp/shots node test/e2e/r8.js [en|ar]                    # Health Center: sections, remote reach, refresh/clear, gzip guide, sanitized report
```

The server only serves files that existed when it started: after adding a fixture file, restart it
(`pkill -f "test/e2e/serve.js"; node test/e2e/serve.js /tmp/fx &`).
