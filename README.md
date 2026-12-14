# I.tv

A personal entertainment app for LG (webOS) and Samsung (Tizen) smart TVs. Add the IPTV
subscription you already have and I.tv turns it into a browsable library: live channels with a TV
guide, movies, series with seasons and episodes, Continue Watching, favorites and a watchlist, in
English or Arabic, all driven by the TV remote.

I.tv is a player for content you are entitled to. It has no accounts, no analytics and no cloud:
everything stays on the TV.

## What it does

- **Sources:** M3U / M3U8 playlist links, Xtream Codes accounts (live, movies, series, catch-up
  where the provider offers it) and XMLTV guides. Several sources at once; one failing provider does
  not hide the others, and the last good copy is used when a provider is offline.
- **Home:** Continue Watching, recently watched channels, favorites, suggestions based on what you
  watch, recently added titles (only when the provider sends dates), Sports / News / Kids rows built
  from your provider's categories.
- **Live TV:** categories, channel list with what's on now and next, a preview that reuses the same
  connection when you go full screen, a TV guide grid, number entry, channel up/down zapping.
- **Movies and Series:** poster grids by category with sorting, detail pages, resume or start over,
  seasons and ordered episodes with watched marks, automatic next episode with a cancelable countdown.
- **Player:** resume position, remote seeking, audio and subtitle track menus, picture format,
  bounded reconnects with backup URLs, clear error messages with Try Again.
- **Personal:** favorites, watchlist, history, hidden categories, preferred audio and subtitle
  languages, settings backup code (never includes sources or passwords).
- **Reminders and last channel:** remind me about a programme from the guide or Live TV (a prompt one
  minute before it starts, while I.tv is open or in the background), flip back to the last channel,
  optionally start on the last channel.
- **Watching live:** a channel list over the video, the guide with the channel still playing in a
  corner window, a sleep timer, and search results for what's on TV now and later.
- **Family and layout:** an optional parental PIN for adult content and source changes, a choice of
  which rows appear on Home, and pointer support for LG's Magic Remote.
- **Profiles:** up to 6 people on one TV, each with their own favorites, history, progress, hidden
  categories, channel numbers and settings. A Kids profile only shows Kids categories; leaving it, or
  opening Settings from it, needs the PIN, and so does choosing a grown-up profile when I.tv starts.
  The PIN is shared by the whole TV.
- **Live extras:** pause and rewind live TV on channels whose provider keeps an archive (Xtream
  catch-up), a Favorites-only channel list (Yellow in the list) where CH+/CH− stay inside your
  favorites, and your own channel numbers (player controls > Channel number; reset in Settings).
- **Faster start:** Xtream channels download first and Home opens as soon as they arrive, while movies
  and series keep loading. Outline rows show while loading.
- **Comfort:** larger text, a screensaver after a few idle minutes (it dims and drifts the clock on
  OLED screens), a "Still watching?" check that stops a forgotten stream, and short remote tips on
  first start (Settings > Display).

## Remote control

| Key | Browsing | Player |
| --- | --- | --- |
| Arrows | Move | Live: Up/Down change channel, Left (Right in Arabic) opens the channel list. Movies: Left/Right seek (left to right in every language) |
| OK | Open / play. After typing a number: go to it now | Live: controls (while paused: resume). Movies: pause / play |
| Back | Go back, then menu, then exit (Cancel is preselected) | Leave the player (right after zapping: hide the banner first) |
| Red | Sort (Movies/Series), remove from Continue Watching, Live TV: remind me about the next programme | Live: last channel |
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
npm run test:all   # all unit and integration tests (Node 18+, uses the built-in node:test)
npm test           # original playlist parser test
npm run bench      # parser / catalog / search / guide timings at 1k, 10k, 50k entries
npm run serve      # http://localhost:8080 ; arrows, Enter, Esc act as the remote; R G Y B = color keys
```

Desktop browsers do not play HLS or MPEG-TS natively, so channels that play on the TV may show an
error in Chrome. Browser playback says nothing about TV playback.

## Layout

- `js/core/`: shared logic with no UI (catalog, Xtream client, XMLTV guide, library, sources)
- `js/player/`: playback engine plus HTML5 (webOS, browsers) and AVPlay (Tizen) adapters
- `js/platform.js`: keys, lifecycle, exit and player choice per platform
- `js/ui/`: screens and remote-friendly components; `css/app.css`: styles (1920×1080)
- `appinfo.json` (webOS) and `tizen/config.xml` (Tizen): platform manifests
- `docs/`: install guide, platform facts, device test matrix, execution ledger

Only add playlists you have the right to watch.
