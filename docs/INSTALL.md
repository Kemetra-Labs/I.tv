# Installing I.tv

I.tv installs as a developer app on your own TV. Nothing is published to the LG or Samsung stores.

## LG webOS (2016 and newer, webOS 3.0+)

1. On the TV, install **Developer Mode** from the LG Content Store, sign in with a free LG developer
   account (webostv.developer.lge.com), turn **Dev Mode Status** on (the TV restarts), then turn on
   **Key Server**.
2. On a computer on the same network, install Node.js and the webOS CLI:
   `npm install -g @webos-tools/cli`
3. Register the TV once (IP from the Developer Mode app, port 9922, user `prisoner`):
   ```sh
   ares-setup-device                    # add a device named: tv
   ares-novacom --device tv --getkey    # enter the passphrase shown on the TV
   ```
4. Build, install and start:
   ```sh
   npm run package:webos
   npm run install-tv
   npm run launch
   ```
   A prebuilt package may also be attached to the project as `com.kemetralabs.itv_1.0.0_all.ipk`:
   `ares-install --device tv com.kemetralabs.itv_1.0.0_all.ipk`.

**Developer Mode limits.** The Developer Mode session is time-limited; extend it from the Developer
Mode app before it runs out. When it expires, the TV removes developer apps (your I.tv data goes
with them). Use `npm run package:webos` rather than the older `npm run package`: the older script
also copies the `.git` folder and tests into the package.

## Samsung Tizen (2017 and newer)

Status: **DEVICE VALIDATION REQUIRED.** The Tizen manifest and AVPlay player follow Samsung's
documentation but have not been installed on a Samsung TV yet.

You need:
- **Tizen Studio** with the TV extensions and the **Samsung Certificate Extension**.
- A **Samsung certificate profile** (author + distributor). The distributor certificate must include
  your TV's **DUID** (TV: Menu > Support > Contact Samsung, or read it in Tizen Studio's Device Manager).
- The TV in **Developer Mode**: open Apps, type `12345` on the remote, turn Developer mode on, enter
  your computer's IP address, then restart the TV.

Steps:
1. Connect to the TV in Tizen Studio's Device Manager (or `sdb connect <tv-ip>`).
2. `ITV_TIZEN_PROFILE=<your profile> npm run package:tizen` builds a signed `.wgt` in `dist/`
   (without the Tizen CLI, it stages `dist/tizen-app/`, which you can import into Tizen Studio).
3. `tizen install -n <file>.wgt -t <device name>` (run from `dist/`) then launch I.tv from the TV's Apps.

Samsung requires every app to be signed; I.tv does not and cannot bypass this.

## Browser preview (development)

`npm run serve`, then open http://localhost:8080 in Chrome at 1920×1080. Arrows, Enter and Esc act
as the remote; R, G, Y, B are the color keys; I shows the player info. Use authorized test streams.

## First run

Choose **Add a playlist link (M3U)**, **Add an Xtream Codes account** or **Try demo streams**.
**Test connection** checks the details before saving. Credentials are saved only on the TV, in the
app's local storage, which is **not encrypted**. Prefer https provider links when available.

## Upgrading

Install the new package over the old one with the same commands. Sources, favorites, progress and
settings are kept: they live in the app's storage and are keyed by stable content ids. Favorites and
recent channels from I.tv 1.0 are migrated automatically the first time the new version loads.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| "The provider rejected the username or password" | Check the Xtream username and password; test them in the provider's own app. |
| "Could not connect" | Check the server address (include `http://` and the port), the TV's network, and that the provider is up. |
| A channel shows "This TV cannot play this stream" | The stream's format or codec is not supported by the TV, or the link expired. Try the channel again later or switch the Xtream live format (Settings > Sources > Edit > Live format) between MPEG-TS and HLS. |
| Channels keep reconnecting | The provider may limit simultaneous connections. Close other apps or devices using the same account. |
| No TV guide | Add an XMLTV link to the source. Compressed `.xml.gz` guides are read only on newer TVs (webOS 22+, Tizen 2022+); on older TVs use an uncompressed guide link (Settings > Health Center says when this applies). |
| The catalog looks old | Settings > Sources > Refresh all now. Automatic refresh interval: Settings > Playback. |
| Start over completely | Settings > Personal data > Reset I.tv (asks for confirmation). |
