# Zezo T.V companion (Android)

An optional Android phone app that works as a remote control and keyboard for the Zezo T.V (I.tv) TV app on
LG webOS and Samsung Tizen TVs, on the same Wi-Fi. Android only (owner decision: no iOS).

- **Connect:** start listening, read the phone's `IP:port` and type it once on the TV (Settings > Phone
  companion, built in part 2); type the 6-digit code the TV shows. Stop listening at any time.
- **No TV connected:** Remote, Keyboard and Search say so and tapping that line goes back to Connect.
- **Remote:** holding an arrow, channel or fast-forward/rewind key repeats it (about 6 a second, under the TV's limit); the screen stays on while the remote is open. Keys: arrows, OK, Back, Home, Info, Guide, play/pause, stop, fast-forward, rewind, previous/next,
  channel up/down, the four colour keys and digits 0–9. There is no volume, mute or power
  key: the TV app cannot control them, so the phone does not show them.
- **Keyboard:** type into the text field focused on the TV (replaces its text; "Send and Enter" submits).
  A password or subscription field is never filled from the phone (the link is not encrypted): the app
  refuses before sending, the TV refuses defensively, and both say to type it with the TV remote.
- **Search:** search the TV's catalog for its current profile; tap a result to play it on the TV; touch and
  hold for favorites / My List add or remove. Posters are not loaded (the app makes no internet requests).
- **Paired TVs:** list and forget TVs. The TV keeps its own list of phones and can revoke each.

The wire protocol is in [docs/COMPANION-PROTOCOL.md](../docs/COMPANION-PROTOCOL.md); the design decision in
[docs/COMPANION.md](../docs/COMPANION.md).

> **Status.** The protocol, pairing, crypto, validation, rate limits and WebSocket server are tested on a
> plain JVM here (`:protocol`, `:logic`, `:bridge-cli`). The Android app module (`:app`) was **written but
> never compiled in the container that wrote it** (no Android SDK could be installed there); CI is the first
> place it is built. Everything on a real phone or TV is **DEVICE VALIDATION REQUIRED**.

## Layout

| Module | What | Builds without the Android SDK |
| --- | --- | --- |
| `protocol/` | Pure Kotlin/JVM: envelope, strict JSON, schemas, HMAC/SHA-256, X25519, pairing, counters, rate limits, a minimal RFC 6455 WebSocket server on `java.net.ServerSocket`, the phone engine. No third-party runtime dependency. Test fixture `TvRef`: an independent reference TV peer. | yes |
| `logic/` | Pure Kotlin/JVM app logic: the view state the screens observe, input rules (Arabic-Indic digits in the code field, text clean-up), the paired-TV storage codec, LAN address choice; plus resource checks of `app/src/main/res` (English/Arabic string parity, every referenced string/id/style exists, the remote's key tags, manifest permissions). | yes |
| `bridge-cli/` | A scripted phone for tests (part 2's TV-side browser e2e test). Never shipped. | yes |
| `app/` | The Android app: plain framework Views, a foreground service, SharedPreferences. | **no** (included only when an SDK is found) |

`settings.gradle.kts` includes `:app` only when an Android SDK is present (`sdk.dir` in
`local.properties`, or `ANDROID_HOME` / `ANDROID_SDK_ROOT`), so the JVM modules build and test anywhere.

## Build

Requirements: JDK 17 or 21. For the app: Android SDK with platform `android-36` and build-tools 36.

```sh
cd companion-android
./gradlew :protocol:test :logic:test :bridge-cli:test        # JVM tests, no Android SDK needed
./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug   # needs the Android SDK
# APK: app/build/outputs/apk/debug/app-debug.apk
```

Or open `companion-android/` in Android Studio (it writes `local.properties` with `sdk.dir`) and run the
`app` configuration.

Install on a phone (Developer options > USB debugging on):

```sh
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

CI: `.github/workflows/companion-android.yml` runs the JVM tests, the app's unit tests, lint and
`assembleDebug` on every pull request that touches `companion-android/`, and uploads the debug APK as the
`zezo-tv-companion-debug-apk` artifact. It needs no secrets.

### Release build (owner step)

There is no signing key in this repository and there must never be one. The debug APK is signed with the
build machine's throwaway debug key. For a release: create a keystore yourself (`keytool -genkeypair ...`),
keep it and its passwords outside the repository, add a `signingConfigs` block that reads them from
environment variables or `~/.gradle/gradle.properties`, then `./gradlew :app:assembleRelease`. Store
publishing (Play Console, privacy form) is also an owner step.

### Test bridge

```sh
./gradlew :bridge-cli:installDist
bridge-cli/build/install/bridge-cli/bin/bridge-cli --help
bridge-cli/build/install/bridge-cli/bin/bridge-cli --port 8765 --code 123456 --script ops.txt
```

It listens on 127.0.0.1 by default, pairs (code from `--code` or one line of stdin) or resumes
(`--store FILE`), runs the script and prints JSON lines. Non-ASCII text in `--ops` needs a UTF-8 locale
(`LANG=C.UTF-8`); `--script` files are always read as UTF-8. See docs/COMPANION-PROTOCOL.md section 11.

## Versions (checked 2026-12-15/16)

| Item | Version | Why |
| --- | --- | --- |
| Gradle wrapper | 8.14.3 | the version available to this project's tooling; AGP 9.x needs Gradle 9.1+ |
| Android Gradle plugin | 8.13.2 | newest AGP line that runs on Gradle 8.14 (AGP 8.13 needs Gradle 8.13+; supports up to API 36.1); 8.13.2's R8 supports Kotlin 2.3 ([release notes](https://developer.android.com/build/releases/agp-8-13-0-release-notes)) |
| Kotlin | 2.3.21 | newest Kotlin line that AGP 8.13.2's R8 is documented to support (Kotlin 2.4/2.5 exist but are not listed for this R8) |
| compileSdk / targetSdk | 36 | the highest API level AGP 8.13 supports; API 37 needs AGP 9.4+ and Gradle 9.6+ (AGP 9.4 release notes: maximum API level 37, minimum Gradle 9.6.0; checked 2026-12-16; same figure in `app/build.gradle.kts`) |
| minSdk | 26 | as required |
| JVM bytecode | 17 | accepted by D8 and by CI's JDK |

Upgrading to AGP 9.x (and compileSdk 37) means a Gradle 9 wrapper and AGP's built-in Kotlin (drop the
`org.jetbrains.kotlin.android` plugin from `:app`). That is a deliberate later step.

## Dependencies and justification

"New dependencies require a documented justification and compatibility review."

| Dependency | Scope | Justification | Compatibility review |
| --- | --- | --- | --- |
| Kotlin standard library (`org.jetbrains.kotlin:kotlin-stdlib`, via the Kotlin plugin) | runtime (app, protocol) | The code is Kotlin; the stdlib is the only runtime library. | Apache-2.0; Android API 26+; ships in the APK (~1 MB before R8 shrinking). |
| Kotlin Gradle plugin 2.3.21 | build only | Compiles Kotlin. | See "Versions". |
| Android Gradle plugin 8.13.2 | build only | Builds the APK. | See "Versions". Resolved from Google's Maven repository, restricted to `com.android*`, `androidx*`, `com.google*` groups in `settings.gradle.kts`. |
| `kotlin-test-junit` (+ JUnit 4.13) | tests only | Unit tests on the JVM and as Android local tests. | Never in the APK. |

Not used, on purpose:

- **No AndroidX / Jetpack, no Compose, no Material Components.** Five small screens of buttons, a text
  field and a list are easy in plain framework Views (`Activity`, `LinearLayout`, `ListView`), which exist
  on every API level from 26. Compose would add the Compose compiler, runtime, UI, foundation and material
  libraries (several MB and a version matrix tied to Kotlin), for no feature this app needs. Fewer
  dependencies means fewer updates and a smaller attack surface.
- **No WebSocket/HTTP library** (OkHttp, Ktor, Java-WebSocket): the phone must be a WebSocket *server*; the
  ~350-line RFC 6455 subset in `protocol/WsServer.kt` is fully tested, including hostile framing.
- **No JSON library**: a strict ~200-line parser (duplicate keys, depth, size, lone surrogates refused) that
  the protocol needs anyway.
- **No crypto library**: SHA-256, HMAC and `SecureRandom` come from the platform; X25519 is a ~120-line
  TweetNaCl port because Android's own X25519 needs API 33 (verified against RFC 7748 and the JDK's XDH).
- **No analytics, ads, crash reporting, cloud or Firebase.**

## Permissions

| Permission | Why |
| --- | --- |
| `INTERNET` | open the listening socket on the LAN (no internet host is ever contacted) |
| `ACCESS_NETWORK_STATE` | find the Wi-Fi network and its IPv4 address to listen on |
| `ACCESS_WIFI_STATE` | tell "Wi-Fi is off" apart from "not on Wi-Fi" in the message shown |
| `FOREGROUND_SERVICE` | keep listening while the screen is off, with a persistent notification and a Stop action |
| `FOREGROUND_SERVICE_CONNECTED_DEVICE` | Android 14+ requires a type for foreground services; `connectedDevice` (interacting with an external device, the TV, over the network) is the matching type |
| `CHANGE_NETWORK_STATE` | Android 14+ requires one permission from a fixed list for the `connectedDevice` type; for a device reached over the network this is the normal (install-time) one. The app never changes network state. |
| `POST_NOTIFICATIONS` | Android 13+: show the "listening" notification (asked for when the user starts listening; listening still works if refused) |

No location, no Bluetooth, no contacts, no boot receiver: the service only runs while the user has listening
on, and stops when they press Stop (in the app or the notification).

## Privacy

- The app talks only to the TV that connects to it on the local network. No servers, no analytics, no ads,
  no crash reporting, no accounts.
- It stores, in its private app storage: a random phone id, and for each paired TV its id, name, pairing
  token and dates. Excluded from Android backup and device-to-device transfer. Uninstalling deletes it.
- It never receives stream URLs, provider names, logins, passwords, the TV's PIN, the TMDB key, health data or
  viewing history: the protocol has no field for them. It shows what the TV is playing (a title or channel
  name), the current screen, the focused field type and search results (titles, years, ids).
- Traffic on the LAN is **not encrypted** (plain `ws://`): it is authenticated (HMAC) and replay-protected,
  so nobody else on the Wi-Fi can send commands, but someone on the same Wi-Fi can see key presses, search
  words and typed text. Passwords and subscription details cannot be typed from the phone at all: the app
  refuses to send them into a secret field and the TV refuses them too, until the link is encrypted.

## Limits and honest status

- **DEVICE VALIDATION REQUIRED:** the whole app on real phones (Android 8 to 16), the foreground service
  rules on Android 14+, notification permission on 13+, edge-to-edge on 15+, Arabic/RTL layout, the Wi-Fi
  address choice on phones with several networks, and every interaction with a real TV.
- The TV side (settings screen, address entry, pairing code, paired-phone list, applying operations) is part
  2, in `js/`.
- The TV must reach the phone: networks with client isolation (guest Wi-Fi, some mesh/hotel networks) block
  it. The phone's address can change when it reconnects to Wi-Fi: while listening, the service watches Wi-Fi /
  Ethernet (`ConnectivityManager.NetworkCallback`) and listens again on the new address (the screen and the
  notification follow); with no LAN address left it stops and shows the no-Wi-Fi status. DEVICE VALIDATION
  REQUIRED.
- A device on the LAN can keep the phone busy (it holds the connection slots by reconnecting); each attempt is
  bounded by the server's deadlines and Stop always closes the listening socket (see
  docs/COMPANION-PROTOCOL.md sections 7 and 9).
- Tokens are stored in app-private SharedPreferences, not wrapped by the Android Keystore. A rooted phone or
  a full-disk forensic copy can read them; the damage is limited to sending remote-control operations to
  that TV while it is on the same LAN, and the TV can revoke the phone.
- Only one TV is connected at a time.
- X25519 is a TweetNaCl port, not a hardened library (see the protocol's security notes).
- No mDNS/NSD advertisement: the TV cannot discover the phone anyway (a TV web app has no UDP), so the user
  types the address once.
