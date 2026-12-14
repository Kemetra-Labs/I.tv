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

## Xtream Codes compatible API
No official specification exists. Behaviour follows community documentation and client libraries
(e.g. https://pkg.go.dev/github.com/kludgarr/go.xtream-codes, https://uniplayer.net/docs/specs/catchup/).
Fields arrive as mixed strings and numbers; EPG titles from `get_short_epg` are base64 UTF-8.
