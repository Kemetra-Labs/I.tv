# I.tv experiments: feasibility (round 11, 2026-12-15)

Feasibility first, then only small, safe builds. Everything here was checked against vendor documentation and
vendor forums where the container could reach them (2026-12-15). Nothing in this file was observed on a TV.
Statements marked **UNVERIFIED** are inferences or come from non-staff posts.

Status words (the seven used in every doc, see docs/LEDGER.md "Status words"): **IMPLEMENTED AND VERIFIED** (with
where it was verified), **IMPLEMENTED** (built, not verified beyond review), **PARTIALLY IMPLEMENTED**, **EXPERIMENTAL**
(shipped behind a setting, off by default), **DEFERRED** (possible, not worth it now), **NOT SUPPORTED** (the platform
does not allow it for this app) and **BLOCKED**; **DEVICE VALIDATION REQUIRED** marks what no TV has confirmed yet.

| # | Experiment | Verdict |
| --- | --- | --- |
| 1 | MultiView (picture-in-picture, two channels, sports multi-screen, separate audio) | **NOT SUPPORTED** on webOS; **DEFERRED** on Tizen (DEVICE VALIDATION REQUIRED, second provider connection) |
| 2 | Recording / local timeshift | **NOT SUPPORTED** (webOS); **DEFERRED** (Tizen, would need a new privilege and USB); provider archive stays the route |
| 3 | Voice search | **EXPERIMENTAL** since 2026-12-16: a Web Speech API route behind Settings > Experimental (off by default, key hidden where the engine offers no recognition); webOS system voice still **NOT SUPPORTED** in I.tv Search (native text fields only, hidden-field route UNVERIFIED and not built); Tizen VoiceInteraction **DEFERRED** (needs a manifest privilege, owner action) |
| 4 | Advanced accessibility | **IMPLEMENTED AND VERIFIED** in Node + desktop Chromium: Reduce motion, spoken focus (live region), dialog roles, focus kept after background updates, webOS `supportsAudioGuidance`; screen-reader behaviour on TVs DEVICE VALIDATION REQUIRED |
| 5 | "Surprise me" | **DEFERRED**: the pick is trivial, a place for the button is not (see below) |

No Settings > Experimental section was added: nothing was built behind an experimental flag this round.
(Update 2026-12-16: the section now exists and holds the voice-search experiment below.)

---

## 1. MultiView

**Practical value.** Real for sports (two matches at once) and for "keep an eye on the news". Lower for a
personal IPTV app than for a broadcaster's, because of the provider limit below.

**Feasibility evidence.**

- **LG webOS: two `<video>` elements are not supported.** LG's FAQ "Can I use two video tags at the same
  time?" says webOS TV does not officially support it: only one media item, audio or video, plays at a time; a
  `<video>` and an `<audio>` cannot be combined either (Web Audio can layer short effects).
  https://webostv.developer.lge.com/faq/can-i-use-two-video-tags-at-the-same-time ,
  https://webostv.developer.lge.com/develop/guides/multi-sound-playback ("If you declare one or more audio
  elements in your app, sounds are not played at the same time"). Forum threads on dual playback
  (https://forum.webostv.developer.lge.com/t/multiple-video-tags-to-simultaneously-play-video-content/2947,
  https://forum.webostv.developer.lge.com/t/how-to-achieve-simultaneous-dual-video-playback-dash-hls-on-webos/28170)
  describe the same wall. LG's own multi-view (two inputs side by side) is a system feature, not an app API.
- **Samsung Tizen:** AVPlay is one player per `<object>`; `webapis.avplaystore.getPlayer()` (AVPlayStore, "Since
  2.3", TV/HTV/Signage) creates player instances, "Up to 4 player instances can exist simultaneously", and a 5th
  or low memory throws `QUOTA_EXCEEDED_ERR`. The documented use is **pre-buffering the next item for seamless
  playback**, not showing two videos at once.
  https://developer.samsung.com/tv/develop/api-references/samsung-product-api-references/avplaystore-api
  The AVPlay reference lists an `IN_APP_MULTIVIEW` streaming property ("select the Scaler type, by default MAIN
  Scaler") since Tizen 7.0 (2023 TVs).
  https://developer.samsung.com/tv/develop/api-references/samsung-product-api-references/avplay-api
  Whether two AVPlayStore players can *render* at once on a given panel (two hardware decoders, two scalers) is
  **UNVERIFIED**: the docs do not say, and a developer asking exactly this got no answer
  (https://forum.developer.samsung.com/t/can-we-play-2-or-more-videos-in-tizen-avplay-api/25658). Tizen 2017-2022
  TVs (our minimum is 2017) do not have the 7.0 property at all.
- **Provider limit (both platforms).** A second stream is a **second provider connection**. Most IPTV
  subscriptions allow one; Xtream reports it as `max_connections` (I.tv already reads `user_info`). With one
  allowed, the second stream either fails or the provider drops the first: the viewer loses the main picture.
  This alone breaks the "single-player, single-provider-connection" principle of the app.

**Resource cost.** Two hardware video decoders (TV SoCs commonly have one main decoder plus a lower-resolution
one; per-model, UNVERIFIED), twice the bandwidth (an HD IPTV stream is typically 4-8 Mbit/s), about double the
media buffer memory, and on Tizen a second scaler. On webOS the second element would at best fail to start and
at worst disturb the first.

**Safe fallback.** The app already has the cheap alternatives that use one connection: the guide's corner
window over the current channel, the channel list over video, the Sports on now row, and programme reminders.

**Platform compatibility.** webOS: none (vendor says unsupported). Tizen: maybe on 2023+ models via AVPlayStore +
IN_APP_MULTIVIEW, DEVICE VALIDATION REQUIRED; never on the 2017-2022 models we support.

**Verdict.** **NOT SUPPORTED** on webOS (vendor statement; building the "HTML5 second video" path would be
showing a control that cannot work). **DEFERRED** on Tizen: possible only on newer models, needs a TV to
validate, and a provider account with at least two connections. If it is ever built: Tizen 7.0+ only, shown
only when `user_info.max_connections >= 2`, off by default under Settings > Experimental, with the second player
created from AVPlayStore, destroyed on Back/suspend, and an automatic fall back to single view on any error.
Nothing was built.

## 2. Recording / local timeshift

**Practical value.** High in principle; in practice the provider's archive (catch-up) already gives "watch from
start" and pause/rewind on channels that have it, which I.tv supports (Xtream since round 3, M3U catch-up
templates since round 7).

**Feasibility evidence.**

- **webOS: web apps cannot write files to TV storage or USB.** LG (forum, 2025-09-04): "For security reasons,
  apps cannot access USB"; files "can only be accessed within the app package"; "downloading files in a web app
  to a TV device is not supported."
  https://forum.webostv.developer.lge.com/t/webos-internal-storage-and-usb/27902
  What remains is IndexedDB / localStorage, which are quota-limited and not meant for hours of video (an HD hour
  is 2-4 GB). Capturing would also need MediaRecorder on a decoded HLS/TS stream, which the TV's hardware path
  does not expose (UNVERIFIED for each model; LG's media pipeline is not MSE for native HLS).
- **Tizen: possible in principle with a privilege.** `tizen.filesystem` can write to `removable_*` USB storage
  with `http://tizen.org/privilege/filesystem.read` / `filesystem.write` declared in `config.xml`.
  https://developer.samsung.com/tv/develop/guides/data-handling/handling-usb-storages ,
  https://developer.samsung.com/smarttv/develop/faq/data-and-file-handling.html (Q7). The app would then have
  to fetch the stream itself and write the segments (XHR to IPTV hosts, CORS dependent) **while also playing
  it**: that is a second provider connection again, and the recorded file could only be played back through
  AVPlay from a local path. No storage limits are documented (UNVERIFIED).
- **Legal.** Recording provider streams may breach the provider's terms; the provider archive is the legitimate
  route.

**Resource cost.** Bandwidth x2 while watching and recording, sustained USB writes, a second connection, CPU for
segment handling on a TV CPU.

**Safe fallback.** Provider archive: Watch from start / pause / rewind on channels with catch-up (already built).

**Verdict.** **NOT SUPPORTED** on webOS. **DEFERRED** on Tizen (new privilege = owner action, second connection,
legal doubt). Not built, not simulated.

## 3. Voice search

**Feasibility evidence.**

- **webOS.** LG (forum replies, 2025-10-13 and 2026-03-12, narae0.kim): "webOS TV supports voice input by
  default": when the user presses the voice button on the virtual keyboard or the Magic Remote, "the TV processes
  your voice and returns the value to the text input area ... no additional implementation is required."
  https://forum.webostv.developer.lge.com/t/voice-search-button/27940 ,
  https://forum.webostv.developer.lge.com/t/how-to-access-microphone-input-and-voice-recognition-on-webos-tv/28117
  There is no documented web-app API to receive a voice query or open the voice UI from the app (the second
  thread's non-staff reply: "direct access to the microphone input from the remote is not available in a web
  app"). Note for I.tv: our Search uses the app's own on-screen keyboard (a `div`), not an `<input>`, so the
  system voice text has no field to land in on the Search screen. Whether a hidden `<input>` focused while the
  Search keyboard is open would receive it is **UNVERIFIED** and was not built (it would also bring up the TV's
  own keyboard on some models).
- **Tizen.** `webapis.voiceinteraction` (VoiceInteraction API, since Tizen 6.0 = 2021 TVs; title selection and
  content context since 6.5) lets Bixby or another assistant drive navigation, search, selection and media
  control. It needs the privilege `http://developer.samsung.com/privilege/voicecontrol` (level Public) declared
  in the manifest: "If they are not declared, all usage of these APIs are blocked, and security exceptions are
  thrown." https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/voiceinteraction-api.html
  Our oldest supported Tizen (2017, 3.0) does not have it.

**Resource cost.** None at runtime; the cost is a manifest change and a TV to test on.

**Safe fallback.** The on-screen keyboard (EN/AR layouts), USB keyboards, and on webOS the system voice button
where a native text field has focus (e.g. the source forms).

**Verdict.** webOS: **NOT SUPPORTED** for I.tv Search (no app API; the system voice reaches native text fields
only, such as the source forms, and Search has none). The hidden-`<input>` route stays **DEFERRED** until it can
be tried on a TV. Tizen: **DEFERRED**: adding the voicecontrol
privilege to `tizen/config.xml` is an owner decision (it changes what the package asks for), the API exists only
on 2021+ TVs, and it cannot be validated without one.

**Update 2026-12-16: EXPERIMENTAL Web Speech route built.** `js/core/voice.js` feature-detects
`SpeechRecognition` / `webkitSpeechRecognition` and nothing more. Behind Settings > Experimental > Voice
search (off by default), the Search keyboard grows a Voice key only where that constructor exists; where it
does not — expected on webOS and Tizen, whose engines are not documented to expose it — the key stays hidden
and Search is unchanged. One press runs one short recognition in the interface language (Arabic `ar-EG`,
English `en-US`); the transcript fills the search field and runs the existing search. Detection, the
hide-when-unsupported gate and the session handling are verified in Node (`test/voice.test.js`, fake engine);
whether any TV exposes the API, hears the remote microphone, or returns Arabic is **DEVICE VALIDATION
REQUIRED** (TEST-MATRIX VS-1). This does not change the verdicts above: the webOS system voice still cannot
reach Search, and Tizen VoiceInteraction still needs the owner's privilege decision.

## 4. Advanced accessibility (built)

**Evidence on what TV screen readers read.**

- **Samsung Voice Guide** reads the *focused* HTML element and its content; elements with `display: none` are
  ignored; reading order is name, role, description; ARIA roles have per-version tables; landmark roles are not
  supported; `aria-label` is read (example "Aria Test, menuitem, this is the aria label"); live regions: Tizen
  2.4 reads changed live text, Tizen 4.0 "only assertive mode is supported" (for the `log` role).
  `webapis.tvinfo.getMenuValue(VOICE_GUIDE_KEY)` tells whether Voice Guide is on.
  https://developer.samsung.com/tv/develop/guides/fundamentals/text-to-speech
- **LG Audio Guidance**: appinfo.json `accessibility.supportsAudioGuidance` (default false) declares that the app
  supports audio guidance with ARIA; "supported on webOS TV 3.0 or higher but not fully supported on webOS TV
  3.x". https://webostv.developer.lge.com/develop/references/appinfo-json . LG staff: "To use ARIA tag in your
  app, you should set the supportsAudioGuidance property to true" (2025-01-08,
  https://forum.webostv.developer.lge.com/t/aria-press-does-not-work/18605); "webOS TV supports standard web APIs.
  Please follow the WAI-ARIA specs" (2024-10-25, https://forum.webostv.developer.lge.com/t/webos-text-to-speech/9168).
  LG documents nothing more specific about live regions: **UNVERIFIED**.

**The gap.** I.tv moves a `focused` class with the remote instead of DOM focus (fast, works on Chromium 38), so a
screen reader that follows DOM focus has nothing to read. Moving DOM focus on every key would cost layout and
change behaviour on every screen; instead:

| Part | Status | Notes |
| --- | --- | --- |
| Spoken focus: one polite live region (`#a11yLive`, `role=status`, `aria-atomic`), visually hidden | IMPLEMENTED AND VERIFIED in desktop Chromium; TV reading DEVICE VALIDATION REQUIRED | `js/ui/a11y.js` Announcer: after 350 ms without a key / pointer / background update it writes the focused item's text (card: number, title, subtitle; rail item; dialog item, with the dialog title once) only when it changed. A held arrow key gives one announcement. Text goes in with `textContent`. On Tizen 4.0 a polite region may be ignored (assertive only): not switched to assertive, because assertive interrupts and would cut every previous phrase |
| Settings > Display > Read focused item (On by default) | IMPLEMENTED AND VERIFIED (Node + desktop Chromium); TV reading DEVICE VALIDATION REQUIRED | Pref `a11ySpeak` (default true; inert without a screen reader). Off empties the region and stops all work. Lets a viewer turn it off if a TV reads twice |
| Settings > Display > Reduce motion (Off by default) | IMPLEMENTED AND VERIFIED (Node + desktop Chromium); TV behaviour DEVICE VALIDATION REQUIRED | Pref `reduceMotion`; body class `reduce-motion`: no transitions or animations, no zoom on focus (the focus ring stays), no screen fade, no spotlight idle rotation and no crossfade (Right still moves to the next title, instantly). Loading spinners keep turning. Also on when the engine reports `prefers-reduced-motion: reduce` (Chromium 74+; shown as "On (TV setting)"); older TV engines answer no |
| ARIA: dialogs | IMPLEMENTED AND VERIFIED in desktop Chromium; TV reading DEVICE VALIDATION REQUIRED | Menus, confirms, PIN pad and text prompts are `role=dialog`, `aria-modal=true`, `aria-label` = title (attribute, not HTML) |
| ARIA: rail name, video | IMPLEMENTED AND VERIFIED in desktop Chromium; TV reading DEVICE VALIDATION REQUIRED | Rail `aria-label` from i18n (was English "Main" in Arabic too); `<video>` `aria-hidden` (no controls to read) |
| webOS `supportsAudioGuidance: true` in appinfo.json | IMPLEMENTED — DEVICE VALIDATION REQUIRED | Documented key; what Audio Guidance then reads on each webOS version is not known without a TV |
| Focus never lost after background updates | IMPLEMENTED AND VERIFIED in desktop Chromium | Found and fixed two real cases: (a) Movies/Series grid jumped to the first title whenever a background refresh rebuilt the screen (now: same title by id, else same place); (b) Home rows: a row rebuilt in the background (Sports on now, built in slices) disappeared for a moment and focus went to the top row; now focus stays at the same height and returns to the same title when the row is back, unless the viewer moved meanwhile. Rows also keep the same title by id inside a kept row |
| High contrast theme check | IMPLEMENTED AND VERIFIED in desktop Chromium; look on a TV panel DEVICE VALIDATION REQUIRED | WCAG ratio of every visible text node over a solid background (text over artwork excluded): Home, Movies, Settings and a dialog, minimum 6.14:1 (en and ar); focus ring #ffd400 |

**Resource cost.** One hidden `div`; one `querySelector` and at most one text write per settled focus change; a
`setTimeout` per key (cleared on the next). Reduce motion removes work.

**Not done.** Moving real DOM focus (cost and risk across every screen); reading programme details or the guide
grid beyond the focused cell's text; an assertive mode for Tizen 4.0; detecting Voice Guide with
`webapis.tvinfo` (would add a Samsung API dependency for little gain: the region is inert when no reader runs).
Mixed-language text (an English title in the Arabic UI) is read with the UI language's voice.

## 5. Content discovery: "Surprise me"

**Value.** Small but pleasant: one press for a random unwatched film or series.

**Feasibility.** The pick itself is trivial and safe with existing helpers (visible titles through
`app.isBlocked` / hidden categories / Kids rules / adult flag; skip watched and in-progress; one per version group).
The problem is **where the button goes** without moving existing stable focus paths: the Home spotlight has
exactly two actions that remote paths and tests rely on; Movies/Series start on the category list (a new first
entry shifts every category index); a colour key is free on no browse screen (Red is Sort & filter, Green Search,
Yellow favourite, Blue My List).

**Verdict.** **DEFERRED**: not "trivially safe" in the UI sense. Suggested place if wanted: a last entry "Surprise
me" in the Sort & filter menu (Red) of Movies and Series, opening the title's page (never auto-play).
