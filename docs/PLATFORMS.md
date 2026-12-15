# Platform reference (verified December 2026)

Facts the platform adapters rely on, with sources. "Unverified" means no primary source was found.

## LG webOS
- Manifest fields: https://webostv.developer.lge.com/develop/references/appinfo-json (id, title, type, main, icon 80×80, version required; largeIcon 130×130, resolution, disableBackHistoryAPI, handlesRelaunch optional).
- Back key 461 with `disableBackHistoryAPI: true`: https://webostv.developer.lge.com/develop/guides/back-button
- Color keys 403–406, Play 415, Pause 19, Stop 413, Rewind 412, FF 417: https://webostv.developer.lge.com/develop/guides/magic-remote. CH+/CH− (33/34) and digits (48–57) are community-documented only.
- Lifecycle: `visibilitychange` on background/foreground, `webOSRelaunch` when relaunched (needs `handlesRelaunch`, then `webOSSystem.activate()` / `PalmSystem.activate()`): https://webostv.developer.lge.com/develop/guides/app-lifecycle-management
- Native player supports HLS (v3 on webOS 1–3.5, v5 on 4.x, v7 on 5.0+); multi-audio partial on HLS v5; WebVTT multi-subtitles VOD only: https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm
- `video.audioTracks` reported working from webOS 3.0 (LG forum, not official docs). HLS in-manifest `textTracks`: unverified.
- Engines: webOS 3.x Chromium 38, 4.x 53, 5.x 68, 6.x 79, 22 → 87, 23 → 94, 24 → 108, 25 → 120: https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine
- CLI: `npm install -g @webos-tools/cli`; `ares-package`, `ares-install`, `ares-launch`: https://webostv.developer.lge.com/develop/tools/cli-dev-guide
- Developer Mode sessions expire unless extended; apps are removed after expiry. The official page gives no hour count.

## Samsung Tizen
- AVPlay API and call order (open → setListener → setDisplayRect → prepareAsync → play; stop → close): https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html and https://developer.samsung.com/tv/develop/guides/multimedia/media-playback/using-avplay
- Times in milliseconds; `setDisplayRect` always in 1920×1080 space; display modes LETTER_BOX / FULL_SCREEN / AUTO_ASPECT_RATIO; tracks via `getTotalTrackInfo` + `setSelectTrack`.
- Remote keys and registration (`tizen.tvinputdevice.registerKeyBatch`, privilege `tv.inputdevice`); Back is 10009; CH+/− 427/428: https://developer.samsung.com/smarttv/develop/guides/user-interaction/remote-control.html
- Exit with `tizen.application.getCurrentApplication().exit()`; Back on the home screen must show an exit confirmation: https://developer.samsung.com/smarttv/develop/guides/fundamentals/terminating-applications.html
- config.xml: https://developer.samsung.com/tv/develop/guides/fundamentals/configuring-tv-applications
- CLI (`tizen build-web`, `tizen package -t wgt -s <profile>`, `tizen install`, `tizen run`): https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/command-line-interface.html
- Every app must be signed with a Samsung author certificate and a distributor certificate that includes the TV's DUID: https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html
- Engines: 2017 Tizen 3.0 Chromium 47, 2018 → 56, 2019 → 63, 2020 → 69, 2021 → 76, 2022 → 85, 2023 → 94, 2024 → 108, 2025 → 120: https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html

## Playback reliability facts used in round 4
- AVPlay `onerror(AVPlayError)` names: PLAYER_ERROR_NONE, INVALID_PARAMETER, NO_SUCH_FILE, INVALID_OPERATION, SEEK_FAILED, INVALID_STATE, NOT_SUPPORTED_FILE, NOT_SUPPORTED_FORMAT, INVALID_URI, CONNECTION_FAILED, GENEREIC (sic): https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html (read 2026-12-14). I.tv maps NOT_SUPPORTED_* to "unsupported", INVALID_URI to "unavailable", the rest to "network". Whether TVs send the enum name or a number is **unverified**: only the string name is classified, anything else counts as network.
- AVPlay `getCurrentStreamInfo()` returns `{type, index, extra_info}`; VIDEO `extra_info` example in the same reference: `{fourCC:"H264","Width":"1920","Height":"1080","Bit_rate":" 477000"}`; the prose says height/width/fourCC (lower case), so both spellings are read. Callable in READY/PLAYING/PAUSED.
- AVPlay `setSubtitlePosition(ms)`: "Adjusts external subtitle synchronization", PLAYING/PAUSED only (same reference). I.tv adds no external subtitles on Tizen, so subtitle timing is **not offered** there.
- AVPlay `setExternalSubtitlePath(path)`: absolute local paths only (same reference). External subtitles on Tizen stay DEFERRED.
- No audio delay / lip-sync method in the AVPlay reference, and none in HTMLMediaElement: audio sync controls are NOT SUPPORTED.
- HTML5 `MediaError.code` 1–4, `readyState` 0–4, `networkState` 0–3 (WHATWG HTML media elements). Chromium reports refused connections and HTTP 403/404 as code 4 (MEDIA_ERR_SRC_NOT_SUPPORTED) before metadata: observed in desktop Chromium; on webOS **unverified**.
- `TextTrackCue.startTime` / `endTime` are writable and `VTTCue.line` positions a cue (WHATWG / W3C WebVTT); `::cue` styling exists from Chrome 26 (MDN). Whether webOS exposes cues of in-manifest HLS subtitles to script: **unverified**; the timing control only appears when cues are reachable.
- `navigator.onLine` and `online` / `offline` events: standard (WHATWG). That webOS 3+ and Tizen 2017+ fire them on cable / Wi-Fi loss is **unverified** (TEST-MATRIX R4-3). `false` is trusted; `true` only means an interface is up.
- `canPlayType` answers (Settings > About) describe the HTML5 pipeline. On Tizen I.tv plays through AVPlay, whose formats are not queryable this way.

## Facts used in round 8 (Health Center, compressed guides)
- `DecompressionStream('gzip')` ships in Chromium 80 (MDN compatibility table). By the engine lists above, that is webOS 22+ (Chromium 87) and Tizen 2022+ (Chromium 85); webOS 3.x–6.x and Tizen 2017–2021 have no built-in gzip decoder for script, so `.xml.gz` guides are skipped there and the Health Center says so. The detection checks the APIs themselves, not version numbers; whether a given TV firmware exposes the API is **unverified**.
- The gzip path also needs `Response` with a readable `body` and `ReadableStream.pipeThrough` (Chromium 59+), `TextDecoder` (Chromium 38+) and XHR `responseType = 'arraybuffer'` (Chromium 10+). A server that sends `Content-Encoding: gzip` is decompressed by the engine itself; those bytes are used as plain text.
- `navigator.storage.estimate()` ships in Chromium 61 (MDN). Older engines get an approximation (I.tv's localStorage bytes plus a sampled size of the saved catalog and guide), labelled as an estimate. What TV engines report as quota is **unverified**.
- `performance.timing.navigationStart` (Navigation Timing level 1) exists in Chromium 38+; the "App files loaded" timing uses it when present.

## Xtream Codes compatible API
No official specification exists. Behaviour follows community documentation and client libraries
(e.g. https://pkg.go.dev/github.com/kludgarr/go.xtream-codes, https://uniplayer.net/docs/specs/catchup/).
Fields arrive as mixed strings and numbers; EPG titles from `get_short_epg` are base64 UTF-8.
