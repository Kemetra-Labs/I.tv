# Zezo T.V companion protocol, version 1

_Written 2026-12-16. This is the wire contract between the Android companion app (the **phone**,
`companion-android/`) and the TV app (the **TV**, `js/`). Both sides must be implementable from this page
alone. The Kotlin implementation is `companion-android/protocol`; the ES5 TV side is `js/core/companion.js`
and `js/core/companion-link.js`. Both are tested against the same vectors (`docs/COMPANION-PROTOCOL-VECTORS.json`)._

Status: the phone side is **IMPLEMENTED AND VERIFIED** on a plain JVM (unit tests plus a real loopback
WebSocket client). The TV side is **IMPLEMENTED AND VERIFIED** in Node (both vector transcripts byte for byte)
and in desktop Chromium against the JVM phone engine (`test/e2e/companion.js`, en and ar). Nothing here has
run on a phone or a TV: **DEVICE VALIDATION REQUIRED**.

## 1. Roles and transport

- The **phone listens**, the **TV connects**. A TV web app cannot listen on a socket (docs/COMPANION.md), so
  the phone runs a small WebSocket server while its Connect screen has listening turned on (a foreground
  service with a notification; never at boot).
- URL: `ws://<phone IPv4>:<port>/itv/v1`. Default port **8765**; when it is taken the phone tries the next
  nine ports and shows the one it got. The user types `IP:port` on the TV (a TV web app cannot discover
  the phone).
- WebSocket: RFC 6455, version 13, plain `ws://` (no TLS: there is no certificate a TV could check on a
  LAN). The TV MAY offer the subprotocol `itv.v1`; the phone echoes it when offered and refuses any other
  offered subprotocol (HTTP 400). Other paths get HTTP 404. Extensions (e.g. permessage-deflate) are never
  negotiated. The `Origin` header is not checked (the TV's origin is `file://` or a widget origin); the
  pairing token is what authenticates.
- Frames: text only. The phone closes with **1003** on binary data, **1002** on unmasked client frames,
  RSV bits, unknown opcodes, fragmented or >125-byte control frames, continuation errors or non-minimal
  lengths, **1007** on invalid UTF-8, **1009** when a message (after reassembly) exceeds **16,384 bytes**.
  Fragmented text messages and ping/pong are supported. The phone pings every 30 s.
- One TV at a time: a second WebSocket while a session is open is closed with **4007** (busy); more than two
  simultaneous TCP connections are dropped before the HTTP upgrade.

## 2. Envelope

Every WebSocket text message is one JSON object with exactly these keys (no others):

| Key | Type | Meaning |
| --- | --- | --- |
| `t` | string `^[a-z_]{1,16}$` | message type |
| `c` | integer 0 … 1,000,000,000 | 0 for handshake messages; the sender's counter (≥ 1) for authenticated messages |
| `p` | **string** (≤ 15,000 UTF-16 code units) | the payload, itself a JSON object serialised as text |
| `m` | string, 64 lowercase hex | HMAC-SHA256 (section 4); present if and only if `c` ≥ 1 |

- `p` is a string, not a nested object, so the MAC covers the exact bytes that were sent and neither side
  has to canonicalise JSON. Writers produce `p` with `JSON.stringify` rules (ES5) or the equivalent Kotlin
  writer (`Json.write`, tested to match `JSON.stringify` output, including raw non-ASCII characters).
- Readers are strict: invalid JSON, unknown envelope keys, **duplicate keys** (at any level), a non-string
  `p`, `p` that is not a JSON object, nesting deeper than **6** levels inside `p` (the payload object itself
  counts as level 1), a non-integer or negative `c`, uppercase MAC hex, a MAC on a handshake type or a
  missing MAC on `c` ≥ 1: close **4000**. `c` above 1,000,000,000: close **4002**. ES5 note:
  `JSON.parse` silently accepts duplicate keys, so the TV needs a duplicate-key check (or its own strict
  parser) to pass the reject vectors.
- Handshake types (`c` = 0, no `m`): `hello`, `pc`, `pt`, `pr`, `error`. Any other type with `c` = 0, or a
  handshake type with `c` ≥ 1, is close 4000.
- Integers are written without fraction or exponent. Strings anywhere in payloads must not contain C0/C1
  control characters, U+2028/U+2029, bidi embedding/override/isolate controls (U+202A–U+202E,
  U+2066–U+2069), U+FEFF or lone surrogates ("clean text").

## 3. Handshake

Identifiers: `tv` and `phone` ids are 32 lowercase hex (16 random bytes, created once per install). Nonces
`n` are 32 hex, fresh per connection. Names are clean text, 1–40 characters, not blank. Every hash input
below is an ASCII/UTF-8 string with fields joined by `|`, hashed as UTF-8; hex is lowercase.

Session id for every connection: `sid = first 32 hex of SHA-256("itv-sid-v1|" + nT + "|" + nP)`.

### 3.1 Version

Both hellos carry `"v": 1`. A phone that receives another `v` answers
`error {"code":"bad_version","max":1}` and closes **4008**. The `v` check comes before any other hello
check so a newer peer gets a clean answer.

### 3.2 Pairing (first time, or pairing again)

The TV shows a 6-digit code `d0 … d5` (uniform random, `000000`–`999999`). The user types it on the phone.

```
TV  -> hello {"v":1,"mode":"pair","tv":tvId,"name":tvName,"pk":pkT,"n":nT}
PH  -> hello {"v":1,"mode":"pair","tv":tvId,"phone":phoneId,"name":phoneName,"pk":pkP,"n":nP}
        (the phone waits here until the user types the code)
for i = 0 … 5:
  PH -> pc {"i":i,"c":Cp_i}            Cp_i = HMAC(rP_i, "itv-pair-v1|commit|P|" + i + "|" + d_i + "|" + h0)
  TV -> pt {"i":i,"c":Ct_i,"r":rT_i}   Ct_i = HMAC(rT_i, "itv-pair-v1|commit|T|" + i + "|" + d_i + "|" + h0)
        the phone checks Ct_i against its own digit d_i; on mismatch: error pair_failed, close 4004
  PH -> pr {"i":i,"r":rP_i}
        the TV checks Cp_i against its own digit d_i; on mismatch: error pair_failed, close 4004
both: shared = X25519(own secret, peer pk); all-zero shared (low-order key) -> pair_failed
      token  = HMAC-SHA256(key = shared, "itv-pair-v1|token|" + h0 + "|" + code)      (32 bytes)
TV  -> auth {} with c = 1 and MAC (section 4)
PH  -> verifies, stores {tvId, tvName, token}, answers auth {} with c = 1 and MAC
TV  -> verifies, stores {phoneId, phoneName, token}; the session is active
```

- `pkT`, `pkP`: X25519 public keys (RFC 7748), 64 hex, from fresh 32-byte secrets made for this pairing and
  erased afterwards.
- `h0 = SHA-256("itv-pair-v1|" + tvId + "|" + phoneId + "|" + pkT + "|" + pkP + "|" + nT + "|" + nP)`, 64 hex.
- `rP_i`, `rT_i`: fresh 16 random bytes each, written as 32 hex; the HMAC **key** is the 16 raw bytes; the
  message is the UTF-8 string shown. `d_i` is the digit character `'0'`–`'9'`.
- Order is strict: `pt` for round `i` only after `pc` for round `i`, `pr` only after `pt`, rounds in order.
  Anything else is close 4000. The phone reveals `rP_i` only after the TV proved digit `i`.
- The TV must check that the phone's hello echoes its own `tv` id. The TV's pair hello has no `phone` key
  (the phone closes 4000 if it has one).
- The `auth` exchange proves that both sides derived the same token (same code, no key substitution). A
  bad MAC on the first `auth` during pairing is a pairing failure (`pair_failed`, 4004), not 4001.
- Pairing again with a phone that is already paired replaces the stored token (token rotation); re-pairing
  is how a user rotates a token.

### 3.3 Resume (already paired)

```
TV  -> hello {"v":1,"mode":"resume","tv":tvId,"phone":phoneId,"name":tvName,"n":nT}
PH  -> hello {"v":1,"mode":"resume","tv":tvId,"phone":phoneId,"name":phoneName,"n":nP}
TV  -> auth {} with c = 1 and MAC using the stored token
PH  -> verifies, answers auth {} with c = 1 and MAC
```

- If the phone has no token for `tvId`, or `phone` is not its own id: `error {"code":"unknown_pairing"}`,
  close **4003**. A bad MAC on the TV's first `auth`: close **4003** too (the TV's token is not the one the
  phone holds, e.g. the phone forgot the TV and paired again elsewhere).
- The TV must check the phone's hello (`tv` is its own id, `phone` the id it asked for).

### 3.4 Handshake `error`

`error {"code": C, "retry"?: seconds 0–3600, "max"?: 1–1000}` with `c` = 0, from either side, followed by
a close by the sender:

| code | close | meaning |
| --- | --- | --- |
| `bad_message` | 4000 | malformed or unexpected handshake message |
| `unknown_pairing` | 4003 | resume refused: not paired (any more) |
| `pair_failed` | 4004 | a digit did not match, the key was low-order, or the pairing `auth` failed |
| `pair_locked` | 4005 | too many failures; `retry` = seconds left |
| `bad_version` | 4008 | unsupported `v`; `max` = highest supported |
| `busy` | 4007 | another TV is connected |
| `pair_expired` | 4011 | pairing took too long |

## 4. Authenticated messages, MAC and counters

```
macInput = "itv1|" + sid + "|" + dir + "|" + c + "|" + t + "|" + p
m        = lowercase hex of HMAC-SHA256(key = token (32 raw bytes), UTF-8(macInput))
```

- `dir` is `T` for TV-to-phone and `P` for phone-to-TV, so a message cannot be reflected back to its sender.
- `sid` binds every MAC to this connection (both nonces are fresh), so a recording of another session cannot
  be replayed into a new one.
- `c` is the decimal counter; `p` is the payload text exactly as sent.
- Counters: each direction starts at 1 (the `auth` message) and increases by **exactly 1** per message.
  A receiver accepts only `last + 1`; a repeat (replay), a lower value (reordering) or a gap: close
  **4002**. The MAC is checked first (with constant-time comparison); a bad MAC: close **4001**.
- Neither side sends anything authenticated before it has the token; the first authenticated type each way
  must be `auth`; a second `auth`, or any handshake type after authentication: close 4000.

## 5. Operations

Every payload is checked against an exact schema: required keys present with the right type, optional keys
typed, **no other keys**. Limits are in UTF-16 code units (JavaScript `length`).

### 5.1 Phone to TV

| `t` | payload | limits / rules | TV answer |
| --- | --- | --- | --- |
| `auth` | `{}` | first message only | — |
| `key` | `{"k": K}` | K in the allowlist below | `res` |
| `text` | `{"s": S, "submit"?: bool}` | S clean text, 0–1024; replaces the focused field's text; `submit` presses Enter/OK after it; never into a secret field (5.3) | `res` |
| `search` | `{"q": Q}` | Q clean text, 1–100, not blank | `res`, then `results` |
| `play` | `{"id": ID}` | catalog id (below) | `res` |
| `fav` | `{"id": ID, "on": bool}` | favorites add (`on:true`) / remove | `res` |
| `mylist` | `{"id": ID, "on": bool}` | My List add / remove | `res` |
| `get` | `{}` | ask for the TV state | `state` |
| `hb` | `{}` | **only** as the answer to the TV's `hb`; the phone never sends it on its own | none |

Remote keys (the logical names from `js/platform.js`, plus `HOME`): `UP DOWN LEFT RIGHT OK BACK HOME
PLAY_PAUSE PLAY PAUSE STOP FF RW NEXT PREV CH_UP CH_DOWN INFO GUIDE RED GREEN YELLOW BLUE D0 … D9`.
There is no volume, mute, power, input or exit key: the TV app cannot control them, so the phone does not
offer them. `HOME` means "go to the app's Home screen".

Catalog ids: 1–200 characters, clean text, no whitespace, quotes, `<`, `>`, backslash or backtick, never
containing `://`, and not a reserved object name (`__proto__`, `constructor`, `prototype`,
`hasOwnProperty`, `toString`, `valueOf`, `__defineGetter__`, `__defineSetter__`, `__lookupGetter__`,
`__lookupSetter__`). Same rule as `js/core/transfer.js`. The phone only sends ids the TV gave it (search
results) or that the user typed into the bridge test tool; **the phone never sends URLs**: the TV resolves
the id in its own catalog.

### 5.2 TV to phone

| `t` | payload | limits |
| --- | --- | --- |
| `auth` | `{}` | first message only |
| `state` | `{"screen": S, "field": F, "playing": P, "kids": bool}` | S in `home live guide movies series search mylist sports detail player settings profiles other`; F in `none text search number password`; P clean text 0–200 (the title or channel name now playing, `""` when nothing) |
| `results` | `{"q": Q, "items": [ {"id", "k", "title", "y"?, "img"?} … ]}` | Q 0–100; at most 30 items; `id` a catalog id, unique; `k` in `live movie series episode`; `title` clean text 1–200; `y` integer 1900–2100; `img` only `https://image.tmdb.org/t/p/w<2–3 digits>/<1–64 of [A-Za-z0-9_-]>.(jpg|png)`, ≤ 300 |
| `res` | `{"to": c, "ok": bool, "code"?: C}` | `to` = the counter of the phone message it answers; `code` required when `ok` is false and absent when true |
| `hb` | `{}` | sent by the TV after 30 s without sending anything, and after 30 s without hearing from the phone (repeated every 30 s while the phone stays silent, even when `state` messages are going out); the phone answers with `hb` |

The TV sends `state` right after authentication and whenever screen, focused field type, now-playing name or
profile type changes (at most 4 per second). **Never** in any TV message: stream or source URLs, provider
names or logins, usernames, passwords, tokens, the PIN, the TMDB key, health data, viewing history, profile
names or the list of profiles.

The phone drops (does not close on) TV messages of unknown type or with a bad schema, for forward
compatibility; the MAC and counter must still be valid.

### 5.3 `res` codes

| code | meaning |
| --- | --- |
| `bad_request` | schema or value refused |
| `unknown_op` | the TV does not know this type |
| `rate_limited` | over the rate limit (section 7) |
| `not_found` | id not in the TV's catalog |
| `kids_blocked` | refused by the Kids rules of the current profile |
| `pin_required` | needs the PIN: do it on the TV |
| `no_field` | `text` while no text field is focused |
| `secret_blocked` | `text` (or a key other than BACK) into a secret field: refused, nothing typed; type it with the TV remote |
| `confirm_on_tv` | legacy: an older TV asked its user to confirm secret text; current TVs never send it, phones keep the message for older TVs |
| `declined` | the TV user declined (or the confirmation timed out) |
| `busy` | the TV cannot do it right now (e.g. a modal dialog is open) |
| `unsupported` | not possible on this TV/platform |
| `failed` | anything else |

Secret text is refused, not confirmed. The link is signed, not encrypted, so a password typed on the phone
would cross the Wi-Fi in clear and a confirmation on the TV would come after it had already arrived. The
phone therefore refuses to send `text` while the TV's last `state` reports `field: "password"`, and the TV
refuses defensively with `secret_blocked` (and shows its user why) if such a message arrives anyway, for
example from an older phone or a stale state. Keys other than BACK are refused the same way while a secret
field is focused, so a secret cannot be spelled out letter by letter on the TV keyboard. Every operation
gets exactly one `res`.

### 5.4 TV-side rules (enforced by the TV, not checkable by the phone)

- The phone acts on the TV's **current profile**. It cannot switch profiles, add or edit sources, change
  settings or do anything behind the PIN (`pin_required`).
- On a Kids profile only operations that pass the Kids rules are accepted: `play`, `fav`, `mylist` of hidden,
  locked or not-allowed ids are `kids_blocked`; `search` results only contain items the profile may see.
- `fav` / `mylist` are applied as single operations with the transfer-code merge rules
  (`js/core/transfer.js`): the TV owns the data, the phone never sends lists.
- `text` never goes into a secret field (5.3). Secret means: a password input, a prompt marked secret (the
  TMDB key), and the subscription fields of the source form — the username and the M3U / EPG links, which
  commonly carry the username and password inside the link. The TV reports all of these to the phone as
  `field: "password"`. The source name, the server address, search, collection / group names, the transfer
  code and the companion address stay typeable; the PIN was already refused (`pin_required`).
- The TV never blocks its UI thread on the companion: all work happens in event handlers that return quickly.

## 6. Pairing rules and timers

| Rule | Where | Value |
| --- | --- | --- |
| Code shown on the TV | TV | 6 digits, rotates every **120 s**, and after **every** pairing attempt (success or failure): single use. The code that was shown when the first `pc` arrived is used for that attempt. |
| Wrong attempts | TV (persisted, survives restart) | **5** failures lock pairing for **60 s**; a hello in pair mode during the lock gets `pair_locked` with `retry` |
| Wrong attempts | phone (memory) | 5 failures lock the code field for 60 s; a code that failed is refused for 10 minutes (it may have leaked digits to whoever answered) |
| What counts as a failure | both | a digit mismatch, a failed pairing `auth`, a low-order key, a pairing that times out after the first `pc`, a connection lost during the rounds |
| hello timeout | phone | 10 s after the WebSocket opens (close 4010) |
| pairing total | phone | 180 s from the hello (the user types the code) (`pair_expired`, 4011) |
| pairing step | both | 30 s between round messages once rounds started (`pair_expired`, 4011) |
| auth timeout | phone | 10 s after the hello (resume) or the last `pr` (close 4010) |
| idle | phone | 90 s without any message (close 4006); the TV's 30 s `hb` keeps an idle session open |
| reconnect | TV | exponential backoff 2 s, 4 s, 8 s … capped at 60 s, with jitter; **no** automatic reconnect after 4003, 4004, 4005, 4008, 4011 (the user must act) |
| revoke | TV | removing a phone from the TV's list deletes its token; that phone's next resume fails (4003 from the TV side: the TV sends `error unknown_pairing`) |
| forget | phone | removing a TV on the phone deletes the token and closes an open session with 4003 |

## 7. Rate limits and sizes

Token buckets (burst, refill per second), per connection:

| Direction | Class | Types | Burst | Per second |
| --- | --- | --- | --- | --- |
| phone → TV (enforced by the TV; the phone stays under it) | key | `key` | 20 | 10 |
| | text | `text`, `search` | 3 | 1 |
| | act | `play`, `fav`, `mylist` | 5 | 1 |
| | misc | `get`, `hb`, anything else | 5 | 1 |
| TV → phone (enforced by the phone) | state | `state` | 10 | 4 |
| | results | `results` | 3 | 1 |
| | res | `res` | 40 | 20 |
| | misc | everything else | 5 | 1 |

Over the limit the TV answers `res rate_limited` (keys may simply be dropped); the phone drops TV messages.
More than 50 drops in 10 s on the TV, or more than 100 on the phone: close **4009**. A message counts
against the limits only after its MAC and counter were verified (unauthenticated garbage closes the
connection instead).

Phone WebSocket server deadlines (any LAN host can connect before it has proved anything): the whole HTTP
upgrade request must arrive within **5 s** of accept (one total deadline, not per byte); once a close starts
(either side, or a protocol error) the socket is closed at most **2 s** later whatever the peer sends; a single
frame write may block at most **10 s**, and at most 4 × 16,384 + 4,096 bytes may wait to be written, else the
socket is closed. Pings are answered only while nothing else waits to be written. Writes never happen under
the protocol engine's lock: they are queued for a per-connection writer thread. Stop closes the listening
socket first and directly.

## 8. Close codes

| Code | Name | Sent when |
| --- | --- | --- |
| 1000 | normal | user disconnects |
| 1001 | going away | the phone stops listening / the app closes |
| 1002 / 1003 / 1007 / 1009 | RFC 6455 | framing errors (section 1) |
| 4000 | bad_message | envelope or schema violation, unexpected message |
| 4001 | bad_mac | MAC check failed on an authenticated message |
| 4002 | bad_counter | replay, reordering, gap, out-of-range counter |
| 4003 | unknown_pairing | resume refused, phone forgot the TV, TV revoked the phone |
| 4004 | pair_failed | wrong code / failed pairing proof |
| 4005 | pair_locked | pairing locked after 5 failures |
| 4006 | idle | no traffic for 90 s |
| 4007 | busy | another TV is connected |
| 4008 | bad_version | protocol version not supported |
| 4009 | rate_abuse | flood after rate limiting |
| 4010 | handshake_timeout | no hello / no auth in time |
| 4011 | pair_expired | pairing took too long |

TV side (added with the TV implementation): browser script may only close with 1000 or 3000-4999, so when the
TV finds a frame too big or binary it closes with 4000 (bad_message), not 1009. A phone must treat both alike.

## 9. Security notes (honest limits)

- **What the pairing gives.** The rounds are a digit-by-digit commit/reveal (in the style of Bluetooth
  Secure Simple Pairing's passkey entry) that authenticates an ephemeral **X25519** key exchange with the
  code. The token is derived from the X25519 shared secret, so:
  - A **passive** observer of the pairing exchange learns the code (each round's reveal leaves 10
    candidates per digit) but **not** the token: computing it needs one of the two ephemeral X25519
    secrets. Learning the code is useless afterwards because it is single use. This is better than the
    minimum asked for (an observer cannot brute-force the token offline from the 10^6 codes).
  - An **active** attacker (a device on the LAN posing as the TV to the phone and/or as the phone to the
    TV) must commit to each digit before the honest side reveals it; one wrong digit aborts the attempt.
    Success probability is **10^-6 per attempt**, and attempts are limited (5 per minute on the TV,
    persisted; every attempt burns the code).
  - A passive observer of **later** traffic sees every operation in clear (no encryption: `ws://`). It
    cannot forge or replay messages without the token (HMAC, per-direction counters, per-connection `sid`).
  - Text typed into a TV field travels in clear on the LAN, so secret text is not typed from the phone at
    all: the phone refuses to send it into a field the TV reports as `password`, and the TV refuses it
    defensively (`secret_blocked`). What still crosses in clear is non-secret by construction: key presses,
    searches, names and the server address. A user who pastes a password into a non-secret field (say,
    Search) defeats this; the phone's keyboard screen says what the field is.
- **Why not more.** No TLS: the TV cannot verify a phone's self-signed certificate and a web app cannot pin
  one. No encryption of operation payloads yet: it would need a designed session-key scheme (AES/ChaCha in
  ES5 on the TV, test vectors, key rotation) rather than a rushed DIY layer, so it is deferred until after
  the real-device gate. Until then the boundary is enforced by refusal instead: content that is secret
  (passwords, subscription details, keys, the PIN) never enters the channel, and what remains (key presses,
  search words, catalog ids, names, the server address) is not secret. The pairing exchange is where the
  token is made, and that is protected.
- **Implementation limits.** X25519 is a TweetNaCl port on both sides (Kotlin and ES5), not a hardened
  library; the JVM and JavaScript give no hard constant-time guarantee. The ephemeral key exists for under
  three minutes during pairing. Android's own X25519 (`KeyAgreement "XDH"`) exists only from API 33 and
  the app supports API 26.
- **Denial of service.** Any device on the LAN can occupy the phone's connection slots (one session, two
  sockets) without knowing anything. The deadlines in section 7 bound how long each attempt holds a slot
  (5 s for a request head, 10 s for a hello, 2 s for a close, 10 s for a stuck write), but a host that keeps
  reconnecting can keep the phone busy for as long as it likes. If it says hello, the phone shows its TV name;
  if it never completes the handshake **the user sees nothing**, only that their TV cannot connect. The
  remedy is to press Stop (which always closes the listening socket) and find the device on the Wi-Fi. It
  never learns or changes anything.
- **Token storage.** The phone keeps tokens in app-private SharedPreferences (excluded from backup and
  device transfer); not wrapped with the Android Keystore (see `companion-android/README.md`). The TV keeps
  per-phone tokens in its local storage. A token never leaves either device except as HMAC outputs and is
  never logged, shown, exported or included in diagnostics.
- **Cost on the TV (measured, server CPU, not a TV).** One X25519 scalar multiplication: **0.72 ms** in the
  Kotlin implementation (JVM 21) and about **1.3 ms** in the shipped ES5 code (`js/core/companion.js`) under
  Node 22 (Intel Xeon 2.3 GHz; an earlier scratch port measured 10 ms). The TV does two per pairing (its public key and the shared secret) and none per message.
  On a TV CPU with Chromium 38/47 this is expected to be a few hundred ms per pairing:
  **DEVICE VALIDATION REQUIRED**. SHA-256/HMAC per message is small (≤ 16 KB input).

## 10. Test vectors

`docs/COMPANION-PROTOCOL-VECTORS.json` (UTF-8, lowercase hex). The Kotlin tests check that this file equals
what the implementation produces (`VectorsTest.fileMatchesThisImplementation`); regenerate it only on a
deliberate protocol change with `cd companion-android && gradle :protocol:test -Pitv.writeVectors=true`.

| Section | Contents | What an implementation must reproduce |
| --- | --- | --- |
| `sha256` | `"abc"` and an Arabic string | SHA-256 of the UTF-8 bytes |
| `hmac` | fixed token `000102…1f`, sid, dir, counter, type, payload | `macInput`, `mac` and the exact `wire` text |
| `pairing.inputs` | ids, names, both X25519 secrets (RFC 7748 section 6.1 keys), nonces, code `493027`, all twelve `r` values | `pkT`, `pkP`, `h0`, `sid`, `commitsT`, `commitsP`, `shared`, `token`, and every message of `pairing.messages` byte for byte, in order, ending with the first operation (`key OK`) and its `res` |
| `resume` | the token from the pairing, new nonces | `sid` and every message of `resume.messages` (hello, hello, auth, auth, the TV's `state` right after authentication (5.2), `search`, `res`, `results`) |
| `reject` | ten malformed envelopes | the close code each must cause on a receiver |
| `badMac` | a valid envelope with one MAC digit changed, in the resume session after the phone's counter 2 | close 4001 |

Example (from the file), token `000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f`,
sid `0123456789abcdef0123456789abcdef`, dir `P`, c `2`, t `key`, p `{"k":"OK"}`:

```
macInput = itv1|0123456789abcdef0123456789abcdef|P|2|key|{"k":"OK"}
mac      = cbc37ad27841c82513016b4cf5a194587bf3abb99a810e5bdbebc2e962560f5a
wire     = {"t":"key","c":2,"p":"{\"k\":\"OK\"}","m":"cbc37ad27841c82513016b4cf5a194587bf3abb99a810e5bdbebc2e962560f5a"}
```

Pairing with the fixed inputs: `h0 = 088d32e50a006f1d135657533456a00123eca495f207981a6b2e47f76ef4b562`,
`sid = 856c3afb7164d317322a3c0960efad5e`,
`shared = 4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742` (RFC 7748's shared secret),
`token = 52d98cdf34873d715384780a4922dba049605aecb11340451c5115e0e258bb15`.

## 11. Test bridge (scripted phone)

`companion-android/bridge-cli` is a JVM program that behaves like the phone app (same protocol code) for
the TV-side browser e2e test. It is never shipped.

```
cd companion-android
gradle :bridge-cli:installDist          # or ./gradlew; then:
bridge-cli/build/install/bridge-cli/bin/bridge-cli --port 8765 --code 123456 \
    --ops "key DOWN; await res; search news; await results; play s1:movie:7; await res; close"
# without --code the code is read as one line from stdin when the TV asks to pair
# --store FILE keeps the pairing so a second run resumes; --help lists everything
```

Non-ASCII text in `--ops` needs a UTF-8 locale (`LANG=C.UTF-8`); `--script` files are read as UTF-8 and
the JSON lines are always written as UTF-8. Checked here: `test/e2e/companion.js` runs the bridge against the
shipped ES5 TV code in desktop Chromium (en and ar): pairing with the code read from the screen, `key`, `text`,
`search`, `play`, `fav`, `mylist`, resume, Kids refusals, revoke. The e2e rebuilds the bridge (incremental
Gradle) on every run so it never talks to stale Kotlin code.

It prints one JSON object per line (`listening`, `phase`, `paired`, `pairFailed`, `sent`, `res`, `state`,
`results`, `closed`, `error`, `done`) and exits 0 when every step and `await` passed, 1 otherwise. It never
prints the token (the `--store` file does contain it: test use only).

## 12. Versioning

`v` is the only version field. Adding an optional payload key or a new message type that receivers may
ignore is **not** compatible under the strict schemas above (unknown keys are refused), so any change to
a payload or a new phone operation means `v: 2`. One deliberate exception inside v1: the `secret_blocked`
`res` code (5.3). An older phone drops a `res` whose code it does not know (forward compatibility, 5.2),
so the secret is still refused and the TV shows its user why; only the phone-side message needs the newer
app, which also refuses before sending. A phone may support several versions and answer with the
TV's; this version supports only 1. The TV keeps working without the companion: it is off by default and
optional.
