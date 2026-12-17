# Content identity audit (lane G1)

Scope: how an item id is derived, and what happens to progress, favorites, My List, history and watched when a provider
changes a stream URL, an item id, a category or a title spelling; same-name remakes; two providers; partial refresh;
deleted and reappearing series. Every fact has `file:line` on the branch that carries this document (lines in files this
change touched are the post-change ones; the pre-change lines of the two refresh facts are given as "base"). Nothing here
was observed on a TV: it is read from the code and from Node scripts (outputs quoted where used).

## 1. How ids are derived

| Source | Id | Where |
|---|---|---|
| Xtream live / movie / series | `<sourceId>:<l\|m\|s>:<provider stream_id or series_id>` | `js/core/xtream.js:108` (`idFor`), used at 114, 127, 140 |
| Xtream episode | `<sourceId>:e:<provider episode id>`; its series id is built from the series id | `js/core/xtream.js:182-183` |
| M3U live / movie / episode-as-film | `<sourceId>:<l\|m>:<FNV-1a(key)>`, key = `i:<tvg-id>\|` (if any) + normalized title + `\|` + normalized category **only for a live channel without tvg-id** | `js/core/catalog.js:38-40` |
| M3U series | `<sourceId>:s:<hash(normalized series name)>`, name = text before `SxxEyy` | `js/core/catalog.js:26, 48-49` |
| M3U episode | hash of its whole normalized title (`Show S01E02`), so the series name is part of it | `js/core/catalog.js:38-40, 45-54` |
| Source id | `'s' + hash(Date.now() + Math.random())` (6 hex), random per TV, kept when a source is edited, new when removed and added again | `js/core/sources.js:130, 134`; edit keeps `s.id` `js/ui/screen-settings.js:93, 112-118`; remove `js/ui/screen-settings.js:529-530` |
| Hash | 32-bit FNV-1a | `js/core/util.js:6-13` |

An id never contains a URL or a login (`js/core/xtream.js:23`, `docs/LEDGER.md:130`). The normalization is frozen on purpose
(`docs/LEDGER.md:1989`), so a catalog id of the same title never moves between builds.

## 2. What the saved data holds

All per profile (`js/core/library.js:126-157`), keyed by item id, never cleaned against the catalog:

- favorites, My List, watched: `id -> time` only. No title, kind, year or source (`js/core/library.js:179-181, 310`).
- progress: `id -> {pos, dur, ts, kind, seriesId, title, logo, season, episode}` (`js/core/library.js:249-253`).
- history: `{id, kind, ts, group, seriesId[, season, episode]}` (`js/core/library.js:340-342`).
- collections, own channel groups, own channel numbers, chosen version per group: ids only.
- Nothing deletes an entry because its item is missing from the catalog. The only automatic removals are caps:
  progress keeps the newest 200 (`js/core/library.js:19, 259-264`), history 300 (`js/core/library.js:19`), recent live 30.
  Favorites rows drop a missing title silently (`js/ui/screens-browse.js:394, 609, 645`); Continue Watching keeps it flagged
  unavailable (`js/app.js:814-818`).

## 3. Scenario results

| Scenario | Result | Evidence |
|---|---|---|
| Stream URL rotates (same provider id) | Safe. Ids and saved data do not read the URL; `alts` carries other URLs of one id | `js/core/catalog.js:299-301`; script: M3U id identical with a different URL |
| Source edited (new server, new password) | Saved entries safe: the source id is kept, Xtream ids are provider ids, M3U ids are title hashes. The saved CATALOG copy is not: a carried Xtream kind would have shown the old server's titles under the new one, so the saved copy carries a fingerprint (hash of type + server host + user) and is carried only when it matches; Settings > edit also drops the saved copy when the fingerprint changes (a password-only edit keeps it) | `js/ui/screen-settings.js:112-118`, `js/core/sources.js` (`fingerprint`, `carryKinds`) |
| Category change, Xtream | Safe (id is provider id) | `js/core/xtream.js:127` |
| Category change, M3U film / episode / live with tvg-id | Safe (category is not in the key) | `js/core/catalog.js:38` |
| Category change, M3U live **without** tvg-id | Id changes; favorites, own numbers, history of that channel orphan | `js/core/catalog.js:38`; script: ids differ for group UK vs News |
| Title spelling change, Xtream | Safe (title is not in the id) | `js/core/xtream.js:127` |
| Title spelling change, M3U (any character that survives normalization, also on a channel with a tvg-id because the name is hashed with it) | Id changes; every saved entry orphans | `js/core/catalog.js:38`; script: `BBC One HD` -> `BBC 1 HD` with tvg-id `bbc1` gives a new id |
| Provider renumbers stream_id / series_id | All saved entries of those titles orphan | `js/core/xtream.js:114-140` |
| Source removed and added again (new random source id) | Every saved entry of that source orphans | `js/core/sources.js:130`, `js/ui/screen-settings.js:529-530` |
| Provider gives an old id to another title | Saved entries silently attach to the new title (progress and watched of the old film on the new one) | nothing checks identity on load; `js/core/library.js:249-253` |
| Same-name remake, M3U, no year in the title | The two films get one id; the second is dropped and kept only as an alternate URL of the first | `js/core/catalog.js:296-301`; script: two `Dune` entries give 1 item, `duplicates` 1, `alts` holds the second URL |
| Same-name remake with a year in the title, or Xtream | Different ids (the year is part of the title; Xtream ids are provider ids); version grouping needs the same base **and** year (`js/core/catalog.js:114-118`) | `js/core/catalog.js:107-118` |
| M3U series named alike (two shows called the same) | One series (id from the name alone), episodes with the same `SxxEyy` collapse into one id | `js/core/catalog.js:48-54, 441-455` |
| Two providers, same title | Separate ids (source id in the prefix); grouped as versions only on TMDB id or base title + year | `js/core/catalog.js:107-118` |
| Two TVs (transfer code) with the same provider added separately | Ids carry the source of the sending TV; sources are never transferred, so every imported id is "unknown" here and stays dormant (capped at 1000) | `js/core/transfer.js:8, 51, 66-69, 293-303`, `js/ui/screen-transfer.js:133` |
| Partial refresh, Xtream: a list request errors | The kind is dropped from the new catalog **and the saved copy is overwritten** without it; library data is untouched but the titles vanish until a later good refresh | `js/core/xtream.js:243` (base) and `js/core/sources.js:219-224` (base) |
| Partial refresh, Xtream: the category request errors, the list arrives | Every title of that kind reads "Uncategorized" (the map is empty), the category-name rules (adult / hidden categories, topics) stop matching, and the saved copy is overwritten with that | `js/core/xtream.js:236` (base) |
| Failed refresh of a whole source | Falls back to its saved copy; no library change | `js/core/sources.js:201-213` |
| Truncated M3U playlist | Accepted as the new catalog; library data untouched, titles vanish until the next full refresh | `js/core/sources.js:177-186` |
| Series deleted then back with the same id | Saved entries were never touched: intact when it returns (Continue Watching shows it unavailable meanwhile) | `js/app.js:814-818` |
| Episode numbering | Season and episode come from the provider (Xtream) or from `SxxEyy` (M3U); progress and history store them; watched and favorites do not; "next episode" and resume read ids only, so after an episode id change the series restarts from the first episode | `js/core/xtream.js:180-183`, `js/core/library.js:249-253, 342, 713-725` |
| 32-bit hash collision (M3U) | The second title is treated as a duplicate id and dropped (kept as alternate URL). Measured: 8 colliding pairs among 1,000,000 varied normalized names, e.g. `title 132783 x` and `title 729198 x` both hash to `664114b9` | `js/core/util.js:6-13`, `js/core/catalog.js:296-301` |

## 4. Gaps proved, and what this change does about each

| Gap | Real data loss? | Action |
|---|---|---|
| G1 Saved entries cannot follow a title whose id changed: favorites / watched / My List hold no evidence of what the id was | Entries orphan silently | IMPLEMENTED: `js/core/identity.js` sidecar + conservative re-link after a whole network refresh |
| G2 Source removed and added again | Everything of that source orphans | IMPLEMENTED for titles with verifiable evidence (one match across the sources that answered whole) |
| G3 Provider reuses an id for another title | Wrong progress shown | IMPLEMENTED when the saved evidence has a TMDB id that now differs on a DIFFERENT title (the same normalized title with another TMDB id is a corrected TMDB id: the record is refreshed, nothing moves), the old title can be found uniquely, and nothing saved for that id is newer than the record's last-seen time (newer state belongs to the new occupant); otherwise DEFERRED (no warning UI) |
| G4 Episode ids renumbered | Series restarts | IMPLEMENTED by season + episode number, unique pairs only, free target only |
| G5 Partial refresh overwrites the saved catalog (failed list, failed categories) | Titles vanish / categories lost for a refresh, up to indefinitely if every refresh fails the same way | IMPLEMENTED: the saved copy of that kind is kept, at most 3 refreshes in a row |
| G6 M3U same-name titles share an id (no year) and 32-bit collisions | Second title unreachable | DEFERRED (section 6) |
| G7 M3U series named alike merge | Episodes collapse | DEFERRED (section 6) |
| G8 Transfer between TVs does not map source ids | Imported data dormant | DEFERRED (section 6) |
| G9 M3U live without tvg-id changes id with its category | Favorites / numbers orphan | Partly covered: a channel without tvg-id has no verifiable evidence, so it is not re-linked (by design: name alone). A live channel with a tvg-id moves only when the normalized name matches too (a renamed channel stays unresolved) |

## 5. What was implemented

- `js/core/identity.js` (pure ES5, script tag in `index.html` before `library.js`). A per-profile sidecar `ident`
  (`id -> {kind, source id, title key (normalized base + year), TMDB id, quality, language tags, live tvg-id + normalized name, episode series id + season + episode, time, last-seen time, catalog signature of the last miss}`),
  at most 1,500 records, no URL, no login, validated on load. Privacy: the title key IS the normalized title text (and a live
  channel's normalized name); it is kept on this TV only, never in a transfer code, cleared by Settings > Clear watch history and by
  "reset recommendations and history", and a record whose id is saved nowhere any more is dropped at the next whole refresh.
  After a clear, the saved ids still in the catalog are recorded again at the next whole refresh.
  Recorded when a title is favorited, put in My List, started or marked watched (an episode also records its series), and
  backfilled at every whole network refresh for saved ids the catalog still has, so old saved data becomes recoverable
  from the next id change on. Data saved before an id change that has no evidence is NOT guessed: it stays as saved
  (episode entries are the exception: progress and history already hold season, episode and series id).
- Re-link (after a whole network refresh only; `app.js reconcileIdentity`): a saved entry moves to a new id only if all hold:
  the saved id is gone (or reused for another TMDB id); its source answered that kind whole this refresh (not failed,
  unsupported, degraded, carried, nor read from the saved copy); the new title has the same kind and the same TMDB id, or the
  same base title AND year (never title alone), and the same quality and language tags; the candidate is unique inside the
  saved source (or, if that source was removed, across the sources that answered whole); the profile may see it (hidden,
  adult, Kids rules). Ambiguous or unmatched entries are left exactly as saved. A different TMDB id is a different title;
  a remake has another year. Live channels: same tvg-id, quality AND normalized name, unique (records made before names were
  kept never move a channel). A target that already has progress, a watched mark or an own channel number is never
  overwritten (favorite / My List / collections are unioned, the newer time stays); two orphans that map to one target both
  stay unresolved; a target that is itself being repaired is not used. A reused id moves its entry out only when nothing
  saved for it is newer than the record's last-seen time. Moves cover favorites, My List, watched,
  progress (and episode `seriesId`), history, recent live, collections, channel groups, own numbers, chosen versions, keeping
  the newest time when the target already has an entry. Nothing is deleted.
- Episodes (`planEpisodes`): after the provider's episode list loads (Xtream, `app.loadSeriesInfo`) or at refresh (M3U
  series): an orphan episode entry moves to the episode with the same season and episode number only if that pair is unique
  in the list, the old id is not in the list, the evidence does not conflict, the target has no saved state, and no other
  entry maps to the same episode.
- Applying a move (`apply`) computes every new value first and assigns them at the end (an exception leaves memory and storage
  as they were); ids such as `constructor` cannot throw. Cost: an orphan that found no match for the current catalog
  signature (ids, titles, TMDB and guide ids, which sources answered whole) is remembered in its record and not searched for
  again until the signature changes; a full-catalog pass runs only when an orphan is new or the catalog changed.
- `js/core/sources.js` + `js/core/xtream.js`: `loadCatalog` also reports `failed` (list errored) and `degraded` (list without
  categories); `loadAll` keeps the saved copy of such a kind (`status[id].carried`), at most 3 consecutive refreshes
  (`carry` counter in the saved copy), uses the provider's answer when there is no saved copy, and a good answer replaces it.
  A saved copy carries `fp`, a hash of type + server host + user (never the raw values); a kind is carried only from a copy
  whose `fp` matches the source now, so an edited source (same id, other server) never shows the old server's titles; a copy
  saved before this existed has no `fp` and is not carried.
  `unsupported` keeps its meaning. The status also lists `failed` / `degraded`.
- `js/core/catalog.js`: `titleKey(item)` exported (the grouping evidence, unchanged logic).
- Transfer codes: format version 1 unchanged and strict decoding unchanged; the sidecar is not carried; a code made before
  this change still decodes and merges; tested.
- No UI text, so nothing new to translate and no toast was added.

## 6. DEFERRED, with the proposed contract

- **G6 M3U id collisions** (same name, no year; 32-bit hash). Needs an id change, which orphans every saved M3U id.
  Contract: keep every existing id; give the SECOND colliding title (same id, different normalized title or different
  category and URL host) the id `<id>~2`, assigned in playlist order, and only when the first title kept its id; record
  a collision counter in Health. Requires a migration test over real playlists first.
- **G7 M3U series named alike**: add the first-episode year or category to the series key only for NEW series ids and keep
  the old id when a saved entry references it. Needs saved-data inspection before the id scheme moves.
- **G8 Transfer across TVs**: transfer version 2 adds `sm: [[hash(host), type], ...]` (a hash only, like the guide match uses),
  and merge maps a code source to a local source only when exactly one local source has the same host hash and type;
  ids are then rewritten by prefix. Unmatched stay dormant. Needs the v1 strict-decoding tests extended and a
  decision on whether a host hash may leave the TV (the owner's call).
- **UI sign of a carried kind**: a Health Center line saying that a kind is shown from the saved copy (`status.carried`) is not
  added (EN + AR text and a Health row).
- **Backfill beyond 1,500 ids**: the sidecar holds the newest 1,500 records; a profile with more saved ids than that has its
  oldest ones recorded and dropped in turn each refresh (churn), so the oldest saved titles are recoverable only while recorded.
- **Code smell**: `plan()` builds a closure per orphan; it is kept because the per-orphan scope is clearer than a shared helper
  and the loop is bounded (1,500).
- **A failed whole source** still falls back to its saved copy even after an edit to another server (only Settings > edit drops
  it); not changed here.
- **Visible feedback**: a Health Center line "N saved titles re-linked, M could not be matched" (EN + AR) and a per-title
  "this saved title may be another one" warning for reused ids. Not added: a toast after refresh would collide with the
  "titles loaded" toast (one toast element).
- **Pre-existing orphans without evidence** are never guessed; a guided "match this saved title" screen would be the only
  safe way (per profile, behind the PIN for Kids).
- **Cross-profile**: reconcile runs for the active profile only; another profile is repaired the next whole refresh after it
  becomes active.

## 7. Performance record (`npm run bench`, Node on a shared build machine; run-to-run spread was +-30%)

The refresh path is untouched except for a lookup that runs only when a kind failed. 100,000-entry row, runs on main
and on this branch, same machine:

| | parse ms | toItems ms | catalog ms | search median ms | cold restore ms | heap MB |
|---|---|---|---|---|---|---|
| main, first run (before changes) | 172 | 167 | 259 | 2.4 | 295 | 605 |
| main, A/B runs | 179 / 192 | 162 / 160 | 338 / 274 | 4.2 / 3.3 | 495 / 292 | 682 / 577 |
| branch, runs | 163 / 189 / 232 / 207 | 175 / 324 / 191 / 166 | 279 / 323 / 353 | 2.9 / 3.0 / 3.1 | 304 / 332 / 571 | 655 / 578 / 682 |

Conclusion: no measurable regression; the spread between two runs of the same build is larger than any difference. The new
pass (`reconcileIdentity`) on a 100,000-title catalog with 1,500 saved entries: backfill 8 to 61 ms, nothing-changed 5 ms,
200 moved titles about 110 ms (printed by `test/identity.test.js`), once per whole network refresh, never on the
start-from-saved-copy path.
