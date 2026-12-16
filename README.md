# Zezo T.V (I.tv)

A personal entertainment app for LG (webOS) and Samsung (Tizen) smart TVs. Add the IPTV
subscription you already have and it turns it into a browsable library: live channels with a TV
guide, movies, series with seasons and episodes, Continue Watching, favorites and a watchlist, in
English or Arabic, all driven by the TV remote.

The app appears in the TV's launcher as **Zezo T.V**. The project, repository and package id keep the
original name: I.tv, `com.kemetralabs.itv` (version 1.0.0). The in-app logo and the few strings that still
say "I.tv" change with the branding update.

It is a player for content you are entitled to. It has no accounts, no analytics and no cloud:
everything stays on the TV.

**Status:** everything below is built and tested with unit tests and in desktop Chromium. None of it has
been run on a television yet; [docs/TEST-MATRIX.md](docs/TEST-MATRIX.md) lists the checks still to do on
real TVs, and [docs/LEDGER.md](docs/LEDGER.md) gives the status of each capability.

## What it does

- **Sources:** M3U / M3U8 playlist links, Xtream Codes accounts (live, movies, series, catch-up
  where the provider offers it) and XMLTV guides (compressed `.xml.gz` guides on newer TVs only). Several
  sources at once; one failing provider does not hide the others, and the last good copy is used when a
  provider is offline.
- **Home:** Continue Watching, Up next, "Because you watched…", your channels for this time of day,
  recently watched channels, Sports on now, favorites, suggestions, recently added titles (only when the
  provider sends dates), your collections, recommended genres and Sports / News / Kids rows built from your
  provider's categories. A spotlight above the rows (Up from the first row) features a few titles.
  Optionally (Settings > Playback > Live channel on Home screen, off by default) the last channel keeps
  playing, with sound, behind Home while you browse; it uses the same one connection as watching and
  stops when you leave Home.
- **Live TV:** categories, channel list with what's on now and next, a preview that reuses the same
  connection when you go full screen, a TV guide grid, number entry, channel up/down zapping, your own
  channel groups, sorting (number, name, most watched, recently watched) and country / quality filters.
  Copies of the same station from your provider are shown once ("n sources"), with Switch source in the player.
- **Catch-up:** Watch from start, Start over, and pause / rewind live TV on channels whose provider keeps
  an archive (Xtream catch-up and the common M3U catch-up formats).
- **Sports Center:** live and upcoming sports from your guide (Live now, Today, Tomorrow, Later) by sport,
  with Remind me.
- **Movies and Series:** poster grids by category with sort & filter (genre, year, language, resolution, only
  when your provider supplies them), detail pages, resume or start over, seasons and ordered episodes with
  watched marks, automatic next episode with a cancelable countdown, "More like this".
- **Smart library:** search that tolerates a typo and Arabic spelling variants (optional: match Arabic and
  Latin spellings); several quality versions of one film shown as one card with a Versions choice; your own
  collections; optional TMDB artwork and plots with your own TMDB key (off by default).
- **Player:** resume position, remote seeking, audio and subtitle track menus, subtitle size / colour /
  background / position, picture format, stream info, bounded reconnects with backup sources, a calm
  "Waiting for the network…" when the TV goes offline, clear error messages with Try Again.
- **Personal:** favorites, watchlist, history, hidden categories, preferred audio and subtitle
  languages, a private session that records nothing, reset recommendations, a settings backup code, and
  transfer codes that copy favorites, lists, progress and settings to another TV or profile without any
  network (never sources, passwords or the PIN).
- **Reminders and last channel:** remind me about a programme from the guide, Live TV or Sports (a prompt one
  minute before it starts, while the app is open or in the background), flip back to the last channel,
  optionally start on the last channel.
- **Watching live:** a channel list over the video, the guide with the channel still playing in a
  corner window, a sleep timer, and search results for what's on TV now and later.
- **Family and layout:** an optional parental PIN for adult content and source changes, a choice of
  which rows appear on Home, and pointer support for LG's Magic Remote.
- **Profiles:** up to 6 people on one TV, each with their own favorites, history, progress, hidden
  categories, channel numbers, collections and settings. A Kids profile only shows Kids categories; leaving it,
  or opening Settings from it, needs the PIN, and so does choosing a grown-up profile when the app starts.
  The PIN is shared by the whole TV.
- **Look:** true-black OLED theme by default, plus Midnight and High contrast themes; larger text; quality
  tags (HD / FHD / 4K) on posters. Cinema mode (Red on a detail page or in a film / episode) dims the
  interface around the artwork and the picture and is remembered per profile.
- **Accessibility:** Reduce motion, and "Read focused item" for the TV's screen reader (LG Audio Guidance,
  Samsung Voice Guide; how well each TV reads it still has to be checked on the TV).
- **Health Center** (Settings): source, guide, playback and app checks with one suggested fix each, and a
  diagnostic report that leaves out server addresses, logins and titles.
- **Comfort:** a screensaver after a few idle minutes (it dims and drifts the clock on OLED screens), a
  "Still watching?" check that stops a forgotten stream, and short remote tips on first start.
- **Faster start:** Xtream channels download first and Home opens as soon as they arrive, while movies
  and series keep loading. Rarely used screens load the first time you open them.

## Remote control

| Key | Browsing | Player |
| --- | --- | --- |
| Arrows | Move | Live: Up/Down change channel, Left (Right in Arabic) opens the channel list. Movies: Left/Right seek (left to right in every language) |
| OK | Open / play. After typing a number: go to it now | Live: controls (while paused: resume). Movies: pause / play |
| Back | Go back, then menu, then exit (Cancel is preselected) | Leave the player (right after zapping: hide the banner first) |
| Red | Sort & filter (Movies/Series), remove from Continue Watching, Live TV: remind me about the next programme; detail page: cinema mode on / off | Film / episode: cinema mode on / off. Live: last channel; channel list over the video: add to or remove from a channel group |
| Green | Search (Back returns where you were) | |
| Yellow | Favorite; episode list: mark watched; guide: jump to now; profiles: edit | Favorite channel; channel list: Favorites only / all |
| Play / Pause / Rewind | | Archive channels: pause live, resume from there, rewind a minute; Back to live in the controls |
| Blue | My List (Live TV: guide) | Guide (the channel keeps playing in a corner) |
| CH+ / CH− | Page through lists | Next / previous channel number |
| PRE-CH (Samsung) | | Last channel |
| Info | Programme details | Programme details |
| 0–9 | Jump to channel number | Jump to channel number |

The Magic Remote pointer works too: click once to focus, click again to open.

## Install

See [docs/INSTALL.md](docs/INSTALL.md) for LG Developer Mode, Samsung Developer Mode, upgrades and
troubleshooting.

```sh
npm run package:webos   # LG .ipk in dist/ (needs: npm install -g @webos-tools/cli)
npm run install-tv      # install on the TV registered as "tv"
npm run launch
npm run package:tizen   # Samsung: stages dist/tizen-app; signs a .wgt when Tizen CLI + certificate exist
```

## Develop

```sh
npm test           # all unit and integration tests, incl. the always-on ES5 guard (Node 18+, built-in node:test)
npm run test:all   # same suite, explicit name
npm run bench      # parser / catalog / search / guide / grouping / recommendation timings at 1k-100k entries
npm run serve      # http://localhost:8080 ; arrows, Enter, Esc act as the remote; R G Y B = color keys
```

Desktop browsers do not play HLS or MPEG-TS natively, so channels that play on the TV may show an
error in Chrome. Browser playback says nothing about TV playback.

## Layout

- `js/core/`: shared logic with no UI (catalog, titles, Xtream client, XMLTV guide, channels, catch-up,
  sports, library, recommendations, sources, TMDB, health, transfer codes, phone companion)
- `js/player/`: playback engine plus HTML5 (webOS, browsers) and AVPlay (Tizen) adapters, subtitles,
  capability report
- `js/platform.js`: keys, lifecycle, exit and player choice per platform
- `js/ui/`: screens and remote-friendly components; `css/app.css`: styles (1920×1080)
- `appinfo.json` (webOS) and `tizen/config.xml` (Tizen): platform manifests
- `docs/`: install guide (INSTALL), platform facts (PLATFORMS), device test matrix (TEST-MATRIX),
  execution ledger (LEDGER), the rounds 4-11 report (REPORT-R4-R11), phone companion and experiment
  feasibility (COMPANION, EXPERIMENTS)

- `companion-android/`: the optional Android phone companion (app and shared protocol; never part of the TV
  packages). Settings > Phone companion on the TV pairs with it over the home Wi-Fi: see docs/COMPANION.md and
  docs/COMPANION-PROTOCOL.md. Off by default; it never sends sources, logins or URLs.

Only add playlists you have the right to watch.
