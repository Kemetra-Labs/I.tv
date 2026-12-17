# Evolution execution ledger (Master Prompt R2)

Baseline: `main` @ `4dd8c63` (2026-12-17). Local baseline: `npm test` 63/63 files pass (~30 s wall, Node 22);
`npm run bench` runs in ~18 s (1k to 100k synthetic entries; 100k: parse 164 ms, catalog 258 ms, search median 2.6 ms,
heap 681 MB, Node, not a TV). No Android SDK or Playwright browser E2E was run in this slice. Nothing here was observed on a TV.

Verified at the baseline: PRs #35-#41 are on main (honest Top 10, poster halo, poster transition, remote rhythm, tonight's
ticket, one-decision hero, lens bar). Android CI run 49846686172 failed at `:app:compileDebugKotlin`: `Ui.res` had no
`Msg.SECRET_BLOCKED` branch. The workflow before this change was only `companion-android.yml`.

| Lane | Status | Evidence / gate |
|---|---|---|
| A1 Android CI repair | IMPLEMENTED; CI result pending on the PR head | `Ui.res` maps `SECRET_BLOCKED` to `err_secret_blocked` (EN + AR exist, text unchanged; secret entry stays blocked). Tests: `UiTest` (Kotlin, CI), `test/companion-msg-parity.test.js` (Node, fails without the fix) |
| A2 TV CI | IMPLEMENTED; CI result pending | `.github/workflows/tv-app.yml`: `npm test` (ES5 guard, parity, privacy, package allowlist), stage + content check, informational bench |
| A3 install candidates | DEFERRED | Needs `ares-package` (not installed here) and the Android SDK; the Android workflow already uploads the debug APK. Samsung .wgt needs the owner's certificate and DUID |
| B device readiness | DEVICE VALIDATION REQUIRED | `docs/TEST-MATRIX.md` (151 rows) is the owner checklist; no hardware access |
| C1 stream learning | IMPLEMENTED, unit-verified; DEVICE VALIDATION REQUIRED (SL-1) | `js/core/streamlearn.js` (hashed keys, decay, min 3 samples, deterministic, bounded 200), Library `sstats`, `app.liveSources` reorders backups only (chosen source stays first), evidence from engine events (no probe streams, previews and offline excluded), Settings toggle + reset, EN/AR. `test/streamlearn.test.js`. Not done: series/film ranking, a per-play reason message, and ranking for a channel whose only backups are its own alternate URLs (liveSources returns nothing without other-channel copies). Review fixes applied: one first-picture count per source per play, promoted previews count, stalls while offline do not count |
| C2 Subscription Center | IMPLEMENTED, unit-verified; DEVICE VALIDATION REQUIRED (SUB-1) | `js/core/subscription.js` (pure, injected clock), Settings > Subscriptions, EN/AR. Only real Xtream account fields (status, end date, connection limit, connections in use, last check, last problem); gaps, unusable values and M3U read "Not provided by this source"; no billing, no addresses or logins stored or shown; no extra polling (the refresh's account answer is recorded). Local expiry reminder (default on, per profile, deduped per source / end date / stage, boundary-tested). Edit stays behind the PIN; Kids reach it only as they reach Settings. `test/subscription.test.js`. Not done: any provider-specific meaning of a missing end date or a limit of 0 (shown as reported, never interpreted), a reminder when the app is closed (no background work exists), reminders over the player (deferred to the next refresh), on-device layout review |
| C3, D-K | NOT STARTED | Large feature lanes; each needs its own PR with tests and review. Protocol/security gate D0 comes before any sync or companion expansion |
| L quality lab | PARTIAL | New fast parity guard only; fuzz, screenshot and soak work not started |

Not claimed: any C-K capability, any device result, any CI result before it runs on the PR head.
Install candidate: an LG .ipk was built locally from main `71eb14d` (ares-package 3.2.6), sha256 `3dcb710742923ced32d310b26e355ffd5e9c3aae541a9623fac2c56ab9f49839`; unsigned developer-mode package, not installed on any TV.
Next ready slices: G1 identity audit, C3 EPG repair.
