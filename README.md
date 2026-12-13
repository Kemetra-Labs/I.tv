# I.tv: IPTV launcher for LG TV (webOS)

A lightweight IPTV app for LG smart TVs. Add your playlist once, then browse and watch
your channels with the TV remote.

## Features

- Load channels from an **M3U / M3U8 link** or an **Xtream Codes** login (server, username, password)
- Channel groups from the playlist (`group-title`), plus **All channels**, **Favorites**, **Recently watched** and **Search**
- Live preview of the selected channel before you open it full screen
- Full-screen player with an info bar (number, logo, name, group)
- Remote control support:

| Key | Home screen | Player |
| --- | --- | --- |
| Arrows | Move between groups and channels | Up/Down change channel, Left/Right show info |
| OK | Open group / watch channel | Show info |
| CH + / CH − | Page through the list | Change channel |
| 0–9 | | Jump to a channel number |
| Yellow | Add/remove favorite | Add/remove favorite |
| Green | Search | |
| Red | Playlist settings | |
| Back | Back to groups, then exit | Back to the channel list |

The Magic Remote pointer works too: click once to select, click again to watch.

Settings, favorites and recent channels are saved on the TV. Playback uses the TV's own
video player, which handles HLS (`.m3u8`) and MPEG-TS streams.

## Install on your LG TV (Developer Mode)

1. On the TV, install the **Developer Mode** app from the LG Content Store, sign in with an
   LG developer account (free at webostv.developer.lge.com), and turn **Dev Mode Status** on.
   The TV restarts. Then turn on **Key Server** in the same app.
2. On your computer (same Wi-Fi as the TV), install Node.js and the webOS CLI:
   ```sh
   npm install -g @webos-tools/cli
   ```
3. Register the TV (use the IP shown in the Developer Mode app, port 9922, user `prisoner`):
   ```sh
   ares-setup-device            # choose "add", name it: tv
   ares-novacom --device tv --getkey   # enter the passphrase shown on the TV
   ```
4. Build, install and launch:
   ```sh
   npm run package
   npm run install-tv
   npm run launch
   ```

The app then appears in the TV's app bar as **I.tv**. Note that Developer Mode sessions expire
after 50 hours unless you extend them in the Developer Mode app.

## First run

The app opens on **Playlist settings**. Enter your M3U link or Xtream Codes details and choose
**Save & load**. **Load demo channels** loads a few public test streams so you can try the app
without a subscription. Press the red button later to change the playlist.

## Develop

```sh
npm test        # playlist parser tests
npm run serve   # open http://localhost:8080 in a browser; arrow keys, Enter and Esc act as the remote
```

Desktop browsers other than Safari can't play HLS natively, so streams play on the TV but
may show "Stream unavailable" in Chrome.

## Files

- `appinfo.json`: webOS app manifest
- `index.html`, `css/app.css`: screens and styling (1920×1080)
- `js/app.js`: navigation, player, settings
- `js/m3u.js`: M3U parser and Xtream Codes link builder
- `js/storage.js`: saved settings
- `sample/demo.m3u`: demo test streams

Only add playlists you have the right to watch.
