# DSE

Hear DSE with your own music.

[Try DSE](https://diamondbond.github.io/dse/) · [Controls](#controls) · [Formats](#formats) · [Help](#help) · [Specification](https://diamondbond.github.io/libdse/spec/) · [Publications](https://diamondbond.github.io/libdse/publications/) · [libdse](https://github.com/DiamondBond/libdse)

1. **Open a song** from your device or drop a stereo file on the player.
2. **Press Play** to hear Spatial through headphones or IEMs.
3. **Compare** by switching DSE off and on. Your position, EQ, preamp and volume stay in place.

The browser reads one local track at a time. Your music stays on your device. The player has no account, analytics, upload service or saved listening history.

<details><summary>Screenshots</summary>

![Desktop controls and player](assets/screenshots/desktop.png)

<img src="assets/screenshots/phone.png" alt="Mobile layout with comparison controls" width="320">

![Dark mode during playback](assets/screenshots/dark.png)

</details>

## Controls

| Control | What it does |
|---|---|
| DSE | Compares the processed signal with the time-aligned post-EQ signal. |
| Spatial, Studio, Off | Select a wider room, a more focused room or keep DSE without either room. |
| Match level | Measures the same non-silent second on both paths and lowers the louder one. |
| Advanced DSE | Adjust width, dynamics and spectral contrast. |
| Preamp | Apply a manual cut from −60 to 0 dB or estimate headroom with Auto. |
| Parametric EQ | Review compatible Equalizer APO or AutoEq text, or edit up to 30 bands. |
| Reset DSE | Restore the Spatial defaults while keeping your correction and preamp. |

For sensitive IEMs, choose **Manual** and set **−12 dB** before Play. Leave the bands off or import a correction, review the curve and keep the current cut. Toggle EQ bands to compare the correction separately.

## Formats

Start with stereo PCM WAV. FLAC, MP3 and AAC in supported containers depend on the browser decoder. The player requires WebAssembly SIMD, AudioWorklet and a 44.1 or 48 kHz context. Source and processing rates can differ.

## Help

* **The player will not start.** Open the HTTPS site or use localhost. Choose a supported stereo file and press Play. Retry reloads the engine after a preparation error.
* **A preset is rejected.** Check the indicated line. Use a non-positive manual preamp or Auto. The active settings remain unchanged until Apply.
* **Controls are hidden on a phone.** Tap Controls below the preset choices. Escape closes the sheet.

## Run locally

```sh
npm start
```

Open [localhost](http://127.0.0.1:8080/). The app has no installed JavaScript dependencies. Use Python 3, Node.js 22 and matching Chromium and ChromeDriver binaries to run `npm test` and `npm run test:browser`. A single media element feeds the WebAssembly worklet and one master gain. The [library](https://github.com/DiamondBond/libdse) supplies the renderer and rooms.

## Credits

Contains the Diamond Sound Engine (DSE) by Diamond Bond, https://github.com/DiamondBond/q2-pod

The standalone adaptation uses [GPL-3.0-only](LICENSE). See [notices](https://diamondbond.github.io/dse/docs/notices.html) for additional DSE and MIT Crossfeed terms, source archives and Jon Francombe’s University of Surrey IoSR room measurements and adaptations under CC BY 4.0.
