# Mobile companion and device sync: feasibility (round 10)

_Written 2026-12-15. Nothing here was run on a TV: the platform statements come from vendor documentation and
forum answers (linked below) or are marked **UNVERIFIED**. No server, cloud piece or bridge was built._

## Short answer

> **Owner decision (2026-12-15): the phone companion targets Android only; iOS is not needed.** This removes
> the open Safari/iOS questions below from the critical path and makes an Android app the natural home for the
> "bridge" in option B (an Android app can listen on the LAN, which a TV web app cannot).
>
> **Update 2026-12-16: option B is being built** (owner approved, Android only). Part 1, done: the Android app
> and the shared protocol in `companion-android/` and the wire contract in
> [COMPANION-PROTOCOL.md](COMPANION-PROTOCOL.md). Part 2: the TV side in `js/`. See "What was built" below.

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

## What was built (option B, part 1: phone side and protocol)

What changed from the sketch below, and why:

- **The phone is the server.** The Android app listens (a WebSocket server, only while the user has
  listening on: a foreground service with a notification and a Stop action; never at boot), bound to its
  Wi-Fi IPv4 address. The TV connects out as a WebSocket client, which both TV platforms allow. The phone
  shows `IP:port`; the user types it on the TV once (the TV cannot discover the phone). No PC/NAS bridge and
  no page served to a phone browser: the phone app is the bridge.
- **Pairing:** the TV shows a 6-digit code (rotates every 2 minutes, single use) and the user types it on
  the phone. The code is never sent: six commit/reveal rounds, one per digit, authenticate an ephemeral
  X25519 key exchange, and the per-phone 256-bit token is derived from the X25519 secret. A passive
  observer can recover the (already used) code but not the token; an active attacker has a 10^-6 chance per
  attempt and attempts are limited (5 failures lock pairing for 60 s, persisted on the TV). Re-pairing
  rotates the token. X25519 in the shipped ES5 code costs about 1.3 ms per operation in Node 22 on a server
  CPU (an earlier scratch port measured 10 ms), two per pairing and none per message; TV cost **DEVICE
  VALIDATION REQUIRED**.
- **Every message** after pairing carries a per-direction counter (exactly +1, replays and reordering
  closed) and an HMAC-SHA256 over the session id, direction, counter, type and payload text.
- **Operations** (validated on both sides with exact schemas and size limits): remote keys from a fixed
  allowlist (no volume/power), text into the focused field (max 1,024; secret fields — passwords,
  subscription details, the TMDB key — are refused on the phone before sending and on the TV defensively,
  see below), search (max 100), play / favorites / My List by catalog id (the phone never sends
  URLs). TV to phone: screen, focused field type, now-playing name, Kids flag, and search results (id, kind,
  title, year). Never sources, URLs, logins, tokens, the PIN, the TMDB key, health data or history.
- **Profiles:** the phone acts on the TV's current profile; Kids rules apply; switching profile, sources and
  anything behind the PIN stay on the TV.
- **Not encrypted:** plain `ws://` on the LAN (no certificate a TV web app could check). Authenticated and
  replay-protected, but someone on the same Wi-Fi can read key presses, searches and typed text. So secret
  text is locked out entirely (2026-12-16, council security fix): the phone refuses to send text into a
  field the TV reports as `password`, and the TV refuses it defensively with `secret_blocked` — a
  confirmation after the text had crossed the network in clear was no protection. Real encryption is
  deferred until after the real-device gate, as a designed session-key scheme, not a rushed DIY layer.
  Logins: the protocol has no way to send provider logins (it follows the recommended "no" of owner
  action 7).
- **Phone listener hardening (review fixes):** the phone's WebSocket server gives every untrusted socket
  total deadlines (5 s for the HTTP upgrade request, 2 s once a close starts, 10 s per stuck write, a bounded
  write queue) and never writes under the protocol engine's lock, so a LAN host that never logs in, drips
  bytes or stops reading cannot freeze the engine or outlive Stop; Stop closes the listening socket first.
  The foreground service watches Wi-Fi / Ethernet (`ConnectivityManager.NetworkCallback`): a new address
  rebinds the server and updates the screen and notification; no LAN address stops the service and shows the
  no-Wi-Fi status. Every background task of the app catches its errors (a socket that fails mid-tap shows
  "not sent" instead of killing the app). A LAN host can still keep the phone busy by reconnecting (see
  COMPANION-PROTOCOL.md section 9, "Denial of service").
- Status: protocol and phone engine **IMPLEMENTED AND VERIFIED** on a JVM (unit tests, a real loopback
  WebSocket client, shared test vectors); the Android app **IMPLEMENTED — DEVICE VALIDATION REQUIRED** (not
  compiled where it was written: no Android SDK there; CI builds it). Details and limits:
  `companion-android/README.md`.

## What was built (option B, part 2: the TV side)

All in plain ES5 (Chromium 38 / 47), no library, no new dependency, no CSS custom properties:

- `js/core/companion.js` (`ITV.companion`): SHA-256, HMAC-SHA256 and X25519 in ES5; the strict JSON parser
  (null-prototype objects, duplicate keys and floats refused, depth 6, sizes from the protocol doc); the
  envelope, counters and MAC; the TV's pairing / resume state machine (`Session`) with every timer of
  COMPANION-PROTOCOL.md section 6; per-type rate buckets and the abuse close (4009); pairing data and the
  5-failure / 60 s lockout (`Data`, store key `companion`); the rotating code (`Codes`, 120 s, single use, made
  with `crypto.getRandomValues` and rejection sampling; with no secure random the TV refuses to pair, it never
  falls back to `Math.random`); LAN address checks (`parseAddress`: private, link-local and loopback IPv4 only,
  default port 8765); and `Ops`, which runs a phone operation through the app.
- `js/core/companion-link.js` (`ITV.companionLink.Link`): the WebSocket client (`ws://IP:port/itv/v1`,
  subprotocol `itv.v1`). Connect timeout 10 s; reconnect with backoff 2 s doubling to 60 s with jitter; no
  automatic reconnect after the close codes the protocol lists (bad pairing, revoked, version, lockout and
  the like); binary or oversized frames (over 16,384 characters) close the connection; idle 90 s and
  heartbeat 30 s (sent after 30 s without sending and after 30 s without hearing from the phone, so a TV user
  browsing does not end a healthy session). A `pair_locked` from the phone shows its retry time as a countdown
  and the TV offers a code again when it ends. It closes cleanly (1000) when the page is hidden (`visibilitychange`, webOS/Tizen
  lifecycle, `beforeunload`) and reconnects when shown; turning the setting off closes it and stops all timers.
  The X25519 key for a pairing is computed in slices on timers before the socket opens, so the UI never blocks.
- `js/ui/companion-ui.js` and Settings > **Phone companion** (en + ar, last section): on/off (off by default),
  the phone's address (an LTR prompt with an `ip` keyboard), status, the 6-digit code with a countdown while
  the TV waits for one (shown as an LTR isolate in Arabic), Pair a new phone, one row per paired phone (last
  seen; Remove asks first, Cancel focused) and a short security note. When a parental PIN is set, turning it
  on, changing the address, pairing and removing a phone ask for the PIN.
- **Stored per TV, not per profile:** one `companion` entry (TV id, address, up to 8 phones with name, token,
  dates; failure count and lock time). Switching profile keeps the pairing; the phone always acts on the
  TV's current profile. The code is never stored; tokens are never shown, logged or put in a toast.
- **What a phone can do** (all checked again on the TV): the allowlisted keys (`app.remoteKey`); text into the
  focused field (the search screen, a prompt, a focused input); search; play / favorite / My List by catalog
  id. Refused with a `res` code: everything while "Who's watching?", the profile editor or the welcome screen
  is up (`busy`); every key except BACK and HOME in Settings, Sources, Transfer codes and the Health Center
  (and the phone cannot open those screens: `app.go` and `requirePin` refuse while a phone is acting); keys
  and text while the PIN pad is up (`pin_required`); titles hidden on a Kids profile (`kids_blocked`) or
  behind the PIN (`pin_required`); unknown ids (`not_found`). A secret field — the TMDB key prompt, any
  prompt marked secret, the source form's password, username and M3U / EPG links (which commonly carry the
  login inside the link), all reported to the phone as `field: "password"` — answers `secret_blocked`,
  types nothing and toasts why on the TV; keys other than BACK are refused the same way there, so a secret
  cannot be spelled out on the TV keyboard. The source name, the server address, search and name prompts
  stay typeable from the phone.
- **What a phone receives:** screen name (from a fixed list), the focused field's kind, the playing title's
  name, the Kids flag, and search results (id, kind, title, year and a TMDB image path only when it matches
  the TMDB pattern). Titles are cleaned (control and bidi characters removed, URL-like text emptied, length
  capped) before they leave the TV. Never sources, URLs, logins, tokens, the PIN, the TMDB key, Health data
  or history.
- Measured (Node 22, this machine; a TV is far slower): X25519 about 1.3 ms per operation (two per pairing,
  none per message); HMAC of one message about 0.02 ms. TV cost **DEVICE VALIDATION REQUIRED**.
- Differences from the protocol doc: browsers only accept close codes 1000 and 3000-4999 from script, so the
  TV closes with 4000 where the doc says 1009 (message too big). Text on the LAN is not encrypted (see above).
- Status: **IMPLEMENTED AND VERIFIED** in Node (the protocol doc's vectors byte for byte, including the full
  pairing transcript; the connection logic with a fake WebSocket and timers) and in desktop Chromium against the JVM phone engine (`test/e2e/companion.js` en + ar);
  on webOS and Tizen **DEVICE VALIDATION REQUIRED** (TEST-MATRIX CP-1 to CP-10).

### Design sketch for B (as first written, before it was built)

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
