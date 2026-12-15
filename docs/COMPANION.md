# Mobile companion and device sync: feasibility (round 10)

_Written 2026-12-15. Nothing here was run on a TV: the platform statements come from vendor documentation and
forum answers (linked below) or are marked **UNVERIFIED**. No server, cloud piece or bridge was built._

## Short answer

> **Owner decision (2026-12-15): the phone companion targets Android only; iOS is not needed.** This removes
> the open Safari/iOS questions below from the critical path and makes an Android app the natural home for the
> "bridge" in option B (an Android app can listen on the LAN and do mDNS/NSD discovery, which a TV web app
> cannot). Nothing is built yet: the bridge/app itself still needs the owner's go-ahead.

- **Works today, with no network service:** the **transfer code** (Settings > Personal data > Create / Enter
  transfer code). It moves one profile's favorites, My List, collections, channel groups, progress and
  watched marks, own channel numbers and, when ticked, settings and viewing history between the owner's TVs
  and profiles. Never sources, logins, the PIN, the TMDB key or health data. Details at the end.
- **A phone talking to the TV directly is not something an I.tv web app can offer.** Neither platform gives
  a web app a listening socket, discovery (SSDP/DIAL/mDNS) is not reachable from a web page, and the TV
  suspends hidden web apps. The vendor routes (LG Connect SDK, Samsung Smart View SDK) need a native phone
  app and, on Samsung, a store-issued app id.
- **Recommended path, if the owner wants a live companion:** an optional **local bridge** (a small program on
  an **Android app** on the owner's phone, or a PC/NAS) that the TV connects **out** to over WebSocket, paired with a short code
  shown on the TV. The TV stays a client, which both platforms allow.
- **The one owner decision needed:** approve or decline building that local bridge (no cloud), and say
  whether a phone may ever send provider logins to the TV (recommended: no, or only as an explicit
  one-shot action confirmed on the TV with the PIN).

## What the platforms allow

| Question | LG webOS (web app) | Samsung Tizen (web app) | Evidence |
| --- | --- | --- | --- |
| Listen on a socket / run an HTTP server in the web app | No: the web platform has no server socket API | No: same | Web platform; no vendor API offered |
| Listen from a background service | webOS JS services run Node.js on the TV, but LG staff answer: "webOS TV cannot be used as a server. Please use it only as a client." Services also exit on a built-in 5-second timer unless an ActivityManager activity keeps them; Node is v0.12.2 on webOS 3.x/4.x | Tizen .NET / native service apps: **UNVERIFIED** (no answer found; likely partner-level privileges). The Tizen Sockets Extension gives WebAssembly apps TCP/UDP and lists `accept4()`; whether a retail TV app may accept LAN connections, and on which years, is **UNVERIFIED** | [LG forum](https://forum.webostv.developer.lge.com/t/open-http-server/9585), [JS service basics](https://webostv.developer.lge.com/develop/guides/js-service-basics), [JS service FAQ](https://webostv.developer.lge.com/develop/guides/js-service-faq), [Tizen Sockets Extension](https://developer.samsung.com/smarttv/develop/extension-libraries/webassembly/tizen-sockets-extension/tizen-sockets-extension.html) |
| Retail TV vs Developer Mode | Developer Mode allows side-loaded apps and services for testing; it is not something an owner's household should depend on (the session must be renewed periodically: **UNVERIFIED** detail) | Developer certificates are tied to the TV's DUID (see ledger "Tizen signing") | docs/LEDGER.md Blockers |
| WebSocket **client** to a LAN host | Yes (Chromium 38 has WebSocket) | Yes (W3C WebSocket guide for Tizen web apps) | [Tizen WebSocket guide](https://docs.tizen.org/application/web/guides/w3c/communication/websocket) |
| Discovery (SSDP / DIAL / mDNS) from the web app | Not available to web pages (no UDP) | Not available to web pages; Smart View SDK receivers do not need to discover: "you don't need to 'discover' TVs from your TV application" | [Smart View receiver apps](https://developer.samsung.com/tv/develop/extension-libraries/smart-view-sdk/receiver-apps) |
| Background lifecycle | Hidden apps are suspended; I.tv already flushes and stops on suspend (platform.lifecycle). A companion cannot reach a TV app that is not open | Same | app.js lifecycle; vendor app lifecycle docs |
| Vendor phone-to-TV route | **Connect SDK** (open source; native Android/iOS libraries; GitHub repos still updated in 2026). Discovery, pairing prompts and web-app messaging on current webOS: **UNVERIFIED** here | **Smart View SDK (MSF)**: TV web app loads `msf-2.0.x`, opens a channel by app id and receives messages; senders are Android, iOS or JavaScript in "any modern mobile web browser that supports websockets"; the full API needs the Samsung App Store-issued id; optional TLS via `setSecurityMode(true)`. Notes: "New Cloud TV app is not supported after '19", "DMP … is not supported after '21". How a browser sender finds the TV without a native app: **UNVERIFIED** | [Connect SDK guide](https://webostv.developer.lge.com/develop/guides/connect-sdk-guide), [ConnectSDK on GitHub](https://github.com/ConnectSDK), [Smart View sender apps](https://developer.samsung.com/tv/develop/extension-libraries/smart-view-sdk/sender-apps) |

### A phone **browser** talking to something on the LAN

- A page cannot open UDP, so it cannot discover the TV or a bridge; the user must type or scan an address.
- Chrome's Local Network Access rules: a public (internet) page reaching a private address needs a
  permission prompt and a secure context; `ws://` to a private IP literal or `.local` name from an `https://`
  page is exempt from mixed-content blocking, other `http://` requests need `targetAddressSpace`
  ([Chrome LNA guide](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access)).
  Safari/iOS behaviour: **UNVERIFIED**.
- The simplest working shape is therefore a page **served by the bridge itself** on the LAN (same origin,
  plain `http://<bridge-ip>:port`), not a public website.
- CORS: the TV app's origin is `file://` (webOS) or the widget origin (Tizen). A bridge must answer
  WebSocket upgrades from those origins (WebSocket is not subject to CORS; the bridge checks the token, not
  the Origin header).

## Options

| Option | Works on retail TVs? | Needs | Verdict |
| --- | --- | --- | --- |
| A. Transfer code (built) | Yes; no network | nothing | **IMPLEMENTED AND VERIFIED** in Node + desktop Chromium; typing on a TV remote **DEVICE VALIDATION REQUIRED** (see below) |
| B. TV connects out to a local bridge (an Android companion app; PC/NAS as an alternative) | Yes in principle (TV is a WebSocket client); **DEVICE VALIDATION REQUIRED** | a bridge program; owner approval | **Recommended** next step if a live companion is wanted |
| C. Cloud relay | Yes | a server, accounts, privacy policy, cost | Not recommended (breaks "no backend"; personal data leaves the home) |
| D. LG Connect SDK / Samsung Smart View SDK | Yes, per platform | a native Android app per vendor SDK; Samsung store app id; two TV code paths | Deferred: option B covers both TVs with one Android app |
| E. TV as a server | No on webOS retail (LG: client only); Tizen WebAssembly sockets **UNVERIFIED** | — | Not supported |

### Design sketch for B (not built)

- **Connection:** the TV opens `ws://<bridge>:<port>` only while I.tv is open and the owner has turned the
  companion on (Settings, off by default). The bridge address is typed once on the TV (or found because the
  bridge shows it). Reconnect with backoff; nothing runs in the background.
- **Pairing:** the TV shows a 6-digit code that rotates every 2 minutes and is single-use; the phone enters it
  on the bridge's page; 5 wrong tries lock pairing for a minute (the same rule as the PIN, which survives a
  restart). The bridge then holds a random per-phone token; the TV lists paired phones and can revoke each.
  No TLS on the LAN without certificates, so every message carries the token and a counter (replay guard).
- **What a phone may do:** search and send a title or channel to play, add or remove favorites / My List,
  remote keys, type text into the current text field (the real win: long URLs and searches). It never reads
  sources, logins, the PIN or the TMDB key.
- **Data ownership:** the TV is the owner of each profile's data. The phone sends operations ("add favorite
  X at time T"), never whole lists; the TV applies them with the transfer-code rules (union, newest time,
  watched wins over older progress). The phone pairs to one profile; a Kids profile accepts only operations
  that pass the Kids rules, and switching profile or adding sources from the phone needs the PIN on the TV.
- **Secrets:** IPTV credentials are never transferred automatically. If the owner wants "type the source on
  the phone", it should be a one-shot action that the TV shows in full (redacted) and confirms with the PIN,
  never stored on the bridge.

## The transfer code (what was built)

- Settings > Personal data > **Create transfer code**: tick what to include (counts shown; viewing history off
  by default; "Shorter code" only where the engine has CompressionStream). The code shows on its own screen in
  numbered lines of four-character groups; desktop browsers can also download it as a text file.
- Settings > Personal data > **Enter transfer code** (PIN first when one is set): type it on the on-screen
  keyboard (digits, the 22 letters a code body can hold and the i of `ITV1`; laid out left to right in Arabic
  too; `1TV1` is read as `ITV1`), a USB keyboard, or paste it in a desktop browser.
  The code is checked (version, checksum, size limits, the type of every field, reserved names such as
  `__proto__`), a preview lists the counts with a tick per part (settings and history unticked), and only
  then is it added to the **current** profile.
- Format: `ITV1` + `P` (plain) or `Z` (gzip) + 8-hex checksum + Crockford base32 of the compact JSON. Base32
  instead of base64 so the code is case-insensitive and has no 0/O or 1/I/L confusion when typed with a
  remote (about 20% longer). Full field list in `js/core/transfer.js`.
- Merge rules: favorites, My List and watched are unions keeping the newest time; progress per title keeps the
  newer one, a title watched at or after the progress time stays watched, an imported "watched" clears older
  progress; collections and channel groups merge by name when they share a title (or one is empty), otherwise
  the import is added as "Name (2)"; limits (20 lists, 500 titles each) hold; a channel already numbered here
  keeps its number and a number any channel here already shows (an own number or the provider's) is not given
  twice, while a swap made on the other TV comes across whole; settings only take values the Settings screens
  offer (other values are dropped); settings only when ticked, and hidden
  categories are only ever added; ids this TV's catalog does not have yet are kept (at most 1,000 per import).
  A Kids profile keeps only ids its Kids rules allow (unknown ids are dropped there) and never imports
  "Hide adult".
- Measured (Node 22, server CPU): 20 favorites + 10 My List → 873 characters plain / 373 gzip; a profile with
  100 favorites, 50 in My List, 100 watched, 200 progress entries and 5 collections → 27,671 plain / 5,570
  gzip; encode ≤ 7 ms, decode ≤ 6 ms, merge ≤ 2.2 ms at 1,000 favorites. A code over about 1,000 characters is
  slow to type with a remote; the screen says so and suggests fewer items or a USB keyboard.
- Limits: a compressed code needs DecompressionStream on the receiving TV (Chromium 80+, i.e. webOS 22+ /
  Tizen 2022+ engines, **DEVICE VALIDATION REQUIRED**); older TVs say "create the code with Shorter code
  turned off". Typing on a TV remote, the keyboard layout and the download button were exercised in desktop
  Chromium only; the download button is shown only in a desktop browser.

## Sources

- LG webOS TV: [JavaScript Service Basics](https://webostv.developer.lge.com/develop/guides/js-service-basics),
  [JavaScript Service FAQ](https://webostv.developer.lge.com/develop/guides/js-service-faq),
  [Forum: open a TCP port from a JS Service?](https://forum.webostv.developer.lge.com/t/open-http-server/9585),
  [Connect SDK Guide](https://webostv.developer.lge.com/develop/guides/connect-sdk-guide),
  [ConnectSDK on GitHub](https://github.com/ConnectSDK)
- Samsung Tizen: [Smart View SDK receiver apps](https://developer.samsung.com/tv/develop/extension-libraries/smart-view-sdk/receiver-apps),
  [Smart View SDK sender apps](https://developer.samsung.com/tv/develop/extension-libraries/smart-view-sdk/sender-apps),
  [Tizen Sockets Extension (WebAssembly)](https://developer.samsung.com/smarttv/develop/extension-libraries/webassembly/tizen-sockets-extension/tizen-sockets-extension.html),
  [Tizen WebSocket guide](https://docs.tizen.org/application/web/guides/w3c/communication/websocket)
- Browsers: [Chrome Local Network Access](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access)
