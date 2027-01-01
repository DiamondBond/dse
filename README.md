<p align="center">
  <a href="https://diamondbond.github.io/dse/"><img src="assets/readme-banner.svg" width="100%" alt="DSE"></a>
</p>

<p align="center">
  <a href="https://diamondbond.github.io/dse/"><img src="assets/badges/try-dse.svg" alt="Try DSE" height="26"></a>
  <a href="#controls"><img src="assets/badges/controls.svg" alt="Controls" height="26"></a>
  <a href="#formats"><img src="assets/badges/formats.svg" alt="Formats" height="26"></a>
  <a href="#help"><img src="assets/badges/help.svg" alt="Help" height="26"></a>
  <a href="https://diamondbond.github.io/libdse/spec/"><img src="assets/badges/specification.svg" alt="Specification" height="26"></a>
  <a href="https://diamondbond.github.io/libdse/publications/"><img src="assets/badges/publications.svg" alt="Publications" height="26"></a>
  <a href="https://github.com/DiamondBond/libdse"><img src="assets/badges/libdse.svg" alt="libdse" height="26"></a>
</p>

For critical listening, [download DSE Desktop](https://github.com/DiamondBond/dse-desktop/releases/latest). Browsers may resample audio. The [legacy web player](https://diamondbond.github.io/dse/player.html) remains available.

1. **Open a song** from your device or drop a stereo file on the player.
2. **Press Play** to hear Spatial through headphones or IEMs.
3. **Compare** by switching DSE off and on. Your position, EQ, preamp and volume stay in place.

<details>
<summary>Screenshots</summary>

<p align="center">
  <a href="assets/screenshots/desktop.png"><img width="100%" src="assets/screenshots/desktop.png" alt="Desktop in light mode with Spatial and Auto preamp selected"></a>
  <a href="assets/screenshots/dark.png"><img width="100%" src="assets/screenshots/dark.png" alt="Desktop in dark mode during playback"></a>
</p>

</details>

## Controls

| Control | What it does |
|---|---|
| DSE | Compares the processed signal with the time-aligned post-EQ signal. |
| Spatial, Studio, No room | Select a wider room, a more focused room or DSE without room effects. No room corresponds to Presets Off on the Q2. |
| Match level | Wait for the dB reading, then use the DSE switch. The reading shows the cut on the path you hear. |
| Advanced DSE | Adjust width, dynamics and spectral contrast. |
| Preamp | Auto starts at 0 dB with flat EQ and adjusts for boosts. Choose Manual for a fixed cut from −60 to 0 dB. |
| Parametric EQ | Review compatible Equalizer APO or AutoEq text, or edit up to 30 bands. |
| Reset DSE | Restore the Spatial defaults while keeping your correction and preamp. |

Match level starts bypass at −8 dB and measures one second of non-silent audio after EQ, with and without DSE. It matches the average signal level by attenuation alone. Each preset shares the same bypass level. The player keeps the previous cut during a new measurement and eases in the result. A seek or new song starts a fresh measurement. Loudness can still vary across passages.

For sensitive IEMs, choose **Manual** and set **−12 dB** before Play. Leave the bands off or import a correction, review the curve and keep the current cut. Toggle EQ bands to compare the correction separately.

## Formats

Start with stereo PCM WAV. FLAC, MP3 and AAC in supported containers depend on the browser decoder. Local WAV, FLAC, MP3 and AAC/M4A playback passed in Chromium 156 and Firefox 160 on Linux. The player requires WebAssembly SIMD, AudioWorklet and a 44.1 or 48 kHz context.

DSE uses the browser’s default audio context at 44.1 or 48 kHz. At other device rates, it requests a supported context in the source file’s rate family first. The timeline reports the actual processing rate. The browser or operating system can still resample the audio before it reaches your headphones.

The [browser verification page](https://diamondbond.github.io/dse/tests/verify.html) compares synthetic stereo input with the frozen Q2 Pod results at both rates. It checks DSE, EQ and the aligned bypass before master volume. File decoding, the system mixer and physical output are outside that comparison.

## Help

* **The player will not start.** Open the HTTPS site or use localhost. Choose a supported stereo file and press Play. Retry reloads the engine after a preparation error.
* **A preset is rejected.** Check the indicated line. Use a non-positive manual preamp or Auto. The active settings remain unchanged until Apply.
* **Controls are hidden on a phone.** Tap Controls below the preset choices. Escape closes the sheet.

## Run locally

```sh
npm start
```

Open the [homepage](http://127.0.0.1:8080/) or the [legacy player](http://127.0.0.1:8080/player.html). The app has no installed JavaScript dependencies. Use Python 3, Node.js 22 and matching Chromium and ChromeDriver binaries to run `npm test` and `npm run test:browser`. The full session check uses FFmpeg and `npm run test:session`. A single media element feeds the WebAssembly worklet and one master gain. The [library](https://github.com/DiamondBond/libdse) supplies the renderer and rooms.

## Versions

[Player 1.0.3](https://github.com/DiamondBond/dse/releases/tag/v1.0.3) runs DSE 1.0.2 through [libdse 1.0.2](https://github.com/DiamondBond/libdse/releases/tag/v1.0.2), built from the [Q2 Pod 2.1.8 renderer](https://github.com/DiamondBond/q2-pod/tree/6c5e2c73a7ae782ab1ee6506c2177f6e96729292). The [player manifest](docs/release.json) identifies the exact engine and room files. Player versions follow the [SemVer](https://semver.org/) convention for fixes, features and incompatible changes. The player and library can advance independently. For exact audio comparisons, match the [sound specification](https://diamondbond.github.io/libdse/spec/) and test suite.

## Support and contributions

[Report a problem](https://github.com/DiamondBond/dse/issues) · [Private security reporting](SECURITY.md) · [Contribution guide](CONTRIBUTING.md) · [Changes](CHANGELOG.md)

## Credits

Contains the Diamond Sound Engine (DSE) by Diamond Bond, https://github.com/DiamondBond/libdse

The standalone adaptation uses [GPL-3.0-only](LICENSE). See [notices](https://diamondbond.github.io/dse/docs/notices.html) for additional DSE and MIT Crossfeed terms, source archives and Jon Francombe’s University of Surrey IoSR room measurements and adaptations under CC BY 4.0.
