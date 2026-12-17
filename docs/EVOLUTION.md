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
| B device readiness | DEVICE VALIDATION REQUIRED | `docs/TEST-MATRIX.md` (149 rows) is the owner checklist; no hardware access |
| C-K features | NOT STARTED | Large feature lanes; each needs its own PR with tests and review. Protocol/security gate D0 comes before any sync or companion expansion |
| L quality lab | PARTIAL | New fast parity guard only; fuzz, screenshot and soak work not started |

Not claimed: any C-K capability, any device result, any CI result before it runs on the PR head.
Next ready slices, in order: A3 candidates from CI artifacts, B smoke checklist, C1 stream learning, G1 identity audit.
